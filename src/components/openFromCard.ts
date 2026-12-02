import type { DcsIssue } from "@ip-lms/dcs-client";
import type { UiLanguage } from "../config/types";
import type { GtSession } from "../dcs/auth";
import { handInSubtask } from "../dcs/handIn";
import { claimIssue, isIssueUnassigned, issueIsInProgress, markIssueInProgress } from "../dcs/issues";
import { cardOpensOutside, cardTool } from "../domain/cardTool";
import type { BoardCard } from "../domain/myTasksBoard";
import { issueTaskId } from "../domain/myTasks";
import { subtaskName } from "../domain/noticeText";
import { recordOwnAction } from "../domain/pendingEvents";
import { stepPurpose } from "../domain/processes";
import { isProposalList } from "../domain/proposalList";
import { forgetOpenedFrom, noteOpenedFrom, type OpenedFrom } from "../domain/returnTo";
import { buildSolverLaunchContext, openSolverApp } from "../domain/solverLaunch";
import { findSolverApp, resolveSolverForIssue, type SolverApp, type SolversCatalog } from "../domain/solvers";
import { localizeName } from "../domain/templateNames";
import type { AssignmentsDoc, TaskStep } from "../domain/types";
import { guideSeen, taskGuideKeys } from "../guide";
import type { MessageKey } from "../i18n/messages";
import { deliveredNotice } from "./cardWords";

/**
 * What a card's button does to open its task, shared by «Mis tareas» and «Mi trabajo» (Abel, 2 December 2026: a
 * button of «Mi trabajo» went through «Mis tareas» before the task opened; it opens it from where it is now).
 */
export type CardSpace = { session: GtSession; pmOrg: string; lang: string; contentOrg: string; catalog: SolversCatalog };

type Translate = (key: MessageKey) => string;

/**
 * The step a card opens for the first time in a tool of Taller, when the process says what it is for: it is said in
 * «De qué trata esta tarea» first. Not to whoever saw what it is for already (in the tool, or in the card «En esta
 * tarea» it had before).
 */
export function introStepOf(card: BoardCard, catalog: SolversCatalog, language: UiLanguage): TaskStep | null {
  const a = card.action;
  const step = a.kind === "begin" || a.kind === "continue" || a.kind === "claimStep" ? a.step : undefined;
  if (!step || !card.task || !step.solverAppId || cardOpensOutside(card, catalog)) return null;
  // The screen of tuning notes and key words says what its task is about itself, every time it opens.
  if (/#\/solver\/afinar\?step=(notas|palabras)\b/.test(cardTool(card, catalog)?.launchUrl ?? "")) return null;
  if (!stepPurpose(card.task.id, step, language).purpose) return null;
  const keys = taskGuideKeys(card.task.id, step.id);
  if (guideSeen(keys.intro) || guideSeen(keys.purpose)) return null;
  try {
    if (localStorage.getItem(`taller-af-welcome:${card.task.id}:${step.id}`) === "1" || localStorage.getItem(`taller-af-welcome:${card.task.id}`) === "1") return null;
  } catch {
    /* private window: the window shows */
  }
  return step;
}

/** The step a card's button opens its tool at, for the buttons that open a tool (`opensTheTask`, but «Entregar»). */
export function cardStep(card: BoardCard): TaskStep | undefined {
  const a = card.action;
  if (a.kind === "begin" || a.kind === "continue") return a.step;
  if (a.kind === "none" && (a.why === "othersAnswer" || a.why === "assigneeDelivers")) return a.step;
  return undefined;
}

export type Opened = { kind: "proposals" } | { kind: "tool"; app: SolverApp; said: string };

/**
 * Opens the tool of a subtarea, at a step when one is given. A list of proposals opens on its list instead, whichever
 * step of it is opened (the tool of its task opened on one verse): said back, for the screen to open it. Throws, with
 * words for the person, when there is no tool or no context for it. `from`: the screen its «Cerrar» goes back to.
 */
export function openTaskTool(
  space: CardSpace,
  issue: DcsIssue,
  board: AssignmentsDoc,
  opts: { step?: TaskStep; app?: SolverApp; newTab?: boolean; from: OpenedFrom },
  t: Translate,
  language: UiLanguage,
): Opened {
  if (isProposalList(board.settings, issue)) return { kind: "proposals" };
  const { session, pmOrg, lang, contentOrg, catalog } = space;
  const app = opts.app || (opts.step?.solverAppId ? findSolverApp(catalog, opts.step.solverAppId) : undefined) || resolveSolverForIssue(catalog, board, issue);
  if (!app) throw new Error(t("mt.noTool"));
  const ctx = buildSolverLaunchContext({ username: session.username, lang, pmOrg, contentOrg, board, issue, stepId: opts.step?.id, stepName: opts.step?.name });
  if (!ctx) throw new Error(t("mt.noContext"));
  const opened = openSolverApp(app, ctx, { newTab: opts.newTab });
  // Once it opened (a tool that cannot open leaves nothing noted). In this window its «Cerrar» goes back there; one in
  // its own window (asked for, or a tool that always opens outside) closes with it, and nothing older is left here.
  if (opts.newTab || opened !== window) forgetOpenedFrom();
  else noteOpenedFrom(issue.number, opts.from);
  const n = subtaskName(issue, language);
  const said = opts.step
    ? t("mt.openingStep").replace("{app}", app.name).replace("{step}", localizeName(opts.step.name, language)).replace("{n}", n)
    : t("mt.openingFor").replace("{app}", app.name).replace("{n}", n);
  return { kind: "tool", app, said };
}

/** Marks a subtarea as in progress once its tool opened; whether it was marked now. */
export async function markStarted(space: Pick<CardSpace, "session" | "pmOrg">, issue: DcsIssue): Promise<boolean> {
  if (issueIsInProgress(issue)) return false;
  await markIssueInProgress(space.session, space.pmOrg, issue);
  return true;
}

/**
 * «Empezar» on a subtarea nobody holds: it is taken first. The card offers it only to whoever may take it, and only
 * once nothing holds it back (`buildBoard`). Whether it was taken now.
 */
export async function takeIfFree(space: Pick<CardSpace, "session" | "pmOrg">, issue: DcsIssue): Promise<boolean> {
  if (!isIssueUnassigned(issue)) return false;
  await claimIssue(space.session, space.pmOrg, issue.number);
  return true;
}

export type HandedIn = { said: string; warning?: string };

/**
 * Hands a subtarea in, and says where the work went («Entregado. Pasa a «Lectura grupal» del capítulo 3.»), or the
 * conflict to decide, which is what the person has to do next. `nextBook`: whoever coordinates is told when this
 * delivery calls for the next book (books overlap by phase), unless a later book is open already.
 */
export async function handInCard(
  space: Omit<CardSpace, "catalog">,
  issue: DcsIssue,
  board: AssignmentsDoc,
  opts: { nextBook: boolean; onStaging?: () => void },
  t: Translate,
  language: UiLanguage,
): Promise<HandedIn> {
  const { session, pmOrg, lang, contentOrg } = space;
  const { merge, posted, publishError } = await handInSubtask({ session, pmOrg, lang, contentOrg, board, issue, nextBook: opts.nextBook, onStaging: opts.onStaging });
  const own = { host: session.host, username: session.username, pmOrg };
  const n = subtaskName(issue, language);
  let conflictNote = "";
  if (posted) {
    for (const item of posted.ownItems) recordOwnAction(own, issue.number, { ...item, reconcileKey: item.key, key: `local:${item.key}` });
    conflictNote = posted.unknownOther.length ? t("mt.unknownOther").replace("{who}", posted.unknownOther.join(", ")) : "";
  }
  const warning = publishError ? t("mt.closedNoConflict").replace("{n}", n).replace("{err}", publishError) : undefined;
  const conflicts = merge.conflicts.length;
  const handedTo = deliveredNotice(issue, issueTaskId(issue), board, t, language);
  const said =
    merge.status === "verses" && conflicts
      ? t("mt.closedVersesConflict").replace("{n}", n).replace("{c}", String(conflicts)).replace("{note}", conflictNote)
      : (handedTo ??
        (merge.status === "verses" ? t("mt.closedVerses").replace("{n}", n) : merge.status === "merged" ? t("mt.closedMerged").replace("{n}", n) : t("mt.closedPlain").replace("{n}", n)));
  return { said, ...(warning ? { warning } : {}) };
}
