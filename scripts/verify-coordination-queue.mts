import assert from "node:assert/strict";
import { createHandler } from "../push-worker/src/index";
import { runCoordination } from "../push-worker/src/coordination";
import type { Env, FetchFn } from "../push-worker/src/env";
import type { CoordinationWatch } from "../src/domain/coordination";
import { parseChatEvent } from "../src/domain/chatEvent";
import { BOT_LOGIN } from "../src/domain/botAccount";

const values = new Map<string, string>();
const kv = {
  async get(key: string) { return values.get(key) ?? null; },
  async put(key: string, value: string) { values.set(key, value); },
  async delete(key: string) { values.delete(key); },
  async list({ prefix }: { prefix: string }) {
    return { keys: [...values.keys()].filter((key) => key.startsWith(prefix)).sort().map((name) => ({ name })) };
  },
};
const host = "https://qa.door43.org";
const env = { ALLOWED_HOSTS: host, ALLOWED_ORIGINS: "", SUBSCRIPTIONS: kv, BOT_TOKEN_QA: "bot-token" } as unknown as Env;
let now = Date.UTC(2026, 11, 15);
const hour = 3600000;
const point = { id: "term-1", chapter: 1, verse: 7, hash: "adaba000", at: now + 72 * hour };
const watch: CoordinationWatch = {
  org: "es-419_gl", scope: "", book: "NEH", project: "NEH", task: "t", step: "s", issue: 47, lang: "es",
  draft: { owner: "es-419_gl", repo: "es-419_gst", branch: "neh", filepath: "16-NEH.usfm" }, points: [point],
};
const comments: { user: { login: string }; body: string }[] = [];
let fail = "";
let checks = 0;
const fetch: FetchFn = async (url, init) => {
  const path = new URL(url).pathname;
  const auth = new Headers(init?.headers).get("authorization");
  if (path === "/api/v1/user") return Response.json({ login: "ana" });
  if (path.includes("/members/")) return new Response(null, { status: path.endsWith("/gone") ? 404 : 204 });
  assert.equal(auth, "token bot-token");
  assert.equal(path, "/api/v1/repos/es-419_gl/taller/issues/47/comments");
  if (init?.method !== "POST") {
    const start = (Number(new URL(url).searchParams.get("page")) - 1) * 50;
    return Response.json(comments.slice(start, start + 50));
  }
  if (fail === "refused") return new Response(null, { status: 502 });
  comments.push({ user: { login: BOT_LOGIN }, body: JSON.parse(String(init.body)).body });
  if (fail === "lost") throw new Error("response lost");
  return Response.json(comments.at(-1));
};
const deps = { fetch, now: () => now };
const handle = createHandler(deps);
async function register(body: unknown, token = "private-user-token") {
  const r = await handle(new Request("https://example.org/coordinacion", { method: "POST", headers: {
    authorization: "token " + token, "x-door43-host": host,
  }, body: JSON.stringify(body) }), env);
  return r.status;
}
const run = () => runCoordination(env, deps, async (d, w, at) => {
  checks++;
  assert.equal(d.token, "bot-token");
  return { who: ["bea", "gone"], due: w.points.filter((p) => p.at <= at), future: w.points.filter((p) => p.at > at) };
});
assert.equal(await register(watch, ""), 401);
assert.equal(await register({ ...watch, org: "other" }), 400);
assert.equal(await register({ ...watch, draft: { ...watch.draft, filepath: "../other" } }), 400);
assert.equal(await register({ ...watch, points: [] }), 400);
env.BOT_DISABLED = "yes";
assert.equal(await register(watch), 503);
env.BOT_DISABLED = "";
assert.equal(await register({ ...watch, text: "secret words", who: ["other"] }), 200);
assert.equal(await register(watch), 200);
assert.doesNotMatch([...values.values()].join(""), /private-user-token|bot-token|secret words|other/);
assert.equal([...values.keys()].filter((k) => k.startsWith("coord:")).length, 1);
now = point.at - 1;
assert.equal(await run(), "idle");
assert.equal(checks, 0);
now++;
fail = "refused";
assert.equal(await run(), "retry");
assert.equal(comments.length, 0);
now += 300000;
fail = "lost";
assert.equal(await run(), "retry");
assert.equal(comments.length, 1);
const event = parseChatEvent(comments[0]!.body)!;
assert.deepEqual(event.mentions, ["bea"]);
assert.match(event.summary, /1:7/);
now += 600000;
fail = "";
assert.equal(await run(), "skipped");
assert.equal(comments.length, 1);
const second = { ...point, id: "term-2", verse: 8, at: now + hour };
await register({ ...watch, points: [point, second], lang: "pt" });
assert.equal(await run(), "rescheduled");
assert.equal(await run(), "idle");
now += hour;
assert.equal(await run(), "posted");
assert.equal(comments.length, 2);
assert.match(comments[1]!.body, /1:8/);
assert.doesNotMatch(comments[1]!.body, /1:7/);
comments[1]!.user.login = "spoof";
await register({ ...watch, points: [second] });
assert.equal(await run(), "posted");
await register(watch);
assert.equal(await runCoordination(env, deps, async () => ({ who: [], due: [], future: [] })), "skipped");
assert.equal(await run(), "idle");
const before = checks;
for (const verse of [9, 10]) await register({ ...watch, points: [{ ...point, id: "term-" + verse, verse, at: now - verse }] });
assert.equal(await run(), "posted");
assert.equal(await run(), "idle");
assert.equal(checks, before + 1);
assert.match(comments.at(-1)!.body, /1:10, 1:9/);
while (comments.length < 500) comments.push({ user: { login: "other" }, body: "test" });
await register({ ...watch, points: [{ ...point, id: "long-thread" }] });
for (let i = 0; i < 2; i++) {
  assert.equal(await run(), "scanning");
  now += 300000;
}
assert.deepEqual(await Promise.all([run(), run()]), ["posted", "busy"]);
assert.equal(comments.length, 501);
assert.equal(await run(), "idle");
console.log("Coordination queue: authentication, deadlines, failures, durable receipts, overlapping batches and cancellation passed.");
