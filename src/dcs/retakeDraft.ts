import type { DcsIssue } from "@ip-lms/dcs-client";
import type { GtSession } from "./auth";
import { setIssueTaskProgress } from "./issues";
import { getPmIssue } from "./portionPr";
import { readReturnedSha } from "./reviewComments";
import { parsePortionPrMarker } from "../domain/portionPr";
import { canRetakeUnopened, takeBack, withReviewOpened } from "../domain/stepClaim";
import { parseTaskProgressMarker } from "../domain/taskProgress";
import type { TaskStep } from "../domain/types";

type Where = { session: GtSession; pmOrg: string; issueNumber: number; steps: TaskStep[]; step: TaskStep };

const authorOf = (issue: DcsIssue) => issue.assignee?.login || issue.assignees?.[0]?.login || undefined;

/**
 * A reviewer opened the review of a draft handed in again: noted on the subtarea, once (see `withReviewOpened`).
 * The subtarea is read again first and the note merged into what it says now, as `saveReviewMark` does. Returns the
 * subtarea as saved, or as it is when there was nothing to note.
 */
export async function saveReviewOpened({ session, pmOrg, issueNumber, steps, step }: Where): Promise<DcsIssue> {
  const issue = await getPmIssue(session, pmOrg, issueNumber);
  const progress = parseTaskProgressMarker(issue.body);
  const next = withReviewOpened(progress, steps, step, session.username, new Date().toISOString());
  return next === progress ? issue : setIssueTaskProgress(session, pmOrg, issue, next);
}

/**
 * The author takes back, from «Mi trabajo», a draft she handed in that nobody has opened (Abel, 1 December 2026).
 * Read again first: a reviewer may have opened it a moment ago, and then it is not taken (`opened`). With the version
 * it goes back at, as «Corregir mi borrador» notes it, so the next round of the review compares against it.
 */
export async function retakeUnopened({ session, pmOrg, issueNumber, steps, step }: Where): Promise<{ taken: true; issue: DcsIssue } | { taken: false; issue: DcsIssue }> {
  const issue = await getPmIssue(session, pmOrg, issueNumber);
  const progress = parseTaskProgressMarker(issue.body);
  const author = authorOf(issue);
  if (!canRetakeUnopened(session.username, steps, progress, step, author)) return { taken: false, issue };
  const linked = parsePortionPrMarker(issue.body ?? undefined);
  const sha = linked ? await readReturnedSha(session, linked) : null;
  const saved = await setIssueTaskProgress(session, pmOrg, issue, takeBack(progress, steps, step, session.username, author, sha ?? undefined));
  return { taken: true, issue: saved };
}
