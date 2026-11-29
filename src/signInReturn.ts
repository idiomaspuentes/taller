/**
 * The return from Door43's sign-in, handled before the first render: the address is cleaned first (a code in the
 * bar must never survive a reload or reach another script), then, only for a real return, the code is exchanged.
 * Nothing here rejects: every failure becomes a notice the sign-in screen reads once. No token or code is logged.
 */

import { loadSession } from "./dcs/auth";
import { clearOAuthFlowIf, completeDoor43SignIn, loadOAuthFlow, readReturn, takeEnteredAs } from "./dcs/door43OAuth";
import type { TokenStore } from "./dcs/door43Tokens";
import { tNow } from "./i18n/messages";
import { forceHost } from "./serverChoice";

export { takeEnteredAs };
/** "cancelled" opens the sign-in without a message; the others say what happened. */
export type SignInNotice = "cancelled" | "failed" | "lost" | "unfinished";
export type ReturnDeps = {
  search: string;
  pathname: string;
  replaceUrl: (url: string) => void;
  store: TokenStore;
  root: HTMLElement | null;
  now: () => number;
  timeoutMs: number;
  fetch: typeof fetch;
};

let notice: SignInNotice | null = null;
export function takeSignInNotice(): SignInNotice | null {
  const n = notice;
  notice = null;
  return n;
}

function safe<T>(get: () => T): T | undefined {
  try {
    return get();
  } catch {
    return undefined;
  }
}

function showBusy(root: HTMLElement | null): void {
  try {
    if (!root) return;
    const el = document.createElement("div");
    el.className = "signin-busy";
    el.textContent = tNow("signIn.busy");
    root.replaceChildren(el);
  } catch {
    /* the app draws its own screen afterwards */
  }
}

/** Synchronous part now; the promise (never rejecting) only when a code has to be exchanged. */
export function beginSignInReturn(given: Partial<ReturnDeps> = {}): Promise<void> | null {
  const now = given.now ?? Date.now;
  const search = given.search ?? safe(() => location.search) ?? "";
  const pathname = given.pathname ?? safe(() => location.pathname) ?? "/";
  // Undefined store: the flow helpers fall back to localStorage inside their own try.
  const store = given.store;
  const timeoutMs = given.timeoutMs ?? 15_000;
  const replaceUrl = given.replaceUrl ?? ((u: string) => history.replaceState(null, "", u));
  let action: ReturnType<typeof readReturn>;
  try {
    const pending = loadOAuthFlow(store, now());
    const hasSession = loadSession() !== undefined;
    action = readReturn(search, pending, hasSession, now());
    if (action.kind === "none") return null;
    // With no session the sign-in is drawn again, and it must be for the server that was being signed in to: the
    // return address carries no `?server=`, so the default (production) would take over from a test on QA. A
    // `?server=` typed on this load still wins: the app reads it after this.
    const tried = action.kind === "unfinished" ? pending : action.kind === "lost" ? null : action.flow;
    if (!hasSession && tried) forceHost(tried.host);
    if (action.kind === "unfinished") {
      notice = "unfinished";
      return null;
    }
    // The code, state and error leave the address before anything else; the page the person was on comes back.
    const route = action.kind === "lost" ? "" : (action.flow?.route ?? "");
    replaceUrl(`${pathname}${route.startsWith("#/") ? route : ""}`);
    // The flow goes before the exchange, and only when it is still this return's own (re-read at delete time).
    if (action.kind !== "lost" && action.flow) clearOAuthFlowIf(action.flow.state, store);
    if (action.kind !== "exchange") {
      notice = action.kind;
      return null;
    }
  } catch {
    // Whatever went wrong, the app still starts; the address is cleaned if it can be.
    try {
      replaceUrl(pathname);
    } catch {
      /* nothing more to do about the address */
    }
    notice = "failed";
    return null;
  }
  showBusy(given.root !== undefined ? given.root : (safe(() => document.getElementById("root")) ?? null));
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  // Raced, so a fetch that ignores the signal cannot keep the app from starting.
  const timedOut = new Promise<never>((_, reject) => ac.signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true }));
  timedOut.catch(() => {});
  const { flow, code } = action;
  return Promise.race([completeDoor43SignIn(flow, code, { signal: ac.signal, fetch: given.fetch, store, now }), timedOut])
    .then(
      () => undefined,
      () => {
        notice = "failed";
      },
    )
    .finally(() => clearTimeout(timer));
}
