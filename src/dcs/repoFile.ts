import {
  createOrgRepo,
  createOrUpdateContents,
  DcsApiError,
  getContents,
  getRawContent,
  getRepo,
  type CreateOrUpdateContentsResponse,
} from "@ip-lms/dcs-client";
import { dcsConfig } from "./config";
import type { GtSession } from "./auth";
import { branchExists } from "./pulls";
import { isSessionExpiredError } from "./sessionExpiry";
import { isInactiveAccount, isNetworkError } from "./userError";
import { tNow, type MessageKey } from "../i18n/messages";

export type RepoFileRef = {
  session: GtSession;
  owner: string;
  repo: string;
  filepath: string;
  branch?: string;
};

export type BootstrapStep =
  | "repo"
  | "default-branch"
  | "book-branch"
  | "file-create"
  | "file-copy"
  | "task-branch"
  | "pr-close"
  | "work-branch-delete"
  | "trunk-merge"
  | "principal-pass";

export class BootstrapError extends Error {
  constructor(
    message: string,
    public readonly step: BootstrapStep,
    public readonly status?: number,
    public readonly cause?: unknown,
    public readonly ref?: string,
    public readonly creatingRepo = false,
  ) {
    super(message);
    this.name = "BootstrapError";
  }
}

function statusSuffix(status?: number): string {
  return status != null ? ` (HTTP ${status})` : "";
}

const preparationMessages: Record<BootstrapStep, MessageKey> = {
  repo: "err.openProject",
  "default-branch": "err.mainDraft",
  "book-branch": "err.groupDraft",
  "file-create": "err.createDraft",
  "file-copy": "err.copyDraft",
  "task-branch": "err.taskDraft",
  "pr-close": "err.closeReview",
  "work-branch-delete": "err.removeDraft",
  "trunk-merge": "err.saveGroup",
  "principal-pass": "err.saveMain",
};

export function explainRepoFileError(
  err: unknown,
  ctx: { owner: string; repo: string; filepath: string; branch?: string; creating?: boolean },
): string {
  // Keep diagnostics on the original error. Paths, branch names and server replies
  // are not safe fallback text, even when a write has already wrapped the failure.
  const status = writeRefusedStatus(err);
  if (isNetworkError(err)) return tNow("err.network");
  if (isSessionExpiredError(err) || status === 401) return tNow("signIn.expired");
  if (isInactiveAccount(err)) return tNow("err.notActivated");
  if (status === 403) return tNow("err.forbidden");
  if (status === 429) return tNow("err.busy");
  if (err instanceof BootstrapError) {
    if (err.step === "repo" && status === 404) return tNow("err.missingProject");
    return tNow(preparationMessages[err.step]);
  }
  if (status === 404) return tNow(ctx.creating ? "err.createDraft" : "err.missingDraft");
  if (status === 409 || status === 422) return tNow("err.draftChanged");
  if (status && status >= 500) return tNow("err.server");
  if (err instanceof Error && err.message === tNow("se.timeout")) return tNow("se.timeout");
  return tNow("err.saveFailed");
}

export async function assertRepoExists(
  session: GtSession,
  owner: string,
  repo: string,
): Promise<void> {
  const config = dcsConfig(session.host);
  try {
    await getRepo(config, owner, repo, session.token);
  } catch (err) {
    if (err instanceof DcsApiError && err.status === 404) {
      throw new BootstrapError(
        `El repositorio ${owner}/${repo} no existe.`,
        "repo",
        404,
        err,
      );
    }
    if (err instanceof DcsApiError && (err.status === 401 || err.status === 403)) {
      throw new BootstrapError(
        `Sin permiso para acceder a ${owner}/${repo}.`,
        "repo",
        err.status,
        err,
      );
    }
    throw err;
  }
}

/**
 * Same pattern as `ensurePmRepo`: get the repo, and if the org exists but
 * the repo does not, create it with `auto_init` so the default branch has a SHA.
 */
export async function ensureContentRepo(
  session: GtSession,
  owner: string,
  repo: string,
): Promise<{ created: boolean }> {
  const config = dcsConfig(session.host);
  try {
    await getRepo(config, owner, repo, session.token);
    return { created: false };
  } catch (err) {
    if (err instanceof DcsApiError && (err.status === 401 || err.status === 403)) {
      throw new BootstrapError(
        `Sin permiso para acceder a ${owner}/${repo}.`,
        "repo",
        err.status,
        err,
      );
    }
    if (!(err instanceof DcsApiError) || err.status !== 404) throw err;
  }
  try {
    await createOrgRepo(config, owner, {
      name: repo,
      description: `TAS · ${repo}`,
      private: false,
      auto_init: true,
      token: session.token,
    });
    return { created: true };
  } catch (err) {
    const status = err instanceof DcsApiError ? err.status : undefined;
    if (status === 401 || status === 403) {
      throw new BootstrapError(
        `Sin permiso para crear ${owner}/${repo}.`,
        "repo",
        status,
        err,
        undefined,
        true,
      );
    }
    throw new BootstrapError(
      `No se pudo crear el repositorio ${owner}/${repo}${statusSuffix(status)}.`,
      "repo",
      status,
      err,
    );
  }
}

/** Fields DCS sends on the Contents API that `@ip-lms/dcs-client` does not type. */
type ContentsServerDates = { last_committer_date?: string };
type FileCommitServerDates = { committer?: { date?: string }; created?: string };

function serverDate(value: unknown): string | undefined {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : undefined;
}

/** `lastCommitAt`: Door43 committer date of the file's last commit on `branch`. */
export async function readRepoFile(
  params: RepoFileRef,
): Promise<{ text: string; sha?: string; lastCommitAt?: string }> {
  const config = dcsConfig(params.session.host);
  const meta = await getContents(config, params.owner, params.repo, params.filepath, {
    token: params.session.token,
    ref: params.branch,
  });
  if (Array.isArray(meta)) {
    throw new Error(`«${params.filepath}» es un directorio, no un archivo.`);
  }
  const text = await getRawContent(config, params.owner, params.repo, params.filepath, {
    token: params.session.token,
    ref: params.branch,
  });
  const lastCommitAt = serverDate((meta as ContentsServerDates).last_committer_date);
  return { text, sha: meta.sha, ...(lastCommitAt ? { lastCommitAt } : {}) };
}

function savedResult(saved: CreateOrUpdateContentsResponse): { sha?: string; commitSha?: string; commitAt?: string } {
  const commit = saved.commit as (CreateOrUpdateContentsResponse["commit"] & FileCommitServerDates) | undefined;
  const commitAt = serverDate(commit?.committer?.date) ?? serverDate(commit?.created);
  return { sha: saved.content?.sha, commitSha: commit?.sha, ...(commitAt ? { commitAt } : {}) };
}

export async function writeRepoFile(params: RepoFileRef & {
  content: string;
  message: string;
  sha?: string;
  newBranch?: string;
  step?: BootstrapStep;
  /**
   * Only create: the caller read the branch and found no such file. Neither looks one up nor retries with the sha
   * it finds, so a file that appeared meanwhile is refused instead of written over.
   */
  mustCreate?: boolean;
}): Promise<{ sha?: string; commitSha?: string; commitAt?: string }> {
  const { session, owner, repo, filepath, content, message } = params;
  const branch = params.branch;
  const config = dcsConfig(session.host);
  let sha = params.mustCreate ? undefined : params.sha;
  if (!sha && !params.mustCreate) {
    try {
      const existing = await getContents(config, owner, repo, filepath, {
        token: session.token,
        ref: branch,
      });
      if (!Array.isArray(existing) && existing.sha) sha = existing.sha;
    } catch (err) {
      if (!(err instanceof DcsApiError) || err.status !== 404) {
        throw wrapWriteError(err, { owner, repo, filepath, branch, creating: false, step: params.step });
      }
      sha = undefined;
    }
  }
  try {
    const saved: CreateOrUpdateContentsResponse = await createOrUpdateContents(
      config,
      owner,
      repo,
      filepath,
      { content, message, sha, branch, new_branch: params.newBranch, token: session.token },
    );
    return savedResult(saved);
  } catch (err) {
    if (err instanceof DcsApiError && (err.status === 409 || err.status === 422) && !params.sha && !params.mustCreate) {
      try {
        const again = await getContents(config, owner, repo, filepath, {
          token: session.token,
          ref: branch,
        });
        if (!Array.isArray(again) && again.sha) {
          const saved = await createOrUpdateContents(config, owner, repo, filepath, {
            content,
            message,
            sha: again.sha,
            branch,
            token: session.token,
          });
          return savedResult(saved);
        }
      } catch {
        /* fall through */
      }
    }
    if (err instanceof DcsApiError && err.status === 404 && !sha && branch) {
      const exists = await branchExists(config, owner, repo, branch, session.token).catch(() => false);
      if (!exists) {
        const missingStep: BootstrapStep =
          params.step === "file-create" || params.step === "file-copy" || params.step === "book-branch"
            ? "book-branch"
            : params.step || "task-branch";
        throw new BootstrapError(
          `Falta el borrador «${branch}»; no se puede crear el archivo ahí.`,
          missingStep,
          404,
          err,
          branch,
        );
      }
    }
    throw wrapWriteError(err, {
      owner,
      repo,
      filepath,
      branch,
      creating: !sha,
      step: params.step || (sha ? undefined : "file-create"),
    });
  }
}

function wrapWriteError(
  err: unknown,
  ctx: {
    owner: string;
    repo: string;
    filepath: string;
    branch?: string;
    creating?: boolean;
    step?: BootstrapStep;
  },
): Error {
  if (err instanceof BootstrapError) return err;
  const status = err instanceof DcsApiError ? err.status : undefined;
  if (ctx.step) {
    return new BootstrapError(
      explainRepoFileError(err, ctx),
      ctx.step,
      status,
      err,
      ctx.branch,
    );
  }
  return new Error(explainRepoFileError(err, ctx), { cause: err });
}

/**
 * The status Door43 refused a write with, through the wrapping `writeRepoFile` gives its errors: 409 or 422 when
 * the sha sent is not the file's (or a file to create is there already).
 */
export function writeRefusedStatus(err: unknown, depth = 0): number | undefined {
  if (depth > 4) return undefined;
  if (err instanceof DcsApiError) return err.status;
  if (err instanceof BootstrapError) return err.status ?? writeRefusedStatus(err.cause, depth + 1);
  if (err instanceof Error && err.cause) return writeRefusedStatus(err.cause, depth + 1);
  return undefined;
}
