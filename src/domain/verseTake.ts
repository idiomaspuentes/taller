import type { ReviewDecision } from "./reviewRound";

/**
 * «Lo tomo» in a shared step: who is aligning a verse.
 *
 * Each take says from whom it was taken, as the screen showed it (nobody, or the person who had it). Two people who
 * took a free verse almost at once each wrote their take; the one written first keeps it, and the other, which did
 * not know about it, does not count. A take from somebody who no longer had it (a third person got there first)
 * does not count either. A take written before takes said this (no note) wins as it always did: the latest.
 *
 * A take is a reservation (Abel, 4 December 2026): it lasts `TAKE_HOURS` from the last time its owner took it again.
 * Asked with `now`, a reservation older than that is nobody's, and the next take of the verse counts whatever it
 * says it was taken from.
 */

/** The note given back: the verse is free again. */
export const RELEASED = "released";
const PREFIX = "took-from:";

/** How long a verse stays with whoever was given it, if they do not open it again. */
export const TAKE_HOURS = 24;
const TAKE_MS = TAKE_HOURS * 3_600_000;

/** The note of a take: from whom it was taken, as the screen showed it ("" when nobody had it). */
export function takeNote(seenOwner: string): string {
  return `${PREFIX}${seenOwner.trim().toLowerCase()}`;
}

/** Who has the verse now ("" when nobody) and since when they last took it (ms; 0 when nobody). */
export function verseTake(decisions: ReviewDecision[], itemId: string, now?: number): { owner: string; since: number } {
  const takes = decisions.filter((d) => d.itemId === itemId).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  let owner = "";
  let since = 0;
  /** Whose reservation ran out: a take from them, as the screen still showed it, is a take of a free verse. */
  let lapsed = "";
  const expired = (at: number) => now !== undefined && Boolean(owner) && at - since > TAKE_MS;
  for (const d of takes) {
    const at = Date.parse(d.timestamp);
    if (expired(at)) {
      lapsed = owner;
      owner = "";
      since = 0;
    }
    const who = d.reviewer.trim().toLowerCase();
    if (d.note === RELEASED) {
      if (who === owner) {
        owner = "";
        since = 0;
      }
      continue;
    }
    if (d.note?.startsWith(PREFIX)) {
      const from = d.note.slice(PREFIX.length);
      if (who === owner || from === owner || (!owner && from === lapsed)) {
        owner = who;
        since = at;
        lapsed = "";
      }
      continue;
    }
    owner = who;
    since = at;
  }
  if (now !== undefined && expired(now)) return { owner: "", since: 0 };
  return { owner, since };
}

/** Who has the verse now, from every take and release of it ("" when nobody). With `now`, a lapsed reservation is nobody's. */
export function verseOwner(decisions: ReviewDecision[], itemId: string, now?: number): string {
  return verseTake(decisions, itemId, now).owner;
}

/** Who had the verse last, lapsed or not: the one it is offered back to first when it is free. */
export function lastTaker(decisions: ReviewDecision[], itemId: string): string {
  return verseOwner(decisions, itemId);
}
