import { ToolHeader } from "./ToolHeader";
import { backWord } from "./backWord";
import { StepAsk } from "./StepAsk";
import { StageWindow } from "./StageWindow";
import { StudyGuide } from "./screenGuides";
import { guideDid } from "../guide";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, NotebookPen } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { loadSession } from "../dcs/auth";
import { loadPmConfig } from "../dcs/issues";
import { completeStepFromTool, stepIsDone } from "../dcs/roundClose";
import { useStepWork } from "../dcs/stepWork";
import { goOnAfterStep } from "../dcs/nextStep";
import { explainError } from "../dcs/userError";
import { bookLabel } from "../domain/books";
import { loadFamiliarizeSeen, markFamiliarizeSeen } from "../domain/familiarizeCache";
import { fuenteItem } from "../domain/familiarizeItems";
import {
  englishScriptureKindRef,
  loadEnglishQuestionsForRange,
  loadEnglishScriptureChapterUsfm,
  loadEnglishWordsForRange,
  loadIntroNotes,
  loadNotesForRange,
  primaryEnglishKind,
  type EnglishScriptureRef,
  type NotesLoadResult,
  type ReferenceHelpRow,
} from "../domain/referenceResources";
import type { StudySource } from "../domain/passageHelps";
import { DEFAULT_PM_CONFIG } from "../domain/roles";
import { decodeSolverLaunchContext, type SolverLaunchContext } from "../domain/solverLaunch";
import { localizeName } from "../domain/templateNames";
import { localizeThread } from "../domain/threadNames";
import { extractDraftVerses, parseSourceUsfm, sourceReadingLines, verseTextsFromUsj, type VerseTextMap } from "../domain/usfmAst";
import { portionRange, type RefRange } from "../domain/usfmEdit";
import { notesToStudy, studyFoot } from "../domain/studyFoot";
import { useUiLanguage } from "../i18n/language";
import { tNow, useT, type MessageKey } from "../i18n/messages";
import { HelpMarkdownView } from "./HelpMarkdownView";
import { studyNotesProps } from "./StudyNotesDrawer";
import { StudyNotesPanel } from "./StudyNotesPanel";
import { StudyPassage } from "./StudyPassage";
import { LoadingState } from "./LoadingState";

type Props = {
  ctxEncoded: string;
  onClose: () => void;
};

type ScripturePane = { usfm: string; verses: VerseTextMap; meta: EnglishScriptureRef | null };
const EMPTY_SCRIPTURE: ScripturePane = { usfm: "", verses: {}, meta: null };
const EMPTY_NOTES: NotesLoadResult = { notes: [], source: "none", owner: "", repo: "", filepath: "", label: "Notas" };

/**
 * What there is to read before working on a passage, in the order it is read. The notes are not a part of their own:
 * they are read from the passage, under the verse and the words they are about.
 */
type SectionId = "book" | "chapter" | "passage";
const SECTION_TITLE: Record<SectionId, MessageKey> = { book: "fa.bookIntro", chapter: "fa.chapterIntro", passage: "fa.passage" };

/** From this width the person's notes are a column beside the reading, always in view, instead of a tab. */
const NOTES_BESIDE = "(min-width: 64rem)";

function useNotesBeside(): boolean {
  const [beside, setBeside] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(NOTES_BESIDE).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(NOTES_BESIDE);
    const on = () => setBeside(media.matches);
    on();
    media.addEventListener("change", on);
    return () => media.removeEventListener("change", on);
  }, []);
  return beside;
}

/**
 * «Estudiar»: what a person reads before working on a passage, as a guided reading. The introductions and the passage
 * in its chapter are parts read in order; the notes, the questions and the key words are read from the passage itself,
 * under the verse and the words they are about. Each part is marked as read at its end, and when all are, «Terminé de estudiar» completes the step. A doubt can be sent to the team from
 * here. The marks are kept on the device, so a reading that was interrupted is picked up where it was left.
 */
export function FamiliarizeView({ ctxEncoded, onClose }: Props) {
  const t = useT();
  const language = useUiLanguage();
  const [ctx, setCtx] = useState<SolverLaunchContext | null>(null);
  const [range, setRange] = useState<RefRange | null>(null);
  const [ult, setUlt] = useState<ScripturePane>(EMPTY_SCRIPTURE);
  const [ust, setUst] = useState<ScripturePane>(EMPTY_SCRIPTURE);
  const [notes, setNotes] = useState<NotesLoadResult>(EMPTY_NOTES);
  /** The questions and the key words of the passage: read after the rest, they do not hold the reading back. */
  const [questions, setQuestions] = useState<ReferenceHelpRow[]>([]);
  const [keywords, setKeywords] = useState<ReferenceHelpRow[]>([]);
  /** The text the passage is read in: the one the task translates (ULT for the literal, UST for the simple). */
  const [readKind, setReadKind] = useState<"ult" | "ust">("ult");
  /** Something to write about in the person's notes, from a word or a note of the passage. */
  const [jot, setJot] = useState<{ text: string; n: number } | undefined>(undefined);
  const [intros, setIntros] = useState<{ book: string; chapter: string; translated?: { book: boolean; chapter: boolean } }>({ book: "", chapter: "" });
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const [loggedIn, setLoggedIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** The tab in view: one of the parts to read, or the person's notes. */
  const [open, setOpen] = useState<SectionId | "apuntes" | null>(null);
  const [noteCount, setNoteCount] = useState(0);
  /** The whole chapter is read, with the passage marked in it; the person can narrow it to the passage alone. */
  const [wholeChapter, setWholeChapter] = useState(true);
  const [done, setDone] = useState(false);
  const [finishing, setFinishing] = useState(false);
  /** Asked once, on opening: is this a chapter already studied? Then it is said, and the way on offered at once. */
  const [studied, setStudied] = useState<"ask" | "open" | "closed">("ask");
  const wide = useNotesBeside();
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const passageRef = useRef<HTMLDivElement | null>(null);
  const loads = useRef(0);

  const load = useCallback(async () => {
    // Each load, even one that stops early, makes what an earlier one still brings no longer wanted.
    const asked = ++loads.current;
    const decoded = decodeSolverLaunchContext(ctxEncoded);
    if (!decoded) {
      setError(tNow("se.badContext"));
      return;
    }
    setCtx(decoded);
    setReadKind(primaryEnglishKind(decoded.resource));
    setSeen(loadFamiliarizeSeen(decoded.username, decoded.lang));
    const refRange = portionRange(decoded.ref, decoded.chapter);
    if (!refRange) {
      setError(tNow("fa.badRef").replace("{ref}", decoded.ref));
      return;
    }
    setRange(refRange);
    const sess = loadSession();
    if (!sess?.token) {
      setLoggedIn(false);
      return;
    }
    setLoggedIn(true);
    setBusy(true);
    setError("");
    // Only the passage still in hand takes them: a passage opened after this one is not given these.
    const take = <T,>(set: (rows: T[]) => void) => (rows: T[]) => asked === loads.current && set(rows);
    void loadEnglishQuestionsForRange(sess, decoded, refRange).then((loaded) => take(setQuestions)(loaded.items), () => take(setQuestions)([]));
    void loadEnglishWordsForRange(sess, decoded, refRange).then((loaded) => take(setKeywords)(loaded.items), () => take(setKeywords)([]));
    try {
      const pmConfig = decoded.pmOrg ? await loadPmConfig(sess, decoded.pmOrg).catch(() => DEFAULT_PM_CONFIG) : DEFAULT_PM_CONFIG;
      const [ultLoaded, ustLoaded, notesLoaded, introsLoaded, already] = await Promise.all([
        loadEnglishScriptureChapterUsfm(sess, "ult", decoded.book, refRange.chapter),
        loadEnglishScriptureChapterUsfm(sess, "ust", decoded.book, refRange.chapter),
        loadNotesForRange(sess, decoded, refRange, pmConfig),
        loadIntroNotes(sess, decoded.book, refRange.chapter, { contentOrg: decoded.contentOrg, lang: decoded.lang, pmConfig }),
        decoded.stepId && decoded.issueNumber ? stepIsDone({ session: sess, pmOrg: decoded.pmOrg, issueNumber: decoded.issueNumber, stepId: decoded.stepId }).catch(() => false) : Promise.resolve(false),
      ]);
      setIntros(introsLoaded);
      setDone(already);
      const pane = (loaded: Awaited<ReturnType<typeof loadEnglishScriptureChapterUsfm>>, kind: "ult" | "ust"): ScripturePane =>
        loaded ? { usfm: loaded.usfm, verses: extractDraftVerses(loaded.usfm, refRange).verses, meta: loaded.meta } : { ...EMPTY_SCRIPTURE, meta: englishScriptureKindRef(kind, decoded.book) };
      setUlt(pane(ultLoaded, "ult"));
      setUst(pane(ustLoaded, "ust"));
      setNotes(notesLoaded);
      if (!ultLoaded && !ustLoaded && notesLoaded.source === "none") setError(tNow("fa.nothingLoaded"));
    } catch (err) {
      setError(explainError(err));
    } finally {
      setBusy(false);
    }
  }, [ctxEncoded]);

  useEffect(() => {
    void load();
  }, [load]);

  const base = ctx ? fuenteItem(ctx).id : "";
  /** The introductions are of the book and of the chapter: read once, they are read for every passage of them. */
  const markId = useCallback(
    (id: SectionId) => (ctx && range ? (id === "book" ? `fuente:${ctx.book}:intro`.toLowerCase() : id === "chapter" ? `fuente:${ctx.book}:${range.chapter}:intro`.toLowerCase() : `${base}#${id}`) : ""),
    [ctx, range, base],
  );
  /** The introductions have their own parts: the notes do not repeat them. */
  const studyNotes = useMemo(() => notesToStudy(notes.notes), [notes.notes]);
  const sections = useMemo<SectionId[]>(() => [...(intros.book ? (["book"] as const) : []), ...(intros.chapter ? (["chapter"] as const) : []), "passage"], [intros]);
  const isRead = (id: SectionId) => seen.has(markId(id));
  const readCount = sections.filter(isRead).length;
  const allRead = readCount === sections.length;

  // The first section still to read opens by itself once everything is loaded.
  useEffect(() => {
    if (busy || !ctx || !range) return;
    setOpen((current) => current ?? sections.find((id) => !seen.has(markId(id))) ?? sections[0] ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, sections.join(",")]);

  function read(id: SectionId) {
    if (!ctx?.username || !ctx.lang) return;
    const next = new Set(markFamiliarizeSeen(ctx.username, ctx.lang, markId(id)));
    setSeen(next);
    guideDid("study:read");
    // On to the next part still to read; when none is left, the button at the foot offers to finish.
    const following = sections.slice(sections.indexOf(id) + 1).find((row) => !next.has(markId(row))) ?? sections.find((row) => !next.has(markId(row))) ?? null;
    if (following) setOpen(following);
  }

  async function finish() {
    const sess = loadSession();
    // A session gone meanwhile: nothing can be saved or opened, but the button still takes the person somewhere.
    if (!ctx || !sess?.token) return onClose();
    setFinishing(true);
    setError("");
    try {
      // The mark the rest of the app looks at: this passage was studied.
      markFamiliarizeSeen(ctx.username, ctx.lang, base);
      if (ctx.stepId && ctx.issueNumber && !done) await completeStepFromTool({ session: sess, pmOrg: ctx.pmOrg, issueNumber: ctx.issueNumber, stepId: ctx.stepId });
      // The passage is studied to translate it: whoever has the subtarea is taken on to its draft.
      await goOnAfterStep(sess, ctx, onClose);
    } catch (err) {
      setError(explainError(err));
      setFinishing(false);
    }
  }

  /** The verses the chapter has, to show it whole around the passage. */
  const chapterRange = useMemo<RefRange | null>(() => {
    if (!range) return null;
    const all = extractDraftVerses(ult.usfm || ust.usfm, { chapter: range.chapter, from: 1, to: 200 }).verses;
    const last = Math.max(range.to, ...Object.keys(all).map(Number).filter((n) => Number.isFinite(n)));
    return { chapter: range.chapter, from: 1, to: last };
  }, [range, ult.usfm, ust.usfm]);
  const hasAround = Boolean(range && chapterRange && (chapterRange.to > range.to || range.from > chapterRange.from));

  const session = useMemo(() => (loggedIn ? loadSession() : undefined), [loggedIn]);
  useStepWork(session, ctx, readCount, sections.length, { on: !busy && !done && !finishing });
  const book = (ctx?.book || "").toUpperCase();

  /** Each source text as the passage reads it: the chapter's verses, and how its words are tied to the original. */
  const sources = useMemo(() => {
    const of = (pane: ScripturePane): StudySource | null => {
      if (!range || !pane.usfm.trim()) return null;
      const parsed = parseSourceUsfm(pane.usfm);
      const verses = parsed ? verseTextsFromUsj(parsed.usj, { chapter: range.chapter, from: 1, to: 200 }) : null;
      return verses ? { short: pane.meta?.short || "", verses: sourceReadingLines(pane.usfm, range.chapter, verses), alignments: parsed?.alignments } : null;
    };
    return { ult: of(ult), ust: of(ust) };
  }, [range, ult, ust]);
  // A note whose reference gives no verse that can be read is shown with the first verse of the passage.
  const placedNotes = useMemo(() => (range ? studyNotes.map((note) => (note.verse ? note : { ...note, verse: range.from })) : []), [studyNotes, range]);
  /** The text in view: the one the task translates, unless it could not be read and the other could. */
  const shownKind = sources[readKind] ? readKind : sources.ult ? "ult" : "ust";

  function body(id: SectionId) {
    if (!range) return null;
    if (id === "book" || id === "chapter") {
      return (
        <>
          {intros.translated && !intros.translated[id] ? <p className="pe-hint">{t("fa.introEnglish")}</p> : null}
          <div className="fam-sheet">
            <HelpMarkdownView content={intros[id]} />
          </div>
        </>
      );
    }
    // The last part is the passage: one text, read and touched; its notes, questions and key words are in it.
    return (
      <>
        <p className="pe-hint">{t(hasAround && wholeChapter ? "fa.chapterTouchHint" : "fa.passageTouchHint")}</p>
        {notes.source === "en" ? <p className="pe-hint">{t("fa.enFallback")}</p> : null}
        <div className="fam-sheet">
          {sources.ult || sources.ust ? (
            <StudyPassage
              sources={sources}
              read={shownKind}
              onRead={setReadKind}
              book={book}
              range={range}
              chapter={hasAround && wholeChapter ? chapterRange : null}
              canWhole={hasAround}
              onWhole={setWholeChapter}
              notes={placedNotes}
              keywords={keywords}
              questions={questions}
              passageRef={passageRef}
              onJot={canNote ? (text) => {
                setJot((now) => ({ text, n: (now?.n ?? 0) + 1 }));
                // On a phone the notes are a tab: it opens, with what was taken ready to go on.
                if (!beside) setOpen("apuntes");
              } : undefined}
            />
          ) : (
            <p className="pe-hint">{t("fa.loadFailed").replace("{what}", "ULT / UST")}</p>
          )}
        </div>
      </>
    );
  }

  const canNote = Boolean(ctx?.projectId && ctx.pmOrg && loadSession()?.token);
  /** On a computer the notes are beside the reading, always in view; on a phone they are a tab, as one more part. */
  const beside = canNote && wide;
  // Widening the window with the notes' tab open: the notes are beside now, so the part still to read is shown.
  const current = (beside && open === "apuntes" ? null : open) ?? sections.find((id) => !isRead(id)) ?? sections[0] ?? null;
  const foot = studyFoot({ parts: sections, read: new Set(sections.filter(isRead)), open: current, done });
  // In the second resource of the same passage, everything is already read on this device: say so, and go on.
  useEffect(() => {
    if (studied !== "ask" || busy || !loggedIn || !range || !sections.length) return;
    setStudied(foot.kind === "read" || foot.kind === "goto" ? "closed" : "open");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, loggedIn, range, sections.length, foot.kind]);
  // Each part opens at its top, except the passage, which opens where the person's own verses start: the chapter
  // around them is still there above and below. No animation: the reading simply starts in the right place.
  useLayoutEffect(() => {
    const scroller = bodyRef.current;
    if (!scroller) return;
    if (current === "passage" && passageRef.current) passageRef.current.scrollIntoView({ block: "start" });
    else scroller.scrollTo({ top: 0 });
  }, [current]);
  const notesPanel =
    canNote && ctx ? (
      <>
        <h2 className="fam-panel__title">{t("sn.title")}</h2>
        <p className="pe-hint">{t("sn.lede")}</p>
        <StudyNotesPanel session={loadSession()!} {...studyNotesProps(ctx, language)} onCount={setNoteCount} jot={jot} />
      </>
    ) : null;
  /** Short names for the tabs; the panel below carries the full title. */
  const tabName = (id: SectionId) => (id === "book" ? t("fa.tabBook") : id === "chapter" ? t("fa.tabChapter") : t("fa.tabPassage"));
  const title = (id: SectionId) => (id === "chapter" && range ? t("fa.chapterIntro").replace("{n}", String(range.chapter)) : t(SECTION_TITLE[id]));
  const passageName = ctx ? `${bookLabel(ctx.book, language)} ${ctx.ref}` : t("fa.title");

  return (
    <div className="scripture-editor fam" data-beside={beside && loggedIn && range && !busy ? "true" : undefined}>
      <ToolHeader
        title={passageName}
        onBack={onClose}
        meta={
          <>
            {[t("fa.title"), ctx?.taskName ? localizeName(ctx.taskName, language) : "", sections.length && !busy ? t("fa.progress").replace("{done}", String(readCount)).replace("{total}", String(sections.length)) : ""].filter(Boolean).join(" · ")}
          </>
        }
      />
      <div className="step-ask-bar">
        <StepAsk session={session} ctx={ctx} />
      </div>

      {error ? (
        <Alert variant="destructive" className="mx-4 mt-3">
          <AlertDescription>{localizeThread(error, language)}</AlertDescription>
        </Alert>
      ) : null}
      {!loggedIn && ctx ? (
        <Alert className="mx-4 mt-3">
          <AlertDescription>{t("fa.loginAll")}</AlertDescription>
        </Alert>
      ) : null}

      {busy ? (
        <LoadingState shape="tool" label={t("fa.loading")} />
      ) : loggedIn && range ? (
        <>
        <div className="fam__split">
        <div className="fam__main">
        <div className="fam-tabs" role="tablist" aria-label={t("fa.partsAria")}>
          {sections.map((id, index) => (
            <button key={id} type="button" role="tab" className="fam-tab" aria-selected={current === id} data-read={isRead(id) ? "true" : undefined} onClick={() => setOpen(id)}>
              <span className="fam-tab__n" aria-hidden>
                {isRead(id) ? <Check size={12} /> : index + 1}
              </span>
              {tabName(id)}
            </button>
          ))}
          {canNote && !beside ? (
            <button type="button" role="tab" className="fam-tab fam-tab--notes" aria-selected={current === "apuntes"} onClick={() => setOpen("apuntes")}>
              <NotebookPen size={14} aria-hidden /> {t("sn.tab")}
              {noteCount ? <span className="fam-tab__count">{noteCount}</span> : null}
            </button>
          ) : null}
        </div>
        <div className="fam__body" aria-label={t("fa.readAria")} ref={bodyRef} data-guide="fam-body" hidden={!beside && current === "apuntes"}>
          {done ? <p className="fam__done">{t("fa.alreadyDone")}</p> : null}

          {sections.map((id) =>
            current === id ? (
              <section key={id} className="fam-panel" role="tabpanel">
                <h2 className="fam-panel__title">{title(id)}</h2>
                {body(id)}
                {isRead(id) ? (
                  <p className="fam-panel__read">
                    <Check size={14} aria-hidden /> {t("fa.read")}
                  </p>
                ) : null}
              </section>
            ) : null,
          )}

        </div>
          <div className="tool-foot">
            <p>{done ? t("fa.alreadyDone") : allRead ? t("fa.readyToFinish") : t(sections.length - readCount === 1 ? "fa.leftToReadOne" : "fa.leftToRead").replace("{n}", String(sections.length - readCount))}</p>
            {/* The one way on, always in view: read the part in hand, then finish. */}
            {foot.kind === "back" ? (
              <Button type="button" onClick={onClose}>
                {backWord(t)}
              </Button>
            ) : foot.kind === "finish" ? (
              <Button type="button" data-guide="study-finish" disabled={finishing} onClick={() => void finish()}>
                {finishing ? t("wf.saving") : t("fa.finish")}
              </Button>
            ) : foot.kind === "goto" ? (
              <Button type="button" onClick={() => setOpen(foot.part as SectionId)}>
                {t("fa.goUnread")}
              </Button>
            ) : (
              <Button type="button" data-guide="study-next" onClick={() => read(foot.part as SectionId)}>
                <Check size={16} aria-hidden /> {t(sections.filter((row) => !isRead(row)).length > 1 ? "fa.readNext" : "fa.readLast")}
              </Button>
            )}
          </div>
        </div>
        {notesPanel ? (
          // One panel, always mounted, in one place of the tree: its count shows on the tab, and what is being written
          // is not lost by changing tab or by the window crossing the width where it moves beside the reading. On a
          // phone it is the tab's panel, set between the reading and the foot by the styles.
          <aside className="fam-aside" role={beside ? undefined : "tabpanel"} aria-label={t("sn.title")} hidden={!beside && current !== "apuntes"}>
            {notesPanel}
          </aside>
        ) : null}
        </div>
          {/* The screen's walk, after what the step is for; not over the window that says it was already studied. */}
          <StudyGuide ready={studied === "closed" && !finishing} watch={foot.kind} />
          <StageWindow
            open={studied === "open"}
            title={t("fa.studiedTitle")}
            sub={passageName}
            text={t(foot.kind === "back" ? "fa.alreadyDone" : "fa.studiedText")}
            go={t("fa.studiedGo")}
            onGo={() => {
              setStudied("closed");
              // Also when the step was already done: «Seguir» goes on to the draft, not back to the tasks. Finishing
              // a done step saves nothing again and only goes on.
              void finish();
            }}
            show={t("fa.studiedAgain")}
            onShow={() => setStudied("closed")}
            onClose={() => setStudied("closed")}
          />
        </>
      ) : null}
    </div>
  );
}
