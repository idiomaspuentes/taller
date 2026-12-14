import type { ProposalPayload, ProposalView } from "./checkProposal";
import { spokenOf, thingsOf } from "./noteSituation";
import { ITEM_SAYS } from "./checkProposal";
import { latestOf, openUntilOf, type OpenWindow } from "./openWindow";
import { SINGLE_PROPOSAL_FROM } from "./singleProposal";
import type { ChecklistQuestion } from "./types";
import { BOT_LOGIN } from "./botAccount";
import { isAutomaticComment } from "./chatEvent";

/**
 * A step that closes by a checklist: every item (a note, a term, a question…) is checked with the yes/no questions
 * the process declares for that step. A «no» is settled by proposing what should change (see `checkProposal`); the
 * item is then checked, and the proposal goes on to the team's agreement. Lists answered before that settled a
 * «no» by what the person had done about it: they fixed the item, created what was missing, or asked the owner of
 * something they may not change (and the item waited for the answer). Those answers still count.
 * Nothing here knows what the items or the questions are.
 */

export type CheckOutcome = "fixed" | "created" | "consult" | "proposal";

export type CheckAnswer = {
  itemId: string;
  questionId: string;
  value: "yes" | "no";
  /** What was done about a «no». */
  outcome?: CheckOutcome;
  /** What was changed or created, or the reason given to the owner. */
  note?: string;
  /** A consultation that was answered: the item no longer waits. */
  resolved?: boolean;
  /** The answer was taken back (a line ticked by mistake, touched again): its question is to be answered again. */
  cleared?: true;
  /** What was proposed, when the «no» was settled by a proposal. */
  proposal?: ProposalPayload;
  by: string;
  at: string;
  /** Fingerprint of the text the item was checked against. If the text changes later, the answer no longer counts. */
  textHash?: string;
  /**
   * What a message of the conversation of an item is said of: one of the options for it, by the id of the first
   * version of its proposal, or `KEEP_OPTION` (21 October: a conversation of its own for each option).
   */
  about?: string;
  /** The step a message of the conversation of an item is about (27 October): the `about` of its questions. */
  step?: string;
};

export type CheckItemState = "ok" | "pending" | "open" | "consult";

export type CheckItem = {
  id: string;
  /** Where the item is, to ask the once-per-verse questions once. */
  verseKey: string;
  /** What the item says, when known: some questions are only for an item that brings something (see `asksOf`). */
  text?: string;
  /** Whether the item links a support article, when known: some questions are about that article. */
  linked?: boolean;
  /** Which article it links: the questions asked once per article (`per: "article"`) are answered for it once. */
  article?: string;
  /** Another subtask owns this article. This occurrence still needs its link checked. */
  articleElsewhere?: boolean;
  /**
   * A stop of its own for a verse, after its last help (see `withVerseStops`): the questions asked once per verse
   * are answered there, with every help of the verse read.
   */
  stop?: true;
};

/**
 * What a team said of one question of an item, when the list is decided by several people (see `agreement` in
 * `summarizeChecklist`): who said it is right, the proposals still to be decided, and whether it is settled.
 */
export type CheckSlot = {
  /** Who said it is right, each once, in the order they said it. */
  yesBy: string[];
  /** The proposals made on it that are still to be decided. */
  open: ProposalView[];
  /** Those of them some are for and some against: the team has to come to an agreement on them (21 October). */
  disputed: ProposalView[];
  /** A proposal made on it was decided: agreed, carried out, or left aside by the team. */
  decided: boolean;
  /** Everybody who said something of it: that it is right, a proposal, or for or against one. */
  voices: string[];
  settled: boolean;
  /**
   * When it was settled, for the time it stays open after (see `openWindow`): when the proposal decided on it was
   * chosen by all, or when the last «yes» it took was said; not before a proposal on it was taken back, since agreed
   * again it stays open the whole time again. Absent when whoever coordinates decided it, when it was
   * carried out, or when the team agreed on the item outside Taller: then it is closed.
   */
  settledAt?: string;
  /** Until when it stays open for the rest of the step to give their view. Absent when it is closed. */
  openUntil?: string;
};

/** Whose turn an item is, for the person looking: theirs to give an opinion, nobody's yet, or the others'. */
export type CheckTurn = "mine" | "new" | "waiting" | "done";

export type CheckItemTally = {
  itemId: string;
  state: CheckItemState;
  /** The answer that counts for each question that applies to the item. */
  answers: Record<string, CheckAnswer | undefined>;
  /** Decided by several people: what each of them said of each question, and whose turn it is. */
  slots?: Record<string, CheckSlot>;
  turn?: CheckTurn;
  /** The team agreed on the whole item outside Taller (see `ITEM_AGREED`): said instead of who answered each question. */
  agreedApart?: CheckAnswer;
  /** Until when the item stays open for the rest of the step: the latest of its questions'. */
  openUntil?: string;
  /** Something was fixed or created for this item: it goes in the summary the team agrees on. */
  changed: boolean;
};

export type ChecklistSummary = {
  items: CheckItemTally[];
  done: number;
  /** Every item is settled (some may still be open for the rest of the step). */
  allSettled: boolean;
  /** When the last item still open closes; absent when none is. */
  closesAt?: string;
  /** Every item is settled and none is still open. */
  complete: boolean;
  /** «No» with nothing done about it yet. */
  open: CheckItemTally[];
  /** Waiting for the owner's answer. */
  consulting: CheckItemTally[];
  /** What was fixed or created: the list the team goes over to agree. */
  changed: CheckItemTally[];
};

/**
 * The row that says the team agreed on a whole item together outside Taller (26 October: Esther's chapter 1, gone
 * over by the team in a spreadsheet). Brought in as one person's answers, a step later decided by three, with
 * questions added since, showed it all to do. Every question of the item counts as settled, until somebody proposes
 * something about it. Only a migration writes it; taken back (`cleared`), the item is as it was.
 */
export const ITEM_AGREED = "@acordado";

/** The row that says the team agreed on an item outside Taller, and where (`note`). */
export function itemAgreed(itemId: string, by: string, at: string, note: string): CheckAnswer {
  return { itemId, questionId: ITEM_AGREED, value: "yes", by, at, ...(note.trim() ? { note: note.trim() } : {}) };
}

/** The id under which the once-per-verse questions of a verse are answered. */
export const verseItemId = (verseKey: string): string => `verse:${verseKey}`;
/** The id under which the once-per-article questions of an article are answered. */
export const articleItemId = (article: string): string => `article:${article}`;
/** Where an item answers a question: its own id, its verse's or its article's. */
function answeredAt(question: ChecklistQuestion, item: CheckItem): string {
  return question.per === "verse" ? verseItemId(item.verseKey) : question.per === "article" && item.article ? articleItemId(item.article) : item.id;
}

/**
 * The walk of a list with a stop for each verse after its last help, where the questions asked once per verse
 * (`per: "verse"`) are answered: whether every difficulty of the verse has its help. They were asked on its first
 * help, before the others had been read, and what was underlined (the words each help quotes) did not say what each
 * resolves: a long quote resolves one of its words, and one word may need two notes (20 October). A list with no such
 * question has no stops.
 */
export function withVerseStops(items: CheckItem[], questions: ChecklistQuestion[]): CheckItem[] {
  if (!questions.some((q) => q.per === "verse")) return items;
  const out: CheckItem[] = [];
  items.forEach((item, at) => {
    out.push(item);
    if (items[at + 1]?.verseKey !== item.verseKey && !item.stop) out.push({ id: verseItemId(item.verseKey), verseKey: item.verseKey, stop: true });
  });
  return out;
}

/** The latest answer for each item and question, whoever gave it. */
export function latestAnswers(answers: CheckAnswer[]): Map<string, CheckAnswer> {
  const out = new Map<string, CheckAnswer>();
  for (const answer of [...answers].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) out.set(`${answer.itemId}\u0000${answer.questionId}`, answer);
  for (const [key, answer] of out) if (answer.cleared) out.delete(key);
  return out;
}

function stateOf(answer: CheckAnswer | undefined): CheckItemState {
  if (!answer) return "pending";
  if (answer.value === "yes") return "ok";
  if (answer.outcome === "fixed" || answer.outcome === "created" || answer.outcome === "proposal") return "ok";
  if (answer.outcome === "consult") return answer.resolved ? "ok" : "consult";
  return "open";
}

const RANK: Record<CheckItemState, number> = { ok: 0, pending: 1, consult: 2, open: 3 };

/**
 * Whether a question is asked of an item: one that names what the item must bring (`when`) is not asked of an item
 * that does not bring it. An item whose text is not known is asked everything.
 */
export function asksOf(question: ChecklistQuestion, item: Pick<CheckItem, "text" | "linked" | "articleElsewhere">): boolean {
  if (question.per === "article" && item.articleElsewhere) return false;
  if (question.linked && item.linked === false) return false;
  if (!question.when?.length || item.text === undefined) return true;
  const text = item.text.toLowerCase();
  return question.when.some((piece) => text.includes(piece.toLowerCase()));
}

/**
 * How the checklist stands. Questions `per: "verse"` are asked once per verse, on the first item of that verse; the
 * rest are asked for every item.
 */
export function summarizeChecklist(params: {
  items: CheckItem[];
  questions: ChecklistQuestion[];
  answers: CheckAnswer[];
  /** The text of each verse now (by `verseKey`): an answer given on another text is set aside, so the item is checked again. */
  currentHashes?: Record<string, string>;
  /**
   * The list is decided by several people (21 October): each question of an item is settled when `people` of them
   * said it is right, or when a proposal made on it was decided (`proposals`, as `proposalsOf` reads them); a
   * proposal still to be decided keeps it open. One person who found nothing to change was the whole decision, and
   * the team never saw it. `me`: whose turn each item is, said for this person. `open`: how long a settled question
   * stays open for the rest of the step (see `openWindow`); without it, it closes when settled.
   */
  agreement?: { people: number; proposals: ProposalView[]; me?: string; open?: OpenWindow };
}): ChecklistSummary {
  const verseOf = new Map<string, string>();
  for (const item of params.items) {
    verseOf.set(item.id, item.verseKey);
    if (item.article) verseOf.set(articleItemId(item.article), articleItemId(item.article));
    verseOf.set(verseItemId(item.verseKey), item.verseKey);
  }
  const current = (answer: CheckAnswer): boolean => {
    const now = params.currentHashes?.[verseOf.get(answer.itemId) ?? ""];
    return !now || !answer.textHash || answer.textHash === now;
  };
  const latest = latestAnswers(params.answers.filter(current));
  const slotOf = params.agreement ? slotsOf(articleVotes(params.answers.filter(current), params.items, params.questions), params.agreement) : undefined;
  const perItem = params.questions.filter((q) => q.per !== "verse");
  const perVerse = params.questions.filter((q) => q.per === "verse");
  // With stops for the verses (see `withVerseStops`), each verse's questions are its stop's; else its first help's.
  const stops = params.items.some((item) => item.stop);
  const firstOfVerse = new Set<string>();
  const seenVerse = new Set<string>();
  for (const item of params.items) {
    if (!stops && !seenVerse.has(item.verseKey)) {
      seenVerse.add(item.verseKey);
      firstOfVerse.add(item.id);
    }
  }
  // What was said of an article's question on one of the notes that link it, before it was asked once per article:
  // it still counts, for that note and for the others, so a list half done does not open again (20 October).
  const saidOfArticle = new Map<string, CheckAnswer>();
  for (const item of params.items) {
    if (!item.article) continue;
    for (const q of perItem) {
      if (q.per !== "article") continue;
      const own = latest.get(`${item.id}\u0000${q.id}`);
      const key = `${articleItemId(item.article)}\u0000${q.id}`;
      if (own && (!saidOfArticle.has(key) || Date.parse(own.at) > Date.parse(saidOfArticle.get(key)!.at))) saidOfArticle.set(key, own);
    }
  }
  const items: CheckItemTally[] = params.items.map((item) => {
    const answers: Record<string, CheckAnswer | undefined> = {};
    if (item.stop) for (const q of perVerse) answers[q.id] = latest.get(`${item.id}\u0000${q.id}`);
    else for (const q of perItem) if (asksOf(q, item)) answers[q.id] = latest.get(`${answeredAt(q, item)}\u0000${q.id}`) ?? (q.per === "article" && item.article ? saidOfArticle.get(`${articleItemId(item.article)}\u0000${q.id}`) : undefined);
    if (firstOfVerse.has(item.id)) for (const q of perVerse) answers[q.id] = latest.get(`${verseItemId(item.verseKey)}\u0000${q.id}`);
    const changed = Object.values(answers).some((a) => a?.value === "no" && (a.outcome === "fixed" || a.outcome === "created" || a.outcome === "proposal"));
    const mark = latest.get(`${item.id}\u0000${ITEM_AGREED}`);
    const agreedApart = mark?.value === "yes" ? mark : undefined;
    if (slotOf) {
      // Each question by what everybody said of it, where it is answered (the item's own id, its verse's or its article's).
      const slots: Record<string, CheckSlot> = {};
      for (const qid of Object.keys(answers)) {
        const q = params.questions.find((one) => one.id === qid)!;
        const slot = slotOf(item.stop ? item.id : answeredAt(q, item), qid);
        // Agreed outside Taller, the team already gave its view: it is closed at once.
        if (agreedApart && !slot.open.length) {
          const apart: CheckSlot = { ...slot, settled: true };
          delete apart.settledAt;
          delete apart.openUntil;
          slots[qid] = apart;
        } else slots[qid] = slot;
      }
      const all = Object.values(slots);
      const waiting = Object.values(answers).some((a) => a?.outcome === "consult" && !a.resolved);
      const state: CheckItemState = waiting ? "consult" : all.every((slot) => slot.settled) ? "ok" : "pending";
      const me = (params.agreement!.me ?? "").trim().toLowerCase();
      // A question still open is one to give a view on for whoever is on the step and has not; for the rest it is settled.
      const seated = (params.agreement!.open?.seated ?? []).some((who) => who.trim().toLowerCase() === me);
      const unsettled = all.filter((slot) => !slot.settled || (Boolean(slot.openUntil) && seated && !slot.voices.some((who) => who.trim().toLowerCase() === me)));
      const openUntil = latestOf(all.map((slot) => slot.openUntil));
      // In a disagreement each side answers the other: it is one's turn while the last word is not of one's side.
      // Whoever said «no» to a proposal is a side of its dispute too (27 October), the side that wants it changed.
      const disputed = unsettled.flatMap((slot) => slot.disputed).filter((view) => [...view.inFavour, ...view.against, ...(view.noBy ?? [])].some((who) => who.toLowerCase() === me));
      const lastBy = disputed.length ? lastWordOn(params.answers, item.id, disputed)?.trim().toLowerCase() : undefined;
      const saysNo = (who: string) => disputed.some((view) => view.noBy?.some((one) => one.toLowerCase() === who));
      const sideOf = (who: string) => disputed.find((view) => view.choices)?.choices?.[who] ?? (saysNo(who) ? "no" : disputed.find((view) => view.against.some((one) => one.toLowerCase() === who)) ? "against" : disputed.find((view) => view.inFavour.some((one) => one.toLowerCase() === who)) ? "for" : "");
      // One whose option changed since they chose it has to look at it again.
      const stale = unsettled.some((slot) => slot.open.some((view) => view.staleFor?.includes(me)));
      const lastWord = lastBy !== undefined && sideOf(lastBy) !== sideOf(me) ? lastBy : undefined;
      // An adjustment to answer (27 October): for the author of the proposal it adjusts; for whoever wrote it, when it
      // was written over a version the proposal no longer is.
      const optionIds = new Set(unsettled.flatMap((slot) => slot.open.map((view) => view.option ?? view.proposal.id)));
      const authorOf = (option: string) => (params.agreement!.proposals.find((view) => view.proposal.id === option)?.by ?? "").trim().toLowerCase();
      const toAnswer = params.agreement!.proposals.some((view) => view.adjusts && optionIds.has(view.adjusts) && ((view.adjustment === "pending" && authorOf(view.adjusts) === me) || (view.adjustment === "stale" && view.by.trim().toLowerCase() === me)));
      // With several things proposed of one item, having spoken of one is not having spoken of the others.
      const things = thingsOf([...new Set(unsettled.flatMap((slot) => slot.open))]);
      const several = thingsOf(params.agreement!.proposals.filter((view) => view.itemId === item.id && !view.adjusts && view.state !== "withdrawn" && view.state !== "replaced")).length > 1;
      const unheard = several && things.some((thing) => !spokenOf(thing.heads, me));
      const turn: CheckTurn = !unsettled.length
        ? "done"
        : unsettled.some((slot) => slot.voices.length && !slot.voices.some((who) => who.toLowerCase() === me)) || lastWord !== undefined || stale || toAnswer || unheard
          ? "mine"
          : unsettled.some((slot) => !slot.voices.length)
            ? "new"
            : "waiting";
      return { itemId: item.id, state, answers, changed, slots, turn, ...(agreedApart && state === "ok" ? { agreedApart } : {}), ...(openUntil ? { openUntil } : {}) };
    }
    if (agreedApart) return { itemId: item.id, state: "ok", answers, changed, agreedApart };
    const states = Object.values(answers).map(stateOf);
    const state = states.reduce<CheckItemState>((worst, s) => (RANK[s] > RANK[worst] ? s : worst), "ok");
    return { itemId: item.id, state, answers, changed };
  });
  const done = items.filter((i) => i.state === "ok").length;
  const allSettled = items.length > 0 && done === items.length;
  const closesAt = latestOf(items.map((i) => i.openUntil));
  return {
    items,
    done,
    allSettled,
    ...(closesAt ? { closesAt } : {}),
    complete: allSettled && !closesAt,
    open: items.filter((i) => i.state === "open"),
    consulting: items.filter((i) => i.state === "consult"),
    changed: items.filter((i) => i.changed),
  };
}

/** Older plans stored each vote on its link. Reuse those votes in memory, including withdrawals.
 * slotsOf still counts only the latest vote per person. Never rewrite the saved answers. */
function articleVotes(answers: CheckAnswer[], items: CheckItem[], questions: ChecklistQuestion[]): CheckAnswer[] {
  const ids = new Set(questions.filter(q => q.per === "article").map(q => q.id));
  if (!ids.size) return answers;
  const paths = new Map(items.filter(item => !item.articleElsewhere).map(item => [item.id, item.article]));
  return answers.map(answer => {
    const path = paths.get(answer.itemId);
    return path && ids.has(answer.questionId) ? { ...answer, itemId: articleItemId(path) } : answer;
  });
}

/**
 * What everybody said of each question, read once for a whole list: the last answer of each person to it, the
 * proposals made on it, and whether it is settled (see `agreement` in `summarizeChecklist`).
 */
function slotsOf(answers: CheckAnswer[], agreement: { people: number; proposals: ProposalView[]; open?: OpenWindow }): (answerItemId: string, questionId: string) => CheckSlot {
  // Each person's last answer to each question; one taken back is no answer.
  const mine = new Map<string, CheckAnswer>();
  for (const answer of [...answers].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const key = `${answer.itemId}\u0000${answer.questionId}\u0000${answer.by.trim().toLowerCase()}`;
    if (answer.cleared) mine.delete(key);
    else mine.set(key, answer);
  }
  const bySlot = new Map<string, CheckAnswer[]>();
  for (const [key, answer] of mine) {
    const slot = key.slice(0, key.lastIndexOf("\u0000"));
    bySlot.set(slot, [...(bySlot.get(slot) ?? []), answer]);
  }
  const views = new Map(agreement.proposals.map((view) => [view.proposal.id, view]));
  // A proposal belongs to every question its author answered with it (one proposal may answer several).
  const proposalsAt = new Map<string, ProposalView[]>();
  for (const answer of answers) {
    const view = answer.outcome === "proposal" && answer.proposal?.id ? views.get(answer.proposal.id) : undefined;
    // An adjustment is not another option of the question: it waits for the author of the one it adjusts.
    if (!view || view.state === "withdrawn" || view.state === "replaced" || view.adjusts) continue;
    const slot = `${answer.itemId}\u0000${answer.questionId}`;
    const there = proposalsAt.get(slot) ?? [];
    if (!there.includes(view)) proposalsAt.set(slot, [...there, view]);
  }
  // Checked whole with the step's questions (27 October), a proposal is about every question of its item: choosing it
  // answers them all, and while it is open none of them is settled by «yes» to the note as it is.
  // One made before that answered only its question, and the note's other questions were answered on their own.
  const firstAt = (view: ProposalView) => agreement.proposals.find((one) => one.proposal.id === (view.option ?? view.proposal.id))?.at ?? view.at;
  const wholeAt = new Map<string, ProposalView[]>();
  for (const view of agreement.proposals) {
    if (!view.marks || view.adjusts || view.state === "withdrawn" || view.state === "replaced" || firstAt(view) < SINGLE_PROPOSAL_FROM) continue;
    wholeAt.set(view.itemId, [...(wholeAt.get(view.itemId) ?? []), view]);
  }
  // When a proposal was taken back, by the questions it kept open: what it answered, or its whole item when made since
  // proposals are about the whole item. The screen leaves its answers out (see `withoutWithdrawn`): the view says where.
  const takenBackAt = new Map<string, string[]>();
  const takenBack = (key: string, at: string) => takenBackAt.set(key, [...(takenBackAt.get(key) ?? []), at]);
  for (const view of agreement.proposals) {
    if (!view.withdrawnAt || view.adjusts) continue;
    takenBack(`${view.itemId}\u0000${view.questionId}`, view.withdrawnAt);
    for (const answer of answers) if (answer.outcome === "proposal" && answer.proposal?.id === view.proposal.id) takenBack(`${answer.itemId}\u0000${answer.questionId}`, view.withdrawnAt);
    if (firstAt(view) >= SINGLE_PROPOSAL_FROM) takenBack(view.itemId, view.withdrawnAt);
  }
  return (answerItemId, questionId) => {
    const slot = `${answerItemId}\u0000${questionId}`;
    const rows = (bySlot.get(slot) ?? []).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    // Something done about a «no» before lists were decided by several (fixed, created, a consultation answered)
    // is what that person said: that it is right now.
    const yesRows = rows.filter((row) => row.value === "yes" || row.outcome === "fixed" || row.outcome === "created" || (row.outcome === "consult" && row.resolved));
    const yesBy = yesRows.map((row) => row.by);
    const made = [...new Set([...(proposalsAt.get(slot) ?? []), ...(wholeAt.get(answerItemId) ?? [])])];
    const open = made.filter((view) => view.state === "open");
    const decided = made.some((view) => view.state === "agreed" || view.state === "applied" || view.state === "sent" || view.state === "rejected");
    const voices: string[] = [];
    // Whoever says «no» to a proposal said something of it too: they wait for the other side to answer.
    for (const who of [...yesBy, ...made.flatMap((view) => [...view.inFavour, ...view.against, ...(view.noBy ?? [])])]) {
      if (!voices.some((one) => one.toLowerCase() === who.toLowerCase())) voices.push(who);
    }
    const waiting = rows.some((row) => row.outcome === "consult" && !row.resolved);
    const settled = !waiting && !open.length && (decided || yesBy.length >= agreement.people);
    // Some for it and some against it; or, decided by agreement of all, more than one option chosen.
    const disputed = open.filter((view) => (view.choices ? Boolean(view.disputedSince) : view.inFavour.length > 0 && view.against.length > 0));
    // Settled by a proposal, since everybody chose the same for it (none when whoever coordinates decided it, or once
    // carried out); else by «yes», since the one that made `people`. Either way not before a proposal on it was taken
    // back: until then there was a disagreement, and agreed again it stays open the whole time again.
    const agreedAt = !settled ? undefined : decided ? latestOf(made.map((view) => view.agreedAt)) : yesRows[agreement.people - 1]?.at;
    const settledAt = agreedAt && latestOf([agreedAt, ...(takenBackAt.get(slot) ?? []), ...(takenBackAt.get(answerItemId) ?? [])]);
    const openUntil = openUntilOf({ agreedAt: settledAt, window: agreement.open, answered: voices });
    return { yesBy, open, disputed, decided, voices, settled, ...(settledAt ? { settledAt } : {}), ...(openUntil ? { openUntil } : {}) };
  };
}

/** Who said something last of an item's disagreement: wrote in its conversation, adjusted a proposal, or took a side. */
function lastWordOn(answers: CheckAnswer[], itemId: string, disputed: ProposalView[]): string | undefined {
  const ids = new Set(disputed.map((view) => view.proposal.id));
  const at = Math.max(...disputed.map((view) => Date.parse(view.at)));
  let last: CheckAnswer | undefined;
  for (const row of answers) {
    const about = (row.itemId === itemId && row.questionId === ITEM_SAYS) || ids.has(row.itemId) || (row.outcome === "proposal" && row.proposal && ids.has(row.proposal.id));
    if (about && Date.parse(row.at) >= at && (!last || Date.parse(row.at) >= Date.parse(last.at))) last = row;
  }
  return last?.by;
}

export type ThreadLine = { by: string; at: string; body: string };

const REPLY_MAX = 200;

/**
 * What was answered to a consultation: the first thing somebody else said to whoever asked, after they asked, in
 * the conversation of the subtarea. The list went on saying «Consulta enviada» with the answer already given: it
 * was learned of in «Avisos», and the item had to be found again to mark it.
 */
export function consultReply(asked: Pick<CheckAnswer, "by" | "at">, thread: ThreadLine[]): { by: string; text: string } | null {
  const me = asked.by.trim().toLowerCase();
  if (!me) return null;
  const toMe = new RegExp(`@${me.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`, "i");
  const reply = thread
    // What the app said by itself (a reminder naming them) answers nothing, whichever account posted it.
    .filter((line) => line.by.trim().toLowerCase() !== me && line.by.trim().toLowerCase() !== BOT_LOGIN && !isAutomaticComment(line.body) && line.at > asked.at && toMe.test(line.body))
    .sort((a, b) => a.at.localeCompare(b.at))[0];
  if (!reply) return null;
  const text = reply.body
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^(?:\s*@[\w-]+)+[\s,:]*/, "")
    .replace(/\s+/g, " ")
    .trim();
  return text ? { by: reply.by, text: text.length > REPLY_MAX ? `${text.slice(0, REPLY_MAX - 1).trimEnd()}…` : text } : null;
}

/** The questions that apply to an item, and under which id each is answered. */
export function questionsFor(item: CheckItem, items: CheckItem[], questions: ChecklistQuestion[]): { question: ChecklistQuestion; answerItemId: string }[] {
  if (item.stop) return questions.filter((q) => q.per === "verse").map((question) => ({ question, answerItemId: item.id }));
  const first = !items.some((other) => other.stop) && items.find((other) => other.verseKey === item.verseKey)?.id === item.id;
  return questions
    .filter((q) => (q.per === "verse" ? first : asksOf(q, item)))
    .map((question) => ({ question, answerItemId: answeredAt(question, item) }));
}

// ---------------------------------------------------------------- a list asked in groups

export type CheckRow = { question: ChecklistQuestion; answerItemId: string };
/** The questions of an item that are read against the same thing. */
export type CheckGroup = { about: string; rows: CheckRow[] };

/**
 * The questions of an item by what each is read against (`about`), in the order the process first names each. A
 * help checked against two texts and its article is read once, a group at a time: what the group is read against
 * is put on screen and its few questions answered, and the next group follows. Questions that name nothing are one
 * group, which is a list as it always was.
 */
export function groupsOf(rows: CheckRow[]): CheckGroup[] {
  const out: CheckGroup[] = [];
  for (const row of rows) {
    const about = row.question.about ?? "";
    let group = out.find((other) => other.about === about);
    if (!group) out.push((group = { about, rows: [] }));
    group.rows.push(row);
  }
  return out;
}

/** The group to show: the one asked for when the item has it, else the first with something left to answer, else the first. */
export function groupInView(groups: CheckGroup[], answered: (questionId: string) => boolean, asked?: string): CheckGroup | undefined {
  return (asked === undefined ? undefined : groups.find((group) => group.about === asked)) ?? groups.find((group) => group.rows.some((row) => !answered(row.question.id))) ?? groups[0];
}

// ---------------------------------------------------------------- what a verse has a help for

/**
 * Which words of a verse the helps of that verse are about: for each word (by its place in the verse), the helps
 * whose phrase it is part of, in the order they are gone over. A question asked once per verse («does every
 * difficulty have a note?») is answered by looking at the verse, not at one note: what is covered is marked on it,
 * and what is not stands out by being plain.
 */
export function verseCoverage(helps: { id: string; words: number[] }[]): Map<number, string[]> {
  const covered = new Map<number, string[]>();
  for (const help of helps) {
    for (const word of new Set(help.words)) covered.set(word, [...(covered.get(word) ?? []), help.id]);
  }
  return covered;
}

/**
 * The help a touch on a word leads to: the first that is about it, or the one after the help in view when that is
 * about it too. So touching a word two helps share goes from one to the other and back.
 */
export function helpAtWord(covering: string[] | undefined, inView?: string): string | undefined {
  if (!covering?.length) return undefined;
  const at = inView ? covering.indexOf(inView) : -1;
  const next = covering[(at + 1) % covering.length];
  return next === inView ? undefined : next;
}
