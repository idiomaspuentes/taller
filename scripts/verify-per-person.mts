/**
 * Released person by person (`WaitRule.perPerson`, Abel, 3 December): in the tuning chain (Frases con nota → Palabras
 * clave → Alinear) whoever answered everything in the awaited step of the chapter goes on to the next task, while the
 * rest of the team still sees it waiting. The chapter's Validación still waits for everything.
 */
import assert from "node:assert/strict";
import type { DcsIssue } from "@ip-lms/dcs-client";
import type { AssignmentsDoc, ProjectTask, TaskStep, WaitRule } from "../src/domain/types";
import { answeredEverything, openVersesAhead, releasedFor, waitBlocks } from "../src/domain/waits";
import { upgradeBoardToWorkflow } from "../src/domain/workflows";
import { markStepDone } from "../src/domain/taskProgress";
import { normalizeWaitRules } from "../src/domain/waitRules";
import { emptyTaskProgress, parseTaskProgressMarker, upsertTaskProgressInBody, withStepWork } from "../src/domain/taskProgress";
import { approveStep, claimStep } from "../src/domain/stepClaim";
import { classifyToday } from "../src/domain/teamToday";
import { shippedWorkflow } from "../src/domain/processes";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const answered: TaskStep = { id: "revisar", name: "Revisar", claimMode: "pool", minAssignees: 2, maxAssignees: 6, closing: "consensus", minAgree: 2 } as TaskStep;
const aligning: TaskStep = { id: "alinear", name: "Alinear", claimMode: "pool", minAssignees: 1, maxAssignees: 6 } as TaskStep;

function task(id: string, name: string, phaseId: string, waitsFor: WaitRule[] | undefined, steps: TaskStep[]): ProjectTask {
  return { id, name, description: "", phaseId, memberIds: [], scope: ["tpl"], rules: [{ resource: "tpl", articleFilter: "pending" }], waitsFor, steps } as ProjectTask;
}

const board: Pick<AssignmentsDoc, "teams" | "phases"> = {
  phases: [
    { id: "af", name: "Afinación", slug: "afinacion", order: 0 },
    { id: "val", name: "Validación", slug: "validacion", order: 1 },
  ],
  teams: [
    task("desafios", "Frases con nota TPL", "af", undefined, [answered]),
    task("palabras", "Palabras clave TPL", "af", [{ taskId: "desafios", scope: "chapter", perPerson: true }], [answered]),
    task("alinear", "Alinear TPL", "af", [{ taskId: "palabras", scope: "chapter", perPerson: true }], [aligning]),
    task("validar", "Validar", "val", [{ phaseId: "af", scope: "chapter" }], [aligning]),
  ],
};
// The same plan as it was before: its rules keep no `perPerson`.
const oldBoard: typeof board = { ...board, teams: board.teams.map((t) => ({ ...t, waitsFor: t.waitsFor?.map(({ perPerson: _p, ...rest }) => rest) })) };

let n = 0;
function issue(taskId: string, title: string, progress = emptyTaskProgress()): DcsIssue {
  n++;
  const marker = JSON.stringify({ schema: "gateway-work-order-1", key: `${taskId}|p-1-1`, book: "EZR", teamId: taskId, resource: "tpl", portionIds: ["p-1-1"], itemIds: [] });
  const body = upsertTaskProgressInBody(`<!-- gateway-work-order ${marker} -->`, progress);
  return { id: n, number: n, title, state: "open", body, labels: [{ name: `pm/tarea:${taskId}` }], assignee: null, assignees: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString() } as unknown as DcsIssue;
}

/** Palabras clave of chapter 1: ana and bea sit in it; only ana answered everything; points left at verses 3 and 5. */
function wordsInCourse(): DcsIssue {
  let progress = emptyTaskProgress();
  for (const who of ["ana", "bea"]) progress = claimStep(progress, answered, who);
  progress = approveStep(progress, answered, "ana");
  progress = withStepWork(progress, "revisar", { done: 20, total: 22, open: 2, openVerses: [5, 3, 3] });
  return issue("palabras", "EZR 1 · Palabras clave TPL", progress);
}

const words1 = wordsInCourse();
const align1 = issue("alinear", "EZR 1 · Alinear TPL");
const validate1 = issue("validar", "EZR 1 · Validar");
const open = [words1, align1, validate1];

test("normalizeWaitRules guarda perPerson solo en una espera de una tarea del mismo capítulo", () => {
  assert.deepEqual(normalizeWaitRules([{ taskId: "a", scope: "chapter", perPerson: true }]), [{ taskId: "a", scope: "chapter", perPerson: true }]);
  assert.deepEqual(normalizeWaitRules([{ taskId: "a", scope: "portion", perPerson: true }]), [{ taskId: "a", scope: "portion" }]);
  assert.deepEqual(normalizeWaitRules([{ phaseId: "f", scope: "chapter", perPerson: true }]), [{ phaseId: "f", scope: "chapter" }]);
  assert.deepEqual(normalizeWaitRules([{ taskId: "a", scope: "chapter", source: true, perPerson: true }]), [{ taskId: "a", scope: "chapter", source: true }]);
});

test("respondió todo: quien aprobó el paso en curso que el equipo responde, nadie más", () => {
  assert.equal(answeredEverything("ana", words1, board), true);
  assert.equal(answeredEverything("ANA ", words1, board), true, "sin distinguir mayúsculas ni espacios");
  assert.equal(answeredEverything("bea", words1, board), false, "bea todavía no respondió todo");
  assert.equal(answeredEverything("", words1, board), false);
  // A step nobody answers as a team (no minAgree) never releases anybody.
  assert.equal(answeredEverything("ana", align1, board), false);
});

test("la alineación del capítulo se abre para ana y sigue esperando para bea y para el equipo", () => {
  assert.equal(waitBlocks(align1, board, open, undefined, "ana").length, 0, "ana ya respondió todo en Palabras clave");
  assert.equal(waitBlocks(align1, board, open, undefined, "bea").length, 1, "bea no");
  assert.equal(waitBlocks(align1, board, open).length, 1, "sin persona (la vista del equipo) espera como siempre");
});

test("su tarjeta dice de qué tarea se adelantó; a quien sigue esperando no le dice nada", () => {
  const ahead = releasedFor(align1, board, open, "ana");
  assert.deepEqual(ahead.map((block) => block.rule.taskId), ["palabras"]);
  assert.deepEqual(releasedFor(align1, board, open, "bea"), []);
  assert.deepEqual(releasedFor(align1, board, open, ""), []);
});

test("la Validación del capítulo sigue esperando a todo, también para ana", () => {
  assert.equal(waitBlocks(validate1, board, open, undefined, "ana").length, 1);
});

test("un plan de antes, sin perPerson en sus reglas, no suelta a nadie", () => {
  assert.equal(waitBlocks(align1, oldBoard, open, undefined, "ana").length, 1);
  assert.deepEqual(releasedFor(align1, oldBoard, open, "ana"), []);
});

test("los versículos con puntos abiertos se guardan ordenados y una vez cada uno, y la alineación los marca", () => {
  const work = parseTaskProgressMarker(words1.body ?? "").steps?.revisar?.work;
  assert.deepEqual(work?.openVerses, [3, 5]);
  assert.deepEqual(openVersesAhead(align1, board, open), [{ taskId: "palabras", verses: [3, 5] }]);
  assert.deepEqual(openVersesAhead(align1, oldBoard, open), [], "sin perPerson no hay nada que marcar");
});

test("un paso ya cerrado no marca versículos: su última lista quedó vieja", () => {
  const progress = markStepDone(parseTaskProgressMarker(words1.body ?? ""), "revisar");
  const closed = { ...words1, body: upsertTaskProgressInBody(words1.body ?? "", progress) } as DcsIssue;
  assert.deepEqual(openVersesAhead(align1, board, [closed, align1, validate1]), []);
});

test("traer una versión nueva del proceso nunca enciende perPerson en un plan existente", () => {
  const fcr = shippedWorkflow("fcr-base")!;
  const noWaits = { ...fcr.tasks.find((t) => t.id === "alinear-tpl")!, waitsFor: undefined } as unknown as ProjectTask;
  const plan = { schema: "gateway-assignments-2", projectId: "EZR", book: "EZR", lang: "es-419", phases: fcr.phases, teams: [noWaits], workflowId: fcr.id, workflowVersion: 0 } as unknown as AssignmentsDoc;
  const after = upgradeBoardToWorkflow(plan, fcr).board;
  const rules = after.teams.flatMap((t) => t.waitsFor ?? []);
  assert.ok(rules.length, "las esperas que faltaban se agregan");
  assert.ok(rules.every((rule) => !rule.perPerson), "pero sin soltar por persona");
});

test("Equipo hoy: empezada por algunos cuando alguien ya está en ella; esperando mientras nadie", () => {
  let seated = emptyTaskProgress();
  seated = claimStep(seated, aligning, "ana");
  const started = { ...align1, body: upsertTaskProgressInBody(align1.body ?? "", seated) } as DcsIssue;
  const withAna = classifyToday({ issues: [words1, started, validate1], board, now: new Date() });
  assert.deepEqual(withAna.running.filter((row) => row.issue.number === align1.number).map((row) => row.reason), ["Empezada por algunos"]);
  const nobody = classifyToday({ issues: open, board, now: new Date() });
  assert.ok(nobody.waiting.some((row) => row.issue.number === align1.number));
});

test("el paquete del FCR suelta por persona solo Palabras clave y Alinear (TPL y TPS)", () => {
  const fcr = shippedWorkflow("fcr-base");
  assert.ok(fcr, "fcr-base está en el paquete");
  const released = fcr!.tasks.flatMap((t) => (t.waitsFor ?? []).filter((w) => w.perPerson).map((w) => `${t.id}<${w.taskId}`)).sort();
  assert.deepEqual(released, ["alinear-tpl<palabras-tpl", "alinear-tps<palabras-tps", "palabras-tpl<desafios-tpl", "palabras-tps<desafios-tps"]);
  for (const t of fcr!.tasks) {
    for (const w of (t.waitsFor ?? []).filter((rule) => rule.perPerson)) {
      const awaited = fcr!.tasks.find((other) => other.id === w.taskId);
      assert.ok(awaited?.steps?.some((step) => step.minAgree), `${w.taskId} tiene un paso que el equipo responde`);
      assert.equal(w.scope, "chapter");
    }
  }
});

console.log(`verify-per-person: ${passed} checks passed.`);
