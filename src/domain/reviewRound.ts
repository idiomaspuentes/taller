import type { AlignmentGroup, CheckingDecision, CheckingDecisionsFile } from "@usfm-tools/types";
import { countsForMinimum, type PersonLevel } from "./levels";
import { latestOf, openUntilOf, type OpenWindow } from "./openWindow";

/**
 * Consensus of an asynchronous review round (Afinación, Validación, …).
 *
 * People answer one item at a time, each when they can. An item is agreed
 * when enough habilitadas who did not write the text agree and nobody has an
 * open objection. What stays disputed becomes the short list for a meeting.
 * Nothing here is specific to the FCR: the thresholds come from the task.
 *
 * Answers use the `CheckingDecision` shape of the enhanced project model
 * (`approved` | `revise` | `rejected`), with two extra keys that readers of
 * that format must preserve: `itemId` and `textHash`.
 */

export type ReviewStance = "approved" | "revise" | "rejected";

export type ReviewDecision = CheckingDecision & {
  /** The note, term or verse this answer is about. */
  itemId: string;
  /** Fingerprint of the text that was reviewed; a different text makes the answer stale. */
  textHash?: string;
  /** The proposal or objection this answer was made with (see alignmentDecision.ts). */
  proposalId?: string;
  /** Optional conversation target. A comment never casts or withdraws a vote. */
  alignmentCommentOn?: string;
  /** In a verse conversation, only the first vote for a new alternative supplies its links. */
  alignmentVote?: { choice: string; groups?: AlignmentGroup[]; hold?: boolean; replaces?: string };
  /** Brought from a translationCore project: a check done there, not an answer given here. */
  source?: "translationCore";
  /** Who did that check in translationCore; the answer is written under whoever brought it over. */
  checkedBy?: string;
  /**
   * The team's final decision on this item, after talking it over: recorded by the team's coordinator or a persona
   * habilitada of the team, with what was agreed in `note`. It settles the item for everybody.
   */
  final?: boolean;
  /**
   * What the reviewer said of the point itself before judging the translation: whether the challenge the note names
   * is there (a personificación, say), or whether the key term has that sense here. `note`: what they see instead.
   * The team of Esdras fought the tool over a «personificación» that for them was a sinécdoque: it only asked whether
   * the TPL kept a figure they did not see (18 October).
   */
  challenge?: { applies: boolean; note?: string };
};

export type ReviewThresholds = {
  /** Habilitadas who must agree. */
  minAgree: number;
  /** Of those, how many must not have written the text. */
  minIndependent: number;
};

export type ItemState = "agreed" | "disputed" | "pending";

export type ItemTally = {
  itemId: string;
  state: ItemState;
  /** Latest answer of each person whose answer still applies. */
  answers: ReviewDecision[];
  /** Answers given on an older text: kept as history, not counted. */
  stale: ReviewDecision[];
  agree: number;
  agreeIndependent: number;
  /** Logins with an objection or a change proposal still open. */
  open: string[];
  /**
   * The final decision that settled the item, when there is one: the point is closed, and is opened again only by an
   * objection. `inTc`: closed in translationCore before the work came to this app; `by` is who checked it there.
   */
  decided?: { by: string; note?: string; at: string; inTc?: boolean };
  /** Who said, on the text as it is now, that the challenge or the sense of the term does not apply here, and why. */
  doubted: { by: string; note?: string }[];
  /** As many of those who count as the team needs to agree: the team says the point does not apply here. */
  notApplicable: boolean;
  /**
   * The words each group agreed on, when people agreed on different words: then the point has no agreement until
   * the team chooses. Absent when every agreement is about the same words.
   */
  selections?: { words: string; by: string[] }[];
  /**
   * When an agreed item became agreed, the last time it did (the answer that brought it there). Absent when the
   * team's final decision settled it.
   */
  agreedAt?: string;
  /** Until when the agreed item stays open for the rest of the step. Absent when it is closed. */
  openUntil?: string;
};

/**
 * The words an answer is about, to tell whether two agreements are about the same thing: the words chosen, without
 * the marks at their edges, in one spacing and one case. `undefined` for an answer that chose no words.
 */
export function selectionKey(decision: { selectedText?: { text?: string } }): string | undefined {
  const text = decision.selectedText?.text?.normalize("NFC").replace(/^[\s.,;:!?¡¿«»“”"'()]+|[\s.,;:!?¡¿«»“”"'()]+$/g, "").replace(/\s+/g, " ").toLowerCase();
  return text || undefined;
}

/**
 * Who checked an answer brought from translationCore, as the import's note says it («Comprobación hecha en
 * translationCore (Keneramk)»). The answer is written by whoever imported it, and the team read «@abelper8 · De
 * acuerdo» where Ramón had checked the point. Undefined for an answer given in this app.
 */
export function tcCheckerOf(decision: { note?: string; checkedBy?: string }): string | undefined {
  return decision.checkedBy?.trim() || /translationCore\s*\(([^)]+)\)/.exec(decision.note ?? "")?.[1]?.trim() || undefined;
}

/** An answer brought from translationCore: marked so by the import, or, before it was marked, said so in its note. */
export const fromTc = (d: { note?: string; source?: string; checkedBy?: string }): boolean => d.source === "translationCore" || tcCheckerOf(d) !== undefined;

/**
 * A check finished in translationCore, on a step that is closed: it shows the point as closed there. On a step still
 * open it is nobody's vote and closes nothing: everybody answers it again (Abel, 17 October). It closed every point
 * that way, and counted as the vote of whoever ran the migration, under whose name it was written.
 */
const closedInTc = (d: ReviewDecision) => d.final === true && d.status === "approved" && fromTc(d);

/** Small stable fingerprint of a verse's plain text (whitespace and NFC normalised). */
export function textFingerprint(text: string): string {
  const s = text.normalize("NFC").replace(/\s+/g, " ").trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

function isStance(status: string): status is ReviewStance {
  return status === "approved" || status === "revise" || status === "rejected";
}

/** The newest answer of each reviewer for one item. */
function latestPerReviewer(decisions: ReviewDecision[]): ReviewDecision[] {
  const byPerson = new Map<string, ReviewDecision>();
  for (const d of decisions) {
    const key = d.reviewer.trim().toLowerCase();
    const prev = byPerson.get(key);
    if (!prev || Date.parse(d.timestamp) >= Date.parse(prev.timestamp)) byPerson.set(key, d);
  }
  return [...byPerson.values()];
}

type TallyParams = {
  itemId: string;
  decisions: ReviewDecision[];
  /** Fingerprint of the text now. Answers on another text are stale. Omitted = nothing is stale. */
  currentHash?: string;
  levels: Record<string, PersonLevel>;
  /** Logins who wrote the text under review: they may answer but never count as independent. */
  authors: string[];
  thresholds: ReviewThresholds;
  /** Logins who may record the team's final decision. A `final` answer of anybody else is an ordinary answer. */
  confirmers?: string[];
  /** The step is closed: what was checked in translationCore shows the point closed. Otherwise it counts for nothing. */
  tcCloses?: boolean;
};

export function tallyItem(params: TallyParams & {
  /** How long an agreed item stays open for the rest of the step (`openWindow.ts`). Omitted = it closes when agreed. */
  open?: OpenWindow;
}): ItemTally {
  const mine = params.decisions.filter((d) => d.itemId === params.itemId && isStance(d.status) && (params.tcCloses || !fromTc(d)));
  const tally = countAnswers(params, mine);
  // The team's final decision closes at once: the meeting was the moment to give one's view.
  if (tally.state !== "agreed" || tally.decided) return tally;
  // The answer with which the item became agreed, the last time it did: another agreement after it does not move
  // it; an objection, a proposal or a corrected text undoes the agreement, and the next one starts again.
  const inOrder = [...mine].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  let agreedAt: string | undefined;
  let before = false;
  for (let k = 1; k <= inOrder.length; k++) {
    const agreedHere = countAnswers(params, inOrder.slice(0, k)).state === "agreed";
    if (agreedHere && !before) agreedAt = inOrder[k - 1]!.timestamp;
    before = agreedHere;
  }
  const openUntil = openUntilOf({ agreedAt, window: params.open, answered: tally.answers.map((a) => a.reviewer), decided: false });
  return { ...tally, ...(agreedAt ? { agreedAt } : {}), ...(openUntil ? { openUntil } : {}) };
}

/** Where an item stands with these answers (already those of the item that count), with no window. */
function countAnswers(params: TallyParams, mine: ReviewDecision[]): ItemTally {
  const { itemId, currentHash, levels, thresholds } = params;
  const authors = new Set(params.authors.map((a) => a.trim().toLowerCase()));
  const latest = latestPerReviewer(mine);
  const stale = latest.filter((d) => currentHash !== undefined && d.textHash !== undefined && d.textHash !== currentHash);
  const staleSet = new Set(stale);
  const answers = latest.filter((d) => !staleSet.has(d));

  // An agreement is about some words. Ana agreed on «En el año», Bea changed the words to «En el primer año» and
  // agreed too, and the app counted two agreements on one point (19 October). The agreements add up only on the
  // same words: those most agreed on (the first chosen, when as many agreed on each); agreements on other words
  // leave the point without agreement until the team chooses. An answer that chose no words goes with the most.
  const byWords = new Map<string, ReviewDecision[]>();
  for (const d of answers) {
    const key = d.status === "approved" ? selectionKey(d) : undefined;
    if (key !== undefined) byWords.set(key, [...(byWords.get(key) ?? []), d]);
  }
  const weight = (group: ReviewDecision[]) => group.filter((d) => countsForMinimum(levels[d.reviewer.trim().toLowerCase()])).length;
  const first = (group: ReviewDecision[]) => Math.min(...group.map((d) => Date.parse(d.timestamp)));
  const groups = [...byWords.entries()].sort((a, b) => weight(b[1]) - weight(a[1]) || first(a[1]) - first(b[1]));
  const leading = groups[0]?.[0];
  const selections = groups.length > 1 ? groups.map(([, group]) => ({ words: group[0]!.selectedText!.text!.trim(), by: group.map((d) => d.reviewer) })) : undefined;

  let agree = 0;
  let agreeIndependent = 0;
  const open: string[] = [];
  for (const d of answers) {
    const who = d.reviewer.trim().toLowerCase();
    if (d.status === "approved") {
      const key = selectionKey(d);
      if (key !== undefined && key !== leading) continue;
      if (countsForMinimum(levels[who])) {
        agree++;
        if (!authors.has(who)) agreeIndependent++;
      }
    } else {
      open.push(d.reviewer);
    }
  }
  // Whether the challenge applies is a question of its own: as many saying it does not as the team needs to agree
  // say so for the team, whatever each then judged of the translation.
  const doubted = answers.filter((d) => d.challenge?.applies === false).map((d) => ({ by: d.reviewer, ...(d.challenge?.note ? { note: d.challenge.note } : {}) }));
  const notApplicable = answers.filter((d) => d.challenge?.applies === false && countsForMinimum(levels[d.reviewer.trim().toLowerCase()])).length >= thresholds.minAgree;
  // A final decision on the text as it is now settles the item, unless somebody objects after it.
  const confirmers = new Set((params.confirmers ?? []).map((c) => c.trim().toLowerCase()));
  const final = mine
    .filter((d) => d.final === true && (confirmers.has(d.reviewer.trim().toLowerCase()) || closedInTc(d)))
    .filter((d) => !(currentHash !== undefined && d.textHash !== undefined && d.textHash !== currentHash))
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0];
  if (final) {
    const after = answers.filter((d) => d.status !== "approved" && Date.parse(d.timestamp) > Date.parse(final.timestamp)).map((d) => d.reviewer);
    if (!after.length) {
      const decided = closedInTc(final) ? { by: tcCheckerOf(final)!, at: final.timestamp, inTc: true } : { by: final.reviewer, note: final.note, at: final.timestamp };
      return { itemId, state: "agreed", answers, stale, agree, agreeIndependent, open: [], decided, doubted, notApplicable };
    }
  }

  const agreed = agree >= thresholds.minAgree && agreeIndependent >= thresholds.minIndependent && open.length === 0 && !selections;
  const state: ItemState = agreed ? "agreed" : open.length > 0 || selections ? "disputed" : "pending";
  return { itemId, state, answers, stale, agree, agreeIndependent, open, doubted, notApplicable, ...(selections ? { selections } : {}) };
}

const MARKS = ".,;:!?¡¿«»“”\"'()";
const withoutMarksBefore = (word: string) => word.replace(new RegExp(`^[${MARKS}]+`), "");
const withoutMarksAfter = (word: string) => word.replace(new RegExp(`[${MARKS}]+$`), "");

/**
 * Whether a verse still has these words, whole and in a row, as they were chosen. The marks around them are not
 * part of what was asked about: a comma taken from after the last word leaves the words as they were.
 */
function hasWords(text: string, words: string): boolean {
  const all = text.normalize("NFC").split(/\s+/).filter(Boolean);
  const want = words.normalize("NFC").split(/\s+/).filter(Boolean);
  if (!want.length) return false;
  const last = want.length - 1;
  const edge = (word: string, at: number) => (at === last ? withoutMarksAfter : (w: string) => w)(at === 0 ? withoutMarksBefore(word) : word);
  for (let i = 0; i + want.length <= all.length; i++) {
    if (want.every((word, j) => edge(all[i + j]!, j) === edge(word, j))) return true;
  }
  return false;
}

/**
 * The answers as they stand over the text as it is now. Correcting one word of a verse made every answer about
 * that verse stale, whatever it was about: an article taken out of Jude 1:3 sent seven challenges back to each
 * person who had answered them, six of them about words nobody had touched. An agreement is given about some words:
 * while a correction leaves those very words as they were, it holds. A proposal or an objection is looked at again
 * (the correction may be its answer), and so is the team's final decision, which is about the whole point. A check
 * closed in translationCore is about its words, like an agreement: correcting «que» to «de que» in Ezra 4:1 reopened
 * every point of the verse the team had already closed there.
 *
 * Nothing is written: each person's file keeps the fingerprint of the text they saw.
 */
export function standingAnswers(decisions: ReviewDecision[], textNow: (decision: ReviewDecision) => string | undefined): ReviewDecision[] {
  return decisions.map((d) => {
    if (d.status !== "approved" || (d.final && !closedInTc(d)) || d.textHash === undefined || !d.selectedText?.text) return d;
    const text = textNow(d);
    if (text === undefined) return d;
    const hash = textFingerprint(text);
    return d.textHash !== hash && hasWords(text, d.selectedText.text) ? { ...d, textHash: hash } : d;
  });
}

/**
 * What a correction changed, short enough to be said in a message: the stretch of each text that differs, with a
 * word or two around it so that it can be found in the verse.
 */
export function changedStretch(before: string, now: string, around = 2): { before: string; now: string } {
  const a = before.trim().split(/\s+/).filter(Boolean);
  const b = now.trim().split(/\s+/).filter(Boolean);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const from = Math.max(0, head - around);
  const cut = (words: string[]) => {
    const to = Math.min(words.length, words.length - tail + around);
    return `${from > 0 ? "… " : ""}${words.slice(from, to).join(" ")}${to < words.length ? " …" : ""}`;
  };
  return { before: cut(a), now: cut(b) };
}

/**
 * Each place a text changed, with the word before and after it, compared exactly (a comma counts). One stretch from
 * the first difference to the last hid what had changed: a comma near the start and a full stop lost at the end of
 * EZR 4:13 were said as the whole verse twice (12 November). More than `max` places: the one stretch.
 */
export function changedPlaces(before: string, now: string, max = 3): Array<{ before: string; now: string }> {
  const a = before.trim().split(/\s+/).filter(Boolean);
  const b = now.trim().split(/\s+/).filter(Boolean);
  // Longest common run of words, by a table: a verse is a few dozen words.
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const hunks: Array<{ a0: number; a1: number; b0: number; b1: number }> = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    const start = { a0: i, b0: j };
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && a[i] === b[j])) {
      if (j >= b.length || (i < a.length && lcs[i + 1]![j]! >= lcs[i]![j + 1]!)) i++;
      else j++;
    }
    hunks.push({ ...start, a1: i, b1: j });
  }
  // The same words with other spaces or line breaks: the two texts, each line break shown as « / ».
  if (!hunks.length) return before === now ? [] : [{ before: before.trim().replace(/\s*\n\s*/g, " / "), now: now.trim().replace(/\s*\n\s*/g, " / ") }];
  if (hunks.length > max) return [changedStretch(before, now)];
  return hunks.map((h) => {
    const lead = h.a0 > 0 ? [a[h.a0 - 1]!] : [];
    const trail = h.a1 < a.length ? [a[h.a1]!] : [];
    return { before: [...lead, ...a.slice(h.a0, h.a1), ...trail].join(" "), now: [...lead, ...b.slice(h.b0, h.b1), ...trail].join(" ") };
  });
}

/** The places a text changed, as a message says them: «que si» → «que, si»; «sucesores.» → «sucesores». */
export function changesSaid(before: string, now: string): string {
  return changedPlaces(before, now).map((place) => `«${place.before}» → «${place.now}»`).join("; ");
}

/**
 * Someone corrected the text of an item: who had answered on the old text and
 * should look again. The person who made the correction is not told.
 */
export function reviewersToNotifyAfterEdit(params: {
  itemId: string;
  decisions: ReviewDecision[];
  newHash: string;
  editor: string;
}): string[] {
  const editor = params.editor.trim().toLowerCase();
  return latestPerReviewer(params.decisions.filter((d) => d.itemId === params.itemId && isStance(d.status)))
    .filter((d) => d.textHash !== undefined && d.textHash !== params.newHash)
    .map((d) => d.reviewer)
    .filter((login) => login.trim().toLowerCase() !== editor);
}

export type RoundSummary = {
  items: ItemTally[];
  agreed: number;
  disputed: number;
  pending: number;
  /** Every item is agreed (some may still be open for the rest of the step). */
  allAgreed: boolean;
  /** When the last item still open closes; absent when none is open. */
  closesAt?: string;
  /** The round closes when every item is agreed and none is still open. */
  complete: boolean;
  /** Disputed items, with the positions already written: the agenda of a short meeting. */
  meeting: ItemTally[];
  /** Habilitadas who have answered nothing yet: who to remind. */
  waitingOn: string[];
};

export function summarizeRound(params: {
  itemIds: string[];
  decisions: ReviewDecision[];
  currentHashes?: Record<string, string>;
  levels: Record<string, PersonLevel>;
  authors: string[];
  /** Authors of one item only (for example whoever aligned that verse); added to `authors` for it. */
  authorsByItem?: Record<string, string[]>;
  thresholds: ReviewThresholds;
  /** People asked to take part; used to say who has not answered. */
  reviewers?: string[];
  /** Logins who may record the team's final decision. */
  confirmers?: string[];
  /** See `tallyItem`. */
  tcCloses?: boolean;
  /** See `tallyItem`. */
  open?: OpenWindow;
}): RoundSummary {
  const items = params.itemIds.map((itemId) =>
    tallyItem({
      itemId,
      decisions: params.decisions,
      currentHash: params.currentHashes?.[itemId],
      levels: params.levels,
      authors: [...params.authors, ...(params.authorsByItem?.[itemId] ?? [])],
      thresholds: params.thresholds,
      confirmers: params.confirmers,
      tcCloses: params.tcCloses,
      open: params.open,
    }),
  );
  const agreed = items.filter((i) => i.state === "agreed").length;
  const disputed = items.filter((i) => i.state === "disputed").length;
  const answered = new Set(items.flatMap((i) => i.answers.map((a) => a.reviewer.trim().toLowerCase())));
  const waitingOn = (params.reviewers ?? []).filter((r) => !answered.has(r.trim().toLowerCase()));
  const allAgreed = items.length > 0 && agreed === items.length;
  const closesAt = latestOf(items.map((i) => i.openUntil));
  return {
    items,
    agreed,
    disputed,
    pending: items.length - agreed - disputed,
    allAgreed,
    ...(closesAt ? { closesAt } : {}),
    complete: allAgreed && !closesAt,
    meeting: items.filter((i) => i.state === "disputed"),
    waitingOn,
  };
}

/** One file per person (`decisions/TIT.ana.decisions.json`) so two people never write the same file. */
export function decisionsFilePath(book: string, login: string): string {
  return `checkings/decisions/${book.trim().toUpperCase()}.${login.trim().toLowerCase()}.decisions.json`;
}

/**
 * The answers read again from everyone's files, with those given on this screen that the files do not show yet (a
 * write a moment before the read). The files were read once, on opening: two people answered the same point of
 * Ezra 4:1 a quarter of an hour apart, neither seeing the other (16 October).
 */
export function withAnswersGivenHere(read: ReviewDecision[], had: ReviewDecision[]): ReviewDecision[] {
  const key = (d: ReviewDecision) => `${d.reviewer.trim().toLowerCase()}\u0000${d.itemId}\u0000${d.timestamp}`;
  const there = new Set(read.map(key));
  return [...read, ...had.filter((d) => !there.has(key(d)))].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
}

/** Everyone's files of a book read as one list. Answers are kept in time order. */
export function mergeDecisionFiles(files: CheckingDecisionsFile[]): ReviewDecision[] {
  return files
    .flatMap((file) => file.decisions as ReviewDecision[])
    .filter((d) => typeof d.itemId === "string" && d.itemId.length > 0)
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
}
