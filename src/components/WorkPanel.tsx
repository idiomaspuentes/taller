import type { ReactNode, SyntheticEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useT } from "../i18n/messages";

export function WorkSource({ title, tools, children }: { title: string; tools?: ReactNode; children: ReactNode }) {
  return (
    <div className="work-source">
      <div className="work-heading"><strong>{title}</strong>{tools}</div>
      {children}
    </div>
  );
}

// Switching entries while writing must not dismiss the keyboard.
const keep = (event: SyntheticEvent) => event.preventDefault();

export function WorkStep({ back, label, onClick, editing, className = "", guide, caption }: {
  back?: boolean;
  label: string;
  onClick: () => void;
  editing?: boolean;
  className?: string;
  guide?: string;
  caption?: string;
}) {
  const t = useT();
  return (
    <button type="button" className={className + (back ? " work-back" : " work-forward")} aria-label={label}
      title={label} data-guide={guide} onClick={onClick} onPointerDown={editing ? keep : undefined} onMouseDown={editing ? keep : undefined}>
      {back && <ChevronLeft size={17} aria-hidden />}
      <span>{caption ?? t(back ? "rv.previousShort" : "rv.nextShort")}</span>
      {!back && <ChevronRight size={17} aria-hidden />}
    </button>
  );
}
