import type { AlignmentGroup, OriginalWord } from "@usfm-tools/types";
import { baseStrong, contentSources, entriesUnder, entryFromSources, isContentWord, newGlossaryId, type GlossaryEntry } from "./glossary";

/**
 * Adding to the glossary from the editor of the draft: a word of the English text is touched, and how it is
 * translated is touched in the person's own draft of that verse. What is saved is the entry the glossary always had
 * (see `glossary.ts`): it hangs from the word(s) of the original under the touched English, through the alignment of
 * the text it was touched in.
 */

/** What a touched English word can be in the glossary. */
export type GlossaryTarget =
  /** Not aligned in this verse: there is nothing of the original to hang an entry from. */
  | { kind: "unaligned" }
  /** Only a little word of the original under it («and», «the»): alone it would make a dirty entry. */
  | { kind: "little" }
  | { kind: "word"; english: string; sources: OriginalWord[]; strong: string; existing?: GlossaryEntry; other?: GlossaryEntry };

const plain = (word: string): string => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/** The little words of English: alone they are no entry, even over a word of the original that has one («and its gates»). */
const LITTLE = new Set("a an the of in on at to into from by for with and or but nor so as than that this these those it its he him his she her they them their we us our you your i me my is are was were be been am not no".split(" "));

/**
 * What some touched words of a verse are in the glossary. `picked`: each word as the verse says it, in the verse's
 * order, with its alignment group. Several words are an expression: there the little words count, as one more piece
 * of it («house of the graves»). `english`: the expression as the verse says it, with the words between those touched.
 */
export function glossaryTarget(entries: GlossaryEntry[], picked: { word: string; group?: AlignmentGroup }[], english?: string): GlossaryTarget {
  if (!picked.length || picked.some((row) => !row.group)) return { kind: "unaligned" };
  const groups = [...new Set(picked.map((row) => row.group!))];
  const expression = picked.length > 1;
  if (!expression && (LITTLE.has(plain(picked[0]!.word).toLowerCase()) || !groups.some((group) => group.sources.some(isContentWord)))) return { kind: "little" };
  // The words of the original that carry meaning; an expression of little words only («and the») keeps them all.
  const content = groups.flatMap((group) => group.sources.filter(isContentWord));
  const sources = (content.length ? content : groups.flatMap(contentSources)).filter((source, index, all) => all.findIndex((other) => baseStrong(other.strong) === baseStrong(source.strong)) === index);
  let strong = sources.map((source) => baseStrong(source.strong)).filter(Boolean).join(";");
  if (!strong) return { kind: "unaligned" };
  // An expression touched in another order (or in the other English text) is the same words of the original: an
  // entry filed with them in another order is the one there is.
  const set = (value: string) => value.split(";").filter(Boolean).sort().join(";");
  const filed = entries.some((entry) => entry.strong === strong) ? undefined : entries.find((entry) => set(entry.strong) === set(strong));
  if (filed) strong = filed.strong;
  const said = english?.trim() || picked.map((row) => plain(row.word)).filter(Boolean).join(" ");
  return { kind: "word", english: said, sources, strong, ...entriesUnder(entries, strong, said) };
}

/** A word of the draft, offered to touch: its text and where it is in the verse. */
export type DraftPiece = { text: string; start: number; end: number };

/** The words of a verse of the draft, as they are offered to touch (with the punctuation they carry). */
export function draftPieces(text: string): DraftPiece[] {
  return [...text.matchAll(/\S+/g)].map((match) => ({ text: match[0], start: match.index!, end: match.index! + match[0].length })).filter((piece) => plain(piece.text));
}

/** Which words of the draft are chosen. */
export type PieceRange = { from: number; to: number };

/**
 * A touch on a word of the draft, as «Marcar» of the tuning does: the first touch chooses a word; a touch on another
 * one makes it the last of the words chosen (the first and the last, for several); a touch after that starts again.
 * Touching the one word chosen lets it go.
 */
export function touchPiece(now: PieceRange | null, index: number): PieceRange | null {
  if (!now) return { from: index, to: index };
  if (now.from === now.to) return index === now.from ? null : { from: Math.min(now.from, index), to: Math.max(now.from, index) };
  return { from: index, to: index };
}

/** The translation chosen in the draft: the words from the first to the last, as written, without the punctuation at the ends. */
export function renderingFrom(text: string, pieces: DraftPiece[], range: PieceRange | null): string {
  if (!range) return "";
  const first = pieces[range.from];
  const last = pieces[range.to];
  if (!first || !last) return "";
  return plain(text.slice(first.start, last.end).replace(/\s+/g, " "));
}

/**
 * Other ways it is translated, as the field asks for them: separated by semicolons («sepulcros; tumbas»). A comma
 * belongs to the form («rescatar: liberación, física»).
 */
export function formsFrom(text: string): string[] {
  return text
    .split(";")
    .map((form) => form.trim())
    .filter(Boolean);
}

/**
 * The entry to save, and the one it changes. A new one is a proposal, as every entry made outside the glossary's
 * screen; a change to one keeps what it had, and `saveGlossaryEntry` sends it as a proposal when it was agreed.
 */
export function entryFromDraft(params: { entries: GlossaryEntry[]; target: Extract<GlossaryTarget, { kind: "word" }>; rendering: string; alternatives?: string[]; note: string; example: string }): { entry: GlossaryEntry; before?: GlossaryEntry } {
  const { target } = params;
  const before = target.existing;
  const base = before ?? entryFromSources({ id: newGlossaryId(params.entries.map((entry) => entry.id)), sources: target.sources, english: target.english, example: params.example });
  // The verse it was decided from is one more example of an entry there was.
  const examples = params.example && !base.examples.includes(params.example) ? [...base.examples, params.example] : base.examples;
  return {
    // `alternatives` left out: as they were (the field was not touched); given, even empty, they are what was written.
    entry: { ...base, rendering: params.rendering.trim(), alternatives: params.alternatives ?? base.alternatives, examples, note: params.note.trim() || base.note },
    before,
  };
}
