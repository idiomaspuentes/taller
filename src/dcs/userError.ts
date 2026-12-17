import { tNow } from "../i18n/messages";
import { Door43UnreachableError, isSessionExpiredError } from "./sessionExpiry";
import { isAlreadyTaken } from "../domain/takeFree";

type ApiError = { name?: unknown; status?: unknown; body?: unknown; message?: unknown };

export function isInactiveAccount(err: unknown, depth = 0): boolean {
  if (!err || typeof err !== "object" || depth > 4) return false;
  const e = err as ApiError & { cause?: unknown };
  const message = (e.body as { message?: unknown } | undefined)?.message;
  if (e.name === "DcsApiError" && typeof message === "string" && /not activated/i.test(message)) return true;
  return isInactiveAccount(e.cause, depth + 1);
}

/**
 * What to tell a person when something failed. A refusal from Door43 arrives as «DCS request failed: GET … -> 403»,
 * which says nothing to whoever is translating; the common ones are put in their words here. Anything else keeps its
 * own message, which the code that raised it already wrote for people.
 */
export function explainError(err: unknown): string {
  if (isSessionExpiredError(err)) return tNow("signIn.expired");
  // Somebody took the subtarea a moment before (`claimIssue`).
  if (isAlreadyTaken(err)) return tNow("tb.alreadyTaken").replace("{who}", `@${err.holder}`);
  if (isInactiveAccount(err)) return tNow("err.notActivated");
  const e = (err && typeof err === "object" ? err : {}) as ApiError;
  if (e.name === "DcsApiError" && typeof e.status === "number") {
    if (e.status === 403) return tNow("err.forbidden");
    if (e.status === 429) return tNow("err.busy");
    if (e.status >= 500) return tNow("err.server");
  }
  // The browser's own words when the request never got an answer.
  if (isNetworkError(err)) return tNow("err.network");
  return err instanceof Error ? err.message : String(err);
}

/**
 * Whether a request never got an answer: the browser's «Failed to fetch» (or «NetworkError…»), by itself or inside
 * the error that wrapped it on the way (`cause`). Shown as it came, it reached a translator in English (#97).
 */
export function isNetworkError(err: unknown, depth = 0): boolean {
  if (err instanceof Door43UnreachableError) return true;
  if (err instanceof TypeError && /fetch|network/i.test(err.message)) return true;
  const cause = err && typeof err === "object" ? (err as { cause?: unknown }).cause : undefined;
  return depth < 5 && cause != null && isNetworkError(cause, depth + 1);
}

/** A repository lookup can wrap the same denial as a direct file write. */
export function glossarySaveError(err: unknown) {
  if (isSessionExpiredError(err)) return "signIn.expired";
  if (isInactiveAccount(err)) return "err.notActivated";
  const e = err as (ApiError & { step?: string; creatingRepo?: boolean }) | null;
  if (e?.name === "DcsApiError" || (e?.name === "BootstrapError" && e.step === "repo")) {
    if (e.status === 401) return "signIn.expired";
    if (e.status === 403) return e.creatingRepo ? "gl.cannotCreate" : "gl.noWrite";
    if (e.status === 429) return "err.busy";
    if (typeof e.status === "number" && e.status >= 500) return "err.server";
  }
  return isNetworkError(err) ? "err.network" : undefined;
}
