/**
 * A Door43 OAuth front for trying Taller's "Entrar con Door43" against the in-memory mock.
 * Run: `node scripts/mock-door43/oauth-front.mjs` (port 8788), with the mock (server.mjs) on MOCK_TARGET.
 *
 * - GET  /login/oauth/authorize     a page to tap ana, bea, carla or Cancelar (PKCE S256 required).
 * - POST /login/oauth/access_token  form-encoded only; authorization_code and refresh_token, as Door43 answers.
 * - /api/v1/*                       a valid JWT is swapped for the mock's `token-<login>`; an expired or unknown one is 401.
 * - everything else                 forwarded as it comes, with open CORS.
 * - Control (POST, open CORS): /__oauth/expire, /__oauth/revoke, /__oauth/invalidate?on=1[&mode=counter],
 *   /__oauth/fail?status=503&n=1.
 *
 * Env: MOCK_OAUTH_PORT (8788), MOCK_TARGET (http://localhost:8787), MOCK_OAUTH_TTL_S (3600).
 * The JWTs are signed with a random key per run: they only carry what the app reads (`gnt`, `tt`, `n`, `exp`, `login`).
 */
import http from "node:http";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const PORT = Number(process.env.MOCK_OAUTH_PORT || 8788);
const TARGET = new URL(process.env.MOCK_TARGET || "http://localhost:8787");
const TTL_S = Number(process.env.MOCK_OAUTH_TTL_S || 3600);
const PEOPLE = ["ana", "bea", "carla"];
const KEY = randomBytes(32);
const REFRESH_LIFETIME_S = 60 * 60 * 24 * 30;

const b64 = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
const sign = (data) => createHmac("sha256", KEY).update(data).digest("base64url");

/** `tt` is 0 for an access token and 1 for a refresh token, as in Door43. */
function mint(payload) {
  const head = `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}`;
  return `${head}.${sign(head)}`;
}

/** The payload of a JWT this process signed, or null (not a JWT, or not ours). Expiry is the caller's business. */
function open(token) {
  const parts = String(token).split(".");
  if (parts.length !== 3) return null;
  const want = Buffer.from(sign(`${parts[0]}.${parts[1]}`));
  const got = Buffer.from(parts[2]);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString());
  } catch {
    return null;
  }
}

const looksLikeJwt = (token) => /^[\w-]+\.[\w-]+\.[\w-]*$/.test(token);

let counter = 0;
let nextGrant = 1;
/** One grant per person: login -> gnt; a revoke empties it. */
const grantOfLogin = new Map();
const liveGrants = new Set();
/** Access tokens with `n` up to this are expired by `/__oauth/expire`. */
let expiredUpTo = 0;
const usedRefresh = new Set();
const codes = new Map();
let invalidate = { on: false, mode: "used" };
let failing = { status: 0, left: 0 };

const nowS = () => Math.floor(Date.now() / 1000);

function issue(login) {
  if (!grantOfLogin.has(login) || !liveGrants.has(grantOfLogin.get(login))) {
    grantOfLogin.set(login, nextGrant++);
    liveGrants.add(grantOfLogin.get(login));
  }
  const gnt = grantOfLogin.get(login);
  return {
    access_token: mint({ gnt, tt: 0, n: ++counter, exp: nowS() + TTL_S, login }),
    token_type: "bearer",
    expires_in: TTL_S,
    refresh_token: mint({ gnt, tt: 1, n: ++counter, exp: nowS() + REFRESH_LIFETIME_S, login }),
  };
}

function cors(res) {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-headers", "authorization, content-type, user-agent");
  res.setHeader("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  res.setHeader("access-control-expose-headers", "x-total-count, link");
}

const send = (res, status, body, type = "application/json") => {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
};
const oauthError = (res, error, error_description, status = 400) => send(res, status, { error, error_description });

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString();
}

const esc = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

function authorizePage(res, url) {
  const q = url.searchParams;
  if (!q.get("client_id") || !q.get("redirect_uri") || q.get("code_challenge_method") !== "S256" || !q.get("code_challenge")) {
    return oauthError(res, "invalid_request", "client_id, redirect_uri and code_challenge with code_challenge_method=S256 are required");
  }
  let redirect;
  try {
    redirect = new URL(q.get("redirect_uri"));
  } catch {
    redirect = null;
  }
  if (!redirect || !/^https?:$/.test(redirect.protocol)) return oauthError(res, "invalid_request", "redirect_uri must be an absolute http(s) URL");
  const keep = (extra) => new URLSearchParams({ client_id: q.get("client_id"), redirect_uri: q.get("redirect_uri"), code_challenge: q.get("code_challenge"), state: q.get("state") ?? "", ...extra }).toString();
  const rows = PEOPLE.map((login) => `<a class="b" href="${esc(`/__oauth/pick?${keep({ login })}`)}">${login}</a>`).join("");
  const html = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Entrar con Door43 (prueba)</title>
<style>body{font:18px system-ui,sans-serif;margin:0;padding:24px 16px;max-width:420px;margin-inline:auto}h1{font-size:22px;margin:0 0 8px}p{margin:0 0 24px;color:#444}
.b{display:block;box-sizing:border-box;padding:16px;margin:0 0 12px;border:2px solid #222;border-radius:12px;text-align:center;color:#111;text-decoration:none;font-weight:600;min-height:44px}
.c{border-color:#999;font-weight:400;color:#444;margin-top:24px}</style>
<h1>Entrar con Door43</h1><p>Servidor de prueba. Toque su nombre.</p>${rows}
<a class="b c" href="${esc(`/__oauth/pick?${keep({ cancel: "1" })}`)}">Cancelar</a></html>`;
  send(res, 200, html, "text/html; charset=utf-8");
}

function pick(res, url) {
  const q = url.searchParams;
  let back;
  try {
    back = new URL(q.get("redirect_uri"));
  } catch {
    back = null;
  }
  if (!back || !/^https?:$/.test(back.protocol)) return oauthError(res, "invalid_request", "redirect_uri must be an absolute http(s) URL");
  if (q.get("state")) back.searchParams.set("state", q.get("state"));
  if (q.get("cancel")) {
    back.searchParams.set("error", "access_denied");
  } else {
    const login = q.get("login");
    if (!PEOPLE.includes(login)) return oauthError(res, "invalid_request", "unknown person");
    const code = randomBytes(16).toString("hex");
    codes.set(code, { login, challenge: q.get("code_challenge"), redirect: q.get("redirect_uri"), clientId: q.get("client_id"), at: Date.now() });
    back.searchParams.set("code", code);
  }
  res.writeHead(302, { location: back.toString() });
  res.end();
}

async function tokenEndpoint(req, res) {
  if (req.method !== "POST") return oauthError(res, "invalid_request", "POST required", 405);
  if (!/^application\/x-www-form-urlencoded/i.test(req.headers["content-type"] || "")) {
    await readBody(req);
    return oauthError(res, "invalid_request", "the body must be application/x-www-form-urlencoded");
  }
  const p = new URLSearchParams(await readBody(req));
  const grantType = p.get("grant_type");

  if (grantType === "authorization_code") {
    const entry = codes.get(p.get("code") ?? "");
    codes.delete(p.get("code") ?? "");
    if (!entry || Date.now() - entry.at > 10 * 60 * 1000) return oauthError(res, "invalid_grant", "invalid or expired authorization code");
    if (entry.redirect !== p.get("redirect_uri") || entry.clientId !== p.get("client_id")) return oauthError(res, "invalid_grant", "redirect_uri or client_id does not match");
    const challenge = createHash("sha256").update(p.get("code_verifier") ?? "").digest("base64url");
    if (challenge !== entry.challenge) return oauthError(res, "invalid_grant", "code_verifier does not match the code_challenge");
    return send(res, 200, issue(entry.login));
  }

  if (grantType === "refresh_token") {
    if (!p.get("client_id")) return oauthError(res, "invalid_request", "client_id is required");
    if (failing.left > 0) {
      failing.left -= 1;
      return oauthError(res, "server_error", "mock: forced failure", failing.status);
    }
    const claims = open(p.get("refresh_token") ?? "");
    if (!claims || claims.tt !== 1 || claims.exp <= nowS()) return oauthError(res, "invalid_grant", "invalid refresh token");
    if (!liveGrants.has(claims.gnt)) return oauthError(res, "invalid_grant", "the grant was revoked");
    const wasUsed = usedRefresh.has(claims.n);
    usedRefresh.add(claims.n);
    if (wasUsed && invalidate.on) {
      return invalidate.mode === "counter"
        ? oauthError(res, "invalid_grant", "cannot increase the grant counter")
        : oauthError(res, "unauthorized_client", "token was already used");
    }
    return send(res, 200, issue(claims.login));
  }

  return oauthError(res, "unsupported_grant_type", "grant_type must be authorization_code or refresh_token");
}

function control(req, res, url) {
  const q = url.searchParams;
  switch (url.pathname) {
    case "/__oauth/expire":
      expiredUpTo = counter;
      break;
    case "/__oauth/revoke":
      liveGrants.clear();
      break;
    case "/__oauth/invalidate":
      invalidate = { on: q.get("on") === "1", mode: q.get("mode") === "counter" ? "counter" : "used" };
      break;
    case "/__oauth/fail":
      {
        const status = Number(q.get("status") || 503);
        const left = Number(q.get("n") || 1);
        if (!Number.isInteger(status) || status < 400 || status > 599 || !Number.isInteger(left) || left < 0) return send(res, 400, { message: "status must be 400-599 and n a whole number" });
        failing = { status, left };
      }
      break;
    default:
      return send(res, 404, { message: "unknown control" });
  }
  send(res, 200, { ok: true });
}

/** The login of a valid access token, "expired" for a JWT of ours that no longer counts, or null when not a JWT of ours. */
function whoIs(token) {
  if (!looksLikeJwt(token)) return null;
  const claims = open(token);
  if (!claims || claims.tt !== 0) return "expired";
  if (claims.exp <= nowS() || claims.n <= expiredUpTo || !liveGrants.has(claims.gnt)) return "expired";
  return claims.login;
}

function forward(req, res, url) {
  const headers = { ...req.headers, host: TARGET.host };
  if (url.pathname.startsWith("/api/v1/")) {
    const given = /^(?:token|Bearer) (.+)$/i.exec(req.headers.authorization || "")?.[1];
    if (given && looksLikeJwt(given)) {
      const who = whoIs(given);
      if (!who || who === "expired") return send(res, 401, { message: "token is expired or unknown" });
      headers.authorization = `token token-${who}`;
    }
  }
  const upstream = http.request({ host: TARGET.hostname, port: TARGET.port, path: req.url, method: req.method, headers }, (back) => {
    const out = { ...back.headers };
    res.writeHead(back.statusCode, out);
    back.pipe(res);
  });
  upstream.on("error", (err) => send(res, 502, { message: `mock target unreachable: ${err.message}` }));
  req.pipe(upstream);
}

http
  .createServer((req, res) => {
    cors(res);
    const url = new URL(req.url, `http://localhost:${PORT}`);
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "access-control-max-age": "600" });
      return res.end();
    }
    const run = async () => {
      if (url.pathname === "/login/oauth/authorize") return authorizePage(res, url);
      if (url.pathname === "/__oauth/pick") return pick(res, url);
      if (url.pathname === "/login/oauth/access_token") return tokenEndpoint(req, res);
      if (url.pathname.startsWith("/__oauth/")) return req.method === "POST" ? control(req, res, url) : send(res, 405, { message: "POST required" });
      return forward(req, res, url);
    };
    run().catch((err) => {
      console.error(err);
      if (!res.headersSent) send(res, 500, { message: String(err) });
    });
  })
  .listen(PORT, () => console.log(`mock Door43 OAuth front on http://localhost:${PORT} -> ${TARGET.origin}`));
