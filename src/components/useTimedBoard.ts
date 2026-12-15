import { useEffect, useMemo, useState } from "react";
import { boardWithDeadline, type Board, type BoardInput } from "../domain/myTasksBoard";
import { clockAheadMs } from "../useNow";

/** Refresh when another point needs a decision, even if no one has touched the issue since the last read. */
export function useTimedBoard(input: BoardInput): Board;
export function useTimedBoard(input: BoardInput | undefined): Board | undefined;
export function useTimedBoard(input: BoardInput | undefined) {
  const [tick, setTick] = useState(0);
  const result = useMemo(() => input && boardWithDeadline({ ...input, now: Date.now() + clockAheadMs }), [input, tick]);
  const at = result?.nextDeadline;
  useEffect(() => {
    if (!at || !Number.isFinite(at)) return;
    const ms = at - Date.now() - clockAheadMs;
    const timer = window.setTimeout(() => setTick((n) => n + 1), Math.max(0, Math.min(ms, 2 ** 31 - 1)));
    return () => window.clearTimeout(timer);
  }, [at, tick]);
  return result?.board;
}
