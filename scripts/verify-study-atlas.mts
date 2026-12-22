import { readFileSync } from "node:fs";
import type { Atlas } from "../src/components/studyAtlas/match";
import assert from "node:assert/strict";
import { atlasMatch } from "../src/components/studyAtlas/match";
import terrain from "../src/components/studyAtlas/terrain.json";

const atlas: Atlas = JSON.parse(readFileSync(new URL("../src/components/studyAtlas/entities.json", import.meta.url), "utf8"));

function lookup(book: string, chapter: number, verse: number, name: string, strong: string, index = 3, alignedNames?: string[]) {
  const words = ["the", "men", "of", name];
  return atlasMatch(atlas, {
    at: { book, chapter, verse },
    index,
    alignedNames,
    word: words[index],
    source: {
      short: "ULT",
      verses: { [verse]: words.join(" ") },
      alignments: {
        [book + " " + chapter + ":" + verse]: [
          {
            sources: [{ strong, content: name, lemma: name, occurrence: 1, occurrences: 1 }],
            targets: words.map((word) => ({ word, occurrence: 1, occurrences: 1 })),
          },
        ],
      },
    },
  });
}

assert.equal(lookup("EZR", 1, 3, "לִירוּשָׁלִַם", "l:H3389", 3, ["Jerusalem"]), "lug:jerusalem");
assert.equal(lookup("EZR", 1, 3, "לִירוּשָׁלִַם", "l:H3389"), undefined);
assert.equal(lookup("EZR", 1, 3, "לִירוּשָׁלִַם", "", 3, ["Jerusalem"]), undefined);
assert.equal(lookup("EZR", 1, 3, "יהוה", "H3068", 3, ["Yahweh"]), undefined);
assert.equal(lookup("NEH", 3, 2, "Jericho", "H3405"), "lug:jericho");
assert.equal(lookup("LUK", 19, 1, "Jericho", "G24100"), "lug:jericho");
assert.equal(lookup("JOS", 6, 1, "Jericó,", "b:H3405"), "lug:jericho");
assert.equal(lookup("NEH", 3, 2, "Jericho", "H3405", 1), undefined);
assert.equal(lookup("NEH", 3, 2, "Jericho", "H3405", 2), undefined);
assert.equal(lookup("NEH", 3, 2, "Jericho", "H34050"), undefined);
assert.equal(lookup("NEH", 3, 2, "Jericho", ""), undefined);
assert.equal(lookup("NEH", 3, 2, "Jerusalem", "H3405"), undefined);
assert.equal(lookup("NEH", 1, 1, "Susa", "b:H7800"), "lug:susa");
assert.equal(lookup("EST", 1, 2, "Susa", "H7800"), "lug:susa");
assert.equal(lookup("NEH", 1, 1, "Hacaliah", "H2446"), "per:hacaliah");
assert.equal(lookup("NEH", 3, 2, "Zaccur", "H2139"), "per:zaccur-neh-3-2");
assert.equal(lookup("GEN", 12, 5, "Haran", "H2771"), "lug:haran");
assert.equal(lookup("MAT", 1, 2, "Abraham", "G00110"), "per:abraham");
assert.equal(lookup("GEN", 12, 5, "Abram", "H0087"), "per:abraham");
assert.equal(atlas.records["per:zaccur-neh-3-2"].family?.parents?.[0][0], "per:imri-neh-3-2");
assert.equal(lookup("JOS", 6, 1, "Israel", "H3478"), undefined);
assert.equal(lookup("MAT", 1, 2, "Jacob", "G23840"), "per:israel");
assert.equal(Object.keys(atlas.byBook).length, 66);
for (const record of Object.values(atlas.records)) {
  if (record.terrain) assert.ok(terrain.cities.some(c => c.key === record.terrain && c.sure));
  if (record.point) assert.ok(record.point.sure && Number.isFinite(record.point.lat) && Number.isFinite(record.point.lon));
  for (const links of Object.values(record.family ?? {})) {
    for (const [id] of links) assert.ok(atlas.records[id]?.family);
  }
}
console.log("ok  Atlas locations and families across both testaments, with aligned-word guards");
