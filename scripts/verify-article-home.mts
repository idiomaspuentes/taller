import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { articleItemId, summarizeChecklist, type CheckAnswer, type CheckItem, questionsFor } from "../src/domain/checklist";
import type { AssignmentsDoc, ChecklistQuestion, WorkflowTemplate } from "../src/domain/types";
import { shippedWorkflow } from "../src/domain/processes";
import { applyWorkflowToBoard, upgradeBoardToWorkflow, workflowUpdateFor } from "../src/domain/workflows";
import { articleOwners, keepStartedArticles, wordPath, type ArticleOwner } from "../src/domain/articleHome";
import { parseTermRows } from "../src/domain/afinacionWords";
import type { DcsIssue } from "@ip-lms/dcs-client";
let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

let clock = 0;
const say = (itemId: string, questionId: string, extra: Partial<CheckAnswer> = {}): CheckAnswer => ({
  itemId, questionId, value: "yes", by: "ana", at: new Date(Date.UTC(2026, 9, 29, 9, clock++)).toISOString(), ...extra,
});
const KING = "bible/kt/rey.md";
const QUESTIONS: ChecklistQuestion[] = [
  { id: "enlace", text: "¿La definición es la de este versículo?" },
  { id: "articulo", text: "¿El artículo sugiere la forma del TPS?", per: "article", linked: true },
];
const twoPlaces: CheckItem[] = [
  { id: "w:a", verseKey: "1:2", article: KING, linked: true },
  { id: "w:b", verseKey: "1:5", article: KING, linked: true },
];
const stateOf = (summary: ReturnType<typeof summarizeChecklist>, id: string) => summary.items.find((one) => one.itemId === id)?.state;

test("lo del artículo se responde una vez y vale para sus otros lugares", () => {
  const answers = [say("w:a", "enlace"), say("w:b", "enlace"), say(articleItemId(KING), "articulo")];
  const summary = summarizeChecklist({ items: twoPlaces, questions: QUESTIONS, answers });
  assert.equal(stateOf(summary, "w:a"), "ok");
  assert.equal(stateOf(summary, "w:b"), "ok");
});

test("lo que se respondió en una fila antes del cambio sigue contando", () => {
  const answers = [say("w:a", "enlace"), say("w:b", "enlace"), say("w:a", "articulo")];
  const summary = summarizeChecklist({ items: twoPlaces, questions: QUESTIONS, answers });
  assert.ok(summary.items.find((one) => one.itemId === "w:b")?.answers.articulo, "la fila b tiene lo dicho del artículo en la fila a");
  assert.equal(stateOf(summary, "w:b"), "ok");
});

test("entre tres, lo que cada uno dijo del artículo en una fila antes del cambio sigue contando", () => {
  const by = (who: string, itemId: string, questionId: string): CheckAnswer => ({ ...say(itemId, questionId), by: who });
  const answers = ["ana", "bea", "carla"].flatMap((who) => [by(who, "w:a", "enlace"), by(who, "w:b", "enlace"), by(who, "w:a", "articulo")]);
  const summary = summarizeChecklist({ items: twoPlaces, questions: QUESTIONS, answers, agreement: { people: 3, proposals: [], me: "ana" } });
  assert.equal(stateOf(summary, "w:a"), "ok");
  assert.equal(stateOf(summary, "w:b"), "ok");
  assert.equal(summary.items.find((one) => one.itemId === "w:b")?.slots?.articulo?.settled, true);
});

test("en el FCR, el artículo se pregunta una vez y el enlace en cada lugar", () => {
  const fcr = JSON.parse(readFileSync(new URL("../processes/fcr.json", import.meta.url), "utf8"));
  const steps: { id: string; checklist?: ChecklistQuestion[] }[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === "object") {
      const obj = node as Record<string, unknown>;
      if (obj.id === "palabras-textos" && Array.isArray(obj.checklist)) steps.push(obj as never);
      Object.values(obj).forEach(walk);
    }
  };
  walk(fcr);
  assert.ok(steps.length > 0, "el paso de palabras está en el paquete");
  for (const step of steps) {
    const q = (id: string) => step.checklist!.find((one) => one.id === id);
    assert.equal(q("sugerencia")?.per, "article");
    assert.equal(q("sugerencia")?.linked, true);
    assert.equal(q("definicion")?.per, undefined);
  }
});

test("un proyecto hecho con el FCR de antes conserva sus preguntas por enlace al actualizarse", () => {
  const fcr = shippedWorkflow("fcr-base")!;
  // Older projects have answers and proposals keyed to each link.
  const before: WorkflowTemplate = {
    ...fcr,
    version: 56,
    tasks: fcr.tasks.map((task) => ({
      ...task,
      steps: task.steps?.map((step) => ({ ...step, checklist: step.checklist?.map(({ per: _per, linked: _linked, ...q }) => (q.id === "sugerencia" ? q : { ...q, ...(_per ? { per: _per } : {}), ...(_linked ? { linked: _linked } : {}) })) })),
    })),
  };
  const empty = { projectId: "EST", book: "EST", teams: [], phases: [], people: [], assignments: [] } as unknown as AssignmentsDoc;
  const board = applyWorkflowToBoard(empty, before);
  assert.ok(workflowUpdateFor(board, [fcr]), "se le ofrece la versión nueva");
  const upgraded = upgradeBoardToWorkflow(board, fcr).board;
  const question = upgraded.teams.flatMap((task) => task.steps ?? []).find((step) => step.id === "palabras-textos")?.checklist?.find((q) => q.id === "sugerencia");
  assert.ok(question);
  assert.equal(question.per, undefined);
  assert.equal(question.linked, undefined);
});

// ---------------------------------------------------------------- once per book
const twlRow = (id: string, reference: string, link: string) => ({ Reference: reference, ID: id, Tags: "", OrigWords: "מֶלֶךְ", Occurrence: "1", TWLink: link });
const BOOK_TERMS = parseTermRows([
  twlRow("a1", "1:2", "rc://*/tw/dict/bible/kt/rey"),
  twlRow("a2", "1:5", "rc://*/tw/dict/bible/kt/rey"),
  twlRow("a3", "2:1", "rc://*/tw/dict/bible/kt/rey"),
  twlRow("b1", "2:3", "rc://*/tw/dict/bible/other/provincia"),
]);

const issue = (number: number, task: string, chapter: number, decision = false, state = "open") =>
  ({
    number,
    state,
    title: `EST ${chapter}`,
    labels: [{ name: `pm/tarea:${task}` }, { name: `pm/cap:${chapter}` }],
    body: `<!-- gateway-work-order ${JSON.stringify({ schema: "gateway-work-order-1", key: `EST|${task}|${chapter}${decision ? "|decision:x" : ""}`, teamId: task, book: "EST", resource: "bundle", portionIds: [], itemIds: [] })} -->`,
  }) as unknown as DcsIssue;

const where = { book: "EST", taskId: "words", stepId: "read", scope: "" };
test("las partes sin versículos en el título se distinguen por el inventario", () => {
  const parts = ["a", "b"].map((id, i) => {
    const row = issue(40 + i, "words", 1);
    return { ...row, title: `EST 1 · parte ${i + 1}`, body: row.body!.replace('"portionIds":[]', `"portionIds":["${id}"]`) };
  });
  const portions = [{ id: "a", ref: "EST 1:1-3" }, { id: "b", ref: "EST 1:4-9" }];
  assert.equal(articleOwners(parts, BOOK_TERMS, { ...where, portions }).get(KING)?.issueNumber, 40);
  assert.throws(() => articleOwners(parts, BOOK_TERMS, where));
  const gap = [{ id: "a", ref: "EST 1:1" }, { id: "b", ref: "EST 1:4-9" }];
  assert.equal(articleOwners(parts, BOOK_TERMS, { ...where, portions: gap }).get(KING)?.issueNumber, 40);
});

test("un cambio de texto invalida el voto del artículo", () => {
  const id = articleItemId(KING);
  const answers = [say("w:a", "enlace"), say("w:b", "enlace"), say(id, "articulo", { textHash: "old" })];
  for (const hash of ["old", "new"]) {
    assert.equal(summarizeChecklist({ items: twoPlaces, questions: QUESTIONS, answers, currentHashes: { [id]: hash } }).complete, hash === "old");
  }
});
test("cada artículo se revisa en la primera subtarea del libro que lo contiene", () => {
  const first = issue(10, "words", 1);
  const second = issue(11, "words", 2);
  const found = articleOwners([second, first, issue(12, "words", 1, true), issue(13, "other", 1)], BOOK_TERMS, where);
  assert.deepEqual(found.get(KING), { chapter: 1, issueNumber: 10, done: false });
  assert.equal(found.get(wordPath("other/provincia")!)?.issueNumber, 11);
  assert.equal(articleOwners([second], BOOK_TERMS, where).get(KING)?.issueNumber, 11);
  assert.equal(articleOwners([first], BOOK_TERMS, { ...where, book: "NEH" }).size, 0);
  assert.equal(articleOwners([issue(12, "words", 1, false, "closed"), second], BOOK_TERMS, where).get(KING)?.done, true);
});

test("los tramos del mismo capítulo eligen una sola subtarea aunque otra tenga un número mayor", () => {
  const earlier = { ...issue(20, "words", 1), title: "EST 1:1–3 · Palabras" };
  const later = { ...issue(30, "words", 1), title: "EST 1:4–9 · Palabras" };
  const absent = { ...issue(40, "words", 1), title: "EST 1:6–7 · Palabras" };
  assert.equal(articleOwners([later, earlier], BOOK_TERMS, where).get(KING)?.issueNumber, 20);
  assert.equal(articleOwners([absent, later], BOOK_TERMS, where).get(KING)?.issueNumber, 30);
  assert.equal(articleOwners([absent], BOOK_TERMS, where).size, 0);
});

test("en otro capítulo se pregunta por el enlace y nunca se pide el voto del artículo para cerrar", () => {
  const item = { ...twoPlaces[0]!, articleElsewhere: true };
  assert.deepEqual(questionsFor(item, [item], QUESTIONS).map(r => r.question.id), ["enlace"]);
  const answers = ["ana", "bea", "carla"].map(by => say(item.id, "enlace", { by }));
  const summary = summarizeChecklist({ items: [item], questions: QUESTIONS, answers, agreement: { people: 3, proposals: [] } });
  assert.equal(summary.complete, true);
});

test("un voto anterior repetido en dos enlaces cuenta una sola vez y se puede retirar", () => {
  const answers = [say("w:a", "articulo"), say("w:b", "articulo")];
  const voices = () => summarizeChecklist({ items: twoPlaces, questions: QUESTIONS, answers,
    agreement: { people: 3, proposals: [] } }).items[0]!.slots!.articulo!.yesBy;
  assert.deepEqual(voices(), ["ana"]);
  answers.push(say(articleItemId(KING), "articulo", { cleared: true }));
  assert.deepEqual(voices(), []);
});

const earlierAddedLater = [issue(51, "words", 1), issue(50, "words", 2)];
for (const started of [false, true]) {
  const candidates = new Map<string, ArticleOwner[]>();
  const homes = articleOwners(earlierAddedLater, BOOK_TERMS, where, candidates);
  await keepStartedArticles(homes, candidates, async number => {
    assert.equal(number, 50);
    return started ? [say(articleItemId(KING), "articulo")] : [];
  });
  assert.equal(homes.get(KING)?.issueNumber, started ? 50 : 51);
  passed++;
}
console.log("ok  agregar un capítulo anterior respeta la revisión que ya empezó");
console.log(`verify-article-home: ${passed} checks passed.`);
