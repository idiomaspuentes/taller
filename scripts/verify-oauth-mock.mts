/**
 * The test OAuth front of the mock Door43 (scripts/mock-door43/oauth-front.mjs).
 * Run: npm run verify:oauth-mock
 * Starts the mock and the front on free ports, drives the whole flow over HTTP, and stops both. No token is printed.
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:net";

const CLIENT = "taller-mock";
const REDIRECT = "http://localhost:5175/auth/callback";

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

const children: ChildProcess[] = [];
function start(script: string, env: Record<string, string>) {
  const child = spawn(process.execPath, [script], { env: { ...process.env, ...env }, stdio: ["ignore", "ignore", "inherit"] });
  children.push(child);
}

async function waitUp(url: string) {
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error(`${url} did not start`);
}

const b64url = (buf: Buffer) => buf.toString("base64url");
const newPkce = () => {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()) };
};

let front = "";
const form = (body: Record<string, string>) => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(body).toString(),
});

/** The authorize step as a person who taps `login`: returns the redirect's query. */
async function authorize(login: string, challenge: string) {
  const url = `${front}/login/oauth/authorize?${new URLSearchParams({ client_id: CLIENT, redirect_uri: REDIRECT, response_type: "code", code_challenge: challenge, code_challenge_method: "S256", state: "st1" })}`;
  const page = await fetch(url);
  assert.equal(page.status, 200);
  const html = await page.text();
  for (const name of ["ana", "bea", "carla", "Cancelar"]) assert.ok(html.includes(name), `the page offers ${name}`);
  const href = new RegExp(`href="([^"]*)"[^>]*>\\s*${login}\\b`).exec(html)?.[1];
  assert.ok(href, `a link for ${login}`);
  const res = await fetch(new URL(href.replace(/&amp;/g, "&"), front), { redirect: "manual" });
  assert.equal(res.status, 302);
  return new URL(res.headers.get("location")!);
}

const exchange = (code: string, verifier: string) =>
  fetch(`${front}/login/oauth/access_token`, form({ grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id: CLIENT, code_verifier: verifier }));
const refresh = (refresh_token: string) =>
  fetch(`${front}/login/oauth/access_token`, form({ grant_type: "refresh_token", client_id: CLIENT, refresh_token }));
const asUser = (token: string) => fetch(`${front}/api/v1/user`, { headers: { authorization: `Bearer ${token}` } });
const control = (path: string) => fetch(`${front}/__oauth/${path}`, { method: "POST" });

type Tokens = { access_token: string; token_type: string; expires_in: number; refresh_token: string };
async function signIn(login: string): Promise<Tokens> {
  const { verifier, challenge } = newPkce();
  const back = await authorize(login, challenge);
  assert.equal(back.searchParams.get("state"), "st1");
  const res = await exchange(back.searchParams.get("code")!, verifier);
  assert.equal(res.status, 200);
  return (await res.json()) as Tokens;
}

async function main() {
  const mockPort = await freePort();
  const frontPort = await freePort();
  front = `http://127.0.0.1:${frontPort}`;
  start("scripts/mock-door43/server.mjs", { MOCK_PORT: String(mockPort) });
  start("scripts/mock-door43/oauth-front.mjs", { MOCK_OAUTH_PORT: String(frontPort), MOCK_TARGET: `http://127.0.0.1:${mockPort}`, MOCK_OAUTH_TTL_S: "3600" });
  await waitUp(`http://127.0.0.1:${mockPort}/api/v1/version`);
  await waitUp(`${front}/api/v1/version`);
  const shortPort = await freePort();
  start("scripts/mock-door43/oauth-front.mjs", { MOCK_OAUTH_PORT: String(shortPort), MOCK_TARGET: `http://127.0.0.1:${mockPort}`, MOCK_OAUTH_TTL_S: "1" });
  await waitUp(`http://127.0.0.1:${shortPort}/api/v1/version`);

  const tests: Array<[string, () => Promise<void>]> = [
    [
      "full flow with PKCE: the access token reads /user as ana, and the answer looks like Door43's",
      async () => {
        const t = await signIn("ana");
        assert.equal(t.token_type, "bearer");
        assert.equal(t.expires_in, 3600);
        assert.ok(t.refresh_token);
        const claims = JSON.parse(Buffer.from(t.access_token.split(".")[1], "base64url").toString());
        assert.ok(Number.isInteger(claims.gnt) && claims.gnt > 0);
        assert.equal(claims.tt, 0);
        assert.ok(Number.isInteger(claims.n));
        assert.equal(claims.login, "ana");
        assert.ok(Math.abs(claims.exp - (Math.floor(Date.now() / 1000) + 3600)) <= 5, "exp is in seconds, about the ttl away");
        const user = await asUser(t.access_token);
        assert.equal(user.status, 200);
        assert.equal(((await user.json()) as { login: string }).login, "ana");
        // `token <jwt>` works too, and the mock's own tokens pass through untouched.
        const alt = await fetch(`${front}/api/v1/user`, { headers: { authorization: `token ${t.access_token}` } });
        assert.equal(alt.status, 200);
        const plain = await fetch(`${front}/api/v1/user`, { headers: { authorization: "token token-bea" } });
        assert.equal(((await plain.json()) as { login: string }).login, "bea");
      },
    ],
    [
      "a wrong code_verifier is a 400 invalid_grant",
      async () => {
        const { challenge } = newPkce();
        const back = await authorize("bea", challenge);
        const res = await exchange(back.searchParams.get("code")!, newPkce().verifier);
        assert.equal(res.status, 400);
        assert.equal(((await res.json()) as { error: string }).error, "invalid_grant");
      },
    ],
    [
      "a code works once",
      async () => {
        const { verifier, challenge } = newPkce();
        const code = (await authorize("carla", challenge)).searchParams.get("code")!;
        assert.equal((await exchange(code, verifier)).status, 200);
        const again = await exchange(code, verifier);
        assert.equal(again.status, 400);
        assert.equal(((await again.json()) as { error: string }).error, "invalid_grant");
      },
    ],
    [
      "Cancelar returns access_denied with the state",
      async () => {
        const html = await (await fetch(`${front}/login/oauth/authorize?${new URLSearchParams({ client_id: CLIENT, redirect_uri: REDIRECT, code_challenge: "x", code_challenge_method: "S256", state: "st9" })}`)).text();
        const href = /href="([^"]*)"[^>]*>\s*Cancelar/.exec(html)![1].replace(/&amp;/g, "&");
        const res = await fetch(new URL(href, front), { redirect: "manual" });
        const back = new URL(res.headers.get("location")!);
        assert.equal(back.searchParams.get("error"), "access_denied");
        assert.equal(back.searchParams.get("state"), "st9");
      },
    ],
    [
      "authorize without PKCE S256, and a JSON token request, are refused",
      async () => {
        const res = await fetch(`${front}/login/oauth/authorize?client_id=${CLIENT}&redirect_uri=${encodeURIComponent(REDIRECT)}`);
        assert.equal(res.status, 400);
        const shape = (await res.json()) as { error: string; error_description: string };
        assert.ok(shape.error && shape.error_description);
        const badScheme = await fetch(`${front}/login/oauth/authorize?${new URLSearchParams({ client_id: CLIENT, redirect_uri: "javascript:alert(1)", code_challenge: "x", code_challenge_method: "S256" })}`);
        assert.equal(badScheme.status, 400);
        assert.equal(((await badScheme.json()) as { error: string }).error, "invalid_request");
        const json = await fetch(`${front}/login/oauth/access_token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ grant_type: "refresh_token" }) });
        assert.equal(json.status, 400);
        const jsonBody = (await json.json()) as { error: string; error_description: string };
        assert.ok(jsonBody.error && jsonBody.error_description);
        const noClient = await fetch(`${front}/login/oauth/access_token`, form({ grant_type: "refresh_token", refresh_token: "x" }));
        assert.equal(noClient.status, 400);
        assert.equal((await fetch(`${front}/__oauth/fail?status=abc`, { method: "POST" })).status, 400);
      },
    ],
    [
      "expire: /user answers 401 until the renewal, which gives a new pair for the same grant",
      async () => {
        const t = await signIn("ana");
        await control("expire");
        assert.equal((await asUser(t.access_token)).status, 401);
        const res = await refresh(t.refresh_token);
        assert.equal(res.status, 200);
        const next = (await res.json()) as Tokens;
        assert.notEqual(next.access_token, t.access_token);
        assert.equal((await asUser(next.access_token)).status, 200);
      },
    ],
    [
      "invalidate: a used refresh token is unauthorized_client «token was already used»",
      async () => {
        const t = await signIn("bea");
        assert.equal((await control("invalidate?on=1")).status, 200);
        const first = (await (await refresh(t.refresh_token)).json()) as Tokens;
        assert.ok(first.refresh_token);
        const again = await refresh(t.refresh_token);
        assert.equal(again.status, 400);
        const body = (await again.json()) as { error: string; error_description: string };
        assert.equal(body.error, "unauthorized_client");
        assert.match(body.error_description, /token was already used/);
        await control("invalidate?on=0");
      },
    ],
    [
      "invalidate with mode=counter: invalid_grant «cannot increase the grant counter»",
      async () => {
        const t = await signIn("bea");
        await control("invalidate?on=1&mode=counter");
        await refresh(t.refresh_token);
        const again = await refresh(t.refresh_token);
        const body = (await again.json()) as { error: string; error_description: string };
        assert.equal(body.error, "invalid_grant");
        assert.match(body.error_description, /cannot increase the grant counter/);
        await control("invalidate?on=0");
      },
    ],
    [
      "fail: the next renewals answer with the chosen status",
      async () => {
        const t = await signIn("carla");
        await control("fail?status=503&n=1");
        assert.equal((await refresh(t.refresh_token)).status, 503);
        assert.equal((await refresh(t.refresh_token)).status, 200);
      },
    ],
    [
      "revoke: the grants are gone, so renewing is invalid_grant",
      async () => {
        const t = await signIn("ana");
        await control("revoke");
        const res = await refresh(t.refresh_token);
        assert.equal(res.status, 400);
        assert.equal(((await res.json()) as { error: string }).error, "invalid_grant");
        assert.equal((await asUser(t.access_token)).status, 401);
      },
    ],
    [
      "natural expiry: past its exp (a front with a 1 s ttl), the token is 401 and renewing works",
      async () => {
        const shortFront = `http://127.0.0.1:${shortPort}`;
        const saved = front;
        front = shortFront;
        try {
          const t = await signIn("ana");
          assert.equal(t.expires_in, 1);
          assert.equal((await asUser(t.access_token)).status, 200);
          await new Promise((r) => setTimeout(r, 2100));
          assert.equal((await asUser(t.access_token)).status, 401);
          const next = (await (await refresh(t.refresh_token)).json()) as Tokens;
          assert.equal((await asUser(next.access_token)).status, 200);
        } finally {
          front = saved;
        }
      },
    ],
    [
      "CORS is open on the token endpoint and the control endpoints, preflight included",
      async () => {
        const pre = await fetch(`${front}/login/oauth/access_token`, { method: "OPTIONS", headers: { origin: "http://x", "access-control-request-method": "POST" } });
        assert.ok(pre.status < 300);
        assert.equal(pre.headers.get("access-control-allow-origin"), "*");
        const ctl = await control("expire");
        assert.equal(ctl.headers.get("access-control-allow-origin"), "*");
      },
    ],
  ];

  let failed = 0;
  for (const [name, run] of tests) {
    try {
      await run();
      console.log(`  ok  ${name}`);
    } catch (error) {
      failed++;
      console.log(`  FAIL ${name}\n       ${(error as Error).message}`);
    }
  }
  console.log(failed ? `\n${failed} of ${tests.length} failed` : `\nAll ${tests.length} passed`);
  if (failed) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => children.forEach((child) => child.kill()));
