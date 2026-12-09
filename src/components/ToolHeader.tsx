import type { ReactNode } from "react";
import { ChevronLeft, Info } from "lucide-react";
import { useT } from "../i18n/messages";
import { MoreMenu, type MoreItem } from "./MoreMenu";
import { useAboutEntry } from "./introSlot";
import { setNotesSlot, useNotesEntry } from "./notesSlot";
import { GuideButton } from "./GuideButton";
import { useHasGuide } from "../guide";

type Props = {
  /** What is in hand: the passage, or the name of the step. One line; it is cut short when it does not fit. */
  title: ReactNode;
  /** The step, the task, how far along: wraps below the controls so progress is not cut short. */
  meta?: ReactNode;
  onBack: () => void;
  /** What the tool can do besides its work (the glossary, the chapter): rows of «Más», each with what it is for. */
  more?: MoreItem[];
  /** A second row under the name: a progress bar, the modes of the tool. */
  children?: ReactNode;
  /** What the task is for and how it is done, opened over the work: an «ⓘ» beside «Más». */
  info?: { label: string; onOpen: () => void };
};

/**
 * The header of every tool: the way back, what is in hand, and «Más» for everything else, with progress below. All the
 * tools share it, so that on a phone none of them spends the top of the screen on its name, and none puts an icon
 * there that says nothing to the team: what is not the work itself is a row of «Más», with a line that says what it
 * does (as in translationCore 4).
 */
export function ToolHeader({ title, meta, onBack, more = [], children, info: given }: Props) {
  const t = useT();
  // A step that says what it is for, in a tool that did not say it itself: the same «ⓘ».
  const about = useAboutEntry();
  const info = given ?? (about ? { label: t("af.aboutTask"), onOpen: about.open } : undefined);
  const notes = useNotesEntry();
  // Where there is a guide, «Guía» takes the corner of the «ⓘ»: an icon alone said nothing to the team, and what the
  // task is for is the guide's first step. «Sobre esta tarea» stays, first in «Más».
  const hasGuide = useHasGuide();
  const items: MoreItem[] = [
    ...(info && hasGuide ? [{ id: "about", label: info.label, hint: t("mm.aboutHint"), onSelect: info.onOpen }] : []),
    ...more,
    ...(notes ? [{ id: "notes", label: t("sn.tab"), hint: t("mm.notesHint"), count: notes.count, pressed: notes.open, onSelect: notes.toggle }] : []),
  ];
  return (
    <header className="th">
      <div className="th-row">
        <button type="button" className="th-back" onClick={onBack} aria-label={t("af.back")} title={t("af.back")}>
          <ChevronLeft size={20} aria-hidden />
        </button>
        <div className="th-name">
          <h1>{title}</h1>
        </div>
        <div className="th-actions">
          {/* Says to the notes that this tool has a header: they become a row of «Más» instead of a corner button. */}
          <span className="th-notes" ref={setNotesSlot} />
          <GuideButton />
          {info && !hasGuide ? (
            <button type="button" className="th-info" aria-haspopup="dialog" aria-label={info.label} title={info.label} onClick={info.onOpen}>
              <Info size={20} aria-hidden />
            </button>
          ) : null}
          <MoreMenu items={items} hideAbout />
        </div>
      </div>
      {meta ? <p className="th-meta">{meta}</p> : null}
      {children ? <div className="th-below">{children}</div> : null}
    </header>
  );
}
