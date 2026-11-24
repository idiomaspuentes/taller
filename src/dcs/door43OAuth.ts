/**
 * Starting a Door43 OAuth sign-in (authorization code with PKCE). `door43SignIn` is the only place that decides
 * whether the button is offered. Neither the verifier nor any token is ever logged.
 */

import { tallerConfig } from "../config";
import type { TallerConfig } from "../config/types";
import { TOKEN_SCOPES } from "./auth";
import type { TokenStore } from "./door43Tokens";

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

/** A page on `http://localhost:<any port>`: the registered `http://localhost/` stands for every local port. */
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
  const registered = config.origins.some((o) => {
    const r = parse(o);
    if (!r) return false;
    // `http://localhost/` without a port stands for any local port, only while developing; with a port, just that one.
    if (isLocalhost(r) && r.port === "") return env.dev && isLocalhost(page);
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
