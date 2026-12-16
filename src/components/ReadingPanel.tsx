import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Maximize, Minimize } from "lucide-react";
import { revealReading } from "./readingVisibility";
import { useT } from "../i18n/messages";

type Panel = {
  id: string; label: string; title: ReactNode; action: ReactNode; children: ReactNode;
  onLeave: () => void; dismiss: () => void; inline: boolean;
};

export function ReadingPanel({ id, label, title, action, children, onLeave, dismiss, inline }: Panel) {
  const t = useT();
  const panel = useRef<HTMLDivElement>(null);
  const [large, enlarge] = useState(false);
  const drag = useRef<number | null>(null);
  const moved = useRef(false);
  const close = useRef(dismiss);
  close.current = dismiss;

  // Keep the sheet in its own verse for focus order, even inside a scrolling editor or dialog.
  useLayoutEffect(() => {
    if (inline) return;
    const node = panel.current!;
    const media = matchMedia("(max-width: 1023px)");
    const other = () => close.current();
    function reset() {
      document.removeEventListener("reading-sheet-open", other);
      node.removeAttribute("popover");
      node.classList.remove("sp-sheet");
      node.parentElement?.classList.remove("sp-with-sheet", "sp-with-large-sheet");
    }
    function update() {
      reset();
      if (!media.matches) return;
      document.dispatchEvent(new Event("reading-sheet-open"));
      node.classList.add("sp-sheet");
      node.parentElement?.classList.add("sp-with-sheet");
      if (node.showPopover && node.isConnected) {
        node.setAttribute("popover", "manual");
        node.showPopover();
      }
      document.addEventListener("reading-sheet-open", other);
    }
    update();
    media.addEventListener("change", update);
    return () => { reset(); media.removeEventListener("change", update); };
  }, [inline]);

  useLayoutEffect(() => {
    const node = panel.current;
    if (!node?.classList.contains("sp-sheet")) return;
    node.parentElement?.classList.toggle("sp-with-large-sheet", large);
    const button = node.parentElement?.querySelector<HTMLElement>(".sp-w--touched, .sp-vx__b[aria-expanded=true]");
    if (button) revealReading(node, button);
  }, [large]);

  const resize = large ? t("reader.shrink") : t("reader.expand");
  return <div ref={panel} id={id} className="sp-card sp-reader" role="region" aria-label={label}
    data-large={large} onKeyDown={e => {
      if (e.key === "Escape" && !e.defaultPrevented) { e.stopPropagation(); onLeave(); }
    }}>
    <div className="sp-card__head">
      <button type="button" className="sp-grip" aria-label={t("reader.resize")}
        onPointerDown={e => { moved.current = false; drag.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerCancel={() => { drag.current = null; }}
        onPointerUp={e => {
          if (drag.current === null) return;
          const dy = e.clientY - drag.current;
          drag.current = null;
          if (Math.abs(dy) < 32) return;
          moved.current = true;
          if (!large && dy > 0) onLeave();
          else enlarge(dy < 0);
        }}
        onClick={e => { if (!moved.current || !e.detail) enlarge(!large); moved.current = false; }} />
      {title}
      <button type="button" className="sp-size" onClick={() => enlarge(!large)} aria-label={resize}>
        {large ? <Minimize size={17} aria-hidden /> : <Maximize size={17} aria-hidden />}<span>{resize}</span>
      </button>
      {action}
    </div>
    {children}
  </div>;
}
