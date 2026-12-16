import type { ReactNode } from "react";
import { readingBreaks, type StudyHelp, type StudySource } from "../domain/passageHelps";
import { useT } from "../i18n/messages";
import { ScriptureVerse } from "./StudyPassage";
import { useReadingHelps } from "./useReadingHelps";

export function ReviewSourceBar({ label, sources, selected, onSelect }: {
  label: string;
  sources: StudySource[];
  selected: StudySource;
  onSelect: (source: StudySource) => void;
}) {
  const t = useT();
  return (
    <div className="rv-source__bar">
      <strong>{label}</strong>
      {sources.length > 1 ? (
        <div className="rv-source__switch" role="group" aria-label={t("fa.whichText")}>
          {sources.map((source) => (
            <button type="button" key={source.short} aria-pressed={source === selected}
              aria-label={`${source.short} · ${t(/ust|gst|tps/i.test(source.short) ? "fa.simple" : "fa.literal")}`}
              onClick={() => onSelect(source)}>
              {source.short}
            </button>
          ))}
        </div>
      ) : <span>{selected.short}</span>}
    </div>
  );
}

/** Blank lines and a trailing break do not create a source paragraph. */
export function reviewLineCount(source: StudySource, verse: number): number {
  const text = source.verses[verse]?.trim();
  return text ? 1 + readingBreaks(text).size : 0;
}

export function ReviewSourceVerse({ guide, defer, notes: existing, ...props }: {
  source: StudySource;
  other?: StudySource;
  book: string;
  chapter: number;
  verse: number;
  marked?: readonly number[];
  excerpt?: readonly number[];
  lang?: string;
  guide?: boolean;
  defer?: boolean;
  notes?: StudyHelp[];
  verseActions?: ReactNode;
  showNumber?: boolean;
  renderLine?: (index: number, source: ReactNode) => ReactNode;
  numberControl?: ReactNode;
}) {
  const { notes, keywords } = useReadingHelps(props.book, props.chapter, props.verse, !defer);
  return (
    <ScriptureVerse {...props} notes={existing ?? notes} keywords={defer ? undefined : keywords} className="rv-source__text"
      notesGuide={guide ? "rv-notes" : undefined} showHebrew={false} />
  );
}
