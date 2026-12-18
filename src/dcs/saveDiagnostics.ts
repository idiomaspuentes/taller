import { scopeKey } from "../domain/scope";
import { writeRefusedStatus } from "./repoFile";
import { isNetworkError } from "./userError";
import { isSessionExpiredError } from "./sessionExpiry";

const editors = ["tpl", "tps", "helps", "notes", "questions", "scripture"] as const;
const triggers = ["auto", "manual", "leave", "finish", "local"] as const;
const causes = ["network", "conflict", "rejected", "session", "permission", "server", "storage", "other"] as const;
export type SaveTrigger = Exclude<typeof triggers[number], "local">;
export type SaveEditor = typeof editors[number];
export type SaveFailureRecord = {
  at: number;
  editor: SaveEditor;
  trigger: typeof triggers[number];
  reason: typeof causes[number];
  status: number | null;
  online: boolean | null;
  localCopy: boolean;
  elapsedMs: number;
};

const limit = 20;
const key = () => "taller:" + scopeKey() + "save-failures:v1";
const fallback = new Map<string, SaveFailureRecord[]>();

// Rebuild the allowlist on both write and read. Stored JSON is untrusted, including when exported.
function safe(value: unknown): SaveFailureRecord | null {
  if (!value || typeof value !== "object") return null;
  const { at, editor, trigger, reason, status, online, localCopy, elapsedMs } = value as SaveFailureRecord;
  if (!Number.isSafeInteger(at) || at < 0 || at > 8640000000000000 ||
      !editors.includes(editor) || !triggers.includes(trigger) || !causes.includes(reason) ||
      (status !== null && (!Number.isInteger(status) || status < 100 || status > 599)) ||
      (online !== null && typeof online !== "boolean") || typeof localCopy !== "boolean" ||
      !Number.isSafeInteger(elapsedMs) || elapsedMs < 0) return null;
  return { at, editor, trigger, reason, status, online, localCopy, elapsedMs };
}

export function saveFailures(): SaveFailureRecord[] {
  const memory = fallback.get(key());
  if (memory) return memory.slice();
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key()) || "[]");
    return Array.isArray(stored) ? stored.slice(0, limit).map(safe).filter((row): row is SaveFailureRecord => !!row) : [];
  } catch {
    return [];
  }
}

export function clearSaveFailures(): boolean {
  fallback.delete(key());
  try {
    localStorage.removeItem(key());
    return true;
  } catch {
    return false;
  }
}

// No string from the error, server, editor content or launch context crosses the storage boundary.
export function recordSaveFailure(editor: SaveEditor, trigger: SaveFailureRecord["trigger"], localCopy: boolean,
  started: number, error?: unknown, conflict = false): void {
  try {
    const at = Date.now();
    const code = writeRefusedStatus(error);
    const status = code && code >= 100 && code <= 599 ? code : null;
    const reason = trigger === "local" ? "storage" : conflict || status === 409 ? "conflict"
      : status === 422 ? "rejected" : status === 401 || isSessionExpiredError(error) ? "session"
      : status === 403 ? "permission" : status && status >= 500 ? "server"
      : isNetworkError(error) ? "network" : "other";
    const row = safe({ at, editor, trigger, reason, status, localCopy,
      online: typeof navigator === "undefined" ? null : navigator.onLine ?? null,
      elapsedMs: Math.max(0, at - started) });
    if (!row) return;
    const rows = [row, ...saveFailures()].slice(0, limit);
    try {
      localStorage.setItem(key(), JSON.stringify(rows));
      fallback.delete(key());
    } catch {
      // Even a full or blocked store should leave diagnostics available in the open page.
      fallback.set(key(), rows);
    }
  } catch {
    // Diagnostics must never interfere with saving or recovering the draft.
  }
}
