import { useMemo, useState, type Ref } from "react";
import { NotebookPen } from "lucide-react";
import { keywordAtWord, keywordIndices, notesAtWord, originalOfWord, otherSays, phraseOf, studyVerse, type PlacedHelp, type StudyHelp, type StudySource, type VerseStudy } from "../domain/passageHelps";
import type { RefRange } from "../domain/usfmEdit";
import { useT } from "../i18n/messages";
import { HelpMarkdownView } from "./HelpMarkdownView";

/** What is open under a verse: what a touched word is about, all the verse's notes, or its questions. */
type Open = { verse: number; page: number } & ({ kind: "word"; index: number } | { kind: "notes" } | { kind: "questions" });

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

/**
 * The passage of «Estudiar», read in one text and touched: a word opens, under its verse, what the original says there,
 * what the other text says, and the notes about it; at the end of each verse, all its notes and its questions. One
 * thing is open at a time. Only the key words carry a mark, so the text reads as text; any word of the passage can be
 * touched. The chapter around the passage is there to read, quieter, and is not touched.
 */
export function StudyPassage<T extends StudyHelp>({ sources, read, onRead, book, range, chapter, canWhole, onWhole, notes, keywords, questions, passageRef, onJot }: Props<T>) {
  const t = useT();
  const [open, setOpen] = useState<Open | null>(null);
  const [jotted, setJotted] = useState("");
  const source = sources[read];
  const other = sources[read === "ult" ? "ust" : "ult"];
  const verses = useMemo(() => {
    if (!source) return [];
    const out: VerseStudy<T>[] = [];
    for (let verse = range.from; verse <= range.to; verse++) out.push(studyVerse({ source, book, chapter: range.chapter, verse, notes, keywords, questions }));
    return out;
  }, [source, book, range, notes, keywords, questions]);

  if (!source) return null;
  const ref = (verse: number) => `${range.chapter}:${verse}`;
  const around = (from: number, to: number) => {
    const rows = [];
    for (let verse = from; verse <= to; verse++)
      if (source.verses[verse]) rows.push(
        <p key={verse} className="sp-vt">
          <span className="sp-vn">{verse}</span>
          {source.verses[verse]!.replace(/[{}]/g, "")}
        </p>,
      );
    return rows.length ? <div className="sp-around" lang="en">{rows}</div> : null;
  };
  const toggle = (next: Open) => {
    setJotted("");
    setOpen((now) => (now && now.verse === next.verse && now.kind === next.kind && (next.kind !== "word" || (now.kind === "word" && now.index === next.index)) ? null : next));
  };

  return (
    <div className="sp">
      <div className="pe-seg sp-which" role="radiogroup" aria-label={t("fa.whichText")}>
        {(["ult", "ust"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={read === kind}
            className="pe-seg__opt"
            disabled={!sources[kind]}
            onClick={() => {
              setOpen(null);
              onRead(kind);
            }}
          >
            {t(kind === "ult" ? "fa.literal" : "fa.simple")} · {sources[kind]?.short || kind.toUpperCase()}
          </button>
        ))}
      </div>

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
          {verses.map((verse) => (
            <Verse
              key={verse.verse}
              verse={verse}
              open={open && open.verse === verse.verse ? open : null}
              where={ref(verse.verse)}
              onToggle={toggle}
              onPage={(page) => setOpen((now) => (now ? { ...now, page } : now))}
              onClose={() => setOpen(null)}
              card={(at) => ({ source, other, book, chapter: range.chapter, at })}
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
        </div>
        {chapter && chapter.to > range.to ? around(range.to + 1, chapter.to) : null}
      </div>
    </div>
  );
}

type CardContext = { source: StudySource; other: StudySource | null; book: string; chapter: number; at: number };

function Verse<T extends StudyHelp>({
  verse,
  open,
  where,
  onToggle,
  onPage,
  onClose,
  card,
  jotted,
  onJot,
}: {
  verse: VerseStudy<T>;
  open: Open | null;
  where: string;
  onToggle: (open: Open) => void;
  onPage: (page: number) => void;
  onClose: () => void;
  card: (at: number) => CardContext;
  jotted: string;
  onJot?: (text: string) => void;
}) {
  const t = useT();
  const marked = keywordIndices(verse);
  // What the help in view is about stands out in the verse: the note's words, or the word touched when it has none.
  const shown = open ? pageOf(verse, open) : null;
  const lit = new Set(shown?.kind === "note" ? shown.row.at : open?.kind === "word" ? [open.index] : []);
  const cardId = `sp-card-${verse.verse}`;
  return (
    <div className="sp-verse">
      <p className="sp-vt" lang="en">
        <span className="sp-vn">{verse.verse}</span>
        {verse.words.map((word) => {
          const touched = open?.kind === "word" && open.index === word.index;
          const className = ["sp-w", marked.has(word.index) ? "sp-w--key" : "", lit.has(word.index) ? "sp-w--lit" : "", touched ? "sp-w--touched" : "", word.implied ? "sp-w--implied" : ""].filter(Boolean).join(" ");
          // A double click or a drag to select words on a computer also clicks: it selects, and opens nothing.
          const touch = () => !window.getSelection()?.toString().trim() && onToggle({ kind: "word", verse: verse.verse, index: word.index, page: 0 });
          return (
            <span key={word.index}>
              {/* A key word is a button of its own; any other word is touched with the finger or the mouse, and what
                  it opens is also in «Notas» at the end of the verse, so the keyboard and a screen reader reach it
                  there without a stop on every word. */}
              {marked.has(word.index) ? (
                <button type="button" className={className} aria-expanded={touched} aria-controls={touched ? cardId : undefined} onClick={touch}>
                  {word.text}
                </button>
              ) : (
                <span className={className} onClick={touch}>
                  {word.text}
                </span>
              )}{" "}
            </span>
          );
        })}
      </p>
      {verse.notes.length || verse.questions.length ? (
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
        </div>
      ) : null}
      {open ? <Card id={cardId} verse={verse} open={open} where={where} onPage={onPage} onClose={onClose} context={card(open.kind === "word" ? open.index : -1)} jotted={jotted} onJot={onJot} /> : null}
    </div>
  );
}

/** The help in view of what is open: a note (of a word, or of the verse) or a question, and how many there are. */
function pageOf<T extends StudyHelp>(verse: VerseStudy<T>, open: Open): { kind: "note"; row: PlacedHelp<T>; n: number; total: number } | { kind: "question"; row: T; n: number; total: number } | null {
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

function Card<T extends StudyHelp>({ id, verse, open, where, onPage, onClose, context, jotted, onJot }: { id: string; verse: VerseStudy<T>; open: Open; where: string; onPage: (page: number) => void; onClose: () => void; context: CardContext; jotted: string; onJot?: (text: string) => void }) {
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

  let head;
  if (open.kind === "word") {
    const word = verse.words[open.index]!.text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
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
            <span className="sp-card__w" lang="en">
              {word}
            </span>
            {original ? (
              <bdi className="sp-heb" lang="hbo" dir="rtl">
                {original}
              </bdi>
            ) : null}
          </p>
          {close}
        </div>
        {context.other && (says || verse.words[open.index]!.implied) ? (
          <p className="sp-card__other">
            <span className="sp-tag">{context.other.short}</span>
            {says ? <span lang="en">{says}</span> : <span>{t("fa.implied").replace("{text}", context.source.short).replace("{other}", context.other.short)}</span>}
          </p>
        ) : null}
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
        {shown ? null : <p className="sp-card__part sp-none">{t("fa.wordNoNotes")}</p>}
        {shown ? null : jot(`«${word}» (${where}): `)}
      </>
    );
  } else {
    head = (
      <div className="sp-card__head">
        <p className="sp-card__title">{t(open.kind === "notes" ? "fa.notesOfVerse" : "fa.questionsOfVerse").replace("{ref}", where)}</p>
        {close}
      </div>
    );
  }

  return (
    <div className="sp-card" id={id} role="region" aria-label={t(open.kind === "questions" ? "fa.questionsOfVerse" : "fa.notesOfVerse").replace("{ref}", where)}>
      {head}
      {shown?.kind === "note" ? (
        <div className="sp-card__part">
          <p className="sp-card__count">{shown.total > 1 ? t("fa.noteOf").replace("{n}", String(shown.n + 1)).replace("{total}", String(shown.total)) : t("fa.note")}</p>
          {phraseOf(verse, shown.row.at) ? (
            <p className="sp-card__quote" lang="en">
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
