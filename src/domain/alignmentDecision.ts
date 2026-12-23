import type { AlignmentGroup } from "@usfm-tools/types";
import type { ReviewDecision } from "./reviewRound";
import { countsForMinimum, type PersonLevel } from "./levels";

/**
 * A proposal to change the alignment of a verse, or an objection to it, becomes a
 * decision of the whole team: a subtarea (an issue) where people talk in comments and
 * vote with one click. This module is the pure part: the records, the options, who
 * counts and when the team has decided. Nothing here touches Door43.
 *
 * - Proposal: carries the alignment the proposer wants. Options: aceptar / rechazar.
 * - Objection: carries no alignment, only the words it is about. Options: cambiar / mantener.
 */

export type DecisionKind = "proposal" | "objection";
export type DecisionOptionId = "aceptar" | "rechazar" | "cambiar" | "mantener";
export type DecisionOutcome = "aceptada" | "rechazada" | "realinear" | "mantenida" | "caducada";

export const PROPOSAL_SCHEMA = "gateway-alignment-proposal-1";
export const RESULT_SCHEMA = "gateway-alignment-result-1";

/** Days the team has to decide before whoever coordinates may close it. */
export const DECISION_DAYS = 3;

/** Only the sole author of a submitted version may replace it before review. Use the
 * signed records, not the tally, which also counts the author's own finish as a vote. */
export function canEditOwnAlignment(
  chapter: number, verse: number, hash: string, login: string,
  decisions: ReviewDecision[], files: { proposals: ProposalFile[]; results: ResultFile[] },
): boolean {
  const me = login.trim().toLowerCase();
  const ref = chapter + ":" + verse;
  const here = (row: { chapter: number; verse: number }) => row.chapter === chapter && row.verse === verse;
  const done = decisions.filter(d => d.itemId === "al-done:" + ref && d.textHash === hash);
  if (!me || !done.length || done.some(d => d.reviewer.trim().toLowerCase() !== me || d.status !== "approved")) return false;
  if (decisions.some(d => (d.itemId === "al:" + ref || d.itemId === "al-ask:" + ref) &&
      (!d.textHash || d.textHash === hash) && d.reviewer.trim().toLowerCase() !== me)) return false;
  const results = files.results.filter(here);
  if (files.proposals.some(p => here(p) && !results.some(r => r.id === p.id))) return false;
  return !results.some(r => (r.outcome === "aceptada" && r.newHash === hash) ||
    (r.baseHash === hash && r.how !== "retirada" && r.outcome !== "caducada"));
}

/**
 * How many people other than whoever proposed it, and whoever aligned the verse, are enough to accept a proposal
 * once its time is over: at most these, and fewer where the team asks for fewer.
 */
export const LATE_APPROVALS = 2;

/** The proposal or the objection as the proposer saves it in the text repository. */
export type ProposalFile = {
  schema: typeof PROPOSAL_SCHEMA;
  id: string;
  kind: DecisionKind;
  book: string;
  chapter: number;
  verse: number;
  by: string;
  createdAt: string;
  /** Hash of the alignment this was made on; if the alignment changes, the proposal no longer applies. */
  baseHash: string;
  /** Original links on the draft, before either the proposal or the text edit. */
  baseGroups?: AlignmentGroup[];
  note: string;
  /** The subtarea where the team decides (its issue number). */
  issue?: number;
  /** Proposals that edit the text of the draft: the verse as it was and as it is proposed. */
  oldText?: string;
  newText?: string;
  /** Proposals only: the alignment the proposer wants (over the new text, if it changes). */
  proposed?: AlignmentGroup[];
  /** Links edited while a correction is pending, keyed by the exact proposed group. */
  linkAuthors?: Record<string, string>;
  /** Objections only: the words of the original it is about, as «word#occurrence». */
  words?: string[];
  /**
   * «El borrador tiene un error»: a correction of the text that lives in the verse, with no subtarea
   * (`verseCorrection.ts`). Whoever enters the tool answers it there; the answers are kept in each person's
   * decisions file.
   */
  // Older clients only close "talk". Keep alternative ballots out of their binary conversation queue.
  via?: "verse" | "talk" | "talk-v2";
  /**
   * A conversation in the verse (`via: "talk"`, `alignmentTalk.ts`): who aligned the version it was made on. They
   * decide first; none, nobody does.
   */
  aligners?: string[];
  /** The text it corrects, as the process names it (`tpl`, `tps`): what is asked again when it is accepted. */
  resource?: string;
  /** `oldText` and `newText` are in their lines (a line end between two), as the person left them. */
  lines?: boolean;
  /** The marks the lines of the verse begin with in the text it is translated from: for a line it did not have. */
  leads?: string[];
  /** Why, by its kinds (`CorrectionReason`); `note` is what the person wrote, and may be empty. */
  reasons?: string[];
  /** The correction as it was adjusted, oldest first: the last one is the one answered. */
  versions?: CorrectionVersion[];
};

/**
 * One wording of a correction in the verse. `oldText` is there when the adjustment was made over another text of the
 * verse (the draft changed meanwhile): from then on it is what the correction changes.
 */
export type CorrectionVersion = { by: string; at: string; newText: string; reasons?: string[]; note?: string; oldText?: string };

/** What the team decided, written once when the decision closes. */
export type ResultFile = {
  schema: typeof RESULT_SCHEMA;
  id: string;
  kind: DecisionKind;
  book: string;
  chapter: number;
  verse: number;
  outcome: DecisionOutcome;
  /** Who closed it and how. */
  by: string;
  /** `plazo`: a correction in the verse closed when its time was over; `retirada`: withdrawn by whoever made it. */
  how: "consenso" | "coordinacion" | "plazo" | "retirada" | "conversacion";
  at: string;
  /** A correction or a conversation in the verse: who agreed with what stayed when it closed. */
  agreed?: string[];
  /** The proposer, so whoever reads the result knows whose open answer it settles. */
  proposer: string;
  baseHash: string;
  /** The subtarea where it was decided. */
  issue?: number;
  /** Hash of the verse after an accepted proposal; it is what the new «terminado» is worth. */
  newHash?: string;
  note?: string;
  /**
   * A correction in the verse whose close is under way: the result is written first, so that a withdrawal and a
   * close cannot both act, and this goes once the text is in the draft and what depended on it was asked again. A
   * result that keeps it for a while was cut off, and whoever comes next finishes it (idiomaspuentes/taller#261).
   */
  applying?: true;
  /** Of such a close: the wording agreed to (`correctionVersionHash`), which is what is applied. */
  version?: string;
  /** And that wording itself: the proposal keeps only the one in force, and an adjustment may come after the result. */
  wording?: CorrectionVersion & { oldText: string };
  /** Who holds the close under way: whoever takes over a close cut off writes their own, and the other stops. */
  lease?: string;
  /** How many have tried it; after a few the redo is given up (`redoFailed`), and the close ends without it. */
  tries?: number;
  redoFailed?: true;
};

export function newDecisionId(login: string, now: Date = new Date()): string {
  const clean = login.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 12) || "x";
  return `${clean}-${now.getTime().toString(36)}`;
}

function pad(book: string): string {
  return book.trim().toUpperCase();
}

export function proposalPath(book: string, chapter: number, verse: number, id: string): string {
  return `checkings/proposals/${pad(book)}.${chapter}-${verse}.${id}.proposal.json`;
}

export function resultPath(book: string, chapter: number, verse: number, id: string): string {
  return `checkings/proposals/${pad(book)}.${chapter}-${verse}.${id}.result.json`;
}

export const PROPOSALS_DIR = "checkings/proposals";

/** `NEH.1-1.ana-lx3k.proposal.json` → its parts, or null for any other file. */
export function parseProposalFilename(name: string): { book: string; chapter: number; verse: number; id: string; part: "proposal" | "result" } | null {
  const m = /^([A-Z0-9]{3})\.(\d+)-(\d+)\.([a-z0-9-]+)\.(proposal|result)\.json$/.exec(name);
  return m ? { book: m[1]!, chapter: Number(m[2]), verse: Number(m[3]), id: m[4]!, part: m[5] as "proposal" | "result" } : null;
}

export function optionsFor(kind: DecisionKind): { yes: DecisionOptionId; no: DecisionOptionId } {
  return kind === "proposal" ? { yes: "aceptar", no: "rechazar" } : { yes: "cambiar", no: "mantener" };
}

export const OPTION_LABEL: Record<DecisionOptionId, string> = {
  aceptar: "Aceptar la propuesta",
  rechazar: "Rechazar la propuesta",
  cambiar: "Hay que cambiar la alineación",
  mantener: "Mantener la alineación",
};

/**
 * One person's vote. `retirado` is a vote against withdrawn by somebody else of the team, when its owner was not
 * there to withdraw it: it no longer counts, and the person is asked again like anyone who has not voted.
 */
export type DecisionVote = { by: string; option: DecisionOptionId | "retirado"; at: string; withdrawnBy?: string };

/**
 * The levels that count in a decision: those of the team that has the task. A team that has levels of its own
 * (each one set from «Organización») is read by them; the levels of the organization as a whole were read, and with
 * those nobody of such a team counted: three people accepted a proposal and the card went on asking.
 */
export function decisionLevels(book: { levels?: Record<string, PersonLevel>; teamLevels?: Record<string, Record<string, PersonLevel>> } | null | undefined, teamName: string | undefined): Record<string, PersonLevel> {
  if (!book) return {};
  const own = book.teamLevels?.[String(teamName ?? "").trim().toLowerCase()];
  return own && Object.keys(own).length ? own : book.levels ?? {};
}

/** Each person's newest vote. */
export function latestVotes(votes: DecisionVote[]): DecisionVote[] {
  const byPerson = new Map<string, DecisionVote>();
  for (const v of votes) {
    const key = v.by.trim().toLowerCase();
    const prev = byPerson.get(key);
    if (!prev || Date.parse(v.at) >= Date.parse(prev.at)) byPerson.set(key, v);
  }
  return [...byPerson.values()];
}

export type DecisionThresholds = { minAgree: number; minIndependent: number };

export type OptionCount = {
  /** Habilitadas for this option, counting the proposer's own support and the author's. */
  agree: number;
  /** Of those, the ones who neither proposed nor aligned. */
  independent: number;
  /** Everyone who voted for it, habilitada or not. */
  people: string[];
};

export type DecisionTally = {
  counts: Record<DecisionOptionId, OptionCount>;
  /** The option that has consensus, if any. */
  winner?: DecisionOptionId;
  state: "abierta" | "decidida" | "plazo";
};

function blank(): OptionCount {
  return { agree: 0, independent: 0, people: [] };
}

/**
 * The team has decided when one option has the minimum of habilitadas, with the minimum
 * of independent ones, and nobody else backs the other option. The proposer supports
 * their own proposal (or objection) without voting.
 *
 * A proposal is not left waiting for ever for a whole team to answer. Past the deadline it is accepted with the
 * approval of two people from outside it (`LATE_APPROVALS`, or as many as the team asks for when that is fewer),
 * as long as nobody is against. With somebody against, or with an objection, it waits for whoever coordinates.
 */
export function tallyDecision(params: {
  kind: DecisionKind;
  votes: DecisionVote[];
  proposer: string;
  /** Logins who aligned the verse: they count, but never as independent. */
  authors: string[];
  levels: Record<string, PersonLevel>;
  thresholds: DecisionThresholds;
  deadline: string;
  now: Date;
}): DecisionTally {
  const { yes, no } = optionsFor(params.kind);
  const proposer = params.proposer.trim().toLowerCase();
  const authors = new Set(params.authors.map((a) => a.trim().toLowerCase()));
  const counts: Record<DecisionOptionId, OptionCount> = { aceptar: blank(), rechazar: blank(), cambiar: blank(), mantener: blank() };

  const add = (option: DecisionOptionId, who: string) => {
    const key = who.trim().toLowerCase();
    const c = counts[option];
    if (!c.people.includes(who)) c.people.push(who);
    if (!countsForMinimum(params.levels[key])) return;
    c.agree++;
    if (key !== proposer && !authors.has(key)) c.independent++;
  };

  add(yes, params.proposer);
  for (const v of latestVotes(params.votes)) {
    if (v.by.trim().toLowerCase() === proposer) continue;
    if (v.option === yes || v.option === no) add(v.option, v.by);
  }

  const { minAgree, minIndependent } = params.thresholds;
  const othersForYes = counts[yes].people.filter((p) => p.trim().toLowerCase() !== proposer).length;
  const won = (option: DecisionOptionId, other: number) =>
    counts[option].agree >= minAgree && counts[option].independent >= minIndependent && other === 0;
  let winner: DecisionOptionId | undefined;
  if (won(yes, counts[no].people.length)) winner = yes;
  else if (won(no, othersForYes)) winner = no;

  const late = Number.isFinite(Date.parse(params.deadline)) && params.now.getTime() >= Date.parse(params.deadline);
  if (!winner && late && params.kind === "proposal" && counts[no].people.length === 0 && counts[yes].independent >= Math.min(LATE_APPROVALS, Math.max(1, minIndependent))) winner = yes;
  return { counts, ...(winner ? { winner } : {}), state: winner ? "decidida" : late ? "plazo" : "abierta" };
}

/** What each option means for the verse. */
export function outcomeOf(kind: DecisionKind, option: DecisionOptionId): DecisionOutcome {
  if (kind === "proposal") return option === "aceptar" ? "aceptada" : "rechazada";
  return option === "cambiar" ? "realinear" : "mantenida";
}

export function deadlineFrom(createdAt: Date, days: number = DECISION_DAYS): string {
  return new Date(createdAt.getTime() + days * 86_400_000).toISOString();
}

/** People left to ask: habilitadas of the team who have not voted and did not propose. */
export function waitingOn(params: { team: string[]; levels: Record<string, PersonLevel>; votes: DecisionVote[]; proposer: string }): string[] {
  const voted = new Set(latestVotes(params.votes).filter((v) => v.option !== "retirado").map((v) => v.by.trim().toLowerCase()));
  const proposer = params.proposer.trim().toLowerCase();
  return params.team.filter((login) => {
    const key = login.trim().toLowerCase();
    return key !== proposer && !voted.has(key) && countsForMinimum(params.levels[key]);
  });
}

/**
 * Open answers settled by the team: a «revise» or «rejected» answer made when the proposal
 * or objection was sent stops blocking the verse once the team decided not to change it.
 * Answers to a decision that ended with a change still go stale by themselves, because the
 * alignment hash changes.
 */
export function settledProposalIds(results: ResultFile[]): Set<string> {
  return new Set(results.filter((r) => r.outcome === "rechazada" || r.outcome === "mantenida" || r.outcome === "caducada").map((r) => r.id));
}

/**
 * Whether this person's app may post the reminder by itself. Only somebody of the team that has the task, and not
 * one of the people it reminds: the proposer, or somebody who already voted. Anybody who opened the app used to post
 * it, so a translator of another team appeared as speaking in a decision she has no part in, and it went to her
 * «Mi trabajo» as a comment of hers (Elisha on EZR 1:7, 1 December 2026). A reminder posted by one of the people it
 * reminds would read as reminding herself.
 */
export function remindsByItself(params: { me: string; team: string[]; waiting: string[] }): boolean {
  const me = params.me.trim().toLowerCase();
  const has = (logins: string[]) => logins.some((login) => login.trim().toLowerCase() === me);
  return Boolean(me) && has(params.team) && !has(params.waiting);
}

/** Hours before the deadline when the people who have not voted start to be reminded. */
export const REMIND_WITHIN_HOURS = 24;
/** The same decision is never reminded more often than this. */
export const REMIND_EVERY_HOURS = 24;

const HOUR = 3_600_000;

/**
 * Whether the team should be reminded now, by itself: there is someone left to ask, the deadline is
 * less than a day away (or has passed), and nobody was reminded in the last day.
 * `cerca` = the deadline is near, `vencido` = it has passed without a consensus.
 */
export function reminderDue(params: { deadline: string; now: Date; lastReminderAt?: string; waiting: string[] }): "cerca" | "vencido" | null {
  if (!params.waiting.length) return null;
  const end = Date.parse(params.deadline);
  if (!Number.isFinite(end)) return null;
  const left = end - params.now.getTime();
  if (left > REMIND_WITHIN_HOURS * HOUR) return null;
  const last = params.lastReminderAt ? Date.parse(params.lastReminderAt) : NaN;
  if (Number.isFinite(last) && params.now.getTime() - last < REMIND_EVERY_HOURS * HOUR) return null;
  return left <= 0 ? "vencido" : "cerca";
}

/** Age in days from which a decision can be near its deadline (cheap filter before reading its thread). */
export function mayBeNearDeadline(createdAt: string | undefined, now: Date): boolean {
  const created = createdAt ? Date.parse(createdAt) : NaN;
  if (!Number.isFinite(created)) return false;
  return now.getTime() >= created + DECISION_DAYS * 24 * HOUR - REMIND_WITHIN_HOURS * HOUR;
}
