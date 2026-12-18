import { useCallback, useEffect, useRef, useState } from "react";
import type { GtSession } from "../dcs/auth";
import { getPmIssue } from "../dcs/portionPr";
import { isLabLaunch } from "../domain/solverLab";
import { loadAssignmentsFromDcs } from "../dcs/persist";
import { loadReviewComments, type ReviewComment } from "../dcs/reviewComments";
import type { PortionPrMarker } from "../domain/portionPr";
import type { SolverLaunchContext } from "../domain/solverLaunch";
import { changesPending, reviewedStepId } from "../domain/stepClaim";
import { getStepRuntime, parseTaskProgressMarker } from "../domain/taskProgress";
import type { AssignmentsDoc } from "../domain/types";
import { useT } from "../i18n/messages";
import { useDoor43Names } from "../useDoor43Names";
import { useReviewRefresh } from "./useReviewRefresh";

interface Source {
  session: GtSession;
  marker: PortionPrMarker;
  owner: string;
  ctx: SolverLaunchContext;
  body?: string;
  board?: AssignmentsDoc | null;
}

async function recipient({ session, ctx, body, board }: Source) {
  const progress = parseTaskProgressMarker(body);
  if (!ctx.stepId || progress.doneStepIds.includes(ctx.stepId)) return null;
  const plan = board === undefined
    ? await loadAssignmentsFromDcs(session, ctx.pmOrg, ctx.lang, ctx.projectId, ctx.contentOrg)
    : board;
  const steps = plan?.teams.find((task) => task.id === ctx.taskId)?.steps ?? [];
  const review = steps.find((step) => reviewedStepId(steps, step) === ctx.stepId && changesPending(steps, progress, step));
  if (!review) return null;
  const { returnedBy, assignees } = getStepRuntime(progress, review.id);
  const reviewers = assignees.filter((who) => who.toLowerCase() !== session.username.toLowerCase());
  return reviewers.find((who) => who.toLowerCase() === returnedBy?.toLowerCase()) ?? (reviewers.length === 1 ? reviewers[0]! : "");
}

function issueKey(ctx: SolverLaunchContext) {
  return JSON.stringify([ctx.pmOrg, ctx.issueNumber]);
}

// undefined while locating the draft, null when it has no review.
export function useAuthorReview(session: GtSession | undefined, ctx: SolverLaunchContext | null) {
  // A late open response must never undo a closure already seen by another request.
  const closed = useRef(new Set<string>());
  const [delivered, setDelivered] = useState<ReadonlySet<string>>(closed.current);
  const alreadyDelivered = Boolean(ctx && delivered.has(issueKey(ctx)));
  const observeIssue = useCallback((task: SolverLaunchContext, issue: Awaited<ReturnType<typeof getPmIssue>>) => {
    const key = issueKey(task);
    if (issue.state === "closed" && !closed.current.has(key)) {
      closed.current = new Set(closed.current).add(key);
      setDelivered(closed.current);
    }
    return !closed.current.has(key);
  }, []);

  const checkOpen = useCallback(async (signal?: AbortSignal) => {
    if (!session || !ctx?.pmOrg || !ctx.issueNumber || isLabLaunch(ctx)) return true;
    if (closed.current.has(issueKey(ctx))) return false;
    const issue = await getPmIssue(session, ctx.pmOrg, ctx.issueNumber);
    return !signal?.aborted && observeIssue(ctx, issue);
  }, [session, ctx, observeIssue]);

  const t = useT();
  const [source, setReviewSource] = useState<Source | null>();
  const [reviewAll, setRows] = useState<ReviewComment[]>([]);
  const [read, setRead] = useState(false);
  const [who, setWho] = useState<string | null>(null);

  const commenter = useDoor43Names([who ?? "", ...reviewAll.map((row) => row.by)]);

  const refresh = useCallback(async (signal: AbortSignal) => {
    if (!source) return;
    const { session, marker, owner } = source;
    const rows = await loadReviewComments(session, marker, owner);
    if (!signal.aborted) setRows(rows);
  }, [source]);

  useEffect(() => {
    setRows([]);
    setRead(false);
    setWho(null);
    if (!source) return;
    const controller = new AbortController();
    const { signal } = controller;
    void recipient(source).then((name) => !signal.aborted && setWho(name)).catch(() => undefined);
    void refresh(signal).catch(() => undefined).finally(() => !signal.aborted && setRead(true));
    return () => controller.abort();
  }, [source, refresh]);

  useReviewRefresh(Boolean(source && read && !alreadyDelivered), async (signal) => {
    await Promise.allSettled([checkOpen(signal), refresh(signal)]);
  }, source);

  const returnLabel = who === null ? null : who ? t("se.returnTo").replace("{who}", commenter(who)) : t("se.returnGeneric");
  return { alreadyDelivered, checkOpen, observeIssue, setReviewSource, reviewAll, reviewOwner: source?.owner ?? "", reviewRead: source === null || read, commenter, returnLabel };
}
