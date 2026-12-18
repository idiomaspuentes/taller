import { tNow } from "../i18n/messages";
import { mergeTsvRows } from "../domain/helpsDraft";
import {
  createIssueComment,
  DcsApiError,
  getIssue,
  listIssueComments,
  type DcsIssue,
} from "@ip-lms/dcs-client";
import type { AssignmentsDoc, ScopeKey } from "../domain/types";
import { PM_REPO_NAME, SCOPE_KEYS } from "../domain/types";
import {
  archiveRefName,
  isArchiveRefName,
  bookBranchName,
  groupDraftBranchNames,
  bookCodeFromWorkHead,
  bookTrunkFromWorkHead,
  translatorLoginFromHead,
  trunkMergeCommitMessage,
  parsePortionPrMarker,
  portionPrApprovalReviewBody,
  portionPrBranchName,
  portionPrHeadMatchesWork,
  pullReviewNeedsSubmit,
  isOwnedWorkBranch,
  isWorkBranchOfAnother,
  removePortionPrFromBody,
  reusablePull,
  upsertPortionPrInBody,
  type PortionMergeStatus,
  type PortionPrMarker,
} from "../domain/portionPr";
import type { VerseConflict } from "../domain/usfmVerseMerge";
import { patchTrunkByVerse } from "../domain/usfmTrunkPatch";
import { mergeIntoTrunkWithRetry } from "../domain/trunkMerge";
import {
  formatVerseConflictsComment,
  parseVerseConflictsComment,
  type VerseConflictsPayload,
} from "../domain/verseConflicts";
import { parseRefRange } from "../domain/usfmEdit";
import { resolveTaskPhaseSlug } from "../domain/phaseSlug";
import { draftTaskId, taskHasOwnDraft } from "../domain/branchNames";
import { issueTaskId } from "../domain/myTasks";
import {
  buildSolverLaunchContext,
  refFromIssueTitle,
} from "../domain/solverLaunch";
import { resolveResourceRepo } from "../domain/roles";
import { bookUsfmName } from "../prep/discover";
import { dcsConfig } from "./config";
import { mergedComment, replacedComment, type SystemData } from "../domain/systemComment";
import { postSystemComment } from "./systemComment";
import { issueOfWorkHead } from "../domain/workRefNames";
import type { GtSession } from "./auth";
import { updateIssueBody } from "./issueQueue";
import { loadPmConfig } from "./issues";
import { ensureBookUsfm, ensureTaskBranchFromBook, resolveBookBranchName } from "./bookBootstrap";
import { BootstrapError, readRepoFile, writeRepoFile } from "./repoFile";
import {
  branchExists,
  closePull,
  createOrFindPull,
  createPullReview,
  deleteArchivedWorkBranch,
  ensureArchiveRef,
  getArchiveSha,
  ensureBranchFrom,
  ensureBranchFromDefault,
  getBranchSha,
  getDefaultBranch,
  getPull,
  getPullByBranches,
  listPullFiles,
  mergePull,
  submitPullReview,
  type DcsPull,
  type DcsPullFile,
  type DcsPullReview,
} from "./pulls";

export type EnsurePortionPrParams = {
  session: GtSession;
  pmOrg: string;
  lang: string;
  contentOrg: string;
  board: AssignmentsDoc;
  issue: DcsIssue;
};

function markerFromPull(
  pull: DcsPull,
  owner: string,
  repo: string,
  issueNumber: number,
  fallbackHead: string,
  fallbackBase: string,
): PortionPrMarker {
  return {
    schema: "gateway-portion-pr-1",
    owner,
    repo,
    number: pull.number,
    htmlUrl: pull.html_url || "",
    head: pull.head?.ref || fallbackHead,
    base: pull.base?.ref || fallbackBase,
    issueNumber,
  };
}

async function writeMarkerOnIssue(
  session: GtSession,
  pmOrg: string,
  issue: DcsIssue,
  marker: PortionPrMarker,
): Promise<DcsIssue> {
  // On the body read again: the copy in hand may be older than progress saved meanwhile (see `updateIssueBody`). Not
  // skipped when the copy already says it: the marker may have been taken away since.
  return updateIssueBody({ session, pmOrg, issueNumber: issue.number, change: (fresh) => upsertPortionPrInBody(fresh.body, marker) });
}

/**
 * Idempotent: reuse the issue marker, or the open PR for this branch pair,
 * otherwise create one PR for this subtarea and stamp the issue.
 */
async function unlinkPortionPrMarker(
  session: GtSession,
  pmOrg: string,
  issue: DcsIssue,
): Promise<DcsIssue> {
  // The review that was judged gone is the one in the copy in hand: a review linked meanwhile (another tab, another
  // person) is another one, and stays.
  const judged = parsePortionPrMarker(issue.body);
  return updateIssueBody({
    session,
    pmOrg,
    issueNumber: issue.number,
    change: (fresh) => {
      const now = parsePortionPrMarker(fresh.body);
      if (!now || !judged || now.number !== judged.number || now.owner !== judged.owner || now.repo !== judged.repo) return fresh.body ?? "";
      return removePortionPrFromBody(fresh.body);
    },
  });
}

export async function ensurePortionPr(
  params: EnsurePortionPrParams,
): Promise<{ marker: PortionPrMarker; issue: DcsIssue; created: boolean }> {
  const { session, pmOrg, lang, contentOrg, board } = params;
  let issue = params.issue;
  // Any other task works on the draft of the translation task: a review of its own would start a draft nobody reads.
  if (!taskHasOwnDraft(board?.teams, issueTaskId(issue))) {
    throw new Error("Esta tarea trabaja sobre el borrador del grupo: no tiene una revisión propia que abrir.");
  }
  const existing = parsePortionPrMarker(issue.body);
  /** The review of whoever had the subtarea before it was given to someone else. */
  let earlier: PortionPrMarker | null = null;

  const ctx = buildSolverLaunchContext({
    username: session.username,
    lang,
    pmOrg,
    contentOrg,
    board,
    issue,
  });
  if (!ctx) {
    throw new Error("No se pudo armar el contexto de la subtarea para abrir la revisión.");
  }
  const pmConfig = await loadPmConfig(session, pmOrg);
  const owner = (contentOrg || ctx.contentOrg || "").trim();
  if (!owner) {
    throw new Error("Falta la organización de contenido para abrir la revisión de la subtarea.");
  }
  const resource = (ctx.resource || "").toLowerCase();
  if (!(SCOPE_KEYS as string[]).includes(resource)) {
    throw new Error(`Recurso «${resource || "—"}» no tiene repo de contenido.`);
  }
  const repo = resolveResourceRepo(resource as ScopeKey, lang, pmConfig);
  if (!repo) {
    throw new Error(
      `No hay repo configurado para «${resource}». Añade resourceRepos.${resource} en config.json.`,
    );
  }

  const config = dcsConfig(session.host);
  const book = ctx.book || ctx.projectId;
  const taskId = ctx.taskId;
  const phaseSlug = ctx.phaseSlug || resolveTaskPhaseSlug(board, ctx.taskId);
  const filepath = bookUsfmName(book);
  const resolved = await resolveBookBranchName({
    session, owner, repo, book, taskId, phaseSlug, filepath,
  });
  const bookBranch = resolved.bookBranch;
  // The work branch belongs to whoever has the subtarea, not to whoever asks: a reviewer who takes a step, or a
  // coordinator who delivers, must land on the author's review instead of opening one of their own.
  const author = issue.assignee?.login || issue.assignees?.[0]?.login || ctx.username || session.username;
  const head = portionPrBranchName({
    book,
    username: author,
    taskId,
    issueNumber: issue.number,
  });
  if (resource === "tpl" || resource === "tps") {
    await ensureBookUsfm({
      session,
      owner,
      repo,
      filepath,
      book,
      resource,
      taskId,
      phaseSlug,
      lang,
    });
  } else {
    const defaultBranch = await getDefaultBranch(config, owner, repo, session.token);
    await ensureBranchFrom(config, owner, repo, bookBranch, session.token, defaultBranch);
  }
  const task = await ensureTaskBranchFromBook({
    session,
    owner,
    repo,
    book,
    resource,
    taskId,
    phaseSlug,
    filepath,
    taskBranch: head,
    username: author,
    issueNumber: issue.number,
  });
  const workHead = task.workBranch;
  const base = bookBranch;
  const owned = {
    book,
    username: author,
    taskId,
    issueNumber: issue.number,
  };

  if (existing) {
    const state = await portionPrMarkerState(session, existing, workHead, owned);
    if (state === "live") {
      return { marker: existing, issue, created: false };
    }
    // Otherwise the marker is not taken off first: the pull is looked up below and the marker written over with what
    // Door43 says. Here the branch is the assignee's, so `another` means the subtarea was given to someone else: the
    // marker moves to their review, and the earlier person's pull is closed once the new one is there (#102).
    if (state === "gone") issue = await unlinkPortionPrMarker(session, pmOrg, issue);
    if (state === "another") earlier = existing;
  }

  const found = await getPullByBranches(
    config,
    owner,
    repo,
    base,
    workHead,
    session.token,
  );
  let created = false;
  // A review closed without being delivered is not this one (see `reusablePull`): a new one is opened.
  let pull = reusablePull(found) ? found : null;
  if (!pull) {
    const opened = await createOrFindPull(config, owner, repo, {
      title: `${ctx.book} ${ctx.ref} · ${ctx.taskName || ctx.taskId} (#${issue.number})`,
      body: [
        `Subtarea PM: ${issue.html_url || `#${issue.number}`}`,
        "",
        `- Proyecto: **${ctx.projectId}**`,
        `- Tarea: **${ctx.taskName || ctx.taskId}**`,
        `- Recurso: **${ctx.resource || "—"}**`,
        `- Porción: **${ctx.ref}**`,
        "",
        "Un PR por subtarea. Se fusiona al **Cerrar** (Entrega), no al terminar pares.",
      ].join("\n"),
      head: workHead,
      base,
      token: session.token,
    });
    pull = opened.pull;
    created = opened.created;
  }

  const marker = markerFromPull(pull, owner, repo, issue.number, workHead, base);
  const nextIssue = await writeMarkerOnIssue(session, pmOrg, issue, marker);
  if (earlier) await retireEarlierPull(session, earlier, marker, author, pmOrg);
  return { marker, issue: nextIssue, created };
}

/**
 * The subtarea went to someone else and their review is open: the earlier person's pull would stay open with nobody
 * to deliver it. It is closed with a line that says where the work went; its branch stays, so nothing written there is
 * lost. Not being able to close it never stops the new review.
 */
export async function retireEarlierPull(session: GtSession, earlier: PortionPrMarker, now: PortionPrMarker, author: string, pmOrg: string = earlier.owner): Promise<void> {
  if (earlier.owner === now.owner && earlier.repo === now.repo && earlier.number === now.number) return;
  const config = dcsConfig(session.host);
  try {
    const pull = await getPull(config, earlier.owner, earlier.repo, earlier.number, session.token);
    if (pull.merged || (pull.state ?? "").toLowerCase() !== "open") return;
    // Closed first, then said: a line that says «closed» on a pull that could not be closed would be untrue. Taller
    // says it (`systemComment.ts`), after reading that it is closed.
    await closePull(config, earlier.owner, earlier.repo, earlier.number, session.token);
    const where = now.htmlUrl || `${now.owner}/${now.repo}#${now.number}`;
    const own = () => replacedComment({ by: session.username, pr: earlier.number, issue: now.issueNumber, author, where, head: earlier.head }).body;
    // Both reviews are of one text, so of one repository; were they not, the Worker could not read the new one.
    if (earlier.owner.toLowerCase() !== now.owner.toLowerCase() || earlier.repo.toLowerCase() !== now.repo.toLowerCase()) {
      await createIssueComment(config, earlier.owner, earlier.repo, earlier.number, own(), session.token);
      return;
    }
    await postSystemComment(
      session,
      // `org` is the team's (whose member asks); the texts may live in another organization of the workspace.
      { tipo: "revision-reemplazada", org: pmOrg, owner: earlier.owner, repo: earlier.repo, numero: earlier.number, datos: { nueva: now.number, subtarea: now.issueNumber, autor: author } },
      own,
    );
  } catch {
    /* an earlier pull left open is untidy, not harmful */
  }
}

export async function loadLinkedPull(
  session: GtSession,
  marker: PortionPrMarker,
): Promise<DcsPull> {
  return getPull(
    dcsConfig(session.host),
    marker.owner,
    marker.repo,
    marker.number,
    session.token,
  );
}

export async function loadLinkedPullFiles(
  session: GtSession,
  marker: PortionPrMarker,
): Promise<DcsPullFile[]> {
  return listPullFiles(
    dcsConfig(session.host),
    marker.owner,
    marker.repo,
    marker.number,
    session.token,
  );
}

export async function commentOnPortionPr(
  session: GtSession,
  marker: PortionPrMarker,
  body: string,
): Promise<void> {
  await createIssueComment(
    dcsConfig(session.host),
    marker.owner,
    marker.repo,
    marker.number,
    body,
    session.token,
  );
}

async function checkExpectedHead(session: GtSession, marker: PortionPrMarker, expectedHead?: string, pull?: DcsPull): Promise<void> {
  if (expectedHead === undefined) return;
  if (!expectedHead.trim() || (pull && (pull.merged || pull.state !== "open" || pull.head?.ref !== marker.head || pull.head.sha !== expectedHead))) {
    throw new Error(tNow("rv.reviewStale"));
  }
  const tip = await getBranchSha(dcsConfig(session.host), marker.owner, marker.repo, marker.head, session.token);
  if (tip !== expectedHead) throw new Error(tNow("rv.reviewStale"));
}

/**
 * Official Gitea PR review (APPROVED) for a claim-step Aprobar.
 * Creates the review, then submits if Gitea left it PENDING.
 */
export async function submitPortionPrApproval(
  session: GtSession,
  marker: PortionPrMarker,
  params: { stepName: string; issueNumber: number; expectedHead?: string },
): Promise<DcsPullReview> {
  const pull = await loadLinkedPull(session, marker);
  const config = dcsConfig(session.host);
  const body = portionPrApprovalReviewBody(params);
  const checkHead = () => checkExpectedHead(session, marker, params.expectedHead, pull);
  await checkHead();
  // Door43 refuses an approval of one's own pull request (422). When a step also asks for the author's agreement,
  // it is left on the review as a comment; the approval that counts for the step is the one kept in the subtarea.
  const own = (pull.user?.login || "").toLowerCase() === session.username.toLowerCase();
  const event = own ? "COMMENT" : "APPROVED";
  let review = await createPullReview(
    config,
    marker.owner,
    marker.repo,
    marker.number,
    session.token,
    { body, event, commit_id: params.expectedHead },
  );
  if (pullReviewNeedsSubmit(review.state) && review.id) {
    await checkHead();
    review = await submitPullReview(
      config,
      marker.owner,
      marker.repo,
      marker.number,
      review.id,
      session.token,
      { body, event },
    );
  }
  if (params.expectedHead !== undefined && review.commit_id && review.commit_id !== params.expectedHead) throw new Error(tNow("rv.reviewStale"));
  await checkHead();
  return review;
}

export function isNotFound(err: unknown): boolean {
  if (err instanceof DcsApiError) return err.status === 404;
  if (err instanceof BootstrapError) return err.status === 404;
  return false;
}

async function readOrNull(
  params: Parameters<typeof readRepoFile>[0],
): Promise<{ text: string; sha?: string } | null> {
  try {
    return await readRepoFile(params);
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/** Latest `tas:verse-conflicts` payload this issue left on its PR, or null. */
export async function loadPortionPrConflicts(
  session: GtSession,
  marker: PortionPrMarker,
  issueNumber: number,
  /** Only a record this person left (the one the Taller account may say again). */
  by?: string,
): Promise<VerseConflictsPayload | null> {
  const comments = await listIssueComments(
    dcsConfig(session.host),
    marker.owner,
    marker.repo,
    marker.number,
    session.token,
  );
  for (let i = comments.length - 1; i >= 0; i--) {
    if (by && (comments[i]!.user?.login ?? "").toLowerCase() !== by.toLowerCase()) continue;
    const payload = parseVerseConflictsComment(comments[i]!.body);
    if (payload && (!payload.issue || payload.issue === issueNumber)) return payload;
  }
  return null;
}

/**
 * Land the subtarea on the book trunk at Cerrar.
 * USFM: three-way verse merge limited to the issue portion, patched into the
 * trunk (only changed slots) with the Contents API (SHA retry, one parent).
 * The work tip is pinned on the tag `archivo/{libro}/{issue}` before the PR closes;
 * if that tag cannot be written, Cerrar fails so the issue stays open. Once the
 * PR is closed the work branch goes: the tag keeps what it had.
 * Re-running on a PR that a previous Cerrar already closed re-validates the
 * trunk (writes only what is missing). Non-USFM (TSV helps): `mergePull`.
 */
export async function mergePortionPrIfOpen(
  session: GtSession,
  issue: DcsIssue,
  /** The team's organization: with it, the Taller account says how the subtarea landed (`systemComment.ts`). */
  pmOrg?: string,
  expectedHead?: string,
): Promise<{ status: PortionMergeStatus; conflicts: VerseConflict[]; pullUrl?: string }> {
  const marker = parsePortionPrMarker(issue.body);
  if (!marker && expectedHead !== undefined) throw new Error(tNow("rv.reviewStale"));
  if (!marker) return { status: "none", conflicts: [] };
  const pull = await loadLinkedPull(session, marker);
  const checkHead = () => checkExpectedHead(session, marker, expectedHead);
  await checkExpectedHead(session, marker, expectedHead, pull);
  const pullUrl = pull.html_url || marker.htmlUrl || undefined;
  if (pull.merged) return { status: "already", conflicts: [], pullUrl };
  const pullClosed = (pull.state ?? "").toLowerCase() === "closed";
  const config = dcsConfig(session.host);
  const files = await loadLinkedPullFiles(session, marker).catch(() => [] as DcsPullFile[]);
  const listedUsfm = files.find((row) => /\.usfm$/i.test(row.filename || ""))?.filename;
  const usfmPath =
    listedUsfm || bookUsfmName((bookCodeFromWorkHead(marker.head) || "").toUpperCase());
  const repoRef = { session, owner: marker.owner, repo: marker.repo, filepath: usfmPath };
  const book = bookCodeFromWorkHead(marker.head) || usfmPath.replace(/^\d+-/, "").replace(/\.usfm$/i, "");
  const archiveRef = archiveRefName(book, issue.number);
  /** Cleaning up after a delivery never undoes it: a branch that stays is only untidy. */
  const dropWorkBranch = () =>
    deleteArchivedWorkBranch(config, marker.owner, marker.repo, marker.head, archiveRef, session.token).catch(() => false);
  let workSha = "";
  const readHead = async () => {
    if (!usfmPath || !/\.usfm$/i.test(usfmPath)) return null;
    // A delivery that closed the review already removed the work branch: its archive has the same commit.
    const tip = expectedHead ||
      (await getBranchSha(config, marker.owner, marker.repo, marker.head, session.token)) ||
      (await getArchiveSha(config, marker.owner, marker.repo, archiveRef, session.token));
    if (!tip) return null;
    const file = await readOrNull({ ...repoRef, branch: tip });
    if (file) workSha = tip;
    return file;
  };
  const translator = translatorLoginFromHead(marker.head, [
    ...(issue.assignees ?? []).map((u) => u.login),
    issue.assignee?.login,
    session.username,
  ]);
  const draft =
    translator && translator.toLowerCase() !== session.username.toLowerCase()
      ? `el borrador de @${translator}`
      : "tu borrador";
  const headFile = await readHead();
  /** The line that says how it landed, in the pull request: by Taller when the team is known, else as before. */
  const sayLanded = async (datos: SystemData["fusion-porcion"], own: () => string) => {
    // Taller says it only of the pull request whose branch is of this subtarea (the Worker checks it the same way).
    if (!pmOrg || issueOfWorkHead(marker.head ?? "") !== issue.number) {
      await createIssueComment(config, marker.owner, marker.repo, marker.number, own(), session.token);
      return;
    }
    await postSystemComment(session, { tipo: "fusion-porcion", org: pmOrg, owner: marker.owner, repo: marker.repo, numero: marker.number, datos }, own);
  };

  if (!headFile && pullClosed) {
    if (listedUsfm) {
      throw new Error(
        `La revisión de #${issue.number} está cerrada y ${draft} ya no tiene ${listedUsfm}. No se puede comprobar que los versículos estén en el borrador grupal. No se cerró.`,
      );
    }
    return { status: "closed", conflicts: [], pullUrl };
  }

  if (!headFile) {
    // A help file is merged by Git, so its commits stay in the group draft; the tag still says which ones they were.
    const helpTip = expectedHead ?? await getBranchSha(config, marker.owner, marker.repo, marker.head, session.token).catch(() => null);
    const archiveAndDrop = async () => {
      if (!helpTip || !isArchiveRefName(archiveRef)) return;
      try {
        await ensureArchiveRef(config, marker.owner, marker.repo, archiveRef, helpTip, session.token);
      } catch {
        return;
      }
      await dropWorkBranch();
    };
    await checkHead();
    try {
      await mergePull(
        config,
        marker.owner,
        marker.repo,
        marker.number,
        session.token,
        `TAS entrega #${issue.number}`,
        expectedHead,
      );
    } catch (err) {
      await checkHead();
      // Two passages that changed neighbouring rows of one help file do not merge as lines: put this one's rows in.
      const tables = files.map((row) => row.filename || "").filter((name) => /\.tsv$/i.test(name));
      if (!tables.length || !pull.merge_base || !marker.base) {
        throw new Error(
          `No se pudo guardar la subtarea en el borrador grupal: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      for (const filepath of tables) {
        const at = { session, owner: marker.owner, repo: marker.repo, filepath };
        const [work, ancestor] = await Promise.all([readOrNull({ ...at, branch: expectedHead ?? marker.head }), readOrNull({ ...at, branch: pull.merge_base })]);
        if (!work && expectedHead !== undefined) throw new Error(tNow("rv.reviewStale"));
        if (!work) continue;
        for (let attempt = 0; ; attempt++) {
          const trunk = await readRepoFile({ ...at, branch: marker.base });
          const content = mergeTsvRows(trunk.text, work.text, ancestor?.text ?? "");
          if (content === trunk.text) break;
          await checkHead();
          try {
            await writeRepoFile({ ...at, branch: marker.base, content, sha: trunk.sha, step: "trunk-merge", message: `TAS entrega #${issue.number}: filas de ${filepath}` });
            break;
          } catch (writeErr) {
            // Somebody else delivered in between: read the group's file again and put the rows in once more.
            if (attempt >= 2 || !(writeErr instanceof BootstrapError && (writeErr.status === 409 || writeErr.status === 422))) throw writeErr;
          }
        }
      }
      await checkHead();
      await sayLanded({ subtarea: issue.number, estado: "filas" }, () => mergedComment({ by: session.username, pr: marker.number, issue: issue.number, estado: "filas", base: marker.base }).body);
      await closePull(config, marker.owner, marker.repo, marker.number, session.token);
    }
    await archiveAndDrop();
    return { status: "merged", conflicts: [], pullUrl };
  }

  const bookRef =
    marker.base ||
    bookTrunkFromWorkHead(marker.head) ||
    bookBranchName(usfmPath.replace(/^\d+-/, "").replace(/\.usfm$/i, ""));
  const ref = refFromIssueTitle(issue.title);
  const scope = parseRefRange(ref);
  if (!scope) {
    throw new Error(
      `No se pudo leer el rango de versículos del título («${ref}»). Corrige el título de la subtarea (p. ej. «1:1–8») y vuelve a pulsar Cerrar. No se cerró.`,
    );
  }
  if (!pull.merge_base) {
    throw new Error(
      `Door43 no devolvió el punto de partida de ${draft}. Sin él no se pueden guardar los versículos en el borrador grupal sin pisar el trabajo de otras personas. No se cerró.`,
    );
  }
  const ancestor = (await readOrNull({ ...repoRef, branch: pull.merge_base }))?.text ?? "";

  let trunkSha: string | undefined;
  const previous = await loadPortionPrConflicts(session, marker, issue.number).catch(() => null);
  let postedConflicts = previous ? JSON.stringify(previous.conflicts) : "";
  const postConflicts = async (conflicts: VerseConflict[]) => {
    const key = JSON.stringify(conflicts);
    if (!conflicts.length || key === postedConflicts) return;
    await commentOnPortionPr(
      session,
      marker,
      formatVerseConflictsComment({
        issueNumber: issue.number,
        bookRef,
        trunkSha,
        book: bookCodeFromWorkHead(marker.head).toUpperCase(),
        conflicts,
      }),
    );
    postedConflicts = key;
  };

  const verses = scope.to > scope.from
    ? `${scope.chapter}:${scope.from}–${scope.to}`
    : `${scope.chapter}:${scope.from}`;
  let attempt = 0;
  const { wrote, result } = await mergeIntoTrunkWithRetry(
    {
      read: async () => {
        const file = await readRepoFile({ ...repoRef, branch: bookRef });
        trunkSha = file.sha;
        return file;
      },
      beforeWrite: async (merged) => {
        await checkHead();
        await postConflicts(merged.conflicts);
      },
      write: async (content, sha) => {
        await checkHead();
        await writeRepoFile({
          ...repoRef,
          branch: bookRef,
          content,
          sha,
          step: "trunk-merge",
          message: trunkMergeCommitMessage({
            issueNumber: issue.number,
            verses,
            translator,
            pullNumber: marker.number,
            workBranch: marker.head,
            workSha,
            archiveRef,
          }),
        });
      },
      isShaConflict: (err) =>
        err instanceof BootstrapError && (err.status === 409 || err.status === 422),
    },
    async (trunkText) => {
      const head = attempt++ === 0 ? headFile : await readHead();
      if (!head) {
        throw new Error(`${draft[0]!.toUpperCase()}${draft.slice(1)} ya no tiene ${usfmPath}. No se cerró.`);
      }
      return patchTrunkByVerse(trunkText, [head.text], { ancestor, scope });
    },
  );
  await checkHead();
  if (!wrote) await postConflicts(result.conflicts);

  try {
    await ensureArchiveRef(config, marker.owner, marker.repo, archiveRef, workSha, session.token);
  } catch (err) {
    throw new Error(
      `No se pudo guardar una copia de ${draft} en ${marker.owner}/${marker.repo} (${
        err instanceof Error ? err.message : String(err)
      }). Sin ella, esa versión se perdería al borrar el borrador. No se cerró.`,
    );
  }

  if (wrote || !pullClosed) {
    const estado = wrote ? "fusionados" : "ya-estaban";
    await sayLanded({ subtarea: issue.number, estado, versos: verses }, () =>
      mergedComment({ by: session.username, pr: marker.number, issue: issue.number, estado, verses, base: bookRef, head: marker.head, workSha, archiveRef }).body,
    );
  }
  if (!pullClosed) {
    await closePull(config, marker.owner, marker.repo, marker.number, session.token);
  }
  await dropWorkBranch();
  return { status: "verses", conflicts: result.conflicts, pullUrl };
}

/** Owner, repository and book of each resource a subtarea works on. */
async function contentPlaces(params: EnsurePortionPrParams): Promise<{ book: string; places: { owner: string; repo: string; resource: string }[] }> {
  const { session, pmOrg, lang, contentOrg, board, issue } = params;
  const ctx = buildSolverLaunchContext({ username: session.username, lang, pmOrg, contentOrg, board, issue });
  const owner = (contentOrg || ctx?.contentOrg || "").trim();
  const book = ctx?.book || ctx?.projectId || "";
  const task = board.teams.find((row) => row.id === issueTaskId(issue));
  if (!owner || !book || !task) return { book, places: [] };
  const pmConfig = await loadPmConfig(session, pmOrg);
  const places: { owner: string; repo: string; resource: string }[] = [];
  for (const resource of new Set(task.rules.map((rule) => rule.resource.toLowerCase()))) {
    if (!(SCOPE_KEYS as string[]).includes(resource)) continue;
    const repo = resolveResourceRepo(resource as ScopeKey, lang, pmConfig);
    if (repo && !places.some((place) => place.repo === repo)) places.push({ owner, repo, resource });
  }
  return { book, places };
}

/**
 * A subtarea that works on the group's draft (a group reading, refining, harmonizing) has no work branch to keep:
 * its archive is the draft as it stood when the subtarea closed, in each repository it works on. Returns the
 * repositories that got the tag. Nothing here may stop the subtarea from closing: a missing tag only leaves that
 * subtarea out of «what changed».
 */
export async function archiveSharedDraft(params: EnsurePortionPrParams): Promise<string[]> {
  const { session, board, issue } = params;
  if (taskHasOwnDraft(board.teams, issueTaskId(issue))) return [];
  const { book, places } = await contentPlaces(params);
  const config = dcsConfig(session.host);
  const archive = archiveRefName(book, issue.number);
  const tagged: string[] = [];
  for (const place of places) {
    try {
      const source = draftTaskId(board.teams, place.resource);
      if (!source) continue;
      let tip: string | null = null;
      for (const branch of groupDraftBranchNames(book, source)) {
        tip = await getBranchSha(config, place.owner, place.repo, branch, session.token);
        if (tip) break;
      }
      if (!tip) continue;
      await ensureArchiveRef(config, place.owner, place.repo, archive, tip, session.token);
      tagged.push(`${place.owner}/${place.repo}`);
    } catch {
      /* the subtarea closes all the same */
    }
  }
  return tagged;
}

/**
 * A subtarea given back before any review was opened leaves the work branch of whoever had it. Whoever takes it
 * next starts from the group's draft on a branch of their own, so this one is only clutter: what it had is kept
 * under the archive tag and the branch goes. Returns whether a branch was removed.
 */
export async function retireReleasedWork(params: EnsurePortionPrParams & { username: string }): Promise<boolean> {
  const { session, board, issue } = params;
  if (!taskHasOwnDraft(board.teams, issueTaskId(issue)) || parsePortionPrMarker(issue.body)) return false;
  const { book, places } = await contentPlaces(params);
  const config = dcsConfig(session.host);
  const archive = archiveRefName(book, issue.number);
  const branch = portionPrBranchName({ book, username: params.username, taskId: issueTaskId(issue), issueNumber: issue.number });
  let removed = false;
  for (const place of places) {
    const tip = await getBranchSha(config, place.owner, place.repo, branch, session.token);
    if (!tip) continue;
    await ensureArchiveRef(config, place.owner, place.repo, archive, tip, session.token);
    if (await deleteArchivedWorkBranch(config, place.owner, place.repo, branch, archive, session.token)) removed = true;
  }
  return removed;
}

export async function getPmIssue(
  session: GtSession,
  pmOrg: string,
  issueNumber: number,
): Promise<DcsIssue> {
  return getIssue(
    dcsConfig(session.host),
    pmOrg,
    PM_REPO_NAME,
    issueNumber,
    session.token,
  );
}

/**
 * Whether a stored PR marker is this person's review of the subtarea:
 * - `live`: it is;
 * - `another`: it is the review of this same subtarea by someone else (its author, seen by a reviewer who opened it);
 * - `unsure`: Door43 could not be asked;
 * - `gone`: Door43 says the branch or the pull is not there, or the pull is another branch's.
 *
 * Only `gone` may take the marker off the issue. It is the one thread to the reviewers' comments: losing it because
 * the reviewer opened the author's task, or on a passing error, left the author without the comments and unable to
 * hand the draft in again (#86).
 */
type MarkerState = "live" | "another" | "unsure" | "gone";

async function portionPrMarkerState(
  session: GtSession,
  marker: PortionPrMarker,
  workBranch: string,
  owned: { book: string; username: string; taskId: string; issueNumber: number },
): Promise<MarkerState> {
  if (!portionPrHeadMatchesWork(marker.head, workBranch, owned)) {
    return isWorkBranchOfAnother(marker.head, owned) ? "another" : "gone";
  }
  const config = dcsConfig(session.host);
  let headExists: boolean;
  try {
    headExists = await branchExists(config, marker.owner, marker.repo, marker.head, session.token);
  } catch {
    return "unsure";
  }
  if (!headExists) return "gone";
  try {
    const pull = await getPull(config, marker.owner, marker.repo, marker.number, session.token);
    const pullHead = pull.head?.ref || marker.head;
    return portionPrHeadMatchesWork(pullHead, workBranch, owned) ? "live" : "gone";
  } catch (err) {
    return err instanceof DcsApiError && err.status === 404 ? "gone" : "unsure";
  }
}

/**
 * Ver PR only when the stored PR head still exists and matches this
 * subtarea's current work branch (or a remapped `w/` leftover).
 * Drops the issue marker when the PR is gone or orphaned. Someone else's review of the subtarea is neither shown
 * (the editor would read and write the author's branch) nor dropped; nor is a marker Door43 could not be asked about.
 */
export async function resolveVisiblePortionPr(params: {
  session: GtSession;
  pmOrg: string;
  issue: DcsIssue;
  workBranch: string;
  username?: string;
  book?: string;
  taskId?: string;
}): Promise<{ marker: PortionPrMarker | null; issue: DcsIssue; dropped: boolean }> {
  const { session, pmOrg, workBranch } = params;
  let { issue } = params;
  const marker = parsePortionPrMarker(issue.body);
  if (!marker) return { marker: null, issue, dropped: false };
  const owned = {
    book: params.book || bookCodeFromWorkHead(marker.head) || "book",
    username: params.username || session.username,
    taskId: params.taskId || "",
    issueNumber: issue.number,
  };
  const state = await portionPrMarkerState(session, marker, workBranch, owned);
  if (state === "live" || state === "unsure") return { marker, issue, dropped: false };
  if (state === "another") return { marker: null, issue, dropped: false };
  try {
    issue = await unlinkPortionPrMarker(session, pmOrg, issue);
    return { marker: null, issue, dropped: true };
  } catch {
    return { marker: null, issue, dropped: true };
  }
}

/**
 * Close this subtarea's open PR (legacy or remapped `w/` head) and
 * always drop the issue marker so Ver PR cannot keep an antique URL.
 */
export async function closeOwnedPortionPrIfSafe(params: {
  session: GtSession;
  pmOrg: string;
  issueNumber: number;
  owner: string;
  repo: string;
  workBranch: string;
  bookBranch?: string;
  username?: string;
  book?: string;
  taskId?: string;
}): Promise<{ closed: boolean; unlinked: boolean }> {
  const { session, pmOrg, issueNumber, owner, repo, workBranch } = params;
  const config = dcsConfig(session.host);
  let issue: DcsIssue;
  try {
    issue = await getPmIssue(session, pmOrg, issueNumber);
  } catch {
    return { closed: false, unlinked: false };
  }

  const marker = parsePortionPrMarker(issue.body);
  const ownedParams =
    params.book && params.taskId
      ? {
          book: params.book,
          username: params.username || session.username,
          taskId: params.taskId,
          issueNumber,
        }
      : null;
  const headIsOurs = (head: string | undefined) => {
    const name = (head || "").trim();
    if (!name) return false;
    if (name === workBranch) return true;
    if (ownedParams && isOwnedWorkBranch(name, ownedParams)) return true;
    return ownedParams ? portionPrHeadMatchesWork(name, workBranch, ownedParams) : false;
  };
  let pull: DcsPull | null = null;
  const pullOwner = marker?.owner || owner;
  const pullRepo = marker?.repo || repo;
  if (marker) {
    try {
      pull = await getPull(config, pullOwner, pullRepo, marker.number, session.token);
    } catch {
      pull = null;
    }
  }
  if (!pull && params.bookBranch) {
    pull = await getPullByBranches(
      config,
      owner,
      repo,
      params.bookBranch,
      workBranch,
      session.token,
    ).catch(() => null);
    if (pull && !headIsOurs(pull.head?.ref)) pull = null;
  }

  let closed = false;
  const canClose =
    pull
    && !pull.merged
    && (pull.state ?? "").toLowerCase() === "open"
    && (headIsOurs(pull.head?.ref) || Boolean(marker));
  if (canClose && pull) {
    try {
      await closePull(config, pullOwner, pullRepo, pull.number, session.token);
      closed = true;
    } catch (err) {
      const status = err instanceof DcsApiError ? err.status : undefined;
      throw new BootstrapError(
        err instanceof Error ? err.message : String(err),
        "pr-close",
        status,
        err,
      );
    }
  }

  if (!marker) return { closed, unlinked: false };

  try {
    const next = await unlinkPortionPrMarker(session, pmOrg, issue);
    // Taken away here: the body read again may differ for other reasons (progress saved meanwhile).
    const unlinked = Boolean(parsePortionPrMarker(issue.body)) && !parsePortionPrMarker(next.body);
    return { closed, unlinked };
  } catch (err) {
    const status = err instanceof DcsApiError ? err.status : undefined;
    throw new BootstrapError(
      err instanceof Error ? err.message : String(err),
      "pr-close",
      status,
      err,
    );
  }
}

type OwnBranchParams = {
  session: GtSession;
  owner: string;
  repo: string;
  filepath: string;
  branch: string;
  book: string;
  resource?: string;
  taskId?: string;
  phaseSlug?: string;
  username?: string;
  issueNumber?: number;
};

/**
 * Makes sure the subtarea's own branch is there, as a save would, without writing anything. `created`: it was not
 * there and was cut from the group's draft now. `restored`: it was listed with no commit and made again.
 */
export async function prepareOwnBranch(params: OwnBranchParams): Promise<{ branch: string; created: boolean; restored: boolean }> {
  const task = await ensureTaskBranchFromBook({
    session: params.session,
    owner: params.owner,
    repo: params.repo,
    book: params.book,
    resource: params.resource,
    taskId: params.taskId,
    phaseSlug: params.phaseSlug,
    filepath: params.filepath,
    taskBranch: params.branch,
    username: params.username,
    issueNumber: params.issueNumber,
  });
  return { branch: task.workBranch, created: task.created, restored: Boolean(task.restored) };
}

/**
 * Write a text file onto the subtarea branch (creates the branch if needed). `prepared`: the branch was made sure
 * of already (`prepareOwnBranch`), and is written as it is. `mustCreate`: see `writeRepoFile`.
 */
export async function saveTextOnPortionBranch(params: {
  session: GtSession;
  owner: string;
  repo: string;
  filepath: string;
  content: string;
  message: string;
  branch: string;
  sha?: string;
  book?: string;
  resource?: string;
  taskId?: string;
  phaseSlug?: string;
  username?: string;
  issueNumber?: number;
  prepared?: { branch: string };
  mustCreate?: boolean;
}): Promise<{ sha?: string; commitSha?: string; branch: string; restored?: boolean }> {
  if (params.prepared) {
    const branch = params.prepared.branch;
    const saved = await writeRepoFile({
      session: params.session,
      owner: params.owner,
      repo: params.repo,
      filepath: params.filepath,
      branch,
      content: params.content,
      message: params.message,
      sha: params.sha,
      mustCreate: params.mustCreate,
    });
    return { sha: saved.sha, commitSha: saved.commitSha, branch };
  }
  return saveUsfmOnPortionBranch(params);
}

/** Write USFM onto the subtarea branch (creates the branch from the book base). */
export async function saveUsfmOnPortionBranch(params: {
  session: GtSession;
  owner: string;
  repo: string;
  filepath: string;
  content: string;
  message: string;
  branch: string;
  sha?: string;
  book?: string;
  resource?: string;
  taskId?: string;
  phaseSlug?: string;
  username?: string;
  issueNumber?: number;
  mustCreate?: boolean;
}): Promise<{ sha?: string; commitSha?: string; branch: string; restored?: boolean }> {
  let branch = params.branch;
  let restored = false;
  if (params.book) {
    const task = await ensureTaskBranchFromBook({
      session: params.session,
      owner: params.owner,
      repo: params.repo,
      book: params.book,
      resource: params.resource,
      taskId: params.taskId,
      phaseSlug: params.phaseSlug,
      filepath: params.filepath,
      taskBranch: params.branch,
      username: params.username,
      issueNumber: params.issueNumber,
    });
    branch = task.workBranch;
    restored = Boolean(task.restored);
  } else {
    const config = dcsConfig(params.session.host);
    await ensureBranchFromDefault(
      config,
      params.owner,
      params.repo,
      params.branch,
      params.session.token,
    );
  }
  const saved = await writeRepoFile({
    session: params.session,
    owner: params.owner,
    repo: params.repo,
    filepath: params.filepath,
    branch,
    content: params.content,
    message: params.message,
    sha: params.sha,
    mustCreate: params.mustCreate,
  });
  return { sha: saved.sha, commitSha: saved.commitSha, branch, ...(restored ? { restored: true } : {}) };
}
