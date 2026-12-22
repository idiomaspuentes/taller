import type { AlignmentGroup } from "@usfm-tools/types";
import { alignmentHash } from "./alignmentHash";

export function linksFingerprint(groups: AlignmentGroup[]): string {
  return groups.map(group => alignmentHash([], [group])).sort().join(",");
}

// An occurrence, not a word's spelling or the editor's transient box id, survives regrouping.
type Token = [string, number];
type Box = { original: Token[]; translation: Token[]; alignedBy?: string };
export type AlignmentEdit = {
  commit: string;
  at: string;
  by: string;
  reconstructedFrom?: "door43";
  proposedBy?: string;
  correction?: boolean;
  previous: string;
  result: string;
  removed: Box[];
  added: Box[];
};

function snapshot(group: AlignmentGroup, alignedBy?: string): Box {
  return {
    alignedBy,
    original: group.sources.map(s => [s.content, s.occurrence || 1]),
    translation: group.targets.map(t => [t.word, t.occurrence || 1]),
  };
}

/** Compare the persisted links, including any normalization by the USFM writer. */
export function changedBoxes(before: AlignmentGroup[], after: AlignmentGroup[], linkAuthors?: Record<string, string>) {
  const old = new Map(before.map(g => [alignmentHash([], [g]), g]));
  const next = new Map(after.map(g => [alignmentHash([], [g]), g]));
  const removed = [...old].filter(([id]) => !next.has(id)).map(([, g]) => snapshot(g));
  const added = [...next].filter(([id]) => !old.has(id)).map(([id, g]) => snapshot(g, linkAuthors?.[id]));
  if (!removed.length && !added.length) return;
  return { removed, added, previous: linksFingerprint(before), result: linksFingerprint(after) };
}

const normalize = (s: string) => s.normalize("NFC").replace(/[\u200b-\u200f\u2060\u05be\u05c3\s]/gu, "");

/** Include every original in today's box, even if its members used to be separate. */
export function boxHistory(edits: AlignmentEdit[], words: { surface: string; occurrence?: number }[]) {
  const includes = (box: Box) => box.original.some(([form, n]) => words.some(word =>
    n === (word.occurrence || 1) && normalize(form) === normalize(word.surface)));
  return edits.flatMap(edit => {
    const before = edit.removed.filter(includes);
    const after = edit.added.filter(includes);
    if (!before.length && !after.length) return [];
    const size = (boxes: Box[]) => Math.max(...boxes.map(b => b.original.length));
    const kind = !after.length ? "removed" : !before.length ? "aligned"
      : size(before) < size(after) ? "joined"
      : size(before) > size(after) ? "split" : "changed";
    return [{ edit, before, after, kind } as const];
  });
}

export function readAlignmentEdits(text: string): AlignmentEdit[] {
  const data = JSON.parse(text);
  const tokens = (value: unknown) => Array.isArray(value) && value.every(t =>
    Array.isArray(t) && typeof t[0] === "string" && Number.isInteger(t[1]) && t[1] > 0);
  const boxes = (value: unknown) => Array.isArray(value) && value.every(b => tokens(b?.original) && tokens(b?.translation) && (b.alignedBy === undefined || typeof b.alignedBy === "string"));
  if (data?.schema !== 1 || !Array.isArray(data.edits) || !data.edits.every((e: AlignmentEdit) =>
    typeof e?.commit === "string" && typeof e.by === "string" && typeof e.previous === "string" && typeof e.result === "string" &&
    (e.proposedBy === undefined || typeof e.proposedBy === "string") &&
    (e.reconstructedFrom === undefined || e.reconstructedFrom === "door43") &&
    typeof e.at === "string" && Number.isFinite(Date.parse(e.at)) && boxes(e.added) && boxes(e.removed))) {
    throw new Error("Invalid alignment history");
  }
  return data.edits as AlignmentEdit[];
}

/** The log for an earlier draft can arrive late. Insert it behind its successor. */
export function insertEdit(edits: AlignmentEdit[], row: AlignmentEdit) {
  if (edits.some(e => e.commit === row.commit)) return;
  const successor = edits.findIndex(e => e.previous === row.result);
  const predecessor = edits.findIndex(e => e.result === row.previous);
  if (predecessor === 0 && (successor !== 0 || row.at >= edits[0]!.at)) edits.unshift(row);
  else if (successor >= 0) edits.splice(successor + 1, 0, row);
  else if (predecessor >= 0) edits.splice(predecessor, 0, row);
  else {
    const older = edits.findIndex(e => e.at <= row.at);
    edits.splice(older < 0 ? edits.length : older, 0, row);
  }
}
