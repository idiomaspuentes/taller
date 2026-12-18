import { NoteReviewDialog } from "./NoteReviewDialog";
import { CitedComment, QuoteAction } from "./ReviewQuote";
import { ContextToggle } from "./ContextToggle";
import { NoteReviewSummary } from "./NoteReviewSummary";
import { CommentHeader, NoteReviewThread } from "./NoteReviewThread";
import "./NoteFocus.css";
import { createPortal } from "react-dom";
import { WorkSource, WorkStep } from "./WorkPanel";
import { isOfTeam, Hints, StepAsk, useTextDecisions, useVerseDecisions } from "./StepAsk";
import { backWord } from "./backWord";
import { readRaw } from "../dcs/afinacionLoad";
import { resolveSourcePackage, sourcePackageLang } from "../domain/sourcePackage";
import { itemChecks, paragraphsFor } from "../domain/stepChecks";
import { activeRules, ruleMadeFrom, ruleText } from "../domain/teamRules";
import { addRuleToTeam, useManagesTeamRules, useTeamRules } from "../useTeamRules";
import { saveGlossaryEntry } from "../dcs/glossaryStore";
import { entryFromSources, filedUnder, groupsOfVerse, newGlossaryId } from "../domain/glossary";
import { glossaryEntrySaved, useGlossaryEntries } from "../useGlossary";
import { CommentAsRule } from "./CommentAsRule";
import { ToolHeader } from "./ToolHeader";
import { ReviewGuide } from "./screenGuides";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { holdAt } from "./pieceMotion";
import type { DcsIssue } from "@ip-lms/dcs-client";
import { BookOpen, Check, CircleCheck, Ellipsis, ChevronDown, ChevronRight, MessageSquare } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { loadSession, type GtSession } from "../dcs/auth";
import { commentOnIssue, loadPmConfig, loadSolversCatalog } from "../dcs/issues";
import { updateTaskProgress } from "../dcs/taskProgressUpdate";
import { handInSubtask, noLaterBookOpen, tellHandedIn } from "../dcs/handIn";
import { deliveredNotice, handedOnLine } from "./cardWords";
import { DEFAULT_SOLVERS_CATALOG, findSolverApp, resolveSolverForIssue } from "../domain/solvers";
import { loadAssignmentsFromDcs, loadInventoryFromDcs } from "../dcs/persist";
import { commentOnPortionPr, ensurePortionPr, getPmIssue, isNotFound, loadLinkedPull, loadLinkedPullFiles, submitPortionPrApproval } from "../dcs/portionPr";
import type { DcsPull } from "../dcs/pulls";
import { readRepoFile } from "../dcs/repoFile";
import { deleteReviewComment, editProposal, editReviewComment, loadReviewComments, markReviewCommentInGlossary, proposeWords, readReturnedSha, setReviewCommentResolved, type ReviewComment as Comment } from "../dcs/reviewComments";
import { canEditComment, canResolveComment, isBareRequest, commentWords, openComments } from "../domain/reviewComments";
import { pieceTextAt, type PieceFile } from "../domain/pieceTextAt";
import { proposalUsed, samePiece, type PieceText, type Proposal } from "../domain/reviewProposals";
import { ProposalMarked, markedMarkdown, markedWords } from "./ProposalMarked";
import { VerseProposalActions, VerseProposalEditor, VerseProposalSource } from "./VerseProposalEditor";
import { ProposalBox, type ProposalDraft } from "./ProposalBox";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "./ConfirmDialog";
import { StageWindow } from "./StageWindow";
import { useDoor43Names } from "../useDoor43Names";
import { explainError, glossarySaveError } from "../dcs/userError";
import { bookLabel } from "../domain/books";
import { parsePortionPrMarker, stepNeedsOpenPortionPr, translatorLoginFromHead, type PortionPrMarker } from "../domain/portionPr";
import { loadEnglishHelpsForRange, loadNotesForRange, type ReferenceHelpRow } from "../domain/referenceResources";
import { canPairReviewLines, articleItems, changedSince, filesThen, helpRowRef, introItems, pendingParts, refComment, lastPieceToSee, articlesToReview, reviewItems, reviewedFilename, reviewedTexts, secondRoundFor, wordsKnownFrom, type IntroItem, type ReviewItem } from "../domain/reviewItems";
import { selectTsvRowsForPortion, tsvRowId } from "../domain/helpsDraft";
import { introOnlyIds, introOptions, introsApart } from "../domain/intros";
import { helpsTsvFilename } from "../domain/helpsTarget";
import { parseTsvTable } from "../prep/tsv";
import { DEFAULT_PM_CONFIG } from "../domain/roles";
import { decodeSolverLaunchContext, openSolverApp, type SolverLaunchContext } from "../domain/solverLaunch";
import { useReviewRefresh } from "./useReviewRefresh";
import { approveReturnedDraft, approveStep, askForChanges, canApproveStep, canAskForChanges, canChangeReview, canClaimStep, canTakeBack, changeReview, changesPending, claimStep, handedInAgain, isEligibleForStep, isStepUnlocked, readersOfMyDraft, reviewedStepId, takeBack, takenBackByAuthor } from "../domain/stepClaim";
import { allStepsDone, getStepRuntime, isStepDone, parseTaskProgressMarker, reviewMarksOf, withReviewMark } from "../domain/taskProgress";
import { isReviewed, noteProgress, textStamp } from "../domain/reviewMarks";
import { saveReviewMark } from "../dcs/reviewMarks";
import { saveReviewOpened } from "../dcs/retakeDraft";
import { isLabLaunch } from "../domain/solverLab";
import { entryPosition, type HelpEntry } from "../domain/helpTexts";
import { HelpListSheet } from "./HelpListSheet";
import { AskedFilter } from "./AskedFilter";
import { askedGroup, reviewTally, shownEntries } from "../domain/helpReviewGroups";
import { markThen } from "../domain/returnTo";
import { localized, reviewerHandsIn } from "../domain/processes";
import { localizeName } from "../domain/templateNames";
import { localizeThread } from "../domain/threadNames";
import type { AssignmentsDoc, TaskStep } from "../domain/types";
import { subtaskName } from "../domain/noticeText";
import { portionRange, type RefRange } from "../domain/usfmEdit";
import { useUiLanguage } from "../i18n/language";
import { tNow, useT } from "../i18n/messages";
import { HelpMarkdownView } from "./HelpMarkdownView";
import { ChapterColumn, NoteQuote, noteHeading, useHelpSourcesRead, type ChapterFocus } from "./HelpSources";
import { noteFromTsv } from "../domain/helpMarkup";
import { ArticleBlocks } from "./ArticleBlocks";
import { HelpMessages } from "./HelpMessages";
import { helpMessageAbout } from "../domain/studyNotes";
import { usePieces } from "./usePieces";
import { articleFilesOf, introPieceRef, pieceRef, rowsPossible, untranslated, vocabularyOf, type ArticleFile } from "../domain/articleBlocks";
import { knownWords } from "../domain/helpTexts";
import { LoadingState } from "./LoadingState";
import { ScriptureVerse } from "./StudyPassage";
import { reviewLineCount, ReviewSourceBar, ReviewSourceVerse } from "./ReviewSource";
import { useReadingNotes } from "./useReadingHelps";
import { useWide } from "./useWide";

type Props = {
  ctxEncoded: string;
  mode: "pair" | "group";
  onClose: () => void;
  announce: (msg: string) => void;
};


/**
 * One box to write a comment in; `Enter` alone makes a new line, so a comment can have several. `focus`: the box was
 * asked for with a touch («Comentar»), and is ready to be written in without another.
 */
/** The box for a comment about the whole passage, among the boxes kept by the screen. */
const GENERAL_BOX = "g:";

/** Who has the subtarea: the author of its draft. */
const authorOf = (issue: DcsIssue) => issue.assignee?.login || issue.assignees?.[0]?.login || undefined;

function Composer({
  placeholder,
  busy,
  actions,
  focus,
  initial = "",
  cancel,
  text: kept,
  onText,
  box,
}: {
  placeholder: string;
  busy: boolean;
  focus?: boolean;
  /** What the box starts with: the words of a comment being changed. */
  initial?: string;
  /** The way back without saving, when the box was opened to change something. */
  cancel?: { label: string; run: () => void };
  actions: { label: string; primary?: boolean; run: (text: string) => Promise<boolean> }[];
  /** The words, when the screen keeps them: several boxes may be open, and leaving asks while one has words. */
  text?: string;
  onText?: (text: string) => void;
  /** Which box this is, to bring the finger back to it. */
  box?: string;
}) {
  const [own, setOwn] = useState(initial);
  const text = onText ? (kept ?? "") : own;
  const setText = onText ?? setOwn;
  return (
    <div className="rv-composer">
      <textarea className="af-textarea" name={box ?? "comment"} rows={2} autoFocus={focus} data-box={box} value={text} placeholder={placeholder} aria-label={placeholder} onChange={(e) => setText(e.target.value)} />
      <div className="rv-composer__row">
        {cancel ? (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={cancel.run}>
            {cancel.label}
          </Button>
        ) : null}
        {actions.map((action) => (
          <Button key={action.label} type="button" size="sm" variant={action.primary ? "default" : "outline"} disabled={busy || !text.trim() || (Boolean(initial) && text.trim() === initial.trim())} onClick={() => void action.run(text).then((sent) => sent && !onText && setOwn(""))}>
            {action.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

/**
 * Reviewing a draft: the passage of the subtarea piece by piece (a verse, or a row of a help), in clean text, with
 * what changed marked by words, the sources and the notes next to it, and the comments where they belong. The
 * reviewer takes the review, comments, asks for changes or approves here; nothing of how the draft is kept
 * (files, branches, pull requests) is shown.
 */
export function PortionReviewView({ ctxEncoded, mode, onClose, announce }: Props) {
  const t = useT();
  const language = useUiLanguage();
  const [session, setSession] = useState<GtSession | undefined>(() => loadSession());
  const ctx = useMemo<SolverLaunchContext | null>(() => decodeSolverLaunchContext(ctxEncoded), [ctxEncoded]);
  const range = useMemo<RefRange | null>(() => (ctx ? portionRange(ctx.ref, ctx.chapter) : null), [ctx]);
  const [issue, setIssue] = useState<DcsIssue | null>(null);
  const [steps, setSteps] = useState<TaskStep[]>([]);
  const [stepId, setStepId] = useState(() => decodeSolverLaunchContext(ctxEncoded)?.stepId ?? "");
  const [marker, setMarker] = useState<PortionPrMarker | null>(null);
  const [pull, setPull] = useState<DcsPull | null>(null);
  const [items, setItems] = useState<ReviewItem[]>([]);
  /** The English of each note, question or article in review, by the item's key: what its checks are matched against. */
  const [english, setEnglish] = useState<Record<string, string>>({});
  /** The team that does this task: its own rules that are about a word show on the items that have it. */
  const [teamName, setTeamName] = useState("");
  /** The people the plan lists for that task: with the team's own, who may add a rule to it. */
  const [teamMembers, setTeamMembers] = useState<string[]>([]);
  const teamRules = useTeamRules(teamName || undefined);
  const glossary = useGlossaryEntries(session, ctx?.contentOrg, ctx?.lang);
  /** The comments made into a decision of the glossary in this visit. */
  const [decided, setDecided] = useState<string[]>([]);
  const managesRules = useManagesTeamRules(teamName || undefined);
  /** The comment being turned into a rule of the team, and how saving it goes. */
  const [ruling, setRuling] = useState<{ id: string; busy: boolean; failed: string } | null>(null);
  const wide = useWide("(min-width: 64rem)");
  const textResource = ctx?.resource === "tpl" || ctx?.resource === "tps";
  const [otherNotes, setNotes] = useState<ReferenceHelpRow[]>([]);
  const readingNotes = useReadingNotes(textResource ? (ctx.book || "").toUpperCase() : "", range?.chapter ?? 0);
  const notes = textResource ? readingNotes : otherNotes;
  const [comments, setComments] = useState<Comment[]>([]);
  /** Whether the comments were read (or could not be): what the screen opened at needs them before it can find its piece. */
  const [commentsRead, setCommentsRead] = useState(false);
  /** An article in review, as the files it reads from (its title, the line under it, its body), each as its author left it. */
  const [articleFiles, setArticleFiles] = useState<(ArticleFile & { text: string })[]>([]);
  /** Whether the source of those files was read: until then it is not known which can be shown piece by piece. */
  const [sourcesRead, setSourcesRead] = useState(false);
  /** Each row of a help as the source package has it, by its id: what its translation is read against. */
  const [sourceRows, setSourceRows] = useState<Record<string, { text: string; secondary?: string }>>({});
  /** Whether those rows were read: until then a row cannot be told translated from corrected. */
  const [sourceRowsRead, setSourceRowsRead] = useState(false);
  /** The introductions (of the book, of the chapter) a draft of notes is reviewed with, each with its source. */
  const [intros, setIntros] = useState<(IntroItem & { source: string })[]>([]);
  /** Whether the introductions were looked for (or could not be): until then the entries of a review of helps are not all known. */
  const [introsRead, setIntrosRead] = useState(false);
  const pieces = usePieces((id) => `rv-${id}`);
  const firstOpened = useRef(false);
  /** The place of the piece open among the verses and rows (an article's own pieces are `pieces.active`). */
  const [byLine, setByLine] = useState(false);
  const [noteContext, setNoteContext] = useState(false);
  const [receipt, setReceipt] = useState<{ title: string; individual: string[]; batch: string[]; missing: string[] } | null>(null);
  const [recentMark, setRecentMark] = useState("");
  const [savingMarks, setSavingMarks] = useState(0);
  const [confirmNotes, setConfirmNotes] = useState<"approve" | "changes" | null>(null);
  const [verseSummary, setVerseSummary] = useState(false);
  const [chapterOpen, setChapterOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [openItem, setOpenItem] = useState<string | null>(null);
  /** The places that were on the screen at some moment: what the foot counts as read. */
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  /** The places of the pieces on the screen, in reading order: which one is the last. */
  const [readingKeys, setReadingKeys] = useState<string[]>([]);
  /** Touching «Estoy de acuerdo» before the last piece was seen asks first. */
  const [confirmReturn, setConfirmReturn] = useState(false);
  const [snapshot, setSnapshot] = useState("");
  const [agreeAsk, setAgreeAsk] = useState(false);
  /** After «Pedir cambios»: what happens next, in a short window. */
  const [askedWindow, setAskedWindow] = useState(false);
  /** The draft as the head of the review has it, file by file: what each piece says now (see `pieceTextAt`). */
  const [headFiles, setHeadFiles] = useState<{ filename: string; text: string }[]>([]);
  /** The English file of notes, which the paragraphs of an introduction are counted against. */
  const [sourceTsv, setSourceTsv] = useState("");
  /** The same files as they were when the draft went back to its author (second round); `null`: not read or not readable. */
  const [thenFiles, setThenFiles] = useState<{ filename: string; text: string }[] | null>(null);
  /** The other English text, shown as a support only when it is asked for (as in the editor). */
  const [support, setSupport] = useState(false);
  /** Keep the selected source across verses and when switching between the column and inline reading. */
  const [colRead, setColRead] = useState<"own" | "other">("own");
  /** Whether a piece was opened in this visit: until then a line over the passage says how. */
  const [everOpened, setEverOpened] = useState(false);
  /** Notes and questions are read one at a time: which one (an introduction's or a row's key), and the list that leads to the others. */
  const [entryId, setEntryId] = useState("");
  const [listOpen, setListOpen] = useState(false);
  /** The entries that were on the screen in this visit: with the ones marked as reviewed, what the foot counts as read. */
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set());
  /** What was marked «revisada» in this visit, by place, before (or without, in the lab) Door43 says it. */
  const [localMarks, setLocalMarks] = useState<Readonly<Record<string, string>>>({});
  /** The entry whose «Revisada» could not be kept: it is told there, by name, and the person is taken back to it. */
  const [markFailed, setMarkFailed] = useState("");
  /** Only the helps with something asked, or all of them; `null` until the screen chooses on coming in. */
  const [onlyAsked, setOnlyAsked] = useState<boolean | null>(null);
  /** The helps that were in that group in this visit: one whose comment is resolved stays where it was found. */
  const keptAsked = useRef<Set<string>>(new Set());
  /** «Terminar la revisión»: the whole review, and the decision about it, on a screen of its own. */
  const [finishing, setFinishing] = useState(false);
  /** The language of the source package: the one the chapter beside the notes is read in. */
  const [sourceLang, setSourceLang] = useState("");
  const positionRef = useRef<HTMLElement | null>(null);
  const markWrites = useRef<Promise<unknown>>(Promise.resolve());
  /** On a phone the review and the chapter are one at a time; the review stays mounted under the chapter. */
  const [reviewBar, setReviewBar] = useState<HTMLDivElement | null>(null);
  const [pane, setPane] = useState<"review" | "chapter">("review");
  // Off at the start: the first round reads the text, and marks only where the team already had words (spec 3.5).
  const [showChanges, setShowChanges] = useState(false);
  /**
   * The comment boxes open, each with its words: `v:` and the item's key for a verse or a row, `p:` and the piece's
   * name for a paragraph, `g:` the box about the whole passage (always on screen; here once something is written).
   * Opening one used to close the other, and what was written in it was lost.
   */
  const [boxes, setBoxes] = useState<ReadonlyMap<string, string>>(() => new Map());
  const openBox = (key: string) => setBoxes((now) => (now.has(key) ? now : new Map(now).set(key, "")));
  // Only a box still open: words arriving after it was sent or cancelled do not open it again.
  const setBoxText = (key: string, text: string) => setBoxes((now) => (now.has(key) ? new Map(now).set(key, text) : now));
  const closeBox = (key: string) =>
    setBoxes((now) => {
      const next = new Map(now);
      next.delete(key);
      return next;
    });
  /** The proposals of other words being written, by the same keys as the boxes; `over` is how the piece stood when it was opened. */
  const [proposals, setProposals] = useState<ReadonlyMap<string, ProposalDraft>>(() => new Map());
  /** A proposal that differs from the piece or says why: an untouched, pre-filled one does not count as text. */
  const proposalTouched = (key: string) => {
    const draft = proposals.get(key);
    return Boolean(draft && (draft.why?.trim() || (textResource && draft.over ? draft.over.text !== draft.words.text : !samePiece(draft.over ?? draft.words, draft.words))));
  };
  const setProposal = (key: string, draft: ProposalDraft) => setProposals((now) => (now.has(key) ? new Map(now).set(key, draft) : now));
  const closeProposal = (key: string) =>
    setProposals((now) => {
      const next = new Map(now);
      next.delete(key);
      return next;
    });
  /** Which of the two boxes of a piece is shown when both have words (the other keeps its text and comes back when chosen). */
  const [shown, setShown] = useState<ReadonlyMap<string, "comment" | "proposal">>(() => new Map());
  const show = (key: string, which: "comment" | "proposal") => setShown((now) => new Map(now).set(key, which));
  /** The pieces where «Comentar» was touched and the two ways are shown. */
  const [choosing, setChoosing] = useState<ReadonlySet<string>>(() => new Set());
  /** The comment whose «…» sheet is open, by its id. */
  const [menuFor, setMenuFor] = useState(0);
  /** The lists of comments shown whole (by their key); the others show the last two and fold the rest. */
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set());
  /** Leaving, approving or asking for changes with words not sent: asked first; the answer settles the promise. */
  const [unsentAsk, setUnsentAsk] = useState<{ answer: (go: boolean) => void; leaving: boolean } | null>(null);
  /** The comment whose words are being changed, by its id. */
  const [editing, setEditing] = useState(0);
  /** A comment about to be taken back, asked first. */
  const [deleting, setDeleting] = useState<Comment | null>(null);
  /** «Cambiar mi revisión» was pressed: asked first, as it takes back approvals. */
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState("");

  /** `owner`: who wrote the draft, whose word does not close what was said about it. */
  const commentRead = useRef(0);
  const loadComments = useCallback(async (sess: GtSession, linked: PortionPrMarker, owner?: string) => {
    const request = ++commentRead.current;
    const rows = await loadReviewComments(sess, linked, owner);
    if (request !== commentRead.current) return;
    setComments(rows);
    setCommentsRead(true);
  }, []);

  const load = useCallback(async () => {
    if (!ctx) return void setError(tNow("se.badContext"));
    const sess = loadSession();
    setSession(sess);
    if (!sess?.token) return void setError(tNow("pr.needSession"));
    if (!ctx.issueNumber) return void setError(tNow("pr.noIssue"));
    if (!range) return void setError(tNow("fa.badRef").replace("{ref}", ctx.ref));
    setBusy(true);
    setSnapshot("");
    ++commentRead.current;
    setError("");
    try {
      const [nextIssue, board] = await Promise.all([getPmIssue(sess, ctx.pmOrg, ctx.issueNumber), loadAssignmentsFromDcs(sess, ctx.pmOrg, ctx.lang, ctx.projectId, ctx.contentOrg).catch(() => null)]);
      setIssue(nextIssue);
      const taskSteps = board?.teams.find((task) => task.id === ctx.taskId)?.steps ?? [];
      setSteps(taskSteps);
      setTeamName(board?.teams.find((task) => task.id === ctx.taskId)?.orgTeamName ?? "");
      setTeamMembers(board?.teams.find((task) => task.id === ctx.taskId)?.memberIds ?? []);
      const progressNow = parseTaskProgressMarker(nextIssue.body);
      setStepId((current) => current || (taskSteps.find((row) => stepNeedsOpenPortionPr(row) && !isStepDone(progressNow, row.id))?.id ?? ""));
      const linked = parsePortionPrMarker(nextIssue.body);
      setMarker(linked);

      // What helps to judge the draft comes apart from it: a source that fails to load does not hide the draft.
      // The English of what is reviewed, item by item: each shows only the checks its own source calls for.
      if (ctx.resource === "notas" || ctx.resource === "preguntas") {
        void loadEnglishHelpsForRange(sess, ctx, range)
          .then((rows) => setEnglish(Object.fromEntries(rows.filter((row) => row.kind === (ctx.resource === "notas" ? "nota" : "pregunta")).map((row) => [row.id, `${row.title} ${row.body}`]))))
          .catch(() => undefined);
      }
      if (!textResource) {
        void loadPmConfig(sess, ctx.pmOrg).catch(() => DEFAULT_PM_CONFIG)
          .then((config) => loadNotesForRange(sess, ctx, range, config))
          .then((loaded) => setNotes(loaded.notes))
          .catch(() => setNotes([]));
      }

      setArticleFiles([]);
      setSourcesRead(false);
      setIntros([]);
      setIntrosRead(false);
      setSourceRows({});
      setSourceRowsRead(false);
      setHeadFiles([]);
      setSourceTsv("");
      setThenFiles(null);
      setOpenItem(null);
      setContextOpen(false);
      setSeen(new Set());
      pieces.reset();
      firstOpened.current = false;
      setCommentsRead(false);
      if (!linked) {
        setPull(null);
        setItems([]);
        setComments([]);
        setCommentsRead(true);
        return;
      }
      const [nextPull, files] = await Promise.all([loadLinkedPull(sess, linked), loadLinkedPullFiles(sess, linked).catch(() => [])]);
      setPull(nextPull);
      // A returned draft can be accepted only at the revision actually displayed.
      const revision = nextPull.head?.sha;
      let pinnedAll = Boolean(revision);
      const readDraft = async (path: string) => {
        const pinned = revision ? await readAt(path, revision) : null;
        if (pinned !== null) return pinned;
        pinnedAll = false;
        return readAt(path, linked.head);
      };
      void loadComments(sess, linked, nextIssue.assignee?.login || nextIssue.assignees?.[0]?.login || undefined).catch(() => {
        setComments([]);
        setCommentsRead(true);
      });
      const names = files.map((file) => file.filename);
      const readAt = (filepath: string, branch: string) =>
        readRepoFile({ session: sess, owner: linked.owner, repo: linked.repo, filepath, branch })
          .then((file) => file.text)
          .catch(() => null);
      // A draft of articles handed in as the team's text changed no file: the task's articles are read (#118).
      const taskInventory = !names.length && (ctx.resource === "palabras" || ctx.resource === "academia") ? await loadInventoryFromDcs(sess, ctx.pmOrg, ctx.lang, ctx.book).catch(() => null) : null;
      const articles = articlesToReview(names, ctx, taskInventory);
      // What the draft changed is read against where its branch was cut, not the team's text of today (see `reviewedTexts`).
      const start = nextPull.merge_base;
      // A file not there when the branch was cut is `null` (all of it is the draft's); one that could not be read,
      // even on a second try, is `undefined`, and the review falls back to the team's text of today.
      const readStart = async (filepath: string): Promise<string | null | undefined> => {
        if (!start) return undefined;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            return (await readRepoFile({ session: sess, owner: linked.owner, repo: linked.repo, filepath, branch: start })).text;
          } catch (err) {
            if (isNotFound(err)) return null;
          }
        }
        return undefined;
      };
      if (articles.length) {
        // A draft of articles: each one is a piece, whole.
        const read = await Promise.all(
          articles.map(async (name) => {
            const [head, base, atStart] = await Promise.all([readDraft(name), readAt(name, linked.base), readStart(name)]);
            return { filename: name, ...reviewedTexts({ head, base, start: atStart }) };
          }),
        );
        setItems(articleItems(read));
        // The article as it reads: the files that were worked on, and with them the title and the line under it of
        // an Academy article even when nobody touched them (a title left in the source language is to be seen too).
        const files = articleFilesOf(articles, ctx.resource === "academia");
        const texts = await Promise.all(files.map(async (file) => read.find((row) => row.filename === file.filename)?.now ?? (await readDraft(file.filename)) ?? (await readAt(file.filename, linked.base)) ?? ""));
        if (pinnedAll && revision) setSnapshot(revision);
        setArticleFiles(files.map((file, index) => ({ ...file, text: texts[index]! })));
        setHeadFiles(files.map((file, index) => ({ filename: file.filename, text: texts[index]! })));
        // The source of each file, from the source package of the project: what each piece is read against, and
        // what says which checks a piece calls for.
        const pkg = resolveSourcePackage(board?.settings);
        void Promise.all(files.map((file) => readRaw(sess, pkg.owner, ctx.resource === "academia" ? pkg.ta : pkg.tw, file.filename).then((text) => [file.filename, text] as const).catch(() => [file.filename, null] as const))).then((pairs) => {
          setEnglish(Object.fromEntries(pairs.filter((pair): pair is readonly [string, string] => Boolean(pair[1]))));
          setSourcesRead(true);
        });
        return;
      }
      // A draft handed in as the team's text changed no file: its rows are read in the file of the task's resource.
      const filename = reviewedFilename(names, ctx.resource, ctx.book);
      const read = (branch: string) => readAt(filename, branch);
      const [head, base, atStart] = await Promise.all([readDraft(filename), read(linked.base), readStart(filename)]);
      const { now: text, before } = reviewedTexts({ head, base, start: atStart });
      // The plan says whose each introduction is; a subtarea of one introduction has no rows of its passage to review.
      const inventory = ctx.resource === "notas" && /\.tsv$/i.test(filename) ? await loadInventoryFromDcs(sess, ctx.pmOrg, ctx.lang, ctx.book).catch(() => null) : null;
      setItems(introsApart(board?.settings) && introOnlyIds(ctx, inventory) ? [] : reviewItems({ filename, now: text, before, range }));
      if (pinnedAll && revision && head === text) setSnapshot(revision);
      setHeadFiles([{ filename, text }]);
      if ((ctx.resource === "notas" || ctx.resource === "preguntas") && /\.tsv$/i.test(filename)) {
        const questions = ctx.resource === "preguntas";
        void (async () => {
          // Each row is read against the same row of the source package. The questions repository sits beside the
          // notes one: `en_tn` → `en_tq`.
          const pkg = resolveSourcePackage(board?.settings);
          setSourceLang(sourcePackageLang(pkg));
          const raw = await readRaw(sess, pkg.owner, questions ? pkg.tn.replace(/_tn$/, "_tq") : pkg.tn, helpsTsvFilename(questions ? "preguntas" : "notas", ctx.book)).catch(() => null);
          const said: Record<string, { text: string; secondary?: string }> = {};
          for (const row of raw ? parseTsvTable(raw).rows : []) {
            const id = tsvRowId(row);
            if (id) said[id] = questions ? { text: noteFromTsv(row.Question || "").trim(), secondary: noteFromTsv(row.Response || "").trim() } : { text: noteFromTsv(row.Note || "").trim() };
          }
          setSourceTsv(raw ?? "");
          setSourceRows(said);
          setSourceRowsRead(true);
          if (questions) return void setIntrosRead(true);
          // An introduction is a note of pages, and not on a verse: it is read as the long text it is, against its source.
          const planned = new Set(selectTsvRowsForPortion(parseTsvTable(text).rows, ctx, inventory, introOptions(board?.settings)).map(tsvRowId));
          const found = introItems(text, before, range.chapter, (id) => planned.has(id));
          setIntros(found.map((row) => ({ ...row, source: said[row.key]?.text ?? "" })));
          setIntrosRead(true);
        })().catch(() => {
          setSourceRowsRead(true);
          setIntrosRead(true);
        });
      }
    } catch (err) {
      setError(explainError(err));
    } finally {
      setBusy(false);
    }
  }, [ctx, range, loadComments, textResource]);

  useEffect(() => {
    void load();
  }, [load]);

  // A note is about a phrase of the verse: it is found in the source texts through the alignment, as where it is
  // translated. Wanted wherever notes are shown: in their own review, and beside the verses of a text or a question.
  const { sources: helpSources, done: helpSourcesDone } = useHelpSourcesRead(session, (ctx?.book || "").toUpperCase(), range?.chapter ?? 0, Boolean(ctx && ctx.resource !== "academia" && ctx.resource !== "palabras"));
  // The English text a draft of the Bible is translated from, aligned with the original: what a decision of the
  // glossary is found by, at a verse. A help says English words of its own: its decisions are found by those.
  const alignments = (helpSources.find((source) => (ctx?.resource === "tps" ? /ust|gst|tps/i : /ult|glt|tpl/i).test(source.short)) ?? helpSources[ctx?.resource === "tps" ? 1 : 0])?.alignments;
  const decisionsAt = useVerseDecisions(session, ctx, alignments);
  const decisionsIn = useTextDecisions(session, ctx);

  const me = session?.username ?? "";
  const progress = useMemo(() => parseTaskProgressMarker(issue?.body), [issue]);
  const author = issue?.assignee?.login || issue?.assignees?.[0]?.login || undefined;
  // The step the tool was opened for; opened without one, the first review that was still open then (it stays
  // the same one after it is approved, so the person sees that it was completed).
  const step = useMemo(() => steps.find((row) => row.id === stepId), [steps, stepId]);
  const stepDone = Boolean(step && isStepDone(progress, step.id));
  const runtime = step ? getStepRuntime(progress, step.id) : null;
  const seated = Boolean(runtime?.assignees.some((login) => login.toLowerCase() === me.toLowerCase()));
  const approved = Boolean(runtime?.approvals.some((login) => login.toLowerCase() === me.toLowerCase()));
  // A review starts when what comes before it (the draft) is finished.
  const unlocked = Boolean(step && isStepUnlocked(steps, progress, step.id));
  const canSendBack = Boolean(step && me && canAskForChanges(me, steps, progress, step));
  // The work was sent back to its author and is not handed in again yet.
  const sentBack = Boolean(step && changesPending(steps, progress, step));
  // The process keeps whoever wrote or already reviewed the draft out of this review.
  const keptOut = Boolean(step && me && !seated && !isEligibleForStep(me, undefined, progress, step, author));
  const canTake = Boolean(step && me && canClaimStep(me, steps, progress, step, undefined, author));
  const canApprove = Boolean(unlocked && step && me && canApproveStep(me, progress, step, author));
  // The reviewer's approval hands the work in (#85): the author is not asked to agree, and the reviewer is told.
  const handsIn = Boolean(step && ctx && reviewerHandsIn(ctx.taskId, step));
  // The author may take the draft back to correct it while its review is open, and goes to it from here once it is back.
  const isAuthor = Boolean(author && me) && author!.toLowerCase() === me.toLowerCase();
  const canCorrect = Boolean(step && me && canTakeBack(me, steps, progress, step, author));
  const byAuthor = Boolean(step && takenBackByAuthor(steps, progress, step, author));
  // Who asked for the changes, where the subtarea says it; before it did, whoever sat on the review was taken to have.
  const askedByMe = runtime?.returnedBy ? runtime.returnedBy.toLowerCase() === me.toLowerCase() : seated;
  // The seated reviewer opens a draft handed in again: noted once, so that its author's card in «Mi trabajo» stops
  // offering to take it back (Abel, 1 December 2026; `withReviewOpened`). Queued with the marks: neither loses the other.
  const againUnopened = Boolean(step && seated && runtime && !runtime.opened && handedInAgain(steps, progress, step));
  const openedNoted = useRef("");
  useEffect(() => {
    // Sent back meanwhile (or taken back by its author): the next version handed in is to be noted again.
    if (!againUnopened) openedNoted.current = "";
    if (!againUnopened || !session || !ctx || !step || isLabLaunch(ctx)) return;
    const key = `${ctx.issueNumber}:${step.id}`;
    if (openedNoted.current === key) return;
    openedNoted.current = key;
    const where = { session, pmOrg: ctx.pmOrg, issueNumber: ctx.issueNumber, steps, step };
    markWrites.current = markWrites.current.then(() =>
      saveReviewOpened(where)
        .then(setIssue)
        .catch(() => {
          // Not noted: the author's card still offers to take it back; tried again the next time it is opened.
          openedNoted.current = "";
        }),
    );
    // Once per draft handed in again, when it is seen to be one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [againUnopened]);

  const draftOwner = marker ? translatorLoginFromHead(marker.head, [author, me]) : (author ?? "");
  const mine = Boolean(draftOwner) && draftOwner.toLowerCase() === me.toLowerCase();

  // What each piece says now, from the files this screen read from the head of the review (spec 4.3): what tells a
  // proposal that was used from one that was not. A step already closed compares nothing (`frozen`).
  const introSources = useMemo(() => Object.fromEntries(intros.map((row) => [row.key, row.source])), [intros]);
  const sourceOf = (filename: string) => english[filename] ?? (/\.tsv$/i.test(filename) ? sourceTsv : undefined);
  const textAt = useMemo(
    () => (range && headFiles.length ? pieceTextAt({ files: headFiles.map((file) => ({ ...file, source: english[file.filename] })), range, introSources }) : undefined),
    [range, headFiles, english, introSources],
  );
  // The second round: the draft as it was when it went back to its author, for whoever was seated then (spec 3.5).
  const returnedSha = runtime ? secondRoundFor(runtime, me) : null;
  useEffect(() => {
    setThenFiles(null);
    if (!returnedSha || !session || !marker || !headFiles.length) return;
    let live = true;
    // File by file: one that cannot be read then is read whole now, the others still marked (`filesThen`).
    void Promise.allSettled(headFiles.map(async (file) => (await readRepoFile({ session, owner: marker.owner, repo: marker.repo, filepath: file.filename, branch: returnedSha })).text)).then(
      (read) => live && setThenFiles(filesThen(headFiles.map((file) => file.filename), read)),
    );
    return () => {
      live = false;
    };
  }, [returnedSha, session, marker, headFiles]);
  // Without that version (it could not be read) the screen reads as a first round.
  const roundSha = returnedSha && thenFiles ? returnedSha : null;
  const thenAt = useMemo(
    () => (range && thenFiles ? pieceTextAt({ files: thenFiles.map((file) => ({ ...file, source: english[file.filename] })), range, introSources }) : undefined),
    [range, thenFiles, english, introSources],
  );
  // The articles are counted by pieces against their English, and the notes' introductions against the English notes:
  // until those are read the paragraphs cannot be told apart.
  const roundReady = headFiles.length > 0 && (articleFiles.length ? sourcesRead : /\.tsv$/i.test(headFiles[0]!.filename) ? sourceRowsRead : true);
  const changedRefs = useMemo(
    () =>
      roundSha && thenFiles && range && roundReady
        ? headFiles.flatMap((file) => changedSince({ filename: file.filename, now: file.text, then: thenFiles.find((row) => row.filename === file.filename)?.text ?? "", range, source: sourceOf(file.filename) }))
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roundSha, thenFiles, range, roundReady, headFiles, english, sourceTsv],
  );
  const changedSet = useMemo(() => new Set(changedRefs ?? []), [changedRefs]);
  // Handed in: the subtarea closed, or its draft already in the team's text.
  const handedIn = (issue?.state ?? "open").toLowerCase() === "closed" || Boolean(pull?.merged);
  // What was said may be changed while the review is open (see `canEditComment`).
  const reviewOpen = !stepDone && !handedIn;
  useReviewRefresh(Boolean(reviewOpen && session && marker && commentsRead && !busy && !acting), async signal => {
    if (!session || !marker) return;
    const request = ++commentRead.current;
    const rows = await loadReviewComments(session, marker, author);
    if (!signal.aborted && request === commentRead.current) setComments(rows);
  }, marker);
  // Whoever reviewed and approved may come back to the review until it is handed in (see `canChangeReview`).
  const canChange = Boolean(step && me && canChangeReview(me, steps, progress, step, author, handedIn));
  // Every step is done and the subtarea is the person's: what is left is to hand the text to the group, here where the
  // review ends (the same condition that gives a card «Entregar»). It took three touches away from this screen, and
  // if nobody made them the group never got the text. «Mis tareas» hands it in: one place does. A review opened in a
  // window of its own closes with it, with nobody to hand in on the way back: there, it stays on the card.
  // By the subtarea alone, as the card's «Entregar»: a draft already merged by a close that failed half-way is still
  // handed in from here.
  const canDeliver = isAuthor && (issue?.state ?? "open").toLowerCase() !== "closed" && steps.length > 0 && allStepsDone(steps.map((row) => row.id), progress) && !window.opener;
  const deliver = () => {
    markThen(ctx?.issueNumber ?? 0, "deliver");
    onClose();
  };

  async function act(run: () => Promise<void>): Promise<boolean> {
    setActing(true);
    setError("");
    try {
      // A «Revisada» still on its way writes the issue's body from what it read: a decision made meanwhile would be
      // undone by it (an approval lost, the step open again). The decisions wait for the marks.
      await markWrites.current.catch(() => undefined);
      await run();
      return true;
    } catch (err) {
      setError(explainError(err));
      return false;
    } finally {
      setActing(false);
    }
  }

  /** The draft has no review yet (it was finished before reviews were opened by themselves): open it. */
  const openReview = () =>
    act(async () => {
      if (!session || !ctx || !issue) return;
      const board = await loadAssignmentsFromDcs(session, ctx.pmOrg, ctx.lang, ctx.projectId, ctx.contentOrg);
      if (!board) throw new Error(tNow("pr.noPlan"));
      await ensurePortionPr({ session, pmOrg: ctx.pmOrg, lang: ctx.lang, contentOrg: ctx.contentOrg, board, issue });
      await load();
    });

  const take = () =>
    act(async () => {
      if (!session || !ctx || !step) return;
      // On the subtarea read again (see `updateTaskProgress`): a seat somebody took meanwhile must not be lost.
      const saved = await updateTaskProgress({
        session,
        pmOrg: ctx.pmOrg,
        issueNumber: ctx.issueNumber,
        change: (current) => (canClaimStep(me, steps, current, step, undefined, author) ? claimStep(current, step, me) : null),
        refused: setIssue,
      });
      if (!saved) throw new Error(tNow("mt.cannotTakeStep"));
      setIssue(saved.issue);
      announce(tNow("rv.taken"));
    });

  /** What each piece says now, read again from the head of the review, for the files that have a proposal (the author may have corrected meanwhile). */
  const readTextAt = async (linked: PortionPrMarker, proposed: Comment[]): Promise<((ref: string) => PieceText | undefined) | undefined> => {
    if (!session || !range) return undefined;
    const files: PieceFile[] = [];
    const named = (await loadLinkedPullFiles(session, linked).catch(() => [])).map((file) => file.filename);
    for (const filename of named) {
      const article = /\.md$/i.test(filename);
      if (!article && !/\.(usfm|sfm|tsv)$/i.test(filename)) continue;
      // An article is named in its comments by its own folder: only those with a proposal are read.
      if (article && !proposed.some((row) => row.ref.startsWith(pieceRef(filename, 0).replace(/ ¶1$/, "")))) continue;
      const text = await readRepoFile({ session, owner: linked.owner, repo: linked.repo, filepath: filename, branch: linked.head })
        .then((file) => file.text)
        .catch(() => null);
      if (text !== null) files.push({ filename, text, source: english[filename] });
    }
    return pieceTextAt({ files, range, introSources: Object.fromEntries(intros.map((row) => [row.key, row.source])) });
  };

  const approve = (completeNotes = false, direct = false) =>
    act(async () => {
      if (!session || !ctx || !step) return;
      const fresh = await getPmIssue(session, ctx.pmOrg, ctx.issueNumber);
      const current = parseTaskProgressMarker(fresh.body);
      const expectedHead = direct ? snapshot : undefined;
      const resume = (now: typeof current, row: typeof fresh) => {
        const pr = parsePortionPrMarker(row.body);
        const owner = row.assignee?.login || row.assignees?.[0]?.login;
        if (!expectedHead || !pr || !marker || pr.number !== marker.number || pr.owner !== marker.owner ||
            pr.repo !== marker.repo || pr.head !== marker.head || pr.base !== marker.base ||
            row.state === "closed" || !owner || owner !== author) return null;
        return approveReturnedDraft(now, steps, step, me, owner, handsIn, runtime?.returned?.sha, expectedHead);
      };
      if (direct ? !resume(current, fresh) : !isStepUnlocked(steps, current, step.id) || !canApproveStep(me, current, step, author)) {
        setIssue(fresh);
        throw new Error(tNow("mt.cannotApproveStep"));
      }
      const linked = parsePortionPrMarker(fresh.body);
      // What was said is read again too: a comment written meanwhile holds the review as much as one already here.
      if (linked) {
        const owner = fresh.assignee?.login || fresh.assignees?.[0]?.login || undefined;
        const said = await loadReviewComments(session, linked, owner);
        // A proposal the draft now says is used and holds nothing: the files that have one are read again from the
        // head, as the author may have corrected meanwhile. A piece that is no longer there counts as open.
        const proposed = said.filter((row) => row.proposal && !row.resolved && !row.accepted);
        const textAt = proposed.length ? await readTextAt(linked, proposed) : undefined;
        if (openComments(said, owner, textAt, stepDone).length) {
          setComments(said);
          throw new Error(tNow("rv.cannotApproveOpen"));
        }
      }
      if (expectedHead && linked) {
        const live = await loadLinkedPull(session, linked);
        if (live.merged || live.state !== "open" || live.head?.sha !== expectedHead) throw new Error(tNow("rv.reviewStale"));
      }
      if (linked && stepNeedsOpenPortionPr(step)) await submitPortionPrApproval(session, linked, { stepName: step.name, issueNumber: fresh.number, expectedHead });
      if (direct && linked) {
        const latest = await loadReviewComments(session, linked, author);
        if (openComments(latest, author, textAt).length) {
          setComments(latest);
          throw new Error(tNow("rv.cannotApproveOpen"));
        }
      }
      // Nothing is open (checked above): the reviewer's approval closes the step and hands the work in, and the author
      // is told, not asked (#85). Read again, the subtarea's author is whoever has it now.
      // Saved on the subtarea read once more (see `updateTaskProgress`): the checks above took a while, and a mark or a
      // count saved meanwhile is kept. Who has the subtarea, and so whether this approval hands it in, is read there.
      let owner = (fresh.assignee?.login || fresh.assignees?.[0]?.login || author) as string | undefined;
      let alone = false as boolean;
      const written = await updateTaskProgress({
        session,
        pmOrg: ctx.pmOrg,
        issueNumber: ctx.issueNumber,
        change: (now, issue) => {
          owner = issue.assignee?.login || issue.assignees?.[0]?.login || author;
          alone = Boolean(owner) && owner!.toLowerCase() !== me.toLowerCase() && reviewerHandsIn(ctx.taskId, step);
          // Already given meanwhile (from another device), or the step closed by the others: the review in Door43 is
          // approved above, and that is so here too; nothing is written and nothing said to be wrong.
          if (isStepDone(now, step.id) || getStepRuntime(now, step.id).approvals.some((login) => login.toLowerCase() === me.toLowerCase())) return now;
          if (direct) return resume(completeNotes ? markAllNotes(now) : now, issue);
          return isStepUnlocked(steps, now, step.id) && canApproveStep(me, now, step, owner) ? approveStep(completeNotes ? markAllNotes(now) : now, step, me, owner, { withoutAuthor: alone }) : null;
        },
        refused: setIssue,
      });
      if (!written) throw new Error(tNow("mt.cannotApproveStep"));
      const { issue: saved, progress: next } = written;
      setIssue(saved);
      // Handed in by whoever wrote the approval that closed it: one given already from another device hands nothing.
      if (written.wrote && alone && isStepDone(next, step.id) && steps.length > 0 && allStepsDone(steps.map((row) => row.id), next) && (saved.state ?? "open").toLowerCase() !== "closed") {
        let board: AssignmentsDoc;
        let handed: Awaited<ReturnType<typeof handInSubtask>>;
        try {
          const plan = await loadAssignmentsFromDcs(session, ctx.pmOrg, ctx.lang, ctx.projectId, ctx.contentOrg);
          if (!plan) throw new Error(tNow("pr.noPlan"));
          board = plan;
          const where = { session, pmOrg: ctx.pmOrg, lang: ctx.lang, contentOrg: ctx.contentOrg, board };
          handed = await handInSubtask({ ...where, expectedHead, issue: saved, nextBook: noLaterBookOpen(where) });
        } catch (err) {
          if (expectedHead && err instanceof Error && err.message === tNow("rv.reviewStale")) {
            // Reopen only our own stale approval. A newer review may have superseded it.
            await updateTaskProgress({ session, pmOrg: ctx.pmOrg, issueNumber: ctx.issueNumber, change: (now, latest) => {
              const active = getStepRuntime(now, step.id);
              if (latest.state === "closed" || active.returned?.approvedHead !== expectedHead) return null;
              return changeReview(now, steps, step, me, owner);
            } });
            await load();
            throw err;
          }
          // The approval is saved and the step done: the author's card offers «Entregar», as before this rule.
          await load().catch(() => undefined);
          throw new Error(tNow("rv.handInFailed").replace("{err}", explainError(err)));
        }
        const conflicts = handed.merge.status === "verses" ? handed.merge.conflicts.length : 0;
        const goes = handedOnLine(saved, ctx.taskId, board, tNow, language);
        // The author learns it from a mention on her subtarea: a notice on her phone, and a line in its conversation.
        // With verses in conflict, what she reads is where they are decided, not that nothing is left.
        const note = conflicts
          ? tNow(conflicts === 1 ? "rv.handedInNoteConflictOne" : "rv.handedInNoteConflictMany").replace("{c}", String(conflicts))
          : `${tNow("rv.handedInNote")}${goes ? ` ${goes}` : ""}`;
        // Said by the Taller account (`systemComment.ts`): the reviewer did not write it, the app did.
        const said = `@${owner} ${note.replace("{who}", `@${me}`)}`;
        await (owner ? tellHandedIn({ session, pmOrg: ctx.pmOrg, issue: saved, taskId: ctx.taskId, board, author: owner, conflicts, own: said }) : commentOnIssue(session, ctx.pmOrg, saved.number, said)).catch(() => undefined);
        await load();
        if (completeNotes && !handed.publishError && !conflicts) showReceipt(tNow("rv.approvedDone"));
        if (handed.publishError) setError(tNow("mt.closedNoConflict").replace("{n}", subtaskName(saved, language)).replace("{err}", handed.publishError));
        announce(
          conflicts
            ? tNow(conflicts === 1 ? "rv.handedInConflictOne" : "rv.handedInConflictMany").replace("{c}", String(conflicts))
            : (deliveredNotice(saved, ctx.taskId, board, tNow, language) ?? tNow("rv.handedIn")),
        );
        return;
      }
      if (completeNotes && written.wrote) showReceipt(tNow(isStepDone(next, step.id) ? "rv.approvedDone" : "rv.approvedWait"));
      announce(tNow(isStepDone(next, step.id) ? "rv.approvedDone" : "rv.approvedWait"));
    });

  /** The place in view (the paragraph that is open), to open the draft on it. */
  const placeInView = (): string | undefined => {
    if (openItem) return openItem;
    const active = pieces.active;
    // Notes and questions: an introduction in hand is the place, even before one of its paragraphs is open.
    if (!active && helpMode && currentEntry?.kind === "intro") return introPieceRef(intros.find((row) => row.key === currentEntry.id)?.chapter, 0);
    if (!active) return ctx?.focus;
    const intro = intros.find((row) => row.key === active.id);
    return intro ? introPieceRef(intro.chapter, active.index) : pieceRef(active.id, active.index);
  };

  /** Open the tool where the draft is written, on the place in view. */
  const openDraft = async (fresh: DcsIssue, focus?: string) => {
    if (!session || !ctx || !step) return;
    const draftStep = steps.find((row) => row.id === reviewedStepId(steps, step));
    const [board, catalog] = await Promise.all([
      loadAssignmentsFromDcs(session, ctx.pmOrg, ctx.lang, ctx.projectId, ctx.contentOrg).catch(() => null),
      loadSolversCatalog(session, ctx.pmOrg).catch(() => DEFAULT_SOLVERS_CATALOG),
    ]);
    const task = board?.teams.find((row) => row.id === ctx.taskId);
    const app = findSolverApp(catalog, draftStep?.solverAppId) || findSolverApp(catalog, task?.solverAppId) || (board ? resolveSolverForIssue(catalog, board, fresh) : undefined);
    // Without a tool to open it in from here, the draft is in the person's list, under its own button.
    if (!app || !draftStep) return onClose();
    openSolverApp(app, { ...ctx, stepId: draftStep.id, stepName: draftStep.name, focus: focus || placeInView() });
  };

  /** «Corregir mi borrador»: the author takes the draft back (see `takeBack`) and is taken to where it is written. */
  const correct = (focus?: string) =>
    act(async () => {
      if (!session || !ctx || !step) return;
      const sha = marker ? await readReturnedSha(session, marker) : null;
      // On the subtarea read again (see `updateTaskProgress`): an approval saved meanwhile may have finished the review.
      const saved = await updateTaskProgress({
        session,
        pmOrg: ctx.pmOrg,
        issueNumber: ctx.issueNumber,
        change: (current, issue) => {
          const owner = authorOf(issue);
          return canTakeBack(me, steps, current, step, owner) ? takeBack(current, steps, step, me, owner, sha ?? undefined) : null;
        },
        refused: setIssue,
      });
      if (!saved) throw new Error(tNow("rv.cannotCorrect"));
      setIssue(saved.issue);
      await openDraft(saved.issue, focus);
    });

  /**
   * A comment, about one piece (`ref`) or about the whole draft; asking for changes names the author. `box`: the box
   * it was written in, closed once it is sent; a send that fails leaves it with its words.
   */
  const comment = (ref: string, text: string, askChanges = false, box?: string, completeNotes = false) =>
    act(async () => {
      if (!session || !ctx || !marker) return;
      const body = `${askChanges && draftOwner && !mine ? `@${draftOwner} ` : ""}${askChanges ? `${tNow("rv.changesAsked")} ` : ""}${text.trim()}`;
      await commentOnPortionPr(session, marker, ref ? refComment(ctx.book, ref, body) : body);
      if (askChanges && step) {
        // The draft goes back to its author, on the subtarea read again: a seat or an approval saved meanwhile is kept.
        const sha = await readReturnedSha(session, marker);
        const saved = await updateTaskProgress({ session, pmOrg: ctx.pmOrg, issueNumber: ctx.issueNumber, change: (current) => askForChanges(completeNotes && canAskForChanges(me, steps, current, step) ? markAllNotes(current) : current, steps, step, me, sha ?? undefined) });
        setIssue(saved!.issue);
      }
      if (box) closeBox(box);
      announce(tNow(askChanges ? "rv.changesSent" : "pr.commentSent"));
      await loadComments(session, marker, author).catch(() => undefined);
    });

  /** The sentence that is read in a proposal, in the language of the screen (a question and its answer, in two lines). */
  const proposalSentence = (words: PieceText) => `${tNow("rv.proposalVisible").replace("{words}", () => words.text.trim())}${words.secondary !== undefined ? `\n«${words.secondary.trim()}»` : ""}`;
  /** Other words for a piece, written on the review as a comment with its data (see `proposeWords`). `box`: the box it was written in. */
  const propose = (box: string, ref: string, over: PieceText, words: PieceText, why?: string) =>
    act(async () => {
      if (!session || !ctx || !marker) return;
      await proposeWords(session, marker, ctx.book, ref, { over, words, ...(why ? { why } : {}) }, proposalSentence(words));
      closeProposal(box);
      announce(tNow("rv.proposalSent"));
      await loadComments(session, marker, author).catch(() => undefined);
    });

  /** Give a comment as resolved, or open it again (see `reviewComments.ts`). */
  const resolve = (row: Comment, reopen: boolean) =>
    act(async () => {
      if (!session || !ctx || !marker) return;
      await setReviewCommentResolved(session, marker, row, ctx.issueNumber, !reopen);
      announce(tNow(reopen ? "rv.reopenedSaid" : "rv.resolvedSaid"));
      await loadComments(session, marker, author).catch(() => undefined);
    });

  /**
   * Change what a comment says, or take it back. Read again first: an answer written meanwhile means the comment is
   * no longer only its writer's (see `canEditComment`), and it is left as it is.
   */
  const changeComment = (row: Comment, words: string | null, edit?: { proposal: Proposal; visible: string }) =>
    act(async () => {
      if (!session || !ctx || !marker) return;
      const said = await loadReviewComments(session, marker, author);
      const now = said.find((other) => other.id === row.id);
      // A proposal the draft now says is used and is no longer changed: the head is read again for it.
      const used = Boolean(now?.proposal) && proposalUsed(now!.proposal!, (await readTextAt(marker, [now!]))?.(now!.ref));
      if (!now || !canEditComment(now, said, me, { reviewOpen, kept: Boolean(ruleMadeFrom(teamRules, String(row.id))) || decided.includes(String(row.id)), used })) {
        setComments(said);
        setEditing(0);
        throw new Error(tNow("rv.cannotEditNow"));
      }
      if (words === null) await deleteReviewComment(session, marker, now);
      // A proposal is written again whole: `editedCommentBody` would lose its marker.
      else if (now.proposal) {
        if (!edit) throw new Error(tNow("rv.cannotEditNow"));
        await editProposal(session, marker, ctx.book, now, edit.proposal, edit.visible);
      } else await editReviewComment(session, marker, now, words);
      setEditing(0);
      announce(tNow(words === null ? "rv.commentDeleted" : "rv.commentEdited"));
      await loadComments(session, marker, author).catch(() => undefined);
    });

  /** «Cambiar mi revisión»: the review is open again for whoever approved it (see `changeReview`). */
  const reopenMine = () =>
    act(async () => {
      if (!session || !ctx || !step) return;
      // On the subtarea read again: the work may have been handed in meanwhile, or the author may have agreed.
      const saved = await updateTaskProgress({
        session,
        pmOrg: ctx.pmOrg,
        issueNumber: ctx.issueNumber,
        change: (current, issue) => {
          const owner = authorOf(issue);
          const over = (issue.state ?? "open").toLowerCase() === "closed" || Boolean(pull?.merged);
          return canChangeReview(me, steps, current, step, owner, over) ? changeReview(current, steps, step, me, owner) : null;
        },
        refused: setIssue,
      });
      if (!saved) throw new Error(tNow("rv.cannotChangeReview"));
      setIssue(saved.issue);
      announce(tNow("rv.reviewReopened"));
    });

  const stepName = step ? localized(step.name, step.names, language) : mode === "group" ? t("pr.group") : t("pr.pairs");
  const passageName = ctx ? [bookLabel(ctx.book, language), ctx.ref].filter(Boolean).join(/^\d/.test(ctx.ref ?? "") ? " " : " · ") : stepName;
  // What is reviewed is an article, not a passage of the book: the screen calls it that.
  const article = ctx?.resource === "academia" || ctx?.resource === "palabras";
  /** What a piece is called in this resource, for the line that says to touch one. */
  const pieceWord = ctx?.resource === "notas" ? "rv.pieceNote" : ctx?.resource === "preguntas" ? "rv.pieceQuestion" : article ? "rv.pieceParagraph" : "rv.pieceVerse";
  /** The words of a help's row in the source package: what tells a row still in the source language from a translated one. */
  const rowVocabulary = (key: string) => (sourceRows[key] ? vocabularyOf(`${sourceRows[key]!.text} ${sourceRows[key]!.secondary ?? ""}`) : null);
  // What the team's own sentences in this draft show to be words of its language too: a word both languages write
  // alike (a name, «altar») is then not said to be untranslated, here as where the draft is written (`writtenAlike`).
  const known = knownWords([
    ...articleFiles.filter((file) => english[file.filename]).map((file) => ({ source: english[file.filename]!, value: file.text })),
    ...intros.filter((intro) => intro.source).map((intro) => ({ source: intro.source, value: intro.now })),
  ]);
  for (const item of items) {
    if (item.help && item.state !== "removed") for (const word of wordsKnownFrom(item.help, sourceRows[item.key])) known.add(word);
  }
  // Still as the source has it: there is nothing to review yet, and it is said so instead of shown as a translation.
  // A question and its answer are told apart (`pendingParts`): one may be translated and the other not.
  const partsPending = (item: ReviewItem) => (item.help && item.state !== "removed" ? pendingParts(item.help, sourceRows[item.key], known) : { text: false, secondary: false });
  const rowPending = (item: ReviewItem) => partsPending(item).text || partsPending(item).secondary;
  // The draft changed a row that was already in the team's language: what changed is marked. A row translated from the
  // source changed in every word, and marking them all says nothing.
  const rowCorrected = (item: ReviewItem) => {
    const vocabulary = item.help ? rowVocabulary(item.key) : null;
    return Boolean(item.help && sourceRowsRead && item.state === "changed" && item.help.before.trim() && !(vocabulary && untranslated(`${item.help.before} ${item.help.beforeSecondary ?? ""}`, vocabulary)));
  };
  const helpRowsRead = items.filter((item) => item.help && item.state !== "removed" && sourceRows[item.key]);
  const helpRowsMissing = helpRowsRead.filter(rowPending);
  /** Where a comment about an item is filed: a row of a help under its own name (`helpRowRef`), the rest under their reference. */
  const placeOf = (item: ReviewItem) => (item.help ? helpRowRef(item.ref, item.key) : item.ref);

  // Notes and questions are reviewed one at a time (as they are translated): the entries are the introductions and then
  // the rows, as the draft has them. Their list, with what each one is, is a touch away (`HelpListSheet`).
  const isNotes = ctx?.resource === "notas";
  const helpMode = (isNotes || ctx?.resource === "preguntas") && items.some((item) => item.help);
  const helpsReady = sourceRowsRead && introsRead;
  const introName = (intro: IntroItem) => (intro.chapter ? t("fa.chapterIntro").replace("{n}", String(intro.chapter)) : t("fa.bookIntro"));
  const entries = useMemo<HelpEntry[]>(() => {
    if (!helpMode) return [];
    const firstLine = (text: string) => text.split("\n").map((line) => line.replace(/[#*_>`[\]]/g, "").trim()).find(Boolean) ?? "";
    return [
      ...intros.map((intro): HelpEntry => ({ id: intro.key, kind: "intro", ref: intro.chapter ? String(intro.chapter) : "", label: firstLine(intro.now) || firstLine(intro.source) })),
      ...items.filter((item) => item.help).map((item): HelpEntry => ({ id: item.key, kind: "help", ref: item.ref, label: firstLine(item.help!.text) || firstLine(sourceRows[item.key]?.text ?? "") })),
    ];
  }, [helpMode, intros, items, sourceRows]);
  const itemOfEntry = (entry: HelpEntry) => items.find((item) => item.key === entry.id);
  /** Where a mark of «revisada» is kept: the place of a row, the key of an introduction. */
  const markPlace = (entry: HelpEntry) => {
    const item = itemOfEntry(entry);
    return item ? placeOf(item) : entry.id;
  };
  /** What the author's text says now, as a stamp: a mark counts only while the text is the one that was read. */
  const markStamp = (entry: HelpEntry) => {
    const item = itemOfEntry(entry);
    return item?.help ? textStamp(item.help.text, item.help.secondary) : textStamp(intros.find((intro) => intro.key === entry.id)?.now ?? "");
  };
  // Commit the acknowledged notes in the same update as the decision, after queued marks.
  const markAllNotes = (now: typeof progress) => step ? entries.reduce((result, entry) =>
    !noteState.bulk.has(entry.id) ? result : withReviewMark(result, step.id, me, markPlace(entry), markStamp(entry)), now) : now;
  const allMarks = { ...(step && me ? reviewMarksOf(progress, step.id, me) : {}), ...localMarks };
  const pendingIds = new Set(items.filter((item) => item.help && rowPending(item)).map((item) => item.key));
  const reviewedIds = new Set(entries.filter(entry => !(isNotes && pendingIds.has(entry.id)) && isReviewed(allMarks, markPlace(entry), markStamp(entry))).map(entry => entry.id));
  const canMark = Boolean(step && me && !mine && !stepDone && unlocked && (seated || canApprove));
  const currentId = entries.some((entry) => entry.id === entryId) ? entryId : "";
  const currentEntry = entries.find((entry) => entry.id === currentId);
  const entryName = (entry: HelpEntry) => (entry.kind === "intro" ? introName(intros.find((intro) => intro.key === entry.id)!) : entry.ref);
  const positionOf = (entry: HelpEntry) => {
    // Going through the helps asked about: where it is among those, not among them all.
    if (filtered && inView.some((row) => row.id === entry.id)) {
      const { index, total } = entryPosition(inView, entry.id);
      const name = entry.kind === "intro" ? entryName(entry) : `${bookLabel((ctx?.book || "").toUpperCase(), language)} ${entry.ref}`.trim();
      return t("rv.positionAsked").replace("{name}", name).replace("{n}", String(index)).replace("{total}", String(total));
    }
    const { index, total } = entryPosition(entries, entry.id);
    const where = entry.kind === "intro" ? t("he.positionIntro").replace("{name}", entryName(entry)) : t(isNotes ? "he.positionNote" : "he.positionQuestion").replace("{ref}", `${bookLabel((ctx?.book || "").toUpperCase(), language)} ${entry.ref}`.trim());
    return where.replace("{n}", String(index)).replace("{total}", String(total));
  };
  /** Go to an entry: a row opens by itself, an introduction at its first paragraph; what scrolls goes back to its top. */
  const goEntry = (id: string) => {
    if (isNotes && editingHere()) return;
    setRecentMark("");
    const entry = entries.find((row) => row.id === id);
    if (!entry) return;
    const item = itemOfEntry(entry);
    flushSync(() => {
      // Taken to a help outside the group (from a comment, from the list): the group no longer says where it is.
      if (filtered && !inView.some((row) => row.id === id)) setOnlyAsked(false);
      setFinishing(false);
      setEntryId(id);
      pieces.setActive(null);
      setOpenItem(item ? placeOf(item) : null);
    });
    if (!item && pieces.counts[id]?.count) pieces.show(id, 0);
    else if (pieces.pane.current) pieces.pane.current.scrollTop = 0;
  };
  /** The entry a place (of a row, of its verse, or of a paragraph of an introduction) belongs to. */
  const entryAt = (ref: string): HelpEntry | undefined => {
    const item = items.find((other) => other.help && placeOf(other) === ref) ?? items.find((other) => other.help && other.ref === ref);
    if (item) return entries.find((entry) => entry.id === item.key);
    const intro = /^(?:(\d+):)?intro ¶\d+$/.exec(ref);
    return intro ? entries.find((entry) => entry.kind === "intro" && (entry.ref || "") === (intro[1] ?? "")) : undefined;
  };
  /** «Revisada»: kept on the subtarea, one write after another so that none loses what the one before wrote. */
  const markReviewed = (entry: HelpEntry, on?: HelpEntry, undo = false) => {
    const place = markPlace(entry);
    const stamp = undo ? null : markStamp(entry);
    if (on) goEntry(on.id);
    setLocalMarks((now) => ({ ...now, [place]: stamp ?? "" }));
    // The lab has no subtarea: it is kept in this visit only.
    if (!session || !ctx || !step || isLabLaunch(ctx)) return;
    const stepOf = step.id;
    setSavingMarks(n => n + 1);
    markWrites.current = markWrites.current.then(() =>
      saveReviewMark({ session, pmOrg: ctx.pmOrg, issueNumber: ctx.issueNumber, stepId: stepOf, place, stamp })
        .then((saved) => {
          setIssue(saved);
          setMarkFailed((now) => (now === entry.id ? "" : now));
        })
        .catch(() => {
          // Not kept after all: it is not said to be, and the person is taken back to where it was said.
          setLocalMarks((now) => Object.fromEntries(Object.entries(now).filter(([key]) => key !== place)));
          setRecentMark("");
          setMarkFailed(entry.id);
          // Not while words are being written elsewhere: the line is said aloud (`role="status"`) and waits there.
          const writing = [...document.querySelectorAll<HTMLTextAreaElement>(".rv-screen textarea, .review-quote[open] textarea")].some((box) => box.value.trim());
          if (!writing && !document.querySelector(".nr-dialog[open]")) goEntry(entry.id);
        }).finally(() => setSavingMarks(n => n - 1)),
    );
  };
  // Coming in: where it was left (the place a comment is about, else the first not yet reviewed, else the last).
  const started = useRef(false);
  /** Where an entry chosen from an effect still has to be brought: its paragraph, or the top (see `selectEntry`). */
  const settle = useRef<{ id: string; index: number } | null>(null);
  /** Choose an entry without `flushSync` (an effect may not): what needs it on screen waits for the next render. */
  const selectEntry = (id: string, index = 0) => {
    const item = itemOfEntry(entries.find((row) => row.id === id)!);
    setEntryId(id);
    pieces.setActive(null);
    setOpenItem(item ? placeOf(item) : null);
    settle.current = { id, index };
  };
  useEffect(() => {
    const want = settle.current;
    if (!want || want.id !== currentId) return;
    const intro = intros.find((row) => row.key === want.id);
    if (intro && introByPieces(intro)) {
      // Its paragraphs are counted by the text itself once it is on the screen.
      if (!pieces.counts[want.id]?.count) return;
      pieces.show(want.id, Math.min(want.index, pieces.counts[want.id]!.count - 1));
    } else if (pieces.pane.current) pieces.pane.current.scrollTop = 0;
    settle.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, pieces.counts]);
  // Another entry: the finger is where the way between them is, and the change is said.
  const lastEntry = useRef("");
  useEffect(() => {
    const was = lastEntry.current;
    lastEntry.current = currentId;
    if (currentId && was && was !== currentId) positionRef.current?.focus({ preventScroll: true });
  }, [currentId]);
  // Decided (or sent back, or handed in): the end screen does not come back by itself if the review opens again.
  useEffect(() => {
    if (approved || sentBack || stepDone) setFinishing(false);
  }, [approved, sentBack, stepDone]);
  // A second round waits for what changed since the draft went back: it says which helps are to be seen again.
  const roundKnown = !returnedSha || changedRefs !== null || !range || !session || !marker;
  useEffect(() => {
    if (started.current || !helpMode || !helpsReady || busy || !entries.length || !commentsRead || !roundKnown) return;
    started.current = true;
    const focused = ctx?.focus ? entryAt(ctx.focus) : undefined;
    // The author reading what was asked, and whoever checks the correction, go straight to the helps asked about.
    // A link to one help (a notice) still opens that one, among them all.
    const asked = group.ids.length > 0 && (mine || Boolean(roundSha)) && (!focused || group.ids.includes(focused.id));
    setOnlyAsked(asked);
    const among = asked ? entries.filter((entry) => group.ids.includes(entry.id)) : entries;
    const inFocus = focused && among.includes(focused) ? focused : asked ? undefined : focused;
    const left = among.find((entry) => !reviewedIds.has(entry.id) && !pendingIds.has(entry.id));
    // A paragraph of an introduction (`3:intro ¶3`) is opened at that paragraph.
    const paragraph = inFocus?.kind === "intro" && ctx?.focus ? /¶(\d+)$/.exec(ctx.focus) : null;
    selectEntry((inFocus ?? left ?? (asked ? among[0] : entries[entries.length - 1])!).id, paragraph ? Number(paragraph[1]) - 1 : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [helpMode, helpsReady, busy, entries.length, commentsRead, roundKnown]);
  useEffect(() => {
    if (currentId) setVisited((now) => (now.has(currentId) ? now : new Set(now).add(currentId)));
  }, [currentId]);
  const chapterFocus = useMemo<ChapterFocus | null>(() => {
    const item = currentEntry ? itemOfEntry(currentEntry) : undefined;
    const help = item?.help;
    return item && help && item.verse && item.chapter === range?.chapter ? { verse: item.verse, quote: isNotes ? (help.quote ?? "") : "", occurrence: help.occurrence ?? 1, whole: !isNotes || !help.quote, question: !isNotes } : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, items, isNotes, range?.chapter]);
  // The chapter beside the review, as the editor has it: a column on a computer, the other panel on a phone.
  const helpColumn = helpMode && Boolean(range);
  const notesOf = (verse: number) => notes.filter((note) => note.verse === verse);

  // What a reviewer tells one person about one verse is often true of every verse that says the same: whoever said
  // it (or coordinates the team) keeps it as a rule of the team, from the comment itself. It was a box to write a
  // rule in, away from what had made anybody think of one.
  const ofTeam = isOfTeam(session, { orgTeamName: teamName, memberIds: teamMembers });
  const saveRule = async (row: Comment, text: string, words: string[]) => {
    setRuling({ id: String(row.id), busy: true, failed: "" });
    try {
      await addRuleToTeam(teamName, text, ctx?.issueNumber, words.length ? words : undefined, String(row.id));
      setRuling(null);
      announce(t("rv.ruleSaved"));
    } catch {
      setRuling({ id: String(row.id), busy: false, failed: t("sa.ruleError") });
    }
  };
  // How a word is translated is not a rule of one team: it is a decision of the glossary, for every team and text.
  // The words touched in the verse lead to the word of the original under them, and the entry is filed by that.
  // `text`: a verse of the Bible text in hand, filed by its own alignment. Otherwise a note, a question or a
  // paragraph: by the verse it is of when the word is there (in either English text), and if not by the English word.
  type Place = { chapter?: number; verse?: number; text: boolean };
  const underWords = (place: Place, words: string[]) => {
    const { chapter, verse } = place;
    const verses = !chapter || !verse ? [] : place.text ? [groupsOfVerse(alignments, chapter, verse)] : helpSources.map((source) => groupsOfVerse(source.alignments, chapter, verse));
    return filedUnder(glossary, words, verses, !place.text);
  };
  const saveDecision = async (row: Comment, place: Place, words: string[], rendering: string, why: string) => {
    const under = underWords(place, words);
    if (!under || !session || !ctx) return;
    setRuling({ id: String(row.id), busy: true, failed: "" });
    try {
      const base = under.existing ?? entryFromSources({ id: newGlossaryId(glossary.map((entry) => entry.id)), sources: under.sources, english: under.english, example: place.chapter && place.verse ? `${ctx.book.toUpperCase()} ${place.chapter}:${place.verse}` : "" });
      const entry = { ...base, rendering, note: base.note || why };
      await saveGlossaryEntry({ session, owner: ctx.contentOrg, lang: ctx.lang, entry, before: under.existing, reason: why });
      glossaryEntrySaved(session, ctx.contentOrg, ctx.lang, entry);
      setDecided((now) => [...now, String(row.id)]);
      setRuling(null);
      announce(t("rv.decisionSaved"));
      // Said on the review too, so the comment reads «Está en el glosario» to everyone and the author of the draft
      // learns of the decision. The entry is kept already: if this fails, the mark lasts this visit only.
      if (marker) {
        await markReviewCommentInGlossary(session, marker, row, ctx.issueNumber, t("gl.at").replace("{english}", under.english).replace("{rendering}", rendering), entry.id)
          .then(() => loadComments(session, marker, author))
          .catch(() => undefined);
      }
    } catch (err) {
      setRuling({ id: String(row.id), busy: false, failed: t(glossarySaveError(err) ?? "rv.decisionError") });
    }
  };
  /** What may be done with a comment now: the choices of its «…» sheet, and whether it was used (a proposal the draft says). */
  const factsOf = (row: Comment) => {
    const kept = Boolean(ruleMadeFrom(teamRules, String(row.id))) || decided.includes(String(row.id));
    const used = Boolean(row.accepted) || (Boolean(row.proposal) && reviewOpen && proposalUsed(row.proposal!, textAt?.(row.ref)));
    const editable = canEditComment(row, comments, me, { reviewOpen, kept, used });
    // A proposal is not a sentence to keep as a rule: its words are the piece's own.
    const canRule = !row.proposal && !kept && row.glossary === undefined && Boolean(teamName && ofTeam && (managesRules || row.by.toLowerCase() === me.toLowerCase()));
    return { kept, used, editable, canRule };
  };
  /** The words of a proposal as they are read: what changed over the piece, marked. */
  const formattedHelp = article || isNotes || ctx?.resource === "preguntas";
  const proposalRead = (proposal: Proposal, row: Comment) => <ProposalMarked proposal={proposal} against={mine && reviewOpen && !row.accepted ? textAt?.(row.ref) : undefined} markdown={formattedHelp} />;
  /**
   * `source`: the source of what the comment is about, whose words a rule made from it may be said to be about.
   * `place`: what it is about, as its words lead to the glossary (see `underWords`); none for the whole draft.
   */
  const resolutionButton = (row: Comment) => (
    <button type="button" className="rv-comment__act" data-resolve={!row.resolved || undefined} disabled={acting} onClick={() => void resolve(row, Boolean(row.resolved))}>
      {!row.resolved && <CircleCheck size={18} aria-hidden />}
      {t(row.resolved ? "rv.reopen" : "rv.resolve")}
    </button>
  );
  const commentRow = (row: Comment, source?: string | null, place?: Place, where?: string) => {
    const { kept, used, editable, canRule } = factsOf(row);
    if (editing === row.id && editable) {
      if (row.proposal) {
        const proposal = row.proposal;
        const save = (words: PieceText, why?: string) => changeComment(row, words.text, {
          proposal: { over: textAt?.(row.ref) ?? proposal.over, words, ...(why ? { why } : {}) },
          visible: proposalSentence(words),
        });
        if (isNotes && proposal.words.secondary === undefined) {
          const item = items.find(candidate => placeOf(candidate) === row.ref);
          const entry = entries.find(candidate => candidate.id === item?.key);
          const title = entry
            ? t("rv.sumNote").replace("{ref}", bookLabel(book, language) + " " + entry.ref).replace("{n}", String(entries.indexOf(entry) + 1))
            : passageName;
          return (
            <li key={row.id} className="rv-comment rv-comment--editing" data-comment={row.id}>
              <NoteReviewDialog editing title={title} book={book} lang={ctx?.lang} org={ctx?.pmOrg}
                original={(item && sourceRows[item.key]?.text) ?? source ?? ""}
                draft={proposal.words.text} startWhy={proposal.why} busy={acting}
                close={() => setEditing(0)} propose={(text, why) => save({ text }, why)} />
            </li>
          );
        }
        return (
          <li key={row.id} className="rv-comment rv-comment--editing" data-comment={row.id}>
            <ProposalBox
              initial={proposal.words}
              editing
              startWhy={proposal.why}
              busy={acting}
              onCancel={() => setEditing(0)}
              onSend={(words, why) => void save(words, why)}
            />
          </li>
        );
      }
      const { words } = commentWords(row);
      return (
        <li key={row.id} className="rv-comment rv-comment--editing" data-comment={row.id}>
          <Composer
            focus
            initial={words}
            placeholder={t("rv.editPlaceholder")}
            busy={acting}
            cancel={{ label: t("rv.cancelEdit"), run: () => setEditing(0) }}
            actions={[{ label: t("rv.saveEdit"), primary: true, run: (text) => changeComment(row, text) }]}
          />
        </li>
      );
    }
    const card = noteFocus || focused;
    const pending = open.some(other => other.id === row.id);
    const resolvable = (!card || pending || !!row.resolved) && canResolveComment(row, me, { draftAuthor: author, canManage: session?.canManage });
    return (
    <li key={row.id} className={card ? "rv-comment review-card" : "rv-comment"} data-comment={row.id} data-resolved={row.resolved ? "true" : undefined} data-proposal={row.proposal ? "true" : undefined} data-used={used ? "true" : undefined}>
      {where ? <p className="rv-comment__where">{where}</p> : null}
      {/* Who and when first, and what state it is in, said with a word: the text under it reads as what they said. */}
      <CommentHeader card={card} author={row.by ? nameOf(row.by) : ""} at={row.at} edited={row.edited}>
        {row.resolved ? (
          <span className="rv-comment__done">
            <Check size={14} aria-hidden /> {t("rv.resolved")}
          </span>
        ) : used ? (
          <span className="rv-comment__done" data-used="true">
            <Check size={14} aria-hidden /> {t("rv.usedBy").replace("{who}", draftOwner ? nameOf(draftOwner) : t("rv.theAuthor"))}
          </span>
        ) : pending ? (
          <span className="rv-comment__state">{t("rv.stateOpen")}</span>
        ) : null}
      </CommentHeader>
      {row.proposal ? proposalRead(row.proposal, row) : <CitedComment text={row.text} />}
      {row.proposal && mine && !used && !row.resolved && reviewOpen && open.some((other) => other.id === row.id) && (canCorrect || (sentBack && isAuthor && issue)) ? (
        // She answers a proposal by correcting her draft: the editor opens at that place, where she can use the words.
        <Button type="button" variant="outline" className="rv-comment__fix" data-fix-draft disabled={acting} onClick={() => whenSent(() => void (canCorrect ? correct(row.ref) : act(() => openDraft(issue!, row.ref))), true)}>
          {t("rv.correct")}
        </Button>
      ) : null}
      {resolvable || editable || canRule ? (
        <div className="rv-comment__foot">
          {resolvable ? (
            // Whoever made the comment says when it is answered: the review is not approved while one is open.
            card && !row.resolved ? (
              <button type="button" className="rv-comment__resolve" disabled={acting} onClick={() => void resolve(row, false)}>
                <Check size={16} aria-hidden /> {t("rv.resolve")}
              </button>
            ) : resolutionButton(row)
          ) : null}
          {editable || canRule ? (
            <button type="button" className="rv-comment__act rv-comment__more" disabled={acting} aria-label={t("rv.moreTitle")} aria-haspopup="dialog" onClick={() => setMenuFor(row.id)}>
              {card ? <Ellipsis size={20} aria-hidden /> : t("rv.more")}
            </button>
          ) : null}
        </div>
      ) : null}
      {kept || row.glossary !== undefined ? (
        <p className="rv-comment__rule">
          <Check size={12} aria-hidden /> {t(row.glossary !== undefined || decided.includes(String(row.id)) ? "rv.isDecision" : "rv.isRule")}
        </p>
      ) : ruling?.id === String(row.id) ? (
        <CommentAsRule
          text={row.text}
          source={source}
          busy={ruling.busy}
          failed={ruling.failed || undefined}
          onSave={(text, words) => void saveRule(row, text, words)}
          decide={place ? (words) => underWords(place, words) : undefined}
          onDecide={place ? (words, rendering, why) => void saveDecision(row, place, words, rendering, why) : undefined}
          onCancel={() => setRuling(null)}
        />
      ) : null}
    </li>
    );
  };

  /**
   * The comments about a place: the last two, with «Ver 3 comentarios antes» over them for the rest. What is resolved
   * folds first, so the two that are seen are those still open when there are that many; a comment being changed is
   * never folded. `key` names the list for its «Ver…».
   */
  const commentList = (rows: Comment[], key: string, render: (row: Comment) => React.ReactNode) => {
    if (!rows.length) return null;
    // While something here is still open, what is resolved folds to one line: what is left to attend is what is seen.
    const resolved = rows.filter((row) => row.resolved && row.id !== editing);
    if (resolved.length && resolved.length < rows.length && !unfolded.has(key)) {
      return (
        <>
          <ul className="rv-comments">{rows.filter((row) => !resolved.includes(row)).map(render)}</ul>
          <button type="button" className="rv-item__add rv-fold" onClick={() => setUnfolded((now) => new Set(now).add(key))}>
            <Check size={14} aria-hidden /> {t(resolved.length === 1 ? "rv.resolvedFoldOne" : "rv.resolvedFoldMany").replace("{n}", String(resolved.length))}
          </button>
        </>
      );
    }
    const folding = rows.length > 2 && !unfolded.has(key);
    let shown = rows;
    if (folding) {
      const keep = new Set<Comment>();
      for (const row of [...rows].reverse().filter((row) => !row.resolved)) if (keep.size < 2) keep.add(row);
      for (const row of [...rows].reverse().filter((row) => row.resolved)) if (keep.size < 2) keep.add(row);
      for (const row of rows) if (row.id === editing) keep.add(row);
      shown = rows.filter((row) => keep.has(row));
    }
    const hidden = rows.length - shown.length;
    return (
      <>
        {hidden > 0 ? (
          <button type="button" className="rv-item__add rv-fold" onClick={() => setUnfolded((now) => new Set(now).add(key))}>
            {t(hidden === 1 ? "rv.seeBeforeOne" : "rv.seeBeforeMany").replace("{n}", String(hidden))}
          </button>
        ) : null}
        <ul className="rv-comments">{shown.map(render)}</ul>
      </>
    );
  };

  /**
   * What is under a piece to say something about it: «Comentar» for whoever reviews, with its two ways (other words,
   * or a comment), and the box that was chosen. `initial`: the piece's words in the form of the author's box, where a
   * proposal can be made; without it «Comentar» goes straight to the comment. The author does not comment on her own
   * draft: she has her «Responder». The box sends with «Enviar comentario», so the screen never shows «Comentar» twice.
   */
  const sayUnder = (params: { key: string; ref: string; initial?: PieceText; placeholder: string; guide?: boolean; label?: string; more?: boolean; note?: { title: string; original: string; more: boolean }; previous?: React.ReactNode; next?: React.ReactNode }) => {
    const { key, ref, initial, placeholder, guide, next } = params;
    const proposing = proposals.get(key);
    const choose = (on: boolean) => setChoosing((now) => { const next = new Set(now); if (on) next.add(key); else next.delete(key); return next; });
    const which = shown.get(key);
    const comment_ = boxes.has(key) && (which !== "proposal" || !proposing || !initial);
    const box = comment_ ? (
        <Composer
          focus
          box={key}
          text={boxes.get(key)}
          onText={(text) => setBoxText(key, text)}
          cancel={{ label: t("rv.cancelEdit"), run: () => closeBox(key) }}
          placeholder={placeholder}
          busy={acting}
          actions={[{ label: t(mine ? "rv.reply" : "rv.comment"), primary: true, run: (text) => comment(ref, text, false, key) }]}
        />
    ) : proposing && initial ? (
        <ProposalBox
          initial={proposing.over ?? initial}
          box={key}
          busy={acting}
          value={proposing}
          onValue={(draft) => setProposal(key, draft)}
          onCancel={() => closeProposal(key)}
          onSend={(words, why) => void propose(key, ref, proposing.over ?? initial, words, why)}
        />
    ) : null;
    if (mine) {
      return (
        <>
          {box}
          {box ? null : (
            <div className="rv-say__row">
              {params.previous}
              <button type="button" className="rv-notquite" data-guide={guide ? "rv-comment" : undefined} onClick={() => openBox(key)}>
                <MessageSquare size={16} aria-hidden /> {t("rv.reply")}
              </button>
              {next}
            </div>
          )}
        </>
      );
    }
    if (params.note && initial && !box) {
      const active = choosing.has(key);
      const { more } = params.note;
      return <div className="rv-say__row">
        {params.previous}
        <button type="button" className="rv-notquite" data-guide={guide ? "rv-comment" : undefined}
          aria-haspopup="dialog" disabled={acting} onClick={() => choose(true)}>
          <MessageSquare size={16} aria-hidden /> {t(more ? "focus.added" : "rv.notQuite")}
        </button>
        {params.next}
        {active && <NoteReviewDialog key={key} title={params.note.title} original={params.note.original}
          book={book} lang={ctx?.lang} org={ctx?.pmOrg} draft={initial.text} busy={acting} close={() => choose(false)}
          comment={body => comment(ref, body)}
          propose={(text, why) => propose(key, ref, initial, { ...initial, text }, why)} />}
      </div>;
    }
    const choosingNow = choosing.has(key) && Boolean(initial);
    // While a box is open the way on waits: what is written there is sent or cancelled first.
    const busyHere = choosingNow || Boolean(box);
    return (
      <>
        <div className="rv-say__row">
        {busyHere ? null : params.previous}
        <button
          type="button"
          aria-label={params.label}
          className="rv-notquite"
          data-guide={guide ? "rv-comment" : undefined}
          aria-expanded={initial ? choosingNow : undefined}
          onClick={() => {
            if (initial) {
              choose(!choosingNow);
              if (focused && !choosingNow) requestAnimationFrame(() => {
                pieces.pane.current?.querySelector(".rv-verse-discussion .rv-say")?.scrollIntoView({ block: "nearest" });
              });
              return;
            }
            openBox(key);
            show(key, "comment");
          }}
        >
          <MessageSquare size={16} aria-hidden /> {t(params.more ? "focus.added" : "rv.notQuite")}
        </button>
        {busyHere ? null : next}
        </div>
        {choosingNow ? (
          <div className="rv-choose">
            {initial && <QuoteAction key={key} source={[initial.text, initial.secondary].filter(Boolean).join("\n\n")} busy={acting} send={body => comment(ref, body)} done={() => choose(false)} />}
            <Button
              type="button"
              variant="outline"
              data-choice="propose"
              onClick={() => {
                choose(false);
                // What was written in it before stays.
                setProposals((now) => (now.has(key) ? now : new Map(now).set(key, { words: initial!, over: initial! })));
                show(key, "proposal");
              }}
            >
              {t("rv.proposeWords")}
            </Button>
            <Button
              type="button"
              variant="outline"
              data-choice="comment"
              onClick={() => {
                choose(false);
                openBox(key);
                show(key, "comment");
              }}
            >
              {t("rv.commentSomething")}
            </Button>
            {/* The way back sits with the answers, last and quiet. */}
            <button type="button" className="rv-back" onClick={() => choose(false)}>
              {t("rv.backChoose")}
            </button>
          </div>
        ) : null}
        {box}
      </>
    );
  };

  // What was said and is still open holds the review: nobody approves over it.
  const open = openComments(comments, author, textAt, stepDone);
  const openSaid = !open.length
    ? ""
    : open.every((row) => row.by.toLowerCase() === me.toLowerCase())
      ? t(open.length === 1 ? "rv.openMineOne" : "rv.openMineMany").replace("{n}", String(open.length))
      : t(open.length === 1 ? "rv.openOthersOne" : "rv.openOthersMany").replace("{n}", String(open.length));

  // Whoever reviews and has left comments must send the draft back for them to be attended. That was a second
  // button of the box for a comment on the whole passage, off until something was written there, and the foot of the
  // screen spoke only of approving: somebody who left three comments had nothing telling them what to do next.
  // Now the foot offers it, and it needs no writing.
  // Asking for changes needs only that something open is mine: other people's comments stay open for them, and nothing
  // is approved by sending the draft back.
  /** Where an author is taken by «Corregir mi borrador» at the foot: the first place with something open. */
  // In the order of the draft (verses by number), as the editor chooses the first commented place, not by when it was said.
  const verseNumber = (ref: string) => {
    const m = /^(\d+):(\d+)/.exec(ref);
    return m ? Number(m[1]) * 10000 + Number(m[2]) : Infinity;
  };
  const firstOpenPlace = open.filter((row) => row.ref).sort((a, b) => verseNumber(a.ref) - verseNumber(b.ref))[0]?.ref;
  const mineOpen = open.filter((row) => row.by.toLowerCase() === me.toLowerCase());
  const canAsk = canSendBack && !mine && mineOpen.length > 0;

  // Words written in a box and not sent are not seen by anybody: approving, asking for changes or leaving with them
  // asks first, and «Seguir escribiendo» brings the finger back to the first of them.
  const unsent: [string, string, "comment" | "proposal"][] = [
    ...[...boxes].filter(([, text]) => text.trim()).map(([key, text]): [string, string, "comment" | "proposal"] => [key, text, "comment"]),
    // A proposal counts once something in it differs from the piece's own words.
    ...[...proposals].filter(([key]) => proposalTouched(key)).map(([key]): [string, string, "comment" | "proposal"] => [key, "", "proposal"]),
  ];
  const itemForBox = (key: string) => items.find((item) => item.key === key.replace(/^(?:v:|line:\d+:)/, ""));
  // A reader moves through the draft one verse at a time. The author keeps the correction view.
  const focused = textResource && !mine && !!marker && items.length > 0 && items.every(item => item.chapter && !item.help);
  const currentVerse = focused ? items.find(item => placeOf(item) === openItem)
    ?? items.find(item => item.ref === ctx?.focus) ?? items[0] : undefined;
  const [visibleComment, setVisibleComment] = useState<number>();
  const singleComment = wide && contextOpen && currentVerse && open.length === 1 ? open[0]?.id : undefined;
  useEffect(() => {
    setVisibleComment(undefined);
    const root = pieces.pane.current;
    const card = singleComment && root?.querySelector('.rv-verse-discussion [data-comment="' + singleComment + '"]');
    if (!card || !root) return;
    const observer = new IntersectionObserver(([entry]) => {
      setVisibleComment(entry?.isIntersecting ? singleComment : undefined);
    }, { root });
    observer.observe(card);
    return () => observer.disconnect();
  }, [singleComment, currentVerse?.key, pieces.pane]);
  const verseBox = currentVerse ? `v:${currentVerse.key}` : "";
  const proposingVerse = currentVerse && (!boxes.has(verseBox) || shown.get(verseBox) === "proposal")
    ? proposals.get(verseBox) : undefined;
  const verseDraft = proposingVerse?.over ? { ...proposingVerse, over: proposingVerse.over } : undefined;
  const verseIndex = currentVerse ? items.indexOf(currentVerse) : -1;
  const previousVerse = verseIndex > 0 ? items[verseIndex - 1] : undefined;
  const atEnd = currentVerse === items[items.length - 1];
  const unsentPlace = (key: string) => (key.startsWith("v:") || key.startsWith("line:") ? (itemForBox(key)?.ref ?? "") : key.slice(2));
  const unsentProposals = unsent.filter(([, , kind]) => kind === "proposal").length;
  const unsentSaid =
    unsent.length !== 1
      ? t(unsentProposals === unsent.length ? "rv.unsentProposalMany" : "rv.unsentMany").replace("{n}", String(unsent.length))
      : unsent[0]![0] === GENERAL_BOX
        ? t(article ? "rv.unsentGeneralArticle" : "rv.unsentGeneral")
        : t(unsentProposals ? "rv.unsentProposalOne" : "rv.unsentOne").replace("{ref}", unsentPlace(unsent[0]![0]));
  /**
   * Whether to go on: at once without words unsent; otherwise as the person answers. `leaving`: the screen closes and
   * the words with it, so the way on says «Salir»; approving or asking for changes leaves the boxes as they are.
   */
  // Existing comment edits live in their editor. Keep it mounted until saved or cancelled.
  const editingHere = () => {
    if ((!focused && !isNotes) || !editing) return false;
    const editor = pieces.pane.current?.querySelector<HTMLElement>(".rv-comment--editing");
    if (!editor) return false;
    editor.scrollIntoView({ block: "center" });
    announce(t("rv.finishEdit"));
    return true;
  };
  const confirmUnsent = (leaving = false, sending?: string) =>
    editingHere() ? Promise.resolve(false) : new Promise<boolean>((resolve) => (unsent.some(([key]) => key !== sending) ? setUnsentAsk({ answer: resolve, leaving }) : resolve(true)));
  const whenSent = (run: () => void, leaving = false) => void confirmUnsent(leaving).then((go) => go && run());
  const answerUnsent = (go: boolean) => {
    unsentAsk?.answer(go);
    setUnsentAsk(null);
    if (go) return;
    // After the dialog has given the focus back to the button that opened it.
    const first = unsent[0]?.[0];
    // The box that holds the words may be the one hidden by the other of the piece: it is shown first.
    if (first && unsent[0]![2] !== undefined && first !== GENERAL_BOX) show(first, unsent[0]![2]);
    // With notes one at a time the box may be of another: its note is brought back first.
    if (focused && first && first !== GENERAL_BOX) {
      setContextOpen(false);
      const item = itemForBox(first);
      if (item) setOpenItem(placeOf(item));
    }
    if (helpMode && first?.startsWith("v:")) goEntry(first.slice(2));
    // The box about the whole passage lives under the last one.
    if (helpMode && first === GENERAL_BOX && entries.length) goEntry((lastShown ?? entries[entries.length - 1])!.id);
    window.setTimeout(() => {
      const box = first ? pieces.pane.current?.querySelector<HTMLTextAreaElement>(`textarea[data-box="${CSS.escape(first)}"]`) : null;
      box?.scrollIntoView({ block: "center" });
      box?.focus();
    }, 50);
  };

  const askNow = () => whenSent(() => void comment("", t(mineOpen.length === 1 ? "rv.changesAutoOne" : "rv.changesAutoMany").replace("{n}", String(mineOpen.length)), true).then((ok) => ok && setAskedWindow(true)));
  // A draft handed in with parts still as the source has them is not to be reviewed yet, and the app knows which
  // they are: it proposes to send it back, by a touch. Whoever reviewed had to find each part down the draft and
  // write under it that it was missing, and the foot offered only to approve.
  const missing =
    items.filter((item) => item.help && item.state !== "removed" && sourceRows[item.key] && rowPending(item)).length +
    Object.values(pieces.counts).reduce((sum, count) => sum + Math.max(0, count.total - count.done), 0);
  const requestedReturn = Boolean(sentBack && !mine && !byAuthor && askedByMe && handsIn && reviewOpen);
  const directReady = requestedReturn && comments.some(row => row.by.toLowerCase() === me.toLowerCase() &&
    !row.informational && !isBareRequest(row) && (row.resolved || row.proposal)) && !!snapshot && !busy && commentsRead && !open.length && !missing &&
    roundReady && (!helpMode || helpsReady) && (items.length > 0 || articleFiles.length > 0) &&
    !items.some(item => item.state === "empty") && step &&
    approveReturnedDraft(progress, steps, step, me, author, handsIn, runtime?.returned?.sha, snapshot);
  const askFinish = canSendBack && !mine && !open.length && missing > 0;
  const askFinishNow = () => whenSent(() => void comment("", t(missing === 1 ? "rv.missingAutoOne" : "rv.missingAutoMany").replace("{n}", String(missing)), true).then((ok) => ok && setAskedWindow(true)));
  // What counts as read: the last piece was on the screen once (in a second round, the last one that changed). If the
  // whole passage fits, it was on the screen when it opened. A push to read, not a lock.
  const lastKey = lastPieceToSee(readingKeys, roundSha && changedRefs?.length ? readingKeys.filter((key) => changedSet.has(key)) : null);
  // Before the pieces are on the screen nothing is known to be read: the button waits outlined, and asks.
  // Notes and questions: every entry was gone through (or marked as reviewed, which Door43 remembers between visits).
  // A second round counts only what changed.
  const changedEntries = roundSha && changedRefs?.length ? entries.filter((entry) => changedRefs.some((ref) => entryAt(ref)?.id === entry.id)) : [];
  // What changed may be only rows the author removed, which have no entry: then every entry counts, as in a first round.
  const roundEntries = changedEntries.length ? changedEntries : entries;
  const changedVerses = focused && roundSha ? items.filter(item => changedSet.has(item.ref)) : [];
  const unreadVerse = focused && (changedVerses.length ? changedVerses : items).find(item => !seen.has(item.ref));
  const readToEnd = focused ? !unreadVerse : helpMode ? roundEntries.length > 0 && roundEntries.every((entry) => visited.has(entry.id) || reviewedIds.has(entry.id)) : readingKeys.length > 0 && Boolean(lastKey) && seen.has(lastKey!);
  // The helps with something asked: an open comment about them, or (second round) a change since the draft went back.
  const openAtIds = new Set(open.flatMap((row) => (row.ref ? [entryAt(row.ref)?.id ?? ""] : [])).filter(Boolean));
  const group = askedGroup(entries, openAtIds, new Set(changedEntries.map((entry) => entry.id)), keptAsked.current);
  for (const id of openAtIds) keptAsked.current.add(id);
  const filtered = Boolean(onlyAsked) && group.ids.length > 0;
  const inView = shownEntries(entries, group, filtered);
  const lastShown = inView[inView.length - 1];
  // Whoever corrects and whoever checks the correction read the same words: what was asked of the draft.
  const groupLabel = t(mine || roundSha ? "rv.groupAsked" : "rv.groupCommented");
  // What is still asked counts as asked; a help whose comment was resolved counts as gone through.
  // A help the author changed is unseen until it is opened again: what changed is what is to be checked.
  const tally = reviewTally(entries, group.ids.filter((id) => openAtIds.has(id)), new Set([...visited, ...reviewedIds]));
  // The decision is about the whole review, never about the help in view: in helps it is taken on a screen of its own,
  // with all of it counted there. The foot says how the whole stands, and leads there.
  const decidesApart = helpMode && helpsReady && !mine && !stepDone && !approved && !canDeliver && (canApprove || (isNotes && requestedReturn)) && entries.length > 0;
  const summing = finishing && decidesApart;
  const noteFocus = isNotes && decidesApart;
  const notePage = noteFocus && currentEntry?.kind === "help" && !summing;
  const hideChapter = noteFocus && (summing || (notePage && !noteContext));
  const ownRequests = new Set(mineOpen.map(row => entryAt(row.ref)?.id).filter((id): id is string => !!id));
  const noteState = noteProgress(entries.map(e => e.id), reviewedIds, ownRequests, pendingIds);
  const leftNotes = noteState.pending.length;
  const recent = entries.find(e => e.id === recentMark && reviewedIds.has(e.id));
  const undoNote = (entry: HelpEntry) => {
    if (isNotes && editingHere()) return;
    markReviewed(entry, undefined, true);
    goEntry(entry.id);
  };
  const notice = recent ? <div className="focus-notice" role="status">
    <span>{t("focus.note").replace("{n}", String(entries.indexOf(recent) + 1))} · {t("focus.agree")}</span>
    <button type="button" disabled={!!savingMarks || acting} onClick={() => undoNote(recent)}>{t("al.undo")}</button>
  </div> : null;
  // Somebody else left something open: no button, the line says who.
  const othersOpen = open.filter((row) => row.by.toLowerCase() !== me.toLowerCase());
  const openByOthers = !mine && othersOpen.length > 0;
  // Who is still to approve, by name: «falta que apruebe alguien más» left whoever reviewed wondering who, and the
  // author was told the review would end «cuando quien revisa también apruebe» after the reviewer had approved.
  const approvals = (runtime?.approvals ?? []).map((login) => login.toLowerCase());
  const authorPending = Boolean(step?.includeAuthorInApproval && author && !approvals.includes(author.toLowerCase()));
  const reviewersDone = (runtime?.assignees ?? []).filter((login) => approvals.includes(login.toLowerCase()));
  const nameOf = useDoor43Names([draftOwner, author, ...reviewersDone, ...comments.map((row) => row.by)]);
  const othersNamed = [...new Set(othersOpen.map((row) => row.by))].map(nameOf).join(", ");
  // Two people with something open «dejaron» it, not «dejó» (#70).
  const othersPeople = new Set(othersOpen.map((row) => row.by.toLowerCase())).size;


  /** What the person can do now, said in one line next to the button that does it. */
  const status = !step
    ? ""
    : stepDone
      ? t("rv.stepDone")
      : approved
        ? authorPending && !isAuthor
          ? t("rv.youApprovedAuthor").replace("{who}", author ? nameOf(author) : t("rv.theAuthor"))
          : t("rv.youApproved")
        : !unlocked
          ? sentBack
            ? byAuthor
              ? // The author took the draft back: nobody asked for changes, and saying so sent people looking for a request.
                isAuthor
                ? t("rv.correctingOwn")
                : t("rv.authorCorrecting").replace("{who}", author ? nameOf(author) : t("rv.theAuthor"))
              : mine && helpMode && group.ids.length
                ? // Of the whole draft: asked about some helps, not about the one in view.
                  t(isNotes ? "rv.changesForYouNotes" : "rv.changesForYouQuestions").replace("{n}", String(group.ids.length)).replace("{total}", String(entries.length))
                : t(mine ? "rv.changesForYou" : askedByMe ? "rv.youAskedChanges" : "rv.changesPending")
            : mine
              ? t("rv.finishDraftFirst")
              : helpMode
                ? t(isNotes ? "rv.notesProgress" : "rv.questionsProgress").replace("{who}", draftOwner ? nameOf(draftOwner) : t("rv.theAuthor")).replace("{done}", String(helpRowsRead.length - helpRowsMissing.length)).replace("{total}", String(helpRowsRead.length))
                : t("rv.draftNotFinished")
        : canApprove
          ? canAsk
            ? `${t(mineOpen.length === 1 ? "rv.askForOne" : "rv.askForMany").replace("{n}", String(mineOpen.length)).replace("{who}", draftOwner ? nameOf(draftOwner) : t("rv.theAuthor"))}${othersOpen.length ? t(othersPeople > 1 ? "rv.askAlsoMany" : "rv.askAlso").replace("{who}", othersNamed) : ""}`
            : askFinish
              ? t(missing === 1 ? "rv.missingAskOne" : "rv.missingAskMany").replace("{n}", String(missing))
              : openByOthers
                ? t(othersOpen.length === 1 ? "rv.openByOne" : "rv.openByMany").replace("{who}", othersNamed)
            : openSaid || (mine && reviewersDone.length ? t("rv.agreeOwnApproved").replace("{who}", reviewersDone.map(nameOf).join(", ")) : t(mine ? (handsIn ? "rv.agreeOwnHandsIn" : "rv.agreeOwn") : handsIn ? "rv.readThenHandIn" : "rv.readThenApprove").replace("{piece}", t(pieceWord)))
          : canTake
            ? t(runtime?.assignees.length ? "rv.takeOneMore" : "rv.takeFirst")
            : mine
              ? t("rv.waitingReviewers")
              : seated
                ? t("rv.seatedWait")
                : keptOut
                  ? t("rv.keptOut")
                  : t("rv.onlyRead");

  const marked = formattedHelp ? markedMarkdown : markedWords;
  /** A piece of the second round that changed: what it said when the draft went back against what it says now, as the editor box has it. */
  const markedAt = (place: string): React.ReactNode | null => {
    if (!changedSet.has(place)) return null;
    const was = thenAt?.(place);
    const is = textAt?.(place);
    if (!was && !is) return null;
    const second = was?.secondary !== undefined || is?.secondary !== undefined;
    return (
      <>
        {marked(was?.text ?? "", is?.text ?? "")}
        {second ? <>{"\n"}{marked(was?.secondary ?? "", is?.secondary ?? "")}</> : null}
      </>
    );
  };
  /** The dots of a closed piece: it has a conversation; it has something open. */
  const dotsAt = (place: string) => {
    const about = comments.filter((row) => row.ref === place);
    return { talk: about.length > 0, open: about.some((row) => open.includes(row)) };
  };
  // «Ver lo que cambió» is for the first round, and only where the team's text already had words in that piece.
  const showChangesToggle = !roundSha && items.some((item) => item.state === "changed" && (!item.help || rowCorrected(item)));
  // The second round: said once, over the passage, and it leads to the first piece that changed.
  const roundLine =
    roundSha && changedRefs && marker ? (
      <p className="rv-round" data-round={changedRefs.length ? "changed" : "same"}>
        {(() => {
          const who = draftOwner ? nameOf(draftOwner) : t("rv.theAuthor");
          const verses = ctx?.resource === "tpl" || ctx?.resource === "tps";
          if (!changedRefs.length) return t("rv.sinceNone").replace("{who}", who);
          const said = t(`rv.since${verses ? "Verses" : "Pieces"}${changedRefs.length === 1 ? "One" : "Many"}`).replace("{who}", who).replace("{n}", String(changedRefs.length));
          return (
            <button type="button" className="rv-round__link" onClick={() => goToPiece(changedRefs[0]!)}>
              {said}
            </button>
          );
        })()}
      </p>
    ) : null;
  // The draft is compared with the text it translates: that one is shown. The two used to be shown together for
  // every verse, and whoever reviewed could not tell which of them the draft had to say the same as.
  const sources = helpSources;
  const ownSource = sources.find((source) => (ctx?.resource === "tps" ? /ust|gst|tps/i : /ult|glt|tpl/i).test(source.short)) ?? sources[0];
  const versesOf = (verse: number) => {
    const others = sources.filter((source) => source !== ownSource && source.verses[verse]);
    if (!ownSource?.verses[verse] && !others.length) return null;
    return (
      <div className="rv-sources-box">
        <dl className="rv-sources">
          {(support ? [ownSource, ...others] : [ownSource]).map((source) =>
            source?.verses[verse] ? (
              <div key={source.short} data-support={source !== ownSource || undefined}>
                <dt>{source.short}</dt>
                <dd><ScriptureVerse source={source} other={source === ownSource ? otherSource : ownSource} book={book} chapter={range?.chapter ?? ctx?.chapter ?? 0} verse={verse} notes={notes} /></dd>
              </div>
            ) : null,
          )}
        </dl>
        {others.length ? (
          <button type="button" className="se-peek__more" aria-pressed={support} onClick={() => setSupport(!support)}>
            {t(support ? "se.supportHide" : "se.supportShow").replace("{name}", others.map((source) => source.short).join(", "))}
          </button>
        ) : null}
      </div>
    );
  };

  const otherSource = sources.find((source) => source !== ownSource);
  // A note is headed by its phrase in the text under review, braces and all: the UST of a TPS, not the ULT.
  const ownHelpSource = helpSources.find((one) => one.short === ownSource?.short);
  const headingSources = ownHelpSource ? [ownHelpSource, ...helpSources.filter((one) => one !== ownHelpSource)] : helpSources;
  const book = (ctx?.book || "").toUpperCase();
  /** Open a piece and bring it to the top of what scrolls (the next one, from the foot of the one open). */
  const openPiece_ = (item: ReviewItem) => {
    if (editingHere()) return;
    flushSync(() => {
      pieces.setActive(null);
      setOpenItem(placeOf(item));
      if (!wide) setContextOpen(false);
    });
    if (focused) {
      pieces.pane.current?.scrollTo(0, 0);
      pieces.pane.current?.querySelector<HTMLElement>(".rv-position")?.focus({ preventScroll: true });
      return;
    }
    pieces.pane.current?.querySelector(`.rv-item[data-place="${CSS.escape(placeOf(item))}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  useEffect(() => { if (!contextOpen) setChapterOpen(false); }, [contextOpen]);
  const withColumn = !focused && wide && textResource && Boolean(ownSource) && !articleFiles.length && items.some((item) => item.chapter && !item.help);
  const colSource = colRead === "other" && otherSource ? otherSource : ownSource;
  const sourceAt = (verse: number) => colSource?.verses[verse] ? colSource : sources.find((source) => source.verses[verse]);
  const chooseSource = (source: typeof sources[number]) => setColRead(source === ownSource ? "own" : "other");
  const sourceBand = (item: ReviewItem, guide: boolean, verseActions: React.ReactNode) => {
    const source = sourceAt(item.verse);
    if (!source || (withColumn && marker)) return null;
    return (
      <div className="rv-band__src rv-source">
        <ReviewSourceBar label={`${bookLabel(book, language)} ${item.ref}`} selected={source}
          sources={sources.filter((one) => one.verses[item.verse])} onSelect={chooseSource} />
        <ReviewSourceVerse source={source} other={source === ownSource ? otherSource : ownSource}
          book={book} chapter={item.chapter} verse={item.verse} guide={guide} verseActions={verseActions} />
      </div>
    );
  };
  const openVerseItem = items.find((item) => placeOf(item) === openItem && item.chapter && !item.help);
  const chapterSide = Boolean(wide && contextOpen && currentVerse && range && colSource);
  const sourceColumn = () => {
    if ((!withColumn && !chapterSide) || !range || !colSource) return null;
    const verses = chapterSide ? Object.keys(colSource.verses).map(Number).sort((a, b) => a - b) : [];
    if (!chapterSide) for (let verse = range.from; verse <= range.to; verse++) if (sourceAt(verse)) verses.push(verse);
    const active = chapterSide ? currentVerse : openVerseItem;
    const numbered = active && chapterSide && byLine && !verseDraft && canPairReviewLines(
      active, (textAt?.(placeOf(active))?.text ?? active.now).split(/\r?\n/), reviewLineCount(colSource, active.verse),
    );
    return (
      <aside className="rv-col" aria-label={t("rv.sourceOf").replace("{name}", colSource.short)}>
        <div className="rv-col__top">
          <ReviewSourceBar label={chapterSide ? bookLabel(book, language) + " " + range.chapter : passageName} selected={colSource} sources={sources} onSelect={chooseSource} />
        </div>
        <div className="rv-col__text" lang="en">
          {verses.map((verse) => {
            const target = items.find((item) => item.verse === verse && item.chapter && !item.help);
            const inHand = active?.verse === verse;
            const source = sourceAt(verse)!;
            return (
              <div key={verse} className="rv-col__verse" data-v={verse} data-in-hand={inHand || undefined} aria-current={inHand || undefined}>
                {inHand ? <span className="rv-col__hand">{t("rv.reviewingNow")}</span> : null}
                {source !== colSource ? <span className="rv-band__tag">{source.short}</span> : null}
                <ReviewSourceVerse
                  source={source} other={source === ownSource ? otherSource : ownSource}
                  book={book} chapter={range.chapter} verse={verse} guide={inHand && target?.key === guideItem} showNumber defer={!inHand} notes={notes}
                  renderLine={inHand && numbered ? (i, content) => (
                    <div className="rv-source-line" key={i}><b>{t("rv.lineName").replace("{n}", String(i + 1))}</b>{content}</div>
                  ) : undefined}
                  numberControl={target && !inHand ? (
                    <button type="button" className="rv-col__vn" aria-label={t("rv.verseRef").replace("{ref}", target.ref)} onClick={() => openPiece_(target)}>
                      {verse}
                    </button>
                  ) : undefined}
                />
              </div>
            );
          })}
        </div>
      </aside>
    );
  };

  /**
   * What leads on from an entry: «Revisada · siguiente» marks it and opens the next (the last only marks); an entry
   * already reviewed, or not translated, or one this person does not review, just says which one comes next.
   */
  const markFailedEntry = entries.find((entry) => entry.id === markFailed);
  const markFailedLine = markFailedEntry ? t(noteFocus ? "focus.retry" : "rv.markFailed").replace("{name}", positionOf(markFailedEntry)) : "";
  const wayOn = (entry: HelpEntry) => {
    // The next among those gone through: the group, when it is chosen.
    const at = inView.indexOf(entry);
    const after = at >= 0 ? inView[at + 1] : entries[entries.indexOf(entry) + 1];
    const marking = canMark && !reviewedIds.has(entry.id) && !pendingIds.has(entry.id);
    // After the last, the way on is to the end of the whole review.
    const finish = !after && decidesApart && Boolean(decideButtons);
    if (!after && !marking && !finish) return null;
    const nextWord = after ? (after.kind === "intro" ? t("rv.nextIntro") : t(isNotes ? "rv.nextNote" : "rv.nextQuestion").replace("{n}", String(entries.indexOf(after) + 1))) : "";
    const run = () => {
      if (marking) markReviewed(entry, after);
      if (after) {
        if (!marking) goEntry(after.id);
      } else if (finish) openFinish();
    };
    if (isNotes && entry.kind !== "intro" && after) {
      return <WorkStep className="rv-next" label={marking ? t("rv.markAndGo") : nextWord}
        caption={marking ? t("rv.markAndGo") : undefined} onClick={run} />;
    }
    return (
      <button type="button" className="rv-next" data-mark={marking || undefined} onClick={run}>
        {marking ? t(after ? "rv.markReviewed" : finish ? "rv.markReviewedFinish" : "rv.markReviewedLast") : after ? nextWord : t("rv.finishReview")}
      </button>
    );
  };
  /** «Terminar la revisión»: the screen of the whole review, from its top. */
  const openFinish = () => {
    if (isNotes && editingHere()) return;
    setRecentMark("");
    flushSync(() => setFinishing(true));
    pieces.pane.current?.querySelector<HTMLElement>("#rv-sum-title")?.focus({ preventScroll: true });
    if (pieces.pane.current) pieces.pane.current.scrollTop = 0;
  };

  /** One piece of what is reviewed that is not an article shown by its own pieces: a verse, a row of a help, a whole file. */
  // The guide points at one verse: the first that changed, where there is one to read.
  const guideItem = currentVerse?.key ?? (items.find((item) => item.state === "changed") ?? items[0])?.key;
  const itemRow = (item: ReviewItem) => {
    const verseNotes = notesOf(item.verse);
    // What this item's own source calls for. A verse is matched against the English text it translates;
    // a note, a question or an article against its English. Without it, every check that has words.
    const text = ctx?.resource === "tpl" || ctx?.resource === "tps";
    const kind = ctx?.resource === "tps" ? /ust|gst|tps/i : /ult|glt|tpl/i;
    const primary = sources.find((source) => kind.test(source.short)) ?? sources[ctx?.resource === "tps" ? 1 : 0];
    const itemSource = text ? (primary?.flat ?? primary?.verses)?.[item.verse] : english[item.key];
    // What the glossary decided about the words of this verse: found by the word of the original under each.
    const decided = text ? decisionsAt(item.chapter, item.verse, itemSource) : decisionsIn(itemSource);
    const own: { id: string; text: string; texts?: Partial<Record<string, string>>; when?: string[]; by?: string }[] = [
      ...itemChecks(step?.checks ?? [], itemSource),
      ...itemChecks(teamRules ? activeRules(teamRules) : [], itemSource).map((rule) => ({ id: `team-${rule.id}`, text: ruleText(rule, language), when: rule.when, by: rule.by })),
    ];
    // A row of a help is read as what it says, against what the source says: its other columns only place it.
    const help = item.help;
    const source = help ? sourceRows[item.key] : undefined;
    const pending = rowPending(item);
    const who = draftOwner ? nameOf(draftOwner) : t("rv.theAuthor");
    const corrected = rowCorrected(item);
    const firstOfVerse = items.find((other) => other.chapter === item.chapter && other.verse === item.verse)?.key === item.key;
    // What was said about this note. A comment from before names only the verse: it goes once, with the first of them.
    const place = placeOf(item);
    const about = comments.filter((row) => (row.ref === place || (place !== item.ref && firstOfVerse && row.ref === item.ref)) && !(row.proposal && item.state === "removed"));
    const saidByMe = about.some((row) => !row.informational && !row.accepted && !row.resolved && row.by.toLowerCase() === me.toLowerCase());
    // One piece open at a time; one with words written in its box stays open (A1).
    const isOpen = item === currentVerse || openItem === place || Boolean(boxes.get(`v:${item.key}`)?.trim()) || proposalTouched(`v:${item.key}`);
    const openHere = about.filter((row) => open.includes(row)).length;
    const dots = { talk: about.length > 0, open: openHere > 0 };
    // The piece after this one, to go on to from the foot of what is open here.
    const nextItem = items.slice(items.indexOf(item) + 1).find((other) => placeOf(other) !== place);
    // Second round: what changed since the draft went back. First round: what the team's text said, if the toggle is on.
    const round = markedAt(place);
    const teamMarks = showChanges && !roundSha;
    const toggle = (event: React.SyntheticEvent<HTMLElement>) => {
      const row = event.currentTarget.closest("li");
      const top = row?.getBoundingClientRect().top ?? 0;
      flushSync(() => {
        pieces.setActive(null);
        setOpenItem(openItem === place ? null : place);
      });
      if (row && pieces.pane.current) holdAt(pieces.pane.current, row, top);
      // Opened, the text stops being a button: the focus goes to «Cerrar», where the keyboard can close it again.
      if (openItem !== place) row?.querySelector<HTMLButtonElement>(".rv-piece__close")?.focus({ preventScroll: true });
      // Closed, the text is a button again and takes the focus back from «Cerrar», which is gone.
      else if (row) window.setTimeout(() => row.querySelector<HTMLElement>(".rv-piece__read")?.focus({ preventScroll: true }), 0);
    };

    const readText = () => {
      if (help) {
        if (item.state === "removed") return <p className="rv-item__text">{markedMarkdown([help.before, help.beforeSecondary].filter(Boolean).join("\n"), "")}</p>;
        if (pending) {
          // Of a question, the part that was translated is still read; the other is said to be missing.
          return (
            <>
              {help.secondary !== undefined && !partsPending(item).text ? <HelpMarkdownView content={help.text} /> : null}
              <p className="rv-help__none">
                {t(help.secondary === undefined || (partsPending(item).text && partsPending(item).secondary) ? "rv.notTranslated" : partsPending(item).secondary ? "rv.answerUntranslated" : "rv.questionUntranslated").replace("{who}", who)}
              </p>
              {help.secondary && !partsPending(item).secondary ? <HelpMarkdownView content={help.secondary} /> : null}
            </>
          );
        }
        if (round) return <p className="rv-item__text">{round}</p>;
        if (corrected && teamMarks) {
          return (
            <>
              <p className="rv-item__text">{marked(help.before, help.text)}</p>
              {help.secondary !== undefined ? <p className="rv-item__text">{marked(help.beforeSecondary ?? "", help.secondary)}</p> : null}
            </>
          );
        }
        return (
          <>
            <HelpMarkdownView content={help.text} />
            {help.secondary ? <HelpMarkdownView content={help.secondary} /> : null}
          </>
        );
      }
      if (item.state === "empty") return <p className="rv-item__text rv-item__text--none">{t("rv.notWritten")}</p>;
      if (round) return <p className="rv-item__text">{round}</p>;
      if (!item.chapter && !(item.state === "changed" && teamMarks) && item.state !== "removed") {
        // An article is read with its headings and lists; its marks are shown only where words are compared.
        return <HelpMarkdownView className="rv-item__text rv-item__text--article" content={item.now} />;
      }
      return <p className={`rv-item__text${item.chapter ? "" : " rv-item__text--raw"}`}>{item.state === "changed" && teamMarks ? marked(item.before, item.now) : item.state === "removed" ? <del>{item.before}</del> : (item.chapter ? textAt?.(place)?.text : undefined) || item.now}</p>;
    };

    const inlineSource = text && item.chapter && !help && !(withColumn && marker) ? sourceAt(item.verse) : undefined;
    const hintSource = inlineSource ?? primary;
    const checks =
      (own.length || decided.length) && item.state !== "removed" && item.state !== "empty" && !pending ? (
          <Hints compact={!!inlineSource || Boolean(isNotes && help && helpMode)}
            lead={t("sa.mind")}
            context={{
              ref: item.ref,
              source: text && hintSource && (inlineSource || itemSource)
                ? <ReviewSourceVerse source={hintSource} other={hintSource === ownSource ? otherSource : ownSource} book={book} chapter={item.chapter} verse={item.verse} />
                : itemSource,
              sourceName: text ? hintSource?.short : undefined,
              translation: help ? help.text : item.now,
            }}
            lines={[
              ...decided,
              ...own.map((check) => {
                const said = check.texts?.[language] ?? check.text;
                // In an article the check says in which paragraphs of the English it comes up.
                const where = !item.chapter && itemSource ? paragraphsFor(check, itemSource) : [];
                return { id: check.id, by: check.by, text: where.length ? `${said} · ${t(where.length === 1 ? "rv.paragraphOne" : "rv.paragraphMany").replace("{n}", where.join(", "))}` : said };
              }),
            ]}
          />
      ) : null;
    const lines = (textAt?.(place)?.text ?? item.now).split(/\r?\n/);
    const count = inlineSource && focused ? reviewLineCount(inlineSource, item.verse) : 0;
    const paired = focused && canPairReviewLines(item, lines, count);
    const editingVerse = item === currentVerse ? verseDraft : undefined;
    const compare = paired && byLine && !editingVerse;
    const lineName = (i: number) => t("rv.lineName").replace("{n}", String(i + 1));
    const lineKey = (i: number) => `line:${i}:${item.key}`;
    const lineComment = (i: number) => {
      const key = lineKey(i);
      if (!boxes.has(key)) return null;
      const quote = `${lineName(i)} · «${lines[i]}»`;
      return (
        <div key={key} className="rv-line-comment">
          <strong>{quote}</strong>
          <Composer focus busy={acting} box={key} text={boxes.get(key)}
            onText={value => setBoxText(key, value)}
            placeholder={t("rv.commentOn").replace("{ref}", lineName(i))}
            cancel={{ label: t("rv.cancelEdit"), run: () => closeBox(key) }}
            actions={[{ label: t("rv.comment"), primary: true,
              run: value => comment(place, `${quote}\n${value}`, false, key) }]} />
        </div>
      );
    };
    const renderLine = (i: number, sourceText: React.ReactNode) => (
      <section key={i} className="rv-line">
        <div className="rv-line-head">
          <h2>{lineName(i)}</h2>
          {!boxes.has(lineKey(i)) ? (
            <button type="button" aria-label={t("rv.onLine").replace("{n}", String(i + 1))} onClick={() => {
              const key = lineKey(i);
              openBox(key);
              requestAnimationFrame(() => {
                const box = pieces.pane.current?.querySelector<HTMLTextAreaElement>(`textarea[data-box="${CSS.escape(key)}"]`);
                box?.closest(".rv-line-comment")?.scrollIntoView({ block: "center" });
              });
            }}>
              <MessageSquare size={16} aria-hidden /> {t("rv.notQuite")}
            </button>
          ) : null}
        </div>
        <div className="rv-line-pair">
          {!chapterSide && <div><b>{inlineSource?.short}</b>{sourceText}</div>}
          <div><b>{ctx?.resource.toUpperCase()}</b><p>{lines[i]}</p></div>
        </div>
        {lineComment(i)}
      </section>
    );
    const draft = editingVerse ? (
      <VerseProposalEditor box={verseBox} draft={editingVerse} busy={acting}
        onChange={value => setProposal(verseBox, value)} />
    ) : (
      <div className="rv-focus-draft">
        <h2>{t("rv.draftName").replace("{name}", ctx?.resource.toUpperCase() ?? "")}</h2>
        {readText()}
      </div>
    );
    const sourceVerse = focused && inlineSource ? (
      <ReviewSourceVerse source={inlineSource} other={inlineSource === ownSource ? otherSource : ownSource}
        book={book} chapter={item.chapter} verse={item.verse} guide verseActions={checks}
        renderLine={compare ? renderLine : undefined} />
    ) : null;
    const separateChecks = !inlineSource && checks ? <div className="rv-checks">{checks}</div> : null;

    if (help && helpMode) {
      const entry = entries.find((row) => row.id === item.key);
      const reviewed = reviewedIds.has(item.key);
      const prior = isNotes && entry ? inView[inView.indexOf(entry) - 1] : undefined;
      const translation = (
        <div className="rv-help__part rv-help__part--draft">
          <p className="rv-help__label">{t("rv.helpOf").replace("{who}", who)}</p>
          <div className="rv-help__es" lang={ctx?.lang || undefined}>
            {readText()}
          </div>
        </div>
      );
      const actionKey = "v:" + item.key;
      const actions = (
          <div className="rv-say" data-slot="not-quite">
            {sayUnder({
              key: `v:${item.key}`,
              ref: place,
              initial: item.state === "removed" || item.state === "empty" || pending ? undefined : textAt?.(place),
              placeholder: t("rv.commentOn").replace("{ref}", item.ref),
              guide: item.key === guideItem,
              note: isNotes && entry ? {
                title: t("rv.sumNote").replace("{ref}", bookLabel(book, language) + " " + entry.ref).replace("{n}", String(entries.indexOf(entry) + 1)),
                original: source?.text ?? "", more: noteFocus && about.length > 0,
              } : undefined,
              previous: !noteFocus && prior ? <WorkStep back label={t("rv.previousShort")} onClick={() => goEntry(prior.id)} /> : null,
              next: !noteFocus && entry ? wayOn(entry) : null,
            })}
          </div>
      );
      const thread = commentList(about, `v:${item.key}`, (row) => commentRow(row, itemSource, { chapter: item.chapter, verse: item.verse, text }));
      const agreeNote = () => {
        if (isNotes && editingHere()) return;
        if (!entry || !canMark || savingMarks || acting) return;
        markReviewed(entry);
        const next = inView[inView.indexOf(entry) + 1];
        if (next && leftNotes > 1) goEntry(next.id);
        else openFinish();
        setRecentMark(entry.id);
      };
      const chapterAction = isNotes && helpColumn && range ? (
        <button type="button" className="review-chapter" aria-controls="rv-chapter" onClick={() => setPane("chapter")}>
          <BookOpen size={16} aria-hidden />{t("hs.tabChapter").replace("{n}", String(range.chapter))}
        </button>
      ) : null;
      const citation = item.chapter && item.verse ? <NoteQuote chapterAction={chapterAction} reader={isNotes} sources={helpSources} book={book} chapter={item.chapter} verse={item.verse} quote={isNotes ? (help.quote ?? "") : ""} occurrence={help.occurrence ?? 1} verseOnly={!isNotes} noVerse={helpColumn} /> : null;
      const original = (
        <>
          {!isNotes && citation}
          {source ? (
            <>
              <div className="rv-help__part">
                {!isNotes && <p className="rv-help__label">{t("rv.helpEnQuestion")}</p>}
                <div className="rv-help__en" lang="en">
                  <HelpMarkdownView content={source.text} />
                </div>
              </div>
              {source.secondary ? (
                <div className="rv-help__part">
                  <p className="rv-help__label">{t("rv.helpEnAnswer")}</p>
                  <div className="rv-help__en" lang="en">
                    <HelpMarkdownView content={source.secondary} />
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
        </>
      );
      return (
        <li key={item.key} className="rv-item rv-piece rv-one" data-note-review={isNotes || undefined} data-guide={item.key === guideItem ? "rv-item" : undefined} data-piece="" data-ref={item.ref} data-place={place} data-row={item.key} data-state={pending ? "same" : item.state} data-open="true" data-changed={round ? "true" : undefined}>
          {isNotes ? (
            <>
              {(!noteFocus || noteContext) && (citation ?? chapterAction)}
              <div className="review-pair" data-guide={notePage ? "note-pair" : undefined}>
                {noteFocus && source && <WorkSource title={t("fa.note")} tools={separateChecks}>{original}</WorkSource>}
                {translation}
                <NoteReviewThread count={about.length}>{thread}</NoteReviewThread>
                {noteFocus && entry && !pending && <div className="focus-choice">
                  {actions}
                  {canMark && !ownRequests.has(entry.id) && (reviewed ?
                    <button type="button" disabled={acting || !!savingMarks} onClick={() => undoNote(entry)}>
                      <Check size={16} aria-hidden /> {t("focus.agree")} · {t("al.undo")}
                    </button> :
                    <Button type="button" disabled={acting || !!savingMarks} onClick={agreeNote}>
                      <Check size={16} aria-hidden />{t("focus.agree")}
                    </Button>)}
                </div>}
                {!noteFocus && <WorkSource title={t("rv.helpEnNote")} tools={separateChecks}>{original}</WorkSource>}
                {noteFocus && !source && separateChecks}
              </div>
            </>
          ) : <div className="rv-one__group">{original}</div>}
          <div className="rv-one__group">
            {!isNotes && translation}
            {/* Said by a touch: there is nothing else to say about a note nobody translated. */}
            {pending && !mine && !saidByMe ? (
              <button type="button" className="rv-help__say" disabled={acting} onClick={() => comment(place, t("rv.missingSaid"))}>
                {t("rv.sayMissing")}
              </button>
            ) : null}
            {/* What the translator left said about this help while she wrote it: read here, answered with «Comentar» below. */}
            {session && ctx?.pmOrg && ctx.projectId ? (
              <HelpMessages key={item.key} session={session} pmOrg={ctx.pmOrg} lang={ctx.lang} projectId={ctx.projectId} book={book} chapter={item.chapter ?? ctx.chapter} verse={item.verse ?? 0} about={helpMessageAbout(ctx.resource, { id: item.key })} resource={ctx.resource} taskName={ctx.taskName} lede={t(isNotes ? "hm.ledeAboutNote" : "hm.ledeAboutQuestion")} showForm={false} />
            ) : null}
            {reviewed && !noteFocus ? (
              <p className="rv-help__done">
                <Check size={14} aria-hidden /> {t("rv.reviewedDone")}
              </p>
            ) : null}
            {!isNotes && separateChecks}
          </div>
          {!isNotes && thread}
          {noteFocus ? (pending ? actions : null) : isNotes && reviewBar && !boxes.has(actionKey) && !proposals.has(actionKey)
            ? createPortal(actions, reviewBar) : actions}
          {markFailed === item.key ? <p className="rv-help__error">{markFailedLine}</p> : null}
        </li>
      );
    }

    const thread = isOpen ? commentList(about, `v:${item.key}`, (row) => commentRow(row, itemSource, { chapter: item.chapter, verse: item.verse, text })) : null;
    const commentAction = isOpen && !editingVerse ? (
      <div className="rv-say" data-slot="not-quite">
        {sayUnder({
          key: `v:${item.key}`,
          ref: place,
          initial: item.state === "removed" || item.state === "empty" || pending ? undefined : textAt?.(place),
          placeholder: t("rv.commentOn").replace("{ref}", item.ref),
          guide: item.key === guideItem,
          more: focused && about.length > 0,
          label: compare ? t("rv.commentVerse") : undefined,
          next: !focused && nextItem ? (
            <button type="button" className="rv-next"
              onClick={() => openPiece_(nextItem)}>
              {t(text ? "rv.nextVerse" : "rv.nextPiece").replace("{ref}", text ? String(nextItem.verse) : nextItem.ref)}
            </button>
          ) : null,
        })}
      </div>
    ) : null;
    return (
      <li key={item.key} className="rv-item rv-piece" data-guide={item.key === guideItem ? "rv-item" : undefined} data-piece="" data-ref={item.ref} data-place={place} data-row={help ? item.key : undefined} data-state={pending ? "same" : item.state} data-open={isOpen ? "true" : undefined} data-changed={round ? "true" : undefined}>
        {/* Closed, a piece is its place and its text: touching it opens what goes with it, under. Not a <button>: the
            text is blocks (paragraphs, an article), which a button may not hold (#70). */}
        {isOpen && !focused ? (
          <div className="rv-piece__head">
            <span className="rv-piece__name">{text ? t("rv.verseRef").replace("{ref}", item.ref) : item.ref}</span>
            {/* Held open by words written in its box, a piece closes once they are sent or cancelled. */}
            {openItem === place && !boxes.get(`v:${item.key}`)?.trim() && !proposalTouched(`v:${item.key}`) ? (
              <button type="button" className="rv-piece__close" onClick={toggle}>
                {t("fa.close")}
              </button>
            ) : null}
          </div>
        ) : null}
        {/* Open, the text is only read (and its words can be selected): «Cerrar» over it closes it. */}
        {!focused ? <div
          role={isOpen ? undefined : "button"}
          tabIndex={isOpen ? undefined : 0}
          className="rv-piece__read"
          aria-expanded={isOpen ? undefined : false}
          onClick={isOpen ? undefined : toggle}
          onKeyDown={(event) => {
            if (isOpen || event.repeat || event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
            event.preventDefault();
            toggle(event);
          }}
        >
          {isOpen ? null : <span className="rv-piece__ref">{text ? item.verse : item.ref}</span>}
          <div className="rv-piece__text">{readText()}</div>
          {/* Closed, the end of the piece says with words what is inside: its notes, what was said, what is open. */}
          {!isOpen && ((text && !help && verseNotes.length) || about.length) ? (
            <p className="rv-piece__meta">
              {text && !help && verseNotes.length ? (
                <span>
                  {t("fa.verseNotes")} {verseNotes.length}
                </span>
              ) : null}
              {about.length ? <span>{t(about.length === 1 ? "rv.metaCommentsOne" : "rv.metaCommentsMany").replace("{n}", String(about.length))}</span> : null}
              {dots.open ? <span className="rv-piece__open">{t(openHere === 1 ? "rv.metaOpenOne" : "rv.metaOpenMany").replace("{n}", String(openHere))}</span> : null}
            </p>
          ) : null}
        </div> : null}
        {isOpen ? (
          <div className="rv-piece__more" data-draft-review={(text && !help) || undefined}
            data-verse-view={focused && !editingVerse && inlineSource ? compare ? "lines" : "whole" : undefined}>
            {focused && !editingVerse && inlineSource && <>
              <div className="rv-compare-bar" data-guide="rv-compare">
                {chapterSide ? checks : <ReviewSourceBar label="" selected={inlineSource} sources={sources.filter(one => one.verses[item.verse])} onSelect={chooseSource} />}
                {paired ? (
                  <div className="rv-source__switch" role="group" aria-label={t("rv.compareMode")}>
                    <button type="button" aria-pressed={!compare} onClick={() => setByLine(false)}>{t("rv.whole")}</button>
                    <button type="button" aria-pressed={compare} onClick={() => setByLine(true)}>{t("rv.byLine")}</button>
                  </div>
                ) : null}
              </div>
              {!paired && Math.max(count, lines.length) > 1 ? <p className="rv-unpaired">{t("rv.noPair")}</p> : null}
            </>}
            <div className="rv-band">
            {chapterSide && inlineSource ? (
              editingVerse ? draft : compare ? <div className="rv-lines">{lines.map((_, i) => renderLine(i, null))}</div> : null
            ) : editingVerse && inlineSource ? (
              <div className="rv-whole">
                {draft}
                <VerseProposalSource selected={inlineSource} sources={sources.filter(one => one.verses[item.verse])} onSelect={chooseSource}>
                  {sourceVerse}
                </VerseProposalSource>
              </div>
            ) : focused && inlineSource ? (
              <>
                <div className={compare ? "rv-lines" : "rv-whole"}>
                  <div className="rv-source">
                    {compare ? null : <h2>{t("rv.focusSource").replace("{name}", inlineSource.short)}</h2>}
                    {sourceVerse}
                  </div>
                </div>
              </>
            ) : focused ? (editingVerse ? draft : null) : text && item.chapter ? (
              sourceBand(item, item.key === guideItem, inlineSource && checks)
            ) : (
              versesOf(item.verse)
            )}
            {/* Under a note the notes of its verse would be itself and its neighbours again; a verse reads its own one at a time, in the band. */}
            {verseNotes.length && help?.quote === undefined && !(text && item.chapter ? sourceAt(item.verse) : ownSource?.verses[item.verse]) ? (
              <details className="rv-notes">
                <summary data-guide={text && item.key === guideItem ? "rv-notes" : undefined}>{t(verseNotes.length === 1 ? "rv.notesOne" : "rv.notesMany").replace("{n}", String(verseNotes.length))}</summary>
                <ul className="fam-notes">
                  {verseNotes.map((note) => (
                    <li key={note.id}>
                      {noteHeading(headingSources, book, item.chapter, note) ? <p className="fam-notes__quote">{noteHeading(headingSources, book, item.chapter, note)}</p> : null}
                      {note.body && note.body !== note.title ? (
                        <div className="fam-notes__body">
                          <HelpMarkdownView content={note.body} />
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            {separateChecks}
            </div>
            {focused && !editingVerse ? (
              <div className="review-pair rv-verse-discussion">
                {!compare || round || (teamMarks && item.state === "changed") ? draft : null}
                {!compare && lines.map((_, i) => lineComment(i))}
                <NoteReviewThread count={about.length}>{thread}</NoteReviewThread>
                {commentAction}
              </div>
            ) : <>
              {thread}
              {editingVerse ? (
                <div className="rv-say rv-edit-actions">
                  <VerseProposalActions draft={editingVerse} busy={acting}
                    onCancel={() => closeProposal(verseBox)}
                    onSend={() => void propose(verseBox, place, editingVerse.over, editingVerse.words, editingVerse.why?.trim() || undefined)} />
                </div>
              ) : commentAction}
            </>}
          </div>
        ) : null}
      </li>
    );
  };

  // An article: the files that can be read piece by piece, each piece against its source.
  const byPieces = (file: ArticleFile & { text: string }) => Boolean(english[file.filename]) && rowsPossible(english[file.filename]!, file.text);
  const inPieces = articleFiles.filter(byPieces).map((file) => file.filename);
  const introByPieces = (intro: IntroItem & { source: string }) => Boolean(intro.source) && rowsPossible(intro.source, intro.now);
  /** What is read piece by piece, as it follows on the screen: the introductions of a draft of notes, the files of an article. */
  const longIds = [...intros.filter(introByPieces).map((intro) => intro.key), ...inPieces];
  const pieceRefs = new Set([
    ...articleFiles.filter(byPieces).flatMap((file) => Array.from({ length: pieces.counts[file.filename]?.count ?? 0 }, (_, index) => pieceRef(file.filename, index))),
    ...intros.filter(introByPieces).flatMap((intro) => Array.from({ length: pieces.counts[intro.key]?.count ?? 0 }, (_, index) => introPieceRef(intro.chapter, index))),
  ]);
  const piecesDone = inPieces.reduce((sum, id) => sum + (pieces.counts[id]?.done ?? 0), 0);
  const piecesTotal = inPieces.reduce((sum, id) => sum + (pieces.counts[id]?.total ?? 0), 0);
  // What is said about a piece is shown with the piece; the rest is about the whole draft.
  // A proposal about a row that is no longer in the draft has no piece to be read under: it goes here, with its place.
  const general = comments.filter(row => !isBareRequest(row)).filter((row) => !row.ref || !(items.some((item) => (item.ref === row.ref || placeOf(item) === row.ref) && !(row.proposal && item.state === "removed")) || pieceRefs.has(row.ref)));
  const openPiece = currentVerse?.ref ?? (openItem || pieces.active ? (placeInView() ?? null) : null);

  // Whoever comes to review finds the first piece open: where to start, and how the rest is opened.
  useEffect(() => {
    if (helpMode || firstOpened.current || !longIds.length || longIds.some((id) => !pieces.counts[id])) return;
    firstOpened.current = true;
    // Opened from a comment about a paragraph (the conversation): that paragraph is the one found open.
    const named = (id: string, refOf: (index: number) => string) => {
      const index = ctx?.focus ? Array.from({ length: pieces.counts[id]?.count ?? 0 }, (_, at) => refOf(at)).indexOf(ctx.focus) : -1;
      return index >= 0 ? { id, index } : null;
    };
    const focused =
      articleFiles.filter(byPieces).map((file) => named(file.filename, (index) => pieceRef(file.filename, index))).find(Boolean) ??
      intros.filter(introByPieces).map((intro) => named(intro.key, (index) => introPieceRef(intro.chapter, index))).find(Boolean);
    const first = longIds.find((id) => pieces.counts[id]!.count > 0);
    if (focused) pieces.show(focused.id, focused.index);
    else if (first) pieces.show(first, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pieces.counts, longIds.join("|")]);

  // «Tienes 2 comentarios sin resolver» was said at the foot of thirty screens of notes, with the two of them
  // somewhere in between: the foot leads to each in turn. One about a note or a verse is brought to the top; one about
  // a paragraph of an article or of an introduction opens that paragraph; one about the whole draft is at the end.
  const openAt = useRef(-1);
  /** A paragraph of an introduction: with notes and questions its entry is the one shown first. */
  const showIntro = (key: string, index: number) => {
    if (helpMode) {
      setEntryId(key);
      setOpenItem(null);
    }
    pieces.show(key, index);
  };
  /** Open the verse or row that holds what is said at `ref` (its comments are drawn only inside the open piece). */
  const openItemAt = (ref: string) => {
    if (helpMode) {
      const entry = entryAt(ref);
      if (entry) goEntry(entry.id);
      return;
    }
    if (focused && !wide) setContextOpen(false);
    const item = items.find((other) => placeOf(other) === ref) ?? items.find((other) => other.ref === ref);
    if (!item) return;
    flushSync(() => {
      pieces.setActive(null);
      setOpenItem(placeOf(item));
    });
  };
  /** Bring a comment to the middle of the part that scrolls, so the foot does not cover it. */
  const scrollClearOfFoot = (element: Element) => element.scrollIntoView({ block: "center", behavior: "smooth" });
  const toOpenComment = () => {
    if (editingHere()) return;
    if (!open.length) return;
    openAt.current = (openAt.current + 1) % open.length;
    const row = open[openAt.current]!;
    const pane = pieces.pane.current;
    const shown = pane?.querySelector(`.rv-comment[data-comment="${row.id}"]`);
    if (shown) return scrollClearOfFoot(shown);
    // A comment is kept under a piece's place, or under the verse of a help row (drawn under that row).
    if (row.ref && (focused ? items.some(item => item.ref === row.ref) : helpMode ? entryAt(row.ref)?.kind === "help" : pane?.querySelector(`.rv-item[data-place="${CSS.escape(row.ref)}"], .rv-item[data-ref="${CSS.escape(row.ref)}"]`))) {
      // A closed verse or row: open it, and reach the comment once it is drawn.
      openItemAt(row.ref);
      const reach = (tries: number) =>
        requestAnimationFrame(() => {
          const drawn = pane?.querySelector(`.rv-comment[data-comment="${row.id}"]`);
          if (drawn) scrollClearOfFoot(drawn);
          else if (tries > 0) reach(tries - 1);
        });
      return void reach(10);
    }
    const at = (id: string, refOf: (index: number) => string) => Array.from({ length: pieces.counts[id]?.count ?? 0 }, (_, index) => refOf(index)).indexOf(row.ref);
    for (const file of articleFiles.filter(byPieces)) {
      const index = at(file.filename, (i) => pieceRef(file.filename, i));
      if (index >= 0) return pieces.show(file.filename, index);
    }
    for (const intro of intros.filter(introByPieces)) {
      const index = at(intro.key, (i) => introPieceRef(intro.chapter, i));
      if (index >= 0) return showIntro(intro.key, index);
    }
    if (helpMode) {
      const last = entries[entries.length - 1];
      if (last) goEntry(last.id);
      return void requestAnimationFrame(() => pane?.querySelector(".rv-general")?.scrollIntoView({ block: "start", behavior: "smooth" }));
    }
    pane?.querySelector(".rv-general")?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  /** Bring a piece to the screen by its place: a verse or a row is scrolled to, a paragraph is opened. */
  const goToPiece = (ref: string) => {
    const target = focused && items.find(item => item.ref === ref);
    if (target) return openPiece_(target);
    const pane = pieces.pane.current;
    const entry = helpMode ? entryAt(ref) : undefined;
    if (entry?.kind === "help") return goEntry(entry.id);
    const row = pane?.querySelector(`.rv-item[data-place="${CSS.escape(ref)}"]`);
    if (row) return row.scrollIntoView({ block: "start", behavior: "smooth" });
    const at = (id: string, refOf: (index: number) => string) => Array.from({ length: pieces.counts[id]?.count ?? 0 }, (_, index) => refOf(index)).indexOf(ref);
    for (const file of articleFiles.filter(byPieces)) {
      const index = at(file.filename, (i) => pieceRef(file.filename, i));
      if (index >= 0) return pieces.show(file.filename, index);
    }
    for (const intro of intros.filter(introByPieces)) {
      const index = at(intro.key, (i) => introPieceRef(intro.chapter, i));
      if (index >= 0) return showIntro(intro.key, index);
    }
  };

  // What was on the screen, at some moment, inside the part that scrolls (not the window): the foot counts it as read.
  useEffect(() => {
    const root = pieces.pane.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(
      (entries) => {
        const now = entries.filter((entry) => entry.isIntersecting).map((entry) => (entry.target as HTMLElement).dataset.place);
        const places = now.filter((place): place is string => Boolean(place));
        if (places.length) setSeen((prev) => (places.every((place) => prev.has(place)) ? prev : new Set([...prev, ...places])));
      },
      { root },
    );
    const found = Array.from(root.querySelectorAll<HTMLElement>("[data-piece][data-place]"));
    found.forEach((element) => watch.observe(element));
    const keys = focused ? items.map(placeOf) : [...new Set(found.map((element) => element.dataset.place!))];
    setReadingKeys((prev) => (prev.length === keys.length && prev.every((key, at) => key === keys[at]) ? prev : keys));
    return () => watch.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, intros, articleFiles, pieces.counts, pieces.active, openItem, busy, marker, sourcesRead, focused]);

  // Once a piece was opened, the line over the passage that says how has done its work. The column of the source
  // brings the verse in hand into view; it never moves the draft.
  useEffect(() => {
    if (!openItem) return;
    setEverOpened(true);
    const verse = items.find((item) => placeOf(item) === openItem)?.verse;
    if (verse && !helpMode) document.querySelector(`.rv-col [data-v="${verse}"]`)?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openItem, withColumn]);
  useEffect(() => {
    if (!chapterSide) return;
    const verse = document.querySelector<HTMLElement>(".rv-split[data-sidebar] .rv-col__verse[data-in-hand]");
    const scroll = verse?.parentElement;
    if (verse && scroll) scroll.scrollTop += verse.getBoundingClientRect().top - scroll.getBoundingClientRect().top - scroll.clientHeight * .2;
  }, [chapterSide, currentVerse?.verse, colSource, byLine]);

  // Opened from a comment about a verse: its row is brought to the top.
  const rowFocused = useRef(false);
  useEffect(() => {
    if (focused || helpMode || rowFocused.current || busy || !ctx?.focus || !items.length || !commentsRead) return;
    const find = () => pieces.pane.current?.querySelector(`.rv-item[data-place="${CSS.escape(ctx.focus!)}"]`) ?? pieces.pane.current?.querySelector(`.rv-item[data-ref="${CSS.escape(ctx.focus!)}"]`);
    if (!find()) return;
    rowFocused.current = true;
    // A comment of a closed piece is drawn only when the piece is open: open it, then scroll.
    if (comments.some((comment) => comment.ref === ctx.focus)) openItemAt(ctx.focus);
    find()?.scrollIntoView({ block: "start" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, busy, ctx?.focus, comments, commentsRead]);

  /** What goes with the piece being read: what its source calls for, the comments about it, and a box to add one. */
  const underPiece = (ref: string, source: string, pending: boolean) => {
    const about = comments.filter((row) => row.ref === ref);
    const own: { id: string; text: string; texts?: Partial<Record<string, string>>; by?: string }[] = pending
      ? []
      : [...itemChecks(step?.checks ?? [], source), ...itemChecks(teamRules ? activeRules(teamRules) : [], source).map((rule) => ({ id: `team-${rule.id}`, text: ruleText(rule, language), by: rule.by }))];
    const decidedHere = pending ? [] : decisionsIn(source);
    return (
      <>
        {own.length || decidedHere.length ? (
          <div className="rv-checks">
            <Hints lead={t("sa.mind")} lines={[...decidedHere, ...own.map((check) => ({ id: check.id, by: check.by, text: check.texts?.[language] ?? check.text }))]} />
          </div>
        ) : null}
        {commentList(about, `p:${ref}`, (row) => commentRow(row, source, { text: false }))}
        {/* «Comentar»: other words for this paragraph, or a comment. */}
        <div className="rv-say" data-slot="not-quite">
          {sayUnder({ key: `p:${ref}`, ref, initial: pending ? undefined : textAt?.(ref), placeholder: t("rv.commentPiece") })}
        </div>
      </>
    );
  };

  // The foot is fixed only while there is something to decide in it: one short line and its button. Otherwise what
  // the person can do now is said over the passage, and nothing stays fixed.
  const fixButton = canCorrect ? (
    // What a reviewer says is usually answered by correcting: the author does not wait to be sent back.
    // While something is open it is the one thing to do, and leads to the first place that is open.
    <Button type="button" variant={isAuthor && open.length ? "default" : "outline"} disabled={acting} data-fix-draft onClick={() => whenSent(() => void correct(firstOpenPlace), true)}>
      {t("rv.correct")}
    </Button>
  ) : sentBack && isAuthor && issue ? (
    <Button type="button" disabled={acting} data-fix-draft onClick={() => whenSent(() => void act(() => openDraft(issue, firstOpenPlace)), true)}>
      {t("rv.openDraft")}
    </Button>
  ) : null;
  const returnAction = directReady ? (
    <Button type="button" variant={noteFocus ? "default" : "outline"} disabled={acting} onClick={() => whenSent(() => setConfirmReturn(true), true)}>
      {t(noteFocus ? "rv.returnApprove" : "rv.reviewDelivery")}
    </Button>
  ) : null;
  const decideButtons = requestedReturn ? (isNotes ? null : returnAction) : canDeliver ? (
    <>
      <Button type="button" disabled={acting} onClick={() => whenSent(deliver, true)}>
        {t("rv.deliver")}
      </Button>
      <Button type="button" variant="ghost" className="tool-foot__back" onClick={() => whenSent(onClose, true)}>
        {backWord(t)}
      </Button>
    </>
  ) : stepDone || approved ? null : canApprove && canAsk && !askFinish ? (
    <Button type="button" disabled={acting} onClick={askNow}>
      {acting ? t("wf.saving") : helpMode ? t("rv.askChangesTo").replace("{who}", draftOwner ? nameOf(draftOwner) : t("rv.theAuthor")) : t("rv.askChanges")}
    </Button>
  ) : canApprove && askFinish ? (
    <>
      {/* Something the app takes for untranslated may be right as it is (a name): approving stays possible. */}
      <Button type="button" variant="outline" disabled={acting} onClick={() => whenSent(() => void approve())}>
        {t("rv.approveAnyway")}
      </Button>
      <Button type="button" disabled={acting} onClick={askFinishNow}>
        {acting ? t("wf.saving") : t("rv.askFinish")}
      </Button>
    </>
  ) : canApprove ? (
    mine ? (
      // Nothing open: «Para mí está bien». With something open it is not offered, not even off: the way on is
      // «Corregir mi borrador». Under the rule the reviewer's approval hands the work in: her word is not asked. Work a
      // reviewer approved before the rule still waits for it, and keeps the button.
      open.length > 0 || (handsIn && !reviewersDone.length) ? null : (
        <Button type="button" disabled={acting} onClick={() => whenSent(() => void approve())}>
          <Check size={16} aria-hidden /> {acting ? t("wf.saving") : t("rv.agree")}
        </Button>
      )
    ) : openByOthers ? null : (
      // With a border until the last piece was seen; touching it then asks, it does not block.
      // Helps: on the screen of the whole review, which already says what was not seen. Elsewhere, with a border until
      // the last piece was seen; touching it then asks, it does not block.
      <Button type="button" variant={readToEnd || decidesApart ? "default" : "outline"} disabled={acting} data-read={readToEnd} onClick={() => (readToEnd || decidesApart ? whenSent(() => void approve()) : setAgreeAsk(true))}>
        <Check size={16} aria-hidden /> {acting ? t("wf.saving") : helpMode ? t(isNotes ? "rv.agreeAllNotes" : "rv.agreeAllQuestions").replace("{n}", String(entries.length)) : t("rv.iAgree")}
      </Button>
    )
  ) : canTake ? (
    <Button type="button" disabled={acting} onClick={() => void take()}>
      {acting ? t("wf.saving") : t("rv.take")}
    </Button>
  ) : null;
  /** The helps asked about, or all of them: going to the group leaves the help in view only if it is one of them. */
  const chooseGroup = (only: boolean) => {
    if (isNotes && editingHere()) return;
    if (!only) return setOnlyAsked(false);
    const among = entries.filter((entry) => group.ids.includes(entry.id));
    flushSync(() => setOnlyAsked(true));
    if (!among.some((entry) => entry.id === currentId)) goEntry((among.find((entry) => !reviewedIds.has(entry.id)) ?? among[0])!.id);
  };
  /** What was asked about a help, in the words of its first open comment (the person's own first). */
  const askedWords = (id: string) => {
    const rows = open.filter((row) => row.ref && entryAt(row.ref)?.id === id);
    const row = rows.find((other) => other.by.toLowerCase() === me.toLowerCase()) ?? rows[0];
    return row ? commentWords(row).words.split("\n").find((line) => line.trim())?.trim() ?? "" : "";
  };
  const whoWrote = draftOwner ? nameOf(draftOwner) : t("rv.theAuthor");
  const generalOpen = general.filter((row) => open.includes(row));
  /** What is said of a help in the group with nothing open: its comment was resolved, or it changed unasked. */
  const resolvedAt = new Set(comments.filter((row) => row.resolved && row.ref).map((row) => entryAt(row.ref)?.id ?? ""));
  const notedOf = (id: string) => (!group.alsoChanged.has(id) ? "" : resolvedAt.has(id) ? t("rv.sumResolved") : t("rv.listAlsoChanged").replace("{who}", whoWrote));
  /** To what was said about the whole passage: it waits under the last help gone through. */
  const toGeneral = () => {
    if (lastShown) goEntry(lastShown.id);
    requestAnimationFrame(() => pieces.pane.current?.querySelector(".rv-general")?.scrollIntoView({ block: "start" }));
  };
  /** A help as the end of the review names it: where it is and its number, the same in every list. */
  const sumName = (entry: HelpEntry) =>
    entry.kind === "intro" ? entryName(entry) : t(isNotes ? "rv.sumNote" : "rv.sumQuestion").replace("{ref}", `${bookLabel((ctx?.book || "").toUpperCase(), language)} ${entry.ref}`.trim()).replace("{n}", String(entries.indexOf(entry) + 1));
  const sumEntry = (entry: HelpEntry, said: string) => (
    <li key={entry.id}>
      <button type="button" className="rv-sum__it" onClick={() => goEntry(entry.id)}>
        <span className="rv-sum__ref">{sumName(entry)}</span>
        {said ? <span className="rv-sum__said">{said}</span> : null}
      </button>
    </li>
  );
  // The whole review, and the decision about it: what is decided here is the whole draft, never one help.
  const messages = new Map<string, string[]>();
  if (summing && noteFocus) for (const row of comments) {
    const id = row.ref && entryAt(row.ref)?.id;
    if (!id || row.resolved || open.includes(row)) continue;
    const preview = row.proposal?.words.text ?? commentWords(row).words.replace(/^> [^\n]+\n+/, "").replace(/<!--ip-quote:[^]*$/, "").trim();
    messages.set(id, [...(messages.get(id) ?? []), preview]);
  }
  const outcome = t(canAsk || askFinish ? "focus.request" : "focus.yes").replace("{who}", whoWrote);
  const showReceipt = (title: string) => {
    const individual: string[] = [], batch: string[] = [], missing: string[] = [];
    for (const entry of entries) {
      if (ownRequests.has(entry.id)) individual.push(sumName(entry) + " · " + t("focus.changes"));
      else if (pendingIds.has(entry.id)) missing.push(sumName(entry));
      else (noteState.bulk.has(entry.id) ? batch : individual).push(sumName(entry));
    }
    setReceipt({ title, individual, batch, missing });
  };
  const sendNotes = (changes: boolean) => whenSent(() => {
    if (changes) {
      const message = askFinish
        ? t(missing === 1 ? "rv.missingAutoOne" : "rv.missingAutoMany").replace("{n}", String(missing))
        : t(mineOpen.length === 1 ? "rv.changesAutoOne" : "rv.changesAutoMany").replace("{n}", String(mineOpen.length));
      void comment("", message, true, undefined, true).then(ok => ok && showReceipt(t("rv.askedTitle").replace("{who}", whoWrote)));
    } else void approve(true);
  });
  const sendDisabled = acting || !!savingMarks;
  const noteSend = requestedReturn ? (
    <div className="focus-send">
      <span><strong className="block">{t("rv.wholeTask").replace("{passage}", passageName)}</strong>{directReady ? leftNotes ? t(leftNotes === 1 ? "focus.one" : "focus.warn").replace("{n}", String(leftNotes)) : t("rv.returnReady") : mineOpen.length ? t("rv.returnOpen") : status}</span>
      {returnAction}
    </div>
  ) : <div className="focus-send">
    {open.length && !canAsk ? <span>{status}</span> : <>
      <span>{askFinish ? t("focus.missing") : outcome}</span>
      {askFinish && <Button type="button" disabled={sendDisabled} variant="outline" onClick={() => setConfirmNotes("approve")}>
        {t("rv.approveAnyway")}
      </Button>}
      <Button type="button" disabled={sendDisabled} onClick={() => {
        const changes = canAsk || askFinish;
        if (leftNotes || askFinish) setConfirmNotes(changes ? "changes" : "approve");
        else sendNotes(changes);
      }}>{acting ? t("wf.saving") : t(askFinish ? "rv.askFinish" : "focus.send")}</Button>
    </>}
    <ConfirmDialog open={!!confirmNotes} safe
      title={leftNotes ? t(leftNotes === 1 ? "focus.one" : "focus.warn").replace("{n}", String(leftNotes)) : t("focus.missing")}
      text={[(noteState.bulk.size ? t(noteState.bulk.size === 1 ? "focus.oneConfirm" : "focus.confirm") : ""), leftNotes > noteState.bulk.size ? t("focus.except") : "", confirmNotes === "approve" ? t("focus.yes").replace("{who}", whoWrote) : outcome].join(" ")}
      yes={t(noteState.bulk.size ? "focus.submit" : "focus.send")} no={t("rv.cancelEdit")}
      onNo={() => setConfirmNotes(null)}
      onYes={() => { setConfirmNotes(null); sendNotes(confirmNotes === "changes"); }} />
  </div>;
  const noteIndex = currentEntry ? inView.indexOf(currentEntry) : -1;
  const noteBefore = inView[noteIndex - 1];
  const noteAfter = inView[noteIndex + 1];
  const nextVerse = currentVerse && items.slice(verseIndex + 1).find(item => placeOf(item) !== placeOf(currentVerse));
  const verseNav = currentVerse && !verseDraft && !choosing.has(verseBox) && !boxes.has(verseBox) && !editing && (
    <div className="review-bar"><div className="work-actions focus-nav">
      {previousVerse && <WorkStep back label={t("rv.previousVerse").replace("{ref}", previousVerse.ref)} onClick={() => openPiece_(previousVerse)} />}
      <span aria-live="polite">{t("rv.verseProgress").replace("{n}", String(verseIndex + 1)).replace("{total}", String(items.length))}</span>
      {nextVerse && <WorkStep guide="rv-advance" label={t("rv.forwardVerse").replace("{ref}", nextVerse.ref)} onClick={() => openPiece_(nextVerse)} />}
    </div></div>
  );
  const noteNav = <div className="review-bar" data-note-review><div className="work-actions focus-nav">
    {noteBefore && <WorkStep back label={t("rv.previousShort")} onClick={() => goEntry(noteBefore.id)} />}
    <span aria-live="polite">{t("focus.count").replace("{n}", String(noteIndex + 1)).replace("{total}", String(inView.length))}</span>
    <WorkStep label={t(noteAfter ? "rv.nextShort" : "focus.summary")} caption={t(noteAfter ? "rv.nextShort" : "focus.summary")}
      onClick={() => noteAfter ? goEntry(noteAfter.id) : openFinish()} />
  </div></div>;
  const observations = (summing && noteFocus) || (verseSummary && currentVerse) ? (
    <section className="focus-observations">
      <h3 aria-live="polite">{t(!open.length ? "rv.pendingNone" : open.length === 1 ? "rv.pendingOne" : "rv.pendingMany").replace("{n}", String(open.length))}</h3>
      {open.map(row => {
        const entry = noteFocus && row.ref ? entryAt(row.ref) : undefined;
        const verse = focused && row.ref ? items.find(item => placeOf(item) === row.ref || item.ref === row.ref) : undefined;
        return <article key={row.id} className="rv-comment">
          <button type="button" onClick={() => {
            if (noteFocus) return entry ? goEntry(entry.id) : toGeneral();
            setVerseSummary(false);
            if (verse) openPiece_(verse);
            else requestAnimationFrame(() => pieces.pane.current?.querySelector(".rv-general")?.scrollIntoView({ block: "start" }));
          }}>
            {verse ? t("rv.verseRef").replace("{ref}", verse.ref) : entry ? sumName(entry) : t("rv.generalTitle")}<ChevronRight size={16} aria-hidden />
          </button>
          <CommentHeader card={false} author={row.by ? nameOf(row.by) : ""} at={row.at} edited={row.edited} />
          {row.proposal ? proposalRead(row.proposal, row) : <CitedComment text={row.text} />}
          {canResolveComment(row, me, { draftAuthor: author, canManage: session?.canManage }) &&
            <div className="rv-comment__foot">{resolutionButton(row)}</div>}
        </article>;
      })}
    </section>
  ) : null;
  const summary = noteFocus ? <NoteReviewSummary passage={passageName} entries={entries} reviewed={reviewedIds}
    asked={noteState.asked} messages={messages} name={sumName} open={goEntry} notice={notice}
    general={observations}
    back={() => currentEntry ? goEntry(currentEntry.id) : setFinishing(false)} /> : (
    <section className="rv-sum" aria-labelledby="rv-sum-title">
      <div>
        <h2 id="rv-sum-title" className="rv-sum__title">
          {t(isNotes ? "rv.sumTitleNotes" : "rv.sumTitleQuestions").replace("{n}", String(entries.length))}
        </h2>
        <p className="rv-sum__sub">{t("rv.sumSub").replace("{who}", whoWrote)}</p>
      </div>
      <ul className="rv-sum__tally">
        {tally.fine ? (
          <li data-kind="fine">
            <b>{tally.fine}</b> {t("rv.sumFine")}
          </li>
        ) : null}
        {tally.asked ? (
          <li data-kind="asked">
            <b>{tally.asked}</b> {t("rv.sumAsked")}
          </li>
        ) : null}
        {tally.unseen.length ? (
          <li data-kind="unseen">
            <b>{tally.unseen.length}</b> {t("rv.sumUnseen")}
          </li>
        ) : null}
      </ul>
      {group.ids.length ? (
        <div className="rv-sum__group">
          <h3 className="rv-sum__head">{t("rv.groupAsked")}</h3>
          <ol className="rv-sum__list">
            {entries
              .filter((entry) => group.ids.includes(entry.id))
              .map((entry) => {
                const said = openAtIds.has(entry.id) ? askedWords(entry.id) || t("rv.sumOpen") : notedOf(entry.id) || t("rv.sumResolved");
                // Changed and not opened yet: said here once, not again under «Sin ver todavía».
                return sumEntry(entry, tally.unseen.includes(entry.id) ? `${said} · ${t("rv.sumUnseen")}` : said);
              })}
          </ol>
        </div>
      ) : null}
      {generalOpen.length ? (
        // Something open about the whole passage holds the decision too: it is said here, with the way to it.
        <div className="rv-sum__group">
          <h3 className="rv-sum__head">{t("rv.generalTitle")}</h3>
          <ol className="rv-sum__list">
            <li>
              <button type="button" className="rv-sum__it" onClick={toGeneral}>
                <span className="rv-sum__said">{commentWords(generalOpen[0]!).words.split("\n").find((line) => line.trim())?.trim()}</span>
              </button>
            </li>
          </ol>
        </div>
      ) : null}
      {tally.unseen.some((id) => !group.ids.includes(id)) ? (
        <div className="rv-sum__group">
          <h3 className="rv-sum__head">{t("rv.sumUnseenTitle")}</h3>
          <ol className="rv-sum__list">{entries.filter((entry) => tally.unseen.includes(entry.id) && !group.ids.includes(entry.id)).map((entry) => sumEntry(entry, entry.label))}</ol>
        </div>
      ) : null}
      <div className="rv-sum__decide">
        <p className="rv-sum__what">{status}</p>
        <div className="rv-sum__acts">{decideButtons}</div>
        <button type="button" className="rv-link rv-sum__back" onClick={() => setFinishing(false)}>
          {t("rv.keepReviewing")}
        </button>
      </div>
    </section>
  );
  // Helps: the foot says how the whole review stands, and leads to where it is decided.
  const tallyLine = [
    t(isNotes ? "rv.footSeenNotes" : "rv.footSeenQuestions").replace("{n}", String(tally.fine)).replace("{total}", String(tally.total)),
    tally.asked ? t(roundSha ? "rv.footAskedRound" : tally.asked === 1 ? "rv.footAskedOne" : "rv.footAsked").replace("{n}", String(tally.asked)) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const statusLine = directReady ? t("rv.returnReady") : requestedReturn && mineOpen.length ? t("rv.returnOpen") : canDeliver ? t("rv.deliverLine") : decidesApart ? tallyLine : status;
  const footButtons = decidesApart && decideButtons ? (
    <Button type="button" variant="outline" disabled={acting} onClick={openFinish}>
      {t(noteFocus ? "focus.summary" : "rv.finishShort")}
    </Button>
  ) : (
    decideButtons
  );
  // With the helps asked about a touch apart, «Ver el primero» says the same once more.
  const seeOpen =
    open.length && step && !stepDone && !(helpMode && group.ids.length && !generalOpen.length) ? (
      // In helps, the touch is there because of something said about the whole passage: it goes there first.
      <button type="button" className="tool-foot__link rv-foot__link" onClick={helpMode && generalOpen.length ? toGeneral : toOpenComment}>
        {t(open.length === 1 ? "rv.seeOpenOne" : "rv.seeOpenMany")}
      </button>
    ) : null;
  // Without a draft there is nothing to read yet: the empty state says so, and a second line saying "you can read it" contradicted it.
  // A reviewer going through helps keeps the count of the whole in view, even with nothing to decide yet.
  const hasFoot = Boolean(statusLine && marker && (fixButton || decideButtons || decidesApart));
  const holdDecision = focused && !atEnd && (canApprove || requestedReturn) && !approved && !stepDone;
  const stateOver = Boolean(statusLine && marker && !hasFoot);
  const endGroup = Boolean(marker && !hasFoot);
  const noteReading = isNotes && helpMode && !!currentEntry && currentEntry.kind !== "intro" && !summing && !finishing;
  const reviewFooter = (hasFoot && !holdDecision && !summing && !verseDraft ? (
            <div className="tool-foot rv-foot">
              <p className="rv-foot__line">
                {statusLine} {seeOpen}
              </p>
              {fixButton || canChange || footButtons ? (
                <div className="tool-foot__actions" data-guide="rv-foot">
                  {fixButton}
                  {canChange ? (
                    // Approved, and something is to be changed: the review opens again for whoever made it.
                    <Button type="button" variant="outline" disabled={acting} onClick={() => setChanging(true)}>
                      {t("rv.changeReview")}
                    </Button>
                  ) : null}
                  {footButtons}
                </div>
              ) : null}
            </div>
          ) : null);

  const verseContext = currentVerse && contextOpen && !chapterSide ? (
    <>
      {range ? (
        <section className="rv-context-chapter">
          <button type="button" aria-expanded={chapterOpen} aria-controls="rv-full-chapter" onClick={() => setChapterOpen(!chapterOpen)}>
            <BookOpen size={17} aria-hidden />
            {t(chapterOpen ? "rv.hideChapter" : "rv.showChapter").replace("{n}", String(range.chapter))}
            <ChevronDown size={17} aria-hidden />
          </button>
          <div id="rv-full-chapter" hidden={!chapterOpen}>
            {chapterOpen && <ChapterColumn
              sources={colSource ? [colSource, ...sources.filter(source => source !== colSource)] : sources}
              book={book} chapter={range.chapter} from={range.from} to={range.to}
              focus={{ verse: currentVerse.verse, quote: "", occurrence: 1, whole: true, question: false }}
              highlightLabel={t("rv.reviewingNow")} intro={false} done={helpSourcesDone} lang={sourceLang || "en"}
            />}
          </div>
        </section>
      ) : null}
      <nav className="rv-context" id="rv-context" aria-label={passageName}>
        {!general.length && !boxes.has(GENERAL_BOX) ? (
          <button type="button" onClick={() => {
            if (!wide) setContextOpen(false);
            openBox(GENERAL_BOX);
            requestAnimationFrame(() => pieces.pane.current?.querySelector(".rv-general")?.scrollIntoView({ block: "center" }));
          }}>
            <MessageSquare size={16} aria-hidden /> {t("rv.sayGeneral")}
          </button>
        ) : null}
        {items.map(other => (
          <button type="button" key={other.key} aria-current={other === currentVerse || undefined} onClick={() => openPiece_(other)}>
            <b>{other.ref}</b> <span>{textAt?.(other.ref)?.text || other.now || t("rv.notWritten")}
            {dotsAt(other.ref).talk ? <MessageSquare size={16} aria-label={t("rv.generalTitle")} /> : null}</span>
          </button>
        ))}
      </nav>
    </>
  ) : null;

  return (
    <div className="scripture-editor fam rv-screen" data-pane={helpColumn && !hideChapter ? pane : undefined} data-note-focus={noteFocus || undefined}>
      <ToolHeader
        title={currentVerse ? `${bookLabel(book, language)} ${currentVerse.ref}` : passageName}
        onBack={() => whenSent(onClose, true)}
        meta={
          <>
            {[stepName, ctx?.taskName ? localizeName(ctx.taskName, language) : "", draftOwner ? (mine ? t("pr.yourDraft") : t("pr.draftOf").replace("{who}", nameOf(draftOwner))) : ""].filter(Boolean).join(" · ")}
            {pull?.merged ? t("pr.merged") : ""}
          </>
        }
      />
      <div className="step-ask-bar">
        <StepAsk session={session} ctx={ctx ? { ...ctx, stepId: stepId || ctx.stepId } : ctx} forAuthor={isAuthor && step?.closing === "approval" && author ? { readers: readersOfMyDraft(progress, step, author) } : undefined} />
      </div>
      {/* A draft found later in this screen brings the steps about reading it. */}
      <ReviewGuide notePage={notePage} focused={focused} decision={canApprove && Boolean(decideButtons)} open={focused || openItem !== null} mine={mine} ready={!busy && Boolean(issue && range)} watch={`${marker ? "draft" : ""}:${items.length}`} />

      {error ? (
        <Alert variant="destructive" className="mx-4 mt-3">
          <AlertDescription>{localizeThread(error, language)}</AlertDescription>
        </Alert>
      ) : null}

      {busy ? (
        <LoadingState shape="tool" label={t("pr.loading")} />
      ) : issue && range ? (
        <div className="fam__split rv-split" data-sidebar={chapterSide || undefined} data-col={(withColumn || (helpColumn && !hideChapter)) && marker ? "true" : undefined}>
        {marker && !hideChapter ? (
          helpColumn ? (
            // The chapter of the notes and the questions, as «Traducir notas» has it: it follows the one in hand.
            <aside className="rv-col" id="rv-chapter" aria-label={t("hs.tabChapter").replace("{n}", String(range.chapter))}>
              <ChapterColumn sources={helpSources} book={book} chapter={range.chapter} from={range.from} to={range.to} focus={chapterFocus} intro={currentEntry?.kind === "intro"} view={pane} done={helpSourcesDone} lang={sourceLang || "en"} />
            </aside>
          ) : (
            sourceColumn()
          )
        ) : null}
        <div className="rv-main" data-focused={focused || undefined}>
        <div className="fam__body" id="rv-work" data-reading-pane ref={pieces.pane} data-seen={seen.size} data-open-piece={openPiece ?? undefined}>
          {!marker ? (
            <div className="rv-empty">
              <p>{t(article ? "rv.noDraftYetArticle" : "rv.noDraftYet")}</p>
              <Button type="button" variant="outline" disabled={acting} onClick={() => void openReview()}>
                {acting ? t("se.opening") : t("rv.lookForDraft")}
              </Button>
            </div>
          ) : (
            <>
              {stateOver ? (
                <p className="rv-state">
                  {statusLine} {seeOpen}
                </p>
              ) : null}
              {summing ? null : roundLine}
              {!focused && !everOpened && items.length > 0 && !articleFiles.length && !helpMode ? <p className="rv-tap">{t("rv.tapToSee").replace("{piece}", t(pieceWord))}</p> : null}
              {articleFiles.length ? (
                // An article is read as an article: each piece opens against its source, with what is said about it.
                !sourcesRead ? (
                  <p className="pe-hint" aria-busy="true">{t("rv.sourceLoading")}</p>
                ) : (
                  <>
                    <p className="ab-hint">
                      {inPieces.length ? t("rv.piecesHint") : ""}
                      {piecesTotal ? ` ${t("rv.piecesDone").replace("{n}", String(piecesDone)).replace("{total}", String(piecesTotal))}.` : ""}
                    </p>
                    {articleFiles.map((file) =>
                      byPieces(file) ? (
                        <ArticleBlocks
                          key={file.filename}
                          id={`rv-${file.filename}`}
                          readOnly
                          part={file.part}
                          source={english[file.filename]!}
                          value={file.text}
                          known={known}
                          open={pieces.active?.id === file.filename ? pieces.active.index : null}
                          onOpen={(index, element) => {
                            setOpenItem(null);
                            pieces.open(file.filename, index, element);
                          }}
                          onProgress={(done, total, firstPending, count) => pieces.report(file.filename, done, total, firstPending, count)}
                          hasNext={pieces.active?.id === file.filename ? Boolean(pieces.after(longIds, file.filename, pieces.active.index)) : false}
                          onNext={(index) => pieces.next(longIds, file.filename, index)}
                          placeOf={(index) => pieceRef(file.filename, index)}
                          dotsOf={(index) => dotsAt(pieceRef(file.filename, index))}
                          markedOf={(index) => markedAt(pieceRef(file.filename, index))}
                          below={(index, row, pending) => underPiece(pieceRef(file.filename, index), row.source, pending)}
                        />
                      ) : items.some((item) => item.key === file.filename) ? (
                        // A file this screen cannot read by pieces (no source, or a format it would not write back the same): whole.
                        <ol key={file.filename} className="rv-list">
                          {items.filter((item) => item.key === file.filename).map(itemRow)}
                        </ol>
                      ) : null,
                    )}
                  </>
                )
              ) : (
              <>
              {currentVerse ? (
                <div className="rv-position" tabIndex={-1} role="group" aria-label={currentVerse.ref}>
                  <ContextToggle expanded={contextOpen} onToggle={() => setContextOpen(!contextOpen)} />
                  <button type="button" aria-haspopup="dialog" onClick={() => setVerseSummary(true)}>
                    {t("focus.summary")}
                  </button>
                  {seeOpen && holdDecision && !(singleComment && visibleComment === singleComment) ? <div className="rv-position-comments">{seeOpen}</div> : null}
                </div>
              ) : null}
              {currentVerse && <Dialog open={verseSummary} onOpenChange={setVerseSummary}>
                <DialogContent aria-describedby={undefined} className="max-w-lg verse-summary">
                  <DialogTitle className="pr-6">{t("focus.title")} · {passageName}</DialogTitle>
                  <p>{t("focus.viewed").replace("{n}", String(items.filter(other => seen.has(other.ref)).length)).replace("{total}", String(items.length))}</p>
                  {error && <p role="alert">{localizeThread(error, language)}</p>}
                  {observations}
                  <div className="focus-verses">
                    {items.map(other => <button key={other.key} type="button" className="focus-verse"
                      aria-current={other === currentVerse || undefined} onClick={() => {
                        setVerseSummary(false);
                        openPiece_(other);
                      }}>
                      <b>{other.ref}</b><span>{textAt?.(other.ref)?.text || other.now || t("rv.notWritten")}</span>
                      {dotsAt(other.ref).talk && <MessageSquare size={16} aria-label={t("rv.generalTitle")} />}
                      {seen.has(other.ref) && <Check size={16} aria-label={t("focus.seen")} />}
                    </button>)}
                  </div>
                </DialogContent>
              </Dialog>}
              {verseContext}
              {showChangesToggle && !summing ? (
                <div className="rv-bar">
                  <label className="rv-toggle">
                    <input type="checkbox" checked={showChanges} onChange={(e) => setShowChanges(e.target.checked)} /> {t("rv.showChanges")}
                  </label>
                </div>
              ) : null}
              {helpMode ? (
                !helpsReady ? (
                  <p className="pe-hint" aria-busy="true">{t("hs.loading")}</p>
                ) : (
                  <>
                    {/* Said when it changes, and when something could not be kept: the region is there before its words. */}
                    <p className="sr-only" role="status" aria-live="polite">
                      {markFailedLine || (currentEntry ? positionOf(currentEntry) : "")}
                    </p>
                    {/* A mark that could not be kept while the person was writing elsewhere: said here, where they are. */}
                    {markFailed && markFailed !== currentEntry?.id ? <p className="rv-help__error">{markFailedLine}</p> : null}
                    {summing ? summary : null}
                    {!summing && group.ids.length && entries.length > 1 ? (
                      <AskedFilter label={groupLabel} asked={group.ids.length} total={entries.length} onlyAsked={filtered} onChange={chooseGroup} />
                    ) : null}
                    {notePage ? <>
                      <div className="focus-tools">
                        <ContextToggle expanded={noteContext} onToggle={() => {
                          setPane("review");
                          setNoteContext(!noteContext);
                        }} />
                        <button type="button" onClick={openFinish} data-guide="rv-foot">
                          <span className="focus-ring" style={{ background: `conic-gradient(var(--accent-700) ${100 * noteState.done / entries.length}%, var(--accent-200) 0)` }} aria-hidden />
                          {t("focus.summary")}
                          <span className="sr-only">{t("focus.done").replace("{n}", String(noteState.done)).replace("{total}", String(entries.length))}</span>
                        </button>
                      </div>
                      {notice}
                    </> : summing ? null : currentEntry && entries.length > 1 ? (
                      // Where it is among them all, and the list of them a touch away.
                      <button type="button" className="he-position" ref={(node) => void (positionRef.current = node)} aria-haspopup="dialog" onClick={() => setListOpen(true)}>
                        {positionOf(currentEntry)}
                        <ChevronDown size={18} aria-hidden />
                      </button>
                    ) : currentEntry ? (
                      // One only: no list to open, but it says which it is.
                      <p className="he-position he-position--line" tabIndex={-1} ref={(node) => void (positionRef.current = node)}>
                        {entryName(currentEntry) ? (currentEntry.kind === "intro" ? entryName(currentEntry) : `${bookLabel((ctx?.book || "").toUpperCase(), language)} ${entryName(currentEntry)}`.trim()) : ""}
                      </p>
                    ) : null}
                  </>
                )
              ) : null}

              {intros.map((intro) => (
                <section key={intro.key} className="he-intro" hidden={helpMode && (summing || intro.key !== currentId)}>
                  <h2 className="he-intro__name">{intro.chapter ? t("fa.chapterIntro").replace("{n}", String(intro.chapter)) : t("fa.bookIntro")}</h2>
                  {introByPieces(intro) ? (
                    <>
                      <p className="ab-hint">{t("rv.piecesHint")}</p>
                      <ArticleBlocks
                        id={`rv-${intro.key}`}
                        readOnly
                        source={intro.source}
                        value={intro.now}
                        known={known}
                        open={pieces.active?.id === intro.key ? pieces.active.index : null}
                        onOpen={(index, element) => {
                          setOpenItem(null);
                          pieces.open(intro.key, index, element);
                        }}
                        onProgress={(done, total, firstPending, count) => pieces.report(intro.key, done, total, firstPending, count)}
                        hasNext={pieces.active?.id === intro.key ? Boolean(pieces.after(helpMode ? [intro.key] : longIds, intro.key, pieces.active.index)) : false}
                        onNext={(index) => pieces.next(helpMode ? [intro.key] : longIds, intro.key, index)}
                        placeOf={(index) => introPieceRef(intro.chapter, index)}
                        dotsOf={(index) => dotsAt(introPieceRef(intro.chapter, index))}
                        markedOf={(index) => markedAt(introPieceRef(intro.chapter, index))}
                        below={(index, row, pending) => underPiece(introPieceRef(intro.chapter, index), row.source, pending)}
                      />
                    </>
                  ) : (
                    // Without its source, or in a shape that cannot be read by pieces: as it is, whole.
                    <HelpMarkdownView className="rv-item__text rv-item__text--article" content={intro.now} />
                  )}
                  {markFailed === intro.key ? <p className="rv-help__error">{markFailedLine}</p> : null}
                  {helpMode && entries.find((entry) => entry.id === intro.key) ? (
                    <div className="rv-say rv-say--intro">{wayOn(entries.find((entry) => entry.id === intro.key)!)}</div>
                  ) : null}
                </section>
              ))}

              {!items.length && !intros.length ? <p className="pe-hint">{t("rv.noText")}</p> : null}

              <ol className="rv-list">
                {(currentVerse ? [currentVerse] : helpMode ? items.filter((item) => item.help && item.key === currentId && !summing) : items).map(itemRow)}
              </ol>
              </>
              )}

              {/* With one note at a time, what is about the whole passage waits under the last. */}
              <section className="rv-general" hidden={focused && !chapterSide ? !general.length && !boxes.has(GENERAL_BOX) : helpMode && (summing || currentId !== lastShown?.id)}>
                {/* What was said about the whole passage, under its own title, before the way to add to it. */}
                {general.length || focused ? <h3 className="rv-general__title">{t(article ? "rv.generalTitleArticle" : "rv.generalTitle")}</h3> : null}
                {commentList(general, "g:", (row) => commentRow(row, undefined, undefined, row.ref || undefined))}
                {boxes.has(GENERAL_BOX) ? (
                  <Composer
                    focus
                    placeholder={t("rv.generalPlaceholder")}
                    busy={acting}
                    box={GENERAL_BOX}
                    text={boxes.get(GENERAL_BOX) ?? ""}
                    onText={(text) => setBoxText(GENERAL_BOX, text)}
                    cancel={{ label: t("rv.cancelEdit"), run: () => closeBox(GENERAL_BOX) }}
                    actions={[{ label: t("rv.comment"), primary: true, run: (text) => comment("", text, false, GENERAL_BOX) }]}
                  />
                ) : (
                  <button type="button" className="rv-item__add" onClick={() => openBox(GENERAL_BOX)}>
                    <MessageSquare size={16} aria-hidden /> {t(article ? "rv.sayGeneralArticle" : "rv.sayGeneral")}
                  </button>
                )}
              </section>
              {endGroup ? (
                // Nothing left to decide here: the way back, and changing the review where it can be changed.
                <div className="rv-end">
                  <button type="button" className="rv-end__back" onClick={() => whenSent(onClose, true)}>
                    {backWord(t)}
                  </button>
                  {canChange ? (
                    <button type="button" className="rv-link" disabled={acting} onClick={() => setChanging(true)}>
                      {t("rv.changeReview")}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </>
          )}

          {noteReading && !noteFocus && <div className="review-end">{reviewFooter}</div>}
        </div>
          {verseNav}
          {notePage ? noteNav : noteReading && <div className="review-bar" data-note-review ref={setReviewBar} />}
          {summing && noteFocus && noteSend}
          {helpColumn && !hideChapter && (!noteReading || pane === "chapter") ? (
            // On a phone the review and the chapter are one at a time; the way between them sits under the thumb.
            <div className="he-panels" role="group" aria-label={t("he.panelsAria")}>
              <button type="button" className="he-panels__btn" aria-pressed={pane === "review"} aria-controls="rv-work" onClick={() => setPane("review")}>
                {t("rv.tabReview")}
              </button>
              <button type="button" className="he-panels__btn" aria-pressed={pane === "chapter"} aria-controls="rv-chapter" onClick={() => setPane("chapter")}>
                {t("hs.tabChapter").replace("{n}", String(range.chapter))}
              </button>
            </div>
          ) : null}
          {!noteReading && reviewFooter}
        </div>
        </div>
      ) : null}
      {helpMode ? (
        <HelpListSheet
          open={listOpen}
          entries={entries}
          current={currentId}
          pending={pendingIds}
          reviewed={reviewedIds}
          group={group.ids.length ? { ids: group.ids, label: groupLabel, noted: new Map([...group.alsoChanged].map((id) => [id, notedOf(id)])) } : undefined}
          nameOf={entryName}
          onPick={(id) => {
            setListOpen(false);
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            goEntry(id);
          }}
          onClose={() => setListOpen(false)}
        />
      ) : null}
      {confirmReturn && <ConfirmDialog
        open={confirmReturn} safe title={t("rv.returnConfirm").replace("{passage}", passageName)}
        text={[noteFocus && noteState.bulk.size ? t(noteState.bulk.size === 1 ? "focus.oneConfirm" : "focus.confirm") : "", t("rv.returnExplain").replace("{who}", author ? nameOf(author) : t("rv.theAuthor"))].filter(Boolean).join(" ")}
        yes={t("rv.returnApprove")} no={t("rv.cancelEdit")}
        onNo={() => setConfirmReturn(false)}
        onYes={() => { setConfirmReturn(false); if (directReady) void approve(noteFocus, true); }}
      />}
      <ConfirmDialog
        open={agreeAsk}
        safe
        title={t(focused ? "rv.skipped" : "rv.agreeEarlyTitle")}
        text={t("rv.agreeEarlyText")}
        yes={t("rv.agreeEarlyYes")}
        no={t("rv.agreeEarlyKeep")}
        onYes={() => {
          setAgreeAsk(false);
          whenSent(() => void approve());
        }}
        onNo={() => { setAgreeAsk(false); if (unreadVerse) openPiece_(unreadVerse); }}
      />
      {receipt && <Dialog open onOpenChange={open => { if (!open) setReceipt(null); }}>
        <DialogContent className="max-w-md" aria-describedby={undefined}>
          <DialogTitle className="pr-6">{t("focus.sent")}</DialogTitle>
          <p>{receipt.title}</p>
          <div className="focus-receipt">
            {(["individual", "batch", "missing"] as const).map(key => receipt[key].length ? (
              <details key={key}>
                <summary>{t(key === "missing" ? "focus.left" : key === "batch" ? "focus.batch" : "focus.individual")} · {receipt[key].length}</summary>
                <ul>{receipt[key].map((name, index) => <li key={index}>{name}</li>)}</ul>
              </details>
            ) : null)}
          </div>
          <Button type="button" onClick={onClose}>{backWord(t, "rv.askedGo")}</Button>
        </DialogContent>
      </Dialog>}
      <StageWindow
        open={askedWindow}
        title={t("rv.askedTitle").replace("{who}", draftOwner ? nameOf(draftOwner) : t("rv.theAuthor"))}
        text={t("rv.askedText")}
        go={backWord(t, "rv.askedGo")}
        onGo={() => {
          setAskedWindow(false);
          onClose();
        }}
        onClose={() => setAskedWindow(false)}
      />
      <ConfirmDialog
        open={changing}
        safe
        title={t("rv.changeReviewTitle")}
        text={t(author && approvals.includes(author.toLowerCase()) ? "rv.changeReviewTextAuthor" : "rv.changeReviewText").replace("{who}", author ? nameOf(author) : "")}
        yes={t("rv.changeReviewYes")}
        onYes={() => {
          setChanging(false);
          void reopenMine();
        }}
        onNo={() => setChanging(false)}
      />
      <ConfirmDialog
        open={Boolean(unsentAsk)}
        safe
        title={unsentSaid}
        text={t(unsentProposals === 0 ? "rv.unsentHow" : unsentProposals === unsent.length ? "rv.unsentHowProposal" : "rv.unsentHowBoth")}
        yes={t(unsentAsk?.leaving ? "rv.unsentLeave" : "rv.unsentDrop")}
        no={t("rv.unsentKeep")}
        onYes={() => answerUnsent(true)}
        onNo={() => answerUnsent(false)}
      />
      {(() => {
        const row = comments.find((other) => other.id === menuFor);
        const facts = row ? factsOf(row) : null;
        return (
          <Dialog open={Boolean(row)} onOpenChange={(next) => (next ? undefined : setMenuFor(0))}>
            <DialogContent className="fix-sheet rv-menu" aria-describedby={undefined} showCloseButton={false}>
              <div className="fx-head">
                <DialogTitle className="fx-title">{t("rv.moreTitle")}</DialogTitle>
              </div>
              {row && facts ? (
                <div className="rv-menu__list">
                  {facts.editable ? (
                    <>
                      <button type="button" className="rv-menu__item" onClick={() => { setMenuFor(0); if (!editingHere()) setEditing(row.id); }}>
                        {t("rv.editComment")}
                      </button>
                      <button type="button" className="rv-menu__item" onClick={() => { setMenuFor(0); setDeleting(row); }}>
                        {t("rv.deleteComment")}
                      </button>
                    </>
                  ) : null}
                  {facts.canRule ? (
                    <button type="button" className="rv-menu__item" onClick={() => { setMenuFor(0); setRuling({ id: String(row.id), busy: false, failed: "" }); }}>
                      {t("rv.asRule")}
                    </button>
                  ) : null}
                </div>
              ) : null}
              <div className="rv-menu__foot">
                <Button type="button" variant="outline" className="rv-menu__close" onClick={() => setMenuFor(0)}>
                  {t("rv.cancelEdit")}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        );
      })()}
      <ConfirmDialog
        open={Boolean(deleting)}
        safe
        title={t("rv.deleteCommentTitle")}
        text={deleting ? commentWords(deleting).words : ""}
        yes={t("rv.deleteCommentYes")}
        onYes={() => {
          const row = deleting;
          setDeleting(null);
          if (row) void changeComment(row, null);
        }}
        onNo={() => setDeleting(null)}
      />
    </div>
  );
}
