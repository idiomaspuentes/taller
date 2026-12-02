/**
 * Closing the group reading delivers its subtarea (#72). The reading has one step: whoever closes it is done, and
 * the task must not wait for one of those seated to find «Entregar mi trabajo» on their list. What comes after the
 * reading (Afinación) waits for that subtarea to be closed, so it can start as soon as the reading is closed.
 *
 * Walked against the mock Door43, which this test starts on a port of its own.
 *
 *   npm run verify:group-reading-close
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { DcsIssue } from "@ip-lms/dcs-client";
import { deliverSharedSubtask } from "../src/dcs/deliverShared";
import { listProjectIssues, publishWorkOrders } from "../src/dcs/issues";
import { saveProjectToDcs } from "../src/dcs/persist";
import { getPmIssue } from "../src/dcs/portionPr";
import { completeStepFromTool } from "../src/dcs/roundClose";
import { updateTaskProgress } from "../src/dcs/taskProgressUpdate";
import { issueTaskId } from "../src/domain/myTasks";
import { shippedWorkflow } from "../src/domain/processes";
import { deliverableFromTool } from "../src/domain/stepClaim";
import { isStepDone, parseTaskProgressMarker, withStepRuntime } from "../src/domain/taskProgress";
import type { AssignmentsDoc, InventoryDoc } from "../src/domain/types";
import { waitBlocks } from "../src/domain/waits";
import { applyWorkflowToBoard } from "../src/domain/workflows";
import type { WorkOrder } from "../src/domain/workOrder";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

const ORG = "es-419_gl";
const BOOK = "EST";
const people = ["ana", "bea", "carla"].map((id) => ({ id, name: id[0]!.toUpperCase() + id.slice(1) }));
const empty = { projectId: BOOK, book: BOOK, books: [BOOK], lang: "es-419", contentOrg: ORG, teams: [], phases: [], people, assignments: [], settings: { allowSelfAssign: true } } as unknown as AssignmentsDoc;
const board = applyWorkflowToBoard(empty, shippedWorkflow("fcr-base")!);
board.people = people;
for (const task of board.teams) {
  task.memberIds = people.map((p) => p.id);
  task.orgTeamName = "Equipo";
}

// The reading and what waits for it, found by what the process says of them rather than by name.
const reading = board.teams.find((task) => task.steps?.length === 1 && task.steps[0]!.solverAppId === "fcr-group-reading" && task.rules[0]?.resource === "tpl")!;
const readingStep = reading.steps![0]!;
const after = board.teams.find((task) => task.phaseId !== reading.phaseId && task.waitsFor?.some((rule) => rule.taskId === reading.id && rule.scope === "chapter"))!;

await test("el proceso tiene una lectura grupal de un solo paso, y una tarea de otra fase que la espera por capítulo", () => {
  assert.ok(reading, "hay lectura grupal del TPL");
  assert.equal(readingStep.closing, "consensus", "la lectura se cierra por acuerdo, desde su herramienta");
  assert.ok(after, "hay una tarea que espera a la lectura");
});

await test("cerrada la lectura, su subtarea se entrega desde la herramienta; antes, no", () => {
  const progress = withStepRuntime({ schema: "gateway-task-progress-1", doneStepIds: [] } as never, readingStep.id, { assignees: ["ana", "bea"], approvals: [] });
  assert.equal(deliverableFromTool({ teams: board.teams, taskId: reading.id, progress, closed: false }), false, "con la lectura abierta");
  const closed = { ...progress, doneStepIds: [readingStep.id] };
  assert.equal(deliverableFromTool({ teams: board.teams, taskId: reading.id, progress: closed, closed: false }), true, "con la lectura cerrada");
  assert.equal(deliverableFromTool({ teams: board.teams, taskId: reading.id, progress: closed, closed: true }), false, "ya entregada: no se entrega dos veces");
});

// ---------------------------------------------------------------- through Door43 (the mock)

const PORT = 8794;
const HOST = `http://localhost:${PORT}`;
const as = (who: string) => ({ host: HOST, username: who, token: `token-${who}`, scopes: [], scopesVersion: 3 }) as never;
const ana = as("ana");
const bea = as("bea");
const server = spawn(process.execPath, ["scripts/mock-door43/server.mjs"], { env: { ...process.env, MOCK_PORT: String(PORT), MOCK_PM_ORG: ORG, MOCK_NO_SEED: "1" }, stdio: "ignore" });
const up = async () => {
  for (let i = 0; i < 50; i++) {
    if (await fetch(`${HOST}/api/v1/user`, { headers: { authorization: "token token-ana" } }).then((r) => r.ok, () => false)) return true;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
};

try {
  assert.ok(await up(), "el Door43 simulado no arrancó");
  const portion = { id: "c1a", ref: "1:1-4", chapter: 1, verses: [1, 2, 3, 4], tpl: 1, tps: 1, notas: 1, preguntas: 1, tplItems: [], tpsItems: [], notasItems: [], preguntasItems: [], academia: [], palabras: [] };
  const inventory = { book: BOOK, lang: "es-419", contentOrg: ORG, portions: [portion], articles: [] } as unknown as InventoryDoc;
  const orderOf = (taskId: string): WorkOrder => {
    const task = board.teams.find((row) => row.id === taskId)!;
    return { key: `${BOOK}|${task.id}|c1a`, teamId: task.id, teamName: task.name, book: BOOK, resource: task.rules[0]!.resource as never, chapter: 1, portionIds: ["c1a"], itemIds: ["porcion:c1a"], itemTypes: ["porcion"], label: `1:1–4 · ${task.name}` };
  };
  await saveProjectToDcs({ session: ana, org: ORG, lang: "es-419", book: BOOK, assignments: board, inventory });
  await publishWorkOrders({ session: ana, org: ORG, board, inventory, orders: [orderOf(reading.id), orderOf(after.id)], retireOrphans: false });
  const issues = async () => (await listProjectIssues(ana, ORG, BOOK)).issues;
  const readingIssue = (await issues()).find((issue) => issueTaskId(issue) === reading.id)!;
  const afterIssue = (await issues()).find((issue) => issueTaskId(issue) === after.id)!;
  assert.ok(readingIssue && afterIssue, "las dos subtareas se publicaron");
  // Both read straight from Door43: the project listing keeps a copy on the device, refreshed by its own rules.
  const holdsAfter = async () => {
    const both = await Promise.all([readingIssue, afterIssue].map((issue) => getPmIssue(ana, ORG, issue.number)));
    const open = both.filter((issue: DcsIssue) => issue.state !== "closed");
    return waitBlocks(afterIssue, board, open).some((block) => block.issues.some((issue) => issue.number === readingIssue.number));
  };
  // Ana and Bea sit down to read.
  await updateTaskProgress({ session: ana, pmOrg: ORG, issueNumber: readingIssue.number, change: (progress) => withStepRuntime(progress, readingStep.id, { assignees: ["ana", "bea"], approvals: [] }) });
  const where = { pmOrg: ORG, lang: "es-419", contentOrg: ORG, board, issueNumber: readingIssue.number };

  await test("con la lectura abierta, entregar desde la herramienta no hace nada, y la tarea siguiente espera", async () => {
    assert.equal(await deliverSharedSubtask({ session: ana, ...where }), false);
    assert.equal((await getPmIssue(ana, ORG, readingIssue.number)).state, "open");
    assert.ok(await holdsAfter(), "la tarea siguiente espera a la lectura");
  });

  await test("cerrar la lectura grupal la entrega: la subtarea queda cerrada y la tarea siguiente ya no espera", async () => {
    // What «Cerrar la lectura grupal» → «Sí, cerrar y entregar» does.
    await completeStepFromTool({ session: ana, pmOrg: ORG, issueNumber: readingIssue.number, stepId: readingStep.id });
    assert.equal(await deliverSharedSubtask({ session: ana, ...where, nextBook: false }), true, "se entregó");
    const fresh = await getPmIssue(ana, ORG, readingIssue.number);
    assert.equal(fresh.state, "closed", "la subtarea está cerrada: sale de «Mis tareas» y «Mi trabajo» de quienes se sentaron");
    assert.ok(isStepDone(parseTaskProgressMarker(fresh.body), readingStep.id), "el paso quedó hecho");
    assert.equal(await holdsAfter(), false, "la tarea siguiente ya no espera a la lectura");
  });

  await test("si otra persona cierra al mismo tiempo, no se entrega dos veces ni falla", async () => {
    await completeStepFromTool({ session: bea, pmOrg: ORG, issueNumber: readingIssue.number, stepId: readingStep.id });
    assert.equal(await deliverSharedSubtask({ session: bea, ...where }), false);
    assert.equal((await getPmIssue(bea, ORG, readingIssue.number)).state, "closed");
  });
} finally {
  server.kill();
}

console.log(`\nverify-group-reading-close: ${passed} checks passed.`);
