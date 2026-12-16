import { UpdateNotice } from "./components/UpdateNotice";
import { setTeamRulesContext, usePendingTeamRules } from "./useTeamRules";
import { keepPushLanguage, noteAppOpen, noteOpenedTask } from "./push";
import { PM_REPO_NAME } from "./domain/types";
import { BrandMark } from "./components/BrandMark";
import { appTitle } from "./brand";
import { tallerConfig, workspaceOfOrg, type Workspace } from "./config";
import { useUiLanguage } from "./i18n/language";
import { tNow, useT } from "./i18n/messages";
import { contextWith, initialWorkspace, saveWorkspaceId } from "./workspace";
import { setActiveScope } from "./domain/scope";
import { setWorkspaceBranchNames } from "./domain/branchNames";
import { forcedHost } from "./serverChoice";
import { Welcome } from "./components/Welcome";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { retryPendingSystemComments } from "./dcs/systemComment";
import type { DcsOrg } from "@ip-lms/dcs-client";
import { defaultContentOrg, normalizeProjectId, projectDisplayName } from "./domain/books";
import { normalizeLangCode, type LanguageOption } from "./domain/languages";
import { mergeOrgs, orgSlug } from "./domain/orgs";
import { loadDoor43Languages } from "./dcs/languages";
import { applyWorkflowToBoard } from "./domain/workflows";
import { localized, shippedWorkflows } from "./domain/processes";
import { isWalkthroughId, walkthroughOf } from "./domain/walkthrough";
import { loadLocalWorkflows } from "./domain/store";
import type { WorkflowTemplate } from "./domain/types";
import { HandoffUnitsPanel } from "./components/HandoffUnitsPanel";
import { ChecklistView } from "./components/ChecklistView";
import { HelpLinkView } from "./components/HelpLinkView";
import { EndorsementView } from "./components/EndorsementView";
import { PublishUnitView } from "./components/PublishUnitView";
import { GlossaryView } from "./components/GlossaryView";
import type { AssignmentsDoc, InventoryDoc, ProjectIndexEntry } from "./domain/types";
import {
  emptyAssignments,
  isInventoryDoc,
  loadContext,
  loadLocalAssignments,
  loadLocalProjectsIndex,
  mergeInventories,
  normalizeAssignmentsDoc,
  normalizeInventory,
  persistSessionInventory,
  resolveProjectMeta,
  restoreSessionInventory,
  saveContext,
  saveLocalAssignments,
  upsertLocalProjectIndex,
} from "./domain/store";
import {
  enrichSessionRoles,
  clearSessionIfSeal,
  loadSession,
  sessionNeedsReauth,
  signOut,
  type GtSession,
} from "./dcs/auth";
import { DEFAULT_HOST } from "./dcs/config";
import { setPhotoSource } from "./dcs/photos";
import { onSessionExpired } from "./dcs/sessionExpiry";
import {
  fetchOrg,
  allowPmOrgTeamToEdit,
  listPmProjects,
  listUserOrgs,
  loadAssignmentsFromDcs,
  loadInventoryFromDcs,
  loadTeamsFromDcs,
  saveProjectsIndexToDcs,
} from "./dcs/persist";
import { loadPmConfig, pullIssues, updateProjectPriority } from "./dcs/issues";
import { useConversationActivity } from "./useConversationActivity";
import { generateInventory } from "./worker/client";
import { draftBook, loadNextBookHint, loadTeamOptions, setTaskTeams, startBook, type StartStage, type StartedBook } from "./dcs/startBook";
import { SignInModal } from "./components/SignIn";
import { createNoticeOnce } from "./domain/signInView";
import { takeEnteredAs, takeSignInNotice, type SignInNotice } from "./signInReturn";
import { interactedThisLoad } from "./firstInteraction";
import { keyedUsername } from "./domain/viewKey";
import { notYou } from "./notYou";
import { SignedInAs } from "./components/SignedInAs";
import { SetupGate } from "./components/SetupGate";
import { WorkspaceDialog } from "./components/WorkspaceDialog";
import { BookStepView } from "./components/BookStepView";
import { AdvanceView } from "./components/AdvanceView";
import { AfinacionView } from "./components/AfinacionView";
import { WordPickerTryout } from "./components/WordPickerTryout";
import { AlineacionView } from "./components/AlineacionView";
import { TeamTodayView } from "./components/TeamTodayView";
import { itemsFor, BottomNav, type BottomNavId, type NavRole } from "./components/BottomNav";
import { PanoramaView } from "./components/PanoramaView";
import { MyTasksView } from "./components/MyTasksView";
import { ConflictSandboxView } from "./components/ConflictSandboxView";
import { ConversationView } from "./components/ConversationView";
import { ProposalListView } from "./components/ProposalListView";
import { SuggestionsView } from "./components/SuggestionsView";
import { DEMO_CITES, demoDecisions, demoIssue, demoThreadSources } from "./domain/conversationFixture";
import "./conversationTypes";
import type { DcsIssue } from "@ip-lms/dcs-client";
import { TeamBoardView } from "./components/TeamBoardView";
import { OrgView } from "./components/OrgView";
import { ScriptureEditorView } from "./components/ScriptureEditorView";
import { HelpsEditorView } from "./components/HelpsEditorView";
import { FamiliarizeView } from "./components/FamiliarizeView";
import { SolverLabView } from "./components/SolverLabView";
import { ProposalsView } from "./components/ProposalsView";
import { PortionReviewView } from "./components/PortionReviewView";
import { TemplatesView } from "./components/TemplatesView";
import { StudyNotesDrawer } from "./components/StudyNotesDrawer";
import { GroupReadingView } from "./components/GroupReadingView";
import { DraftProjectView } from "./components/DraftProjectView";
import { clearProjectDraft, loadProjectDraft, saveProjectDraft } from "./domain/draftProject";
import { ProjectsView, type CreateProjectInput } from "./components/ProjectsView";
import { AppNav } from "./components/AppNav";
import { PushPrompt } from "./components/PushPrompt";
import { useMentions } from "./useMentions";
import { GuideOverlay } from "./components/GuideOverlay";
import { GuideButton } from "./components/GuideButton";
import { ProfileView } from "./components/ProfileView";
import { MyWorkView } from "./components/MyWorkView";
import { MyTeamView } from "./components/MyTeamView";
import { AvanceView } from "./components/AvanceView";
import { avanceLevels, avanceSeesPeople, keepAvanceLevel, keptAvanceLevel, pickAvanceLevel } from "./domain/avance";
import { guide, setGuidePerson, useGuideRun } from "./guide";
import { clearNotices, clearTaskNotices } from "./clearNotices";
import { QaAdminDialog } from "./components/QaAdminDialog";
import { canShowQaAdmin, isProductionHost } from "./domain/qaAdmin";
import { UserMenu } from "./components/UserMenu";
import { canFollowOrg, inWorkTeam, navRoleOf, resolveResourceRepo, sameTeams } from "./domain/roles";
import { StepNav, stepEnabled, type StepId } from "./components/StepNav";
import { ProjectPlanView } from "./components/ProjectPlanView";
import { ProjectWorkView } from "./components/ProjectWorkView";
import { landingRoute, useHashRoute } from "./router";
import { ReadingLexicon } from "./components/WordSheet";
import { decodeSolverLaunchContext } from "./domain/solverLaunch";
import { isLabLaunch } from "./domain/solverLab";
import { askContinue, doneContinue, forgetOpenedFrom, returnFromTool, toolShownFor } from "./domain/returnTo";
import {
  effectiveCanManage as computeEffectiveCanManage,
  loadViewMode,
  saveViewMode,
  type ViewMode,
} from "./viewMode";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { explainError } from "./dcs/userError";
import { LoadingState } from "./components/LoadingState";

/** Pages that keep the phone's bottom bar: the daily places and the personal ones. */
const BOTTOM_NAV_ROUTES: string[] = ["avisos", "mis-tareas", "avance", "perfil", "hoy", "proyectos", "organizacion", "plantillas", "glosario"];

/** Whether a person follows the books and works in a team, as last read: kept so the app opens with the right bar. */
type FollowRole = { follow: boolean; works: boolean };
const followRoleKey = (host: string, user: string, org: string) => `taller-follow:${host}:${user.toLowerCase()}:${org}`;
function loadFollowRole(host: string, user: string, org: string): FollowRole {
  try {
    const raw = JSON.parse(localStorage.getItem(followRoleKey(host, user, org)) ?? "null") as Partial<FollowRole> | null;
    return { follow: raw?.follow === true, works: raw?.works === true };
  } catch {
    return { follow: false, works: false };
  }
}

const SETUP_DONE_KEY = "gt-context-confirmed";

function readSetupDone(): boolean {
  try {
    return localStorage.getItem(SETUP_DONE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeSetupDone(): void {
  try {
    localStorage.setItem(SETUP_DONE_KEY, "1");
  } catch {
    /* quota */
  }
}

/**
 * Where a project opens: on how it is going once it has subtareas, on the subtareas it would lay out when the book
 * was read and none exists yet, and on its process while there is no reading of the book to lay anything out with.
 */
function landingStep(hasTasks: boolean, hasInventory: boolean, issues: number, severalBooks: boolean): StepId {
  if (!hasTasks) return "tareas";
  // A book is read from its subtareas screen; a project of several books has a screen to read each.
  if (!hasInventory) return severalBooks ? "inventario" : "subtareas";
  return issues > 0 ? "avance" : "subtareas";
}

// Module scope: one read for the whole page load, however many times React renders or initializes.
const takeSignInNoticeOnce = createNoticeOnce(takeSignInNotice);
// Same for who Door43 just signed in, when it is not who was here before.
const takeEnteredAsOnce = createNoticeOnce(takeEnteredAs);

export function App() {
  const t = useT();
  const uiLanguage = useUiLanguage();
  // The team space this browser works in. Its language and organizations are fixed by taller.config.ts and
  // laid over anything saved, so a space never picks up another's organization.
  const savedRaw = loadContext();
  // A person who signed in before spaces existed is placed by the organization they were using.
  const [workspace, setWorkspace] = useState<Workspace | undefined>(
    () => initialWorkspace(tallerConfig) ?? (savedRaw?.pmOrg ? workspaceOfOrg(tallerConfig, savedRaw.pmOrg) : undefined),
  );
  const saved = savedRaw && workspace ? contextWith(savedRaw, workspace) : savedRaw;
  // Set before anything reads or writes: the space decides every label, milestone and path.
  setActiveScope(workspace?.scope);
  setWorkspaceBranchNames(workspace?.branchNames);
  const { route, navigate } = useHashRoute();
  // Out of a tool by any other way than its «Cerrar» (Back, the menu, the Lab): where it was opened from is no longer
  // where the next tool of that subtarea should close to.
  const inTool = "ctx" in route;
  useEffect(() => {
    if (!inTool) forgetOpenedFrom();
  }, [inTool, route.name]);
  // The server of the session kept on this device (expired or not, it is signed into again there). With none, the
  // default one: a device that once opened QA offered QA at the sign-in, and production people were sent to QA.
  const [host, setHost] = useState(forcedHost() ?? (loadSession() ? saved?.host : undefined) ?? DEFAULT_HOST);
  const [lang, setLang] = useState(workspace?.lang ?? (saved?.lang || "es-419"));
  const [contentOrg, setContentOrg] = useState(workspace?.contentOrg ?? (saved?.contentOrg || defaultContentOrg("es-419")));
  const [pmOrg, setPmOrg] = useState(workspace?.pmOrg ?? (saved?.pmOrg || ""));
  const [book, setBook] = useState(saved?.book || "NEH");
  const [session, setSession] = useState<GtSession | null>(() => {
    const loaded = loadSession();
    if (!loaded) return null;
    if (sessionNeedsReauth(loaded)) return null;
    return loaded;
  });
  const [needsReauth, setNeedsReauth] = useState(() => sessionNeedsReauth(loadSession()));
  // The token of the session this tab shows, for the expiry listener (which is set up once).
  const sessionTokenRef = useRef(session?.token);
  sessionTokenRef.current = session?.token;
  const [sessionExpired, setSessionExpired] = useState(false);
  /** Bumped on re-sign-in after expiry so solver views re-read the stored session. */
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const [orgs, setOrgs] = useState<DcsOrg[]>([]);
  const [extraOrgs, setExtraOrgs] = useState<DcsOrg[]>([]);
  const knownOrgs = useMemo(() => mergeOrgs(orgs, extraOrgs), [orgs, extraOrgs]);
  const [remoteBooks, setRemoteBooks] = useState<string[]>([]);
  const [projects, setProjects] = useState<ProjectIndexEntry[]>(() =>
    loadLocalProjectsIndex(saved?.lang || "es-419"),
  );
  // The order the projects are worked in, and those set aside, read when the projects are shown.
  const [priority, setPriority] = useState<{ projectOrder: string[]; paused: string[] } | undefined>(undefined);
  useEffect(() => {
    if (route.name !== "proyectos" || !session || !pmOrg) return;
    let alive = true;
    void (async () => {
      const config = await loadPmConfig(session, pmOrg).catch(() => null);
      if (!config) return;
      let projectOrder = config.projectOrder;
      // With no order set yet, the one «Mis tareas» goes by: the project started first, first.
      if (!projectOrder.length && projects.length > 1) {
        const started = await Promise.all(
          projects.map(async (project) => {
            const board = await loadAssignmentsFromDcs(session, pmOrg, lang, project.projectId, contentOrg).catch(() => null);
            const at = Date.parse(board?.workflowAppliedAt ?? board?.exported_at ?? "");
            return { id: project.projectId.toUpperCase(), at: Number.isNaN(at) ? Number.MAX_SAFE_INTEGER : at };
          }),
        );
        projectOrder = started.sort((a, b) => a.at - b.at).map((row) => row.id);
      }
      if (alive) setPriority({ projectOrder, paused: config.paused });
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.name, session, pmOrg, projects.length]);
  const [inventory, setInventory] = useState<InventoryDoc | null>(() => restoreSessionInventory());
  const [inventariarBook, setInventariarBook] = useState(
    () => saved?.book || "NEH",
  );
  const [board, setBoard] = useState<AssignmentsDoc>(() =>
    loadLocalAssignments(
      saved?.lang || "es-419",
      saved?.book || "NEH",
      saved?.contentOrg || defaultContentOrg("es-419"),
      saved?.pmOrg || "",
    ),
  );
  const [setupDone, setSetupDone] = useState(
    () => readSetupDone() || Boolean(restoreSessionInventory()) || Boolean(workspace),
  );
  const [generating, setGenerating] = useState(false);
  const [jobMessage, setJobMessage] = useState("");
  const [live, setLive] = useState("");
  // The notice from a return from Door43 is consumed once (a second read would see nothing): `takeSignInNoticeOnce`
  // keeps the first answer, so StrictMode running this initializer twice still agrees with itself.
  const [signInNotice, setSignInNotice] = useState<SignInNotice | null>(() => takeSignInNoticeOnce());
  // Any notice, "cancelled" included, opens the entry. An existing session is never touched here.
  const [signInOpen, setSignInOpen] = useState(() => takeSignInNoticeOnce() !== null);
  const [enteredAs, setEnteredAs] = useState<string | null>(() => takeEnteredAsOnce());
  // «¿No es usted?» opens the entry with the password way already unfolded.
  const [startWithPassword, setStartWithPassword] = useState(false);
  // The line belongs to the return that produced it: once that session ends or another one starts, it goes.
  const lastUsername = useRef<string | undefined>(undefined);
  const enteredToken = useRef<string | null>(null);
  useEffect(() => {
    const token = session?.token ?? null;
    if (enteredToken.current === null) enteredToken.current = token;
    else if (token !== enteredToken.current) setEnteredAs(null);
  }, [session?.token]);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>(() => loadViewMode());
  const [hydrating, setHydrating] = useState(false);
  const [catalogLangs, setCatalogLangs] = useState<LanguageOption[]>([]);

  const activity = useConversationActivity(session, pmOrg);
  const mentions = useMentions(session, pmOrg);
  // Notices with the app closed are worded for each device: it tells the Worker its language, now and when it changes.
  useEffect(() => (session ? keepPushLanguage(session) : undefined), [session?.token, session?.host]); // eslint-disable-line react-hooks/exhaustive-deps
  // What the Taller account could not post before (the Worker or Door43 did not answer) is asked again on opening.
  useEffect(() => {
    if (session?.token) void retryPendingSystemComments(session).catch(() => undefined);
  }, [session?.token, session?.host]); // eslint-disable-line react-hooks/exhaustive-deps
  // The half hours Taller is open, kept on this device: the daily notice comes when the person usually has time.
  useEffect(() => {
    if (!session) return;
    noteAppOpen();
    const shown = () => document.visibilityState === "visible" && noteAppOpen();
    document.addEventListener("visibilitychange", shown);
    return () => document.removeEventListener("visibilitychange", shown);
  }, [session?.token]); // eslint-disable-line react-hooks/exhaustive-deps
  // `#/seguir`: «Mis tareas» opens the task left unfinished once it has read what is the person's now. Replaced in
  // the history, so going back from the tool does not land here and open it again. Signed out, it waits for sign-in.
  useEffect(() => {
    // Gone somewhere else before «Mis tareas» answered: nothing is to open by itself when the person comes back.
    if (route.name !== "seguir" && route.name !== "mis-tareas") doneContinue();
    if (route.name !== "seguir" || !session) return;
    askContinue();
    window.history.replaceState(null, "", "#/mis-tareas");
    navigate({ name: "mis-tareas" });
  }, [route.name, session?.token]); // eslint-disable-line react-hooks/exhaustive-deps
  // A tool of a subtarea opened: the task to go on with, here and on the person's other devices.
  const solverCtx = route.name.startsWith("solver-") && "ctx" in route ? route.ctx : "";
  // Before the tool draws its way back (`backWord`): a tool of another subtarea than the one opened from «Mi trabajo»
  // goes back to «Mis tareas», and says so. Idempotent, so it may be said while drawing.
  const shownIssue = solverCtx ? (decodeSolverLaunchContext(solverCtx)?.issueNumber ?? 0) : 0;
  if (shownIssue > 0) toolShownFor(shownIssue);
  useEffect(() => {
    if (!solverCtx || !session) return;
    const launched = decodeSolverLaunchContext(solverCtx);
    if (!launched || isLabLaunch(launched) || !(launched.issueNumber > 0)) return;
    const place = /\/([^/]+)\/([^/]+)\/issues\/\d+/.exec(launched.issueUrl ?? "");
    if (!place) return;
    void noteOpenedTask(session, { issue: launched.issueNumber, org: place[1], repo: place[2] }).catch(() => undefined);
  }, [solverCtx, session?.token]); // eslint-disable-line react-hooks/exhaustive-deps
  // The guide remembers what each person has seen (see `guide.tsx`); it is told who is signed in before it reads.
  setGuidePerson(session);
  const guideRun = useGuideRun();
  // Mentions of issues the plan already tracks are counted there; only the others add to the badge.
  // The rules of the teams are read once and shared by the card, the tool, the team's screen and this count.
  useEffect(() => setTeamRulesContext(session, pmOrg), [session?.token, session?.host, pmOrg]); // eslint-disable-line react-hooks/exhaustive-deps
  const newRules = usePendingTeamRules();
  const attentionTotal =
    activity.unreadCount + mentions.rows.filter((m) => !activity.issues.includes(m.issue)).length + newRules.length;

  // Unread count on the installed app icon and in the tab title (best effort).
  useEffect(() => {
    const count = session ? attentionTotal : 0;
    document.title = count > 0 ? `(${count}) ${appTitle(uiLanguage)}` : appTitle(uiLanguage);
    const nav = navigator as Navigator & {
      setAppBadge?: (n?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (count > 0) void nav.setAppBadge?.(count)?.catch(() => {});
    else void nav.clearAppBadge?.()?.catch(() => {});
  }, [session, attentionTotal, uiLanguage]);
  // A notice on the phone goes away once its subtarea (or the list it leads to) is open in the app.
  const openedIssue = route.name === "conversacion" ? route.issue : 0;
  useEffect(() => {
    if (openedIssue) void clearTaskNotices(openedIssue);
  }, [openedIssue]);
  // A list of proposals is a subtarea opened too.
  const openedList = route.name === "propuestas" ? route.issue : 0;
  useEffect(() => {
    if (openedList) void clearTaskNotices(openedList);
  }, [openedList]);
  // And so does what «Avisos» lists of it: a conversation reached from its card, and not from that list, left its
  // mention there as if nobody had read it.
  const { markIssueRead } = mentions;
  useEffect(() => {
    if (openedIssue) markIssueRead(openedIssue);
  }, [openedIssue, markIssueRead]);
  // «Ya lo vi» on a mention is said of the message, wherever it is listed: the subtarea it is of stops showing it as
  // unread too, or it came back under «Necesitan tu atención» the moment it left «Menciones y respuestas».
  const closeMention = (id: number) => {
    const row = mentions.rows.find((mention) => mention.id === id);
    mentions.markRead(id);
    const latest = row ? activity.cursor.latest[String(row.issue)] : undefined;
    if (row && latest) activity.markRead(row.issue, { pm: latest.pm?.id, pr: latest.pr?.id });
  };
  useEffect(() => {
    if (route.name === "avisos" || route.name === "mis-tareas") void clearNotices(["asignaciones", "resumen"]);
  }, [route.name]);
  const [mineIssues, setMineIssues] = useState<DcsIssue[]>([]);
  const { setExtraIssues } = activity;
  const onMineIssues = useCallback(
    (issues: DcsIssue[]) => {
      setMineIssues(issues);
      setExtraIssues(issues);
    },
    [setExtraIssues],
  );
  const conversationDemo = useMemo(
    () =>
      import.meta.env.DEV && route.name === "conversacion" && route.demo
        ? {
            issue: demoIssue(route.issue, session?.username ?? ""),
            sources: demoThreadSources(route.issue, session?.username ?? ""),
            cites: DEMO_CITES,
            ...demoDecisions(route.issue, session?.username ?? ""),
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [route.name === "conversacion" ? `${route.issue}:${route.demo}` : "", session?.username],
  );
  const announce = useCallback((msg: string) => setLive(msg), []);
  /** Real DCS capability — role-toggle visibility and never elevated by preview. */
  const canManage = Boolean(session?.canManage);
  /** The org teams this person coordinates (`config.json`), read with the roles. */
  const [coordinates, setCoordinates] = useState<string[]>([]);
  /** Whether this person follows the books («Acompañamiento») and works in a team; kept from the last reading. */
  const [followRole, setFollowRole] = useState<FollowRole>(() => (session ? loadFollowRole(session.host, session.username, pmOrg) : { follow: false, works: false }));
  /** Whether the roles of this person in this organization were read at least once (or the reading failed). */
  const [rolesRead, setRolesRead] = useState(false);
  // Another person or another organization: what was kept for them, until their roles are read again.
  useEffect(() => {
    setFollowRole(session ? loadFollowRole(session.host, session.username, pmOrg) : { follow: false, works: false });
    setRolesRead(false);
  }, [session?.host, session?.username, pmOrg]); // eslint-disable-line react-hooks/exhaustive-deps
  /** UI gates / nav / landing — demoted when admin previews trabajador. */
  // Seeing the app «as a person of the team» is for testing (development or a test server), not a choice for people.
  const canPreview = canManage && (Boolean(import.meta.env.DEV) || Boolean(session && !isProductionHost(session.host)));
  const roleView: ViewMode = canPreview ? viewMode : "gestor";
  const effectiveCanManage = computeEffectiveCanManage(canManage, roleView);
  // «Equipo hoy»: whoever manages sees all of it; whoever coordinates a team, the work of that team.
  const coordinating = !effectiveCanManage && coordinates.length > 0;
  const canSeeToday = effectiveCanManage || coordinating;
  // Whoever previews the app as a person of the team sees it without the follow role too.
  const following = followRole.follow && roleView !== "trabajador";
  const navRole: NavRole = navRoleOf({ manage: effectiveCanManage, coordinate: coordinating, follow: following, works: followRole.works });
  const followOnly = navRole === "follow";
  // «Avance» is for everybody; its people only for whoever can help them (`avance.ts`).
  const avanceSeesPeopleHere = rolesRead && avanceSeesPeople({ manage: effectiveCanManage, coordinate: coordinating, follow: following });
  const avanceLevelsHere = avanceLevels(navRole);
  const avanceLevel = route.name === "avance" ? pickAvanceLevel(route.level, keptAvanceLevel(), avanceLevelsHere) : null;
  const showQaAdmin = canShowQaAdmin({ host: session?.host, canManage, viewMode: roleView });
  const myTasksActive =
    route.name === "mis-tareas" || route.name === "conversacion" || route.name === "propuestas" || route.name === "conflicto-prueba" || route.name === "equipo";
  /** «Avance», one link for «Lo mío», «Mi equipo» and «Todo» (Abel, 7 December 2026): it opens the level last looked at. */
  const avanceLink = { id: "avance", label: t("nav.avance"), active: route.name === "avance", onSelect: () => navigate({ name: "avance" }) };
  const [qaAdminOpen, setQaAdminOpen] = useState(false);
  const [draft, setDraft] = useState<AssignmentsDoc | null>(() => loadProjectDraft(lang, contentOrg, pmOrg));
  // A draft that was created stays on screen (its summary) until the person leaves; elsewhere it is gone.
  useEffect(() => {
    if (route.name !== "proyecto-nuevo" && draft && !loadProjectDraft(lang, contentOrg, pmOrg)) setDraft(null);
    if (route.name === "proyecto-nuevo" && !draft) navigate({ name: "proyectos" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.name]);
  const projectStep: StepId | null = route.name === "proyecto" ? route.step : null;

  function setViewModeAndPersist(mode: ViewMode) {
    setViewMode(mode);
    saveViewMode(mode);
    if (mode === "trabajador") {
      if (
        route.name === "hoy" ||
        route.name === "sugerencias" ||
        route.name === "proyectos" ||
        route.name === "proyecto" ||
        route.name === "organizacion" ||
        route.name === "plantillas"
      ) {
        navigate({ name: "mis-tareas" });
      }
    } else if (route.name === "mis-tareas" || route.name === "avisos" || route.name === "home") {
      navigate({ name: "hoy" });
    }
  }

  // The guard itself is installed in main.tsx; here we only react to it.
  useEffect(
    () =>
      onSessionExpired((seal) => {
        // Storage is only cleared when it still holds this seal's session. If another person's session is stored
        // (they signed in in another tab), this tab's own session is over all the same: its screen must stop showing
        // it and ask to sign in, only without touching what the other tab keeps. Hence the result is not used. But a
        // seal that is not this tab's current session (an older one of this tab) says nothing about what it shows.
        clearSessionIfSeal(seal);
        if (seal !== sessionTokenRef.current) return;
        setSession(null);
        setWorkspaceOpen(false);
        setSessionExpired(true);
        setSignInOpen(true);
      }),
    [],
  );

  useEffect(() => {
    if (!live) return;
    const id = window.setTimeout(() => setLive(""), 4500);
    return () => window.clearTimeout(id);
  }, [live]);

  useEffect(() => {
    saveContext({ lang, contentOrg, pmOrg, book, host });
  }, [lang, contentOrg, pmOrg, book, host]);

  // The faces of the people, from the organization's private repository, read with the session of whoever looks.
  useEffect(() => {
    setPhotoSource(session?.token && pmOrg ? { session, org: pmOrg } : null);
  }, [session, pmOrg]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route]);

  // Which teams a person is in, and whether they run the projects, changes while the app is open: a coordinator adds
  // somebody to a team, and that team's subtareas have to reach them without closing the app. Read when the session
  // or the organization changes, when the person asks for news («Actualizar») and when they come back to the app.
  const sessionNow = useRef(session);
  sessionNow.current = session;
  const pmOrgNow = useRef(pmOrg);
  pmOrgNow.current = pmOrg;
  const refreshRoles = useCallback(async () => {
    const current = sessionNow.current;
    const org = pmOrgNow.current;
    // Nothing to read: what is kept stands, so the screens that wait for the roles do not wait for ever.
    if (!current?.token || !org) {
      setRolesRead(true);
      return;
    }
    // A reading started for another person or organization says nothing about this one.
    const stillThis = () => pmOrgNow.current === org && sessionNow.current?.token === current.token;
    try {
      const config = await loadPmConfig(current, org);
      // The teams this person coordinates (`config.json`): whoever coordinates sees how their team's work goes.
      const me = current.username.trim().toLowerCase();
      const mine = Object.entries(config.coordinators ?? {}).filter(([, who]) => who.includes(me)).map(([team]) => team).sort();
      setCoordinates((prev) => (prev.join("|") === mine.join("|") ? prev : mine));
      const enriched = await enrichSessionRoles(current, org, config.managerTeam);
      if (!stillThis()) return;
      // Following is read with the other roles, so managing and following change together.
      const follow: FollowRole = { follow: canFollowOrg(enriched.teams ?? [], org, config.followTeam), works: inWorkTeam(enriched.teams ?? [], org, config) };
      try {
        localStorage.setItem(followRoleKey(current.host, current.username, org), JSON.stringify(follow));
      } catch {
        /* blocked storage: read again next time */
      }
      setFollowRole((prev) => (prev.follow === follow.follow && prev.works === follow.works ? prev : follow));
      setSession((prev) => {
        if (!prev || prev.token !== enriched.token) return prev;
        // The same session object when nothing changed: every screen that reads with it would load again for nothing.
        if (prev.isOwner === enriched.isOwner && prev.canManage === enriched.canManage && sameTeams(prev.teams, enriched.teams)) return prev;
        return { ...prev, teams: enriched.teams, isOwner: enriched.isOwner, canManage: enriched.canManage };
      });
    } catch {
      /* keep prior session */
    }
    if (stillThis()) setRolesRead(true);
  }, []);

  useEffect(() => {
    void refreshRoles();
  }, [session?.token, pmOrg, refreshRoles]);

  useEffect(() => {
    let last = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 60_000) return;
      last = Date.now();
      void refreshRoles();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refreshRoles]);

  // Landing redirect
  useEffect(() => {
    if (!setupDone) return;
    if (route.name === "home") {
      navigate(landingRoute(effectiveCanManage, followOnly));
    }
  }, [setupDone, route.name, effectiveCanManage, followOnly, navigate]);

  // Whoever only follows has nothing to do in the team's screens: «Todo» of «Avance» is theirs (and in «Avance» the
  // other levels give way to it by themselves, `avanceLevels`).
  useEffect(() => {
    if (!followOnly) return;
    // Conversations stay open: a follower may be mentioned in one, and Door43 decides whether they can answer.
    const teamScreens = ["mis-tareas", "equipo", "propuestas", "conflicto-prueba", "hoy", "sugerencias", "proyectos", "proyecto", "proyecto-nuevo", "plantillas"];
    if (teamScreens.includes(route.name)) navigate({ name: "avance", level: "todo" });
  }, [followOnly, route.name, navigate]);

  // The level of «Avance» looked at, so the next time it opens there.
  useEffect(() => {
    if (avanceLevel) keepAvanceLevel(avanceLevel);
  }, [avanceLevel]);

  // Kick managers out of manager-only routes while previewing trabajador.
  useEffect(() => {
    if (!canManage || roleView !== "trabajador") return;
    if ((route.name === "hoy" && !coordinating) || route.name === "sugerencias" || route.name === "proyectos" || route.name === "proyecto") {
      navigate({ name: "mis-tareas" });
    }
  }, [canManage, roleView, route.name, navigate, coordinating]);

  // Sync workspace project id from route (`projectId` may be a book code today).
  useEffect(() => {
    if (route.name !== "proyecto") return;
    if (route.projectId === book) return;
    const code = normalizeProjectId(route.projectId);
    setBook(code);
    setInventariarBook(code);
    const cached = restoreSessionInventory();
    if (cached && cached.book === code) {
      const normalized = normalizeInventory(cached);
      setInventory(normalized);
      setBoard(loadLocalAssignments(lang, code, contentOrg, pmOrg));
    } else {
      setInventory(null);
      const nextBoard = loadLocalAssignments(lang, code, contentOrg, pmOrg);
      setBoard(nextBoard);
      setInventariarBook(nextBoard.books[0] || code);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.name === "proyecto" ? route.projectId : ""]);

  useEffect(() => {
    if (!session) {
      setOrgs([]);
      return;
    }
    void listUserOrgs(session)
      .then((list) => {
        setOrgs(list);
        if (!pmOrg && !workspace && list.length) setPmOrg(orgSlug(list[0]));
      })
      .catch(() => setOrgs([]));
  }, [session, pmOrg, workspace]);

  useEffect(() => {
    setExtraOrgs([]);
  }, [host]);

  useEffect(() => {
    const slugs = [contentOrg, pmOrg].map((value) => value.trim()).filter(Boolean);
    const pending = slugs.filter(
      (slug) => !knownOrgs.some((org) => orgSlug(org) === slug),
    );
    if (!pending.length) return;
    let cancelled = false;
    void Promise.all(
      pending.map((slug) =>
        fetchOrg(host, slug, session?.token).catch(() => null),
      ),
    ).then((rows) => {
      if (cancelled) return;
      const found = rows.filter((row): row is DcsOrg => Boolean(row));
      if (found.length) setExtraOrgs((prev) => mergeOrgs(prev, found));
    });
    return () => {
      cancelled = true;
    };
  }, [host, session?.token, contentOrg, pmOrg, knownOrgs]);

  useEffect(() => {
    let cancelled = false;
    void loadDoor43Languages(host)
      .then((list) => {
        if (!cancelled) setCatalogLangs(list);
      })
      .catch(() => {
        if (!cancelled) setCatalogLangs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [host]);

  useEffect(() => {
    setProjects(loadLocalProjectsIndex(lang));
  }, [lang]);

  useEffect(() => {
    if (!session || !pmOrg || !lang) {
      setRemoteBooks([]);
      return;
    }
    let cancelled = false;
    void listPmProjects(session, pmOrg, lang).then((entries) => {
      if (cancelled) return;
      setRemoteBooks(entries.map((e) => e.projectId));
      if (entries.length) {
        setProjects((prev) => {
          const byId = new Map(prev.map((p) => [p.projectId, p]));
          for (const e of entries) byId.set(e.projectId, e);
          const next = [...byId.values()].sort((a, b) => a.title.localeCompare(b.title, "es"));
          return next;
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [session, pmOrg, lang]);

  function goToStep(id: StepId) {
    if (!stepEnabled(id, setupDone, Boolean(inventory))) return;
    navigate({ name: "proyecto", projectId: normalizeProjectId(book), step: id });
  }

  function confirmSetup() {
    writeSetupDone();
    setSetupDone(true);
    navigate(landingRoute(Boolean(session?.canManage) && loadViewMode() === "gestor", followOnly));
  }

  function applyInventory(doc: InventoryDoc, land: StepId = "asignar") {
    const normalized = normalizeInventory({
      ...doc,
      lang: doc.lang || lang,
      contentOrg: doc.contentOrg || contentOrg,
    });
    setInventory(normalized);
    persistSessionInventory(normalized);
    const projectId = normalizeProjectId(book);
    const nextBoard = loadLocalAssignments(lang, projectId, contentOrg, pmOrg);
    const meta = resolveProjectMeta({
      projectId,
      title: nextBoard.title,
      kind: nextBoard.kind,
      books: nextBoard.books.length ? nextBoard.books : [normalized.book],
    });
    setBoard({
      ...nextBoard,
      projectId: meta.projectId,
      book: meta.book,
      title: meta.title,
      kind: meta.kind,
      books: meta.books,
      lang,
      contentOrg,
      pmOrg,
    });
    upsertLocalProjectIndex(lang, {
      projectId: meta.projectId,
      title: meta.title,
      kind: meta.kind,
      books: meta.books,
    });
    setProjects(loadLocalProjectsIndex(lang));
    if (!setupDone) {
      writeSetupDone();
      setSetupDone(true);
    }
    navigate({ name: "proyecto", projectId: meta.projectId, step: land });
    announce(
      tNow("app.inventory").replace("{p}", String(normalized.portions.length)).replace("{a}", String(normalized.articles.length)),
    );
  }

  function updateBoard(next: AssignmentsDoc) {
    const id = normalizeProjectId(next.projectId || book);
    const meta = resolveProjectMeta({
      projectId: next.projectId || id,
      book: next.book || id,
      title: next.title,
      kind: next.kind,
      books: next.books,
    });
    const doc = {
      ...next,
      projectId: meta.projectId,
      book: meta.book,
      title: meta.title,
      kind: meta.kind,
      books: meta.books,
      lang,
      contentOrg,
      pmOrg,
    };
    setBoard(doc);
    saveLocalAssignments(doc);
    upsertLocalProjectIndex(lang, {
      projectId: meta.projectId,
      title: meta.title,
      kind: meta.kind,
      books: meta.books,
    });
    setProjects(loadLocalProjectsIndex(lang));
    return doc;
  }

  /**
   * Load plan JSON + inventory from DCS, then overlay person/state from issues.
   * Issues stay SoT for assignees; assignments.json stays SoT for phases/tasks.
   */
  const hydrateProjectFromDcs = useCallback(
    async (
      projectId: string,
    ): Promise<{
      board: AssignmentsDoc;
      inventory: InventoryDoc | null;
      issueCount: number;
      found: boolean;
    } | null> => {
      if (!session || !pmOrg) return null;
      const code = normalizeProjectId(projectId);
      const asg = await loadAssignmentsFromDcs(session, pmOrg, lang, code, contentOrg);
      const teamsDoc = await loadTeamsFromDcs(session, pmOrg, lang);
      const local = loadLocalAssignments(lang, code, contentOrg, pmOrg);
      const books =
        asg?.books?.length
          ? asg.books
          : local.books?.length
            ? local.books
            : [code];
      const invDocs: InventoryDoc[] = [];
      for (const bookCode of books) {
        const inv = await loadInventoryFromDcs(session, pmOrg, lang, bookCode);
        if (inv) invDocs.push(inv);
      }
      const mergedInv = mergeInventories(invDocs, code);
      if (!asg && !teamsDoc && !mergedInv) {
        return { board: local, inventory: null, issueCount: 0, found: false };
      }

      const base = asg ?? emptyAssignments(code, lang, contentOrg, pmOrg);
      let merged = normalizeAssignmentsDoc(
        {
          ...base,
          people: asg?.people?.length ? asg.people : teamsDoc?.people ?? base.people,
          phases: asg?.phases?.length ? asg.phases : base.phases,
          teams: asg?.teams?.length ? asg.teams : teamsDoc?.teams ?? base.teams,
          assignments: asg?.assignments ?? [],
        },
        { book: code, lang, contentOrg, pmOrg },
      );

      let issueCount = 0;
      try {
        const pulled = await pullIssues({
          session,
          org: pmOrg,
          book: code,
          board: merged,
        });
        issueCount = pulled.issues.length;
        merged = { ...merged, assignments: pulled.assignments };
        if (issueCount > 0 && !merged.settings?.lastPublish) {
          merged = {
            ...merged,
            settings: {
              ...merged.settings,
              lastPublish: {
                at: new Date().toISOString(),
                created: 0,
                updated: issueCount,
              },
            },
          };
        }
      } catch {
        /* issues optional — plan JSON still loads */
      }

      return {
        board: merged,
        inventory: mergedInv,
        issueCount,
        found: true,
      };
    },
    [session, pmOrg, lang, contentOrg],
  );

  // When opening a project with a session, hydrate plan + subtareas (edit, don’t recreate).
  useEffect(() => {
    if (route.name !== "proyecto") return;
    if (!session || !pmOrg) return;
    const code = normalizeProjectId(route.projectId);
    let cancelled = false;
    setHydrating(true);
    void (async () => {
      try {
        const result = await hydrateProjectFromDcs(code);
        if (cancelled || !result) return;
        if (result.inventory) {
          const normalized = normalizeInventory({
            ...result.inventory,
            lang: result.inventory.lang || lang,
            contentOrg: result.inventory.contentOrg || contentOrg,
          });
          setInventory(normalized);
          persistSessionInventory(normalized);
        }
        if (result.found) {
          updateBoard(result.board);
          setBook(code);
          const land: StepId = landingStep(result.board.teams.length > 0, Boolean(result.inventory), result.issueCount, (result.board.books?.length ?? 1) > 1);
          if (route.step === "inventario" && land !== "inventario") {
            navigate({ name: "proyecto", projectId: code, step: land });
          }
          announce(
            result.issueCount > 0
              ? tNow("app.planLoaded").replace("{n}", String(result.issueCount))
              : tNow("app.planLoadedFrom").replace("{org}", pmOrg).replace("{repo}", PM_REPO_NAME),
          );
        }
      } catch (err) {
        if (!cancelled) announce(explainError(err));
      } finally {
        if (!cancelled) setHydrating(false);
      }
    })();
    return () => {
      cancelled = true;
      setHydrating(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.name === "proyecto" ? route.projectId : "", session?.token, pmOrg, lang, hydrateProjectFromDcs]);

  /** Merge one book's inventory into the board (multi) or replace (single). */
  function ingestBookInventory(doc: InventoryDoc, land: StepId = "inventario") {
    const targetBook = inventariarBook || board.books[0] || book;
    const normalized = normalizeInventory({
      ...doc,
      book: doc.book || targetBook,
      lang: doc.lang || lang,
      contentOrg: doc.contentOrg || contentOrg,
      portions: doc.portions.map((p) => ({
        ...p,
        book: p.book || targetBook,
      })),
    });
    if (board.books.length > 1) {
      const others = (inventory?.portions || []).filter(
        (p) => (p.book || inventory?.book || "").toUpperCase() !== targetBook.toUpperCase(),
      );
      const merged = mergeInventories(
        [
          {
            book: board.projectId || book,
            lang,
            contentOrg,
            portions: others,
            articles: (inventory?.articles || []).filter(
              (a) => !normalized.articles.some((n) => n.id === a.id),
            ),
            preguntas_sin_asignar: 0,
          },
          normalized,
        ].filter((d) => d.portions.length || d.articles.length),
        board.projectId || book,
      );
      if (merged) {
        applyInventory(merged, land);
        return;
      }
    }
    applyInventory(normalized, land);
  }

  async function generate() {
    const targetBook = inventariarBook || board.books[0] || book;
    setGenerating(true);
    setJobMessage("Descargando…");
    try {
      const result = await generateInventory(
        { book: targetBook, lang, contentOrg },
        setJobMessage,
      );
      ingestBookInventory(
        result,
        board.books.length > 1 || !result.articles.length ? "inventario" : "asignar",
      );
      setJobMessage("Listo.");
    } catch (err) {
      setJobMessage("");
      announce(explainError(err));
    } finally {
      setGenerating(false);
    }
  }

  function onLoadFile(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed: unknown = JSON.parse(String(reader.result));
        if (!isInventoryDoc(parsed)) throw new Error(tNow("app.badInventory"));
        ingestBookInventory(normalizeInventory(parsed), "inventario");
      } catch (err) {
        announce(explainError(err));
      }
    };
    reader.readAsText(file);
  }

  async function openFromDcs() {
    if (!session || !pmOrg) {
      announce(tNow("app.signInPickOrg"));
      return;
    }
    setHydrating(true);
    try {
      const result = await hydrateProjectFromDcs(book);
      if (!result || !result.found) {
        announce(tNow("app.noSavedData"));
        return;
      }
      if (result.inventory) {
        const normalized = normalizeInventory({
          ...result.inventory,
          lang: result.inventory.lang || lang,
          contentOrg: result.inventory.contentOrg || contentOrg,
        });
        setInventory(normalized);
        persistSessionInventory(normalized);
      }
      updateBoard(result.board);
      const land: StepId = landingStep(result.board.teams.length > 0, Boolean(result.inventory), result.issueCount, (result.board.books?.length ?? 1) > 1);
      navigate({ name: "proyecto", projectId: normalizeProjectId(book), step: land });
      announce(
        result.issueCount > 0
          ? tNow("app.loaded").replace("{n}", String(result.issueCount))
          : tNow("app.loadedFrom").replace("{org}", pmOrg).replace("{repo}", PM_REPO_NAME),
      );
      setWorkspaceOpen(false);
    } catch (err) {
      announce(explainError(err));
    } finally {
      setHydrating(false);
    }
  }

  function onBookChange(next: string) {
    const code = normalizeProjectId(next);
    setBook(code);
    setInventariarBook(code);
    const cached = restoreSessionInventory();
    if (cached && (cached.book === code || cached.book === book)) {
      applyInventory(cached, projectStep === "asignar" ? "asignar" : "inventario");
      return;
    }
    setInventory(null);
    const nextBoard = loadLocalAssignments(lang, code, contentOrg, pmOrg);
    setBoard(nextBoard);
    setInventariarBook(nextBoard.books[0] || code);
  }

  /**
   * Templates a project can start from: the organization's own first, then the ones shipped with the app. On a
   * server that is not production, a walkthrough of each shipped process comes last: for trying every step of it.
   */
  function projectTemplates(): WorkflowTemplate[] {
    const own = loadLocalWorkflows().workflows;
    const ids = new Set(own.map((workflow) => workflow.id));
    const shipped = shippedWorkflows();
    const trials = session && !isProductionHost(session.host) ? shipped.map((workflow) => walkthroughOf(workflow, { name: t("wt.name").replace("{name}", localized(workflow.name, workflow.names, uiLanguage)), description: t("wt.description") })) : [];
    return [...own, ...shipped.filter((workflow) => !ids.has(workflow.id)), ...trials];
  }

  function onCreateProject(input: CreateProjectInput) {
    const meta = resolveProjectMeta(input);
    // People take the work themselves (nobody is handed a whole chapter); whoever coordinates can turn it off. Each
    // introduction of the notes is a subtarea of its own (see `intros.ts`).
    const base = { ...emptyAssignments(meta.projectId, lang, contentOrg, pmOrg), title: meta.title, kind: meta.kind, books: meta.books, settings: { allowSelfAssign: true, introsApart: true } };
    // The project starts as a copy of its template: its phases, tasks and steps, and the version it was copied at.
    const template = projectTemplates().find((workflow) => workflow.id === input.workflowId);
    const doc = template ? applyWorkflowToBoard(base, template) : base;
    saveLocalAssignments(doc);
    upsertLocalProjectIndex(lang, {
      projectId: meta.projectId,
      title: meta.title,
      kind: meta.kind,
      books: meta.books,
    });
    setProjects(loadLocalProjectsIndex(lang));
    setBook(meta.projectId);
    setInventariarBook(meta.books[0] || meta.projectId);
    setBoard(doc);
    setInventory(null);
    navigate({ name: "proyecto", projectId: meta.projectId, step: "inventario" });
    announce(tNow("app.projectCreated").replace("{title}", meta.title));
    if (session && pmOrg) {
      void saveProjectsIndexToDcs(session, pmOrg, lang, loadLocalProjectsIndex(lang)).catch(() => {
        /* optional index sync */
      });
    }
  }

  /** A project that now exists in Door43 becomes the one in hand. */
  function adoptProject(started: StartedBook) {
    const { board: doc, inventory: found } = started;
    saveLocalAssignments(doc);
    upsertLocalProjectIndex(lang, { projectId: doc.projectId, title: doc.title, kind: doc.kind, books: doc.books });
    setProjects(loadLocalProjectsIndex(lang));
    setBook(doc.projectId);
    setInventariarBook(doc.projectId);
    setBoard(doc);
    setInventory(found);
    persistSessionInventory(found);
    if (session && pmOrg) {
      void saveProjectsIndexToDcs(session, pmOrg, lang, loadLocalProjectsIndex(lang)).catch(() => {
        /* optional index sync */
      });
    }
  }

  /** «Ajustar antes de crear»: the project as a draft on this device; nothing is written until it is created. */
  async function onAdjustBook(input: { book: string; workflowId: string }) {
    if (!session || !pmOrg) throw new Error(tNow("app.signInPickOrg"));
    const template = projectTemplates().find((workflow) => workflow.id === input.workflowId);
    const doc = await draftBook({ session, pmOrg, lang, contentOrg, book: input.book, template, earlierProjects: [...projects].reverse().map((project) => project.projectId) });
    saveProjectDraft(doc);
    setDraft(doc);
    navigate({ name: "proyecto-nuevo" });
  }

  /** «Empezar un libro»: everything from the process to the subtareas, then the project is the one in hand. */
  async function onStartBook(input: { book: string; workflowId: string; chapter?: number }, onStage: (stage: StartStage, detail?: string) => void) {
    const template = projectTemplates().find((workflow) => workflow.id === input.workflowId);
    if (!session || !pmOrg || !template) throw new Error(tNow("app.signInPickOrg"));
    const started = await startBook({
      session,
      pmOrg,
      lang,
      contentOrg,
      book: input.book,
      template,
      earlierProjects: [...projects].reverse().map((project) => project.projectId),
      chapters: input.chapter ? [input.chapter] : undefined,
      onStage,
    });
    const { board: doc, inventory: found } = started;
    saveLocalAssignments(doc);
    upsertLocalProjectIndex(lang, { projectId: doc.projectId, title: doc.title, kind: doc.kind, books: doc.books });
    setProjects(loadLocalProjectsIndex(lang));
    setBook(doc.projectId);
    setInventariarBook(doc.projectId);
    setBoard(doc);
    setInventory(found);
    persistSessionInventory(found);
    void saveProjectsIndexToDcs(session, pmOrg, lang, loadLocalProjectsIndex(lang)).catch(() => {
      /* optional index sync */
    });
    return started;
  }

  function onLangChange(next: string) {
    const code = normalizeLangCode(next);
    setLang(code);
    setContentOrg(defaultContentOrg(code));
    setBoard(loadLocalAssignments(code, book, defaultContentOrg(code), pmOrg));
  }

  const hasInventory = Boolean(inventory);

  const sessionExpiredAlert =
    sessionExpired && !session ? (
      <Alert className="mb-3" variant="destructive">
        <AlertDescription className="flex flex-wrap items-center gap-2">
          {t("signIn.expired")}
          <Button type="button" size="sm" onClick={() => setSignInOpen(true)}>
            {t("header.signIn")}
          </Button>
        </AlertDescription>
      </Alert>
    ) : null;

  /**
   * Work in another workspace. Before sign-in nothing is loaded, so the choice is just remembered; once signed in
   * the page reloads so nothing of the previous space (tasks, plans, caches in memory) can carry over.
   */
  function chooseWorkspace(next: Workspace) {
    if (workspace?.id === next.id) return;
    const reload = Boolean(session) && Boolean(workspace);
    saveWorkspaceId(next.id);
    saveContext({ lang: next.lang, contentOrg: next.contentOrg, pmOrg: next.pmOrg, book, host });
    if (reload) {
      window.location.hash = "#/mis-tareas";
      window.location.reload();
      return;
    }
    setActiveScope(next.scope);
    setWorkspaceBranchNames(next.branchNames);
    setWorkspace(next);
    setLang(next.lang);
    setContentOrg(next.contentOrg);
    setPmOrg(next.pmOrg);
    setProjects(loadLocalProjectsIndex(next.lang));
    setBoard(loadLocalAssignments(next.lang, book, next.contentOrg, next.pmOrg));
    setSetupDone(true);
  }

  const signInModal = (
    <SignInModal
      open={signInOpen}
      notice={signInNotice}
      startWithPassword={startWithPassword}
      onClose={() => {
        setSignInOpen(false);
        setSignInNotice(null);
        setStartWithPassword(false);
      }}
      host={host}
      onHostChange={setHost}
      session={session}
      needsReauth={needsReauth}
      sessionExpired={sessionExpired}
      onSignOut={() => {
        signOut();
        setSession(null);
      }}
      onSession={(s) => {
        if (sessionExpired) setSessionEpoch((n) => n + 1);
        setNeedsReauth(false);
        setSessionExpired(false);
        setSession(s);
      }}
    />
  );

  if (
    route.name === "solver-scripture" ||
    route.name === "solver-helps" ||
    route.name === "solver-familiarize" ||
    route.name === "solver-afinar" ||
    route.name === "solver-checklist" ||
    route.name === "solver-acuerdo" ||
    route.name === "solver-aval" ||
    route.name === "solver-lectura" ||
    route.name === "solver-publicar" ||
    route.name === "solver-review"
  ) {
    const launched = solverCtx ? decodeSolverLaunchContext(solverCtx) : null;
    const onSolverClose = () => {
      if (launched && isLabLaunch(launched)) {
        navigate({ name: "solver-lab" });
        return;
      }
      // A tool opened in its own window goes away with it; one opened in place goes back to the tasks. Closing the
      // window in the second case left the person with nothing on screen.
      if (window.opener) {
        window.close();
        return;
      }
      // Back to the screen it was opened from: «Lo mío» of «Avance», or «Mis tareas» at the card of the subtarea that was
      // being worked on (`returnTo.ts`).
      navigate(returnFromTool(launched?.issueNumber ?? 0) === "mi-trabajo" ? { name: "avance", level: "mio" } : { name: "mis-tareas" });
    };
    return (
      <div className="app-shell app-shell--solver">
        <div className="sr-only" aria-live="polite">
          {live}
        </div>
        {sessionExpiredAlert}
        <GuideOverlay />
        <ReadingLexicon.Provider value={{ session, workspace: launched?.pmOrg ? workspaceOfOrg(tallerConfig, launched.pmOrg) : workspace }}>
        {route.name === "solver-scripture" ? (
          // Keyed on the task too: another task opens in a new editor, and the one left saves what it had (#204).
          <ScriptureEditorView
            key={`${sessionEpoch}-${route.ctx}`}
            ctxEncoded={route.ctx}
            announce={announce}
            onClose={onSolverClose}
          />
        ) : route.name === "solver-helps" ? (
          <HelpsEditorView
            key={`${sessionEpoch}-${route.ctx}`}
            ctxEncoded={route.ctx}
            announce={announce}
            onClose={onSolverClose}
          />
        ) : route.name === "solver-publicar" ? (
          <PublishUnitView
            key={`${sessionEpoch}-${route.mode}`}
            ctxEncoded={route.ctx}
            mode={route.mode === "publicar" ? "publicar" : "comprobar"}
            aligned={route.aligned.split(",").filter(Boolean)}
            needsEndorsement={route.endorsed !== "no"}
            articles={(route.articles ?? "").split(",").filter(Boolean)}
            announce={announce}
            onClose={onSolverClose}
          />
        ) : route.name === "solver-lectura" ? (
          <GroupReadingView key={sessionEpoch} ctxEncoded={route.ctx} announce={announce} onClose={onSolverClose} />
        ) : route.name === "solver-aval" ? (
          <EndorsementView key={`${sessionEpoch}-${route.mode}`} ctxEncoded={route.ctx} mode={route.mode === "decision" ? "decision" : "reporte"} announce={announce} onClose={onSolverClose} />
        ) : route.name === "solver-checklist" ? (
          <ChecklistView
            // Another subtarea is another list: opened right after one with the same helps and texts, it kept the
            // place, the step in view and the article of the one before.
            key={`${sessionEpoch}-${route.ctx}-${route.items}-${route.text}-${route.only ?? ""}`}
            ctxEncoded={route.ctx}
            onlyLinked={route.only === "linked"}
            kind={route.items === "preguntas" || route.items === "palabras" ? route.items : "notas"}
            texts={route.text.split(",").filter((x): x is "tpl" | "tps" => x === "tpl" || x === "tps")}
            openItem={route.item}
            announce={announce}
            onClose={onSolverClose}
          />
        ) : route.name === "solver-acuerdo" ? (
          <ProposalsView key={`${sessionEpoch}-${route.ctx}`} ctxEncoded={route.ctx} announce={announce} onClose={onSolverClose} />
        ) : route.name === "solver-afinar" && route.step === "alineacion" ? (
          <AlineacionView
            key={`${sessionEpoch}-alineacion`}
            ctxEncoded={route.ctx}
            mode={route.mode === "revisar" ? "revisar" : "alinear"}
            shared={route.mode === "ambos"}
            announce={announce}
            onClose={onSolverClose}
          />
        ) : route.name === "solver-afinar" ? (
          <AfinacionView
            key={`${sessionEpoch}-${route.step}`}
            ctxEncoded={route.ctx}
            step={route.step === "palabras" ? "palabras" : "notas"}
            announce={announce}
            onClose={onSolverClose}
            onOpenThread={(issue) => navigate({ name: "conversacion", issue })}
          />
        ) : route.name === "solver-familiarize" ? (
          <FamiliarizeView key={sessionEpoch} ctxEncoded={route.ctx} onClose={onSolverClose} />
        ) : (
          <PortionReviewView
            key={sessionEpoch}
            ctxEncoded={route.ctx}
            mode={route.mode}
            announce={announce}
            onClose={onSolverClose}
          />
        )}
        </ReadingLexicon.Provider>
        {/* The study tool and the draft editor have their own notes tab; every other tool gets them here. */}
        {"ctx" in route && route.name !== "solver-scripture" && route.name !== "solver-familiarize" ? <StudyNotesDrawer key={route.ctx} ctxEncoded={route.ctx} /> : null}
        {signInModal}
      </div>
    );
  }

  // A page to try a piece of a tool on examples, as a tool is shown; it needs no session.
  if (route.name === "seleccion-prueba") {
    return (
      <div className="app-shell app-shell--solver">
        <WordPickerTryout onClose={() => navigate({ name: session ? "mis-tareas" : "home" })} />
      </div>
    );
  }

  // First screen for someone who is signed out: what Taller is, which team space, and the way in.
  // Someone already signed in but not yet in any space (their saved organization matches none) is asked to choose.
  const needsSpace = Boolean(session) && !workspace && tallerConfig.workspaces.length > 0;
  // A session that ends after the person already touched or typed something keeps the screen they are on: the entry
  // opens over it (below) and what they wrote is still there when they come back in. Before any touch, the welcome.
  const keepScreen = sessionExpired && !session && interactedThisLoad();
  if (session) lastUsername.current = session.username;
  if ((!session || needsSpace) && !keepScreen && tallerConfig.workspaces.length > 0 && route.name !== "solver-lab" && route.name !== "conflicto-prueba") {
    return (
      <>
        <Welcome
          initialWorkspaceId={workspace?.id}
          signedIn={Boolean(session)}
          onEnter={(chosen) => {
            chooseWorkspace(chosen);
            if (!session) setSignInOpen(true);
          }}
        />
        {signInModal}
      </>
    );
  }

  if (!setupDone && route.name !== "solver-lab" && route.name !== "conflicto-prueba") {
    return (
      <div className="app-shell">
        <header className="app-header">
          <div className="app-header__bar">
            <div className="app-header__brand">
              <BrandMark />
            </div>
          </div>
        </header>
        <main className="app-main app-main--setup">
          <div className="sr-only" aria-live="polite">
            {live}
          </div>
          {live ? (
            <Alert className="mb-3">
              <AlertDescription>{live}</AlertDescription>
            </Alert>
          ) : null}
          {sessionExpiredAlert}
          <SetupGate
            lang={lang}
            contentOrg={contentOrg}
            languages={catalogLangs}
            orgs={knownOrgs}
            onLangChange={onLangChange}
            onContentOrgChange={setContentOrg}
            onContinue={confirmSetup}
          />
        </main>
        {signInModal}
      </div>
    );
  }

  // A link to one help, sent by the team: after the sign-in and the team space, it opens the tool on that help.
  if (route.name === "nota" && session) {
    return (
      <div className="app-shell app-shell--solver">
        <HelpLinkView link={route} session={session} space={{ pmOrg, lang, contentOrg }} onTasks={() => navigate({ name: "mis-tareas" })} />
      </div>
    );
  }

  const taskList = (route.name === "mis-tareas" || route.name === "avisos") && session;
  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header__bar">
          <div className="app-header__brand">
            <BrandMark />
          </div>

          <AppNav
            links={
              effectiveCanManage
                ? [
                    {
                      id: "hoy",
                      label: t("nav.teamToday"),
                      active: route.name === "hoy" || route.name === "sugerencias",
                      onSelect: () => navigate({ name: "hoy" }),
                    },
                    avanceLink,
                    {
                      id: "mis-tareas",
                      label: t("nav.myTasks"),
                      active: myTasksActive,
                      onSelect: () => navigate({ name: "mis-tareas" }),
                    },
                    {
                      id: "avisos",
                      label: t("nav.alerts"),
                      active: route.name === "avisos",
                      onSelect: () => navigate({ name: "avisos" }),
                    },
                    {
                      id: "proyectos",
                      label: t("nav.projects"),
                      active: route.name === "proyectos" || route.name === "proyecto" || route.name === "proyecto-nuevo",
                      onSelect: () => navigate({ name: "proyectos" }),
                    },
                    {
                      id: "glosario",
                      label: t("nav.glossary"),
                      active: route.name === "glosario",
                      onSelect: () => navigate({ name: "glosario" }),
                    },
                  ]
                : [
                    // Whoever coordinates a team, without managing, also has its «Equipo hoy».
                    ...(coordinating
                      ? [{ id: "hoy", label: t("nav.teamToday"), active: route.name === "hoy", onSelect: () => navigate({ name: "hoy" }) }]
                      : []),
                    // Whoever only follows has no tasks of their own.
                    ...(followOnly
                      ? []
                      : [
                          {
                            id: "mis-tareas",
                            label: t("nav.myTasks"),
                            active: myTasksActive,
                            onSelect: () => navigate({ name: "mis-tareas" }),
                          },
                        ]),
                    avanceLink,
                    {
                      id: "avisos",
                      label: t("nav.alerts"),
                      active: route.name === "avisos",
                      onSelect: () => navigate({ name: "avisos" }),
                    },
                    {
                      id: "glosario",
                      label: t("nav.glossary"),
                      active: route.name === "glosario",
                      onSelect: () => navigate({ name: "glosario" }),
                    },
                  ]
            }
            attentionCount={attentionTotal}
            attentionLinkId="avisos"
          />

          {session ? <GuideButton className="app-guide" /> : null}
          {session ? (
            <UserMenu
              session={session}
              coordinator={effectiveCanManage}
              workspaces={workspace ? tallerConfig.workspaces : []}
              workspaceId={workspace?.id}
              onChooseWorkspace={chooseWorkspace}
              onOpenProfile={() => navigate({ name: "perfil" })}
              onOpenOrganization={() => navigate({ name: "organizacion" })}
              onOpenTemplates={() => navigate({ name: "plantillas" })}
              onOpenFirstSteps={() => {
                // The guide of «Mis tareas», whole, once it is on screen.
                guide.replaySoon();
                navigate({ name: "mis-tareas" });
              }}
              onOpenFromDoor43={effectiveCanManage ? () => void openFromDcs() : undefined}
              onOpenSessionSettings={workspace ? undefined : () => setWorkspaceOpen(true)}
              preview={canPreview ? { on: viewMode === "trabajador", toggle: () => setViewModeAndPersist(viewMode === "trabajador" ? "gestor" : "trabajador") } : undefined}
              onOpenQaAdmin={showQaAdmin ? () => setQaAdminOpen(true) : undefined}
              onOpenLab={import.meta.env.DEV ? () => navigate({ name: "solver-lab" }) : undefined}
              onSignOut={() => {
                signOut();
                setSession(null);
              }}
            />
          ) : (
            <button type="button" className="app-workspace" onClick={() => setSignInOpen(true)}>
              {t("header.signIn")}
            </button>
          )}
        </div>

          {route.name === "proyecto" && effectiveCanManage ? (
            <div className="app-header__project">
              <button
                type="button"
                className="app-header__back"
                onClick={() => navigate({ name: "proyectos" })}
                title={t("header.backToProjects")}
              >
                <span aria-hidden>←</span>
                <span className="app-header__back-label">
                  {projectDisplayName(route.projectId, uiLanguage)}
                </span>
              </button>
              <StepNav
                view={route.step}
                setupDone={setupDone}
                hasInventory={hasInventory}
                severalBooks={(board.books?.length ?? 1) > 1}
                onChange={goToStep}
              />
            </div>
          ) : null}
      </header>

      {enteredAs && session ? (
        <SignedInAs
          username={enteredAs}
          onNotYou={() =>
            notYou({
              signOut,
              setSession,
              setEnteredAs,
              setStartWithPassword,
              openSignIn: () => setSignInOpen(true),
            })
          }
        />
      ) : null}

      <ReadingLexicon.Provider value={{ session, workspace }}>
      <main
        className={
          route.name === "conversacion" || route.name === "conflicto-prueba" || route.name === "propuestas" || route.name === "sugerencias" ? "app-main app-main--chat" : "app-main"
        }
      >
        <div className="sr-only" aria-live="polite">
          {live}
        </div>
        {import.meta.env.PROD && route.name === "mis-tareas" && session && !guideRun && <UpdateNotice />}
        {/* A window that asks for the notices: on «Mis tareas» only, never over a tool in the middle of work. */}
        {/* Not over the guide, nor on the visit it ran: the guide offers the notices itself. */}
        {route.name === "mis-tareas" && !guideRun && !guide.ranThisVisit() ? <PushPrompt session={session} /> : null}
        {hydrating && route.name === "proyecto" ? (
          <LoadingState shape="list" label={t("app.loadingProject")} />
        ) : null}
        {live && !taskList ? (
          <Alert className="mb-3">
            <AlertDescription>{live}</AlertDescription>
          </Alert>
        ) : null}

        {sessionExpiredAlert}

        {needsReauth ? (
          <Alert className="mb-3" variant="destructive">
            <AlertDescription className="flex flex-wrap items-center gap-2">
              {t("app.needsReauth")}
              <Button type="button" size="sm" onClick={() => setSignInOpen(true)}>
                {t("app.signInAgain")}
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        {route.name === "hoy" && session && canSeeToday ? (
          <TeamTodayView
            session={session}
            pmOrg={pmOrg}
            lang={lang}
            contentOrg={contentOrg}
            announce={announce}
            onOpenThread={(issue) => navigate({ name: "conversacion", issue })}
            onOpenSuggestions={effectiveCanManage ? () => navigate({ name: "sugerencias" }) : undefined}
            onOpenPanorama={() => navigate({ name: "avance", level: "todo" })}
            teams={effectiveCanManage ? undefined : coordinates}
          />
        ) : null}
        {avanceLevel && session ? (
          <AvanceView level={avanceLevel} levels={avanceLevelsHere} onLevel={(level) => navigate({ name: "avance", level }, { replace: true })}>
            {!pmOrg ? (
              // Without a space there is no work to read: said, rather than a blank page.
              <p className="task-board__empty">{t("mw.noSpace")}</p>
            ) : avanceLevel === "mio" ? (
              <MyWorkView
                session={session}
                pmOrg={pmOrg}
                lang={lang}
                contentOrg={contentOrg}
                cursor={activity.cursor}
                announce={announce}
                onTaskTouched={(issue) => {
                  // As a card of «Mis tareas» touched: what was said of it is seen (#84).
                  activity.markSeen(issue);
                  void clearTaskNotices(issue);
                }}
                onOpenThread={(issue) => navigate({ name: "conversacion", issue })}
                onOpenProposals={(issue) => navigate({ name: "propuestas", issue })}
              />
            ) : avanceLevel === "equipo" ? (
              <MyTeamView session={session} pmOrg={pmOrg} lang={lang} contentOrg={contentOrg} rolesRead={rolesRead} onReadRoles={() => void refreshRoles()} />
            ) : (
              <PanoramaView
                session={session}
                pmOrg={pmOrg}
                lang={lang}
                contentOrg={contentOrg}
                // Whoever coordinates sees what stands still and the people of their teams; the books are all of them.
                teams={effectiveCanManage || !coordinating ? undefined : coordinates}
                seePeople={avanceSeesPeopleHere}
                onOpenToday={canSeeToday ? () => navigate({ name: "hoy" }) : undefined}
              />
            )}
          </AvanceView>
        ) : null}
        {route.name === "sugerencias" && session && effectiveCanManage ? (
          <SuggestionsView
            session={session}
            pmOrg={pmOrg}
            lang={lang}
            contentOrg={contentOrg}
            announce={announce}
            onBack={() => navigate({ name: "hoy" })}
            onOpenProposal={(issue) => navigate({ name: "propuestas", issue })}
          />
        ) : null}
        {(route.name === "mis-tareas" || route.name === "avisos") && session ? (
          <MyTasksView
            notice={live}
            mode={route.name === "mis-tareas" ? "lista" : route.name}
            session={session}
            pmOrg={pmOrg}
            lang={lang}
            contentOrg={contentOrg}
            announce={announce}
            cursor={activity.cursor}
            changes={activity.changes}
            onMineIssues={onMineIssues}
            onAudience={activity.setAudience}
            onRefreshActivity={() => {
              activity.refresh();
              void refreshRoles();
            }}
            decisionIssues={activity.decisionIssues}
            onMarkSeen={activity.markSeen}
            onTaskTouched={(issue) => {
              // Seen in the list, and on the phone: what was said of it is in the card now (#84).
              activity.markSeen(issue);
              void clearTaskNotices(issue);
            }}
            onOpenThread={(issue) => navigate({ name: "conversacion", issue })}
            onOpenProposals={(issue) => navigate({ name: "propuestas", issue })}
            mentions={mentions.rows}
            onMentionRead={closeMention}
            canManage={effectiveCanManage}
          />
        ) : null}
        {route.name === "conversacion" ? (
          <ConversationView
            session={session}
            pmOrg={pmOrg}
            lang={lang}
            contentOrg={contentOrg}
            issueNumber={route.issue}
            canManage={effectiveCanManage}
            cursor={activity.cursor}
            demo={conversationDemo}
            siblings={mineIssues}
            onMarkRead={activity.markRead}
            onMarkSeen={activity.markSeen}
            onBack={() => navigate(route.list ? { name: "propuestas", issue: route.list, at: route.issue } : { name: "mis-tareas" })}
            backToList={Boolean(route.list)}
            onOpenThread={(issue) => navigate({ name: "conversacion", issue })}
            onSignIn={() => setSignInOpen(true)}
            announce={announce}
          />
        ) : null}
        {route.name === "propuestas" ? (
          <ProposalListView
            key={`${route.issue}:${keyedUsername(session?.username, lastUsername.current, keepScreen)}`}
            session={session}
            pmOrg={pmOrg}
            lang={lang}
            contentOrg={contentOrg}
            issueNumber={route.issue}
            at={route.at}
            canManage={effectiveCanManage}
            cursor={activity.cursor}
            onMarkRead={activity.markRead}
            onMarkSeen={activity.markSeen}
            onBack={() => navigate({ name: "mis-tareas" })}
            onOpenThread={(issue) => navigate({ name: "conversacion", issue, list: route.issue })}
            announce={announce}
          />
        ) : null}
        {route.name === "conflicto-prueba" ? (
          <ConflictSandboxView
            session={session}
            lang={lang}
            canManage={effectiveCanManage}
            cursor={activity.cursor}
            onBack={() => navigate({ name: "mis-tareas" })}
            onSignIn={() => setSignInOpen(true)}
            announce={announce}
          />
        ) : null}
        {(route.name === "mis-tareas" || route.name === "avisos") && !session ? (
          <Alert>
            <AlertDescription>
              {t("app.signInForTasks")}{" "}
              <Button type="button" size="sm" variant="link" className="px-1" onClick={() => setSignInOpen(true)}>
                {t("cv.enter")}
              </Button>{" "}
              {import.meta.env.DEV ? (
                <>
                  ·{" "}
                  <a className="chat-link" href="#/mis-tareas/prueba">
                    Probar un conflicto
                  </a>
                </>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        {route.name === "proyectos" && effectiveCanManage ? (
          <ProjectsView
            lang={lang}
            languages={catalogLangs}
            projects={projects}
            // The book in hand is a project only once it has a plan: a session left pointing at a book that was removed
            // must not list it as one.
            currentProjectId={board.teams.length ? book : ""}
            canManage={effectiveCanManage}
            onOpenProject={(code) => {
              onBookChange(code);
              navigate({ name: "proyecto", projectId: code, step: "inventario" });
            }}
            templates={projectTemplates().map((workflow) => ({
              id: workflow.id,
              name: localized(workflow.name, workflow.names, uiLanguage),
              description: workflow.descriptions?.[uiLanguage] ?? workflow.description,
              phases: workflow.phases.length,
              tasks: workflow.tasks.length,
              trial: isWalkthroughId(workflow.id),
            }))}
            onCreateProject={onCreateProject}
            onStartBook={session && pmOrg ? onStartBook : undefined}
            onAdjustBook={session && pmOrg ? onAdjustBook : undefined}
            draft={
              draft
                ? {
                    projectId: draft.projectId,
                    onContinue: () => navigate({ name: "proyecto-nuevo" }),
                    onDiscard: () => {
                      clearProjectDraft(lang);
                      setDraft(null);
                    },
                  }
                : undefined
            }
            phaseTeams={
              session && pmOrg
                ? {
                    loadTeams: () => loadTeamOptions({ session, pmOrg, lang }),
                    onAllowEdit: canManage ? async (team) => void (await allowPmOrgTeamToEdit(session, { ...team, units_map: team.unitsMap })) : undefined,
                    onSave: async (doc, choice) => {
                      const saved = await setTaskTeams({ session, pmOrg, board: doc, choice });
                      saveLocalAssignments(saved.board);
                      if (saved.board.projectId === board.projectId) setBoard(saved.board);
                      return saved;
                    },
                  }
                : undefined
            }
            pendingTeams={board.workflowId && projects.some((project) => project.projectId === board.projectId) ? { board, onSaved: () => undefined } : undefined}
            onOpenStep={(code, step) => {
              onBookChange(code);
              navigate({ name: "proyecto", projectId: code, step });
            }}
            onGoToTasks={() => navigate({ name: "mis-tareas" })}
            loadNextBookHint={
              session && pmOrg
                ? () => loadNextBookHint({ session, pmOrg, lang, contentOrg, projects: projects.filter((project) => project.kind === "book").map((project) => project.projectId) })
                : undefined
            }
            priority={priority}
            onPriority={
              session && pmOrg
                ? async (change) => {
                    const next = await updateProjectPriority(session, pmOrg, change);
                    setPriority({ projectOrder: next.projectOrder, paused: next.paused });
                  }
                : undefined
            }
          />
        ) : null}

        {route.name === "proyecto-nuevo" && session && effectiveCanManage && draft ? (
          <DraftProjectView
            key={draft.projectId}
            session={session}
            pmOrg={pmOrg}
            draft={draft}
            processName={(() => {
              const workflow = projectTemplates().find((row) => row.id === draft.workflowId);
              return workflow ? localized(workflow.name, workflow.names, uiLanguage) : undefined;
            })()}
            onDraft={(next) => {
              saveProjectDraft(next);
              setDraft(next);
            }}
            onDiscard={() => {
              clearProjectDraft(lang);
              setDraft(null);
              navigate({ name: "proyectos" });
            }}
            onLeave={() => navigate({ name: "proyectos" })}
            onCreated={(started) => {
              clearProjectDraft(lang);
              adoptProject(started);
            }}
            onOpenProject={(code) => {
              setDraft(null);
              onBookChange(code);
              navigate({ name: "proyecto", projectId: code, step: "avance" });
            }}
            onGoToTasks={() => {
              setDraft(null);
              navigate({ name: "mis-tareas" });
            }}
            announce={announce}
          />
        ) : null}

        {route.name === "perfil" && session ? (
          <ProfileView
            session={session}
            pmOrg={pmOrg}
            workspaceName={workspace ? workspace.name[uiLanguage] : ""}
            onSignOut={() => {
              signOut();
              setSession(null);
              navigate({ name: "mis-tareas" });
            }}
          />
        ) : null}

        {route.name === "glosario" && session ? (
          <GlossaryView
            key={`${sessionEpoch}-${route.book ?? ""}-${route.chapter ?? 0}-${route.from ?? 0}-${route.text ?? ""}`}
            session={session}
            owner={contentOrg}
            lang={lang}
            pmOrg={pmOrg}
            canManage={effectiveCanManage}
            passage={route.book && route.chapter ? { book: route.book, chapter: route.chapter, from: route.from ?? 1, to: route.to ?? 200, text: route.text } : undefined}
            announce={announce}
            onClose={() => window.history.back()}
          />
        ) : null}

        {route.name === "organizacion" && session ? (
          <OrgView
            session={session}
            pmOrg={pmOrg}
            lang={lang}
            contentOrg={contentOrg}
            canManage={effectiveCanManage}
            announce={announce}
            onOpenTeam={(name) => navigate({ name: "equipo", orgTeam: name })}
          />
        ) : null}

        {route.name === "plantillas" && session ? (
          <TemplatesView
            session={session}
            pmOrg={pmOrg}
            lang={lang}
            canManage={effectiveCanManage}
            announce={announce}
            focusWorkflowId={route.workflowId}
            onSelectWorkflow={(id) =>
              navigate({ name: "plantillas", workflowId: id })
            }
          />
        ) : null}

        {route.name === "equipo" && session ? (
          <TeamBoardView
            session={session}
            pmOrg={pmOrg}
            orgTeam={route.orgTeam}
            lang={lang}
            contentOrg={contentOrg}
            announce={announce}
          />
        ) : null}

        {route.name === "proyecto" && !effectiveCanManage ? (
          <Alert>
            <AlertDescription>
              {t("app.managersOnly")}
              {canManage ? t("app.switchToManager") : ""}
            </AlertDescription>
          </Alert>
        ) : null}

        {route.name === "proyecto" && effectiveCanManage && route.step === "inventario" ? (
          <BookStepView
            book={book}
            projectBooks={board.books?.length ? board.books : [book]}
            inventariarBook={inventariarBook}
            onInventariarBookChange={setInventariarBook}
            inventory={inventory}
            jobMessage={jobMessage}
            generating={generating}
            remoteBooks={remoteBooks}
            onBookChange={(code) => {
              onBookChange(code);
              navigate({ name: "proyecto", projectId: code, step: "inventario" });
            }}
            onGenerate={() => void generate()}
            onLoadFile={onLoadFile}
            onContinue={() => goToStep("tareas")}
          />
        ) : null}
        {route.name === "proyecto" && effectiveCanManage && route.step === "inventario" && inventory ? (
          <HandoffUnitsPanel
            portions={inventory.portions}
            units={board.settings?.handoffUnits}
            onChange={(units) => {
              const { handoffUnits: _previous, ...rest } = board.settings ?? {};
              updateBoard({ ...board, settings: units.length ? { ...rest, handoffUnits: units } : rest });
              announce(t("ho.changed"));
            }}
          />
        ) : null}

        {route.name === "proyecto" && effectiveCanManage && route.step === "tareas" && session && pmOrg ? (
          <ProjectPlanView key={board.projectId} session={session} pmOrg={pmOrg} board={board} inventory={inventory} onSaved={updateBoard} announce={announce} />
        ) : null}
        {route.name === "proyecto" && effectiveCanManage && route.step === "subtareas" && session && pmOrg ? (
          <ProjectWorkView
            key={board.projectId}
            session={session}
            pmOrg={pmOrg}
            board={board}
            inventory={inventory}
            onSaved={updateBoard}
            onInventory={(next) => {
              const normalized = normalizeInventory({ ...next, lang: next.lang || lang, contentOrg: next.contentOrg || contentOrg });
              setInventory(normalized);
              persistSessionInventory(normalized);
            }}
            onOpenThread={(issue) => navigate({ name: "conversacion", issue })}
            announce={announce}
          />
        ) : null}

        {route.name === "proyecto" && effectiveCanManage && route.step === "avance" ? (
          <AdvanceView
            section="tareas"
            board={board}
            inventory={inventory}
            onChange={updateBoard}
            session={session}
            pmOrg={pmOrg}
            announce={announce}
            onGoTareas={() => goToStep("tareas")}
          />
        ) : null}

        {route.name === "proyecto" && effectiveCanManage && route.step === "publicar" ? (
          <AdvanceView
            section="version"
            lang={lang}
            contentOrg={contentOrg}
            board={board}
            inventory={inventory}
            onChange={updateBoard}
            session={session}
            pmOrg={pmOrg}
            announce={announce}
            onGoTareas={() => goToStep("tareas")}
          />
        ) : null}

        {route.name === "solver-lab" ? (
          <SolverLabView
            username={session?.username ?? ""}
            lang={lang}
            languages={catalogLangs}
            announce={announce}
            session={session ?? undefined}
            pmOrg={pmOrg}
            contentOrg={contentOrg}
          />
        ) : null}
      </main>
      </ReadingLexicon.Provider>

      {session ? (
        <WorkspaceDialog
          open={workspaceOpen}
          onClose={() => setWorkspaceOpen(false)}
          lang={lang}
          contentOrg={contentOrg}
          languages={catalogLangs}
          pmOrg={pmOrg}
          orgs={orgs}
          knownOrgs={knownOrgs}
          session={session}
          onLangChange={onLangChange}
          onContentOrgChange={setContentOrg}
          onPmOrgChange={workspace ? () => undefined : setPmOrg}
          onSignOut={() => {
            signOut();
            setSession(null);
            setWorkspaceOpen(false);
          }}
          onOpenFromDcs={() => void openFromDcs()}
          workspaces={workspace ? tallerConfig.workspaces : undefined}
          workspaceId={workspace?.id}
          onWorkspaceChange={chooseWorkspace}
          onOpenProfile={() => {
            setWorkspaceOpen(false);
            navigate({ name: "perfil" });
          }}
        />
      ) : null}

      {session && showQaAdmin ? (
        <QaAdminDialog
          open={qaAdminOpen}
          onOpenChange={setQaAdminOpen}
          session={session}
          defaultOwner={contentOrg}
          defaultRepo={resolveResourceRepo("tpl", lang) ?? ""}
          defaultBook={book}
          defaultPmOrg={pmOrg}
        />
      ) : null}

      {session && BOTTOM_NAV_ROUTES.includes(route.name) ? (
        <BottomNav
          active={(itemsFor(navRole) as string[]).includes(route.name) ? (route.name as BottomNavId) : null}
          attentionCount={attentionTotal}
          role={navRole}
          onSelect={(id) => navigate({ name: id })}
        />
      ) : null}

      <GuideOverlay />
      {signInModal}
    </div>
  );
}
