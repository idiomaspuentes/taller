/**
 * Which notes (or questions) of a review need attention, and how the whole review stands.
 *
 * A review of helps is read one help at a time. Coming back to it (the author reading what was asked, the reviewer
 * checking the correction) meant going through every help, the ones approved with nothing said included. The ones
 * with something asked are now a group of their own, and the screen goes through that group only, if so chosen.
 * Pure: the screen gives what it knows (the open comments, what changed since the draft went back).
 */
import type { HelpEntry } from "./helpTexts";

export type AskedGroup = {
  /** The entries in the group, in the order of the draft. */
  ids: string[];
  /** Of those, the ones changed since the draft went back without anything asked there. */
  alsoChanged: Set<string>;
};

/**
 * The entries with something asked: an open comment about them, or (in a second round) a change since the draft went
 * back. `kept` are the ones already in the group in this visit: a comment given as resolved does not take its help out
 * from under the finger.
 */
export function askedGroup(entries: HelpEntry[], openAt: ReadonlySet<string>, changed: ReadonlySet<string>, kept: ReadonlySet<string> = new Set()): AskedGroup {
  const ids = entries.filter((entry) => openAt.has(entry.id) || changed.has(entry.id) || kept.has(entry.id)).map((entry) => entry.id);
  const alsoChanged = new Set(ids.filter((id) => changed.has(id) && !openAt.has(id) && !kept.has(id)));
  return { ids, alsoChanged };
}

/** The entries a person goes through: the group, when it is chosen and has any; else all. */
export function shownEntries(entries: HelpEntry[], group: AskedGroup, onlyAsked: boolean): HelpEntry[] {
  if (!onlyAsked || !group.ids.length) return entries;
  const ids = new Set(group.ids);
  return entries.filter((entry) => ids.has(entry.id));
}

export type ReviewTally = {
  total: number;
  /** Seen or marked, with nothing asked. */
  fine: number;
  asked: number;
  /** Neither seen in this visit nor marked as reviewed, with nothing asked. */
  unseen: string[];
};

/** How the whole review stands: what the decision at its end is about. */
export function reviewTally(entries: HelpEntry[], askedIds: readonly string[], seen: ReadonlySet<string>): ReviewTally {
  const asked = new Set(askedIds);
  const unseen = entries.filter((entry) => !asked.has(entry.id) && !seen.has(entry.id)).map((entry) => entry.id);
  const askedCount = entries.filter((entry) => asked.has(entry.id)).length;
  return { total: entries.length, asked: askedCount, fine: entries.length - askedCount - unseen.length, unseen };
}
