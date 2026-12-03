/**
 * When the helps editor saves by itself. It writes on the person's own draft a moment after the last key, as the
 * editor of the text does; on the team's draft (`shared`) a save changes everybody's text, and stays a button.
 *
 * And what it writes: never a file without the sha read on the same branch (`composeOnBranch`).
 */
import { articleAsWritten } from "./helpMarkup";
import { applyHelpsTsvEdits, type HelpsDraftItem, type HelpsRowEdit } from "./helpsDraft";

export type AutosaveState = {
  shared: boolean;
  hasSession: boolean;
  dirty: boolean;
  saving: boolean;
  finishing: boolean;
  openingPr: boolean;
  busy: boolean;
  hasItems: boolean;
  /** «¿Entregar con piezas sin traducir?» is open. */
  confirming: boolean;
  /** `labWriteDecision(ctx).mode === "blocked"`, or nothing says where to write: nothing can be saved. */
  blocked: boolean;
  /** The last save failed and nothing was typed since, nor did the connection come back. */
  failedSinceEdit: boolean;
};

/** As the editor of the text: long enough not to write on every word, short enough that little waits on the device. */
export const AUTOSAVE_DELAY_MS = 3500;

/**
 * Whether a save is due once the last key has waited `AUTOSAVE_DELAY_MS`. After a failure it is not: trying again
 * every few seconds would knock on Door43 for as long as the network is down. A key, the connection coming back or
 * «Reintentar» try again.
 */
export function autosaveDue(s: AutosaveState): boolean {
  return (
    !s.shared &&
    s.hasSession &&
    s.dirty &&
    !s.saving &&
    !s.finishing &&
    !s.openingPr &&
    !s.busy &&
    s.hasItems &&
    !s.confirming &&
    !s.blocked &&
    !s.failedSinceEdit
  );
}

/** A file as it was read on the person's own branch: with the sha Door43 compares a write with. */
export type BranchFile = { text: string; sha?: string };

export type Composed = { content: string; sha?: string; mustCreate?: true } | { conflict: true };

/** What each help of the passage says (its text and, for a question, its answer), under its name. */
function passageStamps(items: HelpsDraftItem[]): Map<string, string> {
  return new Map(items.map((item) => [item.id, JSON.stringify([item.text, item.secondary ?? ""])]));
}

/**
 * Which of the person's rows to write over the branch, help by help (#205). A help she did not change is not
 * written: the branch keeps what it has, whoever wrote it. One she changed is written when the branch still says
 * what she typed over, or already says what she wrote. Changed on both sides into different words, it is a
 * conflict, and so is one she changed that the branch no longer has.
 *
 * The passage was compared whole: a note changed in another tab or on another device stopped the save of every
 * other note of the passage.
 */
function rowsToWrite(p: { onBranch: string; base: string; edits: HelpsRowEdit[]; passage: (text: string) => HelpsDraftItem[] }): HelpsRowEdit[] | null {
  const before = passageStamps(p.passage(p.base));
  const there = passageStamps(p.passage(p.onBranch));
  const mine = passageStamps(p.passage(applyHelpsTsvEdits(p.base, p.edits)));
  const write: HelpsRowEdit[] = [];
  for (const edit of p.edits) {
    const typed = mine.get(edit.id);
    // A help the file this editor read does not have: what she wrote has nowhere to go but over what is there now.
    if (typed === undefined) return null;
    if (typed === before.get(edit.id)) continue;
    const now = there.get(edit.id);
    if (now === undefined) return null;
    if (now === before.get(edit.id) || now === typed) write.push(edit);
    else return null;
  }
  return write;
}

/**
 * What to write of a file on the person's own branch, from what is there now (`onBranch`, read on that branch;
 * `null` when it has no such file) and what this editor last read or wrote of it (`base`).
 *
 * - Not there: created, and only created; a file that appears meanwhile is refused.
 * - A book's TSV of notes or questions: the rows the person changed go over the file as the branch has it, so every
 *   other row stays as it is there, of this passage or another (`rowsToWrite`). A row somebody else changed too,
 *   into other words, is a conflict.
 * - An article: one the person did not change is left as the branch has it; one she changed is written over the
 *   branch's text when it is the one the editor had; otherwise, a conflict.
 */
export function composeOnBranch(
  p:
    | { kind: "tsv"; onBranch: BranchFile | null; base: string; edits: HelpsRowEdit[]; passage: (text: string) => HelpsDraftItem[] }
    | { kind: "markdown"; onBranch: BranchFile | null; base: string; text: string },
): Composed {
  if (p.kind === "tsv") {
    if (!p.onBranch) return { content: applyHelpsTsvEdits(p.base, p.edits), mustCreate: true };
    const write = rowsToWrite({ onBranch: p.onBranch.text, base: p.base, edits: p.edits, passage: p.passage });
    if (!write) return { conflict: true };
    return { content: applyHelpsTsvEdits(p.onBranch.text, write), sha: p.onBranch.sha };
  }
  if (!p.onBranch) return { content: articleAsWritten(p.base, p.text), mustCreate: true };
  // An article she did not change is not written: the branch keeps what it has, whoever wrote it.
  if (articleAsWritten(p.base, p.text) === p.base) return { content: p.onBranch.text, sha: p.onBranch.sha };
  if (p.onBranch.text !== p.base) return { conflict: true };
  return { content: articleAsWritten(p.onBranch.text, p.text), sha: p.onBranch.sha };
}

/**
 * What a file of helps opens with: the person's own branch; without it, the group's draft, which is what the first
 * save cuts that branch from (`ensureTaskBranchFromBook`); without either, the main branch. Opened from the main
 * branch, a passage the group had already changed in its draft came back as a conflict on the first save (#95).
 * `groupDraft` names the group's draft, or says nothing when it cannot tell.
 */
export async function readOpening<T>(
  read: (ref?: string) => Promise<T>,
  own: string,
  groupDraft: () => Promise<string | undefined>,
): Promise<T> {
  try {
    return await read(own);
  } catch {
    const draft = await groupDraft().catch(() => undefined);
    if (draft && draft !== own) {
      try {
        return await read(draft);
      } catch {
        /* not there either: the main branch */
      }
    }
    return read();
  }
}

/** An article that cannot be read opens blank only when it does not exist; any other failure stops the opening. */
export function blankOnlyWhenMissing(err: unknown): boolean {
  return (err as { status?: unknown } | null)?.status === 404;
}
