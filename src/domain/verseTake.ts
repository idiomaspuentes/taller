import type { ReviewDecision } from "./reviewRound";

/**
 * «Lo tomo» in a shared step: who is aligning a verse.
 *
 * Each take says from whom it was taken, as the screen showed it (nobody, or the person who had it). Two people who
 * took a free verse almost at once each wrote their take; the one written first keeps it, and the other, which did
 * not know about it, does not count. A take from somebody who no longer had it (a third person got there first)
 * does not count either. A take written before takes said this (no note) wins as it always did: the latest.
 */

/** The note given back: the verse is free again. */
export const RELEASED = "released";
const PREFIX = "took-from:";

/** The note of a take: from whom it was taken, as the screen showed it ("" when nobody had it). */
export function takeNote(seenOwner: string): string {
  return `${PREFIX}${seenOwner.trim().toLowerCase()}`;
}

/** Who has the verse now, from every take and release of it ("" when nobody). */
export function verseOwner(decisions: ReviewDecision[], itemId: string): string {
  const takes = decisions.filter((d) => d.itemId === itemId).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  let owner = "";
  for (const d of takes) {
    const who = d.reviewer.trim().toLowerCase();
    if (d.note === RELEASED) {
      if (who === owner) owner = "";
      continue;
    }
    if (d.note?.startsWith(PREFIX)) {
      if (who === owner || d.note.slice(PREFIX.length) === owner) owner = who;
      continue;
    }
    owner = who;
  }
  return owner;
}
