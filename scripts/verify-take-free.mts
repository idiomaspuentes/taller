/**
 * Taking free work (`claimIssue`, «Asignármela» and «Traducir ›» on a free card): read just before, and looked at
 * again in what the write answered. Somebody who took it a moment before keeps it, and nobody ends up holding it with
 * another person.
 */
import assert from "node:assert/strict";
import { AlreadyTakenError, afterTake, beforeTake, isAlreadyTaken } from "../src/domain/takeFree";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

test("libre al volver a leer: se toma", () => {
  assert.deepEqual(beforeTake([], "ana"), { kind: "take" });
});

test("ya es suya (desde otro aparato): no se escribe nada", () => {
  assert.deepEqual(beforeTake(["Ana"], "ana"), { kind: "mine" });
});

test("otra persona la tomó un momento antes: no se escribe, y se dice quién", () => {
  assert.deepEqual(beforeTake(["bea"], "ana"), { kind: "taken", holder: "bea" });
});

test("la escritura responde solo con la persona: es suya", () => {
  assert.deepEqual(afterTake(["ana"], "ana"), { kind: "kept" });
});

test("dos tocaron a la vez: quien ve a otra persona en la respuesta se quita, y deja a las demás", () => {
  assert.deepEqual(afterTake(["bea", "ana"], "ana"), { kind: "stepBack", holder: "bea", rest: ["bea"] });
  // The one who wrote first was answered with only themselves and keeps it, whatever their names: never two.
  assert.deepEqual(afterTake(["ana", "bea"], "bea"), { kind: "stepBack", holder: "ana", rest: ["ana"] });
});

test("el error dice quién la tiene, también si pierde su clase al pasar de un módulo a otro", () => {
  const err = new AlreadyTakenError("bea");
  assert.equal(isAlreadyTaken(err), true);
  assert.equal(err.holder, "bea");
  assert.equal(isAlreadyTaken(Object.assign(new Error("x"), { name: "AlreadyTakenError" })), true);
  assert.equal(isAlreadyTaken(new Error("otra cosa")), false);
});

console.log(`\n${passed} pruebas pasaron`);
