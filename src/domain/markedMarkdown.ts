/**
 * What changed between two texts of an article, word by word, as they read: bold is bold and italics are italics,
 * not asterisks. A proposal of a reviewer was shown to the author as its markdown compared with hers, and a bold put
 * around other words came to her as asterisks struck out and added beside the bold (Fractions, 4-12). Pure.
 */
import { parseMarkdown, type Inline } from "./helpMarkup";

/** A word as it reads, with the space after it; a line end is a word of its own (`"\n"`). */
/**
 * `href`: the link the word is in. `shape`: a word of no text at the start of each line, saying what the line is (a
 * heading, an item of a list, a quote): a line made another thing is a change too, though no word of it changed.
 */
export type StyledWord = { text: string; b?: true; i?: true; href?: string; shape?: string };
export type StyledPart = StyledWord & { kind: "same" | "added" | "removed" };

const DIFF_BUDGET = 400_000;

function wordsOf(nodes: Inline[], b: boolean, i: boolean, out: StyledWord[], href?: string): void {
  for (const node of nodes) {
    if (node.t === "text") {
      for (const word of node.v.match(/\S+\s*|\s+/g) ?? []) out.push({ text: word, ...(b ? { b: true as const } : {}), ...(i ? { i: true as const } : {}), ...(href ? { href } : {}) });
    } else if (node.t === "br") out.push({ text: "\n" });
    else if (node.t === "rc") {
      const slug = node.href.split("/").filter(Boolean).pop() ?? "";
      const title = slug.split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
      out.push({ text: title, href: node.href });
    }
    else if (node.t === "b") wordsOf(node.c, true, i, out, href);
    else if (node.t === "i") wordsOf(node.c, b, true, out, href);
    else wordsOf(node.c, b, i, out, node.href);
  }
}

/** The words of an article's text as they read: its paragraphs, quotes, headings and items, each on a line. */
export function styledWords(md: string): StyledWord[] {
  const out: StyledWord[] = [];
  parseMarkdown(md).forEach((block, index) => {
    const lines = block.t === "ul" || block.t === "ol" ? block.items : [block.c];
    lines.forEach((line, at) => {
      if (index || at) out.push({ text: "\n" });
      const shape = block.t === "h" ? `h${block.level}` : block.t === "ul" ? `ul${block.marker}` : block.t === "ol" ? "ol" : block.t === "quote" ? `q${block.depth ?? 1}` : "p";
      const marker = block.t === "ol" ? ((block.start ?? 1) + at) + ". " : block.t === "ul" ? "• " : "";
      out.push({ text: marker, shape });
      wordsOf(line, false, false, out);
    });
  });
  return out;
}

const keyOf = (word: StyledWord) => `${word.shape ?? ""}|${word.href ?? ""}|${word.b ? "b" : ""}${word.i ? "i" : ""}|${word.text === "\n" ? "\n" : word.text.trimEnd()}`;

/**
 * Whether the marks of a comparison show something: a change only of spaces, of the shape of a line or of where a
 * link goes leaves nothing to see, though the texts are not the same.
 */
export const showsChange = (parts: StyledPart[]): boolean => parts.some((part) => part.kind !== "same" && part.text.trim() !== "");

/** What changed from `before` to `now`, word by word; a word made bold or plain is a change too. */
export function diffStyled(before: string, now: string): StyledPart[] {
  const a = styledWords(before);
  const b = styledWords(now);
  if (!a.length || !b.length || a.length * b.length > DIFF_BUDGET) {
    return [...a.map((word) => ({ ...word, kind: "removed" as const })), ...b.map((word) => ({ ...word, kind: "added" as const }))];
  }
  const ka = a.map(keyOf);
  const kb = b.map(keyOf);
  const width = b.length + 1;
  const table = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = ka[i] === kb[j] ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
    }
  }
  const parts: StyledPart[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (ka[i] === kb[j]) {
      parts.push({ ...b[j]!, kind: "same" });
      i++;
      j++;
    } else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) parts.push({ ...a[i++]!, kind: "removed" });
    else parts.push({ ...b[j++]!, kind: "added" });
  }
  while (i < a.length) parts.push({ ...a[i++]!, kind: "removed" });
  while (j < b.length) parts.push({ ...b[j++]!, kind: "added" });
  return parts;
}
