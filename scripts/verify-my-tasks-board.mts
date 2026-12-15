/** «Mis tareas» as cards: which group each subtarea falls in, and the one button it shows. */
import { correctionsFirst, personalReleases } from "../src/domain/myTasksBoard";
import assert from "node:assert/strict";
import type { DcsIssue } from "@ip-lms/dcs-client";
import { closedWithin } from "../src/dcs/issues";
import { buildBoard, shownCount, taskGroups, handInAfterRead, handInOnArrival, nextCard, nextPassage, othersStepLeft, nextStepOfMine, placeOf, type Board, type BoardCard, ownTitleOf } from "../src/domain/myTasksBoard";
import type { MyTasksProjectBucket } from "../src/domain/myTasks";
import { countAttention, emptyCursor, markReleaseSeen, markSeen, mergeCursors, parseCursor, releaseUnread, seedSeenIfEmpty } from "../src/domain/readCursor";
import { encodeTaskProgressMarker } from "../src/domain/taskProgress";
import { encodeWorkOrderMarker } from "../src/domain/workOrder";
import { decidesInside } from "../src/domain/processes";
import type { AssignmentsDoc, TaskStep } from "../src/domain/types";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

const PM = "es-419_gl";
const plan = {
  schema: "gateway-assignments-1",
  projectId: "NEH",
  book: "NEH",
  title: "Nehemías",
  lang: "es-419",
  settings: { allowSelfAssign: true },
  people: [],
  phases: [{ id: "p1", name: "Traducción", order: 0 }, { id: "p2", name: "Afinación", order: 1 }],
  teams: [
    { id: "tpl", name: "Traducir TPL", phaseId: "p1", memberIds: ["carla", "bea"], orgTeamName: "Equipo", rules: [] },
    {
      id: "afinar",
      name: "Afinar TPL",
      phaseId: "p2",
      memberIds: ["carla", "bea", "ana"],
      orgTeamName: "Equipo",
      waitsFor: [{ taskId: "tpl", scope: "chapter" }],
      rules: [],
      steps: [
        { id: "notas", name: "Revisar notas", solverAppId: "afinar-notas", claimMode: "pool", minAssignees: 2, maxAssignees: 3 },
        { id: "alinear", name: "Alinear", solverAppId: "afinar-alineacion", claimMode: "exclusive" },
      ],
    },
    {
      id: "simple",
      name: "Traducir Notas",
      phaseId: "p1",
      memberIds: ["carla"],
      orgTeamName: "Equipo",
      rules: [],
      steps: [
        { id: "borrador", name: "Borrador", solverAppId: "helps-review" },
        { id: "repaso", name: "Repaso" },
      ],
    },
    {
      id: "par",
      name: "Traducir TPS",
      phaseId: "p1",
      memberIds: ["carla", "bea"],
      orgTeamName: "Equipo",
      rules: [],
      steps: [
        { id: "borrador", name: "Borrador", solverAppId: "scripture-editor" },
        { id: "pares", name: "Revisión en pares", closing: "approval", claimMode: "exclusive", excludeIssueAssignee: true, includeAuthorInApproval: true, excludePriorStepIds: ["borrador"] },
      ],
    },
    {
      id: "grupo",
      name: "Leer en grupo",
      phaseId: "p1",
      memberIds: ["carla", "bea"],
      orgTeamName: "Equipo",
      rules: [],
      steps: [{ id: "lectura", name: "Lectura", closing: "consensus", claimMode: "pool", minAgree: 2 }],
    },
  ],
} as unknown as AssignmentsDoc;

let n = 0;
function issue(opts: {
  task: string;
  title: string;
  assignee?: string;
  started?: boolean;
  progress?: { done?: string[]; seats?: Record<string, string[]>; answered?: Record<string, string[]>; work?: Record<string, { done: number; total: number }>; returned?: Record<string, string> };
  state?: "open" | "closed";
  closedAt?: string;
}): DcsIssue {
  n++;
  const labels = [{ id: 1, name: `pm/tarea:${opts.task}` }];
  if (opts.started) labels.push({ id: 2, name: "pm/estado:en-curso" });
  const steps: Record<string, { assignees: string[]; approvals: string[]; work?: { done: number; total: number }; returnedBy?: string }> = {};
  for (const [id, who] of Object.entries(opts.progress?.seats ?? {})) steps[id] = { assignees: who, approvals: opts.progress?.answered?.[id] ?? [], ...(opts.progress?.work?.[id] ? { work: opts.progress.work[id] } : {}), ...(opts.progress?.returned?.[id] ? { returnedBy: opts.progress.returned[id] } : {}) };
  const body = opts.progress ? encodeTaskProgressMarker({ schema: "gateway-task-progress-2", doneStepIds: opts.progress.done ?? [], steps } as never) : "";
  return {
    id: n,
    number: n,
    title: opts.title,
    state: opts.state ?? "open",
    body,
    labels,
    assignee: opts.assignee ? { login: opts.assignee } : null,
    assignees: opts.assignee ? [{ login: opts.assignee }] : [],
    updated_at: "2026-10-01T10:00:00Z",
    closed_at: opts.closedAt,
  } as unknown as DcsIssue;
}

const carla = { username: "carla", canManage: false, teams: [{ id: 1, name: "Equipo", organization: { name: PM } }] } as never;

function boardFor(issues: DcsIssue[], extra: { closed?: DcsIssue[]; decisions?: DcsIssue[]; session?: never; level?: "habilitada" | "oyente" } = {}): Board {
  const bucket: MyTasksProjectBucket = { projectId: "NEH", title: "Nehemías", browseProject: true, board: plan, issues, openIssues: issues.filter((i) => i.state !== "closed") };
  return buildBoard({
    session: extra.session ?? carla,
    pmOrg: PM,
    projects: [bucket],
    decisionIssues: extra.decisions ?? [],
    closedIssues: extra.closed ?? [],
    cursor: emptyCursor(),
    myLevel: extra.level ?? "habilitada",
  });
}

const where = (board: Board, number: number): BoardCard | undefined =>
  Object.values(board).flat().find((c) => c.issue.number === number);

await test("una tarea mía sin empezar está en «Para empezar» y su botón la empieza abriendo la herramienta", () => {
  const mine = issue({ task: "tpl", title: "NEH 2 · Traducir TPL", assignee: "carla" });
  const card = where(boardFor([mine]), mine.number)!;
  assert.equal(card.group, "todo");
  assert.equal(card.action.kind, "begin");
  assert.equal(card.started, false);
});

await test("una tarea mía empezada está «En curso» y su botón es seguir", () => {
  const mine = issue({ task: "tpl", title: "NEH 2 · Traducir TPL", assignee: "carla", started: true });
  const card = where(boardFor([mine]), mine.number)!;
  assert.equal(card.group, "doing");
  assert.equal(card.action.kind, "continue");
  assert.equal(card.started, true);
});

await test("con pasos: «Seguir» abre el siguiente paso pendiente, y el avance se cuenta", () => {
  const mine = issue({ task: "simple", title: "NEH 3 · Traducir Notas", assignee: "carla", started: true, progress: { done: ["borrador"] } });
  const card = where(boardFor([mine]), mine.number)!;
  assert.equal(card.action.kind, "continue");
  assert.equal(card.action.kind === "continue" && card.action.step?.id, "repaso");
  assert.equal(card.stepsDone, 1);
  assert.equal(card.stepsTotal, 2);
  assert.equal(card.nextStep?.name, "Repaso");
  assert.equal(card.canDeliver, false, "con un paso pendiente no se entrega, tampoco desde el menú: la revisión no se salta");
});

await test("con todos los pasos hechos, la tarea se entrega (no hay que buscar «Cerrar»)", () => {
  const mine = issue({ task: "simple", title: "NEH 3 · Traducir Notas", assignee: "carla", started: true, progress: { done: ["borrador", "repaso"] } });
  const card = where(boardFor([mine]), mine.number)!;
  assert.equal(card.action.kind, "deliver");
  assert.equal(card.canDeliver, true);
});

await test("una libre de mi equipo está en «Libres» y su botón la toma y la empieza", () => {
  const free = issue({ task: "tpl", title: "NEH 4 · Traducir TPL" });
  const card = where(boardFor([free]), free.number)!;
  assert.equal(card.group, "free");
  assert.equal(card.action.kind, "begin");
});

await test("lo que espera a otra tarea está «En espera», sin botón y con la razón", () => {
  const before = issue({ task: "tpl", title: "NEH 1 · Traducir TPL", assignee: "ana" });
  const after = issue({ task: "afinar", title: "NEH 1 · Afinar TPL" });
  const card = where(boardFor([before, after]), after.number)!;
  assert.equal(card.group, "waiting");
  assert.equal(card.action.kind, "none");
  assert.match(card.holdText ?? "", /Espera a «Traducir TPL»/);
});

await test("el aviso personal solo llega a quien terminó lo suyo y puede entrar en la siguiente tarea", () => {
  const source = issue({ task: "grupo", title: "NEH 1 · Leer en grupo", progress: { seats: { lectura: ["carla", "bea"] }, answered: { lectura: ["carla"] } } });
  const target = issue({ task: "afinar", title: "NEH 1 · Afinar TPL" });
  const board = { ...plan, teams: plan.teams.map((task) => task.id === "afinar"
    ? { ...task, waitsFor: [{ taskId: "grupo", scope: "chapter" as const, perPerson: true }] }
    : task) };
  const notices = (next = target, { username = "carla", paused = false, outside = false, observer = false, known = true, prior = [source] } = {}) => {
    const viewer = { session: { username, canManage: outside, teams: outside ? [] : [{ id: 1, name: "Equipo", organization: { name: PM } }] } as never,
      pmOrg: PM, myLevel: observer ? "oyente" as const : "habilitada" as const };
    const issues = [...prior, next];
    const project = { projectId: "NEH", title: "Nehemías", browseProject: true, board, issues, openIssues: known ? issues : undefined };
    return personalReleases(buildBoard({ ...viewer, projects: [project], closedIssues: [], decisionIssues: [], cursor: emptyCursor(),
      priority: { projectOrder: [], paused: paused ? ["NEH"] : [] } }), viewer);
  };
  assert.deepEqual(notices().map((card) => [card.issue.number, card.action.kind, card.ahead?.task]), [[target.number, "claimStep", "Leer en grupo"]]);
  assert.deepEqual(notices(target, { username: "bea" }), []);
  assert.deepEqual(notices(target, { prior: [] }), [], "el equipo entero ya puede seguir");
  assert.deepEqual(notices(target, { known: false }), []);
  assert.deepEqual(notices(target, { paused: true }), []);
  assert.deepEqual(notices(target, { outside: true }), []);
  assert.deepEqual(notices(target, { observer: true }), []);
  const another = issue({ task: "grupo", title: "NEH 1:4 · Leer en grupo" });
  assert.deepEqual(notices(target, { prior: [source, another] }), [], "todavía espera otra porción");
  assert.deepEqual(notices({ ...target, state: "closed" }), []);
  const full = issue({ task: "afinar", title: target.title, progress: { seats: { notas: ["ana", "bea", "eva"] } } });
  assert.deepEqual(notices(full), []);
  const joined = issue({ task: "afinar", title: target.title, progress: { seats: { notas: ["carla"] } } });
  assert.deepEqual(notices(joined).map((card) => card.action.kind), ["continue"]);
});

await test("ver la tarea antes de liberarse no oculta el aviso, leerlo una vez lo quita incluso al sincronizar", () => {
  const seeded = seedSeenIfEmpty(emptyCursor(), [12]);
  assert.equal(countAttention(seeded, [12], [], [12]), 1);
  assert.equal(countAttention(seeded, [14], [], [14, 14]), 1, "una sola vez aunque sea nueva");
  const seen = markReleaseSeen(markSeen(seeded, 14), 14);
  const refreshed = mergeCursors(parseCursor(JSON.stringify(seen)), seeded);
  assert.equal(releaseUnread(refreshed, 14), false);
  assert.equal(countAttention(refreshed, [14], [], [14]), 0);
  assert.equal(releaseUnread(refreshed, 12), true);
  assert.equal(releaseUnread(emptyCursor(), 14), true, "otra persona conserva su aviso");
});

await test("una revisión en grupo que otra persona tiene: puedo tomarla desde «Revisiones»", () => {
  const theirs = issue({ task: "afinar", title: "NEH 5 · Afinar TPL", assignee: "bea", started: true, progress: { seats: { notas: ["bea"] } } });
  const card = where(boardFor([theirs]), theirs.number)!;
  assert.equal(card.group, "reviews");
  assert.equal(card.action.kind, "claimStep");
  assert.equal(card.action.kind === "claimStep" && card.action.step.id, "notas");
});

await test("si ya estoy sentada en la revisión, la tarea es mía en curso y el botón abre el paso", () => {
  const seated = issue({ task: "afinar", title: "NEH 5 · Afinar TPL", assignee: "bea", started: true, progress: { seats: { notas: ["bea", "carla"] } } });
  const card = where(boardFor([seated]), seated.number)!;
  assert.equal(card.group, "doing");
  assert.equal(card.action.kind, "continue");
  assert.equal(card.canDeliver, false, "la entrega es de quien la tiene asignada");
});

await test("en mi tarea, si el paso siguiente es una revisión de otras personas, no hay botón y se dice por qué", () => {
  // The «alinear» step is exclusive and I am not seated; nobody can claim it but... the assignee; force «othersReview».
  const mine = issue({ task: "afinar", title: "NEH 6 · Afinar TPL", assignee: "carla", started: true, progress: { done: ["notas"], seats: { alinear: ["bea"] } } });
  const card = where(boardFor([mine]), mine.number)!;
  assert.equal(card.group, "doing");
  assert.equal(card.action.kind, "none");
  assert.equal(card.action.kind === "none" && card.action.why, "othersReview");
});

await test("en mi tarea, terminado el borrador, la revisión en pares espera a que alguien la tome: no me pide aprobar todavía", () => {
  const pairPlan = {
    ...plan,
    teams: [
      ...plan.teams,
      {
        id: "pares", name: "Traducir TPL", phaseId: "p1", memberIds: ["carla", "bea"], orgTeamName: "Equipo", rules: [],
        steps: [
          { id: "borrador", name: "Borrador" },
          { id: "pares", name: "Revisión en pares", claimMode: "exclusive", excludeIssueAssignee: true, includeAuthorInApproval: true, excludePriorStepIds: ["borrador"] },
        ],
      },
    ],
  } as unknown as AssignmentsDoc;
  const bucketOf = (issues: DcsIssue[]): MyTasksProjectBucket => ({ projectId: "NEH", title: "Nehemías", browseProject: true, board: pairPlan, issues, openIssues: issues });
  const build = (issues: DcsIssue[]) => buildBoard({ session: carla, pmOrg: PM, projects: [bucketOf(issues)], decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada" });

  const fresh = issue({ task: "pares", title: "NEH 2 · Traducir TPL", assignee: "carla" });
  assert.equal(where(build([fresh]), fresh.number)!.group, "todo", "sin empezar, no está en curso");

  const drafted = issue({ task: "pares", title: "NEH 2 · Traducir TPL", assignee: "carla", started: true, progress: { done: ["borrador"] } });
  const waiting = where(build([drafted]), drafted.number)!;
  assert.equal(waiting.action.kind, "none");
  assert.equal(waiting.action.kind === "none" && waiting.action.why, "othersReview");

  const taken = issue({ task: "pares", title: "NEH 2 · Traducir TPL", assignee: "carla", started: true, progress: { done: ["borrador"], seats: { pares: ["bea"] } } });
  assert.equal(where(build([taken]), taken.number)!.action.kind, "approveStep", "con alguien revisando, a la autora le toca confirmar");
});

await test("lo que puedo sumarme sale en el orden del libro, no en el que se tocó por última vez", () => {
  const late = issue({ task: "afinar", title: "NEH 9 · Afinar TPL" });
  const first = issue({ task: "afinar", title: "NEH 2 · Afinar TPL" });
  const middle = issue({ task: "afinar", title: "NEH 5 · Afinar TPL" });
  const board = boardFor([late, first, middle]);
  assert.deepEqual(board.reviews.map((card) => card.issue.number), [first.number, middle.number, late.number]);
});

await test("una tarea libre cuyo paso siguiente es de todo el equipo: me sumo al paso, nadie se queda con la subtarea entera", () => {
  const shared = issue({ task: "afinar", title: "NEH 5 · Afinar TPL" });
  const card = where(boardFor([shared]), shared.number)!;
  assert.equal(card.group, "reviews");
  assert.equal(card.action.kind, "claimStep");
  assert.equal(card.action.kind === "claimStep" && card.action.step.id, "notas");

  const second = issue({ task: "afinar", title: "NEH 5 · Afinar TPL", progress: { done: ["notas"] } });
  const next = where(boardFor([second]), second.number)!;
  assert.equal(next.action.kind === "claimStep" && next.action.step.id, "alinear", "se ofrece el paso que sigue, no uno ya terminado");

  const seated = issue({ task: "afinar", title: "NEH 5 · Afinar TPL", progress: { seats: { notas: ["carla"] } } });
  const mine = where(boardFor([seated]), seated.number)!;
  assert.equal(mine.group, "doing");
  assert.equal(mine.action.kind, "continue");
});

await test("una tarea del equipo con todos sus pasos hechos la entrega quien participó", () => {
  const finished = issue({ task: "afinar", title: "NEH 5 · Afinar TPL", progress: { done: ["notas", "alinear"], seats: { notas: ["carla", "bea"] } } });
  const card = where(boardFor([finished]), finished.number)!;
  assert.equal(card.group, "doing");
  assert.equal(card.action.kind, "deliver");
  assert.equal(card.canDeliver, true);
  const stranger = issue({ task: "afinar", title: "NEH 6 · Afinar TPL", progress: { done: ["notas", "alinear"], seats: { notas: ["bea", "ana"] } } });
  assert.equal(where(boardFor([stranger]), stranger.number), undefined, "quien no participó no la ve para entregar");
});

await test("lo que se hace una vez por capítulo (familiarizarse) cuenta como hecho en las demás porciones de ese capítulo", () => {
  const oncePlan = {
    ...plan,
    teams: [
      ...plan.teams,
      { id: "leer", name: "Traducir Notas", phaseId: "p1", memberIds: ["carla"], orgTeamName: "Equipo", rules: [], steps: [{ id: "familiarizar", name: "Familiarizarse", scope: "chapter-once" }, { id: "borrador", name: "Borrador" }] },
    ],
  } as unknown as AssignmentsDoc;
  const chapterIssue = (title: string, chapter: number, extra: Parameters<typeof issue>[0] | object = {}) => {
    const made = issue({ task: "leer", title, assignee: "carla", ...(extra as object) });
    (made.labels as { id: number; name: string }[]).push({ id: 9, name: `pm/cap:${chapter}` });
    return made;
  };
  const first = chapterIssue("NEH 2:1-8 · Traducir Notas", 2, { started: true, progress: { done: ["familiarizar"], seats: { familiarizar: ["carla"] } } });
  const second = chapterIssue("NEH 2:9-20 · Traducir Notas", 2);
  const other = chapterIssue("NEH 3:1-5 · Traducir Notas", 3);
  const issues = [first, second, other];
  const bucket: MyTasksProjectBucket = { projectId: "NEH", title: "Nehemías", browseProject: true, board: oncePlan, issues, openIssues: issues };
  const board = buildBoard({ session: carla, pmOrg: PM, projects: [bucket], decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada" });
  const same = where(board, second.number)!;
  assert.equal(same.stepsDone, 1, "la otra porción del capítulo 2 ya trae la lectura hecha");
  assert.equal(same.nextStep?.id, "borrador");
  assert.deepEqual(same.onceSteps, ["familiarizar"]);
  const next = where(board, other.number)!;
  assert.equal(next.stepsDone, 0, "el capítulo 3 es otro capítulo: hay que leerlo");
  assert.deepEqual(next.onceSteps, []);
});

await test("un cambio propuesto en la lectura grupal se decide dentro de su tarjeta, no como tarea aparte (#82)", () => {
  const decision = (parent: number, task: string) =>
    ({
      ...issue({ task, title: "NEH 2:3 · Decidir: propuesta de @bea" }),
      body: encodeWorkOrderMarker({ key: `${task}|decision:x${parent}`, teamId: task, teamName: "", book: "NEH", resource: "tpl", chapter: 2, portionIds: ["decision:x"], itemIds: [], itemTypes: [], label: "2:3 · Decisión", parentIssue: parent }),
    }) as DcsIssue;
  const reading = issue({ task: "grupo", title: "NEH 2 · Leer en grupo", progress: { seats: { lectura: ["carla", "bea"] }, answered: { lectura: ["carla"] } } });
  const readingPlan = { ...plan, teams: plan.teams.map((t) => (t.id === "grupo" ? { ...t, steps: t.steps!.map((s) => ({ ...s, decisionsInside: true as const })) } : t)) } as AssignmentsDoc;
  const first = decision(reading.number, "grupo");
  const second = decision(reading.number, "grupo");
  const build = (doc: AssignmentsDoc, issues: DcsIssue[]) =>
    buildBoard({ session: carla, pmOrg: PM, projects: [{ projectId: "NEH", title: "Nehemías", browseProject: true, board: doc, issues, openIssues: issues }], decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada" });

  const board = build(readingPlan, [reading, second, first]);
  assert.equal(board.decide.length, 0, "ninguna decisión sale como tarjeta propia");
  const card = where(board, reading.number)!;
  assert.deepEqual(card.decisions?.map((d) => d.issue.number), [first.number, second.number], "la tarjeta de la lectura las cuenta, la más antigua primero");
  assert.equal(card.action.kind, "proposals", "ya respondió la lectura: la tarjeta es la de decidir, y abre la lista de propuestas");
  assert.deepEqual(card.proposalList, { total: 2, open: 2 });
  assert.equal(card.situation.section, "mine");
  assert.equal(nextCard(board)?.issue.number, reading.number, "lo que toca ahora es decidir");

  const reading2 = issue({ task: "grupo", title: "NEH 3 · Leer en grupo", progress: { seats: { lectura: ["carla", "bea"] } } });
  const stillReading = build(readingPlan, [reading2, decision(reading2.number, "grupo")]);
  const own = where(stillReading, reading2.number)!;
  assert.notEqual(own.action.kind, "proposals", "si todavía le toca leer, la tarjeta conserva su botón");
  assert.equal(own.decisions?.length, 1, "y dice la propuesta debajo");

  const afinar = issue({ task: "afinar", title: "NEH 2 · Afinar TPL", progress: { seats: { notas: ["carla"] } } });
  const elsewhere = build(readingPlan, [afinar, decision(afinar.number, "afinar")]);
  assert.equal(elsewhere.decide.length, 1, "las decisiones de Afinación siguen como tarjeta propia");

  const unseen = build(readingPlan, [decision(9999, "grupo")]);
  assert.equal(unseen.decide.length, 1, "si la lectura no está en el tablero, la decisión no se pierde");

  const shipped = build(plan, [reading, decision(reading.number, "grupo")]);
  assert.equal(shipped.decide.length, 1, "un paso sin la regla (ni en el plan ni en el proceso publicado) no la tiene");
});

await test("un plan hecho antes de la regla la toma del proceso publicado (#82)", () => {
  assert.equal(decidesInside({ id: "revision-grupal-tpl", steps: [{ id: "lectura" }] }), true);
  assert.equal(decidesInside({ id: "desafios-tpl", steps: [{ id: "revisar" }] }), false);
  assert.equal(decidesInside(undefined), false);
});

await test("«Mis tareas» agrupa por la clase de trabajo, y no muestra lo que espera a otros (#79)", () => {
  const own = issue({ task: "tpl", title: "NEH 2 · Traducir TPL", assignee: "carla", started: true });
  const toReview = issue({ task: "par", title: "NEH 3 · Traducir TPS", assignee: "bea", progress: { done: ["borrador"], seats: { borrador: ["bea"], pares: ["carla"] } } });
  const mineInReview = issue({ task: "par", title: "NEH 4 · Traducir TPS", assignee: "carla", progress: { done: ["borrador"], seats: { borrador: ["carla"], pares: ["bea"] } } });
  const reading = issue({ task: "grupo", title: "NEH 5 · Leer en grupo", progress: { seats: { lectura: ["carla", "bea"] } } });
  const free = issue({ task: "tpl", title: "NEH 6 · Traducir TPL" });
  const board = boardFor([own, toReview, mineInReview, reading, free]);
  const groups = taskGroups(board);
  const numbers = (cards: BoardCard[]) => cards.map((c) => c.issue.number);
  assert.deepEqual(numbers(groups.progress), [own.number], "mi trabajo, en progreso");
  assert.deepEqual(numbers(groups.intervene), [toReview.number], "el borrador de otra persona que reviso, requiere mi intervención");
  assert.deepEqual(numbers(groups.group), [reading.number], "la lectura, grupal");
  assert.deepEqual(numbers(groups.free), [free.number], "lo que nadie tomó, libre");
  assert.ok(!Object.values(groups).flat().some((c) => c.issue.number === mineInReview.number), "mi borrador que espera a quien lo revisa no se muestra");
  assert.equal(shownCount(board), 4);
});

await test("las decisiones van primero, con «Votar»", () => {
  const conflict = issue({ task: "tpl", title: "NEH 2 · Traducir TPL", assignee: "carla", state: "closed" });
  const mine = issue({ task: "tpl", title: "NEH 7 · Traducir TPL", assignee: "carla", started: true });
  const board = boardFor([mine], { decisions: [conflict] });
  assert.equal(board.decide[0]?.issue.number, conflict.number);
  assert.equal(board.decide[0]?.action.kind, "vote");
  assert.equal(nextCard(board)?.issue.number, conflict.number, "lo primero que toca es decidir");
});

await test("«lo que toca ahora»: en curso antes que por empezar, y por empezar antes que libres", () => {
  const todo = issue({ task: "tpl", title: "NEH 8 · Traducir TPL", assignee: "carla" });
  const doing = issue({ task: "tpl", title: "NEH 9 · Traducir TPL", assignee: "carla", started: true });
  const free = issue({ task: "tpl", title: "NEH 10 · Traducir TPL" });
  assert.equal(nextCard(boardFor([todo, doing, free]))?.issue.number, doing.number);
  assert.equal(nextCard(boardFor([todo, free]))?.issue.number, todo.number);
  assert.equal(nextCard(boardFor([free]))?.issue.number, free.number);
});

await test("lo de otras personas que no me toca no aparece", () => {
  const theirs = issue({ task: "tpl", title: "NEH 11 · Traducir TPL", assignee: "bea", started: true });
  assert.equal(where(boardFor([theirs]), theirs.number), undefined);
});

await test("una persona oyente ve lo libre en espera, nunca para tomar", () => {
  const free = issue({ task: "tpl", title: "NEH 12 · Traducir TPL" });
  const card = where(boardFor([free], { level: "oyente" }), free.number)!;
  assert.equal(card.group, "waiting");
  assert.equal(card.action.kind, "none");
});

await test("las terminadas van al final, la más reciente primero, y solo las de los últimos días", () => {
  const now = new Date("2026-10-02T12:00:00Z");
  const a = issue({ task: "tpl", title: "NEH 13 · Traducir TPL", assignee: "carla", state: "closed", closedAt: "2026-10-01T09:00:00Z" });
  const b = issue({ task: "tpl", title: "NEH 14 · Traducir TPL", assignee: "carla", state: "closed", closedAt: "2026-09-30T09:00:00Z" });
  const old = issue({ task: "tpl", title: "NEH 15 · Traducir TPL", assignee: "carla", state: "closed", closedAt: "2026-09-01T09:00:00Z" });
  const recent = closedWithin([b, old, a], 7, now);
  assert.deepEqual(recent.map((i) => i.number), [a.number, b.number]);
  const board = boardFor([], { closed: recent });
  assert.deepEqual(board.done.map((c) => c.issue.number), [a.number, b.number]);
  assert.equal(board.done[0]?.action.kind, "none");
});

await test("el lugar se lee del título: libro y capítulo, o libro y versículos", () => {
  assert.deepEqual(placeOf({ title: "NEH 2 · Traducir TPL 1" } as DcsIssue), { book: "NEH", place: "2" });
  assert.deepEqual(placeOf({ title: "NEH 1:1–8 · TPL" } as DcsIssue), { book: "NEH", place: "1:1–8" });
  assert.deepEqual(placeOf({ title: "1SA 3 · TPL" } as DcsIssue), { book: "1SA", place: "3" });
});

await test("un libro a la vez por equipo: lo libre del libro siguiente espera aparte hasta terminar el actual", () => {
  // Translation already has the next book; the first one still has open work of that task.
  const titus = [issue({ task: "simple", title: "TIT 3 · Traducir Notas" }), issue({ task: "simple", title: "TIT 2 · Traducir Notas", assignee: "bea" })];
  const ruth = [issue({ task: "simple", title: "RUT 1 · Traducir Notas" })];
  const bucket = (projectId: string, at: string, issues: DcsIssue[]): MyTasksProjectBucket => ({ projectId, title: projectId, browseProject: true, board: { ...plan, projectId, workflowAppliedAt: at }, issues, openIssues: issues });
  const build = (projects: MyTasksProjectBucket[]) => buildBoard({ session: carla, pmOrg: PM, projects, decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada" });

  const both = build([bucket("RUT", "2026-11-01T00:00:00Z", ruth), bucket("TIT", "2026-10-01T00:00:00Z", titus)]);
  assert.equal(where(both, titus[0]!.number)!.group, "free", "el libro en curso se ofrece");
  assert.equal(where(both, ruth[0]!.number)!.group, "later", "el siguiente espera aparte");

  // Titus has no open work of that task left: Ruth moves up by itself.
  const done = build([bucket("RUT", "2026-11-01T00:00:00Z", ruth), bucket("TIT", "2026-10-01T00:00:00Z", [])]);
  assert.equal(where(done, ruth[0]!.number)!.group, "free");
  // What is left of Titus is taken by somebody else: nothing to start there, so Ruth is offered.
  const taken = build([bucket("RUT", "2026-11-01T00:00:00Z", ruth), bucket("TIT", "2026-10-01T00:00:00Z", [titus[1]!])]);
  assert.equal(where(taken, ruth[0]!.number)!.group, "free", "lo que queda del libro actual ya lo tiene otra persona");

  // Projects with no start date cannot be ordered: nothing is held back.
  const undated = build([bucket("RUT", "", ruth), bucket("TIT", "", titus)]);
  assert.equal(where(undated, ruth[0]!.number)!.group, "free");
});

await test("lo que espera a otro trabajo no retiene el libro siguiente: Efesios reanudado se afina mientras Nehemías se traduce", () => {
  // Nehemiah's tuning waits on its translation (the second task here waits on the first, chapter by chapter);
  // Ephesians, resumed behind it, has its translation done: its tuning is what whoever tunes can start.
  const tuneBoard = { ...plan, teams: [{ ...plan.teams[0]!, id: "tpl", name: "Traducir TPL" }, { ...plan.teams[0]!, id: "simple", name: "Afinar", waitsFor: [{ taskId: "tpl", scope: "chapter" }] }] } as typeof plan;
  const neh = [issue({ task: "tpl", title: "NEH 1 · Traducir TPL", assignee: "bea", started: true }), issue({ task: "simple", title: "NEH 1 · Afinar" })];
  const eph = [issue({ task: "simple", title: "EPH 1 · Afinar" })];
  const bucket = (projectId: string, at: string, issues: DcsIssue[]): MyTasksProjectBucket => ({ projectId, title: projectId, browseProject: true, board: { ...tuneBoard, projectId, workflowAppliedAt: at }, issues, openIssues: issues, sourceIssues: issues });
  const board = buildBoard({ session: carla, pmOrg: PM, projects: [bucket("NEH", "2026-10-15T00:00:00Z", neh), bucket("EPH", "2026-03-01T00:00:00Z", eph)], decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada", priority: { projectOrder: ["NEH", "EPH"], paused: [] } });
  assert.equal(where(board, neh[1]!.number)!.group, "waiting", "la afinación de Nehemías espera a su traducción");
  assert.equal(where(board, eph[0]!.number)!.group, "free", "la de Efesios se ofrece, aunque vaya detrás en el orden");
  assert.equal(nextCard(board)?.issue.number, eph[0]!.number, "y es lo que hay que hacer ahora");
});

await test("quien administra ordena los proyectos y pone uno en pausa: el orden manda sobre la fecha, y lo pausado espera plegado", () => {
  // Efesios se creó primero, pero se prioriza Ester y luego Esdras; Efesios queda en pausa con una tarea a medias.
  const eph = [issue({ task: "simple", title: "EPH 1 · Traducir Notas" }), issue({ task: "simple", title: "EPH 2 · Traducir Notas", assignee: "carla", started: true })];
  const est = [issue({ task: "simple", title: "EST 1 · Traducir Notas" })];
  const ezr = [issue({ task: "simple", title: "EZR 1 · Traducir Notas" })];
  const bucket = (projectId: string, at: string, issues: DcsIssue[]): MyTasksProjectBucket => ({ projectId, title: projectId, browseProject: true, board: { ...plan, projectId, workflowAppliedAt: at }, issues, openIssues: issues });
  const projects = [bucket("EZR", "2026-10-02T00:00:00Z", ezr), bucket("EPH", "2026-03-01T00:00:00Z", eph), bucket("EST", "2026-10-01T00:00:00Z", est)];
  const build = (priority?: { projectOrder: string[]; paused: string[] }) => buildBoard({ session: carla, pmOrg: PM, projects, decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada", ...(priority ? { priority } : {}) });

  const before = build();
  assert.equal(where(before, eph[0]!.number)!.group, "free", "sin orden, el que se creó primero es el que se trabaja");
  assert.equal(where(before, est[0]!.number)!.group, "later");

  const ordered = build({ projectOrder: ["EST", "EZR"], paused: ["EPH"] });
  assert.equal(where(ordered, est[0]!.number)!.group, "free", "lo primero del orden se ofrece");
  assert.equal(where(ordered, ezr[0]!.number)!.group, "later", "el siguiente del orden espera, aunque tenga fecha");
  assert.deepEqual(ordered.paused.map((c) => c.issue.number).sort(), eph.map((i) => i.number).sort(), "lo de Efesios, también lo empezado, espera plegado en «En pausa»");
  assert.equal(where(ordered, eph[1]!.number)!.group, "paused");
  assert.notEqual(nextCard(ordered)?.issue.number, eph[1]!.number, "lo pausado nunca es lo que hay que hacer ahora");
});

await test("una tarea sin equipo que todavía espera a otra no se ofrece: aparece como en espera, con lo que espera", () => {
  // The task of the second phase has people in the plan but no team yet, and its first step is one people join.
  const noTeam = { ...plan, teams: plan.teams.map((task) => (task.id === "afinar" ? { ...task, orgTeamName: undefined } : task)) } as AssignmentsDoc;
  const draft = issue({ task: "tpl", title: "NEH 3:1–4 · TPL", assignee: "bea" });
  const waits = issue({ task: "afinar", title: "NEH 3 · Afinar TPL" });
  // Whoever runs the projects sees the steps of every task, with a team or not: it is to them it was offered.
  const manager = { username: "carla", canManage: true, teams: [] } as never;
  const build = (issues: DcsIssue[]) => buildBoard({ session: manager, pmOrg: PM, projects: [{ projectId: "NEH", title: "Nehemías", browseProject: true, board: noTeam, issues, openIssues: issues }], decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada" });
  const held = build([draft, waits]);
  assert.equal(held.reviews.some((c) => c.issue.number === waits.number), false, "no se puede sumar a un paso de algo que aún espera");
  assert.deepEqual(held.waiting.filter((c) => c.issue.number === waits.number).map((c) => c.holdText), ["Espera a «Traducir TPL» de @bea"]);
  assert.deepEqual(held.waiting.filter((c) => c.issue.number === waits.number).map((c) => c.heldBy), [draft.number], "la tarjeta lleva a lo que la frena");
  // Once what it waited for is closed, the step is offered.
  const free = build([waits]);
  assert.equal(free.reviews.some((c) => c.issue.number === waits.number), true);
});

await test("quien gestiona ve lo libre de una tarea de otro equipo aunque su primer paso no sea de sumarse (las listas de Armonización)", () => {
  // A task of a team the manager is not on, whose first step is a checklist: nobody joins it, it is begun whole.
  const listTask = { id: "armonizar", name: "Armonizar Notas", phaseId: "p2", memberIds: ["bea"], orgTeamName: "Armonización", rules: [], steps: [{ id: "lista", name: "Notas frente a los textos", solverAppId: "fcr-checklist", closing: "checklist" }, { id: "acuerdo", name: "Acuerdo", closing: "consensus", claimMode: "pool", minAssignees: 2 }] };
  const withList = { ...plan, teams: [...plan.teams, listTask] } as unknown as AssignmentsDoc;
  const list = issue({ task: "armonizar", title: "NEH 1 · Armonizar Notas" });
  const manager = { username: "abel", canManage: true, teams: [] } as never;
  const board = buildBoard({ session: manager, pmOrg: PM, projects: [{ projectId: "NEH", title: "Nehemías", browseProject: true, board: withList, issues: [list], openIssues: [list] }], decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada" });
  assert.deepEqual(board.free.map((c) => c.issue.number), [list.number], "está entre lo libre, como para su equipo");
  assert.equal(board.free[0]!.action.kind, "begin", "y se puede empezar");
  // Somebody who is not on that team and does not manage still does not see it.
  const outsider = buildBoard({ session: { username: "eva", teams: [] } as never, pmOrg: PM, projects: [{ projectId: "NEH", title: "Nehemías", browseProject: true, board: withList, issues: [list], openIssues: [list] }], decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada" });
  assert.equal([...outsider.free, ...outsider.reviews, ...outsider.todo].some((c) => c.issue.number === list.number), false);
});

await test("lo libre se ofrece un capítulo a la vez: en un capítulo, tarea por tarea en el orden del plan, y en cada tarea por versículo", () => {
  // Made in the order a plan makes them, which is not the order they are read in.
  const later = issue({ task: "tpl", title: "NEH 2:1–8 · Traducir TPL" });
  const notes = issue({ task: "simple", title: "NEH 1:1–8 · Traducir Notas" });
  const second = issue({ task: "tpl", title: "NEH 1:9–11 · Traducir TPL" });
  const first = issue({ task: "tpl", title: "NEH 1:1–8 · Traducir TPL" });
  const tenth = issue({ task: "tpl", title: "NEH 10 · Traducir TPL" });
  const article = issue({ task: "simple", title: "NEH · Traducir Notas · gracia" });
  const free = boardFor([later, notes, second, first, tenth, article]).free.map((card) => card.issue.number);
  // All of chapter 1's first task, then its second task; then chapter 2, and chapter 2 before chapter 10. The
  // article, which is of no passage, after the passages.
  assert.deepEqual(free, [first, second, notes, later, tenth, article].map((row) => row.number));
  assert.equal(nextCard(boardFor([later, notes, second, first, tenth, article]))?.issue.number, first.number, "lo primero que se ofrece es el principio del libro");
});

await test("un capítulo se entrega entero antes de empezar el siguiente: el TPL y luego el TPS del capítulo 1, después el capítulo 2", () => {
  // Tuning had the challenges of the TPL and the TPS of chapter 1 mixed by verse with nothing finished (15 October).
  const tps1a = issue({ task: "simple", title: "NEH 1:1–4 · Traducir Notas" });
  const tpl2 = issue({ task: "tpl", title: "NEH 2:1–3 · Traducir TPL" });
  const tpl1b = issue({ task: "tpl", title: "NEH 1:5–11 · Traducir TPL" });
  const tps1b = issue({ task: "simple", title: "NEH 1:5–11 · Traducir Notas" });
  const tpl1a = issue({ task: "tpl", title: "NEH 1:1–4 · Traducir TPL" });
  const free = boardFor([tps1a, tpl2, tpl1b, tps1b, tpl1a]).free.map((card) => card.issue.number);
  assert.deepEqual(free, [tpl1a, tpl1b, tps1a, tps1b, tpl2].map((row) => row.number));
});

await test("en una misma tarea de un capítulo, lo que ya tiene trabajo hecho va primero; pero no salta a otro capítulo", () => {
  // Ezra came from translationCore with the challenges of chapter 4 half done.
  const one = issue({ task: "tpl", title: "NEH 4:1–2 · Traducir TPL" });
  const half = issue({ task: "tpl", title: "NEH 4:6–7 · Traducir TPL", progress: { done: [], seats: { revisar: [] }, work: { revisar: { done: 131, total: 138 } } } });
  const three = issue({ task: "tpl", title: "NEH 4:3–5 · Traducir TPL" });
  const notes = issue({ task: "simple", title: "NEH 4:1–2 · Traducir Notas", progress: { done: [], seats: { revisar: [] }, work: { revisar: { done: 3, total: 9 } } } });
  const earlier = issue({ task: "tpl", title: "NEH 3:1–2 · Traducir TPL" });
  const free = boardFor([one, notes, three, half, earlier]).free.map((card) => card.issue.number);
  assert.deepEqual(free, [earlier, half, one, three, notes].map((row) => row.number));
  assert.equal(nextCard(boardFor([one, notes, three, half]))?.issue.number, half.number, "en el capítulo 4, se sigue donde se iba");
});

await test("al terminar un paso se sigue con el siguiente si es de la misma persona; la revisión de otros no se abre", () => {
  // Studied, then drafted by whoever has the subtarea, then reviewed by somebody else and confirmed by the author.
  const steps = [
    { id: "estudio", name: "Estudio", solverAppId: "study" },
    { id: "borrador", name: "Borrador", solverAppId: "helps-review" },
    { id: "pares", name: "Revisión", solverAppId: "pair-review", closing: "approval", claimMode: "exclusive", includeAuthorInApproval: true, excludeIssueAssignee: true, excludePriorStepIds: ["borrador"] },
  ] as unknown as TaskStep[];
  const at = (done: string[], seats?: Record<string, string[]>) => issue({ task: "simple", title: "NEH 1:1–2 · Traducir Notas", assignee: "carla", started: true, progress: { done, seats } });

  assert.equal(nextStepOfMine("carla", steps, at([]))?.id, "estudio");
  assert.equal(nextStepOfMine("carla", steps, at(["estudio"]))?.id, "borrador", "tras estudiar, el borrador");
  assert.equal(nextStepOfMine("bea", steps, at(["estudio"])), undefined, "la subtarea de otra persona no se sigue");
  assert.equal(nextStepOfMine("carla", steps, at(["estudio", "borrador"])), undefined, "la revisión que nadie ha tomado es de otros");
  // Somebody reviews it: the author's part there is to confirm after them. The card offers it; nobody is taken to it.
  assert.equal(nextStepOfMine("carla", steps, at(["estudio", "borrador"], { pares: ["bea"] })), undefined);
  assert.equal(nextStepOfMine("carla", steps, at(["estudio", "borrador", "pares"])), undefined, "con todo hecho solo queda entregar");
  assert.equal(nextStepOfMine("carla", [], at([])), undefined);
});

await test("en una ronda que responden todos, quien ya respondió todo la ve en espera hasta que respondan los demás", () => {
  const round = {
    ...plan,
    teams: [
      ...plan.teams,
      { id: "ronda", name: "Desafíos", phaseId: "p2", memberIds: ["carla", "bea", "ana"], orgTeamName: "Equipo", rules: [], steps: [{ id: "revisar", name: "Revisar desafíos", actionLabel: "Revisar", solverAppId: "afinar-notas", closing: "consensus", claimMode: "pool", minAssignees: 2, maxAssignees: 6 }] },
    ],
  } as unknown as AssignmentsDoc;
  const session = (login: string) => ({ username: login, canManage: false, teams: [{ id: 1, name: "Equipo", organization: { name: PM } }] }) as never;
  const boardOf = (login: string, progress: Parameters<typeof issue>[0]["progress"]) => {
    const issues = [issue({ task: "ronda", title: "NEH 1:1–4 · Desafíos", progress })];
    return buildBoard({ session: session(login), pmOrg: PM, projects: [{ projectId: "NEH", title: "Nehemías", browseProject: true, board: round, issues, openIssues: issues }], decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada" });
  };
  const seats = { revisar: ["carla", "bea"] };
  const during = boardOf("carla", { seats, work: { revisar: { done: 10, total: 90 } } });
  assert.equal(during.doing[0]?.action.kind, "continue", "mientras le quedan puntos, es suya");
  const after = boardOf("carla", { seats, answered: { revisar: ["carla"] }, work: { revisar: { done: 30, total: 90 } } });
  assert.equal(after.doing.length, 0);
  assert.deepEqual(after.waiting.map((c) => c.action), [{ kind: "none", why: "othersAnswer", step: round.teams.find((t) => t.id === "ronda")!.steps![0] }], "respondió todo: espera a los demás, y aún puede abrirla");
  assert.equal(boardOf("bea", { seats, answered: { revisar: ["carla"] }, work: { revisar: { done: 30, total: 90 } } }).doing[0]?.action.kind, "continue", "a quien le falta responder le sigue tocando");
  const all = boardOf("carla", { seats, answered: { revisar: ["carla", "bea"] }, work: { revisar: { done: 90, total: 90 } } });
  assert.equal(all.doing[0]?.action.kind, "continue", "con todas las respuestas, vuelve a ser de hacer: ya se puede cerrar");
  // Among what waits it comes first: it is the one the person has worked on.
  const issues = [issue({ task: "afinar", title: "NEH 1 · Afinar TPL" }), issue({ task: "ronda", title: "NEH 3:1–4 · Desafíos", progress: { seats, answered: { revisar: ["carla"] }, work: { revisar: { done: 30, total: 90 } } } })];
  const mixed = buildBoard({ session: session("carla"), pmOrg: PM, projects: [{ projectId: "NEH", title: "Nehemías", browseProject: true, board: round, issues, openIssues: issues }], decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada" });
  if (mixed.waiting.length > 1) assert.equal(mixed.waiting[0]!.action.kind === "none" && mixed.waiting[0]!.action.why, "othersAnswer", "antes que lo que aún no empieza");
});

await test("un paso que alguien tomó para hacerlo, con todo su trabajo hecho, pide terminarlo y no abrir otra vez la herramienta", () => {
  const steps = [
    { id: "alinear", name: "Alinear", actionLabel: "Alinear", solverAppId: "afinar-alineacion", closing: "self", claimMode: "exclusive" },
    { id: "revisar", name: "Revisar la alineación", solverAppId: "afinar-alineacion", closing: "consensus", claimMode: "pool", minAssignees: 2, excludePriorStepIds: ["alinear"] },
  ];
  const aligning = { ...plan, teams: [...plan.teams, { id: "alinear", name: "Alinear TPL", phaseId: "p2", memberIds: ["carla", "bea"], orgTeamName: "Equipo", rules: [], steps }] } as unknown as AssignmentsDoc;
  const at = (work: { done: number; total: number }) => {
    const issues = [issue({ task: "alinear", title: "NEH 1:1–4 · Alinear TPL", progress: { seats: { alinear: ["carla"] }, work: { alinear: work } } })];
    return buildBoard({ session: carla, pmOrg: PM, projects: [{ projectId: "NEH", title: "Nehemías", browseProject: true, board: aligning, issues, openIssues: issues }], decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada" });
  };
  assert.equal(at({ done: 2, total: 4 }).doing[0]?.action.kind, "continue", "mientras quedan versículos, la herramienta");
  assert.deepEqual(at({ done: 4, total: 4 }).doing[0]?.action, { kind: "approveStep", step: aligning.teams.find((t) => t.id === "alinear")!.steps![0] }, "con los cuatro hechos, terminar el paso");
});

await test("una subtarea añadida a mano se llama como la llamó quien la añadió, no como la tarea y el pasaje", () => {
  const order = (itemIds: string[]) => `<!-- gateway-work-order ${JSON.stringify({ schema: "gateway-work-order-1", key: "k", book: "NEH", teamId: "tpl", resource: "tpl", portionIds: ["p1"], itemIds })} -->`;
  const asked = { ...issue({ task: "tpl", title: "NEH 1:12–16 · Corrección 1:12: «arrecifes ocultos» no se entiende · así" }), body: order(["extra:x-93f193ea"]) } as DcsIssue;
  const usual = { ...issue({ task: "tpl", title: "NEH 1:12–16 · TPL" }), body: order(["porcion:1:12-16"]) } as DcsIssue;
  assert.equal(ownTitleOf(asked), "Corrección 1:12: «arrecifes ocultos» no se entiende · así");
  assert.equal(ownTitleOf(usual), "", "el trabajo de siempre se llama por su tarea y su pasaje");
  assert.equal(ownTitleOf(issue({ task: "tpl", title: "NEH 1:12–16 · Corrección" })), "", "sin la marca de trabajo añadido, tampoco");
  const board = boardFor([asked, usual]);
  assert.equal(where(board, asked.number)?.ownTitle, "Corrección 1:12: «arrecifes ocultos» no se entiende · así");
  assert.equal(where(board, asked.number)?.place, "1:12–16", "y sigue sabiendo de qué pasaje es");
});

await test("la tarjeta de la tarea que pidió correcciones dice cuántas volvieron", () => {
  const order = (itemIds: string[]) => `<!-- gateway-work-order ${JSON.stringify({ schema: "gateway-work-order-1", key: itemIds.join(), book: "NEH", teamId: "tpl", resource: "tpl", portionIds: ["p1"], itemIds })} -->`;
  const asker = { ...issue({ task: "tpl", title: "NEH 1:1–25 · Validar" }), body: order(["porcion:1:1-25"]) } as DcsIssue;
  const first = { ...issue({ task: "tpl", title: "NEH 1:12 · Corrección 1:12: no se entiende" }), body: order(["extra:x-1"]) } as DcsIssue;
  const settings = { extraWork: [{ id: "x-1", taskId: "tpl", title: "Corrección 1:12: no se entiende", askedIn: asker.number }, { id: "x-2", taskId: "tpl", title: "Corrección 1:1: otra", askedIn: asker.number }] };
  const build = (issues: DcsIssue[], open: DcsIssue[]) =>
    buildBoard({ session: carla, pmOrg: PM, projects: [{ projectId: "NEH", title: "Nehemías", browseProject: true, board: { ...plan, settings } as AssignmentsDoc, issues, openIssues: open }], decisionIssues: [], closedIssues: [], cursor: emptyCursor(), myLevel: "habilitada" });
  assert.deepEqual(where(build([asker, first], [asker, first]), asker.number)?.corrections, { total: 2, open: 1 }, "una sigue en curso; la otra ya se cerró");
  assert.deepEqual(where(build([asker], [asker]), asker.number)?.corrections, { total: 2, open: 0 }, "cerradas las dos, volvieron todas");
  assert.equal(where(build([asker, first], [asker, first]), first.number)?.corrections, undefined, "quien corrige no pidió nada");
  assert.deepEqual(where(build([asker, first], [asker, first]), first.number)?.askedBack, { in: asker.number }, "la tarjeta de la corrección dice que fue pedida, y desde dónde");
  assert.equal(where(build([asker, first], [asker, first]), asker.number)?.askedBack, undefined);
  // Entre cincuenta tarjetas a las que sumarse, la corrección pedida va primero, y lo demás sigue en su orden.
  const cards = [{ id: "a" }, { id: "b", askedBack: { in: 1 } }, { id: "c" }, { id: "d", askedBack: { in: 2 } }];
  assert.deepEqual(correctionsFirst(cards).map((card) => card.id), ["b", "d", "a", "c"]);
  assert.equal(where(boardFor([asker]), asker.number)?.corrections, undefined, "sin correcciones pedidas, la tarjeta no dice nada");
});

await test("después de 1:1–4 se ofrece mi 1:5–6, aunque haya libres", () => {
  const done = issue({ task: "par", title: "NEH 1:1–4 · Traducir TPS", assignee: "carla", started: true, progress: { done: ["borrador"], seats: { borrador: ["carla"] } } });
  const mine = issue({ task: "par", title: "NEH 1:5–6 · Traducir TPS", assignee: "carla" });
  const free = issue({ task: "par", title: "NEH 1:3–4 · Traducir TPS" });
  const board = boardFor([done, free, mine]);
  assert.equal(nextPassage(board, done.number)?.issue.number, mine.number);
});

await test("sin nada mío, se ofrece el primer pasaje libre de la misma tarea, después del mío", () => {
  const done = issue({ task: "par", title: "NEH 1:5–6 · Traducir TPS", assignee: "carla", started: true, progress: { done: ["borrador"], seats: { borrador: ["carla"] } } });
  const before = issue({ task: "par", title: "NEH 1:1–4 · Traducir TPS" });
  const later = issue({ task: "par", title: "NEH 1:9–12 · Traducir TPS" });
  const next = issue({ task: "par", title: "NEH 1:7–8 · Traducir TPS" });
  const board = boardFor([done, before, later, next]);
  assert.equal(nextPassage(board, done.number)?.issue.number, next.number);
  assert.equal(nextPassage(board, done.number)?.group, "free");
});

await test("no se ofrece otra tarea ni algo que espera a otros", () => {
  const done = issue({ task: "par", title: "NEH 1:1–4 · Traducir TPS", assignee: "carla", started: true, progress: { done: ["borrador"], seats: { borrador: ["carla"] } } });
  const otherTask = issue({ task: "tpl", title: "NEH 1:5–6 · Traducir TPL" });
  const waitingOnOthers = issue({ task: "par", title: "NEH 1:7–8 · Traducir TPS", assignee: "carla", started: true, progress: { done: ["borrador"], seats: { borrador: ["carla"] } } });
  const board = boardFor([done, otherTask, waitingOnOthers]);
  assert.equal(where(board, waitingOnOthers.number)?.action.kind, "none");
  assert.equal(nextPassage(board, done.number), undefined);
});

await test("si lo libre está antes en el libro, se ofrece igual", () => {
  const done = issue({ task: "par", title: "NEH 1:9–12 · Traducir TPS", assignee: "carla", started: true, progress: { done: ["borrador"], seats: { borrador: ["carla"] } } });
  const first = issue({ task: "par", title: "NEH 1:1–4 · Traducir TPS" });
  assert.equal(nextPassage(boardFor([done, first]), done.number)?.issue.number, first.number);
});

await test("con el borrador hecho y la revisión por hacer, queda un paso de otra persona", () => {
  const drafted = issue({ task: "par", title: "NEH 1:1–4 · Traducir TPS", assignee: "carla", started: true, progress: { done: ["borrador"], seats: { borrador: ["carla"] } } });
  const all = issue({ task: "par", title: "NEH 1:5–6 · Traducir TPS", assignee: "carla", started: true, progress: { done: ["borrador", "pares"], seats: { borrador: ["carla"], pares: ["bea"] } } });
  const board = boardFor([drafted, all]);
  assert.equal(othersStepLeft(where(board, drafted.number)!), true);
  assert.equal(othersStepLeft(where(board, all.number)!), false);
});

await test("al volver para entregar: nunca desde la lista guardada, y se entrega solo lo que sigue siendo mío y abierto", () => {
  const ready = issue({ task: "simple", title: "NEH 30 · Traducir Notas", assignee: "carla", started: true, progress: { done: ["borrador", "repaso"] } });
  const card = where(boardFor([ready]), ready.number)!;
  assert.equal(card.action.kind, "deliver");
  assert.equal(handInOnArrival(card, true), "skip", "la lista guardada en el aparato puede ser vieja");
  assert.equal(handInOnArrival(card, false), "read", "se lee otra vez antes de entregar");
  assert.equal(handInOnArrival(undefined, false), "read", "sin tarjeta, solo para saber si ya se entregó");
  const closed = { ...ready, state: "closed" } as DcsIssue;
  assert.equal(handInOnArrival({ ...card, issue: closed }, false), "already");
  const goingIssue = issue({ task: "tpl", title: "NEH 31 · Traducir TPL", assignee: "carla", started: true });
  const going = where(boardFor([goingIssue]), goingIssue.number)!;
  assert.equal(handInOnArrival(going, false), "skip", "lo que no está para entregar: la tarjeta dice qué falta");

  assert.equal(handInAfterRead(ready, card, "carla"), "deliver");
  assert.equal(handInAfterRead(closed, card, "carla"), "already", "otra pestaña o quien coordina ya lo entregó");
  assert.equal(handInAfterRead(closed, undefined, "carla"), "already");
  const taken = { ...ready, assignee: { login: "bea" }, assignees: [{ login: "bea" }] } as unknown as DcsIssue;
  assert.equal(handInAfterRead(taken, card, "carla"), "skip", "ya no es suya: no se entrega");
  assert.equal(handInAfterRead(ready, undefined, "carla"), "skip");
  const sentBack = issue({ task: "simple", title: "NEH 30 · Traducir Notas", assignee: "carla", started: true, progress: { done: ["repaso"] } });
  assert.equal(handInAfterRead({ ...sentBack, number: ready.number } as DcsIssue, card, "carla"), "skip", "le devolvieron el trabajo mientras volvía: ya no está todo hecho");
  // The study of the chapter, done in another passage: the card counts it, the subtarea read again does not have it yet.
  const onceCard = { ...card, task: { ...card.task!, steps: card.task!.steps!.map((s) => (s.id === "borrador" ? { ...s, scope: "chapter-once" } : s)) } } as BoardCard;
  const withoutOnce = issue({ task: "simple", title: "NEH 30 · Traducir Notas", assignee: "carla", started: true, progress: { done: ["repaso"] } });
  assert.equal(handInAfterRead({ ...withoutOnce, number: ready.number } as DcsIssue, onceCard, "carla"), "deliver", "el estudio hecho en otro pasaje no se reabre: se entrega");
});

await test("una decisión no se ofrece como paso para unirse: quien coordina no la ve como otra tarea del equipo", () => {
  // Abel, 3 December: «Palabras clave TPS · Esdras 1:7» with «Revisar», beside the chapter's own card. It was a
  // proposal to decide (`EZR 1:7 · Decidir: …`), offered to whoever manages as a pool step to join.
  const chapter = issue({ task: "afinar", title: "NEH 2:1–20 · TPL", progress: { seats: { notas: ["ana"] } } });
  const proposal = {
    ...issue({ task: "afinar", title: "NEH 2:7 · Decidir: propuesta de @bea" }),
    body: encodeWorkOrderMarker({ key: "afinar|decision:bea-x", teamId: "afinar", teamName: "", book: "NEH", resource: "tpl", chapter: 2, portionIds: ["decision:bea-x"], itemIds: [], itemTypes: [], label: "2:7 · Decisión", parentIssue: chapter.number }),
  } as DcsIssue;
  const manager = { username: "abel", canManage: true, teams: [] } as never;
  const board = boardFor([chapter, proposal], { session: manager });
  assert.equal(where(board, proposal.number), undefined, "la decisión no sale como «Revisar» en un paso del equipo");
  assert.equal(where(board, chapter.number)?.action.kind, "claimStep", "la tarjeta del capítulo sigue ofreciendo su paso");
  const team = boardFor([chapter, proposal]);
  assert.equal(where(team, proposal.number)?.action.kind, "vote", "quien es del equipo la sigue viendo para votar");
});

console.log(`\nverify-my-tasks-board: ${passed} checks passed.`);
