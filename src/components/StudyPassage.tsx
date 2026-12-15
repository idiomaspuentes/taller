import { useId, useEffect, useMemo, useState, type ReactNode, type Ref } from "react";
import { isNewTestament } from "../domain/sourcePackage";
import { NotebookPen } from "lucide-react";
import { keywordAtWord, keywordIndices, notesAtWord, originalOfWord, otherSays, phraseOf, studyVerse, type PlacedHelp, type SourceLine, type StudyHelp, type StudySource, type VerseStudy } from "../domain/passageHelps";
import type { RefRange } from "../domain/usfmEdit";
import { useT } from "../i18n/messages";
import { HelpMarkdownView } from "./HelpMarkdownView";

/**
 * What is open under a verse: what a touched word is about, all the verse's notes, its questions, or what the screen
 * that reads the passage adds to a verse (the review's comments, in the editor of the draft).
 */
export type StudyOpen = { verse: number; page: number } & ({ kind: "word"; index: number } | { kind: "notes" } | { kind: "questions" } | { kind: "extra" });

/** What a screen adds at the end of a verse besides its notes and questions: a button with a count, and what it opens. */
export type VerseExtra = { label: string; title: string; count: number; body: ReactNode };

/** What a screen adds to the help of a touched word, after what the other text says; `replace` takes the help's place. */
export type WordPart = { part?: ReactNode; replace?: ReactNode };

type Props<T extends StudyHelp> = {
  /** The two source texts; `read` is the one in view. */
  sources: { ult: StudySource | null; ust: StudySource | null };
  read: "ult" | "ust";
  onRead: (kind: "ult" | "ust") => void;
  book: string;
  range: RefRange;
  /** The chapter, when it is read whole around the passage; `null`: the passage alone. */
  chapter: RefRange | null;
  /** Whether the chapter can be read whole (it has verses outside the passage), and how to change it. */
  canWhole: boolean;
  onWhole: (whole: boolean) => void;
  notes: T[];
  keywords: T[];
  questions: T[];
  /** Where the passage starts, to open the reading there. */
  passageRef?: Ref<HTMLDivElement>;
  /** Write something about the passage in the person's notes. */
  onJot?: (text: string) => void;
};

/** «Literal · ULT / Simple · UST»: which of the two texts is read. The same control wherever a passage is read. */
export function WhichText({ sources, read, onRead }: { sources: { ult: StudySource | null; ust: StudySource | null }; read: "ult" | "ust"; onRead: (kind: "ult" | "ust") => void }) {
  const t = useT();
  return (
    <div className="pe-seg sp-which" role="radiogroup" aria-label={t("fa.whichText")}>
      {(["ult", "ust"] as const).map((kind) => (
        <button key={kind} type="button" role="radio" aria-checked={read === kind} className="pe-seg__opt" disabled={!sources[kind]} onClick={() => onRead(kind)}>
          {t(kind === "ult" ? "fa.literal" : "fa.simple")} · {sources[kind]?.short || kind.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

/**
 * The passage of «Estudiar», read in one text and touched: a word opens, under its verse, what the original says there,
 * what the other text says, and the notes about it; at the end of each verse, all its notes and its questions. One
 * thing is open at a time. Only the key words carry a mark, so the text reads as text; any word of the passage can be
 * touched. The chapter around the passage is there to read, quieter, and is not touched.
 */
export function StudyPassage<T extends StudyHelp>({ sources, read, onRead, book, range, chapter, canWhole, onWhole, notes, keywords, questions, passageRef, onJot }: Props<T>) {
  const t = useT();
  const source = sources[read];
  const other = sources[read === "ult" ? "ust" : "ult"];
  if (!source) return null;
  const around = (from: number, to: number) => {
    const rows = [];
    for (let verse = from; verse <= to; verse++)
      if (source.verses[verse]) rows.push(
        <ScriptureVerse key={verse} source={source} other={other} book={book} chapter={range.chapter} verse={verse} showNumber asWritten={false} />,
      );
    return rows.length ? <div className="sp-around" lang="en">{rows}</div> : null;
  };

  return (
    <div className="sp">
      <WhichText sources={sources} read={read} onRead={onRead} />

      <div className="sp-text">
        {chapter && range.from > chapter.from ? around(chapter.from, range.from - 1) : null}
        <div className={chapter ? "sp-passage" : "sp-passage sp-passage--alone"} ref={passageRef}>
          <div className="sp-passage__head">
            {chapter ? <p className="sp-passage__label">{t("fa.yourPassage")}</p> : null}
            {canWhole ? (
              <button type="button" className="pe-link sp-passage__scope" onClick={() => onWhole(!chapter)}>
                {chapter ? t("fa.onlyPassageLink") : t("fa.wholeChapterLink").replace("{n}", String(range.chapter))}
              </button>
            ) : null}
          </div>
          {/* Another text read is another reading: what was open in the one before closes. */}
          <StudyReading key={read} source={source} other={other} book={book} range={range} notes={notes} keywords={keywords} questions={questions} onJot={onJot} />
        </div>
        {chapter && chapter.to > range.to ? around(range.to + 1, chapter.to) : null}
      </div>
    </div>
  );
}

type VerseDisplay = {
  className?: string;
  lang?: string;
  marked?: readonly number[];
  only?: readonly number[];
  showNumber?: boolean;
  numberControl?: ReactNode;
  onActivate?: () => void;
  onInspect?: (word: { verse: number; index: number; word: string }) => void;
};

/** One verse inside another task. The task owns navigation and verse-level controls, the reader owns word help. */
export function ScriptureVerse({ source, other = null, book, chapter, verse, notes, keywords, current, currentLine, asWritten = true, ...display }: VerseDisplay & {
  source: StudySource;
  other?: StudySource | null;
  book: string;
  chapter: number;
  verse: number;
  notes?: StudyHelp[];
  keywords?: StudyHelp[];
  current?: number;
  currentLine?: SourceLine;
  asWritten?: boolean;
}) {
  const text = source.verses[verse];
  if (!text) return null;
  return (
    <StudyReading
      key={`${book}:${chapter}:${verse}:${source.short}:${text}`}
      source={source} other={other} book={book} range={{ chapter, from: verse, to: verse }}
      notes={notes ?? []} keywords={keywords ?? []} current={current} currentLine={currentLine} questions={[]} asWritten={asWritten} wordsAsButtons display={display}
    />
  );
}

type ReadingProps<T extends StudyHelp> = {
  display?: VerseDisplay;
  source: StudySource;
  other: StudySource | null;
  book: string;
  range: RefRange;
  notes: T[];
  keywords: T[];
  questions: T[];
  onJot?: (text: string) => void;
  /** The verse the person has in hand elsewhere (the box of the draft): marked, and said. */
  current?: number;
  currentLine?: SourceLine;
  /** What is said over the verse in hand. */
  currentLabel?: string;
  /** What a screen adds at the end of a verse. */
  extra?: (verse: number) => VerseExtra | null;
  /** What a screen adds to the help of a touched word. */
  wordPart?: (word: { verse: VerseStudy<T>; index: number; word: string }) => WordPart | null;
  /** Touches on the words of one verse taken by something else (more words for an expression): they open nothing. */
  pick?: { verse: number; indices: number[]; onTouch: (index: number) => void } | null;
  /** What is open when the reading is shown. */
  initialOpen?: StudyOpen | null;
  onOpenChange?: (open: StudyOpen | null) => void;
  /**
   * Every word a button, not only the key words: where touching any word leads to something that is nowhere else (its
   * glossary, in the editor), the keyboard and a screen reader reach every word too.
   */
  wordsAsButtons?: boolean;
  /**
   * The words as the text writes them, braces included. The editor of the draft reads the source this way: the
   * team copies the braces of the simple text into its own, and the source under the verse being written shows them.
   * «Estudiar» leaves them out, as it was decided on 16 October.
   */
  asWritten?: boolean;
};

/**
 * The verses of a passage as «Estudiar» reads them: each word touched, the key words marked, and at the end of each
 * verse what it has; one help open at a time, under its verse. «Estudiar» and the editor of the draft read the same way.
 */
export function StudyReading<T extends StudyHelp>({ source, other, book, range, notes, keywords, questions, onJot, current, currentLine, currentLabel, extra, wordPart, pick, initialOpen, onOpenChange, wordsAsButtons, asWritten, display }: ReadingProps<T>) {
  const [open, setOpen] = useState<StudyOpen | null>(initialOpen ?? null);
  const [jotted, setJotted] = useState("");
  useEffect(() => onOpenChange?.(open), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const verses = useMemo(() => {
    const out: VerseStudy<T>[] = [];
    for (let verse = range.from; verse <= range.to; verse++) out.push(studyVerse({ source, book, chapter: range.chapter, verse, notes, keywords, questions }));
    return out;
  }, [source, book, range, notes, keywords, questions]);
  const ref = (verse: number) => `${range.chapter}:${verse}`;
  const toggle = (next: StudyOpen) => {
    setJotted("");
    setOpen((now) => (now && now.verse === next.verse && now.kind === next.kind && (next.kind !== "word" || (now.kind === "word" && now.index === next.index)) ? null : next));
  };
  return (
    <>
      {verses.map((verse) => (
        <Verse
          key={verse.verse}
          verse={verse}
          open={open && open.verse === verse.verse ? open : null}
          where={ref(verse.verse)}
          current={current === verse.verse ? (currentLabel ?? "") : null}
          currentLine={currentLine?.verse === verse.verse ? currentLine : undefined}
          extra={extra?.(verse.verse) ?? null}
          wordPart={wordPart}
          display={display}
          wordsAsButtons={wordsAsButtons}
          asWritten={asWritten}
          pick={pick && pick.verse === verse.verse ? pick : null}
          onToggle={toggle}
          onPage={(page) => setOpen((now) => (now ? { ...now, page } : now))}
          onClose={() => setOpen(null)}
          card={(at) => ({ source, other, book, chapter: range.chapter, at, lang: display?.lang, embedded: Boolean(display) })}
          jotted={jotted}
          onJot={
            onJot
              ? (text) => {
                  onJot(text);
                  setJotted(text);
                }
              : undefined
          }
        />
      ))}
    </>
  );
}

type CardContext = { embedded: boolean; lang?: string; source: StudySource; other: StudySource | null; book: string; chapter: number; at: number };

function Verse<T extends StudyHelp>({
  verse,
  open,
  where,
  current,
  currentLine,
  extra,
  wordPart,
  display,
  wordsAsButtons,
  asWritten,
  pick,
  onToggle,
  onPage,
  onClose,
  card,
  jotted,
  onJot,
}: {
  display?: VerseDisplay;
  wordsAsButtons?: boolean;
  asWritten?: boolean;
  verse: VerseStudy<T>;
  open: StudyOpen | null;
  where: string;
  current: string | null;
  currentLine?: SourceLine;
  extra: VerseExtra | null;
  wordPart?: ReadingProps<T>["wordPart"];
  pick: ReadingProps<T>["pick"];
  onToggle: (open: StudyOpen) => void;
  onPage: (page: number) => void;
  onClose: () => void;
  card: (at: number) => CardContext;
  jotted: string;
  onJot?: (text: string) => void;
}) {
  const t = useT();
  const marked = keywordIndices(verse);
  // What the help in view is about stands out in the verse: the note's words, or the word touched when it has none;
  // while more words are taken for an expression, those words.
  const shown = open ? pageOf(verse, open) : null;
  const lit = new Set(pick ? pick.indices : shown?.kind === "note" ? shown.row.at : open?.kind === "word" ? [open.index] : []);
  const cardId = useId();
  for (const index of display?.marked ?? []) lit.add(index);
  return (
    <div className={current !== null ? "sp-verse sp-verse--current" : "sp-verse"} data-sv={verse.verse}>
      {current ? <p className="sp-now">{current}</p> : null}
      <p className={display?.className ? `sp-vt ${display.className}` : "sp-vt"} lang={display?.lang ?? "en"}>
        {display?.numberControl ?? (!display || display.showNumber ? <span className="sp-vn">{verse.verse}</span> : null)}
        {display?.only?.length && display.only[0] !== 0 ? "… " : null}
        {verse.words.map((word) => {
          if (display?.only && !display.only.includes(word.index)) return null;
          const touched = open?.kind === "word" && open.index === word.index;
          const inLine = currentLine && word.index >= currentLine.first && word.index <= currentLine.last;
          const className = ["sp-w", inLine ? "sp-w--line" : "", marked.has(word.index) ? "sp-w--key" : "", lit.has(word.index) ? "sp-w--lit" : "", touched ? "sp-w--touched" : "", word.implied ? "sp-w--implied" : ""].filter(Boolean).join(" ");
          // A double click or a drag to select words on a computer also clicks: it selects, and opens nothing.
          const touch = () => {
            if (window.getSelection()?.toString().trim()) return;
            if (display?.onInspect) return display.onInspect({ verse: verse.verse, index: word.index, word: word.text });
            display?.onActivate?.();
            if (pick) pick.onTouch(word.index);
            else onToggle({ kind: "word", verse: verse.verse, index: word.index, page: 0 });
          };
          return (
            <span key={word.index}>
              {/* A key word is a button of its own; any other word is touched with the finger or the mouse, and what
                  it opens is also in «Notas» at the end of the verse, so the keyboard and a screen reader reach it
                  there without a stop on every word. Where a word leads to more than its notes (the glossary, in the
                  editor) and while words are taken for an expression, every word is a button. */}
              {marked.has(word.index) || wordsAsButtons || pick ? (
                <button type="button" className={className} aria-haspopup={display?.onInspect ? "dialog" : undefined} aria-expanded={pick || display?.onInspect ? undefined : touched} aria-pressed={pick ? lit.has(word.index) : undefined} aria-controls={touched ? cardId : undefined} onClick={touch}>
                  {asWritten ? word.written : word.text}
                </button>
              ) : (
                <span className={className} onClick={touch}>
                  {asWritten ? word.written : word.text}
                </span>
              )}{word.breakAfter ? <br /> : " "}
            </span>
          );
        })}
        {display?.only?.length && !display.only.includes(verse.words.length - 1) ? "…" : null}
      </p>
      {!display && (verse.notes.length || verse.questions.length || extra) ? (
        <div className="sp-vx">
          {verse.notes.length ? (
            <button type="button" className="sp-vx__b" aria-expanded={open?.kind === "notes"} aria-controls={open?.kind === "notes" ? cardId : undefined} onClick={() => onToggle({ kind: "notes", verse: verse.verse, page: 0 })}>
              {t("fa.verseNotes")} <span className="sp-vx__n">{verse.notes.length}</span>
              <span className="sr-only"> {t("fa.ofVerse").replace("{ref}", where)}</span>
            </button>
          ) : null}
          {verse.questions.length ? (
            <button type="button" className="sp-vx__b" aria-expanded={open?.kind === "questions"} aria-controls={open?.kind === "questions" ? cardId : undefined} onClick={() => onToggle({ kind: "questions", verse: verse.verse, page: 0 })}>
              {t("fa.verseQuestions")} <span className="sp-vx__n">{verse.questions.length}</span>
              <span className="sr-only"> {t("fa.ofVerse").replace("{ref}", where)}</span>
            </button>
          ) : null}
          {extra ? (
            <button type="button" className="sp-vx__b" aria-expanded={open?.kind === "extra"} aria-controls={open?.kind === "extra" ? cardId : undefined} onClick={() => onToggle({ kind: "extra", verse: verse.verse, page: 0 })}>
              {extra.label} <span className="sp-vx__n">{extra.count}</span>
              <span className="sr-only"> {t("fa.ofVerse").replace("{ref}", where)}</span>
            </button>
          ) : null}
        </div>
      ) : null}
      {open ? <Card id={cardId} verse={verse} open={open} where={where} extra={extra} wordPart={wordPart} onPage={onPage} onClose={onClose} context={card(open.kind === "word" ? open.index : -1)} jotted={jotted} onJot={onJot} /> : null}
    </div>
  );
}

/** The help in view of what is open: a note (of a word, or of the verse) or a question, and how many there are. */
function pageOf<T extends StudyHelp>(verse: VerseStudy<T>, open: StudyOpen): { kind: "note"; row: PlacedHelp<T>; n: number; total: number } | { kind: "question"; row: T; n: number; total: number } | null {
  if (open.kind === "extra") return null;
  const list = open.kind === "word" ? notesAtWord(verse, open.index) : open.kind === "notes" ? verse.notes : null;
  if (list) {
    if (!list.length) return null;
    const n = Math.min(open.page, list.length - 1);
    return { kind: "note", row: list[n]!, n, total: list.length };
  }
  if (!verse.questions.length) return null;
  const n = Math.min(open.page, verse.questions.length - 1);
  return { kind: "question", row: verse.questions[n]!, n, total: verse.questions.length };
}

/** A word as the help names it: without the punctuation around it. */
export const bareWord = (text: string) => text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

function Card<T extends StudyHelp>({
  id,
  verse,
  open,
  where,
  extra,
  wordPart,
  onPage,
  onClose,
  context,
  jotted,
  onJot,
}: {
  id: string;
  verse: VerseStudy<T>;
  open: StudyOpen;
  where: string;
  extra: VerseExtra | null;
  wordPart?: ReadingProps<T>["wordPart"];
  onPage: (page: number) => void;
  onClose: () => void;
  context: CardContext;
  jotted: string;
  onJot?: (text: string) => void;
}) {
  const t = useT();
  const shown = pageOf(verse, open);
  const close = (
    <button type="button" className="sp-quiet" onClick={onClose}>
      {t("fa.close")}
    </button>
  );
  const pager = shown && shown.total > 1 ? (
    <div className="sp-pager">
      <button type="button" className="sp-pg" disabled={shown.n === 0} onClick={() => onPage(shown.n - 1)}>
        {t("fa.prev")}
      </button>
      <button type="button" className="sp-pg" disabled={shown.n === shown.total - 1} onClick={() => onPage(shown.n + 1)}>
        {t("fa.next")}
      </button>
    </div>
  ) : null;
  const jot = (text: string) =>
    onJot ? (
      <button type="button" className="pe-link sp-jot" onClick={() => onJot(text)}>
        <NotebookPen size={15} aria-hidden /> {jotted === text ? t("fa.jotted") : t("fa.jot")}
      </button>
    ) : null;
  const label = open.kind === "extra" && extra ? extra.title : t(open.kind === "questions" ? "fa.questionsOfVerse" : "fa.notesOfVerse").replace("{ref}", where);

  let head;
  if (open.kind === "word") {
    const word = bareWord(verse.words[open.index]!.text);
    const added = wordPart?.({ verse, index: open.index, word }) ?? null;
    // What the screen puts in the help's place (a question about the word): only that, in the same band.
    if (added?.replace) {
      return (
        <div className="sp-card" id={id} role="region" aria-label={label}>
          {added.replace}
        </div>
      );
    }
    const original = originalOfWord({ source: context.source, book: context.book, chapter: context.chapter, verse: verse.verse, index: open.index });
    // What the other text says: for the note's words when the word has one (a single word of a phrase seldom has its
    // own counterpart), else for the word.
    const indices = shown?.kind === "note" && shown.row.at.length ? shown.row.at : [open.index];
    const says = context.other ? otherSays({ from: context.source, to: context.other, book: context.book, chapter: context.chapter, verse: verse.verse, indices }) : null;
    const keyword = keywordAtWord(verse, open.index);
    head = (
      <>
        <div className="sp-card__head">
          <p className="sp-card__word">
            <span className="sp-card__w" lang={context.lang ?? "en"}>
              {word}
            </span>
            {original ? (
              <bdi className="sp-heb" lang={isNewTestament(context.book) ? "grc" : "hbo"} dir="auto">
                {original}
              </bdi>
            ) : null}
          </p>
          {close}
        </div>
        {context.other && (says || verse.words[open.index]!.implied) ? (
          <p className="sp-card__other">
            <span className="sp-tag">{context.other.short}</span>
            {says ? <span lang="">{says}</span> : <span>{t("fa.implied").replace("{text}", context.source.short).replace("{other}", context.other.short)}</span>}
          </p>
        ) : null}
        {added?.part ?? null}
        {keyword ? (
          <details className="sp-card__part sp-kw" key={keyword.help.id}>
            <summary>
              <span className="sp-tag">{t("fa.keyword")}</span> {keyword.help.title}
            </summary>
            <div className="sp-card__body">
              <HelpMarkdownView content={keyword.help.body} />
            </div>
          </details>
        ) : null}
        {!shown && (!context.embedded || (!original && !says && !keyword && !(context.other && verse.words[open.index]!.implied))) ? (
          <p className="sp-card__part sp-none">{t(context.embedded ? "fa.wordNoData" : "fa.wordNoNotes")}</p>
        ) : null}
        {shown ? null : jot(`«${word}» (${where}): `)}
      </>
    );
  } else {
    head = (
      <div className="sp-card__head">
        <p className="sp-card__title">{label}</p>
        {close}
      </div>
    );
  }

  return (
    <div className="sp-card" id={id} role="region" aria-label={label}>
      {head}
      {open.kind === "extra" && extra ? (
        <div className="sp-card__part">{extra.body}</div>
      ) : shown?.kind === "note" ? (
        <div className="sp-card__part">
          <p className="sp-card__count">{shown.total > 1 ? t("fa.noteOf").replace("{n}", String(shown.n + 1)).replace("{total}", String(shown.total)) : t("fa.note")}</p>
          {phraseOf(verse, shown.row.at) ? (
            <p className="sp-card__quote" lang={context.lang ?? "en"}>
              {phraseOf(verse, shown.row.at)}
            </p>
          ) : shown.row.help.title && shown.row.help.title !== shown.row.help.quote ? (
            <p className="sp-card__quote">{shown.row.help.title}</p>
          ) : null}
          {shown.row.help.body ? (
            <div className="sp-card__body">
              <HelpMarkdownView content={shown.row.help.body} />
            </div>
          ) : null}
          {pager}
          {jot(`${phraseOf(verse, shown.row.at) ? `«${phraseOf(verse, shown.row.at)}» ` : ""}(${where}): `)}
        </div>
      ) : shown?.kind === "question" ? (
        <div className="sp-card__part">
          <p className="sp-card__count">{shown.total > 1 ? t("fa.questionOf").replace("{n}", String(shown.n + 1)).replace("{total}", String(shown.total)) : t("fa.question")}</p>
          <p className="sp-card__q">{shown.row.title}</p>
          {shown.row.body && shown.row.body !== shown.row.title ? (
            <details className="sp-ans" key={shown.row.id}>
              <summary>{t("fa.seeAnswer")}</summary>
              <div className="sp-card__body">
                <HelpMarkdownView content={shown.row.body} />
              </div>
            </details>
          ) : null}
          {pager}
        </div>
      ) : null}
    </div>
  );
}
