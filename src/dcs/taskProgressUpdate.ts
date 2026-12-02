import type { DcsIssue } from "@ip-lms/dcs-client";
import { parseTaskProgressMarker, type TaskProgressMarker } from "../domain/taskProgress";
import type { GtSession } from "./auth";
import { inIssueQueue, readPmIssue } from "./issueQueue";
import { setIssueTaskProgress } from "./issues";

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

/**
 * Changes the progress of a subtarea. The marker is written whole, so it is read again right before and only the
 * change is made on what it says now: a copy read earlier (a list loaded minutes ago) wrote back what it had, and a
 * mark, an approval or a count saved meanwhile from the phone was lost (#158). Every change of the progress made by
 * somebody working goes here, in the queue of its subtarea (see `issueQueue.ts`), and through `setIssueTaskProgress`,
 * which says who closed a step and when, and tells whoever comes next. The two that close a subtarea whole without
 * that (work brought from elsewhere, a list of proposals finished) change the marker through `updateIssueBody`.
 * Returns `null` when `change` says it cannot be made; `refused`, if given, is told the subtarea as it was read then
 * (a screen shows it as it is now).
 */
export function updateTaskProgress(params: { session: GtSession; pmOrg: string; issueNumber: number; change: ProgressChange; refused?: (issue: DcsIssue) => void }): Promise<ProgressUpdate | null> {
  const { session, pmOrg, issueNumber, change } = params;
  return inIssueQueue(session, pmOrg, issueNumber, async () => {
    const issue = await readPmIssue(session, pmOrg, issueNumber);
    const progress = parseTaskProgressMarker(issue.body);
    const next = change(progress, issue);
    if (next === null) {
      params.refused?.(issue);
      return null;
    }
    if (next === progress) return { issue, progress, wrote: false };
    return { issue: await setIssueTaskProgress(session, pmOrg, issue, next), progress: next, wrote: true };
  });
}
