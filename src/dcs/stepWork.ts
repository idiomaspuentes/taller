import { useEffect, useMemo, useRef } from "react";
import type { SolverLaunchContext } from "../domain/solverLaunch";
import { getStepRuntime, withStepApproval, withStepWork } from "../domain/taskProgress";
import type { GtSession } from "./auth";
import { issueAssigneeLogins } from "./issues";
import { updateTaskProgress } from "./taskProgressUpdate";
import { toCoordinationAt, type OpenWindow } from "../domain/openWindow";
import type { ItemTally, ReviewDecision } from "../domain/reviewRound";
import type { Turns } from "../domain/verseDeal";

/**
 * How far an open step is, told to its subtarea by the tool it is done in. A step was either done or not: a draft
 * of forty verses looked the same with one written or thirty-nine, to its author's card and to whoever coordinates
 * (who also saw it as «sin movimiento» while its author was writing it every day).
 */

/** A count is told once it has been still this long: verse after verse is said once, not at every verse. */
const QUIET_MS = 20_000;

/** What each step was last told to have, so a tool opened again does not ask Door43 to hear the same. */
const told = new Map<string, string>();

type Round = { items: ItemTally[]; window?: OpenWindow };
type WorkDetails = { mine?: boolean; open?: number; short?: number; openVerses?: number[]; coordinationAt?: number[]; turns?: Turns; round?: Round; savedDecision?: ReviewDecision };

function deadlines(round: Round, seated: string[]) {
  if (!round.window) return [];
  const window = { ...round.window, seated };
  return round.items.flatMap((point) => {
    const at = toCoordinationAt({ ...point, window });
    return at ? [Date.parse(at)] : [];
  }).sort((a, b) => a - b);
}

/**
 * Notes the count on the subtarea, read again first so a seat or an approval saved meanwhile is not lost. Nothing is
 * written when the subtarea already says it, or the step is closed. Nor when the work is not this person's (they do
 * not have the subtarea, nor a seat on the step): whoever coordinates opens a tool to look, and a subtarea nobody
 * has touched in a week must not look as if it moved today because of that. A final decision just saved by its
 * confirmer can update the round once. Only participants also update their approval. Returns whether it wrote.
 */
export async function reportStepWork(params: WorkDetails & { session: GtSession; pmOrg: string; issueNumber: number; stepId: string; done: number; total: number }): Promise<boolean> {
  const { session, pmOrg, issueNumber, stepId, done, total, open, short, openVerses, round, savedDecision, turns } = params;
  const me = session.username.trim().toLowerCase();
  const saved = await updateTaskProgress({
    session,
    pmOrg,
    issueNumber,
    change: (progress, issue) => {
      const { assignees } = getStepRuntime(progress, stepId);
      const participant = [...issueAssigneeLogins(issue), ...assignees].some((login) => login.toLowerCase() === me);
      if (savedDecision) {
        const decided = round?.items.find((point) => point.itemId === savedDecision.itemId)?.decided;
        if (!savedDecision.final || !decided || decided.by !== savedDecision.reviewer || decided.at !== savedDecision.timestamp || decided.by.trim().toLowerCase() !== me) return progress;
      } else if (!participant) return progress;
      // Read seats with the marker: an empty list still allows objections, never unanswered pending points.
      const coordinationAt = round ? deadlines(round, assignees) : params.coordinationAt;
      const told = withStepWork(progress, stepId, { done, total, coordinationAt, ...(open === undefined ? {} : { open }), ...(short ? { short } : {}), ...(openVerses?.length ? { openVerses } : {}), ...(turns ? { free: turns.free, turns: turns.turns } : {}) });
      // In a round everybody answers: whether this person has answered everything, said with the count in one write.
      return !participant || params.mine === undefined ? told : withStepApproval(told, stepId, session.username, params.mine);
    },
  });
  return Boolean(saved?.wrote);
}

type Launch = Pick<SolverLaunchContext, "pmOrg" | "issueNumber" | "stepId" | "lab">;

/**
 * For a tool: `done` of `total` is how far its step is. Told to the subtarea when it has been still for a while,
 * and on leaving the tool. A launch from the laboratory has no subtarea and tells nothing; nor does `on: false`:
 * the step is closed, or is being closed (a count told while the step is being completed could be written over
 * its completion, and open it again).
 */
export function useStepWork(session: GtSession | null | undefined, ctx: Launch | null | undefined, done: number, total: number, options: WorkDetails & { stepId?: string; on?: boolean } = {}): void {
  const stepId = options.stepId ?? ctx?.stepId ?? "";
  const live = Boolean(session?.token && ctx?.pmOrg && ctx.issueNumber && stepId && !ctx.lab && options.on !== false && total > 0);
  const key = live ? `${ctx!.pmOrg}#${ctx!.issueNumber}:${stepId}` : "";
  const coordinationAt = useMemo(() => options.round ? deadlines(options.round, options.round.window?.seated ?? []) : options.coordinationAt, [options.round, options.coordinationAt]);
  const count = `${Math.max(0, Math.min(done, total))}/${total}${options.mine === undefined ? "" : options.mine ? " mine" : " not mine"}${options.open === undefined ? "" : ` open ${options.open}`}${options.short ? ` short ${options.short}` : ""}${options.openVerses?.length ? ` in ${options.openVerses.join(",")}` : ""}${coordinationAt?.length ? ` coordination ${coordinationAt.join(",")}` : ""}${options.turns ? ` turns ${JSON.stringify(options.turns)}` : ""}`;

  // What there is to tell right now, for the timer and for leaving: whichever comes first tells the latest.
  const latest = useRef<(saved?: ReviewDecision) => void>(() => undefined);
  latest.current = (savedDecision) => {
    if (!key || !session || (!savedDecision && told.get(key) === count)) return;
    told.set(key, count);
    // Not said after all: the next change, or the next visit, says it.
    void reportStepWork({ session, pmOrg: ctx!.pmOrg, issueNumber: ctx!.issueNumber, stepId, done: Math.max(0, Math.min(done, total)), total, open: options.open, short: options.short, openVerses: options.openVerses, coordinationAt, round: options.round, savedDecision, mine: options.mine, turns: options.turns }).catch(() => told.delete(key));
  };

  // Only the render following a successful save can bypass the seat check, never a timer or a later visit.
  const reported = useRef<ReviewDecision>();
  useEffect(() => {
    if (!key || !options.savedDecision || reported.current === options.savedDecision) return;
    reported.current = options.savedDecision;
    latest.current(options.savedDecision);
  }, [key, options.savedDecision]);

  useEffect(() => {
    if (!key || told.get(key) === count) return;
    const timer = setTimeout(() => latest.current(), QUIET_MS);
    return () => clearTimeout(timer);
  }, [key, count]);

  useEffect(() => () => latest.current(), []);
}
