import type { ReviewDecision } from "./reviewRound";
import { DEFAULT_SOLVERS_CATALOG, findSolverApp, type SolversCatalog } from "./solvers";
import type { TaskStep } from "./types";

/**
 * «Taller le da el siguiente» (Abel, 3–4 December 2026): in the shared step of aligning, nobody chooses, takes or
 * gives back a verse. Whoever is in the tool and asks for one is given it, one at a time; nobody is given anything in
 * advance or by name, so a verse never waits on somebody who is not there. Pure: the screen says, verse by verse, what
 * it knows (`DealVerse`), and this says which one is next.
 */

/** What the screen knows of a verse, for the person asking and for the others. */
export type DealVerse = {
  /**
   * Ready to be reviewed: whoever aligned it said it is finished, over the version there is now, or it came aligned
   * (`arrived`).
   */
  done: boolean;
  /** It came already aligned and nobody aligned it here (`arrivedAligned`): it is checked, with no author. */
  arrived?: boolean;
  /** Enough people agreed on it: nothing is left to do in it. */
  agreed: boolean;
  /** Who has it reserved now ("" when nobody; a lapsed reservation is nobody's). */
  owner: string;
  /** Who had it last, lapsed or not: offered back to them first when it is free. */
  lastTaker: string;
  /** Who wrote the version there is now: they never review it. */
  authors: string[];
  /** Whether this person answered the version there is now. */
  answeredBy: (login: string) => boolean;
  /** A correction of its text asks this person's answer (`asksMe`): that too is a review. */
  asks?: (login: string) => boolean;
  /** A decision of the team is open on it: it is talked over, not dealt. */
  inTalk?: boolean;
  /**
   * The conversation open in it waits on this person (`alignmentTalk.waitsOn`): it is given to them before anything
   * else (boceto, screen 9), and to nobody else while it waits on them (#274).
   */
  talk?: (login: string) => boolean;
  /**
   * A correction of its text is past its time without enough agreeing, and waits on this person, who coordinates
   * (Abel, 8 December): given to them right after a conversation, and counted apart on their card.
   */
  fix?: (login: string) => boolean;
};

export type Dealt = { index: number; kind: "talk" | "fix" | "resume" | "review" | "align" };
export type NotDealt = { reason: "away" | "nothing" | "chapterDone" };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether the verse waits for this person's review: finished by somebody else, not agreed, not answered by them. */
export function toReviewBy(v: DealVerse, login: string): boolean {
  if (v.asks?.(login)) return true;
  // Talked over in the verse: it waits for the conversation, not for one more review (#274).
  if (v.inTalk) return false;
  return v.done && !v.agreed && !v.authors.some((a) => same(a, login)) && !v.answeredBy(login);
}

/**
 * A verse that came already aligned (#268; Abel, 7 December 2026): every word of the draft is linked, and nobody
 * aligned it here. It has no author: whoever checks it answers like any reviewer, and `minAgree` «Sí» of different
 * people close it. A verse somebody ever marked finished or saved links in here, a version a proposal left, one the
 * team asked to align again or whose draft is being corrected, and one somebody has reserved now are not.
 */
export function arrivedAligned(input: {
  /** Every word of the draft is linked to the original. */
  complete: boolean;
  /** Somebody marked it finished («Terminé»), over this version or any other. */
  everDone: boolean;
  /**
   * Somebody saved links in it here (`al-work`): their work, finished or not. Without it, whoever moved words and
   * saved without «Terminé» would see the verse come back to them to check, and their «Sí» count as independent.
   */
  worked: boolean;
  /** An accepted proposal made this version. */
  accepted: boolean;
  /**
   * The team asked to align it again, or a correction of its draft is open. A decision open on it is not: it stays to
   * check while the team talks it over, as a verse finished here stays to review.
   */
  inQuestion: boolean;
  /** Who has it reserved now ("" when nobody; a lapsed reservation is nobody's). */
  owner: string;
}): boolean {
  return input.complete && !input.everDone && !input.worked && !input.accepted && !input.inQuestion && !input.owner;
}

/** Free to be aligned by whoever asks: unfinished, reserved by nobody, not under discussion. */
export function isFree(v: DealVerse): boolean {
  return !v.done && !v.owner && !v.inTalk;
}

/**
 * The verse to give `me` now (Abel, 7 December 2026: their own verse half aligned first):
 * 0. a conversation that waits on them, before anything else (Abel, 4 December 2026); one per «Siguiente»;
 * 1. the one they have reserved and not finished, or, its reservation run out, the one they had before and nobody
 *    took since (back after some days, their half aligned verse is still theirs to finish);
 * 2. else one somebody else finished and they have not reviewed (never one they aligned);
 * 3. else the first free one to align.
 * In the order of the verses. `skip`: verses just lost to somebody else, tried no more this time.
 */
export function dealNext(input: { verses: DealVerse[]; me: string; away?: boolean; skip?: ReadonlySet<number> }): Dealt | NotDealt {
  const { verses, me, skip } = input;
  if (input.away) return { reason: "away" };
  const open = (i: number) => !skip?.has(i);
  const talk = verses.findIndex((v, i) => open(i) && v.talk?.(me));
  if (talk >= 0) return { index: talk, kind: "talk" };
  const fix = verses.findIndex((v, i) => open(i) && v.fix?.(me));
  if (fix >= 0) return { index: fix, kind: "fix" };
  const resume = verses.findIndex((v, i) => open(i) && !v.done && !v.inTalk && same(v.owner, me));
  if (resume >= 0) return { index: resume, kind: "resume" };
  const before = verses.findIndex((v, i) => open(i) && isFree(v) && same(v.lastTaker, me));
  if (before >= 0) return { index: before, kind: "align" };
  const review = verses.findIndex((v, i) => open(i) && toReviewBy(v, me));
  if (review >= 0) return { index: review, kind: "review" };
  const free = verses.findIndex((v, i) => open(i) && isFree(v));
  if (free >= 0) return { index: free, kind: "align" };
  return { reason: verses.length && verses.every((v) => v.agreed && !v.inTalk) ? "chapterDone" : "nothing" };
}

/** What each person seated in the step has to do, for their card: verses to review, and their own half aligned. */
export type Turns = { free: number; turns: Record<string, { review: number; own: number; check?: number; talk?: number; fix?: number }> };

/**
 * `coordinators`: who coordinates the team, seated or not. Those not seated get a row only for what waits on them as
 * coordinators (corrections past their time), so their card says it and nothing else.
 */
export function turnsOf(verses: DealVerse[], logins: string[], coordinators: string[] = []): Turns {
  const turns: Turns["turns"] = {};
  const seated = new Set(logins.map((l) => l.trim().toLowerCase()).filter(Boolean));
  for (const login of new Set(logins.map((l) => l.trim().toLowerCase()).filter(Boolean))) {
    const toReview = verses.filter((v) => toReviewBy(v, login));
    const check = toReview.filter((v) => v.arrived).length;
    const talk = verses.filter((v) => v.talk?.(login)).length;
    turns[login] = {
      review: toReview.length - check,
      own: verses.filter((v) => !v.done && !v.inTalk && same(v.owner, login)).length,
      // Verses that came aligned, to check: said apart on the card («ya vienen alineados»).
      ...(check ? { check } : {}),
      // Conversations that wait on them: said first on the card.
      ...(talk ? { talk } : {}),
    };
  }
  for (const login of new Set([...seated, ...coordinators.map((l) => l.trim().toLowerCase()).filter(Boolean)])) {
    const fix = verses.filter((v) => v.fix?.(login)).length;
    if (!fix) continue;
    turns[login] = { ...(turns[login] ?? { review: 0, own: 0 }), fix };
  }
  return { free: verses.filter(isFree).length, turns };
}

// ---------------------------------------------------------------- «Fuera por unos días»

/** The mark of somebody away: written by whoever coordinates, in their own file of decisions of the book. */
export const awayId = (login: string) => `al-away:${login.trim().toLowerCase()}`;
const UNTIL = "until:";
export const BACK = "back";
export const awayNote = (until: Date) => `${UNTIL}${until.toISOString()}`;
/** The lengths whoever coordinates chooses from (Abel, 7 December 2026): three days, a week, two weeks. */
export const AWAY_DAYS = [3, 7, 14] as const;

/**
 * Until when `login` is away (none: they are not). The latest mark counts, if whoever wrote it may mark it: somebody
 * who may close the round (`canMark`), or the person themself to say they are back. A mark past its date is over.
 */
export function awayUntil(decisions: ReviewDecision[], login: string, now: number, canMark: (writer: string) => boolean): Date | undefined {
  const id = awayId(login);
  const marks = decisions
    .filter((d) => d.itemId === id)
    .filter((d) => canMark(d.reviewer) || (same(d.reviewer, login) && d.note === BACK))
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const last = marks.at(-1);
  if (!last?.note?.startsWith(UNTIL)) return undefined;
  const until = new Date(last.note.slice(UNTIL.length));
  return Number.isFinite(until.getTime()) && until.getTime() > now ? until : undefined;
}

// ---------------------------------------------------------------- The step

/** A step the whole team enters, that closes by agreement and leaves nobody out for an earlier step. */
export function isSharedRound(step: Pick<TaskStep, "claimMode" | "closing" | "excludePriorStepIds"> | undefined): boolean {
  return Boolean(step && step.claimMode === "pool" && step.closing === "consensus" && !step.excludePriorStepIds?.length);
}

/** The screen of the app where words are aligned (a route of this app, not of any process). */
const ALIGNING_SCREEN = /#\/solver\/afinar\?(?:.*&)?step=alineacion(?:&|$)/;

/** Whether Taller deals this step's verses one at a time: a shared round done in the aligning screen. */
export function dealsVerses(step: Pick<TaskStep, "claimMode" | "closing" | "excludePriorStepIds" | "solverAppId"> | undefined, catalog: SolversCatalog = DEFAULT_SOLVERS_CATALOG): boolean {
  if (!isSharedRound(step)) return false;
  const app = findSolverApp(catalog, step?.solverAppId);
  return Boolean(app && ALIGNING_SCREEN.test(app.launchUrl));
}
