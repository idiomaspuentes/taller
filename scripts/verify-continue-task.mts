/**
 * «Continúa donde lo dejaste» (Abel, 2 December 2026): which task `#/seguir` opens, the half hour a person usually
 * comes in, when the daily notice is due, what it says and where touching it lands.
 */
import assert from "node:assert/strict";
import { cleanOpened, continueTarget, latestOpened, type LastOpened } from "../src/domain/continueTask";
import { LOG_DAYS, noteOpen, slotIn, slotLabel, usualSlot, type OpenLog } from "../src/domain/usualHour";
import { cleanReport, reminderDue, reminderSlot, type ReminderState } from "../src/domain/reminder";
import { reminderOf, type Kept } from "../push-worker/src/reminders";
import { keepTask, readTask, seguirKey, TASK_FRESH_MS } from "../push-worker/src/seguir";
import type { BoardCard } from "../src/domain/myTasksBoard";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

type Kind = BoardCard["action"]["kind"];
const card = (number: number, kind: Kind, updated = "2026-12-01T10:00:00Z", group: BoardCard["group"] = "doing") =>
  ({ issue: { number, updated_at: updated }, action: { kind } as BoardCard["action"], group }) as unknown as BoardCard;
const opened = (issue: number, at: number): LastOpened => ({ issue, org: "es-419_gl", repo: "taller", at });

// ---- which task `#/seguir` opens ----

await test("the task opened last opens, while its button still opens it", () => {
  const mine = [card(5, "continue", "2026-12-01T12:00:00Z"), card(9, "begin")];
  assert.equal(continueTarget(mine, opened(9, 1))?.issue.number, 9);
});

await test("a task opened last that is no longer the person's move gives way to the one under way touched last", () => {
  const mine = [card(5, "continue", "2026-11-30T12:00:00Z"), card(6, "continue", "2026-12-01T12:00:00Z"), card(7, "begin")];
  // #3 was handed in: it is not among the person's cards any more.
  assert.equal(continueTarget(mine, opened(3, 1))?.issue.number, 6);
});

await test("a card that only waits (a vote, approving a step) is not opened by itself", () => {
  const mine = [card(4, "vote" as Kind), card(5, "continue", "2026-11-30T12:00:00Z")];
  assert.equal(continueTarget(mine, opened(4, 1))?.issue.number, 5);
});

await test("a task not begun is not «where it was left»: nothing under way, nothing opens", () => {
  assert.equal(continueTarget([card(7, "begin")], null), null);
  assert.equal(continueTarget([], opened(7, 1)), null);
});

await test("a card in «done» is never opened", () => {
  assert.equal(continueTarget([card(8, "continue", undefined, "done")], opened(8, 1)), null);
});

await test("of this device and the Worker, the later opening wins; a broken record is ignored", () => {
  assert.equal(latestOpened(opened(1, 10), opened(2, 20))?.issue, 2);
  assert.equal(latestOpened(opened(1, 30), opened(2, 20))?.issue, 1);
  assert.equal(latestOpened(null, opened(2, 20))?.issue, 2);
  assert.equal(latestOpened(undefined, null), null);
  assert.equal(cleanOpened({ issue: 3, org: "es-419_gl", repo: "taller", at: 5 })?.issue, 3);
  assert.equal(cleanOpened({ issue: 0, org: "a", repo: "b", at: 5 }), null);
  assert.equal(cleanOpened({ issue: 3, org: "../x", repo: "b", at: 5 }), null);
  assert.equal(cleanOpened({ issue: 3, org: "..", repo: "b", at: 5 }), null, "a name of dots only would walk the address");
});

// ---- the usual half hour ----

const TZ = "America/Bogota"; // UTC−5, no summer time
const at = (day: string, time: string) => Date.parse(`${day}T${time}:00-05:00`);

await test("the half hours are those of the person's zone", () => {
  assert.equal(slotIn(at("2026-12-02", "19:45"), TZ), 39);
  assert.equal(slotLabel(39), "19:30");
  assert.equal(slotLabel(14), "7:00");
});

await test("only the first opening of a weekday is noted: when the person came in", () => {
  let log: OpenLog = {};
  log = noteOpen(log, at("2026-12-05", "10:00"), TZ); // Saturday
  assert.deepEqual(log, {});
  log = noteOpen(log, at("2026-12-02", "20:10"), TZ);
  log = noteOpen(log, at("2026-12-02", "22:20"), TZ);
  assert.deepEqual(log, { "2026-12-02": [40] });
});

await test("days older than three weeks are dropped", () => {
  const log = noteOpen({ "2026-10-01": [40], "2026-11-20": [40] }, at("2026-12-02", "20:00"), TZ);
  assert.deepEqual(Object.keys(log).sort(), ["2026-11-20", "2026-12-02"]);
  assert.equal(LOG_DAYS, 21);
});

await test("fewer than five days: not known yet", () => {
  assert.equal(usualSlot({ a: [40], b: [40], c: [40], d: [40] }), null);
});

await test("the half hour most days begin at, the earliest of a tie", () => {
  assert.equal(usualSlot({ a: [40], b: [40], c: [16], d: [41], e: [41], f: [40] }), 40);
  assert.equal(usualSlot({ a: [16], b: [16], c: [40], d: [40], e: [30] }), 16);
});

await test("comings at random say no hour: no half hour on two days, none is used", () => {
  assert.equal(usualSlot({ a: [14], b: [20], c: [30], d: [36], e: [40] }), null);
});

await test("a usual hour at night is not one to be woken at (only 6:00–21:30)", () => {
  assert.equal(usualSlot({ a: [2], b: [2], c: [2], d: [2], e: [40] }), null);
  assert.equal(usualSlot({ a: [46], b: [46], c: [46], d: [46], e: [40] }), null);
  assert.equal(usualSlot({ a: [12], b: [12], c: [40], d: [43], e: [43] }), 12);
  assert.equal(usualSlot({ a: [2], b: [2], c: [40], d: [40], e: [41] }), 40, "a night half hour does not win a tie over a day one");
});

// ---- when the notice is due ----

const state = (extra: Partial<ReminderState>): ReminderState => ({ mine: 1, free: 0, tz: TZ, hour: 19, on: true, seenDay: "2026-12-01", at: at("2026-12-02", "08:00"), ...extra });

await test("left to Taller, the usual half hour; chosen by hand or not known yet, the hour", () => {
  assert.equal(reminderSlot({ hour: 19, auto: true, usual: 41 }), 41);
  assert.equal(reminderSlot({ hour: 19, auto: true }), 38);
  assert.equal(reminderSlot({ hour: 19, usual: 41 }), 38);
});

await test("due from the usual half hour, not before, on a weekday the person did not come in", () => {
  const s = state({ auto: true, usual: 41 }); // 20:30
  assert.equal(reminderDue(s, at("2026-12-02", "20:15")), false);
  assert.equal(reminderDue(s, at("2026-12-02", "20:30")), true);
  assert.equal(reminderDue({ ...s, seenDay: "2026-12-02" }, at("2026-12-02", "21:00")), false);
  assert.equal(reminderDue(s, at("2026-12-05", "21:00")), false); // Saturday
});

await test("an app from before (no `auto`) keeps the hour it chose", () => {
  const s = state({});
  assert.equal(reminderDue(s, at("2026-12-02", "18:59")), false);
  assert.equal(reminderDue(s, at("2026-12-02", "19:00")), true);
});

await test("the report keeps `auto` and a valid half hour, and drops a wrong one", () => {
  const ok = cleanReport({ mine: 2, free: 0, tz: TZ, hour: 19, on: true, auto: true, usual: 41 });
  assert.equal(ok?.auto, true);
  assert.equal(ok?.usual, 41);
  const bad = cleanReport({ mine: 2, free: 0, tz: TZ, hour: 19, on: true, auto: "yes", usual: 48 });
  assert.equal(bad?.auto, undefined);
  assert.equal(bad?.usual, undefined);
});

// ---- what the notice says and where it lands ----

const kept: Kept = { ...state({}), host: "https://qa.door43.org", login: "ana" };
const task = { ...opened(12, 1), names: { es: "Nehemías 1:6–7 · Traducir notas", pt: "Neemias 1:6–7 · Traduzir notas" } };

await test("with a task left unfinished: «Continúa donde lo dejaste», its name, and `#/seguir`", () => {
  const notice = reminderOf(kept, "https://taller.example", task, 1000);
  assert.equal(notice.url, "https://taller.example/#/seguir");
  assert.equal(notice.words("es").title, "Continúa donde lo dejaste");
  assert.match(notice.words("es").body, /^Nehemías 1:6–7 · Traducir notas: se abre justo donde quedó\.$/);
  assert.match(notice.words("pt").body, /^Neemias 1:6–7/);
});

await test("each reminder gets a distinct tag even when the destination stays the same", () => {
  const tags = [task, task, null, null].map((item) => reminderOf(kept, "https://taller.example", item, 1000).tag);
  for (const tag of tags) assert.match(tag, /^recordatorio-[A-Za-z0-9_-]{1,19}$/);
  assert.equal(new Set(tags).size, tags.length);
});

await test("without one, the reminder of always, to «Mis tareas»", () => {
  const notice = reminderOf(kept, "https://taller.example", null);
  assert.equal(notice.url, "https://taller.example/#/mis-tareas");
  assert.match(notice.title, /tarea/);
});

await test("only free work waiting: not «continúa», even if a task was kept", () => {
  assert.equal(reminderOf({ ...kept, mine: 0, free: 3 }, "https://taller.example", task, 1000).url, "https://taller.example/#/mis-tareas");
});

await test("a task last opened more than a week ago is not named: likely done elsewhere or in other hands", () => {
  assert.equal(reminderOf(kept, "https://taller.example", task, task.at + TASK_FRESH_MS).url, "https://taller.example/#/seguir");
  assert.equal(reminderOf(kept, "https://taller.example", task, task.at + TASK_FRESH_MS + 1).url, "https://taller.example/#/mis-tareas");
});

// ---- the Worker keeps the task, named from Door43 ----

class MiniKV {
  data = new Map<string, string>();
  ttl = new Map<string, number | undefined>();
  async get(key: string) {
    return this.data.get(key) ?? null;
  }
  async put(key: string, value: string, opts?: { expirationTtl?: number }) {
    this.data.set(key, value);
    this.ttl.set(key, opts?.expirationTtl);
  }
  async delete(key: string) {
    this.data.delete(key);
  }
}

await test("a reported task is read from Door43 with the person's token and named there; issue 0 forgets it", async () => {
  const kv = new MiniKV() as unknown as KVNamespace;
  const asked: string[] = [];
  const door43 = async (url: string, init?: RequestInit) => {
    asked.push(`${url} ${(init?.headers as Record<string, string>).Authorization}`);
    return new Response(JSON.stringify({ number: 12, title: "NEH 1:6-7 · Notas", milestone: { title: "NEH" }, body: "- Tarea: **Traducir notas**\n" }), { status: 200 });
  };
  const got = await keepTask(kv, door43, "https://qa.door43.org", "Ana", "tok", { issue: 12, org: "es-419_gl", repo: "taller", names: { es: "inventado" } }, 1000);
  assert.deepEqual(asked, ["https://qa.door43.org/api/v1/repos/es-419_gl/taller/issues/12 token tok"]);
  assert.ok(got && got !== "unreadable");
  assert.notEqual(got.names.es, "inventado");
  assert.match(got.names.es, /Traducir notas/);
  assert.equal((await readTask(kv, "https://qa.door43.org", "ana"))?.issue, 12);
  assert.ok((kv as unknown as MiniKV).data.has(seguirKey("https://qa.door43.org", "ana")));
  assert.equal((kv as unknown as MiniKV).ttl.get(seguirKey("https://qa.door43.org", "ana")), 14 * 24 * 3600, "it goes by itself after two weeks");
  assert.equal(await keepTask(kv, door43, "https://qa.door43.org", "ana", "tok", { issue: 0 }, 2000), null);
  assert.equal(await readTask(kv, "https://qa.door43.org", "ana"), null);
});

await test("a task «Mis tareas» found keeps the time the app gives, never later than now: it is not «opened now»", async () => {
  const kv = new MiniKV() as unknown as KVNamespace;
  const door43 = async () => new Response(JSON.stringify({ number: 12, title: "NEH 1:6-7" }), { status: 200 });
  const tenDaysAgo = 1_000_000_000_000;
  const now = tenDaysAgo + 10 * 24 * 3600 * 1000;
  const got = await keepTask(kv, door43, "https://qa.door43.org", "ana", "tok", { issue: 12, org: "es-419_gl", repo: "taller", at: tenDaysAgo }, now);
  assert.ok(got && got !== "unreadable");
  assert.equal(got.at, tenDaysAgo);
  assert.equal(reminderOf(kept, "https://taller.example", got, now).url, "https://taller.example/#/mis-tareas", "too old to be named");
  const future = await keepTask(kv, door43, "https://qa.door43.org", "ana", "tok", { issue: 12, org: "es-419_gl", repo: "taller", at: now + 5000 }, now);
  assert.ok(future && future !== "unreadable" && future.at === now);
});

await test("a task the person cannot read is not kept", async () => {
  const kv = new MiniKV() as unknown as KVNamespace;
  const denied = async () => new Response("{}", { status: 404 });
  assert.equal(await keepTask(kv, denied, "https://qa.door43.org", "ana", "tok", { issue: 12, org: "es-419_gl", repo: "taller" }, 1), "unreadable");
  assert.equal(await readTask(kv, "https://qa.door43.org", "ana"), null);
});

console.log(`\n${passed} checks passed`);
