import type { DcsIssue } from "@ip-lms/dcs-client";
import { coordinatorsOf } from "../domain/levels";
import { issueTaskId } from "../domain/myTasks";
import { ownerTaskOf } from "../domain/resourceOwner";
import { buildSolverLaunchContext } from "../domain/solverLaunch";
import { stagingSubtasks } from "../domain/unitStage";
import type { AssignmentsDoc } from "../domain/types";
import { problemLine } from "../unitProblemText";
import type { GtSession } from "./auth";
import { commentOnIssue, listProjectIssues } from "./issues";
import { BOOKS } from "../domain/books";
import { PM_REPO_NAME } from "../domain/types";
import { isProcessTask, unitProblemData, unitProblemsComment, VERSE_RANGE, type UnitGroup } from "../domain/systemComment";
import { postSystemComment } from "./systemComment";
import { loadUnitToPublish, stageUnit, unitProblems, type StageOutcome } from "./unitPublish";

type Where = { session: GtSession; pmOrg: string; lang: string; contentOrg: string; board: AssignmentsDoc };

export type StagedUnit = { issue: number; outcomes: StageOutcome[]; problems: number };

/**
 * Put the unit of one validation subtarea on its validation branch. A unit that does not pass the checks (a verse
 * missing, a note badly formed) is not staged: what is wrong is written in the conversation of that subtarea, for
 * whoever maintains each resource, and the committee is not handed something it would have to send back at once.
 */
export async function stageUnitOf(params: Where & { issue: DcsIssue; resources: string[]; aligned: string[] }): Promise<StagedUnit | null> {
  const { session, pmOrg, lang, contentOrg, board, issue } = params;
  const ctx = buildSolverLaunchContext({ username: session.username, lang, pmOrg, contentOrg, board, issue });
  if (!ctx) return null;
  const unit = await loadUnitToPublish({ session, ctx, resources: params.resources });
  const problems = unitProblems(unit, { aligned: params.aligned, endorsement: null, needsEndorsement: false });
  if (problems.length) {
    const byOwner = new Map<string, string[]>();
    const groups = new Map<string, UnitGroup>();
    let unnamed = false;
    for (const problem of problems) {
      const owner = ownerTaskOf(problem.resource, board, unit.task);
      const coordinators = coordinatorsOf(unit.levelBook, owner?.orgTeamName);
      const who = coordinators.map((login) => `@${login}`).join(" ") || owner?.name || "";
      byOwner.set(who, [...(byOwner.get(who) ?? []), `- ${problemLine(problem, board)}`]);
      const group = groups.get(who) ?? { quienes: coordinators, ...(!coordinators.length && owner && isProcessTask(owner.id) ? { tarea: owner.id } : {}), problemas: [] };
      if (!coordinators.length && owner?.name && !isProcessTask(owner.id)) unnamed = true;
      group.problemas.push(unitProblemData(problem));
      groups.set(who, group);
    }
    const book = String(unit.book).toUpperCase();
    const place = String(ctx.ref || unit.chapter);
    const grupos = [...groups.values()];
    const named = new Set(grupos.flatMap((group) => group.quienes.map((login) => login.toLowerCase())));
    // Said by the Taller account when it fits what Taller says (`systemComment.ts`): a book, a place, a few people
    // and problems; anything else (a team without coordinators that is no task of the process, too many), as before.
    const fits =
      BOOKS.some((b) => b.code === book) && VERSE_RANGE.test(place) && !unnamed && grupos.length <= 10 && named.size <= 20 &&
      grupos.every((group) => group.quienes.length <= 12 && group.problemas.length <= 20);
    if (fits) {
      const datos = { libro: book, lugar: place, grupos };
      await postSystemComment(session, { tipo: "unidad-sin-validar", org: pmOrg, repo: PM_REPO_NAME, numero: issue.number, datos }, () =>
        unitProblemsComment({ by: session.username, issue: issue.number, book, place, groups: grupos }).body,
      ).catch(() => undefined);
    } else {
      const body = [`La unidad ${unit.book} ${ctx.ref || unit.chapter} todavía no pasó a validación: hay algo que corregir antes.`, ...[...byOwner].map(([who, lines]) => `\n${who}\n${lines.join("\n")}`)].join("\n");
      await commentOnIssue(session, pmOrg, issue.number, body).catch(() => undefined);
    }
    return { issue: issue.number, outcomes: [], problems: problems.length };
  }
  return { issue: issue.number, outcomes: await stageUnit({ session, unit, note: ctx.issueUrl || `#${issue.number}` }), problems: 0 };
}

/**
 * After a subtarea closes: every validation subtarea of that book and chapter that can start now has its unit put
 * on the validation branch. It covers the two moments a unit moves there: the last work before validation closes
 * (the unit arrives), and a correction the committee asked for closes (the unit is renewed, and the committee sees
 * it again). Staging only writes what differs, so doing it again costs nothing. It never undoes the close.
 */
export async function stageUnitsAfterClose(params: Where & { issue: DcsIssue; onStart?: () => void }): Promise<StagedUnit[]> {
  const { session, pmOrg, board, issue } = params;
  const projectId = board.projectId || board.book;
  if (!projectId) return [];
  const { issues } = await listProjectIssues(session, pmOrg, projectId);
  const staged: StagedUnit[] = [];
  const rows = stagingSubtasks(board, issues, issue).filter((row) => issueTaskId(row.issue) !== issueTaskId(issue));
  // A unit is written file by file in every repository it has: minutes, for a chapter with its articles. Whoever
  // made the delivery that set it off is told, instead of being left before a button that only says to wait.
  if (rows.length) params.onStart?.();
  for (const row of rows) {
    const done = await stageUnitOf({ ...params, issue: row.issue, resources: row.resources, aligned: row.aligned }).catch(() => null);
    if (done) staged.push(done);
  }
  return staged;
}
