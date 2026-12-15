import { Check, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { GtSession } from "../dcs/auth";
import { keptWork, refreshMyWork } from "../dcs/myWork";
import { bookLabel } from "../domain/books";
import { keepShowDone, keptShowDone, monthDays, monthOfDays, myWork, stepMonth, workIn, workShown, workTotals, type KeptWork, type WorkMonth, type WorkEntry, type WorkRow, type WorkTotals, type WorkList, type WorkPeriod } from "../domain/myWork";
import { subtaskName } from "../domain/noticeText";
import type { ReadCursorDoc } from "../domain/readCursor";
import { useWorkCards } from "./useWorkCards";
import { retakeUnopened } from "../dcs/retakeDraft";
import { saveOnceSteps } from "../dcs/listStepActions";
import { explainError } from "../dcs/userError";
import type { WorkCard } from "./useWorkCards";
import { GROUP_ORDER, handInAfterRead, handInOnArrival, nextPassage, type BoardCard } from "../domain/myTasksBoard";
import { takeReturnTo } from "../domain/returnTo";
import { getPmIssue } from "../dcs/portionPr";
import { StageWindow } from "./StageWindow";
import { cardPlace } from "./TaskCard";
import { parsePortionPrMarker } from "../domain/portionPr";
import { readersOfMyDraft, reviewedStepId } from "../domain/stepClaim";
import { parseTaskProgressMarker } from "../domain/taskProgress";
import type { DcsIssue } from "@ip-lms/dcs-client";
import type { TaskStep } from "../domain/types";
import { markGuideSeen, taskGuideKeys } from "../guide";
import { useUiLanguage } from "../i18n/language";
import { useT, type MessageKey } from "../i18n/messages";
import { ConfirmDialog } from "./ConfirmDialog";
import { useColumns } from "./MyTasksBoard";
import { cardStep, handInCard, introStepOf, markStarted, openTaskTool, takeIfFree } from "./openFromCard";
import { TaskIntro } from "./TaskIntro";

/**
 * «Mi trabajo» (Abel, 1 December 2026): this week, then what the person did in three lists with their count, by book,
 * the newest first: «Mías», «De otros» and «Grupales». Filtered by dates. Nothing here is to be done, so
 * nothing is filled: what is still open opens from here as its card in «Mis tareas» does. No streaks, points or
 * comparisons.
 */
const LISTS: { id: WorkList; title: MessageKey; empty: MessageKey; hint?: MessageKey }[] = [
  { id: "mine", title: "mw.mine", empty: "mw.emptyMine" },
  { id: "tookPart", title: "mw.tookPart", empty: "mw.emptyTookPart" },
  { id: "group", title: "mw.group", empty: "mw.emptyGroup", hint: "mw.groupHint" },
];

const PERIODS: { kind: WorkPeriod["kind"]; label: MessageKey }[] = [
  { kind: "all", label: "mw.periodAll" },
  { kind: "week", label: "mw.periodWeek" },
  { kind: "month", label: "mw.periodMonth" },
  { kind: "days", label: "mw.periodDays" },
];

/** The table of numbers: its rows (how the work stands) and columns (the whole count, then whose it is). */
const TOTAL_ROWS = [
  ["open", "mw.sumOpen"],
  ["closed", "mw.sumClosed"],
  ["all", "mw.sumAll"],
] as const;
const TOTAL_COLUMNS = [
  ["all", "mw.sumAll"],
  ["mine", "mw.sumMine"],
  ["tookPart", "mw.sumOthers"],
  ["group", "mw.sumGroup"],
] as const;

/**
 * On a narrow screen the table is turned (Abel, 1 December: five columns «no se ve muy bien» at 375 px): open,
 * finished and the total across, whose it is down, with the total last. The same numbers, three columns.
 */
const NARROW_ROWS = [...TOTAL_COLUMNS.slice(1), TOTAL_COLUMNS[0]] as const;
const NARROW = "(max-width: 639px)";

/** The month before this one: what «Elegir fechas» offers first, as this one is «Este mes». */
function lastMonth(): WorkMonth {
  const now = new Date();
  return stepMonth({ year: now.getFullYear(), month: now.getMonth() }, -1, now);
}

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(NARROW).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(NARROW);
    const on = () => setNarrow(media.matches);
    on();
    media.addEventListener("change", on);
    return () => media.removeEventListener("change", on);
  }, []);
  return narrow;
}

/** A list shows this many cards, and the rest on request. */
const SHOWN = 6;

type Props = {
  session: GtSession;
  pmOrg: string;
  /** The space's language and content organization, to read the cards of «Mis tareas» as that screen does. */
  lang: string;
  contentOrg: string;
  cursor: ReadCursorDoc;
  /** Said to screen readers, as «Mis tareas» says what it opens or hands in. */
  announce: (message: string) => void;
  /** The person acted on a task's card: its notices are not to tell it again (#84). */
  onTaskTouched?: (issue: number) => void;
  /** Opens the conversation of a task. */
  onOpenThread: (issue: number) => void;
  /** Opens a list of proposals to the text (`proposalList.ts`), which opens there instead of a tool. */
  onOpenProposals: (issue: number) => void;
};

export function MyWorkView({ session, pmOrg, lang: spaceLang, contentOrg, cursor, announce, onTaskTouched, onOpenThread, onOpenProposals }: Props) {
  const t = useT();
  const language = useUiLanguage();
  const wide = useColumns();
  const narrow = useNarrow();
  const [kept, setKept] = useState<KeptWork | undefined>(() => keptWork(session, pmOrg));
  const [state, setState] = useState<"reading" | "ready" | "failed">("reading");
  const [attempt, setAttempt] = useState(0);
  const [period, setPeriod] = useState<WorkPeriod>({ kind: "all" });
  // The month offered on «Elegir fechas»: the one before this (this one is «Este mes»), until the person moves it.
  const [shownMonth, setShownMonth] = useState<WorkMonth>(lastMonth);
  const [open, setOpen] = useState<Set<WorkList>>(() => new Set());
  const [whole, setWhole] = useState<Set<WorkList>>(() => new Set());
  const [showDone, setShowDone] = useState(keptShowDone);

  useEffect(() => {
    let live = true;
    setKept(keptWork(session, pmOrg));
    setState("reading");
    refreshMyWork(session, pmOrg)
      .then((work) => {
        if (!live) return;
        setKept(work);
        setState("ready");
      })
      .catch(() => live && setState("failed"));
    return () => {
      live = false;
    };
    // By what the session is, not the object: the app passes a new one on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.host, session.username, session.token, pmOrg, attempt]);

  const shownEntries = useMemo(() => (kept ? workIn(kept.entries, period) : undefined), [kept, period]);
  // The lists hold what is open, and the finished only when asked; the table counts all of it.
  const work = useMemo(() => (shownEntries ? myWork(workShown(shownEntries, showDone)) : undefined), [shownEntries, showDone]);
  const totals = useMemo(() => (shownEntries ? workTotals(shownEntries) : undefined), [shownEntries]);
  const filtered = period.kind !== "all";
  const lang = language === "pt" ? "pt" : "es";

  const date = (at: string) => {
    const d = new Date(at);
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return d.toLocaleDateString(language, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
  };

  /**
   * The name without its book, which is the title above it, nor its phase, which the task already says (as the cards
   * of «Mis tareas» do with one team): «Traducir TPL · capítulo 3».
   */
  const nameOf = (entry: WorkEntry) => {
    const body = entry.body.replace(/^- Fase: .*$/m, "");
    const full = subtaskName({ number: entry.number, title: entry.title, body, milestone: entry.milestone ? { title: entry.milestone } : null, labels: entry.labels.map((name) => ({ name })) }, lang);
    const book = entry.projectId ? bookLabel(entry.projectId, lang) : "";
    if (!book || !full.startsWith(book)) return full;
    const [first = "", ...rest] = full.slice(book.length).replace(/^\s*·?\s*/, "").split(" · ");
    if (!rest.length) return full;
    if (!/^\d/.test(first)) return [first, ...rest].join(" · ");
    return [...rest, first.includes(":") ? first : t("mw.chapter").replace("{n}", first)].join(" · ");
  };

  /** Whether it is finished or still open, in words: the colour of the card only goes along with them. */
  const stateOf = (entry: WorkEntry) => (entry.closed ? (entry.closedAt ? t("mw.finished").replace("{date}", date(entry.closedAt)) : t("mw.finishedNoDate")) : t("mw.open"));

  /** What the person did on somebody else's or the group's task, and when when it is theirs. */
  const lineOf = (entry: WorkEntry) => {
    if (entry.list === "mine") return "";
    const role = entry.role;
    if (!role) return "";
    const key = `mw.${role}${entry.list === "tookPart" ? "Of" : ""}` as MessageKey;
    const said = t(key).replace("{who}", entry.ownerName || entry.owner || "");
    return entry.dated ? `${said} · ${date(entry.at)}` : said;
  };

  // Each task still open as its card in «Mis tareas» says it: the same reading and rules (`useWorkCards`).
  const workCards = useWorkCards({ session, pmOrg, lang: spaceLang, contentOrg, cursor, again: attempt });
  /** The card whose button is at work (opening, taking back, handing in), and what was said on a card. */
  const [acting, setActing] = useState<number | null>(null);
  const [said, setSaid] = useState<{ issue: number; text: string } | null>(null);
  /**
   * Drafts found opened by a reviewer when they were to be taken back: not offered again in this visit. Read again,
   * the list could still say otherwise for a while (each book is kept a moment in memory).
   */
  const [opened, setOpened] = useState<ReadonlySet<number>>(() => new Set());
  /** The words of the way in, the arrow kept with the last word when they wrap. */
  const split = (text: string) => {
    const cut = text.lastIndexOf(" ") + 1;
    return { head: text.slice(0, cut), last: text.slice(cut) };
  };

  /** «De qué trata esta tarea», before a step is opened for the first time; and the question before handing in. */
  const [intro, setIntro] = useState<{ card: BoardCard; step: TaskStep } | null>(null);
  const [handing, setHanding] = useState<BoardCard | null>(null);
  const space = workCards ? { session, pmOrg, lang: spaceLang, contentOrg, catalog: workCards.catalog } : null;

  /**
   * Opens the tool of a card at a step, from here (Abel, 2 December 2026: it went through «Mis tareas» first), as its
   * button in «Mis tareas» does: taken first when nobody holds it and the card says «Empezar», marked as in progress
   * once open. Its «Cerrar» comes back here (`returnTo.ts`).
   */
  const openTool = async (card: BoardCard, step: TaskStep | undefined, issue: DcsIssue = card.issue) => {
    const board = card.bucket?.board;
    if (!board || !space) return;
    const n = card.issue.number;
    setActing(n);
    setSaid(null);
    try {
      if (card.action.kind === "begin" && (await takeIfFree(space, issue))) announce(t("mt.tookIssue").replace("{n}", subtaskName(issue, lang)));
      const opened = openTaskTool(space, issue, board, { step, from: "mi-trabajo" }, t, lang);
      if (opened.kind === "proposals") return onOpenProposals(n);
      announce(opened.said);
      if (!card.coordinationDue) await markStarted(space, issue);
    } catch (err) {
      setSaid({ issue: n, text: explainError(err) });
    } finally {
      setActing(null);
    }
  };

  /** What the card's button does once what the step is for was said: hands it in, with its question, or opens it. */
  const go = (card: BoardCard) => {
    // Steps done once per chapter that count here are saved with the first thing the person does on the card.
    if (card.onceSteps.length) void saveOnceSteps({ session, pmOrg, issueNumber: card.issue.number, onceSteps: card.onceSteps }).catch(() => undefined);
    if (card.action.kind === "deliver") return setHanding(card);
    void openTool(card, cardStep(card));
  };

  // Into the task to do it, as its card in «Mis tareas» does (Abel, 1 December 2026): the window on what the step is
  // for the first time, then its tool.
  const goOn = (card: BoardCard) => {
    onTaskTouched?.(card.issue.number);
    const step = workCards ? introStepOf(card, workCards.catalog, lang) : null;
    if (step) return setIntro({ card, step });
    go(card);
  };

  /**
   * Back from a tool with what it left to do (`returnTo.ts`), as «Mis tareas» does it: the author's word from the review hands the text to the group, without asking again (that was
   * the touch), once the subtarea read again says it is still hers to hand in.
   */
  const [after, setAfter] = useState<{ card?: BoardCard; title: string } | null>(null);
  // Taken as the screen opens, not once the cards are read: a reading that fails, or a person who leaves before it
  // ends, must not leave the word for «Mis tareas» to act on later by surprise. Kept in a ref across React's second
  // run of the effect in development.
  const word = useRef<ReturnType<typeof takeReturnTo> | undefined>(undefined);
  useEffect(() => {
    if (word.current === undefined) word.current = takeReturnTo("mi-trabajo");
  }, []);
  // The list read last: while it is read again after a delivery, the window still offers the passage that follows.
  const lastCards = useRef(workCards);
  if (workCards) lastCards.current = workCards;
  const loaded = Boolean(workCards);
  useEffect(() => {
    // Not read: the word is let go, not acted on minutes later after «Reintentar».
    if (workCards === null) word.current = null;
    if (!workCards) return;
    const back = word.current;
    word.current = null;
    if (!back?.then) return;
    const card = GROUP_ORDER.flatMap((group) => workCards.board[group]).find((c) => c.issue.number === back.issue);
    // A draft just finished: no window. Its entry here says how it stands, as read now (Abel, 4 December 2026: a
    // window that only said it was ready, with a way back to where the person already was).
    if (back.then === "finished") return;
    // Somebody else handed it in first (another tab, whoever coordinates): said, as «Mis tareas» says it.
    const already = () => {
      announce(t("mt.alreadyDelivered"));
      setAfter({ ...(card ? { card } : {}), title: t("mt.alreadyDelivered") });
    };
    const first = handInOnArrival(card, false);
    if (first === "already") return already();
    if (first === "skip") return;
    // Without its card (handed in meanwhile, so not among what is open), it is read only to say so.
    void getPmIssue(session, pmOrg, back.issue)
      .then(async (fresh) => {
        const now = handInAfterRead(fresh, card, session.username);
        if (now === "already") return already();
        if (now !== "deliver" || !card) return;
        const said = await handIn(card, fresh);
        if (said) setAfter({ card, title: said });
      })
      .catch((err) => setSaid({ issue: back.issue, text: explainError(err) }));
    // Once the cards are read: asking forgets the word, and re-reading after a delivery finds none.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  /**
   * Hands in what the card asked to, once the person said yes (or the subtarea just read, as its tool asked); what it
   * became is said on the card, and returned.
   */
  const handIn = async (card: BoardCard, issue: DcsIssue = card.issue): Promise<string | undefined> => {
    const board = card.bucket?.board;
    if (!board || !workCards) return undefined;
    const n = card.issue.number;
    setActing(n);
    setSaid(null);
    try {
      // Books overlap by phase: whoever coordinates is told when this delivery calls for the next book.
      const startOf = (doc: { workflowAppliedAt?: string }) => Date.parse(doc.workflowAppliedAt ?? "");
      const nextBook = !workCards.boards.some((other) => startOf(other) > startOf(board));
      const handed = await handInCard({ session, pmOrg, lang: spaceLang, contentOrg }, issue, board, { nextBook }, t, lang);
      // Where it went, and what could not be done on the way when something could not.
      setSaid({ issue: n, text: handed.warning ? `${handed.said} ${handed.warning}` : handed.said });
      announce(handed.said);
      setAttempt((a) => a + 1);
      return handed.said;
    } catch (err) {
      setSaid({ issue: n, text: explainError(err) });
      return undefined;
    } finally {
      setActing(null);
    }
  };

  // What she handed in and nobody opened yet, taken back to change it (Abel, 1 December 2026): written first, then
  // her draft opens. Read again before writing: when a reviewer opened it a moment ago it is not taken, and the card
  // says so.
  const retake = async (card: WorkCard) => {
    if (!card.retake || acting) return;
    const n = card.card.issue.number;
    onTaskTouched?.(n);
    setActing(n);
    setSaid(null);
    try {
      const steps = card.card.task?.steps ?? [];
      const done = await retakeUnopened({ session, pmOrg, issueNumber: n, steps, step: card.retake.step });
      if (done.taken) {
        const draftId = reviewedStepId(steps, card.retake.step);
        const draft = steps.find((step) => step.id === draftId);
        // As «Corregir mi borrador» in «Mis tareas»: into the draft; with no draft step to open, the cards are read again.
        if (draft) return void (await openTool(card.card, draft, done.issue));
        return setAttempt((a) => a + 1);
      }
      setSaid({ issue: n, text: t("mw.openedMeanwhile") });
      setOpened((now) => new Set(now).add(n));
    } catch (err) {
      setSaid({ issue: n, text: explainError(err) });
    } finally {
      setActing((now) => (now === n ? null : now));
    }
  };

  const renderCard = (entry: WorkEntry) => {
    const line = lineOf(entry);
    // Still open: its card in «Mis tareas» says how it stands for the person, and its button, when it opens the task,
    // is the way in from here with the same words. Nothing while the cards are read: a button that changes words a
    // moment later is worse than one that comes.
    const card = entry.closed ? undefined : workCards?.byIssue.get(entry.number);
    const back = opened.has(entry.number) ? undefined : card?.retake;
    const go = back ? split(t("rv.correct")) : card?.button ? split(card.button) : undefined;
    // Nothing of the person's to open now (Abel, 1 December): what its card says of it, or that nothing is theirs for
    // now when «Mis tareas» has no card of it, and its conversation, where what happens with it is said.
    const waits = !entry.closed && workCards !== undefined && !go;
    // Its card's line, or that nothing is the person's now; nothing said when the cards could not be read, where the
    // conversation is still offered.
    // A draft under review says who is reviewing it, or that nobody has opened it yet when it can be taken back.
    const reviewed = card?.card.situation.state === "beingReviewed";
    const note = said?.issue === entry.number ? said.text : "";
    // What was said on the card just now replaces its line, which may be a moment old.
    const where = note ? "" : back ? back.line : (waits || reviewed) && workCards ? (card?.line || t("mw.nothingNow")) : "";
    // Held by other work: what holds it is opened instead, since its own conversation says no more than «Espera a …»
    // (the team saw whose step it was and could not find the work).
    const heldBy = card?.card.situation.state === "held" ? card.card.heldBy : undefined;
    const talk = split(t(heldBy ? "tb.seeWhatHolds" : "mw.openThread"));
    return (
      <article key={entry.number} className="task-card my-work__card" data-done={entry.closed || undefined}>
        <h4 className="task-card__title">{nameOf(entry)}</h4>
        <p className="my-work__status">
          {entry.closed ? <Check aria-hidden /> : null}
          {stateOf(entry)}
        </p>
        {line ? <p className="task-card__meta">{line}</p> : null}
        {where ? <p className="task-card__meta my-work__where">{where}</p> : null}
        {note ? (
          <p className="task-card__meta my-work__where" role="status">
            {note}
          </p>
        ) : null}
        {waits ? (
          <button type="button" className="task-card__go my-work__go" onClick={() => onOpenThread(heldBy ?? entry.number)}>
            {talk.head}
            <span className="my-work__go-end">
              {talk.last}
              <ChevronRight aria-hidden />
            </span>
          </button>
        ) : null}
        {go ? (
          <button type="button" className="task-card__go my-work__go" disabled={acting === entry.number} onClick={() => card && (back ? void retake(card) : goOn(card.card))}>
            {go.head}
            <span className="my-work__go-end">
              {go.last}
              <ChevronRight aria-hidden />
            </span>
          </button>
        ) : null}
      </article>
    );
  };

  const renderList = (id: WorkList) => {
    const list = work![id];
    const all = list.books.flatMap((b) => b.entries);
    const cut = !whole.has(id) && all.length > SHOWN + 1;
    const shown = new Set((cut ? all.slice(0, SHOWN) : all).map((e) => e.number));
    return (
      <div className="my-work__books">
        {list.books.map((book) => {
          const entries = book.entries.filter((e) => shown.has(e.number));
          if (!entries.length) return null;
          return (
            <section key={book.projectId || "-"} className="my-work__book">
              <h3 className="my-work__book-name">{book.projectId ? bookLabel(book.projectId, lang) || book.projectId : ""}</h3>
              <div className="task-board__cards my-work__cards">{entries.map(renderCard)}</div>
            </section>
          );
        })}
        {cut ? (
          <button type="button" className="task-board__rest" onClick={() => setWhole((prev) => new Set(prev).add(id))}>
            {t("tc.showRest").replace("{n}", String(all.length - SHOWN))}
          </button>
        ) : null}
      </div>
    );
  };

  const toggle = (id: WorkList) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // A whole month in one tap: the dates picked cover it, and it stays marked while they do (changed by hand, it is not).
  // Dates changed by hand: the row is on the month they start in, so its arrows go on from there.
  const chosenMonth = monthOfDays(period);
  const fromMonth = period.kind === "days" ? /^(\d{4})-(\d{2})-\d{2}$/.exec(period.from ?? "") : null;
  const monthAt = chosenMonth ?? (fromMonth ? { year: Number(fromMonth[1]), month: Number(fromMonth[2]) - 1 } : shownMonth);
  const today = new Date();
  // This month or, with a date written by hand, a later one: «›» stops, never stepping back.
  const atThisMonth = monthAt.year * 12 + monthAt.month >= today.getFullYear() * 12 + today.getMonth();
  const pickMonth = (month: WorkMonth) => {
    setShownMonth(month);
    setPeriod({ kind: "days", ...monthDays(month) });
  };
  const monthName = ({ year, month }: WorkMonth) => new Date(year, month, 1).toLocaleDateString(language, { month: "long", year: "numeric" });

  return (
    // Its title is «Avance», of which it is the level «Lo mío» (`AvanceView`).
    <div className="task-home my-work">

      <div className="my-work__lists">
        <div className="my-work__period" role="group" aria-label={t("mw.periodLabel")}>
          <div className="my-work__period-options">
            {PERIODS.map((p) => (
              <button
                key={p.kind}
                type="button"
                className="my-work__period-option"
                aria-pressed={period.kind === p.kind}
                onClick={() => {
                  // Opened again, it offers the month before this once more, as the first time.
                  if (p.kind === "days" && period.kind !== "days") setShownMonth(lastMonth());
                  setPeriod(p.kind === "days" ? { kind: "days", ...(period.kind === "days" ? period : {}) } : ({ kind: p.kind } as WorkPeriod));
                }}
              >
                {t(p.label)}
              </button>
            ))}
          </div>
          {period.kind === "days" ? (
            <div className="my-work__days">
              <div className="my-work__month" role="group" aria-label={t("mw.monthLabel")}>
                <button type="button" className="my-work__month-step" aria-label={t("mw.monthBefore")} onClick={() => pickMonth(stepMonth(monthAt, -1, new Date()))}>
                  ‹
                </button>
                <button type="button" className="my-work__month-name" aria-pressed={!!chosenMonth} onClick={() => pickMonth(monthAt)}>
                  <span aria-live="polite">{monthName(monthAt)}</span>
                </button>
                {/* Not `disabled`: reaching this month with it would drop the focus of whoever pressed it. */}
                <button
                  type="button"
                  className="my-work__month-step"
                  aria-label={t("mw.monthAfter")}
                  aria-disabled={atThisMonth}
                  onClick={() => !atThisMonth && pickMonth(stepMonth(monthAt, 1, new Date()))}
                >
                  ›
                </button>
              </div>
              <label className="my-work__day">
                <span>{t("mw.from")}</span>
                <input type="date" value={period.from ?? ""} max={period.to || undefined} onChange={(e) => setPeriod({ ...period, from: e.target.value || undefined })} />
              </label>
              <label className="my-work__day">
                <span>{t("mw.to")}</span>
                <input type="date" value={period.to ?? ""} min={period.from || undefined} onChange={(e) => setPeriod({ ...period, to: e.target.value || undefined })} />
              </label>
            </div>
          ) : null}
        </div>

        {!work ? (
          <div className="my-work__state">
            {state === "failed" ? (
              <>
                <p className="task-board__empty">{t("mw.failed")}</p>
                <button type="button" className="task-board__rest" onClick={() => setAttempt((n) => n + 1)}>
                  {t("mw.retry")}
                </button>
              </>
            ) : (
              <>
                <p className="task-board__empty">{t("mw.loading")}</p>
                <p className="task-board__empty">{t("mw.firstRead")}</p>
              </>
            )}
          </div>
        ) : (
          <>
            {state === "failed" && kept ? (
              <p className="my-work__stale">
                {t("mw.stale").replace("{date}", date(kept.readAt))}{" "}
                <button type="button" className="my-work__retry" onClick={() => setAttempt((n) => n + 1)}>
                  {t("mw.retry")}
                </button>
              </p>
            ) : null}
            {totals ? (
              // The same work in numbers, of the dates chosen, as a table (Abel, 1 December): open, finished and both,
              // each with its whole count first and then whose it is.
              <section className="my-work__totals">
                <table className="my-work__table" data-narrow={narrow || undefined}>
                  <caption className="sr-only">{t("mw.summaryLabel")}</caption>
                  <thead>
                    <tr>
                      <td />
                      {(narrow ? TOTAL_ROWS : TOTAL_COLUMNS).map(([key, label]) => (
                        <th key={key} scope="col" data-col={key}>
                          {t(label)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(narrow ? NARROW_ROWS : TOTAL_ROWS).map(([row, label]) => (
                      <tr key={row} data-row={row}>
                        <th scope="row">{t(label)}</th>
                        {(narrow ? TOTAL_ROWS : TOTAL_COLUMNS).map(([key]) => (
                          <td key={key} data-col={key}>
                            {narrow ? totals[key as keyof WorkTotals][row as keyof WorkRow] : totals[row as keyof WorkTotals][key as keyof WorkRow]}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ) : null}
            {totals?.closed.all ? (
              <label className="my-work__show-done">
                <input
                  type="checkbox"
                  checked={showDone}
                  onChange={(e) => {
                    setShowDone(e.target.checked);
                    keepShowDone(e.target.checked);
                  }}
                />
                <span>{t("mw.showDone").replace("{n}", String(totals.closed.all))}</span>
              </label>
            ) : null}
            <div className={wide ? "task-board task-board--columns" : "task-board"} style={wide ? ({ "--columns": LISTS.length } as CSSProperties) : undefined}>
              {LISTS.map(({ id, title, empty, hint }) => {
                const count = work[id].count;
                // Empty only because its finished are hidden: says so, rather than that nothing was done.
                const doneHidden = !showDone && Boolean(totals?.closed[id]);
                const body = count ? renderList(id) : <p className="task-board__empty">{t(doneHidden ? "mw.emptyOpen" : filtered ? "mw.emptyPeriod" : empty)}</p>;
                const hintLine = hint ? <p className="my-work__hint">{t(hint)}</p> : null;
                if (wide) {
                  return (
                    <section key={id} className="task-board__group" data-list={id}>
                      <h2 className="task-board__head task-board__head--fixed">
                        <span className="task-board__title">{t(title)}</span>
                        <span className="task-board__count">{count}</span>
                      </h2>
                      {hintLine}
                      {body}
                    </section>
                  );
                }
                const isOpen = open.has(id);
                return (
                  <section key={id} className="task-board__group" data-list={id}>
                    <h2 className="my-work__fold">
                      <button type="button" className="task-board__head" aria-expanded={isOpen} onClick={() => toggle(id)}>
                        <ChevronRight className="task-board__chevron" data-open={isOpen || undefined} aria-hidden />
                        <span className="task-board__title">{t(title)}</span>
                        <span className="task-board__count">{count}</span>
                      </button>
                    </h2>
                    {isOpen ? (
                      <>
                        {hintLine}
                        {body}
                      </>
                    ) : null}
                  </section>
                );
              })}
            </div>
            <p className="my-work__purpose">{t("mw.purpose")}</p>
          </>
        )}
      </div>
      <TaskIntro
        task={intro?.card.task ?? null}
        step={intro?.step ?? null}
        forAuthor={(() => {
          // A review opened by whoever translated the draft: the window tells her who read it, as in «Mis tareas».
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
          go(card);
        }}
      />
      {after
        ? (() => {
            // Of the list as it is now: a passage taken meanwhile by somebody else is not offered.
            const shown = workCards ?? lastCards.current;
            const next = shown && after.card ? nextPassage(shown.board, after.card) : undefined;
            const leave = () => setAfter(null);
            // The words of its own card's button, so the window and the card say the same thing.
            const label = next ? (shown?.byIssue.get(next.issue.number)?.button ?? "") : "";
            return (
              <StageWindow
                open
                title={after.title}
                go={next ? t("mt.goPassage").replace("{action}", label).replace("{place}", cardPlace(next, language)).trim() : t("mw.back")}
                onGo={
                  next
                    ? () => {
                        leave();
                        goOn(next);
                      }
                    : leave
                }
                {...(next ? { show: t("mw.back"), onShow: leave } : {})}
                onClose={leave}
              />
            );
          })()
        : null}
      <ConfirmDialog
        open={Boolean(handing)}
        title={t("tb.deliverTitle")}
        // A group reading has no draft of its own to hand over: what was read is already the group's.
        text={t(handing && parsePortionPrMarker(handing.issue.body) ? "tb.deliverAsk" : "tb.deliverAskPlain")}
        yes={t("tb.deliverYes")}
        onNo={() => setHanding(null)}
        onYes={() => {
          const card = handing;
          setHanding(null);
          if (card) void handIn(card);
        }}
      />
    </div>
  );
}
