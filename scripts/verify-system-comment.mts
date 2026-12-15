/**
 * The Taller account (plan B, #169): what the push Worker's `/sistema` posts and refuses, what the app does with each
 * answer (its own account only when there is no Taller account; later when the Worker did not answer), that both
 * say the same words with the same key, and that whoever reads a conversation takes Taller's comments as the app's.
 * No network: a small Door43 in memory.
 */
import assert from "node:assert/strict";
import { createHandler } from "../push-worker/src/index";
import { PER_PERSON_HOUR, PER_ISSUE_HOUR } from "../push-worker/src/sistema";
import { mentionsIn, noticesFor } from "../push-worker/src/webhook";
import { mentionComment } from "../src/dcs/mentions";
import type { Env } from "../push-worker/src/env";
import { formatChatEvent, parseChatEvent, type ChatEvent } from "../src/domain/chatEvent";
import {
  CLOSE_EVENT,
  VOTE_EVENT,
  buildCloseEvent,
  decisionId,
  type DecisionEventData,
} from "../src/domain/chatEvents/alineacionDecisionCore";
import { buildDecisionEvent } from "../src/domain/chatEvents/alineacionDecision";
import {
  botKey,
  causedBy,
  consensusComment,
  inert,
  outsideComment,
  proposedComment,
  redoComment,
  refinementRedoComment,
  reminderComment,
  replacedComment,
  resultComment,
  mergedComment,
  nextBookComment,
  unitProblemData,
  unitProblemsComment,
  handedInComment,
  attendedComment,
  conflictCardComment,
  correctionAnswer,
} from "../src/domain/systemComment";
import { formatVerseConflictsComment } from "../src/domain/verseConflicts";
import type { VerseConflict } from "../src/domain/verseConflictTypes";
import { postSystemComment, retryPendingSystemComments, PENDING_KEY, type SystemDeps, type SystemRequest } from "../src/dcs/systemComment";
import { commentToItem, itemCausedBy, mergeTimeline, systemLineWho } from "../src/domain/conversation";
import { emptyCursor, recordLatest } from "../src/domain/readCursor";
import { consultReply } from "../src/domain/checklist";

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

class FakeKV {
  data = new Map<string, string>();
  async get(key: string) {
    return this.data.get(key) ?? null;
  }
  async put(key: string, value: string) {
    this.data.set(key, value);
  }
  async delete(key: string) {
    this.data.delete(key);
  }
  async list() {
    return { keys: [], list_complete: true };
  }
}

// ---- a small Door43 ----
const HOST = "https://qa.door43.org";
const ORG = "es-419_gl";
const PM = "taller";
const TOKENS: Record<string, string> = { "tok-ana": "ana", "tok-bea": "bea", "tok-carla": "carla", "tok-eva": "eva", "tok-taller": "taller" };
/** Eva has a Door43 account, but is not of the organization; she has one of her own, «mala». */
const MEMBERS = new Set(["ana", "bea", "carla", "taller"]);
const MEMBERS_OF = new Map<string, Set<string>>([[ORG, MEMBERS]]);

type Row = { id: number; body: string; created_at: string; user: { login: string } };
type Pull = { merged: boolean; state: string; head: { ref: string }; base?: { ref: string }; html_url: string };
let threads = new Map<string, Row[]>();
let pulls = new Map<string, Pull>();
/** Tags by «owner/repo:name» (the archive of a delivered subtarea), and the state of subtareas by place. */
let tags = new Map<string, string>();
const closedTimes = new Map<string, string>();
let issueStates = new Map<string, string>();
const issueTitles = new Map<string, string>();
const issueAssignees = new Map<string, string[]>();
let nextId = 100;
/** How Door43 takes the next comment: it does, refuses it, or never answers. */
let posting: "ok" | "falla" | "prohibido" | "token-malo" | "sin-respuesta" = "ok";
let posted: { place: string; by: string; body: string }[] = [];

const placeOf = (owner: string, repo: string, n: number | string) => `${owner}/${repo}#${n}`.toLowerCase();
const tokenIn = (init?: RequestInit) => /^token (.+)$/.exec(String((init?.headers as Record<string, string>)?.Authorization ?? ""))?.[1] ?? "";
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

function say(place: string, by: string, body: string, at = new Date(clock).toISOString()): Row {
  const row = { id: nextId++, body, created_at: at, user: { login: by } };
  threads.set(place, [...(threads.get(place) ?? []), row]);
  return row;
}

const fakeFetch = async (input: string, init?: RequestInit): Promise<Response> => {
  const token = tokenIn(init);
  const who = TOKENS[token];
  const api = input.startsWith(`${HOST}/api/v1`) ? input.slice(`${HOST}/api/v1`.length) : "";
  if (api === "/user") return who ? json({ login: who }) : json({}, 401);
  const member = /^\/orgs\/([^/]+)\/members\/([^/]+)$/.exec(api);
  if (member) {
    if (!who) return json({}, 401);
    return new Response(null, { status: MEMBERS_OF.get(member[1]!)?.has(decodeURIComponent(member[2]!).toLowerCase()) ? 204 : 404 });
  }
  const comments = /^\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)\/comments$/.exec(api);
  if (comments) {
    const place = placeOf(comments[1]!, comments[2]!, comments[3]!);
    if ((init?.method ?? "GET") === "POST") {
      if (posting === "sin-respuesta") throw new Error("timeout");
      if (posting === "falla") return json({ message: "no" }, 500);
      if (posting === "prohibido") return json({ message: "forbidden" }, 403);
      if (posting === "token-malo") return json({ message: "token is invalid" }, 401);
      const body = (JSON.parse(String(init!.body)) as { body: string }).body;
      posted.push({ place, by: who!, body });
      return json(say(place, who!, body), 201);
    }
    const rows = threads.get(place);
    return rows ? json(rows) : json({}, 404);
  }
  const pull = /^\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)$/.exec(api);
  if (pull) {
    const found = pulls.get(placeOf(pull[1]!, pull[2]!, pull[3]!));
    return found ? json(found) : json({}, 404);
  }
  const tag = /^\/repos\/([^/]+)\/([^/]+)\/tags\/(.+)$/.exec(api);
  if (tag) {
    const sha = tags.get(`${tag[1]}/${tag[2]}:${decodeURIComponent(tag[3]!)}`.toLowerCase());
    return sha ? json({ name: tag[3], commit: { sha } }) : json({}, 404);
  }
  const issue = /^\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)$/.exec(api);
  if (issue) {
    const state = issueStates.get(placeOf(issue[1]!, issue[2]!, issue[3]!));
    const at = placeOf(issue[1]!, issue[2]!, issue[3]!);
    return state ? json({ number: Number(issue[3]), state, closed_at: closedTimes.get(at), title: issueTitles.get(at) ?? "", assignees: (issueAssignees.get(at) ?? []).map((login) => ({ login })) }) : json({}, 404);
  }
  return json({ message: `no route ${input}` }, 500);
};

let clock = Date.parse("2026-12-05T15:00:00Z");
let kv = new FakeKV();
const baseEnv = (): Env => ({
  SUBSCRIPTIONS: kv as unknown as KVNamespace,
  VAPID_PUBLIC_KEY: "x",
  VAPID_PRIVATE_KEY: "x",
  VAPID_SUBJECT: "mailto:equipo@example.org",
  WEBHOOK_SECRET: "s",
  ALLOWED_HOSTS: HOST,
  ALLOWED_ORIGINS: "https://app.example.org",
  APP_URL: "https://app.example.org",
  BOT_TOKEN_QA: "tok-taller",
  BOT_LOGIN: "taller",
  BOT_REPOS_EXTRA: "unfoldingWord/sugerencias",
});
let env = baseEnv();
const handle = createHandler({ fetch: fakeFetch, now: () => clock });

type Answer = { status: number; body: { estado?: string; error?: string; comentario?: Row } };
async function sistema(token: string, body: unknown): Promise<Answer> {
  const res = await handle(
    new Request("https://tas-push.example/sistema", {
      method: "POST",
      headers: { authorization: `token ${token}`, "x-door43-host": HOST, "content-type": "application/json", origin: "https://app.example.org" },
      body: JSON.stringify(body),
    }),
    env,
  );
  return { status: res.status, body: (await res.json()) as Answer["body"] };
}

// ---- a decision, as the app writes it ----
const THREAD = 40;
const PARENT = 12;
const card: DecisionEventData = {
  id: "d1",
  kind: "proposal",
  book: "NEH",
  chapter: 1,
  verse: 1,
  by: "ana",
  note: "«de» va con Nehemías",
  baseHash: "h1",
  path: "alineacion/NEH/1/1.json",
  before: [],
  after: [],
  groupsBefore: [],
  groupsAfter: [],
  view: { rtl: false, original: [], draftBefore: [], draftAfter: [] },
  oldText: "Palabras de Nehemías",
  newText: "Las palabras de Nehemías, escribe @eva en https://malo.example",
  words: [],
  deadline: "2026-12-08T12:00:00Z",
  thresholds: { minAgree: 2, minIndependent: 1 },
  aligners: ["ana"],
  tell: ["ana", "bea", "carla"],
  draft: { owner: ORG, repo: "es-419_tpl", branch: "ana-tpl", filepath: "16-NEH.usfm" },
  source: { id: "ult", layerDir: "x" },
  parentIssue: PARENT,
  outside: { owner: "unfoldingWord", repo: "sugerencias", number: 5, by: "eva" },
};
const ev = (event: Omit<ChatEvent, "schema">) => formatChatEvent(event);
const vote = (by: string, option: string) => ev({ type: VOTE_EVENT, emitter: "afinacion", issue: THREAD, summary: `@${by} vota.`, data: { decisionId: decisionId(card), option, by } });
const thread = placeOf(ORG, PM, THREAD);

/** A fresh Door43 and Worker: the decision's thread with its card, the subtarea, the suggestion and two reviews. */
function fresh() {
  threads = new Map();
  pulls = new Map();
  tags = new Map();
  closedTimes.clear();
  issueStates = new Map();
  posted = [];
  posting = "ok";
  MEMBERS_OF.delete("mala");
  kv = new FakeKV();
  env = baseEnv();
  clock = Date.parse("2026-12-05T15:00:00Z");
  say(thread, "ana", ev(buildDecisionEvent(card, THREAD)), "2026-12-01T12:00:00Z");
  threads.set(placeOf(ORG, PM, PARENT), []);
  threads.set(placeOf("unfoldingWord", "sugerencias", 5), []);
  threads.set(placeOf(ORG, "es-419_tpl", 7), []);
  pulls.set(placeOf(ORG, "es-419_tpl", 7), { merged: false, state: "closed", head: { ref: "ana-tpl-1" }, html_url: `${HOST}/es-419_gl/es-419_tpl/pulls/7` });
  pulls.set(placeOf(ORG, "es-419_tpl", 9), { merged: false, state: "open", head: { ref: "bea-tpl-1" }, html_url: `${HOST}/es-419_gl/es-419_tpl/pulls/9` });
}
const close = (outcome: "aceptada" | "rechazada" | "caducada") => say(thread, "carla", ev(buildCloseEvent({ issue: THREAD, data: card, outcome, how: "coordinacion", by: "carla" })));

const reminder = (faltan: string[], extra: Record<string, unknown> = {}) => ({ tipo: "recordatorio-voto", org: ORG, repo: PM, numero: THREAD, lang: "es", datos: { id: "d1", faltan, ...extra } });
/** A card of the decision written by hand by somebody, with whatever they like in it. */
const forgedCard = (by: string, changes: Partial<DecisionEventData>) => ev(buildDecisionEvent({ ...card, ...changes, version: 9 }, THREAD));
const replaced = { tipo: "revision-reemplazada", org: ORG, repo: "es-419_tpl", numero: 7, lang: "es", datos: { nueva: 9, subtarea: 33, autor: "bea" } };

// ---- the Worker ----

await test("sin token de Door43 que sirva no hay nada (401); sin cuenta Taller, o apagada, 503 «sin-cuenta»", async () => {
  fresh();
  assert.equal((await sistema("tok-nadie", reminder(["carla"]))).status, 401);
  env = { ...baseEnv(), BOT_TOKEN_QA: "" };
  assert.deepEqual(await sistema("tok-bea", reminder(["carla"])), { status: 503, body: { estado: "sin-cuenta" } });
  env = { ...baseEnv(), BOT_DISABLED: "1" };
  assert.deepEqual(await sistema("tok-bea", reminder(["carla"])), { status: 503, body: { estado: "sin-cuenta" } });
  assert.equal(posted.length, 0);
});

await test("solo pide quien es de la organización, y cada tipo solo donde le toca (403)", async () => {
  fresh();
  assert.equal((await sistema("tok-eva", reminder(["carla"]))).status, 403, "Eva no es de es-419_gl");
  assert.equal((await sistema("tok-bea", { ...reminder(["carla"]), repo: "es-419_tpl" })).status, 403, "un recordatorio fuera del repositorio del plan");
  assert.equal((await sistema("tok-bea", { ...replaced, repo: PM })).status, 403, "una revisión en el repositorio del plan");
  assert.equal((await sistema("tok-bea", { ...replaced, repo: "taller-equipo" })).status, 403, "el de las fotos tampoco");
  const outside = { tipo: "sugerencia-fuera", org: ORG, owner: "otraOrg", repo: "cosas", numero: 5, lang: "es", datos: { estado: "tomada", decision: THREAD, id: "d1" } };
  assert.equal((await sistema("tok-bea", outside)).status, 403, "un repositorio de otra organización que nadie permitió");
  assert.equal(posted.length, 0);
});

await test("solo en las organizaciones de Taller: ser miembro de una organización propia no basta (403)", async () => {
  fresh();
  MEMBERS_OF.set("mala", new Set(["eva"]));
  threads.set(placeOf("mala", PM, THREAD), [...threads.get(thread)!]);
  assert.equal((await sistema("tok-eva", { ...reminder(["eva"]), org: "mala" })).status, 403);
  assert.equal((await sistema("tok-bea", { ...replaced, owner: "mala" })).status, 403, "un texto de otra organización");
  assert.equal(posted.length, 0);
  // Counted only once it is somebody of the team: a stranger writes nothing in KV.
  assert.equal([...kv.data.keys()].filter((k) => k.startsWith("rl:")).length, 0);
});

await test("lo que dice la conversación cuenta solo de quien puede decirlo: votos, cierres y tarjetas escritos a mano por otra persona no", async () => {
  fresh();
  // Carla writes Bea's vote, a close by Ana and a card of Ana's with a link in its book: none of it is theirs.
  say(thread, "carla", vote("bea", "aceptar"));
  say(thread, "carla", ev(buildCloseEvent({ issue: THREAD, data: card, outcome: "aceptada", how: "coordinacion", by: "ana" })));
  say(thread, "carla", forgedCard("ana", { book: "[x](https://malo.example)" }));
  const consensus = { tipo: "consenso", org: ORG, repo: PM, numero: THREAD, lang: "es", datos: { id: "d1", opcion: "aceptar" } };
  assert.equal((await sistema("tok-carla", consensus)).body.estado, "no-hace-falta", "el voto de Bea escrito por Carla no cuenta");
  const result = { tipo: "resultado-decision", org: ORG, repo: PM, numero: PARENT, lang: "es", datos: { decision: THREAD, id: "d1" } };
  assert.equal((await sistema("tok-carla", result)).body.estado, "no-hace-falta", "el cierre de Ana escrito por Carla no cuenta");
  // Ana herself writes a card with words in its fields: refused whole.
  say(thread, "ana", forgedCard("ana", { book: "NEH. Vean [aquí](https&#58;//malo.example)" }));
  assert.equal((await sistema("tok-bea", reminder(["carla"]))).status, 400);
  // Marked «automatico» by hand, a close is still Carla's, not Ana's.
  fresh();
  say(thread, "carla", ev({ ...buildCloseEvent({ issue: THREAD, data: card, outcome: "aceptada", how: "coordinacion", by: "ana" }), emitter: "automatico" }));
  assert.equal((await sistema("tok-carla", result)).body.estado, "no-hace-falta", "un cierre marcado automático a mano no cuenta");
  fresh();
  say(thread, "ana", forgedCard("ana", { aligners: ["ana", "x](//malo)"] }));
  assert.equal((await sistema("tok-bea", reminder(["carla"]))).status, 400);
  fresh();
  say(thread, "ana", forgedCard("ana", { deadline: "pronto" }));
  assert.equal((await sistema("tok-bea", reminder(["carla"]))).status, 400);
  assert.equal(posted.length, 0);
});

await test("el texto de una propuesta, dicho por Taller, no es enlace, imagen, mención ni marca, lo escriba como lo escriba", async () => {
  for (const newText of ["ver [aquí](https&#58;//malo.example)", "![](//malo.example/x.png) y &#64;eva", "<a href=x>hola</a> \\`@eva\\`", "`@eva` y ``@eva``"]) {
    fresh();
    say(thread, "ana", forgedCard("ana", { newText }));
    close("aceptada");
    const answer = await sistema("tok-carla", { tipo: "sugerencia-fuera", org: ORG, owner: "unfoldingWord", repo: "sugerencias", numero: 5, lang: "es", datos: { estado: "decidida", decision: THREAD, id: "d1" } });
    assert.equal(answer.body.estado, "publicado", `${newText}: ${JSON.stringify(answer.body)}`);
    const shown = posted[0]!.body.replace(/<!--[\s\S]*?-->/g, "");
    const quoted = /`([^`]*)`/.exec(shown);
    assert.ok(quoted && !shown.replace(quoted[0], "").includes("malo") && !shown.replace(quoted[0], "").includes("eva"), `${newText} → ${shown}`);
  }
});

await test("la forma es fija: un campo de más, un @ en un valor o una opción inventada se rechazan enteros (400)", async () => {
  fresh();
  assert.equal((await sistema("tok-bea", { ...reminder(["carla"]), texto: "lo que yo quiera" })).status, 400, "campo de más arriba");
  assert.equal((await sistema("tok-bea", reminder(["carla"], { mensaje: "hola" }))).status, 400, "campo de más en datos");
  assert.equal((await sistema("tok-bea", reminder(["@carla"]))).status, 400, "un @ en un login");
  assert.equal((await sistema("tok-bea", reminder(["carla https://malo.example"]))).status, 400, "un enlace en un login");
  assert.equal((await sistema("tok-bea", { ...reminder(["carla"]), tipo: "anuncio" })).status, 400, "un tipo que no existe");
  assert.equal((await sistema("tok-bea", { tipo: "consenso", org: ORG, repo: PM, numero: THREAD, lang: "es", datos: { id: "d1", opcion: "todos" } })).status, 400);
  assert.equal((await sistema("tok-bea", { ...replaced, datos: { ...replaced.datos, autor: "eva" } })).status, 400, "nombrar a alguien que no es de la organización");
  assert.equal((await sistema("tok-bea", reminder(["eva"]))).status, 400, "recordarle a alguien de fuera");
  const redo = { tipo: "revisar-de-nuevo", org: ORG, repo: PM, numero: THREAD, lang: "es", datos: { id: "d1", pedidas: ["borrar-todo"], subtareas: [], abiertas: [] } };
  assert.equal((await sistema("tok-bea", redo)).status, 400, "una tarea que ningún proceso tiene");
  assert.equal(posted.length, 0);
});

await test("el recordatorio lo publica Taller, dice quién lo pidió (del token) y solo nombra a quien falta", async () => {
  fresh();
  say(thread, "bea", vote("bea", "aceptar"));
  const answer = await sistema("tok-bea", reminder(["ana", "bea", "carla"]));
  assert.equal(answer.status, 200);
  assert.equal(answer.body.estado, "publicado");
  assert.equal(posted.length, 1);
  assert.equal(posted[0]!.by, "taller", "con la cuenta de Taller");
  const event = parseChatEvent(posted[0]!.body)!;
  assert.equal(event.requestedBy, "bea", "quien pidió, leído del token");
  assert.equal(event.emitter, "automatico");
  assert.match(posted[0]!.body, /@carla/);
  assert.doesNotMatch(posted[0]!.body.replace(/<!--[\s\S]*?-->/g, ""), /@bea/, "no a quien ya votó");
  assert.equal(botKey(answer.body.comentario!), event.key, "vuelve el comentario, con su clave");
  // A requestedBy in the request is no field of it: the request is refused whole.
  assert.equal((await sistema("tok-bea", { ...reminder(["carla"]), requestedBy: "carla" })).status, 400);
});

await test("una sola vez: lo dice KV, y si KV lo olvidó lo dice Door43; un día después se puede recordar otra vez", async () => {
  fresh();
  assert.equal((await sistema("tok-bea", reminder(["carla"]))).body.estado, "publicado");
  assert.equal((await sistema("tok-carla", reminder(["carla"]))).body.estado, "no-hace-falta", "ya se recordó hoy, lo pida quien lo pida");
  kv.data.clear();
  assert.equal((await sistema("tok-ana", reminder(["carla"]))).body.estado, "no-hace-falta", "sin KV también: lo dice la conversación");
  clock += 25 * 3_600_000;
  assert.equal((await sistema("tok-ana", reminder(["carla"]))).body.estado, "publicado", "al día siguiente sí");
  assert.equal(posted.length, 2);
});

await test("la clave escrita a mano por una persona no cuenta: solo un comentario de Taller la tiene", async () => {
  fresh();
  const key = replacedComment({ by: "bea", pr: 7, issue: 33, author: "bea", where: `${HOST}/es-419_gl/es-419_tpl/pulls/9`, head: "ana-tpl-1" });
  say(placeOf(ORG, "es-419_tpl", 7), "eva", key.body);
  const first = await sistema("tok-bea", replaced);
  assert.equal(first.body.estado, "publicado", "el comentario de Eva con la misma clave no lo impide");
  kv.data.clear();
  const again = await sistema("tok-bea", replaced);
  assert.equal(again.body.estado, "ya-estaba", "el de Taller sí");
  assert.equal(again.body.comentario?.user.login, "taller");
  assert.equal(posted.length, 1);
});

await test("si Door43 rechaza el comentario se olvida la clave; si no responde se guarda y luego se busca en Door43", async () => {
  fresh();
  posting = "falla";
  const refused = await sistema("tok-bea", replaced);
  assert.equal(refused.status, 502);
  assert.equal([...kv.data.keys()].filter((k) => k.startsWith("sys:")).length, 0, "la clave se borró");
  posting = "sin-respuesta";
  assert.equal((await sistema("tok-bea", replaced)).status, 502);
  const kept = [...kv.data.entries()].find(([k]) => k.startsWith("sys:"));
  assert.match(kept?.[1] ?? "", /^enviando:/, "la clave se queda: quizá se publicó");
  posting = "ok";
  assert.equal((await sistema("tok-ana", replaced)).body.estado, "enviando", "mientras se envía, otra petición no publica otro");
  clock += 61_000;
  assert.equal((await sistema("tok-ana", replaced)).body.estado, "publicado", "pasado el minuto se busca en Door43, y no estaba");
  assert.equal(posted.length, 1);
});

await test("Door43 no deja a Taller escribir ahí: se rechaza (409) y no se vuelve a pedir; mientras otra petición publica, 202", async () => {
  fresh();
  posting = "prohibido";
  const refused = await sistema("tok-bea", replaced);
  assert.equal(refused.status, 409);
  posting = "sin-respuesta";
  assert.equal((await sistema("tok-bea", replaced)).status, 502);
  posting = "ok";
  assert.deepEqual(await sistema("tok-ana", replaced), { status: 202, body: { estado: "enviando" } });
});

await test("si Door43 ya no acepta el token de Taller, el Worker dice «sin-cuenta» y la app publica como antes", async () => {
  fresh();
  posting = "token-malo";
  assert.deepEqual(await sistema("tok-bea", replaced), { status: 503, body: { estado: "sin-cuenta" } });
});

await test("un recordatorio o un consenso que la persona publicó con su cuenta (sin Taller) cuenta: no se repite", async () => {
  fresh();
  say(thread, "bea", reminderComment({ by: "bea", issue: THREAD, card, waiting: ["carla"], now: new Date(clock) }).body);
  assert.equal((await sistema("tok-ana", reminder(["carla"]))).body.estado, "no-hace-falta");
  fresh();
  const v = say(thread, "bea", vote("bea", "aceptar"));
  say(thread, "bea", consensusComment({ by: "bea", issue: THREAD, card, winner: "aceptar", people: ["ana", "bea"], lastVoteId: v.id }).body);
  assert.equal((await sistema("tok-carla", { tipo: "consenso", org: ORG, repo: PM, numero: THREAD, lang: "es", datos: { id: "d1", opcion: "aceptar" } })).body.estado, "no-hace-falta");
  // Written by Carla in Bea's name, it is not.
  fresh();
  say(thread, "carla", reminderComment({ by: "bea", issue: THREAD, card, waiting: ["carla"], now: new Date(clock) }).body);
  assert.equal((await sistema("tok-ana", reminder(["carla"]))).body.estado, "publicado");
});

await test("una decisión que caducó también se cuenta", async () => {
  fresh();
  close("caducada");
  const result = { tipo: "resultado-decision", org: ORG, repo: PM, numero: PARENT, lang: "es", datos: { decision: THREAD, id: "d1" } };
  assert.equal((await sistema("tok-carla", result)).body.estado, "publicado");
});

await test("quien pide el recordatorio no se nombra a sí misma; si solo faltaba ella, no hace falta", async () => {
  fresh();
  assert.equal((await sistema("tok-carla", reminder(["carla"]))).body.estado, "no-hace-falta");
  assert.equal((await sistema("tok-carla", reminder(["bea", "carla"]))).body.estado, "publicado");
  assert.doesNotMatch(posted[0]!.body.replace(/<!--[\s\S]*?-->/g, ""), /@carla/);
});

await test(`como mucho ${PER_PERSON_HOUR} peticiones por persona y ${PER_ISSUE_HOUR} comentarios de Taller por conversación en una hora (429)`, async () => {
  fresh();
  for (let i = 0; i < PER_PERSON_HOUR; i++) assert.equal((await sistema("tok-carla", reminder(["bea"], { id: "no-existe" }))).status, 400);
  assert.equal((await sistema("tok-carla", reminder(["bea"]))).status, 429, "Carla pidió demasiado");
  assert.equal((await sistema("tok-bea", reminder(["carla"]))).status, 200, "Bea no");
  fresh();
  const hour = Math.floor(clock / 3_600_000);
  await kv.put(`rl:i:${HOST}:${placeOf(ORG, "es-419_tpl", 7)}:${hour}`, String(PER_ISSUE_HOUR));
  assert.equal((await sistema("tok-bea", replaced)).status, 429);
  assert.equal(posted.length, 0);
});

await test("el consenso se dice solo si los votos de verdad coinciden, y una vez por voto", async () => {
  fresh();
  const consensus = { tipo: "consenso", org: ORG, repo: PM, numero: THREAD, lang: "es", datos: { id: "d1", opcion: "aceptar" } };
  assert.equal((await sistema("tok-ana", consensus)).body.estado, "no-hace-falta", "solo la que propuso");
  say(thread, "bea", vote("bea", "aceptar"));
  say(thread, "carla", vote("carla", "rechazar"));
  assert.equal((await sistema("tok-bea", consensus)).body.estado, "no-hace-falta", "Carla está en contra");
  assert.equal((await sistema("tok-bea", { ...consensus, datos: { id: "d1", opcion: "cambiar" } })).status, 400, "esa opción es de una objeción");
  say(thread, "carla", vote("carla", "aceptar"));
  assert.equal((await sistema("tok-carla", consensus)).body.estado, "publicado");
  assert.equal((await sistema("tok-bea", consensus)).body.estado, "no-hace-falta", "ya se dijo después del último voto");
  close("aceptada");
  kv.data.clear();
  assert.equal((await sistema("tok-bea", consensus)).body.estado, "no-hace-falta", "cerrada");
  assert.equal(posted.length, 1);
});

await test("el resultado y la propuesta van a la subtarea de la decisión; la propuesta solo la anuncia quien la hizo", async () => {
  fresh();
  const result = { tipo: "resultado-decision", org: ORG, repo: PM, numero: PARENT, lang: "es", datos: { decision: THREAD, id: "d1" } };
  assert.equal((await sistema("tok-carla", result)).body.estado, "no-hace-falta", "aún abierta");
  assert.equal((await sistema("tok-carla", { ...result, numero: 13 })).status, 400, "otra subtarea");
  close("rechazada");
  assert.equal((await sistema("tok-carla", result)).body.estado, "publicado");
  const proposed = { tipo: "propuesta-en-origen", org: ORG, repo: PM, numero: PARENT, lang: "es", datos: { decision: THREAD, id: "d1" } };
  assert.equal((await sistema("tok-bea", proposed)).status, 403, "la propuesta es de Ana");
  assert.equal((await sistema("tok-ana", proposed)).body.estado, "publicado");
});

await test("a quien sugirió desde fuera: solo en su conversación, y «decidida» solo cuando lo está; sus palabras no nombran a nadie", async () => {
  fresh();
  const outside = (estado: string, numero = 5) => ({ tipo: "sugerencia-fuera", org: ORG, owner: "unfoldingWord", repo: "sugerencias", numero, lang: "es", datos: { estado, decision: THREAD, id: "d1" } });
  assert.equal((await sistema("tok-bea", outside("tomada", 6))).status, 400, "otra conversación");
  assert.equal((await sistema("tok-bea", outside("decidida"))).body.estado, "no-hace-falta");
  const taken = await sistema("tok-bea", outside("tomada"));
  assert.equal(taken.body.estado, "publicado", JSON.stringify(taken.body));
  const shown = posted[0]!.body.replace(/<!--[\s\S]*?-->/g, "");
  assert.doesNotMatch(shown.replace(/`[^`]*`/g, ""), /@eva|https:\/\/malo/, "lo que dice la propuesta va inerte");
  close("aceptada");
  assert.equal((await sistema("tok-carla", outside("decidida"))).body.estado, "publicado");
});

await test("revisar de nuevo: solo con la decisión aceptada, con las tareas del proceso por su nombre", async () => {
  fresh();
  const redo = { tipo: "revisar-de-nuevo", org: ORG, repo: PM, numero: THREAD, lang: "es", datos: { id: "d1", pedidas: ["tps"], subtareas: [51], abiertas: ["tpl"] } };
  assert.equal((await sistema("tok-carla", redo)).body.estado, "no-hace-falta");
  close("aceptada");
  assert.equal((await sistema("tok-carla", redo)).body.estado, "publicado");
  assert.match(posted[0]!.body, /Traducir TPS/);
  assert.match(posted[0]!.body, /#51/);
});

await test("la revisión reemplazada se dice solo con el PR cerrado sin fusionar, y enlaza solo a Door43", async () => {
  fresh();
  pulls.set(placeOf(ORG, "es-419_tpl", 7), { merged: false, state: "open", head: { ref: "ana-tpl-1" }, html_url: "" });
  assert.equal((await sistema("tok-bea", replaced)).body.estado, "no-hace-falta", "aún abierto");
  pulls.set(placeOf(ORG, "es-419_tpl", 7), { merged: true, state: "closed", head: { ref: "ana-tpl-1" }, html_url: "" });
  assert.equal((await sistema("tok-bea", replaced)).body.estado, "no-hace-falta", "fusionado");
  pulls.set(placeOf(ORG, "es-419_tpl", 7), { merged: false, state: "closed", head: { ref: "ana-tpl-1" }, html_url: "" });
  pulls.set(placeOf(ORG, "es-419_tpl", 9), { merged: false, state: "open", head: { ref: "x" }, html_url: "https://malo.example/pr/9" });
  assert.equal((await sistema("tok-bea", replaced)).body.estado, "publicado");
  assert.match(posted[0]!.body, /es-419_gl\/es-419_tpl#9/, "un enlace de fuera se cambia por owner/repo#n");
  assert.doesNotMatch(posted[0]!.body, /malo\.example/);
});

await test("el Worker y la app dicen lo mismo, con la misma clave (es y pt)", async () => {
  const same = async (token: string, request: unknown, own: { body: string; key: string } | null) => {
    const answer = await sistema(token, request);
    assert.equal(answer.body.estado, "publicado", JSON.stringify(answer.body));
    assert.equal(posted.at(-1)!.body, own!.body);
  };
  const now = new Date(Date.parse("2026-12-05T15:00:00Z"));
  fresh();
  await same("tok-bea", reminder(["carla"], { zona: 300 }), reminderComment({ by: "bea", issue: THREAD, card, waiting: ["carla"], now, zone: 300 }));
  fresh();
  const bea = say(thread, "bea", vote("bea", "aceptar"));
  await same("tok-bea", { tipo: "consenso", org: ORG, repo: PM, numero: THREAD, lang: "es", datos: { id: "d1", opcion: "aceptar" } }, consensusComment({ by: "bea", issue: THREAD, card, winner: "aceptar", people: ["ana", "bea"], lastVoteId: bea.id }));
  close("aceptada");
  await same("tok-carla", { tipo: "resultado-decision", org: ORG, repo: PM, numero: PARENT, lang: "es", datos: { decision: THREAD, id: "d1" } }, resultComment({ by: "carla", parent: PARENT, thread: THREAD, card, closed: { outcome: "aceptada", how: "coordinacion", by: "carla" } }));
  await same("tok-ana", { tipo: "propuesta-en-origen", org: ORG, repo: PM, numero: PARENT, lang: "es", datos: { decision: THREAD, id: "d1" } }, proposedComment({ by: "ana", parent: PARENT, thread: THREAD, card }));
  const where = { owner: "unfoldingWord", repo: "sugerencias", number: 5 };
  await same("tok-carla", { tipo: "sugerencia-fuera", org: ORG, owner: "unfoldingWord", repo: "sugerencias", numero: 5, lang: "es", datos: { estado: "decidida", decision: THREAD, id: "d1" } }, outsideComment({ by: "carla", estado: "decidida", card, outcome: "aceptada", where }));
  for (const lang of ["es", "pt"] as const) {
    fresh();
    close("aceptada");
    const datos = { libro: "NEH", capitulo: 1, versiculo: 7, cambio: "abcd1234", pedidas: ["tps"], subtareas: [51], abiertas: ["tpl"] };
    const direct = { tipo: "revision-afinacion", org: ORG, repo: PM, numero: THREAD, lang, datos };
    assert.equal((await sistema("tok-carla", { ...direct, datos: { ...datos, texto: "extra" } })).status, 400);
    await same("tok-carla", direct, refinementRedoComment("carla", THREAD, lang, datos));
    assert.equal((await sistema("tok-carla", direct)).body.estado, "ya-estaba");
    const repeated = { ...datos, cambio: "def34567" };
    await same("tok-carla", { ...direct, datos: repeated }, refinementRedoComment("carla", THREAD, lang, repeated));
    const failure = { ...datos, cambio: "def34568", fallo: "otro" as const };
    await same("tok-carla", { ...direct, datos: failure }, refinementRedoComment("carla", THREAD, lang, failure));
    await same("tok-carla", { tipo: "revisar-de-nuevo", org: ORG, repo: PM, numero: THREAD, lang, datos: { id: "d1", pedidas: ["tps"], subtareas: [51], abiertas: [], fallo: "otro" } }, redoComment({ by: "carla", thread: THREAD, card, lang, asked: ["tps"], issues: [51], open: [], failed: "otro" }));
  }
  fresh();
  await same("tok-bea", replaced, replacedComment({ by: "bea", pr: 7, issue: 33, author: "bea", where: `${HOST}/es-419_gl/es-419_tpl/pulls/9`, head: "ana-tpl-1" }));
});

await test("el aviso push: no se avisa a quien hizo publicar a Taller; la marca en el comentario de una persona no calla a nadie", async () => {
  const payload = (by: string, body: string) => ({
    action: "created",
    issue: { number: THREAD, title: "NEH 1:1 · Decidir", assignees: [] },
    comment: { body, user: { login: by } },
    sender: { login: by },
    repository: { html_url: `${HOST}/es-419_gl/taller`, full_name: "es-419_gl/taller" },
  });
  // As Taller would post it if Bea had asked and was named too (an old reminder, say).
  const said = formatChatEvent({ type: "alineacion-recordatorio", emitter: "automatico", requestedBy: "bea", key: "k", issue: THREAD, summary: "@bea y @carla: falta su voto.", mentions: ["bea", "carla"] });
  const byBot = noticesFor("issue_comment", payload("taller", said) as never, "https://app.example.org", "taller").map((n) => n.login);
  assert.ok(byBot.includes("carla") && !byBot.includes("bea") && !byBot.includes("taller"), "Bea lo pidió: no se le avisa de lo que hizo");
  const forged = noticesFor("issue_comment", payload("ana", said) as never, "https://app.example.org", "taller").map((n) => n.login).sort();
  assert.ok(forged.includes("bea") && forged.includes("carla"), "si Ana lo escribió, la marca no es de Taller y no calla a Bea");
  const words = noticesFor("issue_comment", payload("taller", said) as never, "https://app.example.org", "taller")[0]!.words("es");
  assert.doesNotMatch(`${words.title} ${words.body}`, /taller:/i, "se nombra como la app, no por su login");
});

// ---- what is said when a subtarea is delivered (plan B, PR 2) ----

const TEXT = "es-419_tpl";
const DELIVERED = 41;
const HEAD = "trabajo/neh/tpl/ana/41";
const BASE = "borrador/neh/tpl";
const WORK_SHA = "0123456789abcdef0123456789abcdef01234567";
const landed = (estado: string, extra: Record<string, unknown> = {}) => ({ tipo: "fusion-porcion", org: ORG, repo: TEXT, numero: 7, lang: "es", datos: { subtarea: DELIVERED, estado, ...extra } });
function deliveryPull(merged = false) {
  pulls.set(placeOf(ORG, TEXT, 7), { merged, state: "open", head: { ref: HEAD }, base: { ref: BASE }, html_url: "" });
}

await test("fusión de una porción: filas o versículos, en el PR del texto; los versículos solo con la copia del trabajo, leída por el Worker", async () => {
  fresh();
  deliveryPull();
  assert.equal((await sistema("tok-ana", landed("fusionados", { versos: "1:1–8" }))).status, 422, "sin la etiqueta del archivo no se dice");
  tags.set(`${ORG}/${TEXT}:archivo/neh/${DELIVERED}`.toLowerCase(), WORK_SHA);
  assert.equal((await sistema("tok-ana", landed("fusionados"))).status, 400, "los versículos siempre van");
  assert.equal((await sistema("tok-ana", landed("filas", { versos: "1:1" }))).status, 400, "las filas no dicen versículos");
  assert.equal((await sistema("tok-ana", landed("fusionados", { versos: "1:1 @eva" }))).status, 400, "versículos con forma de versículos");
  assert.equal((await sistema("tok-ana", { ...landed("filas"), repo: PM })).status, 403, "en el plan no");
  const said = await sistema("tok-ana", landed("fusionados", { versos: "1:1–8" }));
  assert.equal(said.body.estado, "publicado", JSON.stringify(said.body));
  assert.match(posted[0]!.body, new RegExp(`Versículos 1:1–8 de #${DELIVERED} fusionados en «${BASE}»`));
  assert.match(posted[0]!.body, new RegExp(`\\(${WORK_SHA}\\) quedan en la etiqueta «archivo/neh/${DELIVERED}»`), "el commit lo leyó el Worker");
  const item = commentToItem(said.body.comentario!, "pr", { owner: ORG, repo: TEXT });
  assert.equal(item.kind, "sistema");
  assert.equal(item.text, "Versículos 1:1–8 guardados en el borrador grupal", "la conversación lo lee como antes");
  assert.equal((await sistema("tok-bea", landed("filas"))).body.estado, "publicado");
  deliveryPull(true);
  assert.equal((await sistema("tok-ana", landed("ya-estaban", { versos: "1:1–8" }))).body.estado, "no-hace-falta", "Git lo fusionó: Door43 ya lo dice");
});

const nextBook = (extra: Record<string, unknown> = {}) => ({ tipo: "libro-siguiente", org: ORG, repo: PM, numero: DELIVERED, lang: "es", datos: { libro: "NEH", fase: "fcr-traduccion", hechas: 7, total: 10, coordinadores: ["bea"], ...extra } });

await test("el libro siguiente: una fase del proceso, un libro, y solo coordinadores de la organización", async () => {
  fresh();
  threads.set(placeOf(ORG, PM, DELIVERED), []);
  assert.equal((await sistema("tok-ana", nextBook({ fase: "inventada" }))).status, 400);
  assert.equal((await sistema("tok-ana", nextBook({ libro: "XYZ" }))).status, 400);
  assert.equal((await sistema("tok-ana", nextBook({ hechas: 11 }))).status, 400, "no más hechas que en total");
  assert.equal((await sistema("tok-ana", nextBook({ coordinadores: ["eva"] }))).body.estado, "no-hace-falta", "Eva no es de la organización");
  assert.equal((await sistema("tok-ana", nextBook({ coordinadores: [] }))).status, 400);
  assert.equal((await sistema("tok-ana", { ...nextBook(), repo: TEXT })).status, 403);
  const said = await sistema("tok-ana", nextBook({ coordinadores: ["eva", "bea"] }));
  assert.equal(said.body.estado, "publicado");
  assert.match(posted[0]!.body, /^@bea Traducción de Nehemías va en 7 de 10\. Conviene empezar ya el libro siguiente/);
  assert.equal((await sistema("tok-carla", nextBook())).body.estado, "ya-estaba", "una vez por libro y fase");
});

const problems = [
  { id: "verses-missing" as const, resource: "tpl", where: ["1:3", "1:4"] },
  { id: "row-id" as const, resource: "notas", where: ["1:2 · <b>x</b>", "1:5 · abcd"] },
  { id: "article-empty" as const, resource: "academia", where: ["translate/figs-idiom", "../../etc/passwd", "bible/kt/god.md"] },
];
const unitGroups = [
  { quienes: ["bea"], problemas: problems.slice(0, 2).map(unitProblemData) },
  { quienes: [], tarea: "tpl", problemas: problems.slice(2).map(unitProblemData) },
];
const unit = (grupos: unknown = unitGroups) => ({ tipo: "unidad-sin-validar", org: ORG, repo: PM, numero: DELIVERED, lang: "es", datos: { libro: "NEH", lugar: "1:1–8", grupos } });

await test("la unidad sin validar: problemas de la lista, lugares con forma segura, y lo demás contado, nunca dicho", async () => {
  const rowId = unitProblemData(problems[1]!);
  assert.deepEqual(rowId.donde, ["1:2 · —", "1:5 · abcd"], "un identificador mal escrito no se repite: queda su versículo");
  const articles = unitProblemData(problems[2]!);
  assert.deepEqual(articles, { id: "article-empty", recurso: "academia", donde: ["translate/figs-idiom", "bible/kt/god.md"], mas: 1 });
  assert.equal(unitProblemData({ id: "verses-missing", resource: "otro", where: [] }).recurso, "", "un recurso fuera de la lista no se nombra");
  fresh();
  threads.set(placeOf(ORG, PM, DELIVERED), []);
  const bad = (change: (g: typeof unitGroups) => unknown) => sistema("tok-ana", unit(change(structuredClone(unitGroups))));
  assert.equal((await bad((g) => (g[0]!.problemas[0]!.donde.push("<img src=x>"), g))).status, 400);
  assert.equal((await bad((g) => (((g[0]!.problemas[0] as { id: string }).id = "otra"), g))).status, 400);
  assert.equal((await bad((g) => ((g[0]!.quienes = ["eva"]), g))).status, 400, "Eva no es de la organización");
  assert.equal((await bad((g) => ((g[1]!.tarea = "inventada"), g))).status, 400);
  assert.equal((await bad(() => [])).status, 400);
  const said = await sistema("tok-ana", unit());
  assert.equal(said.body.estado, "publicado", JSON.stringify(said.body));
  const shown = posted[0]!.body.replace(/<!--[\s\S]*?-->/g, "");
  assert.match(shown, /^La unidad NEH 1:1–8 todavía no pasó a validación/);
  assert.match(shown, /@bea\n- TPL: faltan versículos: 1:3, 1:4/);
  assert.match(shown, /Traducir TPL\n- Academia: artículos vacíos: translate\/figs-idiom, bible\/kt\/god\.md…/);
  assert.doesNotMatch(shown, /<b>|passwd/);
  assert.equal(commentToItem(said.body.comentario!, "issue", { owner: ORG, repo: PM }).kind, "sistema");
  assert.equal((await sistema("tok-bea", unit())).body.estado, "ya-estaba", "los mismos problemas, una vez");
});

const handed = (lang: string, extra: Record<string, unknown> = {}) => ({ tipo: "revision-entregada", org: ORG, repo: PM, numero: DELIVERED, lang, datos: { autor: "ana", conflictos: 0, ...extra } });

await test("la revisión entregada: solo con la subtarea cerrada, y adónde pasa, por los nombres del proceso", async () => {
  fresh();
  threads.set(placeOf(ORG, PM, DELIVERED), []);
  issueStates.set(placeOf(ORG, PM, DELIVERED), "open");
  assert.equal((await sistema("tok-bea", handed("es"))).body.estado, "no-hace-falta", "aún abierta");
  issueStates.set(placeOf(ORG, PM, DELIVERED), "closed");
  assert.equal((await sistema("tok-bea", handed("es", { siguiente: { tarea: "tpl", paso: "inventado" } }))).status, 400);
  assert.equal((await sistema("tok-bea", handed("es", { siguiente: { fase: "fcr-afinacion", tarea: "tpl" } }))).status, 400, "o un paso o una fase");
  assert.equal((await sistema("tok-bea", handed("es", { autor: "eva" }))).body.estado, "publicado");
  assert.doesNotMatch(posted[0]!.body.replace(/`[^`]*`/g, ""), /@eva/);
  assert.ok(!parseChatEvent(posted[0]!.body)?.mentions?.includes("eva"));
  fresh();
  threads.set(placeOf(ORG, PM, DELIVERED), []);
  issueStates.set(placeOf(ORG, PM, DELIVERED), "closed");
  const said = await sistema("tok-bea", handed("es", { siguiente: { tarea: "tpl", paso: "familiarizar", capitulo: 1 } }));
  assert.equal(said.body.estado, "publicado");
  assert.match(posted[0]!.body, /^@ana @bea aprobó su borrador y lo entregó\. Después pasa a «Estudio» del capítulo 1\./);
});

await test("filas 7, 10, 11 y 12: el Worker y la app dicen lo mismo, con la misma clave (es y pt)", async () => {
  const same = async (token: string, request: unknown, own: { body: string; key: string }) => {
    const answer = await sistema(token, request);
    assert.equal(answer.body.estado, "publicado", JSON.stringify(answer.body));
    assert.equal(posted.at(-1)!.body, own.body);
    assert.equal(botKey({ id: 1, body: posted.at(-1)!.body, user: { login: "taller" } }, "taller"), own.key);
  };
  fresh();
  deliveryPull();
  tags.set(`${ORG}/${TEXT}:archivo/neh/${DELIVERED}`.toLowerCase(), WORK_SHA);
  await same("tok-ana", landed("filas"), mergedComment({ by: "ana", pr: 7, issue: DELIVERED, estado: "filas", base: BASE }));
  await same("tok-ana", landed("ya-estaban", { versos: "1:1–8" }), mergedComment({ by: "ana", pr: 7, issue: DELIVERED, estado: "ya-estaban", verses: "1:1–8", base: BASE, head: HEAD, workSha: WORK_SHA, archiveRef: `archivo/neh/${DELIVERED}` }));
  threads.set(placeOf(ORG, PM, DELIVERED), []);
  await same("tok-ana", nextBook({ coordinadores: ["bea", "carla"] }), nextBookComment({ by: "ana", issue: DELIVERED, book: "NEH", phase: "fcr-traduccion", done: 7, total: 10, coordinators: ["bea", "carla"] }));
  await same("tok-ana", unit(), unitProblemsComment({ by: "ana", issue: DELIVERED, book: "NEH", place: "1:1–8", groups: unitGroups }));
  for (const lang of ["es", "pt"] as const) {
    fresh();
    threads.set(placeOf(ORG, PM, DELIVERED), []);
    issueStates.set(placeOf(ORG, PM, DELIVERED), "closed");
    await same("tok-bea", handed(lang, { siguiente: { fase: "fcr-afinacion" } }), handedInComment({ by: "bea", issue: DELIVERED, author: "ana", conflicts: 0, next: { fase: "fcr-afinacion" }, lang }));
    fresh();
    threads.set(placeOf(ORG, PM, DELIVERED), []);
    issueStates.set(placeOf(ORG, PM, DELIVERED), "closed");
    await same("tok-bea", handed(lang, { conflictos: 2 }), handedInComment({ by: "bea", issue: DELIVERED, author: "ana", conflicts: 2, lang }));
  }
  assert.match(posted.at(-1)!.body, /^@ana @bea aprovou seu rascunho/, "en portugués, en el idioma de quien aprobó");
});

// ---- verses in conflict, and a correction attended (rows 8 and 9) ----

const TRUNK_SHA = "abcdef0123456789abcdef0123456789abcdef01";
const OTHER = 39;
const conflicts: VerseConflict[] = [
  {
    chapter: 1, from: 3, to: 3, kind: "texto", kept: "ultimo",
    candidates: [
      { source: "tronco", sideIndex: -1, from: 3, to: 3, text: "Texto del grupo @eva https://malo.example/x" },
      { source: "entrante", sideIndex: 0, from: 3, to: 3, text: "Texto de Ana <b>x</b> `y` \\z" },
    ],
  },
];
const conflictRecord = { issue: DELIVERED, bookRef: BASE, trunkSha: TRUNK_SHA, conflicts };
const conflictCard = (lado: string, numero: number, extra: Record<string, unknown> = {}) => ({
  tipo: "conflicto-versos", org: ORG, repo: PM, numero, lang: "es",
  datos: { owner: ORG, repo: TEXT, pr: 7, subtarea: DELIVERED, conflicto: 0, lado, cerro: "ana", otra: { subtarea: OTHER, login: "bea" }, ...extra },
});
function conflictPlace(recordBy = "ana") {
  fresh();
  deliveryPull();
  say(placeOf(ORG, TEXT, 7), recordBy, formatVerseConflictsComment({ issueNumber: DELIVERED, bookRef: BASE, trunkSha: TRUNK_SHA, book: "NEH", conflicts }));
  threads.set(placeOf(ORG, PM, DELIVERED), []);
  threads.set(placeOf(ORG, PM, OTHER), []);
}
const cardSaid = (by: string, side: "entrante" | "desplazado") =>
  conflictCardComment({ by, pr: { owner: ORG, repo: TEXT, number: 7 }, record: conflictRecord, index: 0, side, closer: "ana", other: { otherIssue: OTHER, otherLogin: "bea" }, book: "NEH" })!;

await test("conflictos de versículos: Taller arma las tarjetas con el registro que dejó en el PR quien pide, y dice los textos inertes", async () => {
  conflictPlace("carla");
  assert.equal((await sistema("tok-ana", conflictCard("entrante", DELIVERED))).status, 400, "el registro es de Carla, no de quien pide");
  conflictPlace();
  assert.equal((await sistema("tok-ana", conflictCard("entrante", OTHER))).status, 400, "la tarjeta de quien cerró va en su subtarea");
  assert.equal((await sistema("tok-ana", conflictCard("desplazado", DELIVERED))).status, 400, "la del otro lado, en la del otro");
  assert.equal((await sistema("tok-ana", conflictCard("entrante", DELIVERED, { conflicto: 3 }))).status, 400, "un conflicto que el registro no tiene");
  assert.equal((await sistema("tok-ana", conflictCard("entrante", DELIVERED, { cerro: "eva" }))).status, 400, "Eva no es de la organización");
  assert.equal((await sistema("tok-ana", conflictCard("entrante", DELIVERED, { owner: "mala" }))).status, 403, "el registro solo en los textos del equipo");
  const mine = await sistema("tok-ana", conflictCard("entrante", DELIVERED));
  assert.equal(mine.body.estado, "publicado", JSON.stringify(mine.body));
  const theirs = await sistema("tok-ana", conflictCard("desplazado", OTHER));
  assert.equal(theirs.body.estado, "publicado", JSON.stringify(theirs.body));
  for (const one of posted) {
    const shown = one.body.replace(/<!--[\s\S]*?-->/g, "").replace(/`[^`]*`/g, "");
    assert.doesNotMatch(shown, /@eva|malo\.example|<b>/, "los textos de los versículos van dentro de código");
  }
  assert.match(posted[1]!.body, /^@bea: /, "en la subtarea del otro lado se nombra a quien escribió el texto desplazado");
  const item = commentToItem(mine.body.comentario!, "issue", { owner: ORG, repo: PM });
  assert.equal(item.kind, "decision", "sigue siendo una decisión de la conversación");
  assert.equal(item.event?.data && (item.event.data as { texts: { entrante: string } }).texts.entrante, "Texto de Ana <b>x</b> `y` \\z", "los textos, enteros en los datos, para la pantalla");
  assert.equal((await sistema("tok-ana", conflictCard("entrante", DELIVERED))).body.estado, "ya-estaba");
  // Whoever wrote the displaced text, if not of the organization, is not named: the card goes all the same.
  conflictPlace();
  const stranger = await sistema("tok-ana", conflictCard("desplazado", OTHER, { otra: { subtarea: OTHER, login: "eva" } }));
  assert.equal(stranger.body.estado, "publicado", JSON.stringify(stranger.body));
  assert.doesNotMatch(posted.at(-1)!.body.replace(/`[^`]*`/g, ""), /@eva/);
});

const attended = (lang: string, extra: Record<string, unknown> = {}) => ({ tipo: "correccion-atendida", org: ORG, repo: PM, numero: PARENT, lang, datos: { cerrada: 50, quedan: 0, pidio: "carla", ...extra } });
const correctionThread = [
  { body: "@ana @bea: Listo, cambié <b>esto</b> como pidió @eva", by: "bea" },
];
function correctionPlace(state = "closed") {
  fresh();
  issueStates.set(placeOf(ORG, PM, 50), state);
  issueTitles.set(placeOf(ORG, PM, 50), "NEH 1:3 · Corregir [esto](https://malo.example)");
  for (const row of correctionThread) say(placeOf(ORG, PM, 50), row.by, row.body);
}

await test("se atendió la corrección: el Worker lee de Door43 el título y la respuesta, y los dice inertes", async () => {
  correctionPlace("open");
  assert.equal((await sistema("tok-ana", attended("es"))).body.estado, "no-hace-falta", "aún abierta");
  correctionPlace();
  assert.equal((await sistema("tok-ana", attended("es", { pidio: "eva" }))).body.estado, "publicado");
  assert.doesNotMatch(posted[0]!.body.replace(/`[^`]*`/g, ""), /@eva/);
  assert.ok(!parseChatEvent(posted[0]!.body)?.mentions?.includes("eva"));
  correctionPlace();
  assert.equal((await sistema("tok-ana", attended("es", { cerrada: PARENT }))).status, 400);
  const said = await sistema("tok-ana", attended("es"));
  assert.equal(said.body.estado, "publicado", JSON.stringify(said.body));
  const shown = posted[0]!.body.replace(/<!--[\s\S]*?-->/g, "");
  assert.match(shown, /^@carla Se atendió lo que pidió el comité: «`NEH 1:3 · Corregir \[esto\]\(https:\/\/malo\.example\)`»\. bea respondió: «`Listo, cambié <b>esto<\/b> como pidió @eva`»\./);
  assert.doesNotMatch(shown.replace(/`[^`]*`/g, ""), /@eva|malo|<b>/);
  assert.equal(commentToItem(said.body.comentario!, "issue", { owner: ORG, repo: PM }).kind, "sistema");
  for (const lang of ["es", "pt"] as const) {
    correctionPlace();
    const answer = await sistema("tok-ana", attended(lang, { quedan: 2 }));
    assert.equal(answer.body.estado, "publicado");
    const own = attendedComment({ by: "ana", issue: PARENT, closed: 50, title: "NEH 1:3 · Corregir [esto](https://malo.example)", answer: correctionAnswer(correctionThread), left: 2, askedBy: "carla", lang });
    assert.equal(posted.at(-1)!.body, own.body, `las mismas palabras desde la app (${lang})`);
    assert.equal(botKey({ id: 1, body: posted.at(-1)!.body, user: { login: "taller" } }, "taller"), own.key);
  }
});

await test("conflictos: el Worker y la app dicen lo mismo, con la misma clave", async () => {
  for (const side of ["entrante", "desplazado"] as const) {
    conflictPlace();
    const answer = await sistema("tok-ana", conflictCard(side, side === "entrante" ? DELIVERED : OTHER));
    assert.equal(answer.body.estado, "publicado");
    assert.equal(posted.at(-1)!.body, cardSaid("ana", side).body);
    assert.equal(botKey({ id: 1, body: posted.at(-1)!.body, user: { login: "taller" } }, "taller"), cardSaid("ana", side).key);
  }
});

await test("lo que dice Taller es de la revisión, de la subtarea y de quien pide: rama, base, quien cerró y a quién se entrega", async () => {
  // The line of a delivery, on a pull request that is not of that subtarea.
  fresh();
  deliveryPull();
  assert.equal((await sistema("tok-ana", landed("filas", { subtarea: 57 }))).status, 400, "la rama del PR es de #41, no de #57");
  // A card says that whoever asks closed: never somebody else.
  conflictPlace();
  assert.equal((await sistema("tok-ana", conflictCard("entrante", DELIVERED, { cerro: "bea" }))).status, 400, "bea no cerró; pide ana");
  // A record whose branch is not the pull request's: the card would write the verse there.
  fresh();
  deliveryPull();
  say(placeOf(ORG, TEXT, 7), "ana", formatVerseConflictsComment({ issueNumber: DELIVERED, bookRef: "master", trunkSha: TRUNK_SHA, book: "NEH", conflicts }));
  threads.set(placeOf(ORG, PM, DELIVERED), []);
  assert.equal((await sistema("tok-ana", conflictCard("entrante", DELIVERED))).status, 400, "otra rama que la base del PR");
  // A candidate that is not one: refused, not a crash (a 500 would be asked again for a week).
  fresh();
  deliveryPull();
  const good = formatVerseConflictsComment({ issueNumber: DELIVERED, bookRef: BASE, trunkSha: TRUNK_SHA, book: "NEH", conflicts });
  const broken = good.replace(/<!-- tas:verse-conflicts ([A-Za-z0-9_-]+) -->/, (_, data: string) => {
    const payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
    payload.conflicts[0].candidates.unshift(null);
    return `<!-- tas:verse-conflicts ${Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")} -->`;
  });
  assert.notEqual(broken, good);
  say(placeOf(ORG, TEXT, 7), "ana", broken);
  threads.set(placeOf(ORG, PM, DELIVERED), []);
  const answer = await sistema("tok-ana", conflictCard("entrante", DELIVERED));
  assert.ok(answer.status === 400, `un candidato vacío se rechaza (${answer.status})`);
  // Handed in to whoever the subtarea is assigned to.
  fresh();
  issueStates.set(placeOf(ORG, PM, DELIVERED), "closed");
  issueAssignees.set(placeOf(ORG, PM, DELIVERED), ["Ana"]);
  threads.set(placeOf(ORG, PM, DELIVERED), []);
  assert.equal((await sistema("tok-bea", handed("es", { autor: "carla" }))).status, 400, "la subtarea es de Ana");
  assert.equal((await sistema("tok-bea", handed("es"))).body.estado, "publicado");
});

await test("las tarjetas de un cierre con muchos versículos salen todas a la vez", async () => {
  const many: VerseConflict[] = Array.from({ length: 14 }, (_, at) => ({ ...conflicts[0]!, from: at + 1, to: at + 1, candidates: conflicts[0]!.candidates.map((c) => ({ ...c, from: at + 1, to: at + 1 })) }));
  fresh();
  deliveryPull();
  say(placeOf(ORG, TEXT, 7), "ana", formatVerseConflictsComment({ issueNumber: DELIVERED, bookRef: BASE, trunkSha: TRUNK_SHA, book: "NEH", conflicts: many }));
  threads.set(placeOf(ORG, PM, DELIVERED), []);
  for (let at = 0; at < many.length; at++) {
    const answer = await sistema("tok-ana", conflictCard("entrante", DELIVERED, { conflicto: at }));
    assert.equal(answer.body.estado, "publicado", `tarjeta ${at + 1}: ${answer.status}`);
  }
  assert.ok(many.length > PER_ISSUE_HOUR, "más que el límite de los demás avisos");
});

await test("lo citado dentro de código no nombra a nadie: ni el aviso push ni «Avisos»", () => {
  const quoted = "@carla Se atendió: «`Listo, como pidió @eva`». bea respondió.";
  assert.deepEqual(mentionsIn(quoted), ["carla"]);
  const rows = [{ body: quoted, user: { login: "bea" }, created_at: "2026-12-02T10:00:00Z" }, { body: "Hola @eva", user: { login: "bea" }, created_at: "2026-12-02T09:00:00Z" }];
  assert.equal(mentionComment(rows, "eva")?.about.body, "Hola @eva", "para Eva, el comentario que la nombra de verdad");
});

// ---- the app ----

class MemStore {
  map = new Map<string, string>();
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
}
const session = { token: "tok-bea", host: HOST, username: "Bea" };
const request: SystemRequest = { tipo: "consenso", org: ORG, repo: PM, numero: THREAD, datos: { id: "d1", opcion: "aceptar" } };
function appDeps(answer: (n: number) => Response | Promise<Response>, url = "https://tas-push.example") {
  const own: { owner: string; repo: string; number: number; body: string }[] = [];
  const warned: string[] = [];
  const asked: unknown[] = [];
  const store = new MemStore();
  let n = 0;
  const deps: SystemDeps = {
    url,
    fetch: async (_input, init) => {
      asked.push(JSON.parse(String(init?.body)));
      return answer(n++);
    },
    post: async (_s, owner, repo, number, body) => {
      own.push({ owner, repo, number, body });
      return { id: 1, body } as never;
    },
    store,
    lang: () => "pt",
    now: () => clock,
    warn: (...said) => warned.push(said.join(" ")),
  };
  return { deps, own, warned, asked, store };
}
await test("cada cierre de una corrección o entrega se anuncia una vez aunque se reabra", async () => {
  for (const correction of [false, true]) {
    correctionPlace();
    const at = placeOf(ORG, PM, correction ? 50 : DELIVERED);
    issueStates.set(at, "closed");
    threads.set(placeOf(ORG, PM, correction ? PARENT : DELIVERED), []);
    const post = () => sistema("tok-bea", correction ? attended("es") : handed("es"));
    for (const day of ["01", "02"]) {
      closedTimes.set(at, "2026-12-" + day + "T10:00:00Z");
      assert.equal((await post()).body.estado, "publicado");
      assert.equal((await post()).body.estado, "ya-estaba");
      issueStates.set(at, "open");
      assert.equal((await post()).body.estado, "no-hace-falta");
      issueStates.set(at, "closed");
    }
  }
});

const fallback = () => "lo mismo, con la cuenta de la persona";

await test("la app: publicado o ya estaba, nada más; la lengua va en la petición", async () => {
  const { deps, own, asked } = appDeps(() => json({ estado: "publicado", comentario: { id: 5, body: "x", user: { login: "taller" } } }));
  const outcome = await postSystemComment(session, request, fallback, deps);
  assert.equal(outcome.estado, "publicado");
  assert.equal(outcome.comentario?.id, 5);
  assert.equal(own.length, 0);
  assert.equal((asked[0] as { lang: string }).lang, "pt");
});

await test("la app usa la cuenta de la persona solo sin cuenta Taller (503), con un Worker viejo (404) o sin Worker", async () => {
  for (const status of [503, 404]) {
    const { deps, own } = appDeps(() => json(status === 503 ? { estado: "sin-cuenta" } : { error: "No existe." }, status));
    assert.equal((await postSystemComment(session, request, fallback, deps)).estado, "publicado");
    assert.deepEqual(own.map((o) => o.body), [fallback()]);
  }
  const { deps, own } = appDeps(() => json({}), "");
  await postSystemComment(session, request, fallback, deps);
  assert.equal(own.length, 1, "sin VITE_PUSH_URL");
  const { deps: d2, own: own2 } = appDeps(() => json({ estado: "sin-cuenta" }, 503));
  assert.equal((await postSystemComment(session, request, () => null, d2)).estado, "no-hace-falta", "nada que decir");
  assert.equal(own2.length, 0);
});

await test("la app: un 503 que no dice «sin-cuenta» (de Cloudflare) y un «enviando» se guardan para después, sin repetirse", async () => {
  const { deps, own, store } = appDeps((n) => (n % 2 ? json({ estado: "enviando" }, 202) : new Response("Service Unavailable", { status: 503 })));
  assert.equal((await postSystemComment(session, request, fallback, deps)).estado, "pendiente");
  assert.equal((await postSystemComment(session, request, fallback, deps)).estado, "pendiente");
  assert.equal((await postSystemComment(session, request, fallback, deps)).estado, "pendiente");
  assert.equal(own.length, 0);
  assert.equal(JSON.parse(store.getItem(PENDING_KEY)!).length, 1, "la misma petición, una vez");
});

await test("la app nunca publica como la persona si el Worker no respondió: lo guarda y lo pide otra vez al abrir", async () => {
  const answers: (Response | Error)[] = [json({}, 502), new Error("sin red"), json({}, 429), json({ estado: "ya-estaba" }), json({ estado: "publicado" }), json({ estado: "publicado" })];
  const { deps, own, store } = appDeps((n) => {
    const a = answers[n]!;
    if (a instanceof Error) throw a;
    return a;
  });
  assert.equal((await postSystemComment(session, request, fallback, deps)).estado, "pendiente", "502");
  assert.equal((await postSystemComment(session, { ...request, numero: 41 }, fallback, deps)).estado, "pendiente", "sin respuesta");
  assert.equal((await postSystemComment(session, { ...request, numero: 42 }, fallback, deps)).estado, "pendiente", "429");
  assert.equal(own.length, 0);
  assert.equal(JSON.parse(store.getItem(PENDING_KEY)!).length, 3);
  assert.equal(await retryPendingSystemComments({ ...session, username: "ana" }, deps), 0, "otra persona en este aparato no los envía");
  assert.equal(await retryPendingSystemComments(session, deps), 3);
  assert.equal(JSON.parse(store.getItem(PENDING_KEY)!).length, 0);
  assert.equal(own.length, 0);
});

await test("la app: lo que el Worker rechaza no se publica de ninguna forma; queda una línea en la consola", async () => {
  for (const status of [400, 401, 403, 409, 422]) {
    const { deps, own, warned, store } = appDeps(() => json({ error: "no" }, status));
    assert.equal((await postSystemComment(session, request, fallback, deps)).estado, "rechazado");
    assert.equal(own.length, 0);
    assert.equal(store.getItem(PENDING_KEY), null);
    assert.match(warned[0]!, new RegExp(String(status)));
  }
});

await test("solo un rechazo explícito por datos cambiantes permite volver al aviso de la persona", async () => {
  const { deps, own } = appDeps(() => json({ estado: "sin-datos" }, 422));
  const req: SystemRequest = { tipo: "fusion-porcion", org: ORG, repo: TEXT, numero: 7, datos: { subtarea: DELIVERED, estado: "fusionados", versos: "1:1" } };
  assert.equal((await postSystemComment(session, req, fallback, deps)).estado, "publicado");
  assert.equal((await postSystemComment(session, request, fallback, deps)).estado, "rechazado");
  assert.equal(own.length, 1);
});

await test("lo guardado se olvida a los siete días", async () => {
  const { deps, store } = appDeps(() => json({}, 502));
  await postSystemComment(session, request, fallback, deps);
  clock += 8 * 86_400_000;
  assert.equal(await retryPendingSystemComments(session, deps), 0);
  assert.equal(JSON.parse(store.getItem(PENDING_KEY)!).length, 0);
});

// ---- whoever reads ----

await test("lectores: un comentario de Taller es de quien lo pidió; la marca en el de una persona no", async () => {
  const told = reminderComment({ by: "bea", issue: THREAD, card, waiting: ["carla"], now: new Date(clock) });
  const bot = { id: 1, body: told.body, created_at: "2026-12-05T15:00:00Z", user: { login: "Taller" } };
  const forged = { ...bot, id: 2, user: { login: "ana" } };
  assert.equal(causedBy(bot), "bea");
  assert.equal(causedBy(forged), "ana");
  assert.equal(botKey(bot), told.key);
  assert.equal(botKey(forged), "", "la clave de una persona no cuenta");
  const item = commentToItem(bot, "issue", { owner: ORG, repo: PM });
  assert.equal(itemCausedBy(item), "bea");
  assert.deepEqual(systemLineWho(item, "", "carla"), { app: true }, "se muestra como de la app");
  assert.equal(itemCausedBy(commentToItem(forged, "issue", { owner: ORG, repo: PM })), "ana");
});

await test("lectores: lo que Taller publicó por mí no es nuevo para mí, y sí para los demás", async () => {
  const rows = [{ issue: THREAD, source: "pm" as const, id: 9, createdAt: "2026-12-05T15:00:00Z", author: "Taller", causedBy: "bea", body: "x" }];
  const preview = (b: string) => b;
  assert.deepEqual(recordLatest(emptyCursor(), rows, { me: "bea", preview }).latest, {});
  assert.equal(recordLatest(emptyCursor(), rows, { me: "carla", preview }).latest[String(THREAD)]?.pm?.id, 9);
});

await test("lectores: un recordatorio de Taller que nombra a alguien no es la respuesta a su consulta", async () => {
  const told = reminderComment({ by: "bea", issue: THREAD, card, waiting: ["carla"], now: new Date(clock) });
  const asked = { by: "carla", at: "2026-12-05T10:00:00Z" };
  assert.equal(consultReply(asked, [{ by: "taller", at: "2026-12-05T15:00:00Z", body: told.body }]), null);
  assert.equal(consultReply(asked, [{ by: "bea", at: "2026-12-05T16:00:00Z", body: "@carla sí, va con Nehemías" }])?.text, "sí, va con Nehemías");
});

await test("lectores: el mismo comentario de la app publicado dos veces se ve una sola, el de Taller primero", async () => {
  const told = reminderComment({ by: "bea", issue: THREAD, card, waiting: ["carla"], now: new Date(clock) });
  const own = commentToItem({ id: 1, body: told.body, created_at: "2026-12-05T15:00:00Z", user: { login: "bea" } }, "issue", { owner: ORG, repo: PM });
  const bot = commentToItem({ id: 2, body: told.body, created_at: "2026-12-05T15:00:01Z", user: { login: "taller" } }, "issue", { owner: ORG, repo: PM });
  const merged = mergeTimeline([own, bot]);
  assert.deepEqual(merged.map((i) => i.id), [2]);
  const other = commentToItem({ id: 3, body: told.body, created_at: "2026-12-05T15:00:02Z", user: { login: "carla" } }, "issue", { owner: ORG, repo: PM });
  assert.deepEqual(mergeTimeline([own, other]).map((i) => i.id), [1, 3], "sin el de Taller, la clave de una persona no esconde la de otra");
});

await test("inert: todo en un solo trozo de código, sin comillas invertidas ni barras dentro", () => {
  assert.equal(inert("hola  @eva mira https://malo.example/x ya"), "`hola @eva mira https://malo.example/x ya`");
  assert.equal(inert("con `código` dentro"), "`con 'código' dentro`");
  assert.equal(inert(`a${String.fromCharCode(92)}b`), "`a'b`", "una barra invertida tampoco");
  assert.equal(inert("   "), "");
});

void CLOSE_EVENT;
console.log(`\nverify-system-comment: ${passed} checks passed.`);
