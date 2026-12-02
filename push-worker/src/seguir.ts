/**
 * «Continúa donde lo dejaste» (see `src/domain/continueTask.ts`): the subtarea each person opened last, from any
 * device, kept one key per person. The app tells it when a tool opens (and when «Mis tareas» finds it is no longer
 * the one to go on with); `#/seguir` asks for it; the daily round names it in its notice.
 *
 * The name the notice says is made here from the subtarea itself, read from Door43 with the token of whoever reports
 * it (who must be able to read it), never from words the app sends. One write each time the task changes.
 */
import { subtaskName, type NoticeIssue } from "../../src/domain/noticeText";
import { cleanOpened, type LastOpened } from "../../src/domain/lastOpened";
import type { FetchFn } from "./env";

export const seguirKey = (host: string, login: string) => `s:${host}:${login.toLowerCase()}`;

/**
 * How long a task is named as «left unfinished»: a week after it was last opened. Older, the person likely did it
 * elsewhere or it changed hands, and only «Mis tareas» read again could say; the reminder of always says it better.
 * The key itself goes after two weeks, as the reminder's counts are no longer trusted then either.
 */
export const TASK_FRESH_MS = 7 * 24 * 3600 * 1000;
const TASK_KEPT_S = 14 * 24 * 3600;

/** Whether a kept task may still be named in a notice. */
export const taskFresh = (task: { at: number }, now: number): boolean => now - task.at <= TASK_FRESH_MS;

/** What is kept: the record, and the subtarea's name in each language a device may ask for. */
export type KeptTask = LastOpened & { names: { es: string; pt: string } };

export async function readTask(kv: KVNamespace, host: string, login: string): Promise<KeptTask | null> {
  try {
    const kept = JSON.parse((await kv.get(seguirKey(host, login))) ?? "null") as KeptTask | null;
    const clean = cleanOpened(kept);
    return clean && kept?.names?.es ? { ...clean, names: { es: String(kept.names.es), pt: String(kept.names.pt || kept.names.es) } } : null;
  } catch {
    return null;
  }
}

/**
 * Keep what the app reports: a subtarea (read once from Door43 to name it, and to know the person can read it), or
 * nothing left to go on with (`issue: 0`), which forgets it. Returns what is kept now, or "unreadable".
 */
export async function keepTask(kv: KVNamespace, fetchFn: FetchFn, host: string, login: string, token: string, raw: unknown, now: number): Promise<KeptTask | null | "unreadable"> {
  const body = raw as { issue?: unknown } | null;
  if (body && Number(body.issue) === 0) {
    await kv.delete(seguirKey(host, login));
    return null;
  }
  // When it was opened: now, for a tool that opens; for a task «Mis tareas» found instead, the time the app gives
  // (when it was opened, or last touched), never later than now. Re-stamped as now, a task untouched for ten days
  // would be named as «left unfinished» for another week.
  const given = Number((body as { at?: unknown } | null)?.at);
  const opened = cleanOpened({ ...(body as object), at: Number.isFinite(given) && given > 0 ? Math.min(given, now) : now });
  if (!opened) return "unreadable";
  const res = await fetchFn(`${host}/api/v1/repos/${opened.org}/${opened.repo}/issues/${opened.issue}`, { headers: { Authorization: `token ${token}`, "User-Agent": "tas-push/0.1" } }).catch(() => null);
  if (!res?.ok) return "unreadable";
  const issue = (await res.json().catch(() => null)) as NoticeIssue | null;
  if (!issue) return "unreadable";
  const kept: KeptTask = { ...opened, names: { es: subtaskName(issue, "es"), pt: subtaskName(issue, "pt") } };
  await kv.put(seguirKey(host, login), JSON.stringify(kept), { expirationTtl: TASK_KEPT_S });
  return kept;
}
