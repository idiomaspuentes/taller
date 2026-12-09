import { tallerConfig } from "../../taller.config";
import { DEFAULT_LOAD_LIMITS, type LoadLimits } from "./processLoad";
import type { ProcessPackage, WritingCheck } from "../config/types";
import { DEFAULT_SOLVERS_CATALOG } from "./solvers";
import { emptyAssignments, normalizeWorkflowTemplate } from "./store";
import type { AssignmentsDoc, Localized, StepOwnText, TaskStep, WorkflowTemplate } from "./types";
import { applyWorkflowToBoard } from "./workflows";
import { processProblems } from "./workflowCheck";

/**
 * The processes an organization works with are data: JSON packages listed in `taller.config.ts` (`processes/`).
 * This is the only door through which the engine sees them. Nothing here, or anywhere else in `src/`, names a
 * process, a phase, a task or a tool of its own (`verify:decoupling` checks it).
 */

/** Templates shipped with the app, as the process packages define them. */
/** The limits of a well shared out step: the organization's, over the engine's. */
export function loadLimits(): LoadLimits {
  return { ...DEFAULT_LOAD_LIMITS, ...tallerConfig.workLoad };
}

export function shippedWorkflows(packages: ProcessPackage[] = tallerConfig.processes): WorkflowTemplate[] {
  const out: WorkflowTemplate[] = [];
  const seen = new Set<string>();
  for (const pack of packages) {
    for (const raw of pack.workflows ?? []) {
      const workflow = normalizeWorkflowTemplate(raw);
      if (!workflow || seen.has(workflow.id)) continue;
      seen.add(workflow.id);
      out.push(workflow);
    }
  }
  return out;
}

/** A copy of a shipped template (its own arrays), to start a new one from. */
export function shippedWorkflow(id: string, packages: ProcessPackage[] = tallerConfig.processes): WorkflowTemplate | undefined {
  return shippedWorkflows(packages).find((workflow) => workflow.id === id);
}

/**
 * The phases and tasks of a process as a project would lay them out: how a book that has no project in Taller is
 * measured (`bookStanding.ts`). The process named, or the first one shipped.
 */
export function processPlan(id: string | undefined, space: { lang: string; contentOrg: string; pmOrg: string }): AssignmentsDoc | undefined {
  const workflow = (id && shippedWorkflow(id)) || shippedWorkflows()[0];
  return workflow ? applyWorkflowToBoard(emptyAssignments("TMP", space.lang, space.contentOrg, space.pmOrg), workflow) : undefined;
}

/**
 * The tool a step opens in the process as it is shipped now. A project keeps the copy of the process it was created
 * from: a step that got a screen later has none there, and trying it takes the screen from here.
 */
export function shippedStepTool(taskId: string, stepId: string, packages: ProcessPackage[] = tallerConfig.processes): string | undefined {
  for (const workflow of shippedWorkflows(packages)) {
    const tool = workflow.tasks.find((task) => task.id === taskId)?.steps?.find((step) => step.id === stepId)?.solverAppId;
    if (tool) return tool;
  }
  return undefined;
}

/**
 * Whether the changes proposed in a task are decided inside its card (`TaskStep.decisionsInside`): as the project has
 * its steps or, for a project made before the process said it, as the process is shipped now.
 */
export function decidesInside(task: { id: string; steps?: Pick<TaskStep, "id" | "decisionsInside">[] } | undefined, packages: ProcessPackage[] = tallerConfig.processes): boolean {
  if (!task) return false;
  if (task.steps?.some((step) => step.decisionsInside)) return true;
  const shipped = shippedWorkflows(packages).flatMap((workflow) => workflow.tasks.filter((row) => row.id === task.id))[0];
  const own = new Set((task.steps ?? []).map((step) => step.id));
  return Boolean(shipped?.steps?.some((step) => step.decisionsInside && own.has(step.id)));
}

/**
 * Whether the reviewer's approval of a step closes it and hands the work in (`TaskStep.reviewerHandsIn`): as the
 * project has the step or, for a project made before the process said it, as the process is shipped now.
 */
export function reviewerHandsIn(taskId: string, step: Pick<TaskStep, "id" | "reviewerHandsIn" | "includeAuthorInApproval"> | undefined, packages: ProcessPackage[] = tallerConfig.processes): boolean {
  if (!step?.includeAuthorInApproval) return false;
  if (step.reviewerHandsIn) return true;
  const shipped = shippedWorkflows(packages).flatMap((workflow) => workflow.tasks.filter((task) => task.id === taskId))[0]?.steps?.find((row) => row.id === step.id);
  return Boolean(shipped?.reviewerHandsIn);
}

/** The step as the process is shipped now, where a task of that id has it. */
function shippedStep(taskId: string, stepId: string, packages: ProcessPackage[]): TaskStep | undefined {
  return shippedWorkflows(packages).flatMap((workflow) => workflow.tasks.filter((task) => task.id === taskId))[0]?.steps?.find((row) => row.id === stepId);
}

/**
 * One text of a step, in `language`. The process says it: a plan keeps the copy of the step it was made with, and
 * that copy goes stale as the process is reworded (Ezra's alignment still said «Una cada palabra», 8 December). The
 * plan's copy is read only where the process has no such step or says nothing of it, or where the team wrote the
 * text itself in the plan's editor (`TaskStep.ownTexts`).
 */
function stepText(
  key: StepOwnText,
  mine: { text?: string; many?: Localized },
  now: { text?: string; many?: Localized } | undefined,
  own: StepOwnText[] | undefined,
  language: string,
): string | undefined {
  // The team's own text is read as it wrote it, emptied too: a button the team emptied is worded by the engine.
  if (own?.includes(key)) {
    // Emptied in a language of its own (while being edited, before it is saved), it is empty in that language.
    if (mine.many?.[language] !== undefined && !mine.many[language]!.trim()) return undefined;
    return localized(mine.text ?? "", mine.many, language) || undefined;
  }
  const from = now?.text ? now : mine;
  return from.text ? localized(from.text, from.many, language) : undefined;
}

/**
 * The button or description of a step as the team reads it now, in every language: what the plan's editor starts
 * from when the team writes its own (`TaskStep.ownTexts`), so that the languages it does not touch keep the
 * process's words and not an old copy.
 */
export function stepTextsNow(
  taskId: string,
  step: Pick<TaskStep, "id" | "actionLabel" | "actionLabels" | "description" | "descriptions" | "ownTexts">,
  key: "actionLabel" | "description",
  packages: ProcessPackage[] = tallerConfig.processes,
): { text?: string; many?: Localized } {
  const many = key === "actionLabel" ? "actionLabels" : "descriptions";
  const shipped = step.ownTexts?.includes(key) ? undefined : shippedStep(taskId, step.id, packages);
  const from = shipped?.[key] ? shipped : step;
  return { text: from[key], many: from[many] };
}

/**
 * What a step is for, what it is measured against, how it is done and what it asks (`purpose`, `criterion`,
 * `howTo`, `description`), in `language`, as the process says them now (see `stepText`).
 */
export function stepPurpose(
  taskId: string,
  step: Pick<TaskStep, "id" | "purpose" | "purposes" | "criterion" | "criteria" | "description" | "descriptions" | "howTo" | "howTos" | "ownTexts"> | undefined,
  language: string,
  packages: ProcessPackage[] = tallerConfig.processes,
): { purpose?: string; criterion?: string; description?: string; howTo?: string } {
  if (!step) return {};
  const shipped = shippedStep(taskId, step.id, packages);
  const out = {
    howTo: stepText("howTo", { text: step.howTo, many: step.howTos }, shipped && { text: shipped.howTo, many: shipped.howTos }, step.ownTexts, language),
    purpose: stepText("purpose", { text: step.purpose, many: step.purposes }, shipped && { text: shipped.purpose, many: shipped.purposes }, step.ownTexts, language),
    criterion: stepText("criterion", { text: step.criterion, many: step.criteria }, shipped && { text: shipped.criterion, many: shipped.criteria }, step.ownTexts, language),
    description: stepText("description", { text: step.description, many: step.descriptions }, shipped && { text: shipped.description, many: shipped.descriptions }, step.ownTexts, language),
  };
  return Object.fromEntries(Object.entries(out).filter(([, value]) => value)) as { purpose?: string; criterion?: string; description?: string; howTo?: string };
}

/** What the big button of a step says (`actionLabel`), in `language`, as the process says it now (see `stepText`). */
export function stepActionLabel(
  taskId: string | undefined,
  step: Pick<TaskStep, "id" | "actionLabel" | "actionLabels" | "ownTexts"> | undefined,
  language: string,
  packages: ProcessPackage[] = tallerConfig.processes,
): string {
  if (!step) return "";
  const shipped = taskId ? shippedStep(taskId, step.id, packages) : undefined;
  return stepText("actionLabel", { text: step.actionLabel, many: step.actionLabels }, shipped && { text: shipped.actionLabel, many: shipped.actionLabels }, step.ownTexts, language) ?? "";
}

/**
 * What a card says of a step (`TaskStep.card`), in `language`, as the process says it now (see `stepText`). Ezra and
 * Esther keep the plan they were made with, and would otherwise only ever get its words, or the general ones.
 */
export function stepCardWords(
  taskId: string,
  step: Pick<TaskStep, "id" | "card" | "ownTexts"> | undefined,
  language: string,
  packages: ProcessPackage[] = tallerConfig.processes,
): { line?: string; continue?: string; join?: string; offer?: string } {
  if (!step) return {};
  const own = step.card;
  const now = shippedStep(taskId, step.id, packages)?.card;
  if (!own && !now) return {};
  // The card goes whole: words from two versions of it would not read as one card.
  const from = step.ownTexts?.includes("card") && own ? own : now ?? own!;
  const pick = (key: "line" | "continue" | "join" | "offer", many: "lines" | "continues" | "joins" | "offers"): string | undefined => (from[key] ? localized(from[key]!, from[many], language) : undefined);
  const out = { line: pick("line", "lines"), continue: pick("continue", "continues"), join: pick("join", "joins"), offer: pick("offer", "offers") };
  return Object.fromEntries(Object.entries(out).filter(([, value]) => value)) as { line?: string; continue?: string; join?: string; offer?: string };
}

/**
 * The steps the process gives a task now that a project's copy of the task does not have. A project keeps the steps
 * it was created with (its lists, one for each text, where the process now has one for both): trying the step as it
 * is now takes it from here.
 */
export function shippedStepsMissing(task: { id: string; steps?: { id: string }[] }, packages: ProcessPackage[] = tallerConfig.processes): TaskStep[] {
  const have = new Set((task.steps ?? []).map((step) => step.id));
  const shipped = shippedWorkflows(packages).flatMap((workflow) => workflow.tasks.filter((row) => row.id === task.id))[0];
  return (shipped?.steps ?? []).filter((step) => !have.has(step.id));
}

/**
 * The tasks the process asks to look again at the verses of a text that was corrected (`TaskTemplate.redoAfter`),
 * by their ids. Read from the process as it is shipped: a project keeps the copy of the tasks it was created with,
 * which may be older than this.
 */
export function tasksToRedoAfter(resource: string, packages: ProcessPackage[] = tallerConfig.processes): string[] {
  const ids = shippedWorkflows(packages).flatMap((workflow) => workflow.tasks.filter((task) => task.redoAfter?.includes(resource)).map((task) => task.id));
  return [...new Set(ids)];
}

/**
 * Whether a task waits for the looks again at corrected verses of its chapter (`TaskTemplate.waitsForRedos`): as the
 * project has it or, for a project made before the process said it, as the process is shipped now.
 */
export function waitsForRedos(task: { id: string; waitsForRedos?: true } | undefined, packages: ProcessPackage[] = tallerConfig.processes): boolean {
  if (!task) return false;
  if (task.waitsForRedos) return true;
  return shippedWorkflows(packages).some((workflow) => workflow.tasks.some((row) => row.id === task.id && row.waitsForRedos));
}

/** `names[language]`, or the stored name. */
/** The titles of the sections left out of an article read to understand a point, of every package (see `readingOmits`). */
export function readingOmits(packages: ProcessPackage[] = tallerConfig.processes): string[] {
  return [...new Set(packages.flatMap((pack) => (Array.isArray(pack.readingOmits) ? pack.readingOmits.filter((x): x is string => typeof x === "string" && Boolean(x.trim())) : [])))];
}

/** The writing rules of every package, shown under a proposed note or article (see `writingChecks`). */
export function writingChecks(packages: ProcessPackage[] = tallerConfig.processes): WritingCheck[] {
  return packages.flatMap((pack) => (Array.isArray(pack.writingChecks) ? pack.writingChecks : []));
}

export function localized(name: string, names: Localized | undefined, language: string): string {
  return names?.[language]?.trim() || name;
}

/**
 * A question of a list as it is read: in the interface's language, and `{idioma}` said as the name of the language
 * of the project («¿El artículo ya está traducido y publicado en español?»), which a process cannot know.
 */
export function questionText(question: { text: string; texts?: Localized }, language: string, projectLang?: string): string {
  const text = localized(question.text, question.texts, language);
  if (!text.includes("{idioma}")) return text;
  let name = projectLang ?? "";
  try {
    name = (projectLang && new Intl.DisplayNames([language], { type: "language" }).of(projectLang.split("-")[0]!)) || name;
  } catch {
    /* an unknown code is said as it is */
  }
  return text.replace(/\{idioma\}/g, name);
}

/**
 * Stored name → name in `language`, for everything the packages define: the names of phases, tasks and steps (plans
 * and issue titles repeat them as plain text) and each package's own glossary of older names.
 */
export function processGlossary(language: string, packages: ProcessPackage[] = tallerConfig.processes): [string, string][] {
  const table = new Map<string, string>();
  const add = (name: string | undefined, names: Localized | undefined) => {
    const to = names?.[language]?.trim();
    if (name && to && to !== name) table.set(name, to);
  };
  for (const pack of packages) {
    for (const [from, to] of Object.entries(pack.glossary?.[language] ?? {})) if (from && to && from !== to) table.set(from, to);
  }
  for (const workflow of shippedWorkflows(packages)) {
    add(workflow.name, workflow.names);
    for (const phase of workflow.phases) add(phase.name, phase.names);
    for (const task of workflow.tasks) {
      add(task.name, task.names);
      for (const step of task.steps ?? []) add(step.name, step.names);
    }
  }
  return [...table];
}

// A package with a mistake is said out loud while developing, instead of being quietly repaired when read.
if (import.meta.env?.DEV) {
  for (const pack of tallerConfig.processes) {
    const problems = processProblems(pack, { tools: DEFAULT_SOLVERS_CATALOG.solvers, languages: tallerConfig.uiLanguages });
    if (problems.length) console.error([`El paquete de proceso «${pack.id}» tiene problemas:`, ...problems.map((problem) => `- ${problem}`)].join("\n"));
  }
}
