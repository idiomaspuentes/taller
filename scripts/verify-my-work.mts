/**
 * «Mi trabajo» (1 December 2026): the person's subtareas («Mías»), somebody else's where they took part («En las que
 * participé») and the group's they joined («Grupales»), by book, the newest first; what is kept in the device and
 * brought up to date with what changed.
 */
import assert from "node:assert/strict";
import type { DcsIssue } from "@ip-lms/dcs-client";
import { keepShowDone, keptShowDone, workShown, commentedBy, commentIssueNumber, mergeWork, monthDays, monthOfDays, myWork, periodBounds, stepMonth, workEntry, workIn, workTotals } from "../src/domain/myWork";
import { opensTheTask } from "../src/domain/myTasksBoard";
import { formatChatEvent } from "../src/domain/chatEvent";
import { forgetOpenedFrom, markThen, noteOpenedFrom, openedFromScreen, toolShownFor, returnFromTool, takeReturnTo } from "../src/domain/returnTo";
import { encodeTaskProgressMarker } from "../src/domain/taskProgress";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

type Step = { seated?: string[]; approved?: string[]; doneBy?: string; doneAt?: string };
let n = 0;
function issue(opts: { project: string; owner?: string; closedAt?: string; updatedAt?: string; steps?: Step[]; brought?: boolean; number?: number }): DcsIssue {
  n++;
  const steps = Object.fromEntries(
    (opts.steps ?? []).map((s, i) => [`s${i}`, { assignees: s.seated ?? [], approvals: s.approved ?? [], ...(s.doneBy ? { done: { by: s.doneBy, at: s.doneAt ?? "2026-11-20T10:00:00Z" } } : {}) }]),
  );
  const progress = encodeTaskProgressMarker({ schema: "gateway-task-progress-2", doneStepIds: [], steps, ...(opts.brought ? { brought: { from: "tc", at: "2026-10-01T00:00:00Z" } } : {}) } as never);
  return {
    id: opts.number ?? n,
    number: opts.number ?? n,
    title: `${opts.project} 1:${n} · TPL`,
    state: opts.closedAt ? "closed" : "open",
    closed_at: opts.closedAt ?? null,
    updated_at: opts.updatedAt ?? opts.closedAt ?? "2026-11-01T10:00:00Z",
    body: `- Tarea: **Traducir TPL**\n- Fase: **Traducción**\n\n${progress}`,
    milestone: { title: opts.project },
    labels: [{ name: "pm/tarea:tpl" }, { name: "pm/estado:en-curso" }],
    assignee: opts.owner ? { login: opts.owner } : null,
    assignees: opts.owner ? [{ login: opts.owner }] : [],
  } as unknown as DcsIssue;
}

test("a subtarea assigned to the person is «Mías», finished or not, whatever the case of the login", () => {
  assert.equal(workEntry(issue({ project: "NEH", owner: "Carla" }), "carla")?.list, "mine");
  const done = workEntry(issue({ project: "NEH", owner: "carla", closedAt: "2026-11-28T10:00:00Z" }), "carla")!;
  assert.equal(done.list, "mine");
  assert.equal(done.closed, true);
  assert.equal(done.at, "2026-11-28T10:00:00Z");
});

test("somebody else's subtarea counts only when the person sat, approved, closed a step or commented", () => {
  assert.equal(workEntry(issue({ project: "NEH", owner: "ana" }), "carla"), undefined);
  assert.deepEqual(workEntry(issue({ project: "NEH", owner: "ana", steps: [{ seated: ["carla"] }] }), "carla")?.roles, ["seated"]);
  assert.deepEqual(workEntry(issue({ project: "NEH", owner: "ana", steps: [{ approved: ["carla"] }] }), "carla")?.roles, ["approved"]);
  const closed = workEntry(issue({ project: "NEH", owner: "ana", steps: [{ doneBy: "carla" }] }), "carla")!;
  assert.equal(closed.list, "tookPart");
  assert.equal(closed.owner, "ana");
  assert.deepEqual(workEntry(issue({ project: "NEH", owner: "ana" }), "carla", "2026-11-21T10:00:00Z")?.roles, ["commented"]);
});

test("a subtarea nobody has is «Grupales» once the person joined it", () => {
  assert.equal(workEntry(issue({ project: "EZR" }), "carla"), undefined);
  const group = workEntry(issue({ project: "EZR", steps: [{ seated: ["ana", "carla"] }] }), "carla")!;
  assert.equal(group.list, "group");
  assert.equal(group.owner, undefined);
});

test("the person's own subtarea stays «Mías» even when they also reviewed a step in it", () => {
  assert.equal(workEntry(issue({ project: "NEH", owner: "carla", steps: [{ seated: ["carla"] }] }), "carla")?.list, "mine");
});

test("work brought from before Taller is nobody's here", () => {
  assert.equal(workEntry(issue({ project: "EZR", owner: "carla", brought: true }), "carla"), undefined);
  assert.equal(workEntry(issue({ project: "EZR", brought: true, steps: [{ seated: ["carla"] }] }), "carla"), undefined);
});

test("only the lines that name it are kept of the body, not the markers", () => {
  const entry = workEntry(issue({ project: "NEH", owner: "carla" }), "carla")!;
  assert.equal(entry.body, "- Tarea: **Traducir TPL**\n- Fase: **Traducción**");
  assert.deepEqual(entry.labels, []);
});

test("by book, the book with the newest work first and the newest first in each", () => {
  const entries = [
    workEntry(issue({ project: "EZR", owner: "carla", closedAt: "2026-11-10T10:00:00Z" }), "carla")!,
    workEntry(issue({ project: "NEH", owner: "carla", closedAt: "2026-11-20T10:00:00Z" }), "carla")!,
    workEntry(issue({ project: "EZR", owner: "carla", closedAt: "2026-11-25T10:00:00Z" }), "carla")!,
    workEntry(issue({ project: "EST", steps: [{ seated: ["carla"] }] }), "carla")!,
  ];
  const work = myWork(entries);
  assert.equal(work.mine.count, 3);
  assert.deepEqual(work.mine.books.map((b) => b.projectId), ["EZR", "NEH"]);
  assert.deepEqual(work.mine.books[0]!.entries.map((e) => e.closedAt), ["2026-11-25T10:00:00Z", "2026-11-10T10:00:00Z"]);
  assert.equal(work.group.count, 1);
  assert.equal(work.tookPart.count, 0);
  assert.deepEqual(work.tookPart.books, []);
});

test("brought up to date: a subtarea read again replaces what was kept, or drops it when the person left it", () => {
  const seated = issue({ project: "NEH", number: 500, owner: "ana", steps: [{ seated: ["carla"] }] });
  const kept = mergeWork(undefined, [seated, issue({ project: "NEH", owner: "ana" })], [], "carla", "2026-11-20T00:00:00Z");
  assert.deepEqual(kept.entries.map((e) => e.number), [500]);
  // Carla left the seat: what was kept of it goes.
  const left = mergeWork(kept, [{ ...seated, body: issue({ project: "NEH", owner: "ana" }).body }], [], "carla", "2026-11-21T00:00:00Z");
  assert.deepEqual(left.entries, []);
  assert.equal(left.readAt, "2026-11-21T00:00:00Z");
  // What did not change is not read again, and stays.
  const still = mergeWork(kept, [], [], "carla", "2026-11-22T00:00:00Z");
  assert.deepEqual(still.entries.map((e) => e.number), [500]);
});

test("a comment is remembered: the subtarea read again later still counts it", () => {
  const theirs = issue({ project: "NEH", number: 600, owner: "ana" });
  const first = mergeWork(undefined, [theirs], [{ number: 600, at: "2026-11-19T12:00:00Z" }], "carla", "2026-11-20T00:00:00Z");
  assert.deepEqual(first.entries.map((e) => [e.number, e.list, e.roles]), [[600, "tookPart", ["commented"]]]);
  const again = mergeWork(first, [{ ...theirs, updated_at: "2026-11-23T00:00:00Z" }], [], "carla", "2026-11-23T00:00:00Z");
  assert.deepEqual(again.entries.map((e) => e.number), [600]);
  assert.deepEqual(again.commented, { 600: "2026-11-19T12:00:00Z" });
  assert.equal(again.entries[0]!.at, "2026-11-19T12:00:00.000Z", "it counts on the day Carla commented, not the day it changed");
});

test("the subtarea a comment belongs to comes from its address", () => {
  assert.equal(commentIssueNumber({ issue_url: "https://git.door43.org/api/v1/repos/es-419_gl/taller/issues/1474" }), 1474);
  assert.equal(commentIssueNumber({ issue_url: "" }), undefined);
  assert.equal(commentIssueNumber({}), undefined);
});

test("the date of the work is the person's: their subtarea closing, their last step or comment, or else its last change", () => {
  const step = workEntry(issue({ project: "NEH", owner: "ana", updatedAt: "2026-11-30T10:00:00Z", steps: [{ doneBy: "carla", doneAt: "2026-11-12T10:00:00Z" }] }), "carla")!;
  assert.equal(step.at, "2026-11-12T10:00:00.000Z");
  const later = workEntry(issue({ project: "NEH", owner: "ana", updatedAt: "2026-11-30T10:00:00Z", steps: [{ doneBy: "carla", doneAt: "2026-11-12T10:00:00Z" }] }), "carla", "2026-11-14T10:00:00Z")!;
  assert.equal(later.at, "2026-11-14T10:00:00.000Z");
  const seat = workEntry(issue({ project: "EZR", updatedAt: "2026-11-30T10:00:00Z", steps: [{ seated: ["carla"] }] }), "carla")!;
  assert.equal(seat.at, "2026-11-30T10:00:00Z");
  const open = workEntry(issue({ project: "NEH", owner: "carla", updatedAt: "2026-11-29T10:00:00Z" }), "carla")!;
  assert.equal(open.at, "2026-11-29T10:00:00Z");
});

test("filtered by dates: this week from Monday, this month from the 1st, or from one day to another, both included", () => {
  // Tuesday 1 December 2026, 15:00 local.
  const now = new Date(2026, 11, 1, 15, 0);
  const on = (m: number, d: number, h = 10) => workEntry(issue({ project: "NEH", owner: "carla", closedAt: new Date(2026, m, d, h).toISOString() }), "carla")!;
  const entries = [on(10, 29), on(10, 30), on(11, 1), on(9, 15), on(10, 2, 0)];
  const days = (p: Parameters<typeof workIn>[1]) => workIn(entries, p, now).map((e) => new Date(e.at).getDate()).sort((a, b) => a - b);
  assert.equal(workIn(entries, { kind: "all" }, now).length, 5);
  assert.deepEqual(days({ kind: "week" }), [1, 30], "the week started on Monday 30 November");
  assert.deepEqual(days({ kind: "month" }), [1], "December only");
  assert.deepEqual(days({ kind: "days", from: "2026-11-02", to: "2026-11-29" }), [2, 29], "both days whole");
  assert.deepEqual(days({ kind: "days", from: "2026-11-30" }), [1, 30], "only from");
  assert.deepEqual(days({ kind: "days", to: "2026-10-31" }), [15], "only to");
  assert.equal(periodBounds({ kind: "days" }, now).from, -Infinity, "no dates yet: everything");
});

test("a whole month in one tap: its first and last day, February and leap years included", () => {
  assert.deepEqual(monthDays({ year: 2026, month: 10 }), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(monthDays({ year: 2026, month: 11 }), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(monthDays({ year: 2028, month: 1 }), { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(monthDays({ year: 2027, month: 1 }), { from: "2027-02-01", to: "2027-02-28" });
  const now = new Date(2026, 11, 1, 15, 0);
  const on = (m: number, d: number) => workEntry(issue({ project: "NEH", owner: "carla", closedAt: new Date(2026, m, d, 10).toISOString() }), "carla")!;
  const picked = workIn([on(9, 31), on(10, 1), on(10, 30), on(11, 1)], { kind: "days", ...monthDays({ year: 2026, month: 10 }) }, now);
  assert.deepEqual(picked.map((e) => new Date(e.at).getDate()), [1, 30], "November only, both ends whole");
});

test("the month stays marked while the dates are that month, and not once one is changed by hand", () => {
  assert.deepEqual(monthOfDays({ kind: "days", ...monthDays({ year: 2026, month: 1 }) }), { year: 2026, month: 1 });
  assert.equal(monthOfDays({ kind: "days", from: "2026-11-01", to: "2026-11-29" }), undefined);
  assert.equal(monthOfDays({ kind: "days", from: "2026-11-02", to: "2026-11-30" }), undefined);
  assert.equal(monthOfDays({ kind: "days", from: "2026-11-01" }), undefined);
  assert.equal(monthOfDays({ kind: "month" }), undefined);
});

test("the arrows go a month back or on, across the year, and never past this month", () => {
  const now = new Date(2026, 11, 2);
  assert.deepEqual(stepMonth({ year: 2026, month: 0 }, -1, now), { year: 2025, month: 11 });
  assert.deepEqual(stepMonth({ year: 2025, month: 11 }, 1, now), { year: 2026, month: 0 });
  assert.deepEqual(stepMonth({ year: 2026, month: 10 }, 1, now), { year: 2026, month: 11 });
  assert.deepEqual(stepMonth({ year: 2026, month: 11 }, 1, now), { year: 2026, month: 11 }, "no work in the future");
  assert.deepEqual(stepMonth({ year: 2026, month: 11 }, -1, now), { year: 2026, month: 10 }, "offered first: the month before this");
});

test("the card says what set its date: a later comment over an earlier step, and the step when it came last", () => {
  const steps = [{ seated: ["carla"], doneBy: "carla", doneAt: "2026-11-12T10:00:00Z" }];
  assert.equal(workEntry(issue({ project: "NEH", owner: "ana", steps }), "carla", "2026-11-14T10:00:00Z")?.role, "commented");
  assert.equal(workEntry(issue({ project: "NEH", owner: "ana", steps }), "carla", "2026-11-10T10:00:00Z")?.role, "closedStep");
  // No date of the person's: the most telling of what they did.
  assert.equal(workEntry(issue({ project: "NEH", owner: "ana", steps: [{ seated: ["carla"], approved: ["carla"] }] }), "carla")?.role, "approved");
  assert.equal(workEntry(issue({ project: "EZR", steps: [{ seated: ["carla"] }] }), "carla")?.role, "seated");
});

test("a subtarea with the person as its second assignee is still theirs", () => {
  const two = { ...issue({ project: "NEH", owner: "ana" }), assignees: [{ login: "ana" }, { login: "carla" }] } as unknown as DcsIssue;
  assert.equal(workEntry(two, "carla")?.list, "mine");
});

test("whose subtarea it is, by the name they have in Door43, or their login when they wrote none", () => {
  const named = { ...issue({ project: "NEH", owner: "ana", steps: [{ seated: ["carla"] }] }), assignee: { login: "ana", full_name: " Ana Ruiz " } } as unknown as DcsIssue;
  const entry = workEntry(named, "carla")!;
  assert.equal(entry.owner, "ana");
  assert.equal(entry.ownerName, "Ana Ruiz");
  assert.equal(workEntry(issue({ project: "NEH", owner: "ana", steps: [{ seated: ["carla"] }] }), "carla")?.ownerName, undefined);
});

test("in numbers, as a table: open, finished and both, each by the person's own, others' and the group's", () => {
  const entries = [
    workEntry(issue({ project: "NEH", owner: "carla" }), "carla")!,
    workEntry(issue({ project: "NEH", owner: "carla", closedAt: "2026-11-20T10:00:00Z" }), "carla")!,
    workEntry(issue({ project: "NEH", owner: "ana", closedAt: "2026-11-21T10:00:00Z", steps: [{ doneBy: "carla" }] }), "carla")!,
    workEntry(issue({ project: "EZR", steps: [{ seated: ["carla"] }] }), "carla")!,
  ];
  assert.deepEqual(workTotals(entries), {
    open: { all: 2, mine: 1, tookPart: 0, group: 1 },
    closed: { all: 2, mine: 1, tookPart: 1, group: 0 },
    all: { all: 4, mine: 2, tookPart: 1, group: 1 },
  });
  const zero = { all: 0, mine: 0, tookPart: 0, group: 0 };
  assert.deepEqual(workTotals([]), { open: zero, closed: zero, all: zero });
});

test("«Mi trabajo» offers a card's button only when it opens the task, never to take or approve a step", () => {
  const step = { id: "pares", name: "Revisión en pares" } as never;
  assert.equal(opensTheTask({ kind: "begin" }), true);
  assert.equal(opensTheTask({ kind: "continue", step }), true);
  assert.equal(opensTheTask({ kind: "deliver" }), true);
  assert.equal(opensTheTask({ kind: "none", why: "othersAnswer", step }), true);
  assert.equal(opensTheTask({ kind: "none", why: "assigneeDelivers", step }), true);
  assert.equal(opensTheTask({ kind: "none", why: "assigneeDelivers" }), false);
  assert.equal(opensTheTask({ kind: "claimStep", step }), false);
  assert.equal(opensTheTask({ kind: "approveStep", step }), false);
  assert.equal(opensTheTask({ kind: "none", why: "hold" }), false);
});

test("a tool opened from «Mi trabajo» closes back to «Mi trabajo», never through «Mis tareas»", () => {
  noteOpenedFrom(7, "mi-trabajo");
  assert.equal(returnFromTool(7, 5_000), "mi-trabajo");
  assert.equal(takeReturnTo(), null, "nothing is left for «Mis tareas» to do on its next visit");
  noteOpenedFrom(8, "mis-tareas");
  assert.equal(returnFromTool(8, 5_000), "mis-tareas");
  assert.deepEqual(takeReturnTo(), { issue: 8 }, "opened from «Mis tareas»: back at its card there, as before");
});

test("a tool's word (hand in, next passage) goes back with it to «Mi trabajo», which acts on it", () => {
  noteOpenedFrom(9, "mi-trabajo");
  markThen(9, "deliver", 1_000);
  assert.equal(returnFromTool(9, 1_500), "mi-trabajo", "never through «Mis tareas»");
  assert.equal(takeReturnTo(), null, "«Mis tareas», visited first, does not hand in what was left for «Mi trabajo»");
  assert.deepEqual(takeReturnTo("mi-trabajo"), { issue: 9, then: "deliver" });
  noteOpenedFrom(15, "mi-trabajo");
  markThen(15, "finished", 1_000);
  assert.equal(returnFromTool(15, 1_200), "mi-trabajo");
  assert.deepEqual(takeReturnTo("mi-trabajo"), { issue: 15, then: "finished" });
  noteOpenedFrom(10, "mi-trabajo");
  markThen(10, "finished", 1_000);
  assert.equal(returnFromTool(10, 60_000), "mi-trabajo");
  assert.equal(takeReturnTo(), null, "a word left long ago is not this tool's, and nothing is left for «Mis tareas»");
  markThen(16, "deliver", 1_000);
  noteOpenedFrom(16, "mis-tareas");
  assert.equal(returnFromTool(16, 1_500), "mis-tareas");
  assert.equal(takeReturnTo("mi-trabajo"), null, "nor the reverse");
  assert.deepEqual(takeReturnTo(), { issue: 16, then: "deliver" }, "opened from «Mis tareas»: the list acts on it, as before");
});

test("a tool's way back names the screen it goes to, while it is open", () => {
  noteOpenedFrom(17, "mi-trabajo");
  assert.equal(openedFromScreen(), "mi-trabajo", "«Volver a mi trabajo»");
  assert.equal(openedFromScreen(), "mi-trabajo", "asking forgets nothing");
  noteOpenedFrom(18, "mis-tareas");
  assert.equal(openedFromScreen(), "mis-tareas");
  forgetOpenedFrom();
  assert.equal(openedFromScreen(), "mis-tareas", "nothing noted: «Volver a mis tareas», as before");
  noteOpenedFrom(19, "mi-trabajo");
  toolShownFor(19);
  assert.equal(openedFromScreen(), "mi-trabajo", "its own tool on screen: still «Mi trabajo»");
  toolShownFor(20);
  assert.equal(openedFromScreen(), "mis-tareas", "another subtarea's tool (one that opened the next): says where its «Cerrar» goes");
  assert.equal(returnFromTool(20, 5_000), "mis-tareas");
  takeReturnTo();
});

test("left some other way (Back, the menu, its own window), a tool's origin is forgotten", () => {
  noteOpenedFrom(14, "mi-trabajo");
  forgetOpenedFrom();
  assert.equal(returnFromTool(14, 5_000), "mis-tareas");
  takeReturnTo();
});

test("where a tool goes back is noted for that subtarea alone, and asked once", () => {
  noteOpenedFrom(11, "mi-trabajo");
  assert.equal(returnFromTool(12, 5_000), "mis-tareas", "another subtarea's tool closing goes to «Mis tareas»");
  assert.equal(returnFromTool(11, 5_000), "mis-tareas", "asked once: forgotten after any tool closed");
  takeReturnTo();
  noteOpenedFrom(13, "mi-trabajo");
  noteOpenedFrom(13, "mis-tareas");
  assert.equal(returnFromTool(13, 5_000), "mis-tareas", "opened again from «Mis tareas»: that is where it goes");
  takeReturnTo();
});

test("a reminder the app posted by itself from the person's device is not her comment: another team's decision stays out of her work", () => {
  const url = (n: number) => `https://git.door43.org/api/v1/repos/es-419_gl/taller/issues/${n}`;
  const reminder = formatChatEvent({ type: "alineacion-recordatorio", emitter: "automatico", issue: 2771, summary: "@AnerG y @Keneramk: ya pasó el plazo…", mentions: ["AnerG", "Keneramk"] });
  const comments = [
    { body: reminder, user: { login: "Elisha" }, issue_url: url(2771), created_at: "2026-12-01T22:36:30Z" },
    { body: "Listo el versículo 3.", user: { login: "elisha" }, issue_url: url(2700), created_at: "2026-12-01T20:00:00Z", updated_at: "2026-12-01T20:05:00Z" },
    { body: "De otra persona", user: { login: "bea" }, issue_url: url(2701), created_at: "2026-12-01T20:00:00Z" },
  ];
  assert.deepEqual(commentedBy(comments, "Elisha"), [{ number: 2700, at: "2026-12-01T20:05:00Z" }]);
  const byHand = formatChatEvent({ type: "alineacion-recordatorio", emitter: "equipo-hoy", issue: 2771, summary: "@AnerG: falta su voto…", mentions: ["AnerG"] });
  assert.deepEqual(commentedBy([{ body: byHand, user: { login: "abelper8" }, issue_url: url(2771), created_at: "2026-12-01T10:00:00Z" }], "abelper8"), [{ number: 2771, at: "2026-12-01T10:00:00Z" }], "recordar a mano sí es algo que hizo");
});

test("the lists hide the finished until the person asks for them, and the choice is kept", () => {
  const open = { number: 1, closed: false } as never;
  const done = { number: 2, closed: true } as never;
  assert.deepEqual(workShown([open, done], false), [open], "hidden: only what is open");
  assert.deepEqual(workShown([open, done], true), [open, done], "asked for: all of it");
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
  assert.equal(keptShowDone(), false, "hidden at first");
  keepShowDone(true);
  assert.equal(keptShowDone(), true, "kept once chosen");
  keepShowDone(false);
  assert.equal(keptShowDone(), false, "hidden again");
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

console.log(`\n${passed} passed`);
