import type { KeyboardEvent, ReactNode } from "react";
import type { AvanceLevel } from "../domain/avance";
import { useT, type MessageKey } from "../i18n/messages";

const LABEL: Record<AvanceLevel, MessageKey> = { mio: "av.mine", equipo: "av.team", todo: "av.all" };

type Props = {
  /** The level shown, one of `levels`. */
  level: AvanceLevel;
  /** The levels this person has; with only one, there is nothing to choose and no tabs are drawn. */
  levels: readonly AvanceLevel[];
  onLevel: (level: AvanceLevel) => void;
  /** What the level shows. */
  children: ReactNode;
};

/**
 * «Avance» (Abel, 7 December 2026): how the work goes, in one place. Three levels as tabs under the title: «Lo mío»
 * (what the person did), «Mi equipo» (how their phase goes) and «Todo» (every book of the space).
 */
export function AvanceView({ level, levels, onLevel, children }: Props) {
  const t = useT();
  // The tabs as the keyboard expects them: arrows move between them, Home and End go to the ends.
  function onTabKey(event: KeyboardEvent<HTMLDivElement>) {
    const at = levels.indexOf(level);
    const to =
      event.key === "ArrowRight" ? (at + 1) % levels.length
      : event.key === "ArrowLeft" ? (at + levels.length - 1) % levels.length
      : event.key === "Home" ? 0
      : event.key === "End" ? levels.length - 1
      : -1;
    if (to < 0) return;
    event.preventDefault();
    onLevel(levels[to]);
    document.getElementById(`av-tab-${levels[to]}`)?.focus();
  }

  return (
    <div className="avance">
      <div className="avance__head">
        <h1 className="hub-title">{t("nav.avance")}</h1>
        {levels.length > 1 ? (
          <div className="avance-levels" role="tablist" aria-label={t("av.levels")} onKeyDown={onTabKey}>
            {levels.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`av-tab-${id}`}
                aria-selected={level === id}
                aria-controls={level === id ? "av-panel" : undefined}
                tabIndex={level === id ? 0 : -1}
                className="avance-level"
                onClick={() => onLevel(id)}
              >
                {t(LABEL[id])}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {levels.length > 1 ? (
        <div id="av-panel" role="tabpanel" aria-labelledby={`av-tab-${level}`} className="avance__panel">
          {children}
        </div>
      ) : (
        <div className="avance__panel">{children}</div>
      )}
    </div>
  );
}
