/**
 * Starting a Door43 OAuth sign-in (authorization code with PKCE). `door43SignIn` is the only place that decides
 * whether the button is offered. Neither the verifier nor any token is ever logged.
 */

import { tallerConfig } from "../config";
import type { TallerConfig } from "../config/types";
import { loadContext, saveContext } from "../domain/store";
import { forceHost } from "../serverChoice";
import { SCOPES_VERSION, TOKEN_SCOPES, lastUser, markEntered, storeOAuthSession, type GtSession } from "./auth";
import { fetchBeforeGate } from "./door43Gate";
import { grantOf, type OAuthRecord, type TokenStore } from "./door43Tokens";

export type SignInEnv = { origin: string; baseUrl: string; secure: boolean; dev: boolean };
export type OAuthFlow = {
  verifier: string;
  state: string;
  host: string;
  clientId: string;
  redirectUri: string;
  route: string;
  at: number;
};

const FLOW_KEY = "gt-dcs-oauth-flow";
const DONE_KEY = "gt-dcs-oauth-done";
/** A flow left pending longer than this is stale: the person never came back. */
export const FLOW_TTL_MS = 10 * 60 * 1000;
/** How far in the future a flow's time may be before it counts as expired (small clock differences). */
const FLOW_SKEW_MS = 60 * 1000;
/** The client the mock OAuth front (scripts/mock-door43/oauth-front.mjs) accepts. */
const MOCK_CLIENT_ID = "taller-mock";

type ViteEnv = { BASE_URL?: string; DEV?: boolean };

function defaultEnv(): SignInEnv {
  const v = (import.meta as { env?: ViteEnv }).env;
  return {
    origin: location.origin,
    baseUrl: v?.BASE_URL ?? "/",
    secure: typeof isSecureContext !== "undefined" && isSecureContext && !!globalThis.crypto?.subtle,
    dev: !!v?.DEV,
  };
}

function defaultStore(): TokenStore {
  return localStorage;
}

const trimHost = (h: string) => h.replace(/\/+$/, "").toLowerCase();
const withSlash = (u: string) => (u.endsWith("/") ? u : `${u}/`);

function parse(u: string): URL | null {
  try {
    return new URL(u);
  } catch {
    return null;
  }
}

/** A page on `http://localhost`, on any port. */
function isLocalhost(u: URL): boolean {
  return u.protocol === "http:" && u.hostname === "localhost";
}

/**
 * The client and redirect address to sign in to `host` from this page, or null when the button must not appear:
 * no secure context (PKCE needs crypto.subtle), no registered application for that server, or a page address that
 * is not registered. `localhost` pages count as registered only while developing.
 */
export function door43SignIn(
  host: string,
  env: SignInEnv = defaultEnv(),
  config: TallerConfig["oauth"] = tallerConfig.oauth,
): { clientId: string; redirectUri: string } | null {
  if (!env.secure) return null;
  const page = parse(env.origin);
  const server = parse(host);
  if (!page || !server) return null;
  const redirect = parse(env.origin.replace(/\/+$/, "") + (env.baseUrl.startsWith("/") ? env.baseUrl : `/${env.baseUrl}`));
  if (!redirect) return null;
  const redirectUri = withSlash(redirect.href);
  if (env.dev && isLocalhost(page) && isLocalhost(server)) return { clientId: MOCK_CLIENT_ID, redirectUri };
  if (!config) return null;
  const clientId = Object.entries(config.clients).find(([h]) => trimHost(h) === trimHost(host))?.[1];
  if (!clientId) return null;
  const publishedOnly = !!config.publishedOnly?.some((h) => trimHost(h) === trimHost(host));
  const registered = config.origins.some((o) => {
    const r = parse(o);
    if (!r) return false;
    // Door43 takes a return address only exactly as registered, port included (QA, 29 November 2026): a bare
    // `http://localhost/` does not stand for other ports. Local addresses count only while developing, and only
    // on a server whose application registers them.
    if (isLocalhost(r) && (!env.dev || publishedOnly)) return false;
    return withSlash(r.href) === redirectUri;
  });
  return registered ? { clientId, redirectUri } : null;
}

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomToken(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** PKCE S256: base64url(SHA-256(verifier)). */
export async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

export function authorizeUrl(host: string, clientId: string, redirectUri: string, state: string, challenge: string): string {
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: TOKEN_SCOPES.join(" "),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return `${trimHost(host)}/login/oauth/authorize?${q.toString()}`;
}

/** Saves the pending flow. False when the storage is blocked (then the return could not be completed). */
export function saveOAuthFlow(flow: OAuthFlow, store?: TokenStore): boolean {
  try {
    (store ?? defaultStore()).setItem(FLOW_KEY, JSON.stringify(flow));
    return true;
  } catch {
    return false;
  }
}

/** The pending flow, or null when there is none, it is malformed or older than `FLOW_TTL_MS`. Never throws. */
export function loadOAuthFlow(store?: TokenStore, now: number = Date.now()): OAuthFlow | null {
  try {
    const s = store ?? defaultStore();
    const raw = s.getItem(FLOW_KEY);
    if (!raw) return null;
    const drop = () => {
      try {
        s.removeItem(FLOW_KEY);
      } catch {
        /* blocked storage */
      }
      return null;
    };
    let p: Partial<OAuthFlow> | null;
    try {
      p = JSON.parse(raw) as Partial<OAuthFlow> | null;
    } catch {
      return drop();
    }
    if (
      !p ||
      typeof p.verifier !== "string" ||
      typeof p.state !== "string" ||
      typeof p.host !== "string" ||
      typeof p.clientId !== "string" ||
      typeof p.redirectUri !== "string" ||
      typeof p.route !== "string" ||
      typeof p.at !== "number"
    ) {
      return drop();
    }
    // Expired, or dated in the future (the clock moved): either way it is not a flow we started a moment ago.
    if (now - p.at > FLOW_TTL_MS || p.at > now + FLOW_SKEW_MS) return drop();
    return { verifier: p.verifier, state: p.state, host: p.host, clientId: p.clientId, redirectUri: p.redirectUri, route: p.route, at: p.at };
  } catch {
    return null;
  }
}

export function clearOAuthFlow(store?: TokenStore): void {
  try {
    (store ?? defaultStore()).removeItem(FLOW_KEY);
  } catch {
    /* blocked storage: nothing to clear */
  }
}

/** Deletes the pending flow only if it is still the one with `state`: a flow another tab just saved stays. */
export function clearOAuthFlowIf(state: string, store?: TokenStore): void {
  try {
    const s = store ?? defaultStore();
    const raw = s.getItem(FLOW_KEY);
    if (!raw) return;
    if ((JSON.parse(raw) as { state?: unknown } | null)?.state === state) s.removeItem(FLOW_KEY);
  } catch {
    /* blocked storage or a broken value: nothing of ours to clear */
  }
}

/** Remembers that this browser has signed in with Door43 at least once. */
export function markDoor43Done(store?: TokenStore): void {
  try {
    (store ?? defaultStore()).setItem(DONE_KEY, "1");
  } catch {
    /* blocked storage */
  }
}

export function door43Done(store?: TokenStore): boolean {
  try {
    return (store ?? defaultStore()).getItem(DONE_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Saves a new flow (replacing any pending one) and only then leaves for Door43. False, without navigating, when the
 * sign-in is not offered here or the flow could not be saved.
 */
export async function startDoor43SignIn(
  host: string,
  route: string,
  deps: {
    store?: TokenStore;
    go?: (url: string) => void;
    env?: SignInEnv;
    now?: () => number;
    config?: TallerConfig["oauth"];
  } = {},
): Promise<boolean> {
  let saved = false;
  try {
    const offer = door43SignIn(host, deps.env, deps.config);
    if (!offer) return false;
    const verifier = randomToken();
    const state = randomToken();
    const flow: OAuthFlow = {
      verifier,
      state,
      host: trimHost(host),
      clientId: offer.clientId,
      redirectUri: offer.redirectUri,
      route,
      at: (deps.now ?? Date.now)(),
    };
    const url = authorizeUrl(host, offer.clientId, offer.redirectUri, state, await challengeFor(verifier));
    if (!saveOAuthFlow(flow, deps.store)) return false;
    saved = true;
    (deps.go ?? ((u: string) => location.assign(u)))(url);
    return true;
  } catch {
    // Could not leave: do not keep a verifier for a sign-in that never started.
    if (saved) clearOAuthFlow(deps.store);
    return false;
  }
}

// ---- The return from Door43 ----

export type ReturnAction =
  | { kind: "none" }
  | { kind: "exchange"; code: string; flow: OAuthFlow }
  | { kind: "cancelled"; flow: OAuthFlow | null }
  | { kind: "failed"; flow: OAuthFlow | null }
  | { kind: "lost" }
  | { kind: "unfinished" };

const flowLive = (flow: OAuthFlow | null, now: number): flow is OAuthFlow =>
  !!flow && now - flow.at <= FLOW_TTL_MS && flow.at <= now + FLOW_SKEW_MS;

/** What the page address says about a sign-in, given the pending flow. Pure: it changes nothing. */
export function readReturn(search: string, flow: OAuthFlow | null, hasSession: boolean, now: number): ReturnAction {
  const q = new URLSearchParams(search);
  const code = q.get("code");
  const error = q.get("error");
  const state = q.get("state");
  const live = flowLive(flow, now) ? flow : null;
  const own = live && !!state && live.state === state ? live : null;
  if (error) return { kind: error === "access_denied" ? "cancelled" : "failed", flow: own };
  if (code) return own ? { kind: "exchange", code, flow: own } : { kind: "lost" };
  if (live && !hasSession) return { kind: "unfinished" };
  return { kind: "none" };
}

let enteredAs: string | null = null;
/** The login the last return left to announce: the first account here or a different one; read once. */
export function takeEnteredAs(): string | null {
  const v = enteredAs;
  enteredAs = null;
  return v;
}

type TokenResponse = { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };

/**
 * Everything after Door43 handed back a code: swaps it for tokens, reads who it is, and saves the session. Nothing is
 * saved if the signal aborted. Throws on any failure (the caller turns that into a notice); never logs a token.
 * The /user call is made here with the new token, not through the client: that one belongs to the session guard.
 */
export async function completeDoor43SignIn(
  flow: OAuthFlow,
  code: string,
  deps: { signal: AbortSignal; fetch?: typeof fetch; store?: TokenStore; now?: () => number },
): Promise<GtSession> {
  const f = deps.fetch ?? fetchBeforeGate();
  const { signal } = deps;
  const stop = () => {
    if (signal.aborted) throw new Error("aborted");
  };
  const res = await f(`${flow.host}/login/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: flow.redirectUri,
      client_id: flow.clientId,
      code_verifier: flow.verifier,
    }).toString(),
    signal,
  });
  stop();
  if (!res.ok) throw new Error(`token exchange ${res.status}`);
  const body = (await res.json()) as TokenResponse | null;
  stop();
  const access = body?.access_token;
  const refresh = body?.refresh_token;
  const expiresIn = body?.expires_in;
  if (typeof access !== "string" || !access || typeof refresh !== "string" || !refresh || typeof expiresIn !== "number" || !(expiresIn > 0)) {
    throw new Error("token exchange: unexpected answer");
  }
  const grantId = grantOf(access);
  if (grantId === null) throw new Error("token without a readable grant");
  const receivedAt = (deps.now ?? Date.now)();
  const ures = await f(`${flow.host}/api/v1/user`, { headers: { Authorization: `token ${access}`, Accept: "application/json" }, signal });
  stop();
  if (!ures.ok) throw new Error(`user ${ures.status}`);
  const user = (await ures.json()) as { login?: unknown; avatar_url?: unknown } | null;
  stop();
  if (typeof user?.login !== "string" || !user.login) throw new Error("user: unexpected answer");
  const session: GtSession = {
    host: flow.host,
    username: user.login,
    token: access,
    avatarUrl: typeof user.avatar_url === "string" ? user.avatar_url : undefined,
    scopes: [...TOKEN_SCOPES],
    scopesVersion: SCOPES_VERSION,
    method: "oauth",
  };
  const record: OAuthRecord = {
    host: flow.host,
    username: user.login,
    seal: access,
    grantId,
    clientId: flow.clientId,
    accessToken: access,
    refreshToken: refresh,
    expiresAt: receivedAt + expiresIn * 1000,
  };
  // Read before markEntered overwrites it.
  const before = lastUser();
  storeOAuthSession(session, record);
  markEntered(user.login);
  markDoor43Done(deps.store);
  enteredAs = before && before.toLowerCase() === user.login.toLowerCase() ? null : user.login;
  // The server this sign-in was made against wins over any other that looked active.
  forceHost(flow.host);
  try {
    const ctx = loadContext();
    if (ctx) saveContext({ ...ctx, host: flow.host });
  } catch {
    /* the app writes its context on its own from the forced host */
  }
  return session;
}
