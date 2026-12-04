/**
 * Disagreements (Abel, 3 December): a point without agreement stays with the team to change their answers; once the
 * step's open time passes after its last answer, with everybody seated having answered, it goes to whoever gives the
 * team's final decision (coordinators and personas habilitadas), who are told once.
 */
import assert from "node:assert/strict";
import { toCoordinationAt, withCoordination, type OpenWindow } from "../src/domain/openWindow";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const H = 3_600_000;
const t0 = Date.parse("2026-12-01T10:00:00Z");
const at = (hours: number) => new Date(t0 + hours * H).toISOString();
const window = (now: number, seated = ["ana", "bea"]): OpenWindow => ({ hours: 72, seated, now: t0 + now * H });
const answers = [
  { reviewer: "ana", timestamp: at(0) },
  { reviewer: "Bea", timestamp: at(5) },
];

test("sin acuerdo y todos respondieron: pasa a la coordinación 72 h después de la última respuesta", () => {
  assert.equal(toCoordinationAt({ state: "disputed", answers, window: window(10) }), at(77));
  assert.equal(withCoordination({ state: "disputed", answers, window: window(76) }), false);
  assert.equal(withCoordination({ state: "disputed", answers, window: window(77) }), true);
});

test("también un punto sin objeción que no llegó al mínimo («pending») cuando todos respondieron", () => {
  assert.equal(withCoordination({ state: "pending", answers, window: window(80) }), true);
});

test("cambiar una respuesta vuelve a dar el tiempo", () => {
  const changed = [answers[0]!, { reviewer: "bea", timestamp: at(70) }];
  assert.equal(withCoordination({ state: "disputed", answers: changed, window: window(80) }), false);
  assert.equal(toCoordinationAt({ state: "disputed", answers: changed, window: window(80) }), at(142));
});

test("con una objeción, pasa aunque falte alguien sentado: una ausencia no retiene un desacuerdo", () => {
  assert.equal(withCoordination({ state: "disputed", answers, window: window(80, ["ana", "bea", "carla"]) }), true);
});

test("sin objeción y sin el mínimo, mientras falte alguien sentado no pasa: está sin terminar", () => {
  assert.equal(toCoordinationAt({ state: "pending", answers, window: window(200, ["ana", "bea", "carla"]) }), undefined);
});

test("acordado, decidido, sin respuestas o sin tiempo abierto: nunca pasa", () => {
  assert.equal(toCoordinationAt({ state: "agreed", answers, window: window(200) }), undefined);
  assert.equal(toCoordinationAt({ state: "disputed", decided: { by: "coord" }, answers, window: window(200) }), undefined);
  assert.equal(toCoordinationAt({ state: "pending", answers: [], window: window(200) }), undefined);
  assert.equal(toCoordinationAt({ state: "disputed", answers, window: undefined }), undefined);
});

test("sin saber quién está sentado: con objeción pasa; sin objeción no, ni en pantalla ni en el aviso", () => {
  assert.equal(withCoordination({ state: "disputed", answers, window: window(100, []) }), true);
  assert.equal(toCoordinationAt({ state: "pending", answers, window: window(100, []) }), undefined);
});

console.log(`verify-coordination: ${passed} checks passed.`);
