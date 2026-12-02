/**
 * «Continúa donde lo dejaste» (Abel, 2 December 2026): the one task a person left unfinished, and the address that
 * opens it for whoever is signed in (`#/seguir`). The daily notice opens that address; so can a shortcut or a link.
 *
 * Door43 keeps no record of who opened what and when (the progress marks only steps done), so the app keeps it:
 * each time a tool of a subtarea opens, on this device and with the push Worker, so that a task left on the
 * computer is the one the phone opens. Whether that task is still the person's to go on with is asked of «Mis
 * tareas» read at that moment, never of what was kept: it may have been handed in, closed or taken back since.
 *
 * Pure: shared by the app and its tests.
 */
import { opensTheTask, type BoardCard } from "./myTasksBoard";
import type { LastOpened } from "./lastOpened";

export { cleanOpened, latestOpened, type LastOpened } from "./lastOpened";

type Card = Pick<BoardCard, "issue" | "action" | "group">;

const touched = (card: Card) => Date.parse(card.issue.updated_at ?? "") || 0;

/**
 * The card `#/seguir` opens, of those that are the person's move in «Mis tareas» (`boardSections(board).mine`):
 * - the task opened last, if its button still opens it (begins, goes on, hands in);
 * - else the task already under way («Seguir…») touched most recently;
 * - else none: «Mis tareas» itself. A task not begun is not «where it was left».
 */
export function continueTarget<T extends Card>(mine: readonly T[], last: LastOpened | null): T | null {
  const open = mine.filter((card) => card.group !== "done");
  if (last) {
    const card = open.find((c) => c.issue.number === last.issue);
    if (card && opensTheTask(card.action)) return card;
  }
  const going = open.filter((card) => card.action.kind === "continue");
  return going.length ? [...going].sort((a, b) => touched(b) - touched(a))[0] : null;
}
