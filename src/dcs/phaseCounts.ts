import type { GtSession } from "./auth";
import { listProjectIssues, loadPmConfig } from "./issues";
import { listPmProjects, loadAssignmentsFromDcs } from "./persist";
import { mergeLocalSolverBindings } from "../domain/myTasks";
import { isCurrentBook, myTaskIds, orderByProjects, phaseCounts, type BookPhaseCounts } from "../domain/phaseCounts";
import { emptyAssignments, loadLocalAssignments } from "../domain/store";

/**
 * The count of the person's phases in each current book (`phaseCounts.ts`). Only the books not set aside in which the
 * person has tasks are read; each one's subtareas come from the copy kept in the device, asked only for what changed.
 */
export async function loadPhaseCounts(params: { session: GtSession; pmOrg: string; lang: string; contentOrg: string }): Promise<BookPhaseCounts[]> {
  const { session, pmOrg, lang, contentOrg } = params;
  const [index, config] = await Promise.all([listPmProjects(session, pmOrg, lang), loadPmConfig(session, pmOrg)]);
  const paused = new Set(config.paused.map((id) => id.toUpperCase()));
  const rows = await Promise.all(
    index
      // A project set aside by its id is not read at all; by its book, once its plan says which book it is.
      .filter((row) => !paused.has(row.projectId.toUpperCase()))
      .map(async (row): Promise<BookPhaseCounts | null> => {
        const fromDcs = await loadAssignmentsFromDcs(session, pmOrg, lang, row.projectId, contentOrg);
        const local = loadLocalAssignments(lang, row.projectId, contentOrg, pmOrg);
        const plan = fromDcs && fromDcs.teams.length ? mergeLocalSolverBindings(fromDcs, local) : local.teams.length ? local : (fromDcs ?? emptyAssignments(row.projectId, lang, contentOrg, pmOrg));
        if (!myTaskIds(plan, session.teams, pmOrg, session.username).size) return null;
        const book = (plan.books?.length === 1 ? plan.books[0]! : plan.book || row.projectId).toUpperCase();
        const { issues } = await listProjectIssues(session, pmOrg, row.projectId);
        if (!isCurrentBook({ projectId: row.projectId, book, plan, issues, paused: config.paused })) return null;
        const phases = phaseCounts({ plan, issues, sessionTeams: session.teams, pmOrg, login: session.username });
        return phases.length ? { projectId: plan.projectId || row.projectId, title: plan.title || row.title || row.projectId, book, phases } : null;
      }),
  );
  return orderByProjects(
    rows.filter((row): row is BookPhaseCounts => row !== null),
    config.projectOrder,
  );
}
