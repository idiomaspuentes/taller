/**
 * End to end against the mock Door43, seeded with a book (`MOCK_PM_ORG=es-419_gl MOCK_SEED_BOOK=TIT npm run
 * mock:door43`): where «Estudiar» goes once the passage is studied. Its «Seguir» (the foot's «Terminé de estudiar»,
 * and the window that says the passage was already studied) asks `nextStepLaunch` for the next step: the draft of
 * the same subtarea when it is this person's, and nothing (back to «Mis tareas») when the subtarea is somebody else's.
 * The window used to go back to the tasks whenever the study step was already done (1 December 2026).
 * Run: npm run verify:study-next-mock   (MOCK_HOST=http://localhost:8797 for a mock on another port)
 */
import assert from "node:assert/strict";
import { listProjectIssues, publishWorkOrders } from "../src/dcs/issues";
import { saveProjectToDcs } from "../src/dcs/persist";
import { getPmIssue } from "../src/dcs/portionPr";
import { completeStepFromTool, stepIsDone } from "../src/dcs/roundClose";
import { nextStepLaunch } from "../src/dcs/nextStep";
import { installDoor43Gate } from "../src/dcs/door43Gate";
import { issueTaskId } from "../src/domain/myTasks";
import { shippedWorkflow } from "../src/domain/processes";
import { buildSolverLaunchContext } from "../src/domain/solverLaunch";
import type { AssignmentsDoc, InventoryDoc } from "../src/domain/types";
import type { WorkOrder } from "../src/domain/workOrder";
import { applyWorkflowToBoard } from "../src/domain/workflows";

installDoor43Gate();

const HOST = process.env.MOCK_HOST || "http://localhost:8787";
const ORG = "es-419_gl";
const BOOK = "TIT";
const as = (who: string) => ({ host: HOST, username: who, token: `token-${who}`, scopes: [], scopesVersion: 3 }) as never;
const ana = as("ana");

const up = await fetch(`${HOST}/__mock/files?repo=${ORG}/es-419_tn&branch=master&path=${encodeURIComponent(`tn_${BOOK}.tsv`)}`).then((r) => r.ok, () => false);
if (!up) {
  console.log(`verify-study-next-mock: no hay un mock de Door43 con ${BOOK} en ${HOST} (MOCK_PM_ORG=${ORG} MOCK_SEED_BOOK=${BOOK} npm run mock:door43); no se ejecutó.`);
  process.exit(0);
}
if ((await listProjectIssues(ana, ORG, BOOK).then((found) => found.issues.length, () => 0)) > 0) {
  console.log(`verify-study-next-mock: el mock de ${HOST} ya tiene subtareas de ${BOOK} (POST /__mock/reset lo deja como al empezar, o MOCK_HOST con otro); no se ejecutó.`);
  process.exit(0);
}

let passed = 0;
async function step(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

// The process's first translation task whose first step has the study tool: its id and steps come from the package.
const empty = { projectId: BOOK, book: BOOK, books: [BOOK], lang: "es-419", contentOrg: ORG, teams: [], phases: [], people: [], assignments: [] } as unknown as AssignmentsDoc;
const board = applyWorkflowToBoard(empty, shippedWorkflow("fcr-base")!);
const task = board.teams.find((row) => row.steps[0]?.solverAppId === "fcr-familiarize" && row.steps.length > 1)!;
const [study, draft] = task.steps as [(typeof task.steps)[0], (typeof task.steps)[0]];
const portion = (id: string, ref: string, verses: number[]) => ({ id, ref, chapter: 1, verses, tpl: 1, tps: 1, notas: 1, preguntas: 1, tplItems: [], tpsItems: [], notasItems: [], preguntasItems: [], academia: [], palabras: [] });
const inventory = { book: BOOK, lang: "es-419", contentOrg: ORG, portions: [portion("c1a", "1:1-4", [1, 2, 3, 4]), portion("c1b", "1:5-9", [5, 6, 7, 8, 9])], articles: [] } as unknown as InventoryDoc;
const order = (p: string, ref: string): WorkOrder => ({ key: `${BOOK}|${task.id}|${p}`, teamId: task.id, teamName: task.name, book: BOOK, resource: task.rules[0]!.resource as never, chapter: 1, portionIds: [p], itemIds: [`porcion:${p}`], itemTypes: ["porcion"], label: `${ref} · ${task.name}` });

async function assign(number: number, who: string) {
  const r = await fetch(`${HOST}/api/v1/repos/${ORG}/taller/issues/${number}`, { method: "PATCH", headers: { "content-type": "application/json", authorization: `token token-${who}` }, body: JSON.stringify({ assignees: [who] }) });
  assert.ok(r.ok, `asignar #${number} a ${who}`);
}
/** The launch context of the study step of a subtarea, as its card opens it. */
async function studyOf(number: number, who: string) {
  const issue = await getPmIssue(as(who), ORG, number);
  return buildSolverLaunchContext({ username: who, lang: "es-419", pmOrg: ORG, contentOrg: ORG, board, issue, stepId: study.id, stepName: study.name })!;
}

let mine = 0;
let theirs = 0;

await step(`el plan y dos subtareas de «${task.name}»: una de ana, otra de bea`, async () => {
  await saveProjectToDcs({ session: ana, org: ORG, lang: "es-419", book: BOOK, assignments: board, inventory });
  await publishWorkOrders({ session: ana, org: ORG, board, inventory, orders: [order("c1a", "1:1–4"), order("c1b", "1:5–9")], retireOrphans: false });
  const issues = (await listProjectIssues(ana, ORG, BOOK)).issues.filter((issue) => issueTaskId(issue) === task.id);
  assert.equal(issues.length, 2);
  [mine, theirs] = issues.map((issue) => issue.number) as [number, number];
  await assign(mine, "ana");
  await assign(theirs, "bea");
});

await step("con el estudio sin terminar, no se abre otro paso: el que sigue es el mismo estudio", async () => {
  assert.equal(await nextStepLaunch(ana, await studyOf(mine, "ana")), null);
});

await step(`terminado el estudio, «Seguir» abre «${draft.name}» de la misma subtarea`, async () => {
  const ctx = await studyOf(mine, "ana");
  await completeStepFromTool({ session: ana, pmOrg: ORG, issueNumber: mine, stepId: study.id });
  const next = await nextStepLaunch(ana, ctx);
  assert.equal(next?.step.id, draft.id);
  assert.equal(next?.ctx.issueNumber, mine, "la misma subtarea");
  assert.equal(next?.app.id, draft.solverAppId, "con la herramienta del borrador");
});

// The window's own line (`onGo` → `finish()`) lives in the component and was checked in the browser; this checks
// what `finish()` does underneath for a step already done.
await step(`con el estudio ya hecho (la ventana «Ya estudió…»), terminar no guarda nada otra vez y lo siguiente es «${draft.name}»`, async () => {
  const ctx = await studyOf(mine, "ana");
  assert.ok(await stepIsDone({ session: ana, pmOrg: ORG, issueNumber: mine, stepId: study.id }), "el estudio está hecho");
  // What the window's «Seguir» does now: finishing a done step saves nothing and asks for the next step.
  assert.equal(await completeStepFromTool({ session: ana, pmOrg: ORG, issueNumber: mine, stepId: study.id }), false, "no se guarda nada otra vez");
  assert.equal((await nextStepLaunch(ana, ctx))?.step.id, draft.id);
});

await step("si la subtarea es de otra persona, no se abre nada: vuelve a «Mis tareas»", async () => {
  await completeStepFromTool({ session: as("bea"), pmOrg: ORG, issueNumber: theirs, stepId: study.id });
  assert.equal(await nextStepLaunch(ana, await studyOf(theirs, "ana")), null);
  assert.equal((await nextStepLaunch(as("bea"), await studyOf(theirs, "bea")))?.step.id, draft.id, "a bea sí la lleva a su borrador");
});

console.log(`\n${passed} pruebas pasaron.`);
