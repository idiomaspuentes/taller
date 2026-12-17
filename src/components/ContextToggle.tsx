import { flushSync } from "react-dom";
import { BookOpen } from "lucide-react";
import { useT } from "../i18n/messages";
import "./ContextToggle.css";

export function ContextToggle({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  const t = useT();
  function toggle() {
    if (document.startViewTransition && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      document.startViewTransition(() => flushSync(onToggle));
    } else onToggle();
  }
  return <button type="button" className="focus-context" aria-expanded={expanded} onClick={toggle}>
    <BookOpen size={18} aria-hidden />{t(expanded ? "focus.hide" : "focus.show")}
  </button>;
}
