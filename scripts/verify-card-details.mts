/**
 * «Ver detalles» of a card of «Mis tareas» (proposal C, 30 November): the status line left the face of the card and
 * comes back first in the panel only where it says what the card no longer does.
 */
import assert from "node:assert/strict";
import { statusInDetails } from "../src/components/cardStatusInDetails";
import type { CardState } from "../src/domain/cardSituation";
import type { ReadingArrivals } from "../src/domain/readingArrivals";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const card = (state: CardState, arrivals?: ReadingArrivals) => ({ situation: { state, section: "mine" as const, returned: false }, arrivals });
const arrivals = { chapter: 2, arrived: [{ from: 1, to: 3 }], missing: [{ from: 4, to: 5, who: "ana" }], joined: [], arrivedVerses: 3, totalVerses: 5 } as unknown as ReadingArrivals;

test("reviewing someone else's draft: the panel says whose it is", () => assert.equal(statusInDetails(card("reviewing")), true));
test("a draft sent back with changes: the panel says it came back", () => assert.equal(statusInDetails(card("changesAsked")), true));
test("a group reading with passages on their way: the panel says how many arrived", () => assert.equal(statusInDetails(card("group", arrivals)), true));
test("a group step with nothing arriving: the line only repeats the button, it stays out", () => assert.equal(statusInDetails(card("group")), false));
test("one's own step: «Escriba su traducción…» repeats the button, it stays out", () => assert.equal(statusInDetails(card("ownStep")), false));
test("free to take: «Libre para su equipo.» repeats the group «Libres», it stays out", () => assert.equal(statusInDetails(card("free")), false));
test("waiting on someone: only the line says on whom, so it is in the panel", () => {
  for (const state of ["beingReviewed", "othersTurn", "othersApprove", "askedChanges", "authorCorrecting"] as const) assert.equal(statusInDetails(card(state)), true, state);
});

console.log(`\n${passed} checks passed`);
