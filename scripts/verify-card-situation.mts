/**
 * What each card of «Mis tareas» is about and whose move it is: one test per row of the table in
 * docs/superpowers/specs/2026-11-24-tarjetas-claras-design.md («La línea y el botón de cada estado»).
 */
import assert from "node:assert/strict";
import type { DcsIssue } from "@ip-lms/dcs-client";
import { statusInDetails } from "../src/components/cardStatusInDetails";
import { cardWords, redoCardWords } from "../src/components/cardWords";
import { boardSections, buildBoard, nextCard, taskGroupOf, taskGroups, type Board, type BoardCard } from "../src/domain/myTasksBoard";
import { withIssuesRead, type MyTasksProjectBucket } from "../src/domain/myTasks";
import { emptyCursor } from "../src/domain/readCursor";
import { normalizeExtraWork } from "../src/domain/extraWork";
import { encodeTaskProgressMarker } from "../src/domain/taskProgress";
import type { AssignmentsDoc } from "../src/domain/types";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

const PM = "es-419_gl";
const members = ["carla", "bea", "ana"];
const pairSteps = (withTool = true) => [
  { id: "familiarizar", name: "Estudio", actionLabel: "Estudiar", closing: "automatic", solverAppId: "study" },
  { id: "borrador", name: "Borrador", actionLabel: "Traducir", closing: "self", solverAppId: "editor" },
  {
    id: "pares", name: "Revisión en pares", actionLabel: "Revisar", closing: "approval", claimMode: "exclusive",
    includeAuthorInApproval: true, excludeIssueAssignee: true, excludePriorStepIds: ["borrador"], ...(withTool ? { solverAppId: "pair-review" } : {}),
  },
];
const planOf = (code: string, withTool = true) =>
  ({
    schema: "gateway-assignments-1",
    projectId: code,
    book: code,
    title: code,
    lang: "es-419",
    settings: { allowSelfAssign: true },
    people: [],
    phases: [{ id: "p1", name: "Traducción", order: 0 }, { id: "p2", name: "Afinación", order: 1 }],
    teams: [
      { id: "par", name: "Traducir TPL", phaseId: "p1", memberIds: members, orgTeamName: "Equipo", rules: [], steps: pairSteps(withTool) },
      {
        id: "grupo", name: "Revisión grupal TPL", phaseId: "p1", memberIds: members, orgTeamName: "Equipo", rules: [],
        waitsFor: [{ taskId: "par", scope: "chapter", partial: true }],
        steps: [{ id: "lectura", name: "Lectura grupal", actionLabel: "Revisar", closing: "consensus", claimMode: "pool", minAssignees: 2, maxAssignees: 6, solverAppId: "group-reading" }],
      },
      {
        id: "afinar", name: "Frases con nota TPL", phaseId: "p2", memberIds: members, orgTeamName: "Equipo", rules: [],
        waitsFor: [{ taskId: "grupo", scope: "chapter" }],
        steps: [{ id: "revisar", name: "Revisar frases con nota", actionLabel: "Revisar", closing: "consensus", claimMode: "pool", minAssignees: 2, maxAssignees: 6, solverAppId: "tuning" }],
      },
      {
        id: "lista", name: "Armonizar Notas", phaseId: "p2", memberIds: members, orgTeamName: "Equipo", rules: [],
        steps: [{ id: "comprobar", name: "Notas frente a los textos", actionLabel: "Comprobar", closing: "checklist", claimMode: "pool", minAssignees: 2, maxAssignees: 6, solverAppId: "checklist" }],
      },
    ],
  }) as unknown as AssignmentsDoc;

type Progress = {
  done?: string[];
  seats?: Record<string, string[]>;
  answered?: Record<string, string[]>;
  returned?: Record<string, string>;
  /** Who was seated in the step when the draft went back to its author. */
  seatedAtReturn?: Record<string, string[]>;
  work?: Record<string, { done: number; total: number; open?: number; short?: number; coordinationAt?: number[] }>;
};
let n = 0;
function issue(opts: { task: string; title: string; assignee?: string; started?: boolean; progress?: Progress; state?: "open" | "closed"; closedAt?: string }): DcsIssue {
  n++;
  const labels = [{ id: 1, name: `pm/tarea:${opts.task}` }];
  if (opts.started) labels.push({ id: 2, name: "pm/estado:en-curso" });
  const steps: Record<string, object> = {};
  const p = opts.progress;
  const ids = new Set([...Object.keys(p?.seats ?? {}), ...Object.keys(p?.returned ?? {}), ...Object.keys(p?.work ?? {})]);
  for (const id of ids) {
    steps[id] = {
      assignees: p?.seats?.[id] ?? [],
      approvals: p?.answered?.[id] ?? [],
      ...(p?.returned?.[id] ? { returnedBy: p.returned[id] } : {}),
      ...(p?.seatedAtReturn?.[id] ? { returned: { sha: "sha-devuelto", seated: p.seatedAtReturn[id] } } : {}),
      ...(p?.work?.[id] ? { work: p.work[id] } : {}),
    };
  }
  const body = p ? encodeTaskProgressMarker({ schema: "gateway-task-progress-2", doneStepIds: p.done ?? [], steps } as never) : "";
  return {
    // The book is the milestone, as on Door43: a closed subtarea finds its project by it.
    id: n, number: n, title: opts.title, state: opts.state ?? "open", body, labels, milestone: { title: opts.title.split(" ")[0] },
    assignee: opts.assignee ? { login: opts.assignee } : null,
    assignees: opts.assignee ? [{ login: opts.assignee }] : [],
    updated_at: "2026-11-01T10:00:00Z", closed_at: opts.closedAt,
  } as unknown as DcsIssue;
}

const session = (login: string) => ({ username: login, canManage: false, teams: [{ id: 1, name: "Equipo", organization: { name: PM } }] }) as never;
const bucket = (code: string, issues: DcsIssue[], withTool = true): MyTasksProjectBucket => ({
  projectId: code, title: code, browseProject: true, board: planOf(code, withTool), issues, openIssues: issues.filter((i) => i.state !== "closed"),
});
function boardFor(issues: DcsIssue[], opts: { login?: string; closed?: DcsIssue[]; decisions?: DcsIssue[]; projects?: MyTasksProjectBucket[]; paused?: string[]; withTool?: boolean } = {}): Board {
  return buildBoard({
    session: session(opts.login ?? "carla"),
    pmOrg: PM,
    projects: opts.projects ?? [bucket("NEH", issues, opts.withTool)],
    decisionIssues: opts.decisions ?? [],
    closedIssues: opts.closed ?? [],
    cursor: emptyCursor(),
    myLevel: "habilitada",
    ...(opts.paused ? { priority: { projectOrder: [], paused: opts.paused } } : {}),
  });
}
const where = (board: Board, issue: DcsIssue): BoardCard => {
  const found = Object.values(board).flat().find((c) => c.issue.number === issue.number);
  assert.ok(found, `the card of «${issue.title}» is on the board`);
  return found;
};
const is = (card: BoardCard, state: string, section: string, extra: { returned?: boolean; who?: string[]; part?: string } = {}) => {
  assert.equal(card.situation.state, state);
  assert.equal(card.situation.section, section);
  if (extra.returned !== undefined) assert.equal(card.situation.returned, extra.returned, "returned");
  if (extra.who) assert.deepEqual(card.situation.who, extra.who);
  if (extra.part) assert.equal(card.situation.morePart, extra.part);
};

const studied = ["familiarizar"];
const drafted = ["familiarizar", "borrador"];
const all = ["familiarizar", "borrador", "pares"];

await test("1: un pasaje libre de mi equipo es para tomar", () => {
  const free = issue({ task: "par", title: "NEH 2:1–4 · TPL" });
  is(where(boardFor([free]), free), "free", "take");
});

await test("2: lo libre del libro siguiente va a «Más · Del libro siguiente»", () => {
  const first = issue({ task: "par", title: "EZR 1:1–4 · TPL" });
  const second = issue({ task: "par", title: "NEH 1:1–4 · TPL" });
  const ezr = bucket("EZR", [first]);
  ezr.board.workflowAppliedAt = "2026-10-01T00:00:00Z";
  const neh = bucket("NEH", [second]);
  neh.board.workflowAppliedAt = "2026-11-01T00:00:00Z";
  const board = boardFor([], { projects: [ezr, neh] });
  is(where(board, first), "free", "take");
  is(where(board, second), "nextBook", "more", { part: "later" });
});

await test("3: lo que espera a otra tarea va a «Más · Todavía no se pueden empezar»", () => {
  const reading = issue({ task: "grupo", title: "NEH 1 · Revisión grupal TPL" });
  const tuning = issue({ task: "afinar", title: "NEH 1 · Frases con nota" });
  const card = where(boardFor([reading, tuning]), tuning);
  is(card, "held", "more", { part: "held" });
  assert.notEqual(card.waitsFirstPassage, true);
});

await test("4: mi pasaje asignado y sin empezar me toca, para empezar", () => {
  const mine = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla" });
  is(where(boardFor([mine]), mine), "toStart", "mine", { returned: false });
});

await test("5 y 6: mi estudio o mi borrador empezados me tocan, para seguir", () => {
  const study = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true });
  const draft = issue({ task: "par", title: "NEH 2:5–8 · TPL", assignee: "carla", started: true, progress: { done: studied } });
  const board = boardFor([study, draft]);
  is(where(board, study), "ownStep", "mine");
  is(where(board, draft), "ownStep", "mine");
});

await test("7: mi borrador terminado que nadie abrió sigue conmigo, para retomarlo, y no es lo que toca ahora", () => {
  const mine = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: drafted } });
  const board = boardFor([mine]);
  const card = where(board, mine);
  is(card, "unopened", "mine");
  assert.ok(!card.situation.who?.length);
  const words = cardWords(card, { t: (k) => k, language: "es", externalTool: false, now: new Date() });
  assert.equal(words.line, "tc.line.noReviewer");
  assert.equal(words.button, "tc.btn.retake");
  // Offered in case it was finished by mistake: never the filled button.
  assert.equal(nextCard(board), undefined);
});

await test("7, al volver del editor: con solo la subtarea leída otra vez, la tarjeta pasa a «Corregir mi borrador» sin leer toda la lista", () => {
  const before = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: studied } });
  const other = issue({ task: "par", title: "NEH 3:1–4 · TPL", assignee: "carla", started: true, progress: { done: studied } });
  const projects = [bucket("NEH", [before, other])];
  const shown = (p: MyTasksProjectBucket[]) => boardFor([], { projects: p });
  is(where(shown(projects), before), "ownStep", "mine");
  const after = { ...issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: drafted } }), id: before.id, number: before.number } as DcsIssue;
  const read = withIssuesRead(projects, [after]);
  is(where(shown(read), before), "unopened", "mine");
  is(where(shown(read), other), "ownStep", "mine");
  // The list as read is left as it was: only the copy shown changes.
  assert.equal(projects[0]!.issues[0], before);
});

await test("lo que se entregó, leído otra vez, sale de la lista al instante; y su línea va al grupo donde estaba", () => {
  const mine = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: studied } });
  const projects = [bucket("NEH", [mine])];
  const card = where(boardFor([], { projects }), mine);
  assert.equal(taskGroupOf(card), "progress");
  const closed = { ...mine, state: "closed" } as DcsIssue;
  const board = boardFor([], { projects: withIssuesRead(projects, [closed]) });
  assert.ok(!Object.values(taskGroups(board)).flat().some((c) => c.issue.number === mine.number));
  // Something the list did not have is not added: whether it is the person's is for the whole reading.
  const stranger = issue({ task: "par", title: "NEH 9:1–4 · TPL", assignee: "carla", started: true });
  assert.equal(withIssuesRead(projects, [stranger])[0], projects[0]);
});

await test("7b: entregado otra vez tras cambios, sin que quien revisa abriera la versión nueva: sigue conmigo y la nombra", () => {
  const mine = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: drafted, seats: { pares: ["bea"] }, returned: { pares: "bea" } } });
  const card = where(boardFor([mine]), mine);
  is(card, "unopened", "mine", { who: ["bea"] });
  const words = cardWords(card, { t: (k) => k, language: "es", externalTool: false, now: new Date() });
  assert.equal(words.line, "mw.notOpenedYet");
  assert.equal(words.button, "tc.btn.retake");
});

await test("7c: en cuanto quien revisa abre la versión nueva, la tarjeta se va de lo mío", () => {
  const mine = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: drafted, seats: { pares: ["bea"] }, returned: { pares: "bea" } } });
  const body = mine.body!.replace('"returnedBy":"bea"', '"returnedBy":"bea","opened":{"by":"bea","at":"2026-12-04T10:00:00Z"}');
  assert.notEqual(body, mine.body, "the marker was written as the test expects");
  const opened = { ...mine, body } as DcsIssue;
  is(where(boardFor([opened]), opened), "beingReviewed", "waiting", { who: ["bea"] });
});

await test("8: con alguien revisando mi borrador, espero, y la tarjeta dice quién", () => {
  const mine = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: drafted, seats: { pares: ["bea"] } } });
  is(where(boardFor([mine]), mine), "beingReviewed", "waiting", { who: ["bea"] });
});

await test("8 (plan sin herramienta de revisión): la autora tampoco ve «está revisando el borrador de usted misma»", () => {
  const mine = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: drafted, seats: { pares: ["bea"] } } });
  const card = where(boardFor([mine], { withTool: false }), mine);
  assert.equal(card.action.kind, "approveStep");
  is(card, "beingReviewed", "waiting", { who: ["bea"] });
});

await test("9: me pidieron cambios: me toca, y volvió a mí", () => {
  const mine = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: studied, seats: { borrador: ["carla"], pares: ["bea"] }, returned: { pares: "bea" } } });
  is(where(boardFor([mine]), mine), "changesAsked", "mine", { returned: true });
});

await test("10: retomé mi borrador por mi cuenta: me toca, pero nadie me lo devolvió", () => {
  const mine = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: studied, seats: { borrador: ["carla"], pares: ["bea"] }, returned: { pares: "carla" } } });
  is(where(boardFor([mine]), mine), "correcting", "mine", { returned: false });
});

await test("11: quien revisa aprobó y falta mi acuerdo: me toca, y volvió a mí", () => {
  const mine = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: drafted, seats: { pares: ["bea"] }, answered: { pares: ["bea"] } } });
  is(where(boardFor([mine]), mine), "yourAgreement", "mine", { returned: true, who: ["bea"] });
});

await test("12: todo hecho: falta entregar, y volvió a mí", () => {
  const mine = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: all } });
  is(where(boardFor([mine]), mine), "toDeliver", "mine", { returned: true });
});

await test("13: lo entregado va a «Más · Terminadas», y lo retirado del plan se distingue", () => {
  const delivered = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", state: "closed", closedAt: "2026-11-23T10:00:00Z", progress: { done: all } });
  const withdrawn = issue({ task: "par", title: "NEH 2:5–8 · TPL", assignee: "carla", state: "closed", closedAt: "2026-11-23T10:00:00Z", progress: { done: studied } });
  const board = boardFor([], { closed: [delivered, withdrawn] });
  is(where(board, delivered), "done", "more", { part: "done" });
  is(where(board, withdrawn), "withdrawn", "more", { part: "done" });
});

await test("14: el borrador de otra persona que nadie revisa es para tomar, y dice de quién es", () => {
  const theirs = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "bea", started: true, progress: { done: drafted } });
  is(where(boardFor([theirs]), theirs), "reviewOffered", "take", { who: ["bea"] });
});

await test("15: reviso el borrador de otra persona: me toca", () => {
  const theirs = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "bea", started: true, progress: { done: drafted, seats: { pares: ["carla"] } } });
  is(where(boardFor([theirs]), theirs), "reviewing", "mine", { who: ["bea"] });
});

await test("16: pedí cambios: espero a que la autora corrija; y si lo retomó ella, también", () => {
  const asked = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "bea", started: true, progress: { done: studied, seats: { borrador: ["bea"], pares: ["carla"] }, returned: { pares: "carla" } } });
  const own = issue({ task: "par", title: "NEH 2:5–8 · TPL", assignee: "bea", started: true, progress: { done: studied, seats: { borrador: ["bea"], pares: ["carla"] }, returned: { pares: "bea" } } });
  const board = boardFor([asked, own]);
  is(where(board, asked), "askedChanges", "waiting", { who: ["bea"] });
  is(where(board, own), "authorCorrecting", "waiting", { who: ["bea"] });
});

await test("17: la autora ya corrigió: me toca mirarlo otra vez", () => {
  const theirs = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "bea", started: true, progress: { done: drafted, seats: { pares: ["carla"] }, returned: { pares: "carla" } } });
  is(where(boardFor([theirs]), theirs), "correctedLook", "mine", { who: ["bea"] });
  const seen = issue({ task: "par", title: "NEH 2:5–8 · TPL", assignee: "bea", started: true, progress: { done: drafted, seats: { pares: ["carla"] }, returned: { pares: "carla" }, seatedAtReturn: { pares: ["carla"] } } });
  is(where(boardFor([seen]), seen), "correctedLook", "mine", { who: ["bea"] });
});

await test("17b: quien se sienta después de la devolución no lo había visto: para ella es una primera lectura (#68)", () => {
  const theirs = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "ana", started: true, progress: { done: drafted, seats: { pares: ["carla"] }, returned: { pares: "bea" }, seatedAtReturn: { pares: ["bea"] } } });
  is(where(boardFor([theirs]), theirs), "reviewing", "mine", { who: ["ana"] });
});

await test("18: aprobé y falta que la autora lo entregue: espero", () => {
  const theirs = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "bea", started: true, progress: { done: all, seats: { pares: ["carla"] }, answered: { pares: ["carla", "bea"] } } });
  is(where(boardFor([theirs]), theirs), "authorDelivers", "waiting", { who: ["bea"] });
});

await test("19: la lectura de un capítulo sin pasajes todavía va a «Más» y espera el primero", () => {
  const draft = issue({ task: "par", title: "NEH 1:1–4 · TPL", assignee: "ana", started: true });
  const reading = issue({ task: "grupo", title: "NEH 1 · Revisión grupal TPL" });
  const card = where(boardFor([draft, reading]), reading);
  assert.equal(card.waitsFirstPassage, true);
  is(card, "groupNotYet", "more", { part: "held" });
});

await test("20: la lectura de un capítulo que ya puede empezar es para tomar", () => {
  const reading = issue({ task: "grupo", title: "NEH 2 · Revisión grupal TPL" });
  is(where(boardFor([reading]), reading), "groupOffered", "take");
});

await test("21: estoy en la lectura: me toca", () => {
  const reading = issue({ task: "grupo", title: "NEH 2 · Revisión grupal TPL", progress: { seats: { lectura: ["carla", "bea"] }, work: { lectura: { done: 10, total: 90 } } } });
  is(where(boardFor([reading]), reading), "group", "mine");
});

await test("21: la tarjeta de la lectura sabe qué pasajes llegaron", () => {
  // As published: the reading lists the chapter's portions; each draft, its own.
  const order = (teamId: string, portionIds: string[], itemIds: string[]) =>
    `<!-- gateway-work-order ${JSON.stringify({ schema: "gateway-work-order-1", key: `k-${teamId}-${portionIds.join("+")}`, teamId, book: "NEH", resource: "ult", portionIds, itemIds })} -->`;
  const reading = issue({ task: "grupo", title: "NEH 2 · Revisión grupal TPL", progress: { seats: { lectura: ["carla", "bea"] } } });
  reading.body = `${order("grupo", ["NEH-2-1", "NEH-2-5"], ["porcion:NEH 2:1-4", "porcion:NEH 2:5-8"])}\n${reading.body}`;
  const draft = issue({ task: "par", title: "NEH 2:5–8 · TPL", assignee: "ana", started: true });
  draft.body = order("par", ["NEH-2-5"], ["porcion:NEH 2:5-8"]);
  const card = where(boardFor([reading, draft]), reading);
  is(card, "group", "mine");
  assert.deepEqual([card.arrivals?.arrived.length, card.arrivals?.missing[0]?.who], [1, "ana"]);
  const other = where(boardFor([issue({ task: "par", title: "NEH 2:9–12 · TPL", assignee: "carla", started: true })]), { number: n } as DcsIssue);
  assert.equal(other.arrivals, undefined, "solo las tarjetas de un paso de grupo que lee por pasajes");
});

await test("22: ya respondí toda la lectura: espero las respuestas de los demás", () => {
  const reading = issue({ task: "grupo", title: "NEH 2 · Revisión grupal TPL", progress: { seats: { lectura: ["carla", "bea"] }, answered: { lectura: ["carla"] }, work: { lectura: { done: 30, total: 90 } } } });
  is(where(boardFor([reading]), reading), "answered", "waiting");
});

await test("22b: todos respondimos y quedan puntos sin acuerdo: me toca, no espero a nadie (Esdras 1:7)", () => {
  const stuck = issue({ task: "grupo", title: "NEH 2 · Revisión grupal TPL", progress: { seats: { lectura: ["carla", "bea"] }, answered: { lectura: ["carla", "bea"] }, work: { lectura: { done: 6, total: 9 } } } });
  const card = where(boardFor([stuck]), stuck);
  is(card, "noAgreement", "mine", { returned: true });
});

await test("23: la lectura terminó y participé: me toca entregarla", () => {
  const reading = issue({ task: "grupo", title: "NEH 2 · Revisión grupal TPL", progress: { done: ["lectura"], seats: { lectura: ["carla", "bea"] } } });
  is(where(boardFor([reading]), reading), "groupToDeliver", "mine", { returned: true });
});

await test("D: una decisión me toca", () => {
  const conflict = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", state: "closed" });
  is(where(boardFor([], { decisions: [conflict] }), conflict), "decide", "mine");
});

await test("aprobé el borrador y falta el acuerdo de la autora: espero, y no llevo el botón lleno", () => {
  const theirs = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "bea", started: true, progress: { done: drafted, seats: { pares: ["carla"] }, answered: { pares: ["carla"] } } });
  const free = issue({ task: "par", title: "NEH 9:1–4 · TPL" });
  const board = boardFor([theirs, free]);
  is(where(board, theirs), "othersApprove", "waiting", { who: ["bea"] });
  assert.equal(nextCard(board)?.issue.number, free.number);
});

await test("aprobé una revisión de todo el equipo y faltan las demás: espero", () => {
  const validate = {
    ...planOf("NEH"),
    teams: [{ id: "validar", name: "Validar", phaseId: "p2", memberIds: members, orgTeamName: "Equipo", rules: [], steps: [{ id: "revision", name: "Revisión pastoral", closing: "approval", claimMode: "pool", minAssignees: 2, maxAssignees: 4, solverAppId: "pastoral" }] }],
  } as unknown as AssignmentsDoc;
  const round = issue({ task: "validar", title: "NEH 2 · Validar", progress: { seats: { revision: ["carla", "bea"] }, answered: { revision: ["carla"] } } });
  const board = buildBoard({ session: session("carla"), pmOrg: PM, projects: [{ projectId: "NEH", title: "NEH", browseProject: true, board: validate, issues: [round], openIssues: [round] }], decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada" });
  is(where(board, round), "othersApprove", "waiting");
  assert.ok(!where(board, round).situation.who?.length);
});

await test("en una ronda de grupo con todas las respuestas, quien la cierra sigue teniéndola en «Le toca»", () => {
  const reading = issue({ task: "grupo", title: "NEH 2 · Revisión grupal TPL", progress: { seats: { lectura: ["carla", "bea"] }, answered: { lectura: ["carla", "bea"] }, work: { lectura: { done: 90, total: 90 } } } });
  is(where(boardFor([reading]), reading), "group", "mine");
});

await test("quien pidió cambios puede abrir su revisión mientras la autora corrige", () => {
  const asked = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "bea", started: true, progress: { done: studied, seats: { borrador: ["bea"], pares: ["carla"] }, returned: { pares: "carla" } } });
  const card = where(boardFor([asked]), asked);
  is(card, "askedChanges", "waiting");
  assert.equal(card.action.kind === "none" && card.action.step?.id, "pares");
});

await test("en un paso que no es de la persona y que otra persona revisa, no dice «su borrador»", () => {
  // A third step after the pair review: only Bea, seated in the pair review, may approve the final one; Carla sat in
  // the pair review, closed it, and now another person reviews.
  const three = {
    ...planOf("NEH"),
    teams: [{ id: "tres", name: "Traducir TPL", phaseId: "p1", memberIds: members, orgTeamName: "Equipo", rules: [], steps: [...pairSteps(), { id: "final", name: "Revisión final", claimMode: "exclusive", closing: "approval", excludePriorStepIds: ["pares"], solverAppId: "final" }] }],
  } as unknown as AssignmentsDoc;
  const work = issue({ task: "tres", title: "NEH 2:1–4 · TPL", assignee: "bea", started: true, progress: { done: all, seats: { pares: ["carla"], final: ["ana"] }, answered: { pares: ["carla", "bea"] } } });
  const board = buildBoard({ session: session("carla"), pmOrg: PM, projects: [{ projectId: "NEH", title: "NEH", browseProject: true, board: three, issues: [work], openIssues: [work] }], decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada" });
  const card = Object.values(board).flat().find((c) => c.issue.number === work.number);
  assert.ok(card, "the card of whoever sat in the pair review is on the board");
  is(card, "othersTurn", "waiting", { who: ["ana"] });
});

await test("lo libre que la persona no puede tomar va a «Más», no a «Para tomar»", () => {
  const free = issue({ task: "par", title: "NEH 2:1–4 · TPL" });
  const plan = planOf("NEH");
  plan.settings = { allowSelfAssign: false } as never;
  const board = buildBoard({ session: session("carla"), pmOrg: PM, projects: [{ projectId: "NEH", title: "NEH", browseProject: false, board: plan, issues: [free], openIssues: [free] }], decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada" });
  const card = Object.values(board).flat().find((c) => c.issue.number === free.number);
  assert.ok(card, "free work of the team is on the board");
  assert.equal(card.action.kind, "none");
  is(card, "cannotTake", "more", { part: "held" });
});

await test("una lista que el equipo comprueba, sin autora, es un paso de grupo: no «busca quien revise su borrador»", () => {
  const list = issue({ task: "lista", title: "NEH 2 · Armonizar Notas" });
  const card = where(boardFor([list]), list);
  is(card, "groupOffered", "take");
  assert.ok(!card.situation.who?.length);
});

await test("un paso de Afinación también es de grupo, no la revisión del borrador de nadie", () => {
  const tuning = issue({ task: "afinar", title: "NEH 3 · Frases con nota", progress: { seats: { revisar: ["carla", "bea"] }, work: { revisar: { done: 1, total: 9 } } } });
  is(where(boardFor([tuning]), tuning), "group", "mine");
});

await test("lo que volvió a mí en un proyecto pausado va a «Más · En pausa»", () => {
  const mine = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: studied, seats: { borrador: ["carla"], pares: ["bea"] }, returned: { pares: "bea" } } });
  is(where(boardFor([mine], { paused: ["NEH"] }), mine), "paused", "more", { part: "paused", returned: false });
});

// The sections, in order, and the one filled button (the B1 of the Phase 1 plan is done here).
const numbers = (cards: BoardCard[]) => cards.map((c) => c.issue.number);

await test("lo que volvió a mí va primero en «Le toca a usted», y el botón lleno es suyo", () => {
  const article = issue({ task: "par", title: "NEH 3:1–4 · TPL", assignee: "carla", started: true, progress: { done: studied } });
  const changes = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: studied, seats: { borrador: ["carla"], pares: ["bea"] }, returned: { pares: "bea" } } });
  const board = boardFor([article, changes]);
  const sections = boardSections(board);
  assert.deepEqual(numbers(sections.mine), [changes.number, article.number]);
  assert.equal(nextCard(board)?.issue.number, changes.number);
});

await test("falta entregar y falta mi acuerdo también vuelven a mí; lo que la autora retomó por su cuenta no", () => {
  const plain = issue({ task: "par", title: "NEH 1:1–4 · TPL", assignee: "carla", started: true, progress: { done: studied } });
  const own = issue({ task: "par", title: "NEH 1:5–8 · TPL", assignee: "carla", started: true, progress: { done: studied, seats: { borrador: ["carla"], pares: ["bea"] }, returned: { pares: "carla" } } });
  const deliver = issue({ task: "par", title: "NEH 4:1–4 · TPL", assignee: "carla", started: true, progress: { done: all } });
  const agree = issue({ task: "par", title: "NEH 5:1–4 · TPL", assignee: "carla", started: true, progress: { done: drafted, seats: { pares: ["bea"] }, answered: { pares: ["bea"] } } });
  const mine = boardSections(boardFor([plain, own, deliver, agree])).mine;
  assert.deepEqual(new Set(numbers(mine.slice(0, 2))), new Set([deliver.number, agree.number]));
  assert.deepEqual(new Set(numbers(mine.slice(2))), new Set([plain.number, own.number]));
});

await test("dos motivos a la vez: falta mi acuerdo en un pasaje y me pidieron cambios en otro; el botón lleno va a uno de ellos, nunca a lo libre", () => {
  const agree = issue({ task: "par", title: "NEH 5:1–4 · TPL", assignee: "carla", started: true, progress: { done: drafted, seats: { pares: ["bea"] }, answered: { pares: ["bea"] } } });
  const changes = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: studied, seats: { borrador: ["carla"], pares: ["bea"] }, returned: { pares: "bea" } } });
  const free = issue({ task: "par", title: "NEH 1:1–4 · TPL" });
  const lead = nextCard(boardFor([free, agree, changes]))?.issue.number;
  assert.ok(lead === agree.number || lead === changes.number, `lead ${lead}`);
});

await test("en «Para tomar», la revisión en pares va antes que la lectura en grupo, y las dos antes que el trabajo libre", () => {
  const free = issue({ task: "par", title: "NEH 1:1–4 · TPL" });
  const reading = issue({ task: "grupo", title: "NEH 2 · Revisión grupal TPL" });
  const review = issue({ task: "par", title: "NEH 3:1–4 · TPL", assignee: "bea", started: true, progress: { done: drafted } });
  assert.deepEqual(numbers(boardSections(boardFor([free, reading, review])).take), [review.number, reading.number, free.number]);
});

await test("sin nada mío con botón, el botón lleno está en lo primero de «Para tomar»", () => {
  const waiting = issue({ task: "par", title: "NEH 1:1–4 · TPL", assignee: "carla", started: true, progress: { done: drafted, seats: { pares: ["bea"] } } });
  const free = issue({ task: "par", title: "NEH 3:1–4 · TPL" });
  const board = boardFor([waiting, free]);
  assert.equal(boardSections(board).mine.length, 0);
  assert.equal(nextCard(board)?.issue.number, free.number);
});

await test("lo mío que espera a otras personas no está en «Le toca a usted» aunque esté empezado; lo que nadie abrió, sí", () => {
  const nobody = issue({ task: "par", title: "NEH 1:1–4 · TPL", assignee: "carla", started: true, progress: { done: drafted } });
  const someone = issue({ task: "par", title: "NEH 1:5–8 · TPL", assignee: "carla", started: true, progress: { done: drafted, seats: { pares: ["bea"] } } });
  const approved = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "bea", started: true, progress: { done: all, seats: { pares: ["carla"] }, answered: { pares: ["carla", "bea"] } } });
  const sections = boardSections(boardFor([nobody, someone, approved]));
  assert.deepEqual(numbers(sections.mine), [nobody.number]);
  // After what there is to do: it is there only in case it was finished by mistake.
  const todo = issue({ task: "par", title: "NEH 9:1–4 · TPL", assignee: "carla", started: true, progress: { done: studied } });
  assert.deepEqual(numbers(boardSections(boardFor([nobody, todo])).mine), [todo.number, nobody.number]);
  assert.deepEqual(new Set(numbers(sections.waiting)), new Set([someone.number, approved.number]));
});

await test("en «Esperan», lo que ya respondí va primero", () => {
  const nobody = issue({ task: "par", title: "NEH 1:1–4 · TPL", assignee: "carla", started: true, progress: { done: drafted, seats: { pares: ["bea"] } } });
  const answered = issue({ task: "grupo", title: "NEH 2 · Revisión grupal TPL", progress: { seats: { lectura: ["carla", "bea"] }, answered: { lectura: ["carla"] }, work: { lectura: { done: 30, total: 90 } } } });
  assert.equal(boardSections(boardFor([nobody, answered])).waiting[0]?.issue.number, answered.number);
});

await test("lo que volvió a mí en un proyecto pausado no lleva el botón lleno", () => {
  const changes = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: studied, seats: { borrador: ["carla"], pares: ["bea"] }, returned: { pares: "bea" } } });
  const board = boardFor([changes], { paused: ["NEH"] });
  assert.equal(nextCard(board), undefined);
  assert.deepEqual(numbers(boardSections(board).more.paused), [changes.number]);
});

await test("las decisiones van primero en «Le toca a usted», antes que lo que volvió", () => {
  const changes = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: studied, seats: { borrador: ["carla"], pares: ["bea"] }, returned: { pares: "bea" } } });
  const conflict = issue({ task: "par", title: "NEH 1:1–4 · TPL", assignee: "carla", state: "closed" });
  const board = boardFor([changes], { decisions: [conflict] });
  assert.deepEqual(numbers(boardSections(board).mine), [conflict.number, changes.number]);
});

await test("«Más» lleva sus partes: no se puede empezar, libro siguiente, pausado y terminado", () => {
  const draft = issue({ task: "par", title: "NEH 1:1–4 · TPL", assignee: "ana", started: true });
  const reading = issue({ task: "grupo", title: "NEH 1 · Revisión grupal TPL" });
  const delivered = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", state: "closed", closedAt: "2026-11-23T10:00:00Z", progress: { done: all } });
  const more = boardSections(boardFor([draft, reading], { closed: [delivered] })).more;
  assert.deepEqual(numbers(more.held), [reading.number]);
  assert.deepEqual(numbers(more.done), [delivered.number]);
  assert.deepEqual([more.later.length, more.paused.length], [0, 0]);
});

// The card's words name people as the review screen does: by their Door43 name, «@login» only until one is known (#68).
const es = (await import("../src/i18n/locales/es.json", { with: { type: "json" } })).default as Record<string, string>;
const words = (card: BoardCard, names: Record<string, string> = {}) =>
  cardWords(card, { t: (key) => es[key] ?? key, language: "es", externalTool: false, now: new Date("2026-11-29T10:00:00Z"), nameOf: (login) => names[login] ?? `@${login}` });

await test("la tarjeta nombra a la persona por su nombre de Door43, y por «@usuario» mientras no lo tiene (#68)", () => {
  const theirs = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "bea", started: true, progress: { done: drafted, seats: { pares: ["carla"] }, returned: { pares: "carla" } } });
  const card = where(boardFor([theirs]), theirs);
  assert.equal(words(card, { bea: "Beatriz Gómez" }).line, "Beatriz Gómez corrigió. Mírelo otra vez.");
  assert.equal(words(card).line, "@bea corrigió. Mírelo otra vez.");
  const offered = issue({ task: "par", title: "NEH 2:5–8 · TPL", assignee: "bea", started: true, progress: { done: drafted } });
  const offer = words(where(boardFor([offered]), offered), { bea: "Beatriz Gómez" });
  assert.deepEqual([offer.line, offer.button], ["Beatriz Gómez busca quien revise su borrador.", "Revisar el borrador de Beatriz Gómez"]);
});

await test("varias personas: cada una por su nombre, y nunca «@» delante de un nombre (#68)", () => {
  const mine = issue({ task: "par", title: "NEH 2:1–4 · TPL", assignee: "carla", started: true, progress: { done: drafted, seats: { pares: ["ana", "bea"] }, answered: { pares: ["ana", "bea"] } } });
  const line = words(where(boardFor([mine]), mine), { ana: "Ana Ruiz", bea: "Beatriz Gómez" }).line;
  assert.equal(line, "Ana Ruiz, Beatriz Gómez aprobaron su borrador. Falta usted.");
  assert.ok(!line.includes("@"), line);
});

await test("puntos sin acuerdo: la tarjeta dice cuántos y qué hacer, y abre los puntos (Esdras 1:7)", () => {
  // The count is the tool's (`open`): its done/total counts agreements, 6 of 9 here, not points.
  const stuck = issue({ task: "grupo", title: "NEH 2 · Revisión grupal TPL", progress: { seats: { lectura: ["carla", "bea"] }, answered: { lectura: ["carla", "bea"] }, work: { lectura: { done: 6, total: 9, open: 2 } } } });
  const said = words(where(boardFor([stuck]), stuck));
  assert.deepEqual([said.line, said.button], ["2 puntos sin acuerdo: revise sus respuestas. Si sigue sin haber acuerdo, decide la coordinación.", "Ver los puntos sin acuerdo"]);
  const one = issue({ task: "grupo", title: "NEH 3 · Revisión grupal TPL", progress: { seats: { lectura: ["carla", "bea"] }, answered: { lectura: ["carla", "bea"] }, work: { lectura: { done: 8, total: 9, open: 1 } } } });
  assert.equal(words(where(boardFor([one]), one)).line, "1 punto sin acuerdo: revise su respuesta. Si sigue sin haber acuerdo, decide la coordinación.");
  // A step told before the tools gave the count (Esdras #2773, 6 of 9): there are points without agreement, not how many.
  const old = issue({ task: "grupo", title: "NEH 5 · Revisión grupal TPL", progress: { seats: { lectura: ["carla", "bea"] }, answered: { lectura: ["carla", "bea"] }, work: { lectura: { done: 6, total: 9 } } } });
  assert.equal(words(where(boardFor([old]), old)).line, "Hay puntos sin acuerdo: revise sus respuestas. Si sigue sin haber acuerdo, decide la coordinación.");
  // All agreed, or the tool says none is left: it waits to close, as before.
  const agreed = issue({ task: "grupo", title: "NEH 6 · Revisión grupal TPL", progress: { seats: { lectura: ["carla", "bea"] }, answered: { lectura: ["carla", "bea"] }, work: { lectura: { done: 7, total: 9, open: 0 } } } });
  assert.notEqual(where(boardFor([agreed]), agreed).situation.state, "noAgreement", "con open 0 no hay puntos sin acuerdo");
  // While somebody still has to answer, it is waiting for them, as before.
  const waiting = issue({ task: "grupo", title: "NEH 4 · Revisión grupal TPL", progress: { seats: { lectura: ["carla", "bea"] }, answered: { lectura: ["carla"] }, work: { lectura: { done: 6, total: 9 } } } });
  assert.equal(words(where(boardFor([waiting]), waiting)).line, "Ya respondió. Faltan las respuestas de su equipo.");
});

await test("solo quien puede decidir ve el número de puntos vencidos, incluso sin asiento (#240)", () => {
  const at = Date.parse("2026-12-15T12:00:00Z");
  const work = { done: 3, total: 12, open: 4, short: 1, coordinationAt: [at, at + 1, at + 1] };
  const make = (done: string[] = []) => issue({ task: "grupo", title: "NEH 6 · Afinación", started: true, progress: {
    done, seats: { lectura: ["bea", "ana"] }, answered: { lectura: ["bea", "ana"] }, work: { lectura: work },
  } });
  const row = make();
  function view(now: number, login = "carla", current = row, paused = false) {
    const project = bucket("NEH", [current]);
    const step = project.board.teams.find((t) => t.id === "grupo")!.steps![0]!;
    step.openHours = 72;
    step.maxAssignees = 2;
    return buildBoard({
      session: session(login), pmOrg: PM, projects: [project], decisionIssues: [], closedIssues: [], cursor: emptyCursor(), now,
      myLevel: { levels: {}, teamLevels: { equipo: { bea: "habilitada" } }, coordinators: { equipo: ["carla"] } },
      priority: { projectOrder: [], paused: paused ? ["NEH"] : [] },
    });
  }
  const counts = (b: Board) => Object.values(b).flat().filter((c) => c.situation.state === "coordination");
  assert.equal(counts(view(at - 1)).length, 0);
  const first = where(view(at), row);
  is(first, "coordination", "mine");
  assert.equal(first.action.kind, "continue");
  assert.equal(taskGroups(view(at)).group[0]?.issue.number, row.number);
  assert.equal(words(first).line, "Un punto espera su decisión.");
  assert.equal(words(first).button, "Ver los puntos");
  assert.equal(words(where(view(at + 1, "bea"), row)).line, "3 puntos esperan su decisión.");
  assert.equal(counts(view(at + 1, "ana")).length, 0);
  assert.equal(counts(view(at + 1, "carla", make(["lectura"]))).length, 0);
  assert.equal(counts(view(at + 1, "carla", row, true)).length, 0);
  work.open = 0;
  assert.equal(counts(view(at + 1, "carla", make())).length, 0);
});

await test("faltan respuestas que cuenten, sin desacuerdo: espera a otra persona habilitada (Esdras #2773, 4-12)", () => {
  // Three said yes to the three points; one of them has no level in the team, so each point has 2 of 3 that count.
  // Nothing to look at again: it waits for another person of the team, and says so on its face.
  const short = issue({ task: "grupo", title: "NEH 7 · Revisión grupal TPL", progress: { seats: { lectura: ["carla", "bea"] }, answered: { lectura: ["carla", "bea"] }, work: { lectura: { done: 6, total: 9, open: 3, short: 3 } } } });
  const card = where(boardFor([short]), short);
  is(card, "needsCounted", "waiting");
  const said = words(card);
  assert.deepEqual([said.line, said.button], ["3 puntos esperan la respuesta de otra persona habilitada del equipo. Si nadie más responde, decide la coordinación.", "Ver los puntos"]);
  assert.equal(statusInDetails(card), false, "se dice en la cara de la tarjeta");
  const one = issue({ task: "grupo", title: "NEH 8 · Revisión grupal TPL", progress: { seats: { lectura: ["carla", "bea"] }, answered: { lectura: ["carla", "bea"] }, work: { lectura: { done: 8, total: 9, open: 1, short: 1 } } } });
  assert.equal(words(where(boardFor([one]), one)).line, "1 punto espera la respuesta de otra persona habilitada del equipo. Si nadie más responde, decide la coordinación.");
  // Some points disputed and some only short: it is theirs to look at again, and the line counts the disputed ones.
  const both = issue({ task: "grupo", title: "NEH 9 · Revisión grupal TPL", progress: { seats: { lectura: ["carla", "bea"] }, answered: { lectura: ["carla", "bea"] }, work: { lectura: { done: 5, total: 9, open: 3, short: 1 } } } });
  const mixed = where(boardFor([both]), both);
  is(mixed, "noAgreement", "mine", { returned: true });
  assert.equal(words(mixed).line, "2 puntos sin acuerdo: revise sus respuestas. Si sigue sin haber acuerdo, decide la coordinación.");
});

await test("revisar lo corregido: la tarjeta dice de dónde viene el cambio, quién lo hizo y qué revisar (Esdras #2773, 4-12)", () => {
  // A review asked again after a correction decided in another task of the chapter: Abel read «Revisar de nuevo 1:7»
  // as a task that had been there before. It says where the text was changed, by whom, and what to look at.
  const redo = (row: Record<string, unknown>) => {
    const asked = issue({ task: "afinar", title: "NEH 1:7 · Revisar de nuevo 1:7: se corrigió el texto", progress: { seats: { revisar: ["carla"] } } });
    asked.body = `${asked.body}\n<!-- gateway-work-order {"schema":"gateway-work-order-1","key":"NEH|afinar|extra:x-1","book":"NEH","teamId":"afinar","resource":"tpl","portionIds":["NEH-01-04"],"itemIds":["extra:x-1"]} -->`;
    const project = bucket("NEH", [asked]);
    project.board = { ...project.board, settings: { ...project.board.settings, extraWork: [{ id: "x-1", taskId: "afinar", title: "Revisar de nuevo 1:7: se corrigió el texto", ref: "1:7", redoOf: 99, ...row }] } } as AssignmentsDoc;
    return where(boardFor([asked], { projects: [project] }), asked);
  };
  const t = (key: string) => es[key] ?? key;
  const card = redo({ changedIn: "par", changedBy: "bea", decided: true, askedBy: "ana" });
  assert.deepEqual(card.redo, { ref: "1:7", from: "Traducir TPL", by: "bea", decided: true });
  assert.deepEqual(redoCardWords(card, t as never, "es"), {
    title: "Revisar lo corregido en 1:7",
    why: "En «Traducir TPL» del capítulo 1, el equipo aceptó un cambio de @bea en el texto de 1:7. Revise de nuevo, solo en 1:7, lo que «Frases con nota TPL» ya había revisado.",
  });
  is(card, "group", "mine");
  assert.equal(words(card).button, "Revisar lo corregido");
  // A row written before the plan kept the task and the person: it says less, and nothing wrong (#2773 itself).
  const old = redo({ askedBy: "ana" });
  assert.equal(redoCardWords(old, t as never, "es")?.why, "En otra tarea del capítulo 1, se corrigió el texto de 1:7. Revise de nuevo, solo en 1:7, lo que «Frases con nota TPL» ya había revisado.");
  // A correction made in a tool was not decided by the team: it says who corrected, not that the team accepted.
  const fixed = redo({ changedIn: "par", changedBy: "bea" });
  assert.equal(redoCardWords(fixed, t as never, "es")?.why.split(". ")[0], "En «Traducir TPL» del capítulo 1, @bea corrigió el texto de 1:7");
  // A task the plan no longer has: «otra tarea», never an id.
  assert.match(redoCardWords(redo({ changedIn: "ya-no-esta", changedBy: "bea", decided: true }), t as never, "es")!.why, /^En otra tarea del capítulo 1, el equipo aceptó un cambio de @bea/);
  // Waiting, it says where the change came from, but asks nothing.
  const waiting = { ...card, situation: { state: "held", section: "more", returned: false } } as BoardCard;
  assert.equal(redoCardWords(waiting, t as never, "es")?.why, "En «Traducir TPL» del capítulo 1, el equipo aceptó un cambio de @bea en el texto de 1:7.");
  // A button that approves there and then keeps saying so.
  const approving = { ...card, action: { kind: "approveStep", step: card.task!.steps![0]! } } as BoardCard;
  assert.notEqual(words(approving).button, "Revisar lo corregido");
  // Nor over the words of a tool that opens elsewhere.
  const outside = cardWords(card, { t: (key) => es[key] ?? key, language: "es", externalTool: true, now: new Date("2026-11-29T10:00:00Z") });
  assert.notEqual(outside.button, "Revisar lo corregido");
  // What the plan keeps of the row comes back as written (read again from Door43).
  assert.deepEqual(normalizeExtraWork([{ id: "x-1", taskId: "afinar", title: "t", ref: "1:7", redoOf: 99, changedIn: "par", changedBy: "bea", decided: true }]), [{ id: "x-1", taskId: "afinar", title: "t", ref: "1:7", redoOf: 99, changedIn: "par", changedBy: "bea", decided: true }]);
  // Who confirmed it (`askedBy`) is not who proposed it: never named as the one who changed the text.
  assert.ok(!redoCardWords(old, t as never, "es")!.why.includes("ana"));
});

// ---------------------------------------------------------------- «Taller le da el siguiente»: what is there for each one

const dealtCard = (login: string, work: object) => {
  const dealt = issue({ task: "afinar", title: "TIT 1 · Alinear", progress: { seats: { revisar: ["carla", "bea", "ana"] }, work: { revisar: work as never } } });
  return where(boardFor([dealt], { login }), dealt);
};
const dealtWords = (login: string, work: object) =>
  cardWords(dealtCard(login, work), { t: (key) => es[key] ?? key, language: "es", externalTool: false, now: new Date("2026-12-07T10:00:00Z"), login });
const turns = { done: 2, total: 16, free: 9, turns: { ana: { review: 0, own: 1 }, bea: { review: 3, own: 0 }, carla: { review: 0, own: 0 } } };

await test("alinear repartido: a Bea la tarjeta le dice cuántos versículos le toca revisar", () => {
  const words = dealtWords("bea", turns);
  assert.equal(words.line, "Le toca revisar 3 versículos que alinearon otras personas.");
  assert.equal(words.button, "Revisar");
  // The button does not say how many: «Ver detalles» opens with the line.
  assert.equal(words.told, true);
});

await test("alinear repartido: a Ana, que tiene uno a medio alinear, se lo dice primero", () => {
  assert.equal(dealtWords("ana", turns).line, "Tiene un versículo a medio alinear.");
  assert.equal(dealtWords("ana", turns).button, "Seguir alineando");
});

await test("alinear repartido: a Carla, sin nada que revisar, le dice cuántos quedan por alinear", () => {
  assert.equal(dealtWords("carla", turns).line, "Quedan 9 versículos por alinear.");
});

await test("alinear repartido: sin nada para la persona, la tarjeta espera y no lleva botón lleno", () => {
  const empty = { ...turns, free: 0, turns: { ...turns.turns, carla: { review: 0, own: 0 } } };
  is(dealtCard("carla", empty), "groupWaits", "waiting");
  assert.equal(dealtWords("carla", empty).line, "Por ahora no hay versículos para usted.");
  // The others still have theirs.
  is(dealtCard("bea", empty), "group", "mine");
});

await test("ya viene alineado (#268): a Carla la tarjeta le dice cuántos versículos le toca comprobar", () => {
  const arrived = { ...turns, free: 0, turns: { ...turns.turns, carla: { review: 0, own: 0, check: 12 } } };
  assert.equal(dealtWords("carla", arrived).line, "Le toca comprobar 12 versículos que ya vienen alineados.");
  assert.equal(dealtWords("carla", arrived).button, "Comprobar");
  is(dealtCard("carla", arrived), "group", "mine");
  const one = { ...arrived, turns: { ...arrived.turns, carla: { review: 0, own: 0, check: 1 } } };
  assert.equal(dealtWords("carla", one).line, "Le toca comprobar 1 versículo que ya viene alineado.");
});

await test("ya viene alineado (#268): con versículos de los dos tipos, la tarjeta los cuenta juntos para revisar", () => {
  const both = { ...turns, turns: { ...turns.turns, bea: { review: 3, own: 0, check: 2 } } };
  assert.equal(dealtWords("bea", both).line, "Le toca revisar 5 versículos.");
  assert.equal(dealtWords("bea", both).button, "Revisar");
});

await test("una corrección vencida sin 3 de acuerdo: la tarjeta de quien coordina lo dice antes que lo demás", () => {
  const late = { ...turns, turns: { ...turns.turns, ana: { review: 0, own: 1, fix: 1 }, dani: { review: 0, own: 0, fix: 2 } } };
  assert.equal(dealtWords("ana", late).line, "1 corrección del borrador espera su respuesta.");
  is(dealtCard("dani", late), "group", "mine");
  assert.equal(dealtWords("dani", late).line, "2 correcciones del borrador esperan su respuesta.");
});

await test("un paso de grupo cuya herramienta no reparte versículos sigue como antes", () => {
  is(dealtCard("carla", { done: 1, total: 9 }), "group", "mine");
});

console.log(`\nverify-card-situation: ${passed} checks passed.`);
