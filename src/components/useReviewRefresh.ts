import { useEffect, useRef } from "react";

/** Keep the conversation fresh without reloading a draft or interrupting a composer. */
export function useReviewRefresh(enabled: boolean, refresh: (signal: AbortSignal) => Promise<void>, scope?: unknown) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let pending = false;
    const update = async () => {
      if (pending || document.hidden || !navigator.onLine) return;
      pending = true;
      try {
        await latest.current(controller.signal);
      } catch {
        // Keep the last successful read. Actions check the server again.
      } finally {
        pending = false;
      }
    };
    const timer = window.setInterval(update, 30000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("online", update);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("online", update);
    };
  }, [enabled, scope]);
}
