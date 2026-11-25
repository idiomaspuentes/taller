import { useEffect, useState } from "react";
import { SIGNED_IN_LINE_MS, interactedThisLoad, signedInLineStays } from "../firstInteraction";
import { useT } from "../i18n/messages";

/**
 * "Entró como bea · ¿No es usted?": a thin quiet line when Door43 signed in a different account than this browser
 * last used (a shared phone). It stays until the person touches something AND 15 s have passed, then goes by itself.
 */
export function SignedInAs({ username, onNotYou }: { username: string; onNotYou: () => void }) {
  const t = useT();
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const born = Date.now();
    const check = () => {
      if (!signedInLineStays(interactedThisLoad(), Date.now() - born)) setShown(false);
    };
    // Re-evaluated when something is touched and when the 15 s are up; capture, so it runs after the page's own handlers.
    const events = ["pointerdown", "keydown", "input"] as const;
    for (const e of events) window.addEventListener(e, check, { capture: true });
    const timer = window.setTimeout(check, SIGNED_IN_LINE_MS);
    return () => {
      for (const e of events) window.removeEventListener(e, check, { capture: true });
      window.clearTimeout(timer);
    };
  }, []);
  if (!shown) return null;
  return (
    <div className="signed-in-as" role="status">
      <span>{t("signIn.signedInAs").replace("{user}", username)}</span>
      <button type="button" className="signed-in-as__link" onClick={onNotYou}>
        {t("signIn.notYou")}
      </button>
    </div>
  );
}
