import { Fragment } from "react";
import type { ChecklistData, ChecklistText } from "../dcs/checklistLoad";
import type { StudyHelp, StudySource } from "../domain/passageHelps";
import { ScriptureVerse } from "./StudyPassage";
import { readingBreaks } from "../domain/passageHelps";
import { tokenizeVersePlainText } from "../domain/helpQuoteMatch";

/** Resolve both texts in the same chapter, including links outside the current unit. */
export function TeamVerse({ texts, resource, label, book, chapter, verse, marked, notes }: {
  texts: ChecklistData["texts"];
  resource: ChecklistText;
  label: (resource: ChecklistText) => string;
  book: string;
  chapter: number;
  verse: number;
  marked?: readonly number[];
  notes?: StudyHelp[];
}) {
  const sourceOf = (id: ChecklistText): StudySource | null => {
    const text = texts[id];
    if (!text) return null;
    const verses = text.chapterReading?.(chapter) ?? text.reading ?? text.verses;
    return verses[verse]?.trim() ? { short: label(id), verses, alignments: text.alignments } : null;
  };
  const source = sourceOf(resource);
  if (!source) return null;
  return (
    <ScriptureVerse
      key={`${book}:${chapter}:${verse}:${resource}`}
      source={source}
      other={sourceOf(resource === "tpl" ? "tps" : "tpl")}
      lang={texts[resource]?.lang ?? "und"}
      book={book}
      chapter={chapter}
      verse={verse}
      marked={marked}
      notes={notes}
      className="ck-verse"
    />
  );
}

/** Only the quote picker owns word taps. Reading uses ScriptureVerse. */
export function QuoteVerse({ text, reading = text, marked, onToggle, loose }: {
  text: string;
  reading?: string;
  marked: readonly number[];
  onToggle: (index: number) => void;
  /** Words not tied to the original cannot be included in a quote. */
  loose?: (index: number) => boolean;
}) {
  const breaks = readingBreaks(reading);
  const on = new Set(marked);
  return (
    <span className="ck-verse">
      {tokenizeVersePlainText(text).map((token, index) => (
        <Fragment key={index}>
          {breaks.has(index) ? <br /> : null}
          <button type="button" className="ck-word" aria-pressed={on.has(index)} disabled={loose?.(index)} onClick={() => onToggle(index)}>
            {token}
          </button>
        </Fragment>
      ))}
    </span>
  );
}
