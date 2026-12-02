import { withReviewMark } from "../domain/taskProgress";
import type { GtSession } from "./auth";
import type { DcsIssue } from "@ip-lms/dcs-client";
import { updateTaskProgress } from "./taskProgressUpdate";

/**
 * «Revisada» on one item of a review, kept on the subtarea so that the reviewer can leave and come back where she
 * stopped. The subtarea is read again first and the mark merged into what it says now (a seat, an approval or a count
 * saved meanwhile is not lost); one write per mark. `stamp` null takes the mark back. Returns the subtarea as saved,
 * or as it is when it already said so.
 */
export async function saveReviewMark(params: { session: GtSession; pmOrg: string; issueNumber: number; stepId: string; place: string; stamp: string | null }): Promise<DcsIssue> {
  const { session, pmOrg, issueNumber, stepId, place, stamp } = params;
  const saved = await updateTaskProgress({ session, pmOrg, issueNumber, change: (progress) => withReviewMark(progress, stepId, session.username, place, stamp) });
  return saved!.issue;
}
