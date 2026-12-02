import { hasPassage, PassageContext } from "./PassageContext";
import { alineacionDecisionData } from "../domain/chatEvents/alineacionDecision";
import { extraWorkOf } from "../domain/extraWork";
import { subtaskName } from "../domain/noticeText";
import { parseWorkOrderMarker } from "../domain/workOrder";
import { issueTaskId } from "../domain/myTasks";
import { coordinatorsOf } from "../domain/levels";
import { loadPmConfig } from "../dcs/issues";
import { SubtaskChangesPanel } from "./ChangesView";
import { bookLabel } from "../domain/books";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, MoreHorizontal, SendHorizontal, TextQuote } from "lucide-react";
import type { DcsIssue } from "@ip-lms/dcs-client";
import type { GtSession } from "../dcs/auth";
import { loadConversationSubject, loadThreadSources, retryThreadSources } from "../dcs/thread";
import { postThreadReply } from "../dcs/conversationPost";
import {
  activeMention,
  canOpenConversation,
  commentToItem,
  groupSaves,
  insertQuote,
  mentionCandidates,
  mergeTimeline,
  quoteVerse,
  sanitizeMentions,
  systemLineWho,
  itemCausedBy,
  threadReadIds,
  type CiteTarget,
  type ThreadItem,
  type ThreadSourceState,
} from "../domain/conversation";
import type { ChatEvent } from "../domain/chatEvent";
import { loadCiteTargets } from "../domain/chatEvents/cites";
import {
  listLocal,
  loadPending,
  pendingStorageKey,
  pushLocal,
  removeLocal,
  savePending,
  updateLocal,
  type PendingDoc,
} from "../domain/pendingEvents";
import { conversationHeader, type ConversationHeader } from "../domain/conversationSubject";
import {
  decisionStatuses,
  pendingDecisionIds,
  resolutionsOnCards,
  staleUntilResolved,
  resolveChatEvent,
  type ResolvedChatEvent,
} from "../domain/chatEvents/registry";
import { formatRelativeEs } from "../domain/attention";
import { issueProjectId } from "../domain/myTasks";
import { hasUnread, type CommentSource, type ReadCursorDoc } from "../domain/readCursor";
import {
  buildSolverLaunchContext,
  openSolverApp,
  resolveSolverLaunchUrl,
  solverLaunchBlockReason,
  type SolverLaunchContext,
} from "../domain/solverLaunch";
import { launchForRange } from "../domain/solverLab";
import { getStepRuntime, parseTaskProgressMarker } from "../domain/taskProgress";
import {
  DEFAULT_SOLVERS_CATALOG,
  findSolverApp,
  isScriptureSolver,
  scriptureSolverFor,
  solverActionLabel,
  type SolverApp,
  type SolversCatalog,
} from "../domain/solvers";
import type { AssignmentsDoc } from "../domain/types";
import { PM_REPO_NAME } from "../domain/types";
import { Button } from "@/components/ui/button";
import { opensAsTeamDecision } from "../domain/decisionAccess";
import { DecisionCard } from "./DecisionCard";
import { CiteScope } from "./ReasonField";
import { tNow, useT } from "../i18n/messages";
import { getUiLanguage, useUiLanguage } from "../i18n/language";
import { appName } from "../brand";
import { localizeThread } from "../domain/threadNames";
import { localizeName } from "../domain/templateNames";
import { explainError } from "../dcs/userError";
import { loadPlaceTexts } from "../dcs/placeTexts";
import { placedMessage, withoutNamed } from "../domain/commentPlace";
import { placeName } from "../commentPlaceText";
import { groupTopics, type TopicRow } from "../domain/conversationTopics";
import { localized } from "../domain/processes";
import { PersonPhoto } from "./PersonPhoto";
import { useDoor43Names, useNamedMentions } from "../useDoor43Names";

export type ConversationDemo = {
  issue: DcsIssue;
  sources: ThreadSourceState[];
  cites?: CiteTarget[];
  /** Per decision id: stands in for the registry `prepare` (no DCS read). */
  prepared?: Record<string, unknown>;
  /** Stands in for the registry `run` (no DCS write). */
  decide?: (optionId: string, item: ThreadItem) => Promise<ThreadItem[]>;
  /** Login shown as "you" when nobody is signed in. */
  viewer?: string;
  /** Replaces the default "Demostración local" line. */
  notice?: string;
  /** Extra controls under the header (e.g. reset a fictional task). */
  toolbar?: ReactNode;
  /** Mini-app for the header and the card's editor link; must not write to DCS (lab launch). */
  launch?: { app: SolverApp; ctx: SolverLaunchContext } | null;
};

type Props = {
  session: GtSession | null;
  pmOrg: string;
  lang: string;
  contentOrg: string;
  issueNumber: number;
  /** `effectiveCanManage`: gestor view opens any thread. */
  canManage: boolean;
  cursor: ReadCursorDoc;
  /** Local fixture instead of DCS (dev only). Never marks read. */
  demo?: ConversationDemo | null;
  /** Other "Mías" rows for the list panel on wide screens. */
  siblings: DcsIssue[];
  onMarkRead: (issue: number, maxIds: Partial<Record<CommentSource, number>>) => void;
  onMarkSeen: (issue: number) => void;
  onBack: () => void;
  /** Opened from a list of proposals: going back returns there, and the button says so. */
  backToList?: boolean;
  onOpenThread: (issue: number) => void;
  onSignIn: () => void;
  announce: (msg: string) => void;
};

type LoadState =
  | { status: "loading" }
  | { status: "ready" }
  | { status: "missing" }
  | { status: "forbidden" }
  | { status: "error"; message: string };

const SOURCE_LABEL: Record<string, "cv.srcIssue" | "cv.srcPr" | "cv.srcCommit"> = {
  issue: "cv.srcIssue",
  pr: "cv.srcPr",
  commit: "cv.srcCommit",
};

/**
 * A subtarea's title with its book in words, as the tools name it: «Judas 1:5–8 · TPL» reads as one reference; what
 * is not a passage (an article) is set apart from the book, «Judas · Predictive Past · Academia».
 */
function threadTitle(title: string, language: Parameters<typeof bookLabel>[1]): string {
  return title.replace(/^([A-Z0-9]{3})\s+(?=(\S))/, (_all, code: string, next: string) => `${bookLabel(code, language)}${/\d/.test(next) ? " " : " · "}`);
}

function isNotFound(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && "status" in err && (err as { status?: number }).status === 404);
}

function clock(iso: string, now: Date): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay
    ? d.toLocaleTimeString(getUiLanguage(), { hour: "2-digit", minute: "2-digit" })
    : formatRelativeEs(d, now, getUiLanguage());
}

/** Time inside a bubble ("22:04"); the day lives in the day divider above. */
function timeOfDay(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleTimeString(getUiLanguage(), { hour: "2-digit", minute: "2-digit" }) : "";
}

function fullStamp(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString(getUiLanguage(), { dateStyle: "long", timeStyle: "short" }) : "";
}

function dayKey(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toDateString() : "";
}

function dayLabel(iso: string, now: Date): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const days = Math.round(
    (new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000,
  );
  if (days === 0) return tNow("cv.today");
  if (days === 1) return tNow("cv.yesterday");
  if (days > 1 && days < 7) {
    const weekday = d.toLocaleDateString(getUiLanguage(), { weekday: "long" });
    return weekday.charAt(0).toUpperCase() + weekday.slice(1);
  }
  return d.toLocaleDateString(getUiLanguage(), {
    day: "numeric",
    month: "long",
    ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

function isSystemLine(item: ThreadItem | undefined): boolean {
  return Boolean(item && item.kind !== "humano" && item.event && resolveChatEvent(item.event).render !== "decision");
}

function door43IssueUrl(session: GtSession | null, pmOrg: string, issue: number): string {
  const host = (session?.host || "https://git.door43.org").replace(/\/+$/, "");
  const base = /^https?:\/\//.test(host) ? host : `https://${host}`;
  return `${base}/${pmOrg}/${PM_REPO_NAME}/issues/${issue}`;
}

export function ConversationView(props: Props) {
  const t = useT();
  const { session, pmOrg, issueNumber, demo } = props;
  const threadTitle = t("cv.thread").replace("{n}", String(issueNumber));
  if (!demo && !session) {
    return (
      <ThreadShell onBack={props.onBack} title={threadTitle}>
        <div className="chat-state">
          <p className="chat-state__title">{t("cv.signInTitle")}</p>
          <Button type="button" onClick={props.onSignIn}>
            {t("cv.enter")}
          </Button>
        </div>
      </ThreadShell>
    );
  }
  if (!demo && !pmOrg) {
    return (
      <ThreadShell onBack={props.onBack} title={threadTitle}>
        <div className="chat-state">
          <p className="chat-state__title">{t("cv.pickOrgTitle")}</p>
          <p className="chat-state__body">
            {t("cv.pickOrgBody")}
          </p>
        </div>
      </ThreadShell>
    );
  }
  return <ConversationThread key={`${pmOrg}#${issueNumber}${demo ? ":demo" : ""}`} {...props} />;
}

function ThreadShell({
  onBack,
  title,
  children,
}: {
  onBack: () => void;
  title: string;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <div className="chat-main">
      <header className="chat-header">
        <div className="chat-header__row">
          <button type="button" className="chat-back" onClick={onBack} aria-label={t("cv.backToMy")}>
            <ArrowLeft aria-hidden className="size-4" />
            <span className="chat-back__label">{t("nav.myTasks")}</span>
          </button>
          <h1 className="chat-header__title">{title}</h1>
        </div>
      </header>
      {children}
    </div>
  );
}

function ConversationThread({
  session,
  pmOrg,
  lang,
  contentOrg,
  issueNumber,
  canManage,
  cursor,
  demo,
  siblings,
  onMarkRead,
  onMarkSeen,
  onBack,
  backToList,
  onOpenThread,
  announce,
}: Props) {
  const t = useT();
  const language = useUiLanguage();
  const loc = (text: string) => localizeThread(text, language);
  const username = session?.username || demo?.viewer || "";
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  /** The passage the conversation is about, opened over it to be read. */
  const [passageOpen, setPassageOpen] = useState(false);
  const [issue, setIssue] = useState<DcsIssue | null>(demo?.issue ?? null);
  const [board, setBoard] = useState<AssignmentsDoc | null>(null);
  const [catalog, setCatalog] = useState<SolversCatalog>(DEFAULT_SOLVERS_CATALOG);
  const [header, setHeader] = useState<ConversationHeader | null>(null);
  const assigneeName = useDoor43Names(header?.assignees ?? []);
  const [sources, setSources] = useState<ThreadSourceState[]>([]);
  const [retrying, setRetrying] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const readSnapshot = useRef<ReadCursorDoc | null>(null);
  const markedFor = useRef<string>("");
  const logRef = useRef<HTMLDivElement>(null);
  const [cites, setCites] = useState<CiteTarget[]>([]);

  const pendingKey =
    session && pmOrg ? pendingStorageKey({ host: session.host, username: session.username, pmOrg }) : null;
  const demoPending = useRef<PendingDoc>({ v: 1, items: {} });
  const readPending = useCallback(
    (): PendingDoc => (demo || !pendingKey ? demoPending.current : loadPending(pendingKey)),
    [demo, pendingKey],
  );
  const writePending = useCallback(
    (doc: PendingDoc) => {
      if (demo || !pendingKey) demoPending.current = doc;
      else savePending(pendingKey, doc);
    },
    [demo, pendingKey],
  );
  const [local, setLocal] = useState<ThreadItem[]>(() => listLocal(readPending(), issueNumber));
  const refreshLocal = useCallback(() => setLocal(listLocal(readPending(), issueNumber)), [readPending, issueNumber]);

  // Own actions from other tabs (mini-app Guardar, Cerrar) show here at once.
  useEffect(() => {
    if (demo || !pendingKey) return;
    refreshLocal();
    const onStorage = (event: StorageEvent) => {
      if (event.key === pendingKey) refreshLocal();
    };
    window.addEventListener("storage", onStorage);
    const tick = window.setInterval(refreshLocal, 30_000);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.clearInterval(tick);
    };
  }, [demo, pendingKey, refreshLocal]);

  useEffect(() => {
    let cancelled = false;
    readSnapshot.current = cursor;
    if (demo) {
      setIssue(demo.issue);
      setHeader(conversationHeader(demo.issue, null, DEFAULT_SOLVERS_CATALOG));
      setSources(demo.sources);
      setCites(demo.cites ?? []);
      setLoad({ status: "ready" });
      return;
    }
    if (!session) return;
    setLoad({ status: "loading" });
    void (async () => {
      try {
        const subject = await loadConversationSubject({ session, pmOrg, lang, contentOrg, issueNumber });
        if (cancelled) return;
        const teamDecision = opensAsTeamDecision(session, pmOrg, subject.board, subject.issue);
        if (!canOpenConversation(subject.issue, session.username, canManage, teamDecision)) {
          setLoad({ status: "forbidden" });
          return;
        }
        setIssue(subject.issue);
        setBoard(subject.board);
        setCatalog(subject.catalog);
        setHeader(conversationHeader(subject.issue, subject.board, subject.catalog));
        const loaded = await loadThreadSources(session, pmOrg, subject.issue);
        if (cancelled) return;
        setSources(loaded);
        setLoad({ status: "ready" });
      } catch (err) {
        if (cancelled) return;
        if (isNotFound(err)) setLoad({ status: "missing" });
        else setLoad({ status: "error", message: explainError(err) });
      }
    })();
    return () => {
      cancelled = true;
    };
    // The cursor snapshot is taken once per open; later polls must not reload the thread.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.token, pmOrg, issueNumber, demo, canManage, lang, contentOrg, reloadTick]);

  useEffect(() => {
    if (!demo && load.status === "ready" && issue) onMarkSeen(issue.number);
  }, [demo, load.status, issue, onMarkSeen]);

  // Plan §5: only when every comment source loaded, and only this thread.
  useEffect(() => {
    if (demo || load.status !== "ready" || !issue) return;
    const ids = threadReadIds(sources);
    if (!ids) return;
    const key = `${issue.number}:${ids.pm ?? 0}:${ids.pr ?? 0}`;
    if (markedFor.current === key) return;
    markedFor.current = key;
    onMarkRead(issue.number, ids);
  }, [demo, load.status, issue, sources, onMarkRead]);

  const timeline = useMemo(
    () => groupSaves(mergeTimeline([...sources.flatMap((s) => s.items), ...local])),
    [sources, local],
  );
  /** A decided card already shows its resolution; its separate line is not repeated. */
  const visible = useMemo(() => {
    // And a line that only asked for what has since been done («falta que alguien lo confirme») is not shown either.
    const hidden = new Set([...resolutionsOnCards(timeline), ...staleUntilResolved(timeline)]);
    return hidden.size ? timeline.filter((item) => !hidden.has(item.key)) : timeline;
  }, [timeline]);

  useEffect(() => {
    if (load.status !== "ready" || !issue || demo || !session) return;
    let cancelled = false;
    void loadCiteTargets(issue, { session }).then((rows) => {
      if (!cancelled) setCites(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [load.status, issue, demo, session]);

  // A comment of the review is about a place of the draft: what that place says is shown with it. A verse is among
  // what can be quoted; a paragraph of an article or of an introduction is read from the draft, once, if one is named.
  const namesPieces = useMemo(() => timeline.some((item) => item.kind === "humano" && Boolean(placedMessage(item.text)) && placedMessage(item.text)!.place.kind !== "verse"), [timeline]);
  const [pieceTexts, setPieceTexts] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!namesPieces || load.status !== "ready" || !issue || demo || !session) return;
    let cancelled = false;
    void loadPlaceTexts({ session, issue, board })
      .then((texts) => !cancelled && setPieceTexts(texts))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [namesPieces, load.status, issue, board, demo, session]);
  const placeTexts = useMemo(() => ({ ...Object.fromEntries(cites.map((cite) => [cite.id.replace("-", "–"), cite.text])), ...pieceTexts }), [cites, pieceTexts]);

  // Comments of the review given as resolved (see `reviewComments.ts`): the last word about each says how it stands,
  // and the author of the draft has none.
  const resolvedComments = useMemo(() => {
    const owners = new Set((header?.assignees ?? []).map((login) => login.toLowerCase()));
    const standing = new Map<number, boolean>();
    for (const item of timeline) {
      const type = item.event?.type;
      const target = Number(item.event?.data?.comment);
      if (!target || (type !== "comment-resolved" && type !== "comment-reopened") || owners.has(item.author.toLowerCase())) continue;
      standing.set(target, type === "comment-resolved");
    }
    return new Set([...standing].filter(([, resolved]) => resolved).map(([id]) => id));
  }, [timeline, header]);

  // Whoever coordinates the team of this subtarea can be named in its conversation too. They are the one a point
  // the team does not agree on waits for, and «@» offered only those already in the thread: nobody could call them.
  const [coordinators, setCoordinators] = useState<string[]>([]);
  const teamOfIssue = issue && board ? board.teams.find((task) => task.id === issueTaskId(issue))?.orgTeamName : undefined;
  useEffect(() => {
    setCoordinators([]);
    if (!session || demo || !teamOfIssue) return;
    let alive = true;
    void loadPmConfig(session, pmOrg)
      .then((config) => alive && setCoordinators(coordinatorsOf(config, teamOfIssue)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.token, pmOrg, teamOfIssue, demo]);

  const participants = useMemo(() => {
    if (!issue) return [];
    const known = mentionCandidates(issue, timeline, username);
    const seen = new Set([username.trim().toLowerCase(), ...known.map((login) => login.toLowerCase())]);
    // Whoever asked for this correction, from another team: named here, they were not told (the name was written
    // as text, since they are not of this subtarea).
    const askedBy = extraWorkOf(board?.settings, parseWorkOrderMarker(issue.body ?? "")?.itemIds)?.askedBy;
    return [...known, ...[...coordinators, ...(askedBy ? [askedBy] : [])].filter((login, at, all) => !seen.has(login.trim().toLowerCase()) && all.findIndex((other) => other.toLowerCase() === login.toLowerCase()) === at)];
  }, [issue, timeline, username, coordinators, board]);

  const statuses = useMemo(() => decisionStatuses(timeline), [timeline]);
  const pendingDecisions = useMemo(() => pendingDecisionIds(statuses), [statuses]);
  const resolutionAt = useMemo(() => {
    const out = new Map<unknown, string>();
    for (const row of timeline) if (row.event) out.set(row.event, row.createdAt);
    return out;
  }, [timeline]);
  const viewer = useMemo(
    () => ({
      username,
      canManage,
      assignees: issue
        ? [...new Set([issue.assignee?.login, ...(issue.assignees ?? []).map((a) => a.login)].filter((l): l is string => Boolean(l)))]
        : [],
    }),
    [username, canManage, issue],
  );
  const projectId = issue ? issueProjectId(issue) : "";
  const decisionEnv = useMemo(
    () => ({ session, pmOrg, issueNumber, lang, projectId, contentOrg }),
    [session, pmOrg, issueNumber, lang, projectId, contentOrg],
  );

  const mine = Boolean(
    [...(header?.assignees ?? []), ...(header?.stepPeople ?? [])].some((a) => a.toLowerCase() === username.toLowerCase()),
  );
  // Whoever did an earlier step of this subtarea with a tool (aligned it, say) is called back to it when the team
  // asks for a change: «@valeska por favor ajústenla» reached them with nothing to open, since the step in hand
  // (the review) is of the others. They get the tool of their own step.
  const ownEarlier = useMemo(() => {
    if (demo || !issue || !board || mine || issue.state === "closed") return undefined;
    const steps = board.teams.find((task) => task.id === issueTaskId(issue))?.steps ?? [];
    const progress = parseTaskProgressMarker(issue.body);
    const me = username.trim().toLowerCase();
    return [...steps].reverse().find((step) => step.solverAppId && progress.doneStepIds.includes(step.id) && getStepRuntime(progress, step.id).assignees.some((login) => login.toLowerCase() === me));
  }, [demo, issue, board, mine, username]);
  const toolStep = ownEarlier ?? header?.step;
  const launchCtx = useMemo(
    () =>
      demo
        ? (demo.launch?.ctx ?? null)
        : issue && board && session
          ? buildSolverLaunchContext({
              username: session.username,
              lang,
              pmOrg,
              contentOrg,
              board,
              issue,
              stepId: toolStep?.id,
              stepName: toolStep?.name,
            })
          : null,
    [demo, issue, board, session, lang, pmOrg, contentOrg, toolStep],
  );
  // Whoever coordinates the team is called to the conversation to settle what the team does not agree on: they get
  // the way to the tool as well. It was only for those already in the step, and the coordinator read «¿lo registras
  // tú?» with nothing to press.
  const coordinates = coordinators.some((login) => login.trim().toLowerCase() === username.trim().toLowerCase());
  const solver = demo
    ? demo.launch?.app
    : (mine || coordinates || ownEarlier) && launchCtx && issue?.state !== "closed"
      ? ((ownEarlier ? findSolverApp(catalog, ownEarlier.solverAppId) : undefined) ?? header?.solver ?? scriptureSolverFor(catalog, launchCtx.resource))
      : undefined;
  const solverBlock = solver && launchCtx ? solverLaunchBlockReason(solver, launchCtx) : null;
  const editorApp =
    solver && isScriptureSolver(solver)
      ? solver
      : (demo || mine) && launchCtx
        ? scriptureSolverFor(catalog, launchCtx.resource)
        : undefined;

  const openLaunch = useCallback(
    (app: SolverApp, ctx: SolverLaunchContext) => {
      try {
        openSolverApp(app, ctx);
        announce(tNow("cv.openingApp").replace("{app}", app.name).replace("{ref}", `${ctx.book} ${ctx.ref}`));
      } catch (err) {
        announce(explainError(err));
      }
    },
    [announce],
  );

  const openEditorAt = useMemo(
    () =>
      editorApp && launchCtx
        ? (range: { chapter: number; from: number; to: number }) => openLaunch(editorApp, launchForRange(launchCtx, range))
        : undefined,
    [editorApp, launchCtx, openLaunch],
  );

  /** Open the tool of the step in hand on the place a comment is about. */
  const openPlace = useMemo(
    () => (solver && launchCtx && !solverBlock && solver.kind !== "url" && solver.openMode !== "external" ? (ref: string) => openLaunch(solver, { ...launchCtx, focus: ref }) : undefined),
    [solver, launchCtx, solverBlock, openLaunch],
  );

  const runDecision = useCallback(
    async (item: ThreadItem, optionId: string, event: ChatEvent = item.event!, input?: string, second?: string) => {
      const definition = resolveChatEvent(event).definition;
      const remainingDecisions = pendingDecisions.filter((id) => id !== event.decision?.id);
      const items = demo
        ? ((await demo.decide?.(optionId, item)) ?? [])
        : await definition!.run!(optionId, event, { ...decisionEnv, remainingDecisions, cardCommentId: item.id, ...(input !== undefined ? { input } : {}), ...(second !== undefined ? { input2: second } : {}) });
      let doc = readPending();
      for (const row of items) doc = pushLocal(doc, issueNumber, { ...row, key: `local:${row.key}`, reconcileKey: row.key });
      writePending(doc);
      refreshLocal();
      announce(tNow("cv.decisionSaved"));
    },
    [demo, pendingDecisions, decisionEnv, readPending, writePending, refreshLocal, issueNumber, announce],
  );

  const renderDecision = useCallback(
    (item: ThreadItem, resolved: ResolvedChatEvent) => {
      const status = statuses.get(item.key);
      const at = status?.resolution ? resolutionAt.get(status.resolution) : undefined;
      const canRun = demo ? Boolean(demo.decide) : Boolean(resolved.definition?.run && session);
      // A reason written in a decision about a verse cites it as the reason of the proposal does.
      const about = item.event ? alineacionDecisionData(item.event) : null;
      return (
        <CiteScope.Provider value={about && !demo ? { session, ctx: launchCtx, chapter: about.chapter, verse: about.verse } : null}>
        <DecisionCard
          item={item}
          resolved={resolved}
          time={timeOfDay(item.createdAt)}
          status={status}
          resolutionTime={at ? clock(at, new Date()) : undefined}
          viewer={viewer}
          env={decisionEnv}
          demoPrepared={demo && item.event?.decision ? demo.prepared?.[item.event.decision.id] : undefined}
          onRun={canRun ? (optionId, event, input, second) => runDecision(item, optionId, event, input, second) : undefined}
          onOpenEditor={openEditorAt}
        />
        </CiteScope.Provider>
      );
    },
    [statuses, resolutionAt, demo, session, viewer, decisionEnv, runDecision, openEditorAt, launchCtx],
  );

  const pmRepo = useMemo(() => ({ owner: pmOrg || "demo-pm-sandbox", repo: PM_REPO_NAME }), [pmOrg]);

  const deliver = useCallback(
    async (item: ThreadItem) => {
      try {
        const comment =
          demo || !session
            ? await new Promise<{ id: number; body: string; created_at: string; user: { login: string } }>(
                (resolve) =>
                  window.setTimeout(
                    () =>
                      resolve({
                        id: Date.now(),
                        body: item.text,
                        created_at: new Date().toISOString(),
                        user: { login: username || "tú" },
                      }),
                    700,
                  ),
              )
            : await postThreadReply(session, pmOrg, issueNumber, item.text);
        const real = commentToItem(comment, "issue", pmRepo);
        writePending(updateLocal(readPending(), issueNumber, item.key, { pending: undefined, reconcileKey: real.key }));
        setSources((prev) =>
          prev.map((s) => (s.kind === "issue" ? { ...s, items: [...s.items, real] } : s)),
        );
      } catch {
        writePending(updateLocal(readPending(), issueNumber, item.key, { pending: "error" }));
      }
      refreshLocal();
    },
    [demo, session, pmOrg, issueNumber, username, pmRepo, readPending, writePending, refreshLocal],
  );

  const send = useCallback(
    (text: string) => {
      const body = sanitizeMentions(text.trim(), participants);
      if (!body) return;
      const item: ThreadItem = {
        key: `local:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
        source: "local",
        id: 0,
        createdAt: new Date().toISOString(),
        author: username,
        kind: "humano",
        text: body,
        pending: "enviando",
      };
      writePending(pushLocal(readPending(), issueNumber, item));
      refreshLocal();
      void deliver(item);
      requestAnimationFrame(() => logRef.current?.lastElementChild?.scrollIntoView({ block: "end" }));
    },
    [participants, username, issueNumber, readPending, writePending, refreshLocal, deliver],
  );

  const retrySend = useCallback(
    (item: ThreadItem) => {
      writePending(updateLocal(readPending(), issueNumber, item.key, { pending: "enviando" }));
      refreshLocal();
      void deliver({ ...item, pending: "enviando" });
    },
    [issueNumber, readPending, writePending, refreshLocal, deliver],
  );

  const discard = useCallback(
    (item: ThreadItem) => {
      writePending(removeLocal(readPending(), issueNumber, item.key));
      refreshLocal();
    },
    [issueNumber, readPending, writePending, refreshLocal],
  );

  /** The messages of each point of a tuning task in one card, at its latest message (`conversationTopics.ts`). */
  const rows = useMemo(() => groupTopics(visible), [visible]);

  const firstUnreadKey = useMemo(() => {
    const snap = readSnapshot.current;
    if (!snap || demo) return "";
    const read = snap.threads[String(issueNumber)];
    const me = username.toLowerCase();
    const hit = visible.find((item) => {
      if (!item.id || itemCausedBy(item).toLowerCase() === me) return false;
      const source = item.source === "issue" ? "pm" : item.source === "pr" ? "pr" : null;
      return source ? item.id > (read?.[source] ?? 0) : false;
    });
    return snap.seeded && hit ? hit.key : "";
  }, [visible, issueNumber, username, demo]);

  useEffect(() => {
    if (load.status !== "ready") return;
    const log = logRef.current;
    if (!log) return;
    const target = firstUnreadKey ? log.querySelector(`[data-key="${CSS.escape(firstUnreadKey)}"]`) : null;
    if (target) target.scrollIntoView({ block: "center" });
    else log.lastElementChild?.scrollIntoView({ block: "end" });
  }, [load.status, firstUnreadKey]);

  const retry = useCallback(async () => {
    if (!session || !issue) return;
    setRetrying(true);
    try {
      setSources(await retryThreadSources(session, pmOrg, issue, sources));
    } finally {
      setRetrying(false);
    }
  }, [session, pmOrg, issue, sources]);

  const now = new Date();
  const failed = sources.filter((s) => s.status === "error");
  // The book in words ("3 Juan 1:5–8 · TPL"), as the tools name the same passage: a subtarea's title carries its code.
  // And by its task, as its card and its notices call it: the title alone ends in the resources of the task
  // («Judas 1:1–25 · Notas y Academia»), or in «Lote».
  const rawTitle = header?.title || issue?.title || `Subtarea #${issueNumber}`;
  const title = issue ? subtaskName({ ...issue, title: rawTitle }, language) : threadTitle(rawTitle, language);
  // What the button says is the step's own word («Revisar», «Traducir»), as on the task: «Abrir editor» named a
  // review an editor.
  const stepButton = toolStep?.actionLabel ? localized(toolStep.actionLabel, toolStep.actionLabels, language) : "";
  const doorUrl = issue?.html_url || door43IssueUrl(session, pmOrg, issueNumber);
  const taskLabel = header?.taskLabel ? localizeName(header.taskLabel, language) : "";
  const subline = [
    // Not twice: the title names the task now.
    taskLabel && !title.includes(taskLabel) ? taskLabel : "",
    // A delivered subtarea has no step in hand: naming one sent whoever read it to do it again.
    header?.step && issue?.state !== "closed" ? t("cv.step").replace("{name}", localizeName(header.step.name, language)) : "",
    header?.assignees.length ? header.assignees.map(assigneeName).join(", ") : "",
  ].filter(Boolean);

  const showAside = siblings.length > 1;
  const canShowPassage = Boolean(!demo && session && board && launchCtx && hasPassage(launchCtx));

  // A decision of the team (a proposal, an objection) lives in a subtarea of its own, and is opened from a notice
  // by people who were not in the task it came from: what verse it is about, what the verse says and which task
  // it came out of are said over the conversation, with the way to that task.
  const origin = (() => {
    for (const item of timeline) {
      const decision = item.event ? alineacionDecisionData(item.event) : null;
      if (!decision?.parentIssue || decision.parentIssue === issueNumber) continue;
      const parent = siblings.find((row) => row.number === decision.parentIssue);
      return { issue: decision.parentIssue, ref: `${bookLabel(decision.book, language)} ${decision.chapter}:${decision.verse}`, text: decision.oldText, task: parent ? threadTitle(parent.title, language) : t("cv.originTask").replace("{n}", String(decision.parentIssue)) };
    }
    return null;
  })();

  return (
    <div className={showAside ? "chat-layout chat-layout--split" : "chat-layout"}>
      {showAside ? (
        <nav className="chat-aside" aria-label={t("cv.myConversations")}>
          {/* The column runs down the page; its list stays in view while a long conversation scrolls. */}
          <div className="chat-aside__list">
          {siblings.map((row) => (
            <button
              key={row.number}
              type="button"
              className="chat-aside__row"
              aria-current={row.number === issueNumber ? "page" : undefined}
              onClick={() => onOpenThread(row.number)}
            >
              {hasUnread(cursor, row.number) && row.number !== issueNumber ? (
                <span className="hub-queue-item__dot" role="img" aria-label={t("cv.unreadAria")} />
              ) : null}
              <span className="chat-aside__label">{threadTitle(row.title, language)}</span>
            </button>
          ))}
          </div>
        </nav>
      ) : null}

      <div className="chat-main">
        <header className="chat-header">
          <div className="chat-header__row">
            <button type="button" className="chat-back" onClick={onBack} aria-label={t(backToList ? "pl.backAria" : "cv.backToMy")}>
              <ArrowLeft aria-hidden className="size-4" />
              <span className="chat-back__label">{t(backToList ? "pl.back" : "nav.myTasks")}</span>
            </button>
            {/* The name and what it belongs to, one block beside the way back: the same short header the tools have. */}
            <div className="chat-header__name">
              <h1 className="chat-header__title">{title}</h1>
              {subline.length ? <p className="chat-header__sub">{subline.join(" · ")}</p> : null}
            </div>
            <div className="chat-header__actions">
              {solver && launchCtx ? (
                solver.kind === "url" || solver.openMode === "external" ? (
                  solverBlock ? null : (
                    <a
                      className="btn chat-header__solver"
                      data-size="sm"
                      data-variant="default"
                      href={resolveSolverLaunchUrl(solver, launchCtx)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`${solver.name} · ${launchCtx.book} ${launchCtx.ref}`}
                    >
                      {stepButton || loc(solverActionLabel(solver))}
                    </a>
                  )
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    className="chat-header__solver"
                    disabled={Boolean(solverBlock)}
                    title={`${solver.name} · ${launchCtx.book} ${launchCtx.ref}`}
                    onClick={() => openLaunch(solver, launchCtx)}
                  >
                    {stepButton || loc(solverActionLabel(solver))}
                  </Button>
                )
              ) : null}
              {load.status === "ready" || load.status === "error" ? (
                <div className="chat-more">
                  <button
                    type="button"
                    className="chat-icon-btn"
                    aria-label={t("cv.moreOptions")}
                    aria-expanded={moreOpen}
                    onClick={() => setMoreOpen((v) => !v)}
                  >
                    <MoreHorizontal aria-hidden className="size-4" />
                  </button>
                  {moreOpen ? (
                    <div className="chat-more__menu" role="menu">
                      {!demo ? (
                        <a role="menuitem" href={doorUrl} target="_blank" rel="noreferrer" onClick={() => setMoreOpen(false)}>
                          {t("cv.openDoor43n").replace("{n}", String(issueNumber))}
                        </a>
                      ) : null}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          void navigator.clipboard?.writeText(window.location.href);
                          announce(t("cv.linkCopied"));
                          setMoreOpen(false);
                        }}
                      >
                        {t("cv.copyLink")}
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
          {solverBlock ? <p className="chat-header__sub">{loc(solverBlock)}</p> : null}
          {demo ? (
            <p className="chat-header__sub">{demo.notice || t("cv.demoNotice")}</p>
          ) : null}
          {demo?.toolbar ?? null}
        </header>
        {/* Where the conversation comes from and its passage scroll with it: pinned in the header, on a phone they
            took 311 px of the 812 and left a few lines to read the decision in. */}
        {origin || canShowPassage ? (
          <div className="chat-context">
          {origin ? (
            <div className="chat-origin">
              <p className="chat-origin__where">{t("cv.origin").replace("{ref}", origin.ref).replace("{task}", origin.task)}</p>
              {origin.text ? <blockquote className="chat-origin__text">{origin.text}</blockquote> : null}
              <button type="button" className="af-link chat-origin__open" onClick={() => onOpenThread(origin.issue)}>
                {t("cv.openOrigin")}
              </button>
            </div>
          ) : null}
          {canShowPassage ? (
            <button type="button" className="af-link chat-origin__open" aria-expanded={passageOpen} onClick={() => setPassageOpen((open) => !open)}>
              {t(passageOpen ? "cv.hidePassage" : "cv.seePassage")}
            </button>
          ) : null}
          {canShowPassage && passageOpen && session && board && launchCtx ? (
            <div className="chat-passage">
              <PassageContext session={session} ctx={launchCtx} board={board} />
            </div>
          ) : null}
          </div>
        ) : null}

        {/* A delivered subtarea: what the later phases changed in its passage, one touch away. */}
        {!demo && session && board && issue?.state === "closed" && issueTaskId(issue) ? (
          <SubtaskChangesPanel session={session} pmOrg={pmOrg} lang={lang} contentOrg={contentOrg} board={board} issue={issue} />
        ) : null}

        {load.status === "loading" ? (
          <div className="chat-log" aria-busy="true" aria-label={t("cv.loadingAria")}>
            <div className="chat-skeleton chat-skeleton--other" />
            <div className="chat-skeleton chat-skeleton--mine" />
            <div className="chat-skeleton chat-skeleton--other" />
          </div>
        ) : null}

        {load.status === "missing" ? (
          <div className="chat-state">
            <p className="chat-state__title">{t("cv.missingTitle").replace("{n}", String(issueNumber)).replace("{org}", pmOrg)}</p>
            <p className="chat-state__body">{t("cv.missingBody")}</p>
            <Button type="button" variant="outline" onClick={onBack}>
              {t("cv.backToMy")}
            </Button>
          </div>
        ) : null}

        {load.status === "forbidden" ? (
          <div className="chat-state">
            <p className="chat-state__title">{t("cv.forbiddenTitle")}</p>
            <p className="chat-state__body">{t("cv.forbiddenBody")}</p>
            <Button type="button" variant="outline" onClick={onBack}>
              {t("cv.backToMy")}
            </Button>
          </div>
        ) : null}

        {load.status === "error" ? (
          <div className="chat-state">
            <p className="chat-state__title">{t("cv.errorTitle")}</p>
            <p className="chat-state__body">{load.message}</p>
            <div className="chat-state__actions">
              <Button type="button" onClick={() => setReloadTick((n) => n + 1)}>
                {t("cv.retry")}
              </Button>
              <a className="btn" data-size="default" data-variant="outline" href={doorUrl} target="_blank" rel="noreferrer">
                {t("cv.openDoor43")}
              </a>
            </div>
          </div>
        ) : null}

        {load.status === "ready" ? (
          <div ref={logRef} className="chat-log" role="log" aria-live="polite" aria-label={t("cv.messagesAria")}>
            {!visible.length && !failed.length ? (
              <div className="chat-state chat-state--inline">
                <p className="chat-state__title">{t("cv.noMessagesTitle")}</p>
                <p className="chat-state__body">{t("cv.noMessagesBody")}</p>
              </div>
            ) : null}
            {rows.map((row, index) => {
              const at = anchorOf(row);
              const before = index > 0 ? anchorOf(rows[index - 1]!) : "";
              const day = at && dayKey(at) !== dayKey(before) ? dayLabel(at, now) : "";
              if (row.kind === "topic") {
                return (
                  <TopicCard
                    key={row.key}
                    row={row}
                    me={username}
                    day={day}
                    now={now}
                    unreadKey={firstUnreadKey}
                    placeTexts={placeTexts}
                    onOpenPlace={openPlace}
                  />
                );
              }
              const item = row.item;
              const prevRow = rows[index - 1];
              return (
                <TimelineRow
                  key={item.key}
                  item={item}
                  prev={prevRow?.kind === "item" ? prevRow.item : undefined}
                  me={username}
                  day={day}
                  showNewDivider={item.key === firstUnreadKey}
                  onRetry={() => retrySend(item)}
                  onDiscard={() => discard(item)}
                  renderDecision={renderDecision}
                  placeTexts={placeTexts}
                  onOpenPlace={openPlace}
                  resolved={item.source === "pr" && resolvedComments.has(item.id)}
                />
              );
            })}
            {failed.map((source) => (
              <p key={source.kind} className="chat-system chat-system--error">
                {t("cv.failedLoad").replace("{what}", t(SOURCE_LABEL[source.kind] ?? "cv.srcOther"))} ·{" "}
                <button type="button" className="chat-link" disabled={retrying} onClick={() => void retry()}>
                  {retrying ? t("cv.retrying") : t("cv.retry")}
                </button>
              </p>
            ))}
          </div>
        ) : null}

        {load.status === "ready" || load.status === "loading" ? (
          <Composer
            draftKey={
              !demo && session && pmOrg
                ? `tas-chat-draft:${session.host.replace(/^https?:\/\//, "")}:${session.username.toLowerCase()}:${pmOrg.toLowerCase()}:${issueNumber}`
                : `tas-chat-draft:demo:${issueNumber}`
            }
            ready={load.status === "ready"}
            participants={participants}
            cites={cites}
            onSend={send}
          />
        ) : null}
      </div>
    </div>
  );
}

function readDraft(key: string): string {
  try {
    return sessionStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeDraft(key: string, value: string): void {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    /* best-effort */
  }
}

const MAX_COMPOSER_LINES = 6;

function Composer({
  draftKey,
  ready,
  participants,
  cites,
  onSend,
}: {
  draftKey: string;
  ready: boolean;
  participants: string[];
  cites: CiteTarget[];
  onSend: (text: string) => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState(() => readDraft(draftKey));
  const [caret, setCaret] = useState(0);
  const [citeOpen, setCiteOpen] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const coarse = useMemo(
    () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches,
    [],
  );

  useEffect(() => writeDraft(draftKey, draft), [draftKey, draft]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    const line = parseFloat(getComputedStyle(el).lineHeight) || 20;
    const max = line * MAX_COMPOSER_LINES + 16;
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
  }, [draft]);

  // Where the writing goes on once a name was put in: set when the box already has the new text.
  const caretAfter = useRef<number | null>(null);
  useLayoutEffect(() => {
    const pos = caretAfter.current;
    if (pos === null) return;
    caretAfter.current = null;
    ref.current?.setSelectionRange(pos, pos);
  }, [draft]);

  const mention = activeMention(draft, caret);
  const suggestions = mention
    ? participants.filter((p) => p.toLowerCase().startsWith(mention.query.toLowerCase())).slice(0, 5)
    : [];

  function submit() {
    if (!ready || !draft.trim()) return;
    onSend(draft);
    setDraft("");
    setCiteOpen(false);
  }

  function pickMention(login: string) {
    if (!mention) return;
    const next = `${draft.slice(0, mention.start)}@${login} ${draft.slice(caret)}`;
    const pos = mention.start + login.length + 2;
    // The writing goes on after the name, with the keyboard where it was. The box was given back its place a frame
    // later, out of the touch: a phone does not bring the keyboard back for that, and a page that is not in sight
    // never runs the frame, which left the next words before the name.
    caretAfter.current = pos;
    setDraft(next);
    setCaret(pos);
    ref.current?.focus();
  }

  function pickCite(target: CiteTarget) {
    setDraft((prev) => insertQuote(prev, quoteVerse(target.ref, target.text)));
    setCiteOpen(false);
    ref.current?.focus();
  }

  return (
    <div className="chat-composer">
      {suggestions.length ? (
        <div className="chat-composer__menu" role="listbox" aria-label={t("cv.mention")}>
          {suggestions.map((login) => (
            <button key={login} type="button" role="option" aria-selected="false" onMouseDown={(e) => e.preventDefault()} onClick={() => pickMention(login)}>
              @{login}
            </button>
          ))}
        </div>
      ) : null}
      {citeOpen && cites.length ? (
        <div className="chat-composer__menu" role="listbox" aria-label={t("cv.quote")}>
          {cites.map((target) => (
            <button key={target.id} type="button" role="option" aria-selected="false" onMouseDown={(e) => e.preventDefault()} onClick={() => pickCite(target)}>
              <strong>{target.ref}</strong> <span className="chat-composer__cite-text">{target.text}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="chat-composer__row">
        <div className="chat-composer__field">
          <textarea
            ref={ref}
            className="chat-composer__input"
            rows={1}
            placeholder={t("cv.placeholder")}
            aria-label={t("cv.messageAria")}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setCaret(e.target.selectionStart ?? e.target.value.length);
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !coarse && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (suggestions.length) pickMention(suggestions[0]!);
                else submit();
              }
            }}
          />
          {cites.length ? (
            <button
              type="button"
              className="chat-composer__cite"
              aria-expanded={citeOpen}
              aria-label={t("cv.quote")}
              title={t("cv.quoteTitle")}
              onClick={() => setCiteOpen((v) => !v)}
            >
              <TextQuote aria-hidden className="size-4" />
              <span className="chat-composer__cite-label">{t("cv.quote")}</span>
            </button>
          ) : null}
        </div>
        <button
          type="button"
          className="chat-composer__send"
          aria-label={t("cv.send")}
          title={t("cv.send")}
          disabled={!ready || !draft.trim()}
          onClick={submit}
        >
          <SendHorizontal aria-hidden className="size-5" />
        </button>
      </div>
      {!ready ? <p className="chat-composer__hint">{t("cv.loadingHint")}</p> : null}
    </div>
  );
}

/** When a row of the conversation was said: a card of a point, by its latest message. */
function anchorOf(row: TopicRow<ThreadItem>): string {
  return (row.kind === "topic" ? row.entries[row.entries.length - 1]!.item.createdAt : row.item.createdAt) ?? "";
}

/** A card shows its first message, which says the point, and its last ones; those between are folded. */
const TOPIC_SHOWN = 4;

/**
 * One point of a tuning task (a note of a verse and the words it marks) with everything said about it: the point
 * once at its head, then who said what, and the agreements in one line. Each message said the note and the words
 * again, and the people named, before what was said (12 November).
 */
function TopicCard({
  row,
  me,
  day,
  now,
  unreadKey,
  placeTexts,
  onOpenPlace,
}: {
  row: Extract<TopicRow<ThreadItem>, { kind: "topic" }>;
  me: string;
  day: string;
  now: Date;
  unreadKey: string;
  placeTexts: Record<string, string>;
  onOpenPlace?: (ref: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // Agreements one after the other are one line: «AnerG y Keneramk están de acuerdo».
  type Line = { kind: "said"; entry: (typeof row.entries)[number] } | { kind: "agree"; entries: typeof row.entries };
  const lines: Line[] = [];
  for (const entry of row.entries) {
    const last = lines[lines.length - 1];
    if (entry.agree && last?.kind === "agree") last.entries.push(entry);
    else lines.push(entry.agree ? { kind: "agree", entries: [entry] } : { kind: "said", entry });
  }
  const folded = !open && lines.length > TOPIC_SHOWN ? lines.length - TOPIC_SHOWN : 0;
  const shown = folded ? [lines[0]!, ...lines.slice(lines.length - (TOPIC_SHOWN - 1))] : lines;
  const lastDay = dayKey(anchorOf(row));
  const who = (login: string) => (login.toLowerCase() === me.toLowerCase() ? t("cv.you") : login);
  const when = (iso: string | undefined) =>
    iso ? (
      <time dateTime={iso} title={fullStamp(iso)}>
        {dayKey(iso) !== lastDay ? `${dayLabel(iso, now)} · ` : ""}
        {timeOfDay(iso)}
      </time>
    ) : null;
  const said = placeTexts[row.ref];
  const head = (
    <>
      <span className="chat-topic__ref">{placeName(row.place)}</span>
      {row.title ? <span className="chat-topic__title">{row.title}</span> : null}
      {row.phrase ? <span className="chat-topic__phrase">«{row.phrase}»</span> : null}
      {!row.title && !row.phrase && said ? <span className="chat-topic__phrase">{said}</span> : null}
    </>
  );
  const isNew = row.entries.some((entry) => entry.item.key === unreadKey);
  return (
    <>
      {day ? (
        <div className="chat-day" role="separator">
          <span>{day}</span>
        </div>
      ) : null}
      {isNew ? (
        <div className="chat-new-divider" role="separator">
          <span>{t("cv.newDivider")}</span>
        </div>
      ) : null}
      <section className="chat-topic" data-key={row.key} aria-label={[placeName(row.place), row.title, row.phrase].filter(Boolean).join(" · ")}>
        {onOpenPlace ? (
          <button type="button" className="chat-topic__head" title={t("cv.openPlace")} onClick={() => onOpenPlace(row.ref)}>
            {head}
          </button>
        ) : (
          <div className="chat-topic__head">{head}</div>
        )}
        <ol className="chat-topic__lines">
          {shown.map((line, i) => (
            <li
              key={line.kind === "said" ? line.entry.item.key : line.entries[0]!.item.key}
              className={line.kind === "agree" ? "chat-topic__line chat-topic__line--agree" : "chat-topic__line"}
              data-key={line.kind === "said" ? line.entry.item.key : line.entries[0]!.item.key}
            >
              {line.kind === "said" ? (
                <>
                  <p className="chat-topic__who">
                    <b>{who(line.entry.item.author)}</b> {when(line.entry.item.createdAt)}
                  </p>
                  <div className="chat-topic__body">
                    <MessageText text={line.entry.body} />
                  </div>
                </>
              ) : (
                <p className="chat-topic__agree">
                  <span aria-hidden>✓</span>{" "}
                  {t(new Set(line.entries.map((entry) => entry.item.author.toLowerCase())).size > 1 ? "cv.agreeMany" : "cv.agreeOne").replace(
                    "{who}",
                    joinNames([...new Map(line.entries.map((entry) => [entry.item.author.toLowerCase(), who(entry.item.author)])).values()], t("cv.and")),
                  )}{" "}
                  {when(line.entries[line.entries.length - 1]!.item.createdAt)}
                </p>
              )}
              {i === 0 && folded ? (
                <button type="button" className="chat-link chat-topic__more" onClick={() => setOpen(true)}>
                  {t(folded === 1 ? "cv.topicMoreOne" : "cv.topicMore").replace("{n}", String(folded))}
                </button>
              ) : null}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

/** «Ana», «Ana y Bea», «Ana, Bea y Carla». */
function joinNames(names: string[], and: string): string {
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} ${and} ${names[names.length - 1]}` : (names[0] ?? "");
}

function TimelineRow({
  item,
  prev,
  me,
  day,
  showNewDivider,
  onRetry,
  onDiscard,
  renderDecision,
  placeTexts,
  onOpenPlace,
  resolved,
}: {
  item: ThreadItem;
  prev?: ThreadItem;
  me: string;
  /** Day label when this row starts a new day ("Hoy", "Ayer", "12 de septiembre"). */
  day: string;
  showNewDivider: boolean;
  onRetry: () => void;
  onDiscard: () => void;
  renderDecision: (item: ThreadItem, resolved: ResolvedChatEvent) => ReactNode;
  /** What each place of the draft says, by the name a comment is filed under. */
  placeTexts: Record<string, string>;
  onOpenPlace?: (ref: string) => void;
  /** A comment of the review that was given as resolved. */
  resolved?: boolean;
}) {
  const t = useT();
  const language = useUiLanguage();
  const withNames = useNamedMentions(item.kind !== "humano" && item.event ? [resolveChatEvent(item.event).title] : []);
  const breaks = Boolean(day) || showNewDivider;
  const dividers = (
    <>
      {day ? (
        <div className="chat-day" role="separator">
          <span>{day}</span>
        </div>
      ) : null}
      {showNewDivider ? (
        <div className="chat-new-divider" role="separator">
          <span>{t("cv.newDivider")}</span>
        </div>
      ) : null}
    </>
  );

  if (item.kind !== "humano" && item.event) {
    const resolved = resolveChatEvent(item.event);
    if (resolved.render === "decision") {
      return (
        <>
          {dividers}
          {renderDecision(item, resolved)}
        </>
      );
    }
    // A person's words that Taller quotes go inside code in Door43 (`inert`); here they read as the quote they are.
    const title = item.event.type === "saved" ? t("cv.savedWork") : withNames(localizeThread(resolved.title, language)).replace(/`([^`\n]*)`/g, "$1");
    // Not again whoever the line starts with, nor anybody for what the app posted by itself (`systemLineWho`).
    const named = systemLineWho(item, resolved.title, me);
    const who = typeof named === "string" ? named : "app" in named ? appName(language) : t("cv.you");
    const label =
      item.count && item.count > 1 ? t("cv.nTimes").replace("{title}", title).replace("{n}", String(item.count)) : title;
    return (
      <>
        {dividers}
        <p
          className="chat-system"
          data-key={item.key}
          data-run={!breaks && isSystemLine(prev) ? "cont" : undefined}
        >
          <span>{label}</span>
          {who ? <span className="chat-system__who"> · {who}</span> : null}
          {item.createdAt ? (
            <>
              {" · "}
              <time dateTime={item.createdAt} title={fullStamp(item.createdAt)}>
                {timeOfDay(item.createdAt)}
              </time>
            </>
          ) : null}
        </p>
      </>
    );
  }

  const mine = item.author.toLowerCase() === me.toLowerCase() && Boolean(me);
  const sameAuthor = !breaks && prev?.kind === "humano" && prev.author === item.author;
  // A comment made on a place of the draft: the place in words and what it says, then what was said about it.
  const placed = placedMessage(item.text);
  const said = placed ? placeTexts[placed.ref] : undefined;
  const quoted = placed ? (
    <>
      <span className="chat-place__name">{placeName(placed.place)}</span>
      {said ? <span className="chat-place__text">{said}</span> : null}
    </>
  ) : null;
  return (
    <>
      {dividers}
      <div
        className={mine ? "chat-msg chat-msg--mine" : "chat-msg"}
        data-key={item.key}
        data-pending={item.pending ?? undefined}
        data-group={sameAuthor ? "cont" : "first"}
      >
        {!mine ? (
          // The face of whoever wrote, when the organization keeps their photo; their initials otherwise.
          <span className="chat-avatar chat-avatar--face" aria-hidden data-hidden={sameAuthor ? "true" : "false"}>
            <PersonPhoto login={item.author} size="sm" />
          </span>
        ) : null}
        <div className="chat-msg__col">
          <div className="chat-bubble">
            {!mine && !sameAuthor ? <span className="chat-msg__author">{item.author}</span> : null}
            <div className="chat-bubble__body">
              <div className="chat-bubble__text">
                {placed && onOpenPlace ? (
                  <button type="button" className="chat-place" title={t("cv.openPlace")} onClick={() => onOpenPlace(placed.ref)}>
                    {quoted}
                  </button>
                ) : placed ? (
                  <div className="chat-place">{quoted}</div>
                ) : null}
                <MessageText text={placed ? withoutNamed(placed.text) : item.text} />
              </div>
              <span className="chat-bubble__meta">
                {item.pending === "enviando" ? t("cv.sending") : null}
                {item.pending === "error" ? <span className="chat-msg__error">{t("cv.notSent")}</span> : null}
                {resolved ? <span className="chat-msg__done">✓ {t("rv.resolved")}</span> : null}
                {item.createdAt && !item.pending ? (
                  <time dateTime={item.createdAt} title={fullStamp(item.createdAt)}>
                    {timeOfDay(item.createdAt)}
                  </time>
                ) : null}
              </span>
            </div>
          </div>
          {item.pending === "error" ? (
            <span className="chat-msg__meta">
              <button type="button" className="chat-link chat-msg__action" onClick={onRetry}>
                {t("cv.retry")}
              </button>
              <button type="button" className="chat-link chat-msg__action" onClick={onDiscard}>
                {t("cv.discard")}
              </button>
            </span>
          ) : null}
        </div>
      </div>
    </>
  );
}

/** Minimal markdown: `>` quotes, **bold**, links. Never raw HTML. */
function MessageText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <>
      {blocks.map((block, i) => {
        const lines = block.split("\n");
        if (lines.every((l) => /^\s*>/.test(l))) {
          return (
            <blockquote key={i} className="chat-quote">
              {lines.map((l, j) => (
                <span key={j} className="block">
                  <Inline text={l.replace(/^\s*>\s?/, "")} />
                </span>
              ))}
            </blockquote>
          );
        }
        return (
          <p key={i} className="chat-bubble__p">
            {lines.map((l, j) => (
              <span key={j} className="block">
                <Inline text={l} />
              </span>
            ))}
          </p>
        );
      })}
    </>
  );
}

function Inline({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  // Bold, a link written out, or the number of another thread ("#82"): a decision opened from this task, the task a
  // decision belongs to. The number is the way there, so it is one, inside the app.
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|#(\d+)\b/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    // "#12" inside a word or an address ("a#12", "page#12") is not a thread.
    if (m[4] && m.index > 0 && /[\w/&]/.test(text[m.index - 1]!)) continue;
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1]) parts.push(<strong key={m.index}>{m[1]}</strong>);
    else if (m[4])
      parts.push(
        <a key={m.index} href={`#/mis-tareas/${m[4]}`} className="chat-link">
          #{m[4]}
        </a>,
      );
    else
      parts.push(
        <a key={m.index} href={m[3]} target="_blank" rel="noreferrer" className="chat-link">
          {m[2]}
        </a>,
      );
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}
