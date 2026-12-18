import { Catalogs } from "./LinkPicker";
import { createPortal } from "react-dom";
import { WorkSource, WorkStep } from "./WorkPanel";
import { memo, useContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, ChevronDown, ChevronLeft, ChevronRight, MessageSquare, Link2 } from "lucide-react";
import { articleProgress, articleRows, rowPending, rowsMarkdown, translatedWords, vocabularyOf, type ArticleRow } from "../domain/articleBlocks";
import { translatedLink, addSourceLink, linkName, withSourceLinks } from "../domain/passageLinks";
import { normalizeMarkdown } from "../domain/helpMarkup";
import type { HelpsAddress } from "../domain/formalAddress";
import type { HelpKind } from "../domain/helpChecks";
import { useUiLanguage } from "../i18n/language";
import { useT } from "../i18n/messages";
import { HelpChecksHint } from "./HelpChecksHint";
import { HelpMarkdownView } from "./HelpMarkdownView";
import { MarkdownEditor, type MarkdownEditorHandle } from "./MarkdownEditor";
import { StepArrows } from "./StepArrows";

type Props = {
  /** Prefix of the ids: a piece is `${id}-row-${index}`, and its box, once open, `${id}-${index}`. */
  id: string;
  /** The article as the source package has it. */
  source: string;
  /** The article as the team has it: one markdown text, which the pieces are a way of showing. */
  value: string;
  /** Absent where the article is only read (its review). */
  onChange?: (markdown: string) => void;
  /** The article is read, not written: the open piece shows the source and what was written for it, as text. */
  readOnly?: boolean;
  notePanel?: boolean;
  noteThread?: React.ReactNode;
  beforeFinish?: React.MutableRefObject<(() => boolean) | null>;
  finishAction?: React.ReactNode;
  saveStatus?: React.ReactNode;
  actionHost?: HTMLElement | null;
  book?: string;
  /** The piece being written, when it is one of this text's. The screen has one piece open at a time. */
  open: number | null;
  /** A piece was touched to be written: `element` is where it is on the screen now. */
  onOpen: (index: number, element: HTMLElement) => void;
  /** How many pieces there are to translate, how many are, the first that is not (-1: none), how many pieces in all, and which of them the app writes. */
  onProgress?: (done: number, total: number, firstPending: number, count: number, made: number[]) => void;
  /** What the app writes itself: the text of the row of a piece of the source, or `null` for one that is translated (see `articleRows`). */
  make?: (sourcePiece: string) => string | null;
  /** Whether a piece comes after the open one, in this text or in the one that follows it. */
  hasNext?: boolean;
  /** Go on to the piece after `index`: whoever translates down the article does not have to find and touch it. */
  onNext?: (index: number) => void;
  /** No piece comes after the one being written: where the way on was, there is a way out of it. */
  onDone?: () => void;
  /** Whether a piece comes before the open one, in this text or in one before it. */
  hasPrev?: boolean;
  /** Go back to the piece before `index`. */
  onPrev?: (index: number) => void;
  /**
   * The names of the arrows to the previous and the next piece. Given, the way on is two arrows that keep the
   * keyboard up (B4) instead of the button «siguiente ↓».
   */
  arrows?: { prev: string; next: string };
  /**
   * With `arrows`: the way on is a row under the box, as in the pair review (2 December), instead of two round arrows
   * beside «Copiar el original»: `start` at its left (what is said about the piece), the arrow back and «Siguiente»
   * at its right. `under` goes under the row (what the start opened, what was left said). Only for the piece open.
   */
  stepRow?: { start?: React.ReactNode; under?: React.ReactNode };
  /** A file of an Academy article that is not its body: it reads as a title, or as the line under it. */
  part?: "title" | "sub-title";
  /** Under the open piece: what goes with it (the comments about it, what to check in it). */
  below?: (index: number, row: ArticleRow, pending: boolean) => React.ReactNode;
  /** How many comments wait on a piece: a piece that is not open says so with a mark. */
  marksOf?: (index: number) => number;
  /** In a review: the place a piece is named by in the conversation, which the screen finds it by. */
  placeOf?: (index: number) => string;
  /** In a review, a closed piece carries dots instead of a count: one if it has a conversation, another if something is open. */
  dotsOf?: (index: number) => { talk: boolean; open: boolean };
  /** In a review of a second round: the piece's text with what changed marked, in place of what it says. */
  markedOf?: (index: number) => React.ReactNode | null;
  /** Over the piece being written: what was said about it, read before it is corrected. */
  above?: (index: number, box?: { text: string; write: (markdown: string) => void }) => React.ReactNode;
  /**
   * Beside the source of the piece being written: what the team already has for it somewhere else (the frame of a
   * story an example quotes). Such a piece is made by touching what is beside it, so no box stands there asking to
   * be typed in, and what is beside it shows what was made and the way on (`next`, `goOn`). `text` is what the
   * piece holds and `write` puts another text in it. The box is one press away for whoever would rather write:
   * `setHand` opens it under what is beside, and closes it.
   */
  beside?: (row: ArticleRow, box: PieceBox) => React.ReactNode;
  /** The text is plain sentences (a question, its answer): its box offers no bold, italics or link. */
  plain?: boolean;
  /** Under the source of the piece being written: what that source calls for (a reminder about a word it has). */
  hints?: (row: ArticleRow) => React.ReactNode;
  /**
   * Words the team's own sentences use in the other texts of the screen. With the ones this text shows, they tell a
   * word both languages write alike («altar») from one left as the source has it.
   */
  known?: ReadonlySet<string>;
  /** How the team's helps speak to the translator: what is written that says otherwise is pointed out under the box. */
  address?: HelpsAddress;
  /** Show under the open piece what Taller finds in it, checked as this kind of help. Without it, no notice. */
  checks?: HelpKind;
};

/** What a piece gives to what is shown beside its source (see `beside`). */
export type PieceBox = {
  text: string;
  write: (markdown: string) => void;
  /** The box to write in by hand is open. */
  hand: boolean;
  setHand: (on: boolean) => void;
  /** The way on from this piece: «Siguiente», or «Listo» on the last. */
  next: React.ReactNode;
  /** Go on from this piece, as that button does. */
  goOn: () => void;
};

/** A piece as it reads: what is written for it, or the source, in grey, while nothing is. */
const Piece = memo(function Piece({ id, index, content, pending, marks, place, dots, marked, onOpen }: { id: string; index: number; content: string; pending: boolean; marks: number; place?: string; dots?: { talk: boolean; open: boolean }; marked?: React.ReactNode; onOpen: (index: number, element: HTMLElement) => void }) {
  const t = useT();
  return (
    <div
      id={id}
      className="ab-text"
      data-slide
      data-guide="ab-piece"
      data-piece={place ? "" : undefined}
      data-place={place}
      role="button"
      tabIndex={0}
      data-pending={pending ? "true" : undefined}
      onClick={(event) => onOpen(index, event.currentTarget)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onOpen(index, event.currentTarget);
      }}
    >
      {marked ? <p className="ab-marked">{marked}</p> : <HelpMarkdownView content={content} />}
      {dots && (dots.talk || dots.open) ? (
        <span className="rv-dots">
          {dots.talk ? <span className="rv-dot" data-kind="talk" role="img" aria-label={t("rv.dotTalk")} /> : null}
          {dots.open ? <span className="rv-dot" data-kind="open" role="img" aria-label={t("rv.dotOpen")} /> : null}
        </span>
      ) : null}
      {marks && !dots ? (
        <span className="ab-mark">
          <MessageSquare size={12} aria-hidden /> {marks}
        </span>
      ) : null}
    </div>
  );
});

/**
 * An article read as an article, and translated a piece at a time. What is translated reads in its own colour and
 * what is not, in grey, as the source has it. Touching a piece opens it: what the source says for it is right over
 * the box where its translation is written, so a glance up lands on the paragraph in hand. Only that piece is open;
 * the rest stays text, and the article keeps its length and its shape.
 *
 * A piece nobody has translated is in the article as the source has it, and its box opens empty: whoever translates
 * writes, and does not have to clear a paragraph in another language first. Until something is written the article
 * keeps what it had; «Copiar el original» puts the source in the box for whoever prefers to write over it (it keeps
 * its links and its bold).
 */
export function ArticleBlocks({ id, source, value, onChange, readOnly, notePanel, noteThread, beforeFinish, finishAction, saveStatus, actionHost, book, open, onOpen, onProgress, make, hasNext, onNext, onDone, hasPrev, onPrev, arrows, stepRow, part, below, marksOf, placeOf, dotsOf, markedOf, above, beside, plain, known, hints, address, checks }: Props) {
  const t = useT();
  const language = useUiLanguage();
  const { lang } = useContext(Catalogs);
  const context = useMemo(() => notePanel ? { lang, book } : undefined, [notePanel, lang, book]);
  const vocabulary = useMemo(() => vocabularyOf(source), [source]);
  const [rows, setRows] = useState<ArticleRow[]>(() => articleRows(source, value, make) ?? []);
  /** The pieces written in since they were made: what they hold is shown, whatever language it is in. */
  const [touched, setTouched] = useState<ReadonlySet<number>>(() => new Set());
  /** The pieces made by touching what is beside them whose box somebody asked for, to write in it by hand. */
  const [byHand, setByHand] = useState<ReadonlySet<number>>(() => new Set());
  /** What the pieces were last made from, or last said: another text or another source comes from outside. */
  const made = useRef({ text: normalizeMarkdown(value), source });
  /** The open boxes, by piece: a link of the source is put where the person left the cursor (#87). */
  const editors = useRef(new Map<number, MarkdownEditorHandle>());
  const latest = useRef(rows);
  latest.current = rows;
  const say = useRef(onChange);
  say.current = onChange;
  const tell = useRef(onProgress);
  tell.current = onProgress;
  const opened = useRef(onOpen);
  opened.current = onOpen;

  useEffect(() => {
    const text = normalizeMarkdown(value);
    if (text === made.current.text && source === made.current.source) return;
    made.current = { text, source };
    setRows(articleRows(source, value, make) ?? []);
    setTouched(new Set());
    setByHand(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `make` says the same for the same source
  }, [value, source]);

  // What this text and the ones beside it show to be words of the team's language.
  const alike = useMemo(() => {
    const own = translatedWords(rows, vocabulary);
    if (known) for (const word of known) own.add(word);
    return own;
  }, [rows, vocabulary, known]);

  useEffect(() => {
    const { done, total } = articleProgress(rows, vocabulary, alike);
    tell.current?.(
      done,
      total,
      rows.findIndex((row) => row.words && rowPending(row, vocabulary, alike)),
      rows.length,
      rows.flatMap((row, index) => (row.made ? [index] : [])),
    );
  }, [rows, vocabulary, alike]);

  const touch = useCallback((index: number) => setTouched((prev) => (prev.has(index) ? prev : new Set(prev).add(index))), []);

  const put = useCallback(
    (index: number, draft: string) => {
      const next = latest.current.map((row, at) => (at === index ? { ...row, draft } : row));
      latest.current = next;
      const text = rowsMarkdown(next);
      made.current = { ...made.current, text };
      setRows(next);
      touch(index);
      say.current?.(text);
    },
    [touch],
  );

  const copy = useCallback(
    (index: number) => {
      const row = latest.current[index];
      if (!row) return;
      // The article already has the source here: it only has to be shown. Where it has nothing, the source is put in.
      if (row.draft.trim()) touch(index);
      else put(index, row.source);
      requestAnimationFrame(() => document.getElementById(`${id}-${index}`)?.focus());
    },
    [put, touch, id],
  );

  // Leaving a piece: what its source links and the translation shows with the same words («1:1–2») is linked
  // again. Nobody types a link on a phone, and the reference was being saved as plain text without a word.
  // Finishing from the last note or the summary does not close the active piece.
  useEffect(() => {
    if (!beforeFinish || open == null || readOnly) return;
    const flush = () => {
      const row = latest.current[open];
      if (!row || row.made || !row.draft.trim()) return false;
      const { text } = withSourceLinks(row.source, row.draft, context);
      if (text === row.draft) return false;
      put(open, text);
      return true;
    };
    beforeFinish.current = flush;
    return () => { if (beforeFinish.current === flush) beforeFinish.current = null; };
  }, [beforeFinish, open, readOnly, put, context]);
  const left = useRef<number | null | undefined>(open);
  useEffect(() => {
    const prev = left.current;
    left.current = open;
    if (prev === undefined || prev === null || prev === open || readOnly) return;
    const row = latest.current[prev];
    if (!row || row.made || !row.draft.trim()) return;
    const { text } = withSourceLinks(row.source, row.draft, context);
    if (text !== row.draft) put(prev, text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const openPiece = useCallback((index: number, element: HTMLElement) => opened.current(index, element), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const words = useMemo(() => ({ copy: t("ab.copy"), placeholder: t("ab.placeholder"), next: t("ab.next"), done: t("ab.done"), untranslated: t("ab.untranslated"), made: t("ab.made") }), [language]);

  return (
    <div className="ab" data-part={part}>
      {rows.map((row, index) => {
        const pending = rowPending(row, vocabulary, alike);
        const rowId = `${id}-row-${index}`;
        if (row.made && !readOnly) {
          // Written by the app: it reads as the text of the article and is not opened. The first of a run says why.
          const over = above?.(index);
          return (
            <div key={index} id={rowId} className="ab-text" data-slide data-made>
              {rows[index - 1]?.made ? null : <p className="ab-made">{words.made}</p>}
              {over ? <div className="ab-over">{over}</div> : null}
              <HelpMarkdownView content={row.draft} />
            </div>
          );
        }
        if (open !== index) return <Piece key={index} id={rowId} index={index} content={pending || !row.draft.trim() ? row.source : row.draft} pending={pending || !row.draft.trim()} marks={marksOf?.(index) ?? 0} place={placeOf?.(index)} dots={dotsOf?.(index)} marked={markedOf?.(index)} onOpen={openPiece} />;
        const done =
          onDone && !readOnly && !(hasNext && onNext) ? finishAction ?? (
            // The last piece: the press takes the cursor out on purpose, so the keyboard goes down and the bar with
            // what to do next comes back.
            <button type="button" className="ab-next ab-next--done" data-guide="ab-next" onClick={onDone}>
              <Check size={16} aria-hidden /> {notePanel ? t("he.summary") : words.done}
            </button>
          ) : null;
        const next =
          arrows && !readOnly ? (
            hasNext || hasPrev || done ? (
              <span className="ab-steps">
                <StepArrows onPrev={hasPrev && onPrev ? () => onPrev(index) : undefined} onNext={hasNext && onNext ? () => onNext(index) : undefined} prevLabel={arrows.prev} nextLabel={arrows.next} nextGuide="ab-next" />
                {done}
              </span>
            ) : undefined
          ) : hasNext && onNext ? (
            // The press must not take the cursor out of the text: on a phone the keyboard would go down and come up again.
            <button type="button" className="ab-next" data-guide="ab-next" onMouseDown={(event) => event.preventDefault()} onClick={() => onNext(index)}>
              {words.next} <ChevronDown size={16} aria-hidden />
            </button>
          ) : (
            done ?? undefined
          );
        // The same presses as the arrows: they must not take the cursor out of the box, a touch included.
        const keep = { onPointerDown: (event: React.SyntheticEvent) => event.preventDefault(), onMouseDown: (event: React.SyntheticEvent) => event.preventDefault() };
        const footer =
          arrows && stepRow && !readOnly && (hasNext || hasPrev || done || stepRow.start) ? (
            notePanel ? (
              <div className="ab-row work-actions">
                {hasPrev && onPrev && <WorkStep back editing className="ab-row__prev" label={arrows.prev} onClick={() => onPrev(index)} />}
                <div className="ab-row__start">{stepRow.start}</div>
                {hasNext && onNext ? <WorkStep editing className="ab-row__next" guide="ab-next" label={arrows.next} onClick={() => onNext(index)} /> : done}
              </div>
            ) : <div className="ab-row">
              <div className="ab-row__start">{stepRow.start}</div>
              <span className="ab-row__steps">
                {hasPrev && onPrev ? (
                  <button type="button" className="ab-row__prev" aria-label={arrows.prev} title={arrows.prev} {...keep} onClick={() => onPrev(index)}>
                    <ChevronLeft aria-hidden />
                  </button>
                ) : null}
                {hasNext && onNext ? (
                  <button type="button" className="ab-row__next" data-guide="ab-next" aria-label={arrows.next} {...keep} onClick={() => onNext(index)}>
                    <span className="ab-row__word">{words.next}</span> <ChevronRight aria-hidden />
                  </button>
                ) : (
                  done
                )}
              </span>
            </div>
          ) : undefined;
        const under = below?.(index, row, pending || !row.draft.trim());
        if (readOnly) {
          // Read, not written: the source and what was written for it, and under them what goes with the piece.
          return (
            <div key={index} id={rowId} className="ab-open ab-open--read" data-slide data-piece={placeOf ? "" : undefined} data-place={placeOf?.(index)} data-open="true">
              <HelpMarkdownView className="ab-peek" content={row.source} />
              <div className="ab-read">{pending || !row.draft.trim() ? <p className="ab-read__none">{words.untranslated}</p> : <HelpMarkdownView content={row.draft} />}</div>
              {under || next ? (
                <div className="ab-under">
                  {under}
                  {next ? <div className="ab-under__next">{next}</div> : null}
                </div>
              ) : null}
            </div>
          );
        }
        // Still the source, and not written in yet: the box is empty for the translation.
        const shown = pending && Boolean(row.draft.trim()) && !touched.has(index) ? "" : row.draft;
        // What the box says now, and the way to put words in it: the one the keys use.
        const over = above?.(index, { text: shown, write: (markdown) => put(index, markdown) });
        const hand = byHand.has(index);
        const ours = beside?.(row, {
          text: shown,
          write: (markdown) => put(index, markdown),
          hand,
          setHand: (on) => {
            setByHand((prev) => {
              const set = new Set(prev);
              if (on) set.add(index);
              else set.delete(index);
              return set;
            });
            if (on) requestAnimationFrame(() => document.getElementById(`${id}-${index}`)?.focus());
          },
          next,
          goOn: () => (hasNext && onNext ? onNext(index) : onDone?.()),
        });
        const lost = shown.trim() ? withSourceLinks(row.source, row.draft, context).missing : [];
        const suggestions = (
          <>
            {(() => {
              // A link of the source whose words are not in the translation (the name of an article): offered by a
              // touch, for the person to put it where the original has it.
              if (notePanel && !ours && checks) return null;
              return lost.length ? (
                <p className="ab-links">
                  <span>{t(lost.length === 1 ? "ab.linkMissingOne" : "ab.linkMissingMany")}</span>
                  {lost.map((link, at) => (
                    <button key={`${link.target}-${at}`} type="button" className="ab-link" onMouseDown={(event) => event.preventDefault()} onClick={() => {
                        // Where the cursor is; a box never touched gets it at the end, before the stop.
                        if (!editors.current.get(index)?.insertAtCursor(link, context)) put(index, addSourceLink(row.draft, context ? translatedLink(link, context, row.draft) : link));
                      }}>
                      <Link2 size={14} aria-hidden /> {linkName(context ? translatedLink(link, context) : link)}
                    </button>
                  ))}
                </p>
              ) : null;
            })()}
            {/* What Taller finds in this piece. The rules that end at a heading are judged with what the article has before it. */}
            {/* Mounted even while the piece is empty (it shows nothing then), so typing again still waits for the pause. */}
            {checks ? (
              <HelpChecksHint
                key={`${id}-${index}`}
                text={shown}
                kind={checks}
                past={rows
                  .slice(0, index)
                  .map((earlier) => earlier.draft.trim() || earlier.source)
                  .join("\n\n")}
                address={address}
                preview={notePanel && !ours ? {
                  lost, context,
                  insert: link => {
                    if (editors.current.get(index)?.insertAtCursor(link, context)) return latest.current[index]?.draft;
                    const next = [row.draft.trimEnd(), context ? translatedLink(link, context, row.draft).raw : link.raw].filter(Boolean).join(" ");
                    put(index, next);
                    return next;
                  },
                } : undefined}
                quiet
                settle={1000}
                onFix={(markdown) => put(index, markdown)}
              />
            ) : null}
          </>
        );
        const field = ours && !hand ? null : (
          <MarkdownEditor
            ref={(handle) => {
              if (handle) editors.current.set(index, handle);
              else editors.current.delete(index);
            }}
            id={`${id}-${index}`}
            linkBlocks={notePanel && !ours}
            guide="he-box"
            compact
            plain={plain}
            emptyAs={row.shape}
            value={shown}
            book={book}
            placeholder={words.placeholder}
            onChange={(markdown) => put(index, markdown)}
            aside={
              notePanel && !ours ? (
                <div className="work-heading">
                  <strong>{t("ab.result")}</strong>
                  {!shown.trim() && <button type="button" className="note-copy" aria-label={words.copy} title={words.copy} onClick={() => copy(index)}>
                    <Copy size={16} aria-hidden />{t("ab.copyShort")}
                  </button>}
                </div>
              ) : shown.trim() ? undefined : (
                <button type="button" className="ab-act" onClick={() => copy(index)}>
                  {words.copy}
                </button>
              )
            }
            trailing={footer ? undefined : next}
            footer={actionHost ? undefined : footer}
          />
        );
        return (
          <div key={index} id={rowId} className="ab-open" data-slide>
            {notePanel && !ours ? (
              <>
                {over}
                <section className="he-translation">
                  <WorkSource title={t("he.translateThisNote")} tools={hints?.(row)}>
                    <div data-guide="he-source">
                      <HelpMarkdownView className="ab-peek" content={row.source} />
                    </div>
                  </WorkSource>
                  {field}
                  {saveStatus}
                  {suggestions}
                  {noteThread}
                </section>
              </>
            ) : <>
              {over ? <div className="ab-over">{over}</div> : null}
              {ours ? (
                // The source and what the team has for it read together, on the same side of the box.
                <div className="ab-source" data-guide="he-source">
                  <HelpMarkdownView className="ab-peek" content={row.source} />
                  {ours}
                </div>
              ) : (
                <div data-guide="he-source">
                  <HelpMarkdownView className="ab-peek" content={row.source} />
                </div>
              )}
              {hints?.(row)}
              {field}
              {noteThread}
            </>}
            {actionHost && footer ? createPortal(footer, actionHost) : null}
            {ours && !hand ? null : stepRow?.under}
            {(!notePanel || ours) && suggestions}
            {under ? <div className="ab-under">{under}</div> : null}
          </div>
        );
      })}
      {open === null && noteThread}
    </div>
  );
}
