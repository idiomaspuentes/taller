import { parseTsvTable } from "../prep/tsv";
import { assignedHelpIds, tsvRowId } from "./helpsDraft";
import { listVerseSpans, verseLinesText } from "./usfmEdit";
import type { SourceKind } from "./sourceVersions";

type Piece = { ref: string; id: string; text: string };
export type Difference = { ref: string; id: string; before: string; after: string };
export type Portion = { place: string; book?: string; portionIds?: string[]; itemIds: string[]; limitedHelps?: true };
export type Change = Difference & { kind: SourceKind; file: string; steps: string[] };

const clean = (value: string) => value.normalize("NFC").replace(/\r\n?/g, "\n").trim();

// Compare the readable content, not row ordering, alignment metadata or the book hash.
export function sourcePieces(kind: SourceKind, path: string, raw: string) {
  const pieces = new Map<string, Piece>();
  const add = (ref: string, id: string, value: string) => {
    const key = JSON.stringify([ref, id]);
    const text = [pieces.get(key)?.text, clean(value)].filter(Boolean).join("\n");
    pieces.set(key, { ref, id, text });
  };
  if (kind === "ta" || kind === "tw") add(path, "", raw);
  else if (kind === "tn" || kind === "tq" || kind === "twl") {
    const { headers, rows } = parseTsvTable(raw);
    if (!headers.some(h => /^reference$/i.test(h)) || !headers.some(h => /^id$/i.test(h))) throw Error("Invalid TSV");
    for (const row of rows) {
      const ref = row.Reference || row.reference;
      if (!ref) continue;
      const quote = row.Quote || row.OrigQuote;
      const body = [row.Note, row.OccurrenceNote, row.Question, row.Response, row.TWLink].filter(Boolean);
      const parts = [quote && "«" + quote + "»", ...body, row.SupportReference];
      if (row.Occurrence && row.Occurrence !== "0" && row.Occurrence !== "1") parts.push("#" + row.Occurrence);
      add(ref, tsvRowId(row), parts.filter(Boolean).join("\n").replace(/\\n/g, "\n"));
    }
  } else {
    const verses = listVerseSpans(raw);
    if (!verses.length) throw Error("Invalid USFM");
    for (const span of verses) {
      const end = span.verseTo > span.verse ? "-" + span.verseTo : "";
      add(span.chapter + ":" + span.verse + end, "", verseLinesText(raw, span));
    }
  }
  return pieces;
}

export function sourceDelta(old: Map<string, Piece>, current: Map<string, Piece>): Difference[] {
  const out: Difference[] = [];
  for (const key of new Set([...old.keys(), ...current.keys()])) {
    const { ref, id } = (current.get(key) ?? old.get(key))!;
    const before = old.get(key)?.text ?? "";
    const after = current.get(key)?.text ?? "";
    if (before !== after) out.push({ ref, id, before, after });
  }
  return out;
}

function range(ref: string) {
  const m = /^(\d{1,3})(?::(\d{1,3})[a-z]?(?:\s*[-–—]\s*(?:(\d{1,3}):)?(\d{1,3})[a-z]?)?)?$/i.exec(ref.trim());
  if (!m) return null;
  const start = Number(m[1]) * 1000 + Number(m[2] ?? 1);
  const end = Number(m[3] ?? m[1]) * 1000 + Number(m[4] ?? m[2] ?? 999);
  return { start, end };
}

export function inPortion(kind: SourceKind, portion: Portion, changes: Difference[]) {
  // Article stamps already name the assigned article files.
  if (kind === "ta" || kind === "tw") return changes;
  const resource = kind === "tn" ? "notas" : kind === "tq" ? "preguntas" : "";
  const ids = resource ? assignedHelpIds({ ...portion, limitedHelps: true }, resource) : null;
  const ranges = [...portion.itemIds, ...(portion.portionIds ?? []).map(id => "porcion:" + id)].filter(key => key.startsWith("porcion:"))
    .map(key => range(key.slice(8).replace(/^[1-3]?[A-Z]{2,3}\s+/i, ""))).filter(r => !!r);
  const grouped = !ranges.length && (portion.portionIds?.length ?? 0) > 1;
  const fallback = range(portion.place);
  if (!ranges.length && fallback) ranges.push(fallback);
  // An opaque bundle id cannot tell us which verses in the title are gaps.
  if (changes.length && ((grouped && !ids) || (!ranges.length && !ids))) throw Error("Unknown passage");
  return changes.filter(delta => {
    const row = range(delta.ref);
    const assigned = ids?.has(delta.id) || ids?.has(portion.book + ":" + delta.id);
    if (!row || !ranges.length) return !!assigned;
    if (grouped || (portion.limitedHelps && ids)) {
      if (!assigned) return false;
    }
    return ranges.some(r => row.start <= r.end && row.end >= r.start);
  });
}

// Different steps may have used the same text, even from different versions of the book.
export function mergeChanges(rows: Change[]) {
  const unique = new Map<string, Change>();
  for (const row of rows) {
    const { file, ref, id, before, after } = row;
    const key = JSON.stringify([file, ref, id, before, after]);
    const prior = unique.get(key);
    unique.set(key, { ...row, steps: [...new Set([...(prior?.steps ?? []), ...row.steps])] });
  }
  return [...unique.values()];
}

export async function changeSignature(rows: Change[]) {
  const content = rows.map(({ file, ref, id, before, after, steps }) => JSON.stringify([file, ref, id, before, after, [...steps].sort()])).sort();
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(content)));
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}
