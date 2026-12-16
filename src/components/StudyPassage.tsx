import { ReadingGlossary } from "./ReadingGlossary";
import { ConsultBlock } from "./ConsultBlock";
import { ReadingPanel } from "./ReadingPanel";
import { PassageContext, WordGrammar } from "./StudyPassageContext";
import { StudyAtlas } from "./StudyAtlas";
import { Columns2, Users } from "lucide-react";
import { useId, useRef, useEffect, useMemo, useState, type ReactNode, type Ref } from "react";
import { revealReading } from "./readingVisibility";
import { isNewTestament } from "../domain/sourcePackage";
import { AlignedReferents } from "./WordSheet";
import { alignmentGroupsForVerse } from "../domain/helpQuoteMatch";
import { useReadingHelps } from "./useReadingHelps";
import { Academy, Article, Comparison, Phrase } from "./ReadingDetails";
import { bookLabel } from "../domain/books";
import { useUiLanguage } from "../i18n/language";
import { NotebookPen, BookOpen, ChevronRight, ChevronLeft, X, StickyNote } from "lucide-react";
import { alignedPhrases, articlesAtWord, keywordMarked, readingArticles, keywordIndices, notesAtWord, groupOfWordAt, phraseOf, studyVerse, type PlacedHelp, type SourceLine, type StudyHelp, type StudySource, type VerseStudy } from "../domain/passageHelps";
import type { RefRange } from "../domain/usfmEdit";
import { useT } from "../i18n/messages";
import { HelpMarkdownView } from "./HelpMarkdownView";

/**
 * What is open under a verse: what a touched word is about, all the verse's notes, its questions, or what the screen
 * that reads the passage adds to a verse (the review's comments, in the editor of the draft).
 */
export type StudyOpen = { verse: number; page: number; back?: StudyOpen; returnPage?: number } & ({ kind: "word"; index: number } | { kind: "words" } | { kind: "notes" } | { kind: "questions" } | { kind: "extra" });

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
 * touched. The chapter around the passage is quieter and loads its helps on demand.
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
  notesGuide?: string;
  showHebrew?: boolean;
  emphasizeHebrew?: boolean;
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
  const key = [book, chapter, verse].join(":");
  const [requested, request] = useState("");
  const helps = useReadingHelps(book, chapter, verse, requested === key && (!notes || !keywords));
  // Review used to keep the same note highlighted when switching translations.
  const [remembered, remember] = useState<{ key: string; id: string }>();
  const available = notes ?? helps.notes;
  const page = remembered?.key === key ? available.filter(row => row.verse === verse).findIndex(row => row.id === remembered.id) : -1;
  if (!text) return null;
  return (
    <StudyReading
      key={`${book}:${chapter}:${verse}:${source.short}:${text}`}
      source={source} other={other} book={book} range={{ chapter, from: verse, to: verse }}
      initialOpen={page >= 0 ? { kind: "notes", verse, page } : null}
      onOpenChange={opened => {
        const row = opened?.kind === "notes" && available.filter(item => item.verse === verse)[opened.page];
        remember(row ? { key, id: row.id } : undefined);
      }}
      notes={available} keywords={keywords ?? helps.keywords} current={current} currentLine={currentLine} questions={[]} asWritten={asWritten} display={{ ...display, onActivate: () => { request(key); display.onActivate?.(); } }}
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
export function StudyReading<T extends StudyHelp>({ source, other, book, range, notes, keywords, questions, onJot, current, currentLine, currentLabel, extra, wordPart, pick, initialOpen, onOpenChange, asWritten, display }: ReadingProps<T>) {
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
          asWritten={asWritten}
          pick={pick && pick.verse === verse.verse ? pick : null}
          onToggle={toggle}
          onPage={(page) => setOpen((now) => (now ? { ...now, page } : now))}
          onDismiss={() => setOpen(null)} onClose={() => setOpen(open?.back ?? null)}
          card={(at) => ({ source, other, book, chapter: range.chapter, at, asWritten, showHebrew: display?.showHebrew, emphasizeHebrew: display?.emphasizeHebrew, lang: display?.lang, embedded: Boolean(display) })}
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

type CardContext = { asWritten?: boolean; showHebrew?: boolean; emphasizeHebrew?: boolean; embedded: boolean; lang?: string; source: StudySource; other: StudySource | null; book: string; chapter: number; at: number };

function Verse<T extends StudyHelp>({
  onDismiss,
  verse,
  open,
  where,
  current,
  currentLine,
  extra,
  wordPart,
  display,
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
  onDismiss: () => void;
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
  const articles = readingArticles(verse);
  const active = open?.kind === "words" ? articles[Math.min(open.page, articles.length - 1)] : null;
  const lit = new Set(pick ? pick.indices : active ? active.flatMap(row => row.at) : shown?.kind === "note" ? shown.row.at : open?.kind === "word" ? [open.index] : []);
  const cardId = useId();
  const opener = useRef<HTMLButtonElement | null>(null);
  const requested = useRef(false);
  const returnArticle = useRef<number | null>(null);
  const activate = (button: HTMLButtonElement, next: StudyOpen) => {
    opener.current = button;
    requested.current = true;
    onToggle(next);
  };
  useEffect(() => {
    if (returnArticle.current !== null) {
      const link = document.getElementById(cardId)?.querySelector<HTMLButtonElement>(`[data-article-page="${returnArticle.current}"]`);
      returnArticle.current = null;
      link?.focus({ preventScroll: true });
      link?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    // Only an explicit activation moves the pane. Paging, async data and editor dialogs leave it alone.
    if (!requested.current) return;
    requested.current = false;
    const button = opener.current;
    const card = document.getElementById(cardId);
    if (open && button && card) {
      if (open.back) card.querySelector<HTMLButtonElement>(".sp-quiet")?.focus({ preventScroll: true });
      revealReading(card, button);
    }
  }, [open, cardId]);
  const close = () => {
    if (open?.back) returnArticle.current = open.returnPage ?? null;
    onClose();
    if (open?.back || !opener.current) return;
    const button = opener.current;
    button.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      if (document.activeElement === button) button.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  };
  for (const index of display?.marked ?? []) lit.add(index);
  return (
    <div onKeyDown={event => {
      if (event.key === "Escape" && open && event.target === opener.current) {
        event.stopPropagation();
        close();
      }
    }} className={current !== null ? "sp-verse sp-verse--current" : "sp-verse"} data-sv={verse.verse}>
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
          const touch = (button: HTMLButtonElement) => {
            if (window.getSelection()?.toString().trim()) return;
            if (display?.onInspect) return display.onInspect({ verse: verse.verse, index: word.index, word: word.text });
            display?.onActivate?.();
            if (pick) pick.onTouch(word.index);
            else activate(button, { kind: "word", verse: verse.verse, index: word.index, page: 0 });
          };
          return (
            <span key={word.index} className={!pick && lit.has(word.index) && lit.has(word.index + 1) && !word.breakAfter ? "sp-linked" : undefined}>
              <button type="button" className={className} aria-haspopup={display?.onInspect ? "dialog" : undefined} aria-expanded={pick || display?.onInspect ? undefined : touched} aria-pressed={pick ? lit.has(word.index) : undefined} aria-controls={touched ? cardId : undefined} onClick={event => touch(event.currentTarget)}>
                {asWritten ? word.written : word.text}
              </button>{word.breakAfter ? <br /> : " "}
            </span>
          );
        })}
        {display?.only?.length && !display.only.includes(verse.words.length - 1) ? "…" : null}
      </p>
      {!display?.onInspect && !display?.only && (articles.length || verse.notes.length || verse.questions.length || extra) ? (
        <div className="sp-vx">
          {verse.notes.length ? (
            <button type="button" data-guide={display?.notesGuide} className="sp-vx__b" aria-expanded={open?.kind === "notes"} aria-controls={open?.kind === "notes" ? cardId : undefined} onClick={event => activate(event.currentTarget, { kind: "notes", verse: verse.verse, page: 0 })}>
              <StickyNote size={16} aria-hidden />{t("fa.verseNotes")} <span className="sp-vx__n">{verse.notes.length}</span>
              <span className="sr-only"> {t("fa.ofVerse").replace("{ref}", where)}</span>
            </button>
          ) : null}
          {articles.length ? (
            <button type="button" className="sp-vx__b" aria-expanded={open?.kind === "words"} aria-controls={open?.kind === "words" ? cardId : undefined} onClick={event => activate(event.currentTarget, { kind: "words", verse: verse.verse, page: 0 })}>
              <BookOpen size={16} aria-hidden />{t("reader.words")} <span className="sp-vx__n">{articles.length}</span>
              <span className="sr-only"> {t("fa.ofVerse").replace("{ref}", where)}</span>
            </button>
          ) : null}
          {verse.questions.length ? (
            <button type="button" className="sp-vx__b" aria-expanded={open?.kind === "questions"} aria-controls={open?.kind === "questions" ? cardId : undefined} onClick={event => activate(event.currentTarget, { kind: "questions", verse: verse.verse, page: 0 })}>
              {t("fa.verseQuestions")} <span className="sp-vx__n">{verse.questions.length}</span>
              <span className="sr-only"> {t("fa.ofVerse").replace("{ref}", where)}</span>
            </button>
          ) : null}
          {extra ? (
            <button type="button" className="sp-vx__b" aria-expanded={open?.kind === "extra"} aria-controls={open?.kind === "extra" ? cardId : undefined} onClick={event => activate(event.currentTarget, { kind: "extra", verse: verse.verse, page: 0 })}>
              {extra.label} <span className="sp-vx__n">{extra.count}</span>
              <span className="sr-only"> {t("fa.ofVerse").replace("{ref}", where)}</span>
            </button>
          ) : null}
        </div>
      ) : null}
      {open ? <Card key={open.kind === "word" ? open.index : open.kind} onToggle={next => { requested.current = true; onToggle(next); }} id={cardId} verse={verse} open={open} where={where} extra={extra} wordPart={wordPart} onPage={onPage} onDismiss={onDismiss} onClose={close} context={card(open.kind === "word" ? open.index : -1)} jotted={jotted} onJot={onJot} /> : null}
    </div>
  );
}

/** The help in view of what is open: a note (of a word, or of the verse) or a question, and how many there are. */
function pageOf<T extends StudyHelp>(verse: VerseStudy<T>, open: StudyOpen): { kind: "note"; row: PlacedHelp<T>; n: number; total: number } | { kind: "question"; row: T; n: number; total: number } | null {
  if (open.kind === "extra" || open.kind === "words") return null;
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
  onDismiss,
  id,
  onToggle,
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
  onToggle: (open: StudyOpen) => void;
  verse: VerseStudy<T>;
  open: StudyOpen;
  where: string;
  extra: VerseExtra | null;
  wordPart?: ReadingProps<T>["wordPart"];
  onPage: (page: number) => void;
  onDismiss: () => void;
  onClose: () => void;
  context: CardContext;
  jotted: string;
  onJot?: (text: string) => void;
}) {
  const t = useT();
  const shown = pageOf(verse, open);
  const language = useUiLanguage();
  const [hasRefs, setRefs] = useState(false);
  const selected = open.kind === "word" ? open.index : -1;
  const word = bareWord(verse.words[selected]?.text ?? "");
  const articles = readingArticles(verse);
  const articlePage = Math.min(open.page, articles.length - 1);
  const article = open.kind === "words" ? articles[articlePage] : undefined;
  const n = shown?.n ?? articlePage;
  const total = shown?.total ?? articles.length;
  const note = shown?.kind === "note" ? shown.row : null;

  const back = open.back;
  const leave = onClose;
  const label = word || (open.kind === "extra" && extra ? extra.title : open.kind === "words" ? t("reader.title") :
    t(open.kind === "questions" ? "fa.questionsOfVerse" : "fa.notesOfVerse").replace("{ref}", where));
  const added = open.kind === "word" ? wordPart?.({ verse, index: selected, word }) : null;
  const at = { book: context.book, chapter: context.chapter, verse: verse.verse };
  const group = selected >= 0 ? groupOfWordAt({ source: context.source, ...at, index: selected }) : undefined;
  const original = group?.sources.map(source => source.content).join(" ");
  const greek = isNewTestament(context.book);
  const pair = selected >= 0 && context.other ? alignedPhrases(context.source, context.other, at.book, at.chapter, at.verse, selected) : null;
  const implied = context.other && verse.words[selected]?.implied;
  const tokens = verse.words.map(w => context.asWritten ? w.written : w.text);
  // A note covers a phrase, but a word lookup offers only articles for the selected term.
  const matching = word ? articlesAtWord(verse, selected) : [];
  const related = articles.map((rows, page) => {
    const matches = rows.some(row => !word && keywordMarked(verse, row).some(i => note?.at.includes(i)));
    return matches ? <button key={page} data-article-page={page} className="sp-resource" type="button"
      onClick={() => onToggle({ kind: "words", page, verse: verse.verse, returnPage: page, back: open })}>
      <BookOpen size={18} aria-hidden /><strong>{rows[0]!.help.title}</strong><ChevronRight size={18} aria-hidden />
    </button> : null;
  }).filter(Boolean);
  const jot = (text: string) => onJot && (
    <button type="button" className="pe-link sp-jot" onClick={() => onJot(text)}>
      <NotebookPen size={15} aria-hidden /> {jotted === text ? t("fa.jotted") : t("fa.jot")}
    </button>
  );
  if (added?.replace) return <div className="sp-card" id={id} role="region" aria-label={label}>{added.replace}</div>;
  const details = { at, source: context.source, index: selected, word, tokens, showHebrew: !!context.showHebrew };
  const pager = (
        <div className="sp-pager">
          <span aria-live="polite">{!note && <strong>{bookLabel(context.book, language)} {where}</strong>}
            {total > 1 && " " + t("reader.count").replace("{n}", String(n + 1)).replace("{total}", String(total))}</span>
          {total > 1 && <div>
            <button type="button" className="sp-pg" disabled={n === 0} onClick={() => onPage(n - 1)}>{t("fa.prev")}</button>
            <button type="button" className="sp-pg" disabled={n === total - 1} onClick={() => onPage(n + 1)}>{t("fa.next")}</button>
          </div>}
        </div>
  );
  return (
    <ReadingPanel id={id} label={label} onLeave={leave} dismiss={onDismiss} inline={open.kind === "extra"}
      title={<p className="sp-card__word">
          <strong className="sp-card__w" lang={word ? context.lang ?? "en" : undefined}>{label}</strong>
          {original && (greek || context.showHebrew) && (
            <bdi className={context.emphasizeHebrew ? "sp-heb" : "sp-heb sp-small"} lang={greek ? "grc" : "hbo"} dir="auto">{original}</bdi>
          )}
        </p>}
      action={<button type="button" className="sp-quiet" onClick={leave}>
          {back ? <><ChevronLeft size={18} />{t("reader.back")}</> : <><X size={16} />{t("fa.close")}</>}
        </button>}>
      {pair ? <ConsultBlock icon={Columns2} title={t("reader.compare").replace("{a}", pair[0]!.source.short).replace("{b}", pair[1]!.source.short)}>
        <Comparison pair={pair} written={context.asWritten} />
      </ConsultBlock> : implied && context.other ?
        <p>{t("fa.implied").replace("{text}", context.source.short).replace("{other}", context.other.short)}</p> : null}
      {added?.part}
      {word && !wordPart && group && <ReadingGlossary {...details} />}
      {group && original && <ConsultBlock title={t("reader.participants")} icon={Users} hidden={!hasRefs}>
        <AlignedReferents at={at} group={group} groups={alignmentGroupsForVerse(context.source.alignments, at.book, at.chapter, at.verse) ?? []}
          selectedWord={word} alignedWords={group.targets.map(target => target.word)} showHebrew={!!context.showHebrew}
          emphasizeHebrew={context.emphasizeHebrew} onAvailabilityChange={setRefs} />
      </ConsultBlock>}
      {open.kind === "extra" && extra && <div className="sp-card__part">{extra.body}</div>}
      {note && <ConsultBlock icon={StickyNote} count={total} initial={!word}
        title={word ? t("reader.notes").replace("{word}", word) : t("fa.verseNotes")}>
        {total > 1 && pager}
        <div key={note.help.id}>
          {note.at.length ? <h3 className="sp-readerQuote" lang={context.lang ?? "en"}><span className="sp-tag">{context.source.short}</span> «<Phrase tokens={tokens} indices={note.at} selected={[selected]} written={context.asWritten} />»</h3> :
            note.help.title && note.help.title !== note.help.quote && <h3 className="sp-readerQuote">{note.help.title}</h3>}
          {note.help.body && <div className="sp-card__body"><HelpMarkdownView content={note.help.body} /></div>}
          <Academy note={note.help} />
          {jot(`${phraseOf(verse, note.at) ? `«${phraseOf(verse, note.at)}» ` : ""}(${where}): `)}
        </div>
        {!!related.length && <div className="sp-related"><strong>{t("reader.related")}</strong>{related}</div>}
      </ConsultBlock>}
      {word && matching.map(row => <ConsultBlock key={row.help.id} icon={BookOpen}
        title={t("reader.term").replace("{word}", word)}>
        <h3 className="sp-readerQuote"><span className="sp-tag">{context.source.short}</span> «<Phrase tokens={tokens} indices={row.at} selected={[selected]} written={context.asWritten} />»</h3>
        <Article help={row.help} />
      </ConsultBlock>)}
      {(shown?.kind === "question" || article) && pager}
        {article?.length ? <div key={articlePage}>
          <h3 className="sp-readerQuote" lang={context.lang ?? "en"}>
            <span className="sp-tag">{context.source.short}</span>{" "}
            {article.filter(row => row.at.length).map((row, i) =>
              <span key={i}>{i > 0 && " · "}«<Phrase tokens={tokens} indices={row.at} selected={keywordMarked(verse, row)} written={context.asWritten} />»</span>)}
          </h3>
          <Article help={article[0]!.help} />
        </div> : null}
        {shown?.kind === "question" && <>
          <p className="sp-card__q">{shown.row.title}</p>
          {shown.row.body && shown.row.body !== shown.row.title && (
            <details className="sp-ans" key={shown.row.id}>
              <summary>{t("fa.seeAnswer")}</summary>
              <div className="sp-card__body"><HelpMarkdownView content={shown.row.body} /></div>
            </details>
          )}
        </>}

      {word && !shown && !group && !pair && !implied && !matching.length && !added?.part && (
        <p className="sp-none">{t("fa.wordNoData")}</p>
      )}
      {word && !shown && jot(`«${word}» (${where}): `)}
      {word && group && <WordGrammar {...details} />}
      {word && group && <StudyAtlas {...details} />}
      {open.kind !== "extra" && <PassageContext {...details} />}
    </ReadingPanel>
  );
}
