import type { AlignmentGroup, AlignmentMap } from "@usfm-tools/types";
import { shownWords, wordSpans } from "./afinacionSelection";
import {
  alignmentGroupsForVerse,
  buildGatewayTokenOccurrences,
  gatewayQuoteFromTokenIndices,
  mapTargetToTokenIndex,
  tokenIndicesForHelpQuote,
  tokensSayingTheSame,
  tokenizeVersePlainText,
} from "./helpQuoteMatch";
import type { VerseTextMap } from "./usfmAst";

/** A source text of the chapter as it is read in «Estudiar»: its verses, and how its words are tied to the original. */
export type StudySource = { short: string; verses: VerseTextMap; alignments?: AlignmentMap };

/** Zero-based word positions shared by the reading column and the source above the draft. */
export type SourceLine = { verse: number; line: number; first: number; last: number };

/** Keep the flat verse's word indices even when a marked phrase crosses a line. */
export function readingBreaks(reading: string) {
  const starts = new Set<number>();
  if (!reading.includes("\n")) return starts;
  let index = 0;
  for (const line of reading.split("\n")) {
    if (index) starts.add(index);
    index += tokenizeVersePlainText(line).length;
  }
  return starts;
}

export function focusedSourceLine(text: string | undefined, verse: number, line: number): SourceLine | undefined {
  const lines = text?.split("\n");
  if (!lines || lines.length < 2 || !lines[line]?.trim()) return;
  const first = wordSpans(lines.slice(0, line).join("\n")).length;
  return { verse, line, first, last: first + wordSpans(lines[line]!).length - 1 };
}

/** A help as it is loaded: a note, a question or a key word, with the phrase of the original it is about. */
export type StudyHelp = { articlePath?: string; academyPath?: string; academy?: { title: string; body: string }; id: string; title: string; body: string; quote?: string; occurrence?: number; verse?: number };

/** A help of a verse and the words of the text in view it is about; `at` is empty when they could not be found. */
export type PlacedHelp<T extends StudyHelp = StudyHelp> = { help: T; at: number[] };

/**
 * A word of the verse as it is shown: without the braces of the simple text, and whether it is implied there.
 * `written` is the word as the text writes it, braces included. A review reads the source that way: the draft under
 * it copies the braces of the simple text (the TPS of Nehemiah does), the translator saw them under the verse being
 * written, and whoever reviews could not check them in a source that left them out (Abel, 3 December).
 */
export type StudyWord = { index: number; text: string; implied: boolean; written: string; breakAfter?: boolean };

/** One verse of the passage, ready to be read and touched: its words, and its helps placed on them. */
export type VerseStudy<T extends StudyHelp = StudyHelp> = {
  verse: number;
  text: string;
  words: StudyWord[];
  notes: PlacedHelp<T>[];
  keywords: PlacedHelp<T>[];
  questions: T[];
};

const byVerse = <T extends StudyHelp>(rows: T[], verse: number) => rows.filter((row) => row.verse === verse);

/** Where a help's quote of the original is in a text, through the text's alignment (or its own words). */
function place<T extends StudyHelp>(help: T, source: StudySource, text: string, book: string, chapter: number, verse: number): PlacedHelp<T> {
  const at = help.quote && text ? tokenIndicesForHelpQuote({ verseText: text, quote: help.quote, occurrence: help.occurrence ?? 1, alignments: source.alignments, book, chapter, verse }) : [];
  return { help, at };
}

/**
 * A verse of the passage in the text being read: its words, each note and key word on the words it is about, and its
 * questions. A note whose words are not found (the simple text aligns less closely) is still one of the verse's notes,
 * so it is read from the button at the end of the verse; it only cannot be reached by touching a word.
 */
export function studyVerse<T extends StudyHelp>(p: { source: StudySource; book: string; chapter: number; verse: number; notes: T[]; keywords: T[]; questions: T[] }): VerseStudy<T> {
  const text = p.source.verses[p.verse] ?? "";
  const spans = wordSpans(text);
  const breaks = readingBreaks(text);
  const shown = shownWords(spans);
  return {
    verse: p.verse,
    text,
    words: spans.map((span, index) => ({
      index, text: shown[index]!.text, implied: shown[index]!.implied, written: span.text,
      ...(breaks.has(index + 1) ? { breakAfter: true } : {}),
    })),
    notes: byVerse(p.notes, p.verse).map((note) => place(note, p.source, text, p.book, p.chapter, p.verse)),
    keywords: byVerse(p.keywords, p.verse)
      .map((word) => place(word, p.source, text, p.book, p.chapter, p.verse))
      .filter((row) => row.at.length),
    questions: byVerse(p.questions, p.verse),
  };
}

/** The notes about a word, in the verse's order. */
export function notesAtWord<T extends StudyHelp>(verse: VerseStudy<T>, index: number): PlacedHelp<T>[] {
  return verse.notes.filter((row) => row.at.includes(index));
}

/** The key word a word belongs to, if it is one. */
export function keywordAtWord<T extends StudyHelp>(verse: VerseStudy<T>, index: number): PlacedHelp<T> | null {
  return verse.keywords.find((row) => row.at.includes(index)) ?? null;
}

/** The little words English ties to a Hebrew word with it («in the month» for בְּחֹדֶשׁ): never a key word themselves. */
const LITTLE = new Set("a an the of in on at to into from by for with and or but i me my you your he him his she her it its we us our they them their was were is are be been am not no this that as so".split(" "));
const bare = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/**
 * The words of a key word that carry the mark. The source texts tie a Hebrew word to all the English words that say
 * it, so «in the month» would all be marked for «month»: the mark goes on the words that are the term of the article
 * (its title lists them: «fear, afraid, terror»), else on what is left without the little words.
 */
export function keywordMarked(verse: VerseStudy, row: PlacedHelp): number[] {
  const terms = row.help.title.split(/[,;/]/).flatMap((term) => term.trim().split(/\s+/)).map(bare).filter((term) => term.length > 2 && !LITTLE.has(term));
  const stem = (term: string) => term.slice(0, Math.max(3, term.length - 2));
  const named = row.at.filter((index) => {
    const word = bare(verse.words[index]?.text ?? "");
    // The same word, or one of its forms («afraid», «fears»); a short term only as itself, so «sin» is not «single».
    return word.length > 2 && terms.some((term) => word === term || word === `${term}s` || word === `${term}es` || (term.length > 4 && word.startsWith(stem(term))) || (word.length > 4 && term.startsWith(stem(word))));
  });
  if (named.length) return named;
  const plain = row.at.filter((index) => !LITTLE.has(bare(verse.words[index]?.text ?? "")));
  return plain.length ? plain : row.at;
}

/** The words of the verse that are key words: the only ones marked, so the text does not read as all underlined. */
export function keywordIndices(verse: VerseStudy): Set<number> {
  return new Set(verse.keywords.flatMap((row) => keywordMarked(verse, row)));
}

function groupsOf(source: StudySource, book: string, chapter: number, verse: number): AlignmentGroup[] {
  return alignmentGroupsForVerse(source.alignments, book, chapter, verse) ?? [];
}

/** The alignment group a word of the text belongs to: the word(s) of the original under it; none when not aligned. */
export function groupOfWordAt(p: { source: StudySource; book: string; chapter: number; verse: number; index: number }): AlignmentGroup | undefined {
  const text = p.source.verses[p.verse] ?? "";
  const meta = buildGatewayTokenOccurrences(tokenizeVersePlainText(text));
  return groupsOf(p.source, p.book, p.chapter, p.verse).find((row) => row.targets.some((target) => mapTargetToTokenIndex(meta, target) === p.index));
}

/** The words of the original a word of the text is tied to, as the original writes them; empty when not aligned. */
export function originalOfWord(p: { source: StudySource; book: string; chapter: number; verse: number; index: number }): string {
  const group = groupOfWordAt(p);
  return group ? group.sources.map((source) => source.content).join(" ") : "";
}

/**
 * What the other text says for some words of the one in view: the words of it tied to the same words of the original.
 * `null` when the other text is not aligned there, or says nothing for them (the simple text may leave a word out).
 */
export function otherSays(p: { from: StudySource; to: StudySource; book: string; chapter: number; verse: number; indices: number[] }): string | null {
  const fromText = p.from.verses[p.verse] ?? "";
  const toText = p.to.verses[p.verse] ?? "";
  if (!fromText || !toText || !p.indices.length) return null;
  const toTokens = tokenizeVersePlainText(toText);
  const found = tokensSayingTheSame({
    from: { tokens: tokenizeVersePlainText(fromText), groups: groupsOf(p.from, p.book, p.chapter, p.verse) },
    indices: p.indices,
    to: { tokens: toTokens, groups: groupsOf(p.to, p.book, p.chapter, p.verse) },
  });
  return found.length ? (gatewayQuoteFromTokenIndices(toTokens, found)?.replace(/[{}]/g, "") ?? null) : null;
}

/** The words a help is about, as the text in view says them; `null` when they were not found in it. */
export function phraseOf(verse: VerseStudy, at: number[]): string | null {
  return at.length ? (gatewayQuoteFromTokenIndices(tokenizeVersePlainText(verse.text), at)?.replace(/[{}]/g, "") ?? null) : null;
}

/** Follow the alignment in both directions until neither side grows. Never fill a gap with adjacent words. */
export function alignedPhrases(from: StudySource, to: StudySource, book: string, chapter: number, verse: number, index: number) {
  const sides = [from, to].map(source => ({
    tokens: tokenizeVersePlainText(source.verses[verse] ?? ""),
    groups: groupsOf(source, book, chapter, verse),
  }));
  if (!sides[0]!.tokens[index] || sides.some(s => !s.tokens.length || !s.groups.length)) return null;
  const indices = [new Set([index]), new Set<number>()];
  for (let side = 0; ; side = 1 - side) {
    const next = indices[1 - side]!;
    const before = next.size;
    for (const i of tokensSayingTheSame({ from: sides[side]!, indices: [...indices[side]!], to: sides[1 - side]! })) next.add(i);
    if (next.size === before) break;
  }
  if (!indices[1]!.size) return null;
  return sides.map(({ tokens }, side) => ({
    tokens, indices: [...indices[side]!].sort((a, b) => a - b), source: side ? to : from, selected: side ? -1 : index,
  }));
}

/** TW links have one id per occurrence, but the reader pages by article. */
export function articlesAtWord<T extends StudyHelp>(verse: VerseStudy<T>, index: number) {
  return readingArticles(verse).flatMap(rows => {
    const row = rows.find(item => keywordMarked(verse, item).includes(index));
    return row ? [row] : [];
  });
}

export function readingArticles<T extends StudyHelp>(verse: VerseStudy<T>) {
  const unique = new Map<string, PlacedHelp<T>[]>();
  for (const row of verse.keywords) {
    const id = row.help.articlePath || JSON.stringify([row.help.title, row.help.body || row.help.id]);
    const rows = unique.get(id) ?? [];
    rows.push(row);
    unique.set(id, rows);
  }
  return [...unique.values()];
}
