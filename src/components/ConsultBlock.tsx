import { ResourceBoundary } from "./ResourceBoundary";
import { useId, useRef, useState, type ReactNode } from "react";
import { Minus, Plus, type LucideIcon } from "lucide-react";

export function ConsultBlock({ title, icon: Icon, count, initial = false, hidden, children }: {
  title: string; icon: LucideIcon; count?: number; initial?: boolean; hidden?: boolean; children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(initial);
  const [visited, setVisited] = useState(initial);
  const id = useId();
  const block = useRef<HTMLElement>(null);
  function toggle() {
    setVisited(true);
    setExpanded(!expanded);
    if (expanded) return;
    requestAnimationFrame(() => {
      const node = block.current;
      if (!node) return;
      const sheet = node.closest(".sp-reader");
      if (sheet && getComputedStyle(sheet).position === "fixed") {
        const header = sheet.querySelector(".sp-card__head")?.getBoundingClientRect().bottom ?? 0;
        const bounds = node.getBoundingClientRect();
        const room = sheet.getBoundingClientRect().bottom - 12;
        const shift = Math.min(bounds.top - header - 8, bounds.bottom - room);
        if (shift > 0 || bounds.top < header) sheet.scrollTop += shift;
      } else node.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }
  return <section ref={block} className="consultBlock" hidden={hidden}>
    <button type="button" className="consultTitle" aria-expanded={expanded} aria-controls={id} onClick={toggle}>
      <Icon size={18} aria-hidden /><span>{title}</span>
      {!!count && <small>{count}</small>}
      {expanded ? <Minus size={18} aria-hidden /> : <Plus size={18} aria-hidden />}
    </button>
    <div className="consultBody" id={id} hidden={!expanded}>{(visited || hidden !== undefined) && <ResourceBoundary>{children}</ResourceBoundary>}</div>
  </section>;
}
