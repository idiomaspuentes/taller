import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AlignmentGroup } from "@usfm-tools/types";
import { normalizeReferentFile } from "../src/domain/referents";
import { refCards, referenceGloss, referenceQuote, visibleText } from "../src/domain/refCard";

const file = normalizeReferentFile(JSON.parse(readFileSync(new URL("../public/referents/NEH.json", import.meta.url), "utf8")));
assert.ok(file);
const at = { chapter: 2, verse: 18 };
const source = (content: string, morph: string, strong = "") => ({ content, morph, strong, lemma: "", occurrence: 1, occurrences: 1 });
const read = (selected: string, sources: AlignmentGroup["sources"], words: string[] = [selected]) => {
  const group = { sources, targets: words.map((word) => ({ word, occurrence: 1, occurrences: 1 })) };
  return refCards(file, at, group, [group], selected, words);
};
const suffix = source("עָלַ֔⁠י", "He,R:Sp1cs");
const pronoun = source("הִיא֙", "He,Pp3fs");
const direct = read("me,", [pronoun, suffix])[0]!;
assert.deepEqual(direct.targets.map((t) => [t.strong, t.chapter, t.verse]), [["H5166", 1, 1]]);
assert.equal(read("it", [pronoun])[0]?.targets[0]?.strong, "H3027");
assert.equal(read("them", [source("לָ⁠הֶ֜ם", "He,R:Sp3mp")])[0]?.targets[0]?.chapter, 2);
assert.equal(read("he", [source("אָמַר", "He,Vqp3ms")])[0]?.targets[0]?.strong, "H4428");
assert.equal(read("I", [source("ואגיד", "He,C:Vhw1cs")])[0]?.role, "causer");
console.log("OK · Referentes directos, sufijos y participantes en Neh 2:18");

const noun = source("אֱלֹהַ֗⁠י", "He,Ncmpc:Sp1cs", "H0430");
assert.equal(read("my", [noun], ["my", "God,"])[0]?.companion?.word, "God");
assert.deepEqual(read("God", [noun], ["my", "God"]), []);
assert.equal(read("their", [noun], ["their", "God"])[0]?.companion, undefined);
assert.equal(read("my", [noun], ["my", "good", "God"])[0]?.companion, undefined);
assert.equal(read("my", [noun, suffix], ["my", "God"])[0]?.companion, undefined);
assert.equal(read("my", [suffix], ["my", "house"])[0]?.companion, undefined);
assert.equal(read("my", [{ ...noun, morph: "" }], ["my", "God"])[0]?.companion, undefined);
console.log("OK · El sustantivo requiere un único nombre con sufijo y una pareja alineada");

const verb = source("נָק֣וּם", "He,Vqi1cp");
const together = read("“We", [verb])[0]!;
assert.equal(together.joint, true);
assert.deepEqual(together.targets.map((t) => t.strong), ["H5166", "H3499"]);
for (const morph of ["", "He,Vqi1cs", "He,Vqi1cs:Sp3mp", "He,Ncmpa"]) {
  assert.equal(read("We", [{ ...verb, morph }])[0]?.joint, false);
}
const uncertain = read("We", [verb, source("וּ⁠בָנִ֔ינוּ", "He,C:Vqq1cp")])[0]!;
assert.equal(uncertain.joint, false);
assert.equal(uncertain.targets.length, 2);
assert.deepEqual(read("me", []), []);
console.log("OK · Dos formas plurales no prueban participación conjunta");

const king = { text: "מֶּלֶךְ", strong: "H4428" };
const group = { sources: [source("מלך", "He,Ncmsa", "d:H4428")], targets: [{ word: "king", occurrence: 1, occurrences: 1 }] };
assert.equal(referenceQuote(king, [group], "the king,"), "king");
assert.equal(referenceQuote(king, [group, group], "the king,"), null);
assert.equal(referenceQuote(king, [group], "the ruler,"), null);
assert.equal(referenceQuote(king, [{ ...group, sources: [...group.sources, noun] }], "the king,"), null);
assert.equal(referenceGloss({ entries: [], brief: "rey, monarca", long: "" }, { book: "NEH", ...at }, ""), "rey");
assert.equal(visibleText("Texto עָלַי", false), "");
assert.equal(visibleText("λόγος", false), "λόγος");
assert.equal(visibleText("עָלַי", true), "עָלַי");
console.log("OK · Citas únicas, glosas y visibilidad de hebreo y griego");
