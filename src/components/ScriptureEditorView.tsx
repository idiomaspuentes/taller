import { CommentHeader, NoteReviewThread } from "./NoteReviewThread";
import { useSaveDiagnostics } from "./SaveDiagnostics";
import { recordSaveFailure, type SaveTrigger } from "../dcs/saveDiagnostics";
import { createPortal } from "react-dom";
import { ContextToggle } from "./ContextToggle";
import "./ScriptureEditorFocus.css";
import { CitedComment } from "./ReviewQuote";
import { ReviewSourceBar } from "./ReviewSource";
import { HelpChecksHint } from "./HelpChecksHint";
import { Hints, StepAsk, useItemHints, useVerseDecisions } from "./StepAsk";
import { toolHeading } from "./toolHeading";
import { MoreMenu, type MoreItem } from "./MoreMenu";
import { GuideButton } from "./GuideButton";
import { EditorGuide } from "./screenGuides";
import { openComments } from "../domain/reviewComments";
import { proposalUsed, type PieceText, type Proposal } from "../domain/reviewProposals";
import { boxTextWithProposal, usfmFromBoxes, verseBoxText } from "../domain/verseBoxes";
import { ProposalUse } from "./ProposalUse";
import { studyNotesProps } from "./StudyNotesDrawer";
import { StudyNotesPanel } from "./StudyNotesPanel";
import { EditorReading, LooseComments } from "./EditorReading";
import { glossaryRead, useGlossaryEntries } from "../useGlossary";
import { notesToStudy } from "../domain/studyFoot";
import { focusedSourceLine, type StudySource } from "../domain/passageHelps";
import { completeStepFromTool, stepIsDone } from "../dcs/roundClose";
import { useStepWork } from "../dcs/stepWork";
import { goOnAfterStep } from "../dcs/nextStep";
import { markThen } from "../domain/returnTo";
import { bookLabel, bookNamesIn } from "../domain/books";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { loadSession, type GtSession } from "../dcs/auth";
import { loadPmConfig } from "../dcs/issues";
import {
  closeOwnedPortionPrIfSafe,
  ensurePortionPr,
  getPmIssue,
  resolveVisiblePortionPr,
} from "../dcs/portionPr";
import { saveOwnText } from "../dcs/ownTextSave";
import { AUTOSAVE_DELAY_MS, failedSaveOffers, failedWithNothingTyped, textAutosaveDue, type SaveFailure } from "../domain/textAutosave";
import { recordOwnSave } from "../domain/pendingEvents";
import {
  ensureBookUsfm,
  ensureTaskBranchFromBook,
  inspectRecreateBookWorkspace,
  recreateBookWorkspace,
  tryReadExistingBookUsfm,
  type RecreateBookWorkspacePlan,
} from "../dcs/bookBootstrap";
import { BootstrapError, explainRepoFileError, writeRefusedStatus } from "../dcs/repoFile";
import { loadAssignmentsFromDcs } from "../dcs/persist";
import { resolveScriptureTarget, type ScriptureTarget } from "../domain/scriptureTarget";
import { tallerConfig, workspaceOfOrg } from "../config";
import { ParallelLink } from "./ParallelSheet";
import {
  decodeSolverLaunchContext,
  encodeSolverLaunchContext,
  type SolverLaunchContext,
} from "../domain/solverLaunch";
import { isLabLaunch, labWriteDecision } from "../domain/solverLab";
import {
  bookBranchLabel,
  bookBranchName,
  draftReadBranchNames,
  portionPrBranchFromCtx,
  readIsOwnWork,
  workBranchParamsFromCtx,
} from "../domain/portionPr";
import { DEFAULT_PM_CONFIG } from "../domain/roles";
import { loadContext } from "../domain/store";
import {
  discardKeptDraft,
  draftCacheLostItsBranch,
  draftCacheOpening,
  draftLaunch,
  loadDraftCache,
  passageLabel,
  rebaseDraftCache,
  saveDraftCache,
  type DraftCacheEntry,
  type DraftLaunch,
  type KeptDraft,
} from "../domain/draftCache";
import { DraftRecovery } from "./DraftRecovery";
import { KeptDraftNote } from "./KeptDraftNote";
import {
  chapterMarkup,
  draftSlots,
  portionRange,
  skeletonUsfm,
  textLines,
  verseLeads,
  type RefRange,
} from "../domain/usfmEdit";
import { joinMarkup, verseNotes, type VerseNote } from "../domain/verseMarkup";
import { joinDraftRows, splitDraftRow, type DraftJoins } from "../domain/joinedVerses";
import { chapterShape, expectedLines, lineShapes, shownLines, typedOffset } from "../domain/verseShape";
import { lineOfOffset } from "../domain/verseLines";
import { VerseLines, lineFieldId } from "./VerseLines";
import { VerseShown, type ShownPlace } from "./VerseShown";
import { extractDraftVerses, parseSourceUsfm, chapterReadingSource, type VerseTextMap } from "../domain/usfmAst";
import {
  englishScriptureKindRef,
  loadEnglishQuestionsForRange,
  loadEnglishScriptureChapterUsfm,
  loadEnglishWordsForRange,
  loadNotesForRange,
  type EnglishScriptureRef,
  type ReferenceHelpRow,
} from "../domain/referenceResources";
import type { AlignmentMap } from "@usfm-tools/types";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  BookOpen,
  Check,
  ChevronLeft,
  ExternalLink,
  Info,
  MessageSquare,
  Link2,
  RefreshCw,
  Save,
  Unlink2,
} from "lucide-react";
import { ScriptureVerse } from "./StudyPassage";
import { UsfmReferencePane } from "./UsfmReferencePane";

type ScripturePane = {
  usfm: string;
  verses: VerseTextMap;
  slots: VerseDraft[];
  meta: EnglishScriptureRef | null;
  alignments?: AlignmentMap;
  bookCode?: string;
};

import { tNow, useT } from "../i18n/messages";
import { shorterVerses, versesLeft } from "../domain/draftFinish";
import { commentsOnVerses } from "../domain/commentPlace";
import { WorkStep } from "./WorkPanel";
import { ConfirmDialog } from "./ConfirmDialog";
import { useSaveOnLeave } from "./useSaveOnLeave";
import { useUiLanguage } from "../i18n/language";
import { localizeThread } from "../domain/threadNames";
import { localizeName } from "../domain/templateNames";
import { explainError, isNetworkError } from "../dcs/userError";
import { useAuthorReview } from "./useAuthorReview";

const EMPTY_PANE: ScripturePane = { usfm: "", verses: {}, slots: [], meta: null };

type Props = {
  ctxEncoded: string;
  onClose: () => void;
  announce: (msg: string) => void;
};

type VerseDraft = { from: number; to: number; text: string };

function slotKey(d: { from: number; to: number }): string {
  return d.from === d.to ? String(d.from) : `${d.from}-${d.to}`;
}

function slotLabel(d: { from: number; to: number }): string {
  return d.from === d.to ? String(d.from) : `${d.from}–${d.to}`;
}

function rowInRange(d: VerseDraft, range: RefRange | null): boolean {
  return Boolean(range && d.from >= range.from && d.to <= range.to);
}

function canJoinRows(cur: VerseDraft, next: VerseDraft, range: RefRange | null): boolean {
  return next.from === cur.to + 1 && rowInRange(cur, range) && rowInRange(next, range);
}

/** The texts of the rows of a passage, each under its slot: how a draft is kept, and what it was typed over. */
function slotTexts(rows: VerseDraft[]): Record<string, string> {
  const texts: Record<string, string> = {};
  for (const d of rows) texts[slotKey(d)] = d.text;
  return texts;
}

/** The same rows saying the same on the same lines. A line left empty, or a space at an end, is not a difference. */
function sameDrafts(a: VerseDraft[], b: VerseDraft[]): boolean {
  const said = (text: string) => textLines(text).join("\n");
  return a.length === b.length && a.every((d, i) => slotKey(d) === slotKey(b[i]!) && said(d.text) === said(b[i]!.text));
}

/**
 * What this device kept of a verse, in the lines the verse has when it says the same. A text kept from before
 * verses were edited in their lines is one run: shown that way, the first word changed in it made prose of a
 * verse of a poem, and it counted as something written here that was still to be saved.
 *
 * So did a text kept from when a note or a marked word was read as a space («al pueblo .»): saved, that space
 * went into the verse. In a verse that has such things (`marked`), a text that differs from it in spaces alone
 * is the verse.
 */
function keptInLines(kept: VerseDraft[], remote: VerseDraft[], marked: Record<number, unknown> = {}): VerseDraft[] {
  const packed = (text: string) => text.replace(/\s+/g, "");
  return kept.map((d) => {
    const there = remote.find((r) => slotKey(r) === slotKey(d));
    if (there && marked[d.from] && d.text !== there.text && packed(d.text) === packed(there.text)) return { ...d, text: there.text };
    if (!there || !there.text.includes("\n") || d.text.includes("\n")) return d;
    return textLines(d.text).join(" ") === textLines(there.text).join(" ") ? { ...d, text: there.text } : d;
  });
}
const contextKey = "taller.scriptureEditor.context";

type MobilePanel = "editor" | "recursos";
function bootBranchHint(err: unknown, fallback: string): string {
  if (err instanceof BootstrapError && err.ref) return err.ref;
  if (err instanceof BootstrapError && (err.step === "book-branch" || err.step === "file-create" || err.step === "file-copy")) {
    const match = err.message.match(/«([^»]+)»/);
    if (match) return match[1];
  }
  return fallback;
}

function RecreateActionButton({
  disabled,
  onClick,
}: {
  disabled?: boolean;
  onClick: () => void;
}) {
  const t = useT();
  return (
    <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={onClick}>
      <RefreshCw className="scripture-editor__action-icon" aria-hidden />
      {t("se.recreateBtn")}
    </Button>
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function RecreatePlanDetails({ plan }: { plan: RecreateBookWorkspacePlan }) {
  const t = useT();
  const work = t("se.recreateWork");
  const why =
    plan.trunkReason === "missing"
      ? t("se.whyMissing")
      : plan.trunkReason === "invalid"
        ? t("se.whyInvalid")
        : t("se.whySkeleton");
  const keep = !plan.willWipeTrunkFile ? (plan.trunkReason === "filled" ? t("se.keepFilled") : t("se.keepOther")) : null;
  return (
    <ul className="scripture-editor__recreate-list">
      <li>{t("se.closePrevReview")}</li>
      <li>
        {plan.willWipeTrunkFile
          ? t("se.alsoRecreate").replace("{work}", work).replace("{why}", why)
          : work}
      </li>
      {keep ? <li>{keep}</li> : null}
    </ul>
  );
}



function rangeFromLaunch(decoded: SolverLaunchContext | null): RefRange | null {
  if (!decoded) return null;
  return portionRange(decoded.ref, decoded.chapter);
}

function verseSlots(range: RefRange | null): number[] {
  if (!range) return [];
  const slots: number[] = [];
  for (let v = range.from; v <= range.to; v++) slots.push(v);
  return slots;
}

/** Rows from the cache structure (`"10"` / `"10-11"` keys); gaps from `fallback` or empty. */
function placeholderDrafts(
  range: RefRange | null,
  cache: { verses: Record<string, string> } | null,
  fallback: VerseDraft[] = [],
): VerseDraft[] {
  if (!range) return [];
  const next: VerseDraft[] = [];
  for (const [key, text] of Object.entries(cache?.verses ?? {})) {
    const [from, to = from] = key.split("-").map(Number);
    if (!from || from > range.to || to < range.from) continue;
    if (next.some((d) => d.from <= to && from <= d.to)) continue;
    next.push({ from, to, text });
  }
  for (const row of fallback) {
    if (!next.some((d) => d.from <= row.to && row.from <= d.to)) next.push(row);
  }
  for (let v = range.from; v <= range.to; v++) {
    if (!next.some((d) => d.from <= v && v <= d.to)) next.push({ from: v, to: v, text: "" });
  }
  return next.sort((a, b) => a.from - b.from);
}

/**
 * What the draft of a launch is kept under on this device, and what its work branch is named with. Without a
 * session the server is the one the app was last set to: what was written stays in sight after a session ends.
 */
function keptDraftOf(decoded: SolverLaunchContext, sess: GtSession | undefined): DraftLaunch {
  const work = workBranchParamsFromCtx({ ...decoded, username: decoded.username || sess?.username || "" });
  return draftLaunch(decoded, sess?.host || loadContext()?.host, work);
}

/**
 * The verses a draft that was set aside holds, in their order: those that say something else than what it was
 * typed over, which is what the person wrote. When none does, or the draft is from before it said what that was,
 * those the editor does not have. The verses of the passage nobody touched are not listed again.
 */
function keptRows({ verses, typedOver }: DraftCacheEntry, inEditor: Record<string, string>): { label: string; text: string }[] {
  const written = Object.entries(verses).filter(([, text]) => text.trim());
  const otherThan = (base?: Record<string, string>) => (base ? written.filter(([key, text]) => base[key] !== text) : []);
  return ([otherThan(typedOver), otherThan(inEditor)].find((rows) => rows.length) ?? written)
    .map(([key, text]) => ({ first: Number(key.split("-")[0]), label: key.replace("-", "–"), text }))
    .sort((a, b) => a.first - b.first)
    .map(({ label, text }) => ({ label, text }));
}

function draftReadBranches(
  decoded: SolverLaunchContext,
  cacheBranch: string | undefined,
  username: string,
): Array<string | undefined> {
  return draftReadBranchNames({
    book: decoded.book || decoded.projectId || "book",
    username,
    taskId: decoded.taskId,
    issueNumber: decoded.issueNumber,
    remembered: cacheBranch,
  });
}

const SKEL_LINE_WIDTHS = ["92%", "76%", "58%"] as const;

function VerseSkeletonList({ verses }: { verses: number[] }) {
  const slots = verses.length ? verses : [0, 0];
  return (
    <div className="scripture-editor__skel" aria-hidden>
      {slots.map((verse, index) => (
        <div
          key={`${verse}-${index}`}
          className="scripture-editor__verse scripture-editor__verse--skel"
        >
          <div className="scripture-editor__verse-num">
            <span>{verse || "·"}</span>
          </div>
          <div className="scripture-editor__skel-lines">
            {SKEL_LINE_WIDTHS.map((width) => (
              <span key={width} className="scripture-editor__skel-bar" style={{ width }} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function HelpSkeletonList() {
  return (
    <div className="scripture-editor__skel scripture-editor__skel--help" aria-hidden>
      {[0, 1, 2].map((index) => (
        <div key={index} className="scripture-editor__skel-help">
          <span className="scripture-editor__skel-bar scripture-editor__skel-bar--chip" />
          <span className="scripture-editor__skel-bar" style={{ width: "88%" }} />
          <span className="scripture-editor__skel-bar" style={{ width: "70%" }} />
        </div>
      ))}
    </div>
  );
}

function emptyPaneFor(kind: "ult" | "ust", book: string): ScripturePane {
  return { ...EMPTY_PANE, meta: englishScriptureKindRef(kind, book), bookCode: book };
}

function paneFromLoaded(
  loaded: { usfm: string; meta: EnglishScriptureRef } | null,
  kind: "ult" | "ust",
  book: string,
  range: RefRange,
): ScripturePane {
  if (!loaded) return emptyPaneFor(kind, book);
  const { verses, slots } = extractDraftVerses(loaded.usfm, range);
  return {
    usfm: loaded.usfm,
    verses,
    slots,
    meta: loaded.meta,
    alignments: parseSourceUsfm(loaded.usfm)?.alignments,
    bookCode: book,
  };
}

function isIntroHelpRef(ref: string): boolean {
  return /(?:^|:)intro(?:$|[^a-z])/i.test(ref.trim());
}


export function ScriptureEditorView({ ctxEncoded, onClose, announce }: Props) {
  const t = useT();
  const language = useUiLanguage();
  const loc = (text: string) => localizeThread(text, language);
  const [session, setSession] = useState<GtSession | undefined>(() => loadSession());
  const [ctx, setCtx] = useState<SolverLaunchContext | null>(() =>
    decodeSolverLaunchContext(ctxEncoded),
  );
  const [range, setRange] = useState<RefRange | null>(() =>
    rangeFromLaunch(decodeSolverLaunchContext(ctxEncoded)),
  );
  const [drafts, setDrafts] = useState<VerseDraft[]>(() => {
    const decoded = decodeSolverLaunchContext(ctxEncoded);
    return placeholderDrafts(
      rangeFromLaunch(decoded),
      decoded ? loadDraftCache(keptDraftOf(decoded, loadSession())).own : null,
    );
  });
  /** What is kept on this device that may be of this subtarea and was not put in the editor. */
  const [setAside, setSetAside] = useState<KeptDraft<DraftCacheEntry>[]>([]);
  const [usfm, setUsfm] = useState("");
  const [sha, setSha] = useState<string | undefined>();
  const [targetLabel, setTargetLabel] = useState("");
  const [branch, setBranch] = useState("");
  const [targetRepo, setTargetRepo] = useState<{ owner: string; repo: string } | null>(null);
  const [prUrl, setPrUrl] = useState("");
  /** Every comment of the review, and whose draft it is: what is still open is worked out against the boxes (below). */
  const { setReviewSource, reviewAll, reviewOwner, reviewRead, commenter, returnLabel, alreadyDelivered, checkOpen, observeIssue } = useAuthorReview(session, ctx);
  /** The person the task is assigned to (the real author of the draft); empty when unknown. */
  const [reviewAuthor, setReviewAuthor] = useState("");
  /** What the box of a place says now, in the form of the box; none when no box is of exactly that place. */
  const boxTextAt = useMemo(
    () =>
      (ref: string): PieceText | undefined => {
        const row = range ? drafts.find((d) => `${range.chapter}:${slotLabel(d)}` === ref) : undefined;
        return row ? verseBoxText(row) : undefined;
      },
    [drafts, range],
  );
  /** What still asks something of the author: a proposal her box already says is used, and holds nothing. */
  const reviewComments = useMemo(() => openComments(reviewAll, reviewOwner, boxTextAt), [reviewAll, reviewOwner, boxTextAt]);
  /** Those, and the proposals just used, which stay in view as «Usada» (a comment given as resolved does not). */
  const reviewShown = useMemo(
    () => reviewAll.filter((row) => reviewComments.includes(row) || (row.by.toLowerCase() !== reviewOwner.toLowerCase() && (
      (row.resolved && row.ref) || (row.proposal && proposalUsed(row.proposal, boxTextAt(row.ref)))
    ))),
    [reviewAll, reviewComments, reviewOwner, boxTextAt],
  );
  const [ult, setUlt] = useState<ScripturePane>(EMPTY_PANE);
  const [ust, setUst] = useState<ScripturePane>(EMPTY_PANE);
  const [notes, setNotes] = useState<ReferenceHelpRow[]>([]);
  const [words, setWords] = useState<ReferenceHelpRow[]>([]);
  const [questions, setQuestions] = useState<ReferenceHelpRow[]>([]);
  const [notesFailed, setNotesFailed] = useState(false);
  const [wordsFailed, setWordsFailed] = useState(false);
  const [questionsFailed, setQuestionsFailed] = useState(false);
  const [studyNoteCount, setStudyNoteCount] = useState(0);
  /** The person's notes, a layer of their own over the reading of the column. */
  const [notesOpen, setNotesOpen] = useState(false);
  /** The text read in the column: the one translated, unless the person chose the other one. */
  const [readKind, setReadKind] = useState<"ult" | "ust" | null>(null);
  /**
   * Over the verse being written, the text being translated is shown alone. The two English texts used to be shown
   * together, one over the other, and whoever translated did not know which of them was theirs to translate. The
   * other one is a support the person opens if they want it.
   */
  const [support, setSupport] = useState(false);
  const [stepDone, setStepDone] = useState(false);
  const [finishing, setFinishing] = useState(false);
  /** «Terminé» was pressed with verses still to write: asked first (see `versesLeft`). */
  const [askingFinish, setAskingFinish] = useState(false);
  /** Counts edits, so that a save that ends while the person kept typing does not call the draft saved. */
  const editCount = useRef(0);
  /**
   * What the draft kept on this device says of itself (see `KeptEntry`): whether something in it has not reached
   * Door43, and what Door43 had of the passage when it was typed. Both go on from the draft found here until
   * Door43 answers.
   */
  const unsaved = useRef<boolean | undefined>(undefined);
  const typedOver = useRef<Record<string, string> | undefined>(undefined);
  /** A word touched in the source over the verse being written: its help opens over the editor, as in the column. */
  const [wordSheet, setWordSheet] = useState<{ verse: number; index: number; word: string } | null>(null);
  const [stepBar, setStepBar] = useState<HTMLDivElement | null>(null);
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>("editor");
  const [draftVia, setDraftVia] = useState<"ast" | "plain">("plain");
  const [contextExpanded, setContextExpanded] = useState(() => {
    try {
      return localStorage.getItem(contextKey) === "show";
    } catch {
      return false;
    }
  });
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [chosenVerse, setActiveVerse] = useState<number | undefined>();
  // Without the chapter alongside, show a source even before the first tap.
  const activeVerse = contextExpanded ? chosenVerse
    : drafts.find((d) => chosenVerse !== undefined && d.from <= chosenVerse && chosenVerse <= d.to)?.from ?? drafts[0]?.from;
  function toggleContext() {
    setMobilePanel("editor");
    setContextExpanded(!contextExpanded);
    try {
      localStorage.setItem(contextKey, contextExpanded ? "hide" : "show");
    } catch {
      // The preference still works for this session.
    }
  }
  const [focusedLine, setFocusedLine] = useState<{ verse: number; line: number }>();
  // What the verse in hand calls for by its own words, among what the step and the team ask.
  const hintsFor = useItemHints(session, ctx);
  // The English text this draft is translated from: its alignment with the original is what a decision of the
  // glossary is found by.
  const english = ctx?.resource === "tps" ? ust : ult;
  /** Which English text is translated here, and which one is only a support. */
  const own: "ult" | "ust" = ctx?.resource === "tps" ? "ust" : "ult";
  const supportPane = own === "ult" ? ust : ult;
  const tag = (which: "ult" | "ust") => which.toUpperCase();
  const supportTag = tag(own === "ult" ? "ust" : "ult");
  const decisionsAt = useVerseDecisions(session, ctx, english.alignments);
  /** The marks the lines of each verse begin with in the text that is translated: a verse of a poem, in its lines. */
  const sourceLeads = useMemo(() => (english.usfm && range ? verseLeads(english.usfm, range.chapter) : {}), [english.usfm, range?.chapter]);
  /**
   * What each verse of the draft has besides its words. Its notes are said under the verse: whoever writes it
   * does not see them in the text, and they stay with it when it is saved.
   */
  const keptByVerse = useMemo(() => (usfm && range ? chapterMarkup(usfm, range.chapter) : {}), [usfm, range?.chapter]);
  /** How each verse stands in the book: the paragraph or the line of a poem it begins in, and the marks of its lines. */
  const shapeByVerse = useMemo(() => (usfm && range ? chapterShape(usfm, range.chapter) : {}), [usfm, range?.chapter]);
  /** The row that is being written in. The others are shown as they read, in the shape their marks give them. */
  const [editing, setEditing] = useState<string | null>(null);
  /** How a row stands in the book. Rows joined here and not saved yet are prose: they have no lines of their own. */
  const shapeOf = (d: VerseDraft) => {
    const shape = shapeByVerse[d.from];
    return shape && shape.to !== d.to ? { ...shape, leads: [] } : shape;
  };
  /** The marks the lines of a row begin with in the text it is translated from. */
  const patternOf = (d: VerseDraft) => (d.from === d.to ? (sourceLeads[d.from] ?? []) : []);
  /** The lines of a row as they will be written, each with its mark. */
  const linesOf = (d: VerseDraft) => shownLines(d.text, shapeOf(d), patternOf(d));
  /** How many lines a row is written in: a verse of a poem has a field to a line. */
  const lineCount = (d: VerseDraft) => (d.from === d.to ? expectedLines(shapeOf(d), patternOf(d)) : 1);
  /** Goes back to writing a row, with the cursor where its text was touched (or, `atEnd`, after all of it). */
  const editRow = (d: VerseDraft, place: ShownPlace | null, atEnd = false) => {
    const key = slotKey(d);
    const shown = linesOf(d).length;
    // The box is put on the page at once: a phone opens its keyboard only for a focus given while it is touched.
    flushSync(() => {
      setActiveVerse(d.from);
      setEditing(key);
    });
    const at = place ? typedOffset(d.text, shown, place.line, place.offset) : atEnd ? d.text.length : null;
    // In a verse written a line to a field, the cursor goes to the field of its line.
    const inLine = lineCount(d) > 1 ? lineOfOffset(d.text, at ?? 0) : null;
    const box = document.getElementById(inLine ? lineFieldId(`v-${key}`, inLine.line) : `v-${key}`) as HTMLTextAreaElement | null;
    if (!box) return;
    box.focus();
    if (at !== null) box.setSelectionRange(inLine ? inLine.offset : at, inLine ? inLine.offset : at);
  };
  /**
   * Goes on (or back) to a row from the arrows: its box takes the cursor after what it holds, in a verse of a poem in
   * its last line (B4).
   */
  const resourcesButton = contextExpanded && <button type="button" className="se-mobile-link" onClick={() => setMobilePanel("recursos")} data-guide="resources"><BookOpen size={17} aria-hidden />{t("se.panelResources")}</button>;
  const stepTo = (d: VerseDraft) => editRow(d, null, true);
  /** The open comments of the review about a row: shown over it, where the reviewer wrote them (B5). */
  const commentsOf = (d: VerseDraft) => (range ? commentsOnVerses(reviewComments, range.chapter, d.from, d.to) : []);
  /** The same, with the proposals just used: they stay in view saying «Usada». */
  const shownOf = (d: VerseDraft) => (range ? commentsOnVerses(reviewShown, range.chapter, d.from, d.to) : []);
  const rowRef = (d: VerseDraft) => (range ? `${range.chapter}:${slotLabel(d)}` : "");
  /** Only in her own draft: the review is also read by others who open it. */
  const ownDraft = Boolean(reviewAuthor && session?.username && reviewAuthor.toLowerCase() === session.username.toLowerCase());
  /** «Usar estas palabras»: the words go into the box as if typed (the marks of its lines and its notes are kept apart, as they are when typing). */
  const takeWords = (d: VerseDraft, proposal: Proposal) => {
    const next = boxTextWithProposal(d, proposal);
    if (next !== null) updateVerse(slotKey(d), next);
  };
  /** The first row a comment of the review is about, to correct it with the comment in view. */
  const firstCommented = () => drafts.find((d) => commentsOf(d).length);
  /**
   * Opens a row a comment is about, and brings it into view. Not focused: on a phone that would raise the keyboard
   * over a comment nobody has read yet; touching the verse opens its box.
   */
  const showRow = (d: VerseDraft) => {
    setActiveVerse(d.from);
    requestAnimationFrame(() => document.querySelector(`[data-row="${slotKey(d)}"]`)?.scrollIntoView({ block: "start" }));
  };
  // Whoever comes back to correct finds the first verse a comment is about open, with the comment over it. A verse
  // the person already opened is left as it is: it was their choice.
  const openedForComments = useRef(false);
  useEffect(() => {
    if (openedForComments.current || !reviewRead || !drafts.length || !range) return;
    openedForComments.current = true;
    // The review may name the place to correct (`focus`, from «Corregir mi borrador»): that verse, if it is still
    // commented; otherwise the first commented one, in the order of the draft.
    const asked = ctx?.focus ? commentsOnVerses([{ ref: ctx.focus }], range.chapter, 0, 1000)[0] : undefined;
    const at = asked ? /^\d+:(\d+)/.exec(asked.ref)?.[1] : undefined;
    const named = at ? drafts.find((d) => d.from <= Number(at) && d.to >= Number(at) && commentsOf(d).length) : undefined;
    const first = named ?? firstCommented();
    if (first && chosenVerse === undefined) showRow(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewRead, reviewComments, drafts, range]);
  /** The notes of a row and the word each will follow in the text as it is written now. */
  const notesOf = (d: VerseDraft): VerseNote[] => {
    const kept = [];
    for (let verse = d.from; verse <= d.to; verse++) if (keptByVerse[verse]) kept.push(keptByVerse[verse]!);
    return kept.length ? verseNotes(joinMarkup(kept), d.text) : [];
  };
  const [draftLoading, setDraftLoading] = useState(() => Boolean(loadSession()));
  const [ultLoading, setUltLoading] = useState(() => Boolean(loadSession()));
  const [ustLoading, setUstLoading] = useState(() => Boolean(loadSession()));
  const [notesLoading, setNotesLoading] = useState(() => Boolean(loadSession()));
  const [wordsLoading, setWordsLoading] = useState(() => Boolean(loadSession()));
  const [questionsLoading, setQuestionsLoading] = useState(() => Boolean(loadSession()));
  const [saving, setSaving] = useState(false);
  /** Whether this screen is still open: a save that ends after it is gone leaves what is kept here alone. */
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const [openingPr, setOpeningPr] = useState(false);
  const [error, setError] = useState("");
  const [createdNew, setCreatedNew] = useState(false);
  const [dirty, setDirty] = useState(false);
  /** The last save failed, and since then nothing was typed nor did the connection come back (see `textAutosaveDue`). */
  const [failedSinceEdit, setFailedSinceEdit] = useState(false);
  /** How the last save failed (`SaveFailure`): what the editor offers after it depends on it. */
  type Revision = { text: string; sha: string; branch: string };
  const [conflict, setConflict] = useState<Revision>();
  const [comparison, compare] = useState<{ local: Record<string, string>; file: Revision }>();
  const savingNow = useRef(false);
  const diagnostics = useSaveDiagnostics(ctx?.resource === "tps" ? "tps" : ctx?.resource === "tpl" ? "tpl" : "scripture");
  const [saveFailure, setSaveFailure] = useState<SaveFailure>("");
  const [savedOnce, setSavedOnce] = useState(false);
  const [loadStuck, setLoadStuck] = useState(false);
  const [recreateOpen, setRecreateOpen] = useState(false);
  const [recreatePlan, setRecreatePlan] = useState<RecreateBookWorkspacePlan | null>(null);
  const [recreatePlanError, setRecreatePlanError] = useState("");
  const [recreating, setRecreating] = useState(false);
  const loadGen = useRef(0);
  const recreateInspectGen = useRef(0);
  const usfmSource = useRef<"none" | "remote" | "boot">("none");
  /** The branch the draft was read from: its file's hash is that branch's, and no other's. */
  const readFrom = useRef<string | undefined>(undefined);
  const editedVerses = useRef<Set<string>>(new Set());
  // Joins made while this screen is open, so splitting one again gives each verse back its text.
  const draftJoins = useRef<DraftJoins>(new Map());
  const announcedCache = useRef(false);
  const [bootPending, setBootPending] = useState(false);

  const load = useCallback(async () => {
    const gen = ++loadGen.current;
    setReviewSource(undefined);
    setReviewAuthor("");
    openedForComments.current = false;
    const stillThisLoad = () => gen === loadGen.current;
    const stopRefLoading = () => {
      setUltLoading(false);
      setUstLoading(false);
      setNotesLoading(false);
      setWordsLoading(false);
      setQuestionsLoading(false);
    };
    const stopAllLoading = () => {
      setDraftLoading(false);
      setBootPending(false);
      stopRefLoading();
      setLoadStuck(false);
    };
    const decoded = decodeSolverLaunchContext(ctxEncoded);
    if (!decoded) {
      setError(tNow("se.badContext"));
      stopAllLoading();
      return;
    }
    setCtx(decoded);
    const refRange = rangeFromLaunch(decoded);
    if (!refRange) {
      setError(tNow("se.badRef").replace("{ref}", decoded.ref));
      stopAllLoading();
      return;
    }
    setRange(refRange);

    const sess = loadSession();
    setSession(sess);
    const launch = keptDraftOf(decoded, sess);
    const kept = loadDraftCache(launch);
    const cache = kept.own;
    const opening = draftCacheOpening(launch, cache);
    /** The draft of this passage that this opening set aside, when it did. */
    let changedUnder: KeptDraft<DraftCacheEntry> | null = null;
    setConflict(undefined);
    setSaveFailure("");
    compare(undefined);
    setSetAside(kept.aside);
    unsaved.current = cache?.unsaved;
    typedOver.current = cache?.typedOver;
    const lab = isLabLaunch(decoded);
    const write = labWriteDecision(decoded);
    const fallbackBranch = portionPrBranchFromCtx({
      ...decoded,
      username: decoded.username || sess?.username || "",
    });

    if (!sess?.token) {
      setDrafts(placeholderDrafts(refRange, cache));
      setBranch(cache?.branch || fallbackBranch);
      setUlt(emptyPaneFor("ult", decoded.book));
      setUst(emptyPaneFor("ust", decoded.book));
      setNotes([]);
      setWords([]);
      setQuestions([]);
      setNotesFailed(false);
      setWordsFailed(false);
      setQuestionsFailed(false);
      setDirty(Boolean(cache));
      setError(tNow("se.noSession"));
      stopAllLoading();
      return;
    }

    usfmSource.current = "none";
    editedVerses.current = new Set();
    announcedCache.current = false;
    setDraftLoading(true);
    setBootPending(false);
    setUltLoading(true);
    setUstLoading(true);
    setNotesLoading(true);
    setWordsLoading(true);
    setQuestionsLoading(true);
    setLoadStuck(false);
    setError("");
    setDirty(false);
    setDrafts(placeholderDrafts(refRange, cache));
    setBranch(cache?.branch || fallbackBranch);
    setUlt(emptyPaneFor("ult", decoded.book));
    setUst(emptyPaneFor("ust", decoded.book));
    setNotes([]);
    setWords([]);
    setQuestions([]);
    setNotesFailed(false);
    setWordsFailed(false);
    setQuestionsFailed(false);

    void loadEnglishScriptureChapterUsfm(sess, "ult", decoded.book, refRange.chapter)
      .then((loaded) => {
        if (!stillThisLoad()) return;
        setUlt(paneFromLoaded(loaded, "ult", decoded.book, refRange));
      })
      .catch(() => {
        if (!stillThisLoad()) return;
        setUlt(emptyPaneFor("ult", decoded.book));
      })
      .finally(() => {
        if (stillThisLoad()) setUltLoading(false);
      });

    void loadEnglishScriptureChapterUsfm(sess, "ust", decoded.book, refRange.chapter)
      .then((loaded) => {
        if (!stillThisLoad()) return;
        setUst(paneFromLoaded(loaded, "ust", decoded.book, refRange));
      })
      .catch(() => {
        if (!stillThisLoad()) return;
        setUst(emptyPaneFor("ust", decoded.book));
      })
      .finally(() => {
        if (stillThisLoad()) setUstLoading(false);
      });

    void loadEnglishQuestionsForRange(sess, decoded, refRange)
      .then((result) => {
        if (!stillThisLoad()) return;
        setQuestions(result.items);
        setQuestionsFailed(result.failed);
      })
      .catch(() => {
        if (!stillThisLoad()) return;
        setQuestions([]);
        setQuestionsFailed(true);
      })
      .finally(() => {
        if (stillThisLoad()) setQuestionsLoading(false);
      });

    void loadEnglishWordsForRange(sess, decoded, refRange)
      .then((result) => {
        if (!stillThisLoad()) return;
        setWords(result.items);
        setWordsFailed(result.failed);
      })
      .catch(() => {
        if (!stillThisLoad()) return;
        setWords([]);
        setWordsFailed(true);
      })
      .finally(() => {
        if (stillThisLoad()) setWordsLoading(false);
      });

    const applyFetchedUsfm = (
      text: string,
      fileSha: string | undefined,
      head: string | undefined,
      source: "remote" | "boot",
      createdFile = false,
    ) => {
      if (!stillThisLoad()) return;
      // What was read first was the person's own branch, under any of the names it has had: that is their work.
      const readOwnWork = readIsOwnWork(readFrom.current, {
        book: decoded.book || decoded.projectId || "book",
        username: decoded.username || sess.username,
        taskId: decoded.taskId,
        issueNumber: decoded.issueNumber,
      });
      if (source === "boot" && usfmSource.current === "remote" && readOwnWork) {
        if (head) setBranch(head);
        // What the bootstrap gives is the file of the GROUP's draft. Its hash is right for the person's branch only
        // while that branch is still a copy of it. Once the person had saved, coming back to correct took this hash
        // over the one just read from their branch whenever the bootstrap answered last, and the next save failed
        // with «sha does not match»: a dead end for somebody who had only pressed «Terminé».
        if (fileSha && readFrom.current !== head) setSha(fileSha);
        setCreatedNew(false);
        return;
      }
      // Otherwise what was read first was the group's draft as it was a moment before, or what is published, while
      // the person's branch was being cut from what the bootstrap gives: that file is the one they work on. The text
      // read first was kept with the hash of this one, and saving wrote it over the branch: a draft the bootstrap had
      // just given its chunk marks was saved without them.
      if (source === "remote") readFrom.current = head;
      usfmSource.current = source;
      setUsfm(text);
      setSha(fileSha);
      if (head) setBranch(head);
      setCreatedNew(createdFile);
      const extracted = extractDraftVerses(text, refRange);
      setDraftVia(extracted.via);
      const remote = extracted.slots;
      const cached =
        cache && Object.keys(cache.verses).length
          ? keptInLines(placeholderDrafts(refRange, cache, remote), remote, chapterMarkup(text, refRange.chapter))
          : null;
      // A kept draft is put back only when something in it did not reach Door43 and Door43 still has what it was
      // typed over. Put back whenever it said something else, a draft already saved came back over a passage
      // somebody had changed since, as work to be saved, and the editor saved it over the newer text by itself.
      const now = slotTexts(remote);
      const answer = opening.answered({ now, same: !cached || sameDrafts(cached, remote), blank: remote.every((d) => !d.text.trim()) });
      const was = changedUnder;
      changedUnder = answer.aside;
      if (was?.key !== changedUnder?.key) {
        const mine = changedUnder;
        setSetAside((prev) => [...(mine ? [mine] : []), ...prev.filter((draft) => draft.key !== was?.key && draft.key !== mine?.key)]);
      }
      const usedCache = answer.standing === "restore";
      const chosen = usedCache && cached ? cached : remote;
      typedOver.current = now;
      setDrafts((prev) => {
        if (!editedVerses.current.size) return chosen;
        const next = prev.map((d) => {
          const key = slotKey(d);
          if (editedVerses.current.has(key)) return d;
          const hit = chosen.find((s) => slotKey(s) === key);
          return hit ? { ...d, text: hit.text } : d;
        });
        // What was written before Door43 answered is kept with the rows it has now, and with what they are typed over.
        diagnostics.noteLocal(saveDraftCache(launch, { verses: slotTexts(next), savedAt: Date.now(), branch: head || cache?.branch || fallbackBranch, unsaved: true, typedOver: now }));
        return next;
      });
      if (!editedVerses.current.size) unsaved.current = usedCache;
      if (usedCache) {
        setDirty(true);
        if (!announcedCache.current) {
          announcedCache.current = true;
          announce(tNow("se.restored"));
        }
      } else if (!editedVerses.current.size) {
        setDirty(false);
        if (extracted.via === "plain" && source === "remote") {
          announce(tNow("se.plainEditor"));
        }
      }
    };

    const readExisting = (target: ScriptureTarget, extraBranches: Array<string | undefined> = []) =>
      tryReadExistingBookUsfm({
        session: sess,
        owner: target.owner,
        repo: target.repo,
        filepath: target.filepath,
        branches: [
          ...extraBranches,
          ...draftReadBranches(decoded, cache?.branch, decoded.username || sess.username),
        ],
      }).then((found) => {
        if (!stillThisLoad()) return found;
        if (!found) {
          const hasCache = Object.values(cache?.verses ?? {}).some((text) => text.trim());
          if (hasCache && usfmSource.current === "none" && !editedVerses.current.size) {
            setDirty(true);
            if (!announcedCache.current) {
              announcedCache.current = true;
              announce(tNow("se.restored"));
            }
          }
          return found;
        }
        applyFetchedUsfm(found.text, found.sha, found.branch, "remote");
        return found;
      });

    const speculative = resolveScriptureTarget(decoded, DEFAULT_PM_CONFIG);
    if (!("error" in speculative)) {
      setTargetLabel(`${speculative.owner}/${speculative.repo}/${speculative.filepath}`);
      setTargetRepo({ owner: speculative.owner, repo: speculative.repo });
      void readExisting(speculative).finally(() => {
        if (stillThisLoad()) setDraftLoading(false);
      });
    } else {
      setDraftLoading(false);
    }

    const bootstrapWorkspace = (target: ScriptureTarget, head: string) => {
      setBootPending(true);
      void (async () => {
        try {
          const boot = await ensureBookUsfm({
            session: sess,
            owner: target.owner,
            repo: target.repo,
            filepath: target.filepath,
            book: target.book,
            resource: target.resource,
            taskId: decoded.taskId,
            phaseSlug: decoded.phaseSlug,
            fallbackRange: refRange,
            lang: decoded.lang,
          });
          if (!stillThisLoad()) return;
          const task = await ensureTaskBranchFromBook({
            session: sess,
            owner: target.owner,
            repo: target.repo,
            book: target.book,
            resource: target.resource,
            taskId: decoded.taskId,
            phaseSlug: decoded.phaseSlug,
            filepath: target.filepath,
            taskBranch: head,
            username: decoded.username || sess.username,
            issueNumber: decoded.issueNumber,
          });
          if (!stillThisLoad()) return;
          // The branch that held the saved text is gone: what this device keeps of it is all there is of it again.
          if (task.restored) opening.lostItsBranch();
          setBranch(task.workBranch);
          applyFetchedUsfm(boot.usfm, boot.sha, task.workBranch, "boot", boot.createdFile);
        } catch (err) {
          if (stillThisLoad() && usfmSource.current === "none") {
            setError(
              explainRepoFileError(err, {
                owner: target.owner,
                repo: target.repo,
                filepath: target.filepath,
                branch: bootBranchHint(err, head),
                creating: true,
              }),
            );
          }
        } finally {
          if (stillThisLoad()) {
            setBootPending(false);
            setLoadStuck(false);
          }
        }
      })();
    };

    try {
      let pmConfig = DEFAULT_PM_CONFIG;
      if (decoded.pmOrg) {
        try {
          pmConfig = await loadPmConfig(sess, decoded.pmOrg);
        } catch {
          pmConfig = DEFAULT_PM_CONFIG;
        }
      }
      if (!stillThisLoad()) return;

      void loadNotesForRange(sess, decoded, refRange, pmConfig)
        .then((notesLoaded) => {
          if (!stillThisLoad()) return;
          if (notesLoaded) {
            setNotes(notesLoaded.notes);
            setNotesFailed(false);
          } else {
            setNotes([]);
            setNotesFailed(true);
          }
        })
        .catch(() => {
          if (!stillThisLoad()) return;
          setNotes([]);
          setNotesFailed(true);
        })
        .finally(() => {
          if (stillThisLoad()) setNotesLoading(false);
        });

      const target = resolveScriptureTarget(decoded, pmConfig);
      if ("error" in target) {
        if (lab) {
          applyFetchedUsfm(
            skeletonUsfm(decoded.book, refRange.chapter, refRange.from, refRange.to),
            undefined,
            fallbackBranch,
            "boot",
            false,
          );
          if (stillThisLoad()) {
            setDraftLoading(false);
            setBootPending(false);
            setNotesLoading(false);
          }
          return;
        }
        if (stillThisLoad()) setError(target.error);
        return;
      }
      setTargetLabel(`${target.owner}/${target.repo}/${target.filepath}`);
      setTargetRepo({ owner: target.owner, repo: target.repo });

      if (
        "error" in speculative ||
        speculative.owner !== target.owner ||
        speculative.repo !== target.repo ||
        speculative.filepath !== target.filepath
      ) {
        void readExisting(target).finally(() => {
          if (stillThisLoad()) setDraftLoading(false);
        });
      }

      let head = cache?.branch || fallbackBranch;
      if (!lab && decoded.issueNumber > 0 && decoded.pmOrg) {
        void (async () => {
          try {
            const issue = await getPmIssue(sess, decoded.pmOrg, decoded.issueNumber);
            observeIssue(decoded, issue);
            const visible = await resolveVisiblePortionPr({
              session: sess,
              pmOrg: decoded.pmOrg,
              issue,
              workBranch: fallbackBranch,
              username: decoded.username || sess.username,
              book: target.book,
              taskId: decoded.taskId,
            });
            if (!stillThisLoad()) return;
            if (visible.marker) {
              head = visible.marker.head;
              setPrUrl(visible.marker.htmlUrl);
              // What the reviewers said is shown next to the draft: the author corrects with it in view.
              // Only what is still open: a comment given as resolved, and the author's own answers, ask nothing more.
              const owner = decoded.username || sess.username;
              // Whose draft it is: the person the task is assigned to, never the viewer by default (a proposal is
              // applied only to the author's own words).
              const author = issue.assignee?.login || issue.assignees?.[0]?.login || "";
              setReviewAuthor(author);
              setReviewSource({ session: sess, marker: visible.marker, owner, ctx: decoded, body: issue.body });
              setBranch(head);
              await readExisting(target, [head]);
            } else {
              setPrUrl("");
            }
          } catch {
            /* issue may be unavailable offline */
          }
        })();
      }

      if (write.mode === "dcs") {
        bootstrapWorkspace(target, head);
      } else if (usfmSource.current === "none") {
        applyFetchedUsfm(
          skeletonUsfm(target.book, refRange.chapter, refRange.from, refRange.to),
          undefined,
          head,
          "boot",
          false,
        );
        if (lab && stillThisLoad()) {
          setError("");
        }
      }
    } catch (err) {
      if (stillThisLoad()) {
        setError(explainError(err));
        setNotesLoading(false);
        setDraftLoading(false);
        setBootPending(false);
      }
    }
  }, [ctxEncoded, announce]);

  // ULT/UST are GETs of existing Door43 files. Draft USFM often does not
  // exist yet: ensureBookUsfm/ensureTaskBranchFromBook create the group draft and the work branch
  // with sequential writes. The editor paints empty (or cached) verses at
  // once and GETs any existing 16-*.usfm in parallel; bootstrap stays in
  // the background so Guardar can still create the real branch/file.
  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const next = decodeSolverLaunchContext(ctxEncoded);
    setCtx(next);
    setRange(rangeFromLaunch(next));
  }, [ctxEncoded]);

  useEffect(() => {
    if (!draftLoading && !recreating && !bootPending) {
      setLoadStuck(false);
      return;
    }
    // On a real server the helps beside the draft take well over eight seconds; offering to redo a draft that is
    // already on screen reads as if something had gone wrong.
    const timer = window.setTimeout(() => setLoadStuck(true), 25000);
    return () => window.clearTimeout(timer);
  }, [draftLoading, recreating, bootPending]);

  const title = useMemo(() => {
    if (!ctx) return t("se.draft");
    const res = ctx.resourceName || (ctx.resource || "tpl").toUpperCase();
    return `${bookLabel(ctx.book, language)} ${ctx.ref} · ${res}`;
  }, [ctx, language]);
  const shorter = useMemo(() => shorterVerses(drafts, english.slots), [drafts, english.slots]);
  const sourceLoading = own === "ult" ? ultLoading : ustLoading;
  const pending = versesLeft(drafts);
  const firstToReview = pending.first ?? shorter.keys().next().value;
  const lineReminder = t("se.reviewLines")
    .replace("{source}", tag(own))
    .replace("{refs}", [...shorter.keys()].map((v) => `${range?.chapter}:${v}`).join(", "));
  const written = drafts.filter((d) => d.text.trim()).length;
  const progress = t("se.written").replace("{n}", String(written)).replace("{total}", String(drafts.length));
  // How far the draft is, for the card of its subtarea and for whoever coordinates.
  useStepWork(session, ctx, written, drafts.length, { on: !draftLoading && !alreadyDelivered && !stepDone && !finishing });
  /** The same passage in the study tool, without the step: reading it again completes nothing. */
  const studyHref = ctx && !isLabLaunch(ctx) ? `#/solver/familiarize?ctx=${encodeURIComponent(encodeSolverLaunchContext({ ...ctx, stepId: undefined, stepName: undefined }))}` : "";

  const lab = Boolean(ctx && isLabLaunch(ctx));
  const write = ctx ? labWriteDecision(ctx) : null;
  const draftUrl =
    session && targetRepo && branch && !lab
      ? `${session.host.replace(/\/$/, "")}/${targetRepo.owner}/${targetRepo.repo}/src/branch/${branch
          .split("/")
          .map(encodeURIComponent)
          .join("/")}`
      : "";
  const hasGitDetails = Boolean(targetLabel || branch || ctx?.taskName || ctx?.issueNumber || createdNew || lab);
  const canRecreate = Boolean(
    !conflict && saveFailure !== "conflict" && !alreadyDelivered && session?.token && ctx && (!lab || write?.mode === "dcs"),
  );
  const offers = failedSaveOffers({ failure: saveFailure, failedSinceEdit, dirty, hasSession: Boolean(session), canRecreate });
  const retrying = !alreadyDelivered && !conflict && offers.retry;
  // What the editor does besides the draft, in «Más»: the glossary and the study tool open in another tab, so the
  // draft in hand stays as it is. On a wide screen they were two more buttons in the header.
  const editorMore: MoreItem[] = [
    diagnostics.menu,
    ...(!lab && ctx && range
      ? [{ id: "glossary", label: t("gl.open"), hint: t("mm.glossaryHint"), href: `#/glosario?libro=${encodeURIComponent(ctx.book)}&c=${range.chapter}&de=${range.from}&a=${range.to}${ctx.resource === "tps" ? "&texto=tps" : ""}` }]
      : []),
    ...(studyHref ? [{ id: "study", label: t("se.study"), hint: t("mm.studyHint"), href: studyHref }] : []),
    ...(canRecreate ? [{ id: "recreate", label: t("se.recreateBtn"), hint: t("mm.recreateHint"), disabled: recreating, onSelect: () => void openRecreateDialog() }] : []),
  ];
  const loggedIn = Boolean(session);
  const resourceCode = ctx?.resourceName || (ctx?.resource || "tpl").toUpperCase();
  const labLocal = lab && write?.mode !== "dcs";
  const saveState: { tone: "busy" | "dirty" | "saved" | "idle"; text: string } =
    alreadyDelivered
      ? { tone: "idle", text: dirty ? t("se.unsaved") : "" }
      : recreating
      ? { tone: "busy", text: t("se.recreating") }
      : draftLoading
        ? { tone: "busy", text: t("se.loadingDraft") }
        : saving
          ? { tone: "busy", text: t("se.saving") }
          : // The saving stopped by itself after a failure: said, so that «Reintentar» is looked for (#98).
            offers.saidFailed
            ? { tone: "dirty", text: t("se.notSavedRemote") }
          : dirty
            ? { tone: "dirty", text: t("se.unsaved") }
            : !session
              ? { tone: "idle", text: t("se.onlyHere") }
              : savedOnce
                ? { tone: "saved", text: labLocal ? t("se.savedHere") : t("se.saved") }
                : // Nothing written yet in this visit: what is said is that it will be kept without a button.
                  { tone: "idle", text: t("se.savesItself") };
  const labNote = !lab
    ? ""
    : write?.mode === "dcs"
      ? t("se.labDcs")
      : write?.mode === "blocked"
        ? loc(write.reason)
        : t("se.labLocal");
  /** Each English text as the column reads it: the chapter's verses, and how its words are tied to the original. */
  const sources = useMemo(() => {
    return { ult: chapterReadingSource(ult, range?.chapter, "ULT"), ust: chapterReadingSource(ust, range?.chapter, "UST") };
  }, [range, ult, ust]);
  const read = readKind && sources[readKind] ? readKind : sources[own] ? own : sources.ult ? "ult" : "ust";
  /**
   * The notes as the column reads them: the introduction of the chapter is a line of its own over the passage, and a
   * note whose reference gives no verse of the passage is read with its first verse.
   */
  const studyNotes = useMemo(() => (range ? notesToStudy(notes).map((note) => (note.verse && note.verse >= range.from && note.verse <= range.to ? note : { ...note, verse: range.from })) : []), [notes, range]);
  const introNotes = useMemo(() => {
    const intros = notes.filter((note) => isIntroHelpRef(note.ref));
    const ofBook = (note: ReferenceHelpRow) => /^(front|0+)\s*:/i.test(note.ref.trim());
    return { book: intros.filter(ofBook), chapter: intros.filter((note) => !ofBook(note)) };
  }, [notes]);
  /**
   * Where a decision is saved in the glossary: the language's own, for whoever is signed in (not a trial). Offered
   * once the glossary was read: before, no entries would say «not in the glossary» of a word that is, and a new
   * entry would be made beside the one there is.
   */
  const glossaryEntries = useGlossaryEntries(session, ctx?.contentOrg, ctx?.lang);
  const glossaryPlace = session?.token && ctx?.contentOrg && ctx.lang && !lab && glossaryRead(session, ctx.contentOrg, ctx.lang) ? { session, owner: ctx.contentOrg, lang: ctx.lang, entries: glossaryEntries } : null;
  /** The text a verse has in the draft: the row it is in (a bridge is one row). */
  const draftAt = (verse: number) => drafts.find((d) => d.from <= verse && verse <= d.to)?.text ?? "";
  const reviewAt = (verse: number) => (range ? commentsOnVerses(reviewComments, range.chapter, verse, verse) : []);
  /** The comments of the review about no verse of this draft (or about a verse it does not have): at the foot of the column. */
  const looseComments = range ? reviewComments.filter((row) => !drafts.some((d) => commentsOnVerses([row], range.chapter, d.from, d.to).length)) : [];
  /** The source above the field and the one inside the hints use the same reading as the column. */
  const ownSource = sources[own];
  const supportSource = sources[own === "ult" ? "ust" : "ult"];
  function draftHints(d: VerseDraft) {
    const lines = new Map<string, ReturnType<typeof hintsFor>[number]>();
    for (let verse = d.from; verse <= d.to; verse++) {
      const text = english.verses[verse];
      for (const hint of [...decisionsAt(range?.chapter, verse, text), ...hintsFor(text)]) lines.set(hint.id, hint);
    }
    return [...lines.values()];
  }
  function sourceReading(d: VerseDraft, source: StudySource | null, other: StudySource | null, aboveDraft = false) {
    if (!range || !ctx?.book || !source) return null;
    const rows = [];
    for (let verse = d.from; verse <= d.to; verse++) {
      if (!source.verses[verse]) continue;
      rows.push(
        <ScriptureVerse
          key={`${source.short}:${range.chapter}:${verse}`}
          source={source}
          other={other}
          book={ctx.book.toUpperCase()}
          chapter={range.chapter}
          verse={verse}
          notes={studyNotes}
          keywords={aboveDraft ? words : undefined}
          current={aboveDraft ? activeVerse : undefined}
          currentLine={aboveDraft ? currentLine : undefined}
          onInspect={aboveDraft ? setWordSheet : undefined}
          showNumber={d.from !== d.to}
        />,
      );
    }
    return rows.length ? <>{rows}</> : null;
  }

  const currentLine = focusedLine && focusedLine.verse === activeVerse
    ? focusedSourceLine((ownSource?.verses ?? english.verses)[focusedLine.verse], focusedLine.verse, focusedLine.line)
    : undefined;

  function persistLocal(nextDrafts: VerseDraft[], nextBranch: string) {
    if (!ctx) return;
    const kept = saveDraftCache(keptDraftOf(ctx, session), {
      verses: slotTexts(nextDrafts),
      savedAt: Date.now(),
      branch: nextBranch,
      unsaved: unsaved.current,
      typedOver: typedOver.current,
    });
    diagnostics.noteLocal(kept);
    return kept;
  }

  function updateVerse(key: string, text: string) {
    editCount.current += 1;
    unsaved.current = true;
    editedVerses.current.add(key);
    setDrafts((prev) => {
      const next = prev.map((d) => (slotKey(d) === key ? { ...d, text } : d));
      persistLocal(next, branch);
      return next;
    });
    setDirty(true);
    // Another key tries again what failed (see `textAutosaveDue`).
    setFailedSinceEdit(false);
  }

  function replaceRows(index: number, count: number, rows: VerseDraft[]) {
    editCount.current += 1;
    unsaved.current = true;
    for (const row of rows) editedVerses.current.add(slotKey(row));
    const next = [...drafts.slice(0, index), ...rows, ...drafts.slice(index + count)];
    setDrafts(next);
    persistLocal(next, branch);
    setDirty(true);
    setFailedSinceEdit(false);
  }

  function joinWithNext(index: number) {
    const cur = drafts[index];
    const next = drafts[index + 1];
    if (!cur || !next || !canJoinRows(cur, next, range)) return;
    replaceRows(index, 2, [joinDraftRows(cur, next, draftJoins.current)]);
  }

  function splitRow(index: number) {
    const cur = drafts[index];
    if (!cur || cur.to <= cur.from || !rowInRange(cur, range)) return;
    replaceRows(index, 1, splitDraftRow(cur, draftJoins.current));
    announce(t("se.splitAnnounce").replace("{a}", String(cur.from)).replace("{b}", String(cur.to)));
  }

  /**
   * `quiet`: a save the app does by itself while the person writes says nothing; the state beside the title does.
   * A save that fails with nothing typed since it began stops the saving by itself until another key, the
   * connection or «Guardar» (`failedWithNothingTyped`).
   */
  async function save(quiet = false, trigger: SaveTrigger = quiet ? "finish" : "manual"): Promise<boolean> {
    if (savingNow.current || draftLoading || bootPending || comparison) return false;
    savingNow.current = true;
    const editsAtStart = editCount.current;
    // A finish confirmation can already be open while the autosave is still loading the project.
    setSaving(true);
    try {
      const ok = await saveNow(quiet, editsAtStart, trigger);
      setFailedSinceEdit(failedWithNothingTyped({ ok, hasSession: Boolean(session), editsAtStart, editsNow: editCount.current }));
      return ok;
    } finally {
      savingNow.current = false;
      setSaving(false);
    }
  }

  /** What was written while the save was on its way (`editsAtStart`) is neither called saved nor kept over. */
  async function saveNow(quiet: boolean, editsAtStart: number, trigger: SaveTrigger): Promise<boolean> {
    const started = Date.now();
    if (!ctx || !range) {
      // Nothing was sent, nor kept here: neither «quedó en este teléfono» nor «Reintentar».
      setSaveFailure("refused");
      return false;
    }
    const localCopy = Boolean(persistLocal(drafts, branch));
    if (!session) {
      if (!quiet) announce(t("se.savedLocalAnnounce"));
      return false;
    }
    if (isLabLaunch(ctx)) {
      const decision = labWriteDecision(ctx);
      if (decision.mode === "local") {
        setDirty(false);
        setSavedOnce(true);
        if (!quiet) announce(t("se.savedLocalAnnounce"));
        return true;
      }
      if (decision.mode === "blocked") {
        setSaveFailure("refused");
        setError(decision.reason);
        return false;
      }
    }
    const pmConfig = ctx.pmOrg
      ? await loadPmConfig(session, ctx.pmOrg).catch(() => DEFAULT_PM_CONFIG)
      : DEFAULT_PM_CONFIG;
    const target = resolveScriptureTarget(ctx, pmConfig);
    if ("error" in target) {
      setSaveFailure("refused");
      setError(target.error);
      return false;
    }
    let changedOnServer = false;
    const head = branch || portionPrBranchFromCtx(ctx);
    setSaveFailure("");
    setConflict(undefined);
    setError("");
    try {
      // Saving text must not erase the word alignment of the words that did not change.
      // A line the verse did not have yet begins with the mark the text it is translated from has there.
      const kept = usfmFromBoxes(
        usfm || skeletonUsfm(target.book, range.chapter, range.from, range.to, bookNamesIn(ctx.lang)?.(target.book)),
        range.chapter,
        drafts,
        sourceLeads,
      );
      const nextUsfm = kept.usfm;
      if (kept.clearedVerses.length && !quiet) {
        announce(t("se.alignmentLost").replace("{list}", kept.clearedVerses.join(", ")));
      }
      const message = `TAS: ${target.book} ${ctx.ref} (${ctx.resource || "tpl"}) · #${ctx.issueNumber || "—"}`;
      // A sha Door43 refuses over the text loaded here is read again and saved over, once (`saveOwnText`).
      if (!(await checkOpen())) return false;
      const saved = await saveOwnText({
        session,
        owner: target.owner,
        repo: target.repo,
        filepath: target.filepath,
        content: nextUsfm,
        message,
        branch: head,
        sha,
        book: target.book,
        resource: target.resource,
        taskId: ctx.taskId,
        phaseSlug: ctx.phaseSlug,
        username: ctx.username || session.username,
        issueNumber: ctx.issueNumber,
        loaded: usfm,
        onConflict: file => {
          changedOnServer = true;
          setConflict(file);
        },
      });
      recordOwnSave(
        { host: session.host, username: session.username, pmOrg: ctx.pmOrg },
        ctx.issueNumber,
        message,
        saved.commitSha,
      );
      setUsfm(nextUsfm);
      setSha(saved.sha ?? sha);
      setBranch(saved.branch || head);
      setCreatedNew(false);
      // What the passage reads in the file that was written: what is typed from now on is typed over that.
      typedOver.current = slotTexts(draftSlots(nextUsfm, range));
      if (!alive.current) {
        // The screen is gone (left while this save was on its way): what it keeps here is not touched, since the
        // task may already be open again and keeping its own.
      } else if (editCount.current === editsAtStart) {
        unsaved.current = false;
        setDirty(false);
        persistLocal(drafts, saved.branch || head);
      } else {
        // What was written while this save was on its way is still to be saved, and is what this device keeps.
        // Kept again from the text this save began with, it was gone from here though still on screen.
        rebaseDraftCache(keptDraftOf(ctx, session), { branch: saved.branch || head, typedOver: typedOver.current });
      }
      setSavedOnce(true);
      setSaveFailure("");
      if (!quiet) announce(t("se.savedIn"));
      return true;
    } catch (err) {
      recordSaveFailure(diagnostics.editor, trigger, localCopy, started, err, changedOnServer);
      const refused = writeRefusedStatus(err);
      setSaveFailure(refused === 409 || refused === 422 ? "conflict" : isNetworkError(err) ? "network" : "other");
      setError(
        explainRepoFileError(err, {
          owner: target.owner,
          repo: target.repo,
          filepath: target.filepath,
          branch: err instanceof BootstrapError && err.ref ? err.ref : head,
          creating: !sha,
        }),
      );
      return false;
    }
  }

  // The draft saves itself a moment after the person stops writing; every key starts the wait again (`drafts`
  // changes). Nothing is lost by closing the screen.
  const due = textAutosaveDue({
    hasSession: Boolean(session && ctx),
    dirty,
    saving,
    recreating,
    openingPr,
    finishing,
    hasDrafts: drafts.length > 0,
    blocked: alreadyDelivered || draftLoading || bootPending || !!comparison || Boolean(ctx && isLabLaunch(ctx) && labWriteDecision(ctx).mode === "blocked"),
    failedSinceEdit,
  });
  useEffect(() => {
    if (!due) return;
    const timer = window.setTimeout(() => void save(true, "auto"), AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due, drafts]);

  // Leaving before that moment saves at once (#204). Not the wait after a failure: leaving is worth one more try.
  // Not while a save is on its way (a second one at once would be refused: «Cerrar» waits for it), nor while
  // handing in, which saves.
  const leaveDue = textAutosaveDue({
    hasSession: Boolean(session && ctx),
    dirty: true,
    saving,
    recreating,
    openingPr,
    finishing,
    hasDrafts: drafts.length > 0,
    blocked: alreadyDelivered || draftLoading || bootPending || !!comparison || Boolean(ctx && isLabLaunch(ctx) && labWriteDecision(ctx).mode === "blocked"),
    failedSinceEdit: false,
  });
  const leave = useSaveOnLeave({ pending: () => leaveDue && unsaved.current === true, save: () => save(true, "leave"), busy: () => saving });
  /** «Cerrar» could not save: whether to leave what was typed on this device and go. */
  const [leaveFailed, setLeaveFailed] = useState(false);
  async function goBack() {
    if (unsaved.current && (draftLoading || bootPending || conflict)) {
      setLeaveFailed(true);
      return;
    }
    if (await leave()) onClose();
    else setLeaveFailed(true);
  }

  // The connection came back: what failed to save is tried again, once.
  useEffect(() => {
    const back = () => setFailedSinceEdit(false);
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, []);

  // Whether the step this editor was opened for is already completed: «Terminé» is then not offered again.
  useEffect(() => {
    if (!session || !ctx?.stepId || !ctx.issueNumber || lab) return;
    let alive = true;
    stepIsDone({ session, pmOrg: ctx.pmOrg, issueNumber: ctx.issueNumber, stepId: ctx.stepId })
      .then((done) => alive && setStepDone(done))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.token, ctx?.issueNumber, ctx?.stepId]);

  /**
   * «Terminé el borrador»: what is written is saved, the review is opened in Door43 and the step is completed, in
   * one action. Before, these were three (save, «Listo para revisión», and «Terminé» back in the list).
   */
  async function finish() {
    if (!session || !ctx?.stepId || !ctx.issueNumber) return;
    setFinishing(true);
    setError("");
    try {
      const revision = editCount.current;
      if (dirty && !(await save(true))) return;
      if (revision !== editCount.current) return;
      const opened = await openReview();
      if (!opened || revision !== editCount.current) return;
      if (!(await checkOpen()) || revision !== editCount.current) return;
      await completeStepFromTool({ session, pmOrg: ctx.pmOrg, issueNumber: ctx.issueNumber, stepId: ctx.stepId });
      announce(t("se.finished"));
      // Back to the list only when no other step of this subtarea opens: there, the next passage is offered.
      await goOnAfterStep(session, ctx, () => {
        markThen(ctx.issueNumber, "finished");
        onClose();
      });
    } catch (err) {
      setError(explainError(err));
    } finally {
      setFinishing(false);
    }
  }

  /** «Listo para revisión»: what is not saved yet is saved first. */
  async function openPr(): Promise<boolean> {
    if (dirty && !(await save(true))) return false;
    return openReview();
  }

  /**
   * Opens the review of what is saved in Door43. It does not save: whoever calls it has. Saving here too made
   * «Terminé el borrador» save twice, the second time with what this screen knew of the file before the first.
   */
  async function openReview(): Promise<boolean> {
    if (!session || !ctx) return false;
    setOpeningPr(true);
    setError("");
    try {
      const issue = await getPmIssue(session, ctx.pmOrg, ctx.issueNumber);
      if (!observeIssue(ctx, issue)) return false;
      const board = await loadAssignmentsFromDcs(
        session,
        ctx.pmOrg,
        ctx.lang,
        ctx.projectId,
        ctx.contentOrg,
      );
      if (!board) {
        throw new Error(t("se.noPlan"));
      }
      const result = await ensurePortionPr({
        session,
        pmOrg: ctx.pmOrg,
        lang: ctx.lang,
        contentOrg: ctx.contentOrg,
        board,
        issue,
      });
      setPrUrl(result.marker.htmlUrl);
      setBranch(result.marker.head);
      announce(
        result.created
          ? t("se.reviewOpened")
          : t("se.reviewWasOpen"),
      );
      return true;
    } catch (err) {
      setError(explainError(err));
      return false;
    } finally {
      setOpeningPr(false);
    }
  }

  async function buildRecreateParams() {
    if (!session || !ctx) return null;
    const pmConfig = await loadPmConfig(session, ctx.pmOrg);
    const target = resolveScriptureTarget(ctx, pmConfig);
    if ("error" in target) {
      setError(target.error);
      return null;
    }
    const workBranch = portionPrBranchFromCtx(ctx);
    return {
      session,
      owner: target.owner,
      repo: target.repo,
      filepath: target.filepath,
      book: target.book,
      resource: target.resource,
      taskId: ctx.taskId,
      phaseSlug: ctx.phaseSlug,
      fallbackRange: range || undefined,
      lang: ctx.lang,
      workBranch,
      username: ctx.username || session.username,
      issueNumber: ctx.issueNumber,
      extraWorkBranches: branch && branch !== workBranch ? [branch] : [],
      createdFileThisSession: createdNew,
      closeOwnedPr: () =>
        closeOwnedPortionPrIfSafe({
          session,
          pmOrg: ctx.pmOrg,
          issueNumber: ctx.issueNumber,
          owner: target.owner,
          repo: target.repo,
          workBranch,
          bookBranch: bookBranchName(target.book, ctx.taskId),
          username: ctx.username || session.username,
          book: target.book,
          taskId: ctx.taskId,
        }),
    };
  }

  async function openRecreateDialog() {
    if (!session || !ctx) return;
    const inspectGen = ++recreateInspectGen.current;
    setRecreateOpen(true);
    setRecreatePlan(null);
    setRecreatePlanError("");
    let params: Awaited<ReturnType<typeof buildRecreateParams>> = null;
    try {
      params = await buildRecreateParams();
      if (!params) {
        if (inspectGen === recreateInspectGen.current) {
          setRecreatePlanError(t("se.noTarget"));
        }
        return;
      }
      const plan = await withTimeout(
        inspectRecreateBookWorkspace(params),
        12000,
        t("se.timeout"),
      );
      if (inspectGen === recreateInspectGen.current) setRecreatePlan(plan);
    } catch (err) {
      if (inspectGen !== recreateInspectGen.current) return;
      setRecreatePlanError(
        explainRepoFileError(err, {
          owner: params?.owner || ctx.contentOrg,
          repo: params?.repo || "",
          filepath: params?.filepath || "—",
          branch: err instanceof BootstrapError && err.ref
            ? err.ref
            : params?.workBranch || portionPrBranchFromCtx(ctx),
        }),
      );
    }
  }

  async function confirmRecreate() {
    if (!session || !ctx) return;
    try {
      if (!(await checkOpen())) return;
    } catch (err) {
      setRecreatePlanError(explainError(err));
      return;
    }
    loadGen.current += 1;
    setRecreating(true);
    setDraftLoading(true);
    setBootPending(false);
    usfmSource.current = "none";
    editedVerses.current = new Set();
    setDrafts([]);
    setLoadStuck(false);
    setError("");
    setDirty(false);
    let params: Awaited<ReturnType<typeof buildRecreateParams>> = null;
    try {
      params = await buildRecreateParams();
      if (!params) {
        setDraftLoading(false);
        return;
      }
      const result = await recreateBookWorkspace(params);
      // The branch the draft was saved on is gone: what this device keeps of it is all there is of it again. It
      // comes back when the new draft has nothing written in the passage, and is shown apart when it has.
      draftCacheLostItsBranch(keptDraftOf(ctx, session));
      setBranch(result.workBranch);
      setCreatedNew(result.createdFile);
      setPrUrl("");
      setRecreateOpen(false);
      setRecreatePlan(null);
      announce(
        result.reusedTrunk
          ? t("se.recreatedKeep")
          : t("se.recreatedFile"),
      );
      await load();
    } catch (err) {
      setDraftLoading(false);
      setError(
        explainRepoFileError(err, {
          owner: params?.owner || ctx.contentOrg,
          repo: params?.repo || "",
          filepath: params?.filepath || "—",
          branch: err instanceof BootstrapError && err.ref
            ? err.ref
            : params?.workBranch || portionPrBranchFromCtx(ctx),
          creating: true,
        }),
      );
    } finally {
      setRecreating(false);
    }
  }

  return (
    <div className="scripture-editor scripture-editor--split" data-panel={mobilePanel}>
      <EditorGuide ready={drafts.length > 0} />
      <header className="scripture-editor__head">
        <div className="scripture-editor__head-main min-w-0">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="scripture-editor__icon-btn scripture-editor__back"
            aria-label={t("se.close")}
            onClick={() => void goBack()}
          >
            <ChevronLeft className="scripture-editor__back-icon" aria-hidden />
            <span className="scripture-editor__action-label">{t("se.close")}</span>
          </Button>
          <span className="scripture-editor__head-rule" aria-hidden />
          {/* The same name as the other tools: the passage, and under it the step and the task. */}
          <div className="th-name">
            <h1>{toolHeading(ctx, language, title).title}</h1>
            {toolHeading(ctx, language, title).where ? <p>{toolHeading(ctx, language, title).where}</p> : null}
          </div>
          {lab ? (
            <Badge variant="outline" className="scripture-editor__status">
              {t("se.lab")}
            </Badge>
          ) : null}
        </div>
        <div className="scripture-editor__actions">
          <MoreMenu
            items={editorMore}
            details={
              hasGitDetails ? (
              <>
                <p className="mm-details__title">{t("se.details")}</p>
                {ctx?.taskName || ctx?.issueNumber ? (
                  <p className="scripture-editor__details-row">
                    <span className="scripture-editor__details-key">{t("se.task")}</span>
                    <span>
                      {ctx?.taskName ? localizeName(ctx.taskName, language) : t("se.translateDefault")}
                      {ctx?.issueNumber ? ` · #${ctx.issueNumber}` : ""}
                    </span>
                  </p>
                ) : null}
                {createdNew ? (
                  <p className="scripture-editor__details-row">
                    <span className="scripture-editor__details-key">{t("se.status")}</span>
                    <span>{t("se.fileCreated")}</span>
                  </p>
                ) : null}
                {targetLabel ? (
                  <p className="scripture-editor__details-row">
                    <span className="scripture-editor__details-key">{t("se.file")}</span>
                    <span className="scripture-editor__details-mono">{targetLabel}</span>
                  </p>
                ) : null}
                {lab ? (
                  <p className="scripture-editor__details-row">
                    <span className="scripture-editor__details-key">{t("se.savedKey")}</span>
                    <span>
                      {write?.mode === "dcs"
                        ? t("se.labCanSave")
                        : loc(write?.reason || "") || t("se.labLocalDraft")}
                    </span>
                  </p>
                ) : null}
                {ctx?.book ? (
                  <p className="scripture-editor__details-row">
                    <span className="scripture-editor__details-key">{t("se.phase")}</span>
                    <span>{bookBranchLabel(ctx.book, ctx.phaseName)}</span>
                  </p>
                ) : null}
                {draftUrl ? (
                  <p className="scripture-editor__details-row">
                    <span className="scripture-editor__details-key">{t("se.yourDraft")}</span>
                    <a href={draftUrl} target="_blank" rel="noopener noreferrer">
                      {t("se.openDoor43")}
                    </a>
                  </p>
                ) : null}
              </>
              ) : undefined
            }
          />
          {saveState.text && <p className="scripture-editor__save-state se-head-state" data-tone={saveState.tone} role="status" data-guide="saved">
            <span className="scripture-editor__save-dot" aria-hidden />
            {saveState.text}
          </p>}
          {!alreadyDelivered && (dirty || !session) ? (
            <Button type="button" size="sm" variant="ghost" className="scripture-editor__icon-btn" aria-label={saving ? t("se.savingAria") : t("se.save")} disabled={draftLoading || bootPending || recreating || saving || !drafts.length} onClick={() => void save()}>
              <Save className="scripture-editor__action-icon" aria-hidden />
              <span className="scripture-editor__action-label">{saving ? t("se.saving") : t("se.save")}</span>
            </Button>
          ) : null}
          {lab || alreadyDelivered ? null : ctx?.stepId && !stepDone ? (
            <Button
              type="button"
              size="sm"
              // Outlined while verses are still empty: then the only thing to do is write (C5).
              variant={pending.count ? "outline" : "default"}
              className="scripture-editor__save"
              data-guide="finish"
              style={returnLabel ? { whiteSpace: "normal", overflowWrap: "anywhere", height: "auto", minHeight: 44, lineHeight: 1.15 } : undefined}
              disabled={recreating || finishing || openingPr || saving || sourceLoading || !session || !ctx.issueNumber || !written}
              // With verses still to write it asks first: it was taken for a way to save, and handed in one verse of three.
              onClick={() => (firstToReview !== undefined ? setAskingFinish(true) : void finish())}
            >
              <Check className="scripture-editor__action-icon" aria-hidden />
              <span className="se-finish-label">{finishing ? t("se.finishing") : sourceLoading ? t("hs.loading") : returnLabel ?? t("se.finish")}</span>
              <span className="se-finish-short">{finishing || sourceLoading ? "…" : returnLabel ?? t("se.finishShort")}</span>
            </Button>
          ) : prUrl ? (
            <Button type="button" size="sm" variant="outline" className="scripture-editor__icon-btn" aria-label={t("se.openDoor43")} onClick={() => window.open(prUrl, "_blank", "noopener,noreferrer")}>
              <ExternalLink className="scripture-editor__action-icon" aria-hidden />
              <span className="scripture-editor__action-label">{t("se.openDoor43")}</span>
            </Button>
          ) : (
            <Button type="button" size="sm" variant="outline" className="scripture-editor__icon-btn" aria-label={openingPr ? t("se.openingReview") : t("se.readyForReview")} disabled={recreating || openingPr || !session || !ctx?.issueNumber} onClick={() => void openPr()}>
              <Check className="scripture-editor__action-icon" aria-hidden />
              <span className="scripture-editor__action-label">{openingPr ? t("se.opening") : t("se.readyForReview")}</span>
            </Button>
          )}
        </div>
      </header>

      {alreadyDelivered && <Alert className="scripture-editor__alert"><AlertDescription>{t("se.alreadyDelivered")}</AlertDescription></Alert>}
      {error ? (
        <Alert variant="destructive" className="scripture-editor__alert">
          <AlertDescription>
            <p>{conflict ? t("se.otherVersion") : loc(error)}</p>
            <div className="flex flex-wrap gap-2">
            {dirty && range && <Button size="sm" variant="outline" onClick={() => {
              const text = drafts.map(row => range.chapter + ":" + slotLabel(row) + " " + row.text).join("\n\n");
              const link = document.createElement("a");
              link.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
              link.download = [ctx?.book, resourceCode, range.chapter, range.from, range.to].join("-") + ".txt";
              link.click();
              window.setTimeout(() => URL.revokeObjectURL(link.href), 10000);
            }}>{t("se.downloadDraft")}</Button>}
            {conflict && !alreadyDelivered && <Button size="sm" variant="outline" disabled={saving || recreating}
              onClick={() => compare({ local: slotTexts(drafts), file: conflict })}>{t("se.compareDraft")}</Button>}
            </div>
            {/* After a failed save the saving stopped by itself: trying again is offered where it says why (#98). Without
                a connection, making the draft again would not help: what was written waits on this device (#97). */}
            {retrying || offers.recreate ? (
              <div className="scripture-editor__alert-actions">
                {retrying ? (
                  <Button type="button" size="sm" variant="outline" disabled={recreating || saving} onClick={() => void save()}>
                    {saving ? t("se.saving") : t("se.retry")}
                  </Button>
                ) : null}
                {offers.recreate ? (
                  <RecreateActionButton
                    disabled={recreating}
                    onClick={() => void openRecreateDialog()}
                  />
                ) : null}
              </div>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : canRecreate && loadStuck ? (
        <Alert className="scripture-editor__alert scripture-editor__alert--quiet">
          <AlertDescription>
            <p>{t("se.stuck")}</p>
            <div className="scripture-editor__alert-actions">
              <RecreateActionButton
                disabled={recreating}
                onClick={() => void openRecreateDialog()}
              />
            </div>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="se-focus-tools">
        <ContextToggle expanded={contextExpanded} onToggle={toggleContext} />
        {drafts.length > 0 && (
          <button type="button" aria-haspopup="dialog" onClick={() => setSummaryOpen(true)}>
            <span className="se-focus-progress" aria-hidden style={{ background: `conic-gradient(var(--primary) ${100 * written / drafts.length}%, var(--border) 0)` }} />
            {t("focus.summary")}
            <span className="sr-only">{progress}</span>
          </button>
        )}
      </div>
      <div className="scripture-editor__workspace" data-focus={!contextExpanded || undefined}>
        <aside className="scripture-editor__refs" aria-label={t("se.refsAria")} data-guide="resources">
          <button type="button" className="se-mobile-link" onClick={() => setMobilePanel("editor")}><ChevronLeft size={18} aria-hidden />{t("se.panelEditor")}</button>
          {/* The person's notes: a layer of their own, with the way back to the text. Kept mounted, so that its count is
              on its button before it is opened. */}
          {session && ctx?.projectId && ctx.pmOrg && range ? (
            <div className="se-notes" hidden={!notesOpen}>
              <button type="button" className="pe-link se-notes__back" onClick={() => setNotesOpen(false)}>
                {t("se.backToText")}
              </button>
              <StudyNotesPanel session={session} {...studyNotesProps(ctx, language)} onCount={setStudyNoteCount} />
            </div>
          ) : null}
          <div className="se-reading" hidden={notesOpen} data-reading-scroll>
            {range && ctx?.book && (sources.ult || sources.ust) ? (
              <EditorReading
                sources={sources}
                read={read}
                own={own}
                onRead={setReadKind}
                book={ctx.book.toUpperCase()}
                range={range}
                current={activeVerse}
                currentLine={currentLine}
                notes={studyNotes}
                keywords={words}
                questions={questions}
                intro={introNotes}
                commentsAt={reviewAt}
                loose={looseComments}
                draftAt={draftAt}
                glossary={glossaryPlace}
                onDraft={(verse) => {
                  const row = drafts.find((d) => d.from <= verse && verse <= d.to);
                  if (!row) return;
                  setMobilePanel("editor");
                  editRow(row, null, true);
                }}
                tools={
                  session && ctx.projectId && ctx.pmOrg ? (
                    <button type="button" className="se-notes__open" onClick={() => setNotesOpen(true)}>
                      {t("sn.tab")}
                      {studyNoteCount ? <span className="sp-vx__n">{studyNoteCount}</span> : null}
                    </button>
                  ) : null
                }
                view={`${notesOpen}-${mobilePanel}-${contextExpanded}`}
              />
            ) : ultLoading || ustLoading ? (
              <VerseSkeletonList verses={verseSlots(range)} />
            ) : (
              <>
                <p className="se-reading__hint">{loggedIn ? t("se.loadFailed").replace("{what}", `${ult.meta?.short || "ULT"} / ${ust.meta?.short || "UST"}`) : t("se.loginForRefs")}</p>
                {/* What the review said is read without the texts too: whoever comes to correct is sent here. */}
                {reviewComments.length ? <LooseComments rows={reviewComments} /> : null}
              </>
            )}
            {/* What could not be read is said under the text: the text is still read and touched without it. */}
            {range && (sources.ult || sources.ust) ? (
              !loggedIn ? (
                <p className="se-reading__hint">{t("se.loginNotes")}</p>
              ) : notesLoading || wordsLoading || questionsLoading ? (
                <HelpSkeletonList />
              ) : notesFailed && wordsFailed ? (
                <p className="se-reading__hint">{t("se.notesError")}</p>
              ) : questionsFailed ? (
                <p className="se-reading__hint">{t("se.questionsError")}</p>
              ) : null
            ) : null}
          </div>
        </aside>

        <section
          className="scripture-editor__draft"
          aria-label={t("se.draftAria")}
          aria-busy={draftLoading || recreating || undefined}
        >
          {/* What the step asks, at the head of the draft: it goes up with it when the verses are scrolled. Above the
              draft, always in sight, it took a row of a phone's screen from the verse being written. */}
          {lab ? null : (
            <div className="step-ask-bar">
              <StepAsk session={session} ctx={ctx} />
            </div>
          )}
          <div className="scripture-editor__draft-head">
            <p className="scripture-editor__eyebrow">{t("se.yourDraftRes").replace("{res}", resourceCode)}</p>
            {drafts.length ? <p className="se-written">{progress}</p> : null}
            {/* On a phone the header has room for «Terminé» alone: whether the draft is saved is said here, over the
                verses. Without it, a translator looking for a way to save took «Terminé» for one. */}
            {saveState.text && <p className="scripture-editor__save-state se-draft-state" data-tone={saveState.tone} role="status" data-guide="saved">
              <span className="scripture-editor__save-dot" aria-hidden />
              {saveState.text}
            </p>}
            {/* «Guía», over the verses: on a phone the header has room for «Terminé» alone. */}
            {resourcesButton}
            <GuideButton className="se-guide" />
          </div>
          {reviewComments.length && !stepDone ? (
            // On a phone the comments are behind «Recursos»: said here, where the author is writing.
            <button
              type="button"
              className="se-review-note"
              onClick={() => {
                // To the first verse a comment is about; only comments about no verse are in the tab.
                const first = firstCommented();
                if (first) {
                  setMobilePanel("editor");
                  showRow(first);
                  return;
                }
                setNotesOpen(false);
                setContextExpanded(true);
                setMobilePanel("recursos");
                // The column is scrolled, not the page: on a computer that would move the draft too.
                requestAnimationFrame(() => {
                  const foot = document.getElementById("se-review-loose");
                  const column = foot?.closest<HTMLElement>("[data-reading-scroll]");
                  if (foot && column) column.scrollTo({ top: foot.getBoundingClientRect().top - column.getBoundingClientRect().top + column.scrollTop - 8 });
                });
              }}
            >
              {t(reviewComments.length === 1 ? "se.reviewNoteOne" : "se.reviewNoteMany").replace("{n}", String(reviewComments.length))}
            </button>
          ) : null}
          {comparison && range && <DraftRecovery chapter={range.chapter} local={comparison.local}
            remote={slotTexts(extractDraftVerses(comparison.file.text, range).slots)} cancel={() => compare(undefined)}
            apply={texts => {
              if (alreadyDelivered || saving || recreating) return;
              const file = comparison.file;
              const remote = extractDraftVerses(file.text, range).slots;
              const next = remote.map(d => ({ ...d, text: texts[slotKey(d)]! }));
              // Rebase on exactly the file shown. A further edit on Door43 must be rejected again.
              typedOver.current = slotTexts(remote);
              setUsfm(file.text);
              setSha(file.sha);
              setBranch(file.branch);
              editCount.current++;
              unsaved.current = next.some((row, i) => row.text !== remote[i]!.text);
              setDirty(unsaved.current);
              setSavedOnce(!unsaved.current);
              setDrafts(next);
              persistLocal(next, file.branch);
              setFailedSinceEdit(false);
              setSaveFailure("");
              setConflict(undefined);
              setError("");
              compare(undefined);
            }} />}
          {!dirty && !draftLoading && !bootPending && !alreadyDelivered && sha && usfm && branch && setAside.filter(d => d.why === "changed").map(({ key, entry }) =>
            <Button key={key} variant="outline" disabled={saving || recreating} onClick={() => compare({
              local: entry.verses, file: { text: usfm, sha, branch },
            })}>{t("se.recoverDraft")} · {new Date(entry.savedAt).toLocaleString(language)}</Button>)}
          <KeptDraftNote
            drafts={setAside.map(({ key, entry, why }) => ({
              key,
              name: entry.place?.book ? `${bookLabel(entry.place.book, language)} ${passageLabel(entry.place.passage)}` : "",
              savedAt: entry.savedAt,
              why,
              rows: keptRows(entry, slotTexts(drafts)),
            }))}
            onDiscard={(key) => {
              discardKeptDraft(key);
              setSetAside((prev) => prev.filter((draft) => draft.key !== key));
            }}
            announce={announce}
          />
          {labNote ? (
            <p className="scripture-editor__lab-note">
              <Info className="scripture-editor__lab-icon" aria-hidden />
              <span>{labNote}</span>
            </p>
          ) : null}
          {!drafts.length ? (
            <VerseSkeletonList verses={verseSlots(range)} />
          ) : (
            <div className="scripture-editor__verses">
              {drafts.map((d, index) => {
                const key = slotKey(d);
                const label = slotLabel(d);
                const hasText = (pane: ScripturePane) => {
                  for (let verse = d.from; verse <= d.to; verse++) if (pane.verses[verse]) return true;
                  return false;
                };
                const hasOwn = hasText(english);
                const hasSupport = hasText(supportPane);
                const available = contextExpanded && activeVerse === d.from ? [sources.ult, sources.ust].filter((row): row is NonNullable<typeof row> =>
                  !!row && Object.keys(row.verses).some(v => +v >= d.from && +v <= d.to && row.verses[+v])) : [];
                const selected = available.find(row => row === sources[read]) ?? available[0];
                const next = drafts[index + 1];
                const prev = index > 0 ? drafts[index - 1] : undefined;
                const inside = rowInRange(d, range);
                const verseComments = activeVerse === d.from ? shownOf(d) : [];
                const difference = shorter.get(d.from);
                const joinable = Boolean(next && canJoinRows(d, next, range));
                const row = (
                  <div
                    key={key}
                    className="scripture-editor__verse"
                    data-active={activeVerse === d.from || undefined}
                    data-guide={index === 0 ? "verse" : undefined}
                    data-row={key}
                  >
                    <div className="scripture-editor__verse-num">
                      <label
                        htmlFor={`v-${key}`}
                        title={range ? `${range.chapter}:${label}` : label}
                        onClick={() => {
                          // The number of a verse that is shown as it reads has no box to give the focus to.
                          if (editing !== key && !recreating && d.text.trim()) editRow(d, null);
                        }}
                      >
                        {label}
                      </label>
                      {commentsOf(d).length ? (
                        <span className="se-comment-mark" title={t(commentsOf(d).length === 1 ? "se.verseCommentsOne" : "se.verseCommentsMany").replace("{n}", String(commentsOf(d).length))}>
                          <MessageSquare size={12} aria-hidden />
                          <span className="sr-only">{t(commentsOf(d).length === 1 ? "se.verseCommentsOne" : "se.verseCommentsMany").replace("{n}", String(commentsOf(d).length))}</span>
                          <span aria-hidden>{commentsOf(d).length}</span>
                        </span>
                      ) : null}
                    </div>
                    <div className="scripture-editor__verse-body">
                      {/* What the review said of this verse, over it while it is the one being corrected. */}
                      {verseComments.length ? (
                        <NoteReviewThread verse={rowRef(d)} count={verseComments.length}>
                          <ul className="rv-comments se-row-comments">
                            {verseComments.map((row) => (
                              <li key={row.id} className="rv-comment review-card" data-comment={row.id} data-proposal={row.proposal ? "true" : undefined}>
                                <CommentHeader author={row.by ? commenter(row.by) : ""} at={row.at} edited={row.edited}>
                                  {row.resolved ? <span className="rv-comment__done"><Check size={14} aria-hidden /> {t("rv.resolved")}</span>
                                    : reviewComments.includes(row) && <span className="rv-comment__state">{t("rv.stateOpen")}</span>}
                                </CommentHeader>
                                {row.proposal ? (
                                  <ProposalUse
                                    proposal={row.proposal}
                                    now={row.ref === rowRef(d) ? boxTextAt(row.ref) : undefined}
                                    inside={row.ref !== rowRef(d)}
                                    own={ownDraft && !row.resolved}
                                    onUse={() => takeWords(d, row.proposal!)}
                                  />
                                ) : (
                                  <CitedComment text={row.text} />
                                )}
                              </li>
                            ))}
                          </ul>
                        </NoteReviewThread>
                      ) : null}
                      {activeVerse === d.from && selected && range && ctx?.book ? (
                        <div className="se-peek work-reader">
                          <ReviewSourceBar label={rowRef(d)} selected={selected} sources={available}
                            onSelect={row => setReadKind(row === sources.ust ? "ust" : "ult")} />
                          <div className="rv-whole">
                            <div className="rv-source">
                              <div className="se-source-title"><h2>{t("rv.focusSource").replace("{name}", selected.short)}</h2>{resourcesButton}</div>
                              <EditorReading inline sources={sources} read={selected === sources.ust ? "ust" : "ult"} own={own}
                                book={ctx.book.toUpperCase()} range={{ chapter: range.chapter, from: d.from, to: d.to }}
                                currentLine={currentLine} notes={studyNotes} keywords={words} questions={questions}
                                draftAt={draftAt} glossary={glossaryPlace} onDraft={() => editRow(d, null, true)} />
                            </div>
                          </div>
                          <div className="rv-focus-draft"><h2>{t("se.yourDraftRes").replace("{res}", resourceCode)}</h2></div>
                        </div>
                      ) : activeVerse === d.from && (hasOwn || hasSupport) ? (
                        // On a phone the source texts are on another panel: the verse being written brings its own.
                        // Only the text that is translated; the other one is a touch away, for whoever wants it.
                        <div className="se-peek work-source">
                          {hasOwn && range ? (
                            // Its words that a note or a key term is about are underlined: touching one opens them.
                            <div className="se-peek__own" data-guide="words">
                              <div className="se-peek__head">
                                <b>
                                  {!verseComments.length && <span className="se-peek__num">{label}</span>}
                                  {t("sa.sourceNamed").replace("{name}", tag(own))}
                                </b>
                                {contextExpanded && hasSupport ? (
                                  <button type="button" className="se-peek__more" aria-pressed={support} onClick={() => setSupport(!support)}>
                                    {t(support ? "se.supportHide" : "se.supportShow").replace("{name}", supportTag)}
                                  </button>
                                ) : null}
                              </div>
                              {sourceReading(d, ownSource, supportSource, true) ?? (
                                <UsfmReferencePane
                                  usfm={english.usfm}
                                  range={{ chapter: range.chapter, from: d.from, to: d.to }}
                                  label={t(own === "ult" ? "se.ultEnglish" : "se.ustEnglish")}
                                  fallbackVerses={ownSource?.verses ?? english.verses}
                                  currentLine={currentLine}
                                />
                              )}
                            </div>
                          ) : null}
                          {hasSupport && (contextExpanded ? support : !hasOwn) ? (
                            // In its lines too: shown as one run of text beside a source that is in lines, it read
                            // as if this one had none.
                            <div className="se-peek__support">
                              <b>{supportTag}</b>
                              {sourceReading(d, supportSource, ownSource) ?? (supportPane.usfm && range ? (
                                <UsfmReferencePane
                                  usfm={supportPane.usfm}
                                  range={{ chapter: range.chapter, from: d.from, to: d.to }}
                                  label={t(own === "ult" ? "se.ustEnglish" : "se.ultEnglish")}
                                  fallbackVerses={supportSource?.verses ?? supportPane.verses}
                                />
                              ) : (
                                <p>{supportPane.verses[d.from]}</p>
                              ))}
                            </div>
                          ) : null}
                          {contextExpanded && !hasOwn && hasSupport ? (
                            <button type="button" className="se-peek__more" aria-pressed={support} onClick={() => setSupport(!support)}>
                              {t(support ? "se.supportHide" : "se.supportShow").replace("{name}", supportTag)}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                      {/* What other books say of the same thing, offered at the verse in hand when it has some. */}
                      {contextExpanded && activeVerse === d.from && range && ctx?.book ? (
                        <ParallelLink book={ctx.book} chapter={range.chapter} from={d.from} to={d.to} session={session ?? null} workspace={workspaceOfOrg(tallerConfig, ctx.pmOrg)} team={targetRepo ?? undefined} readOnly={lab} />
                      ) : null}
                      {/* While nobody writes in it, a verse that has text is shown as it reads: the lines of a poem, each
                          as deep as its mark says. In the box, such a line and a long one that wraps look the same. */}
                      {editing !== key && !recreating && d.text.trim() ? (
                        <VerseShown lines={linesOf(d)} label={t("se.editVerse").replace("{n}", label)} onEdit={(place) => editRow(d, place)} />
                      ) : editing === key && lineCount(d) > 1 ? (
                        // A verse of a poem: a field to a line, drawn as the lines of its source are. In one box a new
                        // line was a key to know of, with a note under the box to say so.
                        <VerseLines
                          id={`v-${key}`}
                          text={d.text}
                          least={lineCount(d)}
                          shapes={(count) => lineShapes(count, shapeOf(d), patternOf(d)) ?? []}
                          placeholder={(line) => t("se.lineN").replace("{n}", String(line))}
                          addLabel={t("se.addLine")}
                          disabled={recreating}
                          onChange={(text) => updateVerse(key, text)}
                          onFocus={(line) => {
                            setFocusedLine(line === undefined ? undefined : { verse: d.from, line });
                            setActiveVerse(d.from);
                            setEditing(key);
                          }}
                          onBlur={() => {
                            setFocusedLine(undefined);
                            setEditing((current) => (current === key ? null : current));
                          }}
                        />
                      ) : (
                        <textarea
                          id={`v-${key}`}
                          className="scripture-editor__input"
                          rows={3}
                          value={d.text}
                          onFocus={() => {
                            // An empty verse of a poem is one box until it is written in: then it is its lines.
                            if (lineCount(d) > 1 && !recreating) editRow(d, null);
                            else {
                              setActiveVerse(d.from);
                              setEditing(key);
                            }
                          }}
                          onBlur={() => setEditing((current) => (current === key ? null : current))}
                          onChange={(e) => updateVerse(key, e.target.value)}
                          placeholder={t("se.translationPlaceholder")}
                          disabled={recreating}
                        />
                      )}
                      {/* Whether what was written is saved, said where it is written: on a phone it was said nowhere. */}
                      {activeVerse === d.from && saveState.tone !== "idle" ? (
                        <p className="scripture-editor__save-state se-row-state" data-tone={saveState.tone} role="status">
                          <span className="scripture-editor__save-dot" aria-hidden />
                          {saveState.text}
                        </p>
                      ) : null}
                      {difference ? (
                        <p className="mt-2 text-sm text-muted-foreground">
                          {t("se.fewerLines")
                            .replace("{source}", tag(own))
                            .replace("{expected}", String(difference.source))
                            .replace("{written}", String(difference.draft))}
                        </p>
                      ) : null}
                      {notesOf(d).map((note, at, all) => (
                        <p key={at} className="scripture-editor__verse-note" data-footnote>
                          {t(note.kind === "crossref" ? (note.after ? "se.crossrefAt" : "se.crossrefStart") : note.after ? "se.footnoteAt" : "se.footnoteStart")
                            .replace("{word}", note.after)
                            .replace("{text}", note.says)}
                          {activeVerse === d.from && at === all.length - 1 ? <span className="scripture-editor__verse-note-stays"> {t("se.noteStays")}</span> : null}
                        </p>
                      ))}
                      {/* What this verse calls for by its own words («you»: one person or several), while it is the one being
                          written; first what the glossary decided about them. Under the box: the source and the box are
                          what the eye is on, and this stood between the two. */}
                      {activeVerse === d.from ? (
                        <>
                          {/* What Taller finds in this verse, a line under the box and above what the verse calls for. */}
                          {!recreating ? <HelpChecksHint key={key} text={d.text} kind="verse" doubleSpace quiet settle={1000} onFix={(next) => updateVerse(key, next)} /> : null}
                          {stepBar && createPortal(<div className="se-row-foot work-actions">
                            {prev && !recreating && <WorkStep back editing label={t("se.prevVerse").replace("{ref}", prev ? (range ? `${range.chapter}:${slotLabel(prev)}` : slotLabel(prev)) : "")} onClick={() => stepTo(prev)} />}
                            <Hints compact
                              lead={t("sa.mind")}
                              lines={draftHints(d)}
                              context={{ ref: range ? `${bookLabel(ctx?.book ?? "", language)} ${range.chapter}:${label}` : label, sourceName: tag(own), source: sourceReading(d, ownSource, supportSource) ?? english.verses[d.from], translation: d.text }}
                            />
                            {next && !recreating && <WorkStep editing label={t("se.nextVerse").replace("{ref}", next ? (range ? `${range.chapter}:${slotLabel(next)}` : slotLabel(next)) : "")} onClick={() => stepTo(next)} />}
                          </div>, stepBar)}
                        </>
                      ) : null}
                      {!inside ? (
                        <p className="scripture-editor__verse-note">
                          {t("se.bridgeOutside")}
                        </p>
                      ) : null}
                    </div>
                  </div>
                );
                const splittable = inside && d.to > d.from;
                if (!joinable && !splittable) return row;
                return (
                  <Fragment key={key}>
                    {row}
                    <div
                      className="scripture-editor__seam"
                      data-last={!next || undefined}
                    >
                      {splittable ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="scripture-editor__seam-btn scripture-editor__seam-btn--split"
                          disabled={recreating}
                          title={t("se.splitTitle").replace("{l}", label.replace("–", "-"))}
                          onClick={() => splitRow(index)}
                        >
                          <Unlink2 aria-hidden />
                          <span>{t("se.splitLabel").replace("{l}", label)}</span>
                        </Button>
                      ) : null}
                      {joinable && next ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="scripture-editor__seam-btn scripture-editor__seam-btn--join"
                          disabled={recreating}
                          title={t("se.joinTitle").replace("{a}", String(d.from)).replace("{b}", String(next.to))}
                          onClick={() => joinWithNext(index)}
                        >
                          <Link2 aria-hidden />
                          <span>
                            {t("se.joinLabel").replace("{a}", label).replace("{b}", slotLabel(next))}
                          </span>
                        </Button>
                      ) : null}
                    </div>
                  </Fragment>
                );
              })}
            </div>
          )}
          {!draftLoading && !drafts.length && !error ? (
            <p className="text-sm text-muted-foreground">{t("se.noVerses")}</p>
          ) : null}
          {!session ? (
            <p className="scripture-editor__hint">
              {t("se.offlineHint")}
            </p>
          ) : null}
          {draftVia === "plain" && usfm.trim() && drafts.length ? (
            <p className="scripture-editor__hint">
              {t("se.plainHint")}
            </p>
          ) : null}
        </section>
        <div ref={setStepBar} className="se-step-bar" />
      </div>

      {diagnostics.dialog}
      <Dialog open={summaryOpen} onOpenChange={setSummaryOpen}>
        <DialogContent className="max-w-md" aria-label={t("focus.summary")}>
          <DialogHeader>
            <DialogTitle>{t("se.yourDraftRes").replace("{res}", resourceCode)}</DialogTitle>
            <DialogDescription>{progress}</DialogDescription>
          </DialogHeader>
          {shorter.size > 0 && <p>{lineReminder}</p>}
          <div className="se-focus-list">
            {drafts.map((d) => (
              <button type="button" key={slotKey(d)} onClick={() => {
                setSummaryOpen(false);
                setMobilePanel("editor");
                showRow(d);
              }}>
                <strong>{rowRef(d)}</strong>
                <span>{d.text.trim() || t("se.editVerse").replace("{n}", slotLabel(d))}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(wordSheet)} onOpenChange={(next) => (next ? undefined : setWordSheet(null))}>
        <DialogContent className="fix-sheet help-sheet se-word-sheet" aria-label={t("se.wordHelps")}>
          <header className="fx-head">
            <DialogTitle className="fx-title">«{wordSheet?.word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")}»</DialogTitle>
            <p className="ws-meta">{range && wordSheet ? `${bookLabel(ctx?.book ?? "", language)} ${range.chapter}:${wordSheet.verse}` : ""}</p>
          </header>
          {/* The same piece of the column, in another layer: the verse, and under it the help of the word. */}
          <div className="fx-body sp-text">
            {wordSheet && range && ctx?.book && sources[own] ? (
              <EditorReading
                key={`${wordSheet.verse}-${wordSheet.index}`}
                sources={sources}
                read={own}
                own={own}
                book={ctx.book.toUpperCase()}
                range={{ chapter: range.chapter, from: wordSheet.verse, to: wordSheet.verse }}
                notes={studyNotes}
                keywords={words}
                questions={questions}
                draftAt={draftAt}
                glossary={glossaryPlace}
                onDraft={(verse) => {
                  setWordSheet(null);
                  const row = drafts.find((d) => d.from <= verse && verse <= d.to);
                  if (row) window.setTimeout(() => editRow(row, null, true), 0);
                }}
                initialOpen={{ kind: "word", verse: wordSheet.verse, index: wordSheet.index, page: 0 }}
              />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!alreadyDelivered && recreateOpen}
        onOpenChange={(open) => {
          if (recreating) return;
          setRecreateOpen(open);
          if (!open) {
            recreateInspectGen.current += 1;
            setRecreatePlan(null);
            setRecreatePlanError("");
          }
        }}
      >
        <DialogContent className="max-w-md" showCloseButton={!recreating}>
          <DialogHeader>
            <DialogTitle>{t("se.recreateTitle")}</DialogTitle>
            <DialogDescription>
              {t("se.recreateDesc")}
            </DialogDescription>
          </DialogHeader>
          {recreatePlanError ? (
            <Alert variant="destructive">
              <AlertDescription>{loc(recreatePlanError)}</AlertDescription>
            </Alert>
          ) : recreatePlan ? (
            <RecreatePlanDetails plan={recreatePlan} />
          ) : (
            <p className="text-sm text-muted-foreground">{t("se.checkingDraft")}</p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={recreating}
              onClick={() => setRecreateOpen(false)}
            >
              {t("se.cancel")}
            </Button>
            <Button
              type="button"
              disabled={recreating || (!recreatePlan && !recreatePlanError)}
              onClick={() => void confirmRecreate()}
            >
              {recreating ? t("se.recreateBusy") : t("se.recreate")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!alreadyDelivered && askingFinish}
        safe
        yesDisabled={saving || finishing || sourceLoading || openingPr || recreating}
        onDismiss={() => setAskingFinish(false)}
        title={pending.count
          ? t(pending.count === 1 ? "se.pendingTitleOne" : "se.pendingTitleMany").replace("{n}", String(pending.count))
          : t("se.reviewLinesTitle")}
        text={[pending.count && t("se.pendingText"), shorter.size && lineReminder].filter(Boolean).join(" ")}
        yes={saving ? t("se.saving") : t("he.finishAnyway")}
        no={t("he.keepTranslating")}
        onYes={() => {
          setAskingFinish(false);
          void finish();
        }}
        onNo={() => {
          setAskingFinish(false);
          const first = drafts.find((row) => row.from === firstToReview);
          if (first) window.setTimeout(() => editRow(first, null), 0);
        }}
      />
      <ConfirmDialog open={leaveFailed} safe title={t("sl.title")} text={t("se.leaveUnsaved")} yes={t("sl.leave")} no={t("sl.stay")} onYes={onClose} onNo={() => setLeaveFailed(false)} />
    </div>
  );
}
