import { useEffect, useRef, useState } from "react";
import { SIGNED_IN_LINE_MS, interactedThisLoad, signedInLineHides } from "../firstInteraction";
import { useT } from "../i18n/messages";

/**
 * "Entró como bea · ¿No es usted?": a thin quiet line when Door43 signed in a different account than this browser
 * last used (a shared phone). It stays until the person touches something AND 15 s have passed, then goes by itself.
 */
export function SignedInAs({ username, onNotYou }: { username: string; onNotYou: () => void }) {
  const t = useT();
  const [shown, setShown] = useState(true);
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const born = performance.now();
    // `force` at the timer: a timer that fires a few ms early must not strand the line until the next touch.
    const check = (force = false, target: EventTarget | null = null) => {
      const elapsed = force ? Math.max(performance.now() - born, SIGNED_IN_LINE_MS) : performance.now() - born;
      const el = line.current;
      const onTheLine = Boolean(el && ((target instanceof Node && el.contains(target)) || el.contains(document.activeElement)));
      if (signedInLineHides({ touched: interactedThisLoad(), elapsedMs: elapsed, onTheLine })) setShown(false);
    };
    // Re-evaluated on every touch (capture, so it runs before the page can stop the event) and when the 15 s are up.
    const onEvent = (e: Event) => check(false, e.target);
    const events = ["pointerdown", "keydown", "input"] as const;
    for (const e of events) window.addEventListener(e, onEvent, { capture: true });
    const timer = window.setTimeout(() => check(true), SIGNED_IN_LINE_MS);
    return () => {
      for (const e of events) window.removeEventListener(e, onEvent, { capture: true });
      window.clearTimeout(timer);
    };
  }, []);
  if (!shown) return null;
  return (
    <div className="signed-in-as" role="status" ref={line}>
      <span>{t("signIn.signedInAs").replace("{user}", username)}</span>
      <button type="button" className="signed-in-as__link" onClick={onNotYou}>
        {t("signIn.notYou")}
      </button>
    </div>
  );
}
