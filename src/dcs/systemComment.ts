/**
 * The one way the app posts what it says by itself: it asks the push Worker, which posts it with the Taller account
 * (`push-worker/src/sistema.ts`, the words in `src/domain/systemComment.ts`).
 *
 * - Posted, or already there: the comment comes back, to show it at once.
 * - Not needed (the Worker found it untrue, or said already): nothing, and that is no error.
 * - The Worker says it has no Taller account (503 «sin-cuenta»), is too old to know `/sistema` (404), or is not
 *   configured: the person's own account posts it, with the same words and key, as before Taller had an account.
 *   The only case it does: any other 503 (Cloudflare's own) is a «later».
 * - The Worker or Door43 did not answer, asked to wait, or another request is posting it right now: it is kept on
 *   this device and asked again when the app opens. Never posted as the person instead: that is what made people
 *   seem to say what they did not (#169).
 * - Refused (the request is wrong, the session, or Door43 does not let Taller write there): nothing is posted; a
 *   line in the console says why.
 *
 * Nothing waits on it to go on: closing or handing in is never held back by a comment of the app.
 */
import { createIssueComment, type DcsIssueComment } from "@ip-lms/dcs-client";
import { retryCoordinationWatches } from "./coordinationWatch";
import type { GtSession } from "./auth";
import { dcsConfig } from "./config";
import { getUiLanguage } from "../i18n/language";
import type { SystemData, SystemKind } from "../domain/systemComment";

export type SystemRequest<K extends SystemKind = SystemKind> = {
  tipo: K;
  /** The organization of the team (whose member asks). */
  org: string;
  /** Where it is posted, when it is not in that organization (a suggestion from outside). */
  owner?: string;
  repo: string;
  numero: number;
  datos: SystemData[K];
};

export type SystemOutcome = { estado: "publicado" | "ya-estaba" | "no-hace-falta" | "pendiente" | "rechazado"; comentario?: DcsIssueComment };

type Session = Pick<GtSession, "token" | "host" | "username">;

/** What the person's own account posts when there is no Taller account; null when there is nothing to say. */
export type Fallback = () => string | null;

export type SystemDeps = {
  url: string;
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  /** Posts a comment with the person's own account. */
  post: (session: Session, owner: string, repo: string, number: number, body: string) => Promise<DcsIssueComment>;
  store: (Pick<Storage, "getItem" | "setItem"> & Partial<Pick<Storage, "key" | "length" | "removeItem">>) | null;
  lang: () => string;
  now: () => number;
  warn: (...said: unknown[]) => void;
};

export function browserSystemDeps(): SystemDeps {
  return {
    url: String(import.meta.env?.VITE_PUSH_URL ?? "").replace(/\/$/, ""),
    fetch: (input, init) => fetch(input, init),
    post: (session, owner, repo, number, body) => createIssueComment(dcsConfig(session.host), owner, repo, number, body, session.token),
    store: typeof localStorage === "undefined" ? null : localStorage,
    lang: () => getUiLanguage(),
    now: () => Date.now(),
    warn: (...said) => console.warn(...said),
  };
}

export const PENDING_KEY = "taller:sistema-pendiente";
/** How long a request that could not be sent is kept to try again. */
const PENDING_DAYS = 7;
/** The most kept on one device. */
const PENDING_MAX = 50;
/** How long the Worker is given to answer. */
const ANSWER_MS = 20_000;

type Pending = { host: string; login: string; req: SystemRequest; lang: string; fallback: string | null; at: number };

function readPending(deps: SystemDeps): Pending[] {
  try {
    const raw = JSON.parse(deps.store?.getItem(PENDING_KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? (raw as Pending[]).filter((p) => p && p.req && typeof p.at === "number") : [];
  } catch {
    return [];
  }
}

function writePending(deps: SystemDeps, rows: Pending[]): void {
  try {
    deps.store?.setItem(PENDING_KEY, JSON.stringify(rows.slice(-PENDING_MAX)));
  } catch {
    /* a full or closed storage loses the retry, nothing else */
  }
}

type Sent = { kind: "done"; outcome: SystemOutcome } | { kind: "own" } | { kind: "later" };

const sameRequest = (a: Pending, b: Pending) => a.host === b.host && a.login === b.login && JSON.stringify(a.req) === JSON.stringify(b.req);

/** One request to the Worker, and what to do with its answer. */
async function send(session: Session, req: SystemRequest, lang: string, deps: SystemDeps): Promise<Sent> {
  if (!deps.url) return { kind: "own" };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ANSWER_MS);
  let res: Response;
  try {
    res = await deps.fetch(`${deps.url}/sistema`, {
      method: "POST",
      headers: { authorization: `token ${session.token}`, "x-door43-host": session.host.replace(/\/$/, ""), "content-type": "application/json" },
      body: JSON.stringify({ ...req, lang: lang === "pt" ? "pt" : "es" }),
      signal: ctrl.signal,
    });
  } catch {
    return { kind: "later" };
  } finally {
    clearTimeout(timer);
  }
  const said = (await res.json().catch(() => ({}))) as { estado?: string; comentario?: DcsIssueComment; error?: string };
  if ((res.status === 503 && said.estado === "sin-cuenta") || res.status === 404) return { kind: "own" };
  // Only the explicit data-dependent refusal is safe to retry under the caller's name.
  if (res.status === 422 && said.estado === "sin-datos" && req.tipo === "fusion-porcion") return { kind: "own" };
  if (res.status === 429 || res.status >= 500 || (res.status === 202 && said.estado === "enviando")) return { kind: "later" };
  if (!res.ok) {
    deps.warn(`Taller no publicó «${req.tipo}» (${res.status}): ${said.error ?? ""}`);
    return { kind: "done", outcome: { estado: "rechazado" } };
  }
  const estado = said.estado === "publicado" || said.estado === "ya-estaba" || said.estado === "no-hace-falta" ? said.estado : "rechazado";
  return { kind: "done", outcome: { estado, ...(said.comentario ? { comentario: said.comentario } : {}) } };
}

async function postOwn(session: Session, req: SystemRequest, body: string | null, deps: SystemDeps): Promise<SystemOutcome> {
  if (!body) return { estado: "no-hace-falta" };
  const comentario = await deps.post(session, req.owner ?? req.org, req.repo, req.numero, body);
  return { estado: "publicado", comentario };
}

/**
 * Asks the Taller account to post a comment of the app (see the top of this file). `fallback` is the same comment,
 * built for the person's own account, for when there is no Taller account. Throws only when that own post fails.
 */
export async function postSystemComment(session: Session, req: SystemRequest, fallback: Fallback, deps: SystemDeps = browserSystemDeps()): Promise<SystemOutcome> {
  const lang = deps.lang();
  const sent = await send(session, req, lang, deps);
  if (sent.kind === "done") return sent.outcome;
  if (sent.kind === "own") return postOwn(session, req, fallback(), deps);
  // The same request kept twice (a reminder the hourly round asks for again) is kept once, the newest.
  const row: Pending = { host: session.host, login: session.username.toLowerCase(), req, lang, fallback: fallback(), at: deps.now() };
  writePending(deps, [...readPending(deps).filter((p) => !sameRequest(p, row)), row]);
  return { estado: "pendiente" };
}

/** Asks again what could not be sent, of this person on this Door43. The key makes it safe to ask twice. */
export async function retryPendingSystemComments(session: Session, deps: SystemDeps = browserSystemDeps()): Promise<number> {
  const [done] = await Promise.all([retryComments(session, deps), retryCoordinationWatches(session, deps)]);
  return done;
}

async function retryComments(session: Session, deps: SystemDeps): Promise<number> {
  const all = readPending(deps);
  if (!all.length) return 0;
  const fresh = all.filter((p) => deps.now() - p.at < PENDING_DAYS * 86_400_000);
  const mine = (p: Pending) => p.host === session.host && p.login === session.username.toLowerCase();
  const kept: Pending[] = fresh.filter((p) => !mine(p));
  let done = 0;
  for (const p of fresh.filter(mine)) {
    const sent = await send(session, p.req, p.lang, deps);
    if (sent.kind === "later") {
      kept.push(p);
      continue;
    }
    if (sent.kind === "own") await postOwn(session, p.req, p.fallback, deps).catch(() => kept.push(p));
    done++;
  }
  // What was kept meanwhile by another action of the app stays too.
  const same = (a: Pending, b: Pending) => a.at === b.at && a.req.tipo === b.req.tipo && a.req.numero === b.req.numero;
  const added = readPending(deps).filter((p) => !all.some((before) => same(before, p)));
  writePending(deps, [...kept, ...added]);
  return done;
}
