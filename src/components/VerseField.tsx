import { useEffect } from "react";
import type { HintLine } from "./StepAsk";
import { Hints } from "./StepAsk";
import { HelpChecksHint } from "./HelpChecksHint";
import { VerseLines } from "./VerseLines";
import { expectedLines, lineShapes, type VerseShape } from "../domain/verseShape";
import { verseNotes, type VerseMarkup } from "../domain/verseMarkup";
import { useT } from "../i18n/messages";

/**
 * The field of one verse, written as the phase 1 editor writes it (`ScriptureEditorView`): a field to a line in a
 * verse of a poem, each set in as its line is in the text it is translated from, Enter to part a line; its notes
 * said under it, kept when it is saved; and under them, quietly, what Taller finds in it and what the verse calls
 * for. Without what only the chapter editor needs: saving by itself, arrows between verses, panes of sources.
 */
export function VerseField({
  id,
  text,
  shape,
  pattern,
  markup,
  hints,
  hintContext,
  disabled,
  autoFocus,
  ariaLabel,
  onChange,
}: {
  id: string;
  /** The verse, a line of text for each of its lines. */
  text: string;
  /** How the verse stands in the draft (`chapterShape`), and the marks of its lines in its source (`verseLeads`). */
  shape?: VerseShape;
  pattern: string[];
  /** What it has besides its words: its notes are said under it. */
  markup?: VerseMarkup;
  hints: HintLine[];
  hintContext?: { ref: string; sourceName: string; source?: string; translation: string };
  disabled?: boolean;
  /** The first line takes the cursor when the field appears. */
  autoFocus?: boolean;
  /** Its name, where no label of its own says it. */
  ariaLabel?: string;
  onChange: (text: string) => void;
}) {
  const t = useT();
  const least = expectedLines(shape, pattern);
  const notes = markup ? verseNotes(markup, text) : [];
  useEffect(() => {
    if (!autoFocus) return;
    const timer = window.setTimeout(() => document.getElementById(id)?.focus(), 30);
    return () => window.clearTimeout(timer);
    // Only when it appears: not again on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="vf">
      {least > 1 ? (
        <VerseLines
          id={id}
          text={text}
          least={least}
          shapes={(count) => lineShapes(count, shape, pattern) ?? []}
          placeholder={(line) => t("se.lineN").replace("{n}", String(line))}
          addLabel={t("se.addLine")}
          disabled={disabled}
          onChange={onChange}
          onFocus={() => undefined}
          onBlur={() => undefined}
        />
      ) : (
        <textarea id={id} className="scripture-editor__input vf-box" rows={4} value={text} disabled={disabled} aria-label={ariaLabel} onChange={(e) => onChange(e.target.value)} />
      )}
      {notes.map((note, at) => (
        <p key={at} className="vf-note" data-footnote>
          {t(note.kind === "crossref" ? (note.after ? "se.crossrefAt" : "se.crossrefStart") : note.after ? "se.footnoteAt" : "se.footnoteStart")
            .replace("{word}", note.after)
            .replace("{text}", note.says)}{" "}
          <span className="vf-note__stays">{t("se.noteStays")}</span>
        </p>
      ))}
      <HelpChecksHint text={text} kind="verse" doubleSpace quiet settle={1000} onFix={onChange} />
      <Hints lead={t("sa.mind")} lines={hints} context={hintContext} />
    </div>
  );
}
