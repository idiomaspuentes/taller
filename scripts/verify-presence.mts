/** Who is in a subtask and on which help, live: the room, the peers, and the connection to the relay. */
import assert from "node:assert/strict";
import { applyServerMessage, livePeers, PEER_STALE_MS, peersOn, presenceRoom, PRESENCE_BEAT_MS, writingOn, presentByItem, type Peer } from "../src/domain/presence";
import { connectPresence, type PresenceTimers, type SocketLike } from "../src/dcs/presence";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

await test("la sala es el host sin esquema, el repositorio de las respuestas y la clave de la subtarea", () => {
  assert.equal(presenceRoom({ host: "https://qa.door43.org/", owner: "es-419_gl", repo: "es-419_tn", key: "EST.12.notas-textos" }), "qa.door43.org|es-419_gl/es-419_tn|EST.12.notas-textos");
  assert.equal(presenceRoom({ host: "http://localhost:8798", owner: "o", repo: "r", key: "k" }), "localhost:8798|o/r|k");
});

const join = (userId: string, displayName: string, focus?: Peer["focus"]) => ({ type: "peer-join", peer: { userId, displayName, color: "#000", lastSeen: 1, ...(focus ? { focus } : {}) } });

await test("quien entra se agrega, quien cambia se actualiza, quien sale se quita, y lo desconocido no cambia nada", () => {
  let peers = applyServerMessage(new Map(), join("Bea", "Bea Ruiz"), 1000);
  assert.deepEqual([...peers.values()], [{ login: "bea", name: "Bea Ruiz", lastSeen: 1000 }]);
  peers = applyServerMessage(peers, join("bea", "Bea Ruiz", { item: "n1", doing: "writing" }), 2000);
  assert.deepEqual(peers.get("bea"), { login: "bea", name: "Bea Ruiz", focus: { item: "n1", doing: "writing" }, lastSeen: 2000 });
  assert.equal(applyServerMessage(peers, { type: "pong" }, 3000).size, 1);
  assert.equal(applyServerMessage(peers, "no es un mensaje", 3000).size, 1);
  assert.equal(applyServerMessage(peers, { type: "peer-leave", userId: "BEA" }, 3000).size, 0);
});

await test("los vivos no incluyen a quien mira ni a quien lleva más de 50 s sin señal", () => {
  let peers = applyServerMessage(new Map(), join("ana", "Ana"), 0);
  peers = applyServerMessage(peers, join("bea", "Bea"), 10_000);
  peers = applyServerMessage(peers, join("carla", "Carla"), 0);
  assert.deepEqual(livePeers(peers, PEER_STALE_MS, "Ana").map((p) => p.login), ["bea", "carla"]);
  assert.deepEqual(livePeers(peers, PEER_STALE_MS + 1, "ana").map((p) => p.login), ["bea"]);
});

await test("quién está en un ítem", () => {
  const peers: Peer[] = [
    { login: "bea", name: "Bea", focus: { item: "n1", doing: "viewing" }, lastSeen: 0 },
    { login: "carla", name: "Carla", focus: { item: "n2", doing: "writing" }, lastSeen: 0 },
    { login: "dina", name: "Dina", lastSeen: 0 },
  ];
  assert.deepEqual(peersOn(peers, "n2").map((p) => p.login), ["carla"]);
});

const joinOn = (userId: string, device: string, focus?: Peer["focus"]) => ({ type: "peer-join", peer: { userId, displayName: userId, color: "", device, lastSeen: 1, ...(focus ? { focus } : {}) } });

await test("la misma persona en dos aparatos está en las dos notas a la vez, sin saltar de una a otra", () => {
  let peers = applyServerMessage(new Map(), joinOn("bea", "tel", { item: "n1", doing: "viewing" }), 1000);
  peers = applyServerMessage(peers, joinOn("bea", "pc", { item: "n2", doing: "writing" }), 2000);
  // The phone says again where it is: Bea is still on both.
  peers = applyServerMessage(peers, joinOn("bea", "tel", { item: "n1", doing: "viewing" }), 3000);
  const live = livePeers(peers, 3000, "ana");
  assert.deepEqual(live.map((p) => p.login), ["bea"]);
  assert.deepEqual(peersOn(live, "n1").map((p) => p.login), ["bea"]);
  assert.deepEqual(peersOn(live, "n2").map((p) => p.login), ["bea"]);
  assert.equal(writingOn(live[0]!, "n2"), true);
  assert.equal(writingOn(live[0]!, "n1"), false);
  // The computer stopped giving signs: Bea is only where the phone is.
  peers = applyServerMessage(peers, joinOn("bea", "tel", { item: "n1", doing: "viewing" }), 60_000);
  const later = livePeers(peers, 60_000, "ana");
  assert.deepEqual(peersOn(later, "n2"), []);
  assert.deepEqual(peersOn(later, "n1").map((p) => p.login), ["bea"]);
  // Leaving (the server says it after the last socket of a person) takes every device.
  assert.equal(applyServerMessage(peers, { type: "peer-leave", userId: "bea" }, 61_000).size, 0);
});

await test("dos pestañas en la misma ayuda cuentan una vez y cambiar de ayuda no deja un rastro", () => {
  let peers = applyServerMessage(new Map(), joinOn("bea", "tel", { item: "n1", doing: "writing" }), 100);
  peers = applyServerMessage(peers, joinOn("bea", "pc", { item: "n1", doing: "viewing" }), 101);
  const live = livePeers(peers, 102, "ana");
  assert.deepEqual(presentByItem(live).n1, ["bea"]);
  assert.equal(writingOn(live[0]!, "n1"), true);
  peers = applyServerMessage(peers, joinOn("bea", "tel", { item: "n2", doing: "viewing" }), 103);
  peers = applyServerMessage(peers, joinOn("bea", "pc"), 104);
  assert.deepEqual(Object.keys(presentByItem(livePeers(peers, 105, "ana"))), ["n2"]);
});

/** A socket and a clock that the test drives. */
function harness() {
  const sockets: (SocketLike & { sent: string[]; url: string; open(): void; receive(data: unknown): void; drop(): void; closed: boolean })[] = [];
  const timers: { at: number; fn: () => void; every?: number; id: number }[] = [];
  let clock = 0;
  let nextId = 1;
  const fakeTimers: PresenceTimers = {
    after: (ms, fn) => {
      const id = nextId++;
      timers.push({ at: clock + ms, fn, id });
      return id;
    },
    every: (ms, fn) => {
      const id = nextId++;
      timers.push({ at: clock + ms, fn, every: ms, id });
      return id;
    },
    clear: (id) => {
      const at = timers.findIndex((t) => t.id === id);
      if (at >= 0) timers.splice(at, 1);
    },
  };
  const advance = (ms: number) => {
    const until = clock + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const due = timers[0];
      if (!due || due.at > until) break;
      clock = due.at;
      if (due.every) due.at += due.every;
      else timers.shift();
      due.fn();
    }
    clock = until;
  };
  const socket = (url: string) => {
    const s = {
      url,
      sent: [] as string[],
      closed: false,
      onopen: null as null | (() => void),
      onmessage: null as null | ((ev: { data: unknown }) => void),
      onclose: null as null | (() => void),
      send(data: string) {
        s.sent.push(data);
      },
      close() {
        s.closed = true;
        s.onclose?.();
      },
      open() {
        s.onopen?.();
      },
      receive(data: unknown) {
        s.onmessage?.({ data: JSON.stringify(data) });
      },
      drop() {
        s.onclose?.();
      },
    };
    sockets.push(s);
    return s;
  };
  return { sockets, fakeTimers, advance, socket, now: () => clock };
}

const session = { host: "http://localhost:8798", username: "Ana", token: "token-ana" } as never;

await test("al conectar se une con su sesión y repite su presencia cada 20 s", () => {
  const h = harness();
  const seen: Peer[][] = [];
  const conn = connectPresence({ url: "ws://relay.test", room: "r|o/x|k", session, onPeers: (p) => seen.push(p), onEvent: () => undefined, socket: h.socket, now: h.now, timers: h.fakeTimers });
  assert.equal(h.sockets[0]!.url, "ws://relay.test/rooms/r%7Co%2Fx%7Ck");
  h.sockets[0]!.open();
  const joined = JSON.parse(h.sockets[0]!.sent[0]!);
  assert.equal(joined.type, "join");
  assert.deepEqual(joined.auth, { token: "token-ana" });
  assert.equal(joined.userId, "ana");
  conn.setFocus({ item: "n1", doing: "viewing" });
  assert.deepEqual(JSON.parse(h.sockets[0]!.sent.at(-1)!).presence.focus, { item: "n1", doing: "viewing" });
  const before = h.sockets[0]!.sent.length;
  h.advance(PRESENCE_BEAT_MS);
  assert.equal(h.sockets[0]!.sent.length, before + 1);
  assert.equal(JSON.parse(h.sockets[0]!.sent.at(-1)!).type, "presence");
  conn.close();
});

await test("cada pestaña dice qué aparato es, siempre el mismo, y otra pestaña es otro", () => {
  const h = harness();
  const conn = connectPresence({ trackTabs: true, url: "ws://relay.test", room: "r|o/x|k", session, onPeers: () => undefined, onEvent: () => undefined, socket: h.socket, now: h.now, timers: h.fakeTimers });
  h.sockets[0]!.open();
  conn.setFocus({ item: "n1", doing: "viewing" });
  h.advance(PRESENCE_BEAT_MS);
  const devices = h.sockets[0]!.sent.map((m) => JSON.parse(m).presence?.device);
  assert.ok(typeof devices[0] === "string" && devices[0].length > 0);
  assert.deepEqual(new Set(devices).size, 1);
  h.sockets[0]!.drop();
  h.advance(1000);
  h.sockets[1]!.open();
  assert.equal(JSON.parse(h.sockets[1]!.sent[0]!).presence.device, devices[0], "tras un corte sigue siendo el mismo aparato");
  conn.close();
  const released = JSON.parse(h.sockets[1]!.sent.at(-1)!);
  assert.equal(released.type, "presence");
  assert.equal(released.presence.device, devices[0]);
  assert.equal(released.presence.focus, undefined);
  const other = connectPresence({ trackTabs: true, url: "ws://relay.test", room: "r|o/x|k", session, onPeers: () => undefined, onEvent: () => undefined, socket: h.socket, now: h.now, timers: h.fakeTimers });
  h.sockets.at(-1)!.open();
  assert.notEqual(JSON.parse(h.sockets.at(-1)!.sent[0]!).presence.device, devices[0]);
  other.close();
});

await test("cerrar solo una pestaña libera su ayuda y deja a la persona en la otra", () => {
  let peers = applyServerMessage(new Map(), joinOn("bea", "tel", { item: "n1", doing: "writing" }), 100);
  peers = applyServerMessage(peers, joinOn("bea", "pc", { item: "n2", doing: "viewing" }), 101);
  peers = applyServerMessage(peers, joinOn("bea", "tel"), 102);
  const live = livePeers(peers, 102, "ana");
  assert.equal(live.length, 1);
  assert.deepEqual(peersOn(live, "n1"), []);
  assert.deepEqual(presentByItem(live).n2, ["bea"]);
  assert.equal(writingOn(live[0]!, "n1"), false);
});

await test("lo que llega del servidor da la lista de personas, sin quien mira", () => {
  const h = harness();
  let last: Peer[] = [];
  connectPresence({ url: "ws://relay.test", room: "r|o/x|k", session, onPeers: (p) => (last = p), onEvent: () => undefined, socket: h.socket, now: h.now, timers: h.fakeTimers });
  h.sockets[0]!.open();
  h.sockets[0]!.receive(join("bea", "Bea", { item: "n1", doing: "writing" }));
  h.sockets[0]!.receive(join("ana", "Ana"));
  assert.deepEqual(last.map((p) => p.login), ["bea"]);
  h.advance(PEER_STALE_MS + PRESENCE_BEAT_MS);
  assert.deepEqual(last, [], "quien no da señales se va");
});

await test("reconecta tras un corte, cada vez esperando más, y no tras un acceso negado", () => {
  const h = harness();
  connectPresence({ url: "ws://relay.test", room: "r|o/x|k", session, onPeers: () => undefined, onEvent: () => undefined, socket: h.socket, now: h.now, timers: h.fakeTimers });
  h.sockets[0]!.open();
  h.sockets[0]!.drop();
  h.advance(999);
  assert.equal(h.sockets.length, 1);
  h.advance(1);
  assert.equal(h.sockets.length, 2, "a 1 s");
  h.sockets[1]!.drop();
  h.advance(2000);
  assert.equal(h.sockets.length, 3, "a 2 s");
  h.sockets[2]!.receive({ type: "denied", reason: "access" });
  h.sockets[2]!.drop();
  h.advance(60_000);
  assert.equal(h.sockets.length, 3, "tras denied no reintenta");
});

await test("anunciar una respuesta llega a los demás con quién la dio", () => {
  const h = harness();
  const events: unknown[] = [];
  const conn = connectPresence({ url: "ws://relay.test", room: "r|o/x|k", session, onPeers: () => undefined, onEvent: (e) => events.push(e), socket: h.socket, now: h.now, timers: h.fakeTimers });
  h.sockets[0]!.open();
  conn.announce({ type: "taller:answered", item: "n7" });
  assert.deepEqual(JSON.parse(h.sockets[0]!.sent.at(-1)!), { type: "relay", message: { type: "taller:answered", senderId: "ana", payload: { type: "taller:answered", item: "n7" } } });
  h.sockets[0]!.receive({ type: "relay", message: { type: "taller:answered", senderId: "bea", payload: { type: "taller:answered", item: "n2" } } });
  h.sockets[0]!.receive({ type: "relay", message: { type: "ops", senderId: "bea", payload: {} } });
  assert.deepEqual(events, [{ type: "taller:answered", item: "n2", by: "bea" }]);
  conn.close();
  assert.ok(h.sockets[0]!.closed);
  h.advance(60_000);
  assert.equal(h.sockets.length, 1, "cerrar a propósito no reconecta");
});

await test("algo dicho en la conversación de un versículo llega a los demás; un tipo desconocido no", () => {
  const h = harness();
  const events: unknown[] = [];
  const conn = connectPresence({ url: "ws://relay.test", room: "r|o/x|k", session, onPeers: () => undefined, onEvent: (e) => events.push(e), socket: h.socket, now: h.now, timers: h.fakeTimers });
  h.sockets[0]!.open();
  conn.announce({ type: "taller:talk", item: "al-talk:1:1" });
  assert.deepEqual(JSON.parse(h.sockets[0]!.sent.at(-1)!), { type: "relay", message: { type: "taller:talk", senderId: "ana", payload: { type: "taller:talk", item: "al-talk:1:1" } } });
  h.sockets[0]!.receive({ type: "relay", message: { type: "taller:talk", senderId: "Bea", payload: { type: "taller:talk", item: "al-talk:1:2" } } });
  h.sockets[0]!.receive({ type: "relay", message: { type: "taller:otro", senderId: "bea", payload: { type: "taller:otro", item: "x" } } });
  assert.deepEqual(events, [{ type: "taller:talk", item: "al-talk:1:2", by: "bea" }]);
  conn.close();
});

await test("las cajas de quien alinea llegan a quien mira tal como se mandaron; un mensaje de cajas mal formado no llega", () => {
  const h = harness();
  const events: unknown[] = [];
  const conn = connectPresence({ url: "ws://relay.test", room: "r|o/x|k", session, onPeers: () => undefined, onEvent: (e) => events.push(e), socket: h.socket, now: h.now, timers: h.fakeTimers });
  h.sockets[0]!.open();
  conn.announce({ type: "taller:boxes", item: "al:1:3", sig: "0a1b2c3d", seq: 7, links: "0-1;2-3.4" });
  assert.deepEqual(JSON.parse(h.sockets[0]!.sent.at(-1)!), {
    type: "relay",
    message: { type: "taller:boxes", senderId: "ana", payload: { type: "taller:boxes", item: "al:1:3", sig: "0a1b2c3d", seq: 7, links: "0-1;2-3.4" } },
  });
  h.sockets[0]!.receive({ type: "relay", message: { type: "taller:boxes", senderId: "Bea", payload: { type: "taller:boxes", item: "al:1:4", sig: "ff", seq: 9, links: "1-0" } } });
  h.sockets[0]!.receive({ type: "relay", message: { type: "taller:boxes", senderId: "bea", payload: { item: "al:1:4", sig: "ff", seq: 10, big: true } } });
  h.sockets[0]!.receive({ type: "relay", message: { type: "taller:boxes", senderId: "bea", payload: { item: "al:1:4", sig: "ff", seq: "11", links: "1-0" } } });
  h.sockets[0]!.receive({ type: "relay", message: { type: "taller:boxes", senderId: "bea", payload: { item: "al:1:4", sig: "ff", seq: 12 } } });
  assert.deepEqual(events, [
    { type: "taller:boxes", item: "al:1:4", sig: "ff", seq: 9, links: "1-0", by: "bea" },
    { type: "taller:boxes", item: "al:1:4", sig: "ff", seq: 10, big: true, by: "bea" },
  ]);
  conn.close();
});

await test("«mirando» es un foco que se reconoce; uno desconocido se toma como sin foco", () => {
  let peers = applyServerMessage(new Map(), join("bea", "Bea", { item: "al:1:3", doing: "watching" }), 1);
  assert.deepEqual(peers.get("bea")?.focus, { item: "al:1:3", doing: "watching" });
  peers = applyServerMessage(peers, { type: "peer-join", peer: { userId: "carla", displayName: "Carla", color: "", lastSeen: 1, focus: { item: "al:1:3", doing: "dancing" } } }, 1);
  assert.equal(peers.get("carla")?.focus, undefined);
});

await test("quien pierde la señal desaparece a los 55 s como mucho de su última señal", () => {
  const h = harness();
  let last: Peer[] = [];
  connectPresence({ url: "ws://relay.test", room: "r|o/x|k", session, onPeers: (p) => (last = p), onEvent: () => undefined, socket: h.socket, now: h.now, timers: h.fakeTimers });
  h.sockets[0]!.open();
  h.sockets[0]!.receive(join("bea", "Bea"));
  h.advance(45_000);
  assert.deepEqual(last.map((p) => p.login), ["bea"], "todavía cuenta");
  h.advance(10_000);
  assert.deepEqual(last, [], "a los 55 s ya no");
});

await test("al volver a unirse tras un corte avisa para leer otra vez las respuestas", () => {
  const h = harness();
  let rejoined = 0;
  connectPresence({ url: "ws://relay.test", room: "r|o/x|k", session, onPeers: () => undefined, onEvent: () => undefined, onRejoin: () => rejoined++, socket: h.socket, now: h.now, timers: h.fakeTimers });
  h.sockets[0]!.open();
  h.sockets[0]!.receive({ type: "joined", userId: "ana" });
  assert.equal(rejoined, 0, "la primera vez no");
  h.sockets[0]!.drop();
  h.advance(1000);
  h.sockets[1]!.open();
  h.sockets[1]!.receive({ type: "joined", userId: "ana" });
  assert.equal(rejoined, 1);
});

await test("si el servidor nunca acepta la unión, deja de intentar tras 8 cortes", () => {
  const h = harness();
  connectPresence({ url: "ws://relay.test", room: "r|o/x|k", session, onPeers: () => undefined, onEvent: () => undefined, socket: h.socket, now: h.now, timers: h.fakeTimers });
  for (let i = 0; i < 20; i++) {
    const socket = h.sockets.at(-1)!;
    socket.open();
    socket.drop();
    h.advance(60_000);
  }
  assert.equal(h.sockets.length, 8);
});

await test("una unión aceptada vuelve a empezar la cuenta y la espera", () => {
  const h = harness();
  connectPresence({ url: "ws://relay.test", room: "r|o/x|k", session, onPeers: () => undefined, onEvent: () => undefined, socket: h.socket, now: h.now, timers: h.fakeTimers });
  for (let i = 0; i < 5; i++) {
    h.sockets.at(-1)!.open();
    h.sockets.at(-1)!.drop();
    h.advance(60_000);
  }
  h.sockets.at(-1)!.open();
  h.sockets.at(-1)!.receive({ type: "joined", userId: "ana" });
  h.sockets.at(-1)!.drop();
  const count = h.sockets.length;
  h.advance(1000);
  assert.equal(h.sockets.length, count + 1, "a 1 s otra vez");
  for (let i = 0; i < 6; i++) {
    h.sockets.at(-1)!.open();
    h.sockets.at(-1)!.drop();
    h.advance(60_000);
  }
  assert.ok(h.sockets.length > count + 5, "la cuenta empezó de nuevo");
});

await test("al volver a la pestaña reconecta enseguida; tras un acceso negado, no", () => {
  const h = harness();
  const conn = connectPresence({ url: "ws://relay.test", room: "r|o/x|k", session, onPeers: () => undefined, onEvent: () => undefined, socket: h.socket, now: h.now, timers: h.fakeTimers });
  for (let i = 0; i < 10; i++) {
    h.sockets.at(-1)!.open();
    h.sockets.at(-1)!.drop();
    h.advance(60_000);
  }
  const stopped = h.sockets.length;
  conn.refresh();
  h.advance(0);
  assert.equal(h.sockets.length, stopped + 1, "un intento nuevo");
  h.sockets.at(-1)!.open();
  h.sockets.at(-1)!.receive({ type: "denied", reason: "auth" });
  h.sockets.at(-1)!.drop();
  conn.refresh();
  h.advance(60_000);
  assert.equal(h.sockets.length, stopped + 1, "negado, no insiste");
});

/** Lets the promises a test resolved run their continuations. */
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
type JoinTokenResult = Awaited<ReturnType<NonNullable<Parameters<typeof connectPresence>[0]["getToken"]>>>;
const withToken = (h: ReturnType<typeof harness>, getToken: () => Promise<JoinTokenResult>, extra: { onSessionExpired?: (seal: string) => void } = {}) =>
  connectPresence({ url: "ws://relay.test", room: "r|o/x|k", session, onPeers: () => undefined, onEvent: () => undefined, socket: h.socket, now: h.now, timers: h.fakeTimers, getToken, ...extra });

await test("pide el token antes de abrir y se une con el vigente", async () => {
  const h = harness();
  let resolve!: (t: JoinTokenResult) => void;
  withToken(h, () => new Promise((r) => (resolve = r)));
  assert.equal(h.sockets.length, 0, "no abre mientras espera el token");
  resolve({ kind: "ok", token: "nuevo" });
  await settle();
  assert.equal(h.sockets.length, 1);
  h.sockets[0]!.open();
  assert.deepEqual(JSON.parse(h.sockets[0]!.sent[0]!).auth, { token: "nuevo" });
});

await test("cada reconexión vuelve a pedir el token", async () => {
  const h = harness();
  let calls = 0;
  withToken(h, async () => ({ kind: "ok", token: `t${++calls}` }));
  await settle();
  h.sockets[0]!.open();
  h.sockets[0]!.drop();
  h.advance(1000);
  await settle();
  assert.equal(calls, 2);
  assert.equal(h.sockets.length, 2);
  h.sockets[1]!.open();
  assert.deepEqual(JSON.parse(h.sockets[1]!.sent[0]!).auth, { token: "t2" });
});

await test("un fallo pasajero cuenta como intento y reintenta con la espera", async () => {
  const h = harness();
  const answers: JoinTokenResult[] = [{ kind: "transient" }, { kind: "transient" }, { kind: "ok", token: "t" }];
  let calls = 0;
  withToken(h, async () => answers[calls++]!);
  await settle();
  assert.equal(h.sockets.length, 0, "sin token no hay socket");
  h.advance(999);
  await settle();
  assert.equal(calls, 1, "antes de 1 s no pide de nuevo");
  h.advance(1);
  await settle();
  assert.equal(calls, 2, "a 1 s pide de nuevo");
  h.advance(1999);
  await settle();
  assert.equal(calls, 2);
  h.advance(1);
  await settle();
  assert.equal(calls, 3, "la espera crece: a 2 s");
  assert.equal(h.sockets.length, 1);
});

await test("ocho fallos pasajeros seguidos dejan descansar, y volver a la pestaña lo reanima", async () => {
  const h = harness();
  let calls = 0;
  const conn = withToken(h, async () => {
    calls++;
    return { kind: "transient" };
  });
  for (let i = 0; i < 20; i++) {
    await settle();
    h.advance(60_000);
  }
  await settle();
  assert.equal(calls, 8);
  conn.refresh();
  h.advance(0);
  await settle();
  assert.equal(calls, 9, "un intento nuevo");
});

await test("un fallo definitivo avisa y deja de intentar", async () => {
  const h = harness();
  const expired: string[] = [];
  const conn = withToken(h, async () => ({ kind: "definitive", seal: "s" }), { onSessionExpired: (seal) => expired.push(seal) });
  await settle();
  assert.deepEqual(expired, ["s"]);
  conn.refresh();
  h.advance(60_000);
  await settle();
  assert.equal(h.sockets.length, 0);
  assert.deepEqual(expired, ["s"], "avisa una sola vez");
});

await test("una sesión que ya no existe deja de intentar sin avisar", async () => {
  const h = harness();
  const expired: string[] = [];
  const conn = withToken(h, async () => ({ kind: "gone" }), { onSessionExpired: (seal) => expired.push(seal) });
  await settle();
  conn.refresh();
  h.advance(60_000);
  await settle();
  assert.equal(h.sockets.length, 0);
  assert.deepEqual(expired, []);
});

await test("un token que falla de golpe cuenta como fallo pasajero", async () => {
  const h = harness();
  let calls = 0;
  withToken(h, async () => {
    calls++;
    throw new Error("sin red");
  });
  await settle();
  h.advance(1000);
  await settle();
  assert.equal(calls, 2);
  assert.equal(h.sockets.length, 0);
});

await test("refresh mientras espera el token no abre un segundo socket", async () => {
  const h = harness();
  const pending: ((t: JoinTokenResult) => void)[] = [];
  const conn = withToken(h, () => new Promise((r) => pending.push(r)));
  conn.refresh();
  h.advance(0);
  await settle();
  assert.equal(pending.length, 1, "no pide otro token");
  pending[0]!({ kind: "ok", token: "t" });
  await settle();
  assert.equal(h.sockets.length, 1);
});

await test("close mientras espera el token no abre ninguno", async () => {
  const h = harness();
  let resolve!: (t: JoinTokenResult) => void;
  const conn = withToken(h, () => new Promise((r) => (resolve = r)));
  conn.close();
  resolve({ kind: "ok", token: "t" });
  await settle();
  h.advance(60_000);
  await settle();
  assert.equal(h.sockets.length, 0);
});

await test("close mientras espera un token definitivo no avisa de una sesión que ya se cerró", async () => {
  const h = harness();
  const expired: string[] = [];
  let resolve!: (t: JoinTokenResult) => void;
  const conn = withToken(h, () => new Promise((r) => (resolve = r)), { onSessionExpired: (seal) => expired.push(seal) });
  conn.close();
  resolve({ kind: "definitive", seal: "s" });
  await settle();
  assert.deepEqual(expired, []);
});

console.log(`\nverify-presence: ${passed} checks passed.`);
