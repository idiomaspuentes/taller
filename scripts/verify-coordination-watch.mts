import assert from "node:assert/strict";
import { watchCoordination, watchSavedAnswers, savedDeadline, RETRY_MS } from "../src/dcs/coordinationWatch";
import { retryPendingSystemComments, type SystemDeps } from "../src/dcs/systemComment";
import type { CoordinationWatch } from "../src/domain/coordination";
import { toCoordinationAt } from "../src/domain/openWindow";

const session = { token: "mock-secret", host: "https://door.invalid/", username: "Ana" };
const now = Date.parse("2026-12-15T13:00:00Z");
const at = Date.parse(toCoordinationAt({
  state: "disputed", answers: [{ reviewer: "ana", timestamp: "2026-12-15T10:00:00-04:00" }],
  window: { hours: 2, seated: [], now },
})!);
assert.equal(at, now + 3 * 3600_000);
const point = { id: "a", hash: "abcdef01", chapter: 1, verse: 2, at: now - 1 };
const watch: CoordinationWatch = {
  org: "org", issue: 19, scope: "test", project: "p", task: "task", step: "step", lang: "pt", book: "TIT",
  draft: { owner: "team", repo: "tpl", branch: "draft", filepath: "57-TIT.usfm" },
  points: [point, { ...point, id: "b", at }],
};

function mock(status = 200, estado = "") {
  const calls: CoordinationWatch[] = [];
  const store = new Map<string, string>();
  const events: string[] = [];
  const clock = { now };
  const deps: SystemDeps = {
    url: "https://worker.invalid", now: () => clock.now, lang: () => "es", warn: () => {},
    store: {
      getItem: (k) => store.get(k) ?? null, setItem: (k, value) => store.set(k, value),
      get length() { return store.size; }, key: (i) => [...store.keys()][i] ?? null, removeItem: (k) => store.delete(k),
    },
    post: async () => assert.fail("unexpected system comment"),
    fetch: async (url, init) => {
      calls.push(JSON.parse(String(init?.body)));
      events.push(url, String(init?.method), JSON.stringify(init?.headers));
      if (!status) throw new Error("offline");
      return Response.json({ estado }, { status });
    },
  };
  const legacy = {
    current: () => true,
    comment: async (points: CoordinationWatch["points"]) => { events.push("comment " + points.map((p) => p.id)); },
    mark: async (points: CoordinationWatch["points"]) => { events.push("mark " + points.map((p) => p.id)); },
  };
  return { deps, calls, events, legacy, clock, store };
}

{
  const { deps, calls, events, legacy } = mock(202);
  const points = Array.from({ length: 400 }, (_, i) => ({ ...point, id: String(i), at }));
  points.push(point, point, { ...point, id: "x".repeat(512) }, { ...point, id: "x".repeat(513) });
  await Promise.all([1, 2, 3].map(() => watchCoordination(session, { ...watch, points }, deps, legacy)));
  assert.deepEqual(calls.map((w) => w.points.length), [200, 200, 2]);
  assert.deepEqual(calls[2], { ...watch, points: [point, points[402]] });
  assert.deepEqual(events.slice(0, 3), [deps.url + "/coordinacion", "POST", JSON.stringify({
    authorization: "token mock-secret", "x-door43-host": "https://door.invalid", "content-type": "application/json",
  })]);
  assert.equal(events.length, 9);
  for (const change of [{ hash: "abcdef02" }, { hash: "abcdef02", at }]) {
    await watchCoordination(session, { ...watch, points: [{ ...point, ...change }] }, deps, legacy);
  }
  assert.equal(calls.length, 5);
}
for (const status of [0, 401, 408, 429, 500, 503, 403, 422]) {
  const { deps, calls, events, legacy, store } = mock(status);
  await watchCoordination(session, watch, deps, legacy);
  await watchCoordination(session, watch, deps, legacy);
  assert.equal(calls.length, 1);
  assert.equal(events.length, 3);
  assert.ok(!JSON.stringify([...store]).includes(session.token));
  const retry = mock();
  retry.deps.store = deps.store;
  await retryPendingSystemComments({ ...session, username: "bea" }, retry.deps);
  await retryPendingSystemComments({ ...session, host: "https://other.invalid" }, retry.deps);
  assert.equal(retry.calls.length, 0);
  await retryPendingSystemComments(session, retry.deps);
  await retryPendingSystemComments(session, retry.deps);
  assert.deepEqual(retry.calls, [403, 422].includes(status) ? [] : [watch]);
}
for (const status of [404, 503]) {
  const { deps, events, legacy, clock } = mock(status, "sin-cuenta");
  const send = () => watchCoordination(session, watch, deps, legacy);
  await watchCoordination(session, watch, deps, { ...legacy, current: () => false });
  assert.equal(events.length, 3);
  await watchCoordination(session, watch, deps, { ...legacy, comment: async () => { throw Error("offline"); } });
  assert.equal(events.length, 3);
  clock.now += RETRY_MS;
  await watchCoordination(session, watch, deps, { ...legacy, mark: async () => { throw Error("offline"); } });
  assert.deepEqual(events.slice(3), ["comment a"]);
  clock.now += RETRY_MS;
  await Promise.all([send(), send()]);
  clock.now = at;
  await send();
  assert.deepEqual(events.filter((event) => /^(comment|mark) /.test(event)), ["comment a", "mark a", "comment b", "mark b"]);
}
{
  // Copy only what survives closing the page synchronously, before the first microtask.
  const first = mock(0);
  const saving = watchSavedAnswers(session, watch, first.deps);
  assert.equal(first.calls.length, 0);
  const reopened = mock();
  for (const [k, v] of first.store) reopened.store.set(k, v);
  assert.equal(reopened.store.size, 1);
  await saving;
  await retryPendingSystemComments(session, reopened.deps);
  await retryPendingSystemComments(session, reopened.deps);
  assert.deepEqual(reopened.calls, [watch]);
  assert.ok(![...reopened.store.keys()].some((k) => k.includes(":save:")));
}{
  const { deps, calls, events, legacy, clock } = mock();
  deps.url = "";
  await watchCoordination(session, watch, deps, legacy);
  await watchCoordination(session, watch, deps, legacy);
  assert.deepEqual(events, ["comment a", "mark a"]);
  clock.now = at;
  await watchCoordination(session, watch, deps, legacy);
  assert.deepEqual(events, ["comment a", "mark a", "comment b", "mark b"]);
  assert.equal(calls.length, 0);
}
{
  const pending = { state: "pending", answers: [{ reviewer: "ana", timestamp: "2026-12-15T10:00:00-04:00" }] };
  const window = { hours: 2, now, seated: [] };
  assert.equal(toCoordinationAt({ ...pending, window }), undefined);
  assert.equal(Date.parse(savedDeadline(pending, window)!), at);
  assert.equal(savedDeadline(pending, { ...window, seated: ["ana", "bea"] }), undefined);
  assert.equal(savedDeadline({ ...pending, state: "agreed" }, window), undefined);
}console.log("OK · coordinación con Worker simulado, lotes, reintentos, aislamiento y vía anterior");
