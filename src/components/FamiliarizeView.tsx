import { ToolHeader } from "./ToolHeader";
import { StepAsk } from "./StepAsk";
import { StageWindow } from "./StageWindow";
import { StudyGuide } from "./screenGuides";
import { guideDid } from "../guide";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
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
  loadEnglishScriptureChapterUsfm,
  loadIntroNotes,
  loadNotesForRange,
  type EnglishScriptureRef,
  type NotesLoadResult,
  type ReferenceHelpRow,
} from "../domain/referenceResources";
import { DEFAULT_PM_CONFIG } from "../domain/roles";
import { decodeSolverLaunchContext, type SolverLaunchContext } from "../domain/solverLaunch";
import { localizeName } from "../domain/templateNames";
import { localizeThread } from "../domain/threadNames";
import { extractDraftVerses, type VerseTextMap } from "../domain/usfmAst";
import { portionRange, type RefRange } from "../domain/usfmEdit";
import { notesToStudy, studyFoot } from "../domain/studyFoot";
import { useUiLanguage } from "../i18n/language";
import { tNow, useT, type MessageKey } from "../i18n/messages";
import { HelpMarkdownView } from "./HelpMarkdownView";
import { noteHeading, useHelpSources } from "./HelpSources";
import { studyNotesProps } from "./StudyNotesDrawer";
import { StudyNotesPanel } from "./StudyNotesPanel";
import { UsfmReferencePane } from "./UsfmReferencePane";
import { LoadingState } from "./LoadingState";

type Props = {
  ctxEncoded: string;
  onClose: () => void;
};

type ScripturePane = { usfm: string; verses: VerseTextMap; meta: EnglishScriptureRef | null };
const EMPTY_SCRIPTURE: ScripturePane = { usfm: "", verses: {}, meta: null };
const EMPTY_NOTES: NotesLoadResult = { notes: [], source: "none", owner: "", repo: "", filepath: "", label: "Notas" };

/** What there is to read before working on a passage, in the order it is read. */
type SectionId = "book" | "chapter" | "passage" | "notes";
const SECTION_TITLE: Record<SectionId, MessageKey> = { book: "fa.bookIntro", chapter: "fa.chapterIntro", passage: "fa.passage", notes: "fa.notesTitle" };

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

/** The heading of a group of notes: «1:3» for a verse, the range as written («1:3-4»), or none for a raw code. */
function verseHeading(chapter: number, key: string): string {
  if (/^\d+$/.test(key)) return `${chapter}:${key}`;
  const ref = key.split("·")[0]!.trim();
  return /^\d+:\d+(?:[-–]\d+)?$/.test(ref) ? ref : "";
}

/**
 * One source text. With `chapter`, the whole chapter is shown and the passage in hand stands out inside it: what
 * comes before and after is there to be read, in a quieter tone.
 */
function Text({ title, range, chapter, pane, passageRef }: { title: string; range: RefRange; chapter: RefRange | null; pane: ScripturePane; passageRef?: Ref<HTMLDivElement> }) {
  const t = useT();
  const hasText = Boolean(pane.usfm.trim() || Object.keys(pane.verses).length);
  const label = pane.meta?.label || title;
  const part = (r: RefRange) => <UsfmReferencePane usfm={pane.usfm} range={r} label={label} fallbackVerses={pane.usfm ? extractDraftVerses(pane.usfm, r).verses : pane.verses} />;
  return (
    <div className="fam-text">
      <p className="fam-text__title">{label}</p>
      {!hasText ? (
        <p className="pe-hint">{t("fa.loadFailed").replace("{what}", pane.meta?.short || title)}</p>
      ) : chapter ? (
        <>
          {range.from > chapter.from ? <div className="fam-text__around">{part({ chapter: range.chapter, from: chapter.from, to: range.from - 1 })}</div> : null}
          <div className="fam-text__passage" aria-label={t("fa.yourPassage")} ref={passageRef}>
            <p className="fam-text__mark">{t("fa.yourPassage")}</p>
            {part(range)}
          </div>
          {chapter.to > range.to ? <div className="fam-text__around">{part({ chapter: range.chapter, from: range.to + 1, to: chapter.to })}</div> : null}
        </>
      ) : (
        part(range)
      )}
    </div>
  );
}

/**
 * «Estudiar»: what a person reads before working on a passage, as a guided reading. The introductions, the passage in
 * its two source texts side by side, and the notes of each verse are sections read in order; each one is marked as
 * read at its end, and when all are, «Terminé de estudiar» completes the step. A doubt can be sent to the team from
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

  const load = useCallback(async () => {
    const decoded = decodeSolverLaunchContext(ctxEncoded);
    if (!decoded) {
      setError(tNow("se.badContext"));
      return;
    }
    setCtx(decoded);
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
  const sections = useMemo<SectionId[]>(() => [...(intros.book ? (["book"] as const) : []), ...(intros.chapter ? (["chapter"] as const) : []), "passage", ...(studyNotes.length ? (["notes"] as const) : [])], [intros, studyNotes.length]);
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
    if (!ctx || !sess?.token) return;
    setFinishing(true);
    setError("");
    try {
      // The mark the rest of the app looks at: this passage was studied.
      markFamiliarizeSeen(ctx.username, ctx.lang, base);
      if (ctx.stepId && ctx.issueNumber) await completeStepFromTool({ session: sess, pmOrg: ctx.pmOrg, issueNumber: ctx.issueNumber, stepId: ctx.stepId });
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

  // A note is headed by the phrase it is about, as the literal source text has it (see `noteHeading`).
  const session = useMemo(() => (loggedIn ? loadSession() : undefined), [loggedIn]);
  useStepWork(session, ctx, readCount, sections.length, { on: !busy && !done && !finishing });
  const book = (ctx?.book || "").toUpperCase();
  const helpSources = useHelpSources(session, book, range?.chapter ?? 0, studyNotes.length > 0);

  const byVerse = useMemo(() => {
    const groups = new Map<string, ReferenceHelpRow[]>();
    for (const note of studyNotes) {
      const key = note.verse ? String(note.verse) : note.ref || "";
      groups.set(key, [...(groups.get(key) ?? []), note]);
    }
    return [...groups];
  }, [studyNotes]);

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
    if (id === "passage") {
      return (
        <>
          <p className="pe-hint">{t(hasAround && wholeChapter ? "fa.chapterHint" : "fa.passageHint")}</p>
          {hasAround ? (
            <div className="pe-seg fam-scope" role="radiogroup" aria-label={t("fa.scope")}>
              <button type="button" role="radio" aria-checked={wholeChapter} className="pe-seg__opt" onClick={() => setWholeChapter(true)}>
                {t("fa.wholeChapter").replace("{n}", String(range.chapter))}
              </button>
              <button type="button" role="radio" aria-checked={!wholeChapter} className="pe-seg__opt" onClick={() => setWholeChapter(false)}>
                {t("fa.onlyPassage")}
              </button>
            </div>
          ) : null}
          <div className="fam-sheet fam-texts">
            <Text title={t("se.ultEnglish")} range={range} chapter={hasAround && wholeChapter ? chapterRange : null} pane={ult} passageRef={passageRef} />
            <Text title={t("se.ustEnglish")} range={range} chapter={hasAround && wholeChapter ? chapterRange : null} pane={ust} />
          </div>
        </>
      );
    }
    return (
      <>
        {notes.source === "en" ? <p className="pe-hint">{t("fa.enFallback")}</p> : null}
        <div className="fam-sheet fam-sheet--notes">
        {byVerse.map(([verse, rows]) => (
          <div key={verse} className="fam-verse">
            {/* A heading for a verse or a range («1:3-4»); a row's raw code («1:intro · v1fp») is never shown. */}
            {verseHeading(range.chapter, verse) ? <p className="fam-verse__ref">{verseHeading(range.chapter, verse)}</p> : null}
            <ul className="fam-notes">
              {rows.map((note) => (
                <li key={note.id}>
                  {noteHeading(helpSources, book, range.chapter, note) ? <p className="fam-notes__quote">{noteHeading(helpSources, book, range.chapter, note)}</p> : null}
                  {note.body && note.body !== note.title ? (
                    <div className="fam-notes__body">
                      <HelpMarkdownView content={note.body} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ))}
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
        <StudyNotesPanel session={loadSession()!} {...studyNotesProps(ctx, language)} onCount={setNoteCount} />
      </>
    ) : null;
  /** Short names for the tabs; the panel below carries the full title. */
  const tabName = (id: SectionId) => (id === "book" ? t("fa.tabBook") : id === "chapter" ? t("fa.tabChapter") : id === "passage" ? t("fa.tabPassage") : t("fa.tabNotes"));
  const title = (id: SectionId) => (id === "chapter" && range ? t("fa.chapterIntro").replace("{n}", String(range.chapter)) : id === "notes" ? `${t("fa.notesTitle")} (${studyNotes.length})` : t(SECTION_TITLE[id]));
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
                {t("fa.back")}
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
              if (foot.kind === "back") onClose();
              else void finish();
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
