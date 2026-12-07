import type { DcsIssue } from "@ip-lms/dcs-client";
import { BOOKS } from "./books";
import { issueTaskId } from "./myTasks";
import { userInvolvedInProject } from "./store";
import { getStepRuntime, parseTaskProgressMarker } from "./taskProgress";
import type { AssignmentsDoc } from "./types";
import { countedWork } from "./workProgress";

/**
 * How many subtareas of a person's phase are still to begin, under way and finished, book by book (Abel, 7 December
 * 2026: the teams of each phase asked for it). Only the tasks the person's teams do (or that name the person), one
 * count for each phase. The subtareas are counted as «Avance» counts them (`countedWork`): no decisions, a passage
 * gathered into its chapter only once, and nothing the plan withdrew.
 */

export type SubtaskState = "pending" | "doing" | "done";

/** A phase of the person in one book: its name as the plan writes it (shown with `localizeName`) and its count. */
export type PhaseCount = { phaseId: string; name: string; pending: number; doing: number; done: number };

/** A book and the person's phases in it; `failed` when its subtareas could not be read (said, never shown as nothing). */
export type BookPhaseCounts = { projectId: string; title: string; book: string; phases: PhaseCount[]; failed?: true };

type Plan = Pick<AssignmentsDoc, "teams" | "phases">;
type SessionTeams = Parameters<typeof userInvolvedInProject>[1];

/**
 * Finished: closed (what `countedWork` keeps of the closed ones has every step done). Under way: open, and somebody
 * took it (assigned, or seated in a step) or something of it is done, even while it also waits on another task; open
 * with every step done (still to be handed in) is under way too. Still to begin: open and untouched, waiting on
 * another task or free to take.
 */
export function subtaskState(issue: DcsIssue, fraction: number): SubtaskState {
  if (issue.state === "closed") return "done";
  if (fraction > 0) return "doing";
  if (issue.assignee?.login || issue.assignees?.some((person) => person.login)) return "doing";
  const progress = parseTaskProgressMarker(issue.body ?? undefined);
  const seated = Object.keys(progress.steps ?? {}).some((stepId) => (getStepRuntime(progress, stepId).assignees ?? []).length > 0);
  return seated ? "doing" : "pending";
}

/** The tasks of a plan that are the person's: done by one of their teams of the organization, or naming them. */
export function myTaskIds(plan: Plan, sessionTeams: SessionTeams, pmOrg: string, login: string): Set<string> {
  const me = login.trim().toLowerCase();
  const teams = new Set((sessionTeams ?? []).filter((team) => team.organization?.name === pmOrg).map((team) => team.name));
  return new Set(
    plan.teams
      .filter((task) => (task.orgTeamName && teams.has(task.orgTeamName)) || task.memberIds.some((id) => id.trim().toLowerCase() === me))
      .map((task) => task.id),
  );
}

/** The person's phases of one book, in the order of the plan; a phase without subtareas of theirs is left out. */
export function phaseCounts(params: { plan: Plan; issues: DcsIssue[]; sessionTeams: SessionTeams; pmOrg: string; login: string }): PhaseCount[] {
  const { plan, issues } = params;
  const mine = myTaskIds(plan, params.sessionTeams, params.pmOrg, params.login);
  const phaseOf = new Map(plan.teams.map((task) => [task.id, task.phaseId]));
  const counts = new Map<string, PhaseCount>();
  for (const { issue, fraction } of countedWork(issues, plan)) {
    const taskId = issueTaskId(issue);
    const phaseId = phaseOf.get(taskId);
    if (!mine.has(taskId) || !phaseId) continue;
    const row = counts.get(phaseId) ?? { phaseId, name: "", pending: 0, doing: 0, done: 0 };
    row[subtaskState(issue, fraction)] += 1;
    counts.set(phaseId, row);
  }
  return [...plan.phases]
    .sort((a, b) => a.order - b.order)
    .flatMap((phase) => {
      const row = counts.get(phase.id);
      return row ? [{ ...row, name: phase.name }] : [];
    });
}

/**
 * A book being worked now: not set aside, and with some subtarea still open (one with every subtarea closed is
 * finished). Any team's subtarea counts: a book whose last phase is under way is current for the first phase too.
 */
export function isCurrentBook(params: { projectId: string; book: string; plan: Plan; issues: DcsIssue[]; paused: string[] }): boolean {
  const paused = new Set(params.paused.map((id) => id.toUpperCase()));
  if (paused.has(params.projectId.toUpperCase()) || paused.has(params.book.toUpperCase())) return false;
  return countedWork(params.issues, params.plan).some(({ issue }) => issue.state !== "closed");
}

const canon = (book: string): number => {
  const at = BOOKS.findIndex((row) => row.code === book.toUpperCase());
  return at < 0 ? BOOKS.length : at;
};

/** In the order of «Proyectos» (which names a project by its id or its book), then the rest in the order of the Bible. */
export function orderByProjects<T extends { projectId: string; book: string }>(rows: T[], projectOrder: string[]): T[] {
  const order = projectOrder.map((id) => id.toUpperCase());
  const place = (row: T): number => {
    const byId = order.indexOf(row.projectId.toUpperCase());
    const at = byId >= 0 ? byId : order.indexOf(row.book.toUpperCase());
    return at >= 0 ? at : order.length + canon(row.book);
  };
  return [...rows].sort((a, b) => place(a) - place(b));
}
