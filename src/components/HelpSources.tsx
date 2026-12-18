import { ReviewSourceBar, ReviewSourceVerse } from "./ReviewSource";
import { readRaw } from "../dcs/afinacionLoad";
import { loadAssignmentsFromDcs } from "../dcs/persist";
import { tsvRowId, type HelpsDraftItem } from "../domain/helpsDraft";
import { helpsTsvFilename, type HelpsTarget } from "../domain/helpsTarget";
import type { SolverLaunchContext } from "../domain/solverLaunch";
import { DEFAULT_SOURCE_PACKAGE, resolveSourcePackage, sourcePackageLang } from "../domain/sourcePackage";
import { parseTsvTable } from "../prep/tsv";
import { useEffect, useMemo, useRef, useState } from "react";
import type { StudySource } from "../domain/passageHelps";
import { ScriptureVerse } from "./StudyPassage";
import type { GtSession } from "../dcs/auth";
import { wordSpans } from "../domain/afinacionSelection";
import { alignedGatewayQuoteForHelpQuote } from "../domain/helpQuoteMatch";
import { loadEnglishScriptureChapterUsfm } from "../domain/referenceResources";
import { extractDraftVerses, parseSourceUsfm, sourceReadingLines, verseTextsFromUsj, type VerseTextMap } from "../domain/usfmAst";
import { useT } from "../i18n/messages";

/** One of the source texts a help is translated beside: its chapter, and how its words are tied to the original. */
export type HelpSource = StudySource & {
  /** Before restoring line breaks, for comparisons against the stored verse. */
  flat?: VerseTextMap;
};

const NO_SOURCES: HelpSource[] = [];

/** The literal and the simple source texts of the chapter, read once for the whole editor. */
export function useHelpSources(session: GtSession | undefined, book: string, chapter: number, wanted: boolean): HelpSource[] {
  return useHelpSourcesRead(session, book, chapter, wanted).sources;
}

/** The same, and whether the reading is over: none found then is none to be had (not signed in, not readable). */
export function useHelpSourcesRead(session: GtSession | undefined, book: string, chapter: number, wanted: boolean): { sources: HelpSource[]; done: boolean } {
  const [read, setRead] = useState<{ key: string; sources: HelpSource[] } | null>(null);
  const key = session?.token && book && chapter && wanted ? `${session.host}|${session.username}|${book}|${chapter}` : null;
  useEffect(() => {
    if (!session || !key) return;
    let alive = true;
    const range = { chapter, from: 1, to: 200 };
    const load = async (kind: "ult" | "ust"): Promise<HelpSource | null> => {
      const loaded = await loadEnglishScriptureChapterUsfm(session, kind, book, chapter);
      if (!loaded || !alive) return null;
      const parsed = parseSourceUsfm(loaded.usfm);
      const flat = (parsed && verseTextsFromUsj(parsed.usj, range)) ?? extractDraftVerses(loaded.usfm, range).verses;
      if (!Object.keys(flat).length) return null;
      return { short: loaded.meta.short, flat, verses: sourceReadingLines(loaded.usfm, chapter, flat), alignments: parsed?.alignments };
    };
    void Promise.all([load("ult").catch(() => null), load("ust").catch(() => null)]).then((found) => {
      if (alive) setRead({ key, sources: found.flatMap((row) => (row ? [row] : [])) });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, session?.token, book, chapter]);
  // The first render of another chapter precedes the cleanup of the previous request.
  return read?.key === key ? { sources: read.sources, done: true } : { sources: NO_SOURCES, done: !key };
}

/**
 * How a note is headed where it is only read (before translating a passage, beside a verse in review): by the phrase
 * it is about as the literal source text has it. A note quotes the original language, and a line of Greek or Hebrew
 * says nothing to who reads it. `null`: the phrase is not known (yet, or at all), and the note goes without a heading
 * rather than under that line; a note that quotes nothing keeps the heading it has.
 */
export function noteHeading(sources: HelpSource[], book: string, chapter: number, note: { title: string; verse?: number; quote?: string; occurrence?: number }): string | null {
  if (!note.quote) return note.title || null;
  const source = sources[0];
  const text = source && note.verse ? (source.verses[note.verse] ?? "") : "";
  const phrase = source && text ? alignedGatewayQuoteForHelpQuote({ verseText: text, quote: note.quote, occurrence: note.occurrence ?? 1, alignments: source.alignments, book, chapter, verse: note.verse! }).writtenText : null;
  return phrase ? `«${phrase}»` : note.title && note.title !== note.quote ? note.title : null;
}

/**
 * What a note is about, as whoever translates it reads it: the phrase in each source text (found from the note's
 * quote of the original through the alignment), and the verse around it one tap away. The quote in the original
 * language says nothing to a translator of the note, and is not shown.
 *
 * `verseOnly` is for a question: it is about the whole verse, so the line of phrases would only say «the whole verse»
 * in each text; the verse one tap away is what it needs.
 *
 * `noVerse`: the chapter is read beside it (`ChapterColumn`), with the phrase marked; the verse one tap away is not
 * repeated, and a question has nothing over it.
 */
export function NoteQuote({ chapterAction, reader, sources, book, chapter, verse, quote, occurrence, verseOnly, noVerse }: { chapterAction?: React.ReactNode; reader?: boolean; sources: HelpSource[]; book: string; chapter: number; verse: number; quote: string; occurrence: number; verseOnly?: boolean; noVerse?: boolean }) {
  const t = useT();
  const [selected, select] = useState("");
  const [whole, showWhole] = useState(false);
  if (verseOnly && noVerse) return null;
  const hits = sources.map((source) => {
    const text = source.verses[verse] ?? "";
    const hit = text && quote ? alignedGatewayQuoteForHelpQuote({ verseText: text, quote, occurrence, alignments: source.alignments, book, chapter, verse }) : { gatewayText: null, writtenText: null, tokenIndices: [] as number[] };
    return { source, text, hit };
  });
  if (!hits.length) return <><p className="hs-wait">{t("hs.loading")}</p>{chapterAction}</>;
  const available = hits.filter(row => row.text);
  const active = available.find(row => row.source.short === selected) ?? available[0];
  const parallel = (
    <dl className="hs-phrases">
      {hits.map(({ source, hit }) => (
        <div key={source.short}>
          <dt>{source.short}</dt>
          <dd>{hit.writtenText ? '«' + hit.writtenText + '»' : <span className="hs-none">{t(quote ? "hs.notFound" : "hs.wholeVerse")}</span>}</dd>
        </div>
      ))}
    </dl>
  );
  if (reader && active) {
    const excerpt = active.hit.tokenIndices.length ? active.hit.tokenIndices : undefined;
    const compact = !whole && !!excerpt;
    return (
      <section className="work-reader note-reader" aria-label={t("he.reference")}>
        <ReviewSourceBar label={t("he.reference")} selected={active.source} sources={available.map(row => row.source)}
          onSelect={row => select(row.short)} />
        <ReviewSourceVerse source={active.source} other={available.find(row => row !== active)?.source}
          book={book} chapter={chapter} verse={verse} marked={excerpt} excerpt={compact ? excerpt : undefined}
          verseActions={<>{excerpt ? (
            <button type="button" className="sp-vx__b note-context" aria-expanded={!compact} onClick={() => showWhole(!whole)}>
              {compact ? t("hs.seeVerse").replace("{ref}", chapter + ":" + verse) : t("he.colNoteQuotes")}
            </button>
          ) : null}{chapterAction}</>} />
      </section>
    );
  }
  return (
    <div className="hs-quote">
      {chapterAction}
      {!verseOnly && parallel}
      {noVerse ? null : (
        <details className="hs-verse">
          <summary>{t("hs.seeVerse").replace("{ref}", `${chapter}:${verse}`)}</summary>
          {hits.map(({ source, text, hit }) =>
            text ? (
              <div key={`${source.short}:${chapter}:${verse}`} role="group" aria-label={source.short}>
                <b>{source.short}</b>
                <ScriptureVerse
                  source={source}
                  other={sources.find((row) => row !== source)}
                  book={book}
                  chapter={chapter}
                  verse={verse}
                  marked={hit.tokenIndices}
                />
              </div>
            ) : null,
          )}
        </details>
      )}
    </div>
  );
}

/** What the help in hand is about, for the chapter beside it: its verse, and its words there or the whole verse. */
export type ChapterFocus = { verse: number; quote: string; occurrence: number; whole: boolean; question: boolean };

/**
 * The chapter beside the helps being translated (Abel, 1 December: «a un lado las notas que se están traduciendo y al
 * otro el capítulo con el pasaje marcado… como lo mostramos en el solver de borrador»). One text at a time, read on
 * white as «Estudiar» reads; the passage carries its rule, and the words of the help in hand are marked. The column
 * follows the help: when another is opened it goes to its verse; touching the chapter never changes the help.
 */
export function ChapterColumn({ sources, book, chapter, from, to, focus, intro, view, done, lang, highlightLabel }: { highlightLabel?: string; sources: HelpSource[]; book: string; chapter: number; from: number; to: number; focus: ChapterFocus | null; intro: boolean; view?: string; done: boolean; lang: string }) {
  const t = useT();
  const [shown, setShown] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const source = sources.length ? sources[Math.min(shown, sources.length - 1)]! : null;
  const hit = useMemo(() => {
    if (!source || !focus) return null;
    const text = source.verses[focus.verse] ?? "";
    if (!text) return null;
    if (focus.whole || !focus.quote) return { tokenIndices: wordSpans(text).map((word) => word.index), writtenText: null };
    return alignedGatewayQuoteForHelpQuote({ verseText: text, quote: focus.quote, occurrence: focus.occurrence, alignments: source.alignments, book, chapter, verse: focus.verse });
  }, [source, focus?.verse, focus?.quote, focus?.occurrence, focus?.whole, book, chapter]); // eslint-disable-line react-hooks/exhaustive-deps

  // Brought to the verse of the help in hand, inside the column (the page does not move); to the top for what is of no
  // verse. Not while the column is out of sight (the other panel of a phone): it is measured again when it comes back.
  useEffect(() => {
    const scroller = box.current;
    if (!scroller || !scroller.getClientRects().length) return;
    const verse = focus ? scroller.querySelector<HTMLElement>(`[data-v="${focus.verse}"]`) : null;
    if (!verse) {
      scroller.scrollTo({ top: 0, behavior: "auto" });
      return;
    }
    const top = verse.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 48;
    scroller.scrollTo({ top: Math.max(0, top), behavior: "auto" });
  }, [focus?.verse, view, shown, Boolean(source)]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!source) return <p className="hs-wait he-col__wait">{t(done ? "he.colNone" : "hs.loading")}</p>;
  const verses = Object.keys(source.verses)
    .map(Number)
    .sort((a, b) => a - b);
  const what = highlightLabel ?? t(focus?.question ? "he.colQuestionQuotes" : "he.colNoteQuotes");
  const other = sources.find((row) => row !== source);
  const verseOf = (verse: number) => (
    <div key={`${source.short}:${chapter}:${verse}`} data-v={verse}>
      <ScriptureVerse
        source={source}
        other={other}
        book={book}
        chapter={chapter}
        verse={verse}
        marked={focus?.verse === verse ? hit?.tokenIndices : undefined}
        lang={lang}
        showNumber
      />
    </div>
  );
  const before = verses.filter((verse) => verse < from);
  const passage = verses.filter((verse) => verse >= from && verse <= to);
  const after = verses.filter((verse) => verse > to);
  const kindOf = (row: HelpSource) => (/ust|gst|tps/i.test(row.short) ? "fa.simple" : "fa.literal");
  return (
    <>
      <div className="he-col__top">
        {sources.length > 1 ? (
          <div className="pe-seg sp-which" role="radiogroup" aria-label={t("fa.whichText")}>
            {sources.map((row, index) => (
              <button key={row.short} type="button" role="radio" aria-checked={index === shown} className="pe-seg__opt" onClick={() => setShown(index)}>
                {t(kindOf(row))} · {row.short}
              </button>
            ))}
          </div>
        ) : null}
        {focus && hit?.tokenIndices.length ? (
          <p className="he-col__legend">
            <span className="he-col__swatch" aria-hidden />
            {what}
            {hit.writtenText ? <span className="sr-only" lang={lang}> «{hit.writtenText}»</span> : null}
          </p>
        ) : intro ? (
          <p className="he-col__legend">{t("he.colIntro")}</p>
        ) : null}
      </div>
      <div className="he-col__text sp-text" ref={box} lang={lang}>
        {before.length ? <div className="sp-around">{before.map(verseOf)}</div> : null}
        <section className="sp-passage" aria-label={`${t("fa.yourPassage")} · ${chapter}:${from}${to > from ? `–${to}` : ""}`}>
          <div className="sp-passage__head">
            <p className="sp-passage__label">
              {t("fa.yourPassage")} · {chapter}:{from}
              {to > from ? `–${to}` : ""}
            </p>
          </div>
          {passage.map(verseOf)}
        </section>
        {after.length ? <div className="sp-around">{after.map(verseOf)}</div> : null}
      </div>
      {/* Said to who cannot see the column move: where it went. */}
      <p className="sr-only" aria-live="polite">
        {focus ? t("he.colAt").replace("{c}", String(chapter)).replace("{v}", String(focus.verse)) : ""}
      </p>
    </>
  );
}

export type SourceHelp = { text: string; secondary?: string };

/**
 * Each help as the source package has it (the English note, question or article being translated), by the id of
 * the item in hand. A table file is read once for all its rows; an article, each from its own file.
 */
export function useSourceHelps(session: GtSession | undefined, ctx: SolverLaunchContext | null, target: HelpsTarget | null, items: HelpsDraftItem[]): { helps: Record<string, SourceHelp>; lang: string; owner: string; pkg: typeof DEFAULT_SOURCE_PACKAGE; loaded: boolean } {
  const [sourcePkg, setSourcePkg] = useState(DEFAULT_SOURCE_PACKAGE);
  const [helps, setHelps] = useState<Record<string, SourceHelp>>({});
  const [lang, setLang] = useState("");
  /** Whose package it is: what else of it a screen reads (its Bible stories) is beside these helps. */
  const [owner, setOwner] = useState("");
  /** The paths the source was last read for: until they are the ones in hand, it is still being read. */
  const [readFor, setReadFor] = useState<string | null>(null);
  const paths = items.map((item) => item.filepath).join("|");
  useEffect(() => {
    if (!session?.token || !ctx || !target || !items.length) return;
    let alive = true;
    void (async () => {
      const board = await loadAssignmentsFromDcs(session, ctx.pmOrg, ctx.lang, ctx.projectId, ctx.contentOrg).catch(() => null);
      const pkg = resolveSourcePackage(board?.settings);
      if (alive) {
        setLang(sourcePackageLang(pkg));
        setOwner(pkg.owner);
        setSourcePkg(pkg);
      }
      const out: Record<string, SourceHelp> = {};
      if (target.kind === "tsv") {
        const questions = target.resource === "preguntas";
        // The questions repository sits beside the notes one: `en_tn` → `en_tq`.
        const raw = await readRaw(session, pkg.owner, questions ? pkg.tn.replace(/_tn$/, "_tq") : pkg.tn, helpsTsvFilename(questions ? "preguntas" : "notas", target.book));
        for (const row of raw ? parseTsvTable(raw).rows : []) {
          const id = tsvRowId(row);
          if (id) out[id] = questions ? { text: row.Question || "", secondary: row.Response || "" } : { text: row.Note || "" };
        }
      } else {
        const repo = target.resource === "academia" ? pkg.ta : pkg.tw;
        await Promise.all(
          items.map(async (item) => {
            const raw = await readRaw(session, pkg.owner, repo, item.filepath);
            if (raw?.trim()) out[item.id] = { text: raw };
          }),
        );
      }
      if (alive) {
        setHelps(out);
        setReadFor(paths);
      }
    })().catch(() => alive && setReadFor(paths));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.token, session?.host, ctx?.projectId, target?.resource, target?.kind, paths]);
  return { helps, lang, owner, pkg: sourcePkg, loaded: readFor === paths };
}
