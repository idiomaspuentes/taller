import type { AlignmentGroup } from "@usfm-tools/types";
import { countsForMinimum, type PersonLevel } from "./levels";
import { DECISION_DAYS, deadlineFrom, type ProposalFile, type ResultFile } from "./alignmentDecision";
import type { ReviewDecision } from "./reviewRound";

/**
 * A disagreement about the alignment of a verse, talked over in the verse (Abel, 3–4 December 2026): no subtarea and
 * no separate ballot. Bea says «No del todo…» on a verse Ana aligned; Ana decides first. If she agrees, Bea's alignment is
 * applied and the third person reviews it like any other. If she leaves it as it is, the verse goes first to the next
 * person, who sees both; when two people stand on the same side, that side stays. Past its time, whoever coordinates
 * is given it too, and answers as one more person: they never decide alone.
 *
 * The proposal's route fixes the protocol for its lifetime, even when an interrupted opening is retried.
 * Both routes use the same proposal and result paths and separate items in each person's decisions file.
 */

/** Each person's stance and messages on a conversation of the verse are kept under this item. */
export const talkItemId = (chapter: number, verse: number) => `al-talk:${chapter}:${verse}`;
/** The mark of the notice sent to whoever coordinates once the time is over: sent once, by the first app that saw it. */
export const talkLateId = (chapter: number, verse: number) => `al-talk-late:${chapter}:${verse}`;
/**
 * A file only one app can create, written before the notice past its time: of two apps that see it late at once,
 * only the one that created it sends the notice (#280). Next to the conversation; the list of proposals skips it.
 */
export const talkLatePath = (book: string, chapter: number, verse: number, id: string) => `checkings/proposals/${book.trim().toUpperCase()}.${chapter}-${verse}.${id}.late.json`;

export function usesAlignmentVotes(p: Pick<ProposalFile, "via" | "kind">): boolean {
  return p.via === "talk-v2" && p.kind === "proposal";
}

export function talkAnswerId(p: Pick<ProposalFile, "via" | "kind" | "chapter" | "verse">): string {
  return usesAlignmentVotes(p) ? `al-talk-v2:${p.chapter}:${p.verse}` : talkItemId(p.chapter, p.verse);
}

export function isTalk(p: Pick<ProposalFile, "via" | "kind">): boolean {
  return p.via === "talk" || usesAlignmentVotes(p);
}

/** Conversations in the verse nobody has closed. */
export function openTalks(proposals: ProposalFile[], results: ResultFile[]): ProposalFile[] {
  const closed = new Set(results.map((r) => r.id));
  return proposals.filter((p) => isTalk(p) && !closed.has(p.id));
}

/** The conversation open in a verse: the first saved, if two were saved at once (the other waits for it to close). */
export function firstOpenTalk(open: ProposalFile[], chapter: number, verse: number): ProposalFile | undefined {
  return open
    .filter((p) => p.chapter === chapter && p.verse === verse)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id))[0];
}

const key = (login: string) => login.trim().toLowerCase();

/** The answers given to this conversation, in time order. */
function answersTo(decisions: ReviewDecision[], talk: ProposalFile): ReviewDecision[] {
  const item = talkAnswerId(talk);
  return decisions.filter((d) => d.itemId === item && d.proposalId === talk.id && !alignmentVoteError(talk, d))
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
}

/** One thing said in the conversation: why it was opened, each message, and each side taken (with words or without). */
export type TalkMessage = { by: string; at: string; note: string; alignmentCommentOn?: string; stance?: "theirs" | "current"; alignmentVote?: ReviewDecision["alignmentVote"] };

/** Reject invalid writes and ignore the same malformed decisions when replaying a shared file. */
export function alignmentVoteError(talk: ProposalFile, answer: Pick<ReviewDecision, "status" | "note" | "alignmentVote" | "alignmentCommentOn">): string | undefined {
  if (answer.alignmentCommentOn !== undefined && (!usesAlignmentVotes(talk) || answer.status !== "revise" ||
      answer.alignmentVote || !answer.note?.trim() || typeof answer.alignmentCommentOn !== "string" || !answer.alignmentCommentOn.trim())) {
    return "El comentario debe referirse a una alternativa y no incluir un voto.";
  }
  if (!usesAlignmentVotes(talk)) return answer.alignmentVote ? "Esta respuesta no admite alternativas." : undefined;
  if (answer.status !== "revise") return "Esta respuesta no admite votos binarios. Elija una de las alternativas.";
  if (!answer.alignmentVote) return;
  const { choice, hold, groups, replaces } = answer.alignmentVote;
  if (replaces !== undefined && (typeof replaces !== "string" || !replaces.trim() || replaces === "current" ||
      replaces === choice || !groups?.length)) return "La actualización debe indicar la propuesta anterior.";
  if (typeof choice !== "string" || !choice.trim() || choice !== choice.trim()) return "Elija una alternativa.";
  if (hold && !answer.note?.trim()) return "Explique qué cambios pide.";
  if (groups !== undefined && (hold || choice === "current" || choice === "theirs" || !Array.isArray(groups))) {
    return "Solo una alternativa nueva puede incluir una alineación.";
  }
}

/** What was said, oldest first: the note it was opened with, then every message and every side taken. A side with no
 * words is still said: whoever answers next has to see both sides to weigh them. */
export function talkMessages(talk: ProposalFile, decisions: ReviewDecision[]): TalkMessage[] {
  const out: TalkMessage[] = [];
  if (talk.note.trim()) out.push({ by: talk.by, at: talk.createdAt, note: talk.note.trim() });
  for (const d of answersTo(decisions, talk)) {
    const note = d.note?.trim() ?? "";
    const stance = d.status === "approved" ? ("theirs" as const) : d.status === "rejected" ? ("current" as const) : undefined;
    const { alignmentVote } = d;
    if (!note && !stance && !alignmentVote) continue;
    out.push({ by: d.reviewer, at: d.timestamp, note, ...(d.alignmentCommentOn ? {alignmentCommentOn:d.alignmentCommentOn} : {}), ...(stance ? { stance } : {}), ...(alignmentVote ? { alignmentVote } : {}) });
  }
  return out;
}

export type TalkVersion = { choice: string; by: string; groups: AlignmentGroup[]; supporters: string[]; holds: string[] };
export type TalkOption = TalkVersion & { history?: TalkVersion[] };

/** People who responded to this specific version, including requests later withdrawn. */
export function reactedTo(talk: ProposalFile, decisions: ReviewDecision[], choice: string): string[] {
  return [...new Set(answersTo(decisions, talk).filter(d =>
    d.alignmentCommentOn === choice || (d.alignmentVote?.choice === choice && !d.alignmentVote.groups) ||
    (!d.alignmentVote && !d.alignmentCommentOn && d.note?.trim() && choice === "theirs")
  ).map(d => key(d.reviewer)))];
}

export type TalkTally = {
  /** Proposals only. An accepted alternative still reports "theirs" to two-sided callers. */
  options?: TalkOption[];
  winner?: string;
  /** Who stands with what was suggested (its author first), and who with the verse as it is, in the order they said it. */
  withTheirs: string[];
  withCurrent: string[];
  /** The side that stays: two people who count stood on it first, or whoever suggested it took it back. */
  decided?: "theirs" | "current";
  /**
   * Who the verse counts as agreeing with what stays: those on that side, in order, then whoever stood on the other
   * side when two settled it (Abel, 4 December: «cuando dos de las tres coinciden, queda esa»). Nobody is asked again
   * over what the conversation settled, so it is never reopened by whoever it went against. Taken back by whoever
   * suggested it, only those with the verse as it is.
   */
  agreed: string[];
  /** Whoever suggested it now stands with the verse as it is. */
  withdrawn: boolean;
  /** Whoever aligned the verse it was made on; they decide first. Empty: nobody decides first. */
  aligners: string[];
  /** Somebody who aligned it has answered, or nobody aligned it: the others may answer. */
  alignersSpoke: boolean;
  /** Who said the last thing (a side or only words); whoever suggested it, before anybody answered. */
  lastBy: string;
  /** Its time is over: whoever coordinates is asked too. */
  late: boolean;
  deadline: string;
};

/** How many people on a side it takes for that side to stay (Abel, 4 December 2026: «cuando dos de las tres coinciden»). */
export const TALK_SIDE = 2;

/**
 * Where a conversation stands. Each person's newest stance counts (`approved`: with what was suggested; `rejected`:
 * with the verse as it is; `revise`: words or an explicit choice). The answers are gone through in time order, and the
 * first side to have two people who count for the minimum (`countsForMinimum`) stays.
 */
export function tallyTalk(params: {
  talk: ProposalFile;
  decisions: ReviewDecision[];
  levels: Record<string, PersonLevel>;
  now: Date;
  /** The proposal stores only the fingerprint of the current alignment. */
  currentGroups?: AlignmentGroup[];
}): TalkTally {
  if (!usesAlignmentVotes(params.talk)) return tallyBinaryTalk(params);
  const { talk } = params;
  const proposer = key(talk.by);
  const aligners = (talk.aligners ?? []).filter((a) => key(a) !== proposer);
  const counts = (login: string) => countsForMinimum(params.levels[key(login)]);
  const options = new Map<string, TalkOption>();
  const retired = new Set<string>();
  function add(choice: string, by: string, groups: AlignmentGroup[]) {
    const option: TalkOption = { choice, by, groups, supporters: [], holds: [] };
    options.set(choice, option);
    return option;
  }
  const current = add("current", aligners[0] ?? "", params.currentGroups ?? []);
  let theirs = add("theirs", talk.by, talk.proposed ?? []);
  theirs.supporters.push(talk.by);
  let winner: string | undefined;
  let agreedAt: string[] = [];
  const spoke = new Set<string>();
  let lastBy = talk.by;
  for (const d of answersTo(params.decisions, talk)) {
    lastBy = d.reviewer;
    const vote = d.alignmentVote;
    if (!vote) continue;
    const who = key(d.reviewer);
    const { choice } = vote;
    let option = options.get(choice);
    if (vote.groups) {
      // An id names immutable links, even if the same creation is replayed.
      if (option || retired.has(choice)) continue;
      const prior = vote.replaces ? options.get(vote.replaces) : undefined;
      if (vote.replaces && (!prior || key(prior.by) !== who)) continue;
      option = add(choice, d.reviewer, vote.groups);
      if (prior) {
        // Old votes and late responses keep their original id. Never transfer consent to new links.
        const { history = [], ...snapshot } = prior;
        option.history = [snapshot, ...history];
        retired.add(prior.choice);
        options.delete(prior.choice);
        if (prior === theirs) theirs = option;
      }
    }
    if (!option) continue;
    spoke.add(who);
    for (const side of options.values()) {
      side.supporters = side.supporters.filter((login) => key(login) !== who);
      side.holds = side.holds.filter((login) => key(login) !== who);
    }
    if (vote.hold) option.holds.push(d.reviewer);
    else option.supporters.push(d.reviewer);
    // Moving a hold may also release a majority on another option.
    const sides = [...options.values()];
    const ready = sides.find((side) => !side.holds.length && side.supporters.filter(counts).length >= TALK_SIDE);
    if (ready) {
      winner = ready.choice;
      agreedAt = [...ready.supporters, ...sides.filter((side) => side !== ready).flatMap((side) => side.supporters)];
      break;
    }
  }
  const deadline = deadlineFrom(new Date(talk.createdAt), DECISION_DAYS);
  const end = Date.parse(deadline);
  return {
    withTheirs: theirs.supporters,
    withCurrent: current.supporters,
    options: [...options.values()],
    winner,
    ...(winner ? { decided: winner === "current" ? "current" : "theirs" } : {}),
    agreed: agreedAt,
    withdrawn: false,
    aligners,
    lastBy,
    alignersSpoke: !aligners.length || aligners.some((a) => spoke.has(key(a))),
    late: Number.isFinite(end) && params.now.getTime() >= end,
    deadline,
  };
}

/** Unversioned conversations must settle exactly as they do on production clients. */
function tallyBinaryTalk(params: { talk: ProposalFile; decisions: ReviewDecision[]; levels: Record<string, PersonLevel>; now: Date }): TalkTally {
  const { talk } = params;
  const proposer = key(talk.by);
  const aligners = (talk.aligners ?? []).filter((a) => key(a) !== proposer);
  const counts = (login: string) => countsForMinimum(params.levels[key(login)]);
  const stance = new Map<string, "theirs" | "current">([[proposer, "theirs"]]);
  const names = new Map<string, string>([[proposer, talk.by]]);
  let decided: TalkTally["decided"];
  let agreedAt: string[] = [];

  const side = (which: "theirs" | "current") => [...stance.entries()].filter(([, s]) => s === which).map(([login]) => names.get(login)!);
  let lastBy = talk.by;
  for (const d of answersTo(params.decisions, talk)) {
    lastBy = d.reviewer;
    if (d.status !== "approved" && d.status !== "rejected") continue;
    const who = key(d.reviewer);
    names.set(who, d.reviewer);
    // Whoever suggested it, standing with the verse as it is, takes it back: it stays as it is, whoever else said what.
    if (who === proposer && d.status === "rejected") {
      stance.set(who, "current");
      if (!decided) {
        decided = "current";
        agreedAt = side("current");
      }
      continue;
    }
    if (who === proposer) continue;
    // Moved by order: a stance given before the conversation was settled is the one that settled it.
    stance.delete(who);
    stance.set(who, d.status === "approved" ? "theirs" : "current");
    if (decided) continue;
    for (const which of ["theirs", "current"] as const) {
      if (side(which).filter(counts).length >= TALK_SIDE) {
        decided = which;
        agreedAt = [...side(which), ...side(which === "theirs" ? "current" : "theirs")];
        break;
      }
    }
  }
  const spoke = new Set([...stance.keys()].filter((login) => login !== proposer));
  const deadline = deadlineFrom(new Date(talk.createdAt), DECISION_DAYS);
  const end = Date.parse(deadline);
  return {
    withTheirs: side("theirs"),
    withCurrent: side("current"),
    ...(decided ? { decided } : {}),
    agreed: decided ? agreedAt : [],
    withdrawn: stance.get(proposer) === "current",
    aligners,
    lastBy,
    alignersSpoke: !aligners.length || aligners.some((a) => spoke.has(key(a))),
    late: Number.isFinite(end) && params.now.getTime() >= end,
    deadline,
  };
}

/**
 * Whether the conversation waits on this person now: never on whoever suggested it or on somebody who already took a
 * side. While whoever aligned the verse has not answered, it waits on them alone; then on anybody of the team (the
 * screen deals it only to those seated in the step). Past its time it waits on everybody not yet heard: whoever
 * coordinates is told first (by mention), and nobody absent, the aligner included, can hold it any longer.
 * `_opts.coordinates` is kept for callers; past its time it includes whoever coordinates like everybody else.
 */
export function waitsOn(tally: TalkTally, talk: Pick<ProposalFile, "by">, login: string, _opts: { coordinates?: (login: string) => boolean } = {}): boolean {
  const me = key(login);
  if (!me || tally.decided) return false;
  if (participants(tally).some((p) => key(p) === me)) return false;
  if (tally.options?.some(o => o.history?.some(v => [...v.supporters, ...v.holds].some(p => key(p) === me)))) return true;
  if (me === key(talk.by)) return false;
  if (tally.late) return true;
  if (!tally.alignersSpoke) return tally.aligners.some((a) => key(a) === me);
  return true;
}

/**
 * Whether «Siguiente» gives this person the conversation first: it waits on them, and they did not say the last thing.
 * Whoever wrote last, with words only, waits for an answer; they may still open it and decide.
 */
export function dealsTo(tally: TalkTally, talk: Pick<ProposalFile, "by">, login: string, opts: { coordinates?: (login: string) => boolean } = {}): boolean {
  return waitsOn(tally, talk, login, opts) && key(tally.lastBy) !== key(login);
}

/** Who the conversation waits on of these people (to name in a notice). */
export function waitingOf(tally: TalkTally, talk: Pick<ProposalFile, "by">, people: string[], opts: { coordinates?: (login: string) => boolean } = {}): string[] {
  return [...new Set(people.map((p) => p.trim()).filter(Boolean))].filter((p) => waitsOn(tally, talk, p, opts));
}

/** The result a settled conversation leaves: kept, applied, or (a doubt upheld) to be aligned again. */
export function talkOutcome(talk: Pick<ProposalFile, "kind">, decided: "theirs" | "current"): "aceptada" | "mantenida" | "realinear" {
  if (decided === "current") return "mantenida";
  return talk.kind === "proposal" ? "aceptada" : "realinear";
}

const plain = (word: string) => word.replace(/[^\p{L}\p{N}\p{M}]/gu, "").toLocaleLowerCase();

/** One word of the draft whose link changes: the original words it is with now, and with the suggestion. */
export type LinkChange = { word: string; was: string; now: string };

/**
 * What a suggested alignment changes, in words (boceto, screen 9: «Así está «a» con πίστιν / Bea sugiere «a» con
 * κατὰ»): each word of the draft whose words of the original differ, in the order of the draft.
 */
export function alignmentChanges(before: AlignmentGroup[], proposed: AlignmentGroup[], draft: { surface: string; occurrence?: number }[]): LinkChange[] {
  const linksOf = (groups: AlignmentGroup[]) => {
    const out = new Map<string, string>();
    for (const g of groups) {
      const sources = g.sources.map((s) => s.content).join(" ");
      for (const t of g.targets) out.set(`${plain(t.word)}#${t.occurrence}`, sources);
    }
    return out;
  };
  const was = linksOf(before);
  const now = linksOf(proposed);
  const seen = new Map<string, number>();
  const changes: LinkChange[] = [];
  // Words next to each other that changed the same way are said together: «de la vida» con ζωῆς, not three lines.
  let last: { at: number; change: LinkChange } | null = null;
  for (const [index, token] of draft.entries()) {
    const word = plain(token.surface);
    if (!word) continue;
    const occurrence = token.occurrence ?? (seen.get(word) ?? 0) + 1;
    seen.set(word, occurrence);
    const at = `${word}#${occurrence}`;
    const a = was.get(at) ?? "";
    const b = now.get(at) ?? "";
    if (a === b) continue;
    const shown = token.surface.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "") || token.surface;
    if (last && last.at === index - 1 && last.change.was === a && last.change.now === b) {
      last.change.word = `${last.change.word} ${shown}`;
      last.at = index;
      continue;
    }
    const change: LinkChange = { word: shown, was: a, now: b };
    changes.push(change);
    last = { at: index, change };
  }
  return changes;
}

/**
 * The answers a settled conversation leaves as «Sí» for the verse that stays: everybody who stood on that side, over
 * the fingerprint the verse has with it (`hash`). The screen adds them to the round (`counted`), so nobody is asked
 * to say again what they already said in the conversation.
 */
export function agreementsOf(result: Pick<ResultFile, "agreed" | "at" | "chapter" | "verse">, hash: string, item: string): ReviewDecision[] {
  return (result.agreed ?? []).map((login) => ({
    itemId: item,
    ref: { start: { chapter: result.chapter, verse: result.verse } },
    sessionId: "",
    stageId: "afinacion",
    status: "approved" as const,
    reviewer: login,
    timestamp: result.at,
    textHash: hash,
  }));
}

/**
 * A notice past its time taken and still not said after this long: the app that took it closed, or lost the network,
 * between taking it and saying it. Another app takes it over (#284). Saying it takes a few seconds.
 */
export const LATE_RETAKE_MS = 10 * 60_000;

/**
 * The file of a notice past its time (`talkLatePath`), which only one app can create. `telling`: written by an app that
 * says when it has told (`told`, #284). A file without it comes from an app from before, which never says so: it
 * counts as said, or every notice those apps gave would be given again.
 */
export type LateNoticeFile = { id: string; by: string; at: string; telling?: boolean; told?: string };

/**
 * The notice, as one app took it: `took` for the one that holds it, with the time it wrote in the file (what it
 * marks as said); otherwise how long until it may be looked at again.
 */
export type LateClaim = { took: true; at: string } | { took: false; waitMs?: number };

/** What a notice file already there leaves to this app: nothing (said, or being said), or the notice to take over. */
export function lateNoticeLeft(file: LateNoticeFile | null, now: Date): { take: true } | { take: false; waitMs?: number } {
  if (!file || file.telling !== true || file.told) return { take: false };
  const left = Date.parse(file.at) + LATE_RETAKE_MS - now.getTime();
  if (!Number.isFinite(left)) return { take: false };
  return left > 0 ? { take: false, waitMs: left } : { take: true };
}

/**
 * The notice to whoever coordinates, once a conversation is past its time. Each app sees only
 * the marks it already read, so two apps open at that moment would both send it. `marked`: this app already read a
 * mark. `claim`: takes the file only one app can create, or one whose notice was never said (`lateNoticeLeft`).
 * `say`: `false` when the comment did not go. `told`: writes in the file that it was said, so nobody takes it over.
 * `retryInMs`: when this app may look again (the notice may still be unsaid by then).
 */
export async function noticeLateOnce(ops: {
  marked: boolean;
  claim: () => Promise<LateClaim>;
  holds: (at: string) => Promise<boolean>;
  say: () => Promise<boolean>;
  told: (at: string) => Promise<void>;
  mark: () => Promise<void>;
}): Promise<{ said: boolean; retryInMs?: number }> {
  if (ops.marked) return { said: false };
  // Reading the marks again just before would narrow the window, not close it: only one app can create the file.
  const claim = await ops.claim();
  if (!claim.took) return claim.waitMs ? { said: false, retryInMs: claim.waitMs } : { said: false };
  // A suspended app may have lost its claim. Check immediately before sending, not only after the comment.
  // Door43 cannot transact a file read and a comment: a takeover after this check can still duplicate the notice.
  if (!(await ops.holds(claim.at))) return { said: false, retryInMs: LATE_RETAKE_MS };
  // Not said: the file stays unsaid, and is taken over once it is old enough, here or by another app.
  if (!(await ops.say())) return { said: false, retryInMs: LATE_RETAKE_MS };
  await ops.told(claim.at).catch(() => undefined);
  // The mark too, for screens that read it (and for apps from before the file): they stop without trying.
  await ops.mark().catch(() => undefined);
  return { said: true };
}

function participants(tally: TalkTally): string[] {
  return tally.options?.flatMap((option) => [...option.supporters, ...option.holds]) ?? [...tally.withTheirs, ...tally.withCurrent];
}

/** Who a closed conversation tells: those who took part, and, apart, those seated it now leaves the verse to review. */
export function toldOnClose(params: { talk: ProposalFile; tally: TalkTally; outcome: ResultFile["outcome"]; seated: string[]; decisions: ReviewDecision[] }): { took: string[]; review: string[] } {
  const { talk, tally } = params;
  const took = [...new Set([talk.by, ...(talk.aligners ?? []), ...participants(tally)])];
  // Realigned or ended stale: there is nothing new to review yet.
  if (params.outcome !== "aceptada" && params.outcome !== "mantenida") return { took, review: [] };
  const out = new Set([...took, ...tally.agreed].map(key));
  // Kept as it is: whoever already said «Sí» to that very version has nothing left to do. Applied, the verse changed,
  // and every «Sí» said before is for another version.
  const item = `al:${talk.chapter}:${talk.verse}`;
  if (params.outcome === "mantenida") {
    const newest = new Map<string, ReviewDecision>();
    for (const d of params.decisions) {
      if (d.itemId !== item) continue;
      const was = newest.get(key(d.reviewer));
      if (!was || Date.parse(d.timestamp) >= Date.parse(was.timestamp)) newest.set(key(d.reviewer), d);
    }
    for (const [login, d] of newest) if (d.status === "approved" && d.textHash === talk.baseHash) out.add(login);
  }
  const review = [...new Set(params.seated.map((p) => p.trim()).filter(Boolean))].filter((p) => !out.has(key(p)));
  return { took, review };
}
