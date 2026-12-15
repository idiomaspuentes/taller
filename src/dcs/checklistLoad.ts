import type { AlignmentMap } from "@usfm-tools/types";
import type { GtSession } from "./auth";
import { groupDraftBranches, readRaw } from "./afinacionLoad";
import { tryReadExistingBookUsfm } from "./bookBootstrap";
import type { CheckTarget } from "./checkStore";
import { loadPmConfig } from "./issues";
import { readTeamHelps } from "./teamHelps";
import { loadAssignmentsFromDcs, loadInventoryFromDcs } from "./persist";
import { parseNoteRows } from "../domain/afinacionNotes";
import { assignedHelpIds } from "../domain/helpsDraft";
import { inSections, sectionsOf } from "../domain/chapterRoster";
import { parseTermRows, type TermItem } from "../domain/afinacionWords";
import { helpsTsvFilename, resolveHelpsTarget } from "../domain/helpsTarget";
import { shippedStepsMissing } from "../domain/processes";
import type { LevelBook } from "../domain/levels";
import { DEFAULT_PM_CONFIG, type PmConfig } from "../domain/roles";
import { resolveScriptureTarget } from "../domain/scriptureTarget";
import type { SolverLaunchContext } from "../domain/solverLaunch";
import { originalTextRef, resolveSourcePackage } from "../domain/sourcePackage";
import type { AssignmentsDoc, ProjectTask, TaskStep } from "../domain/types";
import { sourceReadingLines, tryParseUsjWithAlignments, verseTextsFromUsj, type VerseTextMap } from "../domain/usfmAst";
import { portionRange } from "../domain/usfmEdit";
import { wordPath, type ArticleOwner } from "../domain/articleHome";
import { ownerFor, readArticleOwners } from "./articleHome";
import { parseTsvTable } from "../prep/tsv";

/** What a checklist goes over: the notes of a passage, its questions, or its key terms. */
export type ChecklistKind = "notas" | "preguntas" | "palabras";
/** The text each item is checked against. */
export type ChecklistText = "tpl" | "tps";

export type ChecklistItem = {
  id: string;
  chapter: number;
  verse: number;
  /** A question may be about several verses in a row («1:22-23»): the last of them. */
  verseTo?: number;
  /** What the item is about, in a few words (the quoted phrase, the term, the question). */
  title: string;
  body: string;
  /** Original-language quote and occurrence, to find the words it points at in the aligned text. */
  quote?: string;
  occurrence?: number;
  /** A support article the item links to. */
  supportRef?: string;
};

export type ChecklistTextData = {
  lang?: string;
  verses: VerseTextMap;
  /** Display only. Quotes, fingerprints and proposals use the flat verses. */
  reading?: VerseTextMap;
  chapterReading?: (chapter: number) => VerseTextMap;
  alignments?: AlignmentMap;
  branch?: string;
  /** The verses of any chapter of the book: a note may send to a verse of another one («Vea cómo tradujo … en 1:10»). */
  chapterVerses?: (chapter: number) => VerseTextMap;
};

export type ChecklistData = {
  book: string;
  chapter: number;
  kind: ChecklistKind;
  items: ChecklistItem[];
  /** True when the items were read from the source language because the translated ones were not found. */
  fromSource: boolean;
  /** The book in the original language, for working out a quote from marked words (notes only). */
  original?: string | null;
  /** The organization's settings as loaded, for writing back to the team's helps. */
  pmConfig?: PmConfig;
  texts: Partial<Record<ChecklistText, ChecklistTextData>>;
  /** Every note of the book, when the items are notes: what a verse a note sends to says of the same words. */
  bookNotes?: ChecklistItem[];
  /** Every row of the book's word list, when the items are key terms: where each article is used, and first. */
  bookTerms?: TermItem[];
  articleHomes?: Map<string, ArticleOwner>;
  /** The book's portions, by id and reference: the sections of a subtask that covers a whole chapter. */
  portions?: { id: string; ref: string }[];
  /** Where the answers are kept. */
  target: CheckTarget;
  levelBook: LevelBook;
  board: AssignmentsDoc | null;
  task: ProjectTask | null;
  step: TaskStep | null;
};

const WHOLE_CHAPTER = (chapter: number) => ({ chapter, from: 1, to: 200 });

async function loadText(session: GtSession, ctx: SolverLaunchContext, resource: ChecklistText, board: AssignmentsDoc | null, pmConfig: typeof DEFAULT_PM_CONFIG): Promise<ChecklistTextData | undefined> {
  const target = resolveScriptureTarget({ ...ctx, resource }, pmConfig);
  if ("error" in target) return undefined;
  // The text as the team has it now: the group draft of the tasks that work on it, or the published branch.
  const tasks = (board?.teams ?? []).filter((task) => task.rules.some((rule) => rule.resource === resource));
  const branches = [...tasks.flatMap((task) => groupDraftBranches(target.book, task.id)), undefined];
  const found = await tryReadExistingBookUsfm({ session, owner: target.owner, repo: target.repo, filepath: target.filepath, branches });
  if (!found) return undefined;
  const parsed = tryParseUsjWithAlignments(found.text);
  if (!parsed) return undefined;
  const chapters = new Map<number, VerseTextMap>();
  const chapterVerses = (chapter: number) => {
    if (!chapters.has(chapter)) chapters.set(chapter, verseTextsFromUsj(parsed.usj, WHOLE_CHAPTER(chapter)) ?? {});
    return chapters.get(chapter)!;
  };
  const readings = new Map<number, VerseTextMap>();
  const chapterReading = (chapter: number) => {
    if (!readings.has(chapter)) readings.set(chapter, sourceReadingLines(found.text, chapter, chapterVerses(chapter)));
    return readings.get(chapter)!;
  };
  return { lang: ctx.lang, verses: chapterVerses(ctx.chapter), reading: chapterReading(ctx.chapter), alignments: parsed.alignments, branch: found.branch, chapterVerses, chapterReading };
}

/** The texts of a unit, and where its review documents are kept: what a screen needs to show a unit to its reviewers. */
export async function loadUnitTexts(params: {
  session: GtSession;
  ctx: SolverLaunchContext;
  texts: ChecklistText[];
  /** The book in the original too: what the quote of each help is found in (see `matchHelpQuoteThroughOriginal`). */
  original?: boolean;
}): Promise<Omit<ChecklistData, "kind" | "items" | "fromSource">> {
  const { session, ctx } = params;
  const book = (ctx.book || ctx.projectId || "").toUpperCase();
  if (!book || !ctx.chapter) throw new Error("Falta el libro o el capítulo en la tarea.");
  const [pmConfig, board] = await Promise.all([
    ctx.pmOrg ? loadPmConfig(session, ctx.pmOrg).catch(() => DEFAULT_PM_CONFIG) : Promise.resolve(DEFAULT_PM_CONFIG),
    loadAssignmentsFromDcs(session, ctx.pmOrg, ctx.lang, ctx.projectId, ctx.contentOrg).catch(() => null),
  ]);
  const task = board?.teams.find((t) => t.id === ctx.taskId) ?? null;
  const step = task?.steps?.find((s) => s.id === ctx.stepId) ?? null;
  const home = resolveScriptureTarget({ ...ctx, resource: params.texts[0] ?? "tpl" }, pmConfig);
  if ("error" in home) throw new Error(home.error);
  const texts: ChecklistData["texts"] = {};
  const originalRef = params.original ? originalTextRef(book) : null;
  const [original] = await Promise.all([
    // A book that cannot be read does not hide the unit: its helps are placed the way they were without it.
    originalRef ? readRaw(session, originalRef.owner, originalRef.repo, originalRef.filepath).catch(() => null) : Promise.resolve(null),
    ...params.texts.map(async (resource) => {
      const text = await loadText(session, ctx, resource, board, pmConfig);
      if (text) texts[resource] = text;
    }),
  ]);
  return { book, chapter: ctx.chapter, texts, original, pmConfig, target: { owner: home.owner, repo: home.repo }, levelBook: pmConfig, board, task, step };
}

/**
 * The notes, the questions or the key terms of a unit, as the team has them now: the group draft of that work, or
 * what is published; the source's when the team has none yet (`fromSource`). A stretch of a split chapter covers
 * some verses only; a whole chapter, them all. Null when there is nothing to read.
 */
export async function loadUnitItems(params: {
  session: GtSession;
  ctx: SolverLaunchContext;
  kind: ChecklistKind;
  pmConfig: PmConfig;
  board: AssignmentsDoc | null;
  /** Only the items that link to a support article (a step that checks those articles). */
  onlyLinked?: boolean;
}): Promise<{ items: ChecklistItem[]; fromSource: boolean; bookNotes?: ChecklistItem[]; bookTerms?: TermItem[] } | null> {
  const { session, ctx, kind, pmConfig, board } = params;
  const book = (ctx.book || ctx.projectId || "").toUpperCase();
  const chapter = ctx.chapter;
  const pkg = resolveSourcePackage(board?.settings);
  let raw: string | null = null;
  let fromSource = false;
  if (kind === "palabras") {
    // The list of key terms comes with the source package.
    raw = await readRaw(session, pkg.owner, pkg.twl, `twl_${book}.tsv`);
  } else {
    // The team's own notes or questions as they stand now: the group draft of that work, or what is published.
    raw = (await readTeamHelps({ session, ctx, pmConfig, board, kind }))?.text ?? null;
    if (!raw && kind === "notas") {
      raw = await readRaw(session, pkg.owner, pkg.tn, helpsTsvFilename("notas", book));
      fromSource = Boolean(raw);
    }
    if (!raw && kind === "preguntas") {
      // The questions repository sits beside the notes one: `en_tn` → `en_tq`.
      raw = await readRaw(session, pkg.owner, pkg.tn.replace(/_tn$/, "_tq"), helpsTsvFilename("preguntas", book));
      fromSource = Boolean(raw);
    }
  }
  if (!raw) return null;
  const rows = parseTsvTable(raw).rows;
  const assigned = assignedHelpIds(ctx, kind);

  const range = portionRange(ctx.ref || "", chapter);
  const whole = !/:/.test(ctx.ref || "");
  const inRange = (verse: number) => whole || !range || (verse >= range.from && verse <= range.to);

  let items: ChecklistItem[] = [];
  let bookNotes: ChecklistItem[] | undefined;
  let bookTerms: TermItem[] | undefined;
  if (kind === "notas") {
    const noteItems = (inChapter: number) => parseNoteRows(rows, inChapter).map((note) => ({ id: note.id, chapter: note.chapter, verse: note.verse, title: "", body: note.note, quote: note.quote, occurrence: note.occurrence, supportRef: note.supportRef }));
    items = noteItems(chapter).filter(note => !assigned || assigned.has(note.id));
    const chapters = new Set(rows.map((row) => parseInt((row.Reference ?? row.reference ?? "").split(":")[0] ?? "", 10)).filter((n) => n > 0));
    bookNotes = [...chapters].sort((a, b) => a - b).flatMap(noteItems);
  } else if (kind === "palabras") {
    bookTerms = parseTermRows(rows);
    items = bookTerms.filter((term) => term.chapter === chapter).map((term) => ({ id: term.id, chapter: term.chapter, verse: term.verse, title: term.termSlug, body: "", quote: term.quote, occurrence: term.occurrence, supportRef: `${term.termKind}/${term.termSlug}` }));
  } else {
    for (const row of rows) {
      const match = /^(\d+):(\d+)(?:\s*[-–]\s*(\d+))?/.exec((row.Reference ?? row.reference ?? "").trim());
      const id = (row.ID ?? row.Id ?? row.id ?? "").trim();
      if (!match || !id || Number(match[1]) !== chapter || (assigned && !assigned.has(id))) continue;
      const to = Number(match[3] ?? 0);
      items.push({ id, chapter, verse: Number(match[2]), ...(to > Number(match[2]) ? { verseTo: to } : {}), title: (row.Question ?? row.question ?? "").trim(), body: (row.Response ?? row.response ?? "").trim() });
    }
  }
  return { items: items.filter((item) => inRange(item.verse) && (!params.onlyLinked || Boolean(item.supportRef))).sort((a, b) => a.verse - b.verse), fromSource, ...(bookNotes ? { bookNotes } : {}), ...(bookTerms ? { bookTerms } : {}) };
}

export async function loadChecklist(params: {
  session: GtSession;
  ctx: SolverLaunchContext;
  kind: ChecklistKind;
  texts: ChecklistText[];
  /** Only the items that link to a support article (a step that checks those articles). */
  onlyLinked?: boolean;
}): Promise<ChecklistData> {
  const { session, ctx, kind } = params;
  const book = (ctx.book || ctx.projectId || "").toUpperCase();
  const chapter = ctx.chapter;
  if (!book || !chapter) throw new Error("Falta el libro o el capítulo en la tarea.");
  const [pmConfig, board] = await Promise.all([
    ctx.pmOrg ? loadPmConfig(session, ctx.pmOrg).catch(() => DEFAULT_PM_CONFIG) : Promise.resolve(DEFAULT_PM_CONFIG),
    loadAssignmentsFromDcs(session, ctx.pmOrg, ctx.lang, ctx.projectId, ctx.contentOrg).catch(() => null),
  ]);
  const task = board?.teams.find((t) => t.id === ctx.taskId) ?? null;
  // Opened to try it, a step may be one the process has now and this project does not (see `shippedStepsMissing`).
  const step = task?.steps?.find((s) => s.id === ctx.stepId) ?? (ctx.lab && task ? shippedStepsMissing(task).find((s) => s.id === ctx.stepId) : undefined) ?? null;

  // The helps live in the content organization.
  const helps = resolveHelpsTarget({ ...ctx, resource: kind === "palabras" ? "palabras" : kind }, pmConfig);
  if ("error" in helps) throw new Error(helps.error);
  const read = await loadUnitItems({ session, ctx, kind, pmConfig, board, onlyLinked: params.onlyLinked });
  if (!read) throw new Error(`No se pudo leer ${kind === "palabras" ? "la lista de palabras clave" : kind === "notas" ? "las notas" : "las preguntas"} de este libro.`);
  const { items, fromSource, bookNotes, bookTerms } = read;

  const texts: ChecklistData["texts"] = {};
  await Promise.all(
    params.texts.map(async (resource) => {
      const text = await loadText(session, ctx, resource, board, pmConfig);
      if (text) texts[resource] = text;
    }),
  );

  // The quote of a note or a term is found in the original, word and occurrence, and not guessed from the
  // alignment: guessed, «el rey» of a quote marked every «rey» of the verse (16 October).
  const originalRef = kind !== "preguntas" ? originalTextRef(book) : null;
  const [original, inventory] = await Promise.all([
    originalRef ? readRaw(session, originalRef.owner, originalRef.repo, originalRef.filepath) : Promise.resolve(null),
    ctx.pmOrg ? loadInventoryFromDcs(session, ctx.pmOrg, ctx.lang, book).catch(() => null) : Promise.resolve(null),
  ]);
  const portions = inventory?.portions.map((portion) => ({ id: portion.id, ref: portion.ref }));
  // Only the items of the subtask's own sections: a stretch of a split chapter carries no verses in its title.
  const own = portions ? inSections(items, sectionsOf(ctx.portionIds ?? [], chapter, portions, items)) : items;
  const articleHomes = bookTerms && own.length && step?.checklist?.some(q => q.per === "article") && !(ctx.lab && !ctx.labAllowWrite)
    ? await readArticleOwners(session, ctx, bookTerms, helps, portions) : undefined;
  if (articleHomes) for (const item of own) ownerFor(articleHomes, wordPath(item.supportRef) ?? "");
  return { book, chapter, kind, items: own, fromSource, ...(bookNotes ? { bookNotes } : {}), ...(bookTerms ? { bookTerms } : {}), articleHomes, ...(portions ? { portions } : {}), original, pmConfig, texts, target: { owner: helps.owner, repo: helps.repo }, levelBook: pmConfig, board, task, step };
}
