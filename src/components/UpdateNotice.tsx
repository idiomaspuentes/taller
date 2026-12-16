import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useT } from "../i18n/messages";
import { Button } from "./ui/button";

const dismissed = "taller:deferred-release";
let later = "";

function entry(doc: Document) {
  return doc.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute("src");
}

// Compare the shell actually being served, including after a rollback. A worker
// update by itself is never a reason to navigate away from someone's work.
export function UpdateNotice() {
  const t = useT();
  const [available, setAvailable] = useState("");
  useEffect(() => {
    const current = entry(document);
    if (!current) return;
    let active = true;
    let checking = false;
    async function check() {
      if (checking || document.hidden || !navigator.onLine) return;
      checking = true;
      try {
        const response = await fetch(import.meta.env.BASE_URL, { cache: "no-store", signal: AbortSignal.timeout(15000) });
        if (!response.ok) return;
        const next = entry(new DOMParser().parseFromString(await response.text(), "text/html"));
        if (!active || !next || !/\/assets\/index-[\w-]+\.js$/.test(next)) return;
        try { later = sessionStorage.getItem(dismissed) || later; } catch { /* Private browsing. */ }
        setAvailable(next !== current && next !== later ? next : "");
        if (next !== current) void navigator.serviceWorker?.getRegistration().then(reg => reg?.update()).catch(() => {});
      } catch { /* A failed check is safe to retry later. */ }
      finally { checking = false; }
    }
    void check();
    const timer = window.setInterval(check, 10 * 60_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, []);
  if (!available) return null;
  function defer() {
    later = available;
    try { sessionStorage.setItem(dismissed, available); } catch { /* Keep it in memory. */ }
    setAvailable("");
  }
  return <aside className="release-banner">
    <p role="status" className="release-banner__title">
      <RefreshCw size={18} aria-hidden />{t("release.ready")}
    </p>
    <div className="release-banner__actions">
      <Button type="button" variant="ghost" onClick={defer}>{t("release.later")}</Button>
      <Button type="button" variant="outline" onClick={() => {
        if (navigator.onLine && window.confirm(t("release.confirm"))) window.location.reload();
      }}>{t("release.update")}</Button>
    </div>
  </aside>;
}
