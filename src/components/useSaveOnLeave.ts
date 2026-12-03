import { useEffect, useRef } from "react";

/** How long «Volver» waits for a save before asking whether to leave anyway. */
const LONGEST_WAIT_MS = 30_000;

/** The save's answer, or false when it has not come in `LONGEST_WAIT_MS`. */
function withinWait(save: Promise<boolean>): Promise<boolean> {
  return Promise.race([save, new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), LONGEST_WAIT_MS))]);
}

/**
 * What an editor that saves by itself does when the person leaves it (#204). The save by itself waits a moment after
 * the last key; leaving within that moment («Volver», the browser's back, closing the tab or the app on a phone) used
 * to cancel it, and what was typed stayed on this device only, with nothing said.
 *
 * - The page is hidden (another app, the tab closed or put away): a save starts at once. On a phone that is the last
 *   moment the page is sure to run; the browser may still stop it before it arrives, and then the device keeps it.
 * - The editor goes away (any way out of its screen): a save starts at once and goes on after the screen is gone.
 * - `leave`: «Volver» saves first and returns whether it reached Door43, so the screen can ask before leaving when
 *   it did not.
 *
 * `pending` says whether something typed has not reached Door43 and a save could take it there now; `save` writes it;
 * `busy`, when given, says a save is on its way that this one must wait for (an editor whose save does not queue).
 * All are read when they are needed, from the latest render.
 */
export function useSaveOnLeave(p: { pending: () => boolean; save: () => Promise<boolean>; busy?: () => boolean }) {
  const latest = useRef(p);
  latest.current = p;
  /** Set once a save was started for leaving: the screen going away right after does not start a second. */
  const leaving = useRef(false);
  /** The save this hook started and is still on its way: the page hidden and then closed fire both, one after the other. */
  const running = useRef<Promise<boolean> | null>(null);

  const start = (): Promise<boolean> => {
    if (running.current) return running.current;
    // A save that throws did not save: «Volver» asks, and nothing is left unhandled.
    const promise = latest.current.save().catch(() => false).finally(() => {
      if (running.current === promise) running.current = null;
    });
    running.current = promise;
    return promise;
  };

  /** Until the save on its way is over and the screen has drawn what it left (the next save writes over its sha). */
  /** True when it is over; false when it took so long that leaving would be a guess. */
  const idle = async (): Promise<boolean> => {
    for (let waited = 0; latest.current.busy?.(); waited += 50) {
      if (waited >= LONGEST_WAIT_MS) return false;
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    }
    return true;
  };

  useEffect(() => {
    // Never beside a save on its way that this one would have to wait for: written with the sha that one replaces,
    // it would be refused as a conflict.
    const now = () => {
      if (latest.current.pending() && !latest.current.busy?.()) void start();
    };
    const soon = () => {
      void idle().then((over) => over && now());
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") soon();
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", soon);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", soon);
      // Gone, the screen draws no more: a save on its way cannot be waited for here, and what was typed meanwhile
      // stays on this device until the task is opened again.
      if (!leaving.current) now();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Saves what is pending before leaving. True when there was nothing to save or it reached Door43. */
  return async function leave(): Promise<boolean> {
    // A save that does not end is not taken as saved: the screen asks before leaving.
    if (!(await idle())) return false;
    if (running.current && !(await withinWait(running.current))) return false;
    // The save by itself may have begun meanwhile.
    if (!(await idle())) return false;
    if (!latest.current.pending()) return true;
    const ok = await withinWait(start());
    if (ok) leaving.current = true;
    return ok;
  };
}
