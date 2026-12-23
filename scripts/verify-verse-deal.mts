/**
 * «Taller le da el siguiente»: who is given which verse in the shared step of aligning, a reservation that lapses
 * after 24 h, «fuera por unos días», and what each person's card counts. Pure; no Door43.
 */
import assert from "node:assert/strict";
import { RELEASED, TAKE_HOURS, takeNote, verseOwner, verseTake } from "../src/domain/verseTake";
import { AWAY_DAYS, BACK, arrivedAligned, awayId, awayNote, awayUntil, dealNext, dealsVerses, turnsOf, type DealVerse } from "../src/domain/verseDeal";
import type { ReviewDecision } from "../src/domain/reviewRound";
import { tallerConfig } from "../src/config";
import { shippedWorkflows } from "../src/domain/processes";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const HOUR = 3_600_000;
const T0 = Date.parse("2026-12-07T10:00:00Z");
const at = (hours: number) => new Date(T0 + hours * HOUR).toISOString();
const mark = (itemId: string, reviewer: string, hours: number, note?: string): ReviewDecision =>
  ({ itemId, ref: { start: { chapter: 1, verse: 1 } }, sessionId: "1", stageId: "afinacion", status: "approved", reviewer, timestamp: at(hours), ...(note ? { note } : {}) }) as ReviewDecision;
const take = (who: string, hours: number, from = "") => mark("al-take:1:1", who, hours, takeNote(from));

// ---------------------------------------------------------------- the reservation lapses

test("una reserva vale 24 horas: a las 23 sigue siendo de Ana", () => {
  assert.equal(verseOwner([take("ana", 0)], "al-take:1:1", T0 + 23 * HOUR), "ana");
});

test("pasadas 24 horas sin volver a abrirlo, el versículo queda libre", () => {
  assert.equal(TAKE_HOURS, 24);
  assert.equal(verseOwner([take("ana", 0)], "al-take:1:1", T0 + 25 * HOUR), "");
});

test("sin reloj, como antes: la reserva no caduca (las pruebas y pantallas viejas no cambian)", () => {
  assert.equal(verseOwner([take("ana", 0)], "al-take:1:1"), "ana");
});

test("volver a dárselo renueva la reserva: cuenta desde la última vez", () => {
  const got = verseTake([take("ana", 0), take("ana", 20, "ana")], "al-take:1:1", T0 + 30 * HOUR);
  assert.equal(got.owner, "ana");
  assert.equal(got.since, T0 + 20 * HOUR);
});

test("tras caducar, Bea lo toma aunque su pantalla todavía dijera que era de Ana", () => {
  assert.equal(verseOwner([take("ana", 0), take("bea", 30, "ana")], "al-take:1:1", T0 + 31 * HOUR), "bea");
});

test("tras caducar, dos que lo toman casi a la vez: se queda la primera", () => {
  assert.equal(verseOwner([take("ana", 0), take("bea", 30, "ana"), take("carla", 30.01, "ana")], "al-take:1:1", T0 + 31 * HOUR), "bea");
});

test("antes de caducar, tomarlo sin saber de quién era no vale", () => {
  assert.equal(verseOwner([take("ana", 0), take("bea", 2, "")], "al-take:1:1", T0 + 3 * HOUR), "ana");
});

test("soltarlo lo deja libre", () => {
  assert.equal(verseOwner([take("ana", 0), mark("al-take:1:1", "ana", 1, RELEASED)], "al-take:1:1", T0 + 2 * HOUR), "");
});

// ---------------------------------------------------------------- who is given what

const verse = (over: Partial<DealVerse> = {}): DealVerse => ({ done: false, agreed: false, owner: "", lastTaker: "", authors: [], answeredBy: () => false, ...over });

test("tres personas entran a la vez a un capítulo sin empezar: cada una recibe un versículo distinto", () => {
  const verses = [verse(), verse(), verse(), verse()];
  const given: number[] = [];
  for (const me of ["ana", "bea", "carla"]) {
    const dealt = dealNext({ verses, me });
    assert.ok("index" in dealt);
    assert.equal(dealt.kind, "align");
    given.push(dealt.index);
    // Given is taken: the next person sees it reserved.
    verses[dealt.index] = { ...verses[dealt.index]!, owner: me, lastTaker: me };
  }
  assert.deepEqual(given, [0, 1, 2]);
});

test("primero su versículo a medio alinear, aunque haya otros para revisar (Abel, 7-12)", () => {
  const verses = [verse({ done: true, authors: ["bea"] }), verse({ owner: "ana", lastTaker: "ana" })];
  assert.deepEqual(dealNext({ verses, me: "ana" }), { index: 1, kind: "resume" });
});

test("sin nada suyo empezado, primero revisar lo que terminó otra persona; después alinear", () => {
  const verses = [verse(), verse({ done: true, authors: ["bea"] })];
  assert.deepEqual(dealNext({ verses, me: "ana" }), { index: 1, kind: "review" });
});

test("nadie revisa lo que alineó: a Ana no le llega su versículo terminado", () => {
  const verses = [verse({ done: true, authors: ["ana"], owner: "ana" }), verse()];
  assert.deepEqual(dealNext({ verses, me: "ana" }), { index: 1, kind: "align" });
});

test("lo que ya respondió no vuelve a llegarle", () => {
  const verses = [verse({ done: true, authors: ["bea"], answeredBy: (l) => l === "ana" })];
  assert.deepEqual(dealNext({ verses, me: "ana" }), { reason: "nothing" });
});

test("un versículo reservado por otra persona no se da", () => {
  const verses = [verse({ owner: "bea", lastTaker: "bea" }), verse()];
  assert.deepEqual(dealNext({ verses, me: "ana" }), { index: 1, kind: "align" });
});

test("un versículo que se conversa en equipo no se da para alinear", () => {
  assert.deepEqual(dealNext({ verses: [verse({ inTalk: true }), verse()], me: "ana" }), { index: 1, kind: "align" });
});

test("la corrección pendiente pausa incluso una reserva, permite responder y luego reanudar", () => {
  const paused = verse({ owner: "ana", inTalk: true, asks: login => login === "bea" });
  const verses = [paused, verse()];
  const turns = turnsOf(verses, ["ana", "bea"]);
  assert.equal(turns.turns.ana!.own, 0);
  assert.equal(turns.turns.bea!.review, 1);
  assert.equal(turns.free, 1);
  assert.deepEqual(dealNext({ verses: [verse({ done: true, agreed: true, inTalk: true })], me: "ana" }), { reason: "nothing" });
  assert.deepEqual(dealNext({ verses, me: "ana" }), { index: 1, kind: "align" });
  assert.deepEqual(dealNext({ verses, me: "bea" }), { index: 0, kind: "review" });
  assert.deepEqual(dealNext({ verses: [verse({ owner: "ana" }), verse()], me: "ana" }), { index: 0, kind: "resume" });
});

test("entre los libres, primero el que la persona tenía antes (su reserva caducó)", () => {
  const verses = [verse(), verse({ lastTaker: "ana" })];
  assert.deepEqual(dealNext({ verses, me: "ana" }), { index: 1, kind: "align" });
});

test("vuelve tras unos días: su versículo a medias va antes que revisar, aunque su reserva caducó", () => {
  const verses = [verse({ done: true, authors: ["bea"] }), verse({ lastTaker: "ana" })];
  assert.deepEqual(dealNext({ verses, me: "ana" }), { index: 1, kind: "align" });
});

test("una corrección del texto que le pide su respuesta cuenta como revisión", () => {
  const verses = [verse(), verse({ asks: (l) => l === "ana" })];
  assert.deepEqual(dealNext({ verses, me: "ana" }), { index: 1, kind: "review" });
});

test("si perdió un versículo por segundos, se intenta con el siguiente", () => {
  assert.deepEqual(dealNext({ verses: [verse(), verse()], me: "ana", skip: new Set([0]) }), { index: 1, kind: "align" });
});

test("nada por ahora, y capítulo listo, son dos respuestas distintas", () => {
  assert.deepEqual(dealNext({ verses: [verse({ owner: "bea" })], me: "ana" }), { reason: "nothing" });
  assert.deepEqual(dealNext({ verses: [verse({ done: true, agreed: true, authors: ["bea"] })], me: "ana" }), { reason: "chapterDone" });
});

test("a quien está fuera no se le da nada", () => {
  assert.deepEqual(dealNext({ verses: [verse()], me: "ana", away: true }), { reason: "away" });
});

// ---------------------------------------------------------------- «fuera por unos días»

const isCoord = (w: string) => w === "coord";

test("la coordinación pone a Bea fuera una semana: vale hasta esa fecha", () => {
  assert.deepEqual(AWAY_DAYS, [3, 7, 14]);
  const until = new Date(T0 + 7 * 24 * HOUR);
  const marks = [mark(awayId("Bea"), "coord", 0, awayNote(until))];
  assert.equal(awayUntil(marks, "bea", T0 + HOUR, isCoord)?.getTime(), until.getTime());
  assert.equal(awayUntil(marks, "bea", T0 + 8 * 24 * HOUR, isCoord), undefined);
});

test("una marca de quien no coordina no cuenta", () => {
  assert.equal(awayUntil([mark(awayId("bea"), "carla", 0, awayNote(new Date(T0 + 72 * HOUR)))], "bea", T0 + HOUR, isCoord), undefined);
});

test("Bea dice «Ya estoy de vuelta»: deja de estar fuera", () => {
  const marks = [mark(awayId("bea"), "coord", 0, awayNote(new Date(T0 + 72 * HOUR))), mark(awayId("bea"), "bea", 1, BACK)];
  assert.equal(awayUntil(marks, "bea", T0 + 2 * HOUR, isCoord), undefined);
});

// ---------------------------------------------------------------- the card

test("la tarjeta de cada persona: qué le toca revisar, lo suyo a medias, y cuántos quedan libres", () => {
  const verses = [
    verse({ done: true, authors: ["ana"], owner: "ana" }),
    verse({ owner: "bea", lastTaker: "bea" }),
    verse(),
    verse(),
  ];
  assert.deepEqual(turnsOf(verses, ["Ana", "bea", "carla"]), {
    free: 2,
    turns: { ana: { review: 0, own: 0 }, bea: { review: 1, own: 1 }, carla: { review: 1, own: 0 } },
  });
});

// ---------------------------------------------------------------- which step

test("el paso compartido de alinear de los paquetes reparte versículos; los demás pasos, no", () => {
  const steps = shippedWorkflows(tallerConfig.processes).flatMap((w) => w.tasks.flatMap((t) => t.steps ?? []));
  const dealt = steps.filter((s) => dealsVerses(s));
  assert.ok(dealt.length >= 2, "TPL and TPS aligning");
  assert.ok(dealt.every((s) => s.claimMode === "pool" && s.closing === "consensus"));
  assert.ok(steps.some((s) => s.closing === "consensus" && !dealsVerses(s)), "a shared step of another tool is not dealt");
});

// ---------------------------------------------------------------- a verse that came aligned (#268)

const came = { complete: true, everDone: false, worked: false, accepted: false, inQuestion: false, owner: "" };

test("un versículo con todas sus palabras alineadas que nadie tocó en Taller ya viene alineado", () => {
  assert.equal(arrivedAligned(came), true);
});

test("no viene alineado si le faltan palabras (una corrección del borrador trae palabras nuevas sin alinear)", () => {
  assert.equal(arrivedAligned({ ...came, complete: false }), false);
});

test("no viene alineado si alguien lo terminó alguna vez en Taller, aunque sea sobre otra versión", () => {
  assert.equal(arrivedAligned({ ...came, everDone: true }), false);
});

test("no viene alineado si alguien guardó alineación en él desde Taller, aunque no tocara «Terminé» y su reserva caducara", () => {
  assert.equal(arrivedAligned({ ...came, worked: true }), false);
});

test("no viene alineado si la versión de ahora la dejó una propuesta aceptada (esa tiene autora)", () => {
  assert.equal(arrivedAligned({ ...came, accepted: true }), false);
});

test("no viene alineado mientras el equipo pide realinearlo o se corrige su borrador", () => {
  assert.equal(arrivedAligned({ ...came, inQuestion: true }), false);
});

test("no viene alineado mientras alguien lo tiene reservado: lo está alineando", () => {
  assert.equal(arrivedAligned({ ...came, owner: "ana" }), false);
});

test("lo que ya viene alineado se da a las tres a la vez para comprobar: cada «Sí» es de una persona distinta", () => {
  const verses = [verse({ done: true, arrived: true }), verse({ done: true, arrived: true })];
  for (const me of ["ana", "bea", "carla"]) assert.deepEqual(dealNext({ verses, me }), { index: 0, kind: "review" });
});

test("quien ya dijo «Sí» a un versículo que llegó alineado recibe el siguiente", () => {
  const verses = [verse({ done: true, arrived: true, answeredBy: (l) => l === "ana" }), verse({ done: true, arrived: true })];
  assert.deepEqual(dealNext({ verses, me: "ana" }), { index: 1, kind: "review" });
  assert.deepEqual(dealNext({ verses, me: "bea" }), { index: 0, kind: "review" });
});

test("la tarjeta cuenta aparte lo que hay que comprobar y lo que hay que revisar", () => {
  const verses = [
    verse({ done: true, arrived: true }),
    verse({ done: true, arrived: true, answeredBy: (l) => l === "bea" }),
    verse({ done: true, authors: ["carla"] }),
    verse(),
  ];
  assert.deepEqual(turnsOf(verses, ["ana", "bea", "carla"]), {
    free: 1,
    turns: { ana: { review: 1, own: 0, check: 2 }, bea: { review: 1, own: 0, check: 1 }, carla: { review: 0, own: 0, check: 2 } },
  });
});

// ---------------------------------------------------------------- the conversation in the verse (entrega 4)

test("una conversación que espera a Ana se le da antes que cualquier otro, incluso su versículo a medias", () => {
  const verses = [verse({ owner: "ana" }), verse({ done: true, authors: ["bea"] }), verse({ done: true, authors: ["ana"], inTalk: true, talk: (l) => l === "ana" })];
  assert.deepEqual(dealNext({ verses, me: "ana" }), { index: 2, kind: "talk" });
});

test("#274: un versículo en conversación no se le da a quien la conversación no espera", () => {
  const verses = [verse({ done: true, authors: ["ana"], inTalk: true, talk: (l) => l === "ana" }), verse()];
  assert.deepEqual(dealNext({ verses, me: "carla" }), { index: 1, kind: "align" });
  const arrived = [verse({ done: true, arrived: true, inTalk: true, talk: () => false })];
  assert.deepEqual(dealNext({ verses: arrived, me: "carla" }), { reason: "nothing" });
});

test("la tarjeta cuenta las conversaciones que esperan a cada quien, y no las cuenta como revisión", () => {
  const verses = [verse({ done: true, authors: ["ana"], inTalk: true, talk: (l) => l === "ana" })];
  assert.deepEqual(turnsOf(verses, ["ana", "bea"]), { free: 0, turns: { ana: { review: 0, own: 0, talk: 1 }, bea: { review: 0, own: 0 } } });
});

// ---------------------------------------------------------------- a correction past its time (#260)

test("una corrección vencida sin 3 de acuerdo se le da a quien coordina después de una conversación, antes que lo suyo", () => {
  const verses = [verse({ owner: "ana" }), verse({ done: true, authors: ["bea"], fix: (l) => l === "ana" }), verse({ done: true, authors: ["bea"], inTalk: true, talk: (l) => l === "ana" })];
  assert.deepEqual(dealNext({ verses, me: "ana" }), { index: 2, kind: "talk" });
  assert.deepEqual(dealNext({ verses: verses.slice(0, 2), me: "ana" }), { index: 1, kind: "fix" });
});

test("la tarjeta cuenta las correcciones vencidas de quien coordina, aunque no esté sentada", () => {
  const verses = [verse({ done: true, authors: ["bea"], fix: (l) => l === "dani" })];
  assert.deepEqual(turnsOf(verses, ["bea"], ["dani"]).turns, { bea: { review: 0, own: 0 }, dani: { review: 0, own: 0, fix: 1 } });
  assert.deepEqual(turnsOf(verses, ["bea"], ["eli"]).turns, { bea: { review: 0, own: 0 } }, "sin nada que le espere, no tiene fila");
});

console.log(`\n${passed} pruebas pasaron`);
