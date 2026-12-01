import { useEffect, useMemo, useState } from "react";
import type { GtSession } from "../dcs/auth";
import { listMyConflictIssues, loadPmConfig, loadSolversCatalog } from "../dcs/issues";
import { cardOpensOutside } from "../domain/cardTool";
import { loadMyTasksProjects } from "../domain/myTasks";
import { buildBoard, GROUP_ORDER, opensTheTask, type Board, type BoardCard } from "../domain/myTasksBoard";
import { keepTasks, keptTasks, keptTasksKey } from "../domain/myTasksCache";
import type { DcsIssue } from "@ip-lms/dcs-client";
import type { ReadCursorDoc } from "../domain/readCursor";
import type { SolversCatalog } from "../domain/solvers";
import { useUiLanguage } from "../i18n/language";
import { useT } from "../i18n/messages";
import { useDoor43Names } from "../useDoor43Names";
import { cardWords } from "./cardWords";

/** What «Mi trabajo» says of a task still open, as its card in «Mis tareas» says it. */
export type WorkCard = {
  /** The card itself, to be pressed from «Mi trabajo» (`returnTo`). */
  card: BoardCard;
  /** Its button, when the button opens the task («Seguir revisando el borrador de Bea»). */
  button?: string;
  /** The card's own line: where the task stands for the person («Esperan su revisión», …). */
  line: string;
};

type Where = { session: GtSession; pmOrg: string; lang: string; contentOrg: string; cursor: ReadCursorDoc };

/**
 * The cards of «Mis tareas», built here by the same reading and the same rules (Abel, 1 December 2026: the button
 * said «Entrar a la tarea» on every task that had not been seen in «Mis tareas» in this device, and on the others'
 * and the group's). The list «Mis tareas» keeps in the device is brought up to date and kept again, so after a visit
 * to either screen it costs only what changed; without it, it reads what «Mis tareas» reads on its first visit.
 * `undefined` while reading, `null` when it could not be read.
 */
export function useWorkCards({ session, pmOrg, lang, contentOrg, cursor }: Where): Map<number, WorkCard> | null | undefined {
  const t = useT();
  const language = useUiLanguage();
  const [read, setRead] = useState<{ board: Board; catalog: SolversCatalog } | null | undefined>(undefined);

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
      const board = buildBoard({ session, pmOrg, projects, decisionIssues: conflicted, closedIssues: [], cursor, myLevel: config, priority: { projectOrder: config.projectOrder, paused: config.paused } });
      // Kept for both screens; what «Mis tareas» had of the finished work stays as it was.
      void keepTasks(key, { at: startedAt, projects, catalog, conflicted, closed: kept?.closed ?? [] }).catch(() => undefined);
      if (live) setRead({ board, catalog });
    })().catch(() => live && setRead(null));
    return () => {
      live = false;
    };
    // By what the session is, not the object; the cursor only colours what is new, never what a button says.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.host, session.username, session.token, pmOrg, lang, contentOrg]);

  const cards = useMemo(() => {
    if (!read) return [];
    const out = new Map<number, BoardCard>();
    for (const group of GROUP_ORDER) if (group !== "done") for (const card of read.board[group]) if (!out.has(card.issue.number)) out.set(card.issue.number, card);
    return [...out.values()];
  }, [read]);
  const nameOf = useDoor43Names(cards.flatMap((card) => card.situation.who ?? []));

  return useMemo(() => {
    if (read === undefined || read === null) return read;
    const now = new Date();
    const out = new Map<number, WorkCard>();
    for (const card of cards) {
      const words = cardWords(card, { t, language, externalTool: cardOpensOutside(card, read.catalog), now, nameOf });
      out.set(card.issue.number, { card, line: words.line, ...(words.button && opensTheTask(card.action) ? { button: words.button } : {}) });
    }
    return out;
  }, [read, cards, t, language, nameOf]);
}
