import type { DcsIssue } from "@ip-lms/dcs-client";
import type { GtSession } from "./auth";
import { getPmIssue } from "./portionPr";
import { readReturnedSha } from "./reviewComments";
import { updateTaskProgress } from "./taskProgressUpdate";
import { parsePortionPrMarker } from "../domain/portionPr";
import { canRetakeUnopened, reviewedStepId, takeBack, withReviewOpened } from "../domain/stepClaim";
import { isStepDone } from "../domain/taskProgress";
import type { TaskStep } from "../domain/types";

type Where = { session: GtSession; pmOrg: string; issueNumber: number; steps: TaskStep[]; step: TaskStep };

const authorOf = (issue: DcsIssue) => issue.assignee?.login || issue.assignees?.[0]?.login || undefined;

/**
 * A reviewer opened the review of a draft handed in again: noted on the subtarea, once (see `withReviewOpened`), on
 * the subtarea read again right before (`updateTaskProgress`). Returns the subtarea as saved, or as it is when there
 * was nothing to note (not a draft handed in again any more: its author took it back meanwhile).
 */
export async function saveReviewOpened({ session, pmOrg, issueNumber, steps, step }: Where): Promise<DcsIssue> {
  const at = new Date().toISOString();
  const saved = await updateTaskProgress({ session, pmOrg, issueNumber, change: (progress) => withReviewOpened(progress, steps, step, session.username, at) });
  return saved!.issue;
}

/**
 * The author takes back, from «Mi trabajo», a draft she handed in that nobody has opened (Abel, 1 December 2026).
 * Decided on the subtarea read again right before writing: a reviewer may have opened it a moment ago, and then it is
 * not taken. With the version it goes back at (the head of its review), as «Corregir mi borrador» notes it, so the
 * next round of the review compares against it.
 */
export async function retakeUnopened({ session, pmOrg, issueNumber, steps, step }: Where): Promise<{ taken: boolean; issue?: DcsIssue }> {
  const draft = reviewedStepId(steps, step);
  /** Already back with her (taken from another device a moment ago): nothing to write, and it opens all the same. */
  let already = false;
  // The review the subtarea links to does not change with its progress: read first, for the version.
  const linked = parsePortionPrMarker((await getPmIssue(session, pmOrg, issueNumber)).body ?? undefined);
  const sha = linked ? await readReturnedSha(session, linked) : null;
  const saved = await updateTaskProgress({
    session,
    pmOrg,
    issueNumber,
    change: (progress, issue) => {
      const author = authorOf(issue);
      if (draft && !isStepDone(progress, draft) && !isStepDone(progress, step.id) && (author ?? "").toLowerCase() === session.username.toLowerCase()) {
        already = true;
        return progress;
      }
      return canRetakeUnopened(session.username, steps, progress, step, author) ? takeBack(progress, steps, step, session.username, author, sha ?? undefined) : null;
    },
  });
  // With the subtarea as it is now: its draft opens on what was just saved.
  return { taken: Boolean(saved?.wrote) || already, ...(saved ? { issue: saved.issue } : {}) };
}
