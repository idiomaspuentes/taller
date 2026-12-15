import { releasedFor, waitBlocks, waitReason, type WaitBlock } from "./waits";
import { cardSituation, type CardState, type CardSituation, type MorePart, type TaskGroup } from "./cardSituation";
import { readingArrivals, type ReadingArrivals } from "./readingArrivals";
import type { DcsIssue } from "@ip-lms/dcs-client";
import type { GtSession } from "../dcs/auth";
import { isIssueAssignedTo, isIssueUnassigned, issueIsInProgress } from "../dcs/issues";
import { attentionRank, rowActivity, type RowActivity } from "./attention";
import { audienceOf } from "./audience";
import { BOOKS } from "./books";
import { isDecisionIssue } from "./decisionAccess";
import { canConfirmForTeam, type LevelSource } from "./levels";
import { canClaimIssue, issueProjectId, issueTaskId, listStepClaimOffers, type MyTasksProjectBucket } from "./myTasks";
import type { ReadCursorDoc } from "./readCursor";
import { answeredRound, canApproveStep, canChangeReview, canClaimStep, changesPending, isStepActor, stepClaimMode } from "./stepClaim";
import { OPEN_STEP_MOST, stepFraction } from "./workProgress";
import { withOnceSteps } from "./stepOnce";
import { allStepsDone, getStepRuntime, isStepDone, parseTaskProgressMarker } from "./taskProgress";
import type { ProjectTask, TaskStep } from "./types";
import { askedFrom, extraItemId, isExtraItemId } from "./extraWork";
import { decisionParent, inProposalList, proposalCount, proposalListNumbers } from "./proposalList";
import { decidesInside } from "./processes";
import { parseWorkOrderMarker } from "./workOrder";
import { introOfPlace } from "./intros";

/**
 * «Mis tareas» as a person who is not at ease with computers needs it: one flat list of cards, grouped by what
 * there is to do, each card with ONE action that says what will happen. Pure: no Door43 calls, no React.
 * See docs/PLAN_MIS_TAREAS.md.
 */

export type BoardGroup = "decide" | "doing" | "todo" | "reviews" | "free" | "later" | "waiting" | "paused" | "done";

/** The order of the groups: the order of the cards within each section of the board (see `boardSections`). */
export const GROUP_ORDER: BoardGroup[] = ["decide", "doing", "todo", "reviews", "free", "later", "waiting", "paused", "done"];

export type CardAction =
  /** Take it if free (or start it if mine) and open the tool of its next step. */
  | { kind: "begin"; step?: TaskStep }
  /** Open the tool of the next step that is mine to do (or the task's tool when it has no steps). */
  | { kind: "continue"; step?: TaskStep }
  /** Everything is done: hand the work over (closes the subtarea). Asks first. */
  | { kind: "deliver" }
  | { kind: "vote" }
  /** A list of proposals to the text: open it, to decide them one at a time. */
  | { kind: "proposals" }
  /** A review step others started: take a seat in it. */
  | { kind: "claimStep"; step: TaskStep }
  /** A review step I am seated in: approve it. */
  | { kind: "approveStep"; step: TaskStep }
  /** Nothing to press; `why` says what the card is waiting for. */
  | { kind: "none"; why: "hold" | "othersReview" | "done" | "noTool" }
  /** All done, and its author hands it in. `step`: a review of mine I may still come back to (`canChangeReview`). */
  | { kind: "none"; why: "assigneeDelivers"; step?: TaskStep }
  /** A round everybody answers, and I answered everything: it waits for the others. Its tool can still be opened. */
  | { kind: "none"; why: "othersAnswer"; step: TaskStep };

export type BoardCard = {
  coordinationDue?: number;
  issue: DcsIssue;
  bucket?: MyTasksProjectBucket;
  task?: ProjectTask;
  group: BoardGroup;
  action: CardAction;
  /** Started (marked in progress): the main button says «Seguir» instead of «Empezar». */
  started: boolean;
  /** The task's own name (not translated here). */
  taskName: string;
  /** Book code and the place inside it as written in the subtarea title: `NEH`, `2` or `1:1–8`. */
  book: string;
  place: string;
  /**
   * What a subtarea added by hand was called by whoever added it («Corrección 1:12: «arrecifes ocultos» no se
   * entiende»). Its card read as the task and the passage alone («Desafíos TPL · Judas 1:1–4»), the same as the
   * work that task had already finished there, and what the committee asked was nowhere on it.
   */
  ownTitle: string;
  /**
   * This subtarea is a correction somebody asked for (a committee that did not endorse): from which subtarea, and
   * who raised it. It was one more card among fifty that may be joined, and whoever asked could not find it.
   */
  askedBack?: { in: number; by?: string };
  /**
   * This subtarea asks to review again what a correction of the text left behind (see `redoAfterCorrection.ts`):
   * the subtarea where the team decided that correction.
   */
  redoOf?: number;
  /**
   * Of a review asked again after a correction: the verse, the task the text was changed in (its name) and who
   * proposed the change, when the plan says so (rows written before 4 December do not).
   */
  redo?: { ref?: string; from?: string; by?: string; decided?: true };
  /**
   * The corrections asked from this subtarea (a committee's, of the teams before it), and how many are still being
   * worked on. Its card said nothing of them: neither that the endorsement waited for them, nor that they were back.
   */
  corrections?: { total: number; open: number };
  /** A list of proposals (`proposalList.ts`): how many it has, and how many are still to be decided. */
  proposalList?: { total: number; open: number };
  /**
   * The decisions proposed from this subtarea that its step decides inside its card (`TaskStep.decisionsInside`):
   * each as the card it would have had, to be opened from here. Oldest first.
   */
  decisions?: BoardCard[];
  stepsDone: number;
  stepsTotal: number;
  /** The first step not done yet. */
  nextStep?: TaskStep;
  /** Why it cannot start (as the domain writes it, in Spanish; translated when shown). */
  holdText?: string;
  /** The open subtarea that holds it, when one does: its card opens it («Ver qué falta»). */
  heldBy?: number;
  activity: RowActivity;
  /** Mine to deliver (assigned to me), so «Entregar» can be offered in the card's menu. */
  canDeliver: boolean;
  /** Once-per-chapter steps I did elsewhere that `issue` counts as done but are not saved in this subtarea yet. */
  onceSteps: string[];
  /** Mine, and the project lets people give work back. */
  canRelease: boolean;
  /** What the card is about and whose move it is (see `cardSituation.ts`). */
  situation: CardSituation;
  /**
   * Open to this person ahead of the team: they answered everything in the task it waits for (a rule `perPerson`),
   * which the team is still agreeing on. That task's name as the plan has it, and its points without agreement.
   */
  ahead?: { task: string; open?: number };
  /** It waits only for the first passage of the work it reads (its waits are all partial ones). */
  waitsFirstPassage?: boolean;
  /** A step done as a group on work that arrives passage by passage: what arrived of it (see `readingArrivals.ts`). */
  arrivals?: ReadingArrivals;
};

export type BoardInput = {
  now?: number;
  session: Pick<GtSession, "username" | "teams" | "canManage">;
  pmOrg: string;
  projects: MyTasksProjectBucket[];
  /** Closed subtareas with a verse conflict to decide (they need a vote). */
  decisionIssues: DcsIssue[];
  /** My subtareas closed lately. */
  closedIssues: DcsIssue[];
  cursor: ReadCursorDoc;
  myLevel?: LevelSource;
  /** The order the projects are worked in, and those set aside (see `PmConfig.projectOrder`, `paused`). */
  priority?: { projectOrder: string[]; paused: string[] };
};

export type Board = Record<BoardGroup, BoardCard[]>;

/** Announce the same personal release the card shows, only while its action is available.
 * A manager can browse cards outside their team, which does not make those cards theirs. */
type ReleasedCard = BoardCard & Required<Pick<BoardCard, "bucket" | "ahead">> & {
  action: Extract<CardAction, { kind: "begin" | "claimStep" | "continue" }>;
};

export function personalReleases(board: Board, viewer: Pick<BoardInput, "session" | "pmOrg" | "myLevel">): ReleasedCard[] {
  const { mine, take } = boardSections(board);
  return [...mine, ...take].filter((card): card is ReleasedCard => {
    const { issue, bucket, action, ahead } = card;
    if (!ahead || !bucket || (action.kind !== "begin" && action.kind !== "claimStep" && action.kind !== "continue")) return false;
    return audienceOf({ ...viewer, issue, project: bucket }).notify;
  });
}

/**
 * The place of each project in the order they are worked: first those whoever manages put in order, as they put
 * them; then the rest by when each was started (the first started, the first worked, as before there was an order).
 */
export function projectRanks(projects: MyTasksProjectBucket[], order: string[] = []): Map<MyTasksProjectBucket, number> {
  const placed = (bucket: MyTasksProjectBucket) => {
    const at = order.indexOf(bucket.projectId.toUpperCase());
    return at < 0 ? Number.MAX_SAFE_INTEGER : at;
  };
  const started = (bucket: MyTasksProjectBucket) => {
    const at = startedAt(bucket);
    return Number.isNaN(at) ? Number.MAX_SAFE_INTEGER : at;
  };
  const sorted = [...projects].sort((a, b) => placed(a) - placed(b) || started(a) - started(b));
  return new Map(sorted.map((bucket, i) => [bucket, i]));
}

function taskOf(issue: DcsIssue, bucket?: MyTasksProjectBucket): ProjectTask | undefined {
  const id = issueTaskId(issue);
  return id && bucket ? bucket.board.teams.find((t) => t.id === id) : undefined;
}

/** The name a subtarea added by hand was given, from its title (`JUD 1:12–16 · Corrección 1:12: …`); empty for the rest. */
export function ownTitleOf(issue: DcsIssue): string {
  if (!parseWorkOrderMarker(issue.body ?? "")?.itemIds.some(isExtraItemId)) return "";
  const title = (issue.title ?? "").trim();
  const at = title.indexOf(" · ");
  return at < 0 ? "" : title.slice(at + 3).trim();
}

/** `NEH 1:1–8 · TPL` → place `1:1–8`; `NEH 2 · Traducir TPL 1` → `2`. */
export function placeOf(issue: DcsIssue): { book: string; place: string } {
  const title = (issue.title ?? "").trim();
  const head = title.split(" · ")[0] ?? "";
  const match = /^([1-3]?[A-Z]{2,3})\s+(.+)$/.exec(head);
  if (match) return { book: match[1]!, place: match[2]!.trim() };
  return { book: issueProjectId(issue).toUpperCase(), place: "" };
}

function assigneeOf(issue: DcsIssue): string | undefined {
  return issue.assignee?.login || issue.assignees?.[0]?.login || undefined;
}

/**
 * I answered everything of a round and answers of the others are still missing: there is nothing for me to do in
 * it. Once every answer is in, the round can be closed, and the card is one to act on again.
 */
function waitsForOthers(login: string, progress: ReturnType<typeof parseTaskProgressMarker>, step: TaskStep): boolean {
  return answeredRound(login, progress, step) && stepFraction(progress, step.id) < OPEN_STEP_MOST;
}

/**
 * A step this person took to do themselves, whose tool says all its work is done: what is left is for them to say
 * it is finished. The card went on offering the tool, where nothing was left to do, and the way to finish was a
 * small button under «Ver los pasos».
 */
function finishable(login: string, progress: ReturnType<typeof parseTaskProgressMarker>, step: TaskStep, assignee: string | undefined): boolean {
  return step.closing === "self" && Boolean(step.solverAppId) && stepFraction(progress, step.id) >= OPEN_STEP_MOST && canApproveStep(login, progress, step, assignee);
}

const joined = (c: BoardCard) => c.action.kind === "none" && c.action.why === "othersAnswer";

/** What the next pending step asks of me, for a subtarea that is mine (assigned or seated in a step). */
function stepAction(login: string, steps: TaskStep[], issue: DcsIssue, mine: boolean): { action: CardAction; next?: TaskStep } {
  const progress = parseTaskProgressMarker(issue.body ?? "");
  const assignee = assigneeOf(issue);
  if (allStepsDone(steps.map((s) => s.id), progress)) {
    if (mine) return { action: { kind: "deliver" } };
    // Whoever reviewed it may still open their review until it is handed in, to change something.
    const review = steps.find((s) => canChangeReview(login, steps, progress, s, assignee, false));
    return { action: { kind: "none", why: "assigneeDelivers", ...(review ? { step: review } : {}) } };
  }
  const next = steps.find((s) => !progress.doneStepIds.includes(s.id))!;
  const mode = stepClaimMode(next);
  if (mode === "none") {
    if (mine) return { action: { kind: "continue", step: next }, next };
    // Whoever asked for changes may open their review while the author corrects: it is where what they asked is.
    const asked = steps.find((s) => s.solverAppId && changesPending(steps, progress, s) && isStepActor(login, progress, s, assignee));
    return { action: { kind: "none", why: "assigneeDelivers", ...(asked ? { step: asked } : {}) }, next };
  }
  // The author of the text is part of a pair review, but there is nothing to confirm until someone takes it.
  const seats = getStepRuntime(progress, next.id).assignees;
  if (!seats.length && !canClaimStep(login, steps, progress, next, undefined, assignee)) return { action: { kind: "none", why: "othersReview" }, next };
  if (isStepActor(login, progress, next, assignee)) {
    if (waitsForOthers(login, progress, next)) return { action: { kind: "none", why: "othersAnswer", step: next }, next };
    if (finishable(login, progress, next, assignee)) return { action: { kind: "approveStep", step: next }, next };
    // Seated: my part is to do it (open its tool) and, in a review, approve it.
    if (canApproveStep(login, progress, next, assignee) && !next.solverAppId) return { action: { kind: "approveStep", step: next }, next };
    return { action: { kind: "continue", step: next }, next };
  }
  if (canClaimStep(login, steps, progress, next, undefined, assignee)) return { action: { kind: "claimStep", step: next }, next };
  return { action: { kind: "none", why: "othersReview" }, next };
}

/**
 * The step that follows in a subtarea of mine, when it is mine alone to do and can be done right away (the draft,
 * after studying the passage). `undefined`: what follows is a step people join (a review, where the author's part
 * comes after somebody else's and is offered on the card), or there is nothing left but to hand the work in.
 */
export function nextStepOfMine(login: string, steps: TaskStep[], issue: DcsIssue): TaskStep | undefined {
  if (!steps.length || !isIssueAssignedTo(issue, login)) return undefined;
  const { action } = stepAction(login, steps, issue, true);
  return action.kind === "continue" && action.step && stepClaimMode(action.step) === "none" ? action.step : undefined;
}

/**
 * The corrections that were asked for, first, in the order they had; then the rest, in theirs. What a correction
 * asks to review again goes with them: the text stands on reviews of another text until it is done.
 */
/** Whether a subtarea has work done in it: a step closed, or some of what a step's tool counts. */
/**
 * Whether a card's button opens the task (begins it, goes on with it, opens its tool or its question to hand it in),
 * and nothing more: what «Mi trabajo» offers a button for (1 December 2026). Taking or approving a step writes in
 * Door43 something the person has not been shown there, so it is left for its card in «Mis tareas».
 */
export function opensTheTask(action: CardAction): boolean {
  if (action.kind === "begin" || action.kind === "continue" || action.kind === "deliver") return true;
  return action.kind === "none" && (action.why === "othersAnswer" || (action.why === "assigneeDelivers" && Boolean(action.step)));
}

export function hasWorkDone(issue: Pick<DcsIssue, "body">): boolean {
  const marker = parseTaskProgressMarker(issue.body ?? undefined);
  return marker.doneStepIds.length > 0 || Object.values(marker.steps ?? {}).some((step) => (step.work?.done ?? 0) > 0);
}


export function correctionsFirst<T extends Pick<BoardCard, "askedBack" | "redoOf">>(cards: T[]): T[] {
  const first = (card: T) => Boolean(card.askedBack || card.redoOf);
  return [...cards.filter(first), ...cards.filter((card) => !first(card))];
}

export function buildBoard(input: BoardInput): Board {
  return boardWithDeadline(input).board;
}

/** The earliest pending deadline of this person lets both lists wake without polling the server. */
export function boardWithDeadline(input: BoardInput) {
  let nextDeadline = Infinity;
  const { session, pmOrg, projects, cursor, myLevel } = input;
  const login = session.username;
  const now = input.now ?? Date.now();
  const board: Board = { decide: [], doing: [], todo: [], reviews: [], free: [], later: [], waiting: [], paused: [], done: [] };
  const ranks = projectRanks(projects, input.priority?.projectOrder);
  const rankOf = (bucket: MyTasksProjectBucket | undefined) => (bucket ? (ranks.get(bucket) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER);
  const byPlace = byPlaceIn(rankOf);
  const seen = new Set<number>();
  const onceSteps = new Map<number, string[]>();
  // The items of every open subtarea of each project, read once: what tells a correction still worked on from one done.
  const openItems = new Map<MyTasksProjectBucket, string[]>();
  const openItemsOf = (bucket: MyTasksProjectBucket) => {
    if (!openItems.has(bucket)) openItems.set(bucket, (bucket.openIssues ?? bucket.issues).flatMap((issue) => ((issue.state ?? "open").toLowerCase() === "closed" ? [] : (parseWorkOrderMarker(issue.body ?? "")?.itemIds ?? []))));
    return openItems.get(bucket)!;
  };
  // The lists of proposals of each project: their decisions are read in them, not as cards of their own.
  const lists = new Map<MyTasksProjectBucket, Set<number>>();
  const listsOf = (bucket: MyTasksProjectBucket | undefined) => {
    if (!bucket) return new Set<number>();
    if (!lists.has(bucket)) lists.set(bucket, proposalListNumbers(bucket.issues, bucket.board.settings));
    return lists.get(bucket)!;
  };

  const card = (issue: DcsIssue, bucket: MyTasksProjectBucket | undefined, group: BoardGroup, action: CardAction, extra: Partial<BoardCard> = {}): BoardCard => ({
    ...cardBase(issue, bucket, group, action, extra),
    // Set for real at the end, once the card is in its final group.
    situation: { state: "held", section: "more", returned: false },
  });
  const cardBase = (issue: DcsIssue, bucket: MyTasksProjectBucket | undefined, group: BoardGroup, action: CardAction, extra: Partial<BoardCard> = {}): Omit<BoardCard, "situation"> => {
    const task = taskOf(issue, bucket);
    const steps = task?.steps ?? [];
    const progress = parseTaskProgressMarker(issue.body ?? "");
    const { book, place } = placeOf(issue);
    const mineAssigned = isIssueAssignedTo(issue, login);
    const asked = bucket?.board.settings?.extraWork?.some((row) => row.askedIn === issue.number) ? askedFrom(bucket.board.settings, issue.number, openItemsOf(bucket)) : [];
    const itemIds = parseWorkOrderMarker(issue.body ?? "")?.itemIds ?? [];
    const back = bucket?.board.settings?.extraWork?.find((row) => row.askedIn && itemIds.includes(extraItemId(row.id)));
    const redo = bucket?.board.settings?.extraWork?.find((row) => row.redoOf && itemIds.includes(extraItemId(row.id)));
    return {
      issue,
      bucket,
      task,
      group,
      action,
      started: issueIsInProgress(issue),
      taskName: task?.name ?? "",
      book,
      place,
      ownTitle: ownTitleOf(issue),
      ...(asked.length ? { corrections: { total: asked.length, open: asked.filter((row) => row.open).length } } : {}),
      ...(back?.askedIn ? { askedBack: { in: back.askedIn, ...(back.askedBy ? { by: back.askedBy } : {}) } } : {}),
      ...(redo?.redoOf ? { redoOf: redo.redoOf } : {}),
      ...(redo?.redoOf ? { redo: redoWords(redo, bucket) } : {}),
      stepsDone: steps.filter((s) => progress.doneStepIds.includes(s.id)).length,
      stepsTotal: steps.length,
      nextStep: steps.find((s) => !progress.doneStepIds.includes(s.id)),
      activity: rowActivity(cursor, issue.number, { decision: group === "decide" }),
      // A subtarea with steps is delivered once they are all done. The menu offered it at any moment, so its author
      // could hand the work in with its review open: the reviewer's part of the agreement counted for nothing.
      canDeliver: mineAssigned && group !== "done" && (steps.length ? allStepsDone(steps.map((s) => s.id), progress) : issueIsInProgress(issue)),
      canRelease: mineAssigned && group !== "done" && Boolean(bucket?.browseProject || session.canManage),
      onceSteps: onceSteps.get(issue.number) ?? [],
      ...extra,
    };
  };

  // Decisions: closed subtareas with a verse to decide, and team decisions of my teams.
  for (const issue of input.decisionIssues) {
    if (seen.has(issue.number)) continue;
    seen.add(issue.number);
    const bucket = projects.find((p) => p.projectId.toUpperCase() === issueProjectId(issue).toUpperCase());
    if (inProposalList(issue)) continue;
    board.decide.push(card(issue, bucket, "decide", { kind: "vote" }));
  }

  for (const bucket of projects) {
    for (const raw of bucket.issues) {
      if (seen.has(raw.number) || (raw.state ?? "open").toLowerCase() === "closed") continue;
      const task = taskOf(raw, bucket);
      const steps = task?.steps ?? [];
      // Steps done once per chapter (reading it) that I already did in another subtarea count as done in this one.
      const once = isIssueAssignedTo(raw, login) || isIssueUnassigned(raw) ? withOnceSteps(login, raw, steps, bucket.issues, (other) => taskOf(other, bucket)) : { issue: raw, stepIds: [] };
      const issue = once.issue;
      if (once.stepIds.length) onceSteps.set(issue.number, once.stepIds);
      let audience = audienceOf({ issue, project: bucket, session, pmOrg, myLevel });
      // Whoever manages sees the free subtareas of every task, with a team or not, as the team does: they reached
      // them only as steps to join, and a task whose first step is not one (the lists of Armonización) was nowhere
      // on their board while its team had it (19 October). On the board only: nothing is announced to them for it.
      if (audience.relation === "other" && session.canManage && isIssueUnassigned(issue) && !inProposalList(issue) && !isDecisionIssue(issue) && task) {
        const blocks = bucket.openIssues ? waitBlocks(issue, bucket.board, bucket.openIssues, bucket.sourceIssues, login) : [];
        audience = { relation: "free", notify: false, ...(blocks.length ? { hold: { kind: "espera" as const, text: waitReason(blocks, bucket.board) } } : {}) };
      }
      // The final decision belongs to the team's confirmers, even if every seat is taken.
      // Opening the tool must neither claim a seat nor approve the step.
      if (task && !audience.hold && issue.body?.includes('"coordinationAt"') && !isDecisionIssue(issue)) {
        const progress = parseTaskProgressMarker(issue.body);
        const step = steps.find((s) => !progress.doneStepIds.includes(s.id));
        const team = task.orgTeamName || bucket.board.teams.find((t) => t.phaseId === task.phaseId && t.orgTeamName)?.orgTeamName;
        const canDecide = typeof myLevel === "string"
          ? myLevel === "habilitada" && audience.relation !== "other"
          : canConfirmForTeam(myLevel, team, login);
        if (canDecide && step?.openHours && step.solverAppId) {
          const work = getStepRuntime(progress, step.id).work;
          let due = 0;
          for (const at of work?.coordinationAt ?? []) {
            if (at <= now) due++;
            else nextDeadline = Math.min(nextDeadline, at);
          }
          if (due && work?.open !== 0) {
            seen.add(issue.number);
            board.doing.push(card(issue, bucket, "doing", { kind: "continue", step }, { coordinationDue: due }));
            continue;
          }
        }
      }
      const seated = steps.some((s) => (s.claimMode === "exclusive" || s.claimMode === "pool") && isStepActor(login, parseTaskProgressMarker(issue.body ?? ""), s, assigneeOf(issue)));
      const mine = audience.relation === "mine";
      if (audience.relation === "other" && !seated) continue;

      seen.add(issue.number);
      if (isDecisionIssue(issue)) {
        if (!inProposalList(issue)) board.decide.push(card(issue, bucket, "decide", { kind: "vote" }));
        continue;
      }
      if (audience.hold) {
        const blocks = bucket.openIssues ? waitBlocks(issue, bucket.board, bucket.openIssues, bucket.sourceIssues, login) : [];
        board.waiting.push(card(issue, bucket, "waiting", { kind: "none", why: "hold" }, { holdText: audience.hold.text, ...firstPassage(blocks), ...heldByOf(blocks) }));
        continue;
      }
      // A list of proposals is the team's to decide, all of it: nobody takes it, and it opens on its list.
      if (listsOf(bucket).has(issue.number)) {
        board.todo.push(card(issue, bucket, "todo", { kind: "proposals" }, { proposalList: proposalCount(bucket.issues, issue.number) }));
        continue;
      }
      if (audience.relation === "free") {
        const can = canClaimIssue(session as GtSession, pmOrg, issue, bucket.board, myLevel);
        const progress = parseTaskProgressMarker(issue.body ?? "");
        const next = steps.find((s) => !progress.doneStepIds.includes(s.id));
        const tookPart = steps.some((s) => getStepRuntime(progress, s.id).assignees.some((a) => a.toLowerCase() === login.toLowerCase()));
        if (steps.length && !next) {
          // Every step is done and the subtarea belongs to the team: whoever took part delivers it.
          if (tookPart) board.doing.push(card(issue, bucket, "doing", { kind: "deliver" }, { canDeliver: true }));
          continue;
        }
        if (next && stepClaimMode(next) !== "none") {
          // A step of the whole team: people join the step, and the subtarea stays with the team. Nobody takes it whole.
          if (isStepActor(login, progress, next, assigneeOf(issue))) {
            if (waitsForOthers(login, progress, next)) board.waiting.push(card(issue, bucket, "waiting", { kind: "none", why: "othersAnswer", step: next }));
            else if (finishable(login, progress, next, assigneeOf(issue))) board.doing.push(card(issue, bucket, "doing", { kind: "approveStep", step: next }));
            else board.doing.push(card(issue, bucket, "doing", { kind: "continue", step: next }));
          }
          else if (can && canClaimStep(login, steps, progress, next, undefined, assigneeOf(issue))) board.reviews.push(card(issue, bucket, "reviews", { kind: "claimStep", step: next }));
          continue;
        }
        board.free.push(card(issue, bucket, "free", can ? { kind: "begin", step: next } : { kind: "none", why: "hold" }));
        continue;
      }
      // Mine (assigned) or seated in one of its steps.
      if (steps.length) {
        const { action } = stepAction(login, steps, issue, mine);
        // My own task is under way only once I started it; a task of someone else is, as soon as I sit in one of its steps.
        const group: BoardGroup = action.kind === "none" && action.why === "othersAnswer" ? "waiting" : issueIsInProgress(issue) || (seated && !mine) ? "doing" : "todo";
        const shown = group === "todo" && action.kind === "continue" ? { kind: "begin" as const, step: action.step } : action;
        board[group].push(card(issue, bucket, group, shown));
      } else {
        const started = issueIsInProgress(issue);
        board[started ? "doing" : "todo"].push(card(issue, bucket, started ? "doing" : "todo", started ? { kind: "continue" } : { kind: "begin" }));
      }
    }
  }

  // Review steps of my teams that I can take or approve, on subtareas that are not mine.
  for (const offer of listStepClaimOffers(session as GtSession, pmOrg, projects)) {
    if (seen.has(offer.issue.number) || inProposalList(offer.issue)) continue;
    seen.add(offer.issue.number);
    const bucket = projects.find((p) => p.projectId === offer.projectId);
    // A step cannot be joined on a subtarea that still waits for other work: it is listed as waiting, with what it
    // waits for. (A task with no team reaches here without having been looked at above.)
    const blocks = bucket?.openIssues ? waitBlocks(offer.issue, bucket.board, bucket.openIssues, bucket.sourceIssues, login) : [];
    if (bucket && blocks.length) {
      board.waiting.push(card(offer.issue, bucket, "waiting", { kind: "none", why: "hold" }, { holdText: waitReason(blocks, bucket.board), ...firstPassage(blocks), ...heldByOf(blocks) }));
      continue;
    }
    // A list of proposals reached this way (whoever manages, from outside the team) opens on its list as well.
    if (bucket && listsOf(bucket).has(offer.issue.number)) {
      board.todo.push(card(offer.issue, bucket, "todo", { kind: "proposals" }, { proposalList: proposalCount(bucket.issues, offer.issue.number) }));
      continue;
    }
    board.reviews.push(card(offer.issue, bucket, "reviews", offer.action === "claim" ? { kind: "claimStep", step: offer.step } : { kind: "approveStep", step: offer.step }));
  }

  for (const issue of input.closedIssues) {
    if (seen.has(issue.number)) continue;
    seen.add(issue.number);
    const bucket = projects.find((p) => p.projectId.toUpperCase() === issueProjectId(issue).toUpperCase());
    board.done.push(card(issue, bucket, "done", { kind: "none", why: "done" }));
  }

  decisionsIntoTheirCards(board);
  oneBookAtATime(board, rankOf);
  // A project set aside: whatever of it is still to do waits folded at the end, as it was left, until it is resumed.
  const paused = new Set((input.priority?.paused ?? []).map((id) => id.toUpperCase()));
  const aside = (c: BoardCard) => Boolean(c.bucket && paused.has(c.bucket.projectId.toUpperCase()));
  if (paused.size) {
    for (const group of GROUP_ORDER) {
      if (group === "done" || group === "paused") continue;
      board.paused.push(...board[group].filter(aside).map((c) => ({ ...c, group: "paused" as const })));
      board[group] = board[group].filter((c) => !aside(c));
    }
  }

  for (const group of GROUP_ORDER) {
    if (group === "done") board.done.sort((a, b) => Date.parse(b.issue.closed_at ?? b.issue.updated_at ?? "") - Date.parse(a.issue.closed_at ?? a.issue.updated_at ?? ""));
    // What somebody may join reads in the order of the book too: ten steps nobody had taken came 1:17–23, 1:12–16,
    // 1:5–11, 1:1–4…, by when each was last touched, and the first passage was nowhere near the top.
    else if (group === "free" || group === "later" || group === "waiting" || group === "reviews" || group === "paused") board[group].sort(byPlace);
    // Of what waits, first what the person already worked on (a round the others have yet to answer): it was found
    // under ten tasks that have not begun.
    if (group === "waiting") board.waiting = [...board.waiting.filter(joined), ...board.waiting.filter((c) => !joined(c))];
    else board[group].sort((a, b) => attentionRank(a.activity, b.activity));
    // The lists of a book are gone through chapter by chapter: they came 10, 8, 9, 7… by when each was touched.
    if (group === "todo") board.todo = listsInOrder(board.todo);
    // A correction that was asked for holds up whoever asked: it comes before the work that is only waiting its turn.
    if (group !== "done") board[group] = correctionsFirst(board[group]);
  }
  // Work open to this person before the team agreed on what it waits for says so (rules `perPerson`).
  for (const group of GROUP_ORDER) if (group !== "done" && group !== "waiting") board[group] = board[group].map((row) => withAhead(row, login));
  // Last, once every card is in its final group (after the next book and the pause): what each is about.
  for (const group of GROUP_ORDER) board[group] = board[group].map((row) => withSituation(row, login));
  return { board, nextDeadline };
}

/**
 * A decision proposed from a step that decides inside its card (the group reading) is not a card of its own: it goes
 * on the card of the subtarea it was proposed from, which counts it (#82). Only when that card is on the board: a
 * decision whose subtarea the person does not see keeps its own card, so that it is not lost.
 */
function decisionsIntoTheirCards(board: Board): void {
  const cards = new Map<number, BoardCard>();
  for (const group of GROUP_ORDER) if (group !== "decide" && group !== "done") for (const card of board[group]) cards.set(card.issue.number, card);
  const parents = new Set<BoardCard>();
  board.decide = board.decide.filter((decision) => {
    const parent = decisionParent(decision.issue);
    const card = parent ? cards.get(parent) : undefined;
    if (!card || !decidesInside(card.task)) return true;
    card.decisions = [...(card.decisions ?? []), decision].sort((a, b) => a.issue.number - b.issue.number);
    parents.add(card);
    return false;
  });
  for (const card of parents) {
    const decisions = card.decisions!;
    // What was said in a proposal shows on the card it is read from: its own card had the dot and the line.
    const latest = [card.activity.latest, ...decisions.map((d) => d.activity.latest)].filter((row): row is NonNullable<typeof row> => Boolean(row)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ?? null;
    card.activity = {
      ...card.activity,
      unread: card.activity.unread || decisions.some((d) => d.activity.unread),
      isNew: card.activity.isNew || decisions.some((d) => d.activity.isNew),
      needsAttention: card.activity.needsAttention || decisions.some((d) => d.activity.needsAttention),
      latest,
    };
    // The reading has nothing for the person now (they answered, or it waits): the card is the proposals to decide,
    // with their button, as a list of proposals is. Otherwise it keeps its own button, and says the proposals under it.
    if (card.action.kind !== "none") continue;
    board[card.group] = board[card.group].filter((row) => row !== card);
    card.group = "todo";
    card.action = { kind: "proposals" };
    card.proposalList = { total: decisions.length, open: decisions.length };
    board.todo.push(card);
  }
}

/** What a card is about, and, of a group step on work that arrives passage by passage, what of it arrived. */
function withSituation(row: BoardCard, login: string): BoardCard {
  const situation = cardSituation(row, login);
  const reads = (["groupNotYet", "groupOffered", "group", "answered"] as CardState[]).includes(situation.state);
  const arrivals = reads && row.task ? readingArrivals(row.issue, row.task, row.bucket?.openIssues) : undefined;
  return { ...row, situation, ...(arrivals ? { arrivals } : {}) };
}

/** The subtarea the reason names (the first that holds it), to be opened from the card. */
function withAhead(row: BoardCard, login: string): BoardCard {
  const bucket = row.bucket;
  // A decision of the team is voted on where it is, not work begun ahead of the others.
  if (!bucket?.openIssues || isDecisionIssue(row.issue) || inProposalList(row.issue)) return row;
  // Only tasks with a rule released person by person: the waits are not worked out again for every other card.
  const rules = bucket.board.teams.find((t) => t.id === issueTaskId(row.issue))?.waitsFor ?? [];
  if (!rules.some((rule) => rule.perPerson)) return row;
  const released = releasedFor(row.issue, bucket.board, bucket.openIssues, login, bucket.sourceIssues)[0];
  const other = released?.issues[0];
  if (!released || !other) return row;
  const task = bucket.board.teams.find((t) => t.id === released.rule.taskId);
  const progress = parseTaskProgressMarker(other.body ?? "");
  const step = task?.steps?.find((s) => !progress.doneStepIds.includes(s.id));
  const open = step ? getStepRuntime(progress, step.id).work?.open : undefined;
  return { ...row, ahead: { task: task?.name ?? "", ...(open ? { open } : {}) } };
}

/** What the card of a review asked again says of the correction it comes from (see `BoardCard.redo`). */
function redoWords(row: { ref?: string; changedIn?: string; changedBy?: string; decided?: true }, bucket: MyTasksProjectBucket | undefined): NonNullable<BoardCard["redo"]> {
  const from = row.changedIn ? bucket?.board.teams.find((task) => task.id === row.changedIn)?.name : undefined;
  return { ...(row.ref ? { ref: row.ref } : {}), ...(from ? { from } : {}), ...(row.changedBy ? { by: row.changedBy } : {}), ...(row.decided ? { decided: true as const } : {}) };
}

function heldByOf(blocks: WaitBlock[]): { heldBy?: number } {
  const first = blocks.find((block) => block.issues.length)?.issues[0]?.number;
  return first ? { heldBy: first } : {};
}

/** A card that waits only for the first passage of the work it reads: partial waits, and nothing else holding it. */
function firstPassage(blocks: WaitBlock[]): { waitsFirstPassage?: true } {
  return blocks.length && blocks.every((block) => block.rule.partial) ? { waitsFirstPassage: true } : {};
}

/**
 * Chapter and verse a subtarea starts at, from its place (`1:3–4`, `2`); what is not of a passage comes after them all.
 * An introduction goes before the passages it introduces: the book's before chapter 1, a chapter's before its verse 1.
 */
function startOf(place: string): [number, number] {
  const intro = introOfPlace(place);
  if (intro) return intro.kind === "book" ? [0, 0] : [intro.chapter, 0];
  const at = /^(\d+)(?::(\d+))?/.exec(place.trim());
  return at ? [Number(at[1]), Number(at[2] ?? 0)] : [Number.MAX_SAFE_INTEGER, 0];
}

/**
 * Work nobody has taken (and work that waits) is listed from the beginning of the book: by passage, and the tasks of
 * one passage in the order the plan lists them; the articles, which are of no passage, after the passages. Sorted by its latest
 * activity, as the rest is, work nobody had touched came out in the order it was created in, backwards: the first
 * passage of a book was the last of 49 cards, and nothing said where to start. Something said about one of them
 * to this person still comes first.
 */
/** The lists of proposals in the order of the book, each where one of them was among the other cards. */
function listsInOrder(cards: BoardCard[]): BoardCard[] {
  // By the book alone: the ones opened already went after the new ones, 4 to 10 and then 1 to 3.
  const bookAt = (card: BoardCard) => BOOKS.findIndex((row) => row.code === card.book.toUpperCase());
  const order = (a: BoardCard, b: BoardCard) => bookAt(a) - bookAt(b) || startOf(a.place)[0] - startOf(b.place)[0] || startOf(a.place)[1] - startOf(b.place)[1];
  const lists = cards.filter((card) => card.action.kind === "proposals").sort(order);
  let at = 0;
  return cards.map((card) => (card.action.kind === "proposals" ? lists[at++]! : card));
}

/** By the place of each card: its project in the order they are worked, then its book, passage and task. */
const byPlaceIn = (rankOf: (bucket: MyTasksProjectBucket | undefined) => number) => (a: BoardCard, b: BoardCard): number => {
  if (a.activity.needsAttention !== b.activity.needsAttention) return a.activity.needsAttention ? -1 : 1;
  const bookAt = (card: BoardCard) => {
    const at = BOOKS.findIndex((row) => row.code === card.book.toUpperCase());
    return at < 0 ? BOOKS.length : at;
  };
  const projectAt = rankOf(a.bucket) - rankOf(b.bucket);
  if (projectAt) return projectAt;
  const taskAt = (card: BoardCard) => {
    const at = card.bucket && card.task ? card.bucket.board.teams.findIndex((task) => task.id === card.task!.id) : -1;
    return at < 0 ? Number.MAX_SAFE_INTEGER : at;
  };
  const [chapterA, verseA] = startOf(a.place);
  const [chapterB, verseB] = startOf(b.place);
  // A team delivers one chapter at a time: all of a chapter's work, task by task in the order of the plan (the
  // challenges, the key words and the alignment of the TPL, then those of the TPS), before the next chapter. By verse
  // first, the tasks of a chapter were mixed, and Harmonization waited for chapters nobody was finishing (15 October).
  // In a task, what has work done in it first (begun before Taller, or given back), then by verse.
  const begun = Number(hasWorkDone(b.issue)) - Number(hasWorkDone(a.issue));
  return bookAt(a) - bookAt(b) || chapterA - chapterB || taskAt(a) - taskAt(b) || begun || verseA - verseB || a.issue.number - b.issue.number;
}

/** When a project was started, to tell which of two books came first. Unknown = no order can be told. */
const startedAt = (bucket: MyTasksProjectBucket): number => Date.parse(bucket.board.workflowAppliedAt ?? bucket.board.exported_at ?? "");

/**
 * A team works one book at a time, but the books overlap by phase: the next book exists before the team finishes
 * the one in hand. Free work of a task is offered for the earliest book where that task has something to start now;
 * the same task in later books waits under «Del siguiente libro», and moves up by itself when the earlier book has
 * nothing left to start: done, taken by others, or waiting on other work. Counting any open work held the tuning of
 * a resumed Ephesians behind Nehemiah's, which waited for its translation: whoever tunes had nothing offered.
 */
function oneBookAtATime(board: Board, rankOf: (bucket: MyTasksProjectBucket | undefined) => number): void {
  const current = new Map<string, number>();
  for (const row of board.free) {
    if (!row.task || !row.bucket) continue;
    const at = rankOf(row.bucket);
    if (at === Number.MAX_SAFE_INTEGER) continue;
    const before = current.get(row.task.id);
    if (before === undefined || at < before) current.set(row.task.id, at);
  }
  const stay: BoardCard[] = [];
  for (const row of board.free) {
    const first = row.task ? current.get(row.task.id) : undefined;
    if (first !== undefined && rankOf(row.bucket) > first) board.later.push({ ...row, group: "later" });
    else stay.push(row);
  }
  board.free = stay;
}

/**
 * After a draft is finished, the passage to go on with: of the same task and project, among what is mine to begin or
 * go on with (a draft, not a review to join), and if there is none, among what is free. The first one after the
 * passage finished, in the order of the book; if none comes after it, the first before. Never the same subtarea,
 * never one waiting on others, never another task. It went back to the list with the next passage folded.
 */
export function nextPassage(board: Board, finished: number | BoardCard): BoardCard | undefined {
  const from = typeof finished === "number" ? GROUP_ORDER.flatMap((g) => board[g]).find((c) => c.issue.number === finished) : finished;
  if (!from) return undefined;
  const task = issueTaskId(from.issue);
  const project = issueProjectId(from.issue).toUpperCase();
  if (!task) return undefined;
  const same = (c: BoardCard) =>
    c.issue.number !== from.issue.number &&
    issueTaskId(c.issue) === task &&
    issueProjectId(c.issue).toUpperCase() === project &&
    (c.action.kind === "begin" || c.action.kind === "continue") &&
    (!c.action.step || stepClaimMode(c.action.step) === "none");
  // What is of no passage (an article) starts after every passage: after one, nothing comes «after», and the first of
  // the same task is offered.
  const [chapter, verse] = startOf(from.place);
  const after = (c: BoardCard) => {
    const [ch, v] = startOf(c.place);
    return ch > chapter || (ch === chapter && v > verse);
  };
  const pick = (cards: BoardCard[]) => {
    const sorted = cards.filter(same).sort((a, b) => startOf(a.place)[0] - startOf(b.place)[0] || startOf(a.place)[1] - startOf(b.place)[1] || a.issue.number - b.issue.number);
    return sorted.find(after) ?? sorted[0];
  };
  return pick([...board.doing, ...board.todo]) ?? pick(board.free);
}

/** The subtarea still has a step to be done: after «Terminé», somebody else's (its review). */
export function othersStepLeft(card: BoardCard): boolean {
  const progress = parseTaskProgressMarker(card.issue.body ?? "");
  return (card.task?.steps ?? []).some((step) => !isStepDone(progress, step.id));
}

const isClosed = (issue: Pick<DcsIssue, "state">) => (issue.state ?? "open").toLowerCase() === "closed";

/**
 * Back in «Mis tareas» with the author's word to hand the text to the group (from the review), before reading the
 * subtarea again: `skip` from a list kept in the device (the reading failed; it may be old, and the card still offers
 * «Entregar») or when the card is there and not to be handed in; `already` when the list shows it handed in;
 * `read` to look at the subtarea as it is now (`handInAfterRead`), also when the list does not have it.
 */
export function handInOnArrival(card: BoardCard | undefined, stale: boolean): "skip" | "already" | "read" {
  if (stale) return "skip";
  if (!card) return "read";
  if (card.group === "done" || isClosed(card.issue)) return "already";
  return card.action.kind === "deliver" && card.bucket ? "read" : "skip";
}

/**
 * With the subtarea just read: handed in meanwhile (another tab, whoever coordinates) is `already`; it is handed in
 * only if the list offered it and it is still this person's. Taken from them or sent back meanwhile: nothing.
 */
export function handInAfterRead(fresh: DcsIssue, card: BoardCard | undefined, login: string): "already" | "deliver" | "skip" {
  if (isClosed(fresh)) return "already";
  // Assigned to the person: only the author hands a draft in from the review (a team's subtarea nobody holds is
  // handed in from its card).
  if (card?.action.kind !== "deliver" || !card.bucket || !isIssueAssignedTo(fresh, login)) return "skip";
  // A review that sent the work back meanwhile opened a step again: it is no longer all done. A step done once per
  // chapter that the card counts from another subtarea is not saved in this one yet, and nothing sends it back.
  const shown = parseTaskProgressMarker(card.issue.body ?? "");
  const now = parseTaskProgressMarker(fresh.body ?? "");
  const steps = (card.task?.steps ?? []).filter((step) => !(step.scope === "chapter-once" && isStepDone(shown, step.id))).map((step) => step.id);
  return allStepsDone(steps, now) ? "deliver" : "skip";
}

/** «Mis tareas» in four sections, by whose move it is (see `cardSituation.ts`). */
export type BoardSections = { mine: BoardCard[]; waiting: BoardCard[]; take: BoardCard[]; more: Record<MorePart, BoardCard[]> };

/** Those cards first, in the order they had, and then the rest, in theirs. */
const first = (cards: BoardCard[], lead: (card: BoardCard) => boolean) => [...cards.filter(lead), ...cards.filter((card) => !lead(card))];
const stateIn = (...states: CardState[]) => (card: BoardCard) => states.includes(card.situation.state);

/**
 * The cards in their sections. «Le toca a usted»: the decisions, then what came back to the person (changes asked,
 * their agreement or delivery missing, a correction asked), then the rest. «Esperan»: what the person already
 * answered first. «Para tomar»: a pair review first (somebody waits for it), then a group step, then free work.
 * Within each part, the order `buildBoard` gave.
 */
export function boardSections(board: Board): BoardSections {
  const sections: BoardSections = { mine: [], waiting: [], take: [], more: { held: [], later: [], paused: [], done: [] } };
  for (const group of GROUP_ORDER) {
    for (const card of board[group]) {
      const { section, morePart } = card.situation;
      if (section === "more") sections.more[morePart ?? "held"].push(card);
      else sections[section].push(card);
    }
  }
  // A draft nobody opened yet is there only in case it was finished by mistake: after everything there is to do.
  sections.mine = first(first(first(sections.mine, (card) => card.situation.state !== "unopened"), (card) => card.situation.returned), stateIn("decide", "coordination"));
  sections.waiting = first(sections.waiting, stateIn("answered", "approved", "needsCounted"));
  sections.take = first(first(sections.take, stateIn("groupOffered")), stateIn("reviewOffered"));
  return sections;
}

export type TaskGroups = Record<TaskGroup, BoardCard[]>;

/** Of the person's move, what is the team's together, and what is somebody else's work that needs the person. */
const GROUP_STATES: readonly CardState[] = ["group", "groupToDeliver", "decide", "coordination", "proposals"];
const INTERVENE_STATES: readonly CardState[] = ["reviewing", "correctedLook"];

/**
 * «Mis tareas» in its four groups (`TaskGroup`), each in the order `boardSections` gives: what came back to the
 * person and the decisions first. A reading the person can join goes with the team's work; a review nobody took, and
 * work nobody has, are free to take. What waits and «Más» are left out.
 */
export function taskGroups(board: Board): TaskGroups {
  const { mine, take } = boardSections(board);
  const groups: TaskGroups = { progress: [], intervene: [], group: [], free: [] };
  for (const card of mine) {
    const state = card.situation.state;
    groups[GROUP_STATES.includes(state) ? "group" : INTERVENE_STATES.includes(state) ? "intervene" : "progress"].push(card);
  }
  for (const card of take) groups[card.situation.state === "groupOffered" ? "group" : "free"].push(card);
  return groups;
}

/** The group of «Mis tareas» a card was shown in; none for a card it does not show (what waits, «Más»). */
export function taskGroupOf(card: BoardCard): TaskGroup | undefined {
  const alone = { decide: [], doing: [], todo: [], reviews: [], free: [], later: [], waiting: [], paused: [], done: [], [card.group]: [card] } as Board;
  const groups = taskGroups(alone);
  return (Object.keys(groups) as TaskGroup[]).find((group) => groups[group].length > 0);
}

/** How many cards «Mis tareas» shows. */
export const shownCount = (board: Board): number => Object.values(taskGroups(board)).reduce((n, cards) => n + cards.length, 0);

/**
 * The one card that is «what to do now», whose button is the filled one: the first of «Le toca a usted» with
 * something to press; with none, the first of «Para tomar».
 */
export function nextCard(board: Board): BoardCard | undefined {
  const { mine, take } = boardSections(board);
  // A draft nobody opened yet is offered back in case it was finished by mistake: never the thing to do now.
  const acts = (card: BoardCard) => card.action.kind !== "none" && card.situation.state !== "unopened";
  return mine.find(acts) ?? take.find(acts);
}
