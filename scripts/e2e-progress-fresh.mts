/**
 * End to end against the mock Door43 (`MOCK_PM_ORG=es-419_gl npm run mock:door43`): what «Mis tareas» writes in a
 * subtarea's progress (taking a seat, approving, saying a free step done, saving the once-per-chapter steps a card
 * counted) is made on the subtarea read again, so a field saved after the list loaded survives it (#158). Before,
 * the list wrote back its own copy of the whole marker, and a «Revisada» marked on the phone meanwhile was lost.
 * The other writes of a subtarea's body (#159) too: «en curso», the list of proposals finished, the work brought from
 * elsewhere closed, the plan published again (#162); and nothing in `src/` writes a body or the progress outside the
 * queue of `issueQueue.ts`.
 * Run: npm run verify:progress-fresh-mock   (MOCK_HOST=http://localhost:8797 for a mock on another port)
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createIssue } from "@ip-lms/dcs-client";
import { dcsConfig } from "../src/dcs/config";
import { closeDeliveredElsewhere } from "../src/dcs/deliveredElsewhere";
import { listProjectIssues, markIssueInProgress, publishWorkOrders, setIssueTaskProgress } from "../src/dcs/issues";
import { issueTaskId } from "../src/domain/myTasks";
import { updateIssueBody } from "../src/dcs/issueQueue";
import { approveStepSeat, saveOnceSteps, setFreeStepDone, takeStepSeat } from "../src/dcs/listStepActions";
import { saveProjectToDcs } from "../src/dcs/persist";
import { getPmIssue } from "../src/dcs/portionPr";
import { finishProposalList } from "../src/dcs/proposalList";
import { shippedWorkflow } from "../src/domain/processes";
import { applyWorkflowToBoard } from "../src/domain/workflows";
import { workOrderIssueBody, type WorkOrder } from "../src/domain/workOrder";
import type { AssignmentsDoc, InventoryDoc } from "../src/domain/types";
import { saveReviewMark } from "../src/dcs/reviewMarks";
import { appendMyDecision, loadDecisionFiles } from "../src/dcs/afinacionStore";
import { mergeDecisionFiles, tallyItem, type ReviewDecision } from "../src/domain/reviewRound";
import { reportStepWork } from "../src/dcs/stepWork";
import { updateTaskProgress } from "../src/dcs/taskProgressUpdate";
import { claimStep } from "../src/domain/stepClaim";
import { emptyTaskProgress, getStepRuntime, isStepDone, parseTaskProgressMarker, reviewMarksOf, upsertTaskProgressInBody, withStepWork } from "../src/domain/taskProgress";
import { PM_REPO_NAME, type TaskStep } from "../src/domain/types";

const HOST = process.env.MOCK_HOST || "http://localhost:8787";
const ORG = "es-419_gl";
const as = (who: string) => ({ host: HOST, username: who, token: `token-${who}`, scopes: [], scopesVersion: 3 }) as never;
const [ana, bea, carla] = [as("ana"), as("bea"), as("carla")];

const up = await fetch(`${HOST}/__mock/log`).then((r) => r.ok, () => false);
if (!up) {
  console.log(`verify-progress-fresh-mock: no hay un mock de Door43 en ${HOST} (MOCK_PM_ORG=${ORG} npm run mock:door43); no se ejecutó.`);
  process.exit(0);
}

// A subtarea of three steps: a reading done once per chapter, a free step, and a review two people sit on and
// approve (two approvals are needed, so one does not complete it).
const read: TaskStep = { id: "leer", name: "Leer el capítulo", scope: "chapter-once" } as TaskStep;
const free: TaskStep = { id: "borrador", name: "Borrador" } as TaskStep;
const review: TaskStep = { id: "revisar", name: "Revisar", claimMode: "pool", minAssignees: 2, maxAssignees: 2 } as TaskStep;
const steps = [read, free, review];

let passed = 0;
async function step(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

async function newSubtarea(title: string): Promise<number> {
  const made = await createIssue(dcsConfig(HOST), ORG, PM_REPO_NAME, { token: "token-ana", title, body: upsertTaskProgressInBody("Una subtarea de prueba.", emptyTaskProgress()) } as never);
  return made.number;
}
const progressOf = async (number: number) => parseTaskProgressMarker((await getPmIssue(ana, ORG, number)).body);
/** On the phone, while the list is open on the computer: a note marked «Revisada», and a count of work. */
async function meanwhile(number: number, place: string, done: number) {
  await saveReviewMark({ session: bea, pmOrg: ORG, issueNumber: number, stepId: "revisar", place, stamp: `${place.length}`.padStart(8, "0") });
  await updateTaskProgress({ session: bea, pmOrg: ORG, issueNumber: number, change: (progress) => withStepWork(progress, "revisar", { done, total: 9 }) });
}
const kept = (progress: Awaited<ReturnType<typeof progressOf>>, places: string[], done: number) =>
  places.every((place) => place in reviewMarksOf(progress, "revisar", "bea")) && getStepRuntime(progress, "revisar").work?.done === done;

await step("la ronda guarda un plazo por punto y retira los resueltos sin perder las marcas", async () => {
  const issueNumber = await newSubtarea("NEH 1 - Coordinacion");
  await updateTaskProgress({ session: bea, pmOrg: ORG, issueNumber, change: (progress) => claimStep(progress, review, "bea") });
  await meanwhile(issueNumber, "1:1", 2);
  const count = { session: bea, pmOrg: ORG, issueNumber, stepId: review.id, done: 2, total: 9, open: 3, short: 1, openVerses: [1, 2], mine: true };
  const past = Date.now() - 3600000;
  const future = past + 7200000;
  const readWork = async () => getStepRuntime(await progressOf(issueNumber), review.id).work;
  assert.equal(await reportStepWork({ ...count, coordinationAt: [future, past, past] }), true);
  const work = { done: 2, total: 9, open: 3, short: 1, openVerses: [1, 2] };
  assert.deepEqual(await readWork(), { ...work, coordinationAt: [past, past, future] });
  assert.equal(await reportStepWork({ ...count, coordinationAt: [past, past, future] }), false);
  assert.equal(await reportStepWork({ ...count, coordinationAt: [past, future] }), true);
  assert.deepEqual(await readWork(), { ...work, coordinationAt: [past, future] });
  assert.equal(await reportStepWork({ ...count, coordinationAt: [] }), true);
  assert.deepEqual(await readWork(), work);
  assert.equal(await reportStepWork(count), false);
  const saved = await progressOf(issueNumber);
  assert.ok(kept(saved, ["1:1"], 2));
  assert.deepEqual(getStepRuntime(saved, review.id).approvals, ["bea"]);
});

await step("una decisión guardada sin puesto actualiza la ronda una vez, sin aprobar ni tomar asiento", async () => {
  const issueNumber = await newSubtarea("NEH 2 - Decision");
  const target = { owner: ORG, repo: PM_REPO_NAME, branch: "main" };
  const timestamp = new Date(Date.now() - 7200000).toISOString();
  const objection: ReviewDecision = {
    itemId: "n1", sessionId: String(issueNumber), stageId: "afinacion", ref: { start: { chapter: 2, verse: 1 } },
    reviewer: "bea", status: "rejected", timestamp,
  };
  const pending: ReviewDecision = { ...objection, itemId: "n2", status: "approved" };
  const decision: ReviewDecision = { ...objection, reviewer: "carla", final: true, status: "approved", timestamp: new Date().toISOString() };
  const window = { hours: 1, seated: [], now: Date.now() };
  const round = (decisions: ReviewDecision[]) => ({ window, items: ["n1", "n2", "n3"].map((itemId) => tallyItem({
    itemId, decisions, levels: {}, authors: [], thresholds: { minAgree: 3, minIndependent: 2 }, confirmers: ["carla"], open: window,
  })) });
  const count = { session: carla, pmOrg: ORG, issueNumber, stepId: review.id, done: 3, total: 9, open: 2, short: 1, mine: true };
  const other = { ...objection, itemId: "n3" };
  const before = round([objection, pending, other]);
  const at = Date.parse(timestamp) + 3600000;
  await updateTaskProgress({ session: bea, pmOrg: ORG, issueNumber, change: (progress) =>
    withStepWork(progress, review.id, { done: 0, total: 9, open: 3, short: 1, coordinationAt: [at, at] }) });
  assert.equal(await reportStepWork({ ...count, round: before }), false);
  assert.equal(await reportStepWork({ ...count, round: before, savedDecision: decision }), false);
  assert.equal(await reportStepWork({ ...count, round: before, savedDecision: objection }), false);
  await appendMyDecision(carla, target, "NEH", decision);
  const saved = mergeDecisionFiles(await loadDecisionFiles(carla, target, "NEH"));
  const after = round([objection, pending, other, ...saved]);
  assert.equal(await reportStepWork({ ...count, round: after }), false);
  assert.deepEqual(getStepRuntime(await progressOf(issueNumber), review.id).work?.coordinationAt, [at, at]);
  assert.equal(await reportStepWork({ ...count, round: after, savedDecision: decision }), true);
  const runtime = getStepRuntime(await progressOf(issueNumber), review.id);
  assert.deepEqual(runtime.assignees, []);
  assert.deepEqual(runtime.approvals, []);
  assert.deepEqual(runtime.work, { done: 3, total: 9, open: 2, short: 1, coordinationAt: [at] });
  assert.equal(await reportStepWork({ ...count, round: after, done: 4 }), false);
});

for (const seated of [true, false]) {
  await step(`quien coordina y participa por ${seated ? "asiento" : "asignaci\u00f3n"} guarda su aprobaci\u00f3n junto con la decisi\u00f3n`, async () => {
    const issueNumber = await newSubtarea("NEH 3 - Doble rol");
    if (seated) {
      await updateTaskProgress({ session: carla, pmOrg: ORG, issueNumber, change: (progress) => claimStep(progress, review, "carla") });
    } else {
      const assigned = await fetch(`${HOST}/api/v1/repos/${ORG}/${PM_REPO_NAME}/issues/${issueNumber}/assignees`, {
        method: "POST", headers: { Authorization: "token token-ana", "Content-Type": "application/json" }, body: JSON.stringify({ assignees: ["carla"] }),
      });
      assert.ok(assigned.ok);
    }
    const decision: ReviewDecision = {
      itemId: `final-${issueNumber}`, sessionId: String(issueNumber), stageId: "afinacion", ref: { start: { chapter: 3, verse: 1 } },
      reviewer: "carla", final: true, status: "approved", timestamp: new Date().toISOString(),
    };
    await appendMyDecision(carla, { owner: ORG, repo: PM_REPO_NAME, branch: "main" }, "NEH", decision);
    const point = tallyItem({ itemId: decision.itemId, decisions: [decision], levels: {}, authors: [], thresholds: { minAgree: 3, minIndependent: 2 }, confirmers: ["carla"] });
    const report = { session: carla, pmOrg: ORG, issueNumber, stepId: review.id, done: 3, total: 3, open: 0, mine: true, round: { items: [point] }, savedDecision: decision };
    assert.equal(await reportStepWork(report), true);
    const runtime = getStepRuntime(await progressOf(issueNumber), review.id);
    assert.deepEqual(runtime.work, { done: 3, total: 3, open: 0 });
    assert.deepEqual(runtime.assignees, seated ? ["carla"] : []);
    assert.deepEqual(runtime.approvals, ["carla"]);
    assert.equal(await reportStepWork(report), false);
    assert.equal(await reportStepWork({ ...report, mine: false }), true);
    assert.deepEqual(getStepRuntime(await progressOf(issueNumber), review.id).approvals, []);
  });
}

await step("así se perdía: escrita la copia que la lista leyó al cargar, la marca «Revisada» del teléfono desaparece", async () => {
  const number = await newSubtarea("NEH 1 · Prueba de la copia vieja");
  const listed = await getPmIssue(bea, ORG, number);
  await meanwhile(number, "1:1 tn-aaaa", 1);
  assert.ok(kept(await progressOf(number), ["1:1 tn-aaaa"], 1), "la marca y la cuenta se guardaron");
  await setIssueTaskProgress(bea, ORG, listed, claimStep(parseTaskProgressMarker(listed.body), review, "bea"));
  assert.ok(!kept(await progressOf(number), ["1:1 tn-aaaa"], 1), "la copia vieja las borra: es el fallo de #158");
});

const number = await newSubtarea("NEH 1 · Prueba de lo que escribe la lista");

await step("tomar un lugar en un paso guarda lo escrito después de cargar la lista", async () => {
  await meanwhile(number, "1:1 tn-aaaa", 1);
  // The two steps before the review are done, so it can be taken.
  await updateTaskProgress({ session: bea, pmOrg: ORG, issueNumber: number, change: (progress) => ({ ...progress, doneStepIds: ["leer", "borrador"] }) });
  const saved = await takeStepSeat({ session: bea, pmOrg: ORG, issueNumber: number, steps, step: review });
  assert.ok(saved?.wrote);
  const now = await progressOf(number);
  assert.deepEqual(getStepRuntime(now, "revisar").assignees, ["bea"]);
  assert.ok(kept(now, ["1:1 tn-aaaa"], 1), JSON.stringify(now.steps));
});

await step("aprobar un paso guarda lo escrito después de cargar la lista", async () => {
  await takeStepSeat({ session: carla, pmOrg: ORG, issueNumber: number, steps, step: review });
  await meanwhile(number, "1:2 tn-bbbb", 2);
  const saved = await approveStepSeat({ session: bea, pmOrg: ORG, issueNumber: number, step: review });
  assert.ok(saved?.wrote);
  const now = await progressOf(number);
  assert.deepEqual(getStepRuntime(now, "revisar").approvals, ["bea"]);
  assert.deepEqual(getStepRuntime(now, "revisar").assignees, ["bea", "carla"], "el lugar que tomó Carla sigue");
  assert.ok(kept(now, ["1:1 tn-aaaa", "1:2 tn-bbbb"], 2), JSON.stringify(now.steps));
});

await step("decir que un paso libre se hizo, o que no, guarda lo escrito después de cargar la lista", async () => {
  await meanwhile(number, "1:3 tn-cccc", 3);
  await setFreeStepDone({ session: bea, pmOrg: ORG, issueNumber: number, step: free, done: false });
  let now = await progressOf(number);
  assert.ok(!isStepDone(now, "borrador"));
  assert.ok(kept(now, ["1:1 tn-aaaa", "1:2 tn-bbbb", "1:3 tn-cccc"], 3), JSON.stringify(now.steps));
  await setFreeStepDone({ session: bea, pmOrg: ORG, issueNumber: number, step: free, done: true });
  // Pressed again on a card that was behind: what the person asked is already so, and nothing is undone.
  const again = await setFreeStepDone({ session: bea, pmOrg: ORG, issueNumber: number, step: free, done: true });
  assert.equal(again?.wrote, false);
  now = await progressOf(number);
  assert.ok(isStepDone(now, "borrador"));
});

await step("guardar los pasos de una vez por capítulo (`onceSteps`) guarda lo escrito después de cargar la lista", async () => {
  const other = await newSubtarea("NEH 1 · Prueba de los pasos de una vez");
  await meanwhile(other, "1:4 tn-dddd", 4);
  const saved = await saveOnceSteps({ session: bea, pmOrg: ORG, issueNumber: other, onceSteps: ["leer"] });
  assert.ok(saved?.wrote);
  const now = await progressOf(other);
  assert.ok(isStepDone(now, "leer"));
  assert.deepEqual(getStepRuntime(now, "leer").assignees, ["bea"]);
  assert.ok(kept(now, ["1:4 tn-dddd"], 4), JSON.stringify(now.steps));
});

await step("desde el menú de una tarjeta, sin haberla abierto: el paso que espera la lectura de una vez se puede tomar, y la lectura se guarda", async () => {
  // The card counts «leer» as done (read in another subtarea of the chapter); this one does not have it saved yet.
  const other = await newSubtarea("NEH 1 · Prueba de tomar con lectura de una vez");
  await updateTaskProgress({ session: bea, pmOrg: ORG, issueNumber: other, change: (progress) => ({ ...progress, doneStepIds: ["borrador"] }) });
  await meanwhile(other, "1:5 tn-gggg", 5);
  assert.equal(await takeStepSeat({ session: bea, pmOrg: ORG, issueNumber: other, steps, step: review }), null, "sin la lectura, el paso aún espera");
  const saved = await takeStepSeat({ session: bea, pmOrg: ORG, issueNumber: other, steps, step: review, onceSteps: ["leer"] });
  assert.ok(saved?.wrote);
  const now = await progressOf(other);
  assert.ok(isStepDone(now, "leer"));
  assert.deepEqual(getStepRuntime(now, "revisar").assignees, ["bea"]);
  assert.ok(kept(now, ["1:5 tn-gggg"], 5), JSON.stringify(now.steps));
});

await step("nada en src/ escribe el progreso ni el cuerpo de una subtarea fuera de la fila (`issueQueue.ts`)", async () => {
  const root = new URL("../src/", import.meta.url);
  const files = readdirSync(root, { recursive: true }).map(String).filter((name) => /\.tsx?$/.test(name));
  assert.ok(files.length > 100, "se leyó el código de la app");
  const where = (pattern: RegExp, keep: (call: string) => boolean = () => true) =>
    files.flatMap((name) => {
      const source = readFileSync(new URL(name.replace(/\\/g, "/"), root), "utf8");
      return [...source.matchAll(pattern)].filter((match) => keep(match[0])).map((match) => `${name.replace(/\\/g, "/")}:${source.slice(0, match.index).split("\n").length}`);
    });
  // The progress: only `updateTaskProgress` calls the function that writes it (which says who closed a step).
  const progress = where(/(?<!function )setIssueTaskProgress\(/g).map((at) => at.replace(/:\d+$/, ""));
  assert.deepEqual(progress, ["dcs/taskProgressUpdate.ts"], progress.join(", "));
  // The body: only the queue, and what writes it whole on purpose. `issues.ts` is where `setIssueTaskProgress`
  // writes, from the queue; the decision conversations and the QA scenario write issues that are not subtareas.
  // Each call up to the end of its fields (`})`), so that one call is not read on into the next.
  const bodies = where(/editIssue\([\s\S]*?\}\s*\)/g, (call) => /\bbody\b/.test(call)).map((at) => at.replace(/:\d+$/, ""));
  const allowed = ["dcs/alignmentDecisionStore.ts", "dcs/issueQueue.ts", "dcs/issues.ts", "dcs/qaScenario.ts"];
  assert.deepEqual(bodies.sort(), allowed, `escrituras del cuerpo: ${bodies.join(", ")}`);
});

await step("marcar «en curso» con la copia de la lista guarda lo escrito después", async () => {
  const other = await newSubtarea("NEH 1 · Prueba de «en curso»");
  const listed = await getPmIssue(bea, ORG, other);
  await meanwhile(other, "3:1 tn-hhhh", 6);
  const saved = await markIssueInProgress(bea, ORG, listed);
  assert.ok((saved.body ?? "").includes("<!-- gt:en-curso -->"));
  assert.ok(kept(await progressOf(other), ["3:1 tn-hhhh"], 6), saved.body ?? "");
});

/** A subtarea of a task whose order says which task it is of, as the plan publishes it. */
const ordered = async (teamId: string, title: string) => {
  const order: WorkOrder = { key: `NEH|${teamId}|${title}`, teamId, teamName: teamId, book: "NEH", resource: "notas", chapter: 1, portionIds: [], itemIds: [], itemTypes: [], label: title } as WorkOrder;
  const made = await createIssue(dcsConfig(HOST), ORG, PM_REPO_NAME, { token: "token-ana", title, body: upsertTaskProgressInBody(workOrderIssueBody(order), emptyTaskProgress()) } as never);
  return made.number;
};

await step("terminar una lista de propuestas con la copia de la pantalla guarda lo escrito después, y la cierra", async () => {
  const other = await ordered("lista", "NEH 1 · Prueba de la lista de propuestas");
  const card = await getPmIssue(bea, ORG, other);
  await meanwhile(other, "4:1 tn-iiii", 7);
  const board = { teams: [{ id: "lista", name: "Lista", steps }] } as unknown as AssignmentsDoc;
  await finishProposalList({ session: bea, pmOrg: ORG, card, board });
  const now = await getPmIssue(bea, ORG, other);
  const progress = parseTaskProgressMarker(now.body);
  assert.equal(now.state, "closed");
  assert.deepEqual([...progress.doneStepIds].sort(), ["borrador", "leer", "revisar"]);
  assert.ok(kept(progress, ["4:1 tn-iiii"], 7), now.body ?? "");
});

await step("cerrar lo hecho fuera de Taller guarda lo escrito después de listar las subtareas", async () => {
  const BOOK = "RUT";
  const empty = { projectId: BOOK, book: BOOK, books: [BOOK], lang: "es-419", contentOrg: ORG, teams: [], phases: [], people: [], assignments: [] } as unknown as AssignmentsDoc;
  const board = applyWorkflowToBoard(empty, shippedWorkflow("fcr-base")!);
  const task = board.teams[0]!;
  const portion = { id: "c1a", ref: "1:1-4", chapter: 1, verses: [1, 2, 3, 4], tpl: 1, tps: 1, notas: 1, preguntas: 1, tplItems: [], tpsItems: [], notasItems: [], preguntasItems: [], academia: [], palabras: [] };
  const inventory = { book: BOOK, lang: "es-419", contentOrg: ORG, portions: [portion], articles: [] } as unknown as InventoryDoc;
  const order: WorkOrder = { key: `${BOOK}|${task.id}|c1a`, teamId: task.id, teamName: task.name, book: BOOK, resource: task.rules.length === 1 ? (task.rules[0]!.resource as never) : "bundle", chapter: 1, portionIds: ["c1a"], itemIds: ["porcion:c1a"], itemTypes: ["porcion"], label: `1:1–4 · ${task.name}` };
  await saveProjectToDcs({ session: ana, org: ORG, lang: "es-419", book: BOOK, assignments: board, inventory });
  await publishWorkOrders({ session: ana, org: ORG, board, inventory, orders: [order], retireOrphans: false });
  const found = (await listProjectIssues(ana, ORG, BOOK)).issues.find((issue) => issueTaskId(issue) === task.id);
  // This test publishes the plan of the book: a mock it ran on before has its subtarea closed already.
  assert.ok(found && found.state === "open", `el mock ya tiene ${BOOK} de una corrida anterior: hay que arrancarlo de nuevo`);
  const listed = found.number;
  let marked: Promise<unknown> = Promise.resolve();
  const out = await closeDeliveredElsewhere({
    session: ana,
    org: ORG,
    board,
    inventory,
    from: "translationCore",
    // Called once the subtareas were listed and before any is written: the phone marks a note right then.
    delivered: (taskId, _portion, _items) => {
      if (taskId !== task.id) return false;
      marked = saveReviewMark({ session: bea, pmOrg: ORG, issueNumber: listed, stepId: "revisar", place: "5:1 tn-jjjj", stamp: "jjjjjjjj" });
      return true;
    },
  });
  await marked;
  assert.equal(out.closed, 1);
  const now = await getPmIssue(ana, ORG, listed);
  const progress = parseTaskProgressMarker(now.body);
  assert.equal(now.state, "closed");
  assert.equal(progress.brought?.from, "translationCore");
  assert.deepEqual([...progress.doneStepIds].sort(), (task.steps ?? []).map((row) => row.id).sort());
  assert.ok("5:1 tn-jjjj" in reviewMarksOf(progress, "revisar", "bea"), now.body ?? "");
});

await step("lo hecho fuera de Taller que otra persona cerró entretanto se cuenta como ya cerrado, y no se toca", async () => {
  const BOOK = "JON";
  const empty = { projectId: BOOK, book: BOOK, books: [BOOK], lang: "es-419", contentOrg: ORG, teams: [], phases: [], people: [], assignments: [] } as unknown as AssignmentsDoc;
  const board = applyWorkflowToBoard(empty, shippedWorkflow("fcr-base")!);
  const task = board.teams[0]!;
  const portion = { id: "c1a", ref: "1:1-4", chapter: 1, verses: [1, 2, 3, 4], tpl: 1, tps: 1, notas: 1, preguntas: 1, tplItems: [], tpsItems: [], notasItems: [], preguntasItems: [], academia: [], palabras: [] };
  const inventory = { book: BOOK, lang: "es-419", contentOrg: ORG, portions: [portion], articles: [] } as unknown as InventoryDoc;
  const order: WorkOrder = { key: `${BOOK}|${task.id}|c1a`, teamId: task.id, teamName: task.name, book: BOOK, resource: task.rules.length === 1 ? (task.rules[0]!.resource as never) : "bundle", chapter: 1, portionIds: ["c1a"], itemIds: ["porcion:c1a"], itemTypes: ["porcion"], label: `1:1–4 · ${task.name}` };
  await saveProjectToDcs({ session: ana, org: ORG, lang: "es-419", book: BOOK, assignments: board, inventory });
  await publishWorkOrders({ session: ana, org: ORG, board, inventory, orders: [order], retireOrphans: false });
  const found = (await listProjectIssues(ana, ORG, BOOK)).issues.find((issue) => issueTaskId(issue) === task.id);
  // This test publishes the plan of the book: a mock it ran on before has its subtarea closed already.
  assert.ok(found && found.state === "open", `el mock ya tiene ${BOOK} de una corrida anterior: hay que arrancarlo de nuevo`);
  const listed = found.number;
  const before = (await getPmIssue(ana, ORG, listed)).body;
  let closing: Promise<unknown> = Promise.resolve();
  const out = await closeDeliveredElsewhere({
    session: ana,
    org: ORG,
    board,
    inventory,
    from: "translationCore",
    // Listed open; closed by whoever coordinates before it is written.
    delivered: (taskId) => {
      if (taskId !== task.id) return false;
      closing = updateIssueBody({ session: bea, pmOrg: ORG, issueNumber: listed, change: (issue) => issue.body ?? "", also: { state: "closed" } });
      return true;
    },
  });
  await closing;
  assert.deepEqual([out.closed, out.alreadyClosed, out.byTask[task.id]!.closed], [0, 1, 0]);
  assert.equal((await getPmIssue(ana, ORG, listed)).body, before, "su cuerpo no cambió");
});

await step("publicar el plan otra vez guarda lo escrito después de listar las subtareas, cambie o no su texto (#162)", async () => {
  const BOOK = "OBA";
  const empty = { projectId: BOOK, book: BOOK, books: [BOOK], lang: "es-419", contentOrg: ORG, teams: [], phases: [], people: [], assignments: [] } as unknown as AssignmentsDoc;
  const board = applyWorkflowToBoard(empty, shippedWorkflow("fcr-base")!);
  const task = board.teams[0]!;
  const portion = { id: "c1a", ref: "1:1-4", chapter: 1, verses: [1, 2, 3, 4], tpl: 1, tps: 1, notas: 1, preguntas: 1, tplItems: [], tpsItems: [], notasItems: [], preguntasItems: [], academia: [], palabras: [] };
  const inventory = { book: BOOK, lang: "es-419", contentOrg: ORG, portions: [portion], articles: [] } as unknown as InventoryDoc;
  const order: WorkOrder = { key: `${BOOK}|${task.id}|c1a`, teamId: task.id, teamName: task.name, book: BOOK, resource: task.rules.length === 1 ? (task.rules[0]!.resource as never) : "bundle", chapter: 1, portionIds: ["c1a"], itemIds: ["porcion:c1a"], itemTypes: ["porcion"], label: `1:1–4 · ${task.name}` };
  await saveProjectToDcs({ session: ana, org: ORG, lang: "es-419", book: BOOK, assignments: board, inventory });
  await publishWorkOrders({ session: ana, org: ORG, board, inventory, orders: [order], retireOrphans: false });
  const found = (await listProjectIssues(ana, ORG, BOOK)).issues.find((issue) => issueTaskId(issue) === task.id);
  assert.ok(found && found.state === "open", `el mock ya tiene ${BOOK} de una corrida anterior: hay que arrancarlo de nuevo`);
  const listed = found.number;
  /** Single subtareas read since `POST /__mock/stats/reset`: the mark reads one, a refresh of the text another. */
  const reads = async () => ((await fetch(`${HOST}/__mock/stats`).then((r) => r.json())) as { rows: { kind: string; requests: number }[] }).rows.find((row) => row.kind === "GET /repos/{repo}/issues/{n}")?.requests ?? 0;
  /**
   * Published again; once the subtareas are listed (the first report, before any is written), the phone marks a note.
   * The mark goes into the subtarea's queue before the refresh does, so here it is always saved first. A refresh
   * written outside the queue fails twice: the static guard above finds it, and the count of reads here misses it.
   */
  const republish = async (again: WorkOrder, place: string) => {
    await fetch(`${HOST}/__mock/stats/reset`, { method: "POST" });
    let marked: Promise<unknown> = Promise.resolve();
    let first = true;
    await publishWorkOrders({
      session: ana,
      org: ORG,
      board,
      inventory,
      orders: [again],
      retireOrphans: false,
      onProgress: () => {
        if (!first) return;
        first = false;
        marked = saveReviewMark({ session: bea, pmOrg: ORG, issueNumber: listed, stepId: "revisar", place, stamp: "kkkkkkkk" });
      },
    });
    await marked;
    const read = await reads();
    return { now: await getPmIssue(ana, ORG, listed), read };
  };
  // The plan names the passage otherwise: its text changes, and is written on the subtarea read again.
  const renamed = { ...order, label: `1:1–4 · ${task.name} (nuevo nombre)` };
  let { now, read } = await republish(renamed, "6:1 tn-kkkk");
  assert.equal(read, 2, "la marca y el refresco leen la subtarea");
  assert.ok((now.body ?? "").includes("(nuevo nombre)") && (now.title ?? "").includes("(nuevo nombre)"), now.body ?? "");
  assert.ok("6:1 tn-kkkk" in reviewMarksOf(parseTaskProgressMarker(now.body), "revisar", "bea"), now.body ?? "");
  // The same plan again: its text is not sent, and what was saved meanwhile stays.
  ({ now, read } = await republish(renamed, "6:2 tn-llll"));
  assert.equal(read, 1, "sin texto nuevo, publicar no lee la subtarea: solo la marca la lee");
  const marks = reviewMarksOf(parseTaskProgressMarker(now.body), "revisar", "bea");
  assert.ok("6:1 tn-kkkk" in marks && "6:2 tn-llll" in marks, now.body ?? "");
  assert.equal(now.state, "open");
});

await step("un cambio del cuerpo que ya no se puede hacer no escribe nada, ni lo que va con él", async () => {
  const other = await newSubtarea("NEH 1 · Prueba de un cambio rechazado");
  const before = await getPmIssue(ana, ORG, other);
  const after = await updateIssueBody({ session: ana, pmOrg: ORG, issueNumber: other, change: () => null, also: { state: "closed" } });
  assert.equal(after.state, "open");
  assert.equal((await getPmIssue(ana, ORG, other)).body, before.body);
});

await step("lo que ya no se puede no se escribe: un lugar que ocupó otra persona, una aprobación ya dada", async () => {
  assert.equal(await takeStepSeat({ session: ana, pmOrg: ORG, issueNumber: number, steps, step: review }), null, "los dos lugares están ocupados");
  assert.equal(await approveStepSeat({ session: bea, pmOrg: ORG, issueNumber: number, step: review }), null, "Bea ya aprobó");
  assert.ok(kept(await progressOf(number), ["1:1 tn-aaaa", "1:2 tn-bbbb", "1:3 tn-cccc"], 3));
});

await step("dos escrituras de la misma pestaña a la vez no se pisan", async () => {
  await Promise.all([
    saveReviewMark({ session: bea, pmOrg: ORG, issueNumber: number, stepId: "revisar", place: "2:1 tn-eeee", stamp: "eeeeeeee" }),
    updateTaskProgress({ session: bea, pmOrg: ORG, issueNumber: number, change: (progress) => withStepWork(progress, "revisar", { done: 5, total: 9 }) }),
    saveReviewMark({ session: bea, pmOrg: ORG, issueNumber: number, stepId: "revisar", place: "2:2 tn-ffff", stamp: "ffffffff" }),
  ]);
  const now = await progressOf(number);
  assert.ok(kept(now, ["1:1 tn-aaaa", "1:2 tn-bbbb", "1:3 tn-cccc", "2:1 tn-eeee", "2:2 tn-ffff"], 5), JSON.stringify(now.steps));
});

console.log(`\nverify-progress-fresh-mock: ${passed} checks passed.`);
