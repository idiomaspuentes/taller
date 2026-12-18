import {
  DcsApiError,
  apiBase,
  getRepo,
  request,
  type DcsClientConfig,
} from "@ip-lms/dcs-client";
import {
  gitRefParentNames,
  isArchiveRefName,
  planArchiveRef,
  planBranchEnsure,
  type ArchiveRefAction,
} from "../domain/portionPr";
import { forgetBranches } from "./branchList";
import { isWorkWord } from "../domain/branchNames";
import { isPhaseTagName } from "../domain/phaseMarks";

export type DcsGitRef = {
  ref: string;
  url?: string;
  object: { sha: string; type?: string; url?: string };
};

export type DcsPull = {
  number: number;
  title: string;
  body?: string;
  state: string;
  html_url: string;
  merged?: boolean;
  /** Who opened it. */
  user?: { login?: string };
  mergeable?: boolean;
  draft?: boolean;
  head?: { ref?: string; sha?: string };
  base?: { ref?: string; sha?: string };
  merge_base?: string;
};

export type DcsPullFile = {
  filename: string;
  status?: string;
  additions?: number;
  deletions?: number;
  patch?: string;
};

function gitRefSuffix(branch: string): string {
  return `heads/${branch
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/")}`;
}

export async function getDefaultBranch(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  token: string,
): Promise<string> {
  const info = await getRepo(config, owner, repo, token);
  return info.default_branch?.trim() || "master";
}

async function fetchGitRefs(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  token: string,
): Promise<DcsGitRef[]> {
  try {
    const result = await request<DcsGitRef | DcsGitRef[]>(config, {
      path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs/${gitRefSuffix(branch)}`,
      token,
    });
    if (Array.isArray(result)) return result.filter((row) => row?.ref);
    return result?.ref ? [result] : [];
  } catch (err) {
    if (err instanceof DcsApiError && err.status === 404) return [];
    throw err;
  }
}

export async function getGitRef(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  token: string,
): Promise<DcsGitRef> {
  const rows = await fetchGitRefs(config, owner, repo, branch, token);
  const exact = rows.find((r) => r.ref === `refs/heads/${branch}`);
  if (!exact?.object?.sha) {
    throw new DcsApiError(`No git ref for ${branch}`, 404);
  }
  return exact;
}

/** Refs that sit under `branch/` — they block creating `branch` itself. */
export async function listGitRefChildren(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  token: string,
): Promise<string[]> {
  const rows = await fetchGitRefs(config, owner, repo, branch, token);
  return rows
    .map((row) => (row.ref || "").replace(/^refs\/heads\//, ""))
    .filter((name) => name.startsWith(`${branch}/`));
}

export async function findBlockingParentRef(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  token: string,
): Promise<string | null> {
  for (const parent of gitRefParentNames(branch)) {
    if (await branchExists(config, owner, repo, parent, token)) return parent;
  }
  return null;
}

export function diagnoseGitRefCreateFailure(params: {
  branch: string;
  sourceBranch?: string;
  sourceSha?: string | null;
  parent?: string | null;
  children?: string[];
  status?: number;
}): string {
  const { branch, sourceBranch, sourceSha, parent, children, status } = params;
  if (!sourceSha) {
    return `No se pudo crear el borrador «${branch}»${
      sourceBranch ? ` desde «${sourceBranch}»` : ""
    } (repositorio vacío o falta el borrador de origen).`;
  }
  if (parent) {
    return `Ya existe el borrador «${parent}»; no se puede crear «${branch}».`;
  }
  if (children && children.length) {
    const sample = children.slice(0, 3).join(", ");
    return `No se puede crear «${branch}» porque ya existen borradores que cuelgan de ese nombre (${sample}).`;
  }
  if (status === 500) {
    return `Door43 rechazó crear «${branch}» (HTTP 500). Suele ser un nombre que choca con otro borrador, o un repositorio vacío.`;
  }
  return `No se pudo crear la ref «${branch}».`;
}

function branchPath(branch: string): string {
  return branch.split("/").filter(Boolean).map(encodeURIComponent).join("/");
}

/**
 * `POST /repos/{owner}/{repo}/branches` from a commit. `POST git/refs` leaves
 * a ref the branch and contents APIs 404 on (ghost), so never create with it.
 */
export async function createBranchAt(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  sha: string,
  token: string,
): Promise<void> {
  await request<unknown>(config, {
    method: "POST",
    path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches`,
    token,
    body: { new_branch_name: branch, old_ref_name: sha },
  });
  forgetBranches(config, owner, repo);
}

/**
 * `GET /branches/{name}` as Door43 answers it: seen, missing (404), or `failed` (500, after the client's retries).
 * A branch deleted through `git/refs` stays in Door43's list of branches and answers 500 from then on.
 */
async function branchApiAnswer(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  token: string,
): Promise<"seen" | "missing" | "failed"> {
  try {
    return (await branchApiSees(config, owner, repo, branch, token)) ? "seen" : "missing";
  } catch (err) {
    if (err instanceof DcsApiError && err.status === 500) return "failed";
    throw err;
  }
}

/** `GET /branches/{name}`: false for a missing branch and for a ghost git ref. */
export async function branchApiSees(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  token: string,
): Promise<boolean> {
  try {
    await request<unknown>(config, {
      path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches/${branchPath(branch)}`,
      token,
    });
    return true;
  } catch (err) {
    if (err instanceof DcsApiError && err.status === 404) return false;
    throw err;
  }
}

/** Ghost ref → delete it and `POST /branches` at the commit it pointed at. */
async function repairGhostBranch(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  sha: string,
  token: string,
): Promise<void> {
  await deleteGitRef(config, owner, repo, branch, token);
  await createBranchAt(config, owner, repo, branch, sha, token);
  await assertBranchAt(config, owner, repo, branch, sha, token);
}

async function assertBranchAt(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  sha: string,
  token: string,
): Promise<void> {
  const [landed, visible] = await Promise.all([
    getBranchSha(config, owner, repo, branch, token),
    branchApiSees(config, owner, repo, branch, token),
  ]);
  if (!visible || (landed ?? "").toLowerCase() !== sha.trim().toLowerCase()) {
    throw new DcsApiError(
      `Se pidió crear «${branch}» en ${owner}/${repo} en ${sha}, pero Door43 muestra ${landed ?? "nada"}${
        visible ? "" : " y la API de ramas no la ve"
      }.`,
      500,
    );
  }
}

/** PATCH /repos/{owner}/{repo}/git/refs/{ref} — move a branch ref to `sha`. */
export async function updateGitRef(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  sha: string,
  token: string,
): Promise<DcsGitRef> {
  return request<DcsGitRef>(config, {
    method: "PATCH",
    path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs/${gitRefSuffix(branch)}`,
    token,
    body: { target: sha, sha },
  });
}

function tagPath(owner: string, repo: string, name?: string): string {
  const base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tags`;
  return name ? `${base}/${branchPath(name)}` : base;
}

/** The commit a tag points at, or null when there is no such tag. */
export async function getTagSha(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  name: string,
  token: string,
): Promise<string | null> {
  try {
    const tag = await request<{ commit?: { sha?: string } }>(config, { path: tagPath(owner, repo, name), token });
    return tag?.commit?.sha?.trim() || null;
  } catch (err) {
    if (err instanceof DcsApiError && err.status === 404) return null;
    throw err;
  }
}

async function createTagAt(config: DcsClientConfig, owner: string, repo: string, name: string, sha: string, token: string): Promise<void> {
  await request<unknown>(config, { method: "POST", path: tagPath(owner, repo), token, body: { tag_name: name, target: sha } });
}

async function deleteTag(config: DcsClientConfig, owner: string, repo: string, name: string, token: string): Promise<void> {
  try {
    await request<void>(config, { method: "DELETE", path: tagPath(owner, repo, name), token });
  } catch (err) {
    if (!(err instanceof DcsApiError && err.status === 404)) throw err;
  }
}

/**
 * The commit an archive points at: the tag, or the branch of the same name that books delivered before the archive
 * became a tag still have.
 */
export async function getArchiveSha(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  name: string,
  token: string,
): Promise<string | null> {
  return (await getTagSha(config, owner, repo, name, token)) ?? (await getBranchSha(config, owner, repo, name, token));
}

/** Make `name` a tag on `sha`. A tag cannot be moved: one on another commit is removed and made again. */
async function pointTagAt(config: DcsClientConfig, owner: string, repo: string, name: string, sha: string, token: string): Promise<ArchiveRefAction> {
  const action = planArchiveRef(await getTagSha(config, owner, repo, name, token), sha);
  if (action === "update") await deleteTag(config, owner, repo, name, token);
  if (action !== "noop") {
    try {
      await createTagAt(config, owner, repo, name, sha, token);
    } catch (err) {
      // Somebody else got there first: fine if it is the same commit.
      if (!(err instanceof DcsApiError) || err.status !== 409) throw err;
    }
  }
  const landed = await getTagSha(config, owner, repo, name, token);
  if (planArchiveRef(landed, sha) !== "noop") {
    throw new DcsApiError(`La etiqueta «${name}» apunta a ${landed ?? "nada"} y no a ${sha}.`, 500);
  }
  return action;
}

/** Point the tag `fase/{book}/{phase}` at `sha`: how the group draft stood when the phase ended. Only such a name. */
export async function ensurePhaseTag(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  name: string,
  sha: string,
  token: string,
): Promise<{ action: ArchiveRefAction }> {
  if (!isPhaseTagName(name) || !sha.trim()) {
    throw new DcsApiError(`«${name}» no es una marca de fase (fase/libro/fase).`, 400);
  }
  return { action: await pointTagAt(config, owner, repo, name, sha, token) };
}

/**
 * Point the tag `archivo/{book}/{issue}` at `sha`. Same SHA: nothing. Other SHA (the subtarea is delivered again):
 * a tag cannot be moved, so it is removed and made again. Refuses any name outside the archive, so a draft or a work
 * branch is never touched. An archive is a snapshot nobody edits: as a tag it stays out of the list of branches.
 */
export async function ensureArchiveRef(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  name: string,
  sha: string,
  token: string,
): Promise<{ action: ArchiveRefAction }> {
  if (!isArchiveRefName(name)) {
    throw new DcsApiError(`«${name}» no es una ref de archivo (archivo/libro/issue).`, 400);
  }
  if (!sha.trim()) {
    throw new DcsApiError(`Falta el SHA de la rama de trabajo para «${name}».`, 400);
  }
  const action = await pointTagAt(config, owner, repo, name, sha, token);
  // A book delivered before kept this archive as a branch: the tag stands for it now, and two refs of one name
  // would make «archivo/…» ambiguous for whoever reads it.
  if (await getBranchSha(config, owner, repo, name, token)) {
    await deleteGitRef(config, owner, repo, name, token);
    forgetBranches(config, owner, repo);
  }
  return { action };
}

/**
 * Remove a work branch once its work is delivered. Only a work branch, and only when the archive tag points at the
 * very commit the branch is on: removing a branch cannot be undone, so nothing goes that is not kept elsewhere.
 */
export async function deleteArchivedWorkBranch(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  archive: string,
  token: string,
): Promise<boolean> {
  if (!isWorkWord(branch.split("/")[0]) || !isArchiveRefName(archive)) return false;
  const tip = await getBranchSha(config, owner, repo, branch, token);
  if (!tip) return false;
  const kept = await getTagSha(config, owner, repo, archive, token);
  if (!kept || kept.toLowerCase() !== tip.toLowerCase()) return false;
  const { deleted } = await deleteGitRef(config, owner, repo, branch, token);
  forgetBranches(config, owner, repo);
  return deleted;
}

/**
 * Delete a person's own work branch through Door43's branch API, so that it leaves Door43's list of branches too.
 * Door43 also closes the pull requests that branch heads, so this is not for a branch others build on. A ghost, which
 * that list does not have, goes through `git/refs`; one listed with no git ref has nothing to delete.
 */
export async function deleteWorkBranch(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  token: string,
): Promise<{ deleted: boolean }> {
  try {
    await request<void>(config, {
      method: "DELETE",
      path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches/${branchPath(branch)}`,
      token,
    });
    forgetBranches(config, owner, repo);
    return { deleted: true };
  } catch (err) {
    if (!(err instanceof DcsApiError)) throw err;
    if (err.status === 404) return deleteGitRef(config, owner, repo, branch, token);
    if (err.status === 500 && !(await getBranchSha(config, owner, repo, branch, token))) return { deleted: false };
    throw err;
  }
}

/** Delete a branch ref. 404 = already gone. Never force-pushes. */
export async function deleteGitRef(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  token: string,
): Promise<{ deleted: boolean }> {
  try {
    await request<void>(config, {
      method: "DELETE",
      path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs/${gitRefSuffix(branch)}`,
      token,
    });
    return { deleted: true };
  } catch (err) {
    if (err instanceof DcsApiError && err.status === 404) return { deleted: false };
    throw err;
  }
}

export async function getBranchSha(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  token: string,
): Promise<string | null> {
  try {
    const ref = await getGitRef(config, owner, repo, branch, token);
    return ref.object?.sha?.trim() || null;
  } catch (err) {
    if (err instanceof DcsApiError && err.status === 404) return null;
    throw err;
  }
}

export async function branchExists(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  token: string,
): Promise<boolean> {
  return (await getBranchSha(config, owner, repo, branch, token)) !== null;
}

export async function ensureBranchFrom(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  token: string,
  sourceBranch: string,
  options: { fallbackSource?: () => Promise<string> } = {},
): Promise<{ branch: string; base: string; created: boolean; repaired?: boolean; restored?: boolean }> {
  const probe = async () => {
    const [gitRefSha, answer] = await Promise.all([
      getBranchSha(config, owner, repo, branch, token),
      branchApiAnswer(config, owner, repo, branch, token),
    ]);
    if (answer !== "failed") return { gitRefSha, branchApi: answer === "seen", listedGone: false };
    // No git ref: nothing is there to lose, and Door43 lets the branch be created again under its name.
    if (!gitRefSha) return { gitRefSha, branchApi: false, listedGone: true };
    // A branch with its commit is never judged by a failed answer: asked again, and a second failure stops here.
    return { gitRefSha, branchApi: await branchApiSees(config, owner, repo, branch, token), listedGone: false };
  };
  const own = await probe();
  const sources: Array<{ name: string; sha: string | null }> = [];
  if (!own.gitRefSha && !own.branchApi) {
    sources.push({ name: sourceBranch, sha: await getBranchSha(config, owner, repo, sourceBranch, token) });
    if (!sources[0]!.sha && options.fallbackSource) {
      const fallback = (await options.fallbackSource()).trim();
      if (fallback && fallback !== sourceBranch) {
        sources.push({ name: fallback, sha: await getBranchSha(config, owner, repo, fallback, token) });
      }
    }
  }
  const step = planBranchEnsure({ gitRefSha: own.gitRefSha, branchApi: own.branchApi, sources });
  if (step.kind === "exists") return { branch, base: sourceBranch, created: false };
  if (step.kind === "repair") {
    await repairGhostBranch(config, owner, repo, branch, step.sha, token);
    return { branch, base: sourceBranch, created: false, repaired: true };
  }
  if (step.kind === "no-source") {
    throw new DcsApiError(
      diagnoseGitRefCreateFailure({ branch, sourceBranch, sourceSha: null, status: 404 }),
      404,
    );
  }
  const sourceSha = step.sha;
  const parent = await findBlockingParentRef(config, owner, repo, branch, token);
  if (parent) {
    throw new DcsApiError(
      diagnoseGitRefCreateFailure({ branch, sourceBranch, sourceSha, parent, status: 500 }),
      500,
    );
  }
  const children = await listGitRefChildren(config, owner, repo, branch, token);
  if (children.length) {
    throw new DcsApiError(
      diagnoseGitRefCreateFailure({ branch, sourceBranch, sourceSha, children, status: 500 }),
      500,
    );
  }
  try {
    await createBranchAt(config, owner, repo, branch, sourceSha, token);
  } catch (err) {
    if (err instanceof DcsApiError && err.status === 409) {
      const raced = await probe();
      // Made by another device a moment ago: for this one, the branch its draft was saved on is still gone.
      const lost = own.listedGone ? { restored: true } : {};
      if (raced.branchApi) return { branch, base: step.from, created: false, ...lost };
      if (raced.gitRefSha) {
        await repairGhostBranch(config, owner, repo, branch, raced.gitRefSha, token);
        return { branch, base: step.from, created: false, repaired: true, ...lost };
      }
      throw new DcsApiError(
        `DCS respondió 409 al crear «${branch}» en ${owner}/${repo}, pero la ref no existe.`,
        409,
        err.body,
      );
    }
    if (err instanceof DcsApiError && err.status === 500) {
      const laterParent = parent || await findBlockingParentRef(config, owner, repo, branch, token);
      const laterChildren = children.length
        ? children
        : await listGitRefChildren(config, owner, repo, branch, token);
      throw new DcsApiError(
        diagnoseGitRefCreateFailure({
          branch,
          sourceBranch: step.from,
          sourceSha,
          parent: laterParent,
          children: laterChildren,
          status: 500,
        }),
        500,
        err.body,
      );
    }
    throw err;
  }
  await assertBranchAt(config, owner, repo, branch, sourceSha, token);
  return { branch, base: step.from, created: true, ...(own.listedGone ? { restored: true } : {}) };
}

export async function ensureBranchFromDefault(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  branch: string,
  token: string,
): Promise<{ branch: string; base: string; created: boolean; repaired?: boolean }> {
  const base = await getDefaultBranch(config, owner, repo, token);
  return ensureBranchFrom(config, owner, repo, branch, token, base);
}

/** GET /repos/{owner}/{repo}/pulls: the open pull requests of a repository. */
export async function listOpenPulls(config: DcsClientConfig, owner: string, repo: string, token: string): Promise<DcsPull[]> {
  return request<DcsPull[]>(config, {
    path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls`,
    query: { state: "open", limit: "50" },
    token,
  });
}

export async function closePull(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  index: number,
  token: string,
): Promise<DcsPull> {
  return request<DcsPull>(config, {
    method: "PATCH",
    path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${index}`,
    token,
    body: { state: "closed" },
  });
}

export async function getPull(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  index: number,
  token: string,
): Promise<DcsPull> {
  return request<DcsPull>(config, {
    path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${index}`,
    token,
  });
}

/**
 * GET /repos/{owner}/{repo}/pulls/{base}/{head}. With `strict`, a list of pulls that cannot be read throws instead of
 * reading as none: for a caller that deletes the branch when there is no pull, «could not tell» is not «none» (#102).
 */
export async function getPullByBranches(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  base: string,
  head: string,
  token: string,
  opts: { strict?: boolean } = {},
): Promise<DcsPull | null> {
  try {
    return await request<DcsPull>(config, {
      path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${encodeURIComponent(base)}/${encodeURIComponent(head)}`,
      token,
    });
  } catch (err) {
    if (!(err instanceof DcsApiError && (err.status === 404 || err.status === 409))) throw err;
  }
  // Door43 answers that route 404 when a branch name has a slash, which ours all have (`trabajo/neh/tps/ana/41`):
  // an open pull between them was taken for none, and opening one was refused with a 409 (#86). The list gives open
  // pulls only (a merged one still reads as none, as before), and a list that cannot be read is none, as before,
  // unless the caller asked to be told.
  const open = findOpenPullBetween(config, owner, repo, base, head, token);
  return opts.strict ? open : open.catch(() => null);
}

/** The open pull from `head` into `base`, read from the list of open pulls; none when there is no such pull. */
export async function findOpenPullBetween(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  base: string,
  head: string,
  token: string,
): Promise<DcsPull | null> {
  // Door43 may give fewer rows a page than asked for: the pages are read until an empty one, up to a few hundred
  // open pulls (each lookup that finds none reads them all).
  for (let page = 1; page <= 10; page++) {
    const rows = await request<DcsPull[]>(config, {
      path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls`,
      query: { state: "open", limit: "50", page: String(page) },
      token,
    });
    if (!rows.length) return null;
    const found = rows.find((row) => row.head?.ref === head && row.base?.ref === base);
    if (found) return found;
  }
  return null;
}

/**
 * Opens the pull from `head` into `base`, or gives the one that is open already. Door43 refuses a second open pull
 * between the same branches with a 409: that one is looked up and given back instead of failing.
 */
export async function createOrFindPull(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  params: { title: string; body?: string; head: string; base: string; token: string },
): Promise<{ pull: DcsPull; created: boolean }> {
  try {
    return { pull: await createPull(config, owner, repo, params), created: true };
  } catch (err) {
    if (!(err instanceof DcsApiError && err.status === 409)) throw err;
    const open = await findOpenPullBetween(config, owner, repo, params.base, params.head, params.token).catch(() => null);
    if (!open) throw err;
    return { pull: open, created: false };
  }
}

export async function createPull(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  params: {
    title: string;
    body?: string;
    head: string;
    base: string;
    token: string;
  },
): Promise<DcsPull> {
  return request<DcsPull>(config, {
    method: "POST",
    path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls`,
    token: params.token,
    body: {
      title: params.title,
      body: params.body,
      head: params.head,
      base: params.base,
    },
  });
}

export async function mergePull(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  index: number,
  token: string,
  message?: string,
  expectedHead?: string,
): Promise<void> {
  await request<void>(config, {
    method: "POST",
    path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${index}/merge`,
    token,
    body: {
      head_commit_id: expectedHead,
      Do: "merge",
      do: "merge",
      merge_title_field: message,
      merge_message_field: message,
    },
  });
}

export async function listPullFiles(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  index: number,
  token: string,
): Promise<DcsPullFile[]> {
  return request<DcsPullFile[]>(config, {
    path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${index}/files`,
    token,
  });
}

export type DcsPullReview = {
  id: number;
  body?: string;
  state?: string;
  html_url?: string;
  commit_id?: string;
};

export type PullReviewEvent =
  | "APPROVED"
  | "PENDING"
  | "COMMENT"
  | "REQUEST_CHANGES"
  | "REQUEST_REVIEW";

export async function createPullReview(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  index: number,
  token: string,
  params: { body?: string; event?: PullReviewEvent; commit_id?: string },
): Promise<DcsPullReview> {
  return request<DcsPullReview>(config, {
    method: "POST",
    path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${index}/reviews`,
    token,
    body: {
      body: params.body,
      event: params.event,
      commit_id: params.commit_id,
    },
  });
}

/** POST /repos/{owner}/{repo}/pulls/{index}/reviews/{id} — submit a pending review. */
export async function submitPullReview(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  index: number,
  reviewId: number,
  token: string,
  params: { body?: string; event: PullReviewEvent },
): Promise<DcsPullReview> {
  return request<DcsPullReview>(config, {
    method: "POST",
    path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${index}/reviews/${reviewId}`,
    token,
    body: {
      body: params.body,
      event: params.event,
    },
  });
}

export async function getPullDiff(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  index: number,
  token: string,
): Promise<string> {
  const base = `${apiBase(config)}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${index}.diff`;
  const headers: Record<string, string> = {
    "User-Agent": "GatewayTasks/0.1",
  };
  if (token) headers.Authorization = `token ${token}`;
  const response = await fetch(base, { headers });
  if (!response.ok) {
    throw new DcsApiError(
      `DCS request failed: GET pulls/${index}.diff -> ${response.status}`,
      response.status,
    );
  }
  return response.text();
}

/** `GET git/blobs/{sha}`: the conflict payload's `trunkSha` is a blob SHA, not a commit. */
export async function readGitBlob(
  config: DcsClientConfig,
  owner: string,
  repo: string,
  sha: string,
  token: string,
): Promise<string> {
  const blob = await request<{ content?: string; encoding?: string }>(config, {
    method: "GET",
    path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${encodeURIComponent(sha)}`,
    token,
  });
  const content = (blob.content ?? "").replace(/\s+/g, "");
  if ((blob.encoding ?? "base64") !== "base64") return blob.content ?? "";
  const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}
