import { CitedComment } from "./ReviewQuote";
import { isNewTestament } from "../domain/sourcePackage";
import { BookMarked } from "lucide-react";
import { ConsultBlock } from "./ConsultBlock";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ReviewComment } from "../dcs/reviewComments";
import type { GlossaryEntry } from "../domain/glossary";
import { glossaryTarget, type GlossaryTarget } from "../domain/glossaryFromDraft";
import { groupOfWordAt, originalOfWord, type SourceLine, type StudyHelp, type StudySource } from "../domain/passageHelps";
import type { RefRange } from "../domain/usfmEdit";
import { CommentHeader } from "./NoteReviewThread";
import { useT } from "../i18n/messages";
import { GlossaryAsk, GlossaryDone, GlossaryPart, type GlossaryPlace, type GlossarySaved } from "./GlossaryFromWord";
import { HelpMarkdownView } from "./HelpMarkdownView";
import { bareWord, StudyReading, WhichText, type StudyOpen } from "./StudyPassage";
import { useDoor43Names } from "../useDoor43Names";

/** A word whose glossary is being added: the touched word, the words taken with it for an expression, and how it went. */
type Adding = { verse: number; index: number; indices: number[]; saved?: GlossarySaved };

type Props<T extends StudyHelp> = {
  sources: { ult: StudySource | null; ust: StudySource | null };
  /** The text in view, and the one the draft translates. */
  read: "ult" | "ust";
  own: "ult" | "ust";
  /** Changes the text in view; without it, only the one in view is read (the sheet of a word). */
  onRead?: (kind: "ult" | "ust") => void;
  book: string;
  range: RefRange;
  /** The verse of the box open in the draft. */
  current?: number;
  currentLine?: SourceLine;
  notes: T[];
  keywords: T[];
  questions: T[];
  /** The introductions of the book and of the chapter: a line each over the passage, as they are of no verse. */
  intro?: { book: T[]; chapter: T[] };
  /** The open comments of the review about a verse, and those about none. */
  commentsAt?: (verse: number) => ReviewComment[];
  loose?: ReviewComment[];
  /** What the person wrote in the row of a verse: its words are offered as the answer for the glossary. */
  draftAt: (verse: number) => string;
  /** Where to save in the glossary; none: the glossary is not offered (nobody signed in, a trial). */
  glossary: GlossaryPlace | null;
  /** «Seguir con mi borrador»: back to the box of a verse. */
  onDraft: (verse: number) => void;
  /** What is beside the control of the text (the person's notes). */
  tools?: ReactNode;
  inline?: boolean;
  initialOpen?: StudyOpen | null;
  /** Changes when the column may have come into view (a panel of the phone, a layer closed): taken to the verse in hand. */
  view?: string;
};

/**
 * The column beside the draft, read as «Estudiar» reads a passage (Abel, 1 December, variant A): one text, each word
 * touched, what a verse has at its end, one help open at a time under its verse. The verse being written is marked and
 * the column follows it; never the other way round. A touched word brings its part of the glossary, and adding to it
 * is done from there.
 */
export function EditorReading<T extends StudyHelp>({ sources, read, own, onRead, book, range, current, currentLine, notes, keywords, questions, intro, commentsAt, loose, draftAt, glossary, onDraft, tools, inline, initialOpen, view }: Props<T>) {
  const t = useT();
  const [adding, setAdding] = useState<Adding | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const source = sources[read];
  const other = sources[read === "ult" ? "ust" : "ult"];
  const entries: GlossaryEntry[] = glossary?.entries ?? [];

  // The column follows the verse being written: brought to the top of the column (and not the page: on a computer
  // that would move the draft too), also when the column comes into view on a phone.
  useEffect(() => {
    const scroller = box.current?.closest<HTMLElement>("[data-reading-scroll]") ?? null;
    const verse = current !== undefined ? box.current?.querySelector<HTMLElement>(`[data-sv="${current}"]`) : null;
    // Not on screen (the other panel of a phone, the person's notes): nothing to measure until it comes back.
    if (!scroller || !verse || !scroller.getClientRects().length) return;
    const top = verse.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 8;
    scroller.scrollTo({ top: Math.max(0, top), behavior: "auto" });
  }, [current, view, Boolean(source)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Follow long verses within the reading column without moving the draft or its keyboard.
  useEffect(() => {
    if (!currentLine || read !== own) return;
    const scroller = box.current?.closest<HTMLElement>("[data-reading-scroll]");
    const words = box.current?.querySelectorAll<HTMLElement>(".sp-w--line");
    if (!scroller || !words?.length || !scroller.getClientRects().length) return;
    const bounds = scroller.getBoundingClientRect();
    const top = words[0]!.getBoundingClientRect().top;
    if (top < bounds.top || words[words.length - 1]!.getBoundingClientRect().bottom > bounds.bottom) {
      scroller.scrollTop += top - bounds.top - 8;
    }
  }, [currentLine?.line, currentLine?.verse, read, own, view]);

  if (!source) return null;
  const tag = (which: "ult" | "ust") => sources[which]?.short || which.toUpperCase();
  const name = (which: "ult" | "ust") => t(which === "ult" ? "fa.literal" : "fa.simple");
  /** What touched words are in the glossary; several are said as the verse says them, from the first to the last. */
  const targetOf = (verse: number, indices: number[], words: string[]): GlossaryTarget => {
    const sorted = [...indices].sort((a, b) => a - b);
    const said = sorted.length > 1 ? words.slice(sorted[0], sorted[sorted.length - 1]! + 1).map(bareWord).filter(Boolean).join(" ") : undefined;
    return glossaryTarget(entries, sorted.map((index) => ({ word: words[index] ?? "", group: groupOfWordAt({ source, book, chapter: range.chapter, verse, index }) })), said);
  };

  return (
    <div className="se-read" ref={box}>
      {onRead || tools ? (
        <div className="se-read__bar">
          {onRead ? <WhichText sources={sources} read={read} onRead={onRead} /> : null}
          {tools}
        </div>
      ) : null}
      {read !== own ? <p className="se-read__other">{t("se.readingOther").replace("{other}", `${name(read)} (${tag(read)})`).replace("{own}", name(own))}</p> : null}
      {intro && (intro.book.length || intro.chapter.length) ? (
        <div className="se-read__intros">
          {(["book", "chapter"] as const).map((which) =>
            intro[which].length ? (
              <details key={which} className="se-read__intro">
                <summary>{which === "book" ? t("se.bookIntro") : t("se.chapterIntro").replace("{n}", String(range.chapter))}</summary>
                {intro[which].map((row) => (
                  <div key={row.id} className="sp-card__body">
                    <HelpMarkdownView content={row.body} />
                  </div>
                ))}
              </details>
            ) : null,
          )}
        </div>
      ) : null}
      <div className="sp-text se-read__text" data-guide="words">
        {/* Another text read is another reading: what was open in the one before closes. */}
        <StudyReading
          key={read}
          source={source}
          other={other}
          book={book}
          range={range}
          notes={notes}
          keywords={keywords}
          questions={questions}
          current={current}
          currentLine={read === own ? currentLine : undefined}
          currentLabel={t("se.nowInDraft")}
          asWritten
          display={inline ? { className: "rv-source__text", showNumber: range.from !== range.to, showHebrew: false } : undefined}
          initialOpen={initialOpen}
          onOpenChange={(open) => setAdding((now) => (now && open?.kind === "word" && open.verse === now.verse && open.index === now.index ? now : null))}
          extra={(verse) => {
            const rows = commentsAt?.(verse) ?? [];
            return rows.length ? { label: t("se.verseReview"), title: t("se.reviewOfVerse").replace("{ref}", `${range.chapter}:${verse}`), count: rows.length, body: <Comments rows={rows} /> } : null;
          }}
          pick={
            adding && !adding.saved
              ? {
                  verse: adding.verse,
                  indices: adding.indices,
                  // Another word of the verse is one more of the expression (touched again, one less); the word asked
                  // about stays, and a word with nothing of the original under it cannot be one.
                  onTouch: (index) =>
                    setAdding((now) => {
                      if (!now || index === now.index) return now;
                      if (now.indices.includes(index)) return { ...now, indices: now.indices.filter((at) => at !== index) };
                      return groupOfWordAt({ source, book, chapter: range.chapter, verse: now.verse, index }) ? { ...now, indices: [...now.indices, index] } : now;
                    }),
                }
              : null
          }
          wordPart={
            glossary && read === own
              ? ({ verse, index }) => {
                  const words = verse.words.map((word) => word.text);
                  const mine = adding && adding.verse === verse.verse && adding.index === index ? adding : null;
                  const back = () => setAdding(null);
                  if (mine?.saved) {
                    const target = targetOf(verse.verse, mine.indices, words);
                    return { replace: <GlossaryDone saved={mine.saved} english={target.kind === "word" ? target.english : (words[index] ?? "")} onDraft={() => { setAdding(null); onDraft(verse.verse); }} onChange={() => setAdding({ ...mine, saved: undefined })} /> };
                  }
                  if (mine) {
                    const target = targetOf(verse.verse, mine.indices, words);
                    if (target.kind !== "word") return { part: <GlossaryPart target={target} onAdd={back} /> };
                    const original = [...new Set(mine.indices)].sort((a, b) => a - b).map((at) => originalOfWord({ source, book, chapter: range.chapter, verse: verse.verse, index: at })).filter((word, at, all) => word && all.indexOf(word) === at).join(" ");
                    return {
                      replace: (
                        <GlossaryAsk
                          target={target}
                          original={isNewTestament(book) ? original : ""}
                          draft={draftAt(verse.verse)}
                          example={`${book.toUpperCase()} ${range.chapter}:${verse.verse}`}
                          place={glossary}
                          onBack={back}
                          onSaved={(saved) => setAdding((now) => (now && now.verse === mine.verse && now.index === mine.index ? { ...now, saved } : now))}
                        />
                      ),
                    };
                  }
                  const target = targetOf(verse.verse, [index], words);
                  return target.kind === "little" ? null : {
                    part: <ConsultBlock title={t("gl.title")} icon={BookMarked}>
                      <GlossaryPart target={target} onAdd={() => setAdding({ verse: verse.verse, index, indices: [index] })} />
                    </ConsultBlock>,
                  };
                }
              : undefined
          }
        />
      </div>
      {loose?.length ? <LooseComments rows={loose} /> : null}
    </div>
  );
}

/**
 * The comments of the review about no verse of the draft (or about a verse it does not have), newest first, with the
 * place each names: at the foot of the column, and in its place when the texts could not be read.
 */
export function LooseComments({ rows }: { rows: ReviewComment[] }) {
  const t = useT();
  return (
    <section className="se-read__loose" id="se-review-loose">
      <h3 className="se-read__loose-title">{t("se.reviewNoVerse")}</h3>
      <Comments rows={[...rows].reverse()} withPlace />
    </section>
  );
}

/** Comments of the review, with who made them (and the place they name, when they are not under it). */
function Comments({ rows, withPlace }: { rows: ReviewComment[]; withPlace?: boolean }) {
  const t = useT();
  const nameOf = useDoor43Names(rows.map((row) => row.by));
  return (
    <ul className="rv-comments se-read__comments">
      {rows.map((row) => (
        <li key={row.id} className="rv-comment review-card">
          {withPlace && row.ref && <p className="rv-comment__where">{row.ref}</p>}
          <CommentHeader author={row.by ? nameOf(row.by) : ""} at={row.at} edited={row.edited}>
            <span className="rv-comment__state">{t("rv.stateOpen")}</span>
          </CommentHeader>
          <CitedComment text={row.text} />
        </li>
      ))}
    </ul>
  );
}
