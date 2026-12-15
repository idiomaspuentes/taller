import { useEffect, useMemo, useState } from "react";
import type { GtSession } from "../dcs/auth";
import { listMyConflictIssues, loadPmConfig, loadSolversCatalog } from "../dcs/issues";
import { cardOpensOutside } from "../domain/cardTool";
import { loadMyTasksProjects } from "../domain/myTasks";
import { useTimedBoard } from "./useTimedBoard";
import { type BoardInput, GROUP_ORDER, opensTheTask, type Board, type BoardCard } from "../domain/myTasksBoard";
import { keepTasks, keptTasks, keptTasksKey } from "../domain/myTasksCache";
import type { DcsIssue } from "@ip-lms/dcs-client";
import type { ReadCursorDoc } from "../domain/readCursor";
import type { SolversCatalog } from "../domain/solvers";
import { useUiLanguage } from "../i18n/language";
import { useT } from "../i18n/messages";
import { useDoor43Names } from "../useDoor43Names";
import { mentionedLogins } from "../domain/mentionNames";
import { cardWords } from "./cardWords";
import { canRetakeUnopened, handedInAgain } from "../domain/stepClaim";
import { getStepRuntime, parseTaskProgressMarker } from "../domain/taskProgress";
import type { AssignmentsDoc, TaskStep } from "../domain/types";

/** What «Mi trabajo» says of a task still open, as its card in «Mis tareas» says it. */
export type WorkCard = {
  /** The card itself, whose button «Mi trabajo» does from where it is (`openFromCard.ts`). */
  card: BoardCard;
  /** Its button, when the button opens the task («Seguir revisando el borrador de Bea»). */
  button?: string;
  /** The card's own line: where the task stands for the person («Esperan su revisión», …). */
  line: string;
  /**
   * What the person handed in and nobody has opened yet, which she may take back to change (Abel, 1 December 2026):
   * the review step it goes back from, and what the card says instead of its own line.
   */
  retake?: { step: TaskStep; line: string };
};

/** The review of the person's own draft she may take back from her card, while nobody has opened what she handed in. */
function retakeStep(card: BoardCard, login: string): TaskStep | undefined {
  if (card.group === "done") return undefined;
  const steps = card.task?.steps ?? [];
  const progress = parseTaskProgressMarker(card.issue.body ?? undefined);
  const author = card.issue.assignee?.login || card.issue.assignees?.[0]?.login || undefined;
  return steps.find((step) => canRetakeUnopened(login, steps, progress, step, author));
}

type Where = {
  session: GtSession;
  pmOrg: string;
  lang: string;
  contentOrg: string;
  cursor: ReadCursorDoc;
  /** Goes up to read the cards again (after a delivery). */
  again?: number;
};

/** The cards, and what their buttons need to open a task from «Mi trabajo»: the tools, the plan of every book, and the whole list (for the passage that follows). */
export type WorkCards = { byIssue: Map<number, WorkCard>; catalog: SolversCatalog; boards: AssignmentsDoc[]; board: Board };

/**
 * The cards of «Mis tareas», built here by the same reading and the same rules (Abel, 1 December 2026: the button
 * said «Entrar a la tarea» on every task that had not been seen in «Mis tareas» in this device, and on the others'
 * and the group's). The list «Mis tareas» keeps in the device is brought up to date and kept again, so after a visit
 * to either screen it costs only what changed; without it, it reads what «Mis tareas» reads on its first visit.
 * `undefined` while reading, `null` when it could not be read.
 */
export function useWorkCards({ session, pmOrg, lang, contentOrg, cursor, again = 0 }: Where): WorkCards | null | undefined {
  const t = useT();
  const language = useUiLanguage();
  const [read, setRead] = useState<{ input: BoardInput; catalog: SolversCatalog; boards: AssignmentsDoc[] } | null | undefined>(undefined);

  useEffect(() => {
    if (!pmOrg) return;
    let live = true;
    setRead(undefined);
    void (async () => {
      const key = keptTasksKey({ host: session.host, username: session.username, pmOrg, lang, contentOrg, mode: "lista" });
      const kept = await keptTasks(key).catch(() => null);
      const known = kept
        ? Object.fromEntries(kept.projects.flatMap((bucket) => (bucket.openIssues ? [[bucket.projectId.toUpperCase(), { at: kept.at, issues: bucket.openIssues }]] : [])))
        : undefined;
      const startedAt = new Date().toISOString();
      // What «Mis tareas» reads to build its cards, the decisions waiting on a card included (they turn a group
      // reading into «Para decidir»); not what it finished, which no open card needs.
      const [projects, catalog, config, conflicted] = await Promise.all([
        loadMyTasksProjects({ session, pmOrg, lang, contentOrg, known }),
        loadSolversCatalog(session, pmOrg),
        loadPmConfig(session, pmOrg),
        listMyConflictIssues(session, pmOrg).catch(() => [] as DcsIssue[]),
      ]);
      const input = { session, pmOrg, projects, decisionIssues: conflicted, closedIssues: [], cursor, myLevel: config, priority: { projectOrder: config.projectOrder, paused: config.paused } };
      // Kept for both screens; what «Mis tareas» had of the finished work stays as it was.
      void keepTasks(key, { at: startedAt, projects, catalog, conflicted, closed: kept?.closed ?? [] }).catch(() => undefined);
      if (live) setRead({ input, catalog, boards: projects.map((bucket) => bucket.board) });
    })().catch(() => live && setRead(null));
    return () => {
      live = false;
    };
    // By what the session is, not the object; the cursor only colours what is new, never what a button says.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.host, session.username, session.token, pmOrg, lang, contentOrg, again]);

  const board = useTimedBoard(read?.input);
  const cards = useMemo(() => {
    if (!board) return [];
    const out = new Map<number, BoardCard>();
    for (const group of GROUP_ORDER) if (group !== "done") for (const card of board[group]) if (!out.has(card.issue.number)) out.set(card.issue.number, card);
    return [...out.values()];
  }, [board]);
  // The reviewers who have not opened a draft handed in again are named on its card too.
  const nameOf = useDoor43Names(cards.flatMap((card) => [...(card.situation.who ?? []), ...mentionedLogins(card.holdText ?? ""), ...(card.task?.steps ?? []).flatMap((step) => getStepRuntime(parseTaskProgressMarker(card.issue.body ?? undefined), step.id).assignees)]));

  return useMemo(() => {
    if (!read) return read;
    if (!board) return undefined;
    const now = new Date();
    const out = new Map<number, WorkCard>();
    for (const card of cards) {
      const words = cardWords(card, { t, language, externalTool: cardOpensOutside(card, read.catalog), now, nameOf, login: session.username });
      const back = retakeStep(card, session.username);
      let retake: WorkCard["retake"];
      if (back) {
        const progress = parseTaskProgressMarker(card.issue.body ?? undefined);
        const reviewers = getStepRuntime(progress, back.id).assignees;
        // Handed in again: whoever reviews has not opened the new version. The first time nobody took the review,
        // which the card's own line already says («Su borrador espera a quien lo revise»).
        const line = handedInAgain(card.task?.steps ?? [], progress, back) && reviewers.length ? t("mw.notOpenedYet").replace("{who}", reviewers.map(nameOf).join(", ")) : words.line;
        retake = { step: back, line };
      }
      out.set(card.issue.number, { card, line: words.line, ...(retake ? { retake } : {}), ...(words.button && opensTheTask(card.action) ? { button: words.button } : {}) });
    }
    return { byIssue: out, catalog: read.catalog, boards: read.boards, board };
  }, [read, board, cards, t, language, nameOf, session.username]);
}
