import { useSaveDiagnostics } from "./SaveDiagnostics";
import { recordSaveFailure, type SaveTrigger } from "../dcs/saveDiagnostics";
import { CommentHeader, NoteReviewThread } from "./NoteReviewThread";
import { CitedComment } from "./ReviewQuote";
import { Catalogs, type CatalogRepo } from "./LinkPicker";
import { resolveResourceRepo } from "../domain/roles";
import { DEFAULT_HOST } from "../dcs/config";
import { Check, LoaderCircle, BookOpen, ChevronLeft, ChevronDown, MessageSquare } from "lucide-react";
import { HelpMessages } from "./HelpMessages";
import { helpMessageAbout } from "../domain/studyNotes";
import { Hints, StepAsk, useItemHints, useTextDecisions } from "./StepAsk";
import { helpsTsvFilename } from "../domain/helpsTarget";
import { ensureHelpsFileFromSource, resolveBookBranchName } from "../dcs/bookBootstrap";
import { readRaw } from "../dcs/afinacionLoad";
import { resolveSourcePackage } from "../domain/sourcePackage";
import { bookLabel, bookNamesIn } from "../domain/books";
import { localPassages } from "../domain/passageLinks";
import { storiesIn, storyRefOf, termsOf } from "../domain/storyFrames";
import { loadStoryFrames, sourceStoriesRepo, teamStoriesRepo } from "../dcs/storyFrames";
import { ChapterColumn, NoteQuote, type ChapterFocus, useHelpSourcesRead, useSourceHelps } from "./HelpSources";
import { HelpMarkdownView } from "./HelpMarkdownView";
import { ToolHeader } from "./ToolHeader";
import { ContextToggle } from "./ContextToggle";
import { portionRange } from "../domain/usfmEdit";
import { MarkdownEditor } from "./MarkdownEditor";
import { ArticleBlocks } from "./ArticleBlocks";
import { HelpChecksHint } from "./HelpChecksHint";
import type { HelpKind } from "../domain/helpChecks";
import { helpsAddressOf } from "../config";
import { ConfirmDialog } from "./ConfirmDialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useSharedExit } from "./useSharedExit";
import { StoryExample } from "./StoryExample";
import { usePieces, type ActivePiece } from "./usePieces";
import { articleRows, introPieceRef, pieceRef, rowsPossible, startingText } from "../domain/articleBlocks";
import { answerTextId, entryPosition, helpEntries, helpTexts, helpsLeft, knownWords, type HelpEntry, type HelpText } from "../domain/helpTexts";
import { HelpListSheet } from "./HelpListSheet";
import { AskedFilter } from "./AskedFilter";
import { askedGroup, shownEntries } from "../domain/helpReviewGroups";
import type { ReviewComment } from "../dcs/reviewComments";
import { openComments } from "../domain/reviewComments";
import { proposalUsed, type PieceText } from "../domain/reviewProposals";
import { ProposalUse } from "./ProposalUse";
import { helpRowRef } from "../domain/commentPlace";
import { articleAsWritten, noteFromTsv, noteToTsv } from "../domain/helpMarkup";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RecoverHelp } from "./RecoverHelp";
import { flushSync } from "react-dom";
import { getContents, getRawContent } from "@ip-lms/dcs-client";
import { loadSession, type GtSession } from "../dcs/auth";
import { dcsConfig } from "../dcs/config";
import { getBranchSha } from "../dcs/pulls";
import { AUTOSAVE_DELAY_MS, articleChangeAlreadyIn, autosaveDue, blankOnlyWhenMissing, changedByOthers, readOpening, sentAsWritten } from "../domain/helpsAutosave";
import { loadPmConfig } from "../dcs/issues";
import { completeStepFromTool, stepIsDone } from "../dcs/roundClose";
import { useStepWork } from "../dcs/stepWork";
import { goOnAfterStep } from "../dcs/nextStep";
import { markThen } from "../domain/returnTo";
import {
  ensurePortionPr,
  getPmIssue,
  resolveVisiblePortionPr,
} from "../dcs/portionPr";
import { HelpsConflictError, saveOwnHelps, type HelpsFile } from "../dcs/ownHelpsSave";
import { recordOwnSave } from "../domain/pendingEvents";
import { loadAssignmentsFromDcs, loadInventoryFromDcs } from "../dcs/persist";
import { introOptions } from "../domain/intros";
import { saveTeamHelpsFile, saveTeamHelpsRows, teamDraftBranch } from "../dcs/teamHelps";
import { taskHasOwnDraft } from "../domain/branchNames";
import {
  articleRefsToDraftItems,
  collectHelpsArticleRefs,
  selectTsvRowsForPortion,
  applyHelpsTsvEdits,
  tsvFieldsForItem,
  tsvRowsToDraftItems,
  type HelpsDraftItem,
} from "../domain/helpsDraft";
import { discardKeptDraft, draftLaunch, passageLabel, type DraftLaunch, type KeptDraft } from "../domain/draftCache";
import { helpsDraftCacheLostItsBranch, helpsDraftCacheOpening, loadHelpsDraftCache, saveHelpsDraftCache, type HelpsDraftCacheEntry } from "../domain/helpsDraftCache";
import { resolveHelpsTarget, type HelpsTarget } from "../domain/helpsTarget";
import { portionPrBranchFromCtx, workBranchParamsFromCtx, type PortionPrMarker } from "../domain/portionPr";
import { loadContext } from "../domain/store";
import { KeptDraftNote } from "./KeptDraftNote";
import { useSaveOnLeave } from "./useSaveOnLeave";
import {
  decodeSolverLaunchContext,
  type SolverLaunchContext,
} from "../domain/solverLaunch";
import {
  isLabLaunch,
  labPlaceholderHelpsItems,
  labWriteDecision,
} from "../domain/solverLab";
import type { InventoryDoc } from "../domain/types";
import { parseTsvTable } from "../prep/tsv";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { localizeName } from "../domain/templateNames";
import { tNow, useT } from "../i18n/messages";
import { useUiLanguage } from "../i18n/language";
import { localizeThread } from "../domain/threadNames";
import { explainError } from "../dcs/userError";
import { LoadingState } from "./LoadingState";
import { HelpsGuide } from "./screenGuides";
import { guideDid } from "../guide";
import { useAuthorReview } from "./useAuthorReview";

type Props = {
  ctxEncoded: string;
  onClose: () => void;
  announce: (msg: string) => void;
};

type FileMeta = HelpsFile;

/** The kind of help a resource is checked as while it is written: any of the four (`helpKindOf` is for proposals). */
const helpKindOfResource = (resource: string | undefined): HelpKind | undefined =>
  resource === "notas" || resource === "preguntas" || resource === "palabras" || resource === "academia" ? resource : undefined;

/** How a person likes to see an article is kept on their device; without storage it lasts as long as the screen. */
function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* blocked storage */
  }
}

async function readFileOnRef(
  session: GtSession,
  owner: string,
  repo: string,
  filepath: string,
  ref?: string,
): Promise<FileMeta> {
  const config = dcsConfig(session.host);
  const meta = await getContents(config, owner, repo, filepath, {
    token: session.token,
    ref,
  });
  if (Array.isArray(meta)) {
    throw new Error(tNow("he.dirNotFile").replace("{f}", filepath));
  }
  const text = await getRawContent(config, owner, repo, filepath, {
    token: session.token,
    ref,
  });
  return ref ? { text, sha: meta.sha, ref } : { text };
}

/**
 * What the draft of a launch is kept under on this device, and what its work branch is named with. `also`: the
 * team's draft, for a task that corrects it and has no branch of its own.
 */
function keptHelpsOf(decoded: SolverLaunchContext, sess: GtSession | undefined, also: string[] = []): DraftLaunch {
  return draftLaunch(decoded, sess?.host || loadContext()?.host, workBranchParamsFromCtx(decoded), also);
}

/** What a help says, to tell whether it was changed since it was opened. */
const stampOf = (item: HelpsDraftItem) => JSON.stringify([item.text, item.secondary ?? ""]);

/** What each help of a passage says, under its name: what a draft is typed over (see `KeptEntry.typedOver`). */
const stampsOf = (items: HelpsDraftItem[]): Record<string, string> => Object.fromEntries(items.map((item) => [item.id, stampOf(item)]));

const isBlank = (item: HelpsDraftItem) => !item.text.trim() && !(item.secondary ?? "").trim();

/** A file as the editor opens it: on the person's own branch, else the group's draft, else the main branch (`readOpening`). */
async function readFilePreferBranch(
  session: GtSession,
  owner: string,
  repo: string,
  filepath: string,
  branch: string,
  groupDraft: () => Promise<string | undefined>,
): Promise<FileMeta> {
  return readOpening((ref) => readFileOnRef(session, owner, repo, filepath, ref), branch, groupDraft);
}

export function HelpsEditorView({ ctxEncoded, onClose, announce }: Props) {
  const t = useT();
  const language = useUiLanguage();
  const loc = (text: string) => localizeThread(text, language);
  const [noteActions, setNoteActions] = useState<HTMLDivElement | null>(null);
  const [session, setSession] = useState<GtSession | undefined>(() => loadSession());
  const [ctx, setCtx] = useState<SolverLaunchContext | null>(null);
  const [catalog, setCatalog] = useState<CatalogRepo>();
  const [target, setTarget] = useState<HelpsTarget | null>(null);
  const [items, setItems] = useState<HelpsDraftItem[]>([]);
  const [files, setFiles] = useState<Record<string, FileMeta>>({});
  const [branch, setBranch] = useState("");
  const [prUrl, setPrUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [openingPr, setOpeningPr] = useState(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const diagnostics = useSaveDiagnostics(ctx?.resource === "notas" ? "notes" : ctx?.resource === "preguntas" ? "questions" : "helps");
  const [localFailed, setLocalFailed] = useState(false);
  /** Whether the step this editor was opened for is already completed: finishing it is then not offered again. */
  const [stepDone, setStepDone] = useState(false);
  const [finishing, setFinishing] = useState(false);
  /** Asked once more before handing in an article with pieces still to be translated. */
  const beforeFinish = useRef<(() => boolean) | null>(null);
  const [discardPrompt, setDiscardPrompt] = useState(false);
  const [confirming, setConfirming] = useState(false);
  /** What the reviewers said about this draft: shown where the author corrects it. */
  const { rememberUse, savedUses, setReviewSource, reviewAll, reviewOwner, reviewRead, commenter, returnLabel, alreadyDelivered, checkOpen, observeIssue } = useAuthorReview(session, ctx);
  /** The helps whose «Comentar» is open, by id: the box to leave a message about them is there. */
  const [commenting, setCommenting] = useState<ReadonlySet<string>>(() => new Set());
  /** What was typed in a box of «Comentar» and not sent, by help: closing the box on another piece does not lose it. */
  const [unsent, setUnsent] = useState<Readonly<Record<string, string>>>({});
  const loading = useRef(0);
  /**
   * The task that opened the editor does not translate this resource (it harmonizes, it validates): it corrects the
   * team's own helps on their group draft, and has no draft, no work branch and no review of its own.
   */
  const [shared, setShared] = useState(false);
  /** What is kept on this device that may be of this subtarea and was not put in the editor. */
  const [setAside, setSetAside] = useState<KeptDraft<HelpsDraftCacheEntry>[]>([]);
  /** What each help read when it was opened, so only what this person changed is written over the team's file. */
  const opened = useRef<Record<string, string>>({});
  /** Counts edits, so that a save that ends while the person kept typing does not call the draft saved. */
  const editCount = useRef(0);
  /** The save on its way, and the edits it began with (see `save`). */
  const inFlight = useRef<{ promise: Promise<boolean>; edits: number } | null>(null);
  /** The last save failed, and since then nothing was typed nor did the connection come back (see `autosaveDue`). */
  const [failedSinceEdit, setFailedSinceEdit] = useState(false);
  /** The last save found the draft in Door43 changed: trying again finds the same; reopening reads it. */
  const [conflicted, setConflicted] = useState(false);
  /** In a trial that does not write to Door43: what is written was kept in this browser. */
  const [savedOnce, setSavedOnce] = useState(false);
  /** What a save reads, as of now and not as of the render that scheduled it. */
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const filesRef = useRef(files);
  filesRef.current = files;
  const branchRef = useRef(branch);
  branchRef.current = branch;
  /** Whether this screen is still open: a save that ends after it is gone leaves what is kept here alone. */
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  /** A save's result is known to the next one at once, before the screen draws it. */
  const keepFiles = (next: Record<string, FileMeta>) => {
    filesRef.current = next;
    setFiles(next);
  };
  const keepBranch = (next: string) => {
    branchRef.current = next;
    setBranch(next);
  };
  /**
   * What the draft kept on this device says of itself (see `KeptEntry`): whether something in it has not reached
   * Door43, and what Door43 had of the passage when it was typed. Both go on from the draft found here until
   * Door43 answers.
   */
  const unsaved = useRef<boolean | undefined>(undefined);
  const typedOver = useRef<Record<string, string> | undefined>(undefined);
  /** The helps of the passage as files of Door43 have them: read the same way when it opens and after a save. */
  const readItems = useRef<((files: Record<string, FileMeta>) => HelpsDraftItem[]) | null>(null);
  const [pane, setPane] = useState<"edit" | "chapter">("edit");
  const [contextExpanded, setContextExpanded] = useState(() => {
    try {
      return localStorage.getItem("taller.noteDraft.context") === "show";
    } catch {
      return false;
    }
  });
  /** An article is worked piece by piece, each under its source; «todo junto» is the whole text in one box. */
  const [view, setView] = useState<"rows" | "whole">(() => (readPref("taller-article-view") === "whole" ? "whole" : "rows"));
  /** The pieces of the article: the one being written is the only one open, with its source over it. */
  const pieces = usePieces((id) => `help-${id}`);
  const { active, counts: progress } = pieces;
  // «Comentar» belongs to the piece in hand: on another piece it is closed (what was typed stays, see `unsent`).
  useEffect(() => setCommenting(new Set()), [active?.id, active?.index]);
  /** Whether the first piece still to be translated was already opened for whoever came in. */
  const autoOpened = useRef(false);
  /** The files whose starting text was already settled in this opening (see `startingText`). */
  const started = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    const decoded = decodeSolverLaunchContext(ctxEncoded);
    if (!decoded) {
      setError(tNow("se.badContext"));
      return;
    }
    setCtx(decoded);
    setLocalFailed(false);
    started.current = new Set();
    opened.current = {};
    autoOpened.current = false;
    pieces.reset();
    const thisLoad = ++loading.current;
    setReviewSource(undefined);
    setOnlyAsked(null);
    keptAsked.current = new Set();
    const lab = isLabLaunch(decoded);
    const fallbackBranch = portionPrBranchFromCtx(decoded);

    const sess = loadSession();
    setSession(sess);
    const first = loadHelpsDraftCache(keptHelpsOf(decoded, sess));
    setSetAside(first.aside);
    unsaved.current = first.own?.unsaved;
    typedOver.current = first.own?.typedOver;
    readItems.current = null;

    let inventory: InventoryDoc | null = null;
    let pmConfig = undefined;
    if (sess?.token) {
      try {
        pmConfig = await loadPmConfig(sess, decoded.pmOrg);
      } catch {
        pmConfig = undefined;
      }
      try {
        inventory = await loadInventoryFromDcs(
          sess,
          decoded.pmOrg,
          decoded.lang,
          decoded.book,
        );
      } catch {
        inventory = null;
      }
    }

    const resolved = resolveHelpsTarget(
      lab && !decoded.contentOrg.trim()
        ? { ...decoded, contentOrg: "local" }
        : decoded,
      pmConfig,
    );
    if ("error" in resolved) {
      setError(resolved.error);
      return;
    }
    setCatalog({ owner: resolved.owner, ta: resolveResourceRepo("academia", decoded.lang, pmConfig), tw: resolveResourceRepo("palabras", decoded.lang, pmConfig) });
    setTarget(resolved);

    if (!sess?.token) {
      const cache = first.own;
      if (cache) {
        const restored: HelpsDraftItem[] = Object.entries(cache.texts).map(
          ([id, text]) => ({
            id,
            label: id,
            meta: resolved.kind === "tsv" ? "local" : id,
            text,
            secondary: cache.secondary?.[id],
            secondaryLabel: resolved.resource === "preguntas" ? "Respuesta" : undefined,
            filepath: resolved.filepath || id,
            kind: resolved.kind,
          }),
        );
        setItems(restored);
        setBranch(cache.branch || fallbackBranch);
        setDirty(true);
      } else if (lab) {
        setItems(labPlaceholderHelpsItems(decoded, resolved));
        setBranch(fallbackBranch);
      }
      setError(
        lab
          ? tNow("he.labNoSession")
          : tNow("se.noSession"),
      );
      return;
    }

    setBusy(true);
    setError("");
    try {
      // Opened as a translation by a task that only corrects, the editor looked for a draft of that task, found
      // none, and started one from the source: the notes of a harmonization came up in English, «0 de 160», and
      // every later screen read that copy instead of what the team had translated.
      const board = lab ? null : await loadAssignmentsFromDcs(sess, decoded.pmOrg, decoded.lang, decoded.projectId, decoded.contentOrg).catch(() => null);
      const onTeamDraft = Boolean(board?.teams.some((task) => task.id === decoded.taskId)) && !taskHasOwnDraft(board!.teams, decoded.taskId);
      setShared(onTeamDraft);
      let head = first.own?.branch || fallbackBranch;
      if (onTeamDraft) {
        const draft = await teamDraftBranch({ session: sess, owner: resolved.owner, repo: resolved.repo, book: resolved.book, teams: board!.teams, resource: decoded.resource });
        if (!draft) {
          setItems([]);
          setError(tNow("he.sharedNone"));
          return;
        }
        head = draft;
      }
      // A task that corrects the team's helps wrote on the team's draft: that is the branch its draft remembered.
      const launch = keptHelpsOf(decoded, sess, onTeamDraft ? [head] : []);
      const kept = onTeamDraft ? loadHelpsDraftCache(launch) : first;
      setSetAside(kept.aside);
      const cache = kept.own;
      // One opening for every answer of Door43: a draft set aside is set aside once (see `keptDraftOpening`).
      const opening = helpsDraftCacheOpening(launch, cache);
      /**
       * What goes in the editor now that Door43 said what it has: that, or the draft kept here over it. A kept
       * draft is put back only when something in it did not reach Door43 and Door43 still has what it was typed
       * over. Put back whenever it said something else, a draft already saved came back over helps somebody had
       * changed since, and saving wrote the older text over theirs.
       */
      const settle = (
        remote: HelpsDraftItem[],
        // An article is kept as the editor says it; the file has it on its own lines. The same words are not a
        // difference.
        asWritten: (file: string, kept: string) => string = (_file, kept) => kept,
      ): { items: HelpsDraftItem[]; restored: boolean } => {
        const now = stampsOf(remote);
        const keptText = (item: HelpsDraftItem) => {
          const kept = cache?.texts[item.id];
          return kept == null || asWritten(item.text, kept) === item.text ? item.text : kept;
        };
        const inDraft = (item: HelpsDraftItem) => ({ text: keptText(item), secondary: cache?.secondary?.[item.id] ?? item.secondary });
        const same = remote.every((item) => inDraft(item).text === item.text && (inDraft(item).secondary ?? "") === (item.secondary ?? ""));
        // Help by help (#205): what the person wrote, over a help Door43 still has as she found it; what somebody
        // else wrote since, over one she did not touch. Only a help changed on both sides keeps the draft apart.
        const before = cache?.typedOver;
        const keptStamp = (item: HelpsDraftItem) => stampOf({ ...item, ...inDraft(item) });
        const hers = (item: HelpsDraftItem) => keptStamp(item) !== before?.[item.id];
        // A help she wrote in that Door43 no longer has (removed, or out of the passage now) is hers on one side and
        // gone on the other: the draft is kept apart, not put back without it.
        const goneOfHers = (id: string) =>
          !(id in now) && cache?.texts[id] != null && JSON.stringify([cache.texts[id], cache.secondary?.[id] ?? ""]) !== before?.[id];
        // An article whose change in Door43 is already in the draft (her own save, taken for somebody else's by a
        // device before the fix of Fractions) is not changed on both sides: the draft has both.
        const alreadyIn = (item: HelpsDraftItem) => {
          // Only on her own draft, where nobody but she writes: on the team's, the change is somebody else's.
          if (onTeamDraft || item.kind !== "markdown" || before?.[item.id] == null || cache?.texts[item.id] == null) return false;
          const [typed] = JSON.parse(before[item.id]!) as [string, string];
          return articleChangeAlreadyIn(typed, item.text, cache.texts[item.id]!);
        };
        const noneOnBothSides = before
          ? remote.every((item) => keptStamp(item) === now[item.id] || !hers(item) || before[item.id] === now[item.id] || alreadyIn(item)) && !Object.keys(before).some(goneOfHers)
          : undefined;
        const answer = opening.answered({ now, same, blank: remote.every(isBlank), noneOnBothSides });
        const mine = answer.aside;
        if (mine) setSetAside((prev) => [mine, ...prev.filter((draft) => draft.key !== mine.key)]);
        const put = (item: HelpsDraftItem) => (before && !hers(item) ? item : { ...item, ...inDraft(item) });
        // Put back only when something of hers comes back: a draft whose every help Door43 has, or changed where
        // she had not written, has nothing to restore.
        const restored = answer.standing === "restore" && remote.some((item) => stampOf(put(item)) !== now[item.id]);
        opened.current = now;
        typedOver.current = { ...now };
        unsaved.current = restored;
        return { items: restored ? remote.map(put) : remote, restored };
      };
      let review: PortionPrMarker | null = null;
      let reviewBody: string | undefined;
      if (!onTeamDraft && !lab && decoded.issueNumber > 0 && decoded.pmOrg) {
        try {
          const issue = await getPmIssue(sess, decoded.pmOrg, decoded.issueNumber);
          observeIssue(decoded, issue);
          const visible = await resolveVisiblePortionPr({
            session: sess,
            pmOrg: decoded.pmOrg,
            issue,
            workBranch: fallbackBranch,
            username: decoded.username || sess.username,
            book: decoded.book || decoded.projectId,
            taskId: decoded.taskId,
          });
          if (visible.marker) {
            head = visible.marker.head;
            setPrUrl(visible.marker.htmlUrl);
            review = visible.marker;
            reviewBody = issue.body;
          } else {
            setPrUrl("");
          }
        } catch {
          /* offline / missing issue */
        }
      }
      setBranch(head);
      // What this device says it saved on the person's own branch is all there is of it if that branch is gone:
      // taken as saved, the main branch's text was shown and the first key (now the save by itself) wrote over it.
      // Asked of the branch's git ref, not of a read that fails: a file not written yet fails to read too.
      if (!onTeamDraft && !lab && cache?.unsaved === false && cache.branch === head) {
        const there = await getBranchSha(dcsConfig(sess.host), resolved.owner, resolved.repo, head, sess.token).catch(() => undefined);
        if (there === null) opening.lostItsBranch();
      }
      // What the reviewers said is shown in the draft: the author corrects with it in view.
      if (thisLoad !== loading.current) return;
      setReviewSource(review ? { session: sess, marker: review, owner: decoded.username || sess.username, ctx: decoded, body: reviewBody, board } : null);

      // The group's draft a first save cuts the person's branch from (`ensureTaskBranchFromBook`), asked once.
      let groupDraft: Promise<string | undefined> | undefined;
      const groupDraftOf = () =>
        (groupDraft ??= decoded.book
          ? resolveBookBranchName({
              session: sess,
              owner: resolved.owner,
              repo: resolved.repo,
              book: decoded.book,
              taskId: decoded.taskId,
              phaseSlug: decoded.phaseSlug,
              filepath: resolved.filepath,
            }).then((found) => found.bookBranch)
          : Promise.resolve(undefined));

      if (resolved.kind === "tsv" && resolved.filepath) {
        try {
          const filepath = resolved.filepath;
          const file = await (onTeamDraft ? readFileOnRef(sess, resolved.owner, resolved.repo, filepath, head) : readFilePreferBranch(sess, resolved.owner, resolved.repo, filepath, head, groupDraftOf)).catch(async (err) => {
            if (lab || onTeamDraft) throw err;
            // A book the team has not worked yet: its rows are taken from the source and translated in place.
            const board = await loadAssignmentsFromDcs(sess, decoded.pmOrg, decoded.lang, decoded.projectId, decoded.contentOrg).catch(() => null);
            const pkg = resolveSourcePackage(board?.settings);
            const questions = resolved.resource === "preguntas";
            const started = await ensureHelpsFileFromSource({
              session: sess,
              owner: resolved.owner,
              repo: resolved.repo,
              filepath,
              book: resolved.book,
              taskId: decoded.taskId,
              phaseSlug: decoded.phaseSlug,
              source: () => readRaw(sess, pkg.owner, questions ? pkg.tn.replace(/_tn$/, "_tq") : pkg.tn, helpsTsvFilename(questions ? "preguntas" : "notas", resolved.book)),
            });
            if (!started) throw err;
            if (started.created) announce(tNow("he.startedFromSource"));
            return { text: started.text, sha: started.sha, ref: started.bookBranch } as FileMeta;
          });
          setFiles({ [resolved.filepath]: file });
          const tsvResource = resolved.resource === "preguntas" ? "preguntas" : "notas";
          const rowsIn = (text: string) => tsvRowsToDraftItems(tsvResource, filepath, selectTsvRowsForPortion(parseTsvTable(text).rows, decoded, inventory, introOptions(board?.settings)));
          readItems.current = (files) => rowsIn(files[filepath]?.text ?? "");
          const { items: put, restored } = settle(rowsIn(file.text));
          setItems(!put.length && lab ? labPlaceholderHelpsItems(decoded, resolved) : put);
          setDirty(restored);
          if (restored) announce(tNow("se.restored"));
          return;
        } catch (err) {
          if (lab) {
            setItems(labPlaceholderHelpsItems(decoded, resolved));
            setError("");
            return;
          }
          throw err;
        }
      }

      const refs = collectHelpsArticleRefs(decoded, inventory);
      const mdResource = resolved.resource === "academia" ? "academia" : "palabras";
      const drafts = articleRefsToDraftItems(mdResource, refs);
      const nextFiles: Record<string, FileMeta> = {};
      for (const item of drafts) {
        try {
          nextFiles[item.filepath] = await readFilePreferBranch(
            sess,
            resolved.owner,
            resolved.repo,
            item.filepath,
            head,
            groupDraftOf,
          );
        } catch (err) {
          // Only an article that does not exist opens blank: read blank for a failure, saving wrote over it.
          if (!blankOnlyWhenMissing(err)) throw err;
          nextFiles[item.filepath] = { text: "" };
        }
      }
      readItems.current = (files) => drafts.map((item) => ({ ...item, text: files[item.filepath]?.text ?? "" }));
      const { items: nextItems, restored } = settle(readItems.current(nextFiles), articleAsWritten);
      setFiles(nextFiles);
      setItems(nextItems.length || !lab ? nextItems : labPlaceholderHelpsItems(decoded, resolved));
      setDirty(restored);
      if (restored) announce(tNow("se.restored"));
    } catch (err) {
      setError(explainError(err));
    } finally {
      setBusy(false);
    }
  }, [ctxEncoded, announce]);

  useEffect(() => {
    void load();
  }, [load]);

  const title = useMemo(() => {
    if (!ctx) return "Ayudas";
    // An article is named apart from its book; a passage follows it.
    return [bookLabel(ctx.book, language), ctx.ref].filter(Boolean).join(/^\d/.test(ctx.ref ?? "") ? " " : " · ");
  }, [ctx, language]);

  function persistLocal(nextItems: HelpsDraftItem[], nextBranch: string) {
    if (!ctx) return;
    const texts: Record<string, string> = {};
    const secondary: Record<string, string> = {};
    for (const item of nextItems) {
      texts[item.id] = item.text;
      if (item.secondary != null) secondary[item.id] = item.secondary;
    }
    // When storage could not set a conflict aside it still occupies the main key.
    const protectedCopy = setAside.some((draft) => draft.why === "changed" && !draft.key.includes(":aside:"));
    const kept = !protectedCopy && saveHelpsDraftCache(keptHelpsOf(ctx, session, shared && nextBranch ? [nextBranch] : []), {
      texts,
      secondary: Object.keys(secondary).length ? secondary : undefined,
      savedAt: Date.now(),
      branch: nextBranch,
      unsaved: unsaved.current,
      typedOver: typedOver.current,
    });
    diagnostics.noteLocal(kept);
    if (alive.current) setLocalFailed(!kept);
    return kept;
  }

  function updateItem(id: string, patch: Partial<Pick<HelpsDraftItem, "text" | "secondary">>) {
    editCount.current += 1;
    unsaved.current = true;
    const next = itemsRef.current.map((item) => (item.id === id ? { ...item, ...patch } : item));
    itemsRef.current = next;
    setItems(next);
    persistLocal(next, branchRef.current);
    setDirty(true);
    // Another key tries again what failed (see `autosaveDue`).
    setFailedSinceEdit(false);
  }

  /**
   * Returns whether what is written reached Door43. One save at a time: whoever calls while one is on its way waits
   * for it, and saves again only if something was typed since it began. Two writes of the same file at once, the
   * second with the sha the first replaced, were refused as a conflict. `quiet`: the save by itself, which the foot
   * tells; no announcement.
   */
  async function save(opts: { quiet?: boolean; trigger?: SaveTrigger } = {}): Promise<boolean> {
    for (let running = inFlight.current; running; running = inFlight.current) {
      const ok = await running.promise;
      if (inFlight.current === running) inFlight.current = null;
      if (!ok) return false;
      // `dirty` is not asked: in a closure that waited, it is the value of before.
      if (editCount.current === running.edits) return true;
    }
    const promise = saveNow(opts);
    const running = { promise, edits: editCount.current };
    inFlight.current = running;
    try {
      const ok = await promise;
      // A key typed while it was on its way tries again by itself: it is not «nothing typed since».
      setFailedSinceEdit(!ok && Boolean(session) && editCount.current === running.edits);
      if (ok) setConflicted(false);
      return ok;
    } finally {
      if (inFlight.current === running) inFlight.current = null;
    }
  }

  async function saveNow({ quiet = false, trigger = "manual" }: { quiet?: boolean; trigger?: SaveTrigger }): Promise<boolean> {
    const started = Date.now();
    if (!ctx || !target) return false;
    // Read from refs: a save that follows another must write the keys typed meanwhile, over the sha it left.
    const items = itemsRef.current;
    const files = filesRef.current;
    const branch = branchRef.current;
    const editsAtStart = editCount.current;
    const kept = persistLocal(items, branch);
    /**
     * What a save that reached Door43 leaves on this device. What was written while it was on its way is still to
     * be saved, and is what is kept: called saved, and kept again from the text the save began with, it was gone
     * from here though still on screen, and the next opening took it for work that had reached Door43.
     */
    const settleSaved = (head: string, written: Record<string, FileMeta>) => {
      // The screen is gone (left while this save was on its way): what it keeps here is not touched, since the
      // task may already be open again and keeping its own.
      if (!alive.current) return;
      const before = typedOver.current ?? {};
      const now = readItems.current ? readItems.current(written) : items;
      // As the files have it: an article she sent reads back on the file's own lines, and is still hers.
      const sent = stampsOf(sentAsWritten(items, written));
      const after = stampsOf(now);
      typedOver.current = { ...after };
      // Helps somebody else changed on the branch, which this save kept as they left them (`composeOnBranch`):
      // neither what this person found nor what she sent.
      const others = new Set(changedByOthers(before, sent, after));
      const theirs = now.filter((item) => others.has(item.id));
      const onScreen = new Map(itemsRef.current.map((item) => [item.id, item]));
      const untouched = new Map<string, HelpsDraftItem>();
      for (const item of theirs) {
        const shown = onScreen.get(item.id);
        if (sent[item.id] === before[item.id] && shown && stampOf(sentAsWritten([shown], written)[0]!) === sent[item.id]) untouched.set(item.id, item);
      }
      // One she had not touched is shown as they wrote it. Left with the older words on screen, the next save took
      // them for her change and wrote them over theirs.
      if (untouched.size) {
        const keep = (prev: HelpsDraftItem[]) => prev.map((item) => (untouched.has(item.id) && stampOf(sentAsWritten([item], written)[0]!) === sent[item.id] ? { ...item, text: untouched.get(item.id)!.text, secondary: untouched.get(item.id)!.secondary } : item));
        itemsRef.current = keep(itemsRef.current);
        setItems(keep);
        // On the team's draft only what changed here is written: theirs, now on screen, is not.
        if (shared) for (const id of untouched.keys()) opened.current[id] = after[id];
      }
      // One she began to change while this save was on its way was typed over the older words, not theirs: it
      // stays typed over those, and the next save reads the branch and finds it changed on both sides. Taken as
      // typed over theirs, that save wrote hers over theirs with nothing said.
      const raced = theirs.filter((item) => !untouched.has(item.id));
      if (shared) {
        for (const item of raced) typedOver.current[item.id] = before[item.id]!;
      }
      if (raced.length && !shared) {
        const back = { ...written };
        for (const item of raced) {
          typedOver.current[item.id] = before[item.id]!;
          const old = items.find((it) => it.id === item.id);
          if (!old) continue;
          if (target?.kind === "tsv" && target.filepath && back[target.filepath]) {
            const resource = target.resource === "preguntas" ? "preguntas" : "notas";
            // Without its sha: the next save reads the branch rather than write straight over it.
            back[target.filepath] = { ...back[target.filepath]!, text: applyHelpsTsvEdits(back[target.filepath]!.text, [{ id: item.id, fields: tsvFieldsForItem(resource, old) }]), sha: undefined };
          } else if (files[item.filepath]) {
            back[item.filepath] = { ...back[item.filepath], text: files[item.filepath]!.text, sha: undefined };
          }
        }
        keepFiles(back);
      }
      if (editCount.current === editsAtStart) {
        unsaved.current = false;
        setSavedOnce(true);
        setDirty(false);
      }
      // What is kept here says what the screen says: a help shown as they wrote it is not kept with the older words.
      persistLocal(itemsRef.current, head);
    };
    if (!session) {
      if (!quiet) announce(tNow(kept ? "se.savedLocalAnnounce" : "he.localOnlyFail"));
      return false;
    }
    if (isLabLaunch(ctx)) {
      const decision = labWriteDecision(ctx);
      if (decision.mode === "local") {
        if (!kept) return false;
        // As the editor of the text: kept in this browser, which the foot says until the next key. Announced
        // every few seconds, the reason would be read out over and over.
        if (editCount.current === editsAtStart) setDirty(false);
        setSavedOnce(true);
        if (!quiet) announce(loc(decision.reason));
        return true;
      }
      if (decision.mode === "blocked") {
        setError(decision.reason);
        return false;
      }
    }
    const head = branch || portionPrBranchFromCtx(ctx);
    const ownAction = { host: session.host, username: session.username, pmOrg: ctx.pmOrg };
    setSaving(true);
    setError("");
    const nextFiles = { ...files };
    try {
      if (shared) {
        // Straight onto the team's draft, and only what was changed here: there is no work branch nor review.
        const changed = items.filter((item) => opened.current[item.id] !== stampOf(item));
        const message = `TAS: corrección ${target.book} ${ctx.ref} (${ctx.resource}) · #${ctx.issueNumber || "—"}`;
        if (target.kind === "tsv" && target.filepath) {
          const resource = target.resource === "preguntas" ? "preguntas" : "notas";
          const filepath = target.filepath;
          nextFiles[filepath] = await saveTeamHelpsRows({
            session, owner: target.owner, repo: target.repo, filepath, branch: head, message,
            // Check again on every retry. A question and its answer share a row.
            edits: (text) => {
              const latest = stampsOf(readItems.current?.({ [filepath]: { text } }) ?? []);
              return changed.map((item) => {
                if (latest[item.id] !== opened.current[item.id] && latest[item.id] !== stampOf(item)) throw new HelpsConflictError();
                return { id: item.id, fields: tsvFieldsForItem(resource, item) };
              });
            },
          });
        } else {
          for (const item of changed) {
            const remote = files[item.filepath]?.text ?? "";
            const content = articleAsWritten(remote, item.text);
            if (content === remote && files[item.filepath]?.sha) continue;
            const saved = await saveTeamHelpsFile({ session, owner: target.owner, repo: target.repo, filepath: item.filepath, branch: head, content, sha: files[item.filepath]?.sha, message });
            nextFiles[item.filepath] = { text: content, sha: saved.sha };
          }
        }
        for (const item of changed) opened.current[item.id] = stampOf(item);
        keepFiles(nextFiles);
        settleSaved(head, nextFiles);
        announce(tNow("he.savedShared"));
        return true;
      }
      if (!(await checkOpen())) return false;
      const saved = await saveOwnHelps({
        session,
        target,
        task: { book: ctx.book, resource: ctx.resource, taskId: ctx.taskId, phaseSlug: ctx.phaseSlug, username: ctx.username || session.username, issueNumber: ctx.issueNumber },
        items,
        files,
        branch: head,
        message: (item) =>
          item
            ? `TAS: ${item.label}${item.part ? ` (${item.part})` : ""} (${ctx.resource}) · #${ctx.issueNumber || "—"}`
            : `TAS: ${target.book} ${ctx.ref} (${ctx.resource}) · #${ctx.issueNumber || "—"}`,
        passage: (text) => readItems.current?.({ [target.filepath ?? ""]: { text } }) ?? [],
        onWritten: (filepath, file, message, commitSha) => {
          // Known even if a later file fails: written again with the sha it had, it would look like a conflict.
          nextFiles[filepath] = file;
          recordOwnSave(ownAction, ctx.issueNumber, message, commitSha);
        },
        // The branch was made again from the group's draft: what this device calls saved is not there any more.
        onRestored: () => {
          helpsDraftCacheLostItsBranch(keptHelpsOf(ctx, session));
          unsaved.current = true;
        },
      });
      Object.assign(nextFiles, saved.files);
      keepFiles(nextFiles);
      keepBranch(saved.branch);
      settleSaved(saved.branch, nextFiles);
      await savedUses();
      if (!quiet) announce(tNow("se.savedIn"));
      return true;
    } catch (err) {
      recordSaveFailure(diagnostics.editor, trigger, Boolean(kept), started, err, err instanceof HelpsConflictError);
      if (!shared) keepFiles(nextFiles);
      setConflicted(err instanceof HelpsConflictError);
      setError(explainError(err));
      return false;
    } finally {
      setSaving(false);
    }
  }

  /** «Listo para revisión»: what is not saved yet is saved first. Returns whether the review is open. */
  async function openPr(): Promise<boolean> {
    if (dirty && !(await save({ trigger: "finish" }))) return false;
    return openReview();
  }

  /**
   * Opens the review of what is saved in Door43; returns whether it is open. It does not save: whoever calls it has.
   * Saving here too made «Terminé el borrador» save twice, and the second time, with what this screen knew of the
   * file before the first, was refused as a conflict.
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
        throw new Error(tNow("se.noPlan"));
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
      keepBranch(result.marker.head);
      announce(
        result.created
          ? tNow("se.reviewOpened")
          : tNow("se.reviewWasOpen"),
      );
      return true;
    } catch (err) {
      setError(explainError(err));
      return false;
    } finally {
      setOpeningPr(false);
    }
  }

  // The own draft saves itself a moment after the last key; every key starts the wait again (`items` changes).
  const autosaveBlocked = alreadyDelivered || Boolean(ctx && ((isLabLaunch(ctx) && labWriteDecision(ctx).mode === "blocked") || (!shared && !ctx.book)));
  const due = autosaveDue({
    shared,
    hasSession: Boolean(session),
    dirty,
    saving,
    finishing,
    openingPr,
    busy,
    hasItems: items.length > 0,
    confirming,
    blocked: autosaveBlocked,
    failedSinceEdit,
  });
  useEffect(() => {
    if (!due) return;
    const timer = window.setTimeout(() => void save({ quiet: true, trigger: "auto" }), AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
    // `save` reads what it writes from refs; a new `save` each render is not a reason to wait again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due, items]);

  // Leaving before that moment saves at once (#204): what is typed is not left on this device only. Not the wait
  // after a failure: leaving is worth one more try. Not while handing in, which saves by itself.
  const leaveDue = autosaveDue({
    shared,
    hasSession: Boolean(session),
    dirty: true,
    saving: false,
    finishing,
    openingPr,
    busy,
    hasItems: items.length > 0,
    confirming: false,
    blocked: autosaveBlocked,
    failedSinceEdit: false,
  });
  const leave = useSaveOnLeave({ pending: () => leaveDue && unsaved.current === true, save: () => save({ quiet: true, trigger: "leave" }) });
  /** «Volver» could not save: whether to leave what was typed on this device and go. */
  const [leaveFailed, setLeaveFailed] = useState(false);
  const needsExitChoice = dirty && (shared || localFailed);
  const localOnly = !session || Boolean(ctx && isLabLaunch(ctx) && labWriteDecision(ctx).mode === "local");
  const sharedExit = useSharedExit({
    pending: needsExitChoice,
    onClose,
    save: async () => (await save({ trigger: "leave" })) && (localOnly || !unsaved.current),
  });
  async function goBack() {
    if (needsExitChoice) return sharedExit.ask();
    if (await leave()) onClose();
    else setLeaveFailed(true);
  }

  /** After a failed save only, beside handing in: tried again by hand, it says how it went. */
  // Not after a conflict, nor where nothing can be saved: trying again would do nothing new.
  const retry = failedSinceEdit && session && !conflicted && !autosaveBlocked ? (
    <Button type="button" variant="outline" disabled={saving || finishing} onClick={() => void save()}>
      {saving ? t("se.saving") : t("he.retry")}
    </Button>
  ) : null;

  // The connection came back: what failed to save is tried again, once.
  useEffect(() => {
    const back = () => setFailedSinceEdit(false);
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, []);

  // Whether the step this editor was opened for is already completed.
  useEffect(() => {
    setStepDone(false);
    if (!session || !ctx?.stepId || !ctx.issueNumber || isLabLaunch(ctx)) return;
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
   * one action, as in the editor of the text. Before, these were three (save, «Listo para revisión», and «Terminé»
   * back in the list), and whoever stopped after the second left a subtarea in review that still said «Borrador».
   */
  async function finish(left: number, meant = false, allowUnsent = false) {
    if (!session || !ctx?.stepId || !ctx.issueNumber) return;
    // An article with pieces still in the source language is handed in only by somebody who means to. They are
    // asked apart from the button: asked in the bar itself, pressing it twice was the answer, read or not.
    if (left && !meant) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    if (isNotes && !allowUnsent && Object.values(unsent).some(text => text.trim())) {
      setDiscardPrompt(true);
      return;
    }
    setFinishing(true);
    setError("");
    try {
      const restored = beforeFinish.current?.();
      const revision = editCount.current;
      if ((dirty || restored) && !(await save({ trigger: "finish" }))) return;
      if (revision !== editCount.current) return;
      if (!(await openReview())) return;
      if (revision !== editCount.current) return;
      if (!(await checkOpen()) || revision !== editCount.current) return;
      await completeStepFromTool({ session, pmOrg: ctx.pmOrg, issueNumber: ctx.issueNumber, stepId: ctx.stepId });
      announce(tNow("se.finished"));
      // Back to the list only when no other step of this subtarea opens: there, the next passage is offered.
      await goOnAfterStep(session, ctx, () => {
        markThen(ctx.issueNumber, "finished");
        onClose();
      });
    } catch (err) {
      setError(explainError(err));
    } finally {
      setFinishing(false);
      setConfirming(false);
    }
  }

  // A note or a question is translated beside the source texts of its chapter; an article is not of one passage.
  const isNotes = target?.resource === "notas";
  const noteDraft = isNotes && !shared;
  const hideContext = noteDraft && !contextExpanded;
  const wantsSources = target?.kind === "tsv";
  const range = ctx ? portionRange(ctx.ref, ctx.chapter) : null;
  const { helps: sourceHelps, lang: sourceLang, owner: sourceOwner, pkg: sourcePkg, loaded: sourceRead } = useSourceHelps(session, ctx, target, items);
  // Without a session nothing is read: the article is then edited whole, as before.
  const sourceReady = sourceRead || !session;

  // An article with nothing translated yet starts from the source as it is today (see `startingText`). It is not a
  // change of whoever opened it: nothing is saved until something is written.
  useEffect(() => {
    if (!sourceRead || target?.kind !== "markdown") return;
    // Settled once for each file, with the text it has when its source arrives.
    const fresh: Record<string, string> = {};
    for (const item of items) {
      if (item.kind !== "markdown" || started.current.has(item.id)) continue;
      started.current.add(item.id);
      const from = sourceHelps[item.id]?.text;
      const text = from ? startingText(from, item.text) : null;
      if (text !== null) fresh[item.id] = text;
    }
    if (Object.keys(fresh).length) setItems((prev) => prev.map((item) => (item.id in fresh ? { ...item, text: fresh[item.id]! } : item)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceRead, sourceHelps, target?.kind]);

  const articles = items.filter((item) => item.kind === "markdown");
  // What is worked piece by piece: an article, and each note and question of a passage, a question with its answer
  // (see `helpTexts`). The rest is edited whole, in a box.
  const texts = useMemo(() => helpTexts(items, sourceHelps, { articlesWhole: view === "whole" }), [items, sourceHelps, view]);
  const textOf = new Map(texts.map((text) => [text.id, text]));
  // What the team's own sentences on this screen show to be words of its language too («altar», a name).
  const known = useMemo(() => knownWords(texts), [texts]);
  const introName = (item: HelpsDraftItem) => (item.intro === "book" ? t("fa.bookIntro") : t("fa.chapterIntro").replace("{n}", String(item.chapter ?? "")));
  const canUseRows = articles.some((item) => Boolean(sourceHelps[item.id]?.text) && rowsPossible(sourceHelps[item.id]!.text, item.text));
  // Counted, and named, as whoever translates counts: the paragraphs of an article, the notes or the questions of a passage.
  const unit = target?.kind !== "tsv" ? "" : target.resource === "preguntas" ? "Questions" : "Notes";
  const { left: pending, total: toTranslate } = helpsLeft(texts, progress, unit ? "help" : "piece");
  const countKnown = sourceReady && texts.every((text) => progress[text.id]);
  // A correction of the team's helps is not the work of the step the editor was opened from (a checklist counts its own).
  useStepWork(session, ctx, toTranslate - pending, toTranslate, { on: countKnown && !alreadyDelivered && !stepDone && !finishing && !shared });
  /** Whether the notes or the questions of the passage are worked by pieces: how is said once, over them all. */
  const helpsHint = Boolean(unit) && texts.some((text) => !text.item.intro);
  // A draft nobody has translated a piece of is not a draft yet: there is nothing to hand in.
  const allByPieces = items.length > 0 && items.every((item) => textOf.has(item.id) && (item.secondary === undefined || textOf.has(answerTextId(item.id))));
  const nothingDone = allByPieces && toTranslate > 0 && texts.every((text) => progress[text.id]) && texts.every((text) => progress[text.id]!.done === 0);
  const partLabel = (item: HelpsDraftItem) => (item.part === "title" ? t("he.partTitle") : item.part === "sub-title" ? t("he.partSubtitle") : articles.some((other) => other.part) ? t("he.partBody") : item.label);
  /** The texts worked by pieces, as they follow one another: the title of an article, the line under it, its body. */
  // The references to passages of an article are written by the app, in the language the team translates into.
  const makePiece = useMemo(() => {
    const nameOf = bookNamesIn(ctx?.lang);
    return nameOf ? (piece: string) => localPassages(piece, nameOf) : undefined;
  }, [ctx?.lang]);
  // The examples an article takes from the Bible stories: each is translated from its frame as the team already
  // has it. A story is read once the source is, as the team has it and as the source does, the two together: the
  // source's says which sentences of the frame an example is, to propose the team's. A team with no stories is
  // shown nothing.
  const [stories, setStories] = useState<Record<number, { team: string[]; source: string[] }>>({});
  const quoted = target?.kind === "markdown" && sourceRead ? [...new Set(items.flatMap((item) => storiesIn(sourceHelps[item.id]?.text ?? "")))].join(",") : "";
  useEffect(() => {
    if (!session || !ctx || !quoted) return;
    let alive = true;
    const ours = teamStoriesRepo(ctx);
    const theirs = sourceOwner && sourceLang ? sourceStoriesRepo(sourceOwner, sourceLang) : null;
    for (const story of quoted.split(",").map(Number)) {
      void Promise.all([loadStoryFrames(session, ours.owner, ours.repo, story), theirs ? loadStoryFrames(session, theirs.owner, theirs.repo, story) : Promise.resolve([] as string[])]).then(
        ([team, source]) => alive && team.length && setStories((prev) => (prev[story] ? prev : { ...prev, [story]: { team, source } })),
      );
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoted, session?.token, ctx?.lang, ctx?.contentOrg, sourceOwner, sourceLang]);
  /** The frame of the team's stories that goes with a piece of the source, when it is an example that quotes one. */
  const frameOf = (sourcePiece: string) => {
    const ref = storyRefOf(sourcePiece);
    const story = ref ? stories[ref.story] : undefined;
    const frame = story?.team[ref!.frame - 1];
    return ref && frame ? { ref, frame, sourceFrame: story!.source[ref.frame - 1] ?? "" } : null;
  };
  // Such a piece is made by touching words of the frame: it opens without the keyboard. The pieces of each source are worked
  // out here because a piece is opened by its place, from outside the article («Siguiente» of the one before it).
  const sourcePieces = useMemo(
    () => Object.fromEntries(items.filter((item) => item.kind === "markdown").map((item) => [item.id, (articleRows(sourceHelps[item.id]?.text ?? "", "") ?? []).map((row) => row.source)])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sourceRead, items.length],
  );
  const opensQuiet = (id: string, index: number) => Boolean(frameOf(sourcePieces[id]?.[index] ?? ""));
  const inPieces = texts.map((text) => text.id);
  // The notes or the questions of a passage are shown one at a time, with where it is among them all and the list
  // of them a touch away (C6): under the one being written the other 26 followed in grey, nine screens of them. The
  // others stay mounted, hidden: each counts its own pieces, and the arrows go on into the next one.
  const entries = useMemo(() => (unit ? helpEntries(items, sourceHelps) : []), [unit, items, sourceHelps]);
  const oneAtATime = entries.length > 1;
  const [entryId, setEntryId] = useState("");
  const activeEntry = active ? textOf.get(active.id)?.item.id : undefined;
  // The help of the piece in hand is the one shown; once that piece closes, it stays.
  if (activeEntry && activeEntry !== entryId) setEntryId(activeEntry);
  const currentEntry = activeEntry ?? (entries.some((entry) => entry.id === entryId) ? entryId : (entries[0]?.id ?? ""));
  const [listOpen, setListOpen] = useState(false);
  /** Only the helps the review asked about, or all; `null` until the comments are known. */
  const [onlyAsked, setOnlyAsked] = useState<boolean | null>(null);
  /** The helps asked about in this visit: one whose comment is answered stays where it was found. */
  const keptAsked = useRef<Set<string>>(new Set());
  const pendingEntries = new Set(texts.filter((text) => progress[text.id] && progress[text.id]!.done < progress[text.id]!.total).map((text) => text.item.id));
  const itemOf = (id: string) => items.find((item) => item.id === id);
  const bookName = bookLabel((ctx?.book || "").toUpperCase(), language);
  const entryName = (entry: HelpEntry) => (entry.kind === "intro" ? introName(itemOf(entry.id)!) : entry.ref);
  const positionOf = (entry: HelpEntry) => {
    // Going through the helps the review asked about: where it is among those.
    if (askedOnly && askedView.some((row) => row.id === entry.id)) {
      const { index, total } = entryPosition(askedView, entry.id);
      return t("rv.positionAsked").replace("{name}", entry.kind === "intro" ? entryName(entry) : `${bookName} ${entry.ref}`.trim()).replace("{n}", String(index)).replace("{total}", String(total));
    }
    const { index, total } = entryPosition(entries, entry.id);
    const where = entry.kind === "intro" ? t("he.positionIntro").replace("{name}", entryName(entry)) : t(isNotes ? "he.positionNote" : "he.positionQuestion").replace("{ref}", `${bookName} ${entry.ref}`.trim());
    return where.replace("{n}", String(index)).replace("{total}", String(total));
  };
  /** Another help chosen from the list: its first piece still to translate is opened (or its first), without the keyboard. */
  function pickEntry(id: string) {
    setListOpen(false);
    // One outside the helps asked about: the group no longer says where it is.
    if (askedOnly && !askedView.some((row) => row.id === id)) setOnlyAsked(false);
    setEntryId(id);
    const own = texts.filter((text) => text.item.id === id);
    const left = own.find((text) => (progress[text.id]?.firstPending ?? -1) >= 0);
    const to = left ? { id: left.id, index: progress[left.id]!.firstPending } : own[0] ? pieces.after(own.map((text) => text.id), own[0].id, -1) : null;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (to) pieces.show(to.id, to.index);
    else {
      // A help written whole, in a box: nothing to open, it is shown from its top.
      pieces.setActive(null);
      if (pieces.pane.current) pieces.pane.current.scrollTop = 0;
    }
  }
  // With large letters a note fills the panel of a phone: its box came up under the bar that sticks to the foot of
  // the panel, and only a sliver of it showed. When a piece opens, its box and that bar are brought whole into view;
  // the note scrolls up, and is read by scrolling back.
  useEffect(() => {
    const pane = pieces.pane.current;
    if (!pane || !active) return;
    const frame = requestAnimationFrame(() => {
      const editor = document.getElementById(`help-${active.id}-row-${active.index}`)?.querySelector<HTMLElement>(".mde");
      if (!editor || !editor.getClientRects().length || !window.matchMedia("(max-width: 63.999rem)").matches) return;
      // Start with the quotation or, when hidden, the source note. When stepping with the keyboard
      // up, keep the active input above the controls instead.
      if (oneAtATime && (hideContext || editor.closest(".ab-open")?.querySelector(".note-reader")) && !editor.contains(document.activeElement)) {
        pane.scrollTop = 0;
        return;
      }
      // The bar sticks to the foot of the panel less its padding, so that is the line the box has to end above.
      const top = pane.getBoundingClientRect().top;
      const foot = pane.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(pane).paddingBottom) || 0);
      const box = editor.getBoundingClientRect();
      // Taller than the room there is: its top is shown, where it is written in.
      if (box.height > foot - top - 16) pane.scrollTop += box.top - top - 8;
      else if (box.bottom > foot - 8) pane.scrollTop += box.bottom - foot + 8;
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id, active?.index]);
  /** The first piece still to be translated is opened and brought onto the screen: where to go on from. */
  function toFirstPending() {
    const first = texts.find((text) => (progress[text.id]?.firstPending ?? -1) >= 0);
    if (!first) return;
    // On a phone it may be called from the chapter: the help is what is gone to.
    setPane("edit");
    pieces.show(first.id, progress[first.id]!.firstPending);
  }

  // What a reviewer said is shown where it is about: with its paragraph in an article or an introduction, with its
  // verse in the notes and the questions (their pieces have no name of their own). The rest (about the whole draft,
  // or about something that is no longer here) goes over the draft.
  const refOfPiece = (text: HelpText, index: number) => (text.item.kind === "markdown" ? pieceRef(text.item.filepath, index) : text.item.intro ? introPieceRef(text.item.chapter, index) : null);
  const verseOf = (item: HelpsDraftItem) => (item.kind === "tsv" && item.chapter && item.verse ? `${item.chapter}:${item.verse}` : "");
  // Several notes may be of one verse: a comment names its note (`helpRowRef`) and is shown over it. One from before
  // names only the verse, and is shown once, with the first of them.
  const firstOfVerse = new Map<string, string>();
  for (const item of items) if (verseOf(item) && !firstOfVerse.has(verseOf(item))) firstOfVerse.set(verseOf(item), item.id);
  const rowRef = (item: HelpsDraftItem) => (verseOf(item) ? helpRowRef(verseOf(item), item.id) : "");
  /** What the box of a place says now, in the form of the box: a note or a question by its row, a paragraph by its name. */
  const boxTextAt = useMemo(() => {
    const found = new Map<string, PieceText>();
    for (const item of items) {
      if (item.kind === "tsv" && verseOf(item)) found.set(rowRef(item), { text: noteFromTsv(item.text), ...(item.secondary !== undefined ? { secondary: noteFromTsv(item.secondary) } : {}) });
    }
    for (const text of texts) {
      if (text.field !== "text" || !refOfPiece(text, 0)) continue;
      articleRows(text.source, text.value)?.forEach((row, index) => found.set(refOfPiece(text, index)!, { text: row.draft }));
    }
    return (ref: string) => found.get(ref);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, texts]);
  /** What still asks something of the author: a proposal her box already says is used holds nothing. */
  const reviewComments = useMemo(() => openComments(reviewAll, reviewOwner, boxTextAt), [reviewAll, reviewOwner, boxTextAt]);
  /** Keep resolved feedback and applied proposals visible without counting them as pending. */
  const reviewShown = useMemo(
    () => reviewAll.filter((row) => reviewComments.includes(row) || (row.by.toLowerCase() !== reviewOwner.toLowerCase() && (
      row.accepted || (row.resolved && row.ref) || (row.proposal && proposalUsed(row.proposal, boxTextAt(row.ref)))
    ))),
    [reviewAll, reviewComments, reviewOwner, boxTextAt],
  );
  /** Only in her own draft, never in the team's (`shared`). */
  const ownDraft = !shared && Boolean(reviewOwner && session?.username && reviewOwner.toLowerCase() === session.username.toLowerCase());
  const commentsOn = (text: HelpText, index: number, withUsed = false) => {
    const ref = refOfPiece(text, index);
    return ref ? (withUsed ? reviewShown : reviewComments).filter((row) => row.ref === ref) : [];
  };
  const commentsOfVerse = (item: HelpsDraftItem, withUsed = false) => {
    const verse = verseOf(item);
    if (!verse) return [];
    return (withUsed ? reviewShown : reviewComments).filter((row) => (rowRef(item) !== verse && row.ref === rowRef(item)) || (row.ref === verse && firstOfVerse.get(verse) === item.id));
  };
  // Until the pieces of the article are known, no comment can be said to be about none of them.
  const placesKnown = countKnown;
  const places = new Set([
    ...firstOfVerse.keys(),
    ...items.map(rowRef).filter(Boolean),
    ...texts.flatMap((text) => Array.from({ length: progress[text.id]?.count ?? 0 }, (_, index) => refOfPiece(text, index)).flatMap((ref) => (ref ? [ref] : []))),
  ]);
  const generalComments = placesKnown ? reviewComments.filter((row) => !places.has(row.ref)) : [];
  const placedComments = placesKnown ? reviewComments.length - generalComments.length : 0;
  // The helps the review asked about: the author goes through those, and the others are a touch away.
  const askedAt = new Set(
    placesKnown
      ? entries
          .filter((entry) => {
            const item = itemOf(entry.id);
            const own = texts.filter((text) => text.item.id === entry.id);
            return Boolean(item && commentsOfVerse(item).length) || own.some((text) => Array.from({ length: progress[text.id]?.count ?? 0 }, (_, index) => index).some((index) => commentsOn(text, index).length));
          })
          .map((entry) => entry.id)
      : [],
  );
  const reviewGroup = askedGroup(entries, askedAt, new Set(), keptAsked.current);
  for (const id of askedAt) keptAsked.current.add(id);
  // Chosen once, when the comments are first known: to the helps asked about, if there are any.
  if (onlyAsked === null && placesKnown && reviewRead) setOnlyAsked(reviewGroup.ids.length > 0);
  const askedOnly = Boolean(onlyAsked) && oneAtATime && reviewGroup.ids.length > 0;
  const askedFilterShown = oneAtATime && sourceReady && reviewGroup.ids.length > 0;
  const askedView = shownEntries(entries, reviewGroup, askedOnly);
  const askedIds = new Set(askedView.map((entry) => entry.id));
  /** What the arrows go through: the pieces of the helps in view. */
  // The help in hand goes along: arrows from one outside the group still lead on, and back.
  const walk = askedOnly ? texts.filter((text) => askedIds.has(text.item.id) || text.item.id === currentEntry).map((text) => text.id) : inPieces;
  const chooseAsked = (only: boolean) => {
    setOnlyAsked(only);
    if (only && !reviewGroup.ids.includes(currentEntry)) pickEntry(reviewGroup.ids[0]!);
  };
  // Opened on a help nothing was asked about (no place in the link): the first one asked about is brought instead.
  useEffect(() => {
    if (onlyAsked && reviewGroup.ids.length && !active && !reviewGroup.ids.includes(currentEntry)) pickEntry(reviewGroup.ids[0]!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onlyAsked]);
  /** The first piece somebody commented on, as the draft reads: a paragraph, or the first help of a verse. */
  const firstCommented = (): ActivePiece | null => {
    for (const text of texts) {
      for (let index = 0; index < (progress[text.id]?.count ?? 0); index++) if (commentsOn(text, index).length) return { id: text.id, index };
      if (text.field === "text" && commentsOfVerse(text.item).length) return { id: text.id, index: 0 };
    }
    return null;
  };
  const toFirstComment = () => {
    const piece = firstCommented();
    if (piece) return pieces.show(piece.id, piece.index);
    const first = items.find((item) => commentsOfVerse(item).length);
    if (!first) return;
    // A help written whole has no piece to open: the one open would keep its own help in sight.
    flushSync(() => {
      pieces.setActive(null);
      setEntryId(first.id);
    });
    document.getElementById(`help-at-${first.id}`)?.scrollIntoView({ block: "center" });
  };
  const when = (iso: string) => (iso ? new Date(iso).toLocaleDateString(language, { day: "numeric", month: "short" }) : "");
  /**
   * A comment as it is read over its piece. `item`: the note or question it is about, whose box a proposal for exactly
   * its row is put in; `box`: the paragraph it is about, with its box.
   */
  const commentRow = (row: ReviewComment, withRef = false, at?: { item?: HelpsDraftItem; box?: { text: string; write: (markdown: string) => void } }) => {
    const item = at?.item;
    const inThread = isNotes;
    const exact = Boolean(item && verseOf(item) && row.ref === rowRef(item) && rowRef(item) !== verseOf(item));
    return (
      <li key={row.id} className={inThread ? "rv-comment review-card" : "rv-comment"} data-comment={row.id} data-proposal={row.proposal ? "true" : undefined}>
        {inThread && withRef && row.ref && <p className="rv-comment__where">{row.ref}</p>}
        {inThread && (
          <CommentHeader author={row.by ? commenter(row.by) : ""} at={row.at} edited={row.edited}>
            {row.resolved && <span className="rv-comment__done"><Check size={14} aria-hidden /> {t("rv.resolved")}</span>}
            {reviewComments.includes(row) && <span className="rv-comment__state">{t("rv.stateOpen")}</span>}
          </CommentHeader>
        )}
        {row.proposal ? (
          <ProposalUse
            proposal={row.proposal}
            accepted={row.accepted}
            now={item ? (exact ? boxTextAt(row.ref) : undefined) : at?.box ? { text: at.box.text } : undefined}
            own={ownDraft && !row.resolved}
            what="piece"
            markdown
            onUse={(next) => {
              if (item && exact) updateItem(item.id, { text: noteToTsv(next.text), ...(next.secondary !== undefined ? { secondary: noteToTsv(next.secondary) } : {}) });
              else if (at?.box) at.box.write(next.text);
              else return;
              rememberUse(row);
            }}
          />
        ) : (
          <CitedComment text={row.text} />
        )}
        {!inThread && <p className="rv-comment__meta">{[withRef ? row.ref : "", row.resolved ? t("rv.resolved") : "", row.by ? commenter(row.by) : "", when(row.at)].filter(Boolean).join(" · ")}</p>}
      </li>
    );
  };

  // Whoever comes in finds a piece already open: where to start, and how it is done. Somebody who was told something
  // about a paragraph comes to correct it, and finds that one; otherwise, the first still to be translated. It is
  // not focused: on a phone that would raise the keyboard over an article nobody has looked at yet.
  useEffect(() => {
    if (autoOpened.current || !sourceReady || !(reviewRead || !session)) return;
    if (!texts.length || texts.some((text) => !progress[text.id])) return;
    autoOpened.current = true;
    // Opened from a comment about a paragraph, or about a verse (the conversation): that one, before any other.
    const ofVerse = ctx?.focus
      ? (texts.find((text) => text.field === "text" && rowRef(text.item) === ctx.focus) ?? texts.find((text) => text.field === "text" && verseOf(text.item) === ctx.focus))
      : undefined;
    const focused = ctx?.focus
      ? (texts.map((text) => ({ id: text.id, index: Array.from({ length: progress[text.id]?.count ?? 0 }, (_, at) => refOfPiece(text, at)).indexOf(ctx.focus!) })).find((piece) => piece.index >= 0) ??
        (ofVerse ? { id: ofVerse.id, index: 0 } : undefined))
      : undefined;
    const commented = firstCommented();
    const first = texts.find((text) => progress[text.id]!.firstPending >= 0);
    if (focused) pieces.show(focused.id, focused.index);
    else if (commented) pieces.show(commented.id, commented.index);
    else if (first) pieces.show(first.id, progress[first.id]!.firstPending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress, view, reviewRead, sourceReady]);

  // Opened from a comment about a verse: the first note or question of that verse is brought into view.
  const verseFocused = useRef(false);
  useEffect(() => {
    if (verseFocused.current || busy || !ctx?.focus) return;
    const first = items.find((item) => rowRef(item) === ctx.focus) ?? items.find((item) => verseOf(item) === ctx.focus);
    if (!first) return;
    verseFocused.current = true;
    // A help with pieces is opened by the first piece the comment is about; one written whole is shown as it is.
    if (!textOf.has(first.id)) {
      // Nothing else is opened for whoever came in: it would put its own help in sight instead of this one.
      autoOpened.current = true;
      pieces.setActive(null);
      setEntryId(first.id);
    }
    requestAnimationFrame(() => document.getElementById(`help-at-${first.id}`)?.scrollIntoView({ block: "center" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, busy, ctx?.focus]);

  const { sources, done: sourcesDone } = useHelpSourcesRead(session, (ctx?.book || "").toUpperCase(), range?.chapter ?? 0, Boolean(wantsSources));
  function toggleContext() {
    setPane("edit");
    setContextExpanded(!contextExpanded);
    if (pieces.pane.current) pieces.pane.current.scrollTop = 0;
    try {
      localStorage.setItem("taller.noteDraft.context", contextExpanded ? "hide" : "show");
    } catch {
      // Keep the preference for this session when storage is unavailable.
    }
  }
  // The chapter sits beside the note on desktop and in its own panel on mobile.
  const withColumn = Boolean(!hideContext && wantsSources && range);
  const chapterAction = noteDraft && withColumn && range ? (
    <button type="button" className="he-read-chapter" aria-controls="he-chapter" onClick={() => setPane("chapter")}>
      <BookOpen size={16} aria-hidden />{t("hs.tabChapter").replace("{n}", String(range.chapter))}
    </button>
  ) : null;
  const helpInHand = items.find((item) => item.id === currentEntry) ?? (items.length === 1 ? items[0] : undefined);
  const chapterFocus = useMemo<ChapterFocus | null>(
    () =>
      helpInHand && !helpInHand.intro && helpInHand.verse && helpInHand.chapter === range?.chapter
        ? { verse: helpInHand.verse, quote: isNotes ? (helpInHand.quote ?? "") : "", occurrence: helpInHand.occurrence ?? 1, whole: !isNotes || !helpInHand.quote, question: !isNotes }
        : null,
    [helpInHand?.id, helpInHand?.verse, helpInHand?.quote, helpInHand?.occurrence, isNotes, range?.chapter], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // What the piece in hand calls for by its own words, among what the step and the team ask: said under its source.
  const hintsFor = useItemHints(session, ctx);
  // How the team's helps speak to the translator: a help that says otherwise is pointed out while it is written.
  const address = helpsAddressOf(ctx?.pmOrg);
  // What Taller finds while a help is written is checked as the kind of help the editor has open.
  const checksKind = helpKindOfResource(ctx?.resource);
  const decisionsIn = useTextDecisions(session, ctx);

  /**
   * «Comentar» under a help, and what was left said about it, read under it: for whoever reviews it and whoever
   * harmonizes it after. Not in a trial (nothing is saved there), and not without a session.
   */
  const stepRowOf = (item: HelpsDraftItem) => {
    const about = helpMessageAbout(ctx?.resource, item);
    if (!session || !ctx || isLabLaunch(ctx) || !about || !ctx.book || !ctx.pmOrg || !ctx.projectId) return undefined;
    const on = commenting.has(item.id);
    const sayId = `say-${item.id}`;
    const setOn = (open: boolean, back = false) => {
      setCommenting((prev) => {
        const next = new Set(prev);
        if (open) next.add(item.id);
        else next.delete(item.id);
        return next;
      });
      // Closed by the person (cancel, or sent), the focus goes back to the button that opened it.
      if (!open && back) requestAnimationFrame(() => document.getElementById(sayId)?.focus());
    };
    const lede = item.intro ? "hm.ledeCommentIntro" : item.kind === "markdown" ? "hm.ledeCommentArticle" : ctx.resource === "preguntas" ? "hm.ledeCommentQuestion" : "hm.ledeCommentNote";
    return {
      start: (
        <button type="button" id={sayId} className="ab-say" aria-expanded={on} aria-controls={on ? `${sayId}-box` : undefined} onClick={() => setOn(!on, true)}>
          <MessageSquare size={16} aria-hidden /> {t("hm.comment")}
        </button>
      ),
      under: (
        <HelpMessages key={item.id} session={session} pmOrg={ctx.pmOrg} lang={ctx.lang} projectId={ctx.projectId} book={ctx.book} chapter={item.chapter ?? ctx.chapter} verse={item.verse ?? 0} about={about} resource={ctx.resource} taskName={ctx.taskName} lede={on ? t(lede) : ""} id={`${sayId}-box`} draft={unsent[item.id] ?? ""} onDraft={(text) => setUnsent((prev) => ({ ...prev, [item.id]: text }))} showForm={on} onClose={() => setOn(false, true)} placeholder={t("hm.commentPlaceholder")} sendLabel={t("hm.commentSend")} />
      ),
    };
  };

  /** A text worked by pieces, tied to the piece that is open on the screen, the way on from it and what is left. */
  const piecesOf = (text: HelpText, extra: Partial<React.ComponentProps<typeof ArticleBlocks>> = {}, key?: string) => (
    <ArticleBlocks
      key={key}
      id={`help-${text.id}`}
      source={text.source}
      value={text.value}
      // A table file keeps the line breaks of a text written out; an article is markdown as it is.
      onChange={(md) => {
        updateItem(text.item.id, text.field === "secondary" ? { secondary: noteToTsv(md) } : { text: text.item.kind === "markdown" ? md : noteToTsv(md) });
        if (md.trim()) guideDid("he:wrote");
      }}
      book={ctx?.book}
      open={active?.id === text.id ? active.index : null}
      onOpen={(index, element) => pieces.open(text.id, index, element, opensQuiet(text.id, index))}
      onProgress={(done, total, firstPending, count, made) => pieces.report(text.id, done, total, firstPending, count, made)}
      hasNext={active?.id === text.id ? Boolean(pieces.after(walk, text.id, active.index)) : false}
      onNext={(index) => {
        guideDid("he:next");
        pieces.next(walk, text.id, index, opensQuiet);
      }}
      hasPrev={active?.id === text.id ? Boolean(pieces.before(walk, text.id, active.index)) : false}
      onPrev={(index) => pieces.prev(walk, text.id, index, opensQuiet)}
      arrows={{ prev: t("he.prevHelp"), next: t("he.nextHelp") }}
      stepRow={stepRowOf(text.item) ?? {}}
      onDone={() => {
        guideDid("he:next");
        if (finishInSummary) setListOpen(true);
        else pieces.close();
      }}
      marksOf={(index) => commentsOn(text, index).length}
      above={(index, box) => (commentsOn(text, index, true).length ? <ul className="rv-comments">{commentsOn(text, index, true).map((row) => commentRow(row, false, { box }))}</ul> : null)}
      known={known}
      // First what the glossary decided about the words this piece says: it answers before the reminders ask.
      hints={hideContext ? undefined : (row) => <Hints compact={isNotes && !text.item.intro} lead={t("sa.mind")} lines={[...decisionsIn(row.source), ...hintsFor(row.source)]} />}
      address={address}
      checks={checksKind}
      {...extra}
    />
  );
  /** One help as the screen shows it: by pieces, or whole in a box. */
  const shownHelp = (item: HelpsDraftItem) => {
    const rows = commentsOfVerse(item, true);
    const list = rows.length ? <ul className="rv-comments">{rows.map((row) => commentRow(row, false, { item }))}</ul> : null;
    const thread = isNotes && list ? <NoteReviewThread count={rows.length}>{list}</NoteReviewThread> : list;
    const main = textOf.get(item.id);
    const answer = textOf.get(answerTextId(item.id));
    // The source says how a help is shown (by pieces, or whole in a box): until it is read, none is.
    if (!sourceReady) return null;
    if (item.kind === "markdown" && main)
      // An article reads as one text: its title, the line under it and its body follow one another.
      return piecesOf(
        main,
        {
          part: item.part,
          make: makePiece,
          beside: (row, box) => {
            const ours = frameOf(row.source);
            return ours ? (
              <StoryExample
                key={row.source}
                name={t("ab.storyName").replace("{ref}", `${ours.ref.story}:${ours.ref.frame}`)}
                frame={ours.frame}
                sourceFrame={ours.sourceFrame}
                sourcePiece={row.source}
                // What the article is about, as its title says it in the team's language.
                terms={termsOf(item.text)}
                text={box.text}
                onWrite={box.write}
                hand={box.hand}
                onHand={box.setHand}
                goOn={box.goOn}
                next={box.next}
              />
            ) : null;
          },
        },
        item.id,
      );
    if (item.intro && main)
      return (
        // An introduction is pages long: it reads as text and is translated a paragraph at a time, as an article.
        <section key={item.id} className="he-intro">
          {oneAtATime ? null : <h2 className="he-intro__name">{introName(item)}</h2>}
          {/* Said once: over the notes of the passage when there are any, here when the introduction is all there is. */}
          {helpsHint ? null : <p className="ab-hint">{t("he.rowsHint")}</p>}
          {piecesOf(main)}
        </section>
      );
    if (main)
      return (
        // A note or a question reads as the source has it until it is translated; touched, it opens with its
        // source over an empty box. Its verse is said once, over the first help of that verse.
        <div key={item.id} id={`help-at-${item.id}`} className="he-note">
          {verseOf(item) ? firstOfVerse.get(verseOf(item)) === item.id && !oneAtATime ? <h2 className="he-note__ref">{verseOf(item)}</h2> : null : <p className="scripture-editor__source">{item.meta}</p>}
          {!isNotes && thread}
          {piecesOf(main, {
            notePanel: isNotes,
            noteThread: isNotes ? thread : null,
            beforeFinish: noteDraft ? beforeFinish : undefined,
            finishAction: finishInSummary && countKnown && toTranslate > 0 && !pending && !showSaveWarning ? finishAction : null,
            saveStatus: noteDraft && (!alreadyDelivered || dirty) ? (
              <div className="he-save-status" role="status" aria-atomic="true">
                {saving ? <LoaderCircle className="motion-safe:animate-spin" size={16} aria-hidden />
                  : dirty || showSaveWarning || autosaveBlocked ? null : savedOnce ? <Check size={16} aria-hidden /> : null}
                {saveMessage}
              </div>
            ) : null,
            actionHost: isNotes ? noteActions : null,
            plain: !isNotes,
            // What the note is about in each source text goes with the note being written: over every note
            // of a passage it was most of what the screen held. A question gets its verse the same way (C7).
            ...(item.chapter && item.verse
              ? { above: () => hideContext ? null : <NoteQuote chapterAction={chapterAction} reader={isNotes} sources={sources} book={(ctx?.book || "").toUpperCase()} chapter={item.chapter!} verse={item.verse!} quote={isNotes ? item.quote ?? "" : ""} occurrence={item.occurrence ?? 1} verseOnly={!isNotes} noVerse={withColumn} /> }
              : {}),
          })}
          {answer ? (
            <>
              <p className="he-note__label">{loc(item.secondaryLabel ?? "")}</p>
              {piecesOf(answer, { plain: true })}
            </>
          ) : (
            answerBox(item)
          )}
        </div>
      );
    return (
      <div key={item.id} id={`help-at-${item.id}`} className="scripture-editor__verse">
        <div className="scripture-editor__verse-head">
          {item.kind === "tsv" && item.chapter && item.verse ? (
            // A note or a question is named by where it is: what it is about is said below, in the source. Its
            // own text as a title said it twice, and the id of its row says nothing to who translates it.
            <Label htmlFor={`help-${item.id}`}>{`${item.chapter}:${item.verse}`}</Label>
          ) : (
            <>
              <Label htmlFor={`help-${item.id}`}>{item.kind === "markdown" ? partLabel(item) : item.intro ? introName(item) : item.label}</Label>
              {/* An article is named by its title: the path of its file says nothing to who translates it. */}
              {item.kind === "tsv" && !item.intro ? <p className="scripture-editor__source">{item.meta}</p> : null}
            </>
          )}
        </div>
        {!isNotes && thread}
        {isNotes && !hideContext && item.chapter && item.verse ? <NoteQuote sources={sources} book={(ctx?.book || "").toUpperCase()} chapter={item.chapter} verse={item.verse} quote={item.quote ?? ""} occurrence={item.occurrence ?? 1} noVerse={withColumn} /> : null}
        {sourceHelps[item.id]?.text ? (
          // What is being translated: the help as the source package has it.
          <details className="hs-source" open={item.kind === "tsv"}>
            <summary>{t(item.kind === "tsv" ? "hs.sourceHelp" : "hs.sourceArticle").replace("{lang}", sourceLang.toUpperCase())}</summary>
            <HelpMarkdownView className="af-note af-note--md" content={noteFromTsv(sourceHelps[item.id]!.text)} />
            {sourceHelps[item.id]!.secondary ? <HelpMarkdownView className="af-note af-note--md" content={noteFromTsv(sourceHelps[item.id]!.secondary!)} /> : null}
          </details>
        ) : null}
        {item.secondaryLabel ? (
          <>
            {/* A question and its answer are plain sentences. */}
            <textarea
              id={`help-${item.id}`}
              className="scripture-editor__input"
              rows={4}
              value={item.text}
              onChange={(e) => updateItem(item.id, { text: e.target.value })}
              placeholder={t("he.textPlaceholder")}
            />
            {checksKind ? <HelpChecksHint key={`${item.id}-text`} text={item.text} kind={checksKind} address={address} quiet settle={1000} onFix={(text) => updateItem(item.id, { text })} /> : null}
          </>
        ) : (
          <>
            <MarkdownEditor
              id={`help-${item.id}`}
              linkBlocks={isNotes}
              rows={item.kind === "markdown" ? 8 : 4}
              book={ctx?.book}
              // A note keeps its line breaks written out in its table file; an article is markdown as it is.
              value={item.kind === "tsv" ? noteFromTsv(item.text) : item.text}
              onChange={(text) => updateItem(item.id, { text: item.kind === "tsv" ? noteToTsv(text) : text })}
              placeholder={t("he.textPlaceholder")}
            />
            {checksKind ? (
              <HelpChecksHint
                key={`${item.id}-text`}
                text={item.kind === "tsv" ? noteFromTsv(item.text) : item.text}
                kind={checksKind}
                address={address}
                quiet
                settle={1000}
                onFix={(text) => updateItem(item.id, { text: item.kind === "tsv" ? noteToTsv(text) : text })}
              />
            ) : null}
          </>
        )}
        {isNotes && thread}
        {answerBox(item)}
      </div>
    );
  };
  /** The answer of a question that is not worked by pieces: a plain sentence, in a box. */
  const answerBox = (item: HelpsDraftItem) =>
    item.secondaryLabel ? (
      <div className="grid gap-1">
        <label className="grid gap-1">
          <span className="text-xs text-muted-foreground">{loc(item.secondaryLabel)}</span>
          <textarea className="scripture-editor__input" rows={3} value={item.secondary ?? ""} onChange={(e) => updateItem(item.id, { secondary: e.target.value })} placeholder={loc(item.secondaryLabel)} />
        </label>
        {/* Outside the label: a tap on the line («Arreglado») would otherwise move the cursor into the box. */}
        {checksKind ? <HelpChecksHint key={`${item.id}-answer`} text={item.secondary ?? ""} kind={checksKind} address={address} quiet settle={1000} onFix={(secondary) => updateItem(item.id, { secondary })} /> : null}
      </div>
    ) : null;

  // Keep failed saves and their retry action visible even on long notes.
  const finishInSummary = noteDraft && oneAtATime && sourceReady && entries.length > 0;
  const localWarning = t(!dirty && !localOnly ? "he.remoteOnly" : localOnly ? "he.localOnlyFail" : failedSinceEdit ? "he.bothFail" : "he.localFail");
  const showSaveWarning = finishInSummary && (localFailed || (!alreadyDelivered && failedSinceEdit));
  const finishAction = !alreadyDelivered && ctx && !isLabLaunch(ctx) && ctx.stepId && !stepDone ? (
    <Button type="button" className="he-finish" style={returnLabel ? { whiteSpace: "normal", overflowWrap: "anywhere", height: "auto", minHeight: 44 } : undefined} data-guide="he-finish" variant={pending ? "outline" : "default"} disabled={finishing || saving || openingPr || !session || !ctx.issueNumber || !items.length || nothingDone} onClick={() => { setListOpen(false); void finish(pending); }}>
    {finishing ? t("se.finishing") : returnLabel ?? t("se.finish")}
  </Button>
  ) : null;
  const saveMessage = alreadyDelivered ? t(localFailed ? "he.footNotSaved" : "se.onlyHere")
    : saving ? t("se.saving")
    : showSaveWarning || autosaveBlocked ? t("he.footNotSaved")
    : dirty && !localOnly ? t("he.autoPending")
    : localOnly ? t("se.savedHere")
    : savedOnce ? t("he.autoSaved") : t("he.autoHint");
  const finishPanel = (
    <div className="tool-foot">
      <p>
        {/* On the person's own draft saving goes by itself: the foot says how it goes, and its buttons stay. */}
        {localFailed
          ? localWarning
          : alreadyDelivered ? t("se.alreadyDelivered")
          : !session
          ? t("he.footOffline")
          : setAside.length && !dirty && !saving && !error
            ? t("he.aside")
          : shared
            ? saving ? t("se.saving") : failedSinceEdit ? t("he.footNotSaved") : dirty
              ? t("he.footUnsaved")
              : t("he.footShared")
            : ctx && !ctx.book
              ? t("he.noBook")
            : failedSinceEdit
              ? t("he.footSaveFailed")
            : saving
              ? t("se.saving")
            : dirty
              ? t("se.unsaved")
            : savedOnce && ctx && isLabLaunch(ctx) && labWriteDecision(ctx).mode === "local"
              ? t("se.savedHere")
            : pending
                ? t(`he.footPending${unit}${pending === 1 ? "One" : "Many"}`).replace("{n}", String(pending))
                : error
                  ? t("he.footNotSaved")
                  : prUrl
                    ? t("he.footInReview")
                    : t("he.footSaved")}
      </p>
      <div className="tool-foot__actions">
        {alreadyDelivered ? null : shared ? (
          // Nothing to hand in: what is corrected is saved, and the step is finished where it was opened from.
          <Button type="button" disabled={saving || !items.length || !dirty} onClick={() => void save()}>
            {saving ? t("se.saving") : t("he.save")}
          </Button>
        ) : finishAction ? (
          // The step this editor was opened for is still to be finished: one action does it.
          <>
            {retry}
            {finishAction}
          </>
        ) : (
          <>
            {retry}
            {ctx && isLabLaunch(ctx) ? null : prUrl ? null : (
              <Button type="button" variant="outline" disabled={openingPr || saving || !session || !ctx?.issueNumber} onClick={() => void openPr()}>
                {openingPr ? t("se.opening") : t("se.readyForReview")}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );

  return (
    <Catalogs.Provider value={{ host: session?.host || DEFAULT_HOST, lang: ctx?.lang, repos: catalog ? [catalog, sourcePkg] : [sourcePkg] }}>
    <div className="scripture-editor fam he-screen" data-note-draft={noteDraft || undefined} data-pane={withColumn ? pane : undefined}>
      {diagnostics.dialog}
      <ToolHeader
        more={[diagnostics.menu]}
        title={title}
        onBack={() => void goBack()}
        meta={[ctx?.stepName ? localizeName(ctx.stepName, language) : "", ctx?.taskName ? localizeName(ctx.taskName, language) : ""].filter(Boolean).join(" · ") || undefined}
      />
      <div className="step-ask-bar">
        <StepAsk session={session} ctx={ctx} intro={!hideContext} />
      </div>

      {alreadyDelivered && finishInSummary && <Alert className="mx-4 mt-3"><AlertDescription>{t("se.alreadyDelivered")}</AlertDescription></Alert>}
      {error ? (
        <Alert variant="destructive" className="mx-4 mt-3">
          <AlertDescription>{loc(error)}</AlertDescription>
        </Alert>
      ) : null}

      {setAside.length ? (
        // Over the pane, not in it: the pane opens scrolled to the first help still to be translated.
        <div className="kd-over">
          <KeptDraftNote
            drafts={setAside.map(({ key, entry, why }) => ({
              key,
              name: entry.place?.book ? `${bookLabel(entry.place.book, language)} ${passageLabel(entry.place.passage)}` : "",
              savedAt: entry.savedAt,
              why,
              // Each text under the name of its article, or under where its help is when that help is here (what a
              // note or a question is called by is its own text, as long as what is shown beside it); a row that
              // is not here has no name a person would know, and is counted. A question goes with its answer.
              // Only the helps that say something else than what the draft was typed over, which is what the person
              // wrote (from before it said what that was: what the editor does not have). The helps of the passage
              // nobody touched are not listed again.
              rows: Object.entries(entry.texts)
                .map(([id, text]) => {
                  const here = items.find((item) => item.id === id);
                  const where = !here ? "" : here.intro ? introName(here) : here.verse ? `${here.chapter}:${here.verse}` : "";
                  return {
                    label: here?.kind === "tsv" ? where : (here?.label ?? (id.includes("/") ? id : "")),
                    // In its lines, as the editor shows it and takes it when it is pasted (a row of a table has them written out).
                    text: [text, entry.secondary?.[id] ?? ""].filter((part) => part.trim()).map((part) => (target?.kind === "tsv" ? noteFromTsv(part) : part)).join("\n\n"),
                    written: (entry.typedOver ? entry.typedOver[id] : here && stampOf(here)) !== JSON.stringify([text, entry.secondary?.[id] ?? ""]),
                  };
                })
                .filter((row, _, all) => row.text && (row.written || !all.some((other) => other.text && other.written)))
                .map((row, index) => ({ label: row.label || String(index + 1), text: row.text })),
            }))}
            onDiscard={(key) => {
              discardKeptDraft(key);
              setSetAside((prev) => prev.filter((draft) => draft.key !== key));
            }}
            announce={announce}
          />
        </div>
      ) : null}

      {busy ? (
        <LoadingState shape="tool" label={t("he.loading")} />
      ) : (
        <div className="fam__split he-split" data-col={withColumn ? "true" : undefined}>
        {withColumn && range ? (
          // The chapter, beside the help on a computer and in its own panel on a phone (never stacked with the box).
          <aside className="he-col" id="he-chapter" aria-label={t("hs.tabChapter").replace("{n}", String(range.chapter))}>
            <ChapterColumn sources={sources} book={(ctx?.book || "").toUpperCase()} chapter={range.chapter} from={range.from} to={range.to} focus={chapterFocus} intro={Boolean(helpInHand?.intro)} view={pane} done={sourcesDone} lang={sourceLang || "en"} />
          </aside>
        ) : null}
        <div className="he-main" {...(finishing && noteDraft ? { inert: "" } : {})}>
        {/* Kept mounted under the other panel, so that what is being written is not lost by going to read. */}
        <div className="fam__body" id="he-work" ref={pieces.pane}>
          {!session ? (
            <p className="text-sm text-muted-foreground">
              {t("he.offlineHint")}
            </p>
          ) : canUseRows && view === "rows" ? (
            <p className="ab-hint">{t("he.rowsHint")}</p>
          ) : wantsSources && !sourceReady ? null : helpsHint && oneAtATime ? null : helpsHint ? (
            <p className="ab-hint">{t(isNotes ? "he.notesHint" : "he.questionsHint")}</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {articles.length && articles.length === items.length ? t("he.oneArticleWhole") : t("he.oneResource")}{" "}
              {canUseRows ? (
                <button
                  type="button"
                  className="ab-switch"
                  onClick={() => {
                    setView("rows");
                    writePref("taller-article-view", "rows");
                  }}
                >
                  {t("he.editRows")}
                </button>
              ) : null}
            </p>
          )}
          {reviewComments.length && placesKnown ? (
            <div className="he-review">
              {placedComments && !askedFilterShown ? (
                // The comments are with what they are about, down the draft: said here, where the author comes in.
                // With the helps asked about a touch apart (`AskedFilter`), that says it already.
                <button type="button" className="se-review-note" onClick={toFirstComment}>
                  {t(reviewComments.length === 1 ? "se.reviewNoteOne" : "se.reviewNoteMany").replace("{n}", String(reviewComments.length))}
                </button>
              ) : null}
              {/* With nothing over it to say what the list is, the list says so itself. */}
              {generalComments.length && (!placedComments || askedFilterShown) ? <p className="pe-hint">{t("se.reviewLede")}</p> : null}
              {generalComments.length ? <ul className="rv-comments">{[...generalComments].reverse().map((row) => commentRow(row, true))}</ul> : null}
            </div>
          ) : null}
          {articles.length && !sourceReady ? <p className="text-sm text-muted-foreground" aria-busy="true">{t("he.sourceLoading")}</p> : null}
          {wantsSources && items.length && !sourceReady ? <p className="text-sm text-muted-foreground" aria-busy="true">{t("he.loading")}</p> : null}
          {askedFilterShown ? (
            <AskedFilter label={t("rv.groupAsked")} asked={reviewGroup.ids.length} total={entries.length} onlyAsked={askedOnly} onChange={chooseAsked} />
          ) : null}
          <div className={noteDraft ? "he-note-position" : "contents"}>
          {noteDraft && sourceReady && items.length > 0 && <ContextToggle expanded={contextExpanded} onToggle={toggleContext} />}
          {oneAtATime && sourceReady && entries.some((entry) => entry.id === currentEntry) ? (
            <button type="button" className="he-position" style={noteDraft ? { width: "auto" } : undefined} data-guide={finishInSummary ? "he-finish" : undefined} aria-haspopup="dialog" onClick={() => setListOpen(true)}>
              {finishInSummary ? <span className="he-summary">{t("focus.summary")}</span> : <>{positionOf(entries.find((entry) => entry.id === currentEntry)!)}<ChevronDown size={18} aria-hidden /></>}
            </button>
          ) : null}
          {finishInSummary && entries.some(entry => entry.id === currentEntry) && <p className="draft-position">{positionOf(entries.find(entry => entry.id === currentEntry)!)}</p>}
          {chapterAction && <div className="he-chapter-fallback">{chapterAction}</div>}
          </div>
          {items.map((item) => {
            const content = shownHelp(item);
            const shown = content && (
              <Fragment key={item.id}>
                {content}
                {setAside.map((draft) => (
                  <RecoverHelp key={draft.key} item={item} draft={draft} onUse={(patch) => updateItem(item.id, patch)} />
                ))}
              </Fragment>
            );
            return shown && oneAtATime ? (
              <div key={item.id} className="he-entry" hidden={item.id !== currentEntry}>
                {shown}
              </div>
            ) : (
              shown
            );
          })}
          {canUseRows && view === "rows" ? (
            // For a text that has to be seen whole (to paste one in, to look at its code): the same article in one box.
            <button
              type="button"
              id="help-whole"
              data-slide
              className="ab-switch ab-switch--end"
              onClick={() => {
                setView("whole");
                writePref("taller-article-view", "whole");
              }}
            >
              {t("he.editWhole")}
            </button>
          ) : null}
          {!items.length && !error ? (
            <p className="text-sm text-muted-foreground">
              {t("he.noItems")}
            </p>
          ) : null}
        </div>
        {isNotes && <div ref={setNoteActions} className="he-note-actions" />}
        {noteDraft ? (
          withColumn && pane === "chapter" ? (
            <button type="button" className="he-back-note" aria-controls="he-work" onClick={() => setPane("edit")}>
              <ChevronLeft size={18} aria-hidden />{t("he.backToNote")}
            </button>
          ) : null
        ) : withColumn && range ? (
          // On a phone the help and the chapter are one at a time; the way between them sits under the thumb, as in the
          // editor of the draft, and gives way to the keyboard. On a computer both are in view and it is not shown.
          <div className="he-panels" role="group" aria-label={t("he.panelsAria")}>
            <button type="button" className="he-panels__btn" aria-pressed={pane === "edit"} aria-controls="he-work" onClick={() => setPane("edit")}>
              {t(shared ? "hs.tabCorrect" : "hs.tabEdit")}
            </button>
            <button type="button" className="he-panels__btn" aria-pressed={pane === "chapter"} aria-controls="he-chapter" onClick={() => setPane("chapter")}>
              {t("hs.tabChapter").replace("{n}", String(range.chapter))}
            </button>
          </div>
        ) : null}
        {showSaveWarning && (
          <div className="tool-foot" role="status">
            <p>{localFailed ? localWarning : t("he.footSaveFailed")}</p>
            {retry}
          </div>
        )}
        {!finishInSummary && finishPanel}
        </div>
        </div>
      )}

      {oneAtATime ? (
        <HelpListSheet footer={finishInSummary ? finishPanel : undefined} open={listOpen} entries={entries} current={currentEntry} pending={pendingEntries} group={reviewGroup.ids.length ? { ids: reviewGroup.ids, label: t("rv.groupAsked"), noted: new Map() } : undefined} nameOf={entryName} onPick={pickEntry} onClose={() => setListOpen(false)} />
      ) : null}
      {/* The screen's walk: from a piece to open, through writing it, to «Terminé». */}
      <HelpsGuide ready={!busy && items.length > 0} open={Boolean(active)} watch={active ? `${active.id}:${active.index}` : ""} />
      <ConfirmDialog
        open={!alreadyDelivered && discardPrompt}
        safe
        title={t("he.unsentTitle")}
        text={t("he.unsentWarning")}
        yes={t("rv.unsentDrop")}
        no={t("rv.unsentKeep")}
        onYes={() => { setDiscardPrompt(false); void finish(pending, true, true); }}
        onNo={() => setDiscardPrompt(false)}
        onDismiss={() => setDiscardPrompt(false)}
      />
      <ConfirmDialog
        open={!alreadyDelivered && confirming && pending > 0}
        safe
        title={t(`he.pendingTitle${unit}${pending === 1 ? "One" : "Many"}`).replace("{n}", String(pending))}
        text={t("he.pendingText")}
        yes={t("he.finishAnyway")}
        no={t("he.keepTranslating")}
        onYes={() => void finish(pending, true)}
        onNo={() => {
          setConfirming(false);
          toFirstPending();
        }}
        onDismiss={() => setConfirming(false)}
      />
      {sharedExit.asking ? <Dialog open onOpenChange={(open) => { if (!open) sharedExit.stay(); }}>
        <DialogContent className="sm:max-w-sm dialog--confirm">
          <DialogHeader>
            <DialogTitle>{t("he.leaveTitle")}</DialogTitle>
            <DialogDescription>{t(localFailed ? "he.unsafeExit" : "he.leaveTeam")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-wrap">
            <Button disabled={sharedExit.waiting || saving} onClick={() => void sharedExit.saveAndExit()}>{t(sharedExit.waiting || saving ? "se.saving" : "he.save")}</Button>
            <Button variant="outline" disabled={sharedExit.waiting} onClick={sharedExit.stay}>{t("sl.stay")}</Button>
            <Button variant="ghost" disabled={sharedExit.waiting || saving} onClick={sharedExit.exit}>{t(localFailed ? "he.exitLost" : "he.leaveWithout")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog> : null}
      <ConfirmDialog open={leaveFailed} safe title={t("sl.title")} text={t(localFailed ? "he.unsafeExit" : "sl.text")} yes={t("sl.leave")} no={t("sl.stay")} onYes={onClose} onNo={() => setLeaveFailed(false)} />
    </div>
    </Catalogs.Provider>
  );
}
