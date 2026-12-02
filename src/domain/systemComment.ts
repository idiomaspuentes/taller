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
import { say, type NoticeLang } from "./noticeText";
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
  "revisar-de-nuevo": { id: string; pedidas: string[]; subtareas: number[]; abiertas: string[]; fallo?: "sin-proyecto" | "otro" };
  /** A review went to somebody else: the earlier pull request, closed, says where it went. */
  "revision-reemplazada": { nueva: number; subtarea: number; autor: string };
};
export type SystemKind = keyof SystemData;

export const SYSTEM_KINDS: SystemKind[] = ["recordatorio-voto", "consenso", "resultado-decision", "propuesta-en-origen", "sugerencia-fuera", "revisar-de-nuevo", "revision-reemplazada"];

/** Where a kind is posted: the plan repository, the repository of a text, or the issue of a suggestion. */
export const SYSTEM_PLACE: Record<SystemKind, "plan" | "texto" | "sugerencia"> = {
  "recordatorio-voto": "plan",
  consenso: "plan",
  "resultado-decision": "plan",
  "propuesta-en-origen": "plan",
  "sugerencia-fuera": "sugerencia",
  "revisar-de-nuevo": "plan",
  "revision-reemplazada": "texto",
};

/** A comment ready to post: its body (with the marks) and its key. */
export type SystemComment = { body: string; key: string };

/** Who asked for it (the login the Worker read from their token, or the person posting it themselves). */
type By = { by: string };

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

/**
 * What is said where the correction was decided: what has to be looked at again, and what is still under way; or
 * that the subtareas could not be made. Null when there is nothing to say. The words are of the language of whoever
 * confirmed the decision, as they were when their app posted them.
 */
export function redoComment(p: By & { thread: number; card: DecisionEventData; lang: NoticeLang; asked: string[]; issues: number[]; open: string[]; failed?: "sin-proyecto" | "otro" }): SystemComment | null {
  const ref = `${p.card.chapter}:${p.card.verse}`;
  const said = p.failed
    ? p.failed === "sin-proyecto"
      ? say(p.lang, "redo.failed", { ref, why: say(p.lang, "redo.noProject") })
      : say(p.lang, "redo.failedPlain", { ref })
    : [
        p.asked.length ? say(p.lang, "redo.asked", { ref, tasks: p.asked.map(processTaskName).join(", "), issues: p.issues.map((n) => `#${n}`).join(", ") }) : "",
        p.open.length ? say(p.lang, "redo.open", { ref, tasks: p.open.map(processTaskName).join(", ") }) : "",
      ]
        .filter(Boolean)
        .join(" ");
  if (!said) return null;
  return comment({ type: "revisar-de-nuevo", issue: p.thread, summary: said, data: { decisionId: decisionId(p.card) } }, `rehacer:${p.thread}:${p.card.id}`, p.by);
}

// ---- 6. a review went to somebody else ----

export function replacedComment(p: By & { pr: number; issue: number; author: string; where: string; head: string }): SystemComment {
  const said = `La subtarea #${p.issue} pasó a @${p.author}; su revisión sigue en ${p.where}. Este PR se cerró sin fusionar, y la rama «${p.head}» se queda con lo que tenía.`;
  return comment({ type: "revision-reemplazada", issue: p.pr, summary: said, data: { subtarea: p.issue } }, `reemplazo:${p.pr}`, p.by);
}
