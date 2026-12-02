/**
 * The subtarea whose tool was just closed: «Mis tareas» is shown at its card instead of at the top of the list.
 * Whoever comes back from a tool comes back to what they were doing, and after a step is completed, what follows
 * is said on that card. Kept in memory for the one return: a reload starts at the top, as any first visit.
 *
 * A tool may also say what it left to do on the way back (`then`): a draft was just finished, so the list offers
 * the next passage; or the author asked to hand the text to the group, so the list hands it in (one place does).
 * Lost with a reload too: the card then reads «Falta entregar» first in «En curso», so nothing is hidden.
 *
 * «Mi trabajo» asks for its button to be pressed (`open`): a task still open is entered from there as from its card
 * (Abel, 1 December 2026), through the same window, seat and tool the card's button gives.
 */
export type ReturnThen = "finished" | "deliver" | "open";

let pending: number | null = null;
let then: { issue: number; then: ReturnThen; at: number } | null = null;
let carried: ReturnThen | undefined;
let carriedAt = 0;

/**
 * A word is kept only for the return that follows it at once: a tool says it right as it closes. One that closed
 * some other way (its own window, the Lab) leaves it behind, and a later plain «Volver» must not hand anything in.
 */
const FRESH_MS = 2000;

/**
 * How long «Mi trabajo» waits for its button to be pressed: «Mis tareas» reads its list in seconds. Touched and left
 * for another tab, it must not open a tool by itself an hour later.
 */
const OPEN_MS = 60_000;

/** Said by a tool at the very moment it closes to go back to the list, never before something that may open another tool. */
export function markThen(issueNumber: number, what: ReturnThen, at = Date.now()): void {
  then = issueNumber > 0 ? { issue: issueNumber, then: what, at } : null;
}

export function rememberReturnTo(issueNumber: number, at = Date.now()): void {
  pending = issueNumber > 0 ? issueNumber : null;
  // Only a word of this same subtarea, said just now, comes along; any other is forgotten here.
  carried = then && then.issue === pending && at - then.at <= FRESH_MS ? then.then : undefined;
  carriedAt = at;
  then = null;
}

/** The subtarea to come back to, and what its tool left to do, once: asking forgets both. */
export function takeReturnTo(at = Date.now()): { issue: number; then?: ReturnThen } | null {
  const issue = pending;
  const what = carried === "open" && at - carriedAt > OPEN_MS ? undefined : carried;
  pending = null;
  carried = undefined;
  return issue ? { issue, ...(what ? { then: what } : {}) } : null;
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
