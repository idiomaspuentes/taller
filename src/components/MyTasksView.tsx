import type { RuleAnswer } from "../domain/teamRules";
import { placedPreview } from "../commentPlaceText";
import { ruleText } from "../domain/teamRules";
import { answerTeamRule, refreshTeamRules, usePendingTeamRules, useTeamLabel } from "../useTeamRules";
import { subtaskName } from "../domain/noticeText";
import { releaseUnread } from "../domain/readCursor";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTimedBoard } from "./useTimedBoard";
import { ChevronRight } from "lucide-react";
import { waitBlocks, waitReason } from "../domain/waits";
import { audienceOf, type AudienceHold } from "../domain/audience";
import type { LevelBook } from "../domain/levels";
import { listMyClosedIssues, loadPmConfig } from "../dcs/issues";
import { boardSections, personalReleases, shownCount, taskGroups, GROUP_ORDER, handInAfterRead, handInOnArrival, nextPassage, othersStepLeft, type Board, type BoardCard } from "../domain/myTasksBoard";
import { browserPushDeps, openedAnywhere, openedHere, reportReminder, settleOpenedTask } from "../push";
import { continueAsked, doneContinue, takeReturnTo } from "../domain/returnTo";
import { continueTarget, latestOpened, type LastOpened } from "../domain/continueTask";
import { PM_REPO_NAME } from "../domain/types";
import { ConfirmDialog } from "./ConfirmDialog";
import { holdingCards, replayHeldTap, touchingCards, DoneHereLine, MyTasksBoard, type CardHandlers, type HeldTap } from "./MyTasksBoard";
import { StageWindow } from "./StageWindow";
import { cardPlace } from "./TaskCard";
import { cardWords, deliveredNotice } from "./cardWords";
import { cardOpensOutside } from "../domain/cardTool";
import { toolFinishesItsStep } from "../domain/solvers";
import { hadWorkKey, useHadWork } from "../hadWork";
import { useT } from "../i18n/messages";
import { useUiLanguage } from "../i18n/language";
import { localizeHold, localizeName } from "../domain/templateNames";
import { projectDisplayName } from "../domain/books";
import { localizeThread } from "../domain/threadNames";
import type { MentionRow } from "../dcs/mentions";
import type { DcsIssue } from "@ip-lms/dcs-client";
import type { GtSession } from "../dcs/auth";
import {
  claimIssue,
  isIssueUnassigned,
  issueIsInProgress,
  listMyConflictIssues,
  loadSolversCatalog,
  unclaimIssue,
} from "../dcs/issues";
import { readReturnedSha } from "../dcs/reviewComments";
import { retakeUnopened } from "../dcs/retakeDraft";
import { unopenedReview } from "../domain/cardSituation";
import { isAlreadyTaken } from "../domain/takeFree";
import { approveStepSeat, saveOnceSteps, setFreeStepDone, takeStepSeat } from "../dcs/listStepActions";
import { updateTaskProgress } from "../dcs/taskProgressUpdate";
import { ensurePortionPr, getPmIssue, retireReleasedWork, submitPortionPrApproval } from "../dcs/portionPr";
import {
  parsePortionPrMarker,
  stepCompletesDraftForReview,
  stepNeedsOpenPortionPr,
} from "../domain/portionPr";
import { taskHasOwnDraft } from "../domain/branchNames";
import { deliverSharedSubtask } from "../dcs/deliverShared";
import {
  canClaimIssue,
  canUnassignIssue,
  filterProjectIssues,
  issueProjectId,
  issueTaskId,
  loadMyTasksProjects,
  withIssuesRead,
  type MyTasksProjectBucket,
  type StepClaimOffer,
} from "../domain/myTasks";
import { boardFoldsKey } from "../domain/boardFolds";
import { keepTasks, keptTasks, keptTasksKey } from "../domain/myTasksCache";
import {
  canTakeBack,
  reviewedStepId,
  takeBack,
  readersOfMyDraft,
} from "../domain/stepClaim";
import {
  DEFAULT_SOLVERS_CATALOG,
  findSolverApp,
  type SolverApp,
  type SolversCatalog,
} from "../domain/solvers";
import {
  getStepRuntime,
  isStepDone,
  parseTaskProgressMarker,
} from "../domain/taskProgress";
import type { AssignmentsDoc, TaskStep } from "../domain/types";
import type { ReadCursorDoc } from "../domain/readCursor";
import { useDecisionReminders } from "../useDecisionReminders";
import { useDoor43Names } from "../useDoor43Names";
import { mentionedLogins, nameMentions } from "../domain/mentionNames";
import { isDecisionIssue, opensAsTeamDecision } from "../domain/decisionAccess";
import { isProposalList } from "../domain/proposalList";
import { canOpenConversation } from "../domain/conversation";
import {
  attentionRank,
  formatRelativeEs,
  previewLine,
  rowActivity,
  type RowActivity,
} from "../domain/attention";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { explainError } from "../dcs/userError";
import { LoadingState } from "./LoadingState";
import { TasksGuide } from "./screenGuides";
import { TaskIntro } from "./TaskIntro";
import { markGuideSeen, taskGuideKeys } from "../guide";
import { handInCard, introStepOf, markStarted, openTaskTool, type Opened } from "./openFromCard";

type Props = {
  session: GtSession;
  pmOrg: string;
  lang: string;
  contentOrg: string;
  notice: string;
  announce: (msg: string) => void;
  /** Local read cursor (this browser only); drives dots and "Necesitan tu atención". */
  cursor: ReadCursorDoc;
  /** Goes up when the background poll finds a subtarea of mine moved on Door43: the list is read again. */
  changes?: number;
  /** Reports the "Mías" rows so step-role subtareas also feed the badge poll. */
  onMineIssues?: (issues: DcsIssue[]) => void;
  /** Free subtareas of my teams worth a notice, and the ones held back (waiting / level). */
  onAudience?: (audience: { free: DcsIssue[]; held: number[]; releases: number[] }) => void;
  onRefreshActivity?: () => void;
  /** Pending decisions from the background poll; keeps "decidir" rows current without Actualizar. */
  decisionIssues?: DcsIssue[] | null;
  /** Opening a subtarea (mini-app launch) clears its "nueva" tag. */
  onMarkSeen?: (issue: number, acknowledgeRelease?: boolean) => void;
  /** The person acted on a subtarea's card: its "nueva" tag and its notices on the phone go (#84). */
  onTaskTouched?: (issue: number) => void;
  /** `effectiveCanManage`: gestor view may open any subtarea's thread. */
  canManage: boolean;
  onOpenThread: (issue: number) => void;
  /** Opens a list of proposals to the text (`proposalList.ts`). */
  onOpenProposals?: (issue: number) => void;
  /** Unread Door43 notifications of the project (mentions, replies), and how to mark one read. */
  mentions?: MentionRow[];
  onMentionRead?: (id: number) => void;
  /** ahora: the next thing to do · avisos: what needs attention · lista: every subtarea. */
  mode?: "avisos" | "lista";
  /** Say hello under the title: not while the first-steps card above says it already. */
  greet?: boolean;
};

type AttentionRow = {
  issue: DcsIssue;
  bucket?: MyTasksProjectBucket;
  activity: RowActivity;
  /** Closed with a verse conflict still to decide. */
  decide?: boolean;
};

/**
 * Where a subtarea belongs, for the lists that mix books and phases: the book, the phase, the task. A row that
 * only says "1:1–3 · Academia" does not say of which book, nor whether it is to translate it or to review it.
 */
function placeOf(issue: DcsIssue, bucket: MyTasksProjectBucket, language: "es" | "pt"): { book: string; phase: string; task: string } {
  const taskId = issueTaskId(issue);
  const task = taskId ? bucket.board.teams.find((row) => row.id === taskId) : undefined;
  const phase = task ? bucket.board.phases.find((row) => row.id === task.phaseId) : undefined;
  return {
    book: projectDisplayName(bucket.projectId, language),
    phase: phase ? localizeName(phase.name, language) : "",
    task: task ? localizeName(task.name, language) : "",
  };
}

function shortTitle(issue: DcsIssue): string {
  // Prefer range fragment after book code: "NEH 13:30–31 · TPL" → "13:30–31 · TPL"
  const stripped = issue.title.replace(/^[A-Z0-9]{3}\s+/i, "").trim();
  return stripped || issue.title;
}


export function MyTasksView({
  session,
  pmOrg,
  lang,
  contentOrg,
  notice,
  announce,
  cursor,
  changes = 0,
  onMineIssues,
  onAudience,
  onRefreshActivity,
  decisionIssues,
  onMarkSeen,
  onTaskTouched,
  canManage,
  onOpenThread,
  onOpenProposals,
  mentions = [],
  onMentionRead,
  mode = "lista",
  greet = true,
}: Props) {
  // Declared first: helpers below (waiting reasons, messages) use them while the component renders.
  const t = useT();
  const language = useUiLanguage();
  const [projects, setProjects] = useState<MyTasksProjectBucket[]>([]);
  useDecisionReminders(session, pmOrg, projects);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  /** When the list was last read without an error: said at its foot, beside the way to read it again. */
  const [readAt, setReadAt] = useState<Date | null>(null);
  // A background refresh can resolve a reading failure, but cannot undo a failed card action.
  const [readError, setReadError] = useState("");
  const [error, setError] = useState("");
  const hasError = Boolean(error || readError);
  const [acting, setActing] = useState<number | null>(null);
  /** Free work somebody took a moment before the person pressed: the card says who, until the list is read again. */
  const [takenBy, setTakenBy] = useState<ReadonlyMap<number, string>>(() => new Map());
  /** Work the person just took with «Asignármela»: the board goes to its card in «Mías». */
  const [reveal, setReveal] = useState<{ issue: number; at: number } | null>(null);
  /** The reading that ends «Ya la tomó…»: one at a time, and none once the screen is left. */
  const takenTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(takenTimer.current), []);
  /** A delivery set off the preparation of a unit for validation, which takes minutes: said while it lasts. */
  const [staging, setStaging] = useState(false);
  const [conflictIssues, setConflictIssues] = useState<DcsIssue[]>([]);
  const [closedIssues, setClosedIssues] = useState<DcsIssue[]>([]);
  const [confirm, setConfirm] = useState<{ title: string; text: string; yes: string; run: () => void } | null>(null);
  /** The window «De qué trata esta tarea», open over a card whose button was touched: the card and its step. */
  const [intro, setIntro] = useState<{ card: BoardCard; step: TaskStep } | null>(null);
  /**
   * Back from a tool with the text just handed to the group: where it went, and the next passage, in a window. A
   * draft just finished has none: its card changes, or leaves with a line where it was (`doneHere`). `card` is the subtarea as the list read it on arrival (freshly: nothing is done from a kept list).
   * `already`: somebody else handed it in first (another tab, whoever coordinates); the card may be gone then.
   */
  const [after, setAfter] = useState<{ kind: "delivered"; card: BoardCard; title: string } | { kind: "already"; card?: BoardCard } | null>(null);
  /**
   * Subtareas read again one at a time since the whole list was, each with when it was asked for: the card of what the
   * person just finished or handed on changes at once, not when the whole list is read again (Abel, 4 December 2026:
   * the finished task stayed on screen for seconds). Dropped as a whole reading asked for later lands.
   */
  const [readSince, setReadSince] = useState<{ issue: DcsIssue; at: number }[]>([]);
  /** The card the person just finished or handed on, now gone from the list: a quiet line says so where it was. */
  const [doneHere, setDoneHere] = useState<{ card: BoardCard; text: string } | null>(null);
  /** The card followed until the subtarea read again says how it stands (`settle`, the return from a tool). */
  const watching = useRef<{ issue: number; at: number; card?: BoardCard; text?: string; finished?: boolean; fresh?: DcsIssue; read?: boolean } | null>(null);
  /** The subtarea read alone on coming back from a tool: its card waits («…») until then. Apart from `acting`, which another action may hold. */
  const [arriving, setArriving] = useState<number | null>(null);
  /** The subtarea the person came back from: its card stays in sight in «Mis tareas» (`MyTasksBoard`'s `keep`). */
  const [cameBack, setCameBack] = useState<number | null>(null);
  // The organization's levels: my level depends on the team of each task.
  const [myLevel, setMyLevel] = useState<LevelBook | undefined>(undefined);
  // The order the projects are worked in and those set aside, as whoever manages left them.
  const [priority, setPriority] = useState<{ projectOrder: string[]; paused: string[] } | undefined>(undefined);
  const [solversCatalog, setSolversCatalog] =
    useState<SolversCatalog>(DEFAULT_SOLVERS_CATALOG);

  // What waits for a coordinator besides subtareas: the rules people added to the teams they coordinate.
  const newRules = usePendingTeamRules();
  const teamLabel = useTeamLabel();
  const [fixing, setFixing] = useState<{ id: string; text: string } | null>(null);
  const [ruleBusy, setRuleBusy] = useState(false);
  const answerRule = async (team: string, id: string, answer: RuleAnswer) => {
    setRuleBusy(true);
    try {
      await answerTeamRule(team, id, answer);
      setFixing(null);
    } catch (err) {
      setError(explainError(err));
    } finally {
      setRuleBusy(false);
    }
  };

  // Two readings can be on their way at once (the person's teams changed while the list was being read): the one
  // asked for last is the one shown, whichever answers first.
  const reading = useRef(0);
  /** The list on screen is the one kept in this device, still being read again: nothing is done from it. */
  const [stale, setStale] = useState(false);
  /** Something was touched while the kept list was on screen: done once the list read now is there. */
  const [heldTap, setHeldTap] = useState<HeldTap | null>(null);
  const shownOnce = useRef(false);
  /** The last list read and when it was asked for: the next reading asks only for what changed since. */
  const lastRead = useRef<{ at: string; projects: MyTasksProjectBucket[] } | null>(null);
  /** `whole`: everything read again («Actualizar» by hand), not only what changed. */
  const reload = useCallback(async (opts: { whole?: boolean } = {}) => {
    const mine = ++reading.current;
    refreshTeamRules();
    if (!pmOrg) {
      setProjects([]);
      setSolversCatalog(DEFAULT_SOLVERS_CATALOG);
      setLoaded(true);
      return;
    }
    const keptKey = keptTasksKey({ host: session.host, username: session.username, pmOrg, lang, contentOrg, mode });
    // Opening the screen: the list as it was last read, while it is read again (seconds, with a big book). The reading
    // does not wait for it: each book is kept in the device on its own and brought up to date from there.
    let readNow = false;
    if (!shownOnce.current) {
      void keptTasks(keptKey).then((kept) => {
        if (!kept || readNow || mine !== reading.current) return;
        setProjects(kept.projects);
        setConflictIssues(kept.conflicted);
        setClosedIssues(kept.closed);
        setSolversCatalog(kept.catalog);
        setReadAt(new Date(kept.at));
        setStale(true);
        setLoaded(true);
      });
    }
    shownOnce.current = true;
    // The open subtareas of each project, to bring up to date with what changed since they were read.
    const before = opts.whole ? null : lastRead.current;
    const known = before
      ? Object.fromEntries(before.projects.flatMap((bucket) => (bucket.openIssues ? [[bucket.projectId.toUpperCase(), { at: before.at, issues: bucket.openIssues }]] : [])))
      : undefined;
    const startedAt = new Date();
    setBusy(true);
    setReadError("");
    try {
      const [nextProjects, catalog, conflicted, closed] = await Promise.all([
        loadMyTasksProjects({ session, pmOrg, lang, contentOrg, known }),
        loadSolversCatalog(session, pmOrg),
        listMyConflictIssues(session, pmOrg).catch(() => [] as DcsIssue[]),
        mode === "lista" ? listMyClosedIssues(session, pmOrg).catch(() => [] as DcsIssue[]) : Promise.resolve([] as DcsIssue[]),
      ]);
      readNow = true;
      if (mine !== reading.current) return;
      setProjects(nextProjects);
      // Read now, the cards say who holds each: «Ya la tomó…» has said what it had to.
      setTakenBy((was) => (was.size ? new Map() : was));
      setConflictIssues(conflicted);
      setClosedIssues(closed);
      setSolversCatalog(catalog);
      // When it was asked for, not when it arrived: what changed while it was on its way is asked for next time.
      const at = startedAt.toISOString();
      setReadAt(startedAt);
      setStale(false);
      // What was read one at a time before this reading was asked for is in it now.
      setReadSince((was) => (was.length ? was.filter((row) => row.at > startedAt.getTime()) : was));
      if (watching.current && watching.current.at <= startedAt.getTime()) watching.current = { ...watching.current, read: true };
      lastRead.current = { at, projects: nextProjects };
      void keepTasks(keptKey, { at, projects: nextProjects, catalog, conflicted, closed });
    } catch (err) {
      if (mine === reading.current) setReadError(explainError(err));
    } finally {
      if (mine === reading.current) {
        setBusy(false);
        setLoaded(true);
      }
    }
  }, [session, pmOrg, lang, contentOrg, mode]);
  // Another person, organization or space: what is kept for it is shown once more on opening.
  useEffect(() => {
    shownOnce.current = false;
    lastRead.current = null;
    // Issue numbers repeat from one space to another: a tap held in the last one is not done in this one.
    setHeldTap(null);
  }, [session.username, session.host, pmOrg, lang, contentOrg, mode]);

  // Coming back to the app (from a tool, another app, the phone's home screen): show what changed.
  useEffect(() => {
    let last = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 20_000) return;
      last = Date.now();
      void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reload]);

  useEffect(() => {
    setLoaded(false);
    setError("");
    void reload();
  }, [reload]);

  // Something of mine moved on Door43 while this list was open (a reviewer approved, the author handed in again):
  // it is read again, so a card does not go on saying «te avisaremos cuando te toque» when it already is.
  const changesSeen = useRef(changes);
  useEffect(() => {
    if (changes === changesSeen.current) return;
    changesSeen.current = changes;
    void reload();
  }, [changes, reload]);

  useEffect(() => {
    if (decisionIssues) setConflictIssues(decisionIssues);
  }, [decisionIssues]);




  const mineRows = useMemo(() => {
    const seen = new Set<number>();
    const rows: Array<{ issue: DcsIssue; bucket: MyTasksProjectBucket }> = [];
    for (const bucket of projects) {
      for (const issue of filterProjectIssues(bucket.issues, "mine", session.username, bucket.board)) {
        if (seen.has(issue.number)) continue;
        seen.add(issue.number);
        rows.push({ issue, bucket });
      }
    }
    return rows;
  }, [projects, session.username]);

  useEffect(() => {
    if (!loaded) return;
    const open = mineRows.map((row) => row.issue);
    const seen = new Set(open.map((issue) => issue.number));
    onMineIssues?.([...open, ...conflictIssues.filter((issue) => !seen.has(issue.number))]);
  }, [loaded, mineRows, conflictIssues, onMineIssues]);

  const boardInput = useMemo(() => ({
    session, pmOrg, projects: withIssuesRead(projects, readSince.map((row) => row.issue)),
    decisionIssues: conflictIssues, closedIssues, cursor, myLevel, priority,
  }), [session, pmOrg, projects, readSince, conflictIssues, closedIssues, cursor, myLevel, priority]);
  const taskBoard = useTimedBoard(boardInput);
  const releases = useMemo(
    () => loaded && !stale && myLevel ? personalReleases(taskBoard, { session, pmOrg, myLevel }) : [],
    [loaded, stale, taskBoard, session, pmOrg, myLevel],
  );
  const unreadReleases = releases.filter((card) => releaseUnread(cursor, card.issue.number));

  // Only the worker's own rows (assigned or step role) can need attention.
  const attentionRows = useMemo<AttentionRow[]>(() => {
    // What «Menciones y respuestas» already says is not listed twice: the same message came here by its subtarea
    // and there by what was said. A subtarea just assigned is still told here.
    const mentioned = new Set(mentions.map((row) => row.issue));
    const rows: AttentionRow[] = mineRows
      .map(({ issue, bucket }) => ({ issue, bucket, activity: rowActivity(cursor, issue.number) }))
      .filter((row) => row.activity.needsAttention && (row.activity.isNew || !mentioned.has(row.issue.number)))
      .filter((row) => row.activity.unread || !releases.some((card) => card.issue.number === row.issue.number));
    const listed = new Set(mineRows.map((row) => row.issue.number));
    const decide: AttentionRow[] = conflictIssues
      .filter((issue) => !listed.has(issue.number))
      .map((issue) => ({
        issue,
        bucket: projects.find((p) => p.projectId === issueProjectId(issue)),
        activity: rowActivity(cursor, issue.number, { decision: true }),
        decide: true,
      }));
    return [
      ...decide.sort((a, b) => attentionRank(a.activity, b.activity)),
      ...rows.sort((a, b) => attentionRank(a.activity, b.activity)),
    ];
  }, [mineRows, conflictIssues, projects, cursor, mentions, releases]);

  // Free subtareas of my teams that are ready to take, and everything held back.
  const freeRows = useMemo(() => {
    const rows: Array<{ issue: DcsIssue; bucket: MyTasksProjectBucket }> = [];
    for (const bucket of projects) {
      if (!bucket.browseProject) continue;
      for (const issue of bucket.issues) {
        if (audienceOf({ issue, project: bucket, session, pmOrg, myLevel }).relation === "free") rows.push({ issue, bucket });
      }
    }
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects, session, pmOrg, myLevel]);
  const freeReady = useMemo(
    () =>
      freeRows.filter(({ issue, bucket }) => {
        if (!audienceOf({ issue, project: bucket, session, pmOrg, myLevel }).notify) return false;
        // A personal release is not free work for the team. In particular a full step cannot be taken.
        const task = bucket.board.teams.find((one) => one.id === issueTaskId(issue));
        if (!task?.waitsFor?.some((rule) => rule.perPerson)) return true;
        return Boolean(bucket.openIssues && !waitBlocks(issue, bucket.board, bucket.openIssues, bucket.sourceIssues).length);
      }),
    [freeRows, session, pmOrg, myLevel],
  );
  /** Every subtarea known, by its number: a mention names only the number of its thread. */
  const placeByNumber = useMemo(() => {
    const map = new Map<number, { issue: DcsIssue; bucket: MyTasksProjectBucket }>();
    for (const bucket of projects) for (const issue of [...(bucket.openIssues ?? []), ...bucket.issues]) map.set(issue.number, { issue, bucket });
    return map;
  }, [projects]);
  const freeNew = useMemo(
    () => freeReady.filter(({ issue }) => rowActivity(cursor, issue.number).isNew),
    [freeReady, cursor],
  );
  /** The free subtareas under the book and the phase they belong to, in the order they came. */
  const freeGroups = useMemo(() => {
    const groups: { key: string; name: string; rows: { issue: DcsIssue; bucket: MyTasksProjectBucket; task: string }[] }[] = [];
    for (const { issue, bucket } of freeNew) {
      const place = placeOf(issue, bucket, language);
      const name = [place.book, place.phase].filter(Boolean).join(" · ");
      let group = groups.find((row) => row.key === name);
      if (!group) groups.push((group = { key: name, name, rows: [] }));
      group.rows.push({ issue, bucket, task: place.task });
    }
    return groups;
  }, [freeNew, language]);
  /** A mention names its subtarea as every notice does; from the list in hand, else from what Door43 said of it. */
  const mentionName = (row: MentionRow): string => {
    const found = placeByNumber.get(row.issue)?.issue ?? row.about;
    return found ? subtaskName(found, language) : localizeName(row.title, language);
  };
  const heldNumbers = useMemo(() => {
    const held: number[] = [];
    for (const bucket of projects) {
      for (const issue of bucket.issues) {
        const audience = audienceOf({ issue, project: bucket, session, pmOrg, myLevel });
        if (audience.relation !== "other" && audience.hold) held.push(issue.number);
      }
    }
    return held;
  }, [projects, session, pmOrg, myLevel]);
  useEffect(() => {
    if (!loaded) return;
    onAudience?.({ free: freeReady.map((row) => row.issue), held: heldNumbers, releases: releases.map((card) => card.issue.number) });
  }, [loaded, freeReady, heldNumbers, releases, onAudience]);

  useEffect(() => {
    if (!pmOrg) return;
    let cancelled = false;
    void loadPmConfig(session, pmOrg).then((config) => {
      if (cancelled) return;
      setMyLevel(config);
      setPriority({ projectOrder: config.projectOrder, paused: config.paused });
    });
    return () => {
      cancelled = true;
    };
  }, [session, pmOrg]);

  const now = new Date();

  async function resolve(
    issue: DcsIssue,
    board: MyTasksProjectBucket["board"],
    opts?: { step?: TaskStep; app?: SolverApp; newTab?: boolean; deciding?: boolean },
  ) {
    // A list of proposals opens on its list, whichever step of it is opened: the tool of its task opened on one verse.
    if (onOpenProposals && isProposalList(board.settings, issue)) {
      onMarkSeen?.(issue.number);
      onOpenProposals(issue.number);
      return;
    }
    let opened: Opened;
    try {
      opened = openTaskTool({ session, pmOrg, lang, contentOrg, catalog: solversCatalog }, issue, board, { ...opts, from: "mis-tareas" }, t, language);
    } catch (err) {
      setError(explainError(err));
      return;
    }
    if (opened.kind !== "tool") return;
    onMarkSeen?.(issue.number, true);
    setActing(issue.number);
    setError("");
    try {
      announce(opened.said);
      if (!opts?.deciding && await markStarted({ session, pmOrg }, issue)) await reload();
    } catch (err) {
      setError(explainError(err));
    } finally {
      setActing(null);
    }
  }

  async function tryEnsurePortionPr(
    issue: DcsIssue,
    board: MyTasksProjectBucket["board"],
  ) {
    // Only the translation task of a resource has a personal draft to review; the others work on the group's.
    if (!taskHasOwnDraft(board?.teams, issueTaskId(issue))) return;
    try {
      const result = await ensurePortionPr({
        session,
        pmOrg,
        lang,
        contentOrg,
        board,
        issue,
      });
      if (result.created) {
        announce(t("mt.reviewOpened").replace("{n}", subtaskName(issue, language)));
      }
    } catch (err) {
      announce(
        t("mt.reviewFailed").replace("{err}", explainError(err)),
      );
    }
  }

  /** Takes a seat in a step. Returns the subtarea as it is with the seat taken, or `null` when it could not be. */
  async function takeStepClaim(offer: StepClaimOffer, opts: { thenOpens?: boolean; onceSteps?: string[] } = {}): Promise<DcsIssue | null> {
    const { issue, task, step } = offer;
    const steps = task.steps ?? [];
    setActing(issue.number);
    setError("");
    try {
      // On the subtarea read again: the list's copy may be older than a mark or a count saved meanwhile (#158).
      const saved = await takeStepSeat({ session, pmOrg, issueNumber: issue.number, steps, step, onceSteps: opts.onceSteps });
      if (!saved) {
        // The list is behind (somebody took the seat meanwhile): read again, then said, as the reading clears it.
        await reload();
        setError(t("mt.cannotTakeStep"));
        return null;
      }
      const updated = saved.issue;
      const board =
        projects.find((p) => p.projectId === offer.projectId)?.board ??
        projects.find((p) => p.issues.some((i) => i.number === issue.number))
          ?.board;
      if (board && stepNeedsOpenPortionPr(step)) {
        await tryEnsurePortionPr(updated, board);
      }
      announce(t("mt.tookStep").replace("{step}", localizeName(step.name, language)).replace("{n}", subtaskName(issue, language)));
      // Its tool is opened next: the list is not read again only to be left.
      if (!opts.thenOpens) await reload();
      return updated;
    } catch (err) {
      setError(explainError(err));
      return null;
    } finally {
      setActing(null);
    }
  }

  async function approveStepClaim(offer: StepClaimOffer, onceSteps: string[] = []) {
    const { issue, step } = offer;
    setActing(issue.number);
    setError("");
    try {
      // On the subtarea read again: the list's copy may be older than a mark or a count saved meanwhile (#158).
      const saved = await approveStepSeat({
        session,
        pmOrg,
        issueNumber: issue.number,
        step,
        onceSteps,
        beforeWrite: async (fresh) => {
          const linked = parsePortionPrMarker(fresh.body);
          if (linked && stepNeedsOpenPortionPr(step)) {
            await submitPortionPrApproval(session, linked, {
              stepName: step.name,
              issueNumber: issue.number,
            });
          }
        },
      });
      if (!saved) {
        await reload();
        setError(t("mt.cannotApproveStep"));
        return;
      }
      const completed = saved.progress.doneStepIds.includes(step.id);
      // The last step of a subtarea that works on the shared draft, closed from the list by whoever gave the
      // approval that was missing: that is its delivery, as when a tool closes it (see `deliverSharedSubtask`). The
      // card went on to «Falta que @quien la entregue», and nobody told them.
      const board = projects.find((bucket) => bucket.board.projectId === offer.projectId)?.board;
      const delivered = completed && board ? await deliverSharedSubtask({ session, pmOrg, lang, contentOrg, board, issueNumber: issue.number, onStaging: () => setStaging(true) }).catch(() => false) : false;
      announce(
        (delivered ? t("mt.stepDelivered") : completed ? t("mt.stepCompleted") : t("mt.stepApproved")).replace("{step}", localizeName(step.name, language)).replace("{n}", subtaskName(issue, language)),
      );
      await settle(issue.number);
    } catch (err) {
      setError(explainError(err));
    } finally {
      setActing(null);
      setStaging(false);
    }
  }

  /** A free step (nobody has to take or approve it): the person doing it says it is done, or takes that back. */
  async function toggleFreeStep(issue: DcsIssue, board: AssignmentsDoc, step: TaskStep, onceSteps: string[] = []) {
    const steps = board.teams.find((task) => task.id === issueTaskId(issue))?.steps ?? [];
    // What the card showed is what the person means to change: done if it was not, not done if it was.
    const wasDone = parseTaskProgressMarker(issue.body).doneStepIds.includes(step.id);
    setActing(issue.number);
    setError("");
    try {
      const saved = (await setFreeStepDone({ session, pmOrg, issueNumber: issue.number, step, done: !wasDone, onceSteps }))!;
      // Already so (said from another device): nothing was changed here, and nothing is asked again.
      if (saved.changed) {
        if (!wasDone && stepCompletesDraftForReview(steps, step.id)) await tryEnsurePortionPr(saved.issue, board);
        announce(t(wasDone ? "mt.stepUnmarked" : "mt.stepMarked").replace("{n}", subtaskName(issue, language)));
      }
      await settle(issue.number);
    } catch (err) {
      setError(explainError(err));
    } finally {
      setActing(null);
    }
  }

  /**
   * «Corregir mi borrador»: the author takes the draft back while its review is open (see `takeBack`) and is taken to
   * where it is written. From the list too: a draft nobody reviews yet has no button of the author's to reach it by.
   */
  async function correctDraft(issue: DcsIssue, board: AssignmentsDoc, review: TaskStep) {
    const steps = board.teams.find((task) => task.id === issueTaskId(issue))?.steps ?? [];
    const draft = steps.find((step) => step.id === reviewedStepId(steps, review));
    setActing(issue.number);
    setError("");
    try {
      // Read again first, as the review screen does: the list's copy may be older than an approval saved meanwhile,
      // which writing it back would undo, or which finished the review (#70).
      const fresh = await getPmIssue(session, pmOrg, issue.number);
      const authorOf = (subtarea: DcsIssue) => subtarea.assignee?.login || subtarea.assignees?.[0]?.login || undefined;
      /** The draft can no longer be taken back, as the subtarea read last says it. */
      const refused = async (latest: DcsIssue) => {
        const current = parseTaskProgressMarker(latest.body);
        const author = authorOf(latest);
        // Sent back meanwhile (changes were asked): the draft is the author's again, and is opened as it is.
        // Given to somebody else meanwhile: the list, read again, says so; «su revisión terminó» would not be true.
        if (author?.toLowerCase() !== session.username.toLowerCase()) return void (await reload());
        if (draft && !isStepDone(current, review.id) && !isStepDone(current, draft.id)) return void (await resolve(latest, board, { step: draft }));
        await reload();
        throw new Error(t("rv.cannotCorrect"));
      };
      if (!canTakeBack(session.username, steps, parseTaskProgressMarker(fresh.body), review, authorOf(fresh))) return void (await refused(fresh));
      // The version the draft goes back at: the head of the review the task links to.
      const linked = parsePortionPrMarker(fresh.body);
      const sha = linked ? await readReturnedSha(session, linked) : null;
      // Saved on the subtarea read once more (see `updateTaskProgress`), and only if it can still be taken back.
      let latest = fresh;
      const saved = await updateTaskProgress({
        session,
        pmOrg,
        issueNumber: issue.number,
        change: (now, read) => {
          const owner = authorOf(read);
          return canTakeBack(session.username, steps, now, review, owner) ? takeBack(now, steps, review, session.username, owner, sha ?? undefined) : null;
        },
        refused: (read) => (latest = read),
      });
      if (!saved) return void (await refused(latest));
      const updated = saved.issue;
      if (draft) await resolve(updated, board, { step: draft });
      else await reload();
    } catch (err) {
      setError(explainError(err));
    } finally {
      setActing(null);
    }
  }

  /** The cards «Mis tareas» shows (not what waits, nor «Más»). */
  function shownCards(board: Board): BoardCard[] {
    return Object.values(taskGroups(board)).flat();
  }

  /** A card (or the line said where it was) stands out for a moment; `go`: the screen goes to it. */
  function shine(issueNumber: number, go: boolean) {
    const element = document.querySelector<HTMLElement>(`.task-card[data-issue="${issueNumber}"], .task-board__done[data-issue="${issueNumber}"]`);
    if (!element) return;
    if (go) element.scrollIntoView({ block: "center" });
    element.dataset.back = "true";
    window.setTimeout(() => delete element.dataset.back, 2400);
  }

  /** The card of a subtarea the person finished or handed on is followed until the subtarea is read again. */
  function watch(issueNumber: number, opts: { text?: string; finished?: boolean; quiet?: boolean } = {}) {
    const card = opts.quiet ? undefined : shownCards(boardNow.current).find((c) => c.issue.number === issueNumber);
    watching.current = { issue: issueNumber, at: Date.now(), ...(card ? { card } : {}), ...(opts.text ? { text: opts.text } : {}), ...(opts.finished ? { finished: true } : {}) };
    // A line said of another card is not said any more: what was done last is this.
    setDoneHere(null);
  }

  /** One subtarea read again, alone: its card changes now. When it cannot be read, the whole reading brings it. */
  async function readOne(issueNumber: number) {
    const at = Date.now();
    try {
      const fresh = await getPmIssue(session, pmOrg, issueNumber);
      if (watching.current?.issue === issueNumber) watching.current = { ...watching.current, read: true, fresh };
      setReadSince((was) => [...was.filter((row) => row.issue.number !== issueNumber), { issue: fresh, at }]);
    } catch {
      // The whole reading that follows brings it: any reading started from now on counts as its reading.
      if (watching.current?.issue === issueNumber) watching.current = { ...watching.current, at: Date.now() };
    }
  }

  /**
   * After the person finished something from a card: its subtarea is read alone first, so the card changes (or
   * leaves, with a line where it was) at once; then the whole list, which may take seconds.
   */
  async function settle(issueNumber: number, opts: { text?: string; quiet?: boolean } = {}) {
    watch(issueNumber, opts);
    await readOne(issueNumber);
    void reload();
  }

  /**
   * «Corregir mi borrador» on a draft that waits for a review nobody has opened yet (Abel, 4 December 2026: finished
   * by mistake). Decided on the subtarea read again: if a reviewer opened it a moment ago nothing is written, and the
   * list says so. Otherwise it is hers again and her draft opens.
   */
  async function retakeFromCard(card: BoardCard, review: TaskStep) {
    const board = card.bucket?.board;
    if (!board) return;
    const steps = card.task?.steps ?? [];
    const draft = steps.find((step) => step.id === reviewedStepId(steps, review));
    setActing(card.issue.number);
    setError("");
    try {
      const done = await retakeUnopened({ session, pmOrg, issueNumber: card.issue.number, steps, step: review });
      if (!done.taken) {
        setError(t("mw.openedMeanwhile"));
        return void (await reload());
      }
      // The card changes at once (to «Seguir»), whether or not the draft's tool opens. Without a tool, the card stays
      // busy until it is read: pressed again before, it would try to take the draft back twice. The tool opens meanwhile.
      const reading = settle(card.issue.number, { quiet: true });
      try {
        if (draft && done.issue) await resolve(done.issue, board, { step: draft });
      } finally {
        // `resolve` lets go of `acting` on its own: held again until the reading lands, even if it failed.
        setActing(card.issue.number);
        await reading;
      }
    } catch (err) {
      setError(explainError(err));
    } finally {
      setActing(null);
    }
  }

  async function claimStepOnIssue(
    issue: DcsIssue,
    board: AssignmentsDoc,
    step: TaskStep,
    onceSteps: string[] = [],
  ) {
    const taskId = issueTaskId(issue);
    const task = taskId ? board.teams.find((t) => t.id === taskId) : undefined;
    if (!task) return;
    // Joining a step is to do it: its tool opens, as taking a subtarea opens the tool of its first step. It used to
    // take two presses, «Sumarme a…» and then, on the card moved to another group, «Revisar».
    const opens = Boolean(step.solverAppId && findSolverApp(solversCatalog, step.solverAppId));
    const updated = await takeStepClaim(
      {
        projectId: board.projectId,
        projectTitle: board.title || board.projectId,
        issue,
        task,
        step,
        progress: parseTaskProgressMarker(issue.body),
        seated: getStepRuntime(parseTaskProgressMarker(issue.body), step.id).assignees.length,
        minSeats: 2,
        maxSeats: 2,
        action: "claim",
      },
      { thenOpens: opens, onceSteps },
    );
    if (!updated) return;
    if (opens) await resolve(updated, board, { step });
    else onMarkSeen?.(issue.number, true);
  }

  async function approveStepOnIssue(
    issue: DcsIssue,
    board: AssignmentsDoc,
    step: TaskStep,
    onceSteps: string[] = [],
  ) {
    const taskId = issueTaskId(issue);
    const task = taskId ? board.teams.find((t) => t.id === taskId) : undefined;
    if (!task) return;
    await approveStepClaim({
      projectId: board.projectId,
      projectTitle: board.title || board.projectId,
      issue,
      task,
      step,
      progress: parseTaskProgressMarker(issue.body),
      seated: getStepRuntime(parseTaskProgressMarker(issue.body), step.id)
        .assignees.length,
      minSeats: 2,
      maxSeats: 2,
      action: "approve",
    }, onceSteps);
  }

  /** Hands a subtarea in; whether it was. `line`: said where its card was (not when a window says it). */
  async function close(issue: DcsIssue, board: MyTasksProjectBucket["board"], line = true): Promise<boolean> {
    setActing(issue.number);
    setError("");
    try {
      // Books overlap by phase: whoever coordinates is told when this delivery calls for the next book, unless a
      // later book is open already. It never holds up the delivery.
      const startOf = (doc: AssignmentsDoc) => Date.parse(doc.workflowAppliedAt ?? "");
      const nextBook = !projects.some((bucket) => startOf(bucket.board) > startOf(board));
      // Where the work went, so the person does not think the card was lost: «Entregado. Pasa a «Lectura grupal» del
      // capítulo 3.». A conflict to decide is said instead: it is what the person has to do next.
      const handed = await handInCard({ session, pmOrg, lang, contentOrg }, issue, board, { nextBook, onStaging: () => setStaging(true) }, t, language);
      if (handed.warning) setError(handed.warning);
      announce(handed.said);
      await settle(issue.number, line ? { text: handed.said } : { quiet: true });
      return true;
    } catch (err) {
      setError(explainError(err));
      return false;
    } finally {
      setActing(null);
      setStaging(false);
    }
  }

  async function liberar(issue: DcsIssue, browseProject: boolean) {
    if (!canUnassignIssue(session, issue, browseProject)) {
      setError(t("mt.cannotRelease"));
      return;
    }
    setActing(issue.number);
    setError("");
    try {
      const had = issue.assignee?.login || issue.assignees?.[0]?.login || "";
      const board = projects.find((p) => p.issues.some((i) => i.number === issue.number))?.board;
      await unclaimIssue(session, pmOrg, issue.number);
      // Tidying up: the work branch of whoever had it. It never holds the release back.
      if (had && board) await retireReleasedWork({ session, pmOrg, lang, contentOrg, board, issue, username: had }).catch(() => false);
      announce(t("mt.released").replace("{n}", subtaskName(issue, language)));
      // Given back after saying yes to it: its card leaves at once, and nothing more is said where it was.
      await settle(issue.number, { quiet: true });
    } catch (err) {
      setError(explainError(err));
    } finally {
      setActing(null);
    }
  }

  /** What holds this subtarea back (waits for other work, or asks for a higher level). */
  function holdFor(issue: DcsIssue, bucket: MyTasksProjectBucket): AudienceHold | undefined {
    const audience = audienceOf({ issue, project: bucket, session, pmOrg, myLevel });
    if (audience.hold) return audience.hold;
    if (bucket.openIssues) {
      const blocks = waitBlocks(issue, bucket.board, bucket.openIssues, bucket.sourceIssues, session.username);
      if (blocks.length) return { kind: "espera", text: waitReason(blocks, bucket.board) };
    }
    return undefined;
  }
  const waitingText = (issue: DcsIssue, bucket: MyTasksProjectBucket): string => localizeHold(holdFor(issue, bucket)?.text ?? "", language);

  /** «Empezar»: take the subtarea if it is free, then open its editor. */
  async function begin(issue: DcsIssue, board: MyTasksProjectBucket["board"], step?: TaskStep) {
    const holder = projects.find((p) => p.board === board);
    if (holder && waitingText(issue, holder)) {
      setError(nameMentions(waitingText(issue, holder), nameOf));
      return;
    }
    if (isIssueUnassigned(issue)) {
      if (!canClaimIssue(session, pmOrg, issue, board, myLevel)) {
        setError(t("mt.cannotTake"));
        return;
      }
      setActing(issue.number);
      setError("");
      try {
        await claimIssue(session, pmOrg, issue.number);
        announce(t("mt.tookIssue").replace("{n}", subtaskName(issue, language)));
      } catch (err) {
        if (isAlreadyTaken(err)) tookMeanwhile(issue, err.holder);
        else setError(explainError(err));
        setActing(null);
        return;
      }
    }
    await resolve(issue, board, { step });
  }

  /** How long «Ya la tomó…» stays on the card before the list is read again and the card leaves it. */
  const TAKEN_SAID_MS = 4000;
  /** How long the board waits for work just taken to be in «Mías» before it stops going to it. */
  const REVEAL_WAIT_MS = 10_000;
  /**
   * Somebody took the free work a moment before: said on its card (`role="status"`, read out too), which leaves once
   * the list is read again. Avoid a second announcement for the same action.
   */
  function tookMeanwhile(issue: DcsIssue, holder: string) {
    // The person may have scrolled away, filtered the card out or covered its buttons while waiting.
    const actions = document.querySelector(`.task-card[data-issue="${issue.number}"] .task-card__actions`);
    const rect = actions?.getBoundingClientRect();
    if (!rect || !actions?.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))) {
      setError(t("tb.alreadyTaken").replace("{who}", nameOf(holder)));
    }
    setTakenBy((was) => new Map(was).set(issue.number, holder));
    window.clearTimeout(takenTimer.current);
    takenTimer.current = window.setTimeout(() => void reload(), TAKEN_SAID_MS);
  }

  /** «Asignármela»: takes the free work without opening it; the board then goes to its card in «Mías». */
  async function takeFree(issue: DcsIssue, board: AssignmentsDoc) {
    if (!canClaimIssue(session, pmOrg, issue, board, myLevel)) {
      setError(t("mt.cannotTake"));
      return;
    }
    setActing(issue.number);
    setError("");
    try {
      await claimIssue(session, pmOrg, issue.number);
      // Seen, now that it is the person's: in «Mías» it is not «Nueva».
      onTaskTouched?.(issue.number);
      announce(t("tb.tookFree").replace("{n}", subtaskName(issue, language)));
      await reload();
      const at = Date.now();
      setReveal({ issue: issue.number, at });
      // Gone to the next reading or not at all: a reading minutes later does not take the screen to it unasked.
      window.setTimeout(() => setReveal((was) => (was?.at === at ? null : was)), REVEAL_WAIT_MS);
    } catch (err) {
      if (isAlreadyTaken(err)) tookMeanwhile(issue, err.holder);
      else setError(explainError(err));
    } finally {
      setActing(null);
    }
  }

  // «Ahora»: the one thing to do next. Decisions first, then work in progress, then the rest of mine.
  const nowDecide = attentionRows.find((row) => row.decide);
  const ready = mineRows.filter((row) => !waitingText(row.issue, row.bucket));
  const nowMine = ready.find((row) => issueIsInProgress(row.issue)) ?? ready[0];
  const nowFree = !nowDecide && !nowMine ? freeRows[0] : undefined;

  const hadWork = useHadWork(
    hadWorkKey(session.host, session.username, pmOrg),
    loaded && !busy,
    Boolean(nowDecide || nowMine || nowFree),
  );

  /** The board on screen, for what is done a frame after it is drawn. */
  const boardNow = useRef(taskBoard);
  boardNow.current = taskBoard;
  // The people the cards name, by their Door43 name: the window after a delivery says its next card's button too (#68).
  const nameOf = useDoor43Names([
    ...Object.values(taskBoard).flatMap((cards) => cards.flatMap((card) => [...(card.situation.who ?? []), ...mentionedLogins(card.holdText ?? "")])),
    session.username,
    ...mentions.map((row) => row.by),
    ...newRules.map(({ rule }) => rule.by),
  ]);
  const staleNow = useRef(stale);
  staleNow.current = stale;
  /** What the cards do on the list read now, for a tap held while the kept list was on screen. Set where it is built. */
  const handlersNow = useRef<CardHandlers | null>(null);
  const busyNow = useRef(busy);
  busyNow.current = busy;
  // Done before the list read now is painted: painted first, its button would answer a second tap, then this one too.
  useLayoutEffect(() => {
    if (stale || !heldTap) return;
    setHeldTap(null);
    if (handlersNow.current) replayHeldTap(taskBoard, heldTap, handlersNow.current);
  }, [stale]); // eslint-disable-line react-hooks/exhaustive-deps
  // The reading ended and the list on screen is still the kept one (it failed, with its error): the tap is not done
  // from it, and its button is free again.
  useEffect(() => {
    if (!busy && stale) setHeldTap(null);
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps
  /**
   * Holds a tap on the kept list; the last one counts. Touched on a kept list whose reading failed, the tap reads it
   * again. Made from a card drawn just before the list read now came, it is done at once on that list.
   */
  const holdTap = (tap: HeldTap) => {
    if (!staleNow.current) {
      if (handlersNow.current) replayHeldTap(boardNow.current, tap, handlersNow.current);
      return;
    }
    setHeldTap(tap);
    if (!busyNow.current) void reload();
  };
  /** What the button of a card does, for `#/seguir` to open the task left unfinished. Set where it is built. */
  const pressNow = useRef<((card: BoardCard) => void) | null>(null);

  // The daily reminder learns what waits here, once the list is the one read now (not the one kept on the device):
  // what is the person's to do, and what is free for their team.
  useEffect(() => {
    if (!loaded || busy || stale) return;
    // What is the person's move, and what they can take (free work, and reviews and readings they can join: those
    // were counted as theirs before, and in no count once they had a section of their own).
    const sections = boardSections(taskBoard);
    // A draft nobody opened yet is the person's only to take back by mistake: nothing waits on them there.
    const mine = sections.mine.filter((card) => card.situation.state !== "unopened");
    void reportReminder(browserPushDeps(), session, { mine: mine.length, free: sections.take.length }).catch(() => undefined);
  }, [loaded, busy, stale, taskBoard, session]);

  // `#/seguir` (the daily notice): the task left unfinished, opened where it was left, once the list read now says it
  // is still the person's (`domain/continueTask.ts`). What was opened last comes from this device and from the
  // Worker (another device); the Worker is told what was found, so its notice never names a task handed in since.
  const [seek, setSeek] = useState<"looking" | "none" | null>(() => (mode === "lista" && continueAsked() ? "looking" : null));
  /** What the Worker keeps as opened last: undefined while it is asked (a few seconds at most), "unknown" without an answer. */
  const [openedElsewhere, setOpenedElsewhere] = useState<LastOpened | null | "unknown" | undefined>(undefined);
  const settled = useRef<number | null>(null);
  useEffect(() => {
    if (mode !== "lista") return;
    let live = true;
    const gaveUp = window.setTimeout(() => live && setOpenedElsewhere((was) => (was === undefined ? "unknown" : was)), 4000);
    openedAnywhere(session).then(
      (kept) => live && setOpenedElsewhere(kept),
      () => live && setOpenedElsewhere("unknown"),
    );
    return () => {
      live = false;
      window.clearTimeout(gaveUp);
    };
  }, [session.token, session.host]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (mode !== "lista" || !loaded || busy || stale || openedElsewhere === undefined) return;
    const known = openedElsewhere === "unknown" ? null : openedElsewhere;
    const last = latestOpened(openedHere(session), known);
    const target = continueTarget(
      boardSections(taskBoard).mine.filter((card) => card.situation.state !== "unopened"),
      last,
    );
    const number = target?.issue.number ?? 0;
    // Told only over what the Worker said it keeps: without its answer, this device's record could be the older one.
    if (openedElsewhere !== "unknown" && settled.current !== number) {
      settled.current = number;
      const place =
        last?.issue === number
          ? { org: last.org, repo: last.repo, at: last.at }
          : { org: pmOrg, repo: PM_REPO_NAME, at: Date.parse(target?.issue.updated_at ?? "") || 1 };
      void settleOpenedTask(session, target ? { issue: number, ...place } : null, known).catch(() => undefined);
    }
    if (!continueAsked()) return;
    doneContinue();
    if (target) {
      setSeek(null);
      pressNow.current?.(target);
    } else setSeek("none");
  }, [mode, loaded, busy, stale, openedElsewhere, taskBoard]); // eslint-disable-line react-hooks/exhaustive-deps
  // A list that takes longer than a minute is not left behind a «looking»: the person sees it, and nothing opens.
  // «Nothing left unfinished» is said for a moment, then the list is the list.
  useEffect(() => {
    if (!seek) return;
    const timer = window.setTimeout(
      () => {
        if (seek === "looking") doneContinue();
        setSeek(null);
      },
      seek === "looking" ? 60_000 : 8_000,
    );
    return () => window.clearTimeout(timer);
  }, [seek]);
  // Without a plan's organization there is no list to read: the request is not kept to open a tool later.
  useEffect(() => {
    if (mode === "lista" && !pmOrg && continueAsked()) {
      doneContinue();
      setSeek(null);
    }
  }, [mode, pmOrg]);

  // What the tool just closed left on its way back (`returnTo.ts`): taken as the screen opens, not once the list is
  // read, so its card changes as soon as its subtarea is read again. Kept in a ref across React's second run of the
  // effect in development.
  const back = useRef<ReturnType<typeof takeReturnTo> | undefined>(undefined);
  useEffect(() => {
    if (mode === "lista" && back.current === undefined) back.current = takeReturnTo();
  }, [mode]);

  // Coming back from a tool, the list is shown at the card of the subtarea that was worked on, and the card stands
  // out for a moment: the list used to come back at its top, with that card more than a screen down. Its subtarea is
  // read again at once, alone: what the tool did (a draft finished, a review sent) shows on the card without waiting
  // for the whole list, which may be the one kept in the device.
  const arrived = useRef(false);
  useEffect(() => {
    const word = back.current;
    if (mode !== "lista" || !loaded || arrived.current || !word) return;
    arrived.current = true;
    watch(word.issue, { finished: word.then === "finished" });
    // Until it is read, its card is the one from before the tool: it says «…» and is not pressed.
    setArriving(word.issue);
    setCameBack(word.issue);
    void readOne(word.issue).finally(() => setArriving(null));
    requestAnimationFrame(() => shine(word.issue, true));
  }, [mode, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // The author asked, where the review ends, to hand the text to the group: done once the list is read now.
  const handedOnArrival = useRef(false);
  useEffect(() => {
    const word = back.current;
    if (mode !== "lista" || !loaded || busy || handedOnArrival.current || word?.then !== "deliver") return;
    const number = word.issue;
    const frame = requestAnimationFrame(() => {
      // Marked inside the frame: a frame cancelled by a new run of the effect must not leave the hand-in undone.
      if (handedOnArrival.current) return;
      handedOnArrival.current = true;
      const card = GROUP_ORDER.flatMap((group) => boardNow.current[group]).find((c) => c.issue.number === number);
      // The author asked, where the review ends, to hand the text to the group: it is handed in here, the one place
      // that does, without asking again (that was the touch). See `handInOnArrival` / `handInAfterRead`.
      const already = (c?: BoardCard) => {
        announce(t("mt.alreadyDelivered"));
        setAfter({ kind: "already", ...(c ? { card: c } : {}) });
      };
      const first = handInOnArrival(card, staleNow.current);
      if (first === "already") return already(card);
      if (first === "skip") return;
      // Read once more just before: another tab or whoever coordinates may have handed it in a moment ago. If the
      // person leaves the list meanwhile, the hand-in they asked for still completes; only its window is not seen.
      void getPmIssue(session, pmOrg, number)
        .then(async (fresh) => {
          const now = handInAfterRead(fresh, card, session.username);
          if (now === "already") return already(card);
          if (now !== "deliver" || !card?.bucket) return;
          const board = card.bucket.board;
          // Said as the list says it after any delivery: «Entregado. Pasa a «Lectura grupal» del capítulo 3.».
          const title = deliveredNotice(fresh, issueTaskId(fresh), board, t, language) ?? t("mt.closedPlain").replace("{n}", subtaskName(fresh, language));
          if (await close(fresh, board, false)) setAfter({ kind: "delivered", card, title });
        })
        // Without a card there was nothing asked of this list but to say it was handed in: a failed reading says nothing more.
        .catch((err) => {
          if (card) setError(explainError(err));
        });
    });
    return () => cancelAnimationFrame(frame);
  }, [mode, loaded, busy]); // eslint-disable-line react-hooks/exhaustive-deps

  // The card followed, once its subtarea is read again: still in the list, it shows how it stands now (another
  // button, «Corregir mi borrador» while nobody opened the review); gone, a quiet line says so where it was, and the
  // next passage of the same work, when there is one, stands out below it.
  useEffect(() => {
    const followed = watching.current;
    if (!followed?.read) return;
    watching.current = null;
    if (shownCards(taskBoard).some((card) => card.issue.number === followed.issue) || !followed.card) return;
    // Said only what the subtarea read shows: handed in, or a step of somebody else's left. Read only in the whole
    // list, it is known closed or not, and nothing more is said.
    const closed = followed.fresh ? (followed.fresh.state ?? "open").toLowerCase() === "closed" : closedIssues.some((issue) => issue.number === followed.issue);
    const left = followed.fresh && !closed && othersStepLeft({ ...followed.card, issue: followed.fresh });
    const said = closed ? t("mt.doneHereDelivered") : left ? t(followed.finished ? "mt.draftDoneText" : "mt.doneHereOthers") : "";
    const text = followed.text ?? said;
    setDoneHere({ card: followed.card, text });
    const next = followed.finished ? nextPassage(taskBoard, followed.card) : undefined;
    requestAnimationFrame(() => {
      shine(followed.issue, true);
      if (next) shine(next.issue.number, false);
    });
  }, [taskBoard]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cards can move or disappear after a tap. Keep the result in view without moving the list.
  // App already announces the normal notice in its polite live region.
  const feedback = hasError || notice ? (
    <Alert className="task-feedback" variant={hasError ? "destructive" : "default"} role="group">
      <AlertDescription>
        {error ? <div role="alert">{error}</div> : null}
        {readError && readError !== error ? <div role="alert">{readError}</div> : null}
        {notice ? <div>{notice}</div> : null}
      </AlertDescription>
      <Button type="button" variant="ghost" onClick={() => { setError(""); setReadError(""); announce(""); }}>
        {t("mt.close")}
      </Button>
    </Alert>
  ) : null;

  if (mode === "lista") {
    /** Opens what the card's button says: its tool, its conversation, or the step it asks to join or approve. */
    const openCard = (card: BoardCard) => {
      const board = card.bucket?.board;
      const a = card.action;
      // Steps done once per chapter that count here are saved with the first thing the person does on the card.
      // Saved on the subtarea read again, and before whatever the card's button writes next (see `updateTaskProgress`).
      if (card.onceSteps.length) void saveOnceSteps({ session, pmOrg, issueNumber: card.issue.number, onceSteps: card.onceSteps }).catch(() => undefined);
      // A decision of the team about the text is read where its change can be compared; any other in its conversation.
      if (a.kind === "vote") return isDecisionIssue(card.issue) && onOpenProposals ? onOpenProposals(card.issue.number) : onOpenThread(card.issue.number);
      if (a.kind === "proposals") {
        onMarkSeen?.(card.issue.number);
        return onOpenProposals ? onOpenProposals(card.issue.number) : onOpenThread(card.issue.number);
      }
      if (!board) return;
      if (a.kind === "begin") return void begin(card.issue, board, a.step);
      if (a.kind === "continue") return void resolve(card.issue, board, { step: a.step, deciding: Boolean(card.coordinationDue) });
      if (a.kind === "none" && a.why === "othersAnswer") return void resolve(card.issue, board, { step: a.step });
      if (a.kind === "none" && a.why === "assigneeDelivers" && a.step) return void resolve(card.issue, board, { step: a.step });
      if (a.kind === "claimStep") return void claimStepOnIssue(card.issue, board, a.step, card.onceSteps);
      if (a.kind === "approveStep") return void approveStepOnIssue(card.issue, board, a.step, card.onceSteps);
      if (a.kind === "deliver") return handlers.onDeliver(card);
    };
    /**
     * The step a card opens for the first time in a tool of Taller, when the process says what it is for: it is
     * said in «De qué trata esta tarea» first. Not to whoever saw what it is for already (in the tool, or in the
     * card «En esta tarea» it had before).
     */
    const introStep = (card: BoardCard): TaskStep | null => introStepOf(card, solversCatalog, language);
    const handlers: CardHandlers = {
      isExternal: (card) => cardOpensOutside(card, solversCatalog),
      finishesInTool: (card, step) => toolFinishesItsStep(findSolverApp(solversCatalog, step.solverAppId ?? card.task?.solverAppId)),
      onPrimary: (card) => {
        // A draft nobody opened yet: its button takes it back (and opens it), before any step's introduction.
        const review = card.situation.state === "unopened" ? unopenedReview(card.task?.steps ?? [], parseTaskProgressMarker(card.issue.body), session.username, card.issue.assignee?.login || card.issue.assignees?.[0]?.login || undefined) : undefined;
        if (review) return void retakeFromCard(card, review);
        // The first time a step of a task is opened here, what it is about comes first.
        const step = introStep(card);
        if (step) return setIntro({ card, step });
        openCard(card);
      },
      onOpenChange: (card) => (card.redoOf ? () => onOpenThread(card.redoOf!) : undefined),
      onOpenThread: (card) =>
        card.bucket && canOpenConversation(card.issue, session.username, canManage, opensAsTeamDecision(session, pmOrg, card.bucket.board, card.issue))
          ? () => onOpenThread(card.issue.number)
          : undefined,
      onDeliver: (card) =>
        setConfirm({
          title: t("tb.deliverTitle"),
          // A group reading has no draft of its own to hand over: what was read is already the group's.
          text: t(parsePortionPrMarker(card.issue.body) ? "tb.deliverAsk" : "tb.deliverAskPlain"),
          yes: t("tb.deliverYes"),
          run: () => card.bucket && void close(card.issue, card.bucket.board),
        }),
      onRelease: (card) =>
        setConfirm({
          title: t("tb.releaseTitle"),
          text: t("tb.releaseAsk"),
          yes: t("tb.releaseYes"),
          run: () => card.bucket && void liberar(card.issue, card.bucket.browseProject),
        }),
      onOpenNewTab: (card) => {
        const a = card.action;
        if (!card.bucket || (a.kind !== "begin" && a.kind !== "continue")) return;
        void resolve(card.issue, card.bucket.board, { step: a.step, newTab: true, deciding: Boolean(card.coordinationDue) });
      },
      onClaimStep: (card, step) => card.bucket && void claimStepOnIssue(card.issue, card.bucket.board, step, card.onceSteps),
      onApproveStep: (card, step) => card.bucket && void approveStepOnIssue(card.issue, card.bucket.board, step, card.onceSteps),
      onOpenStep: (card, step) => card.bucket && void resolve(card.issue, card.bucket.board, { step }),
      onToggleStep: (card, step) => card.bucket && void toggleFreeStep(card.issue, card.bucket.board, step, card.onceSteps),
      onCorrect: (card) => {
        const board = card.bucket?.board;
        const steps = card.task?.steps ?? [];
        const author = card.issue.assignee?.login || card.issue.assignees?.[0]?.login || undefined;
        // A draft nobody opened says it on its button: not a second time in the menu.
        if (card.situation.state === "unopened") return undefined;
        const review = board && card.group !== "done" ? steps.find((step) => canTakeBack(session.username, steps, parseTaskProgressMarker(card.issue.body), step, author)) : undefined;
        return board && review ? () => void correctDraft(card.issue, board, review) : undefined;
      },
      // Only work of one person that nobody holds («Libres»): not a group step, nor a review offered, which are joined
      // to be done there and then.
      onTake: (card) => {
        const board = card.bucket?.board;
        if (!board || card.situation.state !== "free" || card.action.kind !== "begin" || takenBy.has(card.issue.number)) return undefined;
        return canClaimIssue(session, pmOrg, card.issue, board, myLevel) ? () => void takeFree(card.issue, board) : undefined;
      },
    };
    // Whatever the person does with a card says they saw it: its notices are not to tell it again. A tap held back
    // below says so once it is done.
    const cardHandlers = onTaskTouched ? touchingCards(handlers, onTaskTouched) : handlers;
    pressNow.current = cardHandlers.onPrimary;
    handlersNow.current = cardHandlers;
    // While the list kept in this device is on screen nothing is done from it: it may be seconds old, and a subtarea
    // that reads free may already be somebody's. The tap waits, its card says «Un momento…», and it is done on the
    // list read now if that card still offers the same (`replayHeldTap`).
    const shownHandlers: CardHandlers = stale ? holdingCards(cardHandlers, holdTap) : cardHandlers;
    const count = shownCount(taskBoard);
    const name = session.username.charAt(0).toUpperCase() + session.username.slice(1);
    return (
      <div className="hub task-home">
        <TasksGuide session={session} ready={Boolean(pmOrg) && loaded} hasTasks={count > 0} />
        <div className="task-home__head">
          <div>
            <h1 className="hub-title">{t("mt.title")}</h1>
            {greet ? <p className="task-home__hello">{t("tb.hello").replace("{name}", name)}</p> : null}
          </div>
        </div>
        {feedback}
        {staging ? (
          <Alert role="status">
            <AlertDescription>{t("mt.staging")}</AlertDescription>
          </Alert>
        ) : null}
        {seek === "none" ? (
          <Alert role="status">
            <AlertDescription>{t("mt.seekNone")}</AlertDescription>
          </Alert>
        ) : null}
        {!pmOrg ? (
          <div className="hub-empty-panel">
            <h2 className="hub-empty-panel__title">{t("mt.chooseOrgTitle")}</h2>
            <p className="hub-empty-panel__body">{t("mt.chooseOrgBody")}</p>
          </div>
        ) : seek === "looking" ? (
          <LoadingState shape="list" label={t("mt.seekLooking")} />
        ) : busy && !loaded ? (
          <LoadingState shape="list" label={t("mt.loading")} />
        ) : loaded && count === 0 ? (
          <>
            {/* The last card just finished: said before the list says nothing is left. */}
            {doneHere ? <DoneHereLine card={doneHere.card} text={doneHere.text} /> : null}
            <div className="hub-empty-panel">
              <h2 className="hub-empty-panel__title">{hadWork ? t("empty.upTitle") : t("empty.firstTitle")}</h2>
              <p className="hub-empty-panel__body">{hadWork ? t("empty.upBody") : t("empty.firstBody")}</p>
            </div>
          </>
        ) : loaded ? (
          <>
            <MyTasksBoard
              board={taskBoard}
              login={session.username}
              now={now}
              acting={acting ?? arriving ?? heldTap?.issue ?? null}
              handlers={shownHandlers}
              foldsKey={pmOrg ? boardFoldsKey({ host: session.host, username: session.username, pmOrg }) : undefined}
              taken={takenBy}
              reveal={reveal}
              doneHere={doneHere}
              keep={cameBack}
            />
          </>
        ) : null}
        {pmOrg && loaded ? (
          // The list is read again by itself when the person comes back to the app; reading it by hand is a line at
          // the foot, not a button beside the title that looked like part of it.
          <p className="task-home__fresh">
            <span>{readAt ? t("mt.readAgo").replace("{when}", formatRelativeEs(readAt, now, language)) : ""}</span>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => { setError(""); void reload({ whole: true }); onRefreshActivity?.(); }}>
              {busy ? t("mt.refreshing") : t("mt.refresh")}
            </Button>
          </p>
        ) : null}
        {import.meta.env.DEV ? (
          <a className="task-home__dev" href="#/mis-tareas/prueba">
            Probar un conflicto (solo en desarrollo)
          </a>
        ) : null}
        {after
          ? (() => {
              // Of the list as it is now: a passage taken meanwhile by somebody else is not offered.
              const next = after.card ? nextPassage(taskBoard, after.card) : undefined;
              const leave = () => setAfter(null);
              // The words of its own card's button, so the window and the card say the same thing.
              const label = next ? (cardWords(next, { t, language, externalTool: shownHandlers.isExternal(next), now, nameOf, login: session.username }).button ?? "") : "";
              return (
                <StageWindow
                  open
                  title={after.kind === "delivered" ? after.title : t("mt.alreadyDelivered")}
                  go={next ? t("mt.goPassage").replace("{action}", label).replace("{place}", cardPlace(next, language)).trim() : t("fa.back")}
                  onGo={
                    next
                      ? () => {
                          leave();
                          shownHandlers.onPrimary(next);
                        }
                      : leave
                  }
                  {...(next ? { show: t("fa.back"), onShow: leave } : {})}
                  onClose={leave}
                />
              );
            })()
          : null}
        <TaskIntro
          task={intro?.card.task ?? null}
          step={intro?.step ?? null}
          forAuthor={(() => {
            // A review opened by whoever translated the draft: the window tells her who read it (Fase 1, C3).
            if (!intro || intro.step.closing !== "approval") return undefined;
            const author = intro.card.issue.assignee?.login || intro.card.issue.assignees?.[0]?.login || "";
            if (!author || author.toLowerCase() !== session.username.toLowerCase()) return undefined;
            return { readers: readersOfMyDraft(parseTaskProgressMarker(intro.card.issue.body ?? ""), intro.step, author) };
          })()}
          onCancel={() => setIntro(null)}
          onStart={(withGuide) => {
            if (!intro?.card.task) return;
            const keys = taskGuideKeys(intro.card.task.id, intro.step.id);
            // The window said what the step is for; without the guide, its walk waits for «Guía».
            markGuideSeen(withGuide ? [keys.intro, keys.purpose] : [keys.intro, keys.purpose, keys.quiet]);
            const card = intro.card;
            setIntro(null);
            openCard(card);
          }}
        />
        <ConfirmDialog
          open={Boolean(confirm)}
          title={confirm?.title ?? ""}
          text={confirm?.text ?? ""}
          yes={confirm?.yes ?? ""}
          onNo={() => setConfirm(null)}
          onYes={() => {
            const run = confirm?.run;
            setConfirm(null);
            run?.();
          }}
        />
      </div>
    );
  }

  return (
    <div className="hub">
      <div className="hub-header">
        <div>
          <h1 className="hub-title">{t("nav.alerts")}</h1>
          <p className="hub-lede">
            {t("mt.workOf")} <strong>{nameOf(session.username)}</strong>
            {pmOrg ? (
              <>
                {" "}
                · <span className="font-mono">{pmOrg}</span>
              </>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {import.meta.env.DEV ? (
            <a className="btn" data-size="sm" data-variant="ghost" href="#/mis-tareas/prueba">
              Probar un conflicto
            </a>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || !pmOrg}
            onClick={() => {
              setError("");
              void reload();
              onRefreshActivity?.();
            }}
          >
            {busy ? t("mt.refreshing") : t("mt.refresh")}
          </Button>
        </div>
      </div>

      {feedback}



      {pmOrg && mode === "avisos" && attentionRows.length ? (
        <section className="hub-attention" aria-labelledby="hub-attention-title">
          <div className="hub-attention__head">
            <h2 id="hub-attention-title" className="hub-attention__title">
              {t("mt.needAttention")}
            </h2>
            <span className="hub-queue-head__count text-xs text-muted-foreground tabular-nums">
              {attentionRows.length}
            </span>
          </div>
          <div>
            {attentionRows.map((row) => {
              const { issue, activity } = row;
              const line = previewLine(activity.latest, (text) => placedPreview(localizeThread(text, language)));
              return (
                <button
                  key={issue.number}
                  type="button"
                  className="hub-attention__row"
                  onClick={() => onOpenThread(issue.number)}
                >
                  {activity.unread ? (
                    <span className="hub-queue-item__dot" role="img" aria-label={t("mt.unread")} />
                  ) : null}
                  <span className="hub-attention__main">
                    <span className="hub-attention__label">
                      {row.decide ? <span className="hub-attention__tag">{t("mt.tagDecide")}</span> : null}
                      {activity.isNew ? (
                        <span className="hub-attention__tag hub-attention__tag--new">{t("mt.tagNew")}</span>
                      ) : null}
                      {/* The same name the notice on the lock screen gave it. */}
                      <span>{subtaskName(issue, language)}</span>
                    </span>
                    {line ? (
                      <span className="hub-queue-item__activity">
                        <span className="hub-queue-item__preview">{line}</span>
                        {activity.latest ? (
                          <time className="hub-queue-item__time" dateTime={activity.latest.at}>
                            {formatRelativeEs(activity.latest.at, now, language)}
                          </time>
                        ) : null}
                      </span>
                    ) : null}
                  </span>
                  <ChevronRight className="hub-attention__chevron" aria-hidden />
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {!pmOrg ? (
        <div className="hub-empty-panel">
          <span className="hub-empty-panel__kicker">{t("workspace.title")}</span>
          <h2 className="hub-empty-panel__title">{t("mt.chooseOrgTitle")}</h2>
          <p className="hub-empty-panel__body">{t("mt.chooseOrgBody")}</p>
        </div>
      ) : null}

      {busy && !loaded ? <LoadingState shape="list" label={t("mt.loading")} /> : null}


      {pmOrg && mode === "avisos" && mentions.length ? (
        <section className="hub-attention" aria-labelledby="hub-mentions-title">
          <div className="hub-attention__head">
            <h2 id="hub-mentions-title" className="hub-attention__title">
              {t("mt.mentions")}
            </h2>
            <span className="hub-queue-head__count text-xs text-muted-foreground tabular-nums">{mentions.length}</span>
          </div>
          <div className="grid gap-2 p-3">
            {mentions.map((row) => (
              <div key={row.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 grid gap-0.5">
                  {/* A message about a place of the text names the place in words («1:3 — …»), not by its address. */}
                  {row.text ? <span>{placedPreview(localizeThread(row.text, language))}</span> : <span className="font-semibold">{mentionName(row)}</span>}
                  {/* Who said it and where; when nothing could be read of what was said, the name is the row. */}
                  <span className="hub-place">{[row.by ? nameOf(row.by) : "", row.text ? mentionName(row) : ""].filter(Boolean).join(" · ")}</span>
                </span>
                {/* Opening it closes it; so does saying it was seen, for what asks nothing (a notice, a thank you). */}
                <span className="hub-mention__actions">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      onMentionRead?.(row.id);
                      onOpenThread(row.issue);
                    }}
                  >
                    {t("mt.open")}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => onMentionRead?.(row.id)}>
                    {t("mt.mentionSeen")}
                  </Button>
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {pmOrg && mode === "avisos" && newRules.length ? (
        <section className="hub-attention" aria-labelledby="hub-rules-title">
          <div className="hub-attention__head">
            <h2 id="hub-rules-title" className="hub-attention__title">
              {t("mt.teamRules")}
            </h2>
            <span className="hub-queue-head__count text-xs text-muted-foreground tabular-nums">{newRules.length}</span>
          </div>
          <div className="grid gap-3 p-3">
            {newRules.map(({ team, rule }) => (
              <div key={`${team}-${rule.id}`} className="grid gap-1.5">
                {fixing?.id === rule.id ? (
                  <input className="af-input" value={fixing.text} maxLength={240} autoFocus aria-label={t("mt.ruleFix")} onChange={(e) => setFixing({ id: rule.id, text: e.target.value })} />
                ) : (
                  <span>«{ruleText(rule, language)}»</span>
                )}
                <span className="hub-place">{[rule.by ? nameOf(rule.by) : "", teamLabel(team), rule.when?.length ? t("st.checkIf").replace("{words}", rule.when.join(", ")) : ""].filter(Boolean).join(" · ")}</span>
                <span className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" disabled={ruleBusy} onClick={() => void answerRule(team, rule.id, { keep: true, ...(fixing?.id === rule.id ? { text: fixing.text } : {}) })}>
                    {fixing?.id === rule.id ? t("mt.ruleSave") : t("mt.ruleKeep")}
                  </Button>
                  {fixing?.id === rule.id ? null : (
                    <Button type="button" size="sm" variant="outline" disabled={ruleBusy} onClick={() => setFixing({ id: rule.id, text: ruleText(rule, language) })}>
                      {t("mt.ruleFix")}
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="ghost" disabled={ruleBusy} onClick={() => void answerRule(team, rule.id, { keep: false })}>
                    {t("mt.ruleRemove")}
                  </Button>
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {pmOrg && mode === "avisos" && unreadReleases.length ? (
        <section className="hub-attention mt-1" aria-labelledby="hub-releases-title">
          <div className="hub-attention__head">
            <h2 id="hub-releases-title" className="hub-attention__title">{t("mt.releasedForYou")}</h2>
            <span className="hub-queue-head__count text-xs text-muted-foreground tabular-nums">{unreadReleases.length}</span>
          </div>
          {unreadReleases.map(({ issue, bucket, action, ahead, onceSteps }) => (
            <div key={issue.number} className="hub-free">
              <span className="hub-free__name">
                <span className="font-semibold">{subtaskName(issue, language)}</span>
                <span className="hub-place">{t("tb.ahead").replace("{task}", localizeName(ahead.task, language))}</span>
              </span>
              <span className="hub-free__actions">
                <Button type="button" className="min-h-11" disabled={busy || acting !== null} onClick={() => {
                  if (action.kind === "claimStep") void claimStepOnIssue(issue, bucket.board, action.step, onceSteps);
                  else if (action.kind === "begin") void begin(issue, bucket.board, action.step);
                  else void resolve(issue, bucket.board, { step: action.step });
                }}>
                  {t(action.kind === "claimStep" ? "tb.joinShort" : action.kind === "begin" ? "tb.begin" : "tb.continue")}
                </Button>
                <Button type="button" className="min-h-11" variant="ghost" onClick={() => onMarkSeen?.(issue.number, true)}>{t("mt.mentionSeen")}</Button>
              </span>
            </div>
          ))}
        </section>
      ) : null}

      {pmOrg && mode === "avisos" && freeNew.length ? (
        <section className="hub-attention" aria-labelledby="hub-free-title">
          <div className="hub-attention__head">
            <h2 id="hub-free-title" className="hub-attention__title">
              {t("mt.freeForTeam")}
            </h2>
            <span className="hub-queue-head__count text-xs text-muted-foreground tabular-nums">
              {freeNew.length}
            </span>
          </div>
          <div className="hub-groups">
            {freeGroups.map((group) => (
              <div key={group.key} className="hub-group">
                <p className="hub-group__name">{group.name}</p>
                {group.rows.map(({ issue, bucket, task }) => (
                  <div key={issue.number} className="hub-free">
                    <span className="hub-free__name">
                      <span className="font-semibold">{localizeName(shortTitle(issue), language)}</span>
                      {task && !localizeName(shortTitle(issue), language).includes(task) ? <span className="hub-place">{task}</span> : null}
                    </span>
                    <span className="hub-free__actions">
                      {isDecisionIssue(issue) ? (
                        <Button type="button" size="sm" onClick={() => (onOpenProposals ? onOpenProposals(issue.number) : onOpenThread(issue.number))}>
                          {t("mt.vote")}
                        </Button>
                      ) : (
                        <Button type="button" size="sm" onClick={() => void begin(issue, bucket.board)}>
                          {t("mt.takeAndStart")}
                        </Button>
                      )}
                      <Button type="button" size="sm" variant="ghost" onClick={() => onMarkSeen?.(issue.number)}>
                        {t("push.later")}
                      </Button>
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {pmOrg && loaded && !busy && mode === "avisos" && !attentionRows.length && !unreadReleases.length && !freeNew.length && !mentions.length && !newRules.length ? (
        <div className="hub-empty-panel">
          <span className="hub-empty-panel__kicker">{t("nav.alerts")}</span>
          <h2 className="hub-empty-panel__title">{t("empty.alertsTitle")}</h2>
          <p className="hub-empty-panel__body">{t("empty.alertsBody")}</p>
        </div>
      ) : null}

    </div>
  );
}
