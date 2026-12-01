/**
 * Store-free TN/TWL quote matching, ported from
 * `@usfm-tools/editor-adapters` `helps/quote-matcher.ts` +
 * `helps/alignment-annotate.ts` (those modules pull editor-core / DocumentStore).
 */
import type { AlignmentGroup, AlignmentMap } from "@usfm-tools/types";
import type { OriginalToken } from "./quoteFromSelection";

export function normalizeHelpsText(s: string): string {
  return cleanHelpsText(s.normalize("NFD").replace(/[\u0591-\u05AF\u05BD]/g, ""));
}

/**
 * A word as `normalizeHelpsText` leaves it, but with its accents: the form an alignment counts occurrences over.
 * \u00AB\u05DC\u05B0\u2060\u05E4\u05B8\u05E0\u05B8\u0591\u05D9\u2060\u05D5\u00BB and \u00AB\u05DC\u05B0\u2060\u05E4\u05B8\u05E0\u05B8\u05BD\u05D9\u2060\u05D5\u00BB of Nehemiah 2:1 are each the first of theirs.
 */
function exactHelpsText(s: string): string {
  return cleanHelpsText(s.normalize("NFD"));
}

function cleanHelpsText(s: string): string {
  return s
    .replace(/\u05BE/g, " ")
    .replace(/\u200B|\u200C|\u200D|\u2060|\uFEFF/g, "")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}\p{M}]+|[^\p{L}\p{N}\p{M}]+$/gu, "")
    .trim();
}

export function tokenizeVersePlainText(plain: string): string[] {
  const t = plain.trim();
  return t ? t.split(/\s+/).filter(Boolean) : [];
}

type TokenCharSpan = { tokenIndex: number; startInJoined: number; endInJoined: number };

function tokenJoinedSpans(tokens: string[]): { joined: string; spans: TokenCharSpan[] } {
  const normTokens = tokens.map((t) => normalizeHelpsText(t));
  const spans: TokenCharSpan[] = [];
  let offset = 0;
  for (let i = 0; i < normTokens.length; i++) {
    const raw = normTokens[i]!;
    const start = offset;
    const end = offset + raw.length;
    spans.push({ tokenIndex: i, startInJoined: start, endInJoined: end });
    offset = end;
    if (i < normTokens.length - 1) offset += 1;
  }
  return { joined: normTokens.join(" "), spans };
}

function findNthSubstringIndex(
  haystack: string,
  needle: string,
  occurrence: number,
  fromIndex = 0,
): { start: number; end: number } | null {
  const n = needle.length;
  if (!needle || occurrence < 1) return null;
  let pos = fromIndex;
  let seen = 0;
  while (pos <= haystack.length - n) {
    const idx = haystack.indexOf(needle, pos);
    if (idx < 0) return null;
    seen += 1;
    if (seen === occurrence) return { start: idx, end: idx + n };
    pos = idx + 1;
  }
  return null;
}

function tokenIndicesOverlappingRange(spans: TokenCharSpan[], start: number, end: number): number[] {
  const out: number[] = [];
  for (const s of spans) {
    if (s.endInJoined > start && s.startInJoined < end) out.push(s.tokenIndex);
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

/** Match a TN Quote / TWL OrigWords (+ occurrence, `&` segments) to verse tokens. */
export function matchHelpQuoteToTokenIndices(
  tokens: string[],
  origWordsOrQuote: string,
  occurrence: number,
): number[] {
  const quote = (origWordsOrQuote ?? "").trim();
  if (!quote || tokens.length === 0) return [];
  const { joined, spans } = tokenJoinedSpans(tokens);
  if (!joined) return [];
  // Each word of the quote is cleaned on its own, as those of the verse are. Cleaned whole, a quote with a comma
  // inside («δοῦλος, ἀδελφὸς δὲ Ἰακώβου») kept the comma and was found nowhere: four of the thirty challenges of a
  // passage asked which words translate «lo resaltado» with nothing marked.
  const parts = quote
    .split("&")
    .map((p) =>
      p
        .split(/\s+/)
        .map((word) => normalizeHelpsText(word))
        .filter(Boolean)
        .join(" "),
    )
    .filter(Boolean);
  if (parts.length === 0) return [];
  let searchFrom = 0;
  const allTokenIdx = new Set<number>();
  for (let pi = 0; pi < parts.length; pi++) {
    const part = parts[pi]!;
    const occ = pi === 0 ? Math.max(1, occurrence || 1) : 1;
    const hit = findNthSubstringIndex(joined, part, occ, searchFrom);
    if (!hit) return [];
    for (const ti of tokenIndicesOverlappingRange(spans, hit.start, hit.end)) allTokenIdx.add(ti);
    searchFrom = hit.end;
  }
  return [...allTokenIdx].sort((a, b) => a - b);
}

type FlatSource = { gIdx: number; contentNorm: string; contentExact: string; occurrence: number };

function flattenSources(groups: AlignmentGroup[]): FlatSource[] {
  const out: FlatSource[] = [];
  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    for (const w of groups[gIdx]!.sources) {
      out.push({ gIdx, contentNorm: normalizeHelpsText(w.content), contentExact: exactHelpsText(w.content), occurrence: w.occurrence });
    }
  }
  return out;
}

function verseHasAlignmentTargets(groups: AlignmentGroup[] | undefined): boolean {
  return Boolean(groups?.some((g) => g.targets.length > 0));
}

/** Each word of a verse as an alignment names it: bare of the marks around it, and which time that word is. */
export function buildGatewayTokenOccurrences(tokens: string[]): Array<{ norm: string; occurrence: number }> {
  const counts = new Map<string, number>();
  return tokens.map((t) => {
    const norm = normalizeHelpsText(t);
    const c = (counts.get(norm) ?? 0) + 1;
    counts.set(norm, c);
    return { norm, occurrence: c };
  });
}

function matchPhraseSubsequenceFrom(
  flat: string[],
  partWords: string[],
  startFlatIdx: number,
): number[] | null {
  if (partWords.length === 0) return [];
  let fp = Math.max(0, startFlatIdx);
  const matchedIdx: number[] = [];
  for (let pw = 0; pw < partWords.length; pw++) {
    const want = partWords[pw]!;
    while (fp < flat.length && flat[fp] !== want) fp += 1;
    if (fp >= flat.length) return null;
    matchedIdx.push(fp);
    fp += 1;
  }
  return matchedIdx;
}

/**
 * Every place the words are found in order, each once. A search from a position looks ahead for the first word, so
 * every position before a match finds that same match: counted each time, the second occurrence of a quote was the
 * first one again, and a help about the second «de Dios» of a verse was marked on the first.
 */
function enumerateSubsequenceMatches(flat: string[], partWords: string[], minFlatIdx: number): number[][] {
  const hits: number[][] = [];
  const seen = new Set<string>();
  const lo = Math.max(0, minFlatIdx);
  for (let s = lo; s < flat.length; s++) {
    const m = matchPhraseSubsequenceFrom(flat, partWords, s);
    if (!m || seen.has(m.join(","))) continue;
    seen.add(m.join(","));
    hits.push(m);
  }
  return hits;
}

function matchPhraseMultisetFromStart(
  flat: string[],
  partWords: string[],
  startFlatIdx: number,
): number[] | null {
  if (partWords.length === 0) return [];
  const need = new Map<string, number>();
  for (const w of partWords) need.set(w, (need.get(w) ?? 0) + 1);
  const first = flat[startFlatIdx]!;
  if ((need.get(first) ?? 0) === 0) return null;
  need.set(first, need.get(first)! - 1);
  const matchedIdx: number[] = [startFlatIdx];
  let remaining = partWords.length - 1;
  for (let i = startFlatIdx + 1; i < flat.length && remaining > 0; i++) {
    const w = flat[i]!;
    const left = need.get(w) ?? 0;
    if (left > 0) {
      need.set(w, left - 1);
      matchedIdx.push(i);
      remaining -= 1;
    }
  }
  return remaining > 0 ? null : matchedIdx;
}

function enumerateMultisetMatches(flat: string[], partWords: string[], minFlatIdx: number): number[][] {
  const hits: number[][] = [];
  const lo = Math.max(0, minFlatIdx);
  for (let s = lo; s < flat.length; s++) {
    const m = matchPhraseMultisetFromStart(flat, partWords, s);
    if (m) hits.push(m);
  }
  return hits;
}

export function mapTargetToTokenIndex(
  meta: Array<{ norm: string; occurrence: number }>,
  target: { word: string; occurrence: number },
): number {
  const norm = normalizeHelpsText(target.word);
  for (let i = 0; i < meta.length; i++) {
    if (meta[i]!.norm === norm && meta[i]!.occurrence === target.occurrence) return i;
  }
  return -1;
}

/** Hebrew/Greek catalog quote → gateway tokens via ULT/UST `zaln-s` groups. */
export function matchHelpEntryToTokenIndicesByAlignment(
  tokens: string[],
  quote: string,
  occurrence: number,
  groups: AlignmentGroup[],
): number[] {
  const raw = (quote ?? "").trim();
  if (!raw || tokens.length === 0 || !verseHasAlignmentTargets(groups)) return [];
  // Each word of a part of the quote with its accents, and bare: «לְ⁠פָנָ֑י⁠ו» and «לְ⁠פָנָֽי⁠ו» are one bare word.
  const rawParts = raw
    .split("&")
    .map((p) =>
      exactHelpsText(p)
        .split(/\s+/)
        .map((word) => ({ exact: exactHelpsText(word), bare: normalizeHelpsText(word) }))
        .filter((word) => word.bare),
    )
    .filter((part) => part.length);
  if (rawParts.length === 0) return [];
  const flat = flattenSources(groups);
  const bareWords = flat.map((source) => source.contentNorm);
  const exactWords = flat.map((source) => source.contentExact);
  const aligned = new Set(bareWords);
  const alignedExact = new Set(exactWords);
  const meta = buildGatewayTokenOccurrences(tokens);
  const multiSegment = rawParts.length > 1;
  let minFlat = 0;
  const tokenIdx = new Set<number>();
  for (let pi = 0; pi < rawParts.length; pi++) {
    // A word of the quote the text has no word for (an article it does not say, a pronoun inside its verb) marks
    // nothing, and does not hide what the rest of the quote points at. All of them were asked for: in Jude 1:3 the
    // literal text has nothing tied to «τῆς», and the two notes and the key term about «τῆς … σωτηρίας» had no
    // place in it at all, so «salvación» read as a word with no help.
    const quoted = rawParts[pi]!.filter((word) => aligned.has(word.bare));
    if (quoted.length === 0) continue;
    const occ = pi === 0 ? Math.max(1, occurrence || 1) : 1;
    const from = multiSegment ? 0 : minFlat;
    const find = (flatWords: string[], partWords: string[]) => {
      const ordered = enumerateSubsequenceMatches(flatWords, partWords, from);
      return ordered.length > 0 ? ordered : enumerateMultisetMatches(flatWords, partWords, from);
    };
    // The quote's occurrence is counted over the exact form, as the alignment's is: the n-th time the verse says
    // those words with those accents. A quote with any word not written as the verse writes it is looked for bare,
    // its occurrence counted bare; one written as the verse writes it that asks for a time the verse does not say it
    // marks nothing, rather than the other word.
    const hits = quoted.every((word) => alignedExact.has(word.exact)) ? find(exactWords, quoted.map((word) => word.exact)) : find(bareWords, quoted.map((word) => word.bare));
    if (hits.length < occ) return [];
    const matchedFlatIdxs = hits[occ - 1]!;
    if (!multiSegment) minFlat = Math.max(...matchedFlatIdxs) + 1;
    // The words found are told apart by their exact form and its occurrence, which is how the alignment names a word
    // of the original. By the bare form, both «לְ⁠פָנָ֑י⁠ו» and «לְ⁠פָנָֽי⁠ו» of Nehemiah 2:1 were «the first», and a
    // note about one marked the words of both. A word aligned in two places (the «וְ⁠לֹא» of «and … not») keeps both.
    const primaryKeys = new Set<string>();
    for (const k of matchedFlatIdxs) {
      const f = flat[k]!;
      primaryKeys.add(`${f.contentExact}\x00${f.occurrence}`);
    }
    const touchedGroups = new Set<number>();
    for (const f of flat) {
      if (primaryKeys.has(`${f.contentExact}\x00${f.occurrence}`)) touchedGroups.add(f.gIdx);
    }
    for (const gIdx of touchedGroups) {
      for (const t of groups[gIdx]!.targets) {
        const ti = mapTargetToTokenIndex(meta, t);
        if (ti >= 0) tokenIdx.add(ti);
      }
    }
  }
  return [...tokenIdx].sort((a, b) => a - b);
}

/**
 * Where a quote is in a verse of the original: each stretch of it whole words in a row, the first one the n-th time
 * the verse says it and the others after it. `null` when the verse does not say it.
 */
export function quoteInOriginal(original: OriginalToken[], quote: string, occurrence: number): number[] | null {
  const words = original.map((token) => normalizeHelpsText(token.content));
  // Made plain before it is cut into words: a maqaf joins two words of the original («לֵב־הַמֶּלֶךְ» is two), and it
  // becomes a space only then. Cut first, «לֵב־הַמֶּלֶךְ» was one word the verse never says, every Hebrew quote with a
  // maqaf was «not in the verse», and its words were guessed from the alignment (16 October).
  const parts = quote
    .split("&")
    .map((part) => normalizeHelpsText(part).split(/\s+/).map((word) => normalizeHelpsText(word)).filter(Boolean))
    .filter((part) => part.length);
  if (!parts.length) return null;
  const found: number[] = [];
  let from = 0;
  for (let pi = 0; pi < parts.length; pi++) {
    const part = parts[pi]!;
    let left = pi === 0 ? Math.max(1, occurrence || 1) : 1;
    let at = -1;
    for (let i = from; i + part.length <= words.length; i++) {
      if (part.every((word, k) => words[i + k] === word) && --left === 0) {
        at = i;
        break;
      }
    }
    if (at < 0) return null;
    part.forEach((_, k) => found.push(at + k));
    from = at + part.length;
  }
  return found;
}

/**
 * The words of a text a quote points at, found through the verse of the original itself: where the quote is in it
 * (which words, and which time the verse says each), and then the words of the text tied to exactly those. None
 * when the text has nothing tied to them; `null` when the quote is not in the verse, to look for it the other way.
 *
 * Without the original, the words the alignment names stand in for it, in the order of the text (see
 * `matchHelpEntryToTokenIndicesByAlignment`): a text that says things in another order than the original has the
 * quote looked for as loose words, and of a word the verse says twice the first one found is taken. In Jude 1:4
 * «Κύριον ἡμῶν» marked the «nuestro» of «nuestro Dios», eight words before «Señor».
 */
export function matchHelpQuoteThroughOriginal(tokens: string[], quote: string, occurrence: number, groups: AlignmentGroup[], original: OriginalToken[]): number[] | null {
  const at = quoteInOriginal(original, quote, occurrence);
  if (!at) return null;
  const key = (word: { content: string; occurrence: number }) => `${normalizeHelpsText(word.content)}\x00${word.occurrence}`;
  // The occurrence of a word in the alignment is counted over its exact form, accents and all: «הַ⁠מֶּ֖לֶךְ» and
  // «הַ⁠מֶּ֥לֶךְ» of Esther 1:10 are each the first of theirs. Without the accents both were «the first», and a quote
  // about the one marked the words of the other too (16 October). The exact form is matched first, and the bare
  // one only when nothing matches so.
  const exact = (word: { content: string; occurrence: number }) => `${word.content.normalize("NFC")}\x00${word.occurrence}`;
  const saidExact = new Set(at.map((index) => exact(original[index]!)));
  const said = new Set(at.map((index) => key(original[index]!)));
  const byExact = groups.some((group) => group.sources.some((source) => saidExact.has(exact(source))));
  const isSaid = (source: { content: string; occurrence: number }) => (byExact ? saidExact.has(exact(source)) : said.has(key(source)));
  const meta = buildGatewayTokenOccurrences(tokens);
  const out = new Set<number>();
  for (const group of groups) {
    if (!group.sources.some(isSaid)) continue;
    for (const target of group.targets) {
      const index = mapTargetToTokenIndex(meta, target);
      if (index >= 0) out.add(index);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** A text of a verse as it is aligned: its words, and the groups that tie them to the words of the original. */
export type AlignedVerse = { tokens: string[]; groups?: AlignmentGroup[] };

/**
 * The words of a text that say what some words of another say (or of the same one: the rest of what goes with
 * them). Both texts are aligned to the original, so they are the words tied to the same original words. Where they
 * are in `to`, in order; none when either text is not aligned in the verse.
 */
export function tokensSayingTheSame(opts: { from: AlignedVerse; indices: number[]; to: AlignedVerse }): number[] {
  const wanted = new Set(opts.indices);
  if (!wanted.size || !opts.from.groups?.length || !opts.to.groups?.length) return [];
  // A word of the original is named by its exact form and which time the verse says that form: «לְ⁠פָנָ֑י⁠ו» and
  // «לְ⁠פָנָֽי⁠ו» of Nehemiah 2:1 are each the first of theirs, and bare they were one word, so the second «face»
  // brought what the other text says for both. A word the other text has aligned without its accents is taken bare
  // (its occurrence then may not be the one meant: without the original, two forms cannot be told apart).
  const exact = (source: { content: string; occurrence: number }) => `${exactHelpsText(source.content)}\x00${source.occurrence}`;
  const bare = (source: { content: string; occurrence: number }) => `${normalizeHelpsText(source.content)}\x00${source.occurrence}`;
  const unaccented = (source: { content: string }) => exactHelpsText(source.content) === normalizeHelpsText(source.content);
  const fromMeta = buildGatewayTokenOccurrences(opts.from.tokens);
  const saidExact = new Set<string>();
  for (const group of opts.from.groups) {
    if (group.targets.some((target) => wanted.has(mapTargetToTokenIndex(fromMeta, target)))) group.sources.forEach((source) => saidExact.add(exact(source)));
  }
  if (!saidExact.size) return [];
  // Bare only for a word the other text does not have with its accents: one it has is found exactly, and does not
  // also take an unaccented word of the verse with the same letters.
  const inTo = new Set(opts.to.groups.flatMap((group) => group.sources.map(exact)));
  const saidBare = new Set<string>();
  for (const group of opts.from.groups) {
    for (const source of group.sources) if (saidExact.has(exact(source)) && !inTo.has(exact(source))) saidBare.add(bare(source));
  }
  const isSaid = (source: { content: string; occurrence: number }) => saidExact.has(exact(source)) || (unaccented(source) && saidBare.has(bare(source)));
  const toMeta = buildGatewayTokenOccurrences(opts.to.tokens);
  const out = new Set<number>();
  for (const group of opts.to.groups) {
    if (!group.sources.some(isSaid)) continue;
    for (const target of group.targets) {
      const index = mapTargetToTokenIndex(toMeta, target);
      if (index >= 0) out.add(index);
    }
  }
  return [...out].sort((a, b) => a - b);
}

export function alignmentGroupsForVerse(
  map: AlignmentMap | undefined,
  book: string,
  chapter: number,
  verse: number,
): AlignmentGroup[] | undefined {
  if (!map) return undefined;
  const sid = `${book.trim().toUpperCase()} ${chapter}:${verse}`;
  if (map[sid]?.length) return map[sid];
  const suffix = ` ${chapter}:${verse}`;
  for (const [key, groups] of Object.entries(map)) {
    if (key.toUpperCase().endsWith(suffix) && groups.length) return groups;
  }
  return undefined;
}

export function tokenIndicesForHelpQuote(opts: {
  verseText: string;
  quote: string;
  occurrence: number;
  alignments?: AlignmentMap;
  book?: string;
  chapter?: number;
  verse?: number;
  /** The verse in the original, when it is at hand: the quote is found in it, and not guessed from the alignment. */
  original?: OriginalToken[];
}): number[] {
  const quote = opts.quote.trim();
  if (!quote) return [];
  const tokens = tokenizeVersePlainText(opts.verseText);
  if (!tokens.length) return [];
  const direct = matchHelpQuoteToTokenIndices(tokens, quote, opts.occurrence);
  if (direct.length) return direct;
  if (opts.book && opts.chapter && opts.verse) {
    const groups = alignmentGroupsForVerse(opts.alignments, opts.book, opts.chapter, opts.verse);
    if (groups?.length) {
      const exact = opts.original?.length ? matchHelpQuoteThroughOriginal(tokens, quote, opts.occurrence, groups, opts.original) : null;
      return exact ?? matchHelpEntryToTokenIndicesByAlignment(tokens, quote, opts.occurrence, groups);
    }
  }
  return [];
}

/** Hebrew / Greek / coptic-extended — catalog OrigWords, not gateway English. */
export function isOriginalLanguageScript(text: string): boolean {
  return /[\u0590-\u05FF\u0370-\u03FF\u1F00-\u1FFF]/.test(text);
}

export type GatewayQuoteMatch = {
  gatewayText: string | null;
  tokenIndices: number[];
};

/** Join matched verse tokens; non-contiguous spans use an ellipsis (usfm-editor). */
export function gatewayQuoteFromTokenIndices(tokens: string[], idxs: number[]): string | null {
  if (!idxs.length || !tokens.length) return null;
  const clean = (i: number) => {
    const raw = tokens[i] ?? "";
    return raw.replace(/^[^\p{L}\p{N}\p{M}]+|[^\p{L}\p{N}\p{M}]+$/gu, "");
  };
  const first = clean(idxs[0]!);
  if (!first && idxs.length === 1) return null;
  const parts: string[] = [];
  let groupWords: string[] = [first];
  for (let k = 1; k < idxs.length; k++) {
    const word = clean(idxs[k]!);
    if (idxs[k] === idxs[k - 1]! + 1) {
      groupWords.push(word);
    } else {
      parts.push(groupWords.filter(Boolean).join(" "));
      groupWords = [word];
    }
  }
  parts.push(groupWords.filter(Boolean).join(" "));
  const text = parts.filter(Boolean).join(" \u2026 ");
  return text.trim() ? text : null;
}

/**
 * English (gateway) span for a TN Quote / TWL OrigWords row, via ULT/UST verse
 * tokens and `zaln` alignments. Hebrew catalog text is never returned as the label.
 */
export function alignedGatewayQuoteForHelpQuote(opts: {
  verseText: string;
  quote: string;
  occurrence: number;
  alignments?: AlignmentMap;
  book?: string;
  chapter?: number;
  verse?: number;
  original?: OriginalToken[];
}): GatewayQuoteMatch {
  const tokens = tokenizeVersePlainText(opts.verseText);
  const tokenIndices = tokenIndicesForHelpQuote(opts);
  if (!tokenIndices.length) return { gatewayText: null, tokenIndices: [] };
  const gatewayText = gatewayQuoteFromTokenIndices(tokens, tokenIndices);
  if (gatewayText && isOriginalLanguageScript(gatewayText)) {
    return { gatewayText: null, tokenIndices };
  }
  return { gatewayText, tokenIndices };
}

function quoteContainsNormalizedWord(haystack: string, word: string): boolean {
  const want = normalizeHelpsText(word);
  if (!want) return false;
  return tokenizeVersePlainText(haystack.replace(/\u2026/g, " ")).some(
    (t) => normalizeHelpsText(t) === want,
  );
}

/**
 * True when this help row’s quote maps to the clicked ULT/UST word
 * (alignment token index, constructed English span, or shared zaln group).
 */
export function helpQuoteMatchesWord(opts: {
  verseText: string;
  quote: string;
  occurrence: number;
  alignments?: AlignmentMap;
  book?: string;
  chapter?: number;
  verse?: number;
  wordIndex: number;
  word?: string;
  extraTokenIndices?: number[];
}): boolean {
  const quote = opts.quote.trim();
  if (!quote) return false;
  const match = alignedGatewayQuoteForHelpQuote(opts);
  const indices = new Set(match.tokenIndices);
  if (indices.has(opts.wordIndex)) return true;
  for (const extra of opts.extraTokenIndices ?? []) {
    if (indices.has(extra)) return true;
  }
  const tokens = tokenizeVersePlainText(opts.verseText);
  const clicked = opts.word?.trim() || tokens[opts.wordIndex] || "";
  if (clicked && match.gatewayText && quoteContainsNormalizedWord(match.gatewayText, clicked)) {
    return true;
  }
  if (!opts.book || !opts.chapter || !opts.verse || !clicked) return false;
  const groups = alignmentGroupsForVerse(opts.alignments, opts.book, opts.chapter, opts.verse);
  if (!verseHasAlignmentTargets(groups)) return false;
  const meta = buildGatewayTokenOccurrences(tokens);
  const touched = new Set<number>();
  for (let gIdx = 0; gIdx < groups!.length; gIdx++) {
    for (const t of groups![gIdx]!.targets) {
      const ti = mapTargetToTokenIndex(meta, t);
      if (ti === opts.wordIndex || (opts.extraTokenIndices ?? []).includes(ti)) {
        touched.add(gIdx);
      }
    }
  }
  if (!touched.size) return false;
  const quoteNorm = normalizeHelpsText(quote);
  for (const gIdx of touched) {
    for (const source of groups![gIdx]!.sources) {
      const src = normalizeHelpsText(source.content);
      if (src && quoteNorm.includes(src)) return true;
    }
  }
  return false;
}

/** Unmatched quotes sort after mapped spans in the same verse. */
export const HELP_QUOTE_UNMATCHED_TOKEN = Number.MAX_SAFE_INTEGER;

export type HelpQuoteScriptureOrderKey = {
  chapter: number;
  verse: number;
  tokenIndex: number;
  occurrence: number;
};

/**
 * Sort key for mixing TN notes and TW articles in ULT (fallback UST) order:
 * chapter, verse, first gateway token of the constructed quote / alignment
 * group, then occurrence. Rows with no quote (chapter intro) sort first in
 * that chapter (`verse` / `tokenIndex` = -1).
 */
export function helpQuoteScriptureOrderKey(opts: {
  chapter: number;
  verse?: number;
  hasQuote: boolean;
  firstTokenIndex: number | null;
  occurrence?: number;
}): HelpQuoteScriptureOrderKey {
  if (!opts.hasQuote) {
    return {
      chapter: opts.chapter,
      verse: opts.verse ?? -1,
      tokenIndex: -1,
      occurrence: 0,
    };
  }
  return {
    chapter: opts.chapter,
    verse: opts.verse ?? 0,
    tokenIndex: opts.firstTokenIndex ?? HELP_QUOTE_UNMATCHED_TOKEN,
    occurrence: opts.occurrence && opts.occurrence > 0 ? opts.occurrence : 1,
  };
}

export function compareHelpQuoteScriptureOrder(
  a: HelpQuoteScriptureOrderKey,
  b: HelpQuoteScriptureOrderKey,
): number {
  return (
    a.chapter - b.chapter ||
    a.verse - b.verse ||
    a.tokenIndex - b.tokenIndex ||
    a.occurrence - b.occurrence
  );
}

/**
 * The words a help's quote points at in each text of a verse, each found through that text's own alignment (27
 * October): going over the helps of a verse one at a time, what each covers is seen marked in the TPL and the TPS at
 * once. A text that does not say those words (or is not aligned) marks none, and that is what is to be seen.
 */
export function helpQuoteInTexts(p: {
  texts: Record<string, { verses: Record<number, string>; alignments?: AlignmentMap } | undefined>;
  help: { quote?: string; occurrence?: number; chapter: number; verse: number };
  book: string;
  original?: OriginalToken[];
}): Record<string, GatewayQuoteMatch> {
  const out: Record<string, GatewayQuoteMatch> = {};
  for (const [id, text] of Object.entries(p.texts)) {
    const verseText = text?.verses[p.help.verse] ?? "";
    out[id] =
      p.help.quote && verseText
        ? alignedGatewayQuoteForHelpQuote({ verseText, quote: p.help.quote, occurrence: p.help.occurrence ?? 1, alignments: text?.alignments, book: p.book, chapter: p.help.chapter, verse: p.help.verse, ...(p.original ? { original: p.original } : {}) })
        : { gatewayText: null, tokenIndices: [] };
  }
  return out;
}
