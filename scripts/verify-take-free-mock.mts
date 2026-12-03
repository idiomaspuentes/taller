/**
 * `claimIssue` against the mock Door43: free work is taken, work somebody holds is not written to, and of two who
 * write at the same moment only one keeps it. Needs a mock with `MOCK_PM_ORG=es-419_gl` (MOCK_HOST, default
 * http://localhost:8787); it makes its own subtareas.
 */
import assert from "node:assert/strict";
import { claimIssue, issueAssigneeLogins } from "../src/dcs/issues";
import { isAlreadyTaken } from "../src/domain/takeFree";
import type { GtSession } from "../src/dcs/auth";

const HOST = process.env.MOCK_HOST || "http://localhost:8787";
const ORG = "es-419_gl";
const as = (login: string) => ({ host: HOST, username: login, token: `token-${login}`, scopesVersion: 3 }) as GtSession;
const api = async (login: string, method: string, path: string, body?: unknown) => {
  const res = await fetch(`${HOST}/api/v1/repos/${ORG}/taller${path}`, { method, headers: { authorization: `token token-${login}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`);
  return res.json();
};
const fresh = async () => (await api("ana", "POST", "/issues", { title: "verify-take-free-mock" })).number as number;
const holders = async (n: number) => issueAssigneeLogins(await api("ana", "GET", `/issues/${n}`));

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

await test("libre: se toma", async () => {
  const n = await fresh();
  await claimIssue(as("ana"), ORG, n);
  assert.deepEqual(await holders(n), ["ana"]);
});

await test("ya es suya: no falla ni la duplica", async () => {
  const n = await fresh();
  await claimIssue(as("ana"), ORG, n);
  await claimIssue(as("ana"), ORG, n);
  assert.deepEqual(await holders(n), ["ana"]);
});

await test("otra persona la tomó antes: no se escribe, y el error dice quién", async () => {
  const n = await fresh();
  await api("bea", "POST", `/issues/${n}/assignees`, { assignees: ["bea"] });
  await assert.rejects(claimIssue(as("ana"), ORG, n), (err) => isAlreadyTaken(err) && err.holder === "bea");
  assert.deepEqual(await holders(n), ["bea"]);
});

await test("dos a la vez (otra escribe entre la lectura y la escritura): queda una sola", async () => {
  const n = await fresh();
  const realFetch = globalThis.fetch;
  // Bea's write lands just before Ana's: Ana read it free, and her write answers with both.
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if ((init?.method ?? "GET") === "POST" && String(input).endsWith(`/issues/${n}/assignees`)) {
      globalThis.fetch = realFetch;
      await api("bea", "POST", `/issues/${n}/assignees`, { assignees: ["bea"] });
    }
    return realFetch(input, init);
  }) as typeof fetch;
  try {
    await assert.rejects(claimIssue(as("ana"), ORG, n), (err) => isAlreadyTaken(err) && err.holder === "bea");
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(await holders(n), ["bea"]);
});

console.log(`\n${passed} pruebas pasaron`);
