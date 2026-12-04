import { projectFromMilestone } from "./scope";
import type { DcsIssue } from "@ip-lms/dcs-client";
import type { GtSession } from "../dcs/auth";
import {
  isIssueAssignedTo,
  isIssueUnassigned,
  listMyIssues,
  listProjectIssues,
  listProjectOpenIssues,
  syncProjectOpenIssues,
} from "../dcs/issues";
import { loadAssignmentsFromDcs, listPmProjects } from "../dcs/persist";
import { parsePmFacetValue } from "./roles";
import {
  canClaimStep,
  canApproveStep,
  isStepActor,
  stepMaxAssignees,
  stepMinAssignees,
} from "./stepClaim";
import {
  emptyAssignments,
  loadLocalAssignments,
  projectAllowsSelfAssign,
  userInvolvedInProject,
} from "./store";
import {
  getStepRuntime,
  parseTaskProgressMarker,
  type TaskProgressMarker,
} from "./taskProgress";
import type { AssignmentsDoc, ProjectTask, TaskStep } from "./types";
import { parseWorkOrderMarker } from "./workOrder";
import { meetsTeamLevel, type LevelSource } from "./levels";
import { resolveSourcePackage } from "./sourcePackage";

export type MyTasksFilter = "mine" | "all" | "available";

export type MyTasksProjectBucket = {
  projectId: string;
  title: string;
  /** Self-assign is on and the user is on a linked org team. */
  browseProject: boolean;
  board: AssignmentsDoc;
  issues: DcsIssue[];
  /**
   * Every OPEN subtarea of the project, when known. Used to tell which
   * tasks are still waiting for others (see `waits.ts`); absent = unknown.
   */
  openIssues?: DcsIssue[];
  /** Every subtarea of the source project, when the plan waits on it (see `WaitRule.source`); absent = unknown. */
  sourceIssues?: DcsIssue[];
};

/**
 * Overlay local `solverAppId` / `steps` onto the DCS plan. Binding a tool or
 * claim policy in Fases y tareas is saved locally immediately; Mis tareas
 * previously only saw DCS and missed it until Entregar.
 */
export function mergeLocalSolverBindings(
  remote: AssignmentsDoc,
  local: AssignmentsDoc | null,
): AssignmentsDoc {
  if (!local?.teams?.length) return remote;
  const localById = new Map(local.teams.map((t) => [t.id, t]));
  let changed = false;
  const teams: ProjectTask[] = remote.teams.map((task) => {
    const loc = localById.get(task.id);
    if (!loc) return task;
    const solverAppId = loc.solverAppId?.trim() || task.solverAppId;
    const steps = loc.steps?.length ? loc.steps : task.steps;
    if (solverAppId === task.solverAppId && steps === task.steps) return task;
    changed = true;
    return {
      ...task,
      solverAppId: solverAppId || undefined,
      steps: steps?.length ? steps : undefined,
    };
  });
  return changed ? { ...remote, teams } : remote;
}

export function userOnTaskTeam(
  session: GtSession,
  pmOrg: string,
  task: ProjectTask | undefined,
): boolean {
  if (session.canManage) return true;
  const orgTeamName = task?.orgTeamName?.trim();
  if (!orgTeamName) return false;
  return (session.teams ?? []).some(
    (t) => t.organization?.name === pmOrg && t.name === orgTeamName,
  );
}

export function issueProjectId(issue: DcsIssue): string {
  return (
    projectFromMilestone(issue.milestone?.title) ||
    parseWorkOrderMarker(issue.body)?.book ||
    ""
  ).trim();
}

/** `pm/tarea:{id}` or work-order marker `teamId`. */
export function issueTaskId(issue: DcsIssue): string {
  return (
    (issue.labels ?? []).map((l) => parsePmFacetValue(l.name, "tarea")).find(Boolean) ||
    parseWorkOrderMarker(issue.body)?.teamId ||
    ""
  );
}

/** Member of the org team linked to this issue’s task. */
export function canClaimIssue(
  session: GtSession,
  pmOrg: string,
  issue: DcsIssue,
  board: AssignmentsDoc,
  /** The signed-in person's level, or the organization's levels to look it up for the task's team; unknown = not filtered. */
  myLevel?: LevelSource,
): boolean {
  if (!projectAllowsSelfAssign(board) || !isIssueUnassigned(issue)) return false;
  if (session.canManage) return true;
  const taskId = issueTaskId(issue);
  const task = taskId ? board.teams.find((t) => t.id === taskId) : undefined;
  if (!meetsTeamLevel(myLevel, task?.orgTeamName, session.username, task?.minLevel)) return false;
  const orgTeamName = task?.orgTeamName;
  if (!orgTeamName) return false;
  return (session.teams ?? []).some(
    (t) => t.organization?.name === pmOrg && t.name === orgTeamName,
  );
}

/**
 * Liberar: own work when self-assign is on; any assignee when `canManage`.
 */
export function canUnassignIssue(
  session: GtSession,
  issue: DcsIssue,
  browseProject: boolean,
): boolean {
  if (isIssueUnassigned(issue)) return false;
  if (session.canManage) return true;
  if (!browseProject) return false;
  return isIssueAssignedTo(issue, session.username);
}

export function filterProjectIssues(
  issues: DcsIssue[],
  filter: MyTasksFilter,
  username: string,
  board?: AssignmentsDoc,
): DcsIssue[] {
  if (filter === "all") return issues;
  if (filter === "available") return issues.filter(isIssueUnassigned);
  return issues.filter(
    (issue) =>
      isIssueAssignedTo(issue, username) ||
      (board ? userHasActiveStepRole(username, board, issue) : false),
  );
}

/**
 * Projects the worker should see: own open issues, plus full queues for
 * projects with `settings.allowSelfAssign` where the user is involved
 * (or is a gestor verifying the queue).
 */
export async function loadMyTasksProjects(params: {
  session: GtSession;
  pmOrg: string;
  lang: string;
  contentOrg: string;
  /**
   * The open subtareas of each project as read before (by project id, in capitals) and when: brought up to date
   * with what changed since, instead of read whole. Absent, or too old, the project is read whole.
   */
  known?: Record<string, { at: string; issues: DcsIssue[] }>;
}): Promise<MyTasksProjectBucket[]> {
  const { session, pmOrg, lang, contentOrg, known } = params;
  const [mine, index] = await Promise.all([
    listMyIssues(session, pmOrg),
    listPmProjects(session, pmOrg, lang).catch(() => [] as Awaited<ReturnType<typeof listPmProjects>>),
  ]);

  const titleById = new Map(index.map((row) => [row.projectId.toUpperCase(), row.title]));
  const projectIds = new Set<string>();
  for (const row of index) projectIds.add(row.projectId);
  for (const issue of mine) {
    const id = issueProjectId(issue);
    if (id) projectIds.add(id);
  }

  // Every project at once: one after another, the wait grew with each book the team had open.
  const loadBucket = async (projectId: string): Promise<MyTasksProjectBucket | null> => {
    // The open subtareas are asked for beside the plan, not after it: nearly every plan needs them (to browse a
    // queue, or for what each subtarea waits on), and asked after it they were one more wait on top.
    const prior = known?.[projectId.toUpperCase()];
    const open = prior
      ? syncProjectOpenIssues(session, pmOrg, projectId, prior).catch(() => listProjectOpenIssues(session, pmOrg, projectId))
      : listProjectOpenIssues(session, pmOrg, projectId);
    open.catch(() => undefined);
    const fromDcs = await loadAssignmentsFromDcs(session, pmOrg, lang, projectId, contentOrg);
    const local = loadLocalAssignments(lang, projectId, contentOrg, pmOrg);
    const doc =
      fromDcs && fromDcs.teams.length
        ? mergeLocalSolverBindings(fromDcs, local)
        : local.teams.length
          ? local
          : fromDcs ?? emptyAssignments(projectId, lang, contentOrg, pmOrg);
    const involved = userInvolvedInProject(doc, session.teams, pmOrg, session.username);
    const allow = projectAllowsSelfAssign(doc);
    // Gestores can browse open queues to verify publish; workers need team link.
    const browseProject = allow && (involved || Boolean(session.canManage));
    const mineInProject = mine.filter(
      (issue) => issueProjectId(issue).toUpperCase() === projectId.toUpperCase(),
    );

    if (!browseProject && !mineInProject.length) return null;

    const issues = browseProject ? await open : mineInProject;
    // Waiting only needs the other open subtareas of the project: used when the plan has rules.
    const hasWaits = doc.teams.some((t) => t.waitsFor?.length);
    const openIssues = browseProject
      ? issues
      : hasWaits
        ? await open.catch(() => undefined)
        : undefined;

    // A plan that waits on the source project needs that project's subtareas: the same book, in the organization
    // the source resources come from.
    const waitsOnSource = doc.teams.some((t) => t.waitsFor?.some((rule) => rule.source));
    const sourceIssues = waitsOnSource
      ? await listProjectIssues(session, resolveSourcePackage(doc.settings).owner, projectId).then((found) => found.issues).catch(() => undefined)
      : undefined;

    return {
      projectId: doc.projectId || projectId,
      title: doc.title || titleById.get(projectId.toUpperCase()) || projectId,
      browseProject,
      board: doc,
      issues,
      openIssues,
      sourceIssues,
    };
  };

  const ordered = [...projectIds].sort((a, b) => a.localeCompare(b, "es"));
  return (await Promise.all(ordered.map(loadBucket))).filter((bucket): bucket is MyTasksProjectBucket => bucket !== null);
}

export type StepClaimOffer = {
  projectId: string;
  projectTitle: string;
  issue: DcsIssue;
  task: ProjectTask;
  step: TaskStep;
  progress: TaskProgressMarker;
  seated: number;
  minSeats: number;
  maxSeats: number;
  action: "claim" | "approve";
};

function issueAssigneeLogin(issue: DcsIssue): string | undefined {
  return issue.assignee?.login || issue.assignees?.[0]?.login || undefined;
}

/** User is seated (or approving author) on an unfinished claim-mode step. */
export function userHasActiveStepRole(
  username: string,
  board: AssignmentsDoc,
  issue: DcsIssue,
): boolean {
  const taskId = issueTaskId(issue);
  const task = taskId ? board.teams.find((t) => t.id === taskId) : undefined;
  const steps = task?.steps ?? [];
  if (!steps.length) return false;
  const progress = parseTaskProgressMarker(issue.body ?? "");
  const fallback = issueAssigneeLogin(issue);
  return steps.some(
    (step) =>
      (step.claimMode === "exclusive" || step.claimMode === "pool") &&
      isStepActor(username, progress, step, fallback),
  );
}

/**
 * Exclusive/pool steps the current user can claim or approve now.
 * Scans open issues in browsable projects — independent of issue assignee.
 */
export function listStepClaimOffers(
  session: GtSession,
  pmOrg: string,
  buckets: MyTasksProjectBucket[],
): StepClaimOffer[] {
  const login = session.username;
  const offers: StepClaimOffer[] = [];

  for (const bucket of buckets) {
    if (!bucket.browseProject) continue;
    for (const issue of bucket.issues) {
      if ((issue.state ?? "").toLowerCase() === "closed") continue;
      // A decision carries its task's label but none of its steps: it is voted on, not joined. Offered here, whoever
      // manages saw «EZR 1:7 · Decidir: …» as a second «Palabras clave TPS» card with «Revisar» (3 December).
      if (parseWorkOrderMarker(issue.body ?? "")?.key.includes("|decision:")) continue;
      const taskId = issueTaskId(issue);
      const task = taskId
        ? bucket.board.teams.find((t) => t.id === taskId)
        : undefined;
      if (!task || !userOnTaskTeam(session, pmOrg, task)) continue;
      const steps = task.steps ?? [];
      if (!steps.length) continue;
      const progress = parseTaskProgressMarker(issue.body ?? "");
      const issueAssignee = issueAssigneeLogin(issue);
      for (const step of steps) {
        const mode = step.claimMode ?? "none";
        if (mode !== "exclusive" && mode !== "pool") continue;
        const seating = getStepRuntime(progress, step.id);
        const base = {
          projectId: bucket.projectId,
          projectTitle: bucket.title,
          issue,
          task,
          step,
          progress,
          seated: seating.assignees.length,
          minSeats: stepMinAssignees(step),
          maxSeats: stepMaxAssignees(step),
        };
        if (canClaimStep(login, steps, progress, step, undefined, issueAssignee)) {
          offers.push({ ...base, action: "claim" });
        } else if (canApproveStep(login, progress, step, issueAssignee)) {
          offers.push({ ...base, action: "approve" });
        }
      }
    }
  }

  return offers.sort((a, b) => {
    const byAction = a.action.localeCompare(b.action);
    if (byAction) return byAction;
    const byProj = a.projectTitle.localeCompare(b.projectTitle, "es");
    if (byProj) return byProj;
    const byBook = a.issue.title.localeCompare(b.issue.title, "es");
    if (byBook) return byBook;
    return a.step.name.localeCompare(b.step.name, "es");
  });
}

/**
 * The list as read, with some subtareas read again since (one request each, right after the person finished or
 * handed something on): their cards change at once instead of after the whole list is read again, which on a big book
 * takes seconds (Abel, 4 December 2026: the task just finished stayed on screen until then). A subtarea now closed
 * leaves the list; one the list did not have is not added (whether it is the person's is for the whole reading).
 */
export function withIssuesRead(projects: MyTasksProjectBucket[], read: DcsIssue[]): MyTasksProjectBucket[] {
  if (!read.length) return projects;
  const byNumber = new Map(read.map((issue) => [issue.number, issue]));
  const swap = (issues: DcsIssue[]) => {
    if (!issues.some((issue) => byNumber.has(issue.number))) return issues;
    return issues.flatMap((issue) => {
      const now = byNumber.get(issue.number);
      if (!now) return [issue];
      return (now.state ?? "open").toLowerCase() === "closed" ? [] : [now];
    });
  };
  return projects.map((bucket) => {
    const issues = swap(bucket.issues);
    const openIssues = bucket.openIssues ? swap(bucket.openIssues) : undefined;
    return issues === bucket.issues && openIssues === bucket.openIssues ? bucket : { ...bucket, issues, ...(openIssues ? { openIssues } : {}) };
  });
}
