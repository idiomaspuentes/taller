import { toCoordinationAt, type OpenWindow } from "../domain/openWindow";
import type { GtSession } from "./auth";
import type { SystemDeps } from "./systemComment";
import type { CoordinationWatch } from "../domain/coordination";

type Session = Pick<GtSession, "host" | "username" | "token">;
type Point = CoordinationWatch["points"][number];
type Target = Omit<CoordinationWatch, "points">;
type Legacy = {
  current: () => boolean;
  comment: (due: Point[]) => Promise<void>;
  mark: (due: Point[]) => Promise<void>;
};
type State = "auth" | "pending" | "scheduled" | "refused" | "legacy" | "commented" | "marked";
type Entry = { point: Point; state: State; updated: number; retryAt: number };
type Group = { target: Target; entries: Entry[] };
const WEEK = 7 * 86_400_000;
export const RETRY_MS = 60_000;
const memory = new Map<string, Group[]>();
const turns = new Map<string, Promise<void>>();

function read(key: string, deps: SystemDeps): Group[] {
  if (memory.has(key)) return memory.get(key)!;
  try {
    const raw = deps.store?.getItem(key);
    if (raw) {
      const groups = JSON.parse(raw) as Group[];
      return groups.filter((g) => g?.target && Array.isArray(g.entries));
    }
  } catch {
    // Storage may be unavailable in private browsing.
  }
  return [];
}

async function register(session: Session, watch: CoordinationWatch, deps: SystemDeps): Promise<State> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const body = JSON.stringify(watch);
    const res = await deps.fetch(`${deps.url}/coordinacion`, {
      method: "POST",
      headers: { authorization: `token ${session.token}`, "x-door43-host": session.host.replace(/\/$/, ""), "content-type": "application/json" },
      body,
      keepalive: new TextEncoder().encode(body).length <= 60_000,
      signal: controller.signal,
    });
    if (res.status === 404 || (res.status === 503 && (await res.json().catch(() => null))?.estado === "sin-cuenta")) return "legacy";
    // Identity lookup failures can also surface as 401. Wait for a new session before trying again.
    if (res.status === 401) return "auth";
    if (res.status === 408 || res.status === 429 || res.status >= 500) return "pending";
    if (res.ok) return "scheduled";
    deps.warn("Taller no pudo programar el aviso de coordinación", res.status);
    return "refused";
  } catch {
    return "pending";
  } finally {
    clearTimeout(timer);
  }
}

// Serialize startup retries, overlapping effects and other tabs before reading the queue.
function run(session: Session, deps: SystemDeps, watch?: CoordinationWatch, legacy?: Legacy): Promise<void> {
  if (!session.token || (!deps.url && !legacy)) return Promise.resolve();
  const key = accountKey(session, deps);
  async function flush() {
    const groups = read(key, deps);
    let pruned = false;
    const now = deps.now();
    for (const group of groups) {
      const before = group.entries.length;
      group.entries = group.entries.filter((e) => e?.point && now - Math.max(e.updated, e.point.at) < WEEK);
      if (before !== group.entries.length) pruned = true;
    }
    function save() {
      const active = groups.filter((g) => g.entries.length);
      try {
        if (deps.store) {
          deps.store.setItem(key, JSON.stringify(active));
          memory.delete(key);
          return;
        }
      } catch {
        // Keep deduplication within this tab even when storage is full.
      }
      memory.set(key, active);
    }

    if (pruned) save();
    let selected: Group | undefined;
    const visible = new Set<Entry>();
    if (watch) {
      const { points, ...target } = watch;
      const identity = ({ lang: _lang, ...rest }: Target) => JSON.stringify(rest);
      selected = groups.find((g) => identity(g.target) === identity(target));
      if (!selected) {
        selected = { target, entries: [] };
        groups.push(selected);
      }
      selected.target = target;
      const byId = new Map(selected.entries.map((e) => [e.point.id, e]));
      for (const point of points) {
        if (!point.id || point.id.length > 512 || !Number.isFinite(point.at)) continue;
        let entry = byId.get(point.id);
        if (!entry || entry.point.hash !== point.hash ||
            (entry.point.at !== point.at && entry.state !== "commented" && entry.state !== "marked")) {
          entry = { point, state: "pending", updated: now, retryAt: 0 };
          byId.set(point.id, entry);
        }
        // An older Worker may have been upgraded while this point was still open.
        if (entry.state === "legacy" && entry.updated < point.at && point.at <= now) entry.state = "pending";
        visible.add(entry);
      }
      selected.entries = [...byId.values()];
      if (selected.entries.some((e) => visible.has(e) && e.state === "pending" && !e.retryAt)) save();
    }

    for (const group of selected ? [selected] : groups) {
      const pending = group.entries.filter((e) =>
        watch ? e.state === "pending" && visible.has(e) && e.retryAt <= now : e.state === "pending" || e.state === "auth",
      );
      for (let i = 0; i < pending.length; i += 200) {
        const batch = pending.slice(i, i + 200);
        const state = deps.url ? await register(session, { ...group.target, points: batch.map((e) => e.point) }, deps) : "legacy";
        for (const e of batch) {
          e.state = state;
          e.updated = deps.now();
          e.retryAt = state === "pending" ? e.updated + RETRY_MS : 0;
        }
        save();
      }
    }

    // Only a live view knows whether a point still needs a decision and who should be told.
    if (!legacy?.current() || !selected) return;
    const due = selected.entries.filter((e) => visible.has(e) && e.point.at <= deps.now() && e.retryAt <= now);
    const tell = due.filter((e) => e.state === "legacy");
    if (tell.length) {
      try {
        await legacy.comment(tell.map((e) => e.point));
        for (const e of tell) Object.assign(e, { state: "commented", updated: deps.now() });
      } catch {
        for (const e of tell) e.retryAt = deps.now() + RETRY_MS;
      }
      save();
    }
    const marks = due.filter((e) => e.state === "commented");
    if (marks.length) {
      try {
        await legacy.mark(marks.map((e) => e.point));
        for (const e of marks) Object.assign(e, { state: "marked", updated: deps.now() });
      } catch {
        for (const e of marks) e.retryAt = deps.now() + RETRY_MS;
      }
      save();
    }
  }
  const next = (turns.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    if (typeof navigator !== "undefined" && navigator.locks) await navigator.locks.request(key, flush);
    else await flush();
  });
  turns.set(key, next);
  return next.finally(() => {
    if (turns.get(key) === next) turns.delete(key);
  });
}

export function watchCoordination(session: Session, watch: CoordinationWatch, deps: SystemDeps, legacy?: Legacy) {
  return run(session, deps, watch, legacy);
}

// When the roster is still loading, schedule a check at the earliest possible deadline.
// Only the Worker may use this estimate. The live fallback requires the actual roster.
export function savedDeadline(point: Parameters<typeof toCoordinationAt>[0], window: OpenWindow) {
  const seated = window.seated.length ? window.seated : point.answers.map((answer) => answer.reviewer);
  return toCoordinationAt({ ...point, window: { ...window, seated } });
}

function accountKey(session: Session, deps: SystemDeps) {
  return "taller:coordinacion:" + JSON.stringify([deps.url, session.host, session.username.toLowerCase()]);
}

// A save can be followed by navigation before React runs its effects or a Web Lock is granted.
// Each write has its own key so a second tab cannot overwrite it while the first awaits the Worker.
export function watchSavedAnswers(session: Session, watch: CoordinationWatch, deps: SystemDeps) {
  if (!deps.url || !session.token || !watch.points.length) return Promise.resolve();
  const store = deps.store;
  let key: string | undefined;
  try {
    if (store?.key && store.removeItem) {
      key = accountKey(session, deps) + ":save:" + crypto.randomUUID();
      store.setItem(key, JSON.stringify(watch));
    }
  } catch {
    deps.warn("Taller no pudo guardar el aviso de coordinación en el dispositivo.");
  }
  return run(session, deps, watch).then(() => {
    if (key && !memory.has(accountKey(session, deps))) store?.removeItem?.(key);
  });
}

export async function retryCoordinationWatches(session: Session, deps: SystemDeps) {
  if (!deps.url || !session.token) return;
  const store = deps.store;
  const prefix = accountKey(session, deps) + ":save:";
  const saved = new Map<string, CoordinationWatch>();
  try {
    for (let i = 0; i < (store?.length ?? 0); i++) {
      const key = store?.key?.(i);
      if (key?.startsWith(prefix)) saved.set(key, JSON.parse(store!.getItem(key)!));
    }
  } catch {
    deps.warn("Taller no pudo leer los avisos de coordinación guardados.");
  }
  await run(session, deps);
  for (const [key, watch] of saved) {
    await run(session, deps, watch);
    if (!memory.has(accountKey(session, deps))) store?.removeItem?.(key);
  }
}
