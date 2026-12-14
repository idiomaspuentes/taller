/**
 * What is still to write in a draft of the Bible text when its translator says it is finished. «Terminé el
 * borrador» was offered as soon as one verse had text, and asked nothing: a translator of Nehemiah who was only
 * looking for a way to save handed in one verse of three (8 November 2026). Pure.
 */

import { textLines, type VerseSlotEdit } from "./usfmEdit";

/** Compare only like-for-like verses. Empty drafts already have their own finish prompt. */
export function shorterVerses(drafts: VerseSlotEdit[], source: VerseSlotEdit[]) {
  const counts = new Map<number, number>();
  for (const row of source) {
    if (row.from !== row.to) continue;
    const count = textLines(row.text).length;
    if (count > 1) counts.set(row.from, count);
  }
  const differences = new Map<number, { source: number; draft: number }>();
  for (const row of drafts) {
    const expected = counts.get(row.from);
    if (!expected || row.from !== row.to) continue;
    const written = textLines(row.text).length;
    if (written && written < expected) differences.set(row.from, { source: expected, draft: written });
  }
  return differences;
}

/** How many rows of the passage have no text yet, and the first of them (by its first verse). */
export function versesLeft(drafts: { from: number; to: number; text: string }[]): { count: number; first: number | undefined } {
  const empty = drafts.filter((row) => !row.text.trim());
  return { count: empty.length, first: empty[0]?.from };
}
