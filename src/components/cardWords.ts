import type { DcsIssue } from "@ip-lms/dcs-client";
import { formatRelativeEs } from "../domain/attention";
import { dealtTurn, pointsWithoutAgreement, type TaskGroup } from "../domain/cardSituation";
import { parseTaskProgressMarker } from "../domain/taskProgress";
import type { BoardCard } from "../domain/myTasksBoard";
import { localized, stepActionLabel, stepCardWords } from "../domain/processes";
import type { ReadingArrivals } from "../domain/readingArrivals";
import { chapterFromIssue } from "../domain/solverLaunch";
import { nameMentions } from "../domain/mentionNames";
import { localizeHold, localizeName } from "../domain/templateNames";
import type { AssignmentsDoc, Phase, TaskStep } from "../domain/types";
import { handOffTarget, type PathNext } from "../domain/workPath";
import type { MessageKey } from "../i18n/messages";
import type { UiLanguage } from "../config/types";

/**
 * The words of a card of «Mis tareas»: one line that says what is going on, and one button that says what pressing
 * it does, from the card's situation (see `cardSituation.ts`). The steps' own words come from the process.
 */

type T = (key: MessageKey) => string;

export const GROUP_TITLE: Record<TaskGroup, MessageKey> = {
  progress: "tc.group.progress",
  intervene: "tc.group.intervene",
  group: "tc.group.group",
  free: "tc.group.free",
};

/** `{name}` markers filled in. */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
}

/** A step's name as the person reads it: the process's own, or the glossary's for plans saved before that. */
export function stepLabel(step: Pick<TaskStep, "name" | "names">, language: UiLanguage): string {
  return step.names?.[language] ? localized(step.name, step.names, language) : localizeName(step.name, language);
}

/** What the process calls the step's button («Traducir», «Revisar»); empty when it says nothing. */
function stepButton(step: TaskStep | undefined, language: UiLanguage, taskId: string | undefined): string {
  return stepActionLabel(taskId, step, language);
}

export function phaseLabel(phase: Pick<Phase, "name" | "names">, language: UiLanguage): string {
  return localized(phase.name, phase.names, language);
}

/** How a card names a person: their Door43 name, or «@login» while it is not known (`useDoor43Names`). */
export type NameOf = (login: string) => string;
export const atLogin: NameOf = (login) => `@${login}`;

/** «Rut Pérez, Miguel y 2 más»: the first two, and how many more. */
export function peopleList(logins: string[], t: T, nameOf: NameOf = atLogin): string {
  const named = logins.slice(0, 2).map(nameOf).join(", ");
  return logins.length > 2 ? fill(t("tc.morePeople"), { list: named, n: logins.length - 2 }) : named;
}

/** «Judas 1:1–4» style range, of one chapter: `3:1–6`. */
export const rangeText = (chapter: number, row: { from: number; to: number }) => (row.from === row.to ? `${chapter}:${row.from}` : `${chapter}:${row.from}–${row.to}`);

/** `told`: the line says what only it says, so «Ver detalles» opens with it (see `cardStatusInDetails.ts`). */
export type CardWords = { line: string; strong: boolean; button?: string; told?: true };

/** The states whose button opens the work itself: a review asked again says «Revisar lo corregido» there. */
const REDO_BUTTON = new Set(["free", "toStart", "ownStep", "group", "groupOffered", "reviewing", "reviewOffered"]);

/**
 * The title of a review asked again after a correction, and why it is there: where the text was changed, by whom,
 * and what to look at. Without the task or the person (rows written before 4 December), it says less, never wrong.
 */
export function redoCardWords(card: Pick<BoardCard, "redo" | "taskName" | "situation">, t: T, language: UiLanguage, nameOf: NameOf = atLogin): { title: string; why: string } | undefined {
  const redo = card.redo;
  if (!redo?.ref) return undefined;
  const ref = redo.ref;
  const chapter = ref.split(":")[0] ?? "";
  const task = card.taskName ? localizeName(card.taskName, language) : "";
  const where = redo.from ? fill(t("tb.redoWhereTask"), { task: localizeName(redo.from, language), chapter }) : fill(t("tb.redoWhere"), { chapter });
  // Accepted by the team only when it was a proposal the team decided; a correction made in a tool, or a row that
  // does not say, is «se corrigió».
  const changed = redo.decided && redo.by
    ? fill(t("tb.redoAcceptedBy"), { where, who: nameOf(redo.by), ref })
    : redo.decided
      ? fill(t("tb.redoAccepted"), { where, ref })
      : redo.by
        ? fill(t("tb.redoCorrectedBy"), { where, who: nameOf(redo.by), ref })
        : fill(t("tb.redoCorrected"), { where, ref });
  // What to do only where the card opens the work: waiting, it would ask for what cannot be done yet.
  const look = REDO_BUTTON.has(card.situation.state) ? ` ${fill(t(task ? "tb.redoLook" : "tb.redoLookAny"), { ref, task })}` : "";
  return { title: fill(t("tb.redoTitle"), { ref }), why: `${changed}${look}` };
}

/** The line and the button of a card. `button` is absent when there is nothing to press. */
export function cardWords(card: BoardCard, opts: { t: T; language: UiLanguage; externalTool: boolean; now: Date; nameOf?: NameOf; /** Whose card it is: what a step dealt verse by verse has for them. */ login?: string }): CardWords {
  const { t, language } = opts;
  const nameOf = opts.nameOf ?? atLogin;
  const { situation, action } = card;
  const step = "step" in action ? action.step : undefined;
  const words = stepCardWords(card.task?.id ?? "", step, language);
  const people = situation.who ?? [];
  // One name as the line has it («Bea»), several as a list («Ana, Bea y 1 más»), and the line without a name when
  // the work has nobody to name: «@ corrigió» named nobody. The words carry no «@»: `nameOf` puts it on a login.
  const who = people.map(nameOf).join(", ");
  const named = (one: MessageKey, many: MessageKey | undefined, nobody: MessageKey) =>
    !people.length ? t(nobody) : people.length > 1 && many ? fill(t(many), { who: peopleList(people, t, nameOf) }) : fill(t(one), { who: many ? peopleList(people, t, nameOf) : who });
  const name = step ? stepLabel(step, language) : card.taskName ? localizeName(card.taskName, language) : "";
  const chapter = chapterFromIssue(card.issue);
  // Opens a tool: what a card waiting on others may still do (look at the review, at one's answers).
  const opensTool = action.kind === "begin" || action.kind === "continue";
  const opensStep = action.kind === "none" && "step" in action && Boolean(action.step?.solverAppId);
  const start = opts.externalTool ? t("tb.study") : stepButton(step, language, card.task?.id) || t("tb.begin");
  // What pressing an «approveStep» card does: it approves, there and then (`approveStepOnIssue`). Its button says so;
  // «Mirar de nuevo el borrador» on it approved without opening anything.
  const approve = action.kind === "approveStep" ? fill(t("tb.approveStep"), { step: name }) : undefined;
  const strong = situation.section === "mine";
  // A review asked again after a correction goes in by its own name: «Revisar lo corregido».
  // Not over a button that approves there and then, nor over the words of a tool that opens elsewhere.
  const redoButton = card.redo && card.group !== "done" && action.kind !== "approveStep" && !opts.externalTool ? t("tb.redoButton") : undefined;
  const say = (line: string, button?: string): CardWords => ({ line, strong, ...(button ? { button: redoButton && REDO_BUTTON.has(situation.state) ? redoButton : button } : {}) });

  switch (situation.state) {
    case "free":
      return say(t("tc.line.free"), action.kind === "begin" ? start : undefined);
    case "nextBook":
      return say(t("tc.line.nextBook"));
    case "held":
      return say(card.holdText ? nameMentions(localizeHold(card.holdText, language), nameOf) : t("tc.line.held"));
    case "toStart":
      // «Su pasaje» only of a passage: an article, or work added by hand, is not one.
      return say(t(/^\d/.test(card.place.trim()) ? "tc.line.toStart" : "tc.line.toStartItem"), start);
    case "ownStep":
      return say(words.line || fill(t("tc.line.ownStep"), { step: name }), opts.externalTool ? t("tb.study") : words.continue || stepButton(step, language, card.task?.id) || t("tc.btn.continue"));
    case "finishStep":
      return say(fill(t("tc.line.finishStep"), { step: name }), fill(t("tb.stepFinishNamed"), { step: name }));
    case "noReviewer":
      return say(t("tc.line.noReviewer"));
    case "beingReviewed":
      return say(named("tc.line.beingReviewed", "tc.line.beingReviewedMany", "tc.line.noReviewer"), opensTool ? t("tc.btn.seeReview") : undefined);
    case "unopened":
      // Nobody has opened what she handed in: she may still take it back (Abel, 4 December 2026).
      return say(people.length ? fill(t("mw.notOpenedYet"), { who: peopleList(people, t, nameOf) }) : t("tc.line.noReviewer"), t("tc.btn.retake"));
    case "changesAsked":
      // A tool outside Taller keeps its own words («Estudiar (se abre aparte)»): without them the card had no way in.
      return say(t("tc.line.changesAsked"), opensTool ? (opts.externalTool ? start : t("tc.btn.correct")) : undefined);
    case "correcting":
      return say(t("tc.line.correcting"), opensTool ? (opts.externalTool ? start : t("tc.btn.keepCorrecting")) : undefined);
    case "yourAgreement":
      return say(named("tc.line.yourAgreement", "tc.line.yourAgreementMany", "tc.line.toDeliver"), opensTool ? t("tc.btn.seeReview") : approve);
    case "toDeliver":
      return say(t("tc.line.toDeliver"), t("tc.btn.deliver"));
    case "done":
    case "withdrawn":
      return say(fill(t(situation.state === "done" ? "tb.doneAt" : "tb.withdrawnAt"), { when: formatRelativeEs(card.issue.closed_at ?? card.issue.updated_at ?? "", opts.now, language) }));
    case "reviewOffered":
      return say(fill(t("tc.line.reviewOffered"), { who }), who ? fill(t("tc.btn.reviewOf"), { who }) : stepButton(step, language, card.task?.id) || t("tc.btn.join"));
    case "reviewing":
      return say(fill(t("tc.line.reviewing"), { who }), approve ?? (action.kind === "begin" ? start : t("tc.btn.keepReviewing")));
    case "askedChanges":
      return say(named("tc.line.askedChanges", undefined, "tc.line.askedChangesAnon"), opensTool || opensStep ? t("tc.btn.seeMyReview") : undefined);
    case "authorCorrecting":
      return say(named("tc.line.authorCorrecting", undefined, "tc.line.authorCorrectingAnon"), opensTool || opensStep ? t("tc.btn.seeMyReview") : undefined);
    case "correctedLook":
      return say(named("tc.line.correctedLook", undefined, "tc.line.correctedLookAnon"), approve ?? (opensTool ? t("tc.btn.lookAgain") : undefined));
    case "authorDelivers":
      return say(named("tc.line.authorDelivers", undefined, "tc.line.authorDeliversAnon"), opensStep ? t("tc.btn.seeMyReview") : undefined);
    case "othersApprove":
      return say(people.length ? fill(t("tc.line.othersApprove"), { who }) : t("tc.line.othersApproveTeam"), opensTool && step?.solverAppId ? t("tc.btn.seeMyReview") : undefined);
    case "othersTurn":
      return say(people.length ? fill(t("tc.line.othersTurn"), { who: peopleList(people, t, nameOf) }) : t("tc.line.othersTurnNobody"));
    case "cannotTake":
      return say(t("tc.line.cannotTake"));
    case "groupNotYet":
      return say(t("tc.line.groupNotYet"));
    case "groupOffered": {
      const offer = words.offer ? fill(words.offer, { n: chapter }) : chapter ? fill(t("tc.line.groupOffered"), { step: name, n: chapter }) : fill(t("tc.line.groupOfferedNoChapter"), { step: name });
      return say(offer, words.join || stepButton(step, language, card.task?.id) || t("tc.btn.join"));
    }
    case "group": {
      // A step whose verses Taller deals: what is there for this person, said as theirs (Abel, 3 December 2026).
      const progress = parseTaskProgressMarker(card.issue.body ?? "");
      // Whoever coordinates and is not seated has no step of their own here: what waits on them is in any of them.
      const fixStep = opts.login ? (card.task?.steps ?? []).find((s) => (dealtTurn(progress, s, opts.login!)?.fix ?? 0) > 0) : undefined;
      const turnStep = step ?? fixStep;
      const turn = turnStep && opts.login ? dealtTurn(progress, turnStep, opts.login) : undefined;
      if (turn && !approve) {
        // What is there for this person is said only here, not by the button: the panel opens with it.
        const told = (said: CardWords): CardWords => ({ ...said, told: true });
        // A conversation that waits on them comes first, as Taller gives it first (Abel, 4 December 2026).
        if (turn.talk) return told(say(fill(t(turn.talk === 1 ? "tc.line.dealtTalkOne" : "tc.line.dealtTalk"), { n: turn.talk }), t("tc.btn.dealtTalk")));
        // A correction of the draft past its time, to whoever coordinates (Abel, 8 December).
        if (turn.fix) return told(say(fill(t(turn.fix === 1 ? "tc.line.dealtFixOne" : "tc.line.dealtFix"), { n: turn.fix }), t("tc.btn.dealtTalk")));
        if (turn.own) return told(say(t("tc.line.dealtOwn"), t("tc.btn.dealtOwn")));
        // Verses aligned here and verses that came aligned are said apart; both, as verses to review.
        if (turn.review && turn.check) return told(say(fill(t("tc.line.dealtReviewMixed"), { n: turn.review + turn.check }), t("tc.btn.dealtReview")));
        if (turn.review) return told(say(fill(t(turn.review === 1 ? "tc.line.dealtReviewOne" : "tc.line.dealtReview"), { n: turn.review }), t("tc.btn.dealtReview")));
        if (turn.check) return told(say(fill(t(turn.check === 1 ? "tc.line.dealtCheckOne" : "tc.line.dealtCheck"), { n: turn.check }), t("tc.btn.dealtCheck")));
        if (turn.free) return told(say(fill(t(turn.free === 1 ? "tc.line.dealtFreeOne" : "tc.line.dealtFree"), { n: turn.free }), words.continue || stepButton(step, language, card.task?.id) || t("tc.btn.continue")));
      }
      const line = card.arrivals ? arrivedLine(card.arrivals, t) : words.line || fill(t("tc.line.group"), { step: name });
      const button = approve ?? (words.continue || stepButton(step, language, card.task?.id) || t("tc.btn.continue"));
      return say(line, button);
    }
    case "groupWaits":
      // Nothing is given ahead of time: it is there to open, not something waiting on the person.
      return say(t("tc.line.dealtNothing"), opensTool ? t("tc.btn.dealtLook") : undefined);
    case "answered":
      return say(t("tc.line.answered"), opensStep ? t("tb.seeMine") : undefined);
    case "coordination": {
      const n = card.coordinationDue!;
      return say(fill(t(n === 1 ? "tc.line.coordinationOne" : "tc.line.coordination"), { n }), t("tc.btn.seePointsShort"));
    }
    case "noAgreement": {
      const points = step ? pointsWithoutAgreement(parseTaskProgressMarker(card.issue.body ?? ""), step) : undefined;
      // Those only short of answers that count are not a disagreement: the line counts the others.
      const left = points?.count === undefined ? undefined : Math.max(1, points.count - (points.short ?? 0));
      const line = left === undefined ? t("tc.line.noAgreementSome") : fill(t(left === 1 ? "tc.line.noAgreementOne" : "tc.line.noAgreement"), { n: left });
      return say(line, opensStep ? t("tc.btn.seePoints") : undefined);
    }
    case "needsCounted": {
      const short = step ? pointsWithoutAgreement(parseTaskProgressMarker(card.issue.body ?? ""), step)?.short : undefined;
      const line = !short ? t("tc.line.needsCountedSome") : fill(t(short === 1 ? "tc.line.needsCountedOne" : "tc.line.needsCounted"), { n: short });
      return say(line, opensStep ? t("tc.btn.seePointsShort") : undefined);
    }
    case "approved":
      return say(t("tc.line.approved"));
    case "groupToDeliver": {
      const last = card.task?.steps?.at(-1);
      const wholeChapter = /^\d+$/.test(card.place.trim());
      return say(fill(t("tc.line.groupToDeliver"), { step: last ? stepLabel(last, language) : name }), t(wholeChapter ? "tc.btn.deliverChapter" : "tc.btn.deliver"));
    }
    case "decide":
      return say(t("tc.line.decide"), t("tb.vote"));
    case "proposals": {
      const left = card.proposalList?.open ?? 0;
      const line = card.proposalList ? (left ? fill(t(left === 1 ? "tb.proposalsLeftOne" : "tb.proposalsLeft"), { n: left }) : t("tb.proposalsDecided")) : "";
      return say(line, t("tb.proposals"));
    }
    case "paused":
      return say(t("tc.line.paused"), pausedButton(card, start, name, t, language));
  }
}

/** A project set aside keeps what its card offered, as a way in. */
function pausedButton(card: BoardCard, start: string, name: string, t: T, language: UiLanguage): string | undefined {
  const { action } = card;
  if (action.kind === "begin" || action.kind === "continue") return action.kind === "begin" ? start : stepButton(action.step, language, card.task?.id) || t("tc.btn.continue");
  if (action.kind === "deliver") return t("tc.btn.deliver");
  if (action.kind === "claimStep") return stepButton(action.step, language, card.task?.id) || t("tc.btn.join");
  if (action.kind === "approveStep") return fill(t("tb.approveStep"), { step: name });
  if (action.kind === "vote") return t("tb.vote");
  if (action.kind === "proposals") return t("tb.proposals");
  return undefined;
}

/** «Llegaron 3 de 5 pasajes. Ya puede leerlos.», or «Llegó todo el capítulo.». */
export function arrivedLine(arrivals: ReadingArrivals, t: T): string {
  const total = arrivals.arrived.length + arrivals.missing.length;
  return arrivals.missing.length ? fill(t("tc.line.arrived"), { a: arrivals.arrived.length, b: total }) : t("tc.line.arrivedAll");
}

/** What «Ver detalles» says of a group reading: what arrived, what is missing and with whom, who joined. */
export function arrivalDetails(arrivals: ReadingArrivals, t: T, nameOf: NameOf = atLogin): string[] {
  const rows: string[] = [];
  if (arrivals.arrived.length) {
    rows.push(fill(t("tc.arrived.list"), { list: arrivals.arrived.map((row) => rangeText(arrivals.chapter, row)).join(" · "), a: arrivals.arrivedVerses, b: arrivals.totalVerses }));
  }
  for (const row of arrivals.missing) {
    const range = rangeText(arrivals.chapter, row);
    rows.push(row.who ? fill(t("tc.arrived.missing"), { range, who: nameOf(row.who) }) : fill(t("tc.arrived.missingNobody"), { range }));
  }
  if (arrivals.joined.length) rows.push(fill(t("tc.arrived.joined"), { who: peopleList(arrivals.joined, t, nameOf) }));
  return rows;
}

/** Where a piece of work goes once handed in, in words: a step (of the same chapter), or a phase. */
function goesTo(target: PathNext | undefined, chapter: number, keys: { step: MessageKey; stepNoChapter: MessageKey; phase: MessageKey }, t: T, language: UiLanguage): string | undefined {
  if (!target) return undefined;
  if (target.kind === "phase") return fill(t(keys.phase), { phase: phaseLabel(target.phase, language) });
  const step = stepLabel(target.step, language);
  return chapter ? fill(t(keys.step), { step, n: chapter }) : fill(t(keys.stepNoChapter), { step });
}

/** «Después pasa a «Lectura grupal» del capítulo 3.»: for whom the work is, in «Ver detalles». */
export function goesToLine(card: BoardCard, t: T, language: UiLanguage): string | undefined {
  if (!card.task || !card.bucket) return undefined;
  return goesTo(handOffTarget(card.task.id, card.bucket.board), chapterFromIssue(card.issue), { step: "tc.goesTo.step", stepNoChapter: "tc.goesTo.stepNoChapter", phase: "tc.goesTo.phase" }, t, language);
}

/** «Después pasa a «Lectura grupal» del capítulo 3.»: where a subtarea handed in goes, said to whoever did not hand it in. */
export function handedOnLine(issue: DcsIssue, taskId: string, board: Pick<AssignmentsDoc, "teams" | "phases">, t: T, language: UiLanguage): string | undefined {
  return goesTo(handOffTarget(taskId, board), chapterFromIssue(issue), { step: "tc.goesTo.step", stepNoChapter: "tc.goesTo.stepNoChapter", phase: "tc.goesTo.phase" }, t, language);
}

/** «Entregado. Pasa a «Lectura grupal» del capítulo 3.»: said once a delivery went well, so the card is not thought lost. */
export function deliveredNotice(issue: DcsIssue, taskId: string, board: Pick<AssignmentsDoc, "teams" | "phases">, t: T, language: UiLanguage): string | undefined {
  return goesTo(handOffTarget(taskId, board), chapterFromIssue(issue), { step: "tc.delivered.step", stepNoChapter: "tc.delivered.stepNoChapter", phase: "tc.delivered.phase" }, t, language);
}
