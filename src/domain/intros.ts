/**
 * The introductions of the notes: the book's (`front:intro`) and each chapter's (`3:intro`).
 *
 * The book's preparation gives a chapter's introduction to the first passage of that chapter, and the book's to the
 * first passage of the book (`prep/inventory.ts`). An introduction is pages long, so in a project with
 * `settings.introsApart` each one is a subtarea of its own (Abel, 3 December): the plan lays it out apart
 * (`workOrder.ts`), the passage that carries it no longer shows it, and the tools of that subtarea show it alone. It
 * keeps the chapter of the passage that carries it: it opens, waits and holds as that chapter's notes do. The kind of
 * an introduction is read from its reference, which is how the notes are written; nothing here is of one process.
 */
import { itemKey, parseItemKey, parseTaskItemId, taskItemId } from "./assignment";
import type { InventoryDoc, InventoryTask, Portion, ProjectSettings } from "./types";

export type IntroKind = { kind: "book" } | { kind: "chapter"; chapter: number };

/** `front:intro` is the introduction of the book, `3:intro` that of chapter 3; anything else is none. */
export function introOf(ref: string | undefined): IntroKind | null {
  // A plan written by hand (or an old one) may carry items with no reference: they are not introductions.
  const match = (ref ?? "").trim().toLowerCase().match(/^(front|\d+):intro$/);
  if (!match) return null;
  return match[1] === "front" ? { kind: "book" } : { kind: "chapter", chapter: Number(match[1]) };
}

/** Whether the project gives each introduction a subtarea of its own. */
export function introsApart(settings: ProjectSettings | undefined | null): boolean {
  return settings?.introsApart === true;
}

/** The introductions that stay with their passage although the project lays them apart (`settings.introsKept`). */
export function introsKept(settings: ProjectSettings | undefined | null): Set<string> {
  return new Set(introsApart(settings) ? (settings?.introsKept ?? []) : []);
}

/** How a project lays out its introductions, as the tools that show a passage's notes need it. */
export function introOptions(settings: ProjectSettings | undefined | null): { introsApart: boolean; introsKept: Set<string> } {
  return { introsApart: introsApart(settings), introsKept: introsKept(settings) };
}

/** The introductions the plan gave to a passage: the book's first, then its chapter's. */
export function introsOfPortion(portion: Pick<Portion, "notasItems">): InventoryTask[] {
  const found = (portion.notasItems ?? []).filter((item) => introOf(item.ref));
  return found.sort((a, b) => Number(introOf(b.ref)?.kind === "book") - Number(introOf(a.ref)?.kind === "book"));
}

/** What a subtarea of one introduction lists as its work. */
export function introItemKey(id: string): string {
  return itemKey("tarea", taskItemId("notas", id));
}

/** The id of the note a work item of the plan is, when it is one (`tarea:notas:k2y2`, or `notas:k2y2`). */
function noteIdOf(itemId: string): string | null {
  const parsed = parseItemKey(itemId);
  const task = parseTaskItemId(parsed?.type === "tarea" ? parsed.id : itemId);
  return task?.resource === "notas" ? task.id : null;
}

/** Every introduction of the book's plan, by the id of its note. */
function introsById(inventory: InventoryDoc): Map<string, InventoryTask> {
  const out = new Map<string, InventoryTask>();
  for (const portion of inventory.portions) for (const item of introsOfPortion(portion)) out.set(item.id, item);
  return out;
}

/** The introduction a work item of the plan is, if it is one. */
export function introOfItem(itemId: string, inventory: InventoryDoc): InventoryTask | null {
  const id = noteIdOf(itemId);
  return id ? (introsById(inventory).get(id) ?? null) : null;
}

/**
 * The ids of the notes a subtarea of introductions is about, when that is all it is about; `null` for any other
 * subtarea. Its passage is only where its chapter comes from: the notes of that passage are not its work.
 */
export function introOnlyIds(ctx: { resource?: string; itemIds: string[] }, inventory: InventoryDoc | null): Set<string> | null {
  if (!inventory || ctx.resource !== "notas" || !ctx.itemIds.length) return null;
  const intros = introsById(inventory);
  const ids = ctx.itemIds.map(noteIdOf);
  if (!ids.every((id): id is string => Boolean(id && intros.has(id)))) return null;
  return new Set(ids);
}

/** The ids of every introduction of the book's plan: what a passage does not show when they are apart. */
export function introIds(inventory: InventoryDoc): Set<string> {
  return new Set(introsById(inventory).keys());
}

/** What a subtarea of an introduction is called. The domain writes it in Spanish; `glossary.pt.json` translates it. */
export function introName(ref: string): string {
  const intro = introOf(ref);
  if (!intro) return ref;
  return intro.kind === "book" ? "Introducción al libro" : `Introducción al capítulo ${intro.chapter}`;
}

/**
 * Which introduction a subtarea is about, read from the place its title names («Introducción al capítulo 2 · Notas»,
 * as `introName` writes it): where it goes among the passages of its book.
 */
export function introOfPlace(place: string): IntroKind | null {
  const head = place.split("·")[0]?.trim() ?? "";
  if (head === "Introducción al libro") return { kind: "book" };
  const chapter = /^Introducción al capítulo (\d+)$/.exec(head);
  return chapter ? { kind: "chapter", chapter: Number(chapter[1]) } : null;
}
