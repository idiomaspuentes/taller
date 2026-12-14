/**
 * The articles of Academia and Palabras are work of their own: one subtarea for each article that still has to be
 * translated, never one for a passage with several inside, and never the same article twice.
 *
 *   npm run verify:article-work
 */
import assert from "node:assert/strict";
import { shippedWorkflows } from "../src/domain/processes";
import { normalizeInventory } from "../src/domain/store";
import type { AssignmentsDoc, InventoryDoc } from "../src/domain/types";
import { indexWorkIssues, parseWorkOrderMarker, planKeeps, planOrderLabel, publishableWorkOrders, refreshedIssueBody, workOrderIssueBody, workOrderIssueTitle } from "../src/domain/workOrder";
import { buildSolverLaunchContext, decodeSolverLaunchContext, encodeSolverLaunchContext, refFromIssueTitle } from "../src/domain/solverLaunch";
import { assignedHelpIds, selectTsvRowsForPortion } from "../src/domain/helpsDraft";
import { applyWorkflowToBoard } from "../src/domain/workflows";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const cite = (...ids: string[]) => ids.map((id) => ({ id, firstSeenInBook: true }));
const portion = (n: number, from: number, to: number, academia: string[], palabras: string[]) => {
  const id = `JUD-01-0${n}`;
  const ref = `JUD 1:${from}-${to}`;
  const items = (resource: string) => [{ id: `${resource}-${id}`, ref, chapter: 1, portionId: id, resource }];
  return {
    id, ref, chapter: 1, verses: Array.from({ length: to - from + 1 }, (_, i) => from + i),
    tpl: 1, tps: 1, notas: 1, preguntas: 1,
    tplItems: items("tpl"), tpsItems: items("tps"), notasItems: items("notas"), preguntasItems: items("preguntas"),
    academia: cite(...academia), palabras: cite(...palabras),
  };
};

/** Three passages. `figs-metaphor` and `grace` are linked from two of them; some are translated already. */
const inventory: InventoryDoc = normalizeInventory({
  book: "JUD",
  portions: [
    portion(1, 1, 2, ["figs-metaphor", "translate-names"], ["grace", "mercy"]),
    portion(2, 3, 4, ["figs-pastforfuture", "figs-metaphor"], ["grace", "age-timeperiod"]),
    portion(3, 5, 6, ["writing-pronouns"], ["mercy"]),
  ],
  articles: [
    { id: "figs-metaphor", kind: "Translation Academy", path: "translate/figs-metaphor", status: "english", title: "Metaphor" },
    { id: "translate-names", kind: "Translation Academy", path: "translate/translate-names", status: "translated", title: "Cómo traducir los nombres" },
    { id: "figs-pastforfuture", kind: "Translation Academy", path: "translate/figs-pastforfuture", status: "english", title: "Predictive Past" },
    { id: "writing-pronouns", kind: "Translation Academy", path: "translate/writing-pronouns", status: "missing" },
    { id: "grace", kind: "Translation Words", path: "bible/kt/grace", status: "english", title: "grace" },
    { id: "mercy", kind: "Translation Words", path: "bible/kt/mercy", status: "translated", title: "misericordia" },
    { id: "age-timeperiod", kind: "Translation Words", path: "bible/other/age-timeperiod", status: "missing" },
  ],
} as never);

const empty = { projectId: "JUD", book: "JUD", books: ["JUD"], teams: [], phases: [], people: [], assignments: [] } as unknown as AssignmentsDoc;
const board = applyWorkflowToBoard(empty, shippedWorkflows()[0]!);
const firstPhase = [...board.phases].sort((a, b) => a.order - b.order)[0]!.id;
/** The translation task of an article resource: the first task of the plan with it. */
const translating = (resource: string) => board.teams.find((task) => task.phaseId === firstPhase && task.rules.some((rule) => rule.resource === resource))!;
const orders = publishableWorkOrders(board, inventory);
const of = (resource: string) => orders.filter((order) => order.teamId === translating(resource).id);

test("cada artículo por traducir es una subtarea, con un solo artículo dentro", () => {
  for (const resource of ["academia", "palabras"]) {
    assert.ok(of(resource).length > 0, `${resource}: hay subtareas`);
    for (const order of of(resource)) assert.equal(order.itemIds.length, 1, `«${order.label}» lleva un solo artículo`);
  }
  assert.deepEqual(of("academia").map((order) => order.itemIds[0]).sort(), ["articulo:figs-metaphor", "articulo:figs-pastforfuture", "articulo:writing-pronouns"]);
  assert.deepEqual(of("palabras").map((order) => order.itemIds[0]).sort(), ["articulo:age-timeperiod", "articulo:grace"]);
});

test("un artículo que enlazan varios pasajes se traduce una sola vez", () => {
  const all = [...of("academia"), ...of("palabras")].map((order) => order.itemIds[0]);
  assert.equal(new Set(all).size, all.length, "sin repeticiones");
  assert.equal(all.filter((id) => id === "articulo:figs-metaphor").length, 1);
  assert.equal(all.filter((id) => id === "articulo:grace").length, 1);
});

test("los artículos ya traducidos no se piden", () => {
  const all = [...of("academia"), ...of("palabras")].map((order) => order.itemIds[0]);
  assert.ok(!all.includes("articulo:translate-names") && !all.includes("articulo:mercy"));
});

test("la subtarea se llama como su artículo, no como un pasaje", () => {
  const byItem = (id: string) => [...of("academia"), ...of("palabras")].find((order) => order.itemIds[0] === `articulo:${id}`)!;
  assert.ok(byItem("figs-pastforfuture").label.startsWith("Predictive Past · "), byItem("figs-pastforfuture").label);
  assert.ok(byItem("writing-pronouns").label.startsWith("writing-pronouns · "), "sin título conocido, por su nombre de archivo");
  for (const order of [...of("academia"), ...of("palabras")]) assert.ok(!/^\d+:\d/.test(order.label), `«${order.label}» no empieza por un pasaje`);
});

test("cada una va con el primer pasaje que enlaza su artículo, para verlo en uso y para saber de qué capítulo es", () => {
  const where = (id: string) => [...of("academia"), ...of("palabras")].find((order) => order.itemIds[0] === `articulo:${id}`)!;
  assert.deepEqual(where("figs-metaphor").portionIds, ["JUD-01-01"]);
  assert.deepEqual(where("figs-pastforfuture").portionIds, ["JUD-01-02"]);
  assert.deepEqual(where("writing-pronouns").portionIds, ["JUD-01-03"]);
  assert.deepEqual(where("age-timeperiod").portionIds, ["JUD-01-02"]);
  assert.equal(where("grace").chapter, 1);
});

test("con una persona asignada sigue siendo una subtarea por artículo, del recurso de su tarea", () => {
  const person = { id: "valeska", name: "valeska" };
  const task = translating("academia");
  const taken = {
    ...board,
    people: [person],
    assignments: ["figs-metaphor", "figs-pastforfuture"].map((id) => ({ teamId: task.id, personId: person.id, itemType: "articulo", itemId: id, state: "asignado" })),
  } as unknown as AssignmentsDoc;
  const mine = publishableWorkOrders(taken, inventory).filter((order) => order.teamId === task.id);
  assert.equal(mine.length, 3, "las dos que tiene y la que sigue libre");
  for (const order of mine) {
    assert.equal(order.itemIds.length, 1, `«${order.label}» lleva un solo artículo`);
    assert.equal(order.resource, "academia", "un artículo de Academia no pasa a ser de Palabras por tener dueño");
  }
  const hers = mine.filter((order) => order.assignee?.person === "valeska");
  assert.deepEqual(hers.map((order) => order.label).sort(), ["Metaphor · Academia", "Predictive Past · Academia"]);
  assert.deepEqual(hers.find((order) => order.itemIds[0] === "articulo:figs-pastforfuture")!.portionIds, ["JUD-01-02"]);
});

test("el plan muestra el capítulo completo sin cambiar la referencia de lectura ni la subtarea existente", () => {
  const task = board.teams.find(team => team.bundle?.grain === "chapter")!;
  const whole = orders.find(order => order.teamId === task.id)!;
  const title = workOrderIssueTitle(whole);
  const body = workOrderIssueBody(whole);
  const existing = { number: 7, body, title, comments: 3 };
  assert.match(planOrderLabel(whole, task, inventory, "Capítulo 1"), /^Capítulo 1 · /);
  assert.equal(refFromIssueTitle(workOrderIssueTitle(whole)), "1:1–6");
  assert.equal(workOrderIssueTitle(whole), title);
  assert.equal(workOrderIssueBody(whole), body);
  const updated = publishableWorkOrders(board, inventory).find(order => order.teamId === task.id)!;
  assert.equal(indexWorkIssues([existing]).find(updated), existing);
  const partial = { ...whole, portionIds: whole.portionIds.slice(0, 2), itemIds: whole.itemIds.slice(0, 2), label: "1:1–4 · TPL" };
  assert.equal(planOrderLabel(partial, task, inventory, "Capítulo 1"), partial.label);
  assert.equal(planOrderLabel(whole, { ...task, reviewsPrincipal: true, reviewRef: "JUD 1:1-6" }, inventory, "Capítulo 1"), whole.label);
  assert.equal(planOrderLabel(whole, translating("tpl"), inventory, "Capítulo 1"), whole.label);
});

test("la orden abre las porciones asignadas y conserva la identidad y el avance anteriores", () => {
  const task = board.teams.find(t => t.bundle?.grain === "chapter")!;
  const orders = (refs: string[], known?: Parameters<typeof publishableWorkOrders>[2]) => publishableWorkOrders({ ...board, teams: [task], people: [{ id: "ana", name: "Ana" }],
    assignments: refs.map(itemId => ({ teamId: task.id, personId: "ana", itemType: "porcion", itemId,
      bundleId: "chapter:1", state: "asignado" })) } as unknown as AssignmentsDoc, inventory, known);
  const whole = orders(inventory.portions.map(p => p.ref))[0]!;
  const ids = inventory.portions.map(p => p.id);
  assert.deepEqual(whole.portionIds, ids);
  assert.equal(refFromIssueTitle(workOrderIssueTitle(whole)), "1:1–6");
  const old = { ...whole, label: "1:1–2 · TPL", portionIds: ids.slice(0, 1), key: whole.key.replace(ids.join("+"), ids[0]!) };
  const note = '<!-- gateway-task-progress {"done":["read"]} -->';
  const previous = { number: 42, body: workOrderIssueBody(old) + "\n" + note };
  assert.equal(indexWorkIssues([previous]).find(whole)?.number, 42);
  assert.ok(planKeeps([whole])(parseWorkOrderMarker(previous.body)!));
  const refreshed = refreshedIssueBody(whole, previous.body);
  assert.ok(refreshed.includes(note));
  assert.deepEqual(parseWorkOrderMarker(refreshed)?.portionIds, ids);
  const [middle, left, right] = orders(["JUD 1:3-4"]);
  assert.equal(refFromIssueTitle(workOrderIssueTitle(middle!)), "1:3–4");
  assert.deepEqual(middle!.portionIds, [ids[1]]);
  assert.deepEqual([left!.portionIds, right!.portionIds], [[ids[0]], [ids[2]]]);
  assert.deepEqual([left, right].map(o => refFromIssueTitle(workOrderIssueTitle(o!))), ["1:1–2", "1:5–6"]);
  const combined = { ...whole, key: "old", itemIds: [...left!.itemIds, ...right!.itemIds] };
  const saved = { number: 43, title: workOrderIssueTitle(combined), body: workOrderIssueBody(combined) + "\n" + note };
  const index = indexWorkIssues([saved]);
  const again = orders(["JUD 1:3-4"], index.find);
  assert.equal(again.length, 2);
  assert.equal(index.find(again[1]!)?.number, 43);
  assert.ok(refreshedIssueBody(again[1]!, saved.body).includes(note));
  const [first, tail] = orders(["JUD 1:1-2"]);
  assert.deepEqual(first!.portionIds, [ids[0]]);
  assert.equal(refFromIssueTitle(workOrderIssueTitle(tail!)), "1:3–6");
});

test("el plan distingue el capítulo asignado entero y el resto libre de una asignación parcial", () => {
  const task = board.teams.find(t => t.bundle?.grain === "chapter")!;
  const labels = (refs: string[]) => {
    const assigned = { ...board, people: [{ id: "ana", name: "Ana" }],
      assignments: refs.map(itemId => ({ teamId: task.id, personId: "ana", itemType: "porcion", itemId,
        bundleId: "chapter:1", state: "asignado" })) } as unknown as AssignmentsDoc;
    return publishableWorkOrders(assigned, inventory).filter(o => o.teamId === task.id)
      .map(o => planOrderLabel(o, task, inventory, "Capítulo 1"));
  };
  assert.deepEqual(labels(inventory.portions.map(p => p.ref)), ["Capítulo 1 · TPL"]);
  assert.deepEqual(labels(["JUD 1:1-2"]), ["1:1–2 · TPL", "1:3–6 · TPL"]);
  assert.deepEqual(labels(["JUD 1:3-4"]), ["1:3–4 · TPL", "1:1–2 · TPL", "1:5–6 · TPL"]);
});

test("las tareas individuales del lote también identifican sus porciones al repartirse", () => {
  const base = board.teams.find(t => t.bundle?.grain === "chapter")!;
  const task = { ...base, everyUnit: false, rules: base.rules.map(r => ({ ...r, grain: "item" as const })) };
  const assigned = { ...board, teams: [task], people: [{ id: "ana", name: "Ana" }],
    assignments: [{ teamId: task.id, personId: "ana", itemType: "tarea", itemId: "tpl:tpl-JUD-01-02",
      bundleId: "chapter:1", state: "asignado" }] } as unknown as AssignmentsDoc;
  const labels = publishableWorkOrders(assigned, inventory).map(o => planOrderLabel(o, task, inventory, "Capítulo 1"));
  assert.equal(workOrderIssueTitle(publishableWorkOrders(assigned, inventory)[0]!), "JUD 1:3–4 · TPL");
  assert.deepEqual(labels, ["1:3–4 · TPL", "1:1–2 · TPL", "1:5–6 · TPL"]);

  const paired = { ...inventory, portions: inventory.portions.map(p => ({
    ...p, tpl: 2, tplItems: [...p.tplItems, { ...p.tplItems[0]!, id: p.tplItems[0]!.id + "-second" }],
  })) };
  const half = { ...assigned, assignments: paired.portions.map(p => ({
    ...assigned.assignments[0]!, itemId: "tpl:" + p.tplItems[0]!.id,
  })) };
  const split = publishableWorkOrders(half, paired).map(o => planOrderLabel(o, task, paired, "Capítulo 1"));
  assert.deepEqual(split, ["1:1–6 · TPL", "1:1–6 · TPL"]);
});

test("dos personas que se reparten notas del mismo versículo abren filas distintas", () => {
  const base = board.teams.find(t => t.bundle?.grain === "chapter")!;
  const task = { ...base, everyUnit: false, rules: base.rules.map(r => ({ ...r, resource: "notas" as const, grain: "item" as const })) };
  const p = inventory.portions[0]!;
  const ids = ["nota1", "nota2"];
  const book = { ...inventory, portions: [{ ...p, notas: 2, notasItems: ids.map(id => ({ ...p.notasItems[0]!, id })) }] };
  const people = ["ana", "bea"].map(id => ({ id, name: id }));
  const plan = { ...board, teams: [task], people, assignments: people.map(({ id }, i) => ({
    teamId: task.id, personId: id, itemType: "tarea", itemId: "notas:" + ids[i], bundleId: "chapter:1", state: "asignado",
  })) } as unknown as AssignmentsDoc;
  const orders = publishableWorkOrders(plan, book);
  assert.equal(orders.length, 2);
  for (const order of orders) {
    const username = order.assignee!.personId;
    const issue = { number: 46, title: workOrderIssueTitle(order), body: workOrderIssueBody(order), labels: [] };
    const launch = buildSolverLaunchContext({ board: plan, username, lang: "es", pmOrg: "test", contentOrg: "test",
      issue: issue as Parameters<typeof buildSolverLaunchContext>[0]["issue"] })!;
    const ctx = decodeSolverLaunchContext(encodeSolverLaunchContext(launch))!;
    const mine = username === "ana" ? "nota1" : "nota2";
    assert.deepEqual([...(assignedHelpIds(ctx, "notas") ?? [])], [mine]);
    const rows = ids.map(ID => ({ Reference: "1:1", ID }));
    assert.deepEqual(selectTsvRowsForPortion(rows, ctx, book).map(row => row.ID), [mine]);
  }
  const withIntro = { ...book, portions: book.portions.map(row => ({ ...row, notas: 3,
    notasItems: [...row.notasItems, { ...row.notasItems[0]!, id: "intro", ref: "1:intro" }] })) };
  const apart = { ...plan, settings: { ...plan.settings, introsApart: true },
    assignments: [...plan.assignments, { ...plan.assignments[0]!, itemId: "notas:intro" }] };
  const normal = publishableWorkOrders(apart, withIntro).find(o => o.itemIds.includes("tarea:notas:nota1"))!;
  assert.deepEqual(normal.itemIds, ["tarea:notas:nota1"]);
  assert.deepEqual([...(assignedHelpIds(normal, "notas") ?? [])], ["nota1"]);
});

test("un hueco entre porciones no cambia el nombre del capítulo ni la extensión de lectura", () => {
  const task = board.teams.find(team => team.bundle?.grain === "chapter")!;
  const book = { ...inventory, portions: inventory.portions.slice(0, 2).map((p, i) => ({
    ...p, ref: i ? "JUD 1:6-10" : "JUD 1:2-4", verses: i ? [6, 7, 8, 9, 10] : [2, 3, 4],
  })) };
  const whole = publishableWorkOrders(board, book).find(order => order.teamId === task.id)!;
  assert.match(planOrderLabel(whole, task, book, "Capítulo 1"), /^Capítulo 1 · /);
  assert.match(workOrderIssueTitle(whole), /^JUD 1:2–10 · /);
});

test("los textos y las ayudas por versículo siguen siendo una subtarea por pasaje", () => {
  for (const resource of ["tpl", "notas"]) {
    assert.equal(of(resource).length, 3, `${resource}: una por pasaje`);
    for (const order of of(resource)) assert.ok(/^\d+:\d/.test(order.label), `«${order.label}» se llama por su pasaje`);
  }
});

console.log(`\nverify-article-work: ${passed} checks passed.`);
