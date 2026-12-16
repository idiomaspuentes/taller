import places from "../src/components/studyAtlas/places.json";
import assert from "node:assert/strict";
import { atlasMatch } from "../src/components/studyAtlas/match";
import terrain from "../src/components/studyAtlas/terrain.json";

function lookup(book: string, chapter: number, verse: number, name: string, strong: string, index = 3) {
  const words = ["the", "men", "of", name];
  return atlasMatch({
    at: { book, chapter, verse },
    index,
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

assert.equal(lookup("NEH", 3, 2, "Jericho", "H3405"), "jericho");
assert.equal(lookup("LUK", 19, 1, "Jericho", "G24100"), "jericho");
assert.equal(lookup("JOS", 6, 1, "Jericó,", "b:H3405"), "jericho");
assert.equal(lookup("NEH", 3, 2, "Jericho", "H3405", 1), undefined);
assert.equal(lookup("NEH", 3, 2, "Jericho", "H3405", 2), undefined);
assert.equal(lookup("NEH", 3, 2, "Jericho", "H34050"), undefined);
assert.equal(lookup("NEH", 3, 2, "Jericho", ""), undefined);
assert.equal(lookup("NEH", 1, 1, "Susa", "b:H7800"), "susa");
assert.equal(lookup("NEH", 1, 1, "Hacaliah", "H2446"), "per:hacaliah");
assert.equal(lookup("EST", 1, 2, "Shushan", "H7800"), "susa");
assert.equal(lookup("NEH", 3, 2, "Jerusalem", "H3405"), undefined);
assert.deepEqual(Object.keys(places).sort(), terrain.cities.filter(c => c.sure).map(c => c.key).sort());
for (const [key, entry] of Object.entries(places)) {
  for (const name of entry.names) for (const strong of entry.strong) {
    assert.equal(lookup("GEN", 1, 1, name, strong), key);
    assert.equal(lookup("GEN", 1, 1, name, strong, 1), undefined);
  }
  const city = terrain.cities.find((c) => c.key === key && c.sure);
  assert.ok(city && [city.lat, city.lon, city.height].every(Number.isFinite));
}
console.log("ok  Atlas cities require name and Strong independently of passage, family matches preserved");
