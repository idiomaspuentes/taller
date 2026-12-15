/**
 * What the app says by itself in Door43 (a reminder to vote, that the votes agree, the result of a decision in the
 * subtarea it came from…), posted by the organization's own account, «Taller», instead of by whoever had the app
 * open (#169). The push Worker holds Taller's token and posts them (`push-worker/src/sistema.ts`); when it has no
 * account yet, the app posts the same comment with the person's own account (`src/dcs/systemComment.ts`).
 *
 * Both build each comment here, from data alone: nothing in this file touches the browser, the interface texts in
 * use or the network. What a comment says is never text the request brings: it is built from numbers, values of a
 * list and logins, and from what the conversation in Door43 already says.
 *
 * Its marks (`requestedBy`, `key`) count only on a comment whose author is Taller: anybody may write them by hand.
 */
import { tallerConfig } from "../../taller.config";
import { BOT_LOGIN } from "./botAccount";
import { AUTOMATIC_EMITTER, formatChatEvent, parseChatEvent, type ChatEvent } from "./chatEvent";
import { namedLast, refComment } from "./commentPlace";
import { bookName } from "./books";
import { processName, say, type NoticeLang } from "./noticeText";
import { optionsFor, tallyDecision, type DecisionOptionId, type DecisionOutcome } from "./alignmentDecision";
import {
  alineacionDecisionData,
  buildCloseEvent,
  buildConsensusEvent,
  CONSENSUS_EVENT,
  closeData,
  consensusData,
  decisionId,
  peopleSaid,
  readDecisionThread,
  refLabel,
  reminderSaid,
  versionOf,
  voteData,
  withdrawData,
  type CloseData,
  type DecisionEventData,
} from "./chatEvents/alineacionDecisionCore";
import { decidedComment, takenComment } from "./outsideSuggestionWords";
import { SCOPE_LABEL, type ScopeKey } from "./types";
import { PROBLEM_KEY, type UnitCheckId } from "./unitProblemKeys";
import { asksWhileOpen } from "./commentPlace";
import { classifyComment } from "./commentKind";
import { buildVerseConflictPosts, type VerseConflictSide } from "./verseConflictEvent";
import type { VerseConflictsPayload } from "./verseConflicts";
import { bookUsfmName } from "../prep/discover";

/** A failed check as `unitPublish.ts` finds it. */
type UnitProblem = { id: UnitCheckId; resource: string; where: string[] };

export { BOT_LOGIN, botKey, causedBy, isBotComment } from "./botAccount";

const lower = (login: string | undefined | null) => (login ?? "").trim().toLowerCase();

/** The kinds of comment Taller posts, and what each `datos` of a request holds. */
export type SystemData = {
  /** A reminder to vote on a decision (its thread). `zona`: the device's `getTimezoneOffset()`, for the day said. */
  "recordatorio-voto": { id: string; faltan: string[]; zona?: number };
  /** The votes agree: a person has to confirm it (the decision's thread). */
  consenso: { id: string; opcion: DecisionOptionId };
  /** How the decision ended, in the subtarea it was proposed from. */
  "resultado-decision": { decision: number; id: string };
  /** A change was proposed from this subtarea, and where the team decides it. */
  "propuesta-en-origen": { decision: number; id: string };
  /** The answer to whoever suggested a change from outside, in their issue. */
  "sugerencia-fuera": { estado: "tomada" | "decidida"; decision: number; id: string };
  /** The tasks asked to look at a corrected verse again (the decision's thread). */
  "revision-afinacion": { libro: string; capitulo: number; versiculo: number; cambio: string; pedidas: string[]; subtareas: number[]; abiertas: string[]; fallo?: "otro" };
  "revisar-de-nuevo": { id: string; pedidas: string[]; subtareas: number[]; abiertas: string[]; fallo?: "sin-proyecto" | "otro" };
  /** A review went to somebody else: the earlier pull request, closed, says where it went. */
  "revision-reemplazada": { nueva: number; subtarea: number; autor: string };
  /**
   * A subtarea landed on the group draft: its rows put in one by one (`filas`), or its verses written (`fusionados`)
   * or found there already (`ya-estaban`). In its pull request. `versos`: the range of the subtarea («3:1–8»).
   */
  "fusion-porcion": { subtarea: number; estado: "filas" | "fusionados" | "ya-estaban"; versos?: string };
  /** The first phase of a book is far enough along: the coordinators of its teams should start the next book. */
  "libro-siguiente": { libro: string; fase: string; hechas: number; total: number; coordinadores: string[] };
  /** A unit did not go to validation: what is to be corrected first, for whoever looks after each resource. */
  "unidad-sin-validar": { libro: string; lugar: string; grupos: UnitGroup[] };
  /** A review approved and handed in, told to the author of the work in her subtarea. */
  "revision-entregada": { autor: string; conflictos: number; siguiente?: NextPlace };
  /**
   * The card of one range in conflict (`conflicto`: its place in the record), for one side, in that side's subtarea.
   * The record is the one the person who closed left in the pull request (`owner`/`repo`/`pr`) of `subtarea`.
   */
  "conflicto-versos": { owner: string; repo: string; pr: number; subtarea: number; conflicto: number; lado: VerseConflictSide; cerro: string; otra?: { subtarea: number; login?: string } };
  /** A correction asked for from here was done in the subtarea `cerrada`; `quedan`: how many asked from here are not. */
  "correccion-atendida": { cerrada: number; quedan: number; pidio?: string };
};

/** Where a subtarea handed in goes: the first step of a task of the process (in a chapter), or a phase. */
export type NextPlace = { tarea: string; paso: string; capitulo?: number } | { fase: string };

/** One failed check of a unit: its id, the resource (a key of the usual list, or none) and where (safe forms only). */
export type UnitProblemData = { id: UnitCheckId; recurso: string; donde: string[]; mas: number };
/** The problems that are for the same people: the coordinators named, or else the task that looks after them. */
export type UnitGroup = { quienes: string[]; tarea?: string; problemas: UnitProblemData[] };
export type SystemKind = keyof SystemData;

export const SYSTEM_KINDS: SystemKind[] = ["recordatorio-voto", "consenso", "resultado-decision", "propuesta-en-origen", "sugerencia-fuera", "revisar-de-nuevo", "revision-afinacion", "revision-reemplazada", "fusion-porcion", "libro-siguiente", "unidad-sin-validar", "revision-entregada", "conflicto-versos", "correccion-atendida"];

/** Where a kind is posted: the plan repository, the repository of a text, or the issue of a suggestion. */
export const SYSTEM_PLACE: Record<SystemKind, "plan" | "texto" | "sugerencia"> = {
  "recordatorio-voto": "plan",
  consenso: "plan",
  "resultado-decision": "plan",
  "propuesta-en-origen": "plan",
  "sugerencia-fuera": "sugerencia",
  "revision-afinacion": "plan",
  "revisar-de-nuevo": "plan",
  "revision-reemplazada": "texto",
  "fusion-porcion": "texto",
  "libro-siguiente": "plan",
  "unidad-sin-validar": "plan",
  "revision-entregada": "plan",
  "conflicto-versos": "plan",
  "correccion-atendida": "plan",
};

/** A comment ready to post: its body (with the marks) and its key. */
export type SystemComment = { body: string; key: string };

/** Who asked for it (the login the Worker read from their token, or the person posting it themselves). */
type By = { by: string };

// A new hand-in after reopening needs its own notification. Older servers may omit closed_at.
function closureKey(at?: string) {
  const instant = Date.parse(at ?? "");
  return Number.isFinite(instant) ? ":" + instant : "";
}

function comment(event: Omit<ChatEvent, "schema" | "emitter"> & { emitter?: string }, key: string, by: string, visible?: string): SystemComment {
  return { key, body: formatChatEvent({ ...event, emitter: AUTOMATIC_EMITTER, requestedBy: by, key }, visible ? { visible } : {}) };
}

/**
 * Text that came from a conversation (the words of a proposal) said again by Taller: nobody is mentioned and nothing
 * is a link, whatever it holds. A login or an address stays readable, inside code.
 */
export function inert(text: string): string {
  // All of it in one span of code: Door43 makes nothing inside it a mention, a link, an image or markup, whatever
  // escapes, entities or brackets it holds. Backslashes go too: inside code they are shown, and a guard reads less.
  const plain = text.replace(/\s+/g, " ").trim().replace(/[`\\]/g, "'");
  return plain ? `\`${plain}\`` : "";
}

// ---- what a decision's thread says ----

export type ThreadComment = { id: number; body?: string | null; created_at?: string; user?: { login?: string } | null };

export type DecisionFacts = {
  /** The card of the decision as it is worded now (the newest version). */
  card: DecisionEventData;
  votes: ReturnType<typeof readDecisionThread>["votes"];
  since?: string;
  closed?: CloseData;
  /** When somebody was last reminded to vote on it. */
  lastReminderAt?: string;
  /** The comment of the newest vote or withdrawal: a consensus after it is a new one. */
  lastVoteId: number;
};

/**
 * Whether a comment may say what its marker says. The marker is anybody's to write, so a card, a vote, a withdrawal
 * or a close counts only from the person it names as its author (`by`); what the app says by itself (a reminder, a
 * consensus), only from Taller, or from an old comment of the app posted with a person's account (one without
 * `requestedBy`). Without it, one member could write the votes of the others, or close a decision, by hand.
 */
function saidByItsAuthor(event: ChatEvent, comment: ThreadComment, bot: string): boolean {
  const author = lower(comment.user?.login);
  if (!author) return false;
  // Only these two were ever posted by the app with a person's account; whatever else says «automatico» is a person's.
  // From Taller; from an old one (no `requestedBy`); or from the person's own account when there was no Taller
  // account (its `requestedBy` is the author).
  if (event.type === "alineacion-recordatorio" || event.type === CONSENSUS_EVENT) return author === lower(bot) || !event.requestedBy || lower(event.requestedBy) === author;
  const card = alineacionDecisionData(event);
  if (card) return lower(card.by) === author;
  const said = voteData(event) ?? withdrawData(event) ?? closeData(event);
  if (said) return lower(said.by) === author;
  const edit = event.data as { by?: string } | undefined;
  return !edit?.by || lower(edit.by) === author;
}

/**
 * What the thread of a decision says about the decision `id` (its id inside the card, not `ad:…`); null without its
 * card. Only what each person may say counts (`saidByItsAuthor`).
 */
export function decisionFacts(comments: ThreadComment[], id: string, bot: string = BOT_LOGIN): DecisionFacts | null {
  const events = comments.flatMap((c) => {
    const event = parseChatEvent(c.body);
    return event && saidByItsAuthor(event, c, bot) ? [{ event, at: c.created_at ?? "", id: c.id }] : [];
  });
  const cards = events.map((e) => alineacionDecisionData(e.event)).filter((d): d is DecisionEventData => Boolean(d) && d!.id === id);
  if (!cards.length) return null;
  const card = cards.reduce((a, b) => (versionOf(b) >= versionOf(a) ? b : a));
  const thread = readDecisionThread(events, decisionId(card));
  const closed = thread.closed ? closeData(thread.closed) ?? undefined : undefined;
  const reminders = events.filter((e) => e.event.type === "alineacion-recordatorio").map((e) => e.at).sort();
  const lastVoteId = events.reduce((last, e) => {
    const v = voteData(e.event) ?? withdrawData(e.event);
    return v && v.decisionId === decisionId(card) ? Math.max(last, e.id) : last;
  }, 0);
  return { card, votes: thread.votes, ...(thread.since ? { since: thread.since } : {}), ...(closed ? { closed } : {}), ...(reminders.length ? { lastReminderAt: reminders.at(-1)! } : {}), lastVoteId };
}

/** Whether a consensus on this option was already told after the newest vote (the thread may be read again). */
export function consensusTold(comments: ThreadComment[], facts: DecisionFacts, option: DecisionOptionId, bot: string = BOT_LOGIN): boolean {
  return comments.some((c) => {
    const event = parseChatEvent(c.body);
    if (event && !saidByItsAuthor(event, c, bot)) return false;
    const said = event ? consensusData(event) : null;
    return Boolean(said && said.decisionId === decisionId(facts.card) && said.winner === option && c.id > facts.lastVoteId);
  });
}

/**
 * Who has voted for an option, the proposer first (who backs it without voting), counting the votes on the wording in
 * hand; and whether anybody stands against it. Levels are not read: whoever voted is named, as the consensus does.
 */
export function backersOf(facts: Pick<DecisionFacts, "card" | "votes" | "since">, option: DecisionOptionId): { people: string[]; against: number } {
  const since = facts.since ? Date.parse(facts.since) : NaN;
  const votes = Number.isFinite(since) ? facts.votes.filter((v) => Date.parse(v.at) > since) : facts.votes;
  const { card } = facts;
  const tally = tallyDecision({ kind: card.kind, votes, proposer: card.by, authors: card.aligners, levels: {}, thresholds: card.thresholds, deadline: card.deadline, now: new Date(0) });
  const { yes, no } = optionsFor(card.kind);
  const other = option === yes ? no : yes;
  const proposer = lower(card.by);
  return { people: tally.counts[option].people, against: tally.counts[other].people.filter((p) => lower(p) !== proposer).length };
}

// ---- 1. a reminder to vote ----

const HOUR = 3_600_000;

/** How near the deadline is: more than a day away, within a day, or passed. */
export function reminderStage(deadline: string, now: Date): "plazo" | "cerca" | "vencido" {
  const end = Date.parse(deadline);
  if (!Number.isFinite(end)) return "plazo";
  const left = end - now.getTime();
  return left <= 0 ? "vencido" : left <= 24 * HOUR ? "cerca" : "plazo";
}

/** The same decision is reminded once a day at most, whoever asks. */
export function remindedLately(lastReminderAt: string | undefined, now: Date): boolean {
  const last = lastReminderAt ? Date.parse(lastReminderAt) : NaN;
  return Number.isFinite(last) && now.getTime() - last < 24 * HOUR;
}

/**
 * Who a reminder names: who is waited for, but not whoever asked for it (they are reminding the others, and a
 * mention of oneself would reach nobody) nor whoever proposed it.
 */
export function remindedOf(waiting: string[], by: string, card: Pick<DecisionEventData, "by">): string[] {
  return waiting.filter((one) => lower(one) !== lower(by) && lower(one) !== lower(card.by));
}

export function reminderComment(p: By & { issue: number; card: DecisionEventData; waiting: string[]; now: Date; zone?: number }): SystemComment {
  p = { ...p, waiting: remindedOf(p.waiting, p.by, p.card) };
  const stage = reminderStage(p.card.deadline, p.now);
  const summary = reminderSaid({
    due: stage === "plazo" ? null : stage,
    who: peopleSaid(p.waiting),
    many: p.waiting.length > 1,
    kind: p.card.kind,
    by: p.card.by,
    ref: refLabel(p.card),
    deadline: p.card.deadline,
    minIndependent: p.card.thresholds.minIndependent,
    ...(p.zone !== undefined ? { zone: p.zone } : {}),
  });
  const day = p.now.toISOString().slice(0, 10);
  return comment({ type: "alineacion-recordatorio", issue: p.issue, summary, mentions: p.waiting }, `recordatorio:${p.issue}:${p.card.id}:${stage}:${day}`, p.by);
}

// ---- 2. the votes agree ----

export function consensusComment(p: By & { issue: number; card: DecisionEventData; winner: DecisionOptionId; people: string[]; lastVoteId: number }): SystemComment {
  const event = buildConsensusEvent({ issue: p.issue, data: p.card, winner: p.winner, people: p.people });
  return comment(event, `consenso:${p.issue}:${p.card.id}:${p.winner}:${p.lastVoteId}`, p.by, namedLast(event.summary, event.mentions ?? []));
}

// ---- 3. the result, in the subtarea it was proposed from ----

export function resultComment(p: By & { parent: number; thread: number; card: DecisionEventData; closed: Pick<CloseData, "outcome" | "how" | "by"> }): SystemComment {
  const closing = buildCloseEvent({ issue: p.thread, data: p.card, outcome: p.closed.outcome, how: p.closed.how, by: p.closed.by, aligners: p.card.aligners });
  const said = `${closing.summary} Se decidió en #${p.thread}.`;
  return comment(
    { type: "alineacion-resultado", issue: p.parent, summary: said, data: { decision: p.thread, decisionId: decisionId(p.card), outcome: p.closed.outcome } },
    `resultado:${p.thread}:${p.card.id}`,
    p.by,
    refComment(p.card.book, `${p.card.chapter}:${p.card.verse}`, said),
  );
}

// ---- 3b. a proposal was made from this subtarea ----

export function proposedComment(p: By & { parent: number; thread: number; card: DecisionEventData }): SystemComment {
  const said =
    p.card.kind === "proposal"
      ? `@${p.card.by} propone un cambio; el equipo lo decide en #${p.thread}.`
      : `@${p.card.by} tiene una objeción a la alineación; el equipo lo decide en #${p.thread}.`;
  return comment(
    { type: "alineacion-propuesta-origen", issue: p.parent, summary: said, data: { decision: p.thread, decisionId: decisionId(p.card) } },
    `propuesta:${p.thread}:${p.card.id}`,
    p.by,
    refComment(p.card.book, `${p.card.chapter}:${p.card.verse}`, said),
  );
}

// ---- 4. the answer to a suggestion from outside ----

export function outsideComment(p: By & { estado: "tomada" | "decidida"; card: DecisionEventData; outcome?: DecisionOutcome; where: { owner: string; repo: string; number: number } }): SystemComment {
  const ref = `${bookName(p.card.book)} ${p.card.chapter}:${p.card.verse}`;
  const said = p.estado === "tomada" ? takenComment(ref) : decidedComment(p.outcome ?? "rechazada", ref, inert(p.card.newText));
  const summary = said.replace(/\s+/g, " ").trim();
  return comment(
    { type: "sugerencia-respuesta", issue: p.where.number, summary, data: { estado: p.estado, ...(p.outcome ? { outcome: p.outcome } : {}) } },
    `fuera:${p.where.owner}/${p.where.repo}#${p.where.number}:${p.estado}`.toLowerCase(),
    p.by,
    said,
  );
}

// ---- 5. look at a corrected verse again ----

function processTask(id: string): { id?: string; name?: string } | undefined {
  for (const pack of tallerConfig.processes) {
    for (const workflow of (pack.workflows ?? []) as { tasks?: { id?: string; name?: string }[] }[]) {
      const task = (workflow.tasks ?? []).find((row) => row.id === id);
      if (task) return task;
    }
  }
  return undefined;
}

/** Whether a process has a task with this id: the only tasks a correction asks to look at a verse again. */
export const isProcessTask = (id: string): boolean => Boolean(processTask(id));

/** The name a process gives a task, in Spanish as the plan has it; the id when no process has it. */
export const processTaskName = (id: string): string => processTask(id)?.name || id;

type RedoReport = { lang: NoticeLang; asked: string[]; issues: number[]; open: string[]; failed?: "sin-proyecto" | "otro" };

function redoText(p: RedoReport, ref: string): string {
  return p.failed
    ? p.failed === "sin-proyecto"
      ? say(p.lang, "redo.failed", { ref, why: say(p.lang, "redo.noProject") })
      : say(p.lang, "redo.failedPlain", { ref })
    : [
        p.asked.length ? say(p.lang, "redo.asked", { ref, tasks: p.asked.map(processTaskName).join(", "), issues: p.issues.map((n) => `#${n}`).join(", ") }) : "",
        p.open.length ? say(p.lang, "redo.open", { ref, tasks: p.open.map(processTaskName).join(", ") }) : "",
      ]
        .filter(Boolean)
        .join(" ");
}

export function refinementRedoComment(by: string, issue: number, lang: NoticeLang, d: SystemData["revision-afinacion"]): SystemComment | null {
  const ref = `${d.capitulo}:${d.versiculo}`;
  const said = redoText({ lang, asked: d.pedidas, issues: d.subtareas, open: d.abiertas, ...(d.fallo ? { failed: d.fallo } : {}) }, ref);
  if (!said) return null;
  const key = `afinacion:${issue}:${d.libro}:${ref}:${d.cambio}`;
  return comment({ type: "revisar-de-nuevo", issue, summary: said }, key, by, refComment(d.libro, ref, said));
}

/**
 * What is said where the correction was decided: what has to be looked at again, and what is still under way; or
 * that the subtareas could not be made. Null when there is nothing to say. The words are of the language of whoever
 * confirmed the decision, as they were when their app posted them.
 */
export function redoComment(p: By & RedoReport & { thread: number; card: DecisionEventData }): SystemComment | null {
  const ref = `${p.card.chapter}:${p.card.verse}`;
  const said = redoText(p, ref);
  if (!said) return null;
  return comment({ type: "revisar-de-nuevo", issue: p.thread, summary: said, data: { decisionId: decisionId(p.card) } }, `rehacer:${p.thread}:${p.card.id}`, p.by);
}

// ---- 6. a review went to somebody else ----

export function replacedComment(p: By & { pr: number; issue: number; author: string; where: string; head: string }): SystemComment {
  const said = `La subtarea #${p.issue} pasó a @${p.author}; su revisión sigue en ${p.where}. Este PR se cerró sin fusionar, y la rama «${p.head}» se queda con lo que tenía.`;
  return comment({ type: "revision-reemplazada", issue: p.pr, summary: said, data: { subtarea: p.issue } }, `reemplazo:${p.pr}`, p.by);
}

// ---- 7. a subtarea landed on the group draft ----

/** A range of verses as a subtarea's title gives it: «3», «3:1», «3:1–8». */
export const VERSE_RANGE = /^\d{1,3}(?::\d{1,3}(?:[–-]\d{1,3})?)?$/;

/**
 * What its pull request says once a subtarea landed. `base` and `head` are the pull request's own branches; `workSha`
 * the commit its archive tag (`archiveRef`) keeps. Shown as before: the conversation reads the line it always read.
 */
export function mergedComment(p: By & { pr: number; issue: number; estado: SystemData["fusion-porcion"]["estado"]; verses?: string; base: string; head?: string; workSha?: string; archiveRef?: string }): SystemComment {
  if (p.estado === "filas") {
    const said = `Filas de #${p.issue} puestas en «${p.base}» una por una (las líneas vecinas de otro pasaje impedían la fusión Git). El PR se cierra sin fusión Git.`;
    return comment({ type: "rows-merged", issue: p.issue, summary: `Filas de #${p.issue} puestas en el borrador grupal una por una`, data: { pr: p.pr } }, `fusion:${p.pr}:filas`, p.by, said);
  }
  const tail = `El PR se cierra sin fusión Git; los commits de «${p.head}» (${p.workSha}) quedan en la etiqueta «${p.archiveRef}».`;
  const said =
    p.estado === "fusionados"
      ? `Versículos ${p.verses} de #${p.issue} fusionados en «${p.base}» (solo los versículos que cambiaron). ${tail}`
      : `Versículos ${p.verses} de #${p.issue} ya estaban en «${p.base}»: sin cambios en el tronco. ${tail}`;
  const summary = p.estado === "fusionados" ? `Versículos ${p.verses} guardados en el borrador grupal` : `Versículos ${p.verses} ya estaban en el borrador grupal`;
  return comment({ type: "verses-merged", issue: p.issue, summary, data: { pr: p.pr } }, `fusion:${p.pr}:${p.estado}:${p.workSha}`, p.by, said);
}

// ---- 10. time to start the next book ----

type Named = { id?: string; name?: string; names?: Partial<Record<string, string>> };
type Workflow = { phases?: Named[]; tasks?: (Named & { steps?: Named[] })[] };
const workflows = (): Workflow[] => tallerConfig.processes.flatMap((pack) => (pack.workflows ?? []) as Workflow[]);

/** A phase of a process by its id. */
export const processPhase = (id: string): Named | undefined => workflows().flatMap((w) => w.phases ?? []).find((row) => row.id === id);
/** A step of a task of a process, by their ids. */
export const processStep = (taskId: string, stepId: string): Named | undefined =>
  workflows()
    .flatMap((w) => w.tasks ?? [])
    .find((task) => task.id === taskId)
    ?.steps?.find((step) => step.id === stepId);

const nameIn = (row: Named, lang: NoticeLang): string => (lang !== "es" && row.names?.[lang]) || processName(row.name ?? "", lang);

export function nextBookComment(p: By & { issue: number; book: string; phase: string; done: number; total: number; coordinators: string[] }): SystemComment {
  const phase = processPhase(p.phase)?.name || p.phase;
  const said = `${p.coordinators.map((login) => `@${login}`).join(" ")} ${phase} de ${bookName(p.book) || p.book} va en ${p.done} de ${p.total}. Conviene empezar ya el libro siguiente, para que el equipo lo encuentre listo al terminar este.`;
  return comment({ type: "libro-siguiente", issue: p.issue, summary: said, mentions: p.coordinators }, `libro:${p.book.toUpperCase()}:${p.phase}`, p.by);
}

// ---- 11. a unit did not go to validation ----

/** Most places a line names; past them it ends in «…». */
const WHERE_MAX = 12;
const REF = String.raw`(?:\d{1,3}|front):(?:\d{1,3}(?:[–-]\d{1,3})?|intro)|\d{1,3}`;
/** The forms a place of a problem may have: a verse, a row («1:3 · abcd»), an article («bible/kt/god.md», «translate/figs-idiom»). */
const SAFE_WHERE = new RegExp(String.raw`^(?:(?:${REF})(?: · (?:[A-Za-z0-9]{4}|—))?|[a-z0-9_-]+(?:/[a-z0-9_-]+){1,3}(?:\.md)?)$`);

/**
 * A failed check as Taller may say it: its places only in the forms above. A row whose id is not one (what the check
 * `row-id` is about) keeps its verse and loses its id; anything else is left out, and counted in `mas`.
 */
export function unitProblemData(problem: UnitProblem): UnitProblemData {
  const kept: string[] = [];
  let mas = 0;
  for (const raw of problem.where) {
    const one = raw.trim();
    const row = / · /.test(one) ? one.slice(0, one.indexOf(" · ")) : null;
    const safe = SAFE_WHERE.test(one) ? one : row !== null && SAFE_WHERE.test(row) ? `${row} · —` : null;
    if (safe && kept.length < WHERE_MAX) kept.push(safe);
    else mas++;
  }
  return { id: problem.id, recurso: problem.resource in SCOPE_LABEL ? problem.resource : "", donde: kept, mas };
}

export const isSafeWhere = (one: string): boolean => SAFE_WHERE.test(one);

function problemSaid(row: UnitProblemData): string {
  const label = row.recurso ? `${SCOPE_LABEL[row.recurso as ScopeKey]}: ` : "";
  const where = row.donde.length || row.mas ? ` ${row.donde.join(", ")}${row.mas ? "…" : ""}` : "";
  return `${label}${say("es", PROBLEM_KEY[row.id])}${where}`;
}

/** A short fingerprint of a text (FNV-1a), for a key that changes when the problems do. */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

export function unitProblemsComment(input: By & { issue: number; book: string; place: string; groups: UnitGroup[] }): SystemComment {
  // Each login once, whatever its case, so the app and the Worker (which drops repeats) say the same and key it alike.
  const once = (logins: string[]) => logins.filter((one, at) => logins.findIndex((other) => other.toLowerCase() === one.toLowerCase()) === at);
  const p = { ...input, groups: input.groups.map((group) => ({ ...group, quienes: once(group.quienes) })) };
  const head = `La unidad ${p.book} ${p.place} todavía no pasó a validación: hay algo que corregir antes.`;
  const said = [head, ...p.groups.map((group) => `\n${group.quienes.map((login) => `@${login}`).join(" ") || (group.tarea ? processTaskName(group.tarea) : "")}\n${group.problemas.map((row) => `- ${problemSaid(row)}`).join("\n")}`)].join("\n");
  const mentions = [...new Set(p.groups.flatMap((group) => group.quienes))];
  const key = `unidad:${p.issue}:${fingerprint(JSON.stringify({ book: p.book, place: p.place, groups: p.groups }))}`;
  // The conversation shows the summary: all of it, as it showed the whole comment when a person posted it.
  return comment({ type: "unidad-sin-validar", issue: p.issue, summary: said, ...(mentions.length ? { mentions } : {}) }, key, p.by);
}

// ---- 12. a review handed in ----

/** «Después pasa a «Lectura grupal» del capítulo 3.»: where the work goes now, in the reader's language. */
function goesSaid(next: NextPlace | undefined, lang: NoticeLang): string {
  if (!next) return "";
  if ("fase" in next) {
    const phase = processPhase(next.fase);
    return phase ? say(lang, "tc.goesTo.phase", { phase: nameIn(phase, lang) }) : "";
  }
  const step = processStep(next.tarea, next.paso);
  if (!step) return "";
  return next.capitulo ? say(lang, "tc.goesTo.step", { step: nameIn(step, lang), n: next.capitulo }) : say(lang, "tc.goesTo.stepNoChapter", { step: nameIn(step, lang) });
}

/**
 * Told to the author in her subtarea, in the language of whoever approved it (as their app said it): who approved
 * and handed it in (`by`, the reviewer), and where it goes, or how many verses clash.
 */
export function handedInComment(p: By & { issue: number; author: string | undefined; conflicts: number; closedAt?: string; next?: NextPlace; lang: NoticeLang }): SystemComment {
  const goes = goesSaid(p.next, p.lang);
  const note = p.conflicts
    ? say(p.lang, p.conflicts === 1 ? "rv.handedInNoteConflictOne" : "rv.handedInNoteConflictMany", { c: p.conflicts })
    : `${say(p.lang, "rv.handedInNote")}${goes ? ` ${goes}` : ""}`;
  const said = `${p.author ? `@${p.author} ` : ""}${note.replace("{who}", `@${p.by}`)}`;
  return comment({ type: "revision-entregada", issue: p.issue, summary: said, ...(p.author ? { mentions: [p.author] } : {}) }, `entregada:${p.issue}${closureKey(p.closedAt)}`, p.by);
}

// ---- 8. verses in conflict: the cards in the conversations ----

/** What the pull request's own record of the conflicts says (`verseConflicts.ts`), as its card needs it. */
export type ConflictRecord = Pick<VerseConflictsPayload, "issue" | "bookRef" | "trunkSha" | "conflicts">;

/** At most this many ranges in one record: its cards are posted at once, one per side. */
export const MAX_CONFLICTS = 50;

/**
 * Whether Taller may say a record of conflicts: every range and candidate has the form a card is built from. The
 * Worker refuses any other, and the app checks the same before asking, to post the old way instead. Its texts are a
 * person's, said inert; `bookRef` must be the branch of the pull request it lies in, since the card writes there.
 */
export function fitsConflictRecord(record: { issue?: unknown; bookRef?: unknown; trunkSha?: unknown; conflicts?: unknown }, base: string): record is ConflictRecord & { trunkSha: string } {
  const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
  const verse = (n: unknown) => Number.isInteger(n) && (n as number) > 0 && (n as number) < 200;
  const range = (one: Record<string, unknown>) => verse(one.from) && verse(one.to) && (one.from as number) <= (one.to as number);
  const candidate = (one: unknown) =>
    object(one) && (one.source === "tronco" || one.source === "entrante") && Number.isInteger(one.sideIndex) && (one.sideIndex as number) >= -1 && (one.sideIndex as number) < 100 &&
    range(one) && typeof one.text === "string" && one.text.length <= 4000;
  const conflict = (one: unknown) =>
    object(one) && verse(one.chapter) && range(one) && (one.kind === "texto" || one.kind === "estructura") && (one.kept === "ultimo" || one.kept === "tronco") &&
    Array.isArray(one.candidates) && one.candidates.length >= 1 && one.candidates.length <= 10 && one.candidates.every(candidate);
  return (
    Number.isInteger(record.issue) && (record.issue as number) > 0 &&
    typeof record.bookRef === "string" && record.bookRef === base &&
    typeof record.trunkSha === "string" && /^[0-9a-f]{7,64}$/i.test(record.trunkSha) &&
    Array.isArray(record.conflicts) && record.conflicts.length >= 1 && record.conflicts.length <= MAX_CONFLICTS && record.conflicts.every(conflict)
  );
}

/**
 * The card of one range in conflict, for one side: on the subtarea that closed (`entrante`) or on the one whose text
 * it displaced (`desplazado`). Built from the record the person who closed left in the pull request; the verse texts
 * are said inert, as Taller says any text of a person.
 */
export function conflictCardComment(p: By & { pr: { owner: string; repo: string; number: number }; record: ConflictRecord; index: number; side: VerseConflictSide; closer: string; other: { otherIssue: number; otherLogin: string | null } | null; book: string }): SystemComment | null {
  const conflict = p.record.conflicts[p.index];
  if (!conflict || !p.record.trunkSha) return null;
  const [post] = buildVerseConflictPosts({
    payload: { ...p.record, conflicts: [conflict] },
    closer: p.closer,
    pr: p.pr,
    book: p.book,
    usfmPath: bookUsfmName(p.book),
    others: [p.other],
    stamp: p.record.trunkSha.slice(0, 12),
    quote: (text) => inert(text) || "(vacío)",
  }).filter((one) => (one.event.data as { side?: string } | undefined)?.side === p.side);
  if (!post) return null;
  const { schema: _schema, emitter: _emitter, ...event } = post.event;
  const decision = post.event.decision?.id ?? "";
  const visible = post.body.replace(/\n\n<!-- tas:chat-event [\s\S]*$/, "");
  return comment(event, `conflicto:${decision}:${p.side}`, p.by, visible);
}

// ---- 9. a correction asked for was attended ----

/** Most of what was answered that is said again. */
const SAID_MAX = 240;

/**
 * The last thing a person said in the conversation of a correction (how it was answered, what was changed), without
 * the names it began with: they are of the team that corrected, and named again they would be told again.
 */
export function correctionAnswer(comments: { body: string; by: string }[]): { text: string; by: string } | null {
  const answer = [...comments].reverse().find((one) => classifyComment(one.body).kind === "humano" && !asksWhileOpen(one.body) && classifyComment(one.body).text.trim());
  if (!answer) return null;
  const text = classifyComment(answer.body).text.replace(/^(\*\*[^*]+\*\*\s*—\s*)?(?:\s*@[\w-]+)+[\s,:]*/, "$1").replace(/\s+/g, " ").trim();
  const said = text.length > SAID_MAX ? `${text.slice(0, SAID_MAX - 1).trimEnd()}…` : text;
  return said ? { text: said, by: answer.by } : null;
}

/**
 * Told where the correction was asked: what was asked (the title of the subtarea that did it) and what was answered,
 * both said inert, and whether the others asked for are back. In the language of whoever closed it.
 */
export function attendedComment(p: By & { issue: number; closed: number; closedAt?: string; title: string; answer: { text: string; by: string } | null; left: number; askedBy?: string; lang: NoticeLang }): SystemComment {
  const said = [
    `${p.askedBy ? `@${p.askedBy} ` : ""}${say(p.lang, "cx.attended", { title: inert(p.title.trim() || `#${p.closed}`) })}`,
    p.answer ? say(p.lang, "cx.attendedSaid", { who: p.answer.by, text: inert(p.answer.text) }) : "",
    p.left ? say(p.lang, "cx.stillOpen", { n: p.left }) : say(p.lang, "cx.allBack"),
  ]
    .filter(Boolean)
    .join(" ");
  return comment({ type: "correccion-atendida", issue: p.issue, summary: said, data: { subtarea: p.closed }, ...(p.askedBy ? { mentions: [p.askedBy] } : {}) }, `atendida:${p.closed}${closureKey(p.closedAt)}`, p.by);
}
