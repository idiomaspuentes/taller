import {
  parseArticleOccurrenceId,
  parseItemKey,
  parseTaskItemId,
} from "./assignment";
import { portionKey } from "./chapters";
import { introIds, introOnlyIds } from "./intros";
import { helpsMarkdownPath, type HelpsResource } from "./helpsTarget";
import type { SolverLaunchContext } from "./solverLaunch";
import type { InventoryDoc, Portion } from "./types";
import { portionRange } from "./usfmEdit";
import { parseVerseRef } from "../prep/inventory";
import { parseTsvTable, tsvCell } from "../prep/tsv";

export type HelpsDraftItem = {
  id: string;
  label: string;
  meta: string;
  text: string;
  secondary?: string;
  secondaryLabel?: string;
  filepath: string;
  kind: "tsv" | "markdown";
  /** A file of an article of the Academy that is not its body: its title, or the question it answers. */
  part?: "title" | "sub-title";
  /** A note: where it is and what it quotes of the original, to show the phrase in the source texts. */
  chapter?: number;
  verse?: number;
  quote?: string;
  occurrence?: number;
  /** A note that is the introduction of the book, or of a chapter (`chapter` says which), instead of being on a verse. */
  intro?: "book" | "chapter";
};

function matchPortion(inventory: InventoryDoc, portionId: string): Portion | undefined {
  return inventory.portions.find(
    (p) => portionKey(p) === portionId || p.ref === portionId || p.id === portionId,
  );
}

function lookupArticle(
  inventory: InventoryDoc,
  articleId: string,
): { id: string; path: string; title?: string } | undefined {
  const needle = articleId.trim().toLowerCase();
  const hit = inventory.articles.find(
    (a) =>
      a.id.toLowerCase() === needle ||
      a.path.toLowerCase() === needle ||
      a.path.toLowerCase().endsWith(`/${needle}`),
  );
  if (!hit) return undefined;
  return { id: hit.id, path: hit.path, title: hit.title };
}

export function tsvRowId(row: Record<string, string>): string {
  return (row.ID || row.Id || row.id || "").trim();
}

/** Only a split within a passage restricts the list by row id. Whole passages
 * must still show locally added rows and translations whose ids differ. */
export function assignedHelpIds(ctx: Pick<SolverLaunchContext, "itemIds" | "limitedHelps">, resource: string) {
  if (!ctx.limitedHelps) return null;
  const ids = new Set<string>();
  for (const key of ctx.itemIds) {
    const row = parseItemKey(key);
    if (row?.type !== "tarea") continue;
    const task = parseTaskItemId(row.id);
    if (task?.resource === resource) ids.add(task.id);
  }
  return ids.size ? ids : null;
}

/** IDs from the work order / inventory for this TSV resource; null = filter by ref. */
export function tsvIdsForLaunch(
  ctx: Pick<SolverLaunchContext, "resource" | "portionIds" | "itemIds">,
  inventory: InventoryDoc | null,
): Set<string> | null {
  const ids = new Set<string>();
  if (inventory && (ctx.resource === "notas" || ctx.resource === "preguntas")) {
    for (const pid of ctx.portionIds) {
      const portion = matchPortion(inventory, pid);
      if (!portion) continue;
      const items =
        ctx.resource === "notas" ? portion.notasItems : portion.preguntasItems;
      for (const item of items ?? []) {
        if (item.id) ids.add(item.id);
      }
    }
  }
  for (const raw of ctx.itemIds) {
    const parsed = parseTaskItemId(raw);
    if (parsed && parsed.resource === ctx.resource) ids.add(parsed.id);
  }
  return ids.size ? ids : null;
}

export function tsvRowInPortion(
  row: Record<string, string>,
  ctx: Pick<SolverLaunchContext, "ref" | "chapter">,
): boolean {
  const ref = row.Reference || row.reference || "";
  const parsed = parseVerseRef(ref);
  const range = portionRange(ctx.ref, 0);
  if (parsed && range) {
    if (parsed.chapter !== range.chapter) return false;
    return parsed.verses.some((v) => v >= range.from && v <= range.to);
  }
  const lower = ref.trim().toLowerCase();
  const chapter = range?.chapter || ctx.chapter;
  if (chapter && lower === `${chapter}:intro`) return true;
  return false;
}

/**
 * The helps of a passage: every row of the file that falls on its verses, and those the plan lists by id.
 *
 * The plan's inventory is taken from the source helps, and a file in the team's language may carry other ids
 * (questions written anew, notes added). Trusting the ids alone hid those rows from who translates: the
 * questions of a passage came back empty and its notes, half. The verses are what the passage is; the ids add
 * what the plan gives it from outside them (an introduction).
 */
export function selectTsvRowsForPortion(
  rows: Record<string, string>[],
  ctx: Pick<SolverLaunchContext, "resource" | "portionIds" | "itemIds" | "ref" | "chapter" | "limitedHelps">,
  inventory: InventoryDoc | null,
  /** The project gives each introduction a subtarea of its own (`settings.introsApart`, see `intros.ts`). */
  opts: { introsApart?: boolean; introsKept?: ReadonlySet<string> } = {},
): Record<string, string>[] {
  // A subtarea of an introduction is that introduction alone: its passage only says its chapter.
  const intro = opts.introsApart ? introOnlyIds(ctx, inventory) : null;
  if (intro) return rows.filter((row) => intro.has(tsvRowId(row)));
  const assigned = assignedHelpIds(ctx, ctx.resource);
  if (assigned) return rows.filter(row => assigned.has(tsvRowId(row)));
  const ids = tsvIdsForLaunch(ctx, inventory);
  // Each introduction has its own subtarea: the passage the plan gave it to does not show it.
  if (ids && inventory && opts.introsApart) for (const id of introIds(inventory)) if (!opts.introsKept?.has(id)) ids.delete(id);
  // Without a plan to say whose the introduction is, every passage of the chapter shows it. With one, it belongs
  // to the passage the plan gave it to (the first of the chapter), even when this passage has no notes of its own.
  if (!ids && !inventory) return rows.filter((row) => tsvRowInPortion(row, ctx));
  const range = portionRange(ctx.ref, 0);
  const onItsVerses = (row: Record<string, string>) => {
    const parsed = parseVerseRef(row.Reference || row.reference || "");
    return Boolean(parsed && range && parsed.chapter === range.chapter && parsed.verses.some((v) => v >= range.from && v <= range.to));
  };
  return rows.filter((row) => ids?.has(tsvRowId(row)) || onItsVerses(row));
}

/** What one row of a helps file says in one of its columns; `undefined` when the file has no such row. */
export function helpsRowField(text: string, id: string, field: string): string | undefined {
  const row = parseTsvTable(text).rows.find((candidate) => tsvRowId(candidate) === id);
  return row ? (row[field] ?? "") : undefined;
}

/**
 * What one row of a helps file is to say. `addAt`: the row is added, at that place («1:3»), when the file has none
 * with its id; `addAfter`: right after the row with that id, when the file has it.
 */
export type HelpsRowEdit = { id: string; fields: Record<string, string>; addAt?: string; addAfter?: string };

/** Where a row is, to keep a file in the order of its book: the introductions first, then verse by verse. */
function rowPlace(reference: string): number {
  const [chapter, verse] = reference.trim().split(":");
  const n = (part: string | undefined) => parseInt(part ?? "", 10) || 0;
  return n(chapter) * 1000 + n(verse);
}

/**
 * An id for a new row of a helps file: four characters, a letter first, as the ones a file has; none of those
 * already there.
 */
export function freshRowId(taken: Iterable<string>, random: () => number = Math.random): string {
  const used = new Set([...taken].map((id) => id.toLowerCase()));
  const letters = "abcdefghijklmnopqrstuvwxyz";
  const any = `${letters}0123456789`;
  for (;;) {
    const id = letters[Math.floor(random() * letters.length)]! + Array.from({ length: 3 }, () => any[Math.floor(random() * any.length)]!).join("");
    if (!used.has(id)) return id;
  }
}

/** A line of a table file: what it says and the line end it has. */
type TableLine = { body: string; end: string };

/**
 * A table file as its lines. Whoever changes a row writes that line and leaves the others as they were read, with
 * their line ends: the file was written again whole from what had been read of it, and saving one note changed
 * rows nobody had touched (in the notes the team has published, 852 rows with a quote in them came back wrapped in
 * quotes with each quote doubled, and 145 lost a space at the end of a cell).
 */
type TableLines = { eol: string; headers: string[]; head: number; lines: TableLine[] };

function tableLines(text: string): TableLines {
  const lines = text.split(/(?<=\n)/).map((chunk) => {
    const end = /\r?\n$/.exec(chunk)?.[0] ?? "";
    return { body: chunk.slice(0, chunk.length - end.length), end };
  });
  const head = lines.findIndex((line) => !emptyLine(line));
  return { eol: text.includes("\r\n") ? "\r\n" : "\n", headers: head < 0 ? [] : lines[head]!.body.split("\t").map((h) => h.trim()), head, lines };
}

/** A line with nothing on it is not a row: the same lines `parseTsvTable` leaves out, so both count rows alike. */
const emptyLine = (line: TableLine): boolean => line.body.replace(/\r/g, "") === "";

const tableText = (table: TableLines): string => table.lines.map((line) => line.body + line.end).join("");

/** The rows of the table, in order: the lines after the header that are not empty. */
function tableRows(table: TableLines): { line: TableLine; record: Record<string, string> }[] {
  return table.lines.flatMap((line, index) => {
    if (index <= table.head || emptyLine(line)) return [];
    const cells = line.body.split("\t");
    return [{ line, record: Object.fromEntries(table.headers.map((h, at) => [h, (cells[at] ?? "").trim()])) }];
  });
}

/** A new line at that place; a file that did not end with a line end still does not. */
function insertLine(table: TableLines, at: number, body: string): TableLine {
  const line = { body, end: table.eol };
  const before = table.lines[at - 1];
  if (at === table.lines.length && before && !before.end) {
    before.end = table.eol;
    line.end = "";
  }
  table.lines.splice(at, 0, line);
  return line;
}

export function applyHelpsTsvEdits(original: string, edits: HelpsRowEdit[]): string {
  const table = tableLines(original);
  const { headers } = table;
  if (!headers.length) return original;
  const byId = new Map(edits.map((e) => [e.id, e.fields]));
  let changed = false;
  for (const { line, record } of tableRows(table)) {
    const patch = byId.get(tsvRowId(record));
    if (!patch) continue;
    const cells = line.body.split("\t");
    let touched = false;
    for (const [field, value] of Object.entries(patch)) {
      const at = headers.indexOf(field);
      const written = tsvCell(value);
      // A cell that says what it said is left as it is written, with the spaces it has.
      if (at < 0 || written.trim() === (cells[at] ?? "").trim()) continue;
      while (cells.length < at) cells.push("");
      cells[at] = written;
      touched = true;
    }
    if (!touched) continue;
    line.body = cells.join("\t");
    changed = true;
  }
  // A row the file does not have: after the last one of its verse, or of the verses before it. A note the team
  // found missing could only be said to be missing; there was nowhere to write it.
  const header = (name: string) => headers.find((h) => h.toLowerCase() === name) ?? "";
  for (const edit of edits) {
    if (!edit.addAt) continue;
    const rows = tableRows(table);
    if (rows.some((row) => tsvRowId(row.record) === edit.id)) continue;
    const row: Record<string, string> = { ...Object.fromEntries(headers.map((h) => [h, ""])), ...(header("occurrence") ? { [header("occurrence")]: "0" } : {}), ...edit.fields };
    if (header("reference")) row[header("reference")] = edit.addAt;
    if (header("id")) row[header("id")] = edit.id;
    const place = rowPlace(edit.addAt);
    let after: TableLine | undefined;
    for (const other of rows) {
      if (rowPlace(other.record[header("reference")] ?? "") <= place) after = other.line;
    }
    // The other half of a note parted in two stays by the first, wherever that is among the notes of its verse.
    const beside = edit.addAfter ? rows.find((other) => tsvRowId(other.record) === edit.addAfter)?.line : undefined;
    const at = beside ?? after;
    insertLine(table, at ? table.lines.indexOf(at) + 1 : table.head + 1, headers.map((h) => tsvCell(row[h] ?? "")).join("\t"));
    changed = true;
  }
  return changed ? tableText(table) : original;
}

/**
 * A passage's rows put into the group's help file, row by row.
 *
 * Every passage of a book works on the same file, each on its own rows. Two passages that sit next to each other
 * change neighbouring lines, and Door43 refuses to merge the second one although nobody touched the same row. So
 * the delivery does not merge lines: it takes the group's file as it is now and replaces the rows this draft
 * changed since it started (`ancestor`), adding the ones it added. A row the draft left alone keeps what the group
 * has, whoever changed it meanwhile.
 *
 * A row that goes in is the line the draft has; every other line of the group's file stays as it is written.
 */
export function mergeTsvRows(trunk: string, work: string, ancestor: string): string {
  const into = tableLines(trunk);
  if (!into.headers.length) return work;
  const from = tableLines(work);
  const key = (row: Record<string, string>, index: number) => tsvRowId(row) || `#${index}`;
  const same = (x: Record<string, string>, y: Record<string, string>) => into.headers.every((h) => (x[h] ?? "") === (y[h] ?? ""));
  // The draft's own line, when its columns are the group's; put on the group's columns when they are not.
  const sameColumns = from.headers.length === into.headers.length && from.headers.every((h, at) => h === into.headers[at]);
  const bodyOf = (row: { line: TableLine; record: Record<string, string> }) => (sameColumns ? row.line.body : into.headers.map((h) => tsvCell(row.record[h] ?? "")).join("\t"));
  const before = new Map(tableRows(tableLines(ancestor)).map((row, index) => [key(row.record, index), row.record]));
  const workRows = tableRows(from);
  const mine = new Map(workRows.map((row, index) => [key(row.record, index), row]));
  let changed = false;
  const out = tableRows(into).map((row, index) => {
    const id = key(row.record, index);
    const theirs = mine.get(id);
    const was = before.get(id);
    if (theirs && (!was || !same(theirs.record, was)) && !same(theirs.record, row.record)) {
      row.line.body = bodyOf(theirs);
      changed = true;
    }
    return { id, line: row.line };
  });
  // Rows the draft added go after the row they followed in the draft.
  const have = new Set(out.map((row) => row.id));
  workRows.forEach((row, index) => {
    const id = key(row.record, index);
    if (have.has(id) || before.has(id)) return;
    const previous = index > 0 ? key(workRows[index - 1]!.record, index - 1) : "";
    const found = previous ? out.findIndex((r) => r.id === previous) : -1;
    const at = found >= 0 ? found : out.length - 1;
    const line = insertLine(into, at >= 0 ? into.lines.indexOf(out[at]!.line) + 1 : into.head + 1, bodyOf(row));
    out.splice(at + 1, 0, { id, line });
    have.add(id);
    changed = true;
  });
  return changed ? tableText(into) : trunk;
}

function placeOf(row: Record<string, string>): Pick<HelpsDraftItem, "chapter" | "verse" | "intro"> {
  const reference = row.Reference || row.reference || "";
  const parsed = parseVerseRef(reference);
  if (parsed) return { chapter: parsed.chapter, verse: parsed.verses[0] };
  // `front:intro` is the introduction of the book and `3:intro` that of chapter 3.
  const intro = reference.trim().toLowerCase().match(/^(front|\d+):intro$/);
  if (!intro) return {};
  return intro[1] === "front" ? { intro: "book" } : { intro: "chapter", chapter: Number(intro[1]) };
}

export function tsvRowsToDraftItems(
  resource: "notas" | "preguntas",
  filepath: string,
  rows: Record<string, string>[],
): HelpsDraftItem[] {
  return rows.map((row) => {
    const id = tsvRowId(row) || `${row.Reference || "fila"}`;
    if (resource === "notas") {
      return {
        id,
        label: row.Quote || row.Note || id,
        meta: [row.Reference, id].filter(Boolean).join(" · "),
        text: row.Note || "",
        filepath,
        kind: "tsv",
        ...placeOf(row),
        quote: (row.Quote || "").trim(),
        occurrence: Math.max(1, parseInt(row.Occurrence || "1", 10) || 1),
      };
    }
    return {
      id,
      label: row.Question || id,
      meta: [row.Reference, id].filter(Boolean).join(" · "),
      text: row.Question || "",
      secondary: row.Response || "",
      secondaryLabel: "Respuesta",
      filepath,
      kind: "tsv",
      ...placeOf(row),
    };
  });
}

export function collectHelpsArticleRefs(
  ctx: Pick<SolverLaunchContext, "resource" | "portionIds" | "itemIds">,
  inventory: InventoryDoc | null,
): { id: string; path: string; title?: string }[] {
  const resource = ctx.resource as HelpsResource;
  if (resource !== "academia" && resource !== "palabras") return [];
  const out: { id: string; path: string; title?: string }[] = [];
  const seen = new Set<string>();

  function push(id: string, path: string, title?: string) {
    const key = (path || id).toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ id, path, title });
  }

  // A subtarea that names its articles (`articulo:figs-metaphor`) is about those and no others: the ones still to
  // be translated. Listing every article of its passage instead showed the translator the 26 already done beside
  // the one to do, and left out an article that belongs to another passage of the book.
  const named = ctx.itemIds.filter((raw) => raw.startsWith("articulo:")).map((raw) => raw.slice("articulo:".length).trim()).filter(Boolean);
  for (const id of named) {
    const article = inventory ? lookupArticle(inventory, id) : undefined;
    push(article?.id || id, article?.path || id, article?.title);
  }
  if (named.length) return out;

  if (inventory) {
    for (const pid of ctx.portionIds) {
      const portion = matchPortion(inventory, pid);
      if (!portion) continue;
      const refs = resource === "academia" ? portion.academia : portion.palabras;
      for (const ref of refs ?? []) {
        const article = lookupArticle(inventory, ref.id);
        push(article?.id || ref.id, article?.path || ref.id, article?.title);
      }
    }
  }

  for (const raw of ctx.itemIds) {
    const occ = parseArticleOccurrenceId(raw);
    if (!occ) continue;
    const article = inventory ? lookupArticle(inventory, occ.articleId) : undefined;
    push(article?.id || occ.articleId, article?.path || occ.articleId, article?.title);
  }

  return out;
}

export function articleRefsToDraftItems(
  resource: "academia" | "palabras",
  refs: { id: string; path: string; title?: string }[],
): HelpsDraftItem[] {
  const out: HelpsDraftItem[] = [];
  for (const ref of refs) {
    const filepath = helpsMarkdownPath(resource, ref);
    if (!filepath) continue;
    // An article of the Academy is a folder: its title and its sub-title are files of their own, and an article
    // translated without them still shows its name in the source language.
    if (resource === "academia" && /\/01\.md$/i.test(filepath)) {
      for (const part of ["title", "sub-title"] as const) {
        out.push({ id: `${ref.id || filepath}#${part}`, label: ref.title?.trim() || ref.id, meta: filepath.replace(/01\.md$/i, `${part}.md`), text: "", filepath: filepath.replace(/01\.md$/i, `${part}.md`), kind: "markdown", part });
      }
    }
    out.push({
      id: ref.id || filepath,
      label: ref.title?.trim() || ref.id,
      meta: filepath,
      text: "",
      filepath,
      kind: "markdown",
    });
  }
  return out;
}

export function tsvFieldsForItem(
  resource: "notas" | "preguntas",
  item: HelpsDraftItem,
): Record<string, string> {
  if (resource === "notas") return { Note: item.text };
  return { Question: item.text, Response: item.secondary ?? "" };
}
