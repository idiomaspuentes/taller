/**
 * The subtarea whose tool was just closed: «Mis tareas» is shown at its card instead of at the top of the list.
 * Whoever comes back from a tool comes back to what they were doing, and after a step is completed, what follows
 * is said on that card. Kept in memory for the one return: a reload starts at the top, as any first visit.
 *
 * A tool may also say what it left to do on the way back (`then`): a draft was just finished, so the list offers
 * the next passage; or the author asked to hand the text to the group, so the list hands it in (one place does).
 * Lost with a reload too: the card then reads «Falta entregar» first in «En curso», so nothing is hidden.
 *
 * A tool opened from «Mi trabajo» goes back there (Abel, 2 December 2026: «no creo que deba redirigirse a mis tareas
 * nunca»), unless it left something to do that only «Mis tareas» does.
 */
export type ReturnThen = "finished" | "deliver";

/** The screens a tool is opened from. */
export type OpenedFrom = "mis-tareas" | "mi-trabajo";

let pending: number | null = null;
let then: { issue: number; then: ReturnThen; at: number } | null = null;
let carried: ReturnThen | undefined;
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

export function rememberReturnTo(issueNumber: number, at = Date.now()): void {
  pending = issueNumber > 0 ? issueNumber : null;
  // Only a word of this same subtarea, said just now, comes along; any other is forgotten here.
  carried = then && then.issue === pending && at - then.at <= FRESH_MS ? then.then : undefined;
  then = null;
}

/** The subtarea to come back to, and what its tool left to do, once: asking forgets both. */
export function takeReturnTo(): { issue: number; then?: ReturnThen } | null {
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

/** Out of a tool some other way than its «Cerrar», or one opened in another window: nothing to go back to. */
export function forgetOpenedFrom(): void {
  from = null;
}

/**
 * Where a tool goes as it closes: back to «Mi trabajo» when it was opened there, and to «Mis tareas» (at its card)
 * otherwise, or when it left a word for the list (`markThen`), which only that list acts on. Asking forgets it.
 */
export function returnFromTool(issueNumber: number, at = Date.now()): OpenedFrom {
  const opened = from;
  from = null;
  const word = Boolean(then && then.issue === issueNumber && at - then.at <= FRESH_MS);
  if (issueNumber > 0 && opened?.issue === issueNumber && opened.screen === "mi-trabajo" && !word) {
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
