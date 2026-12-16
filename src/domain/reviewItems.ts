/**
 * What a reviewer reads: the passage of the subtarea, piece by piece (a verse of the text, a row of a help), as it
 * is in the draft and as it was before it. Pure: the review tool loads the two versions of the file and shows this.
 */
import { articleRows, introPieceRef, pieceRef, untranslated, vocabularyOf, writtenAlike, wordsIn } from "./articleBlocks";
import { noteFromTsv } from "./helpMarkup";
import { helpRowRef } from "./commentPlace";
import type { StepRuntime } from "./taskProgress";
import { listVerseSpans, verseLinesText, type RefRange } from "./usfmEdit";
import { helpsTsvFilename } from "./helpsTarget";
import { articleRefsToDraftItems, collectHelpsArticleRefs } from "./helpsDraft";
import type { SolverLaunchContext } from "./solverLaunch";
import type { InventoryDoc } from "./types";
import { bookUsfmName } from "../prep/discover";

export type ReviewItem = {
  key: string;
  /** `1:2`, or `1:2–3` for a verse bridge. */
  ref: string;
  chapter: number;
  verse: number;
  now: string;
  before: string;
  /** `new`: nothing was there before. `removed`: it is no longer in the draft. `empty`: not written yet. */
  state: "new" | "changed" | "same" | "removed" | "empty";
  /** A row of a help: what it says, apart from the columns that only place it in the text. */
  help?: HelpSaid;
};

/**
 * What a row of a help says to whoever reads it: its note, or its question and the answer. The other columns of the
 * row (the article it points to, the phrase of the original it is about, which time that phrase comes) place the row;
 * read as text they are an address, a line of Greek and a number.
 */
export type HelpSaid = {
  text: string;
  /** The answer of a question. */
  secondary?: string;
  /** What the row said before the draft. */
  before: string;
  beforeSecondary?: string;
  /** A note: what it quotes of the original, to find the phrase in the source texts. */
  quote?: string;
  occurrence?: number;
};

export type DiffPart = { text: string; kind: "same" | "added" | "removed" };

/** Beyond this many word pairs the comparison is not worth its cost: the two texts are shown whole. */
const DIFF_BUDGET = 400_000;

/** What changed between two texts, word by word. */
export function diffWords(before: string, now: string): DiffPart[] {
  // A word goes with the space after it, so that a run of new words is one mark and not one per word.
  const words = (text: string) => text.match(/\S+\s*|\s+/g) ?? [];
  const a = words(before);
  const b = words(now);
  const same = (i: number, j: number) => a[i]!.trimEnd() === b[j]!.trimEnd();
  if (!a.length || !b.length || a.length * b.length > DIFF_BUDGET) {
    return [...(before ? [{ text: before, kind: "removed" as const }] : []), ...(now ? [{ text: now, kind: "added" as const }] : [])];
  }
  // Longest common subsequence, from the end, so the walk forward keeps the earliest matches.
  const width = b.length + 1;
  const table = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = same(i, j) ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
    }
  }
  const parts: DiffPart[] = [];
  const push = (text: string, kind: DiffPart["kind"]) => {
    const last = parts[parts.length - 1];
    if (last && last.kind === kind) last.text += text;
    else parts.push({ text, kind });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (same(i, j)) {
      push(b[j]!, "same");
      i++;
      j++;
    } else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) push(a[i++]!, "removed");
    else push(b[j++]!, "added");
  }
  while (i < a.length) push(a[i++]!, "removed");
  while (j < b.length) push(b[j++]!, "added");
  return parts;
}

const stateOf = (before: string, now: string): ReviewItem["state"] => (!now && !before ? "empty" : !now ? "removed" : !before ? "new" : before === now ? "same" : "changed");

function verseItems(now: string, before: string, range: RefRange): ReviewItem[] {
  const inRange = (span: { chapter: number; verse: number; verseTo: number }) => span.chapter === range.chapter && span.verse <= range.to && span.verseTo >= range.from;
  const was = listVerseSpans(before).filter(inRange);
  const items = listVerseSpans(now)
    .filter(inRange)
    .map((span): ReviewItem => {
      // A bridge is compared with everything its verses said before.
      const old = was
        .filter((row) => row.verse <= span.verseTo && row.verseTo >= span.verse)
        .map((row) => row.text.trim())
        .filter(Boolean)
        .join(" ");
      const text = span.text.trim();
      return {
        key: `${span.chapter}:${span.verse}${span.segment ?? ""}`,
        ref: `${span.chapter}:${span.verse}${span.verseTo > span.verse ? `–${span.verseTo}` : ""}${span.segment ?? ""}`,
        chapter: span.chapter,
        verse: span.verse,
        now: text,
        before: old,
        state: stateOf(old, text),
      };
    });
  return items;
}

/** A bridge, a segment or an empty line has no safe positional pairing. */
export function canPairReviewLines(item: ReviewItem, lines: string[], sourceCount: number): boolean {
  return lines.length > 1 && lines.length === sourceCount && lines.every(line => !!line.trim())
    && item.ref === `${item.chapter}:${item.verse}` && item.state !== "removed" && item.state !== "empty";
}

export type Row = { id: string; chapter: number; verse: number; text: string; said: string; answer?: string; quote?: string; occurrence?: number };

/** The rows of a help file (TSV with a `Reference` column) that are about the passage. */
export function helpRows(tsv: string, range: RefRange): Row[] {
  const lines = tsv.split(/\r?\n/).filter((line) => line.trim());
  const head = (lines[0] ?? "").split("\t").map((cell) => cell.trim().toLowerCase());
  const refAt = head.indexOf("reference");
  if (refAt < 0) return [];
  const idAt = head.indexOf("id");
  // A file of notes says its note in `Note`; one of questions, its question in `Question` and the answer in `Response`.
  const noteAt = head.indexOf("note");
  const questionAt = head.indexOf("question");
  const responseAt = head.indexOf("response");
  const quoteAt = head.indexOf("quote");
  const occurrenceAt = head.indexOf("occurrence");
  const cell = (cells: string[], at: number) => (at >= 0 ? noteFromTsv(cells[at] ?? "").trim() : "");
  const rows: Row[] = [];
  lines.slice(1).forEach((line, index) => {
    const cells = line.split("\t");
    const ref = (cells[refAt] ?? "").trim().match(/^(\d+):(\d+)/);
    if (!ref) return;
    const chapter = Number(ref[1]);
    const verse = Number(ref[2]);
    if (chapter !== range.chapter || verse < range.from || verse > range.to) return;
    const text = cells
      .filter((_, at) => at !== refAt && at !== idAt)
      .map((cell) => cell.replace(/\\n/g, "\n").trim())
      .filter(Boolean)
      .join("\n");
    rows.push({
      id: (idAt >= 0 ? cells[idAt]?.trim() : "") || `${chapter}:${verse}#${index}`,
      chapter,
      verse,
      text,
      said: noteAt >= 0 ? cell(cells, noteAt) : questionAt >= 0 ? cell(cells, questionAt) : text,
      ...(noteAt < 0 && responseAt >= 0 ? { answer: cell(cells, responseAt) } : {}),
      ...(noteAt >= 0 && quoteAt >= 0 ? { quote: (cells[quoteAt] ?? "").trim(), occurrence: Math.max(1, parseInt(cells[occurrenceAt] ?? "1", 10) || 1) } : {}),
    });
  });
  return rows;
}

function rowItems(now: string, before: string, range: RefRange): ReviewItem[] {
  const was = helpRows(before, range);
  const rows = helpRows(now, range);
  const item = (row: Row, old: Row | undefined, gone = false): ReviewItem => {
    const text = gone ? "" : row.text;
    const before = gone ? row.text : (old?.text ?? "");
    return {
      key: row.id,
      ref: `${row.chapter}:${row.verse}`,
      chapter: row.chapter,
      verse: row.verse,
      now: text,
      before,
      state: stateOf(before, text),
      help: {
        text: gone ? "" : row.said,
        before: gone ? row.said : (old?.said ?? ""),
        ...(row.answer !== undefined ? { secondary: gone ? "" : row.answer, beforeSecondary: gone ? row.answer : (old?.answer ?? "") } : {}),
        ...(row.quote !== undefined ? { quote: row.quote, occurrence: row.occurrence } : {}),
      },
    };
  };
  const kept = rows.map((row) => item(row, was.find((old) => old.id === row.id)));
  const gone = was.filter((old) => !rows.some((row) => row.id === old.id)).map((old) => item(old, undefined, true));
  return [...kept, ...gone].sort((a, b) => a.verse - b.verse);
}

/** An introduction among the rows of a file of notes: that of the book, or of a chapter (`chapter`). */
export type IntroItem = { key: string; chapter?: number; now: string; before: string };

/** The rows of a file of notes that are introductions (`front:intro`, `3:intro`), their line breaks made real ones. */
function introRows(tsv: string): { id: string; chapter?: number; note: string }[] {
  const lines = tsv.split(/\r?\n/).filter((line) => line.trim());
  const head = (lines[0] ?? "").split("\t").map((cell) => cell.trim().toLowerCase());
  const refAt = head.indexOf("reference");
  const noteAt = head.indexOf("note");
  const idAt = head.indexOf("id");
  if (refAt < 0 || noteAt < 0) return [];
  return lines.slice(1).flatMap((line) => {
    const cells = line.split("\t");
    const intro = (cells[refAt] ?? "").trim().toLowerCase().match(/^(front|\d+):intro$/);
    if (!intro) return [];
    return [{ id: (idAt >= 0 ? cells[idAt]?.trim() : "") || `${intro[1]}:intro`, chapter: intro[1] === "front" ? undefined : Number(intro[1]), note: noteFromTsv(cells[noteAt] ?? "").trim() }];
  });
}

/**
 * The introductions a draft of notes is reviewed with. A row of the passage is a sentence or two; an introduction is
 * pages, and is not on a verse, so the rows of the passage never showed it: whoever translated it had it reviewed by
 * nobody. They are those of the book and of the passage's chapter that the draft changed, and those the plan gave to
 * this passage (`mine`) even if the draft left them alone, so that one nobody translated is seen too.
 */
export function introItems(now: string, before: string, chapter: number, mine: (id: string) => boolean = () => false): IntroItem[] {
  const was = new Map(introRows(before).map((row) => [row.id, row.note]));
  return introRows(now)
    .filter((row) => row.chapter === undefined || row.chapter === chapter)
    .filter((row) => mine(row.id) || (was.get(row.id) ?? "") !== row.note)
    .map((row) => ({ key: row.id, chapter: row.chapter, now: row.note, before: was.get(row.id) ?? "" }));
}

/**
 * The articles a review reads: the ones the draft changed; or, when it changed no file (the author handed in the
 * team's articles as they were), the articles of the task, as its editor lists them (#118). Without them the review
 * looked for the book's USFM and said there was no text. Only the body of an Academy article: its title and the line
 * under it are added by the review (`articleFilesOf`). A draft that changed some other file is not of articles.
 */
export function articlesToReview(
  changed: string[],
  ctx: Pick<SolverLaunchContext, "resource" | "portionIds" | "itemIds">,
  inventory: InventoryDoc | null,
): string[] {
  if (changed.length) return changed.some((name) => /\.(usfm|sfm|tsv)$/i.test(name)) ? [] : changed.filter((name) => /\.md$/i.test(name));
  if (ctx.resource !== "palabras" && ctx.resource !== "academia") return [];
  return articleRefsToDraftItems(ctx.resource, collectHelpsArticleRefs(ctx, inventory))
    .filter((item) => !item.part)
    .map((item) => item.filepath);
}

/**
 * The file a review of a passage reads: the one the draft changed, or, when it changed none (the author handed in
 * the team's text as it was), the file of the task's resource. Taken for the book's USFM, a draft of notes left as
 * it was came up as «no text of this passage» (#66).
 */
export function reviewedFilename(changed: string[], resource: string | undefined, book: string): string {
  const found = changed.find((name) => /\.(usfm|sfm|tsv)$/i.test(name));
  if (found) return found;
  return resource === "notas" || resource === "preguntas" ? helpsTsvFilename(resource, book) : bookUsfmName(book);
}

/**
 * The two texts a review of a passage compares: the draft, and the team's text as it was when the draft's branch was
 * cut (`start`, the pull's merge base). Compared with the team's text of today, what other passages handed in after
 * the branch was cut looked changed by this draft: NEH 1:10–11 showed the book's and chapter 1's introductions,
 * which 1:1–3 had translated meanwhile, as if this draft had put them back in English. `start: null` is a file that
 * was not there then: all of it is the draft's. Without a starting point (`undefined`: none, or it could not be
 * read), the team's text of today. Once the draft is in the team's text its own copy may be gone: what is reviewed
 * then is the team's text, unchanged.
 */
export function reviewedTexts(read: { head: string | null; base: string | null; start?: string | null }): { now: string; before: string } {
  if (read.head === null) return { now: read.base ?? "", before: read.base ?? "" };
  if (read.start === null) return { now: read.head, before: "" };
  return { now: read.head, before: read.start ?? read.base ?? "" };
}

/** The pieces of the passage to review, in a file of the text (`.usfm`) or of a help (`.tsv`). Other files: none. */
export function reviewItems(params: { filename: string; now: string; before: string; range: RefRange }): ReviewItem[] {
  const name = params.filename.toLowerCase();
  if (name.endsWith(".usfm") || name.endsWith(".sfm")) return verseItems(params.now, params.before, params.range);
  if (name.endsWith(".tsv")) return rowItems(params.now, params.before, params.range);
  return [];
}

/**
 * The articles of a draft (Academia, Palabras), one piece each: an article is not of one verse, so it is named by
 * its own title, or by its folder when it has none yet.
 */
export function articleItems(files: { filename: string; now: string; before: string }[]): ReviewItem[] {
  return files
    .filter((file) => file.filename.toLowerCase().endsWith(".md"))
    .map((file) => {
      const heading = (file.now || file.before).match(/^#{1,6}\s+(.+?)\s*#*$/m)?.[1]?.trim();
      const parts = file.filename.replace(/\.md$/i, "").split("/");
      // `translate/figs-metaphor/01` is the article `figs-metaphor`; `bible/kt/love` is `love`.
      const folder = /^\d+$|^(title|sub-title)$/i.test(parts[parts.length - 1] ?? "") ? (parts[parts.length - 2] ?? file.filename) : (parts[parts.length - 1] ?? file.filename);
      const part = /^(title|sub-title)$/i.test(parts[parts.length - 1] ?? "") ? ` (${parts[parts.length - 1]})` : "";
      return { key: file.filename, ref: `${heading || folder}${heading ? "" : part}`, chapter: 0, verse: 0, now: file.now.trim(), before: file.before.trim(), state: stateOf(file.before.trim(), file.now.trim()) };
    });
}

// How a comment says where it is about (`**JUD 1:2** — …`) is told in `commentPlace.ts`, which the notices read too.
/**
 * The parts of a row of a help still as the source has them: what it says (a note, a question) and, in a question,
 * its answer. Each is judged against its own part of the source. Judged together, a question that was translated
 * and an answer left in English read as half translated: the review said «8 de 8 traducidas» of a draft its own
 * editor had counted as «7 de 8», and offered only to approve it. `known`: words the team's own sentences show to
 * be of its language too (see `writtenAlike`).
 */
export function pendingParts(help: Pick<HelpSaid, "text" | "secondary">, source: { text: string; secondary?: string } | undefined, known: ReadonlySet<string>): { text: boolean; secondary: boolean } {
  const still = (said: string | undefined, from: string | undefined) => Boolean(said?.trim() && from?.trim() && untranslated(said, vocabularyOf(from)) && !writtenAlike(said, known));
  return { text: still(help.text, source?.text), secondary: still(help.secondary, source?.secondary) };
}

/** The words a translated row adds to what is known to be of the team's language: those of each part that is no longer as its source has it. */
export function wordsKnownFrom(help: Pick<HelpSaid, "text" | "secondary">, source: { text: string; secondary?: string } | undefined): string[] {
  const of = (said: string | undefined, from: string | undefined) => (said?.trim() && from?.trim() && !untranslated(said, vocabularyOf(from)) ? wordsIn(said) : []);
  return [...of(help.text, source?.text), ...of(help.secondary, source?.secondary)];
}

export { helpRowRef, parseRefComment, refComment } from "./commentPlace";

// ---------------------------------------------------------------- the second round

/** The commit the second round compares with, for whoever sat in the review when the draft went back; `null` for anyone else (they read a first round). */
export function secondRoundFor(runtime: StepRuntime, login: string): string | null {
  const who = login.trim().toLowerCase();
  const returned = runtime.returned;
  return returned && who && returned.seated.some((seated) => seated.trim().toLowerCase() === who) ? returned.sha : null;
}

/**
 * The draft's files as they were when it went back to its author, from what could be read of each. A file not read
 * then (an article's file added since, or one that failed) is taken as empty, so all its pieces are to be read again:
 * one such file used to send the whole passage back to a first round (#70). `null` when none could be read (no
 * internet): the screen reads as a first round.
 */
export function filesThen(filenames: string[], read: PromiseSettledResult<string>[]): { filename: string; text: string }[] | null {
  if (!read.some((row) => row.status === "fulfilled")) return null;
  return filenames.map((filename, index) => {
    const row = read[index];
    return { filename, text: row?.status === "fulfilled" ? row.value : "" };
  });
}

/**
 * The places (those the comments use) whose piece reads differently in `now` than in `then`, compared in the form
 * of the editor's box. A piece that is in one version and not in the other counts as changed. `source`: the English
 * of the file, which the paragraphs of an article or an introduction are counted against.
 */
export function changedSince(params: { filename: string; now: string; then: string; range: RefRange; source?: string }): string[] {
  const { filename, now, then, range, source } = params;
  const name = filename.toLowerCase();
  if (name.endsWith(".usfm") || name.endsWith(".sfm")) return changedVerses(now, then, range);
  if (name.endsWith(".tsv")) return [...changedIntros(now, then, range.chapter, source), ...changedRows(now, then, range)];
  if (name.endsWith(".md")) return changedParagraphs(now, then, source, (index) => pieceRef(filename, index));
  return [];
}

function changedVerses(now: string, then: string, range: RefRange): string[] {
  const inRange = (span: { chapter: number; verse: number; verseTo: number }) => span.chapter === range.chapter && span.verse <= range.to && span.verseTo >= range.from;
  type Span = ReturnType<typeof listVerseSpans>[number];
  const spans = (usfm: string) => listVerseSpans(usfm).filter(inRange);
  // Segments of a verse (`2a`, `2b`) are never each other's match.
  const overlap = (a: Span, b: Span) => a.verse <= b.verseTo && a.verseTo >= b.verse && (a.segment ?? "") === (b.segment ?? "");
  const text = (usfm: string, list: Span[]) => list.map((span) => verseLinesText(usfm, span)).filter(Boolean).join("\n");
  const ref = (span: Span) => `${span.chapter}:${span.verse}${span.verseTo > span.verse ? `–${span.verseTo}` : ""}${span.segment ?? ""}`;
  const was = spans(then);
  const is = spans(now);
  // The same verse and segment is compared with itself; only a bridge (or a verse that was bridged) falls back to what overlaps.
  const same = (a: Span, b: Span) => a.verse === b.verse && a.verseTo === b.verseTo && (a.segment ?? "") === (b.segment ?? "");
  const twins = (span: Span) => (was.some((old) => same(old, span)) ? was.filter((old) => same(old, span)) : was.filter((old) => overlap(old, span)));
  const out: { span: Span; at: number }[] = [];
  for (const span of is) if (text(now, [span]) !== text(then, twins(span))) out.push({ span, at: span.verse });
  // A verse that is no longer in the draft.
  for (const old of was) if (!is.some((span) => same(span, old) || overlap(span, old)) && text(then, [old])) out.push({ span: old, at: old.verse });
  // Reading order: removed verses at the place they had.
  return out.sort((a, b) => a.at - b.at || (a.span.segment ?? "").localeCompare(b.span.segment ?? "")).map(({ span }) => ref(span));
}

function changedRows(now: string, then: string, range: RefRange): string[] {
  const said = (row: Row) => `${row.said}\n${row.answer ?? ""}`;
  const was = new Map(helpRows(then, range).map((row) => [row.id, row]));
  const is = helpRows(now, range);
  const place = (row: Row) => helpRowRef(`${row.chapter}:${row.verse}`, row.id);
  const out = is.filter((row) => !was.has(row.id) || said(was.get(row.id)!) !== said(row)).map(place);
  const gone = [...was.values()].filter((old) => !is.some((row) => row.id === old.id));
  // Reading order: by verse, a deleted row at the verse it had.
  const verseOf = new Map([...is, ...gone].map((row) => [place(row), row.verse]));
  return [...out, ...gone.map(place)].sort((a, b) => verseOf.get(a)! - verseOf.get(b)!);
}

/** The paragraphs of the introductions (of the book and of the chapter) that read differently, by their place in the English. */
function changedIntros(now: string, then: string, chapter: number, source: string | undefined): string[] {
  if (!source) return [];
  const english = new Map(introItems(source, "", chapter, () => true).map((row) => [row.key, row]));
  const wasOf = new Map(introItems(then, "", chapter, () => true).map((row) => [row.key, row.now]));
  const isOf = new Map(introItems(now, "", chapter, () => true).map((row) => [row.key, row.now]));
  const out: string[] = [];
  for (const [key, from] of english) {
    out.push(...changedParagraphs(isOf.get(key) ?? "", wasOf.get(key) ?? "", from.now, (index) => introPieceRef(from.chapter, index)));
  }
  return out;
}

/** Row by row against the same English: the rows whose translation differs. Without rows to count by, the whole text is one piece. */
function changedParagraphs(now: string, then: string, source: string | undefined, ref: (index: number) => string): string[] {
  const after = source ? articleRows(source, now) : null;
  const before = source ? articleRows(source, then) : null;
  if (!after || !before) return now.trim() === then.trim() ? [] : [ref(0)];
  const out: string[] = [];
  for (let index = 0; index < Math.max(after.length, before.length); index++) {
    if ((after[index]?.draft ?? "").trim() !== (before[index]?.draft ?? "").trim()) out.push(ref(index));
  }
  return out;
}

/** Where a reviewer reading a second round ends: the last piece that changed, or, if none did, the last piece. */
export function lastPieceToSee(keys: string[], changed: string[] | null): string | undefined {
  return changed?.length ? changed[changed.length - 1] : keys[keys.length - 1];
}
