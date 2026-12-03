/** Coming back to a review of helps: which ones have something asked, which are gone through, and how the whole stands. */
import assert from "node:assert/strict";
import { askedGroup, reviewTally, shownEntries } from "../src/domain/helpReviewGroups";
import type { HelpEntry } from "../src/domain/helpTexts";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const entry = (id: string): HelpEntry => ({ id, kind: "help", ref: "1:10", label: id });
const entries = ["intro", "a", "b", "c", "d", "e"].map(entry);

test("las notas con un comentario abierto forman el grupo, en el orden del borrador", () => {
  const group = askedGroup(entries, new Set(["d", "b"]), new Set());
  assert.deepEqual(group.ids, ["b", "d"]);
  assert.equal(group.alsoChanged.size, 0);
});

test("en la segunda vuelta entran también las que el autor cambió, y se dice cuáles cambiaron sin pedido", () => {
  const group = askedGroup(entries, new Set(["b"]), new Set(["b", "e"]));
  assert.deepEqual(group.ids, ["b", "e"]);
  assert.deepEqual([...group.alsoChanged], ["e"], "b se pidió; e cambió sin que se pidiera");
});

test("una nota cuyo comentario se dio por resuelto sigue en el grupo durante la visita", () => {
  const group = askedGroup(entries, new Set(), new Set(), new Set(["c"]));
  assert.deepEqual(group.ids, ["c"]);
  assert.equal(group.alsoChanged.has("c"), false);
});

test("con el grupo elegido se recorre solo el grupo; sin grupo o sin elegirlo, todas", () => {
  const group = askedGroup(entries, new Set(["a", "e"]), new Set());
  assert.deepEqual(shownEntries(entries, group, true).map((row) => row.id), ["a", "e"]);
  assert.equal(shownEntries(entries, group, false).length, entries.length);
  assert.equal(shownEntries(entries, askedGroup(entries, new Set(), new Set()), true).length, entries.length, "un grupo vacío no deja la pantalla sin notas");
});

test("el resumen cuenta toda la revisión: revisadas sin nada, con cambios pedidos y sin ver", () => {
  const tally = reviewTally(entries, ["b", "d"], new Set(["intro", "a", "b"]));
  assert.deepEqual(tally, { total: 6, asked: 2, fine: 2, unseen: ["c", "e"] });
});

test("una nota con cambios pedidos no cuenta como sin ver aunque no se haya abierto", () => {
  const tally = reviewTally(entries, ["e"], new Set(["intro", "a", "b", "c", "d"]));
  assert.deepEqual(tally.unseen, []);
  assert.equal(tally.fine + tally.asked, tally.total);
});

test("un comentario sobre algo que ya no está entre las notas no se cuenta", () => {
  const tally = reviewTally(entries, ["gone"], new Set(entries.map((row) => row.id)));
  assert.equal(tally.asked, 0);
  assert.equal(tally.fine, 6);
});

console.log(`\nverify-help-review-groups: ${passed} checks passed.`);
