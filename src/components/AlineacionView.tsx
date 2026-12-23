import { ScriptureVerse } from "./StudyPassage";
import { useAlignmentDraft } from "./useAlignmentDraft";
import { AlignmentHub, AlignmentJump } from "./AlignmentHub";
import { AlignmentReading } from "./AlignmentReading";
import "./AlignmentWorkspace.css";
import "./AlignmentBank.css";
import { toolHeading } from "./toolHeading";
import { backWord } from "./backWord";
import { draftTaskId } from "../dcs/afinacionLoad";
import { commentOnIssue, listProjectOpenIssues } from "../dcs/issues";
import { openVersesAhead } from "../domain/waits";
import { namedLast, refComment } from "../domain/commentPlace";
import { AlignmentCompare, type CompareSide } from "./AlignmentCompare";
import { LastAlignmentChange, useAlignmentHistory } from "./AlignmentHistory";
import { AlignmentStudy } from "./AlignmentStudy";
import { BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Columns2, Link2, MessageSquare, Plus, Redo2, Undo2, X } from "lucide-react";
import { ToolHeader } from "./ToolHeader";
import { GuidePurpose, guideDid, taskGuideKeys } from "../guide";
import { AligningGuide } from "./tuningGuides";
import { alignedAlready } from "../domain/alignGuide";
import { PassageIntroText, StepAsk, useItemHints } from "./StepAsk";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { canConfirmForTeam, confirmersOf, coordinatorsOf, levelsForTeam } from "../domain/levels";
import { closesInItsTool } from "../domain/stepClaim";
import { approveStepFromTool, completeStepFromTool, stepIsDone, stepSeated } from "../dcs/roundClose";
import { useOpenWindow } from "../useOpenWindow";
import { deliverSharedSubtask } from "../dcs/deliverShared";
import { useStepWork } from "../dcs/stepWork";
import { RoundPanel } from "./RoundPanel";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import type { AlignmentGroup } from "@usfm-tools/types";
import type { WordToken } from "@usfm-tools/editor-core";
import {
  addSourcesToBox,
  computeAlignedSourceIndices,
  deriveAlignmentBoxes,
  detachTargetRefFromGroup,
  mergeAlignmentBoxes,
  orderedAlignedTransIndices,
  removeSourcesFromBox,
  splitAlignmentGroupPure,
  transIndexForAlignedWord,
  type AlignmentBoxModel,
} from "@usfm-ast/alignment-box-model";
import { loadSession, type GtSession } from "../dcs/auth";
import { appendMyDecision, appendMyDecisions, isWriteRace, loadDecisionFiles } from "../dcs/afinacionStore";
import { loadAlineacion, type AlineacionData, type AlignmentVerse } from "../dcs/alignmentLoad";
import { AlignmentClash, lastAlignerOf, linksFingerprint, saveVerseAlignment, storedChapterLinks, storedVerseLinks } from "../dcs/alignmentStore";
import { RELEASED, lastTaker, takeNote, verseOwner, verseTake } from "../domain/verseTake";
import { AWAY_DAYS, BACK, arrivedAligned, awayId, awayNote, awayUntil, dealNext, turnsOf, type DealVerse, type NotDealt } from "../domain/verseDeal";
import { currentVerseHash, loadProposalFiles, openAlignmentDecision } from "../dcs/alignmentDecisionStore";
import { alignerToTell } from "../domain/alignerNotice";
import { canEditOwnAlignment, settledProposalIds, type ProposalFile, type ResultFile } from "../domain/alignmentDecision";
import { alignmentHash } from "../domain/alignmentHash";
import { loadAssignmentsFromDcs } from "../dcs/persist";
import {
  mergeDecisionFiles,
  summarizeRound,
  tallyItem,
  type ReviewDecision,
  type ReviewStance,
} from "../domain/reviewRound";
import { AlignmentBoxes } from "./AlignmentBoxes";
import { boxKey, sameText, tokensFromText, viewFromTokens } from "../domain/verseEditView";
import { decodeSolverLaunchContext, type SolverLaunchContext } from "../domain/solverLaunch";
import { DEFAULT_SOURCE_PACKAGE, resolveSourcePackage, type SourcePackage } from "../domain/sourcePackage";
import type { ProjectTask } from "../domain/types";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { stepPurpose } from "../domain/processes";
import { localizeName } from "../domain/templateNames";
import { tNow, useT, type MessageKey } from "../i18n/messages";
import { useUiLanguage } from "../i18n/language";
import { localizeThread } from "../domain/threadNames";
import { explainError } from "../dcs/userError";
import { tallerConfig, workspaceOfOrg } from "../config";
import { lexiconRepos, loadLexiconEntry } from "../dcs/lexicon";
import { glossesInclude, strongParts, type LexiconFile } from "../domain/lexicon";

import { DraftErrorSheet, type DraftErrorSource } from "./DraftErrorSheet";
import { pendingAlignmentChoices, projectAlignmentChoices } from "../domain/alignmentConflict";
import { CorrectionQuestion } from "./CorrectionQuestion";
import { CorrectionClosed } from "./CorrectionClosed";
import { asksMe, carriedOver, correctionAnswers, correctionStanding, correctionSummary, correctionVersionHash, currentVersion, firstOpenCorrection, flatText, isVerseCorrection, newWordIndices, openCorrections, tallyVerseCorrection } from "../domain/verseCorrection";
import { answerVerseCorrection, closeCutOff, closeVerseCorrection, saveCorrectionLinks, saveVerseCorrection, withdrawVerseCorrection } from "../dcs/verseCorrectionStore";
import { askRedoAfterCorrection, redoSaid } from "../dcs/redoAfterCorrection";
import type { CorrectionReason } from "../domain/correctionLog";
import { ConfirmDialog } from "./ConfirmDialog";
import { ConversationReference } from "./ConversationReference";
import { OriginalWords } from "./OriginalSummary";
import { AlignmentPreview, AlignmentOptions } from "./AlignmentOptions";
import { bookLabel } from "../domain/books";
import { TalkInVerse, TeamMessages } from "./TalkInVerse";
import { NoteReviewThread } from "./NoteReviewThread";
import { dealsTo, agreementsOf, alignmentChanges, firstOpenTalk, isTalk, noticeLateOnce, openTalks, tallyTalk, talkAnswerId, talkLateId, talkMessages, reactedTo, toldOnClose, waitingOf, waitsOn, type TalkTally } from "../domain/alignmentTalk";
import { answerVerseTalk, claimLateNotice, closeVerseTalk, holdsLateNotice, markLateNoticeTold, openVerseTalk } from "../dcs/alignmentTalkStore";
import { clockAheadMs } from "../useNow";
import { usePresence } from "./usePresence";
import { presenceRoom, type Peer, type PresenceFocus } from "../domain/presence";
import {
  LIVE_RESEND_MS,
  LIVE_DEBOUNCE_MS,
  LIVE_LEFT_GRACE_MS,
  aligningNow,
  changedBoxes,
  decodeLiveLinks,
  encodeLiveLinks,
  liveBoxesMessage,
  liveSignature,
  peerDoing,
  sayId,
  sayingsFor,
  watchersOf,
  type LiveBoxes,
} from "../domain/alignLive";
import { PeopleLine, PeopleSheet, SaySheet, WatchView, type HereRow, type WatchState } from "./AlignTogether";
import { spanLabel } from "../domain/joinedVerses";
import { LoadingState } from "./LoadingState";
import { useDoor43Names } from "../useDoor43Names";

export type AlineacionMode = "alinear" | "revisar";

type Props = {
  ctxEncoded: string;
  mode: AlineacionMode;
  /**
   * One step for the whole team: each person takes the verses they will align, and what is finished goes on to
   * review by the others, verse by verse. Without it the screen is one or the other, as the step says.
   */
  shared?: boolean;
  onClose: () => void;
  announce: (msg: string) => void;
};

const STANCE_KEY: Record<ReviewStance, MessageKey> = {
  approved: "rv.approved",
  revise: "rv.revise",
  rejected: "rv.rejected",
};

const BANK_ID = "bank";
const boxDropId = (id: string) => `box-${id}`;
const itemId = (chapter: number, verse: number) => `al:${chapter}:${verse}`;
/** «Terminé»: whoever aligned a verse says it is ready to be reviewed. */
const doneId = (chapter: number, verse: number) => `al-done:${chapter}:${verse}`;
/**
 * What Door43 returned, plus what this person wrote a moment ago: a listing read right after a write may not show it
 * yet, and the screen must not lose it (a conversation just opened, an answer just given).
 */
function withRecent<T>(fresh: T[], prev: T[], key: (x: T) => string, at: (x: T) => string, mine: (x: T) => boolean): T[] {
  const have = new Set(fresh.map(key));
  const now = Date.now();
  return [...fresh, ...prev.filter((x) => mine(x) && !have.has(key(x)) && now - Date.parse(at(x)) < 120_000)];
}
/** Two letters for a person in the conversation: of their first two names, or the first two of one. */
function initialsOf(name: string, language: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0]!, words[1]!].map((w) => Array.from(w)[0] ?? "") : Array.from(words[0] ?? "").slice(0, 2);
  return letters.join("").toLocaleUpperCase(language);
}
/** «Lo tomo»: who is aligning a verse, so two people do not work the same one. A note `released` gives it back. */
const takeId = (chapter: number, verse: number) => `al-take:${chapter}:${verse}`;
/**
 * Somebody saved links in a verse here, in the shared step (once per person and verse): from then on it is their
 * aligning work, never a verse that came aligned (#268).
 */
const workId = (chapter: number, verse: number) => `al-work:${chapter}:${verse}`;
/** Messages from watching already read here: by whom and when, the newest 200. */
const SAID_SEEN_KEY = "taller-al-said-seen";
/** E9 tells of a correction accepted in these last days; an older one is not news on a device that never saw it. */
const CLOSED_NEWS_DAYS = 7;
/** «Avisar»: a reviewer told whoever aligned a verse that it changed and has to be finished again. */
const askId = (chapter: number, verse: number) => `al-ask:${chapter}:${verse}`;

type DragData =
  | { type: "word"; indices: number[] }
  | { type: "chip"; boxId: string; transIndex: number };

/** What a reviewer sees of the verse: the draft words and every link, so any change makes old answers stale. */
function alignmentFingerprint(draft: WordToken[], groups: AlignmentGroup[]): string {
  return alignmentHash(draft.map((w) => w.surface), groups);
}

function verseComplete(verse: AlignmentVerse, groups: AlignmentGroup[]): boolean {
  // Every word of the draft is linked. Words of the original may stay alone (for example the written
  // form of a word the Hebrew gives twice), so empty boxes do not block a verse.
  const boxes = deriveAlignmentBoxes(verse.original, groups, verse.draft);
  return verse.draft.length > 0 && computeAlignedSourceIndices(verse.draft, boxes).every(Boolean);
}

function occurrenceLabel(token: WordToken) {
  return tNow("al.occurrenceOf").replace("{n}", String(token.occurrence)).replace("{total}", String(token.occurrences));
}

function Occurrence({ token }: { token: WordToken }) {
  if (token.occurrences <= 1) return null;
  return (
    <>
      <span className="al-occ" dir="ltr" aria-hidden>{token.occurrence}</span>
      <span className="sr-only">, {occurrenceLabel(token)}</span>
    </>
  );
}

/** A draft word in the bank: tap to select, long-press or drag to put it in a box. */
function BankWord({
  token,
  index,
  aligned,
  selected,
  dragIndices,
  disabled,
  onTap,
  guide,
  fresh,
}: {
  token: WordToken;
  index: number;
  aligned: boolean;
  selected: boolean;
  dragIndices: number[];
  disabled: boolean;
  onTap: (index: number) => void;
  /** What the step-by-step guide calls it, when it points at it. */
  guide?: string;
  /** A word an open correction of the draft added: it is new to align. */
  fresh?: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `word-${index}`,
    data: { type: "word", indices: dragIndices } satisfies DragData,
    disabled: disabled || aligned,
  });
  if (aligned) {
    return (
      <span className="al-word" data-aligned="true">
        {token.surface}
        <Occurrence token={token} />
        <span className="sr-only">, {tNow("al.wordPlaced")}</span>
      </span>
    );
  }
  return (
    <button
      type="button"
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className="al-word"
      data-guide={guide}
      data-fresh={fresh ? "true" : undefined}
      data-selected={selected ? "true" : undefined}
      data-dragging={isDragging ? "true" : undefined}
      disabled={disabled}
      aria-pressed={selected}
      onClick={() => onTap(index)}
    >
      {token.surface}
      <Occurrence token={token} />
    </button>
  );
}

/** A word already placed in a box: a tap toggles selection, a drag moves it. */
function PlacedWord({
  token,
  boxId,
  transIndex,
  disabled,
  selected,
  onTapWord,
}: {
  token: WordToken;
  boxId: string;
  transIndex: number;
  disabled: boolean;
  selected: boolean;
  onTapWord: (index: number) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `chip-${boxId}-${transIndex}`,
    data: { type: "chip", boxId, transIndex } satisfies DragData,
    disabled,
  });
  return (
    <button
      type="button"
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className="al-chip al-chip__word"
      data-guide="al-chip"
      data-dragging={isDragging ? "true" : undefined}
      data-selected={selected ? "true" : undefined}
      data-no-box-select
      disabled={disabled}
      aria-pressed={selected}
      onClick={() => onTapWord(transIndex)}
    >
      {token.surface}
      <Occurrence token={token} />
    </button>
  );
}

function Box({
  box,
  draft,
  compact,
  selected,
  hinted,
  editable,
  placing,
  onTap,
  onWord,
  selectedWords,
  onTapWord,
}: {
  box: AlignmentBoxModel;
  draft: WordToken[];
  /** An empty box that is not being filled: one slim line instead of a tall drop area. */
  compact: boolean;
  selected: boolean;
  /** The lexicon gives the draft word in hand as a rendering of this box's word. */
  hinted?: boolean;
  editable: boolean;
  /** A word of the draft is in hand: a touch anywhere on the box puts it there. */
  placing: boolean;
  /** The index in the draft of the word in hand, when it was taken from a box. */
  onTap: (boxId: string) => void;
  /** A word of the original was tapped: show what it means. */
  onWord: (boxId: string, refIndex: number) => void;
  selectedWords: number[];
  onTapWord: (index: number) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: boxDropId(box.id), data: { boxId: box.id }, disabled: !editable });
  const merged = box.targetTokens.length > 1;
  const label = box.targetTokens.map((token) => token.surface).join(" ");
  const action = tNow(placing ? "al.placeInBox" : "al.selectBox").replace("{word}", label);
  return (
    <div
      ref={setNodeRef}
      role="group"
      className="al-box al-work-box"
      aria-label={label}
      data-merged={merged ? "true" : undefined}
      data-compact={compact ? "true" : undefined}
      data-selected={selected ? "true" : undefined}
      data-hint={hinted ? "true" : undefined}
      data-over={isOver && editable ? "true" : undefined}
      onClick={(e) => {
        if (!editable || (e.target as HTMLElement).closest("[data-no-box-select]")) return;
        onTap(box.id);
      }}
    >
      <div className="al-box__head">
        {editable && (
          <button type="button" className="al-box__select" aria-label={action} aria-pressed={selected} data-no-box-select onClick={() => onTap(box.id)}>
            <span aria-hidden>{selected && <Check size={16} strokeWidth={3} />}</span>
          </button>
        )}
        <div className="al-box__refs">
          {box.targetTokens.map((tok, i) => {
            const refIndex = box.targetTokenIndices[i] ?? 0;
            return (
              <button
                key={refIndex}
                type="button"
                className="al-ref"
                aria-label={placing && editable ? action : tNow("lx.wordAria").replace("{word}", tok.surface) + (tok.occurrences > 1 ? ", " + occurrenceLabel(tok) : "")}
                // With a word in hand, the word of the original is the box: «toca la caja de la palabra que traduce»
                // sent the finger to it, and it opened its meaning instead of taking the word.
                onClick={() => (placing && editable ? onTap(box.id) : onWord(box.id, refIndex))}
                data-no-box-select
              >
                <span className="al-ref__word" dir="auto">{tok.surface}<Occurrence token={tok} /></span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="al-box__body" dir="auto">
        {box.alignedSourceWords.length === 0 ? (
          <span className="al-box__empty" aria-hidden>{editable ? "+" : "—"}</span>
        ) : (
          box.alignedSourceWords.map((aw) => {
            const at = transIndexForAlignedWord(draft, aw);
            const token = at !== null ? draft[at] : undefined;
            return token && at !== null ? (
              <PlacedWord
                key={at}
                token={token}
                boxId={box.id}
                transIndex={at}
                disabled={!editable}
                selected={selectedWords.includes(at)}
                onTapWord={onTapWord}
              />
            ) : (
              <span key={`${aw.word}-${aw.occurrence}`} className="al-chip">
                {aw.word}
              </span>
            );
          })
        )}
      </div>
    </div>
  );
}

const BANK_HEIGHT_KEY = "taller.al-bank-height";
// The least the bank can be: its bar, one line of the verse and its foot. Lower, the foot with the grip is cut off
// and there is no way to make it taller again.
const BANK_MIN = 196;

function savedBankHeight(): number | null {
  try {
    const n = Number(window.localStorage.getItem(BANK_HEIGHT_KEY));
    return n >= BANK_MIN ? n : null;
  } catch {
    return null;
  }
}

/**
 * The words of the draft, in a box whose height the person chooses: dragging its bottom edge, or with a button
 * that opens it to the whole verse and back. Reading the verse well is part of deciding the alignment.
 */
function Bank({ children, editable, foot, verseKey }: { children: ReactNode; editable: boolean; foot?: ReactNode; verseKey?: string | number }) {
  const t = useT();
  const { setNodeRef, isOver } = useDroppable({ id: BANK_ID, disabled: !editable });
  const [height, setHeight] = useState<number | null>(() => savedBankHeight());
  const [open, setOpen] = useState(false);
  const drag = useRef<{ y: number; h: number; last?: number } | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  // Scroll only the bank. If a source tab is open, wait until the draft is visible.
  const positioned = useRef<string | number>();
  useEffect(() => {
    const words = box.current?.querySelector<HTMLElement>(".al-bank__words");
    if (!words) return;
    if (words.dir !== "auto") words.dir = "auto";
    if (positioned.current === verseKey || words.hidden || !words.childElementCount) return;
    const first = words.querySelector<HTMLElement>(".al-word:not([data-aligned])");
    const offset = first ? first.getBoundingClientRect().top - words.getBoundingClientRect().top + words.scrollTop : 0;
    words.scrollTop = first && offset + first.offsetHeight > words.clientHeight
      ? Math.max(0, offset - parseFloat(getComputedStyle(words).paddingTop))
      : 0;
    positioned.current = verseKey;
  }, [verseKey, children]);

  const keep = (h: number | null) => {
    setHeight(h);
    try {
      if (h) window.localStorage.setItem(BANK_HEIGHT_KEY, String(Math.round(h)));
      else window.localStorage.removeItem(BANK_HEIGHT_KEY);
    } catch {
      /* the size is a convenience */
    }
  };
  const max = () => Math.max(BANK_MIN, Math.round(window.innerHeight * 0.7));
  return (
    <div
      ref={(node) => {
        setNodeRef(node);
        box.current = node;
      }}
      className="al-bank al-work-bank"
      data-guide="al-bank"
      data-over={isOver ? "true" : undefined}
      data-open={open ? "true" : undefined}
      style={!open && height ? { maxHeight: height } : undefined}
      role="region"
      aria-label={t("al.bankAria")}
    >
      {children}
      <div className="al-bank__foot">
        {foot}
        <button
          type="button"
          className="al-bank__grip"
          aria-label={t("al.bankResize")}
          title={t("al.bankResize")}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { y: e.clientY, h: box.current?.getBoundingClientRect().height ?? BANK_MIN };
            setOpen(false);
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            const next = Math.min(max(), Math.max(BANK_MIN, drag.current.h + e.clientY - drag.current.y));
            drag.current = { ...drag.current, last: next };
            setHeight(next);
          }}
          onPointerCancel={() => { drag.current = null; }}
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            e.preventDefault();
            const h = box.current?.getBoundingClientRect().height ?? BANK_MIN;
            setOpen(false);
            keep(Math.max(BANK_MIN, Math.min(max(), h + (e.key === "ArrowDown" ? 48 : -48))));
          }}
          onPointerUp={() => {
            // The height dragged to is kept for next time (read from the drag: the state may not be updated yet).
            if (drag.current?.last) keep(drag.current.last);
            drag.current = null;
          }}
          onClick={(e) => { if (e.detail === 0) setOpen(!open); }}
          onDoubleClick={() => setOpen(!open)}
        >
          <span aria-hidden />
        </button>
        <button type="button" className="af-link al-bank__size" aria-expanded={open} onClick={() => setOpen(!open)}>
          {t(open ? "al.bankLess" : "al.bankMore")}
        </button>
      </div>
    </div>
  );
}

/**
 * The alignment step of a Afinación, built like the alignment editor of the
 * enhanced project model: one box per word of the original, a bank with the
 * words of the draft, and words that go from the bank into the boxes. On a
 * phone a word is selected with a tap and put in a box with another tap;
 * dragging (long press) works too. Whoever reviews sees the same boxes
 * read-only and answers.
 */
/**
 * While a correction of the draft is open, its verse is aligned over the corrected text, with the links kept in the
 * correction (`proposed`): the draft does not change until the team accepts it. Only where the draft still says what
 * the correction changes; a verse that changed some other way meanwhile shows the draft, and its author is told.
 */
function withCorrections(data: AlineacionData, files: { proposals: ProposalFile[]; results: ResultFile[] }): AlineacionData {
  const open = openCorrections(files.proposals, files.results).filter((p) => p.chapter === data.chapter);
  if (!open.length) return data;
  return {
    ...data,
    verses: data.verses.map((v) => {
      const p = firstOpenCorrection(open, data.chapter, v.verse);
      const form = data.forms[v.verse];
      if (!p || !form || correctionStanding(p, form.lines) !== "vigente") return v;
      const talk = firstOpenTalk(openTalks(files.proposals, files.results), data.chapter, v.verse);
      if (talk?.kind === "proposal" && talk.baseHash === alignmentFingerprint(v.draft, v.groups)) return v;
      const text = flatText(currentVersion(p).newText);
      const sid = v.draft[0]?.verseSid ?? `${data.book} ${data.chapter}:${v.verse}`;
      return { ...v, draft: tokensFromText(text, sid), text, groups: p.proposed ?? [] };
    }),
  };
}

function isSharedStep(task: ProjectTask | null, stepId?: string) {
  const step = task?.steps?.find(s => s.id === stepId);
  return step?.claimMode === "pool" && step.closing === "consensus" && !step.excludePriorStepIds?.length;
}

export function AlineacionView({ ctxEncoded, mode: initialMode, shared: sharedByRoute = false, onClose, announce }: Props) {
  const [modeChosen] = useState<AlineacionMode>(initialMode);
  const t = useT();
  /**
   * The clock reservations are read with, taken when Door43 is read (on arrival or requesting work): a reservation does
   * not lapse in the middle of the work because the screen stayed open.
   */
  const [now, setNow] = useState(() => Date.now());
  /** Who is seated on the step: Taller deals only to them, and counts what each one has for their card. */
  const [seated, setSeated] = useState<string[] | null>(null);
  /** Just said «Terminé» or answered this verse: it says so, and «Siguiente» asks for the next. */
  const [finished, setFinished] = useState<{ verse: number; kind: "aligned" | "answered" | "sent" | "talked"; talk?: string } | null>(null);
  /** Nothing was dealt: why (away, nothing for now, the chapter is done). */
  const [ended, setEnded] = useState<NotDealt["reason"] | null>(null);
  /** «Ahora en Tito 1»: who else is in the chapter, and what each one does (entrega 6). */
  const [hereOpen, setHereOpen] = useState(false);
  /** Watching somebody align a verse, live and read only: their own verse stays as it was, unsaved work included. */
  const [watching, setWatching] = useState<{ login: string; verse: number; doneBefore: number } | null>(null);
  /** The verse watched as it was saved when watching began: shown until the first boxes arrive. */
  const [watchBase, setWatchBase] = useState<AlignmentGroup[] | null>(null);
  /** The boxes of whoever is watched, as they last came; `other`: they are changing the text, so what is saved is shown. */
  const [live, setLive] = useState<{ seq: number; groups: AlignmentGroup[] | null; fresh: Set<number>; other: boolean } | null>(null);
  /** «Escribirle a …» from watching. */
  const [sayOpen, setSayOpen] = useState(false);
  const [sayError, setSayError] = useState("");
  /** Messages from watching that this person already read («Entendido»), on this device. */
  const [saidSeen, setSaidSeen] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(SAID_SEEN_KEY) ?? "[]") as string[]);
    } catch {
      return new Set();
    }
  });
  /** Work requested: deal on the next paint with fresh data (`skip`: verses lost to somebody else). */
  const [dealAsk, setDealAsk] = useState<{ skip: number[] } | null>(null);
  const dealingNow = useRef(false);
  const [dealing, setDealing] = useState(false);
  const [listOpen, setListOpen] = useState(true);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [readingBusy, setReadingBusy] = useState(false);
  const [readingMode, setReadingMode] = useState<boolean | null>(null);
  const [focusBox, setFocusBox] = useState<number | null>(null);
  const [awayOpen, setAwayOpen] = useState(false);
  /** The sheet of who is away reads the decisions again as it opens: until then its buttons wait (#270). */
  const [awayReading, setAwayReading] = useState(false);
  /** Their own answer is in: the answers come back only if they ask to change it. */
  const [changing, setChanging] = useState(false);
  const language = useUiLanguage();
  // In the shared step an agreement is said as it was given: «Sí, está bien».
  const stanceLabel = (status: string) => t(status === "approved" && shared ? "af.yesFine" : STANCE_KEY[status as ReviewStance] ?? "rv.approved");
  const n = (key: MessageKey, count: number) => t(key).replace("{n}", String(count));
  const [session] = useState<GtSession | undefined>(() => loadSession());
  const [ctx, setCtx] = useState<SolverLaunchContext | null>(null);
  const [data, setData] = useState<AlineacionData | null>(null);
  /** The source package the project reads from: for reading the chapter in the other texts. */
  const [pkg, setPkg] = useState<SourcePackage>(DEFAULT_SOURCE_PACKAGE);
  const [pane, setPane] = useState<"align" | "chapter">("align");
  /** Correcting the text of the verse in view, with why. */
  const [fixing, setFixing] = useState(false);
  const [allowQuote, setAllowQuote] = useState(false);
  /** E9 seen: read again from this device whenever one is closed here. */
  const [closedSeenTick, setClosedSeenTick] = useState(0);
  /** What went wrong inside the correction sheet: shown there, not behind it. */
  const [fixError, setFixError] = useState("");
  /** «Verla»: the question about the correction of the verse in view, opened by whoever is not asked it now. */
  const [compareHeader, setCompareHeader] = useState<HTMLDivElement | null>(null);
  const [compareOpen,setCompareOpen] = useState(false);
  const [readingCurrent, setReadingCurrent] = useState(true);
  const [compared,setCompared] = useState<string[]>();
  const [pairTab, setPairTab] = useState<"draft" | "links">();
  const [seeingFix, setSeeingFix] = useState(false);
  /** A verse opened from the line of corrections above (E8): its correction is shown as a question when it opens. */
  const seeFixOn = useRef<number | null>(null);
  const [withdrawAsk, setWithdrawAsk] = useState(false);
  const [fixAnswerError, setFixAnswerError] = useState("");
  const [task, setTask] = useState<ProjectTask | null>(null);
  const [decisionsRead, setDecisions] = useState<ReviewDecision[]>([]);
  const [position, setPosition] = useState(0);
  const [groups, setGroups] = useState<Record<number, AlignmentGroup[]>>({});
  const [dirty, setDirty] = useState<Record<number, boolean>>({});
  /** The links of each verse as it was opened or last saved here: a save over other links is a clash, not a write. */
  const [opened, setOpened] = useState<Record<number, string>>({});
  /** Verses with points still open in the task this one was released ahead of (rules `perPerson`), and its name. */
  const [openAhead, setOpenAhead] = useState<{ verses: Set<number>; task: string }>({ verses: new Set(), task: "" });
  /** Somebody else aligned a verse while it was worked here: theirs, and who. */
  const [clash, setClash] = useState<{ verse: number; theirs: AlignmentGroup[]; who: string } | null>(null);
  const [history, setHistory] = useState<Record<number, { past: AlignmentGroup[][]; future: AlignmentGroup[][] }>>({});
  const [selectedWords, setSelectedWords] = useState<number[]>([]);
  /** The word in hand was taken from this box (to move it, or give it back to the bank), not from the bank. */
  /** «Empezar de nuevo» asks before it empties every box of the verse. */
  const [restartOpen, setRestartOpen] = useState(false);
  /** The proposal is moved first; why is asked for when it is sent, in its own sheet (#278). */
  const [whyOpen, setWhyOpen] = useState(false);
  /** The text the bank shows: the draft (the one whose words are placed), the original, or the English. */
  const [bankOptions, setBankOptions] = useState(false);
  const [bankText, setBankText] = useState<"draft" | "orig" | "ref">("draft");
  const [selectedBoxes, setSelectedBoxes] = useState<string[]>([]);
  /** The lexicon entry of each word of the original of the verse in view, by its place in the verse. */
  const [verseLex, setVerseLex] = useState<Record<number, LexiconFile>>({});
  /** The word of the original whose meaning is shown over the tool. */
  const [sheet, setSheet] = useState<{ boxId: string; refIndex: number; alternative?: CompareSide } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [proposals, setProposals] = useState<{ proposals: ProposalFile[]; results: ResultFile[] }>({ proposals: [], results: [] });
  const decisions = useMemo(() => carriedOver(decisionsRead, proposals), [decisionsRead, proposals]);
  /** A proposal being written: the alignment as it was, to put back if it is cancelled or sent. */
  /** `fromClash`: proposed after somebody else saved another alignment of the verse while this one was being done. */
  const [proposing, setProposing] = useState<{ base: AlignmentGroup[]; text: string; tokens: WordToken[] | null; fromClash?: boolean; clashWho?: string; whyOptional?: boolean; alternativeFor?: string; replaces?: string; inReview?: boolean; editOwn?: boolean } | null>(null);
  /** «No del todo…» over a verse that came aligned: the two ways to say why, and the way back to the question. */
  const [roundOpen, setRoundOpen] = useState(false);
  const [noSheet, setNoSheet] = useState(false);
  const [objecting, setObjecting] = useState(false);
  /** What went wrong answering in the conversation of the verse, said under its answers. */
  const [talkError, setTalkError] = useState("");
  const [objectWords, setObjectWords] = useState<string[]>([]);
  const [sentIssue, setSentIssue] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [stepDone, setStepDone] = useState(false);
  const [plan, setPlan] = useState<Awaited<ReturnType<typeof loadAssignmentsFromDcs>> | null>(null);
  /** The subtarea was delivered here, with the closing of its last step. */
  const [delivered, setDelivered] = useState(false);
  const [closingRound, setClosingRound] = useState(false);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );

  const load = useCallback(async () => {
    const decoded = decodeSolverLaunchContext(ctxEncoded);
    if (!decoded) {
      setError(tNow("af.badLink"));
      return;
    }
    setCtx(decoded);
    if (!session?.token) {
      setError(tNow("af.expired"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const board = await loadAssignmentsFromDcs(session, decoded.pmOrg, decoded.lang, decoded.projectId, decoded.contentOrg);
      const thisTask = board?.teams.find((t) => t.id === decoded.taskId) ?? null;
      setTask(thisTask);
      setPlan(board ?? null);
      // The text read is the one its translation task writes, wherever this task stands in the phase.
      const sourceTaskId = (board && draftTaskId(board.teams, decoded.resource)) || thisTask?.waitsFor?.find((w) => w.taskId)?.taskId;
      if (!sourceTaskId) {
        throw new Error(tNow("al.noSource"));
      }
      setPkg(resolveSourcePackage(board?.settings));
      const loaded = await loadAlineacion({ session, ctx: decoded, sourceTaskId, pkg: resolveSourcePackage(board?.settings) });
      // Everything is read before anything is shown: a verse must not look unfinished for a moment
      // because the decisions and answers about it have not arrived yet.
      if (!loaded.verses.length) throw new Error(tNow("se.noVerses"));
      const repoTarget = { owner: loaded.draft.owner, repo: loaded.draft.repo, branch: loaded.draft.branch };
      const [files, loadedProposals] = await Promise.all([
        loadDecisionFiles(session, repoTarget, loaded.book),
        loadProposalFiles(session, repoTarget, loaded.book),
      ]);
      setDecisions(mergeDecisionFiles(files));
      setNow(Date.now());
      setProposals(loadedProposals);
      // The team works on the published wording. Only the separate, older alignment step
      // edits links on top of a correction while it is still under review.
      const shown = sharedByRoute || isSharedStep(thisTask, decoded.stepId) ? loaded : withCorrections(loaded, loadedProposals);
      setData(shown);
      setGroups(Object.fromEntries(shown.verses.map((v) => [v.verse, v.groups])));
      setOpened(Object.fromEntries(shown.verses.map((v) => [v.verse, linksFingerprint(v.groups)])));
      setDirty({});
      setHistory({});
      // Not awaited: the marks come a moment later; the screen never waits on the whole list of the project.
      if (board) {
        void listProjectOpenIssues(session, decoded.pmOrg, board.projectId)
          .then((open) => {
            const here = open.find((issue) => issue.number === decoded.issueNumber);
            const ahead = here ? openVersesAhead(here, board, open) : [];
            const name = ahead[0] ? board.teams.find((tk) => tk.id === ahead[0]!.taskId)?.name ?? "" : "";
            setOpenAhead({ verses: new Set(ahead.flatMap((a) => a.verses)), task: name });
          })
          .catch(() => undefined);
      }
    } catch (err) {
      setError(err instanceof Error ? localizeThread(err.message, language) : String(err));
    } finally {
      setBusy(false);
    }
  }, [ctxEncoded, session, sharedByRoute]);

  useEffect(() => {
    void load();
  }, [load]);

  // Leaving the page with changes that were not saved asks first.
  const hasUnsaved = Object.values(dirty).some(Boolean);
  useEffect(() => {
    if (!hasUnsaved) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsaved]);

  const baseVerse = data?.verses[Math.min(position, Math.max((data?.verses.length ?? 1) - 1, 0))];
  /** While a proposal edits the text, the verse has the words of the new text. */
  const verse = baseVerse && proposing?.tokens ? { ...baseVerse, draft: proposing.tokens } : baseVerse;
  const current = useMemo(() => (verse ? groups[verse.verse] ?? [] : []), [verse, groups]);
  const boxes = useMemo(() => (verse ? deriveAlignmentBoxes(verse.original, current, verse.draft) : []), [verse, current]);
  const aligned = useMemo(() => (verse ? computeAlignedSourceIndices(verse.draft, boxes) : []), [verse, boxes]);

  const me = (session?.username ?? "").toLowerCase();
  const taskStep = task?.steps?.find((s) => s.id === ctx?.stepId);
  /** What the step is for and how it is done, as the process says them; said once, then a touch away. */
  const said = stepPurpose(task?.id ?? ctx?.taskId ?? "", taskStep, language);
  const taskLabel = ctx?.taskName ? localizeName(ctx.taskName, language) : "";
  const [aboutOpen, setAboutOpen] = useState(false);
  /** The introduction of the book and the chapter, in a sheet opened from «Más». */
  const [introOpen, setIntroOpen] = useState(false);
  // Who counts for the minimum is decided by the levels of this task's team.
  const teamLevels = useMemo(() => levelsForTeam(data?.levelBook, task?.orgTeamName), [data?.levelBook, task?.orgTeamName]);
  // An open round: one step anybody of the team enters, that closes by agreement and leaves nobody out for having
  // done an earlier step. A project that turned its two steps into one by hand keeps the old step id, so the step
  // itself says it, not only the address the tool was opened with.
  const shared = sharedByRoute || isSharedStep(task, ctx?.stepId);
  const thresholds = { minAgree: taskStep?.minAgree ?? taskStep?.minAssignees ?? 3, minIndependent: taskStep?.minIndependent ?? 2 };
  /**
   * The links a verse stands on: what is stored. While a proposal moves words, the verse is still what it was until the
   * team decides: its author, its answers and whose turn it is do not change under the words being moved (the top line
   * said «Lo está alineando Ana» and the question went away as soon as one word moved).
   */
  const linksOf = (v: AlignmentVerse): AlignmentGroup[] => (proposing && baseVerse?.verse === v.verse ? proposing.base : groups[v.verse] ?? []);
  /** The words a verse stands on: the stored text, also while a proposal edits it (`verse.draft` has the new words). */
  const draftOf = (v: AlignmentVerse): WordToken[] => (proposing && baseVerse?.verse === v.verse ? baseVerse.draft : v.draft);
  const hashOf = (v: AlignmentVerse) => alignmentFingerprint(draftOf(v), linksOf(v));
  // When the team decides not to change the alignment, the open answer that came with the
  // proposal or objection stops blocking the verse.
  const settled = useMemo(() => settledProposalIds(proposals.results), [proposals]);
  const effective = useMemo(() => decisions.filter((d) => !(d.proposalId && settled.has(d.proposalId))), [decisions, settled]);
  /** An accepted proposal is what the verse looks like now: its result carries the hash of that version. */
  // A correction of the draft accepted changes the text, not who aligned it: its result alone does not finish the
  // verse; a «Terminé» given over it does (`carriedOver`).
  const verseFixIds = useMemo(() => new Set(proposals.proposals.filter(isVerseCorrection).map((p) => p.id)), [proposals]);
  const acceptedFor = (v: AlignmentVerse): ResultFile[] =>
    data ? proposals.results.filter((r) => r.outcome === "aceptada" && !verseFixIds.has(r.id) && r.chapter === data.chapter && r.verse === v.verse && r.newHash === hashOf(v)) : [];
  // A verse the team asked to adjust is not finished until it is adjusted: it went on reading «terminado», the tool
  // told whoever aligned it «Listo», and nothing said which verse the team was waiting for.
  const isDone = (v: AlignmentVerse) =>
    Boolean(data) && !realignFor(v).length && (effective.some((d) => d.itemId === doneId(data!.chapter, v.verse) && d.textHash === hashOf(v)) || acceptedFor(v).length > 0);
  /** Decisions about this verse that nobody has closed yet. */
  const openFor = (v: AlignmentVerse) =>
    data ? proposals.proposals.filter((p) => !isVerseCorrection(p) && p.chapter === data.chapter && p.verse === v.verse && !proposals.results.some((r) => r.id === p.id)) : [];
  /**
   * The conversation open in a verse (entrega 4; Abel, 3–4 December 2026): a «No del todo…» talked over in the verse,
   * with no subtarea. One per verse; another saved at the same moment waits for it to close.
   */
  const talkList = useMemo(() => openTalks(proposals.proposals, proposals.results), [proposals]);
  // The first one still on the verse as it is: one whose verse changed is closed apart, and never hides the next.
  const talkOf = (v: AlignmentVerse): ProposalFile | undefined => {
    if (!data || !shared) return undefined;
    const here = talkList.filter((p) => p.chapter === data.chapter && p.verse === v.verse);
    return firstOpenTalk(here.filter((p) => !talkStale(p, v)), data.chapter, v.verse) ?? firstOpenTalk(here, data.chapter, v.verse);
  };
  /** Whoever coordinates the team: past its time a conversation goes to them first. Without any, who may close. */
  const coordinators = useMemo(() => {
    const named = coordinatorsOf(data?.levelBook, task?.orgTeamName);
    return (named.length ? named : confirmersOf(data?.levelBook, task?.orgTeamName)).map((login) => login.trim().toLowerCase());
  }, [data?.levelBook, task?.orgTeamName]);
  const coordinates = (login: string) => coordinators.includes(login.trim().toLowerCase());
  const talkTallyOf = (p: ProposalFile): TalkTally => tallyTalk({ talk: p, decisions, levels: teamLevels, now: new Date(now + clockAheadMs) });
  /** The conversation of the verse waits on this person now. */
  const talkWaits = (v: AlignmentVerse, login: string): boolean => {
    const p = talkOf(v);
    return Boolean(p && !talkStale(p, v) && waitsOn(talkTallyOf(p), p, login, { coordinates }));
  };
  // Keep the original ballot for persistence. Only project its groups onto the accepted text for display.
  function projection(p: ProposalFile, v: AlignmentVerse) {
    const base = p.baseGroups ?? proposals.proposals.find(f => f.via === "verse" && f.chapter === p.chapter &&
      f.verse === p.verse && f.baseHash === p.baseHash && f.baseGroups)?.baseGroups;
    if (!base || !p.proposed || p.kind !== "proposal") return null;
    for (const fix of proposals.proposals) {
      if (fix.via !== "verse" || fix.chapter !== p.chapter || fix.verse !== p.verse) continue;
      const result = proposals.results.find(r => r.id === fix.id && !r.applying && r.outcome === "aceptada");
      if (!result) continue;
      const change = result.wording ?? currentVersion(fix);
      const {oldText, newText} = change;
      if (alignmentFingerprint(tokensFromText(flatText(oldText), ""), base) !== p.baseHash ||
          alignmentFingerprint(tokensFromText(flatText(newText), ""), linksOf(v)) !== hashOf(v)) continue;
      const alternatives = talkTallyOf(p).options ?? [{choice:"theirs", groups:p.proposed}];
      const choices = projectAlignmentChoices({...fix,versions:[],oldText,newText},base,linksOf(v),alternatives);
      if (choices.active.size > 1) return {...choices,change};
    }
    return null;
  }
  const talkStale = (p: ProposalFile, v: AlignmentVerse) => p.baseHash !== hashOf(v) && !projection(p, v);
  /** The correction of the draft open in a verse, if any: one per verse. */
  const fixOf = (v: AlignmentVerse): ProposalFile | undefined =>
    data ? firstOpenCorrection(openCorrections(proposals.proposals, proposals.results), data.chapter, v.verse) : undefined;
  /** Where the correction of the verse stands against the draft as it was read. */
  const fixStanding = (v: AlignmentVerse) => {
    const p = fixOf(v);
    const form = data?.forms[v.verse];
    return p && form ? correctionStanding(p, form.lines) : undefined;
  };
  /** The draft still says what the open correction addresses. */
  const fixShown = (v: AlignmentVerse) => fixStanding(v) === "vigente";
  function pendingPair(p: ProposalFile | undefined, v: AlignmentVerse) {
    const fix = fixOf(v);
    if (!fix || !fixShown(v) || p?.kind !== "proposal" || !p.proposed) return null;
    const choices = p.baseHash !== hashOf(v) && projection(p,v);
    const options = choices ? [...choices.active].map(([choice,groups])=>({choice,groups}))
      : talkTallyOf(p).options ?? [{choice:"theirs",groups:p.proposed}];
    return pendingAlignmentChoices(fix, choices ? linksOf(v) : p.baseGroups ?? linksOf(v), options);
  }
  /** Objections that prospered and asked for an adjustment nobody has made yet. */
  const realignFor = (v: AlignmentVerse) =>
    data ? proposals.results.filter((r) => r.outcome === "realinear" && r.chapter === data.chapter && r.verse === v.verse && r.baseHash === hashOf(v)) : [];
  // Whoever marked a verse as finished is its author: their answer does not count as independent.
  /** Who wrote the version of the verse with this hash: who marked it finished, or whose proposal was accepted. */
  const authorsAt = (v: AlignmentVerse, hash: string): string[] =>
    data
      ? [
          ...effective.filter((d) => d.itemId === doneId(data.chapter, v.verse) && d.textHash === hash).map((d) => d.reviewer),
          ...proposals.results.filter((r) => r.outcome === "aceptada" && !verseFixIds.has(r.id) && r.chapter === data.chapter && r.verse === v.verse && r.newHash === hash).map((r) => r.proposer),
        ]
      : [];
  const authorsOf = (v: AlignmentVerse): string[] => authorsAt(v, hashOf(v));
  // Over `counted` (below): what a conversation of the verse settled is this person's answer too, and it is never
  // dealt or asked again.
  const answeredByMe = (v: AlignmentVerse) =>
    Boolean(data) && counted.some((d) => d.itemId === itemId(data!.chapter, v.verse) && d.reviewer.trim().toLowerCase() === me && d.textHash === hashOf(v));
  const authoredByMe = (v: AlignmentVerse) => authorsOf(v).some((a) => a.trim().toLowerCase() === me);
  /** Who finished the verse before it changed: the one to tell when a review finds it unfinished. */
  const finishedBefore = (v: AlignmentVerse): string => {
    if (!data) return "";
    const id = doneId(data.chapter, v.verse);
    const last = decisions.filter((d) => d.itemId === id).sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0];
    return last ? last.reviewer.trim() : "";
  };
  /** Finished once and no longer: not by a request to align it again, and not whole now (see `verseState`). */
  const textChanged = (v: AlignmentVerse) => Boolean(finishedBefore(v)) && !isDone(v) && !realignFor(v).length && !verseComplete(v, groups[v.verse] ?? []);
  /** Whether somebody already told them about the verse as it is now, so three reviewers do not send three notices. */
  const alreadyTold = (v: AlignmentVerse) => Boolean(data) && decisions.some((d) => d.itemId === askId(data!.chapter, v.verse) && d.textHash === hashOf(v));
  /** In review: finished by its author, not written by me, and not answered by me since it last changed. */
  const pendingForMe = (v: AlignmentVerse) => (ready(v) && !answeredByMe(v) && !authoredByMe(v)) || (fixShown(v) && asksMe(fixOf(v)!, decisions, me));
  /** Who may mark somebody away: whoever may close the round (Abel, 4 December 2026). */
  const canMarkAway = (writer: string) => canConfirmForTeam(data?.levelBook, task?.orgTeamName, writer);
  /** Until when somebody is away, as whoever coordinates marked it (none: they are not). */
  const awayOf = (login: string) => (shared ? awayUntil(decisions, login, now, canMarkAway) : undefined);
  /**
   * Shared step: who has the verse reserved to align it (the latest «lo tomo» that was not given back). A reservation
   * lapses after 24 hours, and somebody away holds none: the verse is free for whoever asks.
   */
  const ownerOf = (v: AlignmentVerse): string => {
    if (!data) return "";
    const owner = verseOwner(decisions, takeId(data.chapter, v.verse), shared ? now : undefined);
    return owner && awayOf(owner) ? "" : owner;
  };
  /**
   * Shared step: every word came aligned and nobody aligned it here (#268; Abel, 7 December 2026). It is checked,
   * not aligned: nobody takes it or is its author, and `minAgree` «Sí» of different people close it. A «Sí» is the
   * same answer as any review (`al:c:v`, approved, over its fingerprint), so the round counts it as it is.
   */
  const arrivedHere = (v: AlignmentVerse): boolean =>
    shared &&
    Boolean(data) &&
    arrivedAligned({
      // While a proposal moves words, what came aligned is what is stored, not the words being moved.
      complete: verseComplete(proposing && baseVerse?.verse === v.verse ? baseVerse : v, linksOf(v)),
      everDone: decisions.some((d) => d.itemId === doneId(data!.chapter, v.verse)),
      worked: decisions.some((d) => d.itemId === workId(data!.chapter, v.verse)),
      accepted: acceptedFor(v).length > 0,
      // A decision open on it (a «No del todo…») leaves it to check, as a verse finished here stays to review.
      inQuestion: realignFor(v).length > 0 || Boolean(fixOf(v)),
      owner: ownerOf(v),
    });
  /** Ready to be reviewed: finished by whoever aligned it, or come aligned. */
  const ready = (v: AlignmentVerse) => isDone(v) || arrivedHere(v);
  /** «Sí» that still count for the verse, of those its tally needs (`minAgree`): who has yet to check it. */
  const leftToAgree = (v: AlignmentVerse): number => {
    const point = data ? summary?.items.find((item) => item.itemId === itemId(data.chapter, v.verse)) : undefined;
    return Math.max(0, thresholds.minAgree - (point?.agree ?? 0));
  };
  // Everybody a verse may be said to be with, by the name they go by.
  const historyState = useAlignmentHistory(session, data, baseVerse, baseVerse && opened[baseVerse.verse], !busy && !listOpen);
  const nameOf = useDoor43Names([historyState.legacy?.by, ...historyState.edits.flatMap(e => [e.by, e.proposedBy, ...e.added.map(box => box.alignedBy)]), ...decisions.map((d) => d.reviewer), ...proposals.proposals.flatMap((p) => [p.by, ...(p.versions ?? []).map((v) => v.by)])]);
  // In a shared step there is no «Alinear / Revisar» to choose (Abel, 3 December 2026): a verse nobody finished is
  // aligned, one somebody finished is reviewed. The two tabs were one more thing to learn before the first word.
  // A proposal made from the review stays in the review while words are moved: the moved links change the verse's
  // fingerprint (and may leave words out), and the screen turned to aligning, with its guide, under the proposal.
  const mode: AlineacionMode = shared && verse && data ? (proposing?.inReview || ready(verse) ? "revisar" : "alinear") : modeChosen;

  // ---------------------------------------------------------------- Presence: the notice at once (entrega 4)
  // Whoever else is in this step of this chapter hears, in seconds, that something was said or answered, and reads
  // the answers again. Without the relay server the answers are read on opening or requesting work.
  const room = shared && data && session && ctx ? presenceRoom({ host: session.host, owner: data.draft.owner, repo: data.draft.repo, key: `al:${ctx.stepId ?? ""}:${data.book}.${data.chapter}` }) : null;
  // Where this person is (alinear entrega 6): aligning a verse they have, checking or reviewing one (also while moving
  // words to suggest another alignment: nobody watches that, and it is not aligning), watching somebody, or waiting.
  const watchItem = watching && data ? itemId(data.chapter, watching.verse) : null;
  const focusHere: PresenceFocus | null = !data
    ? null
    : watchItem
      ? { item: watchItem, doing: "watching" }
      : !verse || (shared && ended)
        ? null
        : { item: itemId(data.chapter, verse.verse), doing: mode === "alinear" && !proposing && (!shared || (ownerOf(verse) === me && !fixShown(verse))) ? "writing" : "viewing" };
  const { peers, announce: tellOthers } = usePresence({
    room,
    session: session ?? null,
    focus: focusHere,
    // The boxes of whoever is watched are drawn; anything else is read again from Door43.
    onEvent: (event) => (event.type === "taller:boxes" ? takeLiveBoxes(event) : readSoon()),
    onRejoin: () => readSoon(),
  });

  // ---------------------------------------------------------------- Mirar en vivo (entrega 6)
  // Whoever aligns sends their boxes to whoever watches them: when somebody starts watching, on every change, and every
  // 20 s while watched (the relay server keeps nothing, so a watcher who came late or lost a message catches up).
  const myAlignItem = focusHere?.doing === "writing" ? focusHere.item : null;
  const watchedBy = myAlignItem ? watchersOf(peers, myAlignItem).join(",") : "";
  const liveSeq = useRef(0);
  const sendBoxes = useRef<() => void>(() => undefined);
  sendBoxes.current = () => {
    if (!myAlignItem || !verse || !data) return;
    liveSeq.current = Math.max(Date.now(), liveSeq.current + 1);
    tellOthers(
      liveBoxesMessage({ item: myAlignItem, sig: liveSignature(verse.draft, verse.original), seq: liveSeq.current, links: encodeLiveLinks(current, verse.original, verse.draft), sender: me }),
    );
  };
  useEffect(() => {
    if (!watchedBy) return;
    const id = window.setTimeout(() => sendBoxes.current(), LIVE_DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [watchedBy, current, myAlignItem]);
  useEffect(() => {
    if (!watchedBy) return;
    const id = window.setInterval(() => sendBoxes.current(), LIVE_RESEND_MS);
    return () => window.clearInterval(id);
  }, [watchedBy]);

  /** The boxes of whoever is watched, as they came; only theirs, for the verse watched, and never an older message. */
  function takeLiveBoxes(event: LiveBoxes & { by: string }) {
    if (!watching || !data || event.by !== watching.login || event.item !== itemId(data.chapter, watching.verse)) return;
    // The relay does not check who sent it: only from whoever is aligning that verse now, and with a `seq` (the
    // sender's clock) at most ten minutes ahead of this one, since one far ahead would silence every later message.
    if (event.seq > Date.now() + 600_000 || !peers.some((p) => p.login === event.by && p.focus?.doing === "writing" && p.focus.item === event.item)) return;
    const v = data.verses.find((x) => x.verse === watching.verse);
    if (!v) return;
    setLive((prev) => {
      if (prev && prev.seq >= event.seq) return prev;
      if (event.sig !== liveSignature(v.draft, v.original)) return { ...(prev ?? { groups: null, fresh: new Set<number>() }), seq: event.seq, other: true };
      // Too many links to fit through the relay: what is saved is shown, and nothing claims the text changed.
      if (event.big) return { seq: event.seq, groups: null, fresh: new Set<number>(), other: false };
      const next = decodeLiveLinks(event.links ?? "", v.original, v.draft);
      if (!next) return prev;
      const before = prev?.groups ?? watchBase;
      // Sent again with nothing new (every 20 s): what was last aligned stays green.
      const same = Boolean(before) && encodeLiveLinks(before!, v.original, v.draft) === (event.links ?? "");
      return { seq: event.seq, groups: next, fresh: same && prev ? prev.fresh : changedBoxes(before, next, v.original, v.draft), other: false };
    });
  }
  // A burst of events (an answer, its close, a mark) is one reading, and one reading at a time.
  const readTimer = useRef<number | undefined>(undefined);
  const refreshStatus = useRef({ busy: false, again: false });
  /** A conversation changed the draft while this person had work in hand: the verses are read again at the next chance. */
  const staleDraft = useRef(false);
  // Read after an await: whether this person has work in hand now, not when the reading started.
  const workInHand = useRef(false);
  /** What `refreshLinks` must not touch, as it is now: verses edited here, their links as read, the verse a proposal is on. */
  const handsOn = useRef<{ dirty: Record<number, boolean>; opened: Record<number, string>; busyVerse: number | null }>({ dirty: {}, opened: {}, busyVerse: null });
  handsOn.current = { dirty, opened, busyVerse: proposing || objecting ? (baseVerse?.verse ?? null) : null };
  /** The draft file as `refreshLinks` last took all of it. */
  const linksSha = useRef<string | undefined>(undefined);
  /** The newest `refreshLinks`: a timer set in an older render reads with what this screen has now. */
  const refreshNow = useRef<() => Promise<void>>(async () => {});
  refreshNow.current = refreshLinks;
  workInHand.current = hasUnsaved || fixing || Boolean(proposing) || Boolean(objecting);
  // A draft changed while this person had work in hand: read again as soon as the work is saved or left.
  const handsFree = !workInHand.current;
  useEffect(() => {
    if (handsFree && staleDraft.current) {
      staleDraft.current = false;
      void load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handsFree]);
  function readSoon() {
    window.clearTimeout(readTimer.current);
    readTimer.current = window.setTimeout(() => void readAgain(), 400);
  }
  /** Takes what Door43 has just said, keeping a new result in mind until the verses are read again. */
  async function takeFresh(files: Awaited<ReturnType<typeof loadDecisionFiles>> | null, fresh: Awaited<ReturnType<typeof loadProposalFiles>> | null, canReload: boolean) {
    if (files) setDecisions((prev) => withRecent(mergeDecisionFiles(files), prev, (d) => `${d.itemId}|${d.reviewer}|${d.timestamp}`, (d) => d.timestamp, (d) => d.reviewer.trim().toLowerCase() === me));
    setNow(Date.now());
    if (!fresh) return;
    const knew = new Set(proposals.results.map((r) => r.id));
    if (fresh.results.some((r) => !knew.has(r.id) && r.outcome === "aceptada")) staleDraft.current = true;
    // Defer an incoming correction until the active editor has saved or cancelled.
    if (shared && data && verse && workInHand.current) {
      const incoming = firstOpenCorrection(openCorrections(fresh.proposals, fresh.results), data.chapter, verse.verse);
      const existing = fixOf(verse);
      if (incoming?.id !== existing?.id || (incoming && existing && currentVersion(incoming).newText !== currentVersion(existing).newText)) {
        staleDraft.current = true;
        return;
      }
    }
    if (staleDraft.current && canReload && !workInHand.current) {
      staleDraft.current = false;
      await load();
      return;
    }
    setProposals((prev) => ({ ...fresh, proposals: withRecent(fresh.proposals, prev.proposals, (p) => p.id, (p) => p.createdAt, (p) => p.by.trim().toLowerCase() === me) }));
  }
  /** Reads the answers and the conversations again; a conversation that changed the draft reloads the verses. */
  /**
   * «Alguien no está por unos días», with the decisions as Door43 has them now: somebody may have come back, or been
   * marked away by another coordinator, since this screen read them (#270).
   */
  async function openAway() {
    setAwayOpen(true);
    if (!session || !data) return;
    setAwayReading(true);
    try {
      await takeFresh(await loadDecisionFiles(session, repoOf(data), data.book), null, false);
    } catch {
      // What was read before still holds: marking somebody back who already came back does no harm.
    } finally {
      setAwayReading(false);
    }
  }
  async function readAgain() {
    if (!session || !data) return;
    if (refreshStatus.current.busy) {
      refreshStatus.current.again = true;
      return;
    }
    refreshStatus.current.busy = true;
    try {
      const target = repoOf(data);
      const [files, fresh] = await Promise.all([loadDecisionFiles(session, target, data.book).catch(() => null), loadProposalFiles(session, target, data.book).catch(() => null)]);
      await takeFresh(files, fresh, true);
      // What was saved since is read too: a verse finished elsewhere shows as finished, and the next one shows up by
      // itself to whoever is waiting. Verses with work in hand here keep what they have.
      await refreshNow.current();
    } finally {
      refreshStatus.current.busy = false;
      if (refreshStatus.current.again) {
        refreshStatus.current.again = false;
        readSoon();
      }
    }
  }
  /** In a shared step a verse is aligned only by whoever took it; otherwise by whoever has the step. */
  const mineToAlign = (v: AlignmentVerse) => !shared || ownerOf(v) === me;
  const needsWork = (v: AlignmentVerse) => (mode === "alinear" ? !ready(v) && (mineToAlign(v) || !ownerOf(v)) : pendingForMe(v));
  const editable = Boolean(proposing || (mode === "alinear" && verse && mineToAlign(verse) && !(shared && fixShown(verse))));
  // In a shared step everybody aligns some verses and reviews the rest: whoever finished a verse stands behind it,
  // so that mark counts as their agreement (never as an independent one). Without it a team of three could not
  // reach an agreement of three on any verse.
  const counted = useMemo(() => {
    if (!shared || !data) return effective;
    const own: ReviewDecision[] = [];
    for (const v of data.verses) {
      const hash = hashOf(v);
      const id = itemId(data.chapter, v.verse);
      for (const d of effective) {
        if (d.itemId !== doneId(data.chapter, v.verse) || d.textHash !== hash) continue;
        own.push({ ...d, itemId: id, status: "approved" });
      }
      // What was said in a conversation of the verse that settled it counts for the verse that stayed: nobody is
      // asked to say it again (`agreementsOf`).
      for (const r of proposals.results) {
        if (r.how !== "conversacion" || r.chapter !== data.chapter || r.verse !== v.verse) continue;
        const stayed = r.outcome === "aceptada" ? r.newHash : r.outcome === "mantenida" ? r.baseHash : undefined;
        if (stayed && stayed === hash) own.push(...agreementsOf(r, hash, id));
      }
    }
    return [...own, ...effective];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared, data, effective, groups, proposing, baseVerse, proposals]);
  // An agreed verse stays open for those seated on the step.
  const { open, wakeAt } = useOpenWindow({ session, pmOrg: ctx?.pmOrg, issueNumber: ctx?.issueNumber, step: taskStep, closed: stepDone });
  const tally =
    verse && data
      ? tallyItem({ itemId: itemId(data.chapter, verse.verse), decisions: counted, currentHash: hashOf(verse), levels: teamLevels, authors: authorsOf(verse), thresholds, tcCloses: stepDone, open })
      : null;
  const mine = tally?.answers.find((a) => a.reviewer.trim().toLowerCase() === me);
  // The tally also contains synthetic votes for finishing and settling a conversation.
  // Only actual review decisions belong in the thread.
  const reviewAnswers = (tally?.answers ?? []).filter(answer => effective.includes(answer));
  const others = reviewAnswers.filter(a => a.reviewer.trim().toLowerCase() !== me);
  const reviewMessages = reviewAnswers.map(answer => ({
    key: answer.reviewer, who: nameOf(answer.reviewer), at: answer.timestamp,
    stance: stanceLabel(answer.status), note: answer.note?.trim() ?? "",
  }));
  const summary = useMemo(
    () =>
      data
        ? summarizeRound({
            itemIds: data.verses.map((v) => itemId(data.chapter, v.verse)),
            decisions: counted,
            currentHashes: Object.fromEntries(data.verses.map((v) => [itemId(data.chapter, v.verse), hashOf(v)])),
            levels: teamLevels,
            authors: [],
            authorsByItem: Object.fromEntries(data.verses.map((v) => [itemId(data.chapter, v.verse), authorsOf(v)])),
            thresholds,
            tcCloses: stepDone,
            open,
          })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, counted, proposals, groups, proposing, baseVerse, thresholds.minAgree, thresholds.minIndependent, teamLevels, stepDone, open],
  );
  useEffect(() => wakeAt((summary?.items ?? []).map((point) => point.openUntil)), [summary, wakeAt]);

  // The review of the alignment closes here, by consensus, when the step says so (objections are settled as team
  // decisions in the conversation, so there is no final decision to record on this screen).
  /** Closing a review is of whoever may decide for the team: who coordinates it or a persona habilitada. */
  const canClose = Boolean(session) && canConfirmForTeam(data?.levelBook, task?.orgTeamName, me);
  const closesHere = (shared || mode === "revisar") && Boolean(taskStep && closesInItsTool(taskStep) && ctx?.issueNumber);
  useEffect(() => {
    if (!session || !ctx?.pmOrg || !ctx.issueNumber || !taskStep) return;
    let cancelled = false;
    void stepIsDone({ session, pmOrg: ctx.pmOrg, issueNumber: ctx.issueNumber, stepId: taskStep.id })
      .then((done) => !cancelled && setStepDone(done))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [session, ctx?.pmOrg, ctx?.issueNumber, taskStep?.id]);
  useEffect(() => {
    if (!shared || !session || !ctx?.pmOrg || !ctx.issueNumber || !taskStep) return;
    let cancelled = false;
    // Not read: Taller deals to whoever entered (they reached the tool from their card), and counts only them.
    void stepSeated({ session, pmOrg: ctx.pmOrg, issueNumber: ctx.issueNumber, stepId: taskStep.id })
      .then((logins) => !cancelled && setSeated(logins.map((login) => login.toLowerCase())))
      .catch(() => !cancelled && setSeated([me]));
    return () => {
      cancelled = true;
    };
  }, [shared, session, ctx?.pmOrg, ctx?.issueNumber, taskStep?.id, me]);

  const pendingWordingDecision = shared && data?.verses.some(v => !!fixOf(v));
  async function closeRound() {
    if (!session || !ctx?.pmOrg || !ctx.issueNumber || !taskStep || pendingWordingDecision) return;
    setClosingRound(true);
    setError("");
    try {
      await completeStepFromTool({ session, pmOrg: ctx.pmOrg, issueNumber: ctx.issueNumber, stepId: taskStep.id });
      setStepDone(true);
      // The review is the last step of aligning a passage: closing it delivers the subtarea, as in the other rounds.
      const done = plan ? await deliverSharedSubtask({ session, pmOrg: ctx.pmOrg, lang: ctx.lang, contentOrg: ctx.contentOrg, board: plan, issueNumber: ctx.issueNumber }).catch(() => false) : false;
      setDelivered(done);
      announce(t(done ? "round.closedDelivered" : "round.closedNow"));
    } catch (err) {
      setError(explainError(err));
    } finally {
      setClosingRound(false);
    }
  }

  /**
   * Every verse of the passage is aligned and marked: whoever aligned says the step is finished, here. With the
   * four verses done the bar offered «Seguir», which did nothing, and the card offered «Alinear» again; the way to
   * finish was a small «Aprobar» under «Ver los pasos».
   */
  async function finishAligning() {
    if (!session || !ctx?.pmOrg || !ctx.issueNumber || !taskStep) return;
    setSaving(true);
    setError("");
    try {
      const done = await approveStepFromTool({ session, pmOrg: ctx.pmOrg, issueNumber: ctx.issueNumber, step: taskStep });
      setStepDone(done);
      announce(t(done ? "al.stepFinished" : "al.stepHandedIn"));
    } catch (err) {
      setError(explainError(err));
    } finally {
      setSaving(false);
    }
  }

  // ---------------------------------------------------------------- «Taller le da el siguiente»
  // In a shared step nobody chooses, takes or gives back a verse (Abel, 3–4 December 2026): whoever is here and asks
  // for one is given it (see `verseDeal.ts`). Nothing is given ahead of time or to somebody who is not here.

  const agreedIds = useMemo(() => new Set((summary?.items ?? []).filter((item) => item.state === "agreed").map((item) => item.itemId)), [summary]);
  const answeredBy = (v: AlignmentVerse, login: string) =>
    Boolean(data) && counted.some((d) => d.itemId === itemId(data!.chapter, v.verse) && d.reviewer.trim().toLowerCase() === login && d.textHash === hashOf(v));
  const dealOf = (v: AlignmentVerse): DealVerse => ({
    done: ready(v),
    arrived: arrivedHere(v),
    agreed: Boolean(data) && agreedIds.has(itemId(data!.chapter, v.verse)),
    // Somebody aligning it right now, by the room, has it too, even with a reservation run out (24 h with the screen
    // open): never two aligning one verse at a time (entrega 6). Door43's reservation still decides without the room.
    owner: ownerOf(v) || (data ? aligningNow(peers, itemId(data.chapter, v.verse), me) : ""),
    lastTaker: data ? lastTaker(decisions, takeId(data.chapter, v.verse)) : "",
    authors: authorsOf(v),
    answeredBy: (login) => answeredBy(v, login),
    asks: (login) => fixShown(v) && asksMe(fixOf(v)!, decisions, login),
    inTalk: fixShown(v) || openFor(v).length > 0,
    // Given first to whoever it waits on, unless they said the last thing and wait for an answer.
    talk: (login) => {
      const p = talkOf(v);
      return Boolean(p && !talkStale(p, v) && dealsTo(talkTallyOf(p), p, login, { coordinates }));
    },
    fix: (login) => fixLateFor(v, login),
  });
  const iAmSeated = !seated || seated.includes(me);
  /** The correction of the verse is past its time without enough agreeing, and asks this person, who coordinates. */
  function fixLateFor(v: AlignmentVerse, login: string): boolean {
    const p = fixShown(v) ? fixOf(v) : undefined;
    if (!p || !coordinates(login) || !asksMe(p, decisions, login)) return false;
    return tallyVerseCorrection({ correction: p, decisions, aligners: authorsAt(v, hashOf(v)), levels: teamLevels, thresholds, now: new Date() }).state === "plazo";
  }

  /**
   * Writes the reservation of `target` for this person, giving back the verse they had reserved and not finished
   * (one at a time), in one write; then reads again whether it stayed theirs. `lost`: somebody else got it first.
   */
  async function reserve(target: AlignmentVerse): Promise<{ got: "ok" | "lost" | "error"; owner?: string }> {
    if (!session || !data || !ctx) return { got: "error" };
    const repo = repoOf(data);
    const id = takeId(data.chapter, target.verse);
    // Taken from whoever has it on record, even when they are away and the screen shows the verse free: a take that
    // named nobody would not count against their reservation.
    const seen = verseOwner(decisions, id, now);
    const stamp = new Date().toISOString();
    const base = { sessionId: String(ctx.issueNumber || ctx.taskId), stageId: "afinacion", status: "approved" as const, reviewer: session.username, timestamp: stamp };
    const giveBack: ReviewDecision[] = data.verses
      .filter((v) => v.verse !== target.verse && !isDone(v) && ownerOf(v) === me)
      .map((v) => ({ ...base, itemId: takeId(data.chapter, v.verse), ref: { start: { chapter: data.chapter, verse: v.verse } }, note: RELEASED }));
    try {
      await appendMyDecisions(session, repo, data.book, [...giveBack, { ...base, itemId: id, ref: { start: { chapter: data.chapter, verse: target.verse } }, note: takeNote(seen) }]);
      const after = mergeDecisionFiles(await loadDecisionFiles(session, repo, data.book));
      const at = Date.now();
      setDecisions(after);
      setNow(at);
      const owner = verseOwner(after, id, at);
      if (owner && owner !== me) return { got: "lost", owner };
      // The others hear it is taken at once.
      tellOthers({ type: "taller:answered", item: id });
      return { got: "ok" };
    } catch (err) {
      setError(explainError(err));
      return { got: "error" };
    }
  }

  /** Taller gives this person their next verse, from what was just read. */
  async function dealNow(skip: Set<number>) {
    if (!data || !session) {
      dealingNow.current = false;
      return;
    }
    dealingNow.current = true;
    setDealing(true);
    setError("");
    let again = false;
    try {
      const dealt = dealNext({ verses: data.verses.map(dealOf), me, away: Boolean(awayOf(me)), skip });
      if ("reason" in dealt) {
        setEnded(dealt.reason);
        setFinished(null);
        return;
      }
      const target = data.verses[dealt.index]!;
      if (dealt.kind === "align") {
        const { got } = await reserve(target);
        if (got === "error") return;
        if (got === "lost") {
          // Somebody asked a moment before: the next one, a few times, then they are told to ask again.
          if (skip.size >= 2) {
            setError(t("al.dealLost"));
            return;
          }
          again = true;
          setDealAsk({ skip: [...skip, dealt.index] });
          return;
        }
      } else if (dealt.kind === "resume") {
        // Given back to them: the reservation counts from now (renewed at most once an hour, not on every visit).
        const { since } = verseTake(decisions, takeId(data.chapter, target.verse), now);
        if (now - since > 3_600_000 && (await reserve(target)).got === "error") return;
      }
      setEnded(null);
      setFinished(null);
      setChanging(false);
      setPosition(dealt.index);
    } finally {
      // Keep the request busy while retrying a verse lost by seconds.
      if (!again) {
        dealingNow.current = false;
        setDealing(false);
      }
    }
  }

  useEffect(() => {
    if (!dealAsk) return;
    const skip = new Set(dealAsk.skip);
    setDealAsk(null);
    void dealNow(skip);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealAsk]);

  /** Explicit work requests refresh reservations and deal a verse. Chapter navigation must never claim work. */
  async function askNext() {
    // A second tap while the first is saving or reading would deal twice from the same reading. Only those seated
    // on the step are dealt verses: whoever opened it from elsewhere looks, as before.
    if (!session || !data || dealingNow.current) return;
    if (!iAmSeated) {
      // Whoever coordinates without a seat is still given the corrections past their time (Abel, 8 December): their
      // card sends them here for those. Nothing else is dealt to them.
      const late = coordinates(me) ? data.verses.find((v) => v.verse !== verse?.verse && fixLateFor(v, me)) : undefined;
      if (late) seeFixIn(late);
      else void goTo(Math.min(position + 1, data.verses.length - 1));
      return;
    }
    dealingNow.current = true;
    setDealing(true);
    if (verse && mode === "alinear" && dirty[verse.verse] && !(await saveVerseOf(verse))) {
      dealingNow.current = false;
      setDealing(false);
      return;
    }
    // A conversation that changed the draft since reloads the verses before dealing.
    const [files, fresh] = await Promise.all([loadDecisionFiles(session, repoOf(data), data.book).catch(() => null), loadProposalFiles(session, repoOf(data), data.book).catch(() => null)]);
    await takeFresh(files, fresh, true);
    // And the links others saved since: a verse just finished elsewhere is ready to review here only over its links.
    await refreshNow.current();
    setDealAsk({ skip: [] });
  }

  /**
   * The links others saved since the verses were read (entrega 6). Without them a verse Ana had just finished looked
   * unfinished here (her «Terminé» is over links this screen did not have) until the page was reloaded. A verse with
   * work in hand here, the one a proposal or an objection is on, and one shown with its correction keep what they have.
   */
  async function refreshLinks() {
    if (!session || !data || !shared) return;
    // As it was before the read: a save that ends while the file is read must not be undone by the older file.
    const before = handsOn.current;
    const read = await storedChapterLinks({ session, target: repoOf(data), filepath: data.draft.filepath, book: data.book, chapter: data.chapter, verses: data.verses.map((v) => v.verse), source: data.source, sinceSha: linksSha.current }).catch(() => null);
    const stored = read?.links;
    if (!read || !stored) return;
    const held = handsOn.current;
    const differs = data.verses.filter((v) => stored[v.verse] && linksFingerprint(stored[v.verse]!) !== held.opened[v.verse]);
    const changed = differs
      .filter((v) => !held.dirty[v.verse] && !before.dirty[v.verse] && held.opened[v.verse] === before.opened[v.verse] && v.verse !== held.busyVerse && !fixShown(v))
      .map((v) => v.verse);
    // The same file is not parsed again only when nothing in it was held back.
    linksSha.current = changed.length === differs.length ? read.sha : undefined;
    if (!changed.length) return;
    setGroups((prev) => ({ ...prev, ...Object.fromEntries(changed.map((n) => [n, stored[n]!])) }));
    setOpened((prev) => ({ ...prev, ...Object.fromEntries(changed.map((n) => [n, linksFingerprint(stored[n]!)])) }));
    setHistory((prev) => Object.fromEntries(Object.entries(prev).filter(([n]) => !changed.includes(Number(n)))));
  }

  // The days away ran out while the screen was open: they are back, and Taller deals again.
  const awayEnded = shared && ended === "away" && !awayOf(me);
  useEffect(() => {
    if (awayEnded) setDealAsk({ skip: [] });
  }, [awayEnded]);


  /** «Fuera por unos días», by whoever coordinates; `days` 0 says they are back. In the coordinator's own file. */
  async function markAway(login: string, days: number): Promise<boolean> {
    if (!session || !data || !ctx) return false;
    setSaving(true);
    setError("");
    try {
      const decision: ReviewDecision = {
        itemId: awayId(login),
        ref: { start: { chapter: data.chapter, verse: data.verses[0]?.verse ?? 1 } },
        sessionId: String(ctx.issueNumber || ctx.taskId),
        stageId: "afinacion",
        status: "approved",
        reviewer: session.username,
        timestamp: new Date().toISOString(),
        note: days > 0 ? awayNote(new Date(Date.now() + days * 86_400_000)) : BACK,
      };
      await appendMyDecision(session, repoOf(data), data.book, decision);
      setDecisions((prev) => [...prev, decision]);
      setNow(Date.now());
      announce(days > 0 ? t("al.awaySaved").replace("{who}", nameOf(login)) : t("al.backSaved").replace("{who}", nameOf(login)));
      return true;
    } catch (err) {
      setError(explainError(err));
      return false;
    } finally {
      setSaving(false);
    }
  }

  /** «Ya estoy de vuelta»: the person themself, and then they are given a verse. */
  async function comeBack() {
    await markAway(me, 0);
    await askNext();
  }


  useEffect(() => {
    setSelectedWords([]);
    setSelectedBoxes([]);
    setReadingMode(null);
    setReadingBusy(false);
    setFocusBox(null);
    setNote("");
    setObjecting(false);
    setObjectWords([]);
    setSentIssue(null);
    setPairTab(undefined);
    setCompareOpen(false);
    setCompared(undefined);
    setReadingCurrent(true);
    setSeeingFix(seeFixOn.current !== null && seeFixOn.current === verse?.verse);
    seeFixOn.current = null;
    setFixAnswerError("");
  }, [verse?.verse]);

  // Selection indices only identify words in the exact text and grouping that was displayed.
  const selectionBasis = JSON.stringify([verse?.original, verse?.draft, current]);
  useEffect(() => { clearSelection(); setDragging(null); }, [selectionBasis]);

  function clearSelection() {
    setSelectedWords([]);
    setSelectedBoxes([]);
  }

  function change(next: AlignmentGroup[] | null) {
    if (!verse || !next || saving) return;
    const before = current;
    setHistory((prev) => {
      const h = prev[verse.verse] ?? { past: [], future: [] };
      return { ...prev, [verse.verse]: { past: [...h.past.slice(-49), before], future: [] } };
    });
    setGroups((prev) => ({ ...prev, [verse.verse]: next }));
    setDirty((prev) => ({ ...prev, [verse.verse]: true }));
    clearSelection();
  }

  const canUndo = !saving && Boolean(verse && (history[verse.verse]?.past.length ?? 0) > 0);
  const canRedo = !saving && Boolean(verse && (history[verse.verse]?.future.length ?? 0) > 0);

  function undo() {
    if (!verse || saving || pendingCopy) return;
    const h = history[verse.verse];
    const back = h?.past[h.past.length - 1];
    if (!h || !back) return;
    setHistory((prev) => ({ ...prev, [verse.verse]: { past: h.past.slice(0, -1), future: [current, ...h.future] } }));
    setGroups((prev) => ({ ...prev, [verse.verse]: back }));
    setDirty((prev) => ({ ...prev, [verse.verse]: true }));
    clearSelection();
  }

  function redo() {
    if (!verse || saving || pendingCopy) return;
    const h = history[verse.verse];
    const ahead = h?.future[0];
    if (!h || !ahead) return;
    setHistory((prev) => ({ ...prev, [verse.verse]: { past: [...h.past, current], future: h.future.slice(1) } }));
    setGroups((prev) => ({ ...prev, [verse.verse]: ahead }));
    setDirty((prev) => ({ ...prev, [verse.verse]: true }));
    clearSelection();
  }

  function put(boxId: string, indices: number[]) {
    if (!verse || !indices.length) return;
    change(addSourcesToBox(verse.original, verse.draft, current, boxId, indices));
    guideDid("al:placed");
  }

  function tapWord(index: number) {
    setSelectedBoxes([]);
    setSelectedWords((prev) => {
      if (prev.length && aligned[prev[0]!] !== aligned[index]) return [index];
      return prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index].sort((a, b) => a - b);
    });
  }

  function tapBox(boxId: string) {
    if (selectedWords.length) {
      put(boxId, selectedWords);
      return;
    }
    setSelectedBoxes((prev) => (prev.includes(boxId) ? prev.filter((id) => id !== boxId) : [...prev, boxId]));
  }

  function returnWords(indices: number[]) {
    if (!verse || !indices.length) return;
    // A removal can renumber groups, so resolve each box against the updated links.
    let next = current;
    for (const box of boxes) {
      const remove = orderedAlignedTransIndices(box, verse.draft).filter(i => indices.includes(i));
      if (!remove.length) continue;
      const live = deriveAlignmentBoxes(verse.original, next, verse.draft)
        .find(b => b.targetTokenIndices[0] === box.targetTokenIndices[0]);
      if (live) next = removeSourcesFromBox(verse.original, verse.draft, next, live.id, remove);
    }
    if (next !== current) change(next);
  }

  function carried(index: number) {
    return selectedWords.includes(index) ? selectedWords : [index];
  }

  function join() {
    if (!verse || selectedBoxes.length < 2) return;
    change(mergeAlignmentBoxes(verse.original, verse.draft, current, selectedBoxes, selectedBoxes[0]!));
  }

  function separate() {
    if (!verse || selectedBoxes.length !== 1) return;
    const box = boxes.find((b) => b.id === selectedBoxes[0]);
    if (!box || box.groupIndex === null) return;
    change(splitAlignmentGroupPure(verse.original, verse.draft, current, box.groupIndex));
  }

  /** Take one word of the original out of the box it shares with others; asked from the word's sheet. */
  function separateWord(boxId: string, refIndex: number) {
    const box = boxes.find((b) => b.id === boxId);
    if (!verse || !box || box.groupIndex === null) return;
    change(detachTargetRefFromGroup(verse.original, verse.draft, current, box.groupIndex, refIndex));
    setSheet(null);
  }

  function emptyBoxes() {
    if (!verse) return;
    let next = current;
    for (const id of selectedBoxes) {
      const nowBoxes = deriveAlignmentBoxes(verse.original, next, verse.draft);
      const box = nowBoxes.find((b) => b.targetTokenIndices.join(",") === boxes.find((x) => x.id === id)?.targetTokenIndices.join(","));
      if (box) next = removeSourcesFromBox(verse.original, verse.draft, next, box.id, orderedAlignedTransIndices(box, verse.draft));
    }
    change(next);
  }

  function onDragStart(e: DragStartEvent) {
    const data = e.active.data.current as DragData | undefined;
    if (data?.type === "word") setDragging(data.indices.map(i => verse?.draft[i]?.surface).join(" "));
    if (data?.type === "chip") setDragging(carried(data.transIndex).map(i => verse?.draft[i]?.surface).join(" "));
  }

  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    if (!verse || !e.over) return;
    const from = e.active.data.current as DragData | undefined;
    const overId = String(e.over.id);
    const toBox = overId.startsWith("box-") ? overId.slice(4) : null;
    if (!from) return;
    if (from.type === "word" && toBox) {
      // A selected word carries the whole selection.
      const group = from.indices.length ? from.indices : [];
      put(toBox, group);
    } else if (from.type === "chip") {
      const indices = carried(from.transIndex);
      if (toBox && (toBox !== from.boxId || indices.length > 1)) put(toBox, indices);
      else if (overId === BANK_ID) returnWords(indices);
    }
  }

  /** Saves a verse. Returns its links as they were stored (what a reload will show), or `null` if it failed. */
  async function saveVerseOf(target: AlignmentVerse): Promise<AlignmentGroup[] | null> {
    if (!session || !data) return null;
    setSaving(true);
    setError("");
    try {
      const repo = { owner: data.draft.owner, repo: data.draft.repo, branch: data.draft.branch };
      const fix = !shared && fixShown(target) ? fixOf(target) : undefined;
      const editOwn = proposing?.editOwn && target.verse === baseVerse?.verse;
      if (!editOwn && shared && ctx && !decisions.some((d) => d.itemId === workId(data.chapter, target.verse) && d.reviewer.trim().toLowerCase() === me)) {
        // Saving here once makes the verse this person's aligning work, never one that came aligned (#268). Written
        // before the links: if it cannot be written, nothing is saved, so the verse never passes for an arrival.
        const work: ReviewDecision = {
          itemId: workId(data.chapter, target.verse),
          ref: { start: { chapter: data.chapter, verse: target.verse } },
          sessionId: String(ctx.issueNumber || ctx.taskId),
          stageId: "afinacion",
          status: "approved",
          reviewer: session.username,
          timestamp: new Date().toISOString(),
          textHash: alignmentFingerprint(target.draft, groups[target.verse] ?? []),
        };
        await appendMyDecision(session, repo, data.book, work);
        setDecisions((prev) => [...prev, work]);
      }
      // While the verse has a correction open, it is aligned over its text, and its links are kept with it.
      const stored = fix
        ? await saveCorrectionLinks({ session, target: repo, correction: fix, groups: groups[target.verse] ?? [], opened: opened[target.verse] })
        : (
            await saveVerseAlignment({
              session,
              target: repo,
              filepath: data.draft.filepath,
              book: data.book,
              chapter: data.chapter,
              verse: target.verse,
              groups: groups[target.verse] ?? [],
              source: data.source,
              opened: opened[target.verse],
              validateDraft: editOwn ? async text => {
                const hash = hashOf(target);
                if (currentVerseHash(text, data.book, data.chapter, target.verse, data.source) !== hash) {
                  staleDraft.current = true;
                  throw new Error(t("al.editMoved"));
                }
                // Another reviewer can answer while the author is editing. Check on every write attempt.
                const [files, fresh] = await Promise.all([
                  loadDecisionFiles(session, repo, data.book, { strict: true }),
                  loadProposalFiles(session, repo, data.book, { chapter: data.chapter, verse: target.verse }),
                ]).catch(() => { throw new Error(t("al.editCheckFailed")); });
                if (!canEditOwnAlignment(data.chapter, target.verse, hash, me, mergeDecisionFiles(files), fresh)) {
                  staleDraft.current = true;
                  throw new Error(t("al.editMoved"));
                }
              } : undefined,
            })
          ).stored;
      if (fix) setProposals((prev) => ({ ...prev, proposals: prev.proposals.map((p) => (p.id === fix.id ? { ...p, proposed: stored } : p)) }));
      setGroups((prev) => ({ ...prev, [target.verse]: stored }));
      draft.clearSaved(target.verse);
      setOpened((prev) => ({ ...prev, [target.verse]: linksFingerprint(stored) }));
      setDirty((prev) => ({ ...prev, [target.verse]: false }));
      announce(t("al.saved").replace("{ref}", `${data.book} ${data.chapter}:${spanLabel(target)}`));
      return stored;
    } catch (err) {
      // Somebody else aligned it meanwhile: nothing was written, and this person chooses what stays.
      if (err instanceof AlignmentClash) {
        const at = data.verses.findIndex((v) => v.verse === target.verse);
        if (at >= 0) setPosition(at);
        setClash({ verse: target.verse, theirs: err.theirs, who: err.who.toLowerCase() === me ? "" : err.who });
        return null;
      }
      setError(explainError(err));
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function saveVerse(): Promise<AlignmentGroup[] | null> {
    return verse ? saveVerseOf(verse) : null;
  }

  /** Change verse; what was edited in this one is saved first, so nothing is left only in memory. */
  async function goTo(index: number) {
    if (!data || index < 0 || index >= data.verses.length || index === position) return;
    if (proposing || objecting) {
      announce(t("al.finishFirst"));
      return;
    }
    if (mode === "alinear" && verse && dirty[verse.verse] && !(await saveVerseOf(verse))) return;
    setPosition(index);
  }

  /** The next verse (after this one, wrapping) that still needs this person's work. */
  function nextNeedingWork(): number {
    if (!data) return -1;
    const n = data.verses.length;
    for (let k = 1; k < n; k++) {
      const i = (position + k) % n;
      if (needsWork(data.verses[i]!)) return i;
    }
    return -1;
  }

  function moveOnAfterAction(kind: "aligned" | "answered") {
    // In a shared step the app does not jump by itself: the verse says what happened, and «Siguiente» asks for the
    // next one (Afinación decided the same; the jump left people not knowing whether it was saved).
    if (shared && verse) {
      setFinished({ verse: verse.verse, kind });
      return;
    }
    const next = nextNeedingWork();
    if (next >= 0) setPosition(next);
    else announce(mode === "alinear" ? t("al.allDone") : t("al.noneToAnswer"));
  }

  async function saveAndNext() {
    if (dirty[verse?.verse ?? -1] && !(await saveVerse())) return;
    if (data && position < data.verses.length - 1) setPosition((p) => p + 1);
  }

  /** «Quedarme con la de X»: the verse shows what is saved, and this person's work on it is set aside. */
  async function keepTheirs() {
    if (!clash || !session || !data) return;
    const { verse: at, theirs } = clash;
    setGroups((prev) => ({ ...prev, [at]: theirs }));
    setOpened((prev) => ({ ...prev, [at]: linksFingerprint(theirs) }));
    draft.clearSaved(at);
    setDirty((prev) => ({ ...prev, [at]: false }));
    setHistory((prev) => ({ ...prev, [at]: { past: [], future: [] } }));
    setClash(null);
    announce(n("al.clashKept", at));
    // Whoever aligned it may have marked it finished too.
    const files = await loadDecisionFiles(session, { owner: data.draft.owner, repo: data.draft.repo, branch: data.draft.branch }, data.book).catch(() => null);
    if (files) setDecisions(mergeDecisionFiles(files));
  }

  /**
   * «Proponer la mía»: the team decides between the two, in the decision every proposal opens (before = the saved
   * one, proposed = this person's). Nothing is written to the draft until the team agrees.
   */
  async function proposeMine() {
    if (!clash || !data || !session) return;
    const { verse: at, theirs } = clash;
    const base = data.verses.find((v) => v.verse === at);
    if (!base) return;
    setOpened((prev) => ({ ...prev, [at]: linksFingerprint(theirs) }));
    setProposing({ base: theirs, text: base.text, tokens: null, fromClash: true, clashWho: clash.who });
    setObjecting(false);
    setNote("");
    setSentIssue(null);
    setClash(null);
    // Whoever aligned it may have marked it finished: the decision names them as its aligners.
    const files = await loadDecisionFiles(session, { owner: data.draft.owner, repo: data.draft.repo, branch: data.draft.branch }, data.book).catch(() => null);
    if (files) setDecisions(mergeDecisionFiles(files));
  }

  async function leave() {
    if (mode === "alinear" && data) {
      for (const v of data.verses) {
        // A proposal being written is not saved over the draft on the way out: it is sent, or left.
        if (proposing && v.verse === verse?.verse) continue;
        if (dirty[v.verse] && !(await saveVerseOf(v))) return;
      }
    }
    onClose();
  }

  const repoOf = (d: AlineacionData) => ({ owner: d.draft.owner, repo: d.draft.repo, branch: d.draft.branch });

  /**
   * «El borrador tiene un error» (E2): the verse in its field, from the door, from «Ver o cambiar» and from «Lo
   * corregiría de otra manera». Links not saved yet are saved first: the sheet changes the text they are over.
   */
  function openFix() {
    beginFix(false);
  }

  function beginFix(quote: boolean) {
    if (!verse || saving || stepDone) return;
    void (async () => {
      if (!proposing && mode === "alinear" && dirty[verse.verse] && !(await saveVerseOf(verse))) return;
      clearSelection();
      setAllowQuote(quote);
      setFixError("");
      setFixing(true);
    })();
  }

  /** «Guardar la corrección»: one per verse, so a second one adjusts it. Nothing reaches the draft until it is accepted. */
  async function saveFix(text: string, reasons: CorrectionReason[], why: string) {
    if (!session || !data || !verse) return;
    const fix = fixOf(verse);
    setSaving(true);
    setFixError("");
    try {
      const saved = await saveVerseCorrection({
        session,
        target: repoOf(data),
        draftFilepath: data.draft.filepath,
        source: data.source,
        book: data.book,
        chapter: data.chapter,
        verse: verse.verse,
        resource: data.resource,
        newText: text,
        reasons,
        note: why,
        leads: data.patterns[verse.verse],
        ...(fix ? { adjusting: fix } : {}),
      });
      // An alternative is a private copy. Never save its groups as the current alignment.
      if (proposing) cancelProposal();
      if (objecting) cancelObjection();
      setFixing(false);
      setSeeingFix(false);
      setCompareOpen(false);
      setPairTab("draft");
      tellOthers({ type: "taller:talk", item: saved.id });
      announce(t("de.saved").replace("{ref}", verseTitle));
      await load();
    } catch (err) {
      setFixError(explainError(err));
    } finally {
      setSaving(false);
    }
  }

  /** «Retirar la corrección», by whoever made it: the draft stays as it was, and the links of the words that stay too. */
  async function withdrawFix() {
    if (!session || !data || !verse) return;
    const fix = fixOf(verse);
    if (!fix) return;
    setWithdrawAsk(false);
    setSaving(true);
    setFixError("");
    try {
      await withdrawVerseCorrection({ session, target: repoOf(data), draftFilepath: data.draft.filepath, source: data.source, correction: fix });
      setFixing(false);
      tellOthers({ type: "taller:talk", item: fix.id });
      announce(t("de.withdrawn"));
      await load();
    } catch (err) {
      setFixError(explainError(err));
    } finally {
      setSaving(false);
    }
  }

  /** The answer to the correction of the verse in view (E5): agreeing, or preferring the text as it was, with why. */
  async function answerFix(status: "approved" | "rejected" | "revise", why?: string) {
    if (!session || !data || !verse || !ctx) return false;
    const fix = fixOf(verse);
    if (!fix) return false;
    setSaving(true);
    setFixAnswerError("");
    try {
      const decision = await answerVerseCorrection({ session, target: repoOf(data), correction: fix, status, ...(why ? { note: why } : {}), sessionId: String(ctx.issueNumber || ctx.taskId) });
      setDecisions((prev) => [...prev, decision]);
      setSeeingFix(false);
      setPairTab("links");
      tellOthers({ type: "taller:answered", item: decision.itemId });
      announce(t(status === "approved" ? "de.agreed" : status === "revise" ? "de.doubted" : "de.preferred"));
      // Whoever wrote the wording is told what the team does not see the same way: they answer it by adjusting it.
      if (status !== "approved" && why) {
        const author = currentVersion(fix).by;
        void sayInStep(verse, t(status === "revise" ? "de.saidDoubt" : "de.saidPrefer").replace("{note}", why), [author]);
      }
      return true;
    } catch (err) {
      setFixAnswerError(explainError(err));
      return false;
    } finally {
      setSaving(false);
    }
  }

  /**
   * A verse whose text changed after it was aligned (a correction made from another tool, or by the team) is not
   * finished any more. The review said «cuando lo marque podrás responder» and stopped there: whoever had aligned
   * it had finished the step and was never told, so the review could not end. The reviewer tells them from here,
   * and the note of it is kept with the verse so the next reviewer does not tell them again.
   */
  async function tellAligner() {
    if (!session || !data || !verse || !ctx?.pmOrg || !ctx.issueNumber) return;
    const who = finishedBefore(verse);
    if (!who) return;
    setSaving(true);
    setError("");
    try {
      await commentOnIssue(session, ctx.pmOrg, ctx.issueNumber, refComment(data.book, `${data.chapter}:${verse.verse}`, `@${who} ${tNow("al.tellAlignerSaid")}`));
      const decision: ReviewDecision = {
        itemId: askId(data.chapter, verse.verse),
        ref: { start: { chapter: data.chapter, verse: verse.verse } },
        sessionId: String(ctx.issueNumber || ctx.taskId),
        stageId: "afinacion",
        status: "approved",
        reviewer: session.username,
        timestamp: new Date().toISOString(),
        textHash: hashOf(verse),
      };
      await appendMyDecision(session, { owner: data.draft.owner, repo: data.draft.repo, branch: data.draft.branch }, data.book, decision);
      setDecisions((prev) => [...prev, decision]);
      announce(t("al.toldAligner").replace("{who}", nameOf(who)));
    } catch (err) {
      setError(explainError(err));
    } finally {
      setSaving(false);
    }
  }

  /**
   * Away from the dealt path (a verse chosen from the list): «Alinear este versículo», or «Tomarlo yo» of a verse
   * somebody else has. The verse this person had reserved and not finished is given back: one at a time.
   */
  async function takeVerse() {
    if (!verse || (shared && fixShown(verse))) return;
    // Taking a verse while marked away is coming back: otherwise Taller would keep not dealing to them.
    if (awayOf(me) && !(await markAway(me, 0))) return;
    setSaving(true);
    setError("");
    try {
      const { got, owner } = await reserve(verse);
      if (got === "lost") {
        setError(t("al.takenFirst").replace("{who}", nameOf(owner ?? "")));
        return;
      }
      if (got === "ok") announce(n("al.taken", verse.verse));
    } finally {
      setSaving(false);
    }
  }

  async function markDone() {
    if (!session || !data || !verse || !ctx || (shared && fixShown(verse))) return;
    if (proposing?.editOwn && (!canEditMine || !complete || !dirty[verse.verse])) return;
    // The mark carries the hash of the verse as it is stored, not as it was in memory before saving.
    let stored = groups[verse.verse] ?? [];
    if (dirty[verse.verse]) {
      const saved = await saveVerse();
      if (!saved) return;
      stored = saved;
      if (proposing?.editOwn) setProposing(null);
    } else if (fixShown(verse)) {
      // Over an open correction the links live in the correction: somebody may have aligned it there meanwhile.
      const fix = fixOf(verse)!;
      const fresh = await loadProposalFiles(session, { owner: data.draft.owner, repo: data.draft.repo, branch: data.draft.branch }, data.book).catch(() => null);
      const now = fresh?.proposals.find((p) => p.id === fix.id);
      if (now && linksFingerprint(now.proposed ?? []) !== opened[verse.verse]) {
        if (fresh) setProposals(fresh);
        setGroups((prev) => ({ ...prev, [verse.verse]: now.proposed ?? [] }));
        setOpened((prev) => ({ ...prev, [verse.verse]: linksFingerprint(now.proposed ?? []) }));
        setError(t("al.changedBeforeAnon"));
        return;
      }
    } else {
      // Nothing to save here, but somebody may have aligned it since it was read: «Terminé» would mark a version
      // this person never saw, and the mark would quietly count for nothing.
      const now = await storedVerseLinks({ session, target: { owner: data.draft.owner, repo: data.draft.repo, branch: data.draft.branch }, filepath: data.draft.filepath, book: data.book, chapter: data.chapter, verse: verse.verse, source: data.source }).catch(() => null);
      if (now && linksFingerprint(now.groups) !== opened[verse.verse]) {
        const who = await lastAlignerOf(session, { owner: data.draft.owner, repo: data.draft.repo, branch: data.draft.branch }, now.key);
        setGroups((prev) => ({ ...prev, [verse.verse]: now.groups }));
        setOpened((prev) => ({ ...prev, [verse.verse]: linksFingerprint(now.groups) }));
        setError(t(who && who.toLowerCase() !== me ? "al.changedBefore" : "al.changedBeforeAnon").replace("{who}", nameOf(who)));
        // And whoever aligned it may have taken it: the verse shows whose it is now.
        const files = await loadDecisionFiles(session, { owner: data.draft.owner, repo: data.draft.repo, branch: data.draft.branch }, data.book).catch(() => null);
        if (files) setDecisions(mergeDecisionFiles(files));
        return;
      }
    }
    setSaving(true);
    setError("");
    try {
      const decision: ReviewDecision = {
        itemId: doneId(data.chapter, verse.verse),
        ref: { start: { chapter: data.chapter, verse: verse.verse } },
        sessionId: String(ctx.issueNumber || ctx.taskId),
        stageId: "afinacion",
        status: "approved",
        reviewer: session.username,
        timestamp: new Date().toISOString(),
        textHash: alignmentFingerprint(verse.draft, stored),
      };
      await appendMyDecision(session, { owner: data.draft.owner, repo: data.draft.repo, branch: data.draft.branch }, data.book, decision);
      setDecisions((prev) => [...prev, decision]);
      // Finished again after a change: those who had answered the verse, or asked for it, are waiting, and nothing
      // on their list says it is their turn again. A first «Terminé» tells nobody: its review has not begun.
      const again = decisions.some((d) => d.itemId === decision.itemId);
      const waiting = [...new Set(decisions.filter((d) => d.itemId === itemId(data.chapter, verse.verse) || d.itemId === askId(data.chapter, verse.verse)).map((d) => d.reviewer.trim()))].filter(
        (login) => login && login.toLowerCase() !== me,
      );
      if (again && waiting.length && ctx.pmOrg && ctx.issueNumber) {
        const said = `${waiting.map((login) => `@${login}`).join(" ")} ${tNow("al.doneAgainSaid")}`;
        await commentOnIssue(session, ctx.pmOrg, ctx.issueNumber, refComment(data.book, `${data.chapter}:${verse.verse}`, said)).catch(() => undefined);
      }
      tellOthers({ type: "taller:answered", item: itemId(data.chapter, verse.verse) });
      announce(n("al.verseDone", verse.verse));
      guideDid("al:verse-done");
      moveOnAfterAction("aligned");
    } catch (err) {
      setError(explainError(err));
    } finally {
      setSaving(false);
    }
  }

  async function answer(status: ReviewStance) {
    if (!session || !data || !verse || !ctx) return;
    // A change proposal or an objection is not an answer: it opens a decision for the team.
    if (status === "revise") return startProposal();
    if (status === "rejected") return startObjection();
    setSaving(true);
    setError("");
    try {
      const decision: ReviewDecision = {
        itemId: itemId(data.chapter, verse.verse),
        ref: { start: { chapter: data.chapter, verse: verse.verse } },
        sessionId: String(ctx.issueNumber || ctx.taskId),
        stageId: "afinacion",
        status,
        reviewer: session.username,
        timestamp: new Date().toISOString(),
        textHash: hashOf(verse),
      };
      await appendMyDecision(session, { owner: data.draft.owner, repo: data.draft.repo, branch: data.draft.branch }, data.book, decision);
      setDecisions((prev) => [...prev, decision]);
      tellOthers({ type: "taller:answered", item: itemId(data.chapter, verse.verse) });
      announce(t("af.savedAnswer").replace("{stance}", stanceLabel(status)));
      guideDid("al:answered");
      setChanging(false);
      moveOnAfterAction("answered");
    } catch (err) {
      setError(explainError(err));
    } finally {
      setSaving(false);
    }
  }

  /** `whyOptional`: «Creo que va de otra manera» over a verse that came aligned; the words first, why only if wanted. */
  function startProposal(whyOptional = false, alternativeFor?: string, editOwn = false) {
    if (!verse || !baseVerse) return;
    setReadingMode(false);
    setFinished(null);
    requestAnimationFrame(() => {
      if (editOwn) document.querySelector(".af.al")?.scrollTo(0, 0);
      else document.querySelector(".af.al .al-viewbar")?.scrollIntoView({block:"start"});
    });
    setProposing({ base: current, text: baseVerse.text, tokens: null, inReview: true, alternativeFor, editOwn, ...(whyOptional ? { whyOptional } : {}) });
    setObjecting(false);
    setNote("");
    setSentIssue(null);
  }

  function editProposal(choice: string) {
    const option = visibleOptions.find(o => o.choice === choice);
    if (!verse || !talkHere || !option || choice === "current" || !sameLogin(option.by) || !canDiscuss || talkTally?.decided) return;
    startProposal(true, talkHere.id);
    setProposing(prev => prev && {...prev, replaces: choice});
    setNote(proposalMessage(choice).note);
    setGroups(prev => ({...prev, [verse.verse]: option.groups}));
    setHistory(prev => ({...prev, [verse.verse]: {past: [], future: []}}));
    setError("");
  }

  function cancelProposal() {
    if (!verse || !proposing) return;
    if (proposing.editOwn || proposing.replaces) setError("");
    setGroups((prev) => ({ ...prev, [verse.verse]: proposing.base }));
    setDirty((prev) => ({ ...prev, [verse.verse]: false }));
    setHistory((prev) => ({ ...prev, [verse.verse]: { past: [], future: [] } }));
    setProposing(null);
    setNote("");
    clearSelection();
  }

  function originalKey(v: AlignmentVerse, index: number) {
    const token = v.original[index]!;
    return token.surface + "#" + token.occurrence;
  }

  function startObjection() {
    setFinished(null);
    setObjecting(true);
    setProposing(null);
    setObjectWords([]);
    setNote("");
    setSentIssue(null);
  }

  function cancelObjection() {
    setObjecting(false);
    setObjectWords([]);
    setNote("");
  }

  /** Sends the proposal or the objection: it becomes a decision of the team in its own subtarea. */
  async function sendDecision(kind: "proposal" | "objection", draftQuote?: string) {
    if (!session || !data || !verse || !ctx) return;
    const base = kind === "proposal" && proposing ? proposing.base : current;
    // What the verse was when the proposal was made: the hash, the card and "who aligned it" use this version.
    const was = baseVerse ?? verse;
    const textChanged = kind === "proposal" && Boolean(proposing) && !sameText(proposing!.text, was.text);
    if (shared && proposing?.alternativeFor) {
      const talk = talkOf(was);
      if (kind !== "proposal" || talk?.id !== proposing.alternativeFor || talkStale(talk, was) || talkTallyOf(talk).decided) {
        setError(t("al.talkAlready"));
        return;
      }
      if (!verseComplete(was, current) || textChanged) {
        setError(t("al.finishLinks"));
        return;
      }
      if (visibleOptions.some(option => alignmentFingerprint(was.draft, option.groups) === alignmentFingerprint(was.draft, current))) {
        setError(t("al.sameOption"));
        return;
      }
      const choice = crypto.randomUUID();
      const replaces = proposing.replaces;
      if (await answerTalk("revise", note, { choice, groups: current, ...(replaces ? {replaces} : {}) })) {
        if (replaces) {
          const other = compared?.find(id => id !== replaces && visibleOptions.some(o => o.choice === id));
          setCompared([choice, other ?? "current"]);
        }
        cancelProposal();
      }
      return;
    }
    if (shared) return sendTalk(kind, base, was, draftQuote);
    setSaving(true);
    setError("");
    try {
      const target = { owner: data.draft.owner, repo: data.draft.repo, branch: data.draft.branch };
      const opened = await openAlignmentDecision({
        session,
        pmOrg: ctx.pmOrg,
        task: { projectId: ctx.projectId, taskId: ctx.taskId, taskName: ctx.taskName || ctx.taskId, resource: data.resource, parentIssue: ctx.issueNumber },
        target,
        draftFilepath: data.draft.filepath,
        source: data.source,
        book: data.book,
        chapter: data.chapter,
        verse: verse.verse,
        kind,
        note: draftQuote ?? note,
        baseHash: alignmentFingerprint(was.draft, base),
        before: base,
        ...(kind === "proposal" ? { proposed: current } : { words: objectWords }),
        view: viewFromTokens({ rtl: data.originalRtl, original: was.original, gloss: was.gloss, draftBefore: was.draft, draftAfter: textChanged ? verse.draft : was.draft }),
        oldText: was.text,
        ...(textChanged ? { newText: proposing!.text } : {}),
        aligners: authorsAt(was, alignmentFingerprint(was.draft, base)),
        thresholds,
      });
      if (kind === "proposal") cancelProposal();
      else cancelObjection();
      if (draftQuote) setFixing(false);
      const [files, loadedProposals] = await Promise.all([loadDecisionFiles(session, target, data.book), loadProposalFiles(session, target, data.book)]);
      setDecisions(mergeDecisionFiles(files));
      setProposals(loadedProposals);
      setSentIssue(opened.issue.number);
      if (shared) setFinished({ verse: verse.verse, kind: "sent" });
      announce(n("al.decisionOpened", opened.issue.number));
      guideDid("al:answered");
    } catch (err) {
      (draftQuote ? setFixError : setError)(explainError(err));
    } finally {
      setSaving(false);
    }
  }

  /**
   * The shared step: «No del todo…» (and «Proponer la mía») opens a conversation in the verse, with no subtarea
   * (entrega 4). Whoever aligned the verse is told, and decides first.
   */
  async function sendTalk(kind: "proposal" | "objection", base: AlignmentGroup[], was: AlignmentVerse, draftQuote?: string) {
    if (!session || !data || !verse || !ctx) return;
    setSaving(true);
    setError("");
    try {
      const baseHash = alignmentFingerprint(was.draft, base);
      // Whoever saved the links this one clashed with decides first, when nobody marked them finished.
      const aligners = authorsAt(was, baseHash);
      const first = aligners.length ? aligners : proposing?.clashWho ? [proposing.clashWho] : [];
      // Never two conversations on one verse: one of this person's own, cut off before its answer, is used again.
      const open = talkOf(verse);
      const already = open && !talkStale(open, verse) ? open : undefined;
      const same = (p: ProposalFile) => p.by.trim().toLowerCase() === me && p.kind === kind && p.baseHash === baseHash && (kind !== "proposal" || JSON.stringify(p.proposed ?? []) === JSON.stringify(current));
      if (already && !same(already)) {
        (draftQuote ? setFixError : setError)(t("al.talkAlready"));
        return;
      }
      const { talk, answer: mineNow } = await openVerseTalk({
        ...(already ? { reuse: already } : {}),
        session,
        target: repoOf(data),
        book: data.book,
        chapter: data.chapter,
        verse: verse.verse,
        kind,
        note: draftQuote ?? note,
        baseHash,
        ...(kind === "proposal" ? { proposed: current, baseGroups: base } : {}),
        aligners: first,
        sessionId: String(ctx.issueNumber || ctx.taskId),
      });
      if (kind === "proposal") cancelProposal();
      else cancelObjection();
      if (draftQuote) setFixing(false);
      setDecisions((prev) => [...prev, mineNow]);
      setProposals((prev) => ({ ...prev, proposals: [...prev.proposals.filter((x) => x.id !== talk.id), talk] }));
      setFinished({ verse: verse.verse, kind: "sent", talk: talk.id });
      tellOthers({ type: "taller:talk", item: talkAnswerId(talk) });
      // Said where Door43 tells them: whoever decides first, or, with nobody, the others seated in the step.
      const told = talk.aligners?.length ? talk.aligners : (seated ?? []).filter((login) => login !== me);
      void sayInStep(verse, t(kind === "proposal" ? "al.talkSaidOpen" : "al.talkSaidDoubt"), told);
      announce(t("al.talkSent"));
      guideDid("al:answered");
    } catch (err) {
      (draftQuote ? setFixError : setError)(explainError(err));
    } finally {
      setSaving(false);
    }
  }

  /** A notice in the subtarea of the step, naming who it tells: Door43 tells them wherever they are. */
  /** `false` only when the comment did not go: with no subtarea or nobody to tell, there is nothing to say. */
  async function sayInStep(v: AlignmentVerse, said: string, logins: string[]): Promise<boolean> {
    if (!session || !data || !ctx?.pmOrg || !ctx.issueNumber) return true;
    const who = logins.filter((login) => login && login.trim().toLowerCase() !== me);
    if (!who.length) return true;
    return commentOnIssue(session, ctx.pmOrg, ctx.issueNumber, namedLast(refComment(data.book, `${data.chapter}:${spanLabel(v)}`, said), who))
      .then(() => true)
      .catch(() => false);
  }

  /** An answer in the conversation of the verse: a side, or only words. Closing it, when settled, is done below. */
  async function answerTalk(status: "approved" | "rejected" | "revise", text?: string, alignmentVote?: ReviewDecision["alignmentVote"], alignmentCommentOn?: string): Promise<boolean> {
    if (!session || !data || !verse || !ctx) return false;
    const p = talkOf(verse);
    if (!p) return false;
    const related = pendingPair(p,verse);
    if (related && !alignmentVote?.hold && (alignmentVote?.groups ? related.conflicts(alignmentVote.groups)
      : related.affected.has(alignmentVote?.choice ?? (status === "approved" ? "theirs" : "")))) {
      if (alignmentVote?.groups) setError(t("av.sharedWords"));
      return false;
    }
    if (projected && alignmentVote) {
      if (alignmentVote.groups) {
        const original = projected.originalGroups(alignmentVote.groups);
        if (!original) {
          setError(t("alignCompare.newBase"));
          return false;
        }
        alignmentVote = {...alignmentVote, groups:original};
      } else if (!projected.active.has(alignmentVote.choice)) return false;
    }
    setSaving(true);
    setTalkError("");
    try {
      const before = talkTallyOf(p);
      const replaces = alignmentVote?.replaces;
      let known = decisions;
      if (replaces) {
        const [files, fresh] = await Promise.all([
          loadDecisionFiles(session, repoOf(data), data.book, {strict: true}),
          loadProposalFiles(session, repoOf(data), data.book, {chapter: data.chapter, verse: verse.verse}),
        ]);
        known = mergeDecisionFiles(files);
        const live = tallyTalk({talk:p, decisions:known, levels:teamLevels, now:new Date()});
        if (!canDiscuss || live.decided || !live.options?.some(o => o.choice === replaces && sameLogin(o.by)) ||
            !openTalks(fresh.proposals, fresh.results).some(o => o.id === p.id)) {
          setError(t("al.revisionStale"));
          return false;
        }
      }
      const decision = await answerVerseTalk({ session, target: repoOf(data), talk: p, status, alignmentVote, alignmentCommentOn, note: text, sessionId: String(ctx.issueNumber || ctx.taskId) });
      const after = tallyTalk({ talk: p, decisions: [...known, decision], levels: teamLevels, now: new Date(Date.now() + clockAheadMs) });
      setDecisions((prev) => [...prev, decision]);
      setNow(Date.now());
      tellOthers({ type: "taller:talk", item: talkAnswerId(p) });
      const proposer = p.by;
      if (alignmentVote) {
        announce(t(replaces ? "al.revisionSaved" : "al.voteSaved"));
        if (!after.decided) {
          const next = waitingOf(after, p, seated ?? [], { coordinates });
          if (replaces) {
            const recipients = new Set([...next, ...reactedTo(p, known, replaces)]);
            void sayInStep(verse, t("al.revisionNotice"), [...recipients]).then(sent => {
              if (!sent) setTalkError(t("al.revisionNotSent"));
            });
          } else void sayInStep(verse, t("al.talkSaidNext"), next);
        }
        return true;
      }
      if (status === "revise") {
        const author = before.options?.find(o => o.choice === alignmentCommentOn)?.by || proposer;
        // Words only, to whom they were written («Escribirle a …»): whoever suggested it, or, for them, whoever
        // aligned it (with nobody, those who already spoke).
        const to =
          author.trim().toLowerCase() !== me
            ? [author]
            : p.aligners?.length
              ? p.aligners
              : [...before.withTheirs, ...before.withCurrent, ...talkMessages(p, decisions).map((m) => m.by)].filter((login) => login.trim().toLowerCase() !== me).length
                ? [...before.withTheirs, ...before.withCurrent, ...talkMessages(p, decisions).map((m) => m.by)]
                : (seated ?? []);
        void sayInStep(verse, t("al.talkSaidReply").replace("{note}", text ?? ""), to);
        announce(t("al.talkWritten"));
        return true;
      }
      setFinished({ verse: verse.verse, kind: "talked", talk: p.id });
      // Not settled yet: whoever it waits on now is told (the next person of the team, or whoever coordinates).
      if (!after.decided) {
        const next = waitingOf(after, p, [...(seated ?? []), ...coordinators], { coordinates });
        void sayInStep(verse, t("al.talkSaidNext"), next);
      }
      announce(t("af.savedAnswer").replace("{stance}", status === "approved" ? t("al.talkSideTheirs") : t("al.talkSideCurrent")));
      guideDid("al:answered");
      return true;
    } catch (err) {
      if (proposing?.alternativeFor) setError(explainError(err));
      else setTalkError(explainError(err));
      return false;
    } finally {
      setSaving(false);
    }
  }

  const doneCount = data ? data.verses.filter((v) => ready(v)).length : 0;
  // By the step the tool was opened for, not by the view in hand: aligning counts verses done; its review, verses agreed.
  const toAnswer = data ? data.verses.filter((v) => pendingForMe(v)).length : 0;
  useStepWork(session, ctx, initialMode === "alinear" ? doneCount : summary?.agreed ?? 0, data?.verses.length ?? 0, {
    stepId: taskStep?.id,
    on: !stepDone && !closingRound,
    // A review is answered by everybody: whoever has answered every verse waits for the others, and their card
    // says so. It went on offering «Revisar», with nothing inside to answer. A verse still to be finished is not
    // answered yet, so the card of its review stays one to open.
    mine: initialMode === "alinear" || !data?.verses.length ? undefined : doneCount === data.verses.length && toAnswer === 0,
    // Of its review, the verses still without agreement, which the card names once everybody has answered.
    open: initialMode === "alinear" || !summary || !data ? undefined : Math.max(0, data.verses.length - summary.agreed),
    // What each person seated has, for their card to say what is theirs; counted here, where all of it changes.
    turns: shared && data && seated && !busy ? turnsOf(data.verses.map(dealOf), seated, coordinators) : undefined,
  });
  const allAligned = Boolean(data?.verses.length) && doneCount === data!.verses.length && mode === "alinear";
  const readyToReview = verse ? ready(verse) : false;
  const complete = verse ? verseComplete(verse, current) : false;
  const pendingWords = aligned.filter((a) => !a).length;
  const oneBox = selectedBoxes.length === 1 ? boxes.find((b) => b.id === selectedBoxes[0]) : undefined;
  /**
   * The word the guide asks to place first: a name if the verse has one still to place (its box is the easiest to
   * find), else the first word left.
   */
  const firstFree = useMemo(() => {
    if (!verse) return -1;
    const name = verse.draft.findIndex((token, i) => i > 0 && !aligned[i] && /^\p{Lu}/u.test(token.surface));
    return name >= 0 ? name : verse.draft.findIndex((_, i) => !aligned[i]);
  }, [verse, aligned]);
  /**
   * The boxes the lexicon points to for the word of the draft in hand: those whose word of the original has it,
   * or a form of it, among its glosses. A hint for where to look, said as such; the person decides.
   */
  const hinted = useMemo(() => {
    const out = new Set<string>();
    if (!verse || selectedWords.length !== 1) return out;
    const word = verse.draft[selectedWords[0]!]?.surface ?? "";
    for (const box of boxes) if (box.targetTokenIndices.some((i) => verseLex[i] && glossesInclude(verseLex[i]!, word))) out.add(box.id);
    return out;
  }, [boxes, selectedWords, verse, verseLex]);
  const hintedWords = boxes.filter((box) => hinted.has(box.id)).map((box) => box.targetTokens.map((token) => token.surface).join(" "));
  const canEmpty = boxes.some(box => selectedBoxes.includes(box.id) && box.alignedSourceWords.length > 0);
  const canSeparate = Boolean(oneBox && oneBox.groupIndex !== null && (oneBox.targetTokens.length > 1 || oneBox.alignedSourceWords.length > 1));
  const title = mode === "alinear" ? t("al.titleAlign") : t("al.titleReview");
  // Decisions of a subtarea (opened before this delivery) are still said here, with the way to them.
  const openHere = verse ? openFor(verse).filter((p) => !isTalk(p)) : [];
  const talkHere = verse ? talkOf(verse) : undefined;
  const talkTally = talkHere && verse ? tallyTalk({ talk: talkHere, currentGroups: linksOf(verse), decisions, levels: teamLevels, now: new Date(now + clockAheadMs) }) : null;
  const projected = talkHere && verse && talkHere.baseHash !== hashOf(verse) ? projection(talkHere, verse) : null;
  const visibleOptions = (talkTally?.options ?? []).flatMap(o => {
    if (!projected) return [o];
    const projectedGroups = projected.active.get(o.choice);
    return projectedGroups ? [{...o,groups:projectedGroups}] : [];
  });
  const retired = talkTally?.options?.filter(o=>projected?.outdated.has(o.choice)) ?? [];
  const expired = !talkHere && verse && data && shared && !proposing && !objecting && !fixOf(verse)
    ? proposals.proposals.filter(p => isTalk(p) && p.kind === "proposal" && p.chapter === data.chapter && p.verse === verse.verse)
      .sort((a,b) => b.createdAt.localeCompare(a.createdAt))[0] : undefined;
  const archive = expired && proposals.results.some(r => r.id === expired.id && r.outcome === "caducada") ? expired : null;
  const discussionMessages = talkHere ? talkMessages(talkHere, decisions) : [];
  function proposalMessage(choice: string) {
    const row = discussionMessages.find(m => m.alignmentVote?.groups && m.alignmentVote.choice === choice);
    return choice === "theirs" ? {note:talkHere?.note ?? "", at:talkHere?.createdAt} : {note:row?.note ?? "", at:row?.at};
  }
  const superseded = new Set(visibleOptions.flatMap(o => o.history?.map(v => v.choice) ?? []));
  const comparing = talkHere?.kind === "proposal" && !!talkTally?.options?.length;
  // Previous rounds still use the two original answers, even in the new comparison view.
  const classicPair = !comparing && talkHere?.via === "talk" && talkHere.kind === "proposal" && talkHere.proposed?.length && talkTally && verse && !talkStale(talkHere, verse)
    ? [{ choice: "current", by: "", groups: current, supporters: [], holds: [] },
       { choice: "theirs", by: talkHere.by, groups: projected?.active.get("theirs") ?? talkHere.proposed, note:talkHere.note, at:talkHere.createdAt, supporters: [], holds: [] }]
    : undefined;
  const reopened = talkHere?.kind === "objection" && !!talkTally && !proposing && !objecting;
  const showingComparison = (comparing || !!classicPair || reopened) && !proposing;
  const canDiscuss = shared && !stepDone && !closingRound && (!seated || seated.includes(me) || coordinates(me));
  const sameLogin = (a: string) => a.trim().toLowerCase() === me;
  const talkRole = talkHere ? (sameLogin(talkHere.by) ? "proposer" : (talkHere.aligners ?? []).some(sameLogin) ? "aligner" : "other") : "other";
  const talkMine = talkTally ? (talkTally.withTheirs.some(sameLogin) ? "theirs" : talkTally.withCurrent.some(sameLogin) ? "current" : undefined) : undefined;
  /** What was said after an answer in a conversation, or after opening one. */
  const talkDoneSaid = (f: { verse: number; kind: string; talk?: string }): string => {
    const at = data?.verses.find((v) => v.verse === f.verse);
    const ref = data && at ? `${data.book} ${data.chapter}:${spanLabel(at)}` : "";
    const p = proposals.proposals.find((x) => x.id === f.talk);
    const r = proposals.results.find((x) => x.id === f.talk);
    if (!p) return t("al.doneSent");
    if (r) {
      if (r.outcome === "aceptada") {
        const left = at ? leftToAgree(at) : 0;
        return (left === 0 ? t("al.talkAppliedReady") : t(left === 1 ? "al.talkAppliedOne" : "al.talkApplied")).replace("{who}", nameOf(p.by)).replace("{ref}", ref).replace("{n}", String(left));
      }
      if (r.outcome === "realinear") return t("al.talkRealign").replace("{ref}", ref);
      if (r.outcome === "caducada") return t("al.talkExpired");
      return t("al.talkKept").replace("{ref}", ref);
    }
    if (f.kind === "sent") return (p.aligners?.length ? t(p.kind === "proposal" ? "al.talkSentDone" : "al.talkSentDoubt") : t(p.kind === "proposal" ? "al.talkSentDoneAnon" : "al.talkSentDoubtAnon")).replace("{ref}", ref).replace("{who}", (p.aligners ?? []).map(nameOf).join(", "));
    return t("al.talkAnswered");
  };
  const realignHere = verse ? realignFor(verse) : [];
  /** The tools card has something to show: a proposal being written, or notes of decisions taken. */
  const hasTools = Boolean(sentIssue) || (mode === "alinear" && realignHere.length > 0);
  const decisionNotes = (
    <>
      {sentIssue ? (
        <p className="af-hint" role="status">
          {t("al.decisionOpenedNote")}<a href={`#/mis-tareas/${sentIssue}`}>{n("al.openIt", sentIssue)}</a>
        </p>
      ) : null}
      {mode === "alinear" && realignHere.length ? (
        <div className="af-stale" role="status">
          {t("al.teamAsked")}
          <ul className="al-decisions">
            {realignHere.map((r) => (
              <li key={r.id}>
                {proposals.proposals.find((p) => p.id === r.id)?.note || t("al.objectionHeld")}
                {r.issue ? <> · <a href={`#/mis-tareas/${r.issue}`}>{t("al.seeDecision")}</a></> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );

  const fixHere = verse ? fixOf(verse) : undefined;
  const fixVersion = fixHere ? currentVersion(fixHere) : undefined;
  /** This person wrote the wording in view. */
  const mineFix = Boolean(fixVersion && fixVersion.by.trim().toLowerCase() === me);
  const fixLive = Boolean(verse && fixShown(verse));
  const fixTally =
    fixHere && verse && fixLive ? tallyVerseCorrection({ correction: fixHere, decisions, aligners: authorsAt(verse, hashOf(verse)), levels: teamLevels, thresholds, now: new Date() }) : null;
  /**
   * Reviewing this verse: the step of one reviewer, or, in the shared step (where everybody enters to align), a verse
   * finished by somebody else that is not settled yet. Its correction is asked first (E5), then its alignment (E6).
   */
  const reviewingHere = Boolean(
    // In the shared step the mode is «revisar» for every finished verse, the person's own too: who reviews is said here.
    verse && ((mode === "revisar" && !shared) || (shared && readyToReview && !stepDone && !authoredByMe(verse) && !(data && agreedIds.has(itemId(data.chapter, verse.verse))))),
  );
  /** Past its time without enough agreeing, it waits on whoever coordinates too: they count as one more (decision 2). */
  const fixLateForMe = Boolean(fixTally?.state === "plazo" && coordinates(me));
  /**
   * E5: asked of whoever has not answered this wording and reviews the verse, or, in the shared step, came to it and
   * is not aligning it (Taller gives the verse to whoever its correction asks, ready or not), or coordinates it past
   * its time; and of anybody who opens it with «Verla».
   */
  const pair = verse ? pendingPair(talkHere, verse) : null;
  // Keep independent alignment alternatives available. Without a parallel decision,
  // the proposer and people who already answered also see why work is paused.
  const pausedForDraft = shared && fixLive && !pair && !proposing && !objecting && !clash;
  const askingFix = pair ? !proposing && !fixing && (pairTab ? pairTab === "draft" : !mineFix && !!fixHere && asksMe(fixHere, decisions, me)) : pausedForDraft || Boolean(
    fixHere &&
      fixLive &&
      !mineFix &&
      (seeingFix ||
        (asksMe(fixHere, decisions, me) && (reviewingHere || (shared && verse && ownerOf(verse).trim().toLowerCase() !== me) || fixLateForMe))),
  );
  /**
   * Shared step: the question is the title of a verse to review or check that is not this person's and not settled
   * yet. Settled, or theirs, there is nothing to ask.
   */
  const asking = Boolean(
    shared &&
      verse &&
      data &&
      readyToReview &&
      !stepDone &&
      !authoredByMe(verse) &&
      !agreedIds.has(itemId(data.chapter, verse.verse)) &&
      !askingFix &&
      // Talked over in the verse: the conversation asks, not the question.
      !talkOf(verse) &&
      // Just answered or sent: the bar says what happened and «Siguiente».
      finished?.verse !== verse.verse &&
      // Answered, it is asked no more (the bar says «Siguiente»), unless they are changing the answer or saying more.
      (!mine || tally?.stale.some((a) => a.reviewer.trim().toLowerCase() === me) || changing || Boolean(proposing) || objecting),
  );
  // The original by its name in the language of the screen (#253): the sources package names it in Spanish.
  const origName = t(data?.originalRtl ? "alg.origHbo" : "alg.origGrc");
  const origLabel = data ? `${origName.charAt(0).toLocaleUpperCase(language)}${origName.slice(1)}${/\(.*\)\s*$/.exec(data.originalLabel)?.[0] ? ` ${/\(.*\)\s*$/.exec(data.originalLabel)![0].trim()}` : ""}` : "";
  const chapterTitle = data ? bookLabel(data.book, language) + " " + data.chapter : "";
  const verseTitle = verse ? chapterTitle + ":" + spanLabel(verse) : "";
  const question = verse && data ? t("al.questionArrived").replace("{ref}", verseTitle).replace("{orig}", origName) : "";
  const myFixAnswer = fixHere && fixVersion ? correctionAnswers(decisions, fixHere).find((d) => d.reviewer.trim().toLowerCase() === me) : undefined;
  const myFixStance =
    myFixAnswer && fixVersion && (myFixAnswer.status === "rejected" || myFixAnswer.textHash === correctionVersionHash(fixVersion.newText)) ? (myFixAnswer.status as "approved" | "rejected" | "revise") : undefined;
  const feedback = askingFix && fixHere && fixTally && (mineFix || myFixStance) ? [
    ...fixTally.against.map(a => ({ ...a, stance: t("de.prefer") })),
    ...fixTally.doubts.map(a => ({ ...a, stance: t("de.doubt") })),
  ].map(a => ({
    key: a.by, who: nameOf(a.by), stance: a.stance, note: a.note,
    at: correctionAnswers(decisions, fixHere).find(d => d.reviewer.trim().toLowerCase() === a.by.trim().toLowerCase())?.timestamp ?? "",
  })) : [];
  /** The words the correction added, which the bank marks as new. */
  const freshWords = !shared && !pair && fixLive && fixVersion ? newWordIndices(fixVersion.oldText, fixVersion.newText) : null;
  /** E1: every word of the draft is placed and a box of the original is still empty; something may be missing. */
  const emptyBox = boxes.find((box) => box.alignedSourceWords.length === 0);
  const missingSignal = mode === "alinear" && editable && !proposing && Boolean(verse?.draft.length) && pendingWords === 0 && emptyBox ? t("de.signal").replace("{word}", emptyBox.targetTokens.map((token) => token.surface).join(" ")) : "";
  const hintsFor = useItemHints(session, ctx);
  /**
   * E9: a correction this person made that the team accepted, not seen yet on this device. One at a time, the first
   * accepted first, and never over a sheet already open.
   */
  const closedSeenKey = session ? `taller-fix-closed-seen:${session.host}:${me}` : "";
  const closedSeen = (() => {
    void closedSeenTick;
    try {
      return closedSeenKey ? (JSON.parse(localStorage.getItem(closedSeenKey) ?? "[]") as string[]) : [];
    } catch {
      return [];
    }
  })();
  function markClosedSeen(id: string) {
    if (!closedSeenKey) return;
    try {
      localStorage.setItem(closedSeenKey, JSON.stringify([...closedSeen, id].slice(-200)));
    } catch {
      // Without storage it shows again next time: nothing is lost.
    }
  }
  // Only what closed lately: a correction accepted long ago, or seen on another device, is not news any more.
  const closedSince = now - CLOSED_NEWS_DAYS * 86_400_000;
  const closedShown =
    data && !fixing && !noSheet && !proposing && !objecting && !seeingFix && !withdrawAsk && !hereOpen
      ? proposals.results
          .filter((r) => r.outcome === "aceptada" && r.chapter === data.chapter && !closedSeen.includes(r.id) && Date.parse(r.at) >= closedSince)
          .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
          .flatMap((r) => {
            const p = proposals.proposals.find((x) => x.id === r.id);
            return p && isVerseCorrection(p) && p.by.trim().toLowerCase() === me ? [{ r, p }] : [];
          })[0]
      : undefined;
  const seeFixIn = (v: AlignmentVerse) => {
    if (!data) return;
    seeFixOn.current = v.verse;
    void goTo(data.verses.indexOf(v));
  };
  const summaryOf = (p: ProposalFile) => {
    const version = currentVersion(p);
    const said = correctionSummary(version.oldText, version.newText);
    return t(`de.${said.kind}` as MessageKey).replace("{from}", said.from ?? "").replace("{to}", said.to ?? "");
  };
  const draftChange = fixVersion && correctionSummary(fixVersion.oldText,fixVersion.newText);
  const pendingWording = draftChange && fixVersion && t(`alignCompare.${draftChange.kind}`)
    .replace("{who}",nameOf(fixVersion.by)).replace("{from}",draftChange.from ?? "").replace("{to}",draftChange.to ?? "");
  const fixLine = fixHere ? summaryOf(fixHere) : "";

  /**
   * A correction accepted here changed the text of a verse: whoever aligned it before is told, in the subtarea where
   * they did while it is open, as a correction made in the tuning tools tells them (#237, #241). Never whoever made
   * the correction, nor whoever gave «Terminé» over the corrected text (carried to the version written).
   */
  async function tellAlignerTextChanged(v: AlignmentVerse, p: ProposalFile, usfm: string) {
    if (!session || !data || !ctx?.pmOrg) return;
    const newHash = currentVerseHash(usfm, data.book, data.chapter, v.verse, data.source);
    const accepted = { id: p.id, outcome: "aceptada", newHash } as ResultFile;
    const carried = carriedOver(decisions, { proposals: [p], results: [accepted] });
    const who = alignerToTell({ decisions: carried, chapter: data.chapter, verse: v.verse, except: [session.username, currentVersion(p).by], newHash });
    if (!who) return;
    // Here it is open; anywhere else, only while that subtarea still is.
    if (who.issue !== ctx.issueNumber) {
      const open = ctx.projectId ? await listProjectOpenIssues(session, ctx.pmOrg, ctx.projectId).catch(() => []) : [];
      if (!open.some((issue) => issue.number === who.issue)) return;
    }
    const ref = `${data.chapter}:${spanLabel(v)}`;
    await commentOnIssue(session, ctx.pmOrg, who.issue, refComment(data.book, ref, namedLast(t("al.textChangedNotice").replace("{ref}", ref), [who.login]))).catch(() => undefined);
  }

  // A correction the rule accepts is applied by the first one here after: the text goes into the draft, with the links
  // of its verse, and what depended on the text is asked again. Each correction is tried once on this screen.
  const tried = useRef(new Set<string>());
  // Per wording: a close refused because it was adjusted meanwhile is tried again once the adjustment is agreed to.
  const triedKey = (p: ProposalFile) => `${p.id}:${correctionVersionHash(currentVersion(p).newText)}`;
  useEffect(() => {
    // A reload would drop links not saved yet: it waits until they are.
    if (!session || !data || !ctx || busy || !handsFree) return;
    const now = new Date();
    const ready = data.verses.flatMap((v) => {
      const standing = fixStanding(v);
      const p = standing === "vigente" || standing === "aplicada" ? fixOf(v) : undefined;
      if (!p || tried.current.has(triedKey(p))) return [];
      const tally = tallyVerseCorrection({ correction: p, decisions, aligners: authorsAt(v, hashOf(v)), levels: teamLevels, thresholds, now });
      return tally.state === "aceptada" && tally.how ? [{ v, p, how: tally.how, agreed: tally.agree, version: correctionVersionHash(currentVersion(p).newText) as string | undefined }] : [];
    });
    // A close cut off after its result was written (the device dropped) is finished here: its text, its links and
    // what depended on it (#261). The result says how it was decided; what was accepted is the correction as saved.
    for (const r of proposals.results) {
      if (r.chapter !== data.chapter || !closeCutOff(r, now)) continue;
      const p = proposals.proposals.find((x) => x.id === r.id);
      const v = data.verses.find((x) => x.verse === r.verse);
      if (!p || !v || tried.current.has(triedKey(p))) continue;
      ready.push({ v, p, how: r.how === "plazo" ? "plazo" : "consenso", agreed: r.agreed ?? [], version: undefined });
    }
    if (!ready.length) return;
    for (const each of ready) tried.current.add(triedKey(each.p));
    void (async () => {
      let changed = false;
      for (const { v, p, how, agreed, version } of ready) {
        const ref = `${data.book} ${data.chapter}:${spanLabel(v)}`;
        try {
          const out = await closeVerseCorrection({
            session,
            target: repoOf(data),
            draftFilepath: data.draft.filepath,
            source: data.source,
            correction: p,
            how,
            agreed,
            // What was agreed to: an adjustment made meanwhile is not applied with this agreement.
            ...(version ? { version } : {}),
            // What depended on the text is asked again only now that the text is in the draft (Abel, 7 December).
            redo: async (file) => {
              try {
                const asked = await askRedoAfterCorrection({
                  session,
                  pmOrg: ctx.pmOrg,
                  lang: ctx.lang,
                  projectId: ctx.projectId,
                  contentOrg: ctx.contentOrg,
                  corrected: { resource: file.resource ?? data.resource, chapter: data.chapter, from: v.verse, to: v.to ?? v.verse, by: session.username, changedBy: currentVersion(file).by, fixId: file.id, ...(ctx.taskId ? { changedIn: ctx.taskId } : {}) },
                });
                const said = redoSaid(ref, asked, tNow);
                if (said && ctx.issueNumber) await commentOnIssue(session, ctx.pmOrg, ctx.issueNumber, refComment(data.book, `${data.chapter}:${spanLabel(v)}`, said)).catch(() => undefined);
              } catch (err) {
                announce(t("de.redoFailed"));
                // The close stays marked as not finished, and whoever comes next asks again. The text is in the draft:
                // said once, as before, not as an error of this screen.
                throw Object.assign(err instanceof Error ? err : new Error(String(err)), { redoOnly: true });
              }
            },
          });
          if (out.outcome === "aceptada") {
            tellOthers({ type: "taller:talk", item: p.id });
            announce(t("de.accepted").replace("{ref}", ref));
          }
          // Also returned after redo exhausts its retries: the text changed even though dependent work could not be reopened.
          if ((out.outcome === "aceptada" || out.outcome === "terminada") && out.usfm) void tellAlignerTextChanged(v, p, out.usfm);
          if (out.outcome === "aceptada" || out.outcome === "ya-cerrada" || out.outcome === "terminada") changed = true;
        } catch (err) {
          if ((err as { redoOnly?: boolean }).redoOnly) {
            // Applied, with what depended on it still to ask: the next visit after a while asks again.
            changed = true;
            continue;
          }
          // Tried again when something changes here (an answer, a reload), not in a loop.
          tried.current.delete(triedKey(p));
          setError(explainError(err));
        }
      }
      if (changed) await load();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, decisions, busy, handsFree]);

  // A conversation of the verse that two people settled is closed by the first one here after: what was suggested goes
  // into the draft (if the verse is still as it was), and how it ended is written once. A conversation whose verse
  // changed outside it is closed the same way, as `caducada`. Each is tried a few times here, never in a loop.
  const talkTried = useRef(new Map<string, number>());
  useEffect(() => {
    // Waits for who is seated, when it can be read: the close tells those it leaves the verse to review, once (#280).
    // Without a subtarea nobody can be told anyway, and it closes all the same.
    const seatedComing = seated === null && Boolean(ctx?.pmOrg && ctx.issueNumber && taskStep);
    if (!session || !data || !ctx || !shared || busy || hasUnsaved || proposing || objecting || seatedComing) return;
    const settled = talkList.flatMap((p) => {
      if (p.chapter !== data.chapter || (talkTried.current.get(p.id) ?? 0) >= 3) return [];
      if (talkTried.current.get(p.id) === -1) return [];
      const v = data.verses.find((x) => x.verse === p.verse);
      const tally = talkTallyOf(p);
      if (v && !talkStale(p, v) && pendingPair(p, v)?.affected.has(tally.winner ?? (tally.decided === "theirs" ? "theirs" : ""))) return [];
      const stale = Boolean(v) && !tally.decided && talkStale(p, v!);
      return tally.decided || stale ? [{ p, tally, stale }] : [];
    });
    if (!settled.length) return;
    // -1 while it is being tried: the next render does not start it again.
    const tries = new Map(settled.map((each) => [each.p.id, talkTried.current.get(each.p.id) ?? 0]));
    for (const each of settled) talkTried.current.set(each.p.id, -1);
    void (async () => {
      let changed = false;
      for (const { p, tally, stale } of settled) {
        try {
          const out = await closeVerseTalk({ session, target: repoOf(data), draftFilepath: data.draft.filepath, source: data.source, talk: p, tally, stale });
          talkTried.current.set(p.id, 3);
          if (out.outcome === "sigue") {
            // This screen had an older draft: it is read again, and the conversation goes on.
            // Counted like a failed try: if the screen still sees it stale after reading, it stops at three.
            talkTried.current.set(p.id, (tries.get(p.id) ?? 0) + 1);
            changed = true;
            continue;
          }
          changed = true;
          if (out.outcome === "ya-cerrada") continue;
          tellOthers({ type: "taller:talk", item: talkAnswerId(p) });
          const v = data.verses.find((x) => x.verse === p.verse);
          const said = out.outcome === "aceptada" ? "al.talkSaidApplied" : out.outcome === "realinear" ? "al.talkSaidRealign" : out.outcome === "caducada" ? "al.talkSaidExpired" : "al.talkSaidKept";
          if (!v) continue;
          // Those who took part are told how it ended; whoever seated it now leaves the verse to review, apart (#280).
          const told = toldOnClose({ talk: p, tally, outcome: out.outcome, seated: seated ?? [], decisions });
          // In this order: how it ended, then whose turn it is now.
          const author = tally.options?.find(opt => opt.choice === tally.winner)?.by || p.by;
          const review = told.review.length ? t(out.outcome === "aceptada" ? "al.talkSaidAppliedReview" : "al.talkSaidKeptReview").replace("{who}", nameOf(author)) : "";
          void sayInStep(v, t(said).replace("{who}", nameOf(author)), told.took).then(() => (review ? sayInStep(v, review, told.review) : undefined));
        } catch (err) {
          // Tried again when something changes here (an answer, a reload), three times at most. Two people closing
          // it at the same moment is not an error to show: the other one's close is read next.
          talkTried.current.set(p.id, (tries.get(p.id) ?? 0) + 1);
          if (!isWriteRace(err)) setError(explainError(err));
        }
      }
      if (changed) await load();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, decisions, busy, hasUnsaved, talkList, proposing, objecting, seated, taskStep]);

  // Past its time, whoever coordinates is told once, by the one app of the step that takes it (#280), which keeps a mark.
  const lateTold = useRef(new Set<string>());
  /**
   * A notice another app took and may never say (#284), or one this app could not say: looked at again once it may
   * be taken over. The screen's clock moving runs the look again.
   */
  const lateTimers = useRef<number[]>([]);
  useEffect(() => () => lateTimers.current.forEach((id) => window.clearTimeout(id)), []);
  function lookAgainLater(told: Set<string>, id: string, ms: number) {
    lateTimers.current.push(
      window.setTimeout(() => {
        told.delete(id);
        setNow(Date.now());
      }, ms + 1000),
    );
  }
  useEffect(() => {
    if (!session || !data || !ctx || !shared || busy || !iAmSeated || !coordinators.length) return;
    for (const p of talkList) {
      if (p.chapter !== data.chapter || lateTold.current.has(p.id)) continue;
      const tally = talkTallyOf(p);
      const lateVerse = data.verses.find((x) => x.verse === p.verse);
      if (!tally.late || tally.decided || (lateVerse && talkStale(p, lateVerse))) continue;
      lateTold.current.add(p.id);
      const id = talkLateId(p.chapter, p.verse);
      const v = data.verses.find((x) => x.verse === p.verse);
      if (!v) continue;
      const mark: ReviewDecision = { itemId: id, ref: { start: { chapter: p.chapter, verse: p.verse } }, sessionId: String(ctx.issueNumber || ctx.taskId), stageId: "afinacion", status: "approved", reviewer: session.username, timestamp: new Date().toISOString(), proposalId: p.id };
      // Two apps open at that moment both see it late: only the one that takes it sends the notice (#280).
      void noticeLateOnce({
        marked: decisions.some((d) => d.itemId === id && d.proposalId === p.id),
        claim: () => claimLateNotice({ session, target: repoOf(data), talk: p }),
        holds: (at) => holdsLateNotice({ session, target: repoOf(data), talk: p, at }),
        mark: async () => {
          await appendMyDecision(session, repoOf(data), data.book, mark);
          setDecisions((prev) => [...prev, mark]);
        },
        say: () => {
          // Never to whoever opened it or already took a side: it no longer waits on them.
          const spoke = new Set([p.by, ...tally.withTheirs, ...tally.withCurrent].map((login) => login.trim().toLowerCase()));
          return sayInStep(v, t("al.talkSaidLate"), coordinators.filter((login) => !spoke.has(login.trim().toLowerCase())));
        },
        told: (at) => markLateNoticeTold({ session, target: repoOf(data), talk: p, at }),
      })
        .then((out) => (out.retryInMs ? lookAgainLater(lateTold.current, p.id, out.retryInMs) : undefined))
        .catch(() => lateTold.current.delete(p.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, decisions, busy, talkList, now, seated, coordinators]);

  // A correction of the draft past its time without enough agreeing: whoever coordinates is told once, in the
  // subtarea, by the one app that takes the notice (the same file as a conversation's, `claimLateNotice`). Their card
  // says it too (`fix` in the turns). They count as one more; never alone.
  const fixLateTold = useRef(new Set<string>());
  useEffect(() => {
    if (!session || !data || !ctx?.issueNumber || busy || !coordinators.length) return;
    for (const v of data.verses) {
      const p = fixShown(v) ? fixOf(v) : undefined;
      if (!p || fixLateTold.current.has(p.id)) continue;
      const tally = tallyVerseCorrection({ correction: p, decisions, aligners: authorsAt(v, hashOf(v)), levels: teamLevels, thresholds, now: new Date(now) });
      if (tally.state !== "plazo") continue;
      fixLateTold.current.add(p.id);
      const spoke = new Set([...tally.agree, ...tally.against.map((a) => a.by), ...tally.doubts.map((a) => a.by)].map((login) => login.trim().toLowerCase()));
      const told = coordinators.filter((login) => !spoke.has(login));
      if (!told.length) continue;
      void noticeLateOnce({
        // The file only one app can create is the mark: a screen that finds it taken stops there.
        marked: false,
        claim: () => claimLateNotice({ session, target: repoOf(data), talk: p }),
        holds: (at) => holdsLateNotice({ session, target: repoOf(data), talk: p, at }),
        mark: async () => undefined,
        say: () => sayInStep(v, t("de.saidLate").replace("{n}", String(thresholds.minAgree)), told),
        told: (at) => markLateNoticeTold({ session, target: repoOf(data), talk: p, at }),
      })
        .then((out) => (out.retryInMs ? lookAgainLater(fixLateTold.current, p.id, out.retryInMs) : undefined))
        .catch(() => fixLateTold.current.delete(p.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, decisions, busy, coordinators, now]);

  // ---------------------------------------------------------------- Who else is here (entrega 6)
  const refOf = (n: number) => {
    const v = data?.verses.find((x) => x.verse === n);
    return data ? `${data.book} ${data.chapter}:${v ? spanLabel(v) : n}` : "";
  };
  const peerName = (p: Peer) => (p.name && p.name !== p.login ? p.name : nameOf(p.login));
  const herePeople = peers.map((p) => ({ login: p.login, name: peerName(p), initials: initialsOf(peerName(p), language) }));
  const hereRows: HereRow[] = data
    ? peers.map((p) => {
        const d = peerDoing(p, peers, data.chapter);
        const name = peerName(p);
        const row = { login: p.login, name, initials: initialsOf(name, language) };
        if (d.kind === "aligning") return { ...row, doing: t("al.liveAligning").replace("{ref}", refOf(d.verse)), watch: { verse: d.verse, label: t("al.liveWatchAria").replace("{who}", name).replace("{ref}", refOf(d.verse)) } };
        if (d.kind === "reviewing") return { ...row, doing: t("al.liveReviewing").replace("{ref}", refOf(d.verse)) };
        if (d.kind === "watching") {
          const whom = peers.find((x) => x.login === d.whom);
          return { ...row, doing: whom ? t("al.liveWatchingWho").replace("{who}", peerName(whom)).replace("{ref}", refOf(d.verse)) : t("al.liveWatchingVerse").replace("{ref}", refOf(d.verse)) };
        }
        return { ...row, doing: t("al.liveWaiting") };
      })
    : [];
  /** This person's own verse, to go back to; none while waiting for one. */
  const myRef = verse && !(shared && ended) ? refOf(verse.verse) : "";
  const backLabel = myRef ? t("al.liveBack").replace("{ref}", myRef) : t("al.liveBackNone");
  /** «Terminé» marks of whoever is watched, of the verse watched: one more than when watching began says they finished. */
  const doneMarksOf = (login: string, n: number) => (data ? decisions.filter((d) => d.itemId === doneId(data.chapter, n) && d.reviewer.trim().toLowerCase() === login).length : 0);
  const watchToken = useRef(0);
  const sendingSay = useRef(false);

  /** «Mirar»: this person's own verse stays as it is, unsaved work included; nothing is saved by watching. */
  async function startWatching(login: string, n: number) {
    if (!session || !data) return;
    const token = ++watchToken.current;
    setHereOpen(false);
    setLive(null);
    setSayError("");
    // What this screen has for the verse, until Door43 answers; not this person's own unsaved or proposed boxes.
    setWatchBase(dirty[n] || handsOn.current.busyVerse === n ? null : groups[n] ?? null);
    setWatching({ login, verse: n, doneBefore: doneMarksOf(login, n) });
    const stored = await storedVerseLinks({ session, target: repoOf(data), filepath: data.draft.filepath, book: data.book, chapter: data.chapter, verse: n, source: data.source }).catch(() => null);
    if (stored && watchToken.current === token) setWatchBase(stored.groups);
  }
  function stopWatching() {
    watchToken.current++;
    setWatching(null);
    setLive(null);
    setWatchBase(null);
    setSayOpen(false);
  }
  const watchedVerse = watching && data ? data.verses.find((v) => v.verse === watching.verse) : undefined;
  // The verse watched is gone after the verses were read again: back to this person's own, not a blank screen.
  const watchLost = Boolean(watching && data && !watchedVerse);
  useEffect(() => {
    if (watchLost) stopWatching();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchLost]);
  const watchedName = watching ? peerName(peers.find((p) => p.login === watching.login) ?? { login: watching.login, name: "", lastSeen: 0 }) : "";
  const watchedHere = Boolean(watching && watchItem && peers.some((p) => p.login === watching.login && p.focus?.doing === "writing" && p.focus.item === watchItem));
  // «Terminé» moves the focus before its mark is read: a moment passes before «ya no está alineando» is believed,
  // and the marks are read at once, so a finished verse says so instead.
  const [goneLong, setGoneLong] = useState(false);
  const goneNow = Boolean(watching) && !watchedHere;
  useEffect(() => {
    setGoneLong(false);
    if (!goneNow) return;
    readSoon();
    const id = window.setTimeout(() => setGoneLong(true), LIVE_LEFT_GRACE_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goneNow]);
  const watchState: WatchState = !watching || !watchedVerse
    ? "left"
    : doneMarksOf(watching.login, watching.verse) > watching.doneBefore
      ? "done"
      : goneNow && goneLong
        ? "left"
        : live?.other
          ? "other"
          : live?.groups
            ? "live"
            : "saved";
  const watchGroups = live && !live.other && live.groups ? live.groups : watchBase ?? [];
  const watchFresh = useMemo(() => {
    if (!watchedVerse || !live?.fresh.size) return new Set<string>();
    return new Set(deriveAlignmentBoxes(watchedVerse.original, watchGroups, watchedVerse.draft).filter((b) => b.targetTokenIndices.some((i) => live.fresh.has(i))).map(boxKey));
  }, [watchedVerse, watchGroups, live]);

  /** «Escribirle a …» from watching: kept in Door43, with the verse, and told to the room at once. */
  async function sendSay(text: string): Promise<boolean> {
    // A second tap before the screen redraws must not send it twice.
    if (!session || !data || !ctx || !watching || sendingSay.current) return false;
    sendingSay.current = true;
    setSaving(true);
    setSayError("");
    try {
      const said: ReviewDecision = {
        itemId: sayId(data.chapter, watching.verse),
        ref: { start: { chapter: data.chapter, verse: watching.verse } },
        sessionId: String(ctx.issueNumber || ctx.taskId),
        stageId: "afinacion",
        status: "approved",
        reviewer: session.username,
        timestamp: new Date().toISOString(),
        note: text,
      };
      await appendMyDecision(session, repoOf(data), data.book, said);
      setDecisions((prev) => [...prev, said]);
      tellOthers({ type: "taller:talk", item: said.itemId });
      announce(t("al.liveSaySent").replace("{who}", watchedName));
      return true;
    } catch (err) {
      setSayError(explainError(err));
      return false;
    } finally {
      sendingSay.current = false;
      setSaving(false);
    }
  }
  /** Messages left from watching for the verse this person aligns, not yet read here. */
  const saysHere =
    data && verse && shared && mode === "alinear" && !proposing && ownerOf(verse) === me
      ? sayingsFor(
          decisions,
          data.chapter,
          verse.verse,
          me,
          Math.max(0, ...decisions.filter((d) => d.itemId === doneId(data.chapter, verse.verse) && d.reviewer.trim().toLowerCase() === me).map((d) => Date.parse(d.timestamp))),
        ).filter((d) => !saidSeen.has(`${d.reviewer}|${d.timestamp}`))
      : [];
  function sawSaid(key: string) {
    setSaidSeen((prev) => {
      const next = new Set([...prev, key]);
      try {
        localStorage.setItem(SAID_SEEN_KEY, JSON.stringify([...next].slice(-200)));
      } catch {
        // Kept for this visit only.
      }
      return next;
    });
  }

  /**
   * Boceto v2, screen 15: waiting for a verse, something is there now (Ana just finished hers): the screen says what,
   * by itself, and the button asks for it. It never jumps there on its own.
   */
  const arrival = (() => {
    if (!data || !shared || ended !== "nothing" || dealing) return null;
    const dealt = dealNext({ verses: data.verses.map(dealOf), me, away: Boolean(awayOf(me)) });
    return "index" in dealt && data.verses[dealt.index] ? { kind: dealt.kind, v: data.verses[dealt.index]! } : null;
  })();

  /** One of three states per verse, told by a mark and a word, never only by colour. */
  function verseState(v: AlignmentVerse): { id: string; mark: string; label: string } {
    if (openFor(v).length) return { id: "discussion", mark: "…", label: t("al.listTalk") };
    if (fixShown(v) || fixStanding(v) === "aplicada") return { id: "fix", mark: "✎", label: t("de.stOpen") };
    if (mode === "alinear") {
      if (realignFor(v).length) return { id: "adjust", mark: "!", label: t("al.stAdjust") };
      if (isDone(v)) return { id: "done", mark: "✓", label: t("al.stDone") };
      if (shared && ownerOf(v) && ownerOf(v) !== me) return { id: "taken", mark: "·", label: t("al.takenBy").replace("{who}", nameOf(ownerOf(v))) };
      if (verseComplete(v, groups[v.verse] ?? [])) return { id: "complete", mark: "○", label: t("al.stComplete") };
      // Marked once, and its alignment is no longer whole (a correction of its text cleared it), with nobody asking to
      // align it again: its text changed since. To align again.
      if (textChanged(v)) return { id: "changed", mark: "↺", label: t("al.stChanged") };
      return { id: "pending", mark: "", label: t("al.stPending") };
    }
    if (!ready(v)) return { id: "pending", mark: "", label: t("al.stNotDone") };
    if (authoredByMe(v)) return { id: "own", mark: "✎", label: t("al.stOwn") };
    if (answeredByMe(v)) return { id: "done", mark: "✓", label: t("al.stAnswered") };
    return { id: "complete", mark: "○", label: t("al.stToAnswer") };
  }

  /**
   * Shared step: what is there to do in a verse, in one line over it, said of this person («Le toca alinear Tito
   * 1:4», «Le toca revisar lo que alineó Ana»). `short`: as the list of verses says it.
   */
  function turnOf(v: AlignmentVerse, short = false): { id: string; text: string } {
    const ref = data ? `${bookLabel(data.book, language)} ${data.chapter}:${spanLabel(v)}` : "";
    const say = (id: string, key: MessageKey, values: Record<string, string> = {}) => ({ id, text: Object.entries({ ref, ...values }).reduce((s, [k, val]) => s.split(`{${k}}`).join(val), t(key)) });
    const authors = authorsOf(v).filter((a) => a.trim().toLowerCase() !== me);
    if (openFor(v).length) return say("talk", short ? "al.listTalk" : "al.turnTalk");
    if (data && agreedIds.has(itemId(data.chapter, v.verse))) return say("agreed", short ? "al.listAgreed" : "al.turnAgreed");
    if (ready(v)) {
      if (authoredByMe(v)) return say("own", short ? "al.listOwn" : thresholds.minAgree - 1 === 1 ? "al.turnOwnOne" : "al.turnOwn", { n: String(thresholds.minAgree - 1) });
      // Came aligned: nobody's to review, everybody's to check.
      if (arrivedHere(v) && !answeredByMe(v)) return say("check", short ? "al.listCheck" : "al.turnCheckArrived");
      if (answeredByMe(v)) {
        // What is left is said by who has yet to say «Sí» (the author's «Terminé» counts as one).
        const left = leftToAgree(v);
        // Enough «Sí» but not agreed (a «No del todo…» is open): nobody is left to check it; the team talks it over.
        if (left === 0) return say("answered", short ? "al.listAnswered" : "al.turnAnswered");
        return say("answered", short ? "al.listAnswered" : left === 1 ? "al.turnCheckedOne" : "al.turnChecked", { n: String(left) });
      }
      const who = authors.length ? authors.map(nameOf).join(", ") : "";
      return who ? say("review", short ? "al.listReview" : "al.turnReview", { who }) : say("review", short ? "al.listReview" : "al.turnReviewAnon");
    }
    const owner = ownerOf(v);
    if (owner === me) {
      // Every word came already aligned, and nothing was moved here: what is asked is to check it.
      const arrived = verseComplete(v, groups[v.verse] ?? []) && !(history[v.verse]?.past.length) && !dirty[v.verse];
      return say("mine", short ? "al.listMine" : arrived ? "al.turnCheck" : "al.turnAlign");
    }
    if (owner) return say("taken", "al.takenBy", { who: nameOf(owner) });
    return say("free", short ? "al.listFree" : "al.turnFree");
  }

  /** The verse in English (ULT or UST) under the original, closed by default on a phone. */
  const readReference = (className?: string) => {
    if (!data || !verse || !data.referenceSource) return null;
    const source = data.referenceSource;
    return Array.from({ length: (verse.to ?? verse.verse) - verse.verse + 1 }, (_, i) => (
      <ScriptureVerse showHebrew key={i} source={source} book={data.book} chapter={data.chapter} verse={verse.verse + i} className={className} />
    ));
  };
  const reference = verse?.reference ? (
    <details className="al-reference" open={typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches}>
      <summary>{t("al.english").replace("{label}", data?.referenceLabel ?? "")}</summary>
      {readReference()}
    </details>
  ) : null;

  // The why sheet belongs to a proposal being made: sent or cancelled, it closes.
  useEffect(() => {
    if (!proposing) setWhyOpen(false);
  }, [proposing]);

  const guideLine =
    mode === "alinear" && realignHere.length
      ? // What the team asked for, over the boxes it is about: it was told under them, behind the bar.
        `${t("al.teamAsked")} ${realignHere.map((r) => proposals.proposals.find((p) => p.id === r.id)?.note || t("al.objectionHeld")).join(" · ")}`
        : missingSignal
          ? missingSignal
          : allAligned && !shared
            ? t(stepDone ? "al.stepFinished" : "al.guideAllDone")
            : "";

  const draft = useAlignmentDraft({
    user: me, ctx, data, verse: baseVerse, groups, dirty, opened,
    correctionId: !shared && baseVerse && fixShown(baseVerse) ? fixOf(baseVerse)?.id : undefined,
    enabled: editable && !busy && !proposing && !objecting && !stepDone,
  });
  const pendingCopy = draft.available || draft.stale;
  const reading = !objecting && (readingMode ?? (mode === "revisar" && !proposing));
  const switchingLocked = saving || dealing || readingBusy || Boolean(proposing || objecting || clash);
  async function returnToSummary() {
    if (switchingLocked) return;
    if (mode === "alinear" && verse && dirty[verse.verse] && !(await saveVerse())) return;
    setEnded(null);
    setCompareOpen(false);
    setPairTab(undefined);
    setListOpen(true);
  }
  async function chooseVerse(index: number) {
    if (switchingLocked || !data || !data.verses[index]) return;
    const target = data.verses[index]!;
    const correction = fixShown(target) && fixOf(target);
    if (correction && asksMe(correction, decisions, me)) {
      if (index === position) setSeeingFix(true);
      else seeFixOn.current = target.verse;
    }
    setJumpOpen(false);
    setListOpen(false);
    setEnded(null);
    setFinished(null);
    await goTo(index);
  }
  const hasNextVerse = position + 1 < (data?.verses.length ?? 0);
  const nextVerseLabel = t(hasNextVerse ? "al.next" : "av.summary");
  function advanceVerse() {
    if (hasNextVerse) void chooseVerse(position + 1);
    else void returnToSummary();
  }
  const nextVerseButton = (
    <Button type="button" variant="secondary" className="al-actionbar__main" onClick={advanceVerse} disabled={switchingLocked}>
      {nextVerseLabel}
    </Button>
  );
  const picker = {
    title: t("al.listTitle").replace("{ref}", data ? bookLabel(data.book, language) + " " + data.chapter : ""),
    rows: data?.verses.map(v => {
      const correction = fixShown(v) && fixOf(v);
      if (correction) {
        const related = pendingPair(talkOf(v), v);
        const version = currentVersion(correction);
        const pending = asksMe(correction, decisions, me);
        return {
          ref: data.chapter + ":" + spanLabel(v), text: version.oldText,
          needsAction: !stepDone && (pending || (!!related && !related.blocked && talkWaits(v, me))),
          state: "fix", label: t(pending ? "av.reviewDraft" : "av.pendingDraft"),
          detail: [t("av.draftBy").replace("{who}", nameOf(version.by)), summaryOf(correction), related && t(related.blocked ? "av.sharedWords" : related.affected.size ? "alignCompare.partial" : "av.separate"), dirty[v.verse] && t("al.unsavedSuffix").trim()].filter(Boolean).join(" · "),
        };
      }
      const turn = shared ? turnOf(v, true) : null;
      const discussion = talkOf(v);
      const state = turn ? { id: turn.id, label: turn.text } : verseState(v);
      const reply = !!discussion && talkWaits(v, me);
      const needsAction = !stepDone && (discussion ? reply : turn
        ? ["mine", "check", "review"].includes(turn.id)
        : mode === "alinear" ? ["pending", "complete", "adjust", "changed"].includes(state.id) : state.id === "complete");
      const links = groups[v.verse] ?? [];
      const count = listOpen || jumpOpen ? computeAlignedSourceIndices(v.draft, deriveAlignmentBoxes(v.original, links, v.draft)).filter(Boolean).length : 0;
      return {
        needsAction,
        ref: data.chapter + ":" + spanLabel(v), text: v.text,
        alternatives: discussion ? (discussion.baseHash === hashOf(v) ? undefined : projection(discussion,v)?.active.size) ?? talkTallyOf(discussion).options?.length : undefined,
        ...(reply
          ? { state: "reply", label: t("al.hubReply") }
          : { state: turn?.id ?? state.id, label: turn?.id === "mine" ? t("al.hubResume") : turn?.text ?? state.label }),
        detail: dirty[v.verse] ? t("al.unsavedSuffix").trim() : t("al.progressWords").replace("{n}", String(count)).replace("{total}", String(v.draft.length)),
      };
    }) ?? [],
    current: position, onChoose: chooseVerse, onClose: () => setJumpOpen(false), busy: switchingLocked,
  };
  const pendingCount = picker.rows.filter(row => row.needsAction).length;
  const summaryLink = <>
    {t("al.seeSummary")}
    {pendingCount > 0 && <span className="al-pending-count" aria-hidden="true">{pendingCount}</span>}
  </>;
  const summaryHint = pendingCount ? t("ah.myPending") + " (" + pendingCount + ")" : undefined;
  function showBoxes(index?: number) {
    setReadingBusy(false);
    setReadingMode(false);
    setFocusBox(index ?? null);
  }
  useEffect(() => {
    if (focusBox == null || reading) return;
    const at = boxes.findIndex(box => box.targetTokenIndices.includes(focusBox));
    if (at >= 0) document.querySelectorAll(".af.al .al-grid .al-box")[at]?.scrollIntoView({block: "nearest"});
    setFocusBox(null);
  }, [focusBox, reading, boxes]);
  function inspectOriginal(refIndex: number, side?:CompareSide) {
    const box = boxes.find(b => b.targetTokenIndices.includes(refIndex));
    if (box) setSheet({boxId: box.id, refIndex, alternative:side?.id === "current" ? undefined : side});
  }
  const aligning = !askingFix && (mode === "alinear" || !!proposing) && editable && !watching && !(shared && ended) && !pendingCopy && !showingComparison && pane === "align" && !clash && !objecting;
  const availableForReview = !proposing && !objecting && !pendingCopy && !watching && !askingFix && !clash && !(shared && ended);
  const reviewing = availableForReview && mode === "revisar" && readyToReview && reviewingHere && !stepDone && !talkHere && (!shared || asking);
  const comparingTeam = availableForReview && showingComparison;
  const draftReview = askingFix && !watching && !(shared && ended);
  const agreedPage = availableForReview && shared && data && verse && !talkHere && !fixHere && !openHere.length
    && agreedIds.has(itemId(data.chapter, verse.verse));
  const unclaimedPage = availableForReview && shared && mode === "alinear" && verse && !editable && !stepDone &&
    !readyToReview && !ownerOf(verse) && !talkHere && !fixHere && !openHere.length && !finished && !agreedPage;
  const teamPage = comparingTeam || draftReview || agreedPage || unclaimedPage;
  const answeredPage = availableForReview && shared && verse && readyToReview && !reviewing && !teamPage &&
    !talkHere && !fixHere && !editable && !openHere.length && !stepDone && (mine || authoredByMe(verse));
  const reviewingQuestion = objecting;
  const reviewPage = reviewing || teamPage || reviewingQuestion || !!answeredPage;
  const canEditMine = Boolean(shared && canDiscuss && data && verse && !staleDraft.current &&
    !agreedIds.has(itemId(data.chapter, verse.verse)) && !fixHere && !talkHere &&
    canEditOwnAlignment(data.chapter, verse.verse, hashOf(verse), me, decisions, proposals));
  const proposalAuthors = (classicPair ?? visibleOptions).filter(o => o.choice !== "current").map(o => nameOf(o.by));
  const proposalCount = proposalAuthors.length;
  const authorList = proposalCount > 2
    ? t("tc.morePeople").replace("{list}", proposalAuthors.slice(0,2).join(", ")).replace("{n}", String(proposalCount - 2))
    : new Intl.ListFormat(language).format(proposalAuthors);
  const ownOptions = visibleOptions.filter(o => o.choice !== "current" && sameLogin(o.by));
  const inComparison = compareOpen && comparingTeam && proposalCount > 0;
  const workspace = ctx ? workspaceOfOrg(tallerConfig, ctx.pmOrg) : undefined;
  const savedHistory = { ...historyState, nameOf };
  const study = session && data && verse ? {session, data, verse, groups, history:savedHistory, pkg, ctx, workspace, onClose:()=>setSheet(null)} : undefined;
  const pairNotice = pair && (
    <aside className="av-related">
      <p>{t(pair.blocked ? "av.sharedWords" : pair.affected.size ? "alignCompare.partial" : "av.separate")}</p>
      <button type="button" className="af-link" onClick={() => {setPairTab(draftReview ? "links" : "draft");setCompareOpen(draftReview);}}>
        {t(draftReview ? "alignCompare.title" : "av.viewDraft")}
      </button>
    </aside>
  );
  const resource = data?.resource === "tps" ? "TPS" : "TPL";
  const teamTitle = t("av.teamTitle").replace("{res}", resource);
  const reviewers = verse ? authorsOf(verse).map(nameOf).join(", ") : "";
  const reviewLabel = [t("al.modeReview") + " " + resource, reviewers && t("al.optionAuthor").replace("{who}", reviewers)].filter(Boolean).join(" · ");
  const reviewActions = reviewing && (
    <div className="av-actions">
      <button type="button" data-guide="al-comment" onClick={() => setNoSheet(true)} disabled={saving}><MessageSquare size={18} aria-hidden />{t("rv.notQuite")}</button>
      <button type="button" data-guide="al-yes" disabled={saving || readingBusy} onClick={() => void answer("approved")}><Check size={18} aria-hidden />{t("rv.approved")}</button>
    </div>
  );
  const showMeeting = (reviewPage || aligning) && !!summary?.meeting.length && !summary.complete && !stepDone;
  const chapterStatus = stepDone || (closesHere && !pendingWordingDecision && (summary?.complete || (summary?.allAgreed && !!summary.closesAt)));
  const roundPanel = summary && data && !(pendingWordingDecision && summary.allAgreed && !stepDone) ? (
        <div data-guide="al-round">
        <RoundPanel
          summary={summary}
          labelOf={(id) => `${data.book} ${id.replace(/^al:/, "")}`}
          onJump={(id) => {
            const at = data.verses.findIndex((v) => itemId(data.chapter, v.verse) === id);
            if (at >= 0) { setRoundOpen(false); void goTo(at); }
          }}
          closesHere={closesHere}
          stepDone={stepDone}
          busy={closingRound || pendingCopy || !!proposing || objecting || hasUnsaved || saving || !!pendingWordingDecision}
          onClose={() => void closeRound()}
          delivered={delivered}
          onLeave={onClose}
          canClose={canClose}
        />
        </div>
  ) : null;
  const inHand = !!(selectedWords.length || selectedBoxes.length);
  const canSuggestDraft = !stepDone && (!shared || canDiscuss) && !fixHere && !watching && !ended &&
    !pendingCopy && !clash && !proposing?.fromClash;
  const replacingUnsent = (proposing && verse && (dirty[verse.verse] || note.trim())) ||
    (objecting && (objectWords.length || note.trim()));
  const draftAction = canSuggestDraft && (
    <button type="button" className="ac-suggest af-link" data-guide="al-fix" disabled={saving || readingBusy} onClick={openFix}>
      <Plus size={18} aria-hidden />{t("ao.changeDraft")}
    </button>
  );
  const reopen = canDiscuss && (agreedPage || answeredPage) && (
    <button type="button" disabled={saving || readingBusy} aria-haspopup="dialog" onClick={() => setNoSheet(true)}>
      <Redo2 size={17} aria-hidden />{t("al.reopenVerse")}
    </button>
  );
  const historyTools = aligning && !readingBusy && !inHand ? (
    <div className="al-history" data-guide="al-tools">
      <button type="button" disabled={!canUndo} onClick={undo} title={t("al.undo")} aria-label={t("al.undo")}><Undo2 size={19} aria-hidden /><span>{t("al.undo")}</span></button>
      <button type="button" disabled={!canRedo} onClick={redo} title={t("al.redo")} aria-label={t("al.redo")}><Redo2 size={19} aria-hidden /><span>{t("al.redo")}</span></button>
      {draftAction}
    </div>
  ) : null;
  const countLabel = (i: number, total: number) => t("al.position").replace("{i}", String(i)).replace("{total}", String(total));
  const readingPanel = verse && data ? (
    <AlignmentReading
      key={verse.verse} verse={verse} groups={current} editable={editable && !saving}
      review={reviewing} reviewActions={reviewActions}
      originalLabel={data.originalLabel} draftLabel={data.resource === "tps" ? "TPS" : "TPL"}
      onChange={change} onBoxes={showBoxes} onBusy={setReadingBusy}
      onInspect={inspectOriginal}
    />
  ) : null;
  const viewBar = verse && data ? (
            <div className="al-viewbar">
              <strong>{origLabel.split(" (")[0]}</strong>
              <button type="button" disabled={!verse.draft.length || !verse.original.length || readingBusy || objecting || !!selectedWords.length || !!selectedBoxes.length} onClick={() => setReadingMode(true)}>
                <BookOpen size={16} aria-hidden />{t("al.viewReading")}
              </button>
              {!!verse.draft.length && <span>{countLabel(verse.draft.length - pendingWords, verse.draft.length)}</span>}
            </div>
  ) : null;
  const dnd = verse && data ? (
          <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
            <div className={editable ? "al-layout" : "al-preview"} aria-busy={saving}>
              {editable && <>
              <Bank verseKey={verse.verse}
                editable={editable}
                foot={
                  mode === "alinear" && !aligning && !proposing ? (
                    <button
                      type="button"
                      className="af-link al-bank__fix"
                      data-guide={aligning ? undefined : "al-fix"}
                      // With links not saved yet the button was off, and said why only where a mouse rests: on a
                      // phone it was a button that did nothing. The links are saved first, and then it opens.
                      onClick={openFix}
                    >
                      {t("de.door")}
                    </button>
                  ) : null
                }
              >
                {aligning && !bankOptions && <div className="al-bank-title"><strong>{t("al.wordBank")}</strong><span>{t(pendingWords === 1 ? "al.leftOne" : "al.leftMany").replace("{n}", String(pendingWords))}</span></div>}
                <div className="al-bank__bar" hidden={aligning && !bankOptions}>
                  <div className="af-ref__texts" role="tablist" aria-label={t("al.bankTexts")}>
                    <button type="button" role="tab" aria-selected={bankText === "draft"} onClick={() => setBankText("draft")}>
                      {t("al.bankDraft")}
                    </button>
                    <button type="button" role="tab" aria-selected={bankText === "orig"} onClick={() => setBankText("orig")}>
                      {t("af.tabOriginal")}
                    </button>
                    {verse.reference ? (
                      <button type="button" role="tab" aria-selected={bankText === "ref"} onClick={() => setBankText("ref")}>
                        {data.referenceLabel}
                      </button>
                    ) : null}
                  </div>
                  <p className="af-lbl">{pendingWords ? (pendingWords === 1 ? t("al.toPlaceOne") : t("al.toPlaceMany").replace("{n}", String(pendingWords))) : t("al.allPlacedShort")}</p>
                </div>
                {bankText === "orig" ? (
                  <p className="al-bank__text af-orig" lang={data.originalRtl ? "hbo" : "grc"} dir={data.originalRtl ? "rtl" : "ltr"}>
                    <OriginalWords words={verse.original} onInspect={inspectOriginal} />
                  </p>
                ) : bankText === "ref" ? (
                  <div className="al-bank__text">{readReference()}</div>
                ) : null}
                <div className="al-bank__words" hidden={bankText !== "draft"}>
                  {!verse.draft.length && <p role="status">{t("al.emptyDraft")}</p>}
                  {verse.draft.map((token, i) => (
                    <BankWord
                      key={`${i}-${token.surface}`}
                      token={token}
                      index={i}
                      aligned={aligned[i] === true}
                      selected={selectedWords.includes(i)}
                      dragIndices={selectedWords.includes(i) ? selectedWords.filter((w) => !aligned[w]) : [i]}
                      disabled={!editable}
                      onTap={tapWord}
                      guide={i === firstFree ? "al-word" : undefined}
                      fresh={freshWords?.has(i)}
                    />
                  ))}
                </div>
                {aligning && bankText === "draft" && <div className="al-verse-preview">{verse.draft.map((w,i) => <span key={i}>{i > 0 ? " " : ""}<span data-selected={selectedWords.includes(i) || undefined}>{w.surface}</span></span>)}</div>}
                {bankText === "draft" && historyTools}
              </Bank>

              {/* What is next; what is in hand is said in the bar. It keeps its room while it says something: with each
                  touch every box moved up or down, the one aimed at among them. A touch no longer changes it, so with
                  nothing to say (a proposal over a complete verse) it takes no room at all. */}
              <div className="al-guide" role="status" data-guide="al-hint" data-empty={guideLine ? undefined : "true"}>
                <p className="af-hint">{guideLine}</p>
              </div>
              </>}
              <section className="al-main" aria-label={`${origLabel}, ${data.book} ${data.chapter}:${verse.verse}`}>
                {editable && <>{viewBar}<div className="al-progress"><div style={{width: ((verse.draft.length - pendingWords) * 100 / Math.max(1, verse.draft.length)) + "%"}} /></div></>}
                <div className="al-grid" data-guide="al-grid" dir={data.originalRtl ? "rtl" : undefined}>
                  {!verse.original.length && <p role="status">{t("al.emptySource")}</p>}
                  {boxes.map((box) => (
                    <Box
                      key={box.id}
                      box={box}
                      draft={verse.draft}
                      // An empty box stays one slim line also while a word is in hand: every box grew the moment a word
                      // was touched, and the one aimed at was no longer where it had been.
                      compact={editable && box.alignedSourceWords.length === 0 && !selectedBoxes.includes(box.id)}
                      selected={selectedBoxes.includes(box.id)}
                      hinted={hinted.has(box.id)}
                      editable={editable}
                      placing={selectedWords.length > 0}
                      onTap={tapBox}
                      onWord={(boxId, refIndex) => setSheet({ boxId, refIndex })}
                      selectedWords={selectedWords}
                      onTapWord={tapWord}
                    />
                  ))}
                </div>
              </section>
            </div>
            <DragOverlay>{dragging ? <span className="al-word al-word--ghost">{dragging}</span> : null}</DragOverlay>
          </DndContext>
  ) : null;

  // The entries of the verse in view are asked for as it opens, so a tap on a word answers at once.
  // They are kept too: a word of the draft, once chosen, is looked for among their glosses.
  const verseKey = verse ? `${data?.book} ${data?.chapter}:${verse.verse}` : "";
  useEffect(() => {
    setVerseLex({});
    if (!session || !verse) return;
    let alive = true;
    verse.original.forEach((token, index) => {
      const part = strongParts(token.strong).at(-1);
      if (!part) return;
      void loadLexiconEntry(session, lexiconRepos(workspace, part.kind), part.number).then((found) => {
        if (alive && found) setVerseLex((prev) => ({ ...prev, [index]: found.file }));
      });
    });
    return () => {
      alive = false;
    };
    // The verse object is made anew on every edit; its entries only change with the verse itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, verseKey, workspace]);
  const sheetBox = sheet ? boxes.find((b) => b.id === sheet.boxId) : undefined;
  const inspectedBox = sheet?.alternative && verse
    ? deriveAlignmentBoxes(verse.original, sheet.alternative.groups, verse.draft).find(box => box.targetTokenIndices.includes(sheet.refIndex))
    : sheetBox;

  const chapterActions = [
    { id: "chapter", label: t("al.readChapter"), hint: t("mm.chapterHint"), pressed: pane === "chapter", onSelect: () => setPane(pane === "chapter" ? "align" : "chapter") },
    // Beside the chapter, as in the tuning tool (a tab there): it was a fold over the work.
    { id: "intro", label: t("af.paneIntro"), hint: t("mm.introHint"), onSelect: () => setIntroOpen(true) },
    // «Fuera por unos días»: only whoever may close the round, so nobody marks a colleague away.
    ...(shared && canClose ? [{ id: "away", label: t("al.awayMenu"), hint: t("al.awayMenuHint"), onSelect: () => void openAway() }] : []),
  ];
  const atSummary = listOpen && !!data && !!verse && !busy && !ended && !proposing && !clash;
  return (
    <>
    <AlignmentHub {...picker} chapterTitle={chapterTitle} onContext={() => setPane("chapter")}
      error={error} open={atSummary} completion={chapterStatus ? roundPanel : null}
      header={<ToolHeader title={chapterTitle} meta={shared ? teamTitle : taskLabel || teamTitle}
        onBack={() => { if (!switchingLocked) void leave(); }} more={chapterActions}
        info={said.purpose ? { label: t("af.aboutTask"), onOpen: () => setAboutOpen(true) } : undefined} />}
    />
    <div style={atSummary ? { display: "contents" } : undefined} className="af al" data-aligning={aligning || reviewPage ? "true" : undefined} data-review-page={teamPage ? "team" : reviewPage ? "review" : undefined}>
      {data && verse ? (
        <DraftErrorSheet
          open={fixing}
          review={!fixHere ? {
            editOnly: !allowQuote,
            warning: replacingUnsent ? t(proposing?.editOwn ? "al.discardEdit" : "av.replaceUnsent") : undefined,
            label: verseTitle + " · " + data.resource.toUpperCase(),
            back: () => { setFixing(false); if (allowQuote || reopen) setNoSheet(true); },
            quote: message => void sendDecision("objection", message),
          } : undefined}
          refLabel={verseTitle}
          verseText={data.forms[verse.verse]?.lines ?? verse.text}
          start={fixVersion && (fixLive || mineFix) ? { text: fixVersion.newText, reasons: (fixVersion.reasons ?? []) as CorrectionReason[], note: fixVersion.note ?? "" } : undefined}
          shape={data.forms[verse.verse]?.shape}
          pattern={data.patterns[verse.verse] ?? []}
          markup={data.forms[verse.verse]?.markup}
          sources={[
            {
              id: "orig",
              label: origLabel,
              words: verse.original.map((token) => token.surface),
              onInspect: inspectOriginal,
              // The boxes left without a word, where something may be missing.
              marked: new Set(boxes.filter((box) => box.alignedSourceWords.length === 0).flatMap((box) => box.targetTokenIndices)),
              lang: data.originalRtl ? "hbo" : "grc",
              rtl: data.originalRtl,
              original: true,
            } satisfies DraftErrorSource,
            ...(verse.reference ? [{ id: "ref", label: data.referenceLabel, words: [verse.reference], reading: readReference("de-source__text"), lang: "en" } satisfies DraftErrorSource] : []),
          ]}
          hints={hintsFor(verse.reference)}
          hintSource={verse.reference ? { name: data.referenceLabel, text: verse.reference } : undefined}
          rule={fixHere ? t("de.ruleAdjust") : t("de.ruleFirst").replace("{ref}", verseTitle).replace("{n}", String(thresholds.minAgree))}
          busy={saving}
          error={fixError}
          onSave={(text, reasons, why) => void saveFix(text, reasons, why)}
          onClose={() => setFixing(false)}
          onWithdraw={fixHere && fixHere.by.trim().toLowerCase() === me ? () => setWithdrawAsk(true) : undefined}
          cite={{ session, ctx, chapter: data.chapter, verse: verse.verse }}
        />
      ) : null}
      {shared && data ? (
        <PeopleSheet
          open={hereOpen && herePeople.length > 0}
          onOpenChange={setHereOpen}
          title={t("al.liveSheetTitle").replace("{ref}", `${data.book} ${data.chapter}`)}
          rows={readingBusy ? hereRows.map(row => ({ ...row, watch: undefined })) : hereRows}
          backLabel={backLabel}
          onlyLook={myRef ? t("al.liveOnlyLook").replace("{ref}", myRef) : t("al.liveOnlyLookNone")}
          onWatch={(login, n) => void startWatching(login, n)}
        />
      ) : null}
      {shared && data && watching ? (
        <SaySheet
          open={sayOpen}
          onOpenChange={setSayOpen}
          title={t("al.liveSayTitle").replace("{who}", watchedName).replace("{ref}", refOf(watching.verse))}
          hint={t("al.liveSayHint").replace("{who}", watchedName)}
          busy={saving}
          error={sayError}
          onSend={sendSay}
        />
      ) : null}
      <AlignmentJump {...picker} open={jumpOpen} />
      {closedShown && data && !arrival ? (
        <CorrectionClosed
          key={closedShown.p.id}
          refLabel={`${data.book} ${closedShown.p.chapter}:${closedShown.p.verse}`}
          before={currentVersion(closedShown.p).oldText}
          now={currentVersion(closedShown.p).newText}
          agreed={(closedShown.r.agreed?.length ? closedShown.r.agreed : [closedShown.p.by]).map((login) => ({ name: nameOf(login), author: login.trim().toLowerCase() === me }))}
          onDone={() => {
            markClosedSeen(closedShown.p.id);
            setClosedSeenTick((n) => n + 1);
          }}
        />
      ) : null}
      {/* «No del todo…» keeps nothing: it opens the two ways to say why, and the way back to the question. */}
      <Dialog open={noSheet} onOpenChange={setNoSheet}>
        <DialogContent className="fix-sheet hint-sheet af-no-sheet av-menu" aria-describedby={undefined}>
          <header className="fx-head">
            <DialogTitle className="fx-title">{reopen ? t("al.reopenVerse") + " · " + verseTitle : reviewing ? t("av.reviewRef").replace("{ref}", verseTitle) : t("af.noSheetTitle")}</DialogTitle>
          </header>
          <div className="fx-body af-no-sheet__body">
            {reopen && !canEditMine && <p>{t("al.reopenHint")}</p>}
            {canEditMine && (
              <button type="button" className="af-opt" onClick={() => {
                setNoSheet(false);
                startProposal(true, undefined, true);
              }}>
                <Link2 size={20} aria-hidden />
                <b>{t("al.editMine")}</b>
                <span>{t("al.editMineHint")}</span>
              </button>
            )}
            <button
              type="button"
              className="af-opt"
              onClick={() => {
                setNoSheet(false);
                startObjection();
              }}
            >
              <MessageSquare size={20} aria-hidden />
              <b>{t("av.issue")}</b>
              <span>{t("av.issueHint")}</span>
            </button>
            {!canEditMine && <button
              type="button"
              className="af-opt"
              onClick={() => {
                setNoSheet(false);
                startProposal(shared);
              }}
            >
              <Link2 size={20} aria-hidden />
              <b>{t("av.proposeLinks")}</b>
              <span>{t("av.linkHint")}</span>
            </button>}
            {/* What is wrong may be the text, not the boxes: the same door as aligning (design, decision 4). */}
            <button
              type="button"
              className="af-opt"
              onClick={() => {
                setNoSheet(false);
                beginFix(Boolean(reviewing));
              }}
            >
              <BookOpen size={20} aria-hidden />
              <b>{t(reviewing ? "av.draftIssue" : "ao.changeDraft")}</b>
              <span>{t(reviewing && !fixHere ? "av.draftHint" : "de.doorHint").replace("{n}", String(thresholds.minAgree))}</span>
            </button>
          </div>
        </DialogContent>
      </Dialog>
      {shared && data && canClose ? (
        <Dialog open={awayOpen} onOpenChange={setAwayOpen}>
          <DialogContent className="fix-sheet hint-sheet al-away-sheet" aria-describedby="al-away-said">
            <header className="fx-head">
              <DialogTitle className="fx-title">{t("al.awayTitle")}</DialogTitle>
            </header>
            <div className="fx-body">
              <p id="al-away-said" className="af-hint">
                {t("al.awaySaid").replace("{n}", String(thresholds.minAgree))}
              </p>
              <ul className="al-away">
                {(seated ?? []).filter((login) => login !== me).map((login) => {
                  const until = awayOf(login);
                  return (
                    <li key={login} className="al-away__person">
                      <p className="al-away__name">{nameOf(login)}</p>
                      <p className="al-away__state">
                        {until ? t("al.awayUntil").replace("{date}", until.toLocaleDateString(language, { weekday: "long", day: "numeric", month: "long" })) : t("al.awayHere")}
                      </p>
                      <div className="al-away__ways">
                        {until ? (
                          <Button type="button" variant="outline" disabled={saving || awayReading} onClick={() => void markAway(login, 0)}>
                            {t("al.awayBack")}
                          </Button>
                        ) : (
                          AWAY_DAYS.map((days) => (
                            <Button key={days} type="button" variant="outline" disabled={saving || awayReading} onClick={() => void markAway(login, days)}>
                              {t(days === 7 ? "al.awayWeek" : days === 14 ? "al.awayTwoWeeks" : "al.awayDays").replace("{n}", String(days))}
                            </Button>
                          ))
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {(seated ?? []).filter((login) => login !== me).length === 0 ? <p className="af-hint">{t("al.awayNobody")}</p> : null}
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
      {/* Why, asked when the proposal is sent (#278): first the words are moved, with the boxes in view. */}
      {proposing && verse ? (
        <Dialog open={whyOpen} onOpenChange={setWhyOpen}>
          <DialogContent className="fix-sheet hint-sheet al-why-sheet" aria-describedby={undefined}>
            <header className="fx-head">
              <DialogTitle className="fx-title">{t(proposing.replaces ? "al.updateProposal" : proposing.whyOptional ? "al.whySheetTitle" : "al.whatChange")}</DialogTitle>
            </header>
            <div className="fx-body al-why-sheet__body">
              <label className="af-field">
                <span>{t(proposing.whyOptional ? "al.whyLabel" : "al.whatChange")}</span>
                <textarea disabled={saving} value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
              </label>
              {proposing.replaces && <p className="af-hint">{t("al.revisionHint")}</p>}
              {/* Sending failed: said here, where the person is, not behind the sheet. */}
              {error ? (
                <p className="ws-error" role="alert">
                  {error}
                </p>
              ) : null}
              <Button type="button" size="lg" disabled={saving || (!note.trim() && !proposing.whyOptional)} onClick={() => void sendDecision("proposal")}>
                {saving ? t("al.sending") : t(proposing.replaces ? "al.updateProposal" : "al.sendProposal")}
              </Button>
              <button type="button" className="af-back" onClick={() => setWhyOpen(false)}>
                <ChevronLeft size={16} aria-hidden /> {t("al.backToBoxes")}
              </button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
      <ConfirmDialog
        open={restartOpen}
        title={t("al.restartTitle").replace("{ref}", data && verse ? `${data.book} ${data.chapter}:${spanLabel(verse)}` : "")}
        text={t("al.restartBody")}
        yes={t("al.restartYes")}
        no={t("al.cancel")}
        safe
        onYes={() => {
          setRestartOpen(false);
          change([]);
        }}
        onNo={() => setRestartOpen(false)}
        onDismiss={() => setRestartOpen(false)}
      />
      <ConfirmDialog
        open={withdrawAsk}
        title={t("de.withdrawTitle")}
        text={t("de.withdrawBody")}
        yes={t("de.withdrawYes")}
        no={t("al.cancel")}
        safe
        onYes={() => void withdrawFix()}
        onNo={() => setWithdrawAsk(false)}
        onDismiss={() => setWithdrawAsk(false)}
      />
      {/* Somebody else saved this verse while it was aligned here: nothing was written over theirs. Keeping theirs is
          the plain way on; proposing this one opens the team's decision between the two. */}
      <ConfirmDialog
        open={Boolean(clash)}
        title={clash?.who ? t("al.clashTitle").replace("{who}", nameOf(clash.who)) : t("al.clashTitleAnon")}
        text={t("al.clashBody")}
        yes={clash?.who ? t("al.clashKeep").replace("{who}", nameOf(clash.who)) : t("al.clashKeepAnon")}
        no={t("al.clashPropose")}
        onYes={() => void keepTheirs()}
        onNo={() => void proposeMine()}
        onDismiss={() => setClash(null)}
      />
      {session && data && verse && (sheet || pane === "chapter") && (
        <AlignmentStudy fromSummary={atSummary} session={session} data={data} verse={verse} groups={groups} pkg={pkg} ctx={ctx}
          workspace={workspace} history={savedHistory} boxWords={inspectedBox?.targetTokenIndices.map(i => verse.original[i]!)} wordIndex={sheet?.refIndex} alternative={sheet?.alternative}
          onClose={() => { setSheet(null); setPane("align"); }}
          onSeparate={sheet && !sheet.alternative && !fixing && !askingFix && editable && !saving && !pendingCopy && sheetBox && sheetBox.targetTokens.length > 1 && sheetBox.groupIndex !== null ? () => separateWord(sheet.boxId, sheet.refIndex) : undefined}
        />
      )}
      {!atSummary && <>
      {inComparison ? <header className="ac-header">
        <div><h1>{t("alignCompare.title")}</h1><p>{verseTitle} · {resource}</p></div>
        <div ref={setCompareHeader}/>
      </header> : <ToolHeader
        title={teamPage ? chapterTitle : aligning || reviewPage ? verseTitle : toolHeading(ctx, language, title).title}
        // With the chapter open over the tool, back closes the chapter: it left the tool, and what was being
        // aligned with it.
        onBack={() => (pane === "chapter" ? setPane("align") : data && verse && !error && !stepDone ? void returnToSummary() : void leave())}
        // The passage, and under it the task with how far along: the line said the step and the task, «Alinear ·
        // Alinear TPS», the same twice.
        meta={proposing && data ? t(proposing.editOwn ? "al.editMine" : proposing.replaces ? "al.editProposal" : "al.proposingTitle") + " · " + data.resource.toUpperCase() : teamPage ? teamTitle : reviewingQuestion || answeredPage || reviewing ? reviewLabel : aligning ? [taskLabel || toolHeading(ctx, language, title).where, ctx?.phaseName && localizeName(ctx.phaseName, language)].filter(Boolean).join(" · ") : [
          taskLabel || toolHeading(ctx, language, title).where,
          // The shared step mixes aligning and reviewing: «terminados» counted the verses that came aligned (#275).
          data ? (mode === "alinear" && !shared ? t("al.metaDone").replace("{a}", String(doneCount)) : t("al.metaAgreed").replace("{a}", String(summary?.agreed ?? 0))).replace("{b}", String(data.verses.length)) : "",
          data && mode === "revisar" && toAnswer ? t("al.toAnswerShort").replace("{n}", String(toAnswer)) : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        more={
          data && verse && session
            ? [
                ...(showMeeting ? [{ id: "round", label: t("round.aria"), onSelect: () => setRoundOpen(true) }] : []),
                ...(reviewPage ? [{ id: "back", label: t("ah.leave"), onSelect: () => void leave() }] : []),
                ...(canSuggestDraft && !saving && !readingBusy ? [{ id: "fix", label: t("ao.changeDraft"), onSelect: openFix }] : []),
                ...(aligning && !proposing ? [
                  { id: "leave", label: t("ah.leave"), onSelect: () => void leave() },
                  ...(!reading ? [{ id: "bank", label: t("al.bankTexts"), pressed: bankOptions, onSelect: () => { setBankOptions(!bankOptions); setBankText("draft"); } }] : []),
                  ...(dirty[verse.verse] ? [{id: "save", label: t("al.saveShort"), onSelect: () => void saveVerse()}] : []),
                ] : []),
                ...chapterActions,
                // Emptying every box was an eraser icon in the bar, one touch away and without a word (problem 8).
                ...(editable && !watching && !saving && !pendingCopy && current.length ? [{ id: "restart", label: t("al.restart"), hint: t("al.restartHint"), onSelect: () => setRestartOpen(true) }] : []),
              ]
            : []
        }
        info={said.purpose ? { label: t("af.aboutTask"), onOpen: () => setAboutOpen(true) } : undefined}
      />}
      </>}
      <div className="step-ask-bar">
        {/* What the step is for, how it is done and the team's rules: a welcome the first time, then «ⓘ» in the header.
            Folded over the work, it scrolled inside its own height and pushed the verse down. */}
        <StepAsk
          session={session}
          ctx={ctx}
          intro={false}
          label={said.purpose ? t("af.aboutTask") : undefined}
          open={said.purpose ? aboutOpen : undefined}
          onOpenChange={said.purpose ? setAboutOpen : undefined}
          trigger={!atSummary && !said.purpose}
        />
      </div>
      {ctx ? (
        <Dialog open={introOpen} onOpenChange={setIntroOpen}>
          <DialogContent className="fix-sheet hint-sheet af-article-sheet" aria-label={t("sa.intro")}>
            <header className="fx-head">
              <DialogTitle className="fx-title">{t("sa.intro")}</DialogTitle>
            </header>
            <div className="fx-body af-article-read">{introOpen ? <PassageIntroText session={session} ctx={ctx} /> : null}</div>
          </DialogContent>
        </Dialog>
      ) : null}
      {/* «Alinear» has an index of animated guides; «Revisar», a walk through the first verse (see `tuningGuides.tsx`). */}
      {data && verse ? (
        <AligningGuide
          ready={!busy && !sheet && !proposing && !current.length && pane === "align" && !fixing && !listOpen && !jumpOpen && !noSheet && !teamPage}
          state={{
            mode,
            res: data.resource === "tps" ? "TPS" : "TPL",
            orig: origName,
            originalRtl: data.originalRtl,
            onScreen: `${editable && mode === "alinear"}|${allAligned && !shared && !stepDone}`,
            ...(ctx?.stepId ? { quietKey: taskGuideKeys(ctx.taskId, ctx.stepId).quiet } : {}),
            ...(said.purpose ? { purposeKey: `purpose:${ctx?.taskId ?? ""}:${ctx?.stepId ?? ""}`, purposeLegacyKey: `taller-af-welcome:${ctx?.taskId ?? ""}:${ctx?.stepId ?? ""}` } : {}),
            ready: readyToReview,
            answered: Boolean(mine),
            proposing: Boolean(proposing),
            objecting,
            minAgree: thresholds.minAgree,
            twoAnswers: shared,
            reviewPage: reviewing,
          }}
        />
      ) : null}
      {!atSummary && <>
      {data && said.purpose ? (
        // The first time this person opens this step: what it is for, as the first step of its guide.
        <GuidePurpose id={`${ctx?.taskId ?? ""}:${ctx?.stepId ?? ""}`} purpose={said.purpose} title={t("af.welcomeTitle")} legacyKey={`taller-af-welcome:${ctx?.taskId ?? ""}:${ctx?.stepId ?? ""}`} />
      ) : null}

      {error && !atSummary ? (
        <Alert variant="destructive" className="al-load-alert">
          <AlertDescription><span>{error}</span>{!data && ctx && session?.token && !busy && (
            <Button type="button" variant="outline" onClick={() => void load()}>{t("se.retry")}</Button>
          )}</AlertDescription>
        </Alert>
      ) : null}
      {busy ? <LoadingState shape={listOpen ? "list" : "tool"} label={t("al.loading")} /> : null}

      {(shared || mode === "revisar") && summary && data && !atSummary ? (
        showMeeting ? (
          <Dialog open={roundOpen} onOpenChange={setRoundOpen}>
            <DialogContent className="fix-sheet hint-sheet" aria-describedby={undefined}>
              <DialogTitle className="fx-title">{t("round.aria")}</DialogTitle>
              {roundPanel}
              <Button variant="outline" onClick={() => setRoundOpen(false)}>{t("tv.close")}</Button>
            </DialogContent>
          </Dialog>
        ) : !chapterStatus ? roundPanel : null
      ) : null}

      {data?.titleLeftOut && pane === "align" ? <p className="af-hint al-joined">{t("al.titleLeftOut")}</p> : null}
      {data && pane === "align" && shared && ended && !watching && arrival ? (
        // Boceto v2, screen 15: it arrived while waiting, without reloading.
        <section className="al-end" role="status" aria-live="polite">
          <PeopleLine people={herePeople} refLabel={`${data.book} ${data.chapter}`} onOpen={() => setHereOpen(true)} />
          {arrival.kind === "review" || arrival.kind === "fix" ? (
            <span className="al-end__check" aria-hidden>
              ✓
            </span>
          ) : null}
          <h2 className="al-end__title">
            {t(arrival.kind === "talk" ? "al.liveArrivedTalk" : arrival.kind === "fix" ? "al.liveArrivedFix" : arrival.kind === "review" ? (arrivedHere(arrival.v) ? "al.liveArrivedCheck" : "al.liveArrivedReview") : "al.liveArrivedAlign").replace("{ref}", refOf(arrival.v.verse))}
          </h2>
          {arrival.kind === "talk" ? null : (
            <p className="al-end__text">
              {arrival.kind === "fix"
                ? t("al.liveArrivedFixBy").replace("{who}", nameOf(fixOf(arrival.v) ? currentVersion(fixOf(arrival.v)!).by : ""))
                : arrival.kind === "review"
                ? arrivedHere(arrival.v) || !authorsOf(arrival.v).length
                  ? t("al.liveArrivedCheckText")
                  : t("al.liveArrivedReviewBy").replace("{who}", authorsOf(arrival.v).map(nameOf).join(", "))
                : t("al.liveArrivedAlignText")}
            </p>
          )}
          <div className="al-end__ways">
            <Button type="button" size="lg" onClick={() => void askNext()} disabled={dealing}>
              {t(arrival.kind === "talk" ? "al.liveGoTalk" : (arrival.kind === "review" || arrival.kind === "fix") ? (arrivedHere(arrival.v) ? "al.liveGoCheck" : "al.liveGoReview") : "al.liveGoAlign").replace("{ref}", refOf(arrival.v.verse))}
            </Button>
            <button type="button" className="af-link" disabled={switchingLocked} onClick={() => void returnToSummary()}>
              {t("al.seeSummary")}
            </button>
          </div>
        </section>
      ) : null}
      {data && pane === "align" && shared && ended && !watching && !arrival ? (
        // Nothing was dealt. Never an empty verse: why, and the way out (Abel: «nada por ahora» and «capítulo listo» are
        // two different screens).
        <section className="al-end" role="status" aria-live="polite">
          <PeopleLine people={herePeople} refLabel={`${data.book} ${data.chapter}`} onOpen={() => setHereOpen(true)} />
          <h2 className="al-end__title">{ended === "away" ? t("al.endAwayTitle") : ended === "chapterDone" ? t("al.endChapterTitle").replace("{ref}", `${data.book} ${data.chapter}`) : t("al.endNothingTitle")}</h2>
          <p className="al-end__text">
            {ended === "away"
              ? awayOf(me)
                ? t("al.endAway").replace("{date}", awayOf(me)!.toLocaleDateString(language, { weekday: "long", day: "numeric", month: "long" }))
                : t("al.dealing")
              : ended === "chapterDone"
                ? t("al.endChapter")
                : t("al.endNothing")}
          </p>
          <div className="al-end__ways">
            {ended === "away" ? (
              <Button type="button" size="lg" onClick={() => void comeBack()} disabled={saving || dealing}>
                {t("al.comeBack")}
              </Button>
            ) : (
              <Button type="button" size="lg" onClick={onClose}>
                {t("al.endLeave")}
              </Button>
            )}
            {ended === "nothing" ? (
              <Button type="button" variant="outline" size="lg" onClick={() => void askNext()} disabled={dealing}>
                {dealing ? t("al.dealing") : t("al.askAgain")}
              </Button>
            ) : null}
            <button type="button" className="af-link" disabled={switchingLocked} onClick={() => void returnToSummary()}>
              {t("al.seeVerses")}
            </button>
          </div>
        </section>
      ) : null}
      {data && pane === "align" && watching && watchedVerse ? (
        // Boceto v2, screen 14: watching somebody align, read only. Their own verse waits as it was.
        <WatchView
          title={t("al.liveWatchTitle").replace("{who}", watchedName).replace("{ref}", refOf(watching.verse))}
          state={watchState}
          said={t(
            watchState === "done" ? "al.liveWatchDone" : watchState === "left" ? "al.liveWatchLeft" : watchState === "other" ? "al.liveWatchOther" : watchState === "saved" ? "al.liveWatchSaved" : "al.liveWatchLead",
          )
            .replace("{who}", watchedName)
            .replace("{ref}", refOf(watching.verse))}
          original={watchedVerse.original}
          draft={watchedVerse.draft}
          groups={watchGroups}
          rtl={data.originalRtl}
          fresh={watchFresh}
          freshSaid={t("al.liveWatchFresh").replace("{who}", watchedName)}
          origLabel={`${origLabel} · ${refOf(watching.verse)}`}
          backLabel={backLabel}
          writeLabel={t("al.talkWriteTo").replace("{who}", watchedName)}
          onBack={stopWatching}
          onWrite={() => {
            setSayError("");
            setSayOpen(true);
          }}
        />
      ) : null}
      {data && verse && !(shared && ended) && !watching ? (
        <>
          {shared ? <PeopleLine people={herePeople} refLabel={`${data.book} ${data.chapter}`} onOpen={() => setHereOpen(true)} /> : null}
          <div className="al-worknav">
            {!proposing && <button type="button" onClick={() => inComparison ? setCompareOpen(false) : void returnToSummary()} disabled={switchingLocked} aria-description={inComparison ? undefined : summaryHint}><ChevronLeft size={18} aria-hidden />{inComparison ? t("alignCompare.back") : summaryLink}</button>}
            <button type="button" onClick={() => setPane("chapter")} disabled={readingBusy}><BookOpen size={19} aria-hidden />{t("al.seeContext")}</button>
            {proposing ? <button type="button" onClick={cancelProposal} disabled={saving}><X size={18} aria-hidden />{t(proposing.editOwn ? "al.cancel" : "al.cancelProposal")}</button> : null}
          </div>
          {archive && !watching && !ended && (
            <details className="av-archive">
              <summary>{t("av.outdated")}</summary>
              <TeamMessages label={t("av.teamAnswers")} messages={talkMessages(archive, decisions).map((m,i) => ({
                key: String(i), who: nameOf(m.by), at: m.at, note: m.note,
              }))} />
              {canDiscuss && <button type="button" className="af-link" disabled={saving || readingBusy} onClick={() => startProposal(true)}>{t("av.updateLinks")}</button>}
            </details>
          )}
          {aligning || reviewPage ? null : shared ? (
            // Where the verse is, and what there is to do in it: one line each. The sixteen tabs invited to choose, and
            // choosing is not the way here (it still is, from the list, for whoever needs it).
            <div className="al-where" data-guide="al-verses" data-asking={asking ? "true" : undefined}>
              <button type="button" className="al-where__list" disabled={switchingLocked} onClick={() => setJumpOpen(true)} aria-haspopup="dialog">
                {t("al.verseOf").replace("{ref}", `${bookLabel(data.book, language)} ${data.chapter}:${spanLabel(verse)}`).replace("{i}", String(position + 1)).replace("{total}", String(data.verses.length))}
              </button>
              <p className="al-turn" data-turn={turnOf(verse).id} role="status" hidden={proposing?.whyOptional ? true : undefined}>
                {turnOf(verse).text}
              </p>
            </div>
          ) : (
          <nav className="al-verses" aria-label={t("al.versesNav")} data-guide="al-verses">
            {data.verses.map((v, i) => {
              const state = verseState(v);
              return (
                <button
                  key={v.verse}
                  type="button"
                  className="al-verse-tab"
                  data-current={i === position ? "true" : undefined}
                  data-state={state.id}
                  data-dirty={dirty[v.verse] ? "true" : undefined}
                  data-open-point={openAhead.verses.has(v.verse) ? "true" : undefined}
                  disabled={switchingLocked}
                  onClick={() => void goTo(i)}
                  aria-label={`${t("al.verseTab").replace("{n}", spanLabel(v)).replace("{state}", state.label)}${openAhead.verses.has(v.verse) ? t("al.openPointSuffix") : ""}${dirty[v.verse] ? t("al.unsavedSuffix") : ""}`}
                  aria-current={i === position ? "true" : undefined}
                >
                  <span>{spanLabel(v)}</span>
                  <span className="al-verse-tab__mark" aria-hidden>
                    {state.mark}
                  </span>
                </button>
              );
            })}
          </nav>
          )}

          {asking && !reviewPage && !aligning ? (
            // One question, as the title (boceto v2, screens 3 and 7): whatever the verse, it is asked the same way.
            <>
            {/* E6: the correction was answered first; now its alignment, the second of two questions. */}
            {fixLive && !mineFix && reviewingHere && !proposing?.whyOptional ? <p className="af-lbl de-step al-ask-step">{t("de.step2")}</p> : null}
            <h2 className="al-ask" data-guide="al-question">
              {/* Proposing, the title says what to do now: the question waits for the boxes (#278). */}
              {proposing?.whyOptional ? t("al.moveHint") : question}
            </h2>
            </>
          ) : null}

          {mode === "alinear" && !fixLive && !archive && !projected && textChanged(verse) ? (
            <p className="af-stale" role="status">
              {t("al.textChanged")}
            </p>
          ) : null}

          {openAhead.verses.has(verse.verse) ? (
            <p className="af-hint al-open-point" role="status">
              {t("al.openPoint").replace("{task}", localizeName(openAhead.task, language))}
            </p>
          ) : null}

          {saysHere.map((d) => (
            // «Escribirle a …» from watching: one line over the boxes, no window over them and no sound.
            <div key={`${d.reviewer}|${d.timestamp}`} className="al-said" role="status">
              <p className="al-said__who">{t("al.liveSaid").replace("{who}", nameOf(d.reviewer)).replace("{ref}", refOf(verse.verse))}</p>
              <p className="al-said__text">{d.note}</p>
              <button type="button" className="af-link" onClick={() => sawSaid(`${d.reviewer}|${d.timestamp}`)}>
                {t("al.liveSaidOk")}
              </button>
            </div>
          ))}

          {!draftReview && talkHere && talkTally && !proposing ? (
            <div className={comparingTeam ? "av-discussion" : undefined} key={talkHere.id + String(inComparison)} data-comparing={inComparison || undefined}>
            {comparingTeam && !inComparison && (
              <header className="av-intro">
                <h2>{verseTitle}</h2>
                <span>{t(talkTally.decided ? "al.listAgreed" : "av.talking")}</span>
                {visibleOptions.filter(o => o.holds.length).map(o => (
                  <p key={o.choice}><MessageSquare size={18} aria-hidden />
                    {t(o.holds.length === 1 ? "al.optionHoldOne" : "al.optionHoldMany").replace("{who}", o.holds.map(nameOf).join(", "))}
                    {" "}{o.choice === "current" ? t("av.onCurrent") : t("av.onProposal").replace("{who}", nameOf(o.by))}
                  </p>
                ))}
              </header>
            )}
            {!inComparison && !!retired.length && <p className="ac-retired" role="status">
              {t("alignCompare.retired").replace("{who}", new Intl.ListFormat(language).format(retired.map(o => nameOf(o.by)))).replace("{res}", resource)}
            </p>}
            {!inComparison && (comparing || classicPair) && (proposalCount > 0 || pair) && (
              <div className="ac-launch">
                {proposalCount > 0 && <div className="ac-offer">
                  <div className="ac-authors">
                    {proposalCount === 1 && <span className="ac-avatar" aria-hidden>{Array.from(proposalAuthors[0]!.replace(/^@/, ""))[0]?.toUpperCase()}</span>}
                    <div>
                      <strong>{t(proposalCount === 1 ? "alignCompare.one" : "alignCompare.count").replace("{n}",String(proposalCount))}</strong>
                      <span>{authorList}</span>
                    </div>
                  </div>
                  <button type="button" data-proposal="links" onClick={()=>setCompareOpen(true)}>
                    <Columns2 size={18} aria-hidden/>{t("alignCompare.compare")}
                  </button>
                </div>}
                {visibleOptions.filter(o => o.history?.length && !sameLogin(o.by)).map(o =>
                  <p className="af-hint" key={o.choice}>{t("al.revisionBy").replace("{who}",nameOf(o.by))}</p>)}
                {ownOptions.length === 1 && canDiscuss && !talkTally.decided && !talkStale(talkHere, verse) &&
                  <button type="button" className="ac-draft-link" disabled={saving || readingBusy} onClick={() => editProposal(ownOptions[0]!.choice)}>
                    {t("al.editProposal")}<ChevronRight size={18} aria-hidden/>
                  </button>}
                {pair && <button type="button" className="ac-draft-link" onClick={()=>setPairTab("draft")}>
                  {t("av.viewDraft")} · {resource}<ChevronRight size={18} aria-hidden/>
                </button>}
              </div>
            )}
            {!inComparison && study && (comparing || classicPair || reopened) && (
              <AlignmentCompare verse={verse} rtl={data.originalRtl} originalLabel={data.originalLabel}
                study={study} resource={resource} onInspect={inspectOriginal}
                currentView={{reading:readingCurrent, onChange:setReadingCurrent}}
                sides={[{id:"current", name:reopened && reviewers ? t("al.optionAuthor").replace("{who}", reviewers) : t("al.optionCurrent"), groups:current,
                  footer: !talkTally.decided && !objecting && draftAction,
                }]}/>
            )}
            {inComparison && study && (
              <AlignmentOptions study={study} resource={resource} header={compareHeader} affected={pair?.affected} fixLine={pendingWording} approved={projected?.change} verseLabel={verseTitle} initial={compared} onPair={setCompared}
                onFix={()=>setPairTab("draft")} onComment={(choice,text)=>answerTalk("revise",text,undefined,choice)} originalLabel={data.originalLabel} onInspect={inspectOriginal} comparisonOnly={!!classicPair} options={classicPair ?? visibleOptions.map(option => ({
                  ...option,
                  ...proposalMessage(option.choice),
                  history: option.history?.map(v => ({
                    ...v, ...proposalMessage(v.choice),
                    comments: discussionMessages.filter(m => m.alignmentCommentOn === v.choice || (m.alignmentVote?.choice === v.choice && m.alignmentVote.hold))
                      .map(m => ({who:nameOf(m.by), at:m.at, key:m.at+"-"+m.by, note:m.note})),
                  })),
                  comments: discussionMessages.filter(m=>m.alignmentCommentOn===option.choice).map(m=>({
                    who:nameOf(m.by), at:m.at, key:m.at+"-"+m.by, note:m.note,
                  })),
                  requests: discussionMessages.filter(m => m.alignmentVote?.hold && m.alignmentVote.choice === option.choice).reverse(),
                }))} verse={verse} rtl={data.originalRtl} nameOf={nameOf} me={me}
                busy={saving || !canDiscuss || readingBusy || !!talkTally.decided || talkStale(talkHere, verse)}
                onVote={(choice, hold, why) => answerTalk("revise", why, {choice, hold})}
                historicalVerse={projected ? {...verse, draft:tokensFromText(flatText(projected.change.oldText), "")} : undefined}
                onEdit={editProposal}
                onPropose={() => startProposal(true, talkHere.id)}
                draftAction={!talkTally.decided && draftAction}
              />
            )}
            <TalkInVerse
              blockVotes={pair?.blocked} discussionOnly={comparing} commentDisabled={readingBusy || talkStale(talkHere, verse)}
              key={talkHere.id}
              refLabel={verseTitle}
              kind={talkHere.kind}
              who={nameOf(talkHere.by)}
              aligner={(talkHere.aligners ?? []).map(nameOf).join(", ")}
              role={talkRole}
              waitsOnMe={!stepDone && waitsOn(talkTally, talkHere, me, { coordinates })}
              changes={!classicPair && talkHere.kind === "proposal" ? alignmentChanges(linksOf(verse), talkHere.proposed ?? [], draftOf(verse)) : []}
              messages={discussionMessages.filter(m => {
                const original = m.by === talkHere.by && m.at === talkHere.createdAt && m.note === talkHere.note.trim();
                if (superseded.has(m.alignmentCommentOn ?? m.alignmentVote?.choice ?? (original ? "theirs" : ""))) return false;
                if (!inComparison) return !comparing || !!m.note;
                if (!m.note && comparing) return false;
                const explanation = m.alignmentVote?.groups ? m.alignmentVote.choice
                  : original ? "theirs" : undefined;
                const choice = m.alignmentCommentOn ?? explanation;
                return !choice || !(classicPair ?? visibleOptions).some(o => o.choice === choice);
              }).map((m) => {
                const target = talkTally.options?.find(o => o.choice === m.alignmentCommentOn);
                const stance = target && (target.choice === "current" ? t("al.optionCurrent") : t("al.optionBy").replace("{who}", nameOf(target.by)));
                const side = m.alignmentVote?.hold ? t("al.requested") : m.stance ? t(m.stance === "theirs" ? "al.talkStanceTheirs" : "al.talkStanceCurrent").replace("{who}", nameOf(talkHere.by)) : "";
                return { who: nameOf(m.by), at: m.at, stance, note: [side, m.note].filter(Boolean).join(" "), key: `${m.by}-${m.at}` };
              })}
              firstName={talkTally.alignersSpoke ? undefined : talkTally.aligners.map(nameOf).join(", ")}
              late={talkTally.late}
              mine={talkMine}
              busy={saving || !canDiscuss || !!talkTally.decided}
              error={talkError}
              onAnswer={(status, text) => answerTalk(status, text)}
            />
            </div>
          ) : null}

          {openHere.length ? (
            <section className="al-talk" role="status" aria-label={t("al.talkTitle")}>
              <p className="al-talk__title">{t("al.talkTitle")}</p>
              <ul>
                {openHere.map((p) => (
                  <li key={p.id}>
                    <p className="al-talk__who">{t(p.kind === "proposal" ? "al.talkProposal" : "al.talkObjection").replace("{by}", nameOf(p.by))}</p>
                    {p.note ? <p className="al-talk__note">«{p.note}»</p> : null}
                    {p.issue ? (
                      <a className="btn al-talk__go" data-variant="outline" data-size="sm" href={`#/mis-tareas/${p.issue}`}>
                        {t("al.talkOpen")}
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
              {mode === "alinear" ? <p className="ws-meta">{t("al.talkHow")}</p> : null}
            </section>
          ) : null}

          {fixHere && fixVersion && !askingFix && !pair ? (
            <p className={fixLive ? "af-hint de-line" : "af-stale de-line"} role="status">
              {fixLive ? (mineFix ? t("de.mine").replace("{change}", fixLine) : t("de.theirs").replace("{who}", nameOf(fixVersion.by)).replace("{change}", fixLine)) : t(mineFix ? "de.stale" : "de.staleTheirs")}{" "}
              {mineFix ? (
                <button type="button" className="af-link" onClick={openFix} disabled={saving}>
                  {t("de.seeOrChange")}
                </button>
              ) : fixLive ? (
                <button type="button" className="af-link" onClick={() => setSeeingFix(true)}>
                  {t("de.seeIt")}
                </button>
              ) : null}
            </p>
          ) : null}
          {fixHere && fixLive && !askingFix && fixTally && fixTally.against.length + fixTally.doubts.length ? (
            // Why somebody prefers the text as it was is read here, by whoever made it and the team (E7). Not before
            // answering: what the others said waits for one's own answer, as in the review of the alignment.
            <ul className="de-against">
              {fixTally.against.map((a) => (
                <li key={a.by}>{(a.note ? t("de.againstSaid").replace("{note}", a.note) : t("de.againstBare")).replace("{who}", nameOf(a.by))}</li>
              ))}
              {fixTally.doubts.map((a) => (
                <li key={a.by}>{t("de.doubtSaid").replace("{note}", a.note).replace("{who}", nameOf(a.by))}</li>
              ))}
            </ul>
          ) : null}

          {reviewingQuestion && study ? (
            <section className="av-discussion" data-comparing="true">
              <AlignmentCompare key={"ask-" + verse.verse} verse={verse} rtl={data.originalRtl} originalLabel={data.originalLabel}
                study={study} resource={resource} onInspect={inspectOriginal}
                sides={[{id:"current", name:t("ao.current"), groups:current}]}
                marking={{
                  busy:saving,
                  selected: indices => indices.some(i => objectWords.includes(originalKey(verse, i))),
                  toggle: indices => {
                    const words = indices.map(i => originalKey(verse, i));
                    setObjectWords(prev => words.every(w => prev.includes(w))
                      ? prev.filter(w => !words.includes(w)) : [...new Set([...prev, ...words])]);
                  },
                }} />
            </section>
          ) : answeredPage && study ? (
            <section className="av-discussion" data-comparing="true">
              <header className="av-intro av-agreed"><h2>{authoredByMe(verse) ? t("al.listOwn") : t("al.listAnswered")}</h2>{reopen}</header>
              <AlignmentCompare key={verse.verse} verse={verse} rtl={data.originalRtl} originalLabel={data.originalLabel}
                study={study} resource={resource} onInspect={inspectOriginal}
                sides={[{id:"current", name:t("ao.current"), groups:current}]}/>
              {mine && reviewMessages.length > 0 && <TeamMessages label={t("av.teamAnswers")} messages={reviewMessages} />}
              {decisionNotes}
            </section>
          ) : unclaimedPage ? (
            <section className="av-discussion av-unclaimed" key={verse.verse}>
              <header className="av-intro">
                <h2>{verseTitle}</h2>
                <span>{t(current.length ? "al.hubResume" : "al.listFree")}</span>
              </header>
              <AlignmentPreview verse={verse} groups={current} rtl={data.originalRtl} originalLabel={data.originalLabel}
                onInspect={inspectOriginal} author={t("al.optionCurrent") + " · " + resource} lastChange={<LastAlignmentChange history={savedHistory} />}>
                <div className="av-take">
                  <p>{t(current.length ? (complete ? "al.takeHintAligned" : "al.resumeHint") : "al.takeHint")}</p>
                  {draftAction}
                  <Button type="button" size="lg" onClick={() => void takeVerse()} disabled={saving} data-guide="al-take">
                    {saving ? t("al.saving") : t("al.alignThis")}
                  </Button>
                </div>
              </AlignmentPreview>
              {decisionNotes}
            </section>
          ) : agreedPage ? (
            <section className="av-discussion" key={verse.verse}>
              <header className="av-intro av-agreed">
                <h2>{verseTitle}</h2>
                <span>{t("al.listAgreed")}</span>
                {reopen}
              </header>
              <AlignmentPreview verse={verse} groups={current} rtl={data.originalRtl} lastChange={<LastAlignmentChange history={savedHistory} />} author={reviewers ? t("al.optionAuthor").replace("{who}", reviewers) : ""}
                originalLabel={data.originalLabel} onInspect={inspectOriginal} />
              {decisionNotes}
              {reviewMessages.length > 0 && <details className="av-agreed-details">
                <summary>
                  <MessageSquare size={18} aria-hidden />{t("av.teamAnswers")} ({reviewMessages.length})
                  <ChevronDown size={18} aria-hidden />
                </summary>
                <TeamMessages label={t("av.teamAnswers")} messages={reviewMessages} />
              </details>}
            </section>
          ) : askingFix && fixHere && fixVersion ? (
            <section className="av-discussion av-received" key={fixHere.id}>
              <CorrectionQuestion
                related={pairNotice} readOnly={mineFix || stepDone}
                paused={pausedForDraft}
                onEdit={shared && mineFix && canDiscuss ? openFix : undefined}
                canWithdraw={fixHere.by.trim().toLowerCase() === me}
                key={`${fixHere.id}:${correctionVersionHash(fixVersion.newText)}`}
                who={nameOf(fixVersion.by)}
                at={fixVersion.at}
                refLabel={verseTitle + " · " + t("alignCompare.draft").replace("{res}",resource)}
                adjusted={(fixHere.versions?.length ?? 0) > 0}
                before={fixVersion.oldText}
                now={fixVersion.newText}
                reasons={(fixVersion.reasons ?? []) as CorrectionReason[]}
                note={fixVersion.note ?? ""}
                original={study ? { label: origLabel, study, onInspect: inspectOriginal } : undefined}
                agreed={(fixTally?.agree ?? [fixVersion.by]).map(nameOf)}
                needed={thresholds.minAgree}
                mine={myFixStance}
                busy={saving}
                error={fixAnswerError}
                step={reviewingHere && !shared ? t("de.step1") : undefined}
                late={fixLateForMe ? t("de.lateForYou").replace("{n}", String(thresholds.minAgree)) : undefined}
                onAgree={() => void answerFix("approved")}
                onOtherWay={openFix}
                onPrefer={(why) => answerFix("rejected", why)}
                onDoubt={(doubt) => answerFix("revise", doubt)}
                cite={{ session, ctx, chapter: data.chapter, verse: verse.verse }}
              />
              <NoteReviewThread count={feedback.length}>
                <TeamMessages label={t("av.teamAnswers")} messages={feedback} />
              </NoteReviewThread>
              {!pausedForDraft && !pair && seeingFix && !asksMe(fixHere, decisions, me) ? (
                <button type="button" className="af-link de-back" onClick={() => setSeeingFix(false)}>
                  {backWord(t)}
                </button>
              ) : null}
            </section>
          ) : (
          <>
          {draft.available || draft.stale || draft.failed ? (
            <section className="al-local" role="status">
              <p>{t(draft.failed ? "al.localFailed" : draft.stale ? "al.localStale" : "al.localDraft")}</p>
              {draft.stale && <Button type="button" variant="outline" onClick={() => draft.download()}>{t("al.downloadCopy")}</Button>}
              {draft.available && <Button type="button" onClick={() => change(draft.recover())}>{t("al.localRecover")}</Button>}
              {!draft.failed && <Button type="button" variant="ghost" onClick={() => { if (window.confirm(t("al.confirmDiscard"))) draft.discard(); }}>{t("al.localDiscard")}</Button>}
            </section>
          ) : null}
          {!showingComparison && !pendingCopy && !reading && !objecting && !editable && (readyToReview || current.length) ? (
            reviewing ? null : viewBar
          ) : null}
          {reviewing && study ? (
            <div className="av-discussion" data-comparing="true">
              <AlignmentCompare key={verse.verse} verse={verse} rtl={data.originalRtl} originalLabel={data.originalLabel}
                study={study} resource={resource} onInspect={inspectOriginal} reviewActions={reviewActions}
                sides={[{id:"current", name:t("ao.current"), groups:current, footer:draftAction}]}/>
            </div>
          ) : showingComparison || pendingCopy ? null : reading && (editable || readyToReview || current.length) ? (
            aligning ? <div className="al-workspace">{readingPanel}{historyTools}</div> : readingPanel
          ) : editable || (!objecting && (readyToReview || current.length > 0)) ? (
            dnd
          ) : mode === "alinear" && !current.length && !readyToReview ? (
            // A verse nobody has aligned, before it is taken: there is no alignment to show yet, so it is simply read
            // (the draft, the original, the English), with nothing folded and nothing that looks like a warning.
            <section className="al-main al-unstarted" aria-label={`${data.book} ${data.chapter}:${verse.verse}`}>
              <div>
                <p className="af-lbl">
                  {t("af.draftLabel").replace("{res}", data.resource === "tps" ? "TPS" : "TPL")} · {data.book} {data.chapter}:{spanLabel(verse)}
                </p>
                <p className="al-unstarted__draft">{data.forms[verse.verse]?.lines ?? verse.text}</p>
              </div>
              <div>
                <p className="af-lbl">{origLabel}</p>
                <p className="af-orig" lang={data.originalRtl ? "hbo" : "grc"} dir={data.originalRtl ? "rtl" : "ltr"}>
                  <OriginalWords words={verse.original} onInspect={inspectOriginal} />
                </p>
              </div>
              {verse.reference ? (
                <div>
                  <p className="af-lbl">{data.referenceLabel}</p>
                  {readReference("al-unstarted__ref")}
                </div>
              ) : null}
              <p className="al-unstarted__hint" role="status">
                {ownerOf(verse) ? t("al.takenHint").replace("{who}", nameOf(ownerOf(verse))) : t(alignedAlready(current) ? "al.takeHintAligned" : "al.takeHint")}
              </p>
            </section>
          ) : (
            <ConversationReference key={talkHere?.id ?? "reading"} folded={Boolean(talkHere)}>
            <section className="al-main" aria-label={`${origLabel}, ${data.book} ${data.chapter}:${verse.verse}`} data-guide={talkHere && !objecting ? undefined : "al-read"}>
              <p className="af-lbl">
                {origLabel} · {data.book} {data.chapter}:{spanLabel(verse)}
              </p>
              {reference}
              <AlignmentBoxes
                original={verse.original}
                // No English gloss (Abel, 4-12): the word of the original is touched for its meaning.
                gloss={[]}
                onWord={(boxId, refIndex) => setSheet({ boxId, refIndex })}
                draft={verse.draft}
                groups={current}
                rtl={data.originalRtl}
              />
            </section>
            </ConversationReference>
          )}

          {showingComparison || (editable && !hasTools) ? null : editable ? (
            <section className="af-card al-tools" aria-label={t("al.toolsAria")}>
              {decisionNotes}
            </section>
          ) : (
            <section className="af-card" aria-label={t("al.yourAnswerAria")}>
              {mode === "revisar" && !shared && fixLive && !mineFix ? <p className="af-lbl de-step">{t("de.step2")}</p> : null}
              {decisionNotes}
              {/* One reason at a time: a verse nobody marked as finished is not answered yet, whatever else it lacks
                  (the words left to place are listed above the boxes). */}
              {!readyToReview ? (
                // On the aligning side an unstarted verse says what to do in its own card, above; here it is only a
                // verse somebody left half aligned.
                mode === "alinear" && !current.length ? null : mode !== "alinear" && finishedBefore(verse) && finishedBefore(verse).toLowerCase() !== me ? (
                  // Finished once and changed since: nobody is aligning it, so waiting is not enough.
                  <>
                    <p className="af-stale" role="status">
                      {t(alreadyTold(verse) ? "al.toldAligner" : "al.changedSince").replace("{who}", nameOf(finishedBefore(verse)))}
                    </p>
                    {alreadyTold(verse) ? null : (
                      <Button type="button" size="lg" onClick={() => void tellAligner()} disabled={saving} data-guide="al-tell">
                        {t("al.tellAligner").replace("{who}", nameOf(finishedBefore(verse)))}
                      </Button>
                    )}
                  </>
                ) : (
                  <p className="af-hint" role="status" data-guide={mode !== "alinear" ? "al-not-marked" : undefined}>
                    {mode !== "alinear" ? t("al.notMarked") : ownerOf(verse) ? t("al.takenHint").replace("{who}", nameOf(ownerOf(verse))) : t(complete ? "al.takeHintAligned" : "al.resumeHint")}
                  </p>
                )
              ) : !complete ? (
                <p className="af-stale" role="status">
                  {pendingWords === 1 ? t("al.notCompleteOne") : n("al.notCompleteMany", pendingWords)}
                </p>
              ) : null}
              {authoredByMe(verse) ? (
                <p className="af-hint" role="status" data-guide="al-own">
                  {t("al.authoredByMe")}
                </p>
              ) : null}
              {readyToReview && !shared && !reviewing ? (
                <p className="af-question" data-guide="al-question">
                  {t("al.question")}
                </p>
              ) : null}
              {mine && reviewAnswers.includes(mine) ? (
                <p className="af-mine">
                  {t("al.myAnswer").replace("{stance}", stanceLabel(mine.status))}
                  {mine.note ? ` · ${mine.note}` : ""}
                </p>
              ) : null}
              {tally?.stale.some((a) => a.reviewer.trim().toLowerCase() === me) ? (
                <p className="af-stale">{t("al.staleMine")}</p>
              ) : null}
              {/* In the shared step the others' «Sí» are not shown before one's own: it would push to copy it. */}
              {others.length && (!shared || mine) ? (
                <ul className="af-others">
                  {others.map((a) => (
                    <li key={`${a.reviewer}-${a.timestamp}`}>
                      <b>{nameOf(a.reviewer)}</b>: {stanceLabel(a.status)}
                      {a.note ? ` · ${a.note}` : ""}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          )}

          </>
          )}
          <div className="al-actionbar" hidden={inComparison || pendingCopy || (reading && readingBusy)} role="region" aria-label={t("al.actionsAria")} data-guide="al-actionbar" data-hand={editable && (selectedWords.length || selectedBoxes.length) ? "true" : undefined}>
            {reviewing || teamPage ? (
              <nav className="al-travel" data-guide="al-verses" aria-label={t("al.versesNav")}>
                <button type="button" disabled={switchingLocked || !position} onClick={() => void chooseVerse(position - 1)}><ChevronLeft size={19} aria-hidden />{t("af.prev")}</button>
                <button type="button" disabled={switchingLocked} onClick={() => setJumpOpen(true)} aria-haspopup="dialog">{countLabel(position + 1, data.verses.length)}{teamPage && <ChevronDown size={16} aria-hidden />}</button>
                <button type="button" disabled={switchingLocked} onClick={advanceVerse}>
                  {nextVerseLabel}<ChevronRight size={19} aria-hidden />
                </button>
              </nav>
            ) : editable && (selectedWords.length || selectedBoxes.length) ? (
              // The word in hand (boceto, «la palabra en la mano»): what it is, where it goes, and the way to put it
              // down. Said here and not over the boxes, where it scrolled out of sight with the box it was going to.
              <div className="al-hand" role="status" aria-live="polite">
                <p className="al-hand__said">
                  {selectedWords.length ? (
                    <>
                      <b className="al-hand__words">«{selectedWords.map((i) => verse.draft[i]?.surface ?? "").join(" ")}»</b>{" "}
                      {selectedWords.some(index => aligned[index])
                        ? t(selectedWords.length === 1 ? "al.handFromBox" : "al.handFromBoxes")
                        : selectedWords.length === 1
                          ? `${t("al.handOne")}${hintedWords.length ? ` ${t("al.guideHint").replace("{words}", hintedWords.join(", "))}` : ""}`
                          : t("al.handMany").replace("{n}", String(selectedWords.length))}
                    </>
                  ) : (
                    selectedBoxes.length === 1 ? t("al.boxChosen") : t("al.boxesChosen").replace("{n}", String(selectedBoxes.length))
                  )}
                </p>
                <div className="al-actionbar__row al-hand__ways">
                  {selectedBoxes.length >= 2 ? (
                    <Button type="button" onClick={join} data-guide="al-join">
                      {t("al.mergeBoxes")}
                    </Button>
                  ) : null}
                  {canSeparate ? (
                    <Button type="button" variant="outline" onClick={separate}>
                      {t("al.separate")}
                    </Button>
                  ) : null}
                  {canEmpty ? (
                    <Button type="button" variant="outline" onClick={emptyBoxes}>
                      {t(selectedBoxes.length === 1 ? "al.emptyBox" : "al.emptyBoxes")}
                    </Button>
                  ) : null}
                  {selectedWords.some(index => aligned[index]) ? (
                    <Button type="button" variant="outline" onClick={() => returnWords(selectedWords)}>
                      {t("al.giveBack")}
                    </Button>
                  ) : null}
                  <Button type="button" variant="ghost" onClick={clearSelection}>
                    {t(aligning ? "al.cancelSelection" : "al.putDown")}
                  </Button>
                </div>
              </div>
            ) : proposing?.editOwn ? (
              <div className="al-actionbar__note">
                {!canEditMine && !error && <p className="af-hint" role="status">{t("al.editMoved")}</p>}
                {canEditMine && !complete && <p className="af-hint">{t("al.editIncomplete")}</p>}
                <div className="al-actionbar__row">
                  <Button type="button" className="al-actionbar__main" disabled={saving || !canEditMine || !complete ||
                    alignmentFingerprint(verse.draft, current) === hashOf(verse)} onClick={() => void markDone()}>
                    {t(saving ? "al.saving" : "al.saveShort")}
                  </Button>
                </div>
              </div>
            ) : proposing ? (
              // Move first, then say why (#278): one row, with the boxes in view. Why is asked when it is sent.
              <div className="al-actionbar__note">
                {proposing.fromClash ? <p className="af-hint">{t("al.clashProposeHint")}</p> : null}
                <div className="al-actionbar__row al-actionbar__row--one">
                  <Button
                    type="button"
                    className="al-actionbar__main"
                    disabled={saving || (!!proposing.alternativeFor && !complete) || (!dirty[verse.verse] && !(baseVerse && proposing && !sameText(proposing.text, baseVerse.text)))}
                    aria-describedby={!dirty[verse.verse] && !(baseVerse && !sameText(proposing.text, baseVerse.text)) ? "al-send-why" : undefined}
                    onClick={() => {
                      // The sheet speaks only of this send: an older message stays out of it.
                      setError("");
                      setWhyOpen(true);
                    }}
                  >
                    {t("al.sendShort")}
                  </Button>
                </div>
                {proposing.alternativeFor && !complete ? <p className="af-hint">{t("al.finishLinks")}</p> : null}
                {!dirty[verse.verse] && !(baseVerse && !sameText(proposing.text, baseVerse.text)) ? (
                  <p className="af-hint al-cancel-why" id="al-send-why">
                    {t("al.changeToSend")}
                  </p>
                ) : null}
              </div>
            ) : shared && finished?.verse === verse.verse && !(finished.kind === "answered" && talkHere) ? (
              // A conversation opened live over an answer given here: the conversation says what is next, not the old line (#282).
              // Said, and the way on: the app does not jump by itself.
              <div className="al-actionbar__note al-done" role="status">
                <p className="al-done__said">
                  {finished.kind === "aligned"
                    ? t(thresholds.minAgree - 1 === 1 ? "al.doneAlignedOne" : "al.doneAligned").replace("{ref}", verseTitle).replace("{n}", String(thresholds.minAgree - 1))
                    : finished.kind === "answered"
                      ? shared && mine?.status === "approved"
                        ? (() => {
                            // A «Sí»: how many are left to review it (none: it is ready).
                            const left = leftToAgree(verse);
                            // «Ready» only when agreed: enough «Sí» with a «No del todo…» open is not.
                            if (left === 0 && !agreedIds.has(itemId(data.chapter, verse.verse))) return t("al.doneAnswered");
                            return left === 0
                              ? t("al.doneCheckedLast").replace("{ref}", verseTitle)
                              : t(left === 1 ? "al.doneCheckedOne" : "al.doneChecked").replace("{n}", String(left));
                          })()
                        : t("al.doneAnswered")
                      : talkDoneSaid(finished)}
                </p>
                <Button type="button" size="lg" variant="secondary" className="al-actionbar__main" onClick={advanceVerse} disabled={switchingLocked} data-guide="al-next">
                  {nextVerseLabel}
                </Button>
              </div>
            ) : shared && talkHere ? (
              // Talked over in the verse: its answers are there; the bar only offers the way on.
              <div className="al-actionbar__row">
                <div className="al-next-stack">
                  {nextVerseButton}
                </div>
              </div>
            ) : shared && mode === "alinear" && !mineToAlign(verse) ? (
              // Away from the dealt path (chosen from the list): the way on stays «Siguiente».
              <div className="al-actionbar__row">
                {ownerOf(verse) ? (
                  <Button type="button" variant="ghost" onClick={() => void takeVerse()} disabled={saving}>
                    {t("al.takeOver")}
                  </Button>
                ) : (
                  <Button type="button" variant="outline" onClick={() => void takeVerse()} disabled={saving} data-guide="al-take">
                    {saving ? t("al.saving") : t("al.alignThis")}
                  </Button>
                )}
                {nextVerseButton}
              </div>
            ) : mode === "alinear" && !mineToAlign(verse) ? (
              <div className="al-actionbar__row">
                {ownerOf(verse) && !readyToReview ? (
                  <>
                    <span className="al-actionbar__flag">{t("al.takenBy").replace("{who}", nameOf(ownerOf(verse)))}</span>
                    {/* Nobody is left waiting for a verse somebody took and did not finish. */}
                    <Button type="button" variant="ghost" onClick={() => void takeVerse()} disabled={saving}>
                      {t("al.takeOver")}
                    </Button>
                  </>
                ) : readyToReview ? (
                  <span className="al-actionbar__flag">{t("al.stDone")}</span>
                ) : (
                  <Button type="button" onClick={() => void takeVerse()} disabled={saving} data-guide="al-take">
                    {saving ? t("al.saving") : t("al.take")}
                  </Button>
                )}
                <Button type="button" variant="outline" disabled={position >= data.verses.length - 1} onClick={() => void goTo(position + 1)}>
                  {t("al.continue")}
                </Button>
              </div>
            ) : aligning ? (
              <nav className="al-travel" data-guide="al-verses" aria-label={t("al.versesNav")}>
                <button type="button" disabled={switchingLocked || !position} onClick={() => void goTo(position - 1)}><ChevronLeft size={19} aria-hidden />{t("af.prev")}</button>
                <button type="button" disabled={switchingLocked} onClick={() => setJumpOpen(true)} aria-haspopup="dialog">{countLabel(position + 1, data.verses.length)}<ChevronDown size={16} aria-hidden /></button>
                {complete && !readyToReview ? (
                  <button type="button" className="al-conclude" onClick={() => void markDone()} disabled={saving} data-guide="al-done">{t("al.markDoneShort")}</button>
                ) : allAligned && !dirty[verse.verse] && !shared && taskStep ? (
                  <button type="button" className="al-conclude" onClick={stepDone ? onClose : () => void finishAligning()} disabled={saving} data-guide="al-finish">{stepDone ? backWord(t) : t("al.finishStep")}</button>
                ) : position < data.verses.length - 1 ? (
                  <button type="button" disabled={switchingLocked} onClick={() => void goTo(position + 1)}>{saving ? t("al.saving") : t("al.next")}<ChevronRight size={19} aria-hidden /></button>
                ) : (
                  <button type="button" disabled={switchingLocked} onClick={() => void returnToSummary()}>{saving ? t("al.saving") : t("al.seeSummary")}</button>
                )}
              </nav>
            ) : mode === "alinear" ? (
              <>
                <div className="al-actionbar__row al-actionbar__row--one" data-guide="al-tools">
                  {/* «↶ Deshacer» and «↷ Rehacer» say their name where it fits; emptying the verse went to «Más», with a
                      question (it was an eraser one touch away). */}
                  <Button type="button" variant="ghost" className="al-tool" disabled={!canUndo} onClick={undo}>
                    <Undo2 size={18} aria-hidden /> <span className="al-tool__label">{t("al.undo")}</span>
                  </Button>
                  <Button type="button" variant="ghost" className="al-tool" disabled={!canRedo} onClick={redo}>
                    <Redo2 size={18} aria-hidden /> <span className="al-tool__label">{t("al.redo")}</span>
                  </Button>
                  {complete && !readyToReview ? (
                    <Button type="button" className="al-actionbar__main" aria-label={t("al.markDone")} onClick={() => void markDone()} disabled={saving} data-guide="al-done">
                      {saving ? (
                        t("al.saving")
                      ) : (
                        <>
                          {/* The whole sentence where it fits; on a phone, beside three icons and "Guardar", the verb alone. */}
                          <span className="al-long">{t("al.markDone")}</span>
                          <span className="al-short">{t("al.markDoneShort")}</span>
                        </>
                      )}
                    </Button>
                  ) : null}
                  {allAligned && !dirty[verse.verse] && !shared && taskStep ? (
                    // Nothing is left to align: what is left is to say so, or, once said, to go back.
                    stepDone ? (
                      <Button type="button" className="al-actionbar__main" onClick={onClose}>
                        {backWord(t)}
                      </Button>
                    ) : (
                      <Button type="button" className="al-actionbar__main" onClick={() => void finishAligning()} disabled={saving} data-guide="al-finish">
                        {saving ? t("al.saving") : t("al.finishStep")}
                      </Button>
                    )
                  ) : shared ? (
                    // The way on is to finish the verse («Terminé»); saving alone is there while something is unsaved.
                    dirty[verse.verse] ? (
                      <Button type="button" variant={complete ? "outline" : "default"} onClick={() => void saveVerse()} disabled={saving}>
                        {saving ? t("al.saving") : t("al.saveShort")}
                      </Button>
                    ) : null
                  ) : (
                    <Button type="button" variant={complete && !readyToReview ? "outline" : "default"} onClick={() => void saveAndNext()} disabled={saving}>
                      {/* Beside "Terminé", which is the main way on, saving alone has a short name: the bar is one row on a phone. */}
                      {saving ? t("al.saving") : dirty[verse.verse] ? t(complete && !readyToReview ? "al.saveShort" : "al.saveNext") : t("al.continue")}
                    </Button>
                  )}
                </div>
              </>
            ) : objecting ? (
              <div className="al-actionbar__note al-question-form">
                <label className="af-field">
                  <span>{t("al.whatObjection")}</span>
                  <textarea disabled={saving} value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
                </label>
                <div className="al-actionbar__row">
                  <Button type="button" disabled={saving || !note.trim()} onClick={() => void sendDecision("objection")}>
                    {saving ? t("al.sending") : t("al.sendObjection")}
                  </Button>
                  <Button type="button" variant="ghost" disabled={saving} onClick={cancelObjection}>
                    {t("al.cancel")}
                  </Button>
                </div>
              </div>
            ) : stepDone ? (
              // The review is closed: there is nothing left to answer, only the other verses to look at.
              <div className="al-actionbar__row">
                <Button type="button" variant="outline" disabled={position >= data.verses.length - 1} onClick={() => void goTo(position + 1)}>
                  {t("al.continue")}
                </Button>
              </div>
            ) : !readyToReview || (shared && (authoredByMe(verse) || (mine && !tally?.stale.some((a) => a.reviewer.trim().toLowerCase() === me) && !changing))) ? (
              // Nothing to answer here (yet, or any more: theirs, or answered): the bar offers the way on instead of
              // three buttons that do nothing.
              <div className="al-actionbar__row">
                {shared ? (
                  <div className="al-next-stack">
                    {nextVerseButton}
                    {mine && readyToReview && !authoredByMe(verse) ? (
                      <button type="button" className="af-link al-change" onClick={() => setChanging(true)}>
                        {t("al.changeAnswer")}
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <Button type="button" variant="outline" disabled={position >= data.verses.length - 1} onClick={() => void goTo(position + 1)}>
                    {t("al.continue")}
                  </Button>
                )}
              </div>
            ) : (
              <>
                {shared ? (
                  // The two answers of the tuning tools, for every verse (boceto v2, screens 3, 7 and 8).
                  <div className="al-actionbar__row al-answers">
                    <Button type="button" data-kind="save" disabled={saving} onClick={() => void answer("approved")} data-guide="al-yes">
                      <Check size={16} aria-hidden /> {t("af.yesFine")}
                    </Button>
                    <Button type="button" variant="outline" disabled={saving} onClick={() => setNoSheet(true)}>
                      {t("af.notQuite")}
                    </Button>
                  </div>
                ) : (
                <div className="al-actionbar__row">
                  {(["approved", "revise", "rejected"] as ReviewStance[]).map((stance) => (
                    <Button key={stance} type="button" variant={stance === "approved" ? "default" : "outline"} disabled={saving || !readyToReview} onClick={() => void answer(stance)}>
                      {t(STANCE_KEY[stance])}
                    </Button>
                  ))}
                </div>
                )}
                {/* What is wrong is the text, not the boxes: the same door as aligning, under the answers. */}
                <button type="button" className="af-link al-door" disabled={saving} onClick={openFix}>
                  {t("de.door")}
                </button>
              </>
            )}
          </div>
        </>
      ) : null}
      </>}
    </div>
    </>
  );
}
