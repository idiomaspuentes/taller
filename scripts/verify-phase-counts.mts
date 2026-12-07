/**
 * «Su fase» in «Mi trabajo» (Abel, 7 December 2026): in each current book, how many subtareas of the person's phase
 * are still to begin, under way and finished. Only the tasks of the person's teams, one count per phase.
 */
import assert from "node:assert/strict";
import type { DcsIssue } from "@ip-lms/dcs-client";
import { emptyTaskProgress, encodeTaskProgressMarker, markStepDone, withStepRuntime, withStepWork, type TaskProgressMarker } from "../src/domain/taskProgress";
import type { AssignmentsDoc, ProjectTask } from "../src/domain/types";
import { isCurrentBook, myTaskIds, orderByProjects, phaseCounts, subtaskState } from "../src/domain/phaseCounts";
import { countedWork } from "../src/domain/workProgress";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const rule = { resource: "tpl" as const, articleFilter: "pending" as const };
const task = (id: string, phaseId: string, steps: string[], o: { team?: string; members?: string[] } = {}): ProjectTask =>
  ({ id, name: id, description: "", phaseId, memberIds: o.members ?? [], orgTeamName: o.team, scope: ["tpl"], rules: [rule], steps: steps.map((step) => ({ id: step, name: step })) }) as ProjectTask;

const plan: Pick<AssignmentsDoc, "teams" | "phases"> = {
  phases: [
    { id: "f2", name: "Afinación", slug: "a", order: 1 },
    { id: "f1", name: "Traducción", slug: "t", order: 0 },
    { id: "f3", name: "Validación", slug: "v", order: 2 },
  ],
  teams: [
    task("tpl", "f1", ["borrador", "pares"], { team: "traductores" }),
    task("tps", "f1", ["borrador", "pares"], { team: "traductores" }),
    task("afinar", "f2", ["afinar"], { team: "afinadores" }),
    task("validar", "f3", ["leer"], { team: "comite", members: ["Ana"] }),
  ],
};
const ORG = "es-419_gl";
const teams = (...names: string[]) => names.map((name) => ({ name, organization: { name: ORG } }));

let n = 0;
function issue(taskId: string, o: { closed?: boolean; marker?: TaskProgressMarker; assignee?: string; key?: string; portions?: string[]; at?: string } = {}): DcsIssue {
  n++;
  const portions = o.portions ?? [`p${n}`];
  const order = JSON.stringify({ schema: "gateway-work-order-1", key: o.key ?? `${taskId}|${portions.join(",")}`, book: "EZR", teamId: taskId, resource: "tpl", portionIds: portions, itemIds: [] });
  return {
    id: n, number: n, title: `EZR · ${taskId}`, state: o.closed ? "closed" : "open",
    created_at: o.at ?? "2026-12-01T00:00:00Z",
    body: `<!-- gateway-work-order ${order} -->\n${o.marker ? encodeTaskProgressMarker(o.marker) : ""}`,
    labels: [{ name: `pm/tarea:${taskId}` }],
    ...(o.assignee ? { assignee: { login: o.assignee }, assignees: [{ login: o.assignee }] } : {}),
  } as unknown as DcsIssue;
}
const done = (ids: string[]) => ids.reduce((marker, id) => markStepDone(marker, id), emptyTaskProgress());
const stateOf = (i: DcsIssue) => subtaskState(i, countedWork([i], plan)[0]!.fraction);

test("pendiente: abierta y sin tocar, aunque esté libre para tomar", () => {
  assert.equal(stateOf(issue("tpl")), "pending");
});

test("en proceso: alguien la tomó, alguien se sentó en un paso, o tiene algo hecho", () => {
  assert.equal(stateOf(issue("tpl", { assignee: "bea" })), "doing", "tomada sin empezar");
  assert.equal(stateOf(issue("tpl", { marker: withStepRuntime(emptyTaskProgress(), "pares", { assignees: ["carla"], approvals: [] }) })), "doing", "alguien tomó la revisión");
  assert.equal(stateOf(issue("tpl", { marker: withStepWork(emptyTaskProgress(), "borrador", { done: 3, total: 10 }) })), "doing", "tres versículos escritos, sin nadie asignado");
  assert.equal(stateOf(issue("tpl", { marker: done(["borrador"]) })), "doing", "un paso cerrado");
  assert.equal(stateOf(issue("tpl", { marker: done(["borrador", "pares"]) })), "doing", "todos los pasos hechos y sin entregar: no está cerrada, sigue en proceso");
});

test("terminada: cerrada con sus pasos hechos; la que el plan retiró no cuenta", () => {
  assert.equal(stateOf(issue("tpl", { closed: true, marker: done(["borrador", "pares"]) })), "done");
  assert.equal(stateOf(issue("tpl", { closed: true, marker: done(["borrador", "pares"]), assignee: "bea" })), "done", "cerrada con su asignada sigue terminada");
  assert.equal(countedWork([issue("tpl", { closed: true, marker: done(["borrador"]) })], plan).length, 0, "cerrada con pasos sin hacer: retirada");
});

test("esperar a otra tarea no cambia nada: sin tocar es pendiente, tomada es en proceso", () => {
  const waiting = { ...plan, teams: plan.teams.map((t) => (t.id === "tps" ? { ...t, waitsFor: [{ taskId: "tpl", scope: "portion" }] } : t)) } as typeof plan;
  const issues = [issue("tpl"), issue("tps"), issue("tps", { assignee: "bea" })];
  const rows = phaseCounts({ plan: waiting, issues, sessionTeams: teams("traductores"), pmOrg: ORG, login: "bea" });
  assert.deepEqual(rows.map((row) => [row.pending, row.doing, row.done]), [[2, 1, 0]]);
});

test("solo cuenta las tareas de los equipos de la persona, o las que la nombran, una cuenta por fase en el orden del plan", () => {
  const issues = [
    issue("tpl"),
    issue("tpl", { assignee: "bea" }),
    issue("tps", { closed: true, marker: done(["borrador", "pares"]) }),
    issue("afinar"),
    issue("validar", { marker: done(["leer"]) }),
    issue("tpl", { key: "tpl|decision:7" }),
  ];
  const mine = phaseCounts({ plan, issues, sessionTeams: teams("traductores"), pmOrg: ORG, login: "bea" });
  assert.deepEqual(mine, [{ phaseId: "f1", name: "Traducción", pending: 1, doing: 1, done: 1 }], "TPL y TPS juntos en su fase; sin la decisión ni las fases de otros equipos");
  const both = phaseCounts({ plan, issues, sessionTeams: teams("traductores", "afinadores"), pmOrg: ORG, login: "bea" });
  assert.deepEqual(both.map((row) => [row.phaseId, row.pending, row.doing, row.done]), [["f1", 1, 1, 1], ["f2", 1, 0, 0]], "dos equipos: un bloque por fase");
  const named = phaseCounts({ plan, issues, sessionTeams: [], pmOrg: ORG, login: "ana" });
  assert.deepEqual(named.map((row) => row.phaseId), ["f3"], "nombrada en la tarea (sin importar mayúsculas), sin estar en el equipo");
  assert.deepEqual(phaseCounts({ plan, issues, sessionTeams: [{ name: "traductores", organization: { name: "otra_org" } }], pmOrg: ORG, login: "bea" }), [], "un equipo de otra organización no cuenta");
  assert.equal(myTaskIds(plan, teams("comite"), ORG, "x").has("validar"), true);
});

test("una fase sin subtareas de la persona no se muestra, y una tarea que el plan ya no tiene no se cuenta", () => {
  assert.deepEqual(phaseCounts({ plan, issues: [issue("afinar")], sessionTeams: teams("traductores"), pmOrg: ORG, login: "bea" }), []);
  assert.deepEqual(phaseCounts({ plan, issues: [issue("viejo"), issue("tpl")], sessionTeams: teams("traductores"), pmOrg: ORG, login: "bea" }).map((row) => row.pending), [1]);
});

test("las porciones reunidas en su capítulo cuentan una vez, como el capítulo", () => {
  const first = issue("tpl", { closed: true, marker: done(["borrador", "pares"]), portions: ["EZR-04-01"], at: "2026-11-01T00:00:00Z" });
  const second = issue("tpl", { portions: ["EZR-04-02"], at: "2026-11-01T00:00:00Z" });
  const chapter = issue("tpl", { portions: ["EZR-04-01", "EZR-04-02"], at: "2026-11-13T00:00:00Z" });
  const rows = phaseCounts({ plan, issues: [first, second, chapter], sessionTeams: teams("traductores"), pmOrg: ORG, login: "bea" });
  assert.deepEqual(rows.map((row) => [row.pending, row.doing, row.done]), [[0, 1, 0]], "el capítulo, con una porción ya hecha, está en proceso");
});

test("un libro actual: no está pausado, y algo de cualquier equipo sigue abierto", () => {
  const open = [issue("afinar"), issue("tpl", { closed: true, marker: done(["borrador", "pares"]) })];
  assert.equal(isCurrentBook({ projectId: "EZR", book: "EZR", plan, issues: open, paused: [] }), true, "la traducción terminó pero la afinación sigue: es actual");
  assert.equal(isCurrentBook({ projectId: "EZR", book: "EZR", plan, issues: open, paused: ["ezr"] }), false, "pausado por su id");
  assert.equal(isCurrentBook({ projectId: "esdras-2026", book: "EZR", plan, issues: open, paused: ["EZR"] }), false, "pausado por su libro");
  assert.equal(isCurrentBook({ projectId: "EZR", book: "EZR", plan, issues: [open[1]!], paused: [] }), false, "todo cerrado: terminado");
  assert.equal(isCurrentBook({ projectId: "EZR", book: "EZR", plan, issues: [], paused: [] }), false, "sin subtareas");
  assert.equal(isCurrentBook({ projectId: "EZR", book: "EZR", plan, issues: [issue("tpl", { key: "tpl|decision:2" })], paused: [] }), false, "una decisión abierta sola no hace actual un libro");
});

test("los libros van en el orden de «Proyectos», y los demás en el de la Biblia", () => {
  const rows = [{ projectId: "NEH", book: "NEH" }, { projectId: "EST", book: "EST" }, { projectId: "EZR", book: "EZR" }, { projectId: "RUT", book: "RUT" }];
  assert.deepEqual(orderByProjects(rows, ["est", "neh"]).map((row) => row.book), ["EST", "NEH", "RUT", "EZR"]);
  const named = [{ projectId: "esdras-2026", book: "EZR" }, { projectId: "NEH", book: "NEH" }];
  assert.deepEqual(orderByProjects(named, ["ezr", "neh"]).map((row) => row.book), ["EZR", "NEH"], "«Proyectos» puede nombrar el libro de un proyecto con otro id");
});

console.log(`\n${passed} comprobaciones de «Su fase» pasaron.`);
