import type { DcsIssue } from "@ip-lms/dcs-client";
import { approveStep, canApproveStep, canClaimStep, claimStep } from "../domain/stepClaim";
import { withOnceStepsDone } from "../domain/stepOnce";
import { getStepRuntime, isStepDone, parseTaskProgressMarker, toggleStepDone, withStepRuntime, type TaskProgressMarker } from "../domain/taskProgress";
import type { TaskStep } from "../domain/types";
import type { GtSession } from "./auth";
import { getPmIssue } from "./portionPr";
import { updateTaskProgress, type ProgressUpdate } from "./taskProgressUpdate";

/**
 * What «Mis tareas» changes in a subtarea's progress from its cards: taking a seat, approving a step, saying a free
 * step is done, and saving the once-per-chapter steps the card counted. Each is made on the subtarea read again just
 * before (see `updateTaskProgress`), never on the copy the list loaded with (#158).
 *
 * `onceSteps` are the once-per-chapter steps the card counted as done (see `withOnceSteps`): the fresh subtarea does
 * not have them until they are saved, and the step the card offered may wait for them. They are applied first, and
 * saved with the change, as the card's copy saved them before.
 */

type Where = { session: GtSession; pmOrg: string; issueNumber: number; onceSteps?: string[] };

const withOnce = (params: Where, progress: TaskProgressMarker) => (params.onceSteps?.length ? withOnceStepsDone(progress, params.onceSteps, params.session.username) : progress);

const authorOf = (issue: DcsIssue) => issue.assignee?.login || issue.assignees?.[0]?.login || undefined;

/** A seat on `step` for the signed-in person. `null` when it cannot be taken (any more). */
export function takeStepSeat(params: Where & { steps: TaskStep[]; step: TaskStep }): Promise<ProgressUpdate | null> {
  const { session, steps, step } = params;
  return updateTaskProgress({
    ...params,
    change: (read, issue) => {
      const progress = withOnce(params, read);
      return canClaimStep(session.username, steps, progress, step, undefined, authorOf(issue)) ? claimStep(progress, step, session.username) : null;
    },
  });
}

/**
 * The signed-in person's approval of `step`. `beforeWrite` runs once the subtarea, read again, says they can give it,
 * and before it is saved (the review in Door43 is approved first: a step said approved whose review is not would be
 * worse). `null` when it cannot be given (any more). The subtarea is read once more to save it: if the step was
 * completed by somebody else in between, the review stays approved and the step is not written again, which only
 * says what is already so.
 */
export async function approveStepSeat(params: Where & { step: TaskStep; beforeWrite?: (issue: DcsIssue) => Promise<void> }): Promise<ProgressUpdate | null> {
  const { session, pmOrg, issueNumber, step } = params;
  const fresh = await getPmIssue(session, pmOrg, issueNumber);
  if (!canApproveStep(session.username, withOnce(params, parseTaskProgressMarker(fresh.body)), step, authorOf(fresh))) return null;
  await params.beforeWrite?.(fresh);
  return updateTaskProgress({
    ...params,
    change: (read, issue) => {
      const progress = withOnce(params, read);
      return canApproveStep(session.username, progress, step, authorOf(issue)) ? approveStep(progress, step, session.username, authorOf(issue)) : null;
    },
  });
}

/**
 * A free step (nobody takes or approves it) said done, or not done, by the person doing it. What is asked is the
 * state the person wants, not a toggle: pressed on a card that was behind, a toggle would undo what was just saved.
 * Saying it done seats the person on it when nobody is, so later steps can exclude whoever did it.
 */
export async function setFreeStepDone(params: Where & { step: TaskStep; done: boolean }): Promise<(ProgressUpdate & { changed: boolean }) | null> {
  const { session, step, done } = params;
  // Whether the step itself changed: `wrote` is also true when only the card's once-per-chapter steps were saved.
  let changed = false;
  const saved = await updateTaskProgress({
    ...params,
    change: (read) => {
      const progress = withOnce(params, read);
      changed = isStepDone(progress, step.id) !== done;
      if (!changed) return progress;
      let next = toggleStepDone(progress, step.id);
      if (done) {
        const runtime = getStepRuntime(next, step.id);
        if (!runtime.assignees.length) next = withStepRuntime(next, step.id, { ...runtime, assignees: [session.username] });
      }
      return next;
    },
  });
  return saved && { ...saved, changed };
}

/** The once-per-chapter steps a card counted as done (see `withOnceSteps`), saved in the subtarea. */
export function saveOnceSteps(params: Where): Promise<ProgressUpdate | null> {
  return updateTaskProgress({ ...params, change: (progress) => withOnce(params, progress) });
}
