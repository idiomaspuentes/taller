/**
 * End to end against the mock Door43 (`MOCK_PM_ORG=es-419_gl npm run mock:door43`): what «Mis tareas» writes in a
 * subtarea's progress (taking a seat, approving, saying a free step done, saving the once-per-chapter steps a card
 * counted) is made on the subtarea read again, so a field saved after the list loaded survives it (#158). Before,
 * the list wrote back its own copy of the whole marker, and a «Revisada» marked on the phone meanwhile was lost.
 * Run: npm run verify:progress-fresh-mock   (MOCK_HOST=http://localhost:8797 for a mock on another port)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createIssue } from "@ip-lms/dcs-client";
import { dcsConfig } from "../src/dcs/config";
import { setIssueTaskProgress } from "../src/dcs/issues";
import { approveStepSeat, saveOnceSteps, setFreeStepDone, takeStepSeat } from "../src/dcs/listStepActions";
import { getPmIssue } from "../src/dcs/portionPr";
import { saveReviewMark } from "../src/dcs/reviewMarks";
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

await step("«Mis tareas» no escribe el progreso con la copia de la lista: solo con la subtarea leída otra vez", async () => {
  const source = readFileSync(new URL("../src/components/MyTasksView.tsx", import.meta.url), "utf8");
  // The third argument of every call, whatever the first two are: «Corregir mi borrador» still writes, with `fresh`.
  const writes = [...source.matchAll(/setIssueTaskProgress\(\s*[^,]+,\s*[^,]+,\s*([^,)]+)/g)].map((match) => match[1]!.trim());
  const calls = source.match(/setIssueTaskProgress\(/g)?.length ?? 0;
  assert.ok(writes.length >= 1 && writes.length === calls, `se esperaban llamadas legibles: ${calls} llamadas, ${writes.length} leídas`);
  assert.ok(writes.every((name) => name === "fresh"), `escrituras con otra copia: ${writes.join(", ")}`);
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
