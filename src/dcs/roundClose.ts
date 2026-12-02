import type { GtSession } from "./auth";
import type { DcsIssue } from "@ip-lms/dcs-client";
import { getPmIssue } from "./portionPr";
import { updateTaskProgress } from "./taskProgressUpdate";
import { agreeInTool, agreementStanding, approveStep, isStepUnlocked, reopenTurns, waitInTool, withdrawInTool, type AgreementStanding } from "../domain/stepClaim";
import { getStepRuntime, isStepDone, markStepDone, parseTaskProgressMarker } from "../domain/taskProgress";
import type { TaskStep } from "../domain/types";

const authorOf = (issue: DcsIssue) => issue.assignee?.login || issue.assignees?.[0]?.login || undefined;

/**
 * A step that closes by consensus is completed from its tool, once every item is agreed. The subtarea is read
 * again first, so a seat or an approval somebody saved meanwhile is not lost. Returns whether it changed anything.
 */
export async function completeStepFromTool(params: { session: GtSession; pmOrg: string; issueNumber: number; stepId: string }): Promise<boolean> {
  const { session, pmOrg, issueNumber, stepId } = params;
  const saved = await updateTaskProgress({ session, pmOrg, issueNumber, change: (progress) => markStepDone(progress, stepId) });
  return Boolean(saved?.wrote);
}

/**
 * The signed-in person's part of a step is done (they handed in their report): it counts as their approval of the
 * step, which completes it when enough people have. Returns whether the step is complete now.
 */
export async function approveStepFromTool(params: { session: GtSession; pmOrg: string; issueNumber: number; step: TaskStep }): Promise<boolean> {
  const { session, pmOrg, issueNumber, step } = params;
  const saved = await updateTaskProgress({ session, pmOrg, issueNumber, change: (progress, issue) => approveStep(progress, step, session.username, authorOf(issue)) });
  return isStepDone(saved!.progress, step.id);
}

/** The agreement on a step as the subtarea has it: its standing, whether the step has come, and whether it is closed. */
export type StepAgreement = AgreementStanding & { open: boolean; done: boolean };

const agreementOf = (progress: ReturnType<typeof parseTaskProgressMarker>, steps: TaskStep[], step: TaskStep): StepAgreement => ({
  ...agreementStanding(progress, step),
  open: isStepUnlocked(steps, progress, step.id),
  done: isStepDone(progress, step.id),
});

export async function stepAgreement(params: { session: GtSession; pmOrg: string; issueNumber: number; steps: TaskStep[]; step: TaskStep }): Promise<StepAgreement> {
  const issue = await getPmIssue(params.session, params.pmOrg, params.issueNumber);
  return agreementOf(parseTaskProgressMarker(issue.body), params.steps, params.step);
}

/**
 * The signed-in person's agreement on a step, given in its tool (see `agreeInTool`): kept in the subtarea, which
 * is read again first, and closing the step when it is everybody's. Returns how the agreement stands afterwards.
 */
export async function agreeStepFromTool(params: { session: GtSession; pmOrg: string; issueNumber: number; steps: TaskStep[]; step: TaskStep; settled: boolean; mine?: boolean }): Promise<StepAgreement> {
  const { session, pmOrg, issueNumber, steps, step } = params;
  const saved = await updateTaskProgress({ session, pmOrg, issueNumber, change: (progress, issue) => agreeInTool({ progress, steps, step, login: session.username, settled: params.settled, mine: params.mine, author: authorOf(issue) }) });
  return agreementOf(saved!.progress, steps, step);
}

/** The signed-in person's agreement on a step taken back (see `withdrawInTool`), from the subtarea read again. */
export async function withdrawStepAgreementFromTool(params: { session: GtSession; pmOrg: string; issueNumber: number; steps: TaskStep[]; step: TaskStep }): Promise<StepAgreement> {
  const { session, pmOrg, issueNumber, steps, step } = params;
  const saved = await updateTaskProgress({ session, pmOrg, issueNumber, change: (progress) => withdrawInTool(progress, step, session.username) });
  return agreementOf(saved!.progress, steps, step);
}

/**
 * In a list the team decides together: whether the signed-in person waits for the others now (`waiting`), and,
 * when they proposed a change, that everybody else has something to say again (`reopen`). Read again first.
 */
export async function shareTurnFromTool(params: { session: GtSession; pmOrg: string; issueNumber: number; steps: TaskStep[]; step: TaskStep; waiting?: boolean; reopen?: boolean }): Promise<void> {
  const { session, pmOrg, issueNumber, steps, step } = params;
  await updateTaskProgress({
    session,
    pmOrg,
    issueNumber,
    change: (progress, issue) => {
      const next = params.reopen ? reopenTurns(progress, step, session.username) : progress;
      return params.waiting === undefined ? next : waitInTool({ progress: next, steps, step, login: session.username, waiting: params.waiting, author: authorOf(issue) });
    },
  });
}

/** Is the step already completed in the subtarea? */
export async function stepIsDone(params: { session: GtSession; pmOrg: string; issueNumber: number; stepId: string }): Promise<boolean> {
  const issue = await getPmIssue(params.session, params.pmOrg, params.issueNumber);
  return isStepDone(parseTaskProgressMarker(issue.body), params.stepId);
}

/** The logins seated on the step in the subtarea: who the open window of an agreed item waits for. */
export async function stepSeated(params: { session: GtSession; pmOrg: string; issueNumber: number; stepId: string }): Promise<string[]> {
  const issue = await getPmIssue(params.session, params.pmOrg, params.issueNumber);
  return getStepRuntime(parseTaskProgressMarker(issue.body), params.stepId).assignees;
}
