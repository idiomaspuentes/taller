/**
 * The introductions of the notes (the book's, each chapter's) are pages long: in a project that says so
 * (`settings.introsApart`), each one is a subtarea of its own, and the passage that carried it no longer does. A
 * project made before keeps them where its subtareas have them.
 *
 *   npm run verify:intro-work
 */
import assert from "node:assert/strict";
import type { DcsIssue } from "@ip-lms/dcs-client";
import { selectTsvRowsForPortion } from "../src/domain/helpsDraft";
import { introOf, introOnlyIds } from "../src/domain/intros";
import { shippedWorkflows } from "../src/domain/processes";
import { chapterFromIssue, refFromIssueTitle } from "../src/domain/solverLaunch";
import { normalizeInventory } from "../src/domain/store";
import type { AssignmentsDoc, InventoryDoc } from "../src/domain/types";
import { waitBlocks } from "../src/domain/waits";
import { introsStarted, publishableWorkOrders, workOrderIssueBody, workOrderIssueTitle, type WorkOrder } from "../src/domain/workOrder";
import { applyWorkflowToBoard } from "../src/domain/workflows";
import { parseTsvTable } from "../src/prep/tsv";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

// Nehemiah as its preparation writes it: the book's introduction and chapter 1's go with 1:1–3, chapter 2's with 2:1–2.
const notes = (portionId: string, chapter: number, rows: [string, string][]) => rows.map(([id, ref]) => ({ id, ref, chapter, portion: portionId }));
const portion = (id: string, chapter: number, from: number, to: number, rows: [string, string][]) => ({
  id, ref: `NEH ${chapter}:${from}-${to}`, chapter, verses: Array.from({ length: to - from + 1 }, (_, i) => from + i),
  tpl: 1, tps: 1, notas: rows.length, preguntas: 0, tpl_items: [], tps_items: [], preguntas_items: [],
  notas_items: notes(id, chapter, rows), academia: [], palabras: [],
});
const inventory: InventoryDoc = normalizeInventory({
  book: "NEH",
  portions: [
    portion("NEH-01-01", 1, 1, 3, [["k2y2", "front:intro"], ["y5jf", "1:intro"], ["bi9h", "1:1"], ["abc1", "1:2"]]),
    portion("NEH-01-04", 1, 4, 11, [["ab25", "1:4"], ["a010", "1:10"]]),
    portion("NEH-02-01", 2, 1, 8, [["mj1d", "2:intro"], ["a23b", "2:1"]]),
  ],
  articles: [],
} as never);

const empty = { projectId: "NEH", book: "NEH", books: ["NEH"], teams: [], phases: [], people: [], assignments: [] } as unknown as AssignmentsDoc;
const base = applyWorkflowToBoard(empty, shippedWorkflows()[0]!);
const firstPhase = [...base.phases].sort((a, b) => a.order - b.order)[0]!.id;
const notesTask = base.teams.find((task) => task.phaseId === firstPhase && task.rules.some((rule) => rule.resource === "notas"))!;
const apart: AssignmentsDoc = { ...base, settings: { ...base.settings, introsApart: true } };
const notesOf = (board: AssignmentsDoc) => publishableWorkOrders(board, inventory).filter((order) => order.teamId === notesTask.id);

const issueOf = (order: WorkOrder, number: number): DcsIssue => ({ number, title: workOrderIssueTitle(order), body: workOrderIssueBody(order), state: "open", labels: [] }) as unknown as DcsIssue;
const tsv = [
  "Reference\tID\tTags\tSupportReference\tQuote\tOccurrence\tNote",
  "front:intro\tk2y2\t\t\t\t0\t# Introduction to Nehemiah",
  "1:intro\ty5jf\t\t\t\t0\t# Nehemiah 1 Chapter Introduction",
  "1:1\tbi9h\t\t\tx\t1\tNote 1:1",
  "1:2\tabc1\t\t\tx\t1\tNote 1:2",
  "2:intro\tmj1d\t\t\t\t0\t# Nehemiah 2 Chapter Introduction",
  "2:1\ta23b\t\t\tx\t1\tNote 2:1",
].join("\n");
const rows = parseTsvTable(tsv).rows;
const idsFor = (order: WorkOrder, introsApart: boolean) => {
  const issue = issueOf(order, 1);
  const ctx = { resource: "notas", portionIds: order.portionIds, itemIds: order.itemIds, ref: refFromIssueTitle(issue.title ?? ""), chapter: chapterFromIssue(issue) };
  return selectTsvRowsForPortion(rows, ctx, inventory, { introsApart }).map((row) => row.ID);
};

test("una referencia dice qué introducción es", () => {
  assert.deepEqual(introOf("front:intro"), { kind: "book" });
  assert.deepEqual(introOf("12:intro"), { kind: "chapter", chapter: 12 });
  assert.equal(introOf("1:1"), null);
  assert.equal(introOf("NEH 1:1-3"), null);
});

test("cada introducción es una subtarea propia, con su nombre y su capítulo", () => {
  const orders = notesOf(apart);
  const intros = orders.filter((order) => order.itemIds.some((id) => id.startsWith("tarea:")));
  assert.deepEqual(
    intros.map((order) => [order.label.split(" · ")[0], order.chapter, order.portionIds, order.itemIds]),
    [
      ["Introducción al libro", 1, ["NEH-01-01"], ["tarea:notas:k2y2"]],
      ["Introducción al capítulo 1", 1, ["NEH-01-01"], ["tarea:notas:y5jf"]],
      ["Introducción al capítulo 2", 2, ["NEH-02-01"], ["tarea:notas:mj1d"]],
    ],
  );
  // The title and the body of the subtarea say its chapter, as waiting and «Mis tareas» read it.
  for (const order of intros) {
    const issue = issueOf(order, 1);
    assert.equal(chapterFromIssue(issue), order.chapter, `«${issue.title}» es del capítulo ${order.chapter}`);
  }
  assert.equal(new Set(orders.map((order) => order.key)).size, orders.length, "sin repetir ninguna");
});

test("el pasaje que las llevaba sigue igual en el plan, pero ya no las muestra", () => {
  const before = notesOf(base);
  const after = notesOf(apart).filter((order) => !order.itemIds.some((id) => id.startsWith("tarea:")));
  assert.deepEqual(after.map((order) => order.key), before.map((order) => order.key), "las subtareas de los pasajes son las mismas");
  const first = after.find((order) => order.portionIds.includes("NEH-01-01"))!;
  assert.deepEqual(idsFor(first, true), ["bi9h", "abc1"], "1:1–3 trae solo sus notas");
  assert.deepEqual(idsFor(after.find((order) => order.portionIds.includes("NEH-02-01"))!, true), ["a23b"]);
});

test("la subtarea de una introducción trae esa introducción sola", () => {
  const orders = notesOf(apart);
  const named = (label: string) => orders.find((order) => order.label.startsWith(label))!;
  assert.deepEqual(idsFor(named("Introducción al libro"), true), ["k2y2"]);
  assert.deepEqual(idsFor(named("Introducción al capítulo 1"), true), ["y5jf"]);
  assert.deepEqual(idsFor(named("Introducción al capítulo 2"), true), ["mj1d"]);
  assert.ok(introOnlyIds({ resource: "notas", itemIds: named("Introducción al libro").itemIds }, inventory));
  assert.equal(introOnlyIds({ resource: "notas", itemIds: ["porcion:NEH-01-01"] }, inventory), null, "un pasaje no es una introducción");
});

test("un proyecto de antes sigue como estaba: las introducciones van con el primer pasaje de su capítulo", () => {
  const orders = notesOf(base);
  assert.ok(!orders.some((order) => order.itemIds.some((id) => id.startsWith("tarea:"))), "ninguna subtarea de introducción");
  const first = orders.find((order) => order.portionIds.includes("NEH-01-01"))!;
  assert.deepEqual(idsFor(first, false), ["k2y2", "y5jf", "bi9h", "abc1"]);
});

test("tomar una introducción no se lleva las otras, y es de quien la tomó aunque otro tenga el pasaje", () => {
  const row = (personId: string, itemType: "porcion" | "tarea", itemId: string) => ({ id: `${personId}-${itemId}`, person: personId, personId, teamId: notesTask.id, itemType, itemId, note: "", state: "asignado" as const });
  const people = ["ana", "bea"].map((id) => ({ id, name: id, login: id }));
  const label = (order: WorkOrder) => `${order.label.split(" · ")[0]}=${order.assignee?.personId ?? "libre"}`;
  // Bea takes the book's introduction; nobody has the passage yet.
  const one = notesOf({ ...apart, people, assignments: [row("bea", "tarea", "notas:k2y2")] }).map(label);
  assert.ok(one.includes("Introducción al libro=bea"), one.join(", "));
  assert.ok(one.includes("Introducción al capítulo 1=libre"), "la del capítulo 1 sigue libre: " + one.join(", "));
  assert.equal(one.filter((name) => name.startsWith("Introducción al libro")).length, 1, "una sola vez");
  // Ana has 1:1–3 and Bea took the book's introduction: Ana keeps the passage and the chapter's, Bea the book's.
  const both = notesOf({ ...apart, people, assignments: [row("ana", "porcion", "NEH 1:1-3"), row("bea", "tarea", "notas:k2y2")] }).map(label);
  assert.ok(both.includes("Introducción al libro=bea"), both.join(", "));
  assert.ok(both.includes("Introducción al capítulo 1=ana"), both.join(", "));
  assert.equal(both.filter((name) => name.startsWith("Introducción al libro")).length, 1, "una sola vez: " + both.join(", "));
});

test("al separarlas con trabajo empezado, la introducción de un pasaje tomado o hecho se queda en él", () => {
  // Nehemiah as it was published before: 1:1–3 (book's and chapter 1's introductions) is done, 2:1–8 nobody has.
  const before = notesOf(base);
  const issues = before.map((order, index) => ({ ...issueOf(order, index + 1), state: order.portionIds.includes("NEH-01-01") ? "closed" : "open", assignees: [] }));
  assert.deepEqual(introsStarted(base, inventory, issues).sort(), ["k2y2", "y5jf"]);
  // Somebody has 2:1–8: its introduction stays too.
  const taken = issues.map((issue, index) => (before[index]!.portionIds.includes("NEH-02-01") ? { ...issue, assignees: [{ login: "elisha" }] } : issue));
  assert.deepEqual(introsStarted(base, inventory, taken).sort(), ["k2y2", "mj1d", "y5jf"]);

  // Laid apart keeping those of 1:1–3: only chapter 2's is a subtarea, the passages are the same ones.
  const migrated: AssignmentsDoc = { ...base, settings: { ...base.settings, introsApart: true, introsKept: introsStarted(base, inventory, issues) } };
  const after = notesOf(migrated);
  const intros = after.filter((order) => order.itemIds.some((id) => id.startsWith("tarea:")));
  assert.deepEqual(intros.map((order) => order.label.split(" · ")[0]), ["Introducción al capítulo 2"]);
  const passages = after.filter((order) => !intros.includes(order));
  assert.deepEqual(passages.map((order) => order.key), before.map((order) => order.key), "ninguna subtarea de pasaje cambia");
  const opts = { introsApart: true, introsKept: new Set(migrated.settings!.introsKept) };
  const rowsOf = (order: WorkOrder) => {
    const issue = issueOf(order, 1);
    const ctx = { resource: "notas", portionIds: order.portionIds, itemIds: order.itemIds, ref: refFromIssueTitle(issue.title ?? ""), chapter: chapterFromIssue(issue) };
    return selectTsvRowsForPortion(rows, ctx, inventory, opts).map((row) => row.ID);
  };
  assert.deepEqual(rowsOf(passages.find((order) => order.portionIds.includes("NEH-01-01"))!), ["k2y2", "y5jf", "bi9h", "abc1"], "1:1–3 conserva las suyas");
  assert.deepEqual(rowsOf(passages.find((order) => order.portionIds.includes("NEH-02-01"))!), ["a23b"], "2:1–8 ya no la muestra");
  assert.deepEqual(rowsOf(intros[0]!), ["mj1d"]);
});

test("la introducción de un capítulo espera y detiene como las notas de su capítulo", () => {
  const orders = notesOf(apart);
  const issues = orders.map((order, index) => issueOf(order, index + 1));
  const at = (label: string) => issues[orders.findIndex((order) => order.label.startsWith(label))]!;
  const chapterTwo = at("Introducción al capítulo 2");
  // The notes task waits for its own earlier chapters: chapter 2's introduction waits while chapter 1 has free work.
  assert.ok(waitBlocks(chapterTwo, apart, issues).length > 0, "espera al capítulo 1");
  assert.equal(waitBlocks(at("Introducción al libro"), apart, issues).length, 0, "la del libro se abre con el capítulo 1");
  // Chapter 1 done: chapter 2's introduction opens with its passages.
  const later = issues.filter((issue) => chapterFromIssue(issue) === 2);
  assert.equal(waitBlocks(chapterTwo, apart, later).length, 0);
});

console.log(`\nverify-intro-work: ${passed} checks passed.`);
