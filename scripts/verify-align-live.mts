/**
 * «Trabajar juntos en línea» (alinear entrega 6): the boxes sent live to whoever watches, who is here and doing what,
 * and the messages left from watching. Pure; no Door43, no relay server.
 */
import assert from "node:assert/strict";
import type { AlignmentGroup } from "@usfm-tools/types";
import {
  LIVE_MAX_BYTES,
  aligningNow,
  changedBoxes,
  decodeLiveLinks,
  encodeLiveLinks,
  liveBoxesMessage,
  liveSignature,
  namesLine,
  peerDoing,
  readLiveBoxes,
  sayId,
  sayingsFor,
  verseOfItem,
  watchersOf,
  type LiveOriginalWord,
  type LiveWord,
} from "../src/domain/alignLive";
import type { Peer } from "../src/domain/presence";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const words = (text: string): LiveWord[] => {
  const seen = new Map<string, number>();
  const list = text.split(" ").map((surface) => {
    const occurrence = (seen.get(surface) ?? 0) + 1;
    seen.set(surface, occurrence);
    return { surface, occurrence, occurrences: 0 };
  });
  return list.map((w) => ({ ...w, occurrences: seen.get(w.surface)! }));
};
const orig = (text: string): LiveOriginalWord[] => words(text).map((w, i) => ({ ...w, strong: `G${1000 + i}`, lemma: w.surface }));

// Tito 1:4, short.
const original = orig("Τίτῳ γνησίῳ τέκνῳ κατὰ κοινὴν πίστιν");
const draft = words("a Tito , verdadero hijo conforme a nuestra fe común");
const src = (i: number) => ({ strong: original[i]!.strong, lemma: original[i]!.lemma, content: original[i]!.surface, occurrence: original[i]!.occurrence, occurrences: original[i]!.occurrences });
const tgt = (i: number) => ({ word: draft[i]!.surface, occurrence: draft[i]!.occurrence, occurrences: draft[i]!.occurrences });
const group = (s: number[], t: number[]): AlignmentGroup => ({ sources: s.map(src), targets: t.map(tgt) });

test("las cajas viajan como índices y vuelven iguales sobre la misma copia del versículo", () => {
  const groups = [group([0], [0, 1]), group([1], [3]), group([4], [7, 9]), group([3], [5, 6])];
  const links = encodeLiveLinks(groups, original, draft);
  assert.equal(links, "0-0.1;1-3;4-7.9;3-5.6");
  assert.deepEqual(decodeLiveLinks(links, original, draft), groups);
});

test("la segunda «a» del borrador es otra palabra que la primera", () => {
  const links = encodeLiveLinks([group([3], [6])], original, draft);
  assert.equal(links, "3-6");
  assert.equal(decodeLiveLinks(links, original, draft)![0]!.targets[0]!.occurrence, 2);
});

test("una caja unida sin palabras del borrador también viaja", () => {
  const links = encodeLiveLinks([group([4, 5], [])], original, draft);
  assert.equal(links, "4.5-");
  assert.deepEqual(decodeLiveLinks(links, original, draft), [group([4, 5], [])]);
});

test("sin cajas no viaja nada, y vuelve sin cajas", () => {
  assert.equal(encodeLiveLinks([], original, draft), "");
  assert.deepEqual(decodeLiveLinks("", original, draft), []);
});

test("una palabra que no está en el versículo se deja fuera al mandar", () => {
  const stranger: AlignmentGroup = { sources: [src(1)], targets: [{ word: "fiel", occurrence: 1, occurrences: 1 }] };
  assert.equal(encodeLiveLinks([stranger], original, draft), "1-");
});

test("un mensaje con índices fuera del versículo, repetidos o mal escritos no se dibuja", () => {
  for (const bad of ["9-0", "0-99", "0-1;0-2", "0-1;1-1", "x-1", "0-1-2", "-1", "0.-1", "1e2-0", " 0-1"]) {
    assert.equal(decodeLiveLinks(bad, original, draft), null, bad);
  }
});

test("la firma cambia si cambia una palabra del borrador o el número de palabras del original", () => {
  const a = liveSignature(draft, original);
  assert.match(a, /^[0-9a-f]{8}$/);
  assert.equal(liveSignature(words("a Tito , verdadero hijo conforme a nuestra fe común"), original), a);
  assert.notEqual(liveSignature(words("a Tito , fiel hijo conforme a nuestra fe común"), original), a);
  assert.notEqual(liveSignature(draft, original.slice(1)), a);
});

test("un versículo hebreo largo cabe en el servidor (menos de 4096 bytes)", () => {
  const o = orig(Array.from({ length: 60 }, (_, i) => `וְהַ${i}`).join(" "));
  const d = words(Array.from({ length: 110 }, (_, i) => `palabra${i}`).join(" "));
  const groups: AlignmentGroup[] = o.map((_, i) => ({
    sources: [{ strong: o[i]!.strong, lemma: o[i]!.lemma, content: o[i]!.surface, occurrence: 1, occurrences: 1 }],
    targets: [d[i]!, d[i + 50]!].filter(Boolean).map((w) => ({ word: w.surface, occurrence: 1, occurrences: 1 })),
  }));
  const msg = liveBoxesMessage({ item: "al:1:1", sig: liveSignature(d, o), seq: Date.now(), links: encodeLiveLinks(groups, o, d), sender: "ana" });
  assert.ok(msg.links && msg.links.length > 100);
  assert.equal(msg.big, undefined);
});

test("lo que no cabe va sin cajas, marcado como grande", () => {
  const msg = liveBoxesMessage({ item: "al:1:1", sig: "00000000", seq: 1, links: "0-1;".repeat(1500), sender: "ana" });
  assert.equal(msg.big, true);
  assert.equal(msg.links, undefined);
  assert.ok(JSON.stringify(msg).length < LIVE_MAX_BYTES);
});

test("al recibir, solo se acepta un mensaje de cajas bien formado", () => {
  assert.deepEqual(readLiveBoxes({ item: "al:1:3", sig: "ab", seq: 5, links: "0-1" }), { type: "taller:boxes", item: "al:1:3", sig: "ab", seq: 5, links: "0-1" });
  assert.deepEqual(readLiveBoxes({ item: "al:1:3", sig: "ab", seq: 5, big: true }), { type: "taller:boxes", item: "al:1:3", sig: "ab", seq: 5, big: true });
  for (const bad of [null, "x", { item: "al:1:3", sig: "ab", seq: 5 }, { item: 3, sig: "ab", seq: 5, links: "" }, { item: "al:1:3", sig: "ab", seq: Number.NaN, links: "" }]) {
    assert.equal(readLiveBoxes(bad), null);
  }
});

test("las cajas que cambiaron (nuevas o con otras palabras) se marcan; las que quedaron igual o se vaciaron, no", () => {
  const before = [group([0], [0, 1]), group([1], [3])];
  const after = [group([0], [0, 1]), group([1], [3, 4]), group([4], [7, 9])];
  assert.deepEqual([...changedBoxes(before, after, original, draft)].sort(), [1, 4]);
  assert.equal(changedBoxes(null, after, original, draft).size, 0);
  assert.equal(changedBoxes(after, [group([0], [0, 1])], original, draft).size, 0);
});

// ---------------------------------------------------------------- who is here

const peer = (login: string, item?: string, doing?: "viewing" | "writing" | "watching"): Peer => ({ login, name: login, lastSeen: 0, ...(item && doing ? { focus: { item, doing } } : {}) });

test("el versículo de un foco, solo si es de este capítulo", () => {
  assert.equal(verseOfItem("al:1:3", 1), 3);
  assert.equal(verseOfItem("al:2:3", 1), null);
  assert.equal(verseOfItem("al-talk:1:3", 1), null);
  assert.equal(verseOfItem(undefined, 1), null);
});

test("qué hace cada persona: alinea, revisa, mira a quien alinea, o espera", () => {
  const peers = [peer("ana", "al:1:3", "writing"), peer("bea", "al:1:1", "viewing"), peer("carla", "al:1:3", "watching"), peer("dina"), peer("eva", "al:1:5", "watching")];
  assert.deepEqual(peerDoing(peers[0]!, peers, 1), { kind: "aligning", verse: 3 });
  assert.deepEqual(peerDoing(peers[1]!, peers, 1), { kind: "reviewing", verse: 1 });
  assert.deepEqual(peerDoing(peers[2]!, peers, 1), { kind: "watching", verse: 3, whom: "ana" });
  assert.deepEqual(peerDoing(peers[3]!, peers, 1), { kind: "waiting" });
  // Whoever she watched left that verse: she watches the verse, nobody.
  assert.deepEqual(peerDoing(peers[4]!, peers, 1), { kind: "watching", verse: 5, whom: "" });
});

test("quién alinea un versículo ahora (nunca uno mismo) y quién lo mira", () => {
  const peers = [peer("ana", "al:1:3", "writing"), peer("bea", "al:1:3", "watching"), peer("carla", "al:1:3", "watching"), peer("dina", "al:1:4", "viewing")];
  assert.equal(aligningNow(peers, "al:1:3", "bea"), "ana");
  assert.equal(aligningNow(peers, "al:1:3", "ANA"), "");
  assert.equal(aligningNow(peers, "al:1:4", "bea"), "");
  assert.deepEqual(watchersOf(peers, "al:1:3"), ["bea", "carla"]);
  assert.deepEqual(watchersOf(peers, "al:1:4"), []);
});

test("la línea de personas dice una, dos, tres, o dos y cuántas más", () => {
  assert.equal(namesLine(["Ana"]).key, "one");
  assert.deepEqual(namesLine(["Ana", "Bea"]), { key: "two", a: "Ana", b: "Bea", c: "", n: 0 });
  assert.equal(namesLine(["Ana", "Bea", "Carla"]).key, "three");
  assert.deepEqual(namesLine(["Ana", "Bea", "Carla", "Dina"]), { key: "many", a: "Ana", b: "Bea", c: "", n: 2 });
});

// ---------------------------------------------------------------- «Escribirle a…»

test("los mensajes que esperan a quien alinea: después de su último «Terminé», de otros, y con texto", () => {
  const d = (reviewer: string, at: string, note?: string) => ({ itemId: sayId(1, 3), reviewer, timestamp: at, ...(note !== undefined ? { note } : {}) });
  const all = [d("bea", "2026-12-08T10:00:00Z", "antes"), d("bea", "2026-12-08T12:00:00Z", "después"), d("ana", "2026-12-08T12:05:00Z", "mío"), d("carla", "2026-12-08T12:01:00Z", "  "), { ...d("bea", "2026-12-08T12:02:00Z", "otro"), itemId: sayId(1, 4) }];
  const lastDone = Date.parse("2026-12-08T11:00:00Z");
  assert.deepEqual(sayingsFor(all, 1, 3, "Ana", lastDone).map((x) => x.note), ["después"]);
  assert.deepEqual(sayingsFor(all, 1, 3, "ana", 0).map((x) => x.note), ["antes", "después"]);
});

console.log(`\n${passed} pruebas de alinear juntos en línea pasaron`);
