import { parseTaskProgressMarker, withReviewMark } from "../domain/taskProgress";
import type { GtSession } from "./auth";
import type { DcsIssue } from "@ip-lms/dcs-client";
import { setIssueTaskProgress } from "./issues";
import { getPmIssue } from "./portionPr";

/**
 * «Revisada» on one item of a review, kept on the subtarea so that the reviewer can leave and come back where she
 * stopped. The subtarea is read again first and the mark merged into what it says now (a seat, an approval or a count
 * saved meanwhile is not lost); one write per mark. `stamp` null takes the mark back. Returns the subtarea as saved,
 * or as it is when it already said so.
 */
export async function saveReviewMark(params: { session: GtSession; pmOrg: string; issueNumber: number; stepId: string; place: string; stamp: string | null }): Promise<DcsIssue> {
  const { session, pmOrg, issueNumber, stepId, place, stamp } = params;
  const issue = await getPmIssue(session, pmOrg, issueNumber);
  const progress = parseTaskProgressMarker(issue.body);
  const next = withReviewMark(progress, stepId, session.username, place, stamp);
  if (next === progress) return issue;
  return setIssueTaskProgress(session, pmOrg, issue, next);
}
