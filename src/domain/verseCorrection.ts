import { countsForMinimum, type PersonLevel } from "./levels";
import { DECISION_DAYS, deadlineFrom, type CorrectionVersion, type DecisionThresholds, type ProposalFile, type ResultFile } from "./alignmentDecision";
import { textFingerprint, type ReviewDecision } from "./reviewRound";
import { sameText, tokensFromText, wordDiff } from "./verseEditView";
import { alignmentHash } from "./alignmentHash";
import { stripAlignmentFromUsfm } from "@usfm-tools/editor-core";
import { usfmHasAlignment } from "./alignmentKeep";
import { chapterMarkup, listVerseSpans, textLines, verseLinesText } from "./usfmEdit";
import { chapterShape, type VerseShape } from "./verseShape";
import type { VerseMarkup } from "./verseMarkup";
import type { AlignmentGroup } from "@usfm-tools/types";

/**
 * «El borrador tiene un error»: a correction of the draft that lives in its verse (path A of the design approved on
 * 4 December 2026). It is a `ProposalFile` with `via: "verse"` and no subtarea; whoever enters the alignment tool
 * answers it there, «Estoy de acuerdo» or «No del todo…», and each answer is kept in that person's decisions file.
 * The draft does not change until it is accepted. This module is the pure part: who agrees, and when it closes.
 */

/** The answers to a correction are kept under this item of the verse. */
export function correctionItemId(chapter: number, verse: number): string {
  return `fx:${chapter}:${verse}`;
}

export function isVerseCorrection(p: Pick<ProposalFile, "via">): boolean {
  return p.via === "verse";
}

/** A text in its lines, each without extra spaces, and without empty lines: how two texts are compared line by line. */
export function normLines(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** A text in its lines as one run of words: how the alignment reads it. */
export function flatText(text: string): string {
  return textLines(text).join(" ");
}

/** What an answer of agreement is given to: the words of one wording, however they are broken in lines. */
export function correctionVersionHash(newText: string): string {
  // With its lines: an adjustment that only parts the lines another way is another wording to agree to.
  // The fingerprint folds every space, line breaks included, so each break is written as a mark it keeps.
  return textFingerprint(normLines(newText).split("\n").join(" ¶ "));
}

/** The wording answered now: the last adjustment, or the correction as it was saved. */
export function currentVersion(p: ProposalFile): CorrectionVersion & { oldText: string } {
  const last = p.versions?.[p.versions.length - 1];
  // An adjustment made over another text of the verse changes that one; the others change the text it was made on.
  const oldText = [...(p.versions ?? [])].reverse().find((v) => v.oldText !== undefined)?.oldText ?? p.oldText ?? "";
  if (last) return { ...last, oldText };
  return { by: p.by, at: p.createdAt, newText: p.newText ?? "", reasons: p.reasons, note: p.note, oldText };
}

/** The time the team has, counted from when it was saved: an adjustment does not start it again. */
export function correctionDeadline(p: Pick<ProposalFile, "createdAt">): string {
  return deadlineFrom(new Date(p.createdAt), DECISION_DAYS);
}

/** Corrections in the verse that nobody has closed. */
export function openCorrections(proposals: ProposalFile[], results: ResultFile[]): ProposalFile[] {
  const closed = new Set(results.map((r) => r.id));
  return proposals.filter((p) => isVerseCorrection(p) && !closed.has(p.id));
}

/** Each person's newest answer to this correction. */
export function correctionAnswers(decisions: ReviewDecision[], p: Pick<ProposalFile, "id" | "chapter" | "verse">): ReviewDecision[] {
  const item = correctionItemId(p.chapter, p.verse);
  const byPerson = new Map<string, ReviewDecision>();
  for (const d of decisions) {
    if (d.itemId !== item || d.proposalId !== p.id) continue;
    const key = d.reviewer.trim().toLowerCase();
    const prev = byPerson.get(key);
    if (!prev || Date.parse(d.timestamp) >= Date.parse(prev.timestamp)) byPerson.set(key, d);
  }
  return [...byPerson.values()];
}

export type CorrectionTally = {
  /** Who agrees with the wording answered now, in the order they did: its author first. */
  agree: string[];
  /** Who prefers the text as it was, with why. */
  against: { by: string; note: string }[];
  /**
   * Who has a doubt about the wording in view, with what it is (Abel, 8 December: «Tengo una duda» is an answer with
   * its text that the team reads, like «Prefiero el texto de antes»). Before its time it holds the close, as somebody
   * against does; at the end of it, it is one more who did not agree. Given to a wording: an adjustment asks again.
   */
  doubts: { by: string; note: string }[];
  /** Of those who agree, the ones that count for the minimum, and the independent ones among them. */
  counted: number;
  independent: number;
  state: "abierta" | "aceptada" | "plazo";
  /** How it was accepted: everybody who answered agreed, or its time was over. */
  how?: "consenso" | "plazo";
  /** Who agreed with an earlier wording and has not seen this one. */
  toSeeAgain: string[];
};

/**
 * The rule Abel gave on 4 December 2026: «la misma regla de por lo menos 3, si todos están de acuerdo se cierra, si
 * no con 3 en un tiempo límite se cierra». Who counts is the same as in a decision of the team (`tallyDecision`):
 * the levels of the team, its minimum, and its independent ones (neither the author of the wording nor whoever
 * aligned the verse). What changes is the end of its time: it is accepted with the minimum even if somebody prefers
 * the text as it was. Without the minimum it stays open, for whoever comes next; nobody decides it alone.
 */
export function tallyVerseCorrection(params: {
  correction: ProposalFile;
  /** Every answer of the book, or of the verse. */
  decisions: ReviewDecision[];
  /** Logins who aligned the verse: they count, but never as independent. */
  aligners: string[];
  levels: Record<string, PersonLevel>;
  thresholds: DecisionThresholds;
  now: Date;
}): CorrectionTally {
  const { correction } = params;
  const version = currentVersion(correction);
  const hash = correctionVersionHash(version.newText);
  const key = (login: string) => login.trim().toLowerCase();
  const author = key(version.by);
  const aligners = new Set(params.aligners.map(key));
  const answers = correctionAnswers(params.decisions, correction).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

  const agree = [version.by];
  const against: CorrectionTally["against"] = [];
  const doubts: CorrectionTally["doubts"] = [];
  const toSeeAgain: string[] = [];
  for (const a of answers) {
    if (key(a.reviewer) === author) continue;
    if (a.status === "rejected") against.push({ by: a.reviewer, note: a.note ?? "" });
    else if (a.status === "approved" && a.textHash === hash) agree.push(a.reviewer);
    else if (a.status === "revise" && a.textHash === hash) doubts.push({ by: a.reviewer, note: a.note ?? "" });
    else toSeeAgain.push(a.reviewer);
  }
  // Whoever made an earlier wording agreed with it: when somebody else adjusts it, they see it again.
  for (const v of [{ by: correction.by }, ...(correction.versions ?? [])]) {
    const who = key(v.by);
    if (who !== author && !agree.some((p) => key(p) === who) && !against.some((p) => key(p.by) === who) && !doubts.some((p) => key(p.by) === who) && !toSeeAgain.some((p) => key(p) === who)) toSeeAgain.push(v.by);
  }

  const counting = agree.filter((login) => countsForMinimum(params.levels[key(login)]));
  const counted = counting.length;
  // Whoever wrote any wording of it is not independent of the one in force: agreeing with an adjustment of one's own
  // correction is still agreeing with oneself (#261).
  const wrote = new Set([correction.by, ...(correction.versions ?? []).map((v) => v.by)].map(key));
  const independent = counting.filter((login) => !wrote.has(key(login)) && !aligners.has(key(login))).length;
  const { minAgree, minIndependent } = params.thresholds;
  const enough = counted >= minAgree && independent >= minIndependent;
  const deadline = Date.parse(correctionDeadline(correction));
  const late = Number.isFinite(deadline) && params.now.getTime() >= deadline;
  // A «no» or a doubt holds the close as an agreement counts it: by the level of whoever gave it (#261). Everyone's is
  // still read under the correction.
  const holds = [...against, ...doubts].some((a) => countsForMinimum(params.levels[key(a.by)]));
  const how = enough && !holds ? "consenso" : enough && late ? "plazo" : undefined;
  return { agree, against, doubts, counted, independent, state: how ? "aceptada" : late ? "plazo" : "abierta", ...(how ? { how } : {}), toSeeAgain };
}

/**
 * The correction open in a verse. Two saved at the same moment can both exist: every screen takes the same one, the
 * first saved, so the team answers one wording; the other waits until that one closes.
 */
export function firstOpenCorrection(open: ProposalFile[], chapter: number, verse: number): ProposalFile | undefined {
  return open
    .filter((p) => p.chapter === chapter && p.verse === verse)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id))[0];
}

/** Whether this person still has to answer the wording in view: not its author, and no answer to it yet. */
export function asksMe(p: ProposalFile, decisions: ReviewDecision[], me: string): boolean {
  const login = me.trim().toLowerCase();
  if (!login) return false;
  const version = currentVersion(p);
  if (version.by.trim().toLowerCase() === login) return false;
  const mine = correctionAnswers(decisions, p).find((d) => d.reviewer.trim().toLowerCase() === login);
  if (!mine) return true;
  if (mine.status === "rejected") return false;
  // A doubt, like an agreement, was given to a wording: once it is adjusted, it is asked again.
  return mine.textHash !== correctionVersionHash(version.newText);
}

/**
 * What a correction does, as a short sentence: «Añadió «de Dios»», «Quitó «y»», «Cambió «siervo» por «esclavo»».
 * The first change only, which is what most corrections are; the whole is in the diff.
 */
export function correctionSummary(oldText: string, newText: string): { kind: "added" | "removed" | "changed" | "lines"; from?: string; to?: string } {
  const pieces = wordDiff(flatText(oldText), flatText(newText)).map((p) => ({ ...p, text: bare(p.text) }));
  const firstDel = pieces.findIndex((p) => p.kind === "del");
  const firstIns = pieces.findIndex((p) => p.kind === "ins");
  if (firstDel < 0 && firstIns < 0) return { kind: "lines" };
  if (firstDel < 0) return { kind: "added", to: pieces[firstIns]!.text };
  if (firstIns < 0) return { kind: "removed", from: pieces[firstDel]!.text };
  // A deletion followed by an addition is one word changed for another.
  if (Math.abs(firstIns - firstDel) === 1) return { kind: "changed", from: pieces[firstDel]!.text, to: pieces[firstIns]!.text };
  return firstIns < firstDel ? { kind: "added", to: pieces[firstIns]!.text } : { kind: "removed", from: pieces[firstDel]!.text };
}

/** Words as they are said in a sentence about them: without the punctuation at their edges, unless that is all they are. */
function bare(text: string): string {
  return text.replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, "") || text;
}

/** How many words of the new text are not in the old one: what will be left to align. */
export function newWordCount(oldText: string, newText: string): number {
  return wordDiff(flatText(oldText), flatText(newText))
    .filter((p) => p.kind === "ins")
    .reduce((n, p) => n + p.text.trim().split(/\s+/).filter(Boolean).length, 0);
}

/** The indices of the words of the new text that are not in the old one: the bank marks them. */
export function newWordIndices(oldText: string, newText: string): Set<number> {
  const out = new Set<number>();
  let at = 0;
  for (const piece of wordDiff(flatText(oldText), flatText(newText))) {
    if (piece.kind === "del") continue;
    const count = piece.text.trim().split(/\s+/).filter(Boolean).length;
    if (piece.kind === "ins") for (let i = 0; i < count; i++) out.add(at + i);
    at += count;
  }
  return out;
}

/** How a verse of the draft stands, for the verse field: its text in lines, its shape and what it has besides words. */
export type VerseForm = {
  /** A line of text for each of its lines, as the phase 1 editor writes it. */
  lines: string;
  shape?: VerseShape;
  markup?: VerseMarkup;
};

/** The form of each verse of a chapter of the draft, read without its alignment marks. */
export function chapterForms(usfm: string, chapter: number): Record<number, VerseForm> {
  const plain = usfmHasAlignment(usfm) ? stripAlignmentFromUsfm(usfm) : usfm;
  const shapes = chapterShape(plain, chapter);
  const markup = chapterMarkup(plain, chapter);
  const out: Record<number, VerseForm> = {};
  for (const span of listVerseSpans(plain)) {
    if (span.chapter !== chapter || span.segment) continue;
    out[span.verse] = { lines: verseLinesText(plain, span), ...(shapes[span.verse] ? { shape: shapes[span.verse] } : {}), ...(markup[span.verse] ? { markup: markup[span.verse] } : {}) };
  }
  return out;
}

/** The text of one verse of the draft in its lines (a verse written as one with others, by any of its numbers). */
export function draftVerseLines(usfm: string, chapter: number, verse: number): string {
  const plain = usfmHasAlignment(usfm) ? stripAlignmentFromUsfm(usfm) : usfm;
  const span = listVerseSpans(plain).find((s) => s.chapter === chapter && !s.segment && s.verse <= verse && s.verseTo >= verse);
  return span ? verseLinesText(plain, span) : "";
}

/**
 * Where a correction stands against the draft as it is now: `vigente` while the verse still says what the correction
 * changes, `aplicada` when it already says what it proposes (whoever closed it was cut off before writing that it
 * closed), `cambio` when the verse changed some other way meanwhile, so it is not applied by itself.
 */
export function correctionStanding(p: ProposalFile, draftLines: string): "vigente" | "aplicada" | "cambio" {
  const version = currentVersion(p);
  // A correction may only move a line: the verse is compared in its lines first, and by its words only when the
  // correction changes words (a draft written again with other spacing still says the same).
  const now = normLines(draftLines);
  if (now === normLines(version.newText)) return "aplicada";
  if (now === normLines(version.oldText)) return "vigente";
  if (sameText(flatText(version.newText), flatText(version.oldText))) return "cambio";
  if (sameText(flatText(now), flatText(version.newText))) return "aplicada";
  if (sameText(flatText(now), flatText(version.oldText))) return "vigente";
  return "cambio";
}

/**
 * The links of `base`, with those of `more` that touch none of its words, of the original or of the draft: what was
 * aligned on a correction that is withdrawn is kept where it does not undo what the draft had.
 */
export function linksAdded(base: AlignmentGroup[], more: AlignmentGroup[]): AlignmentGroup[] {
  const sources = new Set(base.flatMap((g) => g.sources.map((s) => `${s.content}#${s.occurrence}`)));
  const targets = new Set(base.flatMap((g) => g.targets.map((t) => `${t.word}#${t.occurrence}`)));
  const free = more.filter((g) => g.sources.every((s) => !sources.has(`${s.content}#${s.occurrence}`)) && g.targets.every((t) => !targets.has(`${t.word}#${t.occurrence}`)));
  return [...base, ...free];
}

/**
 * Answers given over an open correction (finished, agreed with its alignment) were given on its text and links. Once
 * the team accepts it, the draft is written from exactly those, but reads back with another hash: the answers are
 * carried to the version written, so nobody has to give them again.
 */
export function carriedOver(decisions: ReviewDecision[], files: { proposals: ProposalFile[]; results: ResultFile[] }): ReviewDecision[] {
  const moved = new Map<string, string>();
  for (const r of files.results) {
    if (r.outcome !== "aceptada" || !r.newHash) continue;
    const p = files.proposals.find((x) => x.id === r.id);
    if (!p || !isVerseCorrection(p)) continue;
    const words = tokensFromText(flatText(currentVersion(p).newText), `${p.book} ${p.chapter}:${p.verse}`).map((w) => w.surface);
    moved.set(`${p.chapter}:${p.verse}:${alignmentHash(words, p.proposed ?? [])}`, r.newHash);
  }
  if (!moved.size) return decisions;
  return decisions.map((d) => {
    const at = d.ref?.start;
    const to = at && d.textHash ? moved.get(`${at.chapter}:${at.verse}:${d.textHash}`) : undefined;
    return to ? { ...d, textHash: to } : d;
  });
}
