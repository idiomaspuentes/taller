import { tallerConfig } from "../../taller.config";
import { isBotComment } from "../../src/domain/botAccount";
import { AUTOMATIC_EMITTER, formatChatEvent, parseChatEvent } from "../../src/domain/chatEvent";
import { namedLast } from "../../src/domain/commentPlace";
import type { CoordinationWatch } from "../../src/domain/coordination";
import { say } from "../../src/domain/noticeText";
import { SCOPE_PATTERN } from "../../src/domain/scope";
import type { ThreadComment } from "../../src/domain/systemComment";
import { checkCoordination } from "./coordinationCheck";
import { allowedPlace, botToken, call, isMember, within, type Answer, type Door43 } from "./sistema";
import type { Env, FetchFn } from "./env";

type Deps = { fetch: FetchFn; now: () => number };
type Scan = { page: number; sent: string[] };
type Job = { host: string; watch: CoordinationWatch; retries: number; scan?: Scan };
type Point = CoordinationWatch["points"][number];
const PREFIX = "coord:";
const DAY = 86_400_000;
const name = (s: unknown): s is string => typeof s === "string" && /^[a-z0-9][a-z0-9._-]{0,127}$/i.test(s);
const path = (s: unknown) => typeof s === "string" && s.length <= 256 && s.split("/").every(name);
const positive = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) > 0 && Number(n) < 1e9;

// Copy only the scheduling fields. Neither a token, a comment nor its audience can be supplied in the job.
function readWatch(raw: unknown, now: number): CoordinationWatch | null {
  const w = raw as CoordinationWatch;
  const d = w?.draft;
  if (!w || !name(w.org) || !positive(w.issue) || typeof w.scope !== "string" || (w.scope && !SCOPE_PATTERN.test(w.scope)) ||
      w.scope.length > 100 || !name(w.project) || !name(w.task) || !name(w.step) || !name(w.book) ||
      !d || !name(d.owner) || !name(d.repo) || !path(d.branch) || !path(d.filepath) ||
      !allowedPlace({ kind: "fusion-porcion", org: w.org, owner: d.owner, repo: d.repo }, undefined) ||
      !Array.isArray(w.points) || !w.points.length || w.points.length > 200) return null;
  const points: Point[] = [];
  for (const p of w.points) {
    if (!p || typeof p.id !== "string" || !p.id || p.id.length > 512 || !positive(p.chapter) || !positive(p.verse) ||
        !Number.isSafeInteger(p.at) || p.at <= 0 || p.at > now + 90 * DAY ||
        typeof p.hash !== "string" || !/^[a-f0-9]{8}$/.test(p.hash)) return null;
    points.push({ id: p.id, chapter: p.chapter, verse: p.verse, hash: p.hash, at: p.at });
  }
  return { org: w.org, issue: w.issue, scope: w.scope, project: w.project, task: w.task, step: w.step, book: w.book,
    draft: { owner: d.owner, repo: d.repo, branch: d.branch, filepath: d.filepath }, lang: w.lang === "pt" ? "pt" : "es", points };
}

async function digest(value: unknown): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(hash).slice(0, 16), (n) => n.toString(16).padStart(2, "0")).join("");
}

// Immutable batches keep two browsers from overwriting each other's work. Only the earliest deadline is indexed.
async function enqueue(kv: KVNamespace, job: Job, now: number, retryAt?: number) {
  const at = retryAt ?? Math.min(...job.watch.points.map((p) => p.at));
  const { points, ...target } = job.watch;
  const group = await digest([job.host, target]);
  const key = PREFIX + String(at).padStart(13, "0") + ":" + group + ":" + await digest([points, job.retries, job.scan]);
  if (!(await kv.get(key))) {
    await kv.put(key, JSON.stringify(job), { expirationTtl: Math.ceil(Math.max(0, at - now) / 1000) + 30 * 86400 });
  }
  return key;
}

export async function scheduleCoordination(env: Env, deps: Deps, who: { host: string; login: string }, token: string, raw: unknown): Promise<Answer> {
  if (!botToken(env, who.host)) return { status: 503, body: { estado: "sin-cuenta" } };
  const now = deps.now();
  const watch = readWatch(raw, now);
  if (!watch) return { status: 400, body: { estado: "invalido" } };
  const d = { host: who.host, token, fetch: deps.fetch };
  if (!await isMember(d, watch.org, who.login, new Map())) return { status: 403, body: { estado: "rechazado" } };
  const kv = env.SUBSCRIPTIONS;
  if (!await within(kv, `rl:coord:${who.host}:${who.login}:${Math.floor(now / 3600000)}`, 60)) return { status: 429, body: {} };
  await enqueue(kv, { host: who.host, watch, retries: 0 }, now);
  return { status: 200, body: { estado: "programado" } };
}

const kind = "coordinacion-afinacion";

// Door43 is the receipt. Even losing the response after a successful POST must not repeat the mention.
// Store a fingerprint per point so overlapping batches and changes of language do not cause duplicates.
async function announce(d: Door43, w: CoordinationWatch, due: Point[], people: string[], scan?: Scan): Promise<boolean | Scan> {
  const base = `/repos/${w.org}/${tallerConfig.pmRepo}/issues/${w.issue}/comments`;
  const sent = new Set(scan?.sent);
  const start = scan?.page ?? 1;
  for (let page = start; ; page++) {
    const res = await call(d, base + "?limit=50&page=" + page);
    if (!res.ok) throw new Error("comments");
    const rows = await res.json() as ThreadComment[];
    for (const row of rows) {
      if (!isBotComment(row)) continue;
      const event = parseChatEvent(row.body);
      if (event?.type === kind && Array.isArray(event.data?.points)) for (const id of event.data.points) sent.add(id);
    }
    const more = /rel="?next/i.test(res.headers.get("link") ?? "") || Number(res.headers.get("x-total-count")) > page * rows.length;
    if (!rows.length || (!more && rows.length < 50)) break;
    // Reserve calls for the next round instead of restarting a long thread at page one every time.
    if (page - start >= 3) return { page: page + 1, sent: [...sent] };
  }
  const points: string[] = [];
  const refs = new Set<string>();
  for (const p of due) {
    const id = await digest([w.step, p.id, p.hash]);
    if (sent.has(id)) continue;
    sent.add(id);
    points.push(id);
    refs.add(p.chapter + ":" + p.verse);
  }
  if (!points.length) return false;
  const mentions: string[] = [];
  const known = new Map<string, boolean>();
  for (const who of new Set(people)) {
    if (name(who) && await isMember(d, w.org, who, known)) mentions.push(who);
  }
  if (!mentions.length) throw new Error("recipients");
  const summary = namedLast(say(w.lang, points.length === 1 ? "round.toCoordinationOne" : "round.toCoordinationMany",
    { n: points.length, refs: [...refs].join(", ") }), mentions);
  const body = formatChatEvent({ type: kind, issue: w.issue, summary, emitter: AUTOMATIC_EMITTER, mentions, data: { points } });
  const res = await call(d, base, { method: "POST", body: JSON.stringify({ body }) });
  if (!res.ok) throw new Error("post");
  return true;
}

// Separate from daily reminders so both have their own subrequest budget. Retry behind other due jobs.
const running = new WeakSet<KVNamespace>();

export async function runCoordination(env: Env, deps: Deps, check = checkCoordination) {
  if (running.has(env.SUBSCRIPTIONS)) return "busy";
  running.add(env.SUBSCRIPTIONS);
  try {
    return await runBatch(env, deps, check);
  } finally {
    running.delete(env.SUBSCRIPTIONS);
  }
}

async function runBatch(env: Env, deps: Deps, check: typeof checkCoordination) {
  const kv = env.SUBSCRIPTIONS;
  const now = deps.now();
  const keys = (await kv.list({ prefix: PREFIX, limit: 20 })).keys;
  const first = keys[0]?.name;
  if (!first || Number(first.split(":")[1]) > now) return "idle";
  const raw = await kv.get(first);
  if (!raw) return "idle";
  const job: Job = JSON.parse(raw);
  // Consecutive answers are registered separately. Check them against one snapshot and mention the team once.
  const consumed = [first];
  const group = first.split(":")[2];
  for (const { name } of keys.slice(1)) {
    if (job.scan || consumed.length >= 4 || Number(name.split(":")[1]) > now) break;
    if (name.split(":")[2] !== group) continue;
    const next = await kv.get(name);
    if (!next) continue;
    const more: Job = JSON.parse(next);
    if (more.scan) continue;
    if (more.watch.points.length + job.watch.points.length > 200) break;
    job.watch.points.push(...more.watch.points);
    consumed.push(name);
  }
  const token = botToken(env, job.host);
  // Bound all Door43 calls together so a stalled run cannot post into the following five-minute tick.
  const signal = AbortSignal.timeout(120_000);
  const d: Door43 = { host: job.host, token, fetch: (url, init) => deps.fetch(url, { ...init, signal }) };
  let status = "skipped";
  try {
    if (!token) throw new Error("disabled");
    const { who, due, future } = await check(d, job.watch, now);
    const notice = due.length && await announce(d, job.watch, due, who, job.scan);
    if (typeof notice === "object") {
      await enqueue(kv, { ...job, scan: notice }, now, now + 60_000);
      status = "scanning";
    } else if (notice) status = "posted";
    if (future.length && status !== "scanning") {
      await enqueue(kv, { host: job.host, retries: 0, watch: { ...job.watch, points: future } }, now);
      if (status === "skipped") status = "rescheduled";
    }
  } catch {
    const delay = Math.min(360, 5 * 2 ** job.retries) * 60_000;
    await enqueue(kv, { ...job, retries: job.retries + 1 }, now, now + delay);
    status = "retry";
  }
  for (const key of consumed) await kv.delete(key);
  return status;
}
