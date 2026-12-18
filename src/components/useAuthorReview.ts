import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GtSession } from "../dcs/auth";
import { getPmIssue } from "../dcs/portionPr";
import { isLabLaunch } from "../domain/solverLab";
import { loadAssignmentsFromDcs } from "../dcs/persist";
import { scopeKey } from "../domain/scope";
import { recordProposalUse, loadReviewComments, type ReviewComment } from "../dcs/reviewComments";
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

// Only saved drafts may enqueue a shared acceptance. Retry the metadata separately
// so a failed comment POST never makes a successful draft save look like a conflict.
function acceptanceQueue(source: Source) {
  const { session, marker, ctx } = source;
  const key = scopeKey() + "proposal-uses:" + JSON.stringify([session.host, session.username, ctx.pmOrg, ctx.issueNumber, marker.owner, marker.repo, marker.number]);
  const pending = new Map<number, string>();
  try {
    for (const [id, version] of JSON.parse(localStorage.getItem(key) || "[]")) {
      if (Number.isSafeInteger(id) && typeof version === "string") pending.set(id, version);
    }
  } catch { /* Storage can be unavailable. */ }
  const persist = () => {
    try {
      if (pending.size) localStorage.setItem(key, JSON.stringify([...pending]));
      else localStorage.removeItem(key);
    } catch { /* Retry in memory. */ }
  };
  let syncing: Promise<void> | undefined;
  async function flush() {
    for (const [id, version] of pending) {
      try {
        await recordProposalUse(session, marker, ctx.issueNumber, id, version);
        if (pending.get(id) === version) pending.delete(id);
        persist();
      } catch { /* Retry on the next review refresh. */ }
    }
  }
  return async (saved: ReviewComment[] = []) => {
    if (session.username.toLowerCase() !== source.owner.toLowerCase() || isLabLaunch(ctx)) return;
    for (const row of saved) if (row.proposalVersion) pending.set(row.id, row.proposalVersion);
    if (saved.length) persist();
    if (pending.size) await (syncing ??= flush().finally(() => { syncing = undefined; }));
  };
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
  const syncUses = useMemo(() => source ? acceptanceQueue(source) : null, [source]);
  // Snapshot the clicks in the same render as the editor contents. A save already
  // in flight cannot acknowledge a proposal applied after it started.
  const [rowsRead, setRows] = useState<ReviewComment[]>([]);
  const [uses, setUses] = useState<{ source: Source; row: ReviewComment }[]>([]);
  const rememberUse = (row: ReviewComment) => {
    if (source && row.proposal && !row.resolved) setUses(prev => [...prev.filter(u => u.source === source && u.row.id !== row.id), { source, row }]);
  };
  const savedUses = async () => {
    const batch = uses.filter(u => u.source === source);
    if (!batch.length || !syncUses) return;
    await syncUses(batch.map(u => u.row));
    setRows(prev => prev.map(row => batch.some(u => u.row.id === row.id && u.row.proposalVersion === row.proposalVersion) ? { ...row, accepted: true } : row));
    setUses(prev => prev.filter(u => !batch.includes(u)));
  };
  const [read, setRead] = useState(false);
  const [who, setWho] = useState<string | null>(null);

  const reviewAll = useMemo(() => rowsRead.map(row =>
    uses.some(u => u.source === source && u.row.id === row.id && u.row.proposalVersion === row.proposalVersion)
      ? { ...row, accepted: true } : row
  ), [rowsRead, uses, source]);
  const commenter = useDoor43Names([who ?? "", ...reviewAll.map((row) => row.by)]);

  const refresh = useCallback(async (signal: AbortSignal) => {
    if (!source) return;
    const { session, marker, owner } = source;
    await syncUses?.();
    const rows = await loadReviewComments(session, marker, owner);
    if (!signal.aborted) setRows(rows);
  }, [source, syncUses]);

  useEffect(() => {
    setUses([]);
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
  return { rememberUse, savedUses, alreadyDelivered, checkOpen, observeIssue, setReviewSource, reviewAll, reviewOwner: source?.owner ?? "", reviewRead: source === null || read, commenter, returnLabel };
}
