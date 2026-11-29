/**
 * Signing in with Door43 (OAuth): the pieces that need no browser and no network.
 * Run: npm run verify:oauth
 * Fake fetch only; nothing here reaches Door43, and no token is ever printed.
 */
import assert from "node:assert/strict";
import { createGate, door43Writes, fetchBeforeGate, gatedFetch, installDoor43Gate, isDoor43Url } from "../src/dcs/door43Gate";
import { Door43UnreachableError, SessionExpiredError, installSessionExpiryGuard, isSessionExpiredError, notifySessionExpired, onSessionExpired } from "../src/dcs/sessionExpiry";
import { TOKEN_SCOPES, sessionNeedsReauth } from "../src/dcs/auth";
import { beginSignInReturn, takeEnteredAs, takeSignInNotice, type ReturnDeps } from "../src/signInReturn";
import { forceHost, forcedHost } from "../src/serverChoice";
import { PRODUCTION_HOST, QA_HOST } from "../src/dcs/config";
import { FLOW_TTL_MS, clearOAuthFlowIf, completeDoor43SignIn, readReturn, type OAuthFlow, authorizeUrl, challengeFor, door43Done, door43SignIn, loadOAuthFlow, markDoor43Done, saveOAuthFlow, startDoor43SignIn, type SignInEnv } from "../src/dcs/door43OAuth";
import { tNow } from "../src/i18n/messages";
import { tallerConfig } from "../src/config";
import { keyedUsername } from "../src/domain/viewKey";
import { notYou } from "../src/notYou";
import { interactedThisLoad, resetFirstInteractionForTests, signedInLineHides, signedInLineStays, watchFirstInteraction } from "../src/firstInteraction";
import { clearBusyOnRestore, createNoticeOnce, signInView, type SignInViewInput, type SignInViewResult } from "../src/domain/signInView";
import type { SignInNotice } from "../src/signInReturn";
import {
  clearSessionIfSeal,
  enrichSessionRoles,
  lastUser,
  loadSession,
  markEntered,
  refreshUser,
  signInWithPassword,
  signInWithToken,
  signOut,
  signedOutHere,
  storeOAuthSession,
  type GtSession,
} from "../src/dcs/auth";
import {
  classifyRenewal,
  clearOAuthRecord,
  ensureFresh,
  grantOf,
  loadOAuthRecord,
  recordFor,
  renewAccessToken,
  saveOAuthRecord,
  storedSessionSeal,
  tokenForJoin,
  type LockLike,
  type OAuthRecord,
  type RenewDeps,
  type TokenStore,
} from "../src/dcs/door43Tokens";

/** A localStorage that lives in memory: `auth.ts` only reads it when one of its functions runs. */
function fakeStore(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}
Object.defineProperty(globalThis, "localStorage", { value: fakeStore(), configurable: true });

let passed = 0;
let failed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`ok  ${name}`);
  } catch (err) {
    failed++;
    // Only the message: an assertion's `actual`/`expected` could carry a token.
    console.log(`FAIL  ${name}\n      ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** A fake session token. Never a real one. */
const T = "tok-verify-oauth";

await test("reconoce Door43 y el API del mock, y nada más", () => {
  for (const u of ["https://qa.door43.org/api/v1/user", "https://git.door43.org/x", "http://localhost:8787/api/v1/user", "http://localhost:8788/api/v1/user"]) assert.equal(isDoor43Url(u), true, u);
  for (const u of ["https://push.example/notify", "https://evildoor43.org/x", "http://localhost:8787/login/oauth/access_token", "https://qa.door43.org@evil.com/", "https://door43.org.evil.com/", "/api/v1/user"]) assert.equal(isDoor43Url(u), false, u);
});

/** Runs `fn` with a fake fetch that always answers 401 and the session guard on top; puts everything back after. */
async function withGuard(fn: (state: { expired: number }) => Promise<void>) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("{}", { status: 401 })) as typeof fetch;
  const state = { expired: 0 };
  const uninstall = installSessionExpiryGuard({ getSessionToken: () => T, onExpired: () => void state.expired++ });
  try {
    await fn(state);
  } finally {
    uninstall();
    globalThis.fetch = realFetch;
  }
}

await test("un 401 de otro servidor pasa tal cual y no cierra la sesión", async () => {
  await withGuard(async (state) => {
    const res = await fetch("https://push.example/notify", { headers: { authorization: `token ${T}` } });
    assert.equal(res.status, 401);
    assert.equal(state.expired, 0);
  });
});

await test("control: un 401 de Door43 con la llave de la sesión sí la cierra", async () => {
  await withGuard(async (state) => {
    await assert.rejects(fetch("https://qa.door43.org/api/v1/user", { headers: { authorization: `token ${T}` } }), (err: Error) => err.name === "SessionExpiredError");
    assert.equal(state.expired, 1);
  });
});

/**
 * What answers under the gate. The gate installs once per run and keeps the `fetch` it found, so that one is a
 * dispatcher: each test says here what answers (never the network).
 */
let underGate: typeof fetch = (async () => new Response("{}", { status: 200 })) as typeof fetch;

await test("fetchBeforeGate no pasa por la compuerta ni cuenta como escritura", async () => {
  const realFetch = globalThis.fetch;
  try {
    // A fake that never reaches the network; `/espera` stays open until `release()`.
    let release: () => void = () => {};
    const open = new Promise<void>((resolve) => (release = resolve));
    underGate = (async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/espera")) await open;
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => underGate(input, init)) as typeof fetch;
    installDoor43Gate(1);

    const url = "https://qa.door43.org/login/oauth/access_token";
    const before = door43Writes();
    await globalThis.fetch(url, { method: "POST" });
    assert.equal(door43Writes(), before + 1, "control: por la compuerta sí cuenta");

    // With the only place taken by a request that does not finish:
    const held = globalThis.fetch("https://qa.door43.org/api/v1/espera");
    await fetchBeforeGate()(url, { method: "POST" }); // does not wait for a turn
    assert.equal(door43Writes(), before + 1);
    release();
    await held;
  } finally {
    globalThis.fetch = realFetch;
  }
});

await test("una caducidad anterior a App se entrega al conectarse, una sola vez", () => {
  notifySessionExpired("s1");
  const a: string[] = [];
  const off = onSessionExpired((s) => a.push(s));
  assert.deepEqual(a, ["s1"]);
  off();
  const b: string[] = [];
  onSessionExpired((s) => b.push(s))();
  assert.deepEqual(b, []);
});

await test("una caducidad entre desconectar y volver a conectar se entrega una vez (StrictMode)", () => {
  const first: string[] = [];
  const off = onSessionExpired((s) => first.push(s));
  off();
  notifySessionExpired("s2"); // nobody is listening: it waits
  const second: string[] = [];
  const off2 = onSessionExpired((s) => second.push(s));
  assert.deepEqual(first, []);
  assert.deepEqual(second, ["s2"]);
  off2();
  const third: string[] = [];
  onSessionExpired((s) => third.push(s))();
  assert.deepEqual(third, []);
});

await test("una pestaña vieja no borra la sesión de quien entró después", () => {
  localStorage.setItem("gt-dcs-session", JSON.stringify({ host: "h", username: "bea", token: "B" }));
  assert.equal(clearSessionIfSeal("A"), false);
  assert.equal(loadSession()?.token, "B");
  assert.equal(clearSessionIfSeal("B"), true);
  assert.equal(loadSession(), undefined);
});

/** A fake JWT: `h.<base64url of {gnt, tt:0, n}>.s`. `n` makes two tokens of the same grant differ. */
function jwt(gnt: number, n = 0): string {
  return `h.${Buffer.from(JSON.stringify({ gnt, tt: 0, n })).toString("base64url")}.s`;
}
/** A fake OAuth record; every token in it is made up. */
function rec(over: Partial<OAuthRecord> = {}): OAuthRecord {
  return { host: "https://qa.door43.org", username: "ana", seal: jwt(7), grantId: 7, clientId: "client-x", accessToken: jwt(7, 1), refreshToken: "refresh-x", expiresAt: 1_000, ...over };
}
function sess(over: Partial<GtSession> = {}): GtSession {
  return { host: "https://qa.door43.org", username: "ana", token: jwt(7), method: "oauth", scopes: ["read:user"], scopesVersion: 3, ...over };
}
/** Runs `fn` with `fake` as fetch; puts the real one back after. */
async function withFetch(fake: (url: string) => Response | Promise<Response>, fn: () => Promise<void>) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => fake(String(input))) as typeof fetch;
  try {
    await fn();
  } finally {
    globalThis.fetch = realFetch;
  }
}
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
function reset() {
  localStorage.clear();
}

await test("lee el permiso de un JWT y no se rompe con otra cosa", () => {
  assert.equal(grantOf(jwt(7)), 7);
  for (const bad of ["abc123", "a.b.c", "", "h.e30.s"]) assert.equal(grantOf(bad), null);
});

await test("recordFor acepta una seña anterior del mismo permiso y rechaza otra", () => {
  reset();
  saveOAuthRecord(rec({ grantId: 7, seal: jwt(7, 2) }));
  const url = "https://qa.door43.org/api/v1/user";
  assert.ok(recordFor(jwt(7, 1), url));
  assert.equal(recordFor(jwt(8), url), null);
  assert.equal(recordFor("token-de-contraseña", url), null);
});

await test("recordFor no entrega el registro de un servidor a una petición a otro", () => {
  const mem = (): TokenStore & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
  };
  // The same grant number on two servers: grant ids are counters per server.
  const qa = mem();
  const prod = mem();
  saveOAuthRecord(rec({ host: "https://qa.door43.org", accessToken: jwt(7, 11) }), qa);
  saveOAuthRecord(rec({ host: "https://git.door43.org", accessToken: jwt(7, 22) }), prod);
  const qaUrl = "https://qa.door43.org/api/v1/user";
  const prodUrl = "https://git.door43.org/api/v1/user";
  assert.equal(recordFor(jwt(7), qaUrl, qa)?.host, "https://qa.door43.org");
  assert.equal(recordFor(jwt(7), prodUrl, qa), null);
  assert.equal(recordFor(jwt(7), prodUrl, prod)?.host, "https://git.door43.org");
  assert.equal(recordFor(jwt(7), qaUrl, prod), null);
  assert.equal(recordFor(jwt(7), "no es una dirección", qa), null);
  saveOAuthRecord(rec({ host: "no es una dirección" }), qa);
  assert.equal(recordFor(jwt(7), qaUrl, qa), null);
});

await test("storedSessionSeal lee la seña de la sesión guardada y nada más", () => {
  reset();
  assert.equal(storedSessionSeal(), null);
  localStorage.setItem("gt-dcs-session", JSON.stringify(sess({ token: "seña-x" })));
  assert.equal(storedSessionSeal(), "seña-x");
  localStorage.setItem("gt-dcs-session", "{roto");
  assert.equal(storedSessionSeal(), null);
  localStorage.setItem("gt-dcs-session", JSON.stringify({ host: "h" }));
  assert.equal(storedSessionSeal(), null);
});

await test("el registro se guarda, se lee y se borra; uno dañado se ignora", () => {
  reset();
  assert.equal(loadOAuthRecord(), null);
  saveOAuthRecord(rec());
  assert.equal(loadOAuthRecord()?.refreshToken, "refresh-x");
  clearOAuthRecord();
  assert.equal(loadOAuthRecord(), null);
  localStorage.setItem("gt-dcs-oauth", "{no es json");
  assert.equal(loadOAuthRecord(), null);
  localStorage.setItem("gt-dcs-oauth", JSON.stringify({ host: "h" }));
  assert.equal(loadOAuthRecord(), null);
});

await test("loadSession conserva method", () => {
  reset();
  localStorage.setItem("gt-dcs-session", JSON.stringify(sess()));
  assert.equal(loadSession()?.method, "oauth");
  localStorage.setItem("gt-dcs-session", JSON.stringify(sess({ method: undefined })));
  assert.equal(loadSession()?.method, undefined);
});

await test("storeOAuthSession guarda el registro y la sesión", () => {
  reset();
  storeOAuthSession(sess(), rec());
  assert.equal(loadSession()?.method, "oauth");
  assert.equal(loadOAuthRecord()?.username, "ana");
});

/** Runs `fn` with a localStorage whose `n`-th setItem throws (1 = the first write); puts the real one back after. */
async function withFailingWrite(n: number, fn: () => void | Promise<void>) {
  const real = Object.getOwnPropertyDescriptor(globalThis, "localStorage")!;
  const base = real.value as Storage;
  let calls = 0;
  const flaky = {
    getItem: (k: string) => base.getItem(k),
    removeItem: (k: string) => base.removeItem(k),
    setItem: (k: string, v: string) => {
      if (++calls === n) throw new Error("QuotaExceededError");
      base.setItem(k, v);
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: flaky, configurable: true });
  try {
    await fn();
  } finally {
    Object.defineProperty(globalThis, "localStorage", real);
  }
}

for (const [n, which] of [[1, "el registro"], [2, "la sesión"]] as const) {
  await test(`si falla guardar ${which}, storeOAuthSession no deja nada a medias y avisa`, async () => {
    reset();
    markEntered("ana");
    await withFailingWrite(n, () => {
      assert.throws(() => storeOAuthSession(sess(), rec()), (err: Error) => !err.message.includes(jwt(7)) && !err.message.includes("refresh-x"));
    });
    assert.equal(loadSession(), undefined);
    assert.equal(loadOAuthRecord(), null);
    assert.equal(lastUser(), "ana", "nada se marca como entrado");
  });
}

await test("con el almacenamiento bloqueado nada lanza", async () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, "localStorage")!;
  Object.defineProperty(globalThis, "localStorage", {
    get() {
      throw new DOMException("blocked", "SecurityError");
    },
    configurable: true,
  });
  try {
    assert.equal(loadOAuthRecord(), null);
    assert.equal(saveOAuthRecord(rec()), false);
    clearOAuthRecord();
    assert.equal(recordFor(jwt(7), "https://qa.door43.org/x"), null);
    assert.equal(storedSessionSeal(), null);
    signOut();
    assert.equal(clearSessionIfSeal("x"), true);
    markEntered("ana");
    assert.equal(lastUser(), null);
    assert.equal(signedOutHere(), false);
    await withFetch(() => json({ id: 2, login: "bea", avatar_url: "" }), async () => void (await signInWithToken("https://qa.door43.org", "pegado")));
    assert.throws(() => storeOAuthSession(sess(), rec()), /No se pudo/);
  } finally {
    Object.defineProperty(globalThis, "localStorage", real);
  }
});

await test("cerrar sesión borra el registro y deja la última cuenta", () => {
  reset();
  markEntered("ana");
  saveOAuthRecord(rec());
  signOut();
  assert.equal(loadOAuthRecord(), null);
  assert.equal(lastUser(), "ana");
  assert.equal(signedOutHere(), true);
  markEntered("bea");
  assert.equal(signedOutHere(), false);
  assert.equal(lastUser(), "bea");
});

await test("caducar no cuenta como cerrar sesión", () => {
  reset();
  markEntered("ana");
  storeOAuthSession(sess(), rec());
  assert.equal(clearSessionIfSeal(jwt(7)), true);
  assert.equal(loadSession(), undefined);
  assert.equal(loadOAuthRecord(), null);
  assert.equal(signedOutHere(), false);
  assert.equal(lastUser(), "ana");
});

await test("una seña ajena no borra ni el registro", () => {
  reset();
  storeOAuthSession(sess({ token: "B" }), rec({ seal: "B" }));
  assert.equal(clearSessionIfSeal("A"), false);
  assert.ok(loadSession());
  assert.ok(loadOAuthRecord());
});

await test("enrichSessionRoles no resucita una sesión cerrada mientras leía", async () => {
  reset();
  const s = sess();
  storeOAuthSession(s, rec());
  await withFetch(
    (url) => {
      if (url.endsWith("/user/teams")) signOut();
      return json([]);
    },
    async () => {
      const next = await enrichSessionRoles(s, "org");
      assert.equal(next.token, s.token, "aun así devuelve lo leído");
    },
  );
  assert.equal(loadSession(), undefined);
  assert.equal(loadOAuthRecord(), null);
});

await test("enrichSessionRoles sin organización tampoco pisa una sesión ajena", async () => {
  reset();
  localStorage.setItem("gt-dcs-session", JSON.stringify(sess({ token: "B" })));
  await enrichSessionRoles(sess({ token: "A" }), "");
  assert.equal(loadSession()?.token, "B");
  assert.equal(loadSession()?.teams, undefined);
});

await test("enrichSessionRoles escribe cuando la sesión sigue siendo la misma", async () => {
  reset();
  const s = sess();
  localStorage.setItem("gt-dcs-session", JSON.stringify(s));
  await withFetch(() => json([]), async () => void (await enrichSessionRoles(s, "org")));
  assert.deepEqual(loadSession()?.teams, []);
});

await test("refreshUser tampoco resucita una sesión cerrada", async () => {
  reset();
  const s = sess();
  storeOAuthSession(s, rec());
  await withFetch(
    (url) => {
      if (url.endsWith("/user")) signOut();
      return json({ id: 1, login: "ana", avatar_url: "a" });
    },
    async () => void (await refreshUser(s)),
  );
  assert.equal(loadSession(), undefined);
});

await test("refreshUser escribe cuando la sesión sigue siendo la misma", async () => {
  reset();
  const s = sess();
  localStorage.setItem("gt-dcs-session", JSON.stringify(s));
  await withFetch(() => json({ id: 1, login: "ana", avatar_url: "nueva" }), async () => void (await refreshUser(s)));
  assert.equal(loadSession()?.avatarUrl, "nueva");
});

await test("entrar con un token pegado borra el registro OAuth y recuerda la cuenta", async () => {
  reset();
  saveOAuthRecord(rec());
  localStorage.setItem("gt-dcs-signed-out", "1");
  await withFetch(() => json({ id: 2, login: "bea", avatar_url: "" }), async () => void (await signInWithToken("https://qa.door43.org", "pegado")));
  assert.equal(loadOAuthRecord(), null);
  assert.equal(lastUser(), "bea");
  assert.equal(signedOutHere(), false);
  assert.equal(loadSession()?.method, undefined);
});

await test("entrar con contraseña borra el registro OAuth y recuerda la cuenta", async () => {
  reset();
  saveOAuthRecord(rec());
  localStorage.setItem("gt-dcs-signed-out", "1");
  const realFetch = globalThis.fetch;
  // Fake Door43: no tokens yet, one is minted, then /user. Fake credentials only.
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/user/tokens") || url.includes("/tokens")) {
      return init?.method === "POST" ? json({ id: 1, name: "taller-x-abc", sha1: "minted-fake", scopes: [] }) : json([]);
    }
    return json({ id: 3, login: "carla", avatar_url: "" });
  }) as typeof fetch;
  try {
    const session = await signInWithPassword("https://qa.door43.org", "carla", "clave-falsa");
    assert.equal(session.token, "minted-fake");
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(loadOAuthRecord(), null);
  assert.equal(lastUser(), "carla");
  assert.equal(signedOutHere(), false);
  assert.equal(loadSession()?.method, undefined);
});

// ---- Renewing the access token: once across tabs, telling a lost session from a passing failure ----

const NOW = 5_000_000;
const RENEW_URL = "https://qa.door43.org/login/oauth/access_token";
const oauthError = (error: string, error_description = "") => new Response(JSON.stringify({ error, error_description }), { status: 400, headers: { "Content-Type": "application/json" } });

/** Web Locks with a real queue: one holder at a time, and a request still waiting can be aborted. */
function fakeLocks(): LockLike {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    request<T>(_name: string, options: { signal: AbortSignal }, fn: () => Promise<T>): Promise<T> {
      const prev = tail;
      let release!: () => void;
      tail = new Promise<void>((r) => (release = r));
      return new Promise<T>((resolve, reject) => {
        let state: "waiting" | "granted" | "aborted" = "waiting";
        options.signal.addEventListener("abort", () => {
          if (state !== "waiting") return;
          state = "aborted";
          reject(new DOMException("aborted", "AbortError"));
        });
        void prev.then(async () => {
          if (state === "aborted") return release();
          state = "granted";
          try {
            resolve(await fn());
          } catch (err) {
            reject(err);
          } finally {
            release();
          }
        });
      });
    },
  };
}

/** A clock that never moves on its own: `fire(ms)` completes the sleeps of that length; 2 s ones complete at once. */
function fakeClock() {
  const sleeps: number[] = [];
  const pending: { ms: number; done: () => void }[] = [];
  return {
    sleeps,
    /** Runs when a 2 s sleep starts: what happens in other tabs while this one waits. */
    during2s: null as null | (() => void),
    sleep(ms: number) {
      return new Promise<void>((resolve) => {
        sleeps.push(ms);
        if (ms === 2000) {
          this.during2s?.();
          resolve();
        } else pending.push({ ms, done: resolve });
      });
    },
    fire(ms: number) {
      for (const p of pending.filter((x) => x.ms === ms)) p.done();
    },
  };
}

/**
 * A Door43 that renews: it knows the one refresh token that is good, hands out a new pair for it, and answers "used"
 * to any other. `script` answers in order before that; `during` runs while a request is in flight.
 */
function fakeDoor43(firstRefresh = "refresh-0") {
  const state = {
    renewals: 0,
    requests: [] as { url: string; contentType: string | null; params: URLSearchParams }[],
    good: firstRefresh,
    script: [] as (Response | "hang" | "network")[],
    during: null as null | (() => void | Promise<void>),
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const params = new URLSearchParams(String(init?.body ?? ""));
      state.requests.push({ url: String(input), contentType: new Headers(init?.headers).get("Content-Type"), params });
      await new Promise((r) => setTimeout(r, 0)); // the answer takes a moment: other callers get in
      await state.during?.();
      const next = state.script.shift();
      if (next === "network") throw new TypeError("network down");
      if (next === "hang") {
        await new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
      }
      if (next instanceof Response) return next;
      if (params.get("refresh_token") !== state.good) return oauthError("unauthorized_client", "token was already used");
      state.renewals++;
      const n = state.renewals;
      state.good = `refresh-${n}`;
      return json({ access_token: jwt(7, 100 + n), refresh_token: state.good, expires_in: 3600, token_type: "bearer" });
    }) as typeof fetch,
  };
  return state;
}

/** Deps for one "tab": its own in-flight map, everything else shared. */
function tabDeps(door43: ReturnType<typeof fakeDoor43>, clock: ReturnType<typeof fakeClock>, locks: LockLike | null, over: Partial<RenewDeps> = {}): Partial<RenewDeps> {
  return { fetch: door43.fetch, store: localStorage, locks, now: () => NOW, sleep: (ms) => clock.sleep(ms), inFlight: new Map(), ...over };
}

/** Signed in with Door43, the access token about to expire. */
function seedOAuth(over: Partial<OAuthRecord> = {}): OAuthRecord {
  reset();
  const record = rec({ seal: jwt(7), accessToken: jwt(7, 1), refreshToken: "refresh-0", expiresAt: NOW + 60_000, ...over });
  storeOAuthSession(sess({ token: record.seal }), record);
  return record;
}

await test("clasifica cada respuesta de la tabla", () => {
  const e = (error: string, error_description = "") => ({ error, error_description });
  assert.equal(classifyRenewal(200, { access_token: "a", refresh_token: "r", expires_in: 3600 }), "ok");
  assert.equal(classifyRenewal(200, {}), "transient");
  assert.equal(classifyRenewal(400, e("unauthorized_client", "token was already used")), "used");
  assert.equal(classifyRenewal(400, e("invalid_grant", "cannot increase the grant counter")), "used");
  assert.equal(classifyRenewal(400, e("unauthorized_client", "unable to parse refresh token")), "definitive");
  assert.equal(classifyRenewal(400, e("invalid_grant", "grant does not exist")), "definitive");
  assert.equal(classifyRenewal(400, e("invalid_client")), "definitive");
  for (const [s, b] of [[429, {}], [403, {}], [500, {}], [503, "<html>"], [400, e("invalid_request", "server error")], [400, "<html>"]] as const) assert.equal(classifyRenewal(s, b), "transient");
});

await test("renovar pide a Door43 en forma de formulario, sin pasar por la compuerta de escrituras", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const result = await renewAccessToken(record.accessToken, tabDeps(door43, fakeClock(), fakeLocks()));
  assert.equal(result.kind, "ok");
  const [req] = door43.requests;
  assert.equal(req.url, RENEW_URL);
  assert.equal(req.contentType, "application/x-www-form-urlencoded");
  assert.deepEqual([...req.params.entries()].sort(), [["client_id", "client-x"], ["grant_type", "refresh_token"], ["refresh_token", "refresh-0"]]);
});

await test("muchos 401 a la vez producen una sola renovación", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const deps = tabDeps(door43, fakeClock(), fakeLocks());
  const results = await Promise.all(Array.from({ length: 20 }, () => renewAccessToken(record.accessToken, deps)));
  assert.equal(door43.renewals, 1);
  assert.equal(door43.requests.length, 1, "los otros 19 ni llamaron a Door43");
  assert.ok(results.every((r) => r.kind === "ok" && r.record.accessToken === jwt(7, 101)));
});

await test("dos pestañas: la segunda usa lo que guardó la primera", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const clock = fakeClock();
  const locks = fakeLocks();
  const [a, b] = await Promise.all([renewAccessToken(record.accessToken, tabDeps(door43, clock, locks)), renewAccessToken(record.accessToken, tabDeps(door43, clock, locks))]);
  assert.equal(door43.renewals, 1);
  assert.equal(door43.requests.length, 1, "la segunda pestaña ni llamó a Door43");
  assert.ok(a.kind === "ok" && b.kind === "ok" && a.record.accessToken === b.record.accessToken);
  assert.equal(loadOAuthRecord()?.accessToken, jwt(7, 101));
});

await test("renovar conserva la seña y cuenta la caducidad desde el reloj de aquí", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const result = await renewAccessToken(record.accessToken, tabDeps(door43, fakeClock(), fakeLocks()));
  assert.ok(result.kind === "ok");
  assert.equal(result.record.seal, record.seal);
  assert.notEqual(result.record.accessToken, record.accessToken);
  assert.equal(result.record.expiresAt, NOW + 3600 * 1000);
  assert.deepEqual(loadOAuthRecord(), result.record);
  assert.equal(loadOAuthRecord()?.refreshToken, "refresh-1");
  assert.equal(loadSession()?.token, record.seal, "la sesión guarda la misma seña");
});

await test("sin Web Locks también renueva una sola vez en la pestaña", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const deps = tabDeps(door43, fakeClock(), null);
  const results = await Promise.all(Array.from({ length: 5 }, () => renewAccessToken(record.accessToken, deps)));
  assert.equal(door43.renewals, 1);
  assert.equal(door43.requests.length, 1, "las otras 4 ni llamaron a Door43");
  assert.ok(results.every((r) => r.kind === "ok"));
});

await test("una renovación terminada no se queda en la memoria de la pestaña", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const deps = tabDeps(door43, fakeClock(), fakeLocks());
  await renewAccessToken(record.accessToken, deps);
  assert.equal(deps.inFlight!.size, 0);
});

await test("cerrar sesión durante una renovación no escribe nada", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  door43.during = () => signOut();
  const result = await renewAccessToken(record.accessToken, tabDeps(door43, fakeClock(), fakeLocks()));
  assert.equal(result.kind, "gone");
  assert.equal(loadOAuthRecord(), null);
  assert.equal(loadSession(), undefined);
});

await test("sin registro no hay nada que renovar", async () => {
  reset();
  const door43 = fakeDoor43();
  assert.deepEqual(await renewAccessToken(jwt(7, 1), tabDeps(door43, fakeClock(), fakeLocks())), { kind: "gone" });
  assert.equal(door43.requests.length, 0);
});

await test("otra persona entró durante la renovación: no se pisa", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const other = rec({ username: "bea", seal: "B", grantId: 9, accessToken: jwt(9, 1), refreshToken: "refresh-b" });
  door43.during = () => storeOAuthSession(sess({ token: "B", username: "bea" }), other);
  const result = await renewAccessToken(record.accessToken, tabDeps(door43, fakeClock(), fakeLocks()));
  assert.equal(result.kind, "gone");
  assert.deepEqual(loadOAuthRecord(), other);
  assert.equal(loadSession()?.token, "B");
});

await test("el registro cambió de seña pero la sesión no: tampoco se escribe", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  // Someone else's record while the session of this tab is still the old one.
  const other = rec({ seal: "B", accessToken: jwt(7, 77) });
  door43.during = () => void saveOAuthRecord(other);
  const result = await renewAccessToken(record.accessToken, tabDeps(door43, fakeClock(), fakeLocks()));
  assert.equal(result.kind, "gone");
  assert.deepEqual(loadOAuthRecord(), other);
});

await test("token usado: si otra pestaña ya guardó uno más nuevo, lo toma sin esperar", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const clock = fakeClock();
  door43.script.push(oauthError("unauthorized_client", "token was already used"));
  door43.during = () => {
    door43.during = null;
    saveOAuthRecord({ ...record, accessToken: jwt(7, 55), refreshToken: "refresh-55" });
  };
  const result = await renewAccessToken(record.accessToken, tabDeps(door43, clock, fakeLocks()));
  assert.ok(result.kind === "ok" && result.record.accessToken === jwt(7, 55));
  assert.deepEqual(clock.sleeps.filter((ms) => ms === 2000), []);
});

await test("token usado: sin nada nuevo, reintenta una vez a los 2 s y, si se repite, es definitivo", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const clock = fakeClock();
  door43.script.push(oauthError("invalid_grant", "cannot increase the grant counter"), oauthError("unauthorized_client", "token was already used"));
  const result = await renewAccessToken(record.accessToken, tabDeps(door43, clock, fakeLocks()));
  assert.deepEqual(result, { kind: "definitive", seal: record.seal });
  assert.equal(clock.sleeps.filter((ms) => ms === 2000).length, 1);
  assert.equal(door43.requests.length, 2);
  assert.deepEqual(loadOAuthRecord(), record, "no toca el registro: cerrar la sesión le toca a quien llama");
});

await test("token usado una vez y bien a la segunda: renueva", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const clock = fakeClock();
  door43.script.push(oauthError("unauthorized_client", "token was already used"));
  const result = await renewAccessToken(record.accessToken, tabDeps(door43, clock, fakeLocks()));
  assert.ok(result.kind === "ok");
  assert.equal(clock.sleeps.filter((ms) => ms === 2000).length, 1);
  assert.equal(loadOAuthRecord()?.refreshToken, "refresh-1");
});

await test("un rechazo definitivo devuelve la seña y no escribe", async () => {
  const record = seedOAuth();
  for (const answer of [oauthError("invalid_grant", "grant does not exist"), oauthError("invalid_client"), oauthError("unauthorized_client", "unable to parse refresh token")]) {
    const door43 = fakeDoor43();
    door43.script.push(answer);
    assert.deepEqual(await renewAccessToken(record.accessToken, tabDeps(door43, fakeClock(), fakeLocks())), { kind: "definitive", seal: record.seal });
    assert.deepEqual(loadOAuthRecord(), record);
  }
});

await test("sin red, un 5xx, un 429 o una página rara: la sesión sigue", async () => {
  const record = seedOAuth();
  for (const answer of ["network", new Response("{}", { status: 500 }), new Response("{}", { status: 429 }), new Response("<html>", { status: 200 }), oauthError("invalid_request", "server error")] as const) {
    const door43 = fakeDoor43();
    door43.script.push(answer);
    assert.deepEqual(await renewAccessToken(record.accessToken, tabDeps(door43, fakeClock(), fakeLocks())), { kind: "transient" });
    assert.deepEqual(loadOAuthRecord(), record);
  }
});

await test("a los 8 s sin respuesta, la renovación se corta y la sesión sigue", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const clock = fakeClock();
  door43.script.push("hang");
  const pending = renewAccessToken(record.accessToken, tabDeps(door43, clock, fakeLocks()));
  await new Promise((r) => setTimeout(r, 20));
  clock.fire(8000);
  assert.deepEqual(await pending, { kind: "transient" });
  assert.deepEqual(loadOAuthRecord(), record);
});

await test("con el candado ocupado 10 s, la petición sigue con el token que hay", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const clock = fakeClock();
  const locks = fakeLocks();
  // A frozen tab holds the lock and never lets go.
  let letGo!: () => void;
  const frozen = locks.request("taller-oauth-renew", { signal: new AbortController().signal }, () => new Promise<void>((r) => (letGo = r)));
  const pending = renewAccessToken(record.accessToken, tabDeps(door43, clock, locks));
  await new Promise((r) => setTimeout(r, 20));
  clock.fire(10_000);
  assert.deepEqual(await pending, { kind: "transient" });
  assert.equal(door43.requests.length, 0);
  assert.deepEqual(loadOAuthRecord(), record);
  letGo();
  await frozen;
  // And the queue is not left stuck by the one that gave up.
  assert.equal((await renewAccessToken(record.accessToken, tabDeps(door43, clock, locks))).kind, "ok");
});

/** Bea's sign-in, as another tab would leave it. */
const bea = () => rec({ username: "bea", seal: jwt(9), grantId: 9, accessToken: jwt(9, 1), refreshToken: "refresh-b" });
const signInBea = () => storeOAuthSession(sess({ token: jwt(9), username: "bea" }), bea());

await test("otra persona ya había entrado antes de la llamada: no se le da su token a esta pestaña", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  signInBea();
  assert.deepEqual(await renewAccessToken(record.accessToken, tabDeps(door43, fakeClock(), fakeLocks())), { kind: "gone" });
  assert.equal(door43.requests.length, 0);
  assert.deepEqual(loadOAuthRecord(), bea());
});

await test("un token que no es un JWT de OAuth tampoco recibe el registro de otro", async () => {
  seedOAuth();
  const door43 = fakeDoor43();
  assert.deepEqual(await renewAccessToken("token-de-contraseña", tabDeps(door43, fakeClock(), fakeLocks())), { kind: "gone" });
  assert.equal(door43.requests.length, 0);
});

await test("otra persona entró mientras esperaba los 2 s del reintento: gone y su registro queda igual", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const clock = fakeClock();
  clock.during2s = signInBea;
  door43.script.push(oauthError("unauthorized_client", "token was already used"));
  assert.deepEqual(await renewAccessToken(record.accessToken, tabDeps(door43, clock, fakeLocks())), { kind: "gone" });
  assert.equal(door43.requests.length, 1, "no volvió a llamar con el token de otra persona");
  assert.deepEqual(loadOAuthRecord(), bea());
});

await test("un token más nuevo del mismo permiso durante el reintento sí se usa", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const clock = fakeClock();
  clock.during2s = () => void saveOAuthRecord({ ...record, accessToken: jwt(7, 66), refreshToken: "refresh-66" });
  door43.script.push(oauthError("unauthorized_client", "token was already used"));
  const result = await renewAccessToken(record.accessToken, tabDeps(door43, clock, fakeLocks()));
  assert.ok(result.kind === "ok" && result.record.accessToken === jwt(7, 66));
  assert.equal(door43.requests.length, 1);
});

await test("un segundo «usado» relee antes de rendirse: si ya hay uno más nuevo, lo toma", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const clock = fakeClock();
  door43.script.push(oauthError("unauthorized_client", "token was already used"), oauthError("unauthorized_client", "token was already used"));
  let calls = 0;
  door43.during = () => {
    // On the second request another tab saves a newer token of the same grant, just before Door43 answers "used".
    if (++calls === 2) void saveOAuthRecord({ ...record, accessToken: jwt(7, 88), refreshToken: "refresh-88" });
  };
  const result = await renewAccessToken(record.accessToken, tabDeps(door43, clock, fakeLocks()));
  assert.ok(result.kind === "ok" && result.record.accessToken === jwt(7, 88));
});

await test("cambió solo la sesión durante la renovación: gone y no se escribe nada", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  // The record keeps its seal; the stored session is another one.
  door43.during = () => localStorage.setItem("gt-dcs-session", JSON.stringify(sess({ token: "B", username: "bea" })));
  assert.deepEqual(await renewAccessToken(record.accessToken, tabDeps(door43, fakeClock(), fakeLocks())), { kind: "gone" });
  assert.deepEqual(loadOAuthRecord(), record);
  assert.equal(loadSession()?.token, "B");
});

await test("si el almacenamiento no deja guardar lo renovado, el token nuevo sirve igual", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  await withFailingWrite(1, async () => {
    const result = await renewAccessToken(record.accessToken, tabDeps(door43, fakeClock(), fakeLocks()));
    assert.ok(result.kind === "ok" && result.record.accessToken === jwt(7, 101), "no se toma por un fallo pasajero");
  });
  assert.deepEqual(loadOAuthRecord(), record, "lo guardado no cambió");
  assert.equal(door43.renewals, 1, "no gastó más tokens de renovación");
});

await test("ensureFresh solo renueva cuando quedan menos de 2 minutos", async () => {
  const door43 = fakeDoor43();
  const deps = tabDeps(door43, fakeClock(), fakeLocks());
  const fresh = seedOAuth({ expiresAt: NOW + 120_000 });
  assert.deepEqual(await ensureFresh(fresh, deps), { kind: "ok", record: fresh });
  assert.equal(door43.renewals, 0);
  const stale = seedOAuth({ expiresAt: NOW + 119_999 });
  const result = await ensureFresh(stale, deps);
  assert.ok(result.kind === "ok" && result.record.accessToken !== stale.accessToken);
  assert.equal(door43.renewals, 1);
});

await test("tokenForJoin con una sesión de contraseña da el mismo token", async () => {
  reset();
  const door43 = fakeDoor43();
  const deps = tabDeps(door43, fakeClock(), fakeLocks());
  assert.deepEqual(await tokenForJoin("token-de-contraseña", deps), { kind: "ok", token: "token-de-contraseña" });
  assert.equal(door43.renewals, 0);
});

await test("tokenForJoin con OAuth da el token vigente, renovándolo si hace falta", async () => {
  const door43 = fakeDoor43();
  const deps = tabDeps(door43, fakeClock(), fakeLocks());
  const fresh = seedOAuth({ expiresAt: NOW + 3_600_000 });
  assert.deepEqual(await tokenForJoin(fresh.seal, deps), { kind: "ok", token: fresh.accessToken });
  assert.equal(door43.renewals, 0);
  const stale = seedOAuth({ expiresAt: NOW + 1_000 });
  assert.deepEqual(await tokenForJoin(stale.seal, deps), { kind: "ok", token: jwt(7, 101) });
});

await test("tokenForJoin: sin registro, o de otro permiso, la sesión se perdió", async () => {
  reset();
  const deps = tabDeps(fakeDoor43(), fakeClock(), fakeLocks());
  assert.deepEqual(await tokenForJoin(jwt(7), deps), { kind: "gone" });
  seedOAuth({ grantId: 9 });
  assert.deepEqual(await tokenForJoin(jwt(7), deps), { kind: "gone" });
});

await test("tokenForJoin pasa lo pasajero y lo definitivo tal cual", async () => {
  const door43 = fakeDoor43();
  const stale = seedOAuth({ expiresAt: NOW });
  door43.script.push("network");
  assert.deepEqual(await tokenForJoin(stale.seal, tabDeps(door43, fakeClock(), fakeLocks())), { kind: "transient" });
  door43.script.push(oauthError("invalid_grant", "grant does not exist"));
  assert.deepEqual(await tokenForJoin(stale.seal, tabDeps(door43, fakeClock(), fakeLocks())), { kind: "definitive", seal: stale.seal });
});

await test("ningún token aparece en lo que dice la consola durante una renovación", async () => {
  const record = seedOAuth();
  const door43 = fakeDoor43();
  const said: string[] = [];
  const real = { log: console.log, warn: console.warn, error: console.error, info: console.info, debug: console.debug };
  for (const k of Object.keys(real) as (keyof typeof real)[]) console[k] = (...a: unknown[]) => void said.push(a.map(String).join(" "));
  try {
    door43.script.push("network");
    await renewAccessToken(record.accessToken, tabDeps(door43, fakeClock(), fakeLocks()));
    await renewAccessToken(record.accessToken, tabDeps(door43, fakeClock(), fakeLocks()));
  } finally {
    Object.assign(console, real);
  }
  assert.deepEqual(said, []);
});

// ---- The session guard: send the current OAuth token, and retry once after a 401 ----

const API_URL = "https://qa.door43.org/api/v1/user";

/** A Door43 API: 200 for the tokens in `valid`, 401 for any other. Keeps what it saw. */
function fakeApi(valid: Iterable<string>) {
  const state = {
    valid: new Set(valid),
    seen: [] as { url: string; auth: string; accept: string | null; method: string; body: string | null }[],
    /** Runs while a request is in flight: what happens in other tabs meanwhile. */
    onRequest: null as null | (() => void),
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : null;
      const headers = new Headers(init?.headers ?? req?.headers);
      const method = (init?.method ?? req?.method ?? "GET").toUpperCase();
      let body: string | null = null;
      if (init?.body !== undefined && init.body !== null) body = typeof init.body === "string" ? init.body : "[stream]";
      else if (req?.body) body = await req.text();
      const auth = headers.get("authorization") ?? "";
      state.seen.push({ url: req ? req.url : String(input), auth, accept: headers.get("accept"), method, body });
      state.onRequest?.();
      return state.valid.has(auth.replace(/^token /i, "")) ? json({ ok: true }) : new Response("{}", { status: 401 });
    }) as typeof fetch,
  };
  return state;
}

/** Runs `fn` with the guard (and its OAuth deps) over `api`; puts everything back after. `expired` lists the seals it announced. */
async function withOAuthGuard(
  api: { fetch: typeof fetch },
  deps: Partial<RenewDeps>,
  fn: (state: { expired: string[] }) => Promise<void>,
  wrap: (inner: typeof fetch) => typeof fetch = (inner) => inner,
) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = wrap(api.fetch);
  const state = { expired: [] as string[] };
  const uninstall = installSessionExpiryGuard({ getSessionToken: () => loadSession()?.token, onExpired: (seal) => void state.expired.push(seal), oauth: deps });
  try {
    await fn(state);
  } finally {
    uninstall();
    globalThis.fetch = realFetch;
  }
}

await test("cambia la seña por el token vigente, conservando la cabecera", async () => {
  const record = seedOAuth({ expiresAt: NOW + 3_600_000 });
  const auth = `token ${record.seal}`;
  const variants: [string, () => [RequestInfo | URL, RequestInit?]][] = [
    ["objeto con la cabecera en minúsculas", () => [API_URL, { headers: { authorization: auth, accept: "application/json" } }]],
    ["Headers", () => [API_URL, { headers: new Headers({ Authorization: auth, Accept: "application/json" }) }]],
    ["arreglo", () => [API_URL, { headers: [["Authorization", auth], ["Accept", "application/json"]] }]],
    ["Request", () => [new Request(API_URL, { headers: { authorization: auth, accept: "application/json" } })]],
    ["URL", () => [new URL(API_URL), { headers: { Authorization: auth, Accept: "application/json" } }]],
  ];
  for (const [name, make] of variants) {
    const api = fakeApi([record.accessToken]);
    const door43 = fakeDoor43();
    await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async (state) => {
      const [input, init] = make();
      const res = await fetch(input, init);
      assert.equal(res.status, 200, name);
      assert.equal(api.seen.length, 1, name);
      assert.equal(api.seen[0].auth, `token ${record.accessToken}`, `${name}: el servidor ve el vigente`);
      assert.equal(api.seen[0].accept, "application/json", `${name}: lo demás se conserva`);
      assert.equal(api.seen[0].url, API_URL, `${name}: mismo destino`);
      assert.equal(door43.requests.length, 0, name);
      assert.deepEqual(state.expired, []);
    });
  }
});

await test("una sesión con contraseña no se toca", async () => {
  reset();
  localStorage.setItem("gt-dcs-session", JSON.stringify(sess({ token: "token-de-contraseña", method: undefined })));
  const api = fakeApi(["token-de-contraseña"]);
  const door43 = fakeDoor43();
  await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async () => {
    const res = await fetch(API_URL, { headers: { Authorization: "token token-de-contraseña" } });
    assert.equal(res.status, 200);
    assert.equal(api.seen[0].auth, "token token-de-contraseña");
    assert.equal(door43.renewals + door43.requests.length, 0);
  });
});

await test("una petición sin «token …» no se toca", async () => {
  const record = seedOAuth();
  const api = fakeApi([]);
  const door43 = fakeDoor43();
  await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async (state) => {
    for (const init of [undefined, { headers: { Authorization: "Basic dXNlcjpwYXNz" } }]) {
      assert.equal((await fetch(API_URL, init)).status, 401);
    }
    assert.deepEqual(api.seen.map((s) => s.auth), ["", "Basic dXNlcjpwYXNz"]);
    assert.equal(door43.requests.length, 0);
    assert.deepEqual(state.expired, []);
    assert.deepEqual(loadOAuthRecord(), record);
  });
});

await test("renueva antes si quedan menos de 2 minutos", async () => {
  const record = seedOAuth({ expiresAt: NOW + 60_000 });
  const api = fakeApi([jwt(7, 101)]);
  const door43 = fakeDoor43();
  await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async () => {
    const res = await fetch(API_URL, { headers: { Authorization: `token ${record.seal}` } });
    assert.equal(res.status, 200);
    assert.equal(door43.renewals, 1);
    assert.equal(api.seen.length, 1, "la petición salió una sola vez, ya con el nuevo");
    assert.equal(api.seen[0].auth, `token ${jwt(7, 101)}`);
  });
});

await test("un 401 renueva y reintenta una sola vez, con el mismo cuerpo", async () => {
  const record = seedOAuth({ expiresAt: NOW + 3_600_000 });
  const auth = `token ${record.seal}`;
  const makers: [string, () => [RequestInfo | URL, RequestInit?]][] = [
    ["cuerpo en init", () => [API_URL, { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: '{"a":1}' }]],
    ["Request con cuerpo", () => [new Request(API_URL, { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: '{"a":1}' })]],
  ];
  for (const [name, make] of makers) {
    seedOAuth({ expiresAt: NOW + 3_600_000 }); // each one starts from the same record
    const api = fakeApi([jwt(7, 101)]); // the token of the record is already refused
    const door43 = fakeDoor43();
    await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async (state) => {
      const [input, init] = make();
      const res = await fetch(input, init);
      assert.equal(res.status, 200, name);
      assert.equal(door43.renewals, 1, name);
      assert.equal(api.seen.length, 2, `${name}: dos envíos`);
      assert.equal(api.seen[0].auth, `token ${record.accessToken}`, name);
      assert.equal(api.seen[1].auth, `token ${jwt(7, 101)}`, name);
      assert.equal(api.seen[0].body, '{"a":1}', name);
      assert.equal(api.seen[1].body, '{"a":1}', `${name}: el mismo cuerpo`);
      assert.deepEqual(state.expired, []);
    });
  }
});

await test("un cuerpo en stream no se reintenta: se devuelve el 401", async () => {
  seedOAuth({ expiresAt: NOW + 3_600_000 });
  const api = fakeApi([]);
  const door43 = fakeDoor43();
  await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async (state) => {
    const body = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode("x"));
        c.close();
      },
    });
    const res = await fetch(API_URL, { method: "POST", headers: { Authorization: `token ${jwt(7)}` }, body, duplex: "half" } as RequestInit);
    assert.equal(res.status, 401);
    assert.equal(api.seen.length, 1);
    assert.equal(door43.requests.length, 0);
    assert.deepEqual(state.expired, []);
  });
});

await test("un segundo 401 cierra la sesión una vez, aunque lleguen varios", async () => {
  const record = seedOAuth({ expiresAt: NOW + 3_600_000 });
  const api = fakeApi([]); // Door43 refuses every token
  const door43 = fakeDoor43();
  await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async (state) => {
    const call = () => fetch(API_URL, { headers: { Authorization: `token ${record.seal}` } });
    await assert.rejects(call(), SessionExpiredError);
    assert.equal(state.expired.length, 1);
    assert.deepEqual(state.expired, [record.seal]);
    assert.equal(door43.renewals, 1);
    const outcomes = await Promise.allSettled([call(), call(), call()]);
    assert.ok(outcomes.every((o) => o.status === "rejected" && o.reason instanceof SessionExpiredError));
    assert.equal(state.expired.length, 1, "se avisa una sola vez");
    assert.equal(door43.renewals, 1, "ni una renovación más");
    assert.equal(door43.requests.length, 1);
    const before = api.seen.length;
    await assert.rejects(fetch(API_URL, { headers: { Authorization: `token ${jwt(7, 101)}` } }), SessionExpiredError);
    assert.equal(api.seen.length, before, "ya caducada: ni sale a la red");
  });
  // And several at once, from the start.
  seedOAuth({ expiresAt: NOW + 3_600_000 });
  const api2 = fakeApi([]);
  const door43b = fakeDoor43();
  await withOAuthGuard(api2, tabDeps(door43b, fakeClock(), fakeLocks()), async (state) => {
    const call = () => fetch(API_URL, { headers: { Authorization: `token ${record.seal}` } });
    const outcomes = await Promise.allSettled([call(), call(), call()]);
    assert.ok(outcomes.every((o) => o.status === "rejected" && o.reason instanceof SessionExpiredError));
    assert.equal(state.expired.length, 1);
    assert.equal(door43b.renewals, 1, "tres a la vez, una sola renovación");
    assert.equal(door43b.requests.length, 1, "y una sola llamada a Door43");
  });
});

await test("el reloj adelantado no cierra la sesión", async () => {
  const record = seedOAuth({ expiresAt: NOW + 3_600_000 }); // the phone thinks the token has an hour left
  const api = fakeApi([jwt(7, 101)]); // Door43 says it does not
  const door43 = fakeDoor43();
  await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async (state) => {
    const res = await fetch(API_URL, { headers: { Authorization: `token ${record.seal}` } });
    assert.equal(res.status, 200);
    assert.equal(door43.renewals, 1);
    assert.deepEqual(state.expired, []);
    assert.equal(loadOAuthRecord()?.accessToken, jwt(7, 101));
  });
});

await test("un 401 sin red para renovar no cierra la sesión", async () => {
  const record = seedOAuth({ expiresAt: NOW + 3_600_000 });
  const api = fakeApi([]);
  const door43 = fakeDoor43();
  door43.script.push("network");
  await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async (state) => {
    const call = () => fetch(API_URL, { headers: { Authorization: `token ${record.seal}` } });
    await assert.rejects(call(), Door43UnreachableError);
    assert.equal(state.expired.length, 0);
    assert.deepEqual(loadOAuthRecord(), record);
    try {
      door43.script.push("network");
      await call();
      assert.fail("debía fallar");
    } catch (err) {
      assert.equal((err as Error).message, tNow("signIn.offlineRetry"));
      assert.equal(isSessionExpiredError(err), false, "no se toma por sesión caducada");
    }
  });
});

await test("un 429 o una página HTML al renovar no cierra la sesión", async () => {
  for (const answer of [new Response("{}", { status: 429 }), new Response("<html>", { status: 200 }), new Response("<html>", { status: 503 })]) {
    const record = seedOAuth({ expiresAt: NOW + 3_600_000 });
    const api = fakeApi([]);
    const door43 = fakeDoor43();
    door43.script.push(answer);
    await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async (state) => {
      await assert.rejects(fetch(API_URL, { headers: { Authorization: `token ${record.seal}` } }), Door43UnreachableError);
      assert.equal(state.expired.length, 0);
      assert.ok(loadOAuthRecord());
      assert.deepEqual(loadOAuthRecord(), record);
    });
  }
});

await test("otra pestaña cerró sesión durante el 401: caduca sin escribir", async () => {
  for (const [name, during] of [
    ["cerró la sesión", () => signOut()],
    ["entró otra persona", signInBea],
  ] as const) {
    const record = seedOAuth({ expiresAt: NOW + 3_600_000 });
    const api = fakeApi([]);
    const door43 = fakeDoor43();
    api.onRequest = () => {
      api.onRequest = null;
      during();
    };
    const afterOther = name === "cerró la sesión" ? null : bea();
    await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async (state) => {
      await assert.rejects(fetch(API_URL, { headers: { Authorization: `token ${record.seal}` } }), SessionExpiredError, name);
      assert.deepEqual(state.expired, [record.seal], `${name}: se avisa con la seña de esta pestaña`);
      assert.equal(door43.requests.length, 0, `${name}: no llamó a Door43 con lo de otro`);
      assert.deepEqual(loadOAuthRecord(), afterOther, `${name}: no escribió ningún registro nuevo`);
    });
  }
});

await test("el 401 de un Worker no renueva", async () => {
  const record = seedOAuth({ expiresAt: NOW + 3_600_000 });
  const api = fakeApi([]);
  const door43 = fakeDoor43();
  await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async (state) => {
    const res = await fetch("https://push.example/notify", { headers: { Authorization: `token ${record.seal}` } });
    assert.equal(res.status, 401);
    assert.equal(door43.renewals + door43.requests.length, 0);
    assert.equal(state.expired.length, 0);
    assert.deepEqual(loadOAuthRecord(), record);
  });
});

await test("el registro de un servidor no sirve a una petición al otro", async () => {
  const record = seedOAuth({ expiresAt: NOW + 3_600_000 }); // a QA record
  const api = fakeApi([record.seal]);
  const door43 = fakeDoor43();
  await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async () => {
    assert.equal((await fetch("https://git.door43.org/api/v1/user", { headers: { Authorization: `token ${record.seal}` } })).status, 200);
    assert.equal(api.seen[0]?.auth, `token ${record.seal}`, "la seña sale tal cual: no se cambia por un token de otro servidor");
    assert.equal(door43.renewals + door43.requests.length, 0);
  });
});

await test("la renovación no cuenta como escritura", async () => {
  const record = seedOAuth({ expiresAt: NOW + 3_600_000 });
  const gated = (inner: typeof fetch) => gatedFetch(inner, createGate(6));
  const api = fakeApi([jwt(7, 101)]);
  const door43 = fakeDoor43();
  const before = door43Writes();
  await withOAuthGuard(
    api,
    tabDeps(door43, fakeClock(), fakeLocks()),
    async () => {
      assert.equal((await fetch(API_URL, { headers: { Authorization: `token ${record.seal}` } })).status, 200);
      assert.equal(door43.renewals, 1);
      assert.equal(door43Writes(), before, "una lectura con renovación no cuenta nada");
    },
    gated,
  );
  // A write counts its two sends (the real attempts at Door43) and not the renewal between them.
  seedOAuth({ expiresAt: NOW + 3_600_000 });
  const api2 = fakeApi([jwt(7, 101)]);
  const mark = door43Writes();
  await withOAuthGuard(
    api2,
    tabDeps(fakeDoor43(), fakeClock(), fakeLocks()),
    async () => {
      await fetch(API_URL, { method: "POST", headers: { Authorization: `token ${record.seal}` }, body: "{}" });
      assert.equal(door43Writes() - mark, 2);
    },
    gated,
  );
});

await test("ningún error muestra un token", async () => {
  const record = seedOAuth({ expiresAt: NOW + 3_600_000 });
  const secrets = [record.seal, record.accessToken, record.refreshToken, jwt(7, 101), "refresh-1"];
  const url = `${API_URL}?access_token=${record.accessToken}`;
  const errors: unknown[] = [];
  const door43a = fakeDoor43();
  door43a.script.push("network");
  await withOAuthGuard(fakeApi([]), tabDeps(door43a, fakeClock(), fakeLocks()), async () => {
    errors.push(await fetch(url, { headers: { Authorization: `token ${record.seal}` } }).catch((e) => e));
  });
  seedOAuth({ expiresAt: NOW + 3_600_000 });
  await withOAuthGuard(fakeApi([]), tabDeps(fakeDoor43(), fakeClock(), fakeLocks()), async () => {
    errors.push(await fetch(url, { headers: { Authorization: `token ${record.seal}` } }).catch((e) => e));
    errors.push(await fetch(url, { headers: { Authorization: `token ${record.seal}` } }).catch((e) => e)); // already expired
  });
  assert.ok(errors[0] instanceof Door43UnreachableError && errors[1] instanceof SessionExpiredError && errors[2] instanceof SessionExpiredError);
  for (const err of errors as (Error & { technicalDetail: string })[]) {
    const said = [err.message, err.technicalDetail, String(err), err.stack ?? "", JSON.stringify(err), JSON.stringify(Object.getOwnPropertyDescriptors(err))].join("\n");
    for (const secret of secrets) assert.ok(!said.includes(secret), "un token aparece en un error");
    assert.ok(!said.includes("access_token"), "ni siquiera la consulta");
  }
});

// ---- Review fixes: the push Worker, other servers, another person in the tab, the real gate ----

const WORKER_URL = "https://push.example/subscribe";
const PROD = "https://git.door43.org";

await test("el Worker de avisos recibe el token vigente, no la seña, y no se renueva con su 401", async () => {
  const record = seedOAuth({ expiresAt: NOW + 3_600_000 });
  const auth = `token ${record.seal}`;
  const variants: [string, () => [RequestInfo | URL, RequestInit?]][] = [
    ["objeto", () => [WORKER_URL, { method: "POST", headers: { authorization: auth, "x-door43-host": "https://qa.door43.org", "content-type": "application/json" }, body: "{}" }]],
    ["Headers y mayúsculas", () => [WORKER_URL, { headers: new Headers({ Authorization: auth, "X-Door43-Host": "https://qa.door43.org/" }) }]],
    ["Request", () => [new Request(WORKER_URL, { headers: { authorization: auth, "x-door43-host": "https://qa.door43.org" } })]],
  ];
  for (const [name, make] of variants) {
    const api = fakeApi([record.accessToken]);
    const door43 = fakeDoor43();
    await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async () => {
      const [input, init] = make();
      assert.equal((await fetch(input, init)).status, 200, name);
      assert.equal(api.seen.length, 1, name);
      assert.equal(api.seen[0].auth, `token ${record.accessToken}`, `${name}: el Worker ve el vigente`);
      assert.equal(api.seen[0].url, WORKER_URL, `${name}: mismo destino`);
    });
  }
  // About to expire: renewed first, like for Door43.
  const stale = seedOAuth({ expiresAt: NOW + 60_000 });
  const api2 = fakeApi([jwt(7, 101)]);
  const door43 = fakeDoor43();
  await withOAuthGuard(api2, tabDeps(door43, fakeClock(), fakeLocks()), async () => {
    const res = await fetch(WORKER_URL, { headers: { Authorization: `token ${stale.seal}`, "x-door43-host": "https://qa.door43.org" } });
    assert.equal(res.status, 200);
    assert.equal(door43.renewals, 1);
    assert.equal(api2.seen[0].auth, `token ${jwt(7, 101)}`);
  });
  // The Worker's own 401 says nothing about the session.
  const kept = seedOAuth({ expiresAt: NOW + 3_600_000 });
  const api3 = fakeApi([]);
  const door43c = fakeDoor43();
  await withOAuthGuard(api3, tabDeps(door43c, fakeClock(), fakeLocks()), async (state) => {
    const res = await fetch(WORKER_URL, { headers: { Authorization: `token ${kept.seal}`, "x-door43-host": "https://qa.door43.org" } });
    assert.equal(res.status, 401);
    assert.equal(api3.seen.length, 1, "sin reintento");
    assert.equal(door43c.renewals + door43c.requests.length, 0);
    assert.deepEqual(state.expired, []);
    assert.deepEqual(loadOAuthRecord(), kept);
  });
});

await test("a un Worker sin x-door43-host, o con el de otro servidor, la seña le llega tal cual", async () => {
  const record = seedOAuth({ expiresAt: NOW + 3_600_000 });
  const api = fakeApi([record.seal]);
  const door43 = fakeDoor43();
  await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async (state) => {
    for (const extra of [{}, { "x-door43-host": PROD }, { "x-door43-host": "no es una dirección" }]) {
      assert.equal((await fetch(WORKER_URL, { headers: { Authorization: `token ${record.seal}`, ...extra } })).status, 200);
    }
    assert.deepEqual(api.seen.map((s) => s.auth), Array(3).fill(`token ${record.seal}`));
    assert.equal(door43.renewals + door43.requests.length, 0);
    assert.deepEqual(state.expired, []);
  });
});

await test("la renovación no devuelve el registro de otro servidor con el mismo permiso", async () => {
  const record = seedOAuth({ expiresAt: NOW + 3_600_000 }); // QA, grant 7
  const prodSeal = jwt(7, 900);
  const prod = rec({ host: PROD, seal: prodSeal, accessToken: jwt(7, 555), refreshToken: "refresh-prod", expiresAt: NOW + 3_600_000 });
  const api = fakeApi([jwt(7, 555)]); // production's token would be accepted by this fake
  const door43 = fakeDoor43();
  // While the QA request is in flight, another tab signs in on production (same grant number).
  api.onRequest = () => {
    api.onRequest = null;
    storeOAuthSession(sess({ host: PROD, token: prodSeal }), prod);
  };
  await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async (state) => {
    await assert.rejects(fetch(API_URL, { headers: { Authorization: `token ${record.seal}` } }), SessionExpiredError);
    assert.deepEqual(state.expired, [record.seal], "la sesión de QA terminó");
    assert.equal(api.seen.length, 1, "no se reenvió");
    assert.ok(api.seen.every((s) => !s.auth.includes(jwt(7, 555))), "el token de producción no salió a QA");
    assert.equal(door43.requests.length, 0);
    assert.deepEqual(loadOAuthRecord(), prod, "lo de producción queda intacto");
  });
  // The same at the level of the renewal and of joining.
  seedOAuth({ expiresAt: NOW + 3_600_000 });
  saveOAuthRecord(prod);
  const deps = tabDeps(fakeDoor43(), fakeClock(), fakeLocks());
  assert.deepEqual(await renewAccessToken(jwt(7, 1), { ...deps, expectHost: "https://qa.door43.org" }), { kind: "gone" });
  assert.deepEqual(await renewAccessToken(jwt(7, 1), { ...deps, expectHost: "no es una dirección" }), { kind: "gone" });
  assert.deepEqual(await tokenForJoin(jwt(7), { ...deps, expectHost: "https://qa.door43.org" }), { kind: "gone" });
  assert.deepEqual(await tokenForJoin(jwt(7), { ...deps, expectHost: PROD }), { kind: "ok", token: jwt(7, 555) });
});

await test("quien cambió de persona en otra pestaña se entera de que su sesión terminó, una vez", async () => {
  const record = seedOAuth({ expiresAt: NOW + 3_600_000 });
  signInBea(); // another tab signed in as Bea (grant 9): this tab's grant 7 has no record any more
  const api = fakeApi([]);
  const door43 = fakeDoor43();
  await withOAuthGuard(api, tabDeps(door43, fakeClock(), fakeLocks()), async (state) => {
    const call = () => fetch(API_URL, { headers: { Authorization: `token ${record.seal}` } });
    await assert.rejects(call(), SessionExpiredError);
    assert.deepEqual(state.expired, [record.seal]);
    const before = api.seen.length;
    await assert.rejects(call(), SessionExpiredError);
    assert.equal(api.seen.length, before, "ya terminada: ni sale a la red");
    assert.equal(state.expired.length, 1);
    assert.deepEqual(loadOAuthRecord(), bea(), "la sesión de Bea no se toca");
    assert.equal(door43.requests.length, 0);
  });
});

await test("un token que no es un JWT sigue las reglas de siempre aunque no haya registro", async () => {
  seedOAuth();
  signInBea();
  const api = fakeApi([]);
  await withOAuthGuard(api, tabDeps(fakeDoor43(), fakeClock(), fakeLocks()), async (state) => {
    assert.equal((await fetch(API_URL, { headers: { Authorization: "token ghp-pegado-a-mano" } })).status, 401);
    assert.deepEqual(state.expired, []);
  });
});

await test("la renovación por el camino normal no pasa por la compuerta de escrituras", async () => {
  const record = seedOAuth({ expiresAt: NOW + 60_000 });
  const door43 = fakeDoor43();
  const api = fakeApi([jwt(7, 101)]);
  const saved = underGate;
  // One fake serves both the API and the token endpoint; the guard reaches the latter by `fetchBeforeGate()` itself.
  underGate = (async (input: RequestInfo | URL, init?: RequestInit) => (String(input).endsWith("/login/oauth/access_token") ? door43.fetch(input, init) : api.fetch(input, init))) as typeof fetch;
  installDoor43Gate(6); // the gate is already in place (see the dispatcher above): this only makes it explicit
  const { fetch: _unused, ...deps } = tabDeps(door43, fakeClock(), fakeLocks()); // no `fetch`: the default one
  const before = door43Writes();
  try {
    await withOAuthGuard(
      { fetch: underGate },
      deps,
      async () => {
        const res = await fetch(API_URL, { headers: { Authorization: `token ${record.seal}` } });
        assert.equal(res.status, 200);
        assert.equal(door43.renewals, 1, "se renovó de verdad, por el fetch de antes de la compuerta");
        assert.equal(door43.requests[0].url, RENEW_URL);
        assert.equal(door43Writes(), before, "y esa renovación (un POST) no cuenta como escritura");
      },
      (inner) => gatedFetch(inner, createGate(6)),
    );
  } finally {
    underGate = saved;
  }
});


// ── Task 8: where the sign-in is offered, and how it starts ──
const cfg = { appName: "Taller", clients: { [QA_HOST]: "cid-qa" }, origins: ["https://taller.idiomaspuentes.org/", "https://taller-b2h.pages.dev/", "http://localhost:5183/"] };
const memStore = (): TokenStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};
const throwingStore: TokenStore = {
  getItem() { throw new Error("blocked"); },
  setItem() { throw new Error("blocked"); },
  removeItem() { throw new Error("blocked"); },
};

await test("PKCE con el vector del RFC 7636", async () => {
  assert.equal(await challengeFor("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
});
await test("el botón sale solo con aplicación y dirección registradas", () => {
  const e = (origin: string, secure = true, dev = false): SignInEnv => ({ origin, baseUrl: "/", secure, dev });
  assert.equal(door43SignIn(QA_HOST, e("https://taller.idiomaspuentes.org"), cfg)?.redirectUri, "https://taller.idiomaspuentes.org/");
  assert.equal(door43SignIn(QA_HOST, e("http://localhost:5183", true, true), cfg)?.redirectUri, "http://localhost:5183/");
  assert.equal(door43SignIn(PRODUCTION_HOST, e("https://taller.idiomaspuentes.org"), cfg), null, "sin aplicación para ese servidor");
  assert.equal(door43SignIn(QA_HOST, e("https://abc.taller-b2h.pages.dev"), cfg), null);
  assert.equal(door43SignIn(QA_HOST, e("http://192.168.1.5:5177", false, true), cfg), null);
  assert.equal(door43SignIn("http://localhost:8788", e("http://localhost:5183", true, true), cfg)?.clientId, "taller-mock");
  assert.equal(door43SignIn("http://localhost:8788", e("http://localhost:5183", true, false), cfg), null);
});
await test("sin contexto seguro, sin aplicación o con localhost fuera de desarrollo no hay botón", () => {
  const e = (o: string, secure: boolean, dev: boolean): SignInEnv => ({ origin: o, baseUrl: "/", secure, dev });
  assert.equal(door43SignIn(QA_HOST, e("https://taller.idiomaspuentes.org", false, false), cfg), null);
  assert.equal(door43SignIn(QA_HOST, e("https://taller.idiomaspuentes.org", true, false), { ...cfg, clients: {} }), null);
  assert.equal(door43SignIn(QA_HOST, e("http://localhost:5183", true, false), cfg), null);
  assert.equal(door43SignIn(QA_HOST, e("https://taller.idiomaspuentes.org", true, false), cfg)?.clientId, "cid-qa");
});
await test("la dirección lleva los siete permisos y S256", () => {
  const q = new URL(authorizeUrl(QA_HOST, "id", "https://a/", "st", "ch")).searchParams;
  assert.equal(q.get("scope"), TOKEN_SCOPES.join(" "));
  assert.equal(q.get("response_type"), "code");
  assert.equal(q.get("code_challenge_method"), "S256");
  assert.equal(q.get("client_id"), "id");
  assert.equal(q.get("redirect_uri"), "https://a/");
  assert.equal(q.get("state"), "st");
  assert.equal(q.get("code_challenge"), "ch");
  assert.ok(authorizeUrl(QA_HOST, "id", "https://a/", "st", "ch").startsWith(`${QA_HOST}/login/oauth/authorize?`));
});
const prodEnv: SignInEnv = { origin: "https://taller.idiomaspuentes.org", baseUrl: "/", secure: true, dev: false };
await test("guarda el flujo antes de salir, con servidor y ruta", async () => {
  const store = memStore();
  const urls: string[] = [];
  let storedWhenLeaving: string | null = null;
  const go = (u: string) => { storedWhenLeaving = store.getItem("gt-dcs-oauth-flow"); urls.push(u); };
  // Uses the real tallerConfig for the registered QA client: the production origin is registered there.
  const ok = await startDoor43SignIn(QA_HOST, "#/mis-tareas", { store, go, env: prodEnv, config: cfg, now: () => 1000 });
  assert.equal(ok, true);
  assert.equal(urls.length, 1);
  assert.ok(storedWhenLeaving, "el flujo ya estaba guardado cuando se salió");
  const flow = loadOAuthFlow(store, 1000)!;
  const q = new URL(urls[0]).searchParams;
  assert.equal(flow.host, QA_HOST);
  assert.equal(flow.route, "#/mis-tareas");
  assert.equal(flow.state, q.get("state"));
  assert.equal(await challengeFor(flow.verifier), q.get("code_challenge"));
  assert.equal(flow.clientId, q.get("client_id"));
  assert.equal(flow.redirectUri, q.get("redirect_uri"));
  assert.equal(flow.at, 1000);
  assert.ok(flow.verifier.length >= 43);
  // A second start replaces the pending flow.
  await startDoor43SignIn(QA_HOST, "#/otra", { store, go, env: prodEnv, config: cfg, now: () => 2000 });
  const second = loadOAuthFlow(store, 2000)!;
  assert.equal(second.route, "#/otra");
  assert.notEqual(second.state, flow.state);
  assert.equal(second.at, 2000);
});
await test("con localStorage bloqueado no navega", async () => {
  let went = 0;
  const go = () => { went++; };
  assert.equal(await startDoor43SignIn(QA_HOST, "#/x", { store: throwingStore, go, env: prodEnv, config: cfg }), false);
  assert.equal(went, 0);
});
await test("sin dirección registrada no guarda ni navega", async () => {
  const store = memStore();
  let went = 0;
  const env: SignInEnv = { origin: "https://abc.taller-b2h.pages.dev", baseUrl: "/", secure: true, dev: false };
  assert.equal(await startDoor43SignIn(QA_HOST, "#/x", { store, go: () => void went++, env, config: cfg }), false);
  assert.equal(went, 0);
  assert.equal(store.data.size, 0);
});
await test("direcciones parecidas a las registradas no ofrecen el botón", () => {
  const e = (origin: string, secure = true, dev = false): SignInEnv => ({ origin, baseUrl: "/", secure, dev });
  assert.equal(door43SignIn(QA_HOST, e("https://taller.idiomaspuentes.org.evil.com"), cfg), null);
  assert.equal(door43SignIn(QA_HOST, e("http://taller.idiomaspuentes.org"), cfg), null);
  assert.equal(door43SignIn(QA_HOST, e("https://taller.idiomaspuentes.org:8443"), cfg), null);
  assert.equal(door43SignIn(QA_HOST, e("https://evil.com"), cfg), null);
});
await test("una dirección local vale solo para su puerto, y una sin puerto no vale para los demás (Door43 no la acepta)", () => {
  const e = (origin: string, dev = true): SignInEnv => ({ origin, baseUrl: "/", secure: true, dev });
  const withPort = { ...cfg, origins: ["http://localhost:5183/"] };
  assert.equal(door43SignIn(QA_HOST, e("http://localhost:5183"), withPort)?.redirectUri, "http://localhost:5183/");
  assert.equal(door43SignIn(QA_HOST, e("http://localhost:5184"), withPort), null);
  const bare = { ...cfg, origins: ["http://localhost/"] };
  assert.equal(door43SignIn(QA_HOST, e("http://localhost:5184"), bare), null);
  assert.equal(door43SignIn(QA_HOST, e("http://localhost:5183", false), withPort), null, "fuera de desarrollo, nunca");
});
await test("la configuración real registra cada dirección local con su puerto", () => {
  const origins = tallerConfig.oauth?.origins ?? [];
  const local = origins.filter((o) => new URL(o).hostname === "localhost");
  assert.ok(local.length > 0, "hay puertos de desarrollo registrados");
  for (const o of local) assert.match(o, /^http:\/\/localhost:\d+\/$/, o);
  const e = (origin: string): SignInEnv => ({ origin, baseUrl: "/", secure: true, dev: true });
  for (const o of local) assert.equal(door43SignIn(QA_HOST, e(o.replace(/\/$/, "")))?.redirectUri, o, `${o} ofrece el botón y vuelve a sí misma`);
  assert.ok(door43SignIn(QA_HOST, e("http://localhost:5175")), "el puerto de npm run dev");
  assert.equal(door43SignIn(QA_HOST, e("http://localhost:5190")), null, "un puerto sin registrar no ofrece el botón");
});
await test("la configuración real ofrece producción en los dos sitios publicados y en ningún puerto local", () => {
  const e = (origin: string, dev: boolean): SignInEnv => ({ origin, baseUrl: "/", secure: true, dev });
  for (const site of ["https://taller.idiomaspuentes.org", "https://taller-b2h.pages.dev"]) {
    assert.deepEqual(door43SignIn(PRODUCTION_HOST, e(site, false)), { clientId: "7076eb9c-7e47-456f-9f08-00f6e3f3e046", redirectUri: `${site}/` }, site);
  }
  // The production application registers no local address: offering it there would end in Door43's «Unregistered Redirect URI».
  const local = (tallerConfig.oauth?.origins ?? []).filter((o) => new URL(o).hostname === "localhost");
  for (const o of local) {
    for (const host of [PRODUCTION_HOST, `${PRODUCTION_HOST}/`]) assert.equal(door43SignIn(host, e(o.replace(/\/$/, ""), true)), null, `${o} contra ${host}`);
  }
});
await test("la configuración se compara normalizada (mayúsculas, barra final)", () => {
  const e: SignInEnv = { origin: "https://taller.idiomaspuentes.org", baseUrl: "/", secure: true, dev: false };
  const odd = { appName: "T", clients: { "https://QA.door43.org/": "cid" }, origins: ["HTTPS://Taller.IdiomasPuentes.org"] };
  assert.equal(door43SignIn(QA_HOST, e, odd)?.clientId, "cid");
});
await test("con una base que no es la raíz, la dirección de vuelta la incluye", () => {
  const env: SignInEnv = { origin: "https://taller.idiomaspuentes.org", baseUrl: "/taller/", secure: true, dev: false };
  const c = { ...cfg, origins: ["https://taller.idiomaspuentes.org/taller/"] };
  assert.equal(door43SignIn(QA_HOST, env, c)?.redirectUri, "https://taller.idiomaspuentes.org/taller/");
  assert.equal(door43SignIn(QA_HOST, { ...env, baseUrl: "/" }, c), null);
});
await test("el cliente del mock guarda su flujo con la dirección de la página", async () => {
  const store = memStore();
  const env: SignInEnv = { origin: "http://localhost:5183", baseUrl: "/", secure: true, dev: true };
  const urls: string[] = [];
  assert.equal(await startDoor43SignIn("http://localhost:8788", "#/x", { store, go: (u) => void urls.push(u), env, config: cfg, now: () => 7 }), true);
  const flow = loadOAuthFlow(store, 7)!;
  assert.equal(flow.clientId, "taller-mock");
  assert.equal(flow.redirectUri, "http://localhost:5183/");
  assert.equal(flow.host, "http://localhost:8788");
  assert.ok(urls[0].startsWith("http://localhost:8788/login/oauth/authorize?"));
});
await test("el cliente del mock no vale si la página no es localhost", async () => {
  const store = memStore();
  let went = 0;
  const env: SignInEnv = { origin: "https://taller.idiomaspuentes.org", baseUrl: "/", secure: true, dev: true };
  assert.equal(await startDoor43SignIn("http://localhost:8788", "#/x", { store, go: () => void went++, env, config: cfg }), false);
  assert.equal(went, 0);
  assert.equal(store.data.size, 0);
});
await test("si salir falla, devuelve false y no deja el flujo guardado", async () => {
  const store = memStore();
  const go = () => { throw new Error("no navigation"); };
  assert.equal(await startDoor43SignIn(QA_HOST, "#/x", { store, go, env: prodEnv, config: cfg }), false);
  assert.equal(store.getItem("gt-dcs-oauth-flow"), null);
});
await test("un flujo con hora del futuro caduca y se borra; uno vencido también", () => {
  const store = memStore();
  const flow = { verifier: "v", state: "s", host: QA_HOST, clientId: "c", redirectUri: "https://a/", route: "#/", at: 100_000 };
  saveOAuthFlow(flow, store);
  assert.ok(loadOAuthFlow(store, 100_000 - 30_000), "unos segundos de diferencia de reloj se toleran");
  assert.equal(loadOAuthFlow(store, 100_000 - 61_000), null);
  assert.equal(store.getItem("gt-dcs-oauth-flow"), null, "se borró con su verifier");
  saveOAuthFlow(flow, store);
  assert.equal(loadOAuthFlow(store, 100_000 + FLOW_TTL_MS + 1), null);
  assert.equal(store.getItem("gt-dcs-oauth-flow"), null);
  store.setItem("gt-dcs-oauth-flow", "{no json");
  assert.equal(loadOAuthFlow(store), null);
  assert.equal(store.getItem("gt-dcs-oauth-flow"), null);
});
await test("el flujo caduca a los diez minutos y un JSON roto no lanza", () => {
  const store = memStore();
  const flow = { verifier: "v", state: "s", host: QA_HOST, clientId: "c", redirectUri: "https://a/", route: "#/", at: 5000 };
  assert.equal(saveOAuthFlow(flow, store), true);
  assert.equal(FLOW_TTL_MS, 10 * 60 * 1000);
  assert.deepEqual(loadOAuthFlow(store, 5000 + FLOW_TTL_MS - 1), flow);
  assert.equal(loadOAuthFlow(store, 5000 + FLOW_TTL_MS + 1), null);
  store.setItem("gt-dcs-oauth-flow", "{no json");
  assert.equal(loadOAuthFlow(store), null);
  store.setItem("gt-dcs-oauth-flow", JSON.stringify({ verifier: 1 }));
  assert.equal(loadOAuthFlow(store), null);
  assert.equal(loadOAuthFlow(throwingStore), null);
  assert.equal(saveOAuthFlow(flow, throwingStore), false);
});
await test("«ya entró con Door43» se marca y se lee sin lanzar", () => {
  const store = memStore();
  assert.equal(door43Done(store), false);
  markDoor43Done(store);
  assert.equal(door43Done(store), true);
  assert.equal(door43Done(throwingStore), false);
  markDoor43Done(throwingStore);
});

// ── Task 9: the return, before anything is drawn ──
const R_FLOW = { verifier: "ver", state: "st1", host: QA_HOST, clientId: "cid-qa", redirectUri: "https://taller.idiomaspuentes.org/", route: "#/tarea/3", at: 10_000 };
const R_NOW = 20_000;
await test("readReturn: una prueba por fila de la tabla", () => {
  const old = { ...R_FLOW, at: 0 };
  assert.deepEqual(readReturn("", null, false, R_NOW), { kind: "none" });
  assert.deepEqual(readReturn("", old, false, FLOW_TTL_MS + 5), { kind: "none" });
  assert.deepEqual(readReturn("", R_FLOW, true, R_NOW), { kind: "none" });
  assert.deepEqual(readReturn("", R_FLOW, false, R_NOW), { kind: "unfinished" });
  assert.deepEqual(readReturn("?code=c&state=st1", R_FLOW, false, R_NOW), { kind: "exchange", code: "c", flow: R_FLOW });
  assert.deepEqual(readReturn("?code=c&state=st1", null, false, R_NOW), { kind: "lost" });
  assert.deepEqual(readReturn("?code=c&state=st1", old, false, FLOW_TTL_MS + 5), { kind: "lost" });
  assert.deepEqual(readReturn("?code=c&state=otro", R_FLOW, false, R_NOW), { kind: "lost" });
  assert.deepEqual(readReturn("?code=c", R_FLOW, false, R_NOW), { kind: "lost" });
  assert.deepEqual(readReturn("?error=access_denied&state=st1", R_FLOW, false, R_NOW), { kind: "cancelled", flow: R_FLOW });
  assert.deepEqual(readReturn("?error=server_error&state=st1", R_FLOW, false, R_NOW), { kind: "failed", flow: R_FLOW });
  assert.deepEqual(readReturn("?error=access_denied&state=otro", R_FLOW, false, R_NOW), { kind: "cancelled", flow: null });
  assert.deepEqual(readReturn("?error=server_error&state=otro", R_FLOW, false, R_NOW), { kind: "failed", flow: null });
  assert.deepEqual(readReturn("?error=server_error", null, false, R_NOW), { kind: "failed", flow: null });
  // An expired flow does not count as own, even with the same state; nor one dated beyond the clock skew.
  assert.deepEqual(readReturn("?error=access_denied&state=st1", old, false, FLOW_TTL_MS + 5), { kind: "cancelled", flow: null });
  const future = { ...R_FLOW, at: R_NOW + 61_000 };
  assert.deepEqual(readReturn("?code=c&state=st1", future, false, R_NOW), { kind: "lost" });
  assert.deepEqual(readReturn("?error=server_error&state=st1", future, false, R_NOW), { kind: "failed", flow: null });
});

type ReturnCall = { url: string; method: string; headers: Record<string, string>; body: string };
function fakeReturnDoor43(opts: { login?: string; access?: string; userStatus?: number; delay?: Promise<void>; throws?: boolean } = {}) {
  const calls: ReturnCall[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? "GET", headers: (init?.headers ?? {}) as Record<string, string>, body: String(init?.body ?? "") });
    if (opts.throws) throw new Error("red caída");
    if (opts.delay) await opts.delay;
    if (url.endsWith("/login/oauth/access_token")) {
      return new Response(JSON.stringify({ access_token: opts.access ?? jwt(7, 1), refresh_token: "rt-1", expires_in: 3600, token_type: "bearer" }), { status: 200 });
    }
    if (url.endsWith("/api/v1/user")) {
      return opts.userStatus && opts.userStatus !== 200
        ? new Response("{}", { status: opts.userStatus })
        : new Response(JSON.stringify({ login: opts.login ?? "ana", avatar_url: "https://a/x.png" }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  return { f, calls };
}
const resetBrowser = () => {
  (globalThis.localStorage as Storage).clear();
};
const rdeps = (over: Partial<ReturnDeps> = {}) => {
  const flowStore = memStore();
  const replaced: string[] = [];
  const order: string[] = [];
  return { flowStore, replaced, order, deps: { search: "?code=c1&state=st1", pathname: "/", replaceUrl: (u: string) => { replaced.push(u); order.push("replace"); }, store: flowStore, root: null, now: () => R_NOW, timeoutMs: 15_000, ...over } as Partial<ReturnDeps> };
};

await test("limpia la dirección antes de todo y pone la ruta guardada", async () => {
  resetBrowser();
  const d = rdeps();
  saveOAuthFlow(R_FLOW, d.flowStore);
  const { f, calls } = fakeReturnDoor43();
  let firstFetchAt = -1;
  const wrapped = ((i: RequestInfo | URL, n?: RequestInit) => { if (firstFetchAt < 0) firstFetchAt = d.order.length; return f(i, n); }) as typeof fetch;
  await beginSignInReturn({ ...d.deps, fetch: wrapped });
  assert.equal(d.replaced[0], "/#/tarea/3");
  assert.ok(firstFetchAt >= 1, "la dirección se limpió antes del primer fetch");
  assert.ok(calls.length >= 2);
  takeSignInNotice();
});
await test("a applyServerFromUrl no le queda nada que cambiar", async () => {
  resetBrowser();
  forceHost(PRODUCTION_HOST);
  const d = rdeps({ search: "?code=c1&state=st1&server=production" });
  saveOAuthFlow(R_FLOW, d.flowStore);
  await beginSignInReturn({ ...d.deps, fetch: fakeReturnDoor43().f });
  assert.equal(new URL(d.replaced[0], "http://x").search, "");
  assert.equal(new URL(d.replaced[0], "http://x").hash, "#/tarea/3");
  assert.equal(forcedHost(), QA_HOST);
});
await test("el cambio va en formulario, con el verificador, y /user con la llave explícita", async () => {
  resetBrowser();
  const d = rdeps();
  saveOAuthFlow(R_FLOW, d.flowStore);
  const { f, calls } = fakeReturnDoor43();
  await beginSignInReturn({ ...d.deps, fetch: f });
  const ex = calls[0];
  assert.equal(ex.url, `${QA_HOST}/login/oauth/access_token`);
  assert.equal(ex.method, "POST");
  assert.match(ex.headers["Content-Type"] ?? ex.headers["content-type"], /x-www-form-urlencoded/);
  const q = new URLSearchParams(ex.body);
  assert.equal(q.get("grant_type"), "authorization_code");
  assert.equal(q.get("code"), "c1");
  assert.equal(q.get("code_verifier"), "ver");
  assert.equal(q.get("client_id"), "cid-qa");
  assert.equal(q.get("redirect_uri"), R_FLOW.redirectUri);
  const u = calls[1];
  assert.equal(u.url, `${QA_HOST}/api/v1/user`);
  assert.equal(u.headers["Authorization"] ?? u.headers["authorization"], `token ${loadSession()!.token}`);
});
await test("no crea tokens ni cierra otras sesiones", async () => {
  resetBrowser();
  const d = rdeps();
  saveOAuthFlow(R_FLOW, d.flowStore);
  const { f, calls } = fakeReturnDoor43();
  await beginSignInReturn({ ...d.deps, fetch: f });
  assert.ok(calls.every((c) => !/\/users\/[^/]+\/tokens/.test(c.url) && c.method !== "DELETE"));
  assert.equal(calls.length, 2);
});
await test("un token sin permiso legible no abre sesión", async () => {
  resetBrowser();
  const d = rdeps();
  saveOAuthFlow(R_FLOW, d.flowStore);
  await beginSignInReturn({ ...d.deps, fetch: fakeReturnDoor43({ access: "abc" }).f });
  assert.equal(takeSignInNotice(), "failed");
  assert.equal(loadSession(), undefined);
  assert.equal(loadOAuthRecord(), null);
});
await test("un fallo del cambio no rechaza y deja el aviso", async () => {
  resetBrowser();
  const d = rdeps();
  saveOAuthFlow(R_FLOW, d.flowStore);
  await beginSignInReturn({ ...d.deps, fetch: fakeReturnDoor43({ throws: true }).f });
  assert.equal(takeSignInNotice(), "failed");
  assert.equal(takeSignInNotice(), null);
  assert.equal(loadSession(), undefined);
});
await test("un 401 de /user es un fallo, sin anunciar caducidad", async () => {
  resetBrowser();
  const d = rdeps();
  saveOAuthFlow(R_FLOW, d.flowStore);
  let announced = 0;
  const off = onSessionExpired(() => void announced++);
  // The real guard over a global fetch that answers 401: if the call went through it, an expiry would be announced.
  const realFetch = globalThis.fetch;
  let globalCalls = 0;
  globalThis.fetch = (async () => { globalCalls++; return new Response("{}", { status: 401 }); }) as typeof fetch;
  const uninstall = installSessionExpiryGuard({ getSessionToken: () => undefined, onExpired: () => void announced++ });
  try {
    await beginSignInReturn({ ...d.deps, fetch: fakeReturnDoor43({ userStatus: 401 }).f });
  } finally {
    uninstall();
    globalThis.fetch = realFetch;
    off();
  }
  assert.equal(takeSignInNotice(), "failed");
  assert.equal(globalCalls, 0);
  assert.equal(announced, 0);
  assert.equal(loadSession(), undefined);
});
await test("cancelar abre la entrada sin mensaje", () => {
  resetBrowser();
  const d = rdeps({ search: "?error=access_denied&state=st1" });
  saveOAuthFlow(R_FLOW, d.flowStore);
  assert.equal(beginSignInReturn(d.deps), null);
  assert.equal(takeSignInNotice(), "cancelled");
  assert.equal(loadOAuthFlow(d.flowStore, R_NOW), null);
  assert.equal(d.replaced[0], "/#/tarea/3");
});
await test("otro error de Door43 deja el aviso «failed»", () => {
  resetBrowser();
  const d = rdeps({ search: "?error=server_error&state=st1" });
  saveOAuthFlow(R_FLOW, d.flowStore);
  assert.equal(beginSignInReturn(d.deps), null);
  assert.equal(takeSignInNotice(), "failed");
});
await test("un código sin flujo avisa «lost»", () => {
  resetBrowser();
  const d = rdeps();
  assert.equal(beginSignInReturn(d.deps), null);
  assert.equal(takeSignInNotice(), "lost");
  assert.equal(d.replaced[0], "/");
});
await test("el flujo se borra antes del cambio, y solo si era suyo", async () => {
  resetBrowser();
  const d = rdeps();
  saveOAuthFlow(R_FLOW, d.flowStore);
  let during: OAuthFlow | null | undefined;
  const { f } = fakeReturnDoor43();
  const spy = ((i: RequestInfo | URL, n?: RequestInit) => { if (during === undefined) during = loadOAuthFlow(d.flowStore, R_NOW); return f(i, n); }) as typeof fetch;
  await beginSignInReturn({ ...d.deps, fetch: spy });
  assert.equal(during, null);
  // Another tab's flow (different state) must stay, and its code is not exchanged.
  resetBrowser();
  const other = rdeps({ search: "?code=c1&state=zzz" });
  saveOAuthFlow(R_FLOW, other.flowStore);
  const { f: f2, calls } = fakeReturnDoor43();
  assert.equal(beginSignInReturn({ ...other.deps, fetch: f2 }), null);
  assert.equal(calls.length, 0);
  assert.equal(takeSignInNotice(), "lost");
  assert.deepEqual(loadOAuthFlow(other.flowStore, R_NOW), R_FLOW);
  // Deleting re-reads the store: a flow another tab saved in the meantime (other state) stays.
  const mine = memStore();
  saveOAuthFlow({ ...R_FLOW, state: "st2" }, mine);
  clearOAuthFlowIf("st1", mine);
  assert.equal(loadOAuthFlow(mine, R_NOW)?.state, "st2");
  clearOAuthFlowIf("st2", mine);
  assert.equal(loadOAuthFlow(mine, R_NOW), null);
  clearOAuthFlowIf("st1", throwingStore);
});
await test("un fallo inesperado deja el aviso «failed» y no lanza", () => {
  resetBrowser();
  const d = rdeps();
  saveOAuthFlow(R_FLOW, d.flowStore);
  let n = 0;
  const r = beginSignInReturn({ ...d.deps, replaceUrl: () => { if (n++ === 0) throw new Error("boom"); } });
  assert.equal(r, null);
  assert.equal(takeSignInNotice(), "failed");
});
await test("guarda la sesión con scopes actuales y la seña fija", async () => {
  resetBrowser();
  const s = await completeDoor43SignIn(R_FLOW, "c", { signal: new AbortController().signal, fetch: fakeReturnDoor43({ access: jwt(7, 2) }).f, now: () => 5_000 });
  assert.equal(s.method, "oauth");
  assert.equal(sessionNeedsReauth(s), false);
  assert.equal(s.host, QA_HOST);
  assert.equal(s.username, "ana");
  assert.equal(loadSession()?.token, s.token);
  assert.equal(loadSession()?.method, "oauth");
  assert.equal(loadOAuthRecord()?.seal, s.token);
  assert.equal(loadOAuthRecord()?.grantId, 7);
  assert.equal(loadOAuthRecord()?.expiresAt, 5_000 + 3600_000);
  assert.equal(loadOAuthRecord()?.refreshToken, "rt-1");
  assert.equal(door43Done(), true);
});
await test("una entrada que no se completa deja la pantalla en el servidor donde se intentó", async () => {
  // The return address carries no `?server=`, and with no session the app would draw the default server: a
  // person testing on QA would be one tap away from signing in to production.
  const cases: [string, string, typeof fetch?][] = [
    ["cancelada", "?error=access_denied&state=st1"],
    ["fallida en Door43", "?error=server_error&state=st1"],
    ["sin terminar", ""],
    ["fallida al cambiar el código", "?code=c1&state=st1", (async () => new Response("{}", { status: 500 })) as typeof fetch],
  ];
  for (const [name, search, fetch] of cases) {
    resetBrowser();
    forceHost(PRODUCTION_HOST);
    const d = rdeps({ search, ...(fetch ? { fetch } : {}) });
    saveOAuthFlow(R_FLOW, d.flowStore);
    await beginSignInReturn(d.deps);
    assert.equal(forcedHost(), QA_HOST, name);
  }
});
await test("con una sesión guardada, una entrada que no se completa no cambia de servidor", async () => {
  for (const search of ["?error=access_denied&state=st1", "?error=server_error&state=st1"]) {
    resetBrowser();
    forceHost(PRODUCTION_HOST);
    localStorage.setItem("gt-dcs-session", JSON.stringify(sess()));
    assert.ok(loadSession(), "la sesión de la prueba se lee");
    const d = rdeps({ search });
    saveOAuthFlow(R_FLOW, d.flowStore);
    await beginSignInReturn(d.deps);
    assert.equal(forcedHost(), PRODUCTION_HOST, search);
  }
});
await test("el servidor del flujo gana sobre el que parezca activo", async () => {
  resetBrowser();
  forceHost(PRODUCTION_HOST);
  const ctx = { lang: "es-419", contentOrg: "es-419_gl", pmOrg: "BSOJ", book: "NEH", host: PRODUCTION_HOST };
  localStorage.setItem("gt-context", JSON.stringify(ctx));
  await completeDoor43SignIn(R_FLOW, "c", { signal: new AbortController().signal, fetch: fakeReturnDoor43().f });
  assert.equal(forcedHost(), QA_HOST);
  assert.equal(JSON.parse(localStorage.getItem("gt-context")!).host, QA_HOST);
});
await test("a los 15 s cancela y una respuesta tardía no guarda nada", async () => {
  resetBrowser();
  const d = rdeps({ timeoutMs: 20 });
  saveOAuthFlow(R_FLOW, d.flowStore);
  let release!: () => void;
  const delay = new Promise<void>((r) => (release = r));
  const { f } = fakeReturnDoor43({ delay });
  await beginSignInReturn({ ...d.deps, fetch: f });
  assert.equal(takeSignInNotice(), "failed");
  release();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(loadSession(), undefined);
  assert.equal(loadOAuthRecord(), null);
  // And directly: an already-aborted signal saves nothing.
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(completeDoor43SignIn(R_FLOW, "c", { signal: ac.signal, fetch: fakeReturnDoor43().f }));
  assert.equal(loadSession(), undefined);
});
await test("otra cuenta sale en «Entró como», la misma no", async () => {
  const run = async (last: string | null, login: string) => {
    resetBrowser();
    if (last) markEntered(last);
    const d = rdeps();
    saveOAuthFlow(R_FLOW, d.flowStore);
    await beginSignInReturn({ ...d.deps, fetch: fakeReturnDoor43({ login }).f });
    return takeEnteredAs();
  };
  assert.equal(await run("ana", "bea"), "bea");
  assert.equal(await run("ana", "ANA"), null);
  assert.equal(await run(null, "ana"), "ana");
  assert.equal(takeEnteredAs(), null);
});
await test("un flujo pendiente sin código avisa sin borrarlo", () => {
  resetBrowser();
  const d = rdeps({ search: "" });
  saveOAuthFlow(R_FLOW, d.flowStore);
  assert.equal(beginSignInReturn(d.deps), null);
  assert.equal(takeSignInNotice(), "unfinished");
  assert.deepEqual(loadOAuthFlow(d.flowStore, R_NOW), R_FLOW);
  assert.equal(d.replaced.length, 0);
});
await test("sin regreso no hace nada", () => {
  resetBrowser();
  const d = rdeps({ search: "?x=1" });
  assert.equal(beginSignInReturn(d.deps), null);
  assert.equal(takeSignInNotice(), null);
  assert.equal(d.replaced.length, 0);
});
await test("solo «exchange» dibuja la pantalla de carga", async () => {
  resetBrowser();
  const root = { replaceChildren(...n: unknown[]) { (this as { kids?: unknown[] }).kids = n; } } as unknown as HTMLElement;
  const els: { className: string; textContent: string }[] = [];
  (globalThis as { document?: unknown }).document = { createElement: () => { const e = { className: "", textContent: "" }; els.push(e); return e; } };
  try {
    const d = rdeps({ root });
    saveOAuthFlow(R_FLOW, d.flowStore);
    await beginSignInReturn({ ...d.deps, fetch: fakeReturnDoor43().f });
    assert.equal(els.length, 1);
    assert.equal(els[0].textContent, tNow("signIn.busy"));
    const d2 = rdeps({ root, search: "?error=access_denied&state=st1" });
    saveOAuthFlow(R_FLOW, d2.flowStore);
    beginSignInReturn(d2.deps);
    takeSignInNotice();
    assert.equal(els.length, 1);
  } finally {
    delete (globalThis as { document?: unknown }).document;
  }
});

// ---- The sign-in screen: one test per row of the table ----
const V_BASE = { available: true, sessionExpired: false, interacted: false, notice: null, door43Done: false, signedOut: false } as const;
const V_OFF = { primary: "door43", passwordOpen: false, message: null, authorizeHint: false, otherPerson: false, door43Link: false } as const;
const view = (over: Partial<SignInViewInput>, expected: SignInViewResult) =>
  assert.deepEqual(signInView({ ...V_BASE, ...over }), expected);
await test("vista fila 1: sin Door43 y sesión caducada", () =>
  view({ available: false, sessionExpired: true }, { ...V_OFF, primary: "password", passwordOpen: true, message: "signIn.expired" }));
await test("vista fila 2: sin Door43", () =>
  view({ available: false }, { ...V_OFF, primary: "password", passwordOpen: true }));
await test("vista fila 2 gana a un aviso cuando no hay Door43", () =>
  view({ available: false, notice: "failed" }, { ...V_OFF, primary: "password", passwordOpen: true }));
await test("vista fila 3: aviso failed", () =>
  view({ notice: "failed" }, { ...V_OFF, passwordOpen: true, message: "signIn.door43Failed", authorizeHint: true }));
await test("vista fila 4: aviso unfinished", () =>
  view({ notice: "unfinished", door43Done: true }, { ...V_OFF, passwordOpen: true, message: "signIn.unfinished" }));
await test("vista fila 5: aviso lost", () =>
  view({ notice: "lost" }, { ...V_OFF, message: "signIn.otherBrowser", authorizeHint: true }));
await test("vista fila 6: caducada y la persona ya tocó algo", () =>
  view({ sessionExpired: true, interacted: true }, { ...V_OFF, primary: "password", passwordOpen: true, message: "signIn.expired", door43Link: true }));
await test("vista fila 7: caducada sin haber tocado nada", () =>
  view({ sessionExpired: true, door43Done: true }, { ...V_OFF, message: "signIn.expired" }));
await test("vista fila 8: salió a propósito", () =>
  view({ signedOut: true }, { ...V_OFF, otherPerson: true, authorizeHint: true }));
await test("vista: un aviso gana a la sesión caducada (fila 3 antes que 7), con o sin haber tocado algo", () => {
  const row3 = { ...V_OFF, passwordOpen: true, message: "signIn.door43Failed", authorizeHint: true } as const;
  view({ notice: "failed", sessionExpired: true }, row3);
  view({ notice: "failed", sessionExpired: true, interacted: true }, row3);
  view({ notice: "lost", sessionExpired: true, interacted: true }, { ...V_OFF, message: "signIn.otherBrowser", authorizeHint: true });
});
await test("vista: lost gana a «salió a propósito»", () =>
  view({ notice: "lost", signedOut: true }, { ...V_OFF, message: "signIn.otherBrowser", authorizeHint: true }));
await test("vista fila 7 con Door43 sin usar sí lleva la pista; la fila 6 la deja", () => {
  view({ sessionExpired: true }, { ...V_OFF, message: "signIn.expired", authorizeHint: true });
  view({ sessionExpired: true, interacted: true }, { ...V_OFF, primary: "password", passwordOpen: true, message: "signIn.expired", door43Link: true });
  // Expired beats «signed out on purpose»: no «other person» line.
  view({ sessionExpired: true, signedOut: true }, { ...V_OFF, message: "signIn.expired", authorizeHint: true });
});
await test("vista fila 9: normal", () => view({}, { ...V_OFF, authorizeHint: true }));
await test("vista fila 9: normal con Door43 ya usado no repite la pista", () => view({ door43Done: true }, V_OFF));
await test("vista fila 9: cancelled entra sin mensaje", () => view({ notice: "cancelled" }, { ...V_OFF, authorizeHint: true }));

// ---- Going back from Door43 restores the page from the cache: the busy state must clear ----
await test("pageshow con persisted quita el estado «Entrando…»; sin persisted no", () => {
  const calls: string[] = [];
  const h = clearBusyOnRestore(() => calls.push("clear"));
  h({ persisted: false });
  assert.deepEqual(calls, []);
  h({ persisted: true });
  assert.deepEqual(calls, ["clear"]);
});

// ---- Notices are consumed once, even when React runs an initializer twice ----
await test("el aviso se toma una sola vez aunque se pida dos veces", () => {
  let taken = 0;
  const first = createNoticeOnce(() => { taken++; return "failed" as SignInNotice | null; });
  assert.equal(first(), "failed");
  assert.equal(first(), "failed");
  assert.equal(taken, 1);
  const none = createNoticeOnce(() => null);
  assert.equal(none(), null);
});

// ---- Who came back, and what a session ending does to a person who already started typing ----
await test("cualquiera de los cuatro eventos cuenta como interacción", () => {
  for (const name of ["pointerdown", "keydown", "beforeinput", "input"]) {
    resetFirstInteractionForTests();
    const target = new EventTarget();
    watchFirstInteraction(target);
    assert.equal(interactedThisLoad(), false, `${name}: nada todavía`);
    target.dispatchEvent(new Event(name));
    assert.equal(interactedThisLoad(), true, name);
  }
  resetFirstInteractionForTests();
  const quiet = new EventTarget();
  watchFirstInteraction(quiet);
  quiet.dispatchEvent(new Event("pointermove"));
  quiet.dispatchEvent(new Event("keyup"));
  assert.equal(interactedThisLoad(), false, "un movimiento o soltar una tecla no es tocar");
});
await test("vigilar dos veces el mismo destino no registra dos veces, y escucha en captura", () => {
  const calls: Array<[string, unknown]> = [];
  const fake = {
    addEventListener: (type: string, _l: unknown, opts: unknown) => void calls.push([type, opts]),
    removeEventListener: () => {},
    dispatchEvent: () => true,
  } as unknown as EventTarget;
  watchFirstInteraction(fake);
  watchFirstInteraction(fake);
  assert.deepEqual(calls.map((c) => c[0]).sort(), ["beforeinput", "input", "keydown", "pointerdown"]);
  for (const [, o] of calls) assert.equal((o as { capture?: boolean }).capture, true);
});
await test("«¿No es usted?» cierra la sesión, olvida la línea y abre la entrada con la contraseña", () => {
  const order: string[] = [];
  notYou({
    signOut: () => void order.push("signOut"),
    setSession: (s) => void order.push(`session:${s}`),
    setEnteredAs: (u) => void order.push(`entered:${u}`),
    setStartWithPassword: (v) => void order.push(`password:${v}`),
    openSignIn: () => void order.push("open"),
  });
  assert.deepEqual(order, ["signOut", "session:null", "entered:null", "password:true", "open"]);
});
await test("un toque sobre la línea, o el foco en ella, no la quita aunque ya pasaron 15 s", () => {
  assert.equal(signedInLineHides({ touched: true, elapsedMs: 20_000, onTheLine: true }), false);
  assert.equal(signedInLineHides({ touched: true, elapsedMs: 20_000, onTheLine: false }), true);
  assert.equal(signedInLineHides({ touched: true, elapsedMs: 5_000, onTheLine: false }), false);
  assert.equal(signedInLineHides({ touched: false, elapsedMs: 60_000, onTheLine: false }), false);
});
await test("la pantalla de propuestas conserva su clave si la sesión caduca y entra la misma persona", () => {
  assert.equal(keyedUsername("ana", "ana", false), "ana");
  assert.equal(keyedUsername(undefined, "ana", true), "ana", "caducada y se mantiene la pantalla");
  assert.equal(keyedUsername(undefined, "ana", false), "", "sin mantenerla, no se arrastra a nadie");
  assert.equal(keyedUsername("ana", "ana", true), keyedUsername(undefined, "ana", true));
  assert.notEqual(keyedUsername("bea", "ana", false), keyedUsername(undefined, "ana", true), "otra persona: pantalla nueva");
});
await test("sin ventana y sin destino, vigilar no falla", () => {
  assert.doesNotThrow(() => watchFirstInteraction());
});
await test("la línea queda hasta el primer toque o 15 s, lo que tarde más", () => {
  assert.equal(signedInLineStays(false, 60_000), true);
  assert.equal(signedInLineStays(true, 14_999), true);
  assert.equal(signedInLineStays(true, 15_000), false);
  assert.equal(signedInLineStays(false, 0), true);
});
await test("«¿No es usted?»: cerrar la sesión deja la entrada sin cuenta ni registro de Door43", () => {
  reset();
  storeOAuthSession(sess(), rec());
  assert.ok(loadSession(), "control: hay sesión");
  assert.ok(loadOAuthRecord(), "control: hay registro");
  signOut();
  assert.equal(loadSession(), undefined);
  assert.equal(loadOAuthRecord(), null);
  assert.equal(signedOutHere(), true);
});
await test("el 401 del intercambio por la ruta normal no pasa por la guarda real ni anuncia caducidad", async () => {
  resetBrowser();
  const realFetch = globalThis.fetch;
  const realUnderGate = underGate;
  let announced = 0;
  let reachedNetwork = 0;
  let throughGlobal = 0;
  underGate = (async () => {
    reachedNetwork++;
    return new Response("{}", { status: 401 });
  }) as typeof fetch;
  // The gate is already in place (its stored fetch is the dispatcher above); the real guard goes over it with a
  // session token, and a spy over the guard counts what reaches global fetch, which is where the guard lives.
  const uninstall = installSessionExpiryGuard({ getSessionToken: () => "gto_session", onExpired: () => void announced++ });
  const guarded = globalThis.fetch;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    throughGlobal++;
    return guarded(input, init);
  }) as typeof fetch;
  const ac = new AbortController();
  try {
    await assert.rejects(completeDoor43SignIn(R_FLOW, "code", { signal: ac.signal }), /token exchange 401/);
    assert.equal(reachedNetwork, 1, "la llamada salió");
    assert.equal(throughGlobal, 0, "pero no por el fetch global, donde está la guarda");
    assert.equal(announced, 0);
    assert.equal(loadSession(), undefined);
    // Control: the same 401, sent signed with the session token through the guarded global fetch, does announce.
    await assert.rejects(
      globalThis.fetch(`${QA_HOST}/api/v1/user`, { headers: { Authorization: "token gto_session" } }),
    );
    assert.equal(announced, 1, "control: por la guarda sí se anuncia");
  } finally {
    globalThis.fetch = realFetch;
    underGate = realUnderGate;
    uninstall();
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
