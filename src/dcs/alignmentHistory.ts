import { createOrUpdateContents, listCommits } from "@ip-lms/dcs-client";
import type { AlignmentGroup } from "@usfm-tools/types";
import { changedBoxes, insertEdit, readAlignmentEdits, type AlignmentEdit } from "../domain/alignmentHistory";
import type { GtSession } from "./auth";
import { dcsConfig } from "./config";
import { isWriteRace, raceDelay, readRepoFile, type RepoTarget } from "./afinacionStore";

const pathOf = (key: string) => "checkings/alignment-history/" + key.replace(/[ :]/g, ".") + ".json";

export async function loadAlignmentHistory(session: GtSession, target: RepoTarget, key: string) {
  await flushAlignmentHistory(session, target, key);
  const file = await readRepoFile(session, target, pathOf(key));
  return file ? readAlignmentEdits(file.text) : [];
}

/** A legacy save identifies a writer of the verse, never the creator of a specific box. */
export async function lastAlignmentSave(session: GtSession, target: RepoTarget, key: string) {
  const commits = await listCommits(dcsConfig(session.host), target.owner, target.repo, { sha: target.branch, limit: 30, token: session.token });
  const hit = commits.find(c => c.commit.message.trim() === `TAS: alineación ${key}`);
  const by = (hit as { author?: { login?: string } | null } | undefined)?.author?.login;
  return hit && by ? { by, at: hit.created, commit: hit.sha } : undefined;
}

// A draft commit and its history file are two Door43 writes. Retain an unsent
// entry on this device until the same account can finish the second write.
const pending = new Map<string, AlignmentEdit[]>();
function queueKey(session: GtSession, target: RepoTarget, key: string) {
  return "taller:alignment-history:" + JSON.stringify([session.host, session.username, target.owner, target.repo, target.branch, key]);
}

function waiting(id: string) {
  try {
    const text = globalThis.localStorage?.getItem(id);
    if (text) return readAlignmentEdits(text);
  } catch { /* Private browsing may only have the in-memory copy. */ }
  return pending.get(id) ?? [];
}

function remember(id: string, edits: AlignmentEdit[]) {
  if (edits.length) pending.set(id, edits);
  else pending.delete(id);
  try {
    if (edits.length) globalThis.localStorage?.setItem(id, JSON.stringify({ schema: 1, edits }));
    else globalThis.localStorage?.removeItem(id);
  } catch { /* The in-memory copy can still be retried. */ }
}

export async function flushAlignmentHistory(session: GtSession, target: RepoTarget, key: string) {
  const id = queueKey(session, target, key);
  const batch = waiting(id);
  if (!batch.length) return;
  const path = pathOf(key);
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const current = await readRepoFile(session, target, path);
      const edits = current ? readAlignmentEdits(current.text) : [];
      const count = edits.length;
      for (const edit of batch) insertEdit(edits, edit);
      if (edits.length !== count) {
        await createOrUpdateContents(dcsConfig(session.host), target.owner, target.repo, path, {
          content: JSON.stringify({ schema: 1, edits }) + "\n",
          message: `TAS: historial de alineación ${key}`,
          sha: current?.sha, branch: target.branch, token: session.token,
        });
      }
      const sent = new Set(batch.map(e => e.commit));
      remember(id, waiting(id).filter(e => !sent.has(e.commit)));
      return;
    } catch (err) {
      if (attempt === 3 || (!isWriteRace(err) && !(err instanceof TypeError))) throw err;
      await raceDelay(attempt);
    }
  }
}

/** Capture only what was actually written, never a tentative selection or a failed save. */
export async function recordAlignmentEdit(params: {
  session: GtSession; target: RepoTarget; key: string; commit: string;
  before: AlignmentGroup[]; after: AlignmentGroup[]; proposedBy?: string; correction?: boolean;
  linkAuthors?: Record<string, string>;
}) {
  const { session, target, key, commit, proposedBy, correction } = params;
  if (!commit) return;
  const id = queueKey(session, target, key);
  const delta = changedBoxes(params.before, params.after, params.linkAuthors);
  if (delta) {
    const row: AlignmentEdit = { commit, at: new Date().toISOString(), by: session.username, proposedBy, correction, ...delta };
    remember(id, [...waiting(id), row]);
  }
  // The next visit or save retries any missed write, including a save with unchanged links.
  await flushAlignmentHistory(session, target, key).catch(() => undefined);
}

export async function recordCorrectedBoxes(params: {
  session: GtSession; target: RepoTarget; book: string; chapter: number; verse: number; proposedBy?: string; linkAuthors?: Record<string, string>;
}, commit: string, before: string, after: string) {
  const { alignmentOfDraft, draftVerseKey } = await import("./alignmentStore");
  const { session, target, book, chapter, verse, proposedBy } = params;
  const key = draftVerseKey(before, book, chapter, verse);
  const links = (text: string) => alignmentOfDraft(text, book, { id: "unfoldingword/original", layerDir: "" }).verses[key] ?? [];
  await recordAlignmentEdit({ session, target, key, commit, before: links(before), after: links(after), proposedBy, linkAuthors: params.linkAuthors, correction: true });
}
