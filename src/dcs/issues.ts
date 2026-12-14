import { noticesAfterClose, noticesAfterDecision, noticesAfterProgress, noticesAfterPublish, noticesAfterRelease } from "./notices";
import { activeScope, issueInScope, projectFromMilestone, scopeFolder, scopeLabelName, scopedMilestone } from "../domain/scope";
import {
  addIssueAssignees,
  getIssue,
  addIssueLabels,
  addTeamMember,
  addTeamRepo,
  createIssue,
  createIssueComment,
  createLabel,
  createMilestone,
  createOrUpdateContents,
  createTeam,
  DcsApiError,
  editIssue,
  getContents,
  getRawContent,
  listLabels,
  listMilestones,
  listOrgTeams,
  listRepoIssues,
  listTeamMembers,
  listTeamRepos,
  removeTeamMember,
  request,
  searchIssues,
  type DcsIssue,
  type DcsTeam,
} from "@ip-lms/dcs-client";
import type { Assignment, AssignmentsDoc, InventoryDoc, Team } from "../domain/types";
import { PM_REPO_NAME } from "../domain/types";
import { upsertTaskProgressInBody, type TaskProgressMarker, TASK_PROGRESS_SCHEMA, parseTaskProgressMarker, stampDoneSteps } from "../domain/taskProgress";
import { withSourcesNoted } from "./stepSources";
import { AlreadyTakenError, afterTake, beforeTake } from "../domain/takeFree";
import {
  mirroredOrgTeamName,
  normalizePmConfig,
  pmFacetLabel,
  pmRootLabel,
  teamHasReposForTask,
  type PmConfig,
  type TeamRepoEligibility,
  DEFAULT_PM_CONFIG,
  DEFAULT_PM_NAMESPACE,
  parsePmFacetValue,
  isPmLabel,
} from "../domain/roles";
import {
  DEFAULT_SOLVERS_CATALOG,
  normalizeSolversCatalog,
  upgradeShippedTools,
  withShippedTools,
  type SolversCatalog,
} from "../domain/solvers";
import { normalizeProjectId } from "../domain/books";
import { allPages } from "../domain/pages";
import { canSyncFrom, changesSince, mergeAllChanged, mergeChanged, wholeIsRecent } from "../domain/issueSync";
import { slimIssue } from "../domain/myTasksCache";
import { deviceStore, type DeviceStore } from "../lib/deviceStore";
import { door43Writes } from "./door43Gate";
import { pageSizeFor, SAFE_PAGE } from "./pageSize";
import {
  encodeWorkOrderMarker,
  indexWorkIssues,
  parseWorkOrderMarker,
  planKeeps,
  refreshedIssueBody,
  workOrderIssueBody,
  workOrderIssueTitle,
  publishableWorkOrders,
  type WorkOrder,
} from "../domain/workOrder";
import { reviewWorkOrders } from "../domain/reviewTask";
import { closedIntoNote, gatheredNote, planRegroup } from "../domain/regroupByChapter";
import { processPlan } from "../domain/processes";
import { parseItemKey, uid } from "../domain/assignment";
import { formatChatEvent } from "../domain/chatEvent";
import { dcsConfig } from "./config";
import type { GtSession } from "./auth";
import { updateIssueBody } from "./issueQueue";
import { ensurePmRepo, loadAssignmentsFromDcs, loadInventoryFromDcs, saveProjectToDcs } from "./persist";

const FACET_COLORS: Record<string, string> = {
  "recurso:tpl": "1d4ed8",
  "recurso:tps": "7c3aed",
  "recurso:notas": "0f766e",
  "recurso:preguntas": "b45309",
  "recurso:academia": "be123c",
  "recurso:palabras": "a21caf",
  "recurso:bundle": "475569",
  "estado:en-curso": "ea580c",
  equipo: "64748b",
  tarea: "0d9488",
  cap: "94a3b8",
  root: "0f172a",
};

function configPath(): string {
  return `${scopeFolder()}config.json`;
}

function solversPath(): string {
  return "solvers.json";
}

function labelColorFor(name: string, namespaceId: string): string {
  if (name === namespaceId) return FACET_COLORS.root;
  const withoutNs = name.startsWith(`${namespaceId}/`) ? name.slice(namespaceId.length + 1) : name;
  if (FACET_COLORS[withoutNs]) return FACET_COLORS[withoutNs];
  if (withoutNs.startsWith("equipo:")) return FACET_COLORS.equipo;
  if (withoutNs.startsWith("tarea:")) return FACET_COLORS.tarea;
  if (withoutNs.startsWith("libro:")) return FACET_COLORS.cap;
  if (withoutNs.startsWith("cap:")) return FACET_COLORS.cap;
  if (withoutNs.startsWith("estado:")) return FACET_COLORS["estado:en-curso"];
  return "ededed";
}

/** Labels every platform issue must carry for searchable namespacing. */
export function pmIssueLabelNames(
  order: Pick<WorkOrder, "resource" | "teamId" | "teamName" | "chapter" | "book">,
  namespaceId: string = DEFAULT_PM_NAMESPACE,
): string[] {
  const labels = [
    pmRootLabel(namespaceId),
    pmFacetLabel("recurso", order.resource, namespaceId),
    // Stable ProjectTask id — preferred filter for “subtareas de esta tarea”.
    pmFacetLabel("tarea", order.teamId, namespaceId),
    // Legacy facet (display name of the project task). Kept for older boards/filters.
    pmFacetLabel("equipo", order.teamName, namespaceId),
    pmFacetLabel("cap", order.chapter, namespaceId),
  ];
  if (order.book) {
    labels.push(pmFacetLabel("libro", order.book.toUpperCase(), namespaceId));
  }
  // A scoped workspace marks its issues so another workspace in the same organization never lists them.
  if (activeScope()) labels.push(scopeLabelName(activeScope(), namespaceId));
  return labels;
}

/** Read `pm/tarea:{taskId}` from an issue, if present. */
export function issueProjectTaskId(
  issue: DcsIssue,
  namespaceId: string = DEFAULT_PM_NAMESPACE,
): string | null {
  for (const label of issue.labels ?? []) {
    const value = parsePmFacetValue(label.name, "tarea", namespaceId);
    if (value) return value;
  }
  const marker = parseWorkOrderMarker(issue.body);
  return marker?.teamId ?? null;
}

/**
 * True when an issue belongs to this product.
 * DCS `labels=` drops unknown names (“Non existent labels are discarded”),
 * so server-side search can return every assigned issue — this is the real gate.
 */
export function isPmNamespacedIssue(
  issue: DcsIssue,
  namespaceId: string = DEFAULT_PM_NAMESPACE,
): boolean {
  if ((issue.labels ?? []).some((l) => isPmLabel(l.name, namespaceId))) return true;
  if (parseWorkOrderMarker(issue.body)) return true;
  return false;
}

function isGatewayTasksRepo(issue: DcsIssue): boolean {
  const name = issue.repository?.name;
  if (name === PM_REPO_NAME) return true;
  const full = issue.repository?.full_name;
  if (full?.endsWith(`/${PM_REPO_NAME}`)) return true;
  // Search payloads sometimes omit repository; don't reject solely for that —
  // label/marker check already ran.
  return !issue.repository;
}

type PmSearch = {
  state?: "open" | "closed" | "all";
  milestones?: string[];
  team?: string;
  assigned?: boolean;
  /** Only what changed after this moment (RFC 3339). */
  since?: string;
  maxPages?: number;
  namespaceId?: string;
};

/**
 * Pages to read when a whole project (or all a team has open) is needed: 200 of 50, ten thousand subtareas. What
 * holds a subtarea back, what is free and what already exists are only right with every subtarea in hand: Nehemías
 * started with 1.221 open, and a read stopped at 1.000 left out its oldest ones (all of the TPL), so the group
 * reading of the TPS looked free, and publishing the plan again would have made the unseen ones twice.
 */
const WHOLE_PROJECT_PAGES = 200;

/**
 * Searches being answered right now. A screen asks several things at once and two of them are often the same search
 * (what I closed this week, what I closed with a conflict): they share one request instead of making Door43 answer
 * twice. Nothing is kept once the answer arrives.
 */
const searching = new Map<string, Promise<DcsIssue[]>>();

function searchPmIssues(session: GtSession, org: string, opts: PmSearch): Promise<DcsIssue[]> {
  const key = JSON.stringify([session.host, session.username, org, scopeFolder(), opts]);
  const running = searching.get(key);
  if (running) return running.then((issues) => [...issues]);
  const request = searchPmIssuesNow(session, org, opts).finally(() => searching.delete(key));
  searching.set(key, request);
  return request.then((issues) => [...issues]);
}

async function searchPmIssuesNow(session: GtSession, org: string, opts: PmSearch): Promise<DcsIssue[]> {
  return (await readPmIssues(session, org, opts)).issues;
}

/**
 * The search itself, and whether it reached the end: `whole` is false when its last page came back full, so there may
 * be more than was read. Counted on what Door43 answered, before what is not of the space is set aside.
 */
async function readPmIssues(session: GtSession, org: string, opts: PmSearch): Promise<{ issues: DcsIssue[]; whole: boolean }> {
  const config = dcsConfig(session.host);
  const namespaceId = opts.namespaceId ?? DEFAULT_PM_NAMESPACE;
  // `maxPages` counts pages of 50, as it always did; with bigger pages, fewer of them reach as far.
  const size = await pageSizeFor(session.host);
  const maxPages = Math.max(1, Math.ceil(((opts.maxPages ?? 10) * SAFE_PAGE) / size));
  const issues = await allPages(
    (page) =>
      searchIssues(config, {
        token: session.token,
        owner: org,
        labels: [pmRootLabel(namespaceId)],
        milestones: opts.milestones?.map((m) => scopedMilestone(m)),
        team: opts.team,
        assigned: opts.assigned,
        since: opts.since,
        type: "issues",
        state: opts.state ?? "open",
        page,
        limit: size,
      }),
    // Four pages of 500 at once after the first would mostly come back empty: a book rarely passes 1.500.
    { limit: size, maxPages, window: size > SAFE_PAGE ? 2 : 4 },
  );
  return {
    issues: issuesOfMilestones(
      issues.filter((issue) => isPmNamespacedIssue(issue, namespaceId) && isGatewayTasksRepo(issue) && issueInScope(issue)),
      opts.milestones,
    ),
    whole: issues.length < maxPages * size,
  };
}

/**
 * Only the issues of the projects asked for. Door43 ignores a milestone filter that names a milestone it does not
 * have (a project that has no subtareas yet) and answers with every issue of the organization: taking that answer as
 * «the subtareas of this project» made starting a second book close all the subtareas of the first.
 */
export function issuesOfMilestones<T extends { milestone?: { title?: string } | null }>(issues: T[], projects: string[] | undefined): T[] {
  if (!projects?.length) return issues;
  const wanted = new Set(projects.map((id) => projectFromMilestone(id).toUpperCase()));
  return issues.filter((issue) => wanted.has(projectFromMilestone(issue.milestone?.title).toUpperCase()));
}

/**
 * The team settings read a moment ago. One screen asks for them from many places (each project it lists, the levels,
 * the repositories), so without this the same small file was fetched five times in a row. A few seconds is enough
 * to cover one load of a screen; saving them here forgets what was read.
 */
const PM_CONFIG_FRESH_MS = 10_000;
const pmConfigRead = new Map<string, { at: number; value: Promise<PmConfig> }>();

export function forgetPmConfig(): void {
  pmConfigRead.clear();
}

export function loadPmConfig(session: GtSession, org: string): Promise<PmConfig> {
  const key = `${session.host}|${session.username}|${org}|${configPath()}`;
  const read = pmConfigRead.get(key);
  if (read && Date.now() - read.at < PM_CONFIG_FRESH_MS) return read.value.then((value) => structuredClone(value));
  const value = loadPmConfigNow(session, org);
  pmConfigRead.set(key, { at: Date.now(), value });
  return value.then((config) => structuredClone(config));
}

async function loadPmConfigNow(session: GtSession, org: string): Promise<PmConfig> {
  const config = dcsConfig(session.host);
  try {
    const raw = await getRawContent(config, org, PM_REPO_NAME, configPath(), {
      token: session.token,
    });
    return normalizePmConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PM_CONFIG };
  }
}

export async function loadSolversCatalog(
  session: GtSession,
  org: string,
): Promise<SolversCatalog> {
  if (!org) return DEFAULT_SOLVERS_CATALOG;
  const config = dcsConfig(session.host);
  try {
    const raw = await getRawContent(config, org, PM_REPO_NAME, solversPath(), {
      token: session.token,
    });
    const catalog = normalizeSolversCatalog(JSON.parse(raw));
    if (catalog.solvers.length) {
      const upgraded = upgradeShippedTools(catalog);
      if (upgraded !== catalog) {
        void saveSolversCatalog(session, org, upgraded).catch(() => undefined);
      }
      return withShippedTools(upgraded);
    }
  } catch {
    /* missing or unreadable — seed defaults below */
  }
  // First-time / empty: persist shipped defaults so gestores see a real list.
  try {
    await saveSolversCatalog(session, org, DEFAULT_SOLVERS_CATALOG);
  } catch {
    /* read-only token — still use defaults in-memory */
  }
  return DEFAULT_SOLVERS_CATALOG;
}

export async function saveSolversCatalog(
  session: GtSession,
  org: string,
  catalog: SolversCatalog,
): Promise<void> {
  await ensurePmRepo(session, org);
  const config = dcsConfig(session.host);
  const normalized = normalizeSolversCatalog(catalog);
  const body: SolversCatalog = {
    schema: normalized.schema,
    solvers: normalized.solvers.length ? normalized.solvers : DEFAULT_SOLVERS_CATALOG.solvers,
  };
  let sha: string | undefined;
  try {
    const existing = await getContents(config, org, PM_REPO_NAME, solversPath(), {
      token: session.token,
    });
    if (!Array.isArray(existing) && existing.sha) sha = existing.sha;
  } catch {
    sha = undefined;
  }
  await createOrUpdateContents(config, org, PM_REPO_NAME, solversPath(), {
    content: `${JSON.stringify(body, null, 2)}\n`,
    message: "Actualizar catálogo de herramientas (solvers)",
    sha,
    token: session.token,
  });
}

export async function savePmConfig(
  session: GtSession,
  org: string,
  pmConfig: PmConfig,
): Promise<void> {
  await ensurePmRepo(session, org);
  forgetPmConfig();
  const config = dcsConfig(session.host);
  let sha: string | undefined;
  try {
    const existing = await getContents(config, org, PM_REPO_NAME, configPath(), {
      token: session.token,
    });
    if (!Array.isArray(existing) && existing.sha) sha = existing.sha;
  } catch {
    sha = undefined;
  }
  await createOrUpdateContents(config, org, PM_REPO_NAME, configPath(), {
    content: `${JSON.stringify(pmConfig, null, 2)}\n`,
    message: "Actualizar config de TAS",
    sha,
    token: session.token,
  });
  forgetPmConfig();
}

/**
 * Changes the order the projects are worked in, or sets one aside, on the config as it is now: it is read again
 * right before writing, so that what another manager changed meanwhile (a level, a coordinator) is not undone.
 */
export async function updateProjectPriority(
  session: GtSession,
  org: string,
  change: (now: Pick<PmConfig, "projectOrder" | "paused">) => Pick<PmConfig, "projectOrder" | "paused">,
): Promise<PmConfig> {
  forgetPmConfig();
  const now = await loadPmConfig(session, org);
  const next = { ...now, ...change({ projectOrder: now.projectOrder, paused: now.paused }) };
  await savePmConfig(session, org, next);
  return next;
}

/**
 * Link a project task to an existing DCS org team.
 * Does **not** create org teams. Optionally grants missing repos (admin)
 * and pulls org members into `task.memberIds` for local auto-assign.
 */
export async function assignOrgTeamToTask(params: {
  session: GtSession;
  org: string;
  lang: string;
  task: Team;
  orgTeam: DcsTeam;
  /** Try `addTeamRepo` for each missing required repo. */
  grantMissingRepos?: boolean;
  /** Replace task.memberIds with current org team member logins. */
  pullMembers?: boolean;
  pmConfig?: PmConfig;
}): Promise<{
  task: Team;
  eligibility: TeamRepoEligibility;
  warnings: string[];
  memberLogins: string[];
}> {
  const {
    session,
    org,
    lang,
    task,
    orgTeam,
    grantMissingRepos = false,
    pullMembers = true,
  } = params;
  const config = dcsConfig(session.host);
  const resolved = params.pmConfig ?? (await loadPmConfig(session, org));
  const warnings: string[] = [];

  let repoNames: string[] = [];
  try {
    const repos = await listTeamRepos(config, orgTeam.id, session.token, { limit: 100 });
    repoNames = repos.map((r) => r.name);
  } catch (err) {
    throw enrich403(err, `No se pudieron listar los repos del equipo ${orgTeam.name}.`);
  }

  let eligibility = teamHasReposForTask(repoNames, task, lang, resolved);

  if (!eligibility.ok && grantMissingRepos) {
    for (const repo of eligibility.missing) {
      try {
        await addTeamRepo(config, orgTeam.id, org, repo, session.token);
        repoNames = [...repoNames, repo];
      } catch (err) {
        const status = err instanceof DcsApiError ? err.status : 0;
        if (status === 404) {
          warnings.push(`Repo ${org}/${repo} no existe todavía; se omitió.`);
        } else if (status === 403) {
          warnings.push(`Sin permiso para añadir ${repo} al equipo ${orgTeam.name}.`);
        } else {
          warnings.push(
            `No se pudo añadir ${repo}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
    }
    eligibility = teamHasReposForTask(repoNames, task, lang, resolved);
  }

  if (!eligibility.ok) {
    const missing = eligibility.missing.join(", ");
    throw new Error(
      `El equipo ${orgTeam.name} no tiene todos los repos de esta tarea (faltan: ${missing}).` +
        (session.canManage
          ? " Puedes concederlos si eres gestor."
          : " Pide a un gestor que conceda el acceso."),
    );
  }

  let memberLogins: string[] = task.memberIds;
  if (pullMembers) {
    try {
      const members = await listTeamMembers(config, orgTeam.id, session.token);
      memberLogins = members.map((m) => m.login);
    } catch (err) {
      warnings.push(
        `No se pudieron leer miembros de ${orgTeam.name}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  return {
    task: {
      ...task,
      orgTeamId: orgTeam.id,
      orgTeamName: orgTeam.name,
      memberIds: pullMembers ? memberLogins : task.memberIds,
    },
    eligibility,
    warnings,
    memberLogins,
  };
}

/**
 * @deprecated Prefer {@link assignOrgTeamToTask}. Kept for reference; creates a
 * mirrored org team — do not call from UI.
 */
export async function syncTeamToOrg(
  session: GtSession,
  org: string,
  team: Team,
  lang: string,
  pmConfig?: PmConfig,
): Promise<{ team: Team; orgTeam: DcsTeam; warnings: string[] }> {
  const config = dcsConfig(session.host);
  const resolved = pmConfig ?? (await loadPmConfig(session, org));
  const warnings: string[] = [];
  const desiredName = mirroredOrgTeamName(team.name, resolved.teamPrefix);

  let orgTeam: DcsTeam | undefined;
  try {
    const existing = await listOrgTeams(config, org, session.token);
    orgTeam =
      existing.find((t) => t.id === team.orgTeamId) ||
      existing.find((t) => t.name === desiredName) ||
      existing.find((t) => t.name === team.orgTeamName);
  } catch (err) {
    throw enrich403(err, "No se pudieron listar los equipos de la organización.");
  }

  if (!orgTeam) {
    try {
      orgTeam = await createTeam(config, org, {
        name: desiredName,
        description: team.description || `Equipo TAS: ${team.name}`,
        permission: "write",
        canCreateOrgRepo: false,
        includesAllRepositories: false,
        units: ["repo.code", "repo.issues"],
        token: session.token,
      });
    } catch (err) {
      throw enrich403(
        err,
        "No se pudo crear el equipo en la organización (hace falta ser admin/owner de la org).",
      );
    }
  }

  const result = await assignOrgTeamToTask({
    session,
    org,
    lang,
    task: team,
    orgTeam,
    grantMissingRepos: true,
    pullMembers: false,
    pmConfig: resolved,
  });

  // Legacy: also push local members onto the org team.
  try {
    const current = await listTeamMembers(config, orgTeam.id, session.token);
    const currentLogins = new Set(current.map((m) => m.login.toLowerCase()));
    const desired = new Set(team.memberIds.map((id) => id.toLowerCase()));

    for (const login of desired) {
      if (currentLogins.has(login)) continue;
      try {
        await addTeamMember(config, orgTeam.id, login, session.token);
      } catch (err) {
        warnings.push(
          `No se pudo añadir @${login}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    for (const member of current) {
      if (desired.has(member.login.toLowerCase())) continue;
      try {
        await removeTeamMember(config, orgTeam.id, member.login, session.token);
      } catch (err) {
        warnings.push(
          `No se pudo quitar @${member.login}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  } catch (err) {
    warnings.push(
      `No se pudieron sincronizar miembros: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  return {
    team: result.task,
    orgTeam,
    warnings: [...result.warnings, ...warnings],
  };
}

function enrich403(err: unknown, message: string): Error {
  if (err instanceof DcsApiError && err.status === 403) {
    return new Error(message);
  }
  return err instanceof Error ? err : new Error(String(err));
}

async function ensureLabel(
  session: GtSession,
  org: string,
  name: string,
  color: string,
  cache: Map<string, number>,
): Promise<number> {
  const existing = cache.get(name);
  if (existing) return existing;
  const config = dcsConfig(session.host);
  const labels = await listLabels(config, org, PM_REPO_NAME, { token: session.token, limit: 100 });
  for (const label of labels) cache.set(label.name, label.id);
  if (cache.has(name)) return cache.get(name)!;
  const created = await createLabel(config, org, PM_REPO_NAME, {
    token: session.token,
    name,
    color,
    description: name,
  });
  cache.set(created.name, created.id);
  return created.id;
}

async function ensureMilestone(
  session: GtSession,
  org: string,
  projectTitle: string,
  cache: Map<string, number>,
): Promise<number> {
  const title = scopedMilestone(projectTitle);
  if (cache.has(title)) return cache.get(title)!;
  const config = dcsConfig(session.host);
  const list = await listMilestones(config, org, PM_REPO_NAME, {
    token: session.token,
    state: "all",
    name: title,
    limit: 50,
  });
  for (const ms of list) cache.set(ms.title, ms.id);
  if (cache.has(title)) return cache.get(title)!;
  const created = await createMilestone(config, org, PM_REPO_NAME, {
    token: session.token,
    title,
    description: `Libro ${title}`,
  });
  cache.set(created.title, created.id);
  return created.id;
}

export type PublishProgress = {
  total: number;
  done: number;
  created: number;
  updated: number;
  current?: string;
};

export type PublishPreview = {
  created: number;
  updated: number;
  closed: number;
  totalOrders: number;
  /** Open work-order issues already on the milestone. */
  existingOpen: number;
  /** True when open issues would be closed because their keys left the plan. */
  scopeChanged: boolean;
};

/**
 * Dry-run of publish: same key matching as publishWorkOrders, no writes.
 */
export async function previewPublishWorkOrders(params: {
  session: GtSession;
  org: string;
  board: AssignmentsDoc;
  inventory: InventoryDoc;
  orders?: WorkOrder[];
  retireOrphans?: boolean;
}): Promise<PublishPreview> {
  const { session, org, board, inventory } = params;
  const retireOrphans = params.retireOrphans !== false;
  const pmConfig = await loadPmConfig(session, org);
  const projectId = normalizeProjectId(board.projectId || board.book);

  const existing = await searchPmIssues(session, org, {
    state: "all",
    milestones: [projectId],
    maxPages: WHOLE_PROJECT_PAGES,
    namespaceId: pmConfig.namespaceId,
  });

  const known = indexWorkIssues(existing);
  const orders = params.orders ?? publishableWorkOrders(board, inventory, known.find);
  let existingOpen = 0;
  for (const issue of existing) {
    if (parseWorkOrderMarker(issue.body) && issue.state !== "closed") existingOpen += 1;
  }

  const keeps = planKeeps(orders);
  let created = 0;
  let updated = 0;
  let closed = 0;
  for (const order of orders) {
    if (known.find(order)) updated += 1;
    else created += 1;
  }
  if (retireOrphans) {
    for (const issue of existing) {
      if (issue.state === "closed") continue;
      const marker = parseWorkOrderMarker(issue.body);
      if (!marker || keeps(marker)) continue;
      closed += 1;
    }
  }

  return {
    created,
    updated,
    closed,
    totalOrders: orders.length,
    existingOpen,
    scopeChanged: closed > 0,
  };
}

/** How many subtareas are written to Door43 at the same time when a plan is published. */
const PUBLISH_AT_ONCE = 4;

/**
 * Publish work orders as issues in the PM repo. Idempotent via the HTML marker key.
 */
export async function publishWorkOrders(params: {
  session: GtSession;
  org: string;
  board: AssignmentsDoc;
  inventory: InventoryDoc;
  orders?: WorkOrder[];
  /**
   * When true (default), close open work-order issues whose keys are no longer in the plan.
   * Existing issues keep their state: closed ones stay closed.
   */
  retireOrphans?: boolean;
  /**
   * Leave whoever has a subtarea where they are unless the plan itself names somebody. For publishing again from a
   * screen that only changed the plan: people take work in Door43, and the plan in hand may not know it yet.
   */
  keepAssignees?: boolean;
  onProgress?: (progress: PublishProgress) => void;
}): Promise<{ created: number; updated: number; closed: number; issues: DcsIssue[] }> {
  const { session, org, board, inventory, onProgress } = params;
  const retireOrphans = params.retireOrphans !== false;
  await ensurePmRepo(session, org);
  const config = dcsConfig(session.host);
  const pmConfig = await loadPmConfig(session, org);
  const namespaceId = pmConfig.namespaceId;
  const labelCache = new Map<string, number>();
  const milestoneCache = new Map<string, number>();
  const projectId = normalizeProjectId(board.projectId || board.book);

  const existing = await searchPmIssues(session, org, {
    state: "all",
    milestones: [projectId],
    maxPages: WHOLE_PROJECT_PAGES,
    namespaceId,
  });

  // By key, or by what the subtarea covers: the same work must never be planned twice (see `workIdentity`).
  const known = indexWorkIssues(existing);
  const orders = params.orders ?? publishableWorkOrders(board, inventory, known.find);

  let created = 0;
  let updated = 0;
  let closed = 0;
  const results: DcsIssue[] = [];
  /** The subtareas this run created (the rest already existed). */
  const fresh: DcsIssue[] = [];
  const keeps = planKeeps(orders);

  // Labels and the milestone are shared by many subtareas: they are made first, one at a time, so that two
  // subtareas never try to create the same one. The subtareas themselves then go a few at a time, which is what
  // takes long on a real server.
  const prepared: { order: (typeof orders)[number]; labelIds: number[]; milestoneId: number | undefined }[] = [];
  for (const order of orders) {
    prepared.push({ order, labelIds: await workOrderLabelIds(session, org, order, namespaceId, labelCache), milestoneId: await ensureMilestone(session, org, projectId, milestoneCache) });
  }

  let finished = 0;
  let next = 0;
  async function worker() {
    while (next < prepared.length) {
      const { order, labelIds, milestoneId } = prepared[next++];
      const title = workOrderIssueTitle(order);
      const body = workOrderIssueBody(order);
      const found = known.find(order);

      if (found) {
        // A closed subtarea means the work finished; the plan carries no "reopen" signal,
        // so publishing again only refreshes its text and never touches its state. Nor what its text keeps of the
        // work in hand: its steps and its review.
        const fields = {
          title,
          milestone: milestoneId,
          ...(params.keepAssignees && !order.assignee ? {} : { assignees: order.assignee ? [order.assignee.personId] : [] }),
        };
        // The listing above may be minutes old by the last of hundreds: a text the plan changes is written on the
        // subtarea read again, in its queue, so a mark or a count saved meanwhile is kept (#162). A text it does not
        // change is not sent, and needs no reading.
        const edited =
          refreshedIssueBody(order, found.body) === (found.body ?? "")
            ? await editIssue(config, org, PM_REPO_NAME, found.number, { token: session.token, ...fields })
            : await updateIssueBody({ session, pmOrg: org, issueNumber: found.number, change: (latest) => refreshedIssueBody(order, latest.body), also: fields });
        if (labelIds.length) {
          try {
            await addIssueLabels(config, org, PM_REPO_NAME, found.number, labelIds, session.token);
          } catch {
            /* ignore */
          }
        }
        updated += 1;
        results.push(edited);
      } else {
        const issue = await createIssue(config, org, PM_REPO_NAME, {
          token: session.token,
          title,
          body,
          milestone: milestoneId,
          labels: labelIds,
          assignees: order.assignee ? [order.assignee.personId] : undefined,
        });
        created += 1;
        results.push(issue);
        fresh.push(issue);
        known.add(order, issue);
      }
      finished += 1;
      onProgress?.({ total: orders.length, done: finished, created, updated, current: order.label });
    }
  }
  onProgress?.({ total: orders.length, done: 0, created, updated, current: orders[0]?.label ?? "" });
  await Promise.all(Array.from({ length: Math.min(PUBLISH_AT_ONCE, prepared.length) }, worker));

  if (retireOrphans) {
    for (const issue of existing) {
      if (issue.state === "closed") continue;
      const marker = parseWorkOrderMarker(issue.body);
      if (!marker || keeps(marker)) continue;
      try {
        const closedIssue = await editIssue(config, org, PM_REPO_NAME, issue.number, {
          token: session.token,
          state: "closed",
        });
        closed += 1;
        results.push(closedIssue);
      } catch {
        /* best-effort retirement */
      }
    }
  }

  onProgress?.({
    total: orders.length,
    done: orders.length,
    created,
    updated,
  });

  // Each person hears once how many subtareas are free for a team of theirs, not once per subtarea.
  if (fresh.length) noticesAfterPublish(session, params.org, params.board, fresh, results.filter((issue) => issue.state !== "closed"));
  return { created, updated, closed, issues: results };
}

/**
 * The labels of a subtarea of the plan, made when missing, one at a time (two subtareas must never try to create the
 * same one). A label that cannot be made (no admin) is left out.
 */
async function workOrderLabelIds(session: GtSession, org: string, order: WorkOrder, namespaceId: string, cache: Map<string, number>, extra: string[] = []): Promise<number[]> {
  const ids: number[] = [];
  for (const name of [...pmIssueLabelNames(order, namespaceId), ...extra]) {
    try {
      ids.push(await ensureLabel(session, org, name, labelColorFor(name, namespaceId), cache));
    } catch {
      /* label creation may fail without admin; continue without it */
    }
  }
  return ids;
}

export type RegroupSummary = {
  /** Chapters whose subtask was made open, made closed, or already there. */
  opened: string[];
  finished: string[];
  already: string[];
  /** Passage subtasks closed into their chapter's. */
  gathered: string[];
};

/**
 * One subtask per chapter for a task cut by passage (see `domain/regroupByChapter.ts`): the plan says so, a subtask
 * is made for each chapter that had passages, and the open passages are closed into it with a line in each
 * conversation. Run again, it goes on where it stopped. With `dry`, it writes nothing and says what it would do.
 * Nobody is notified: it is the same work, gathered.
 */
export async function regroupTaskByChapter(params: {
  session: GtSession;
  org: string;
  lang: string;
  contentOrg: string;
  projectId: string;
  taskId: string;
  /** The task takes the steps its process gives it now (Alinear: one step for the whole team of the chapter). */
  stepsFromProcess?: boolean;
  dry?: boolean;
  say?: (line: string) => void;
}): Promise<RegroupSummary> {
  const { session, org, lang, contentOrg, projectId, taskId } = params;
  const say = params.say ?? (() => undefined);
  const config = dcsConfig(session.host);
  const board = await loadAssignmentsFromDcs(session, org, lang, projectId, contentOrg);
  const inventory = await loadInventoryFromDcs(session, org, lang, projectId);
  if (!board || !inventory) throw new Error(`No se pudo leer el plan de ${projectId}.`);
  const steps = params.stepsFromProcess ? processPlan(board.workflowId, { lang, contentOrg, pmOrg: org })?.teams.find((t) => t.id === taskId)?.steps : undefined;
  if (params.stepsFromProcess && !steps?.length) throw new Error(`El proceso no tiene la tarea ${taskId}.`);
  const { issues, namespaceId } = await listProjectIssues(session, org, projectId);
  const plan = planRegroup({ board, inventory, taskId, issues, at: new Date().toISOString(), ...(steps ? { steps } : {}) });
  const summary: RegroupSummary = { opened: [], finished: [], already: [], gathered: [] };
  for (const chapter of plan.chapters) {
    const name = `${chapter.order.label} (${chapter.from.length} porciones)`;
    (chapter.existing && !chapter.closeExisting ? summary.already : chapter.state === "open" ? summary.opened : summary.finished).push(name);
  }
  for (const { issue, into } of plan.close) summary.gathered.push(`#${issue.number} ${issue.title} → ${into.order.label}`);
  if (params.dry) {
    say(`${projectId} ${taskId}: abriría ${summary.opened.length}, cerraría como terminadas ${summary.finished.length}, ya hechas ${summary.already.length}; juntaría ${summary.gathered.length} porciones abiertas.`);
    return summary;
  }

  // The plan first: if a step below fails, running again finds the chapters by their key and goes on.
  await saveProjectToDcs({ session, org, lang, book: projectId, assignments: plan.board, inventory });
  say(`${projectId}: el plan corta ${taskId} por capítulo.`);
  const labelCache = new Map<string, number>();
  const milestoneCache = new Map<string, number>();
  const made = new Map<string, number>();
  for (const chapter of plan.chapters) {
    if (chapter.existing) {
      made.set(chapter.order.key, chapter.existing.number);
      // A record of finished passages that a run before made and could not close.
      if (chapter.closeExisting) {
        await editIssue(config, org, PM_REPO_NAME, chapter.existing.number, { token: session.token, state: "closed" });
        say(`  #${chapter.existing.number} ${chapter.order.label} (terminada, cerrada ahora)`);
      }
      continue;
    }
    const labels = await workOrderLabelIds(session, org, chapter.order, namespaceId, labelCache, chapter.begun ? [pmFacetLabel("estado", "en-curso", namespaceId)] : []);
    const created = await createIssue(config, org, PM_REPO_NAME, {
      token: session.token,
      title: workOrderIssueTitle(chapter.order),
      body: chapter.body ?? workOrderIssueBody(chapter.order),
      milestone: await ensureMilestone(session, org, projectId, milestoneCache),
      labels,
    });
    made.set(chapter.order.key, created.number);
    if (chapter.state === "closed") {
      await editIssue(config, org, PM_REPO_NAME, created.number, { token: session.token, state: "closed" });
    } else if (chapter.touched) {
      await commentOnIssue(session, org, created.number, gatheredNote(chapter.order.chapter, chapter.from));
    }
    say(`  #${created.number} ${chapter.order.label}${chapter.state === "closed" ? " (terminada)" : ""}`);
  }
  for (const { issue, into, touched } of plan.close) {
    const number = made.get(into.order.key);
    if (!number) continue;
    if (touched) await commentOnIssue(session, org, issue.number, closedIntoNote(into.order.chapter, number));
    await editIssue(config, org, PM_REPO_NAME, issue.number, { token: session.token, state: "closed" });
    say(`  #${issue.number} → #${number}`);
  }
  return summary;
}

export type ReviewIssuesResult = {
  created: DcsIssue[];
  /** Review subtareas that already existed (never duplicated, never reopened). */
  existing: DcsIssue[];
  /** Existing open ones whose assignee was changed to the task's person. */
  reassigned: DcsIssue[];
  /** Other open subtareas of this same task with a different range (left as they are). */
  otherOpen: DcsIssue[];
};

/**
 * «Crear la revisión»: save the project plan (like «Solo guardar plan»), then
 * create only this review task's subtareas. The plan must be on DCS first so
 * other sessions can resolve the issue's `pm/tarea:{task.id}` to its name and
 * phase. Never edits, closes or reopens any other issue of the project
 * (unlike Publicar). An existing review issue is reported, not duplicated; if
 * it is still open and assigned to someone else, only its assignee is changed.
 */
export async function createReviewIssues(params: {
  session: GtSession;
  org: string;
  board: AssignmentsDoc;
  task: Team;
  inventory?: InventoryDoc | null;
}): Promise<ReviewIssuesResult> {
  const { session, org, board, task } = params;
  const { orders, reason } = reviewWorkOrders(board, task, params.inventory);
  if (reason) throw new Error(reason);
  if (!task.reviewAssigneeId?.trim()) throw new Error("Elige a la persona que hará la revisión.");
  if (!board.teams.some((t) => t.id === task.id)) {
    throw new Error("Esta revisión no está en el plan del proyecto. Guárdala en Editar y vuelve a intentarlo.");
  }

  try {
    await saveProjectToDcs({
      session,
      org,
      lang: board.lang,
      book: board.projectId || board.book,
      assignments: board,
      inventory: params.inventory ?? null,
    });
  } catch {
    throw new Error(
      "No se pudo guardar el plan del proyecto, así que no se creó la revisión. Revisa tu conexión y tus permisos en la organización e inténtalo de nuevo.",
    );
  }

  await ensurePmRepo(session, org);
  const config = dcsConfig(session.host);
  const pmConfig = await loadPmConfig(session, org);
  const namespaceId = pmConfig.namespaceId;
  const projectId = normalizeProjectId(board.projectId || board.book);

  const existing = await searchPmIssues(session, org, {
    state: "all",
    milestones: [projectId],
    maxPages: WHOLE_PROJECT_PAGES,
    namespaceId,
  });
  const known = indexWorkIssues(existing);

  const result: ReviewIssuesResult = { created: [], existing: [], reassigned: [], otherOpen: [] };
  const keeps = planKeeps(orders);
  for (const issue of existing) {
    if (issue.state === "closed") continue;
    const marker = parseWorkOrderMarker(issue.body);
    if (marker && marker.teamId === task.id && !keeps(marker)) result.otherOpen.push(issue);
  }

  const labelCache = new Map<string, number>();
  const milestoneCache = new Map<string, number>();
  for (const order of orders) {
    const found = known.find(order);
    if (found) {
      result.existing.push(found);
      const want = order.assignee?.personId;
      if (found.state !== "closed" && want && !isIssueAssignedTo(found, want)) {
        result.reassigned.push(
          await editIssue(config, org, PM_REPO_NAME, found.number, {
            token: session.token,
            assignees: [want],
          }),
        );
      }
      continue;
    }
    const labelIds: number[] = [];
    for (const name of pmIssueLabelNames(order, namespaceId)) {
      try {
        labelIds.push(
          await ensureLabel(session, org, name, labelColorFor(name, namespaceId), labelCache),
        );
      } catch {
        /* label creation may fail without admin; continue without it */
      }
    }
    const milestoneId = await ensureMilestone(session, org, projectId, milestoneCache);
    const issue = await createIssue(config, org, PM_REPO_NAME, {
      token: session.token,
      title: workOrderIssueTitle(order),
      body: workOrderIssueBody(order),
      milestone: milestoneId,
      labels: labelIds,
      assignees: order.assignee ? [order.assignee.personId] : undefined,
    });
    result.created.push(issue);
    known.add(order, issue);
  }
  return result;
}

/** Spanish toast for {@link createReviewIssues}. */
export function reviewIssuesToast(result: ReviewIssuesResult): string {
  const nums = (list: DcsIssue[]) => list.map((i) => `#${i.number}`).join(", ");
  const parts: string[] = [];
  if (result.created.length) {
    parts.push(
      result.created.length === 1
        ? `Revisión creada: ${nums(result.created)}.`
        : `Revisiones creadas: ${nums(result.created)}.`,
    );
  }
  if (result.existing.length) {
    parts.push(
      `Esta revisión ya existe (${nums(result.existing)}); no se creó otra.` +
        (result.reassigned.length ? ` Se cambió la persona asignada en ${nums(result.reassigned)}.` : ""),
    );
  }
  if (result.otherOpen.length) {
    parts.push(
      `Esta tarea tiene otra revisión abierta con otros versículos (${nums(result.otherOpen)}); se dejó como estaba.`,
    );
  }
  return parts.join(" ") || "No hubo nada que crear.";
}

export type IssueBoardProjection = {
  assignments: Assignment[];
  issues: DcsIssue[];
};

function stateFromIssue(
  issue: DcsIssue,
  namespaceId: string = DEFAULT_PM_NAMESPACE,
): Assignment["state"] {
  if (issue.state === "closed") return "hecho";
  if (issueIsInProgress(issue, namespaceId)) return "en curso";
  if (issue.assignee || (issue.assignees && issue.assignees.length)) return "asignado";
  return "sin asignar";
}

/**
 * Pull issues for a book and project them onto the assignment board.
 * Existing assignments become a cache; issues are authoritative for person/state.
 */
export async function pullIssues(params: {
  session: GtSession;
  org: string;
  book: string;
  board: AssignmentsDoc;
}): Promise<IssueBoardProjection> {
  const { session, org, book, board } = params;
  const pmConfig = await loadPmConfig(session, org);
  // The book as the other screens read it: opening a project right after «Proyectos» read it whole again (26 pages
  // for Nehemías, 9 November 2026).
  const issues = await readProjectIssues(session, org, book, "all");

  const peopleByLogin = new Map(board.people.map((p) => [p.id.toLowerCase(), p]));
  const next: Assignment[] = [];
  const seenItems = new Set<string>();

  for (const issue of issues) {
    const marker = parseWorkOrderMarker(issue.body);
    if (!marker) continue;
    const assigneeLogin =
      issue.assignee?.login ||
      issue.assignees?.[0]?.login ||
      "";
    const person = assigneeLogin
      ? peopleByLogin.get(assigneeLogin.toLowerCase()) || {
          id: assigneeLogin,
          name: issue.assignee?.full_name || assigneeLogin,
        }
      : null;
    const state = stateFromIssue(issue, pmConfig.namespaceId);
    for (const itemId of marker.itemIds) {
      const parsed = parseItemKey(itemId);
      if (!parsed) continue;
      const dedupe = `${marker.teamId}|${parsed.type}|${parsed.id}`;
      if (seenItems.has(dedupe)) continue;
      seenItems.add(dedupe);
      next.push({
        id: uid(),
        person: person?.name ?? "",
        personId: person?.id ?? "",
        teamId: marker.teamId,
        itemType: parsed.type,
        itemId: parsed.id,
        note: `#${issue.number}`,
        state: person ? state : "sin asignar",
      });
    }
  }

  for (const row of board.assignments) {
    const dedupe = `${row.teamId}|${row.itemType}|${row.itemId}`;
    if (seenItems.has(dedupe)) continue;
    next.push(row);
  }

  return { assignments: next, issues };
}

/**
 * The subtareas of this workspace touched on Door43 since a moment, each as «number:when»: one small question, for a
 * list on somebody's screen to know it is behind. A draft handed in for review, an approval, a delivery are written
 * on a subtarea that may not be the person's, and no comment says so.
 */
export async function listPmTouchedSince(session: GtSession, org: string, since: string): Promise<string[]> {
  const batch = await listRepoIssues(dcsConfig(session.host), org, PM_REPO_NAME, { token: session.token, state: "all", since, limit: 50 });
  return batch.filter((issue) => issueInScope(issue)).map((issue) => `${issue.number}:${issue.updated_at ?? ""}`);
}

/** Search PM-namespaced issues assigned to the current user. */
export async function listMyIssues(
  session: GtSession,
  org: string,
): Promise<DcsIssue[]> {
  const pmConfig = await loadPmConfig(session, org);
  return searchPmIssues(session, org, {
    assigned: true,
    state: "open",
    maxPages: 10,
    namespaceId: pmConfig.namespaceId,
  });
}

/**
 * How long a reading of a project's subtareas is taken as it is, with no request at all. Past it, only what changed is
 * asked for (one page). A write to Door43 from this page cuts it short: what was read may no longer be so.
 */
export const PROJECT_FRESH_MS = 30_000;

/**
 * The subtareas of each project as last read in this page, shared by every screen. Each screen used to read whole
 * books again: «Terminé» three times, «Proyectos» and «Equipo hoy» every time they opened. With Nehemías (1.221
 * subtareas, 25 pages) that was most of what made Taller slow on 6 November 2026.
 */
type KeptProject = {
  /** When it was last read or brought up to date: the next reading asks for what changed since. */
  at: string;
  /** When it was last read whole: what a change cannot tell (a subtarea moved to another book) is put right then. */
  wholeAt: string;
  checked: number;
  writes: number;
  open?: DcsIssue[];
  all?: DcsIssue[];
};
const keptProjects = new Map<string, KeptProject>();
const keptProjectKey = (session: GtSession, org: string, projectId: string) =>
  JSON.stringify([session.host, session.username, org, scopeFolder(), normalizeProjectId(projectId)]);

/**
 * Each book is also kept in this device (9 November 2026). Kept only in the page, every start of the app read every
 * book whole: 24 pages for each 1.200 subtareas, and a coordinator's «Equipo hoy» 53 pages and 9 MB with two books.
 * From the device, the first reading of the day asks only for what changed.
 */
const SAVED_PREFIX = "taller-libro-v1:";
type SavedProject = Pick<KeptProject, "at" | "wholeAt" | "open" | "all">;
let projectStore: DeviceStore = deviceStore;
const restored = new Map<string, Promise<void>>();

/** Where the books are kept: the device, or a store of a test's own. */
export function keepProjectsIn(store: DeviceStore): void {
  projectStore = store;
  restored.clear();
}

/** When a book was last checked against Door43 with nothing changed: a few bytes, not the whole book again. */
const checkedKey = (key: string) => `${SAVED_PREFIX}${key}|al-dia`;

function restoreProject(key: string): Promise<void> {
  let once = restored.get(key);
  if (!once) {
    once = Promise.all([projectStore.get<SavedProject>(SAVED_PREFIX + key), projectStore.get<{ at?: string }>(checkedKey(key))]).then(
      ([saved, checked]) => {
        if (!saved?.at || !(saved.open || saved.all) || keptProjects.has(key)) return;
        // Checked later with nothing changed: what is kept was still right then.
        const at = checked?.at && Date.parse(checked.at) > Date.parse(saved.at) ? checked.at : saved.at;
        // Checked never and with no write seen: the first reading brings it up to date.
        keptProjects.set(key, { at, wholeAt: saved.wholeAt || saved.at, checked: 0, writes: -1, open: saved.open, all: saved.all });
      },
      () => undefined,
    );
    restored.set(key, once);
  }
  return once;
}

function saveProject(key: string, kept: KeptProject): void {
  const saved: SavedProject = {
    at: kept.at,
    wholeAt: kept.wholeAt,
    ...(kept.all ? { all: kept.all.map(slimIssue) } : kept.open ? { open: kept.open.map(slimIssue) } : {}),
  };
  void projectStore.set(SAVED_PREFIX + key, saved).catch(() => undefined);
}

/**
 * Keep a reading unless one newer is already there: two screens read the same book at once («Equipo hoy» the whole of
 * it, «Mis tareas» what changed), and the one that answered last must not put back an older or smaller copy.
 */
function keepReading(key: string, next: KeptProject, before: KeptProject | undefined): KeptProject {
  const now = keptProjects.get(key);
  const newer = now && now !== before && Date.parse(now.at) >= Date.parse(next.at) && (now.all || !next.all);
  if (newer) return now;
  keptProjects.set(key, next);
  return next;
}

/** Forget every project read in this page (another person signs in, or a check starts afresh). The device keeps its own. */
export function forgetProjectIssues(): void {
  keptProjects.clear();
  restored.clear();
}

const openOnly = (issues: DcsIssue[]) => issues.filter((issue) => (issue.state ?? "open").toLowerCase() !== "closed");
const keptView = (kept: KeptProject, want: "open" | "all"): DcsIssue[] | undefined =>
  want === "all" ? kept.all && [...kept.all] : kept.open ? [...kept.open] : kept.all && openOnly(kept.all);
/** Once each: a subtarea created while the pages were read pushes the others down, and one can come twice. */
const onceEach = (issues: DcsIssue[]) => {
  const seen = new Set<number>();
  return issues.filter((issue) => !seen.has(issue.number) && Boolean(seen.add(issue.number)));
};

async function readProjectIssues(session: GtSession, org: string, projectId: string, want: "open" | "all", fresh = false): Promise<DcsIssue[]> {
  const key = keptProjectKey(session, org, projectId);
  const [pmConfig] = await Promise.all([loadPmConfig(session, org), restoreProject(key)]);
  const milestones = [normalizeProjectId(projectId)];
  const kept = keptProjects.get(key);
  const now = Date.now();
  const startedAt = new Date(now).toISOString();
  const writesAt = door43Writes();
  if (!fresh && kept && keptView(kept, want)) {
    if (now - kept.checked < PROJECT_FRESH_MS && kept.writes === writesAt) return keptView(kept, want)!;
    if (canSyncFrom(kept.at, new Date(now)) && wholeIsRecent(kept.wholeAt, new Date(now))) {
      const changed = await searchPmIssues(session, org, {
        state: "all",
        milestones,
        since: changesSince(kept.at),
        maxPages: WHOLE_PROJECT_PAGES,
        namespaceId: pmConfig.namespaceId,
      });
      const next: KeptProject = {
        at: startedAt,
        wholeAt: kept.wholeAt,
        checked: Date.now(),
        writes: writesAt,
        ...(kept.all ? { all: mergeAllChanged(kept.all, changed) } : {}),
        ...(kept.open ? { open: mergeChanged(kept.open, changed) } : {}),
      };
      const shown = keepReading(key, next, kept);
      if (shown === next) {
        if (changed.length) saveProject(key, next);
        // Nothing changed: the device's copy is still right, and only when it was checked is written down.
        else void projectStore.set(checkedKey(key), { at: next.at }).catch(() => undefined);
      }
      return keptView(shown, want) ?? keptView(next, want)!;
    }
  }
  // Read whole, the closed ones too, even when only the open are wanted. Door43 gives the newest first and in pages:
  // a subtarea closed while the open ones are read moves every later one up a place, and the one that crossed to a
  // page already read was lost, for as long as the book was kept (12 November 2026). Read with the closed ones,
  // nothing moves; and the open ones come out of it.
  const issues = onceEach(await searchPmIssues(session, org, { state: "all", milestones, maxPages: WHOLE_PROJECT_PAGES, namespaceId: pmConfig.namespaceId }));
  const read: KeptProject = { at: startedAt, wholeAt: startedAt, checked: Date.now(), writes: writesAt, all: issues };
  const shown = keepReading(key, read, kept);
  if (shown === read) saveProject(key, read);
  return keptView(shown, want)!;
}

/** Open PM issues for a project milestone (all assignees). */
export async function listProjectOpenIssues(
  session: GtSession,
  org: string,
  projectId: string,
): Promise<DcsIssue[]> {
  return readProjectIssues(session, org, projectId, "open");
}

/**
 * The open subtareas of a project, from a list read at `known.at` (the one «Mis tareas» keeps in the device) and what
 * changed since (see `issueSync.ts`): one page instead of the whole book. A list too old to be brought up to date is
 * read whole. A newer reading already in this page is used instead.
 */
export async function syncProjectOpenIssues(
  session: GtSession,
  org: string,
  projectId: string,
  known: { at: string; issues: DcsIssue[] },
): Promise<DcsIssue[]> {
  const key = keptProjectKey(session, org, projectId);
  await restoreProject(key);
  const kept = keptProjects.get(key);
  // A whole book in hand (open and closed) is never traded for an open list: it is brought up to date instead.
  if (!kept || (!kept.all && Date.parse(kept.at) < Date.parse(known.at))) {
    if (!canSyncFrom(known.at, new Date(Date.now()))) return readProjectIssues(session, org, projectId, "open");
    keptProjects.set(key, { at: known.at, wholeAt: kept?.wholeAt ?? known.at, checked: 0, writes: -1, open: known.issues });
  }
  return readProjectIssues(session, org, projectId, "open");
}

/** Every PM issue (open and closed) of a project milestone. */
export async function listProjectIssues(
  session: GtSession,
  org: string,
  projectId: string,
  fresh = false,
): Promise<{ issues: DcsIssue[]; namespaceId: string }> {
  const pmConfig = await loadPmConfig(session, org);
  const issues = await readProjectIssues(session, org, projectId, "all", fresh);
  return { issues, namespaceId: pmConfig.namespaceId };
}

/** Open PM issues for an org team with no assignee (claimable). */
export async function listTeamOpenIssues(
  session: GtSession,
  org: string,
  orgTeamName: string,
): Promise<DcsIssue[]> {
  const pmConfig = await loadPmConfig(session, org);
  const issues = await searchPmIssues(session, org, {
    team: orgTeamName,
    state: "open",
    maxPages: WHOLE_PROJECT_PAGES,
    namespaceId: pmConfig.namespaceId,
  });
  return issues.filter((issue) => isIssueUnassigned(issue));
}

export function issueAssigneeLogins(issue: DcsIssue): string[] {
  const logins = new Set<string>();
  if (issue.assignee?.login) logins.add(issue.assignee.login);
  for (const row of issue.assignees ?? []) {
    if (row.login) logins.add(row.login);
  }
  return [...logins];
}

export function isIssueUnassigned(issue: DcsIssue): boolean {
  return issueAssigneeLogins(issue).length === 0;
}

export function isIssueAssignedTo(issue: DcsIssue, username: string): boolean {
  const needle = username.trim().toLowerCase();
  if (!needle) return false;
  return issueAssigneeLogins(issue).some((login) => login.toLowerCase() === needle);
}

/**
 * Takes a subtarea nobody holds. Read again first: the list's copy may be seconds old, and somebody may have taken it
 * meanwhile (adding an assignee would have left both). Looked at again after, for two who pressed at once (see
 * `domain/takeFree.ts`). Throws `AlreadyTakenError` with who holds it when it is not the person's.
 */
export async function claimIssue(
  session: GtSession,
  org: string,
  issueNumber: number,
): Promise<DcsIssue> {
  const config = dcsConfig(session.host);
  const fresh = await getIssue(config, org, PM_REPO_NAME, issueNumber, session.token);
  const before = beforeTake(issueAssigneeLogins(fresh), session.username);
  if (before.kind === "mine") return fresh;
  if (before.kind === "taken") throw new AlreadyTakenError(before.holder);
  const added = await addIssueAssignees(config, org, PM_REPO_NAME, issueNumber, [session.username], session.token);
  const after = afterTake(issueAssigneeLogins(added), session.username);
  if (after.kind === "kept") return added;
  await editIssue(config, org, PM_REPO_NAME, issueNumber, { token: session.token, assignees: after.rest });
  // The other person may have stepped back at the same moment, and their write, landing last, left it to this one:
  // what is said is what Door43 holds now.
  const settled = await getIssue(config, org, PM_REPO_NAME, issueNumber, session.token);
  const now = issueAssigneeLogins(settled);
  if (beforeTake(now, session.username).kind === "mine") return settled;
  throw new AlreadyTakenError(now[0] ?? after.holder);
}

/**
 * Hand a subtarea to another person (replaces whoever had it) and tell them with a mention.
 * Caller must enforce capability (coordinators only).
 */
export async function reassignIssue(
  session: GtSession,
  org: string,
  issue: DcsIssue,
  login: string,
  taskLabel: string,
): Promise<DcsIssue> {
  const edited = await editIssue(dcsConfig(session.host), org, PM_REPO_NAME, issue.number, {
    token: session.token,
    assignees: [login],
  });
  const before = issueAssigneeLogins(issue).filter((l) => l.toLowerCase() !== login.toLowerCase());
  const summary = `@${login} Te asignaron «${taskLabel}».${before.length ? ` La tenía ${before.map((l) => `@${l}`).join(", ")}.` : ""}`;
  await commentOnIssue(
    session,
    org,
    issue.number,
    formatChatEvent({ type: "tarea-asignada", emitter: "equipo-hoy", issue: issue.number, summary, mentions: [login], data: { by: session.username, from: before } }),
  ).catch(() => undefined);
  return edited;
}

/**
 * A subtarea for the team to decide something about a verse (an alignment proposal or
 * objection). It belongs to the same project and task as the work it is about and has
 * nobody assigned, so it reaches the whole team like any free subtarea.
 */
export async function createDecisionIssue(
  session: GtSession,
  org: string,
  params: {
    projectId: string;
    taskId: string;
    taskName: string;
    resource: "tpl" | "tps";
    book: string;
    chapter: number;
    verse: number;
    decisionId: string;
    title: string;
    text: string;
    /** The subtarea it was opened from. */
    parentIssue?: number;
    /**
     * One of the proposals of the list `parentIssue` is (`proposalList.ts`): read there, and nobody is asked for
     * theirs on each one with the app closed. The list is what the team is told of.
     */
    listed?: boolean;
  },
): Promise<DcsIssue> {
  const config = dcsConfig(session.host);
  const pmConfig = await loadPmConfig(session, org);
  const namespaceId = pmConfig.namespaceId;
  const labelCache = new Map<string, number>();
  const order: WorkOrder = {
    key: `${params.taskId}|decision:${params.decisionId}`,
    teamId: params.taskId,
    teamName: params.taskName,
    book: params.book,
    resource: params.resource,
    chapter: params.chapter,
    portionIds: [`decision:${params.decisionId}`],
    itemIds: [],
    itemTypes: [],
    label: `${params.chapter}:${params.verse} · Decisión`,
    ...(params.parentIssue ? { parentIssue: params.parentIssue, ...(params.listed ? { listed: true as const } : {}) } : {}),
  };
  const labelIds: number[] = [];
  for (const name of pmIssueLabelNames(order, namespaceId)) {
    try {
      labelIds.push(await ensureLabel(session, org, name, labelColorFor(name, namespaceId), labelCache));
    } catch {
      /* labels are a convenience; the marker is what identifies the subtarea */
    }
  }
  const milestoneId = await ensureMilestone(session, org, normalizeProjectId(params.projectId), new Map());
  const opened = await createIssue(config, org, PM_REPO_NAME, {
    token: session.token,
    title: params.title,
    body: `${params.text}

${encodeWorkOrderMarker(order)}`,
    milestone: milestoneId,
    labels: labelIds,
  });
  // A decision of the team: each of its people is asked for theirs, with the app closed too.
  if (!params.listed) noticesAfterDecision(session, org, opened);
  return opened;
}

/** Clear assignees (Liberar). Caller must enforce capability. */
export async function unclaimIssue(
  session: GtSession,
  org: string,
  issueNumber: number,
): Promise<DcsIssue> {
  const released = await editIssue(dcsConfig(session.host), org, PM_REPO_NAME, issueNumber, {
    token: session.token,
    assignees: [],
  });
  // Given back: it is free for the team again.
  if (released.state !== "closed") noticesAfterRelease(session, org, released);
  return released;
}

export async function markIssueInProgress(
  session: GtSession,
  org: string,
  issue: DcsIssue,
): Promise<DcsIssue> {
  const config = dcsConfig(session.host);
  const pmConfig = await loadPmConfig(session, org);
  const namespaceId = pmConfig.namespaceId;
  const labelCache = new Map<string, number>();
  const estadoLabel = pmFacetLabel("estado", "en-curso", namespaceId);
  try {
    const enCursoId = await ensureLabel(
      session,
      org,
      estadoLabel,
      labelColorFor(estadoLabel, namespaceId),
      labelCache,
    );
    await addIssueLabels(config, org, PM_REPO_NAME, issue.number, [enCursoId], session.token);
  } catch {
    /* fall through — body marker still applied */
  }
  // On the body read again: the copy in hand may be older than progress saved meanwhile (see `updateIssueBody`).
  return updateIssueBody({ session, pmOrg: org, issueNumber: issue.number, change: (fresh) => ensureEnCursoInBody(fresh.body) });
}

/** `pm/estado:conflicto`: keeps a closed subtarea in "Necesitan tu atención" until decided. */
export async function markIssueConflict(
  session: GtSession,
  org: string,
  issueNumber: number,
): Promise<void> {
  const pmConfig = await loadPmConfig(session, org);
  const name = pmFacetLabel("estado", "conflicto", pmConfig.namespaceId);
  const id = await ensureLabel(session, org, name, labelColorFor(name, pmConfig.namespaceId), new Map());
  await addIssueLabels(dcsConfig(session.host), org, PM_REPO_NAME, issueNumber, [id], session.token);
}

export async function clearIssueConflict(
  session: GtSession,
  org: string,
  issueNumber: number,
): Promise<void> {
  const config = dcsConfig(session.host);
  const pmConfig = await loadPmConfig(session, org);
  const name = pmFacetLabel("estado", "conflicto", pmConfig.namespaceId);
  const labels = await listLabels(config, org, PM_REPO_NAME, { token: session.token, limit: 100 });
  const label = labels.find((row) => row.name === name);
  if (!label) return;
  await request<void>(config, {
    method: "DELETE",
    path: `/repos/${encodeURIComponent(org)}/${PM_REPO_NAME}/issues/${issueNumber}/labels/${label.id}`,
    token: session.token,
  });
}

export function issueHasConflict(issue: DcsIssue, namespaceId: string = DEFAULT_PM_NAMESPACE): boolean {
  const name = pmFacetLabel("estado", "conflicto", namespaceId);
  return (issue.labels ?? []).some((label) => label.name === name);
}

/**
 * Closed subtareas assigned to me that still carry the conflict label.
 * `labels=` in the search drops unknown labels, so filter in the client.
 */
/** My subtareas closed in the last `days` days (newest first): «Terminadas» in Mis tareas. */
export async function listMyClosedIssues(session: GtSession, org: string, days = 7, now: Date = new Date()): Promise<DcsIssue[]> {
  const pmConfig = await loadPmConfig(session, org);
  const closed = await searchPmIssues(session, org, {
    assigned: true,
    state: "closed",
    maxPages: 2,
    namespaceId: pmConfig.namespaceId,
  });
  return closedWithin(closed, days, now);
}

/**
 * Every subtarea of the space, open and closed, or only those that changed since a moment: «Mi trabajo» reads them
 * all the first time and then only what changed (`myWork.ts`). The whole space can be thousands (2.771 in es-419_gl
 * on 1 December 2026), so the whole of it is read.
 */
export async function listSpaceWork(session: GtSession, org: string, since?: Date): Promise<{ issues: DcsIssue[]; whole: boolean }> {
  const pmConfig = await loadPmConfig(session, org);
  return readPmIssues(session, org, { state: "all", ...(since ? { since: since.toISOString() } : {}), maxPages: WHOLE_PROJECT_PAGES, namespaceId: pmConfig.namespaceId });
}

/** Closed within the last `days` days, newest first. */
export function closedWithin(issues: DcsIssue[], days: number, now: Date): DcsIssue[] {
  const since = now.getTime() - days * 86_400_000;
  return issues
    .filter((issue) => {
      const at = Date.parse(issue.closed_at ?? issue.updated_at ?? "");
      return Number.isFinite(at) && at >= since;
    })
    .sort((a, b) => Date.parse(b.closed_at ?? b.updated_at ?? "") - Date.parse(a.closed_at ?? a.updated_at ?? ""));
}

export async function listMyConflictIssues(session: GtSession, org: string): Promise<DcsIssue[]> {
  const pmConfig = await loadPmConfig(session, org);
  const closed = await searchPmIssues(session, org, {
    assigned: true,
    state: "closed",
    maxPages: 2,
    namespaceId: pmConfig.namespaceId,
  });
  return closed.filter((issue) => issueHasConflict(issue, pmConfig.namespaceId));
}

function ensureEnCursoInBody(body: string | undefined): string {
  const text = body || "";
  if (text.includes("<!-- gt:en-curso -->")) return text;
  return `<!-- gt:en-curso -->\n${text}`;
}

export function issueIsInProgress(
  issue: DcsIssue,
  namespaceId: string = DEFAULT_PM_NAMESPACE,
): boolean {
  const names = (issue.labels ?? []).map((l) => l.name);
  if (names.includes(pmFacetLabel("estado", "en-curso", namespaceId))) return true;
  // Legacy un-namespaced label from earlier builds
  if (names.includes("en-curso")) return true;
  return Boolean(issue.body?.includes("<!-- gt:en-curso -->"));
}

export { parsePmFacetValue, isPmLabel, pmRootLabel, pmFacetLabel };

export async function closeIssue(
  session: GtSession,
  org: string,
  issueNumber: number,
): Promise<DcsIssue> {
  const closed = await editIssue(dcsConfig(session.host), org, PM_REPO_NAME, issueNumber, {
    token: session.token,
    state: "closed",
  });
  // What this subtarea held back can start now: whoever has it, or its team, is told.
  noticesAfterClose(session, org, closed);
  return closed;
}

export async function commentOnIssue(
  session: GtSession,
  org: string,
  issueNumber: number,
  body: string,
): Promise<void> {
  await createIssueComment(
    dcsConfig(session.host),
    org,
    PM_REPO_NAME,
    issueNumber,
    body,
    session.token,
  );
}

/** Persist checklist progress on the issue body (`gateway-task-progress` marker). */
export async function setIssueTaskProgress(
  session: GtSession,
  org: string,
  issue: DcsIssue,
  markerOrIds: TaskProgressMarker | string[],
): Promise<DcsIssue> {
  // Every change of a subtarea's progress passes here, so this is where a step that becomes done is said to have
  // been closed, by whom, when, and against which version of its sources. The tools that close steps know none of it.
  const wanted: TaskProgressMarker = Array.isArray(markerOrIds) ? { schema: TASK_PROGRESS_SCHEMA, doneStepIds: markerOrIds, steps: undefined } : markerOrIds;
  const { marker, closed } = stampDoneSteps(parseTaskProgressMarker(issue.body), wanted, session.username, new Date().toISOString());
  const body = upsertTaskProgressInBody(issue.body, closed.length ? await withSourcesNoted(session, org, issue, marker, closed) : marker);
  const edited = await editIssue(dcsConfig(session.host), org, PM_REPO_NAME, issue.number, {
    token: session.token,
    body,
  });
  // A step that was completed is the next person's turn: Door43 does not say so.
  noticesAfterProgress(session, org, issue, { ...issue, ...edited, body });
  return edited;
}
