import type { DcsIssue } from "@ip-lms/dcs-client";
import type { GtSession } from "./auth";
import { closeSubtask, type CloseSubtaskResult } from "./closeSubtask";
import { markPhaseIfClosed } from "./phaseMarks";
import { archiveSharedDraft, ensurePortionPr } from "./portionPr";
import { listPmProjects, loadAssignmentsFromDcs } from "./persist";
import { notifyNextBook } from "./startBook";
import { stageUnitsAfterClose } from "./unitStage";
import { taskHasOwnDraft } from "../domain/branchNames";
import { issueTaskId } from "../domain/myTasks";
import { recordOwnClose } from "../domain/pendingEvents";
import { buildSolverLaunchContext } from "../domain/solverLaunch";
import { PM_REPO_NAME, type AssignmentsDoc } from "../domain/types";
import { chapterFromIssue } from "../domain/solverLaunch";
import { handOffTarget } from "../domain/workPath";
import { noticeLang } from "../domain/noticeText";
import { handedInComment, processPhase, processStep, type NextPlace } from "../domain/systemComment";
import { getUiLanguage } from "../i18n/language";
import { commentOnIssue } from "./issues";
import { postSystemComment } from "./systemComment";

/**
 * Hands a subtarea in: its draft goes into the team's text (or, for a task on the shared draft, its mark is left),
 * it is closed, and what it held back can start. «Mis tareas» does it on «Entregar»; the peer review does it when
 * the reviewer approves a step that hands in on its own (`TaskStep.reviewerHandsIn`, #85).
 *
 * `nextBook`: tell whoever coordinates when this delivery calls for the next book, unless a later book is open already:
 * said, or asked on the side (`noLaterBookOpen`). Neither that nor what follows the close undoes it.
 */
export async function handInSubtask(params: {
  session: GtSession;
  pmOrg: string;
  lang: string;
  contentOrg: string;
  board: AssignmentsDoc;
  issue: DcsIssue;
  expectedHead?: string;
  nextBook: boolean | (() => Promise<boolean>);
  onStaging?: () => void;
}): Promise<CloseSubtaskResult> {
  const { session, pmOrg, lang, contentOrg, board, issue } = params;
  const resource = (buildSolverLaunchContext({ username: session.username, lang, pmOrg, contentOrg, board, issue })?.resource || "").toLowerCase();
  const result = await closeSubtask({
    session,
    pmOrg,
    issue,
    resource,
    expectedHead: params.expectedHead,
    lang,
    sharedDraft: !taskHasOwnDraft(board.teams, issueTaskId(issue)),
    archiveShared: () => archiveSharedDraft({ session, pmOrg, lang, contentOrg, board, issue }),
    // What a close leaves behind, each on its own: the mark of a phase that ended, and the units that can go to their
    // validation branch now. Neither undoes the close.
    afterClose: async () => {
      await markPhaseIfClosed({ session, pmOrg, lang, contentOrg, board, issue }).catch(() => null);
      await stageUnitsAfterClose({ session, pmOrg, lang, contentOrg, board, issue, onStart: params.onStaging }).catch(() => []);
    },
    ensurePr: async () => (await ensurePortionPr({ session, pmOrg, lang, contentOrg, board, issue })).issue,
  });
  recordOwnClose({ host: session.host, username: session.username, pmOrg }, issue.number);
  // Books overlap by phase: when this delivery is the one that calls for the next book, whoever coordinates is told.
  const { nextBook } = params;
  if (nextBook)
    void (async () => {
      if (typeof nextBook === "function" && !(await nextBook())) return;
      await notifyNextBook({ session, pmOrg, board, issueNumber: issue.number });
    })().catch(() => undefined);
  return result;
}

/**
 * No book of the space was started after this one: what «Mis tareas» reads from the projects it has at hand, read here
 * from the plan repository for a screen that has only its own project. A reading that fails counts as a later book
 * open: a notice not sent is better than one about a book already started.
 */
export function noLaterBookOpen(params: { session: GtSession; pmOrg: string; lang: string; contentOrg: string; board: AssignmentsDoc }): () => Promise<boolean> {
  return async () => {
    const { session, pmOrg, lang, contentOrg, board } = params;
    const startOf = (doc: AssignmentsDoc) => Date.parse(doc.workflowAppliedAt ?? "");
    try {
      const others = (await listPmProjects(session, pmOrg, lang)).filter((row) => row.projectId.toUpperCase() !== board.projectId.toUpperCase());
      const boards = await Promise.all(others.map((row) => loadAssignmentsFromDcs(session, pmOrg, lang, row.projectId, contentOrg)));
      return !boards.some((doc) => doc && startOf(doc) > startOf(board));
    } catch {
      return false;
    }
  };
}

/**
 * Tells the author, in her subtarea, that her review was approved and handed in (`by` the reviewer), and where it goes
 * or how many verses clash: by the Taller account when where it goes is a step or a phase of the process; otherwise
 * the reviewer's own account says `own`, as before.
 */
export async function tellHandedIn(params: { session: GtSession; pmOrg: string; issue: DcsIssue; taskId: string; board: AssignmentsDoc; author: string; conflicts: number; own: string }): Promise<void> {
  const { session, pmOrg, issue } = params;
  const target = params.conflicts ? undefined : handOffTarget(params.taskId, params.board);
  const chapter = chapterFromIssue(issue);
  const next: NextPlace | undefined =
    target?.kind === "phase"
      ? processPhase(target.phase.id) && { fase: target.phase.id }
      : target && processStep(target.taskId, target.step.id)
        ? { tarea: target.taskId, paso: target.step.id, ...(chapter ? { capitulo: chapter } : {}) }
        : undefined;
  if ((target && !next) || params.conflicts > 999) {
    await commentOnIssue(session, pmOrg, issue.number, params.own);
    return;
  }
  const datos = { autor: params.author, conflictos: params.conflicts, ...(next ? { siguiente: next } : {}) };
  await postSystemComment(session, { tipo: "revision-entregada", org: pmOrg, repo: PM_REPO_NAME, numero: issue.number, datos }, () =>
    handedInComment({ by: session.username, issue: issue.number, author: params.author, conflicts: params.conflicts, ...(next ? { next } : {}), lang: noticeLang(getUiLanguage()) }).body,
  );
}
