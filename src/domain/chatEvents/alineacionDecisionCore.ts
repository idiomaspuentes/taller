/**
 * The words and the reading of a team decision about an alignment that need nothing but data: what the card, a vote,
 * the consensus, the closing and a reminder say, and what the thread of a decision says about it. The push Worker
 * builds the comments of the Taller account from them (`systemComment.ts`), so this file must not import the
 * alignment libraries or anything of the browser. `alineacionDecision.ts` re-exports all of it.
 */
import type { AlignmentGroup } from "@usfm-tools/types";
import type { ChatEvent } from "../chatEvent";
import {
  LATE_APPROVALS,
  type DecisionKind,
  type DecisionOptionId,
  type DecisionOutcome,
  type DecisionThresholds,
  type DecisionVote,
} from "../alignmentDecision";

/** What the card carries to draw a verse: the original with its glosses and the draft words. */
export type DecisionView = {
  rtl: boolean;
  original: { surface: string; strong: string; lemma: string; morph?: string; occurrence: number; occurrences: number; gloss: string }[];
  /** The draft words before and after (equal unless the decision edits the text). */
  draftBefore: { surface: string; occurrence: number; occurrences: number }[];
  draftAfter: { surface: string; occurrence: number; occurrences: number }[];
};

/** The same words, whatever the spaces between them (as `sameText` of `verseEditView.ts` compares them). */
function sameWords(a: string, b: string): boolean {
  const words = (text: string) => text.trim().split(/\s+/).filter(Boolean).join(" ");
  return words(a) === words(b);
}

export const DECISION_EVENT = "alineacion-decision";
export const VOTE_EVENT = "alineacion-voto";
export const CLOSE_EVENT = "alineacion-cierre";
export const CONSENSUS_EVENT = "alineacion-consenso";
export const WITHDRAW_EVENT = "alineacion-retiro";
export const EDIT_EVENT = "alineacion-edicion";

/** What a vote says, of one person and of several: «@ana está de acuerdo con la propuesta». */
export const VOTE_SAID: Record<DecisionOptionId, { one: string; many: string }> = {
  aceptar: { one: "está de acuerdo con la propuesta", many: "están de acuerdo con la propuesta" },
  rechazar: { one: "no está de acuerdo con la propuesta", many: "no están de acuerdo con la propuesta" },
  cambiar: { one: "piensa que hay que cambiar la alineación", many: "piensan que hay que cambiar la alineación" },
  mantener: { one: "piensa que la alineación debe quedar como está", many: "piensan que la alineación debe quedar como está" },
};

/** «@ana», «@ana y @bea», «@ana, @bea y @carla». */
export function peopleSaid(logins: string[]): string {
  const at = logins.map((login) => `@${login}`);
  return at.length > 1 ? `${at.slice(0, -1).join(", ")} y ${at.at(-1)}` : (at[0] ?? "");
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/**
 * «2 de noviembre», from an ISO time, by the calendar of the place it was written in. `zone`: that place's
 * `getTimezoneOffset()`, for whoever words it somewhere else (the push Worker runs in UTC).
 */
export function daySaid(iso: string, zone?: number): string {
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime())) return iso.slice(0, 10);
  if (zone === undefined) return `${at.getDate()} de ${MONTHS[at.getMonth()]}`;
  const there = new Date(at.getTime() - zone * 60_000);
  return `${there.getUTCDate()} de ${MONTHS[there.getUTCMonth()]}`;
}

/**
 * What a reminder to vote says. Past the deadline it says what closes the decision then, as `tallyDecision` counts it:
 * a proposal with a few people more and nobody against; an objection only by whoever coordinates. It promised the
 * shortcut of the proposals to objections too (review of 13 November).
 *
 * It speaks as the notices do (Abel, 2 December 2026): «tú» to one person, «ustedes» to several. The reminder is what
 * reaches the phone, and whoever reads it alone is told «falta tu voto», never «falta su voto».
 */
export function reminderSaid(params: {
  due: "vencido" | "cerca" | null;
  /** Who is reminded, as said («@ana y @carla»). */
  who: string;
  /** Whether `who` is more than one person. */
  many: boolean;
  kind: DecisionKind;
  by: string;
  ref: string;
  deadline: string;
  minIndependent: number;
  /** See `daySaid`. */
  zone?: number;
}): string {
  const what = `la ${params.kind === "proposal" ? "propuesta" : "objeción"} de @${params.by} sobre ${params.ref}`;
  if (params.due === "vencido") {
    const enough = Math.min(LATE_APPROVALS, Math.max(1, params.minIndependent));
    const rule =
      params.kind === "proposal"
        ? `Ahora, si nadie está en contra, basta con que ${enough === 1 ? "una persona que no la propuso ni alineó el versículo esté" : `${enough} personas que no la propusieron ni alinearon el versículo estén`} de acuerdo.`
        : "Ahora la decide quien coordina el equipo.";
    return `${params.who}: ya pasó el plazo para opinar sobre ${what}. ${rule} ${params.many ? "Si quieren opinar, todavía pueden." : "Si quieres opinar, todavía puedes."}`;
  }
  const vote = params.many ? "su voto" : "tu voto";
  if (params.due === "cerca") return `${params.who}: mañana vence el plazo para opinar sobre ${what}. Falta ${vote}.`;
  return `${params.who}: falta ${vote} sobre ${what}. Se decide antes del ${daySaid(params.deadline, params.zone)}.`;
}

export type DecisionEventData = {
  id: string;
  kind: DecisionKind;
  book: string;
  chapter: number;
  verse: number;
  by: string;
  note: string;
  baseHash: string;
  /** Where the proposal file lives in the text repository. */
  path: string;
  /** The links now and the links proposed, as readable lines (for whoever reads the issue on Door43). */
  before: string[];
  after: string[];
  /** The same links as data, so the card can draw the boxes. */
  groupsBefore: AlignmentGroup[];
  groupsAfter: AlignmentGroup[];
  /** The words of the verse (original with glosses, draft before and after). */
  view: DecisionView;
  /** The verse text before and after; equal unless the proposal edits the draft. */
  oldText: string;
  newText: string;
  /** Objections: the words of the original it is about. */
  words: string[];
  deadline: string;
  thresholds: DecisionThresholds;
  aligners: string[];
  /** The people of the team that has the task: they are told when the decision opens and when it is applied. */
  tell: string[];
  draft: { owner: string; repo: string; branch: string; filepath: string };
  source: { id: string; layerDir: string };
  parentIssue: number;
  /**
   * A proposal that is talked over is worded again: each wording is a card of its own in the conversation, of the
   * same decision, and only the newest keeps its buttons (see `group`). `version` counts them from 1; `since` is
   * when this one was written, as its writer's clock had it (which votes count is told by when the conversation
   * got the card, see `readDecisionThread`); `history` are the wordings before it, so that the team can go back
   * to one of them.
   */
  version?: number;
  since?: string;
  history?: ProposalVersion[];
  /** A suggestion from outside the organization (`outsideSuggestion.ts`): the issue its author is answered in. */
  outside?: { owner: string; repo: string; number: number; by: string };
};

/** A wording a proposal had: which one, whose, and what it said. */
export type ProposalVersion = { n: number; by: string; text: string };

/**
 * Who is told of a step of a decision: whoever proposed it, whoever aligned the verse and the team that has the
 * task, each once, and not the person who has just done the step.
 */
export function toldOf(data: Pick<DecisionEventData, "by" | "aligners" | "tell">, except: string): string[] {
  const out: string[] = [];
  for (const login of [data.by, ...data.aligners, ...(data.tell ?? [])]) {
    const key = login.trim().toLowerCase();
    if (key && key !== except.trim().toLowerCase() && !out.some((have) => have.toLowerCase() === key)) out.push(login.trim());
  }
  return out;
}

export function decisionId(data: Pick<DecisionEventData, "id">): string {
  return `ad:${data.id}`;
}

export function asData(value: unknown): DecisionEventData | null {
  const d = value as Partial<DecisionEventData> | undefined;
  if (!d || typeof d !== "object") return null;
  if (!d.id || (d.kind !== "proposal" && d.kind !== "objection") || !d.book || !d.chapter || !d.verse || !d.by || !d.baseHash || !d.path) return null;
  if (!d.draft?.owner || !d.draft.repo || !d.draft.branch || !d.draft.filepath || !d.source?.id) return null;
  return {
    id: String(d.id),
    kind: d.kind,
    book: String(d.book),
    chapter: Number(d.chapter),
    verse: Number(d.verse),
    by: String(d.by),
    note: String(d.note ?? ""),
    baseHash: String(d.baseHash),
    path: String(d.path),
    before: Array.isArray(d.before) ? d.before.map(String) : [],
    after: Array.isArray(d.after) ? d.after.map(String) : [],
    groupsBefore: Array.isArray(d.groupsBefore) ? d.groupsBefore : [],
    groupsAfter: Array.isArray(d.groupsAfter) ? d.groupsAfter : [],
    view: d.view && Array.isArray(d.view.original) ? d.view : { rtl: false, original: [], draftBefore: [], draftAfter: [] },
    oldText: String(d.oldText ?? ""),
    newText: String(d.newText ?? ""),
    words: Array.isArray(d.words) ? d.words.map(String) : [],
    deadline: String(d.deadline ?? ""),
    thresholds: { minAgree: Number(d.thresholds?.minAgree) || 2, minIndependent: Number(d.thresholds?.minIndependent) || 1 },
    aligners: Array.isArray(d.aligners) ? d.aligners.map(String) : [],
    tell: Array.isArray(d.tell) ? d.tell.map(String) : [],
    draft: { owner: d.draft.owner, repo: d.draft.repo, branch: d.draft.branch, filepath: d.draft.filepath },
    source: { id: d.source.id, layerDir: String(d.source.layerDir ?? "") },
    parentIssue: Number(d.parentIssue) || 0,
    ...(Number(d.version) > 1 ? { version: Number(d.version) } : {}),
    ...(typeof d.since === "string" && d.since ? { since: d.since } : {}),
    ...(Array.isArray(d.history) && d.history.length
      ? { history: d.history.filter((row) => row && Number(row.n) > 0 && typeof row.text === "string").map((row) => ({ n: Number(row.n), by: String(row.by ?? ""), text: String(row.text) })) }
      : {}),
    ...(d.outside?.owner && d.outside.repo && Number(d.outside.number) > 0
      ? { outside: { owner: String(d.outside.owner), repo: String(d.outside.repo), number: Number(d.outside.number), by: String(d.outside.by ?? "") } }
      : {}),
  };
}

/** Which wording of the proposal a card is: 1 for the one it was opened with. */
export const versionOf = (d: Pick<DecisionEventData, "version">): number => d.version ?? 1;

/** Every wording the proposal has had, the one in hand last. */
export function versionsOf(d: Pick<DecisionEventData, "version" | "history" | "by" | "newText">): ProposalVersion[] {
  return [...(d.history ?? []), { n: versionOf(d), by: d.by, text: d.newText }];
}
export function alineacionDecisionData(event: ChatEvent): DecisionEventData | null {
  return event.type === DECISION_EVENT ? asData(event.data) : null;
}

export function refLabel(d: Pick<DecisionEventData, "book" | "chapter" | "verse">): string {
  return `${d.book} ${d.chapter}:${d.verse}`;
}

/** The proposal edits the text of the draft, not only the alignment. */
export function editsText(d: Pick<DecisionEventData, "kind" | "oldText" | "newText">): boolean {
  return d.kind === "proposal" && d.newText.trim() !== "" && !sameWords(d.oldText, d.newText);
}
export function withdrawData(event: ChatEvent): { decisionId: string; of: string; by: string } | null {
  const d = event.data as { decisionId?: string; of?: string; by?: string } | undefined;
  if (event.type !== WITHDRAW_EVENT || !d?.decisionId || !d.of || !d.by) return null;
  return { decisionId: d.decisionId, of: d.of, by: d.by };
}

/** Posted once when the votes reach consensus: nothing closes until a person confirms it. */
export function buildConsensusEvent(params: { issue: number; data: DecisionEventData; winner: DecisionOptionId; people: string[] }): Omit<ChatEvent, "schema"> {
  const mentions = [params.data.by, ...params.data.aligners].filter((l, i, all) => all.findIndex((x) => x.toLowerCase() === l.toLowerCase()) === i);
  return {
    type: CONSENSUS_EVENT,
    emitter: "afinacion",
    issue: params.issue,
    // Who is asked to confirm it is named under it, where Door43 reads them (see `alignmentDecisionThread.ts`).
    summary: `${peopleSaid(params.people)} ${params.people.length > 1 ? VOTE_SAID[params.winner].many : VOTE_SAID[params.winner].one}. Falta que una persona habilitada del equipo lo confirme para cerrar la decisión.`,
    mentions,
    data: { decisionId: decisionId(params.data), winner: params.winner },
  };
}

export function consensusData(event: ChatEvent): { decisionId: string; winner: DecisionOptionId } | null {
  const d = event.data as { decisionId?: string; winner?: DecisionOptionId } | undefined;
  if (event.type !== CONSENSUS_EVENT || !d?.decisionId || !d.winner) return null;
  return { decisionId: d.decisionId, winner: d.winner };
}

export type CloseData = { decisionId: string; outcome: DecisionOutcome; how: "consenso" | "coordinacion"; by: string };

/**
 * How a decision ended, of whom and where. An accepted change of wording said «la alineación quedó cambiada» when
 * what had changed was the text (12 November).
 */
function closeSaid(outcome: DecisionOutcome, d: DecisionEventData): string {
  const of = `de @${d.by}`;
  const ref = refLabel(d);
  switch (outcome) {
    case "aceptada":
      return editsText(d) ? `Se aceptó la propuesta ${of}: el texto de ${ref} ya está cambiado.` : `Se aceptó la propuesta ${of}: la alineación de ${ref} ya está cambiada.`;
    case "rechazada":
      return `No se aceptó la propuesta ${of}; ${ref} queda como estaba.`;
    case "realinear":
      return `Se aceptó la objeción ${of}: hay que ajustar la alineación de ${ref}.`;
    case "mantenida":
      return `No se aceptó la objeción ${of}; la alineación de ${ref} queda como está.`;
    case "caducada":
      return `${ref} cambió mientras se decidía, así que la propuesta ${of} ya no aplica.`;
  }
}

export function buildCloseEvent(params: { issue: number; data: DecisionEventData; outcome: DecisionOutcome; how: "consenso" | "coordinacion"; by: string; aligners?: string[] }): Omit<ChatEvent, "schema"> {
  const who = params.how === "consenso" ? `Lo confirmó @${params.by} por el equipo.` : `Lo decidió @${params.by}, que coordina.`;
  // «tú» to one person, as the notices speak; «ustedes» to several.
  const ask = params.outcome === "realinear" && params.aligners?.length ? ` ${peopleSaid(params.aligners)}, por favor ${params.aligners.length > 1 ? "ajústenla" : "ajústala"}.` : "";
  return {
    type: CLOSE_EVENT,
    emitter: "afinacion",
    issue: params.issue,
    summary: `${closeSaid(params.outcome, params.data)} ${who}${ask}`,
    // Applying a decision changes the draft under everybody: all of them are told, whoever confirms it apart.
    mentions: toldOf({ ...params.data, aligners: params.aligners ?? params.data.aligners }, params.by),
    data: { decisionId: decisionId(params.data), outcome: params.outcome, how: params.how, by: params.by } satisfies CloseData,
  };
}

export function closeData(event: ChatEvent): CloseData | null {
  const d = event.data as Partial<CloseData> | undefined;
  if (event.type !== CLOSE_EVENT || !d?.decisionId || !d.outcome) return null;
  return { decisionId: String(d.decisionId), outcome: d.outcome, how: d.how === "coordinacion" ? "coordinacion" : "consenso", by: String(d.by ?? "") };
}

export function voteData(event: ChatEvent): { decisionId: string; option: DecisionOptionId; by: string; reason?: string } | null {
  const d = event.data as { decisionId?: string; option?: DecisionOptionId; by?: string; reason?: string } | undefined;
  if (event.type !== VOTE_EVENT || !d?.decisionId || !d.option || !d.by) return null;
  return { decisionId: d.decisionId, option: d.option, by: d.by, ...(d.reason ? { reason: String(d.reason) } : {}) };
}
/** Everything the thread says about one decision. */
export function readDecisionThread(events: Array<{ event: ChatEvent; at: string }>, id: string): { votes: DecisionVote[]; closed?: ChatEvent; since?: string } {
  const votes: DecisionVote[] = [];
  let closed: ChatEvent | undefined;
  let since: string | undefined;
  for (const { event, at } of events) {
    const card = alineacionDecisionData(event);
    if (card && decisionId(card) === id && versionOf(card) > 1) since = at;
    const v = voteData(event);
    if (v && v.decisionId === id) votes.push({ by: v.by, option: v.option, at });
    const w = withdrawData(event);
    if (w && w.decisionId === id) votes.push({ by: w.of, option: "retirado", at, withdrawnBy: w.by });
    const c = closeData(event);
    if (c && c.decisionId === id) closed = event;
  }
  return { votes, closed, ...(since ? { since } : {}) };
}
