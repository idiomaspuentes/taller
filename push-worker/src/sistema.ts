/**
 * `POST /sistema`: the Taller account posts what the app says by itself (`src/domain/systemComment.ts`).
 *
 * The Worker cannot check that most of it is true: it would have to do again what the app did. What it promises:
 * - who asks: a person signed in to Door43 (their token) who is a member of the organization;
 * - where: only the plan repository, the repositories of that organization's texts, or a repository of suggestions
 *   Abel allowed (`BOT_REPOS_EXTRA`), each kind in its own place;
 * - what: each kind has fixed fields (numbers, values of a list, logins); the words are built here, from them and from
 *   what the conversation in Door43 says; nobody is mentioned who is not a member, and nothing links outside Door43;
 * - who asked is written in the comment (`requestedBy`), from their token;
 * - once: the key goes inside the comment, and is looked for in Door43 (KV is only a shortcut).
 * Some kinds are checked for real against Door43 (the reminder, the consensus, the result, a review replaced).
 *
 * Its token is a secret of the Worker (`BOT_TOKEN_QA`, `BOT_TOKEN_DOOR43`) and never leaves it.
 */
import { list, type Env, type FetchFn } from "./env";
import { tallerConfig } from "../../taller.config";
import { latestVotes, optionsFor, type DecisionOptionId } from "../../src/domain/alignmentDecision";
import { noticeLang } from "../../src/domain/noticeText";
import { BOT_LOGIN } from "../../src/domain/botAccount";
import { BOOKS } from "../../src/domain/books";
import type { DecisionEventData } from "../../src/domain/chatEvents/alineacionDecisionCore";
import { archiveRefName, bookCodeFromWorkHead, issueOfWorkHead } from "../../src/domain/workRefNames";
import { SCOPE_LABEL } from "../../src/domain/types";
import { UNIT_CHECK_IDS } from "../../src/domain/unitProblemKeys";
import { parseVerseConflictsComment } from "../../src/domain/verseConflicts";
import {
  SYSTEM_KINDS,
  SYSTEM_PLACE,
  backersOf,
  botKey,
  consensusComment,
  consensusTold,
  handedInComment,
  attendedComment,
  conflictCardComment,
  correctionAnswer,
  fitsConflictRecord,
  MAX_CONFLICTS,
  isSafeWhere,
  mergedComment,
  nextBookComment,
  processPhase,
  processStep,
  unitProblemsComment,
  VERSE_RANGE,
  type NextPlace,
  decisionFacts,
  isProcessTask,
  outsideComment,
  proposedComment,
  redoComment,
  refinementRedoComment,
  remindedLately,
  remindedOf,
  reminderComment,
  replacedComment,
  resultComment,
  type SystemComment,
  type SystemData,
  type SystemKind,
  type ThreadComment,
} from "../../src/domain/systemComment";

type Deps = { fetch: FetchFn; now: () => number };
export type Answer = { status: number; body: Record<string, unknown> };

const LOGIN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
// Not «.» nor «..»: in a URL they would lead somewhere else.
const NAME = /^(?!\.+$)[A-Za-z0-9._-]{1,100}$/;
const ID = /^[A-Za-z0-9-]{1,40}$/;
const BRANCH = /^[A-Za-z0-9._/-]{1,200}$/;
const OPTIONS: DecisionOptionId[] = ["aceptar", "rechazar", "cambiar", "mantener"];

/** Most requests one person may make in an hour, and most comments Taller posts in one issue in an hour. */
export const PER_PERSON_HOUR = 60;
export const PER_ISSUE_HOUR = 10;
/**
 * The cards of verses in conflict go out all at once when a subtarea closes, two for each range of one record (at
 * most `MAX_CONFLICTS`): they are counted apart, so that closing with many ranges does not leave cards for later.
 */
export const CARDS_HOUR = 2 * MAX_CONFLICTS;
/** Most people one comment may name. */
const MAX_NAMED = 20;
/** How long the shortcut of a key is kept. */
const KEY_DAYS = 30;
/** How long Door43 is given to take a comment. */
const POST_MS = 10_000;
/** A key being posted stops another request for this long; after it, Door43 is asked whether it was posted. */
const SENDING_MS = 60_000;

class Refused extends Error {
  constructor(
    readonly status: number,
    readonly said: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(said);
  }
}
const refuse = (status: number, said: string, extra: Record<string, unknown> = {}): never => {
  throw new Refused(status, said, extra);
};
const unneeded = (): never => refuse(200, "", { estado: "no-hace-falta" });

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const lower = (text: string) => text.trim().toLowerCase();

// ---- the shape of a request ----

/** Exactly these fields: one more, or one missing, and the request is refused whole. */
function fields(value: unknown, required: string[], optional: string[] = []): Record<string, unknown> {
  if (!isRecord(value)) return refuse(400, "Faltan los datos.");
  const allowed = new Set([...required, ...optional]);
  if (Object.keys(value).some((key) => !allowed.has(key)) || required.some((key) => !(key in value))) return refuse(400, "Los datos no tienen la forma de este tipo.");
  return value;
}
const number = (value: unknown): number => (Number.isInteger(value) && (value as number) > 0 && (value as number) < 1e9 ? (value as number) : refuse(400, "Número no válido."));
const login = (value: unknown): string => (typeof value === "string" && LOGIN.test(value) ? value : refuse(400, "Nombre de usuario no válido."));
const oneOf = <T extends string>(value: unknown, options: readonly T[]): T => (options.includes(value as T) ? (value as T) : refuse(400, "Valor fuera de la lista."));
/** A count: zero or more. */
const count = (value: unknown, max = 100_000): number => (Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max ? (value as number) : refuse(400, "Cantidad no válida."));
const bookCode = (value: unknown): string => (typeof value === "string" && BOOKS.some((b) => b.code === value.toUpperCase()) ? value.toUpperCase() : refuse(400, "Libro no válido."));
const verses = (value: unknown): string => (typeof value === "string" && VERSE_RANGE.test(value) ? value : refuse(400, "Versículos no válidos."));
const processTaskId = (one: unknown): string => (typeof one === "string" && NAME.test(one) && isProcessTask(one) ? one : refuse(400, "Tarea desconocida."));
const phaseId = (one: unknown): string => (typeof one === "string" && NAME.test(one) && processPhase(one) ? one : refuse(400, "Fase desconocida."));
const id = (value: unknown): string => (typeof value === "string" && ID.test(value) ? value : refuse(400, "Decisión no válida."));
function many<T>(value: unknown, max: number, each: (one: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > max) return refuse(400, "Lista no válida.");
  return value.map(each);
}
const distinct = (logins: string[]) => logins.filter((one, at) => logins.findIndex((other) => lower(other) === lower(one)) === at);

/** `datos` of each kind, checked field by field. */
export function readData(kind: SystemKind, value: unknown): SystemData[SystemKind] {
  switch (kind) {
    case "recordatorio-voto": {
      const d = fields(value, ["id", "faltan"], ["zona"]);
      const faltan = distinct(many(d.faltan, 12, login));
      if (!faltan.length) return refuse(400, "No hay a quién recordar.");
      const zona = d.zona === undefined ? undefined : Number.isInteger(d.zona) && Math.abs(d.zona as number) <= 840 ? (d.zona as number) : refuse(400, "Zona no válida.");
      return { id: id(d.id), faltan, ...(zona !== undefined ? { zona } : {}) };
    }
    case "consenso": {
      const d = fields(value, ["id", "opcion"]);
      return { id: id(d.id), opcion: oneOf(d.opcion, OPTIONS) };
    }
    case "resultado-decision":
    case "propuesta-en-origen": {
      const d = fields(value, ["decision", "id"]);
      return { decision: number(d.decision), id: id(d.id) };
    }
    case "sugerencia-fuera": {
      const d = fields(value, ["estado", "decision", "id"]);
      return { estado: oneOf(d.estado, ["tomada", "decidida"] as const), decision: number(d.decision), id: id(d.id) };
    }
    case "revision-afinacion": {
      const d = fields(value, ["libro", "capitulo", "versiculo", "cambio", "pedidas", "subtareas", "abiertas"], ["fallo"]);
      return {
        libro: bookCode(d.libro), capitulo: number(d.capitulo), versiculo: number(d.versiculo),
        cambio: typeof d.cambio === "string" && ID.test(d.cambio) ? d.cambio : refuse(400, "Cambio no válido."),
        pedidas: many(d.pedidas, 10, processTaskId),
        subtareas: many(d.subtareas, 20, number),
        abiertas: many(d.abiertas, 10, processTaskId),
        ...(d.fallo !== undefined ? { fallo: oneOf(d.fallo, ["otro"] as const) } : {}),
      };
    }
    case "revisar-de-nuevo": {
      const d = fields(value, ["id", "pedidas", "subtareas", "abiertas"], ["fallo"]);
      return {
        id: id(d.id),
        pedidas: many(d.pedidas, 10, processTaskId),
        subtareas: many(d.subtareas, 20, number),
        abiertas: many(d.abiertas, 10, processTaskId),
        ...(d.fallo !== undefined ? { fallo: oneOf(d.fallo, ["sin-proyecto", "otro"] as const) } : {}),
      };
    }
    case "revision-reemplazada": {
      const d = fields(value, ["nueva", "subtarea", "autor"]);
      return { nueva: number(d.nueva), subtarea: number(d.subtarea), autor: login(d.autor) };
    }
    case "fusion-porcion": {
      const d = fields(value, ["subtarea", "estado"], ["versos"]);
      const estado = oneOf(d.estado, ["filas", "fusionados", "ya-estaban"] as const);
      // The rows say no verses; the verses always do.
      if ((estado === "filas") !== (d.versos === undefined)) return refuse(400, "Los datos no tienen la forma de este tipo.");
      return { subtarea: number(d.subtarea), estado, ...(d.versos !== undefined ? { versos: verses(d.versos) } : {}) };
    }
    case "libro-siguiente": {
      const d = fields(value, ["libro", "fase", "hechas", "total", "coordinadores"]);
      const coordinadores = distinct(many(d.coordinadores, 12, login));
      if (!coordinadores.length) return refuse(400, "No hay a quién decirlo.");
      const total = number(d.total);
      return { libro: bookCode(d.libro), fase: phaseId(d.fase), hechas: count(d.hechas, total), total, coordinadores };
    }
    case "unidad-sin-validar": {
      const d = fields(value, ["libro", "lugar", "grupos"]);
      const grupos = many(d.grupos, 10, (one) => {
        const g = fields(one, ["quienes", "problemas"], ["tarea"]);
        const problemas = many(g.problemas, 20, (row) => {
          const r = fields(row, ["id", "recurso", "donde", "mas"]);
          const recurso = r.recurso === "" ? "" : oneOf(r.recurso, Object.keys(SCOPE_LABEL));
          const donde = many(r.donde, 12, (where) => (typeof where === "string" && isSafeWhere(where) ? where : refuse(400, "Lugar no válido.")));
          return { id: oneOf(r.id, UNIT_CHECK_IDS), recurso, donde, mas: count(r.mas) };
        });
        if (!problemas.length) return refuse(400, "Un grupo sin nada que corregir.");
        return { quienes: distinct(many(g.quienes, 12, login)), ...(g.tarea !== undefined ? { tarea: processTaskId(g.tarea) } : {}), problemas };
      });
      if (!grupos.length) return refuse(400, "No hay nada que corregir.");
      return { libro: bookCode(d.libro), lugar: verses(d.lugar), grupos };
    }
    case "revision-entregada": {
      const d = fields(value, ["autor", "conflictos"], ["siguiente"]);
      let siguiente: NextPlace | undefined;
      if (d.siguiente !== undefined) {
        const next = fields(d.siguiente, [], ["tarea", "paso", "capitulo", "fase"]);
        if (next.fase !== undefined && Object.keys(next).length === 1) siguiente = { fase: phaseId(next.fase) };
        else if (next.fase === undefined && next.tarea !== undefined && next.paso !== undefined) {
          const tarea = processTaskId(next.tarea);
          const paso = typeof next.paso === "string" && NAME.test(next.paso) && processStep(tarea, next.paso) ? next.paso : refuse(400, "Paso desconocido.");
          siguiente = { tarea, paso, ...(next.capitulo !== undefined ? { capitulo: number(next.capitulo) } : {}) };
        } else return refuse(400, "Los datos no tienen la forma de este tipo.");
      }
      return { autor: login(d.autor), conflictos: count(d.conflictos, 999), ...(siguiente ? { siguiente } : {}) };
    }
    case "conflicto-versos": {
      const d = fields(value, ["owner", "repo", "pr", "subtarea", "conflicto", "lado", "cerro"], ["otra"]);
      const owner = typeof d.owner === "string" && NAME.test(d.owner) ? d.owner : refuse(400, "Dueño no válido.");
      const repo = typeof d.repo === "string" && NAME.test(d.repo) ? d.repo : refuse(400, "Repositorio no válido.");
      let otra: SystemData["conflicto-versos"]["otra"];
      if (d.otra !== undefined) {
        const o = fields(d.otra, ["subtarea"], ["login"]);
        otra = { subtarea: number(o.subtarea), ...(o.login !== undefined ? { login: login(o.login) } : {}) };
      }
      return { owner, repo, pr: number(d.pr), subtarea: number(d.subtarea), conflicto: count(d.conflicto, 49), lado: oneOf(d.lado, ["entrante", "desplazado"] as const), cerro: login(d.cerro), ...(otra ? { otra } : {}) };
    }
    case "correccion-atendida": {
      const d = fields(value, ["cerrada", "quedan"], ["pidio"]);
      return { cerrada: number(d.cerrada), quedan: count(d.quedan, 999), ...(d.pidio !== undefined ? { pidio: login(d.pidio) } : {}) };
    }
  }
}

type Request = { kind: SystemKind; org: string; owner: string; repo: string; number: number; lang: "es" | "pt"; data: SystemData[SystemKind] };

function readRequest(value: unknown): Request {
  const body = fields(value, ["tipo", "org", "repo", "numero", "lang", "datos"], ["owner"]);
  const kind = oneOf(body.tipo, SYSTEM_KINDS);
  const org = typeof body.org === "string" && NAME.test(body.org) ? body.org : refuse(400, "Organización no válida.");
  const owner = body.owner === undefined ? org : typeof body.owner === "string" && NAME.test(body.owner) ? body.owner : refuse(400, "Dueño no válido.");
  const repo = typeof body.repo === "string" && NAME.test(body.repo) ? body.repo : refuse(400, "Repositorio no válido.");
  return { kind, org, owner, repo, number: number(body.numero), lang: noticeLang(oneOf(body.lang, ["es", "pt"] as const)), data: readData(kind, body.datos) };
}

/** The workspace of Taller whose plan is in this organization; none for any other organization of Door43. */
const workspaceOf = (org: string) => tallerConfig.workspaces.find((ws) => lower(ws.pmOrg) === lower(org));

/**
 * Whether a kind may be posted there: each kind has its own place, never one the request makes up. Only in the
 * organizations of Taller's workspaces (their plan, or the organization of their texts): anybody can make an
 * organization of their own in Door43 and be a member of it.
 */
export function allowedPlace(req: Pick<Request, "kind" | "org" | "owner" | "repo">, extra: string | undefined): boolean {
  const ws = workspaceOf(req.org);
  if (!ws) return false;
  const pm = lower(tallerConfig.pmRepo);
  const photos = lower(tallerConfig.photoRepo ?? "");
  const owner = lower(req.owner);
  const repo = lower(req.repo);
  const text = (owner === lower(ws.pmOrg) || owner === lower(ws.contentOrg)) && repo !== pm && repo !== photos;
  switch (SYSTEM_PLACE[req.kind]) {
    case "plan":
      return owner === lower(ws.pmOrg) && repo === pm;
    case "texto":
      return text;
    case "sugerencia":
      return text || list(extra).some((full) => lower(full) === `${lower(req.owner)}/${repo}`);
  }
}

// ---- Door43 ----

export type Door43 = { host: string; token: string; fetch: FetchFn };
const UA = "tas-push/0.1";

export async function call(d: Door43, path: string, init: RequestInit = {}, token = d.token): Promise<Response> {
  try {
    return await d.fetch(`${d.host}/api/v1${path}`, { ...init, headers: { Authorization: `token ${token}`, "User-Agent": UA, ...(init.body ? { "content-type": "application/json" } : {}) } });
  } catch {
    return refuse(502, "Door43 no respondió.");
  }
}

export async function readJson<T>(d: Door43, path: string): Promise<T | null> {
  const res = await call(d, path);
  if (res.status === 404) return null;
  if (!res.ok) return refuse(502, "Door43 no respondió.");
  return (await res.json()) as T;
}

const enc = encodeURIComponent;
const commentsOf = async (d: Door43, owner: string, repo: string, n: number) => (await readJson<ThreadComment[]>(d, `/repos/${enc(owner)}/${enc(repo)}/issues/${n}/comments`)) ?? refuse(400, "No existe esa conversación.");

/** Whether somebody is a member of the organization, asked with the token of whoever asks (who is one). */
export async function isMember(d: Door43, org: string, who: string, known: Map<string, boolean>): Promise<boolean> {
  const key = lower(who);
  if (known.has(key)) return known.get(key)!;
  const res = await call(d, `/orgs/${enc(org)}/members/${enc(who)}`);
  if (res.status !== 204 && res.status !== 404) return refuse(502, "Door43 no respondió.");
  known.set(key, res.status === 204);
  return res.status === 204;
}

/** The text a comment shows, without its hidden marks and what is inside code (`inert`: one span, no backslash). */
// Each piece read past leaves a space, as Door43 shows it: «@ev<!-- -->a» names @ev, not @eva. A span never crosses a
// line (`inert` writes none), so two backticks paragraphs apart hide nothing.
const shown = (body: string) => body.replace(/<!--[\s\S]*?-->/g, " ").replace(/`[^`\\\n]*`/g, " ");
const NAMED = /(?:^|[^\w@/`])@([A-Za-z0-9][A-Za-z0-9._-]*)/g;
const ADDRESS = /(?:https?:\/\/|www\.)[^\s)>\]]+/gi;
/**
 * What none of Taller's words have, and could make a link, an image or a mention Door43 shows that the two above do
 * not see: markdown links and images, HTML, entities (`&#58;`), escapes and code left open.
 */
const MARKUP = /\]\(|<[A-Za-z/!?]|&#|&[A-Za-z]+;|\\|`/;

// ---- what each kind checks and says ----

type Built = { comment: SystemComment; target?: ThreadComment[] };

/**
 * What a card brings that Taller says again, checked one by one: it was written by a person (by hand, maybe), so
 * nothing in it may be free text but its proposal, which is said inert.
 */
function checkedCard(card: DecisionEventData): DecisionEventData {
  const ok =
    BOOKS.some((b) => b.code === card.book) &&
    Number.isInteger(card.chapter) && card.chapter > 0 && card.chapter < 200 &&
    Number.isInteger(card.verse) && card.verse > 0 && card.verse < 200 &&
    LOGIN.test(card.by) &&
    card.aligners.every((one) => LOGIN.test(one)) &&
    card.tell.every((one) => LOGIN.test(one)) &&
    Number.isFinite(Date.parse(card.deadline)) && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(card.deadline) &&
    (!card.outside || (NAME.test(card.outside.owner) && NAME.test(card.outside.repo) && (!card.outside.by || LOGIN.test(card.outside.by))));
  return ok ? card : refuse(400, "La decisión tiene datos que Taller no dice.");
}
const OUTCOMES = ["aceptada", "rechazada", "realinear", "mantenida", "caducada"];

async function build(req: Request, d: Door43, by: string, now: Date, bot: string, known: Map<string, boolean>): Promise<Built> {
  const pm = tallerConfig.pmRepo;
  const facts = async (thread: number, which: string) => {
    const comments = await commentsOf(d, req.org, pm, thread);
    const found = decisionFacts(comments, which, bot);
    if (!found) return refuse(400, "No se encontró esa decisión en la conversación.");
    found.card = checkedCard(found.card);
    if (found.closed && (!LOGIN.test(found.closed.by) || !OUTCOMES.includes(found.closed.outcome) || !["consenso", "coordinacion"].includes(found.closed.how))) refuse(400, "El cierre tiene datos que Taller no dice.");
    return { comments, found };
  };
  switch (req.kind) {
    case "recordatorio-voto": {
      const data = req.data as SystemData["recordatorio-voto"];
      const { comments, found } = await facts(req.number, data.id);
      if (found.closed || remindedLately(found.lastReminderAt, now)) return unneeded();
      const voted = new Set(latestVotes(found.votes).filter((v) => v.option !== "retirado").map((v) => lower(v.by)));
      const waiting = remindedOf(data.faltan, by, found.card).filter((one) => !voted.has(lower(one)));
      if (!waiting.length) return unneeded();
      return { comment: reminderComment({ by, issue: req.number, card: found.card, waiting, now, ...(data.zona !== undefined ? { zone: data.zona } : {}) }), target: comments };
    }
    case "consenso": {
      const data = req.data as SystemData["consenso"];
      const { comments, found } = await facts(req.number, data.id);
      const { yes, no } = optionsFor(found.card.kind);
      if (data.opcion !== yes && data.opcion !== no) return refuse(400, "Esa opción no es de esta decisión.");
      if (found.closed || consensusTold(comments, found, data.opcion, bot)) return unneeded();
      const { people, against } = backersOf(found, data.opcion);
      if (against > 0 || !people.some((one) => lower(one) !== lower(found.card.by))) return unneeded();
      return { comment: consensusComment({ by, issue: req.number, card: found.card, winner: data.opcion, people, lastVoteId: found.lastVoteId }), target: comments };
    }
    case "resultado-decision": {
      const data = req.data as SystemData["resultado-decision"];
      const { found } = await facts(data.decision, data.id);
      if (found.card.parentIssue !== req.number) return refuse(400, "Esa decisión no es de esta subtarea.");
      if (!found.closed) return unneeded();
      return { comment: resultComment({ by, parent: req.number, thread: data.decision, card: found.card, closed: found.closed }) };
    }
    case "propuesta-en-origen": {
      const data = req.data as SystemData["propuesta-en-origen"];
      const { found } = await facts(data.decision, data.id);
      if (found.card.parentIssue !== req.number) return refuse(400, "Esa decisión no es de esta subtarea.");
      // Only whoever proposed it says that they did.
      if (lower(found.card.by) !== lower(by)) return refuse(403, "Esa propuesta es de otra persona.");
      return { comment: proposedComment({ by, parent: req.number, thread: data.decision, card: found.card }) };
    }
    case "sugerencia-fuera": {
      const data = req.data as SystemData["sugerencia-fuera"];
      const { found } = await facts(data.decision, data.id);
      const outside = found.card.outside;
      if (!outside || lower(outside.owner) !== lower(req.owner) || lower(outside.repo) !== lower(req.repo) || outside.number !== req.number) return refuse(400, "Esa decisión no es de esta sugerencia.");
      if (data.estado === "decidida" && !found.closed) return unneeded();
      return { comment: outsideComment({ by, estado: data.estado, card: found.card, ...(found.closed ? { outcome: found.closed.outcome } : {}), where: { owner: req.owner, repo: req.repo, number: req.number } }) };
    }
    case "revision-afinacion": {
      const said = refinementRedoComment(by, req.number, req.lang, req.data as SystemData["revision-afinacion"]);
      return said ? { comment: said } : unneeded();
    }
    case "revisar-de-nuevo": {
      const data = req.data as SystemData["revisar-de-nuevo"];
      const { comments, found } = await facts(req.number, data.id);
      if (found.closed?.outcome !== "aceptada") return unneeded();
      const said = redoComment({ by, thread: req.number, card: found.card, lang: req.lang, asked: data.pedidas, issues: data.subtareas, open: data.abiertas, ...(data.fallo ? { failed: data.fallo } : {}) });
      return said ? { comment: said, target: comments } : unneeded();
    }
    case "revision-reemplazada": {
      const data = req.data as SystemData["revision-reemplazada"];
      type Pull = { merged?: boolean; state?: string; head?: { ref?: string }; html_url?: string };
      const base = `/repos/${enc(req.owner)}/${enc(req.repo)}/pulls`;
      const earlier = (await readJson<Pull>(d, `${base}/${req.number}`)) ?? refuse(400, "No existe esa revisión.");
      // Said only once it is true: closed, and not merged.
      if (earlier.merged || lower(earlier.state ?? "") !== "closed") return unneeded();
      const head = BRANCH.test(earlier.head?.ref ?? "") ? earlier.head!.ref! : refuse(400, "Rama no válida.");
      const next = (await readJson<Pull>(d, `${base}/${data.nueva}`)) ?? refuse(400, "No existe la revisión nueva.");
      const where = next.html_url?.startsWith(`${d.host}/`) ? next.html_url : `${req.owner}/${req.repo}#${data.nueva}`;
      return { comment: replacedComment({ by, pr: req.number, issue: data.subtarea, author: data.autor, where, head }) };
    }
    case "fusion-porcion": {
      const data = req.data as SystemData["fusion-porcion"];
      type Pull = { merged?: boolean; head?: { ref?: string }; base?: { ref?: string } };
      const pull = (await readJson<Pull>(d, `/repos/${enc(req.owner)}/${enc(req.repo)}/pulls/${req.number}`)) ?? refuse(400, "No existe esa revisión.");
      // A pull request Git merged needs no line: Door43 already says it.
      if (pull.merged) return unneeded();
      const base = BRANCH.test(pull.base?.ref ?? "") ? pull.base!.ref! : refuse(400, "Rama no válida.");
      const head = BRANCH.test(pull.head?.ref ?? "") ? pull.head!.ref! : refuse(400, "Rama no válida.");
      // The subtarea is the one this pull request is the work of: its branch ends in its number.
      if (issueOfWorkHead(head) !== data.subtarea) return refuse(400, "Esa revisión no es de esa subtarea.");
      if (data.estado === "filas") return { comment: mergedComment({ by, pr: req.number, issue: data.subtarea, estado: "filas", base }) };
      const book = bookCodeFromWorkHead(head);
      if (!BOOKS.some((b) => b.code === book.toUpperCase())) return refuse(400, "Esa revisión no es de un libro.");
      // The verses are said once their work is kept: the archive tag of this subtarea, read here, gives the commit.
      const archiveRef = archiveRefName(book, data.subtarea);
      const tag = await readJson<{ commit?: { sha?: string } }>(d, `/repos/${enc(req.owner)}/${enc(req.repo)}/tags/${archiveRef.split("/").map(enc).join("/")}`);
      const workSha = tag?.commit?.sha ?? "";
      if (!/^[0-9a-f]{7,64}$/i.test(workSha)) return refuse(422, "No hay copia del trabajo de esa subtarea.", { estado: "sin-datos" });
      return { comment: mergedComment({ by, pr: req.number, issue: data.subtarea, estado: data.estado, verses: data.versos!, base, head, workSha, archiveRef }) };
    }
    case "libro-siguiente": {
      const data = req.data as SystemData["libro-siguiente"];
      const coordinators: string[] = [];
      for (const who of data.coordinadores) if (await isMember(d, req.org, who, known)) coordinators.push(who);
      if (!coordinators.length) return unneeded();
      return { comment: nextBookComment({ by, issue: req.number, book: data.libro, phase: data.fase, done: data.hechas, total: data.total, coordinators }) };
    }
    case "unidad-sin-validar": {
      const data = req.data as SystemData["unidad-sin-validar"];
      return { comment: unitProblemsComment({ by, issue: req.number, book: data.libro, place: data.lugar, groups: data.grupos }) };
    }
    case "revision-entregada": {
      const data = req.data as SystemData["revision-entregada"];
      // Said once it is true: handing in closed the subtarea.
      type Person = { login?: string };
      const issue = (await readJson<{ state?: string; closed_at?: string; assignee?: Person | null; assignees?: Person[] | null }>(d, `/repos/${enc(req.org)}/${enc(pm)}/issues/${req.number}`)) ?? refuse(400, "No existe esa subtarea.");
      if (lower(issue.state ?? "") !== "closed") return unneeded();
      // Told to whoever it was assigned to (the app names her so): with nobody assigned, to the author it names.
      const assigned = [issue.assignee, ...(issue.assignees ?? [])].map((one) => lower(one?.login ?? "")).filter(Boolean);
      if (assigned.length && !assigned.includes(lower(data.autor))) return refuse(400, "Esa subtarea no es de esa persona.");
      return { comment: handedInComment({ by, issue: req.number, closedAt: issue.closed_at, author: (await isMember(d, req.org, data.autor, known)) ? data.autor : undefined, conflicts: data.conflictos, ...(data.siguiente ? { next: data.siguiente } : {}), lang: req.lang }) };
    }
    case "conflicto-versos": {
      const data = req.data as SystemData["conflicto-versos"];
      // The record lies in the pull request of a text of this team, as a delivery's line does.
      if (!allowedPlace({ kind: "fusion-porcion", org: req.org, owner: data.owner, repo: data.repo }, undefined)) return refuse(403, "Ahí no hay textos de este equipo.");
      const here = data.lado === "entrante" ? data.subtarea : data.otra?.subtarea;
      if (here !== req.number) return refuse(400, "Esa tarjeta no es de esta subtarea.");
      // Who closed is whoever asks: the record is theirs, and so is what the card says they did.
      if (lower(data.cerro) !== lower(by)) return refuse(400, "La tarjeta la pide quien cerró.");
      const pull = (await readJson<{ head?: { ref?: string }; base?: { ref?: string } }>(d, `/repos/${enc(data.owner)}/${enc(data.repo)}/pulls/${data.pr}`)) ?? refuse(400, "No existe esa revisión.");
      const head = BRANCH.test(pull.head?.ref ?? "") ? pull.head!.ref! : refuse(400, "Rama no válida.");
      if (issueOfWorkHead(head) !== data.subtarea) return refuse(400, "Esa revisión no es de esa subtarea.");
      const book = bookCodeFromWorkHead(head).toUpperCase();
      if (!BOOKS.some((b) => b.code === book)) return refuse(400, "Esa revisión no es de un libro.");
      const base = BRANCH.test(pull.base?.ref ?? "") ? pull.base!.ref! : refuse(400, "Rama no válida.");
      // Only the record that whoever asks left there: what a person wrote is said by Taller only when it is their own.
      const record = (await commentsOf(d, data.owner, data.repo, data.pr))
        .filter((c) => lower(c.user?.login ?? "") === lower(by))
        .map((c) => parseVerseConflictsComment(c.body))
        .filter((r): r is NonNullable<typeof r> => Boolean(r) && r!.issue === data.subtarea)
        .at(-1);
      if (!record) return refuse(400, "No está el registro de esos conflictos.");
      // Every range has the form a card is built from, and the branch the card writes to is this pull request's.
      if (!fitsConflictRecord(record, base) || !record.conflicts[data.conflicto]) return refuse(400, "El registro de conflictos tiene datos que Taller no dice.");
      const checked = { issue: record.issue, bookRef: record.bookRef, trunkSha: record.trunkSha, conflicts: record.conflicts };
      if (!(await isMember(d, req.org, data.cerro, known))) return refuse(400, `@${data.cerro} no es de la organización.`);
      // Who wrote the displaced text is read from a commit, and may be a name nobody here has: the card goes all the
      // same, without naming them, since without it nobody would decide the verse.
      const otherLogin = data.otra?.login && (await isMember(d, req.org, data.otra.login, known)) ? data.otra.login : null;
      const other = data.otra ? { otherIssue: data.otra.subtarea, otherLogin } : null;
      const said = conflictCardComment({ by, pr: { owner: data.owner, repo: data.repo, number: data.pr }, record: checked, index: data.conflicto, side: data.lado, closer: data.cerro, other, book });
      return said ? { comment: said } : refuse(400, "Esa tarjeta no se puede armar.");
    }
    case "correccion-atendida": {
      const data = req.data as SystemData["correccion-atendida"];
      if (data.cerrada === req.number) return refuse(400, "La corrección no se atiende en sí misma.");
      const closed = (await readJson<{ state?: string; closed_at?: string; title?: string }>(d, `/repos/${enc(req.org)}/${enc(pm)}/issues/${data.cerrada}`)) ?? refuse(400, "No existe esa subtarea.");
      if (lower(closed.state ?? "") !== "closed") return unneeded();
      // What was asked and what was answered, read here from Door43 and said inert.
      const comments = await commentsOf(d, req.org, pm, data.cerrada);
      const answer = correctionAnswer(comments.map((c) => ({ body: c.body ?? "", by: c.user?.login ?? "" })));
      if (answer && !LOGIN.test(answer.by)) return refuse(400, "Nombre de usuario no válido.");
      const title = closed.title ?? "";
      return { comment: attendedComment({ by, issue: req.number, closedAt: closed.closed_at, closed: data.cerrada, title, answer, left: data.quedan, ...(data.pidio && await isMember(d, req.org, data.pidio, known) ? { askedBy: data.pidio } : {}), lang: req.lang }) };
    }
  }
}

/** Whoever a comment names must be of the organization, and every address in it of this Door43. */
async function guard(comment: SystemComment, d: Door43, org: string, known: Map<string, boolean>): Promise<void> {
  const text = shown(comment.body);
  if (MARKUP.test(text)) refuse(400, "El comentario tendría marcas que Taller no escribe.");
  const named = distinct([...text.matchAll(NAMED)].map((m) => m[1]!.replace(/[.-]+$/, "")));
  if (named.length > MAX_NAMED) refuse(400, "Demasiadas personas en un comentario.");
  for (const address of text.match(ADDRESS) ?? []) if (!address.startsWith(`${d.host}/`)) refuse(400, "Un enlace fuera de Door43.");
  for (const who of named) {
    if (await isMember(d, org, who, known)) continue;
    refuse(400, `@${who} no es de la organización.`);
  }
}

// ---- the request ----

const hourOf = (now: number) => Math.floor(now / 3_600_000);

/** Adds one to an hourly count; false when it was already at `max`. */
export async function within(kv: KVNamespace, key: string, max: number): Promise<boolean> {
  const count = Number(await kv.get(key)) || 0;
  if (count >= max) return false;
  await kv.put(key, String(count + 1), { expirationTtl: 2 * 3600 });
  return true;
}

/** The token of the Taller account on this Door43, if it has one and is not switched off. */
export function botToken(env: Env, host: string): string {
  if (env.BOT_DISABLED?.trim()) return "";
  return (host === "https://git.door43.org" ? env.BOT_TOKEN_DOOR43 : env.BOT_TOKEN_QA)?.trim() ?? "";
}

/** The login of the Taller account: the one of `taller.config.ts`, which the app reads too (never two of them). */
export const botLoginOf = (_env?: Env) => BOT_LOGIN;

export async function postSystem(env: Env, deps: Deps, who: { host: string; login: string }, token: string, raw: unknown): Promise<Answer> {
  const bot = botToken(env, who.host);
  if (!bot) return { status: 503, body: { estado: "sin-cuenta" } };
  const kv = env.SUBSCRIPTIONS;
  const now = deps.now();
  try {
    const req = readRequest(raw);
    if (!allowedPlace(req, env.BOT_REPOS_EXTRA)) return refuse(403, "Ahí no publica Taller.");
    const d: Door43 = { host: who.host, token, fetch: deps.fetch };
    const known = new Map<string, boolean>();
    if (!(await isMember(d, req.org, who.login, known))) return refuse(403, "Solo alguien de la organización puede pedirlo.");
    // Counted once it is somebody of the team: a stranger's requests write nothing in KV.
    const cards = req.kind === "conflicto-versos";
    const personKey = `rl:${cards ? "pc" : "p"}:${who.host}:${lower(who.login)}:${hourOf(now)}`;
    if (!(await within(kv, personKey, cards ? CARDS_HOUR : PER_PERSON_HOUR))) return refuse(429, "Demasiadas peticiones; prueba más tarde.");
    const built = await build(req, d, who.login, new Date(now), botLoginOf(env), known);
    await guard(built.comment, d, req.org, known);

    const place = `${req.owner}/${req.repo}#${req.number}`.toLowerCase();
    const once = `sys:${who.host}:${place}:${built.comment.key}`;
    const botLogin = botLoginOf(env);
    const kept = (await kv.get(once)) ?? "";
    if (kept === "hecho") return { status: 200, body: { estado: "ya-estaba" } };
    // Being posted right now by another request (two people opened the app at once): this one is asked again later,
    // in case that one never reached Door43.
    if (kept.startsWith("enviando:") && now - Number(kept.slice(9)) < SENDING_MS) return { status: 202, body: { estado: "enviando" } };
    // The key is looked for in Door43 itself: only a comment of Taller counts, whoever else wrote it by hand.
    const there = (built.target ?? (await commentsOf(d, req.owner, req.repo, req.number))).find((c) => botKey(c, botLogin) === built.comment.key);
    if (there) {
      await kv.put(once, "hecho", { expirationTtl: KEY_DAYS * 86_400 });
      return { status: 200, body: { estado: "ya-estaba", comentario: there } };
    }
    const issueKey = `rl:${cards ? "ic" : "i"}:${who.host}:${place}:${hourOf(now)}`;
    if (!(await within(kv, issueKey, cards ? CARDS_HOUR : PER_ISSUE_HOUR))) return refuse(429, "Taller ya escribió mucho aquí esta hora.");

    await kv.put(once, `enviando:${now}`, { expirationTtl: KEY_DAYS * 86_400 });
    let res: Response;
    try {
      res = await deps.fetch(`${who.host}/api/v1/repos/${enc(req.owner)}/${enc(req.repo)}/issues/${req.number}/comments`, {
        method: "POST",
        headers: { Authorization: `token ${bot}`, "User-Agent": UA, "content-type": "application/json" },
        body: JSON.stringify({ body: built.comment.body }),
        signal: AbortSignal.timeout(POST_MS),
      });
    } catch {
      // It may have been posted: the key stays, and the next request looks for it in Door43.
      return refuse(502, "Door43 no respondió a tiempo.");
    }
    if (!res.ok) {
      await kv.delete(once);
      // Door43 refused it for good (Taller may not write there, the issue is locked…): asking again would not help.
      // Taller's token no longer works (revoked, expired, the account locked): as if it had none, so the app posts with
      // the person's account and nothing is lost. A line says it, for whoever looks at the Worker's logs.
      if (res.status === 401) {
        console.error(JSON.stringify({ sistema: "token-de-taller-rechazado", host: who.host }));
        return { status: 503, body: { estado: "sin-cuenta" } };
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 429) return refuse(409, "Door43 no dejó publicar a Taller ahí.", { door43: res.status });
      return refuse(502, "Door43 no aceptó el comentario.", { door43: res.status });
    }
    await kv.put(once, "hecho", { expirationTtl: KEY_DAYS * 86_400 });
    return { status: 200, body: { estado: "publicado", comentario: await res.json().catch(() => null) } };
  } catch (err) {
    if (err instanceof Refused) return { status: err.status, body: err.status === 200 ? err.extra : { error: err.said, ...err.extra } };
    throw err;
  }
}
