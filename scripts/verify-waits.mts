/**
 * «Esperas» between tasks, with the FCR as the worked example:
 * Afinación of a resource waits only for that resource, Armonización for the
 * Ayudas and the Afinación of its portion, Validación for the whole chapter.
 */
import assert from "node:assert/strict";
import type { DcsIssue } from "@ip-lms/dcs-client";
import type { AssignmentsDoc, ProjectTask, WaitRule } from "../src/domain/types";
import { normalizeTeams, normalizeWorkflowTemplate } from "../src/domain/store";
import { applyWorkflowToBoard, boardToWorkflowTemplate } from "../src/domain/workflows";
import {
  newlyEnabled,
  pruneWaitRules,
  waitBlocks,
  waitReason,
  waitWouldLoop,
  whoHolds,
} from "../src/domain/waits";
import { normalizeWaitRules } from "../src/domain/waitRules";
import { issueTaskId as issueTaskIdOf } from "../src/domain/myTasks";
import { encodeWorkOrderMarker } from "../src/domain/workOrder";
import { emptyTaskProgress, upsertTaskProgressInBody, withStepWork } from "../src/domain/taskProgress";
import { claimStep } from "../src/domain/stepClaim";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const rule = { resource: "tpl" as const, articleFilter: "pending" as const };
function task(id: string, name: string, phaseId: string, waitsFor?: WaitRule[]): ProjectTask {
  return {
    id,
    name,
    description: "",
    phaseId,
    memberIds: [],
    scope: ["tpl"],
    rules: [rule],
    waitsFor,
  };
}

const board: Pick<AssignmentsDoc, "teams" | "phases"> = {
  phases: [
    { id: "p1", name: "Traducción", slug: "traduccion", order: 0 },
    { id: "p2", name: "Afinación", slug: "afinacion", order: 1 },
    { id: "p3", name: "Armonización", slug: "armonizacion", order: 2 },
    { id: "p4", name: "Validación", slug: "validacion", order: 3 },
  ],
  teams: [
    task("tpl", "Traducir TPL", "p1"),
    task("tps", "Traducir TPS", "p1"),
    task("notas-ayuda", "Notas (Ayudas)", "p1"),
    task("afinar-tpl", "Afinar TPL", "p2", [{ taskId: "tpl", scope: "portion" }]),
    task("afinar-tps", "Afinar TPS", "p2", [{ taskId: "tps", scope: "portion" }]),
    task("armonizar-notas", "Armonizar Notas", "p3", [
      { taskId: "notas-ayuda", scope: "portion" },
      { phaseId: "p2", scope: "portion" },
    ]),
    task("validar", "Validar", "p4", [{ phaseId: "p3", scope: "chapter" }]),
  ],
};

let n = 0;
function issue(taskId: string, title: string, portionIds: string[], assignee?: string, state = "open"): DcsIssue {
  n++;
  const marker = JSON.stringify({
    schema: "gateway-work-order-1",
    key: `${taskId}|${portionIds.join("+")}`,
    book: "NEH",
    teamId: taskId,
    resource: "tpl",
    portionIds,
    itemIds: [],
  });
  return {
    id: n,
    number: n,
    title,
    state,
    body: `<!-- gateway-work-order ${marker} -->`,
    labels: [{ name: `pm/tarea:${taskId}` }],
    assignee: assignee ? { login: assignee } : null,
    assignees: assignee ? [{ login: assignee }] : [],
  } as unknown as DcsIssue;
}

const tpl11 = issue("tpl", "NEH 1:1–3 · TPL", ["p-1-1"], "ana");
const tpl14 = issue("tpl", "NEH 1:4–5 · TPL", ["p-1-4"], "luis");
const tps11 = issue("tps", "NEH 1:1–3 · TPS", ["p-1-1"], "bea");
const afTpl11 = issue("afinar-tpl", "NEH 1:1–3 · Afinar TPL", ["p-1-1"]);
const afTpl14 = issue("afinar-tpl", "NEH 1:4–5 · Afinar TPL", ["p-1-4"]);
const afTps11 = issue("afinar-tps", "NEH 1:1–3 · Afinar TPS", ["p-1-1"]);
const notas11 = issue("notas-ayuda", "NEH 1:1–3 · Notas", ["p-1-1"], "carla");
const arm11 = issue("armonizar-notas", "NEH 1:1–3 · Armonizar Notas", ["p-1-1"]);
const val1 = issue("validar", "NEH 1 · Validar", ["p-1-1", "p-1-4"]);
const all = [tpl11, tpl14, tps11, afTpl11, afTpl14, afTps11, notas11, arm11, val1];

test("Afinación del TPL espera solo a su propio TPL, por porción", () => {
  assert.equal(waitBlocks(afTpl11, board, all).length, 1);
  assert.deepEqual(waitBlocks(afTpl11, board, all)[0]!.issues.map((i) => i.number), [tpl11.number]);
  assert.deepEqual(waitBlocks(afTpl14, board, all)[0]!.issues.map((i) => i.number), [tpl14.number]);
});

test("cerrar el TPL habilita la Afinación del TPL sin esperar al TPS", () => {
  const openAfter = all.filter((i) => i.number !== tpl11.number);
  assert.equal(waitBlocks(afTpl11, board, openAfter).length, 0);
  assert.equal(waitBlocks(afTps11, board, openAfter).length, 1, "la del TPS sigue esperando su recurso");
  assert.deepEqual(newlyEnabled(tpl11, board, all).map((i) => i.number), [afTpl11.number]);
});

test("Armonización espera a las Ayudas y a la Afinación de su porción", () => {
  const blocks = waitBlocks(arm11, board, all);
  assert.equal(blocks.length, 2);
  const withoutNotas = all.filter((i) => i.number !== notas11.number);
  assert.equal(waitBlocks(arm11, board, withoutNotas).length, 1, "aún espera la Afinación");
  const bothClosed = withoutNotas.filter((i) => i.number !== afTpl11.number && i.number !== afTps11.number);
  assert.equal(waitBlocks(arm11, board, bothClosed).length, 0);
});

test("el alcance capítulo: Validación espera a toda la Armonización del capítulo", () => {
  const arm14 = issue("armonizar-notas", "NEH 1:4–5 · Armonizar Notas", ["p-1-4"]);
  const open = [...all, arm14];
  assert.equal(waitBlocks(val1, board, open).length, 1);
  assert.equal(waitBlocks(val1, board, open)[0]!.issues.length, 2);
  const one = open.filter((i) => i.number !== arm11.number);
  assert.equal(waitBlocks(val1, board, one).length, 1, "queda una porción del capítulo sin armonizar");
  const none = one.filter((i) => i.number !== arm14.number);
  assert.equal(waitBlocks(val1, board, none).length, 0);
});

test("otro capítulo no bloquea", () => {
  const arm2 = issue("armonizar-notas", "NEH 2:1–3 · Armonizar Notas", ["p-2-1"]);
  assert.equal(waitBlocks(val1, board, [val1, arm2]).length, 0);
});

test("una subtarea cerrada no bloquea", () => {
  const closed = issue("tpl", "NEH 1:1–3 · TPL", ["p-1-1"], "ana", "closed");
  assert.equal(waitBlocks(afTpl11, board, [afTpl11, closed]).length, 0);
});

test("alcance «todo» espera a cualquier subtarea abierta de la tarea", () => {
  const b = { ...board, teams: [...board.teams.filter((t) => t.id !== "afinar-tpl"), task("afinar-tpl", "Afinar TPL", "p2", [{ taskId: "tpl", scope: "all" }])] };
  assert.equal(waitBlocks(afTpl11, b, [afTpl11, tpl14]).length, 1);
});

test("la razón se lee en español y nombra a quien tiene el trabajo", () => {
  assert.equal(waitReason(waitBlocks(afTpl11, board, all), board), "Espera a «Traducir TPL» de @ana");
  assert.equal(waitReason(waitBlocks(arm11, board, all), board), "Espera a «Notas (Ayudas)» de @carla y 1 más");
  assert.equal(waitReason([], board), "");
});

test("normalizar descarta reglas malas y duplicadas", () => {
  assert.equal(normalizeWaitRules(undefined), undefined);
  assert.deepEqual(
    normalizeWaitRules([
      { taskId: "a", scope: "chapter" },
      { taskId: "a", scope: "chapter" },
      { taskId: "a", phaseId: "p", scope: "all" },
      { scope: "all" },
      { phaseId: "p1" },
      "x",
    ]),
    [
      { taskId: "a", scope: "chapter" },
      { phaseId: "p1", scope: "portion" },
    ],
  );
});

test("podar quita esperas a tareas o fases que ya no existen", () => {
  const t = task("x", "X", "p1", [
    { taskId: "tpl", scope: "portion" },
    { taskId: "borrada", scope: "portion" },
    { phaseId: "p9", scope: "all" },
    { taskId: "x", scope: "all" },
  ]);
  assert.deepEqual(pruneWaitRules(t, board), [{ taskId: "tpl", scope: "portion" }]);
});

test("no permite esperas en círculo", () => {
  assert.equal(waitWouldLoop(board, "tpl", { taskId: "afinar-tpl", scope: "portion" }), true, "TPL esperaría a algo que espera al TPL");
  assert.equal(waitWouldLoop(board, "tpl", { phaseId: "p4", scope: "all" }), true, "por fase también");
  assert.equal(waitWouldLoop(board, "validar", { taskId: "tpl", scope: "all" }), false);
  assert.equal(waitWouldLoop(board, "tps", { taskId: "tps", scope: "all" }), true, "esperarse a sí misma");
});

test("las esperas se guardan en el plan y sobreviven a una plantilla", () => {
  const fullBoard = {
    schema: "gateway-assignments-1",
    projectId: "NEH",
    book: "NEH",
    lang: "es-419",
    people: [],
    phases: board.phases,
    teams: board.teams,
  } as unknown as AssignmentsDoc;
  const template = boardToWorkflowTemplate(fullBoard, { name: "FCR" });
  const reread = normalizeWorkflowTemplate(JSON.parse(JSON.stringify(template)))!;
  assert.deepEqual(reread.tasks.find((t) => t.id === "validar")!.waitsFor, [{ phaseId: "p3", scope: "chapter" }]);
  const applied = applyWorkflowToBoard(fullBoard, reread);
  assert.deepEqual(applied.teams.find((t) => t.id === "afinar-tpl")!.waitsFor, [{ taskId: "tpl", scope: "portion" }]);
  const reloaded = normalizeTeams(JSON.parse(JSON.stringify(applied.teams)), []);
  assert.deepEqual(reloaded.find((t) => t.id === "armonizar-notas")!.waitsFor, board.teams.find((t) => t.id === "armonizar-notas")!.waitsFor);
});

test("una espera parcial deja empezar cuando llega el primer pasaje, y varias cuentan juntas", () => {
  const order = (number: number, taskId: string, portionIds: string[]): DcsIssue =>
    ({ number, state: "open", title: `TIT 1:1–3 · ${taskId}`, body: encodeWorkOrderMarker({ key: `k${number}`, book: "TIT", teamId: taskId, resource: "tpl", portionIds, itemIds: [] } as never), labels: [{ name: `pm/tarea:${taskId}` }, { name: "pm/cap:1" }] }) as unknown as DcsIssue;
  const board = {
    teams: [task("tpl", "Traducir TPL", "p1"), task("tps", "Traducir TPS", "p1"), task("grupal", "Revisión grupal", "p1", [{ taskId: "tpl", scope: "chapter", partial: true }, { taskId: "tps", scope: "chapter", partial: true }])],
  } as unknown as AssignmentsDoc;
  const reading = order(9, "grupal", ["a", "b"]);
  const all = [reading, order(1, "tpl", ["a"]), order(2, "tpl", ["b"]), order(3, "tps", ["a"]), order(4, "tps", ["b"])];
  assert.equal(issueTaskIdOf(reading), "grupal");
  assert.equal(waitBlocks(reading, board, all).length, 2, "nada entregado: espera");
  assert.equal(waitBlocks(reading, board, all.filter((i) => i.number !== 2)).length, 0, "un pasaje del TPL entregado basta, aunque el TPS no tenga ninguno");
  assert.deepEqual(normalizeWaitRules([{ taskId: "tpl", scope: "chapter", partial: true }]), [{ taskId: "tpl", scope: "chapter", partial: true }]);
});

test("un capítulo a la vez: lo de Afinación del capítulo 2 espera a que se cierre todo lo de Afinación del capítulo 1, del TPL y del TPS", () => {
  const before = { phaseId: "p2", scope: "before" as const };
  const tuning: Pick<AssignmentsDoc, "teams" | "phases"> = {
    phases: board.phases,
    teams: [task("afinar-tpl", "Afinar TPL", "p2", [before]), task("afinar-tps", "Afinar TPS", "p2", [before]), task("notas-ayuda", "Notas (Ayudas)", "p1")],
  };
  const tpl1 = issue("afinar-tpl", "NEH 1:1–3 · Afinar TPL", ["p-1-1"]);
  const tps1 = issue("afinar-tps", "NEH 1:1–3 · Afinar TPS", ["p-1-1"]);
  const tpl2 = issue("afinar-tpl", "NEH 2:1–4 · Afinar TPL", ["p-2-1"]);
  const tps3 = issue("afinar-tps", "NEH 3:1–2 · Afinar TPS", ["p-3-1"]);
  const notes1 = issue("notas-ayuda", "NEH 1:1–3 · Notas", ["p-1-1"]);
  const open = [tpl1, tps1, tpl2, tps3, notes1];
  // Chapter 1 holds nothing of its own: TPL and TPS of the same chapter go side by side.
  assert.equal(waitBlocks(tpl1, tuning, open).length, 0);
  assert.equal(waitBlocks(tps1, tuning, open).length, 0);
  assert.deepEqual(waitBlocks(tpl2, tuning, open)[0]!.issues.map((i) => i.number), [tpl1.number, tps1.number], "ni el TPL ni el TPS del capítulo 1, no lo de otras fases");
  assert.equal(waitReason(waitBlocks(tps3, tuning, open), tuning), "Espera al capítulo 1 de «Afinación»");
  // With chapter 1 closed, chapter 2 is free, and chapter 3 waits for it.
  const after = [tpl2, tps3, notes1];
  assert.equal(waitBlocks(tpl2, tuning, after).length, 0);
  assert.equal(waitReason(waitBlocks(tps3, tuning, after), tuning), "Espera al capítulo 2 de «Afinación»");
  // A phase waiting for its own earlier chapters is no loop.
  assert.equal(waitWouldLoop(tuning, "afinar-tpl", before), false);
  assert.deepEqual(normalizeWaitRules([before]), [before]);
});

test("lo de un capítulo anterior que ya está lleno, o que todavía espera, no frena al siguiente: nadie queda sin trabajo (Abel, 17 de octubre)", () => {
  const self = { taskId: "tpl", scope: "before" as const };
  const pool = { id: "acuerdo", name: "Acuerdo", claimMode: "pool" as const, closing: "consensus" as const, minAssignees: 2, maxAssignees: 3 };
  const chapters: Pick<AssignmentsDoc, "teams" | "phases"> = {
    phases: board.phases,
    teams: [
      task("tpl", "Traducir TPL", "p1", [self]),
      task("notas-ayuda", "Notas (Ayudas)", "p1", [{ taskId: "notas-ayuda", scope: "before" }]),
      { ...task("armonizar", "Armonizar", "p3", [{ phaseId: "p3", scope: "before" }]), steps: [pool] },
      task("palabras", "Armonizar Palabras", "p3", [{ taskId: "armonizar", scope: "chapter" }, { phaseId: "p3", scope: "before" }]),
    ],
  };
  // One person per passage (Traducir TPL): the free passage of chapter 1 holds chapter 2; once taken, it does not.
  const free1 = issue("tpl", "NEH 1:1–3 · TPL", ["p-1-1"]);
  const taken1 = issue("tpl", "NEH 1:1–3 · TPL", ["p-1-1"], "ana");
  const tpl2 = issue("tpl", "NEH 2:1–3 · TPL", ["p-2-1"]);
  assert.equal(waitBlocks(tpl2, chapters, [free1, tpl2]).length, 1, "un pasaje del capítulo 1 sin nadie frena el capítulo 2");
  assert.equal(waitReason(waitBlocks(tpl2, chapters, [free1, tpl2]), chapters), "Espera al capítulo 1 de «Traducir TPL»");
  assert.equal(waitBlocks(tpl2, chapters, [taken1, tpl2]).length, 0, "tomado el último pasaje libre del 1, quien está libre sigue con el 2");
  // Each task goes by its own chapters: the helps of chapter 1 do not hold the TPL of chapter 2 (another team).
  assert.equal(waitBlocks(tpl2, chapters, [issue("notas-ayuda", "NEH 1:1–3 · Notas", ["p-1-1"]), tpl2]).length, 0);
  // A step for several people: it holds while it has a place free.
  const seats = (n: number) => {
    let progress = emptyTaskProgress();
    for (const who of ["ana", "bea", "carla"].slice(0, n)) progress = claimStep(progress, pool, who);
    const made = issue("armonizar", "NEH 1:1–22 · Armonizar", ["p-1-1"]);
    return { ...made, body: upsertTaskProgressInBody(made.body, progress) } as DcsIssue;
  };
  const arm2 = issue("armonizar", "NEH 2:1–23 · Armonizar", ["p-2-1"]);
  assert.equal(waitBlocks(arm2, chapters, [seats(2), arm2]).length, 1, "con un lugar libre en el capítulo 1, el 2 espera");
  assert.equal(waitBlocks(arm2, chapters, [seats(3), arm2]).length, 0, "con todos sus lugares ocupados, el 2 se abre");
  // What of chapter 1 is itself waiting can be taken by nobody: it holds nobody back either.
  const words1 = issue("palabras", "NEH 1:1–22 · Palabras", ["p-1-1"]);
  const words2 = issue("palabras", "NEH 2:1–23 · Palabras", ["p-2-1"]);
  assert.equal(waitBlocks(words1, chapters, [seats(3), words1, arm2, words2]).length, 1, "las palabras del 1 esperan a su armonización");
  assert.equal(waitBlocks(arm2, chapters, [seats(3), words1, arm2, words2]).length, 0, "y por eso no frenan la armonización del 2");
  // A task may wait for its own earlier chapters: the rule is kept, and it is no loop.
  assert.deepEqual(pruneWaitRules(chapters.teams[0]!, chapters), [self]);
  assert.equal(waitWouldLoop(chapters, "tpl", self), false);
});

test("lo trabajado de un capítulo posterior también espera: primero todo el capítulo 1, para pasarlo entero a Armonización (Abel, 13 de noviembre)", () => {
  // Ezra: the team had 43 of the 57 points of 4:11–13 when «Palabras clave TPS» of chapter 1 still had a place free.
  const before = { phaseId: "p2", scope: "before" as const };
  const pool = { id: "revisar", name: "Revisar", claimMode: "pool" as const, minAssignees: 2, maxAssignees: 6 };
  const tuning: Pick<AssignmentsDoc, "teams" | "phases"> = {
    phases: board.phases,
    teams: [{ ...task("palabras-tps", "Palabras clave TPS", "p2", [before]), steps: [pool] }, { ...task("desafios-tps", "Frases con nota TPS", "p2", [before]), steps: [pool] }],
  };
  const worked = (made: DcsIssue, people: string[], done: number) => {
    let progress = emptyTaskProgress();
    for (const who of people) progress = claimStep(progress, pool, who);
    progress = withStepWork(progress, "revisar", { done, total: 57 });
    return { ...made, body: upsertTaskProgressInBody(made.body, progress) } as DcsIssue;
  };
  const words1 = worked(issue("palabras-tps", "EZR 1:1–11 · TPS", ["EZR-01-01"]), ["Keneramk", "miguelcordero", "AnerG"], 3);
  const notes4 = worked(issue("desafios-tps", "EZR 4:1–24 · TPS", ["EZR-04-01"]), ["miguelcordero", "AnerG", "Keneramk"], 43);
  assert.equal(waitReason(waitBlocks(notes4, tuning, [words1, notes4]), tuning), "Espera al capítulo 1 de «Afinación»");
  assert.equal(waitBlocks(words1, tuning, [words1, notes4]).length, 0, "el capítulo 1 es lo que toca");
});

test("volver a revisar un versículo corregido no frena a nadie: ni lo que sigue en su capítulo ni el capítulo siguiente (Esdras 1:7, 3 de diciembre)", () => {
  // A decision accepted a change to EZR 1:7 and the app asked «Frases con nota TPS» to look at 1:7 again. Chapter 1's
  // key terms waited on that one verse and could not be handed in, so its alignment did not open; and, with places
  // free, it held chapter 2 too. The whole team had nothing to do.
  const before = { phaseId: "p2", scope: "before" as const };
  const pool = { id: "revisar", name: "Revisar", claimMode: "pool" as const, minAssignees: 2, maxAssignees: 6 };
  const redoRow = { id: "x-1", taskId: "desafios-tps", title: "Revisar de nuevo 1:7: se corrigió el texto", portionId: "EZR-01-04", ref: "1:7", redoOf: 2771 };
  const tuning = {
    phases: board.phases,
    settings: { extraWork: [redoRow] },
    teams: [
      { ...task("palabras-tps", "Palabras clave TPS", "p2", [{ taskId: "desafios-tps", scope: "chapter" }, before]), steps: [pool] },
      { ...task("desafios-tps", "Frases con nota TPS", "p2", [before]), steps: [pool] },
      { ...task("alinear-tps", "Alinear TPS", "p2", [{ taskId: "palabras-tps", scope: "chapter" }, before]), steps: [pool] },
    ],
  } as unknown as Pick<AssignmentsDoc, "teams" | "phases" | "settings">;
  const seated = (made: DcsIssue, people: string[]) => {
    let progress = emptyTaskProgress();
    for (const who of people) progress = claimStep(progress, pool, who);
    return { ...made, body: upsertTaskProgressInBody(made.body, progress) } as DcsIssue;
  };
  const extra = (made: DcsIssue, itemId: string) => ({ ...made, body: made.body.replace('"itemIds":[]', `"itemIds":["${itemId}"]`) }) as DcsIssue;
  const redo = seated(extra(issue("desafios-tps", "EZR 1:7 · Revisar de nuevo 1:7: se corrigió el texto", ["EZR-01-04"]), "extra:x-1"), ["miguelcordero", "AnerG", "abelper8"]);
  const words1 = seated(issue("palabras-tps", "EZR 1:1–11 · TPS", ["EZR-01-01"]), ["abelper8", "Keneramk", "abelperez", "miguelcordero", "AnerG", "bismarck"]);
  const words2 = issue("palabras-tps", "EZR 2:1–70 · TPS", ["EZR-02-01"]);
  const align1 = issue("alinear-tps", "EZR 1:1–11 · TPS", ["EZR-01-01"]);
  const open = [redo, words1, words2, align1];
  assert.equal(waitBlocks(words1, tuning, open).length, 0, "las palabras del capítulo 1 no esperan a la revisión de 1:7: se pueden entregar");
  assert.equal(waitReason(waitBlocks(align1, tuning, open), tuning), "Espera a «Palabras clave TPS»", "la alineación del 1 espera solo a sus palabras");
  assert.equal(waitBlocks(align1, tuning, [redo, words2, align1]).length, 0, "entregadas las palabras del 1, su alineación se abre");
  assert.equal(waitBlocks(words2, tuning, open).length, 0, "las palabras del capítulo 2 se abren");
  assert.equal(waitBlocks(redo, tuning, open).length, 0, "y la revisión de 1:7 sigue disponible");
  // Any other open subtarea of chapter 1 with a place free still holds chapter 2, as before.
  const notes1 = seated(issue("desafios-tps", "EZR 1:1–11 · TPS", ["EZR-01-01"]), ["ana", "bea"]);
  assert.equal(waitBlocks(words2, tuning, [notes1, words2]).length, 1, "una subtarea común del capítulo 1 con lugar libre sigue frenando");
});

test("lo que valida o publica un capítulo sí espera a que se revise de nuevo lo corregido: nada corregido se publica sin revisar (Abel, 3 de diciembre)", () => {
  const pool = { id: "revisar", name: "Revisar", claimMode: "pool" as const, minAssignees: 2, maxAssignees: 6 };
  const redoRow = { id: "x-1", taskId: "desafios-tps", title: "Revisar de nuevo 1:7: se corrigió el texto", portionId: "EZR-01-04", ref: "1:7", redoOf: 2771 };
  const flow = {
    phases: board.phases,
    settings: { extraWork: [redoRow] },
    teams: [
      { ...task("desafios-tps", "Frases con nota TPS", "p2"), steps: [pool] },
      task("armonizar", "Armonizar Notas", "p3", [{ phaseId: "p2", scope: "chapter" }]),
      { ...task("validar", "Validar", "p4", [{ phaseId: "p3", scope: "chapter" }]), waitsForRedos: true },
      { ...task("publicar", "Publicar", "p4", [{ taskId: "validar", scope: "chapter" }]), waitsForRedos: true },
    ],
  } as unknown as Pick<AssignmentsDoc, "teams" | "phases" | "settings">;
  let progress = emptyTaskProgress();
  for (const who of ["miguelcordero", "AnerG", "abelper8"]) progress = claimStep(progress, pool, who);
  const made = issue("desafios-tps", "EZR 1:7 · Revisar de nuevo 1:7: se corrigió el texto", ["EZR-01-04"], "AnerG");
  const redo = { ...made, body: upsertTaskProgressInBody(made.body.replace('"itemIds":[]', '"itemIds":["extra:x-1"]'), progress) } as DcsIssue;
  const arm1 = issue("armonizar", "EZR 1:1–11 · Armonizar", ["EZR-01-01"]);
  const val1 = issue("validar", "EZR 1 · Validar", ["EZR-01-01"]);
  const pub1 = issue("publicar", "EZR 1 · Publicar", ["EZR-01-01"]);
  const val2 = issue("validar", "EZR 2 · Validar", ["EZR-02-01"]);
  assert.equal(waitBlocks(arm1, flow, [redo, arm1]).length, 0, "la armonización del capítulo no espera a la revisión de 1:7");
  assert.equal(waitReason(waitBlocks(val1, flow, [redo, val1]), flow), "Espera a que se revise de nuevo lo corregido de @miguelcordero, @AnerG y @abelper8", "validar sí espera, y dice a quiénes");
  assert.equal(waitBlocks(pub1, flow, [redo, pub1]).length, 1, "publicar también, aunque la validación ya se cerró");
  assert.equal(waitBlocks(val2, flow, [redo, val2]).length, 0, "lo corregido en el capítulo 1 no frena la validación del 2");
  assert.equal(waitBlocks(val1, flow, [val1]).length, 0, "cerrada la revisión de 1:7, se valida");
});

test("las revisiones de lo corregido de validar y de publicar no se esperan la una a la otra: van en el orden del plan", () => {
  const rows = [
    { id: "v-1", taskId: "validar", title: "Revisar de nuevo 1:7: se corrigió el texto", portionId: "EZR-01-01", ref: "1:7", redoOf: 2780 },
    { id: "p-1", taskId: "publicar", title: "Revisar de nuevo 1:7: se corrigió el texto", portionId: "EZR-01-01", ref: "1:7", redoOf: 2781 },
  ];
  const flow = {
    phases: board.phases,
    settings: { extraWork: rows },
    teams: [
      { ...task("validar", "Validar", "p4", [{ phaseId: "p4", scope: "before" }]), waitsForRedos: true },
      { ...task("publicar", "Publicar", "p5", [{ taskId: "validar", scope: "chapter" }]), waitsForRedos: true },
    ],
  } as unknown as Pick<AssignmentsDoc, "teams" | "phases" | "settings">;
  const redoOf = (taskId: string, title: string, row: string) => {
    const made = issue(taskId, title, ["EZR-01-01"]);
    return { ...made, body: made.body.replace('"itemIds":[]', `"itemIds":["extra:${row}"]`) } as DcsIssue;
  };
  const redoVal = redoOf("validar", "EZR 1:7 · Validar de nuevo", "v-1");
  const redoPub = redoOf("publicar", "EZR 1:7 · Publicar de nuevo", "p-1");
  const pub1 = issue("publicar", "EZR 1 · Publicar", ["EZR-01-01"]);
  const open = [redoVal, redoPub, pub1];
  assert.equal(waitBlocks(redoVal, flow, open).length, 0, "la de validar no espera a la de publicar");
  assert.deepEqual(waitBlocks(redoPub, flow, open).flatMap((b) => b.issues.map((i) => i.number)), [redoVal.number], "la de publicar espera a la de validar");
  assert.ok(waitBlocks(pub1, flow, open).some((b) => b.issues.includes(redoVal)), "y publicar el capítulo espera a que se valide de nuevo lo corregido");
  const twoFlow = { ...flow, settings: { extraWork: [...rows, { ...rows[0]!, id: "v-2", ref: "1:9", redoOf: 2782 }] } } as typeof flow;
  const redoVal2 = redoOf("validar", "EZR 1:9 · Validar de nuevo", "v-2");
  assert.equal(waitBlocks(redoVal, twoFlow, [redoVal, redoVal2]).length, 0, "dos de validar en el mismo capítulo no se esperan entre sí");
  assert.equal(waitBlocks(redoVal2, twoFlow, [redoVal, redoVal2]).length, 0);
});

test("una espera nombra a quienes siguen en el paso que la frena, no solo a quien tiene la subtarea", () => {
  const pool = { id: "revisar", name: "Revisar", claimMode: "pool" as const, minAssignees: 2, maxAssignees: 6 };
  const flow = {
    phases: board.phases,
    teams: [{ ...task("desafios-tps", "Frases con nota TPS", "p2"), steps: [pool] }, task("palabras-tps", "Palabras clave TPS", "p2", [{ taskId: "desafios-tps", scope: "chapter" }])],
  } as unknown as Pick<AssignmentsDoc, "teams" | "phases">;
  let progress = emptyTaskProgress();
  for (const who of ["miguelcordero", "AnerG"]) progress = claimStep(progress, pool, who);
  const made = issue("desafios-tps", "EZR 1:1–11 · TPS", ["EZR-01-01"], "AnerG");
  const notes = { ...made, body: upsertTaskProgressInBody(made.body, progress) } as DcsIssue;
  const words = issue("palabras-tps", "EZR 1:1–11 · TPS", ["EZR-01-01"]);
  assert.equal(waitReason(waitBlocks(words, flow, [notes, words]), flow), "Espera a «Frases con nota TPS» de @miguelcordero y @AnerG");
  assert.deepEqual(whoHolds(made, flow), ["AnerG"], "sin nadie en el paso, quien tiene la subtarea");
});

console.log(`\nverify-waits: ${passed} checks passed.`);
