import type { GtSession } from "./auth";
import { handInSubtask } from "./handIn";
import { getPmIssue } from "./portionPr";
import { issueTaskId } from "../domain/myTasks";
import { deliverableFromTool } from "../domain/stepClaim";
import { parseTaskProgressMarker } from "../domain/taskProgress";
import type { AssignmentsDoc } from "../domain/types";

/**
 * A subtarea that works on the shared draft, delivered from the tool that closed its last step.
 *
 * Closing a round of review said «para que la tarea siga», and the task did not go on: the subtarea stayed open
 * until one of those who had joined it found «Entregar» on their list, and whoever closed the round, called to it
 * from the conversation, did not have the subtarea on theirs. Nobody was told. There is nothing to land (the work
 * was done on the shared draft), so closing the last step is the delivery: the same one «Entregar» makes from the
 * list (`handInSubtask`). Returns whether it delivered.
 *
 * `nextBook`: as in `handInSubtask`; off unless the tool asks for it.
 */
export async function deliverSharedSubtask(params: {
  session: GtSession;
  pmOrg: string;
  lang: string;
  contentOrg: string;
  board: AssignmentsDoc;
  issueNumber: number;
  onStaging?: () => void;
  nextBook?: boolean | (() => Promise<boolean>);
}): Promise<boolean> {
  const { session, pmOrg, lang, contentOrg, board } = params;
  // Read again: the step was closed a moment ago, and somebody may have delivered meanwhile.
  const issue = await getPmIssue(session, pmOrg, params.issueNumber);
  if (!deliverableFromTool({ teams: board.teams, taskId: issueTaskId(issue), progress: parseTaskProgressMarker(issue.body), closed: issue.state === "closed" })) return false;
  await handInSubtask({ session, pmOrg, lang, contentOrg, board, issue, nextBook: params.nextBook ?? false, onStaging: params.onStaging });
  return true;
}
