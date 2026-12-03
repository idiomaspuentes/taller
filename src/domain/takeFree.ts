/**
 * Taking a subtarea nobody holds. Door43 cannot add an assignee «only if there is none», so taking it reads it just
 * before (`beforeTake`), and looks again at what the write answered (`afterTake`). Of two who pressed in the same
 * second, the first to write is answered with only themselves and keeps it; the other sees both and steps back. Each
 * decides from its own answer, so a rule that let the second keep it (by name, say) would leave both holding it. When
 * the writes cross so that each answer shows both, both step back: the last write leaves one of them, or nobody.
 * `claimIssue` reads once more after stepping back and says what Door43 holds then. Never two.
 */

/** Somebody else already holds the subtarea: nothing was written, or what was written was taken back. */
export class AlreadyTakenError extends Error {
  readonly holder: string;
  constructor(holder: string) {
    super(`Already taken by ${holder}`);
    this.name = "AlreadyTakenError";
    this.holder = holder;
  }
}

export function isAlreadyTaken(err: unknown): err is AlreadyTakenError {
  return err instanceof AlreadyTakenError || (Boolean(err) && (err as { name?: unknown }).name === "AlreadyTakenError");
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Read just before: `take` when nobody holds it, `mine` when the person already does, else who holds it. */
export function beforeTake(assignees: string[], me: string): { kind: "take" } | { kind: "mine" } | { kind: "taken"; holder: string } {
  if (assignees.some((login) => same(login, me))) return { kind: "mine" };
  if (assignees.length) return { kind: "taken", holder: assignees[0] };
  return { kind: "take" };
}

/** What the write answered: `kept` when the person holds it alone, else who else is there (the person steps back). */
export function afterTake(assignees: string[], me: string): { kind: "kept" } | { kind: "stepBack"; holder: string; rest: string[] } {
  const others = assignees.filter((login) => !same(login, me));
  return others.length ? { kind: "stepBack", holder: others[0], rest: others } : { kind: "kept" };
}
