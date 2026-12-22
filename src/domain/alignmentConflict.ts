import { normalizeWordForAlignmentMatch } from "@usfm-tools/editor-core";
import type { AlignmentGroup } from "@usfm-tools/types";
import type { ProposalFile } from "./alignmentDecision";
import { withoutPunctuation } from "./alignmentKeep";
import { currentVersion, flatText } from "./verseCorrection";
import { groupsAfterTextEdit, tokensFromText } from "./verseEditView";

const wordOf = (surface: string) => normalizeWordForAlignmentMatch(surface) || surface;
const key = (word: string, occurrence: number) => JSON.stringify([word, occurrence]);

/** Length of the longest common subsequence for each pair of prefixes. */
function lengths(a: string[], b: string[]): number[][] {
  const rows = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1).fill(0));
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      rows[i + 1][j + 1] = a[i] === b[j] ? 1 + rows[i][j] : Math.max(rows[i][j + 1], rows[i + 1][j]);
    }
  }
  return rows;
}

/** Only pairs shared by every optimal match are safe to carry across a text edit. */
function stablePairs(a: string[], b: string[]): Map<number, number> {
  const prefix = lengths(a, b);
  const suffix = lengths([...a].reverse(), [...b].reverse());
  const total = prefix[a.length][b.length];
  const ranks = new Map<number, [number, number] | null>();
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      const rank = prefix[i][j];
      if (a[i] !== b[j] || rank + 1 + suffix[a.length - i - 1][b.length - j - 1] !== total) continue;
      // Each optimal match has exactly one pair at this rank. A second candidate makes both unsafe.
      ranks.set(rank, ranks.has(rank) ? null : [i, j]);
    }
  }
  const pairs = new Map<number, number>();
  for (const pair of ranks.values()) if (pair) pairs.set(...pair);
  return pairs;
}

type Box = { group: AlignmentGroup; members: string[] };

function indexGroups(groups: AlignmentGroup[], positions: Map<string, string>): Map<string, Box> | null {
  const boxes = new Map<string, Box>();
  const used = new Set<string>();
  for (const group of groups) {
    if (!group.sources.length || !group.targets.length) return null;
    const members: string[] = [];
    for (const source of group.sources) {
      if (!source.content || !Number.isInteger(source.occurrence) || source.occurrence < 1) return null;
      members.push("source:" + key(source.content, source.occurrence));
    }
    for (const target of group.targets) {
      const position = positions.get(key(wordOf(target.word), target.occurrence));
      if (!position) return null;
      members.push(position);
    }
    for (const member of members) {
      if (used.has(member)) return null;
      used.add(member);
    }
    boxes.set(JSON.stringify(members.sort()), { group, members });
  }
  return boxes;
}

function difference(a: Map<string, Box>, b: Map<string, Box>): Box[] {
  return [...a].filter(([id]) => !b.has(id)).map(([, box]) => box);
}

/** Both alignment snapshots refer to the old draft. The correction owns its edited boxes on the new draft. */
export function mergeCorrectionLinks(correction: ProposalFile, base: AlignmentGroup[], latest: AlignmentGroup[]): AlignmentGroup[] | null {
  const version = currentVersion(correction);
  const oldText = flatText(version.oldText);
  const newText = flatText(version.newText);
  if (!oldText || !newText) return null;

  const oldWords = tokensFromText(oldText, "");
  const newWords = tokensFromText(newText, "");
  const pairs = stablePairs(oldWords.map((w) => wordOf(w.surface)), newWords.map((w) => wordOf(w.surface)));
  const before = new Map<string, string>();
  const after = new Map<string, string>();
  oldWords.forEach((w, i) => {
    const j = pairs.get(i);
    before.set(key(wordOf(w.surface), w.occurrence), j === undefined ? "lost:" + i : "draft:" + j);
  });
  newWords.forEach((w, j) => after.set(key(wordOf(w.surface), w.occurrence), "draft:" + j));

  const carry = (groups: AlignmentGroup[]) => withoutPunctuation(groupsAfterTextEdit(groups, oldText, newText));
  const original = indexGroups(base, before);
  const accepted = indexGroups(latest, before);
  const edited = indexGroups(correction.proposed ?? carry(base), after);
  if (!original || !accepted || !edited) return null;

  // Include both halves of each change: a split, deletion or reassignment also claims the old box.
  const protectedWords = new Set([...difference(original, edited), ...difference(edited, original)].flatMap((box) => box.members));
  const removed = difference(original, accepted);
  const added = difference(accepted, original);
  for (const box of [...removed, ...added]) {
    if (box.members.some((word) => word.startsWith("lost:") || protectedWords.has(word))) return null;
  }

  const kept = [...edited].filter(([id]) => !original.has(id) || accepted.has(id)).map(([, box]) => box.group);
  const moved = indexGroups(carry(added.map((box) => box.group)), after);
  if (!moved || moved.size !== added.length || difference(moved, accepted).length) return null;
  return [...kept, ...[...moved.values()].map((box) => box.group)];
}

export function alignmentConflict(correction: ProposalFile, base: AlignmentGroup[], proposed: AlignmentGroup[]): boolean {
  return mergeCorrectionLinks(correction, base, proposed) === null;
}

// A pending text edit affects a particular ballot option, not the whole conversation.
export function pendingAlignmentChoices(fix: ProposalFile, base: AlignmentGroup[], options: {choice:string; groups:AlignmentGroup[]}[]) {
  const proposals = options.filter(o => o.choice !== "current");
  const conflicts = (groups: AlignmentGroup[]) => alignmentConflict(fix, base, groups);
  const affected = new Set(proposals.filter(o => conflicts(o.groups)).map(o => o.choice));
  return {affected, blocked: affected.size > 0 && affected.size === proposals.length, conflicts};
}

// Keep the ballot in its original coordinates. A text correction can invalidate
// one alternative without invalidating another proposal on the same verse.
export function projectAlignmentChoices(
  applied: ProposalFile, base: AlignmentGroup[], current: AlignmentGroup[],
  options: {choice:string; groups:AlignmentGroup[]}[],
) {
  const version = currentVersion(applied);
  const forward = {...applied, proposed:current};
  const active = new Map<string, AlignmentGroup[]>([["current", current]]);
  const outdated = new Set<string>();
  for (const {choice,groups} of options) {
    if (choice === "current") continue;
    const next = mergeCorrectionLinks(forward,base,groups);
    if (next) active.set(choice,next);
    else outdated.add(choice);
  }
  // Replies to an open ballot must still refer to the same draft as its creator.
  const originalGroups = (next:AlignmentGroup[]) => mergeCorrectionLinks({
    ...applied, versions:[], oldText:version.newText, newText:version.oldText, proposed:base,
  },current,next);
  return {active,outdated,originalGroups};
}
