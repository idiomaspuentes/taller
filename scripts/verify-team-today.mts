/** «Equipo hoy»: which subtareas are stuck, running, free, waiting or done. */
import assert from "node:assert/strict";
import type { DcsIssue } from "@ip-lms/dcs-client";
import type { AssignmentsDoc, ProjectTask } from "../src/domain/types";
import { assignCandidates, classifyToday, daysText, HAND_GROUPS, handRows, REST_GROUPS } from "../src/domain/teamToday";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const now = new Date("2026-10-01T12:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
const rule = { resource: "tpl" as const, articleFilter: "pending" as const };
const task = (id: string, name: string, extra: Partial<ProjectTask> = {}): ProjectTask => ({
  id, name, description: "", phaseId: "p1", memberIds: [], scope: ["tpl"], rules: [rule], ...extra,
});
const board: Pick<AssignmentsDoc, "teams" | "phases"> = {
  phases: [{ id: "p1", name: "Traducción", slug: "t", order: 0 }],
  teams: [task("tpl", "Traducir TPL"), task("afinar", "Afinar TPL", { waitsFor: [{ taskId: "tpl", scope: "portion" }] })],
};

let n = 0;
function issue(taskId: string, o: { assignee?: string; created?: number; updated?: number; closed?: number; portion?: string } = {}): DcsIssue {
  n++;
  const marker = JSON.stringify({ schema: "gateway-work-order-1", key: `${taskId}|${o.portion ?? "p1"}`, book: "NEH", teamId: taskId, resource: "tpl", portionIds: [o.portion ?? "p1"], itemIds: [] });
  return {
    id: n, number: n, title: `NEH 1:1–3 · ${taskId}`,
    state: o.closed !== undefined ? "closed" : "open",
    body: `<!-- gateway-work-order ${marker} -->`,
    labels: [{ name: `pm/tarea:${taskId}` }],
    assignee: o.assignee ? { login: o.assignee } : null,
    assignees: o.assignee ? [{ login: o.assignee }] : [],
    created_at: ago(o.created ?? 0),
    updated_at: ago(o.updated ?? o.created ?? 0),
    closed_at: o.closed !== undefined ? ago(o.closed) : undefined,
  } as unknown as DcsIssue;
}

test("libre reciente, libre olvidada, en marcha y quieta", () => {
  const fresh = issue("tpl", { created: 1 });
  const forgotten = issue("tpl", { created: 6, portion: "p2" });
  const running = issue("tpl", { assignee: "ana", created: 9, updated: 1, portion: "p3" });
  const quiet = issue("tpl", { assignee: "luis", created: 9, updated: 8, portion: "p4" });
  const g = classifyToday({ issues: [fresh, forgotten, running, quiet], board, now });
  assert.deepEqual(g.free.map((r) => r.issue.number), [fresh.number]);
  assert.deepEqual(g.stuck.map((r) => r.issue.number), [quiet.number, forgotten.number], "la más antigua primero");
  assert.deepEqual(g.running.map((r) => r.issue.number), [running.number]);
  assert.equal(g.stuck[0]!.reason, "Sin movimiento hace 8 días");
  assert.equal(g.stuck[1]!.reason, "Nadie la ha tomado en 6 días");
});

test("una subtarea que espera va a «esperando» con su motivo, aunque lleve días sin tocarse", () => {
  const blocker = issue("tpl", { assignee: "ana", created: 2, updated: 0 });
  const waiting = issue("afinar", { assignee: "eva", created: 30, updated: 30 });
  const g = classifyToday({ issues: [blocker, waiting], board, now });
  assert.equal(g.waiting.length, 1);
  assert.equal(g.waiting[0]!.reason, "Espera a «Traducir TPL» de @ana");
  assert.equal(g.stuck.length, 0, "no está atascada: le toca esperar");
  assert.equal(g.running.length, 1);
});

test("una subtarea del equipo con gente en su paso está tomada: se mueve o está quieta, y dice quiénes están (Esdras, 12 de noviembre)", () => {
  const blocker = issue("tpl", { created: 30, updated: 30 });
  const seat = (made: DcsIssue, people: string[], done = 0) => {
    const work = done ? { work: { done, total: 57 } } : {};
    (made as { body: string }).body += `\n<!-- gateway-task-progress ${JSON.stringify({ schema: "gateway-task-progress-2", doneStepIds: [], steps: { revisar: { assignees: people, approvals: [], ...work } } })} -->`;
    return made;
  };
  const moving = seat(issue("afinar", { created: 30, updated: 2, portion: "p2" }), ["miguelcordero", "AnerG", "Keneramk"], 51);
  const quiet = seat(issue("afinar", { created: 30, updated: 20, portion: "p3" }), ["miguelcordero"], 3);
  const held = seat(issue("afinar", { created: 30, updated: 2 }), ["AnerG"], 10);
  const g = classifyToday({ issues: [blocker, moving, quiet, held], board, now });
  assert.deepEqual(g.running.map((r) => r.issue.number), [moving.number]);
  assert.deepEqual(g.running[0]!.seated, ["miguelcordero", "AnerG", "Keneramk"]);
  assert.equal(g.stuck.find((r) => r.issue.number === quiet.number)?.reason, "Sin movimiento hace 20 días", "no «Nadie la ha tomado»");
  // What it waits for comes first, worked on or not: the order of the chapters is kept (Abel, 13 November).
  assert.deepEqual(g.waiting.map((r) => r.issue.number), [held.number]);
});

test("una subtarea que el plan retiró no cuenta como terminada", () => {
  const stepped: Pick<AssignmentsDoc, "teams" | "phases"> = { ...board, teams: [task("tpl", "Traducir TPL", { steps: [{ id: "borrador", name: "Borrador" }, { id: "pares", name: "Revisión en pares" }] as ProjectTask["steps"] })] };
  const delivered = issue("tpl", { assignee: "ana", created: 9, closed: 1 });
  (delivered as { body: string }).body += '\n<!-- gateway-task-progress {"doneStepIds":["borrador","pares"]} -->';
  const withdrawn = issue("tpl", { assignee: "ana", created: 9, closed: 1, portion: "p2" });
  (withdrawn as { body: string }).body += '\n<!-- gateway-task-progress {"doneStepIds":["borrador"]} -->';
  const untouched = issue("tpl", { created: 9, closed: 1, portion: "p3" });
  const g = classifyToday({ issues: [delivered, withdrawn, untouched], board: stepped, now });
  assert.deepEqual(g.done.map((r) => r.issue.number), [delivered.number], "ni la que quedó a medias ni la que nadie tocó");
});

test("lo traído de otro lado por una migración no cuenta como terminado esta semana", () => {
  const stepped: Pick<AssignmentsDoc, "teams" | "phases"> = { ...board, teams: [task("tpl", "Traducir TPL", { steps: [{ id: "borrador", name: "Borrador" }] as ProjectTask["steps"] })] };
  const here = issue("tpl", { assignee: "ana", created: 9, closed: 1 });
  (here as { body: string }).body += '\n<!-- gateway-task-progress {"doneStepIds":["borrador"]} -->';
  const brought = issue("tpl", { created: 2, closed: 2, portion: "p2" });
  (brought as { body: string }).body += '\n<!-- gateway-task-progress {"doneStepIds":["borrador"],"brought":{"from":"translationCore","at":"2026-10-15T23:35:00Z"}} -->';
  const g = classifyToday({ issues: [here, brought], board: stepped, now });
  assert.deepEqual(g.done.map((r) => r.issue.number), [here.number], "solo la entregada aquí");
});

test("terminadas: solo las cerradas dentro de la última semana", () => {
  const recent = issue("tpl", { assignee: "ana", created: 20, closed: 2 });
  const old = issue("tpl", { assignee: "ana", created: 30, closed: 20, portion: "p2" });
  const g = classifyToday({ issues: [recent, old], board, now });
  assert.deepEqual(g.done.map((r) => r.issue.number), [recent.number]);
  assert.equal(g.done[0]!.reason, "Cerrada hace 2 días");
});

test("cerrar la tarea de la que otra esperaba la deja libre o en marcha, no esperando", () => {
  const closed = issue("tpl", { assignee: "ana", created: 5, closed: 0 });
  const next = issue("afinar", { created: 1 });
  const g = classifyToday({ issues: [closed, next], board, now });
  assert.equal(g.waiting.length, 0);
  assert.equal(g.free.length, 1);
  assert.equal(g.done.length, 1);
});

test("los umbrales se pueden cambiar y el texto de días es claro", () => {
  const forgotten = issue("tpl", { created: 2 });
  assert.equal(classifyToday({ issues: [forgotten], board, now }).stuck.length, 0);
  assert.equal(classifyToday({ issues: [forgotten], board, now, thresholds: { freeDays: 2 } }).stuck.length, 1);
  assert.equal(daysText(0), "hoy");
  assert.equal(daysText(1), "hace 1 día");
  assert.equal(daysText(4), "hace 4 días");
});

test("a quién se le puede pasar: el equipo de la tarea, con el nivel pedido y sin quien ya la tiene", () => {
  const t = task("x", "X", { memberIds: ["luis", "Ana", "bea", "caro"], minLevel: "practicante" });
  const levels = { ana: "habilitada", bea: "aprendiz", luis: "practicante", caro: "oyente" } as const;
  assert.deepEqual(assignCandidates(t, levels, "luis"), ["Ana"], "bea no llega al nivel y caro solo escucha");
  assert.deepEqual(assignCandidates(t, undefined, "ana"), ["bea", "caro", "luis"], "sin niveles registrados no se filtra");
  assert.deepEqual(assignCandidates(undefined, levels), []);
});

test("cada fila trae sus candidatos", () => {
  const boardWithTeam: Pick<AssignmentsDoc, "teams" | "phases"> = { ...board, teams: [task("tpl", "Traducir TPL", { memberIds: ["ana", "luis"] }), ...board.teams.slice(1)] };
  const g = classifyToday({ issues: [issue("tpl", { assignee: "ana", created: 9, updated: 8 })], board: boardWithTeam, now });
  assert.deepEqual(g.stuck[0]!.candidates, ["luis"]);
});

test("una decisión del equipo no es trabajo por tomar: va a su grupo, con su plazo, y no cuenta como libre ni atascada", () => {
  const fresh = issue("tpl", { created: 1, portion: "decision:ana-1" });
  const late = issue("tpl", { created: 5, portion: "decision:bea-2" });
  const today = issue("tpl", { created: 3, portion: "decision:eva-3" });
  const g = classifyToday({ issues: [fresh, late, today], board, now });
  assert.deepEqual(g.decisions.map((r) => r.issue.number), [late.number, today.number, fresh.number], "la más antigua primero");
  assert.equal(g.free.length + g.stuck.length, 0, "no se cuentan como libres ni atascadas");
  assert.match(g.decisions.find((r) => r.issue.number === fresh.number)!.reason, /antes de 2 días/);
  assert.match(g.decisions.find((r) => r.issue.number === today.number)!.reason, /vence hoy/);
  assert.match(g.decisions.find((r) => r.issue.number === late.number)!.reason, /venció hace 2 días: bastan dos aprobaciones/);
});

test("lo que necesita su mano: primero las decisiones, luego lo detenido, y nada más", () => {
  const decision = issue("tpl", { created: 2, portion: "decision:ana-9" });
  const forgotten = issue("tpl", { created: 6, portion: "q2" });
  const quiet = issue("tpl", { assignee: "luis", created: 9, updated: 8, portion: "q3" });
  const running = issue("tpl", { assignee: "ana", created: 9, updated: 1, portion: "q4" });
  const fresh = issue("tpl", { created: 0, portion: "q5" });
  const done = issue("tpl", { assignee: "ana", created: 9, closed: 1, portion: "q6" });
  const g = classifyToday({ issues: [decision, forgotten, quiet, running, fresh, done], board, now });
  assert.deepEqual(handRows(g).map((r) => r.issue.number), [decision.number, quiet.number, forgotten.number]);
});

test("con varios libros, lo detenido de todos se ordena junto: lo más quieto primero", () => {
  const a = classifyToday({ issues: [issue("tpl", { assignee: "ana", created: 9, updated: 6, portion: "r1" })], board, now });
  const b = classifyToday({ issues: [issue("tpl", { assignee: "bea", created: 20, updated: 15, portion: "r2" })], board, now });
  const merged = { ...a, stuck: [...a.stuck, ...b.stuck] };
  assert.deepEqual(handRows(merged).map((r) => r.days), [15, 6]);
});

test("lo libre de hoy no necesita su mano: el equipo aún puede tomarlo", () => {
  const g = classifyToday({ issues: [issue("tpl", { created: 0 })], board, now });
  assert.equal(handRows(g).length, 0);
  assert.equal(g.free.length, 1);
});

test("cada grupo está en «necesita su mano» o en «todo lo demás», una sola vez", () => {
  assert.deepEqual([...HAND_GROUPS, ...REST_GROUPS].sort(), ["decisions", "done", "free", "running", "stuck", "waiting"]);
});

console.log(`\nverify-team-today: ${passed} checks passed.`);
