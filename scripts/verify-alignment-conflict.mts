import assert from "node:assert/strict";
import type { AlignmentGroup } from "@usfm-tools/types";
import { projectAlignmentChoices, pendingAlignmentChoices, alignmentConflict, mergeCorrectionLinks } from "../src/domain/alignmentConflict";
import { PROPOSAL_SCHEMA, type ProposalFile } from "../src/domain/alignmentDecision";

function link(content: string, word: string, occurrence = 1, occurrences = 1, sourceOccurrence = 1): AlignmentGroup {
  return {
    sources: [{ content, strong: "", lemma: content, occurrence: sourceOccurrence, occurrences: content === "S" ? 2 : 1 }],
    targets: [{ word, occurrence, occurrences }],
  };
}

function correction(oldText: string, newText: string, proposed: AlignmentGroup[]): ProposalFile {
  return {
    schema: PROPOSAL_SCHEMA, id: "test", kind: "proposal", via: "verse", book: "TIT", chapter: 1, verse: 1,
    by: "ana", createdAt: "", note: "", baseHash: "", oldText, newText, proposed,
  };
}

function check(name: string, file: ProposalFile, base: AlignmentGroup[], latest: AlignmentGroup[], expected: AlignmentGroup[] | null) {
  const snapshot = structuredClone({ file, base, latest });
  assert.equal(alignmentConflict(file, base, latest), expected === null, name);
  assert.deepEqual(mergeCorrectionLinks(file, base, latest), expected, name);
  assert.deepEqual({ file, base, latest }, snapshot, "no modifica las entradas");
  console.log("ok  " + name);
}

const a = link("A", "el");
const b = link("B", "rey");
const c = link("C", "vive");
const d = link("D", "hoy");
const changed = link("B", "juez");
const file = correction("el rey vive hoy", "el juez vive hoy", [a, changed, c]);
check("conserva la corrección y una unión nueva", file, [a, b, c], [a, b, c, d], [a, changed, c, d]);
check("respeta una eliminación independiente", file, [a, b, c], [b, c], [changed, c]);
check("protege el original aunque se una a otra palabra", file, [a, b, c], [a, c, link("B", "hoy")], null);
check("protege una palabra sustituida antes sin unir", file, [a, c], [a, c, link("X", "rey")], null);
check("protege una unión eliminada por la corrección", { ...file, proposed: [changed, c] }, [a, b, c], [b, c], null);
check("protege el borrador aunque cambie el original", { ...file, proposed: [a, changed, c, d] }, [a, b, c], [a, b, c, link("X", "hoy")], null);
check("protege el original de una palabra insertada", correction("vive hoy", "vive aquí hoy", [link("X", "aquí")]), [], [link("X", "hoy")], null);
const ab = { sources: a.sources, targets: [...a.targets, ...b.targets] };
check("protege el grupo entero si pierde una palabra", correction("el rey vive", "el vive", [a]), [ab], [a, b], null);
const ac = { sources: [...a.sources, ...c.sources], targets: [...a.targets, ...c.targets] };
check("protege ambas fuentes de un grupo dividido", file, [ac, b], [ac, b, d], [a, changed, c, d]);
check("detecta la división simultánea", file, [ac, b], [a, b, c], null);

const first = link("S", "el", 1, 2);
const second = link("S", "el", 2, 2, 2);
const repeated = correction("el rey y el juez", "rey y el juez,", []);
check("renumera la segunda aparición sin confundir las fuentes", repeated, [first], [first, second], [link("S", "el", 1, 1, 2)]);
check("rechaza la aparición eliminada", repeated, [], [first], null);
check("renumera tras insertar otra aparición", correction("rey y el juez", "el rey y el juez", []), [], [a], [link("A", "el", 2, 2)]);
const ambiguous = correction("el el rey", "el rey", []);
check("no adivina cuál se quitó", ambiguous, [], [first], null);
check("la ambigüedad no bloquea al vecino", ambiguous, [], [b], [b]);
check("no adivina cuál se insertó", correction("el rey", "el el rey", []), [], [a], null);
check("rechaza una aparición inexistente", repeated, [], [link("X", "el", 3, 3)], null);
check("rechaza dos grupos sobre la misma palabra", file, [a, b, c], [a, b, c, d, link("X", "hoy")], null);
check("usa la última versión y sus líneas", {
  ...file, proposed: [], versions: [{ by: "ana", at: "", oldText: "ayer\nvino", newText: "hoy vino" }],
}, [], [link("V", "vino")], [link("V", "vino")]);

const ballot = [
  {choice:"current", groups:[a,b,c]},
  {choice:"theirs", groups:[a,c]},
  {choice:"other", groups:[a,b,c,d]},
];
const mixed = pendingAlignmentChoices(file, [a,b,c], ballot);
assert.deepEqual([...mixed.affected], ["theirs"]);
assert.equal(mixed.blocked, false);
assert.equal(mixed.conflicts([a,c]), true);
assert.equal(pendingAlignmentChoices(file,[a,b,c],ballot.slice(0,2)).blocked,true);
console.log("ok  solo queda pendiente la propuesta que afecta a la palabra corregida");

for (const options of [ballot, [...ballot].reverse()]) {
  const result = projectAlignmentChoices(file, [a,b,c], [a,changed,c], options);
  assert.deepEqual([...result.outdated], ["theirs"]);
  assert.deepEqual(result.active.get("current"), [a,changed,c]);
  assert.deepEqual(result.active.get("other"), [a,changed,c,d]);
  assert.deepEqual(result.originalGroups([a,changed,c,d]),[a,b,c,d]);
  assert.equal(result.originalGroups([a,c]), null);
  assert.equal(result.active.has("theirs"), false);
}
console.log("ok  una corrección aprobada solo retira las opciones incompatibles, en cualquier orden");
