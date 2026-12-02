import type { DcsIssue } from "@ip-lms/dcs-client";
import { parseTaskProgressMarker, type TaskProgressMarker } from "../domain/taskProgress";
import type { GtSession } from "./auth";
import { setIssueTaskProgress } from "./issues";
import { getPmIssue } from "./portionPr";

/**
 * What a change makes of a subtarea's progress, given the subtarea as it is now. The same marker back means there is
 * nothing to write; `null` means the change cannot be made on it any more (somebody took the seat meanwhile).
 */
export type ProgressChange = (progress: TaskProgressMarker, issue: DcsIssue) => TaskProgressMarker | null;

export type ProgressUpdate = {
  /** The subtarea as saved, or as it was read when nothing was written. */
  issue: DcsIssue;
  /** Its progress afterwards. */
  progress: TaskProgressMarker;
  wrote: boolean;
};

/** The writes of each subtarea from this tab, one after another: two from here never read the same body. */
const queues = new Map<string, Promise<unknown>>();

/**
 * Changes the progress of a subtarea. The marker is written whole, so it is read again right before and only the
 * change is made on what it says now: a copy read earlier (a list loaded minutes ago) wrote back what it had, and a
 * mark, an approval or a count saved meanwhile from the phone was lost (#158). This narrows the window to the moment
 * between this read and its write; Door43 has no way to refuse a write over a body changed since it was read. New
 * writes of the progress go here (the review screen and «Corregir mi borrador» read again by themselves).
 * Returns `null` when `change` says it cannot be made.
 */
export function updateTaskProgress(params: { session: GtSession; pmOrg: string; issueNumber: number; change: ProgressChange }): Promise<ProgressUpdate | null> {
  const { session, pmOrg, issueNumber, change } = params;
  const key = `${session.host}|${pmOrg}#${issueNumber}`;
  const run = async (): Promise<ProgressUpdate | null> => {
    const issue = await getPmIssue(session, pmOrg, issueNumber);
    const progress = parseTaskProgressMarker(issue.body);
    const next = change(progress, issue);
    if (next === null) return null;
    if (next === progress) return { issue, progress, wrote: false };
    return { issue: await setIssueTaskProgress(session, pmOrg, issue, next), progress: next, wrote: true };
  };
  const previous = queues.get(key) ?? Promise.resolve();
  const done = previous.then(run, run);
  const settled = done.catch(() => undefined);
  queues.set(key, settled);
  void settled.then(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });
  return done;
}
