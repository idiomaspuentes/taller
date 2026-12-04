/**
 * The subtarea whose tool was just closed: «Mis tareas» is shown at its card instead of at the top of the list.
 * Whoever comes back from a tool comes back to what they were doing, and after a step is completed, what follows
 * is said on that card. Kept in memory for the one return: a reload starts at the top, as any first visit.
 *
 * A tool may also say what it left to do on the way back (`then`): a draft was just finished, so the list says so
 * where its card was and shows the next passage; or the author asked to hand the text to the group, so the list hands it in (one place does).
 * Lost with a reload too: the card then reads «Falta entregar» first in «En curso», so nothing is hidden.
 *
 * A tool opened from «Mi trabajo» goes back there (Abel, 2 December 2026: «no creo que deba redirigirse a mis tareas
 * nunca»), and «Mi trabajo» does what it left to do, as the list does.
 */
export type ReturnThen = "finished" | "deliver";

/** The screens a tool is opened from. */
export type OpenedFrom = "mis-tareas" | "mi-trabajo";

let pending: number | null = null;
let then: { issue: number; then: ReturnThen; at: number } | null = null;
let carried: ReturnThen | undefined;
let carriedFor: OpenedFrom = "mis-tareas";
let from: { issue: number; screen: OpenedFrom } | null = null;

/**
 * A word is kept only for the return that follows it at once: a tool says it right as it closes. One that closed
 * some other way (its own window, the Lab) leaves it behind, and a later plain «Volver» must not hand anything in.
 */
const FRESH_MS = 2000;

/** Said by a tool at the very moment it closes to go back to the list, never before something that may open another tool. */
export function markThen(issueNumber: number, what: ReturnThen, at = Date.now()): void {
  then = issueNumber > 0 ? { issue: issueNumber, then: what, at } : null;
}

/** `screen`: the one the tool goes back to, the only one that acts on what it left to do. */
export function rememberReturnTo(issueNumber: number, at = Date.now(), screen: OpenedFrom = "mis-tareas"): void {
  pending = issueNumber > 0 ? issueNumber : null;
  // Only a word of this same subtarea, said just now, comes along; any other is forgotten here.
  carried = then && then.issue === pending && at - then.at <= FRESH_MS ? then.then : undefined;
  carriedFor = screen;
  then = null;
}

/**
 * The subtarea to come back to, and what its tool left to do, once: asking forgets both. Only for the screen it went
 * back to: a word for «Mis tareas» is not handed in by «Mi trabajo» when the person goes there first, nor the reverse.
 */
export function takeReturnTo(screen: OpenedFrom = "mis-tareas"): { issue: number; then?: ReturnThen } | null {
  if (pending && carriedFor !== screen) return null;
  const issue = pending;
  const what = carried;
  pending = null;
  carried = undefined;
  return issue ? { issue, ...(what ? { then: what } : {}) } : null;
}

/** Noted as a subtarea's tool opens: the screen it was opened from, which its «Cerrar» goes back to. */
export function noteOpenedFrom(issueNumber: number, screen: OpenedFrom): void {
  from = issueNumber > 0 ? { issue: issueNumber, screen } : null;
}

/** The screen the open tool goes back to, for its button to name it («Volver a mi trabajo»); asking forgets nothing. */
export function openedFromScreen(): OpenedFrom {
  return from?.screen ?? "mis-tareas";
}

/**
 * A tool is on screen for a subtarea: one of another subtarea (a tool that opens the next one) goes back as any
 * other, so its button and its «Cerrar» say and do the same.
 */
export function toolShownFor(issueNumber: number): void {
  if (from && from.issue !== issueNumber) from = null;
}

/** Out of a tool some other way than its «Cerrar», or one opened in another window: nothing to go back to. */
export function forgetOpenedFrom(): void {
  from = null;
}

/**
 * Where a tool goes as it closes: back to «Mi trabajo» when it was opened there, and to «Mis tareas» (at its card)
 * otherwise. The word it left (`markThen`) goes along to either, which acts on it (Abel, 2 December 2026: «Mi
 * trabajo» too, so nothing ever goes through «Mis tareas»). Asking forgets where it was opened.
 */
export function returnFromTool(issueNumber: number, at = Date.now()): OpenedFrom {
  const opened = from;
  from = null;
  if (issueNumber > 0 && opened?.issue === issueNumber && opened.screen === "mi-trabajo") {
    const word = Boolean(then && then.issue === issueNumber && at - then.at <= FRESH_MS);
    // Only a word is kept, for «Mi trabajo» alone: with none, nothing is left for «Mis tareas» to find on its next visit.
    if (word) rememberReturnTo(issueNumber, at, "mi-trabajo");
    then = null;
    return "mi-trabajo";
  }
  if (issueNumber > 0) rememberReturnTo(issueNumber, at);
  return "mis-tareas";
}

/**
 * `#/seguir` was opened (the daily notice, a shortcut): «Mis tareas» is to open the task left unfinished, once it has
 * read what is the person's now (`domain/continueTask.ts`). Kept for a minute: a list that takes longer, or a
 * person who went elsewhere meanwhile, must not be taken into a tool later by surprise.
 */
let continueAt = 0;
const CONTINUE_MS = 60_000;

export function askContinue(at = Date.now()): void {
  continueAt = at;
}

/** Whether `#/seguir` is waiting to be answered. */
export const continueAsked = (at = Date.now()): boolean => continueAt > 0 && at - continueAt <= CONTINUE_MS;

/** Answered (or given up): asking again needs `#/seguir` again. */
export function doneContinue(): void {
  continueAt = 0;
}
