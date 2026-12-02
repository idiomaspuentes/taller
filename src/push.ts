import type { GtSession } from "./dcs/auth";
import type { Ask } from "./domain/askNotices";
import { getUiLanguage, onUiLanguageChange } from "./i18n/language";
import { tNow } from "./i18n/messages";
import { dayIn, DEFAULT_REMINDER, type ReminderReport } from "./domain/reminder";
import { noteOpen, usualSlot, type OpenLog } from "./domain/usualHour";
import { cleanOpened, type LastOpened } from "./domain/lastOpened";

/**
 * Notices with the app closed (Web Push). The device subscribes with the browser's push service and
 * registers itself in the push Worker (push-worker/) with the person's Door43 token, which the Worker only uses to
 * learn who they are. Off unless `VITE_PUSH_URL` points at the Worker.
 */

export type PushState = "unsupported" | "off" | "on" | "denied";

type Subscription = { toJSON(): unknown; endpoint: string; unsubscribe(): Promise<boolean> };
type PushRegistration = {
  pushManager: { getSubscription(): Promise<Subscription | null>; subscribe(options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }): Promise<Subscription> };
};
export type PushDeps = {
  /** Address of the Worker (no trailing slash); empty = the feature is off. */
  url: string;
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  /** The state of the browser's permission. */
  permission: () => NotificationPermission | "unsupported";
  requestPermission: () => Promise<NotificationPermission>;
  registration: () => Promise<PushRegistration | null>;
};

/** The key the Worker serves comes base64url encoded; the browser wants bytes. */
export function urlBase64ToUint8Array(value: string): Uint8Array {
  const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function headers(session: Pick<GtSession, "token" | "host">): Record<string, string> {
  return { authorization: `token ${session.token}`, "x-door43-host": session.host.replace(/\/$/, ""), "content-type": "application/json" };
}

export async function pushState(deps: PushDeps): Promise<PushState> {
  if (!deps.url) return "unsupported";
  const permission = deps.permission();
  if (permission === "unsupported") return "unsupported";
  if (permission === "denied") return "denied";
  const reg = await deps.registration().catch(() => null);
  if (!reg) return "unsupported";
  return (await reg.pushManager.getSubscription().catch(() => null)) ? "on" : "off";
}

export async function enablePush(deps: PushDeps, session: Pick<GtSession, "token" | "host">): Promise<PushState> {
  if (!deps.url || deps.permission() === "unsupported") return "unsupported";
  const permission = deps.permission() === "granted" ? "granted" : await deps.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const reg = await deps.registration();
  if (!reg) return "unsupported";
  const key = (await (await deps.fetch(`${deps.url}/vapid`)).json()) as { publicKey?: string };
  if (!key.publicKey) throw new Error(tNow("push.noKey"));
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key.publicKey) });
  const res = await deps.fetch(`${deps.url}/subscribe`, { method: "POST", headers: headers(session), body: JSON.stringify({ subscription: sub.toJSON(), lang: getUiLanguage() }) });
  if (!res.ok) {
    await sub.unsubscribe().catch(() => false);
    throw new Error(tNow(res.status === 401 ? "push.noAuth" : "push.failed"));
  }
  return "on";
}

export async function disablePush(deps: PushDeps, session: Pick<GtSession, "token" | "host">): Promise<PushState> {
  const reg = await deps.registration().catch(() => null);
  const sub = await reg?.pushManager.getSubscription().catch(() => null);
  if (sub) {
    await deps.fetch(`${deps.url}/subscribe`, { method: "DELETE", headers: headers(session), body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => undefined);
    await sub.unsubscribe().catch(() => false);
  }
  return "off";
}

/**
 * Tell the Worker the language this device reads in, when it is already subscribed: notices are worded for each
 * device. Called when the app opens and when the person changes the language.
 */
export async function syncPushLanguage(deps: PushDeps, session: Pick<GtSession, "token" | "host">): Promise<void> {
  if (!deps.url || deps.permission() !== "granted") return;
  const reg = await deps.registration().catch(() => null);
  const sub = await reg?.pushManager.getSubscription().catch(() => null);
  if (!sub) return;
  await deps.fetch(`${deps.url}/subscribe`, { method: "POST", headers: headers(session), body: JSON.stringify({ subscription: sub.toJSON(), lang: getUiLanguage() }) }).catch(() => undefined);
}

/** Keep the Worker told of this device's language for as long as the session lasts; returns how to stop. */
export function keepPushLanguage(session: Pick<GtSession, "token" | "host">): () => void {
  const deps = browserPushDeps();
  void syncPushLanguage(deps, session);
  return onUiLanguageChange(() => void syncPushLanguage(deps, session));
}

// ---- the daily reminder (see domain/reminder.ts) ----

/**
 * Whether this person wants the daily reminder, and when: at the half hour they usually come in (`auto`, learned
 * on the device), or at an hour they chose. Kept on the device, told to the Worker.
 */
export type ReminderPrefs = { on: boolean; hour: number; auto: boolean };
const PREFS_KEY = "taller-reminder";
const SENT_KEY = "taller-reminder-sent";

function readLocal<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}
function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* a private window: the reminder keeps the hour it had, and the report goes again next time */
  }
}

export function reminderPrefs(): ReminderPrefs {
  const kept = readLocal<Partial<ReminderPrefs>>(PREFS_KEY);
  const hour = Number(kept?.hour);
  const fine = Number.isInteger(hour) && hour >= 0 && hour <= 23;
  // An hour somebody chose before Taller learned hours stays theirs; whoever never chose one gets the usual one.
  const auto = typeof kept?.auto === "boolean" ? kept.auto : !(fine && hour !== DEFAULT_REMINDER.hour);
  return { on: kept?.on !== false, hour: fine ? hour : DEFAULT_REMINDER.hour, auto };
}

// ---- the usual hour (see domain/usualHour.ts): kept on this device, only its result is told ----

const OPENS_KEY = "taller-opens";

/** Note that Taller is open now (on coming in and each time it is shown again). */
export function noteAppOpen(now = Date.now()): void {
  const log = readLocal<OpenLog>(OPENS_KEY) ?? {};
  const next = noteOpen(log && typeof log === "object" ? log : {}, now, deviceZone());
  if (JSON.stringify(next) !== JSON.stringify(log)) writeLocal(OPENS_KEY, next);
}

/** The half hour this person usually comes in, once this device has seen enough days; else null. */
export const usualSlotHere = (): number | null => usualSlot(readLocal<OpenLog>(OPENS_KEY) ?? {});

/** The device's time zone, as the clock names it. */
export const deviceZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/**
 * Tell the Worker what «Mis tareas» shows now: how many tasks are the person's and how many are free, with the
 * device's zone and the reminder hour. Only from a device that receives notices, and only when something is new
 * (another day, other counts, another hour): each report is a write, and the free plan allows a thousand a day.
 * `counts` left out: the last ones told, with new preferences.
 */
export async function reportReminder(deps: PushDeps, session: Pick<GtSession, "token" | "host" | "username">, counts?: { mine: number; free: number }, now = Date.now()): Promise<void> {
  if (!deps.url || deps.permission() !== "granted") return;
  const reg = await deps.registration().catch(() => null);
  if (!(await reg?.pushManager.getSubscription().catch(() => null))) return;
  const who = `${session.username.toLowerCase()}@${session.host}`;
  const last = readLocal<{ who: string; day: string; report: ReminderReport }>(SENT_KEY);
  const known = last?.who === who ? last.report : null;
  const base = counts ?? (known ? { mine: known.mine, free: known.free } : null);
  if (!base) return;
  const prefs = reminderPrefs();
  const usual = usualSlotHere();
  const report: ReminderReport = { ...base, tz: deviceZone(), on: prefs.on, hour: prefs.hour, ...(prefs.auto ? { auto: true } : {}), ...(usual !== null ? { usual } : {}) };
  const day = dayIn(now, report.tz);
  if (known && last?.day === day && JSON.stringify(known) === JSON.stringify(report)) return;
  const res = await deps.fetch(`${deps.url}/remind`, { method: "POST", headers: headers(session), body: JSON.stringify(report) }).catch(() => null);
  if (res?.ok) writeLocal(SENT_KEY, { who, day, report });
}

/** Keep the new preferences and tell the Worker at once. */
export async function setReminderPrefs(prefs: ReminderPrefs, session: Pick<GtSession, "token" | "host" | "username">, deps: PushDeps = browserPushDeps()): Promise<void> {
  writeLocal(PREFS_KEY, prefs);
  await reportReminder(deps, session);
}

// ---- «Continúa donde lo dejaste» (see domain/continueTask.ts) ----

const lastKey = (session: Pick<GtSession, "host" | "username">) => `taller-last-task:${session.username.toLowerCase()}@${session.host}`;
const SAID_KEY = "taller-last-task-said";
/** The same subtarea opened again within this time is not told again: one write a task, not one a visit. */
const SAY_AGAIN_MS = 30 * 60 * 1000;

/** The subtarea opened last on this device, by this person. */
export const openedHere = (session: Pick<GtSession, "host" | "username">): LastOpened | null => cleanOpened(readLocal(lastKey(session)));

/**
 * Tell the Worker the task to go on with (`issue: 0`: none). What it keeps carries its own clock: the record on this
 * device takes that time, so that devices whose clocks differ compare the same clock (`latestOpened`).
 */
async function tellWorker(deps: PushDeps, session: Pick<GtSession, "token" | "host" | "username">, body: { issue: number; org?: string; repo?: string; at?: number }): Promise<LastOpened | null> {
  // Noted before asking: two openings in the same moment (a screen drawn twice) ask once.
  writeLocal(SAID_KEY, { who: lastKey(session), issue: body.issue, at: Date.now() });
  const res = await deps.fetch(`${deps.url}/seguir`, { method: "POST", headers: headers(session), body: JSON.stringify(body) }).catch(() => null);
  if (!res?.ok) {
    writeLocal(SAID_KEY, null);
    return null;
  }
  const said = cleanOpened(await res.json().catch(() => null));
  const here = openedHere(session);
  if (said && here?.issue === said.issue) writeLocal(lastKey(session), { ...here, at: said.at });
  return said;
}

/**
 * A tool of a subtarea opened: it is the one to go on with. Kept on the device, and told to the Worker (when there
 * is one) so that another device of the person opens it too. Needs no permission for notices: the computer where
 * the work is done may have none, and the phone that has them must still know.
 */
export async function noteOpenedTask(session: Pick<GtSession, "token" | "host" | "username">, task: { issue: number; org: string; repo: string }, deps: PushDeps = browserPushDeps(), now = Date.now()): Promise<void> {
  const opened = cleanOpened({ ...task, at: now });
  if (!opened) return;
  writeLocal(lastKey(session), opened);
  if (!deps.url) return;
  const said = readLocal<{ who: string; issue: number; at: number }>(SAID_KEY);
  if (said?.who === lastKey(session) && said.issue === opened.issue && now - said.at < SAY_AGAIN_MS) return;
  await tellWorker(deps, session, task);
}

/**
 * The subtarea the person opened last on any device, as the Worker keeps it: null when it keeps none, "unknown"
 * without a Worker or an answer. Unknown is not none: what this device has is then not told over what the Worker has.
 */
export async function openedAnywhere(session: Pick<GtSession, "token" | "host" | "username">, deps: PushDeps = browserPushDeps()): Promise<LastOpened | null | "unknown"> {
  if (!deps.url) return "unknown";
  const res = await deps.fetch(`${deps.url}/seguir`, { headers: headers(session) }).catch(() => null);
  if (!res?.ok) return "unknown";
  const body = (await res.json().catch(() => null)) as { issue?: unknown } | null;
  if (!body) return "unknown";
  if (Number(body.issue) === 0) return null;
  return cleanOpened(body) ?? "unknown";
}

/**
 * What «Mis tareas» found to go on with, told to the Worker when it is not what the Worker keeps: the task kept was
 * handed in or closed (so the notice does not name it), or another one is under way. `kept` is what the Worker said.
 */
export async function settleOpenedTask(
  session: Pick<GtSession, "token" | "host" | "username">,
  /** `at`: when it was opened (or last touched), so the Worker does not take it as opened now. */
  target: { issue: number; org: string; repo: string; at: number } | null,
  kept: LastOpened | null,
  deps: PushDeps = browserPushDeps(),
): Promise<void> {
  if (!deps.url || (target?.issue ?? 0) === (kept?.issue ?? 0)) return;
  await tellWorker(deps, session, target ?? { issue: 0 });
}

/** The most notices one action asks for: closing a subtarea frees a few, not a book. */
const MAX_ASKS = 12;

/**
 * Ask the Worker to tell people what Door43 does not announce (see `domain/askNotices`). On the side: nothing waits
 * for it and nothing fails because of it. Off when the Worker is not configured.
 */
export function askNotices(session: Pick<GtSession, "token" | "host">, where: { org: string; repo: string }, asks: Ask[]): void {
  const url = String(import.meta.env.VITE_PUSH_URL ?? "").replace(/\/$/, "");
  if (!url || typeof fetch === "undefined") return;
  for (const ask of asks.slice(0, MAX_ASKS)) {
    void fetch(`${url}/notify`, { method: "POST", headers: headers(session), body: JSON.stringify({ ...where, ...ask }) }).catch(() => undefined);
  }
}

/** The longest message an announcement may carry (the Worker cuts it there too). */
export const ANNOUNCE_TEXT = 400;
/** People per request to the Worker: it tells few at a time, and the rest go in turns. */
const ANNOUNCE_TURN = 10;
export type AnnounceResult = { sent: number; reached: string[]; unreached: string[] };

/**
 * A message of whoever administers the organization to the people chosen, as a notice on their devices. The Worker
 * checks with Door43 that the sender administers it. Who has no device with the notices on comes back apart.
 */
export async function announceTo(
  session: Pick<GtSession, "token" | "host">,
  org: string,
  to: string[],
  text: string,
  deps: { url?: string; fetch?: (input: string, init?: RequestInit) => Promise<Response> } = {},
): Promise<AnnounceResult> {
  const url = String(deps.url ?? import.meta.env?.VITE_PUSH_URL ?? "").replace(/\/$/, "");
  const fetchFn = deps.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  if (!url) throw new Error(tNow("ann.off"));
  const out: AnnounceResult = { sent: 0, reached: [], unreached: [] };
  const people = [...new Set(to.map((login) => login.toLowerCase()))];
  for (let at = 0; at < people.length; at += ANNOUNCE_TURN) {
    const res = await fetchFn(`${url}/announce`, { method: "POST", headers: headers(session), body: JSON.stringify({ org, to: people.slice(at, at + ANNOUNCE_TURN), text }) });
    const said = (await res.json().catch(() => ({}))) as Partial<AnnounceResult> & { error?: string };
    if (!res.ok) throw new Error(said.error || tNow("ann.failed"));
    out.sent += said.sent ?? 0;
    out.reached.push(...(said.reached ?? []));
    out.unreached.push(...(said.unreached ?? []));
  }
  return out;
}

/** The browser's real pieces, for the app. */
export function browserPushDeps(): PushDeps {
  const url = String(import.meta.env.VITE_PUSH_URL ?? "").replace(/\/$/, "");
  const supported = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.isSecureContext;
  return {
    url: supported ? url : "",
    fetch: (input, init) => fetch(input, init),
    permission: () => (typeof Notification === "undefined" ? "unsupported" : Notification.permission),
    requestPermission: () => Notification.requestPermission(),
    registration: async () => {
      if (!("serviceWorker" in navigator)) return null;
      // Right after opening the app the worker may still be starting: wait for it a moment.
      const ready = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), 3000))]);
      return (ready ?? (await navigator.serviceWorker.getRegistration()) ?? null) as unknown as PushRegistration | null;
    },
  };
}
