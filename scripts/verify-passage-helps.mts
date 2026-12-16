/** The passage of «Estudiar» read and touched: each help on the words it is about, in either text, and none lost. */
import assert from "node:assert/strict";
import { readingShift } from "../src/components/readingVisibility";
import type { AlignmentGroup } from "@usfm-tools/types";
import { alignedPhrases, articlesAtWord, readingArticles, keywordAtWord, keywordIndices, notesAtWord, originalOfWord, otherSays, phraseOf, studyVerse, type StudyHelp, type StudySource } from "../src/domain/passageHelps";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const heb = (content: string, occurrence = 1) => ({ strong: "", lemma: content, content, occurrence, occurrences: 1 });
const en = (word: string, occurrence = 1) => ({ word, occurrence, occurrences: 1 });
const group = (sources: string[], targets: string[]): AlignmentGroup => ({ sources: sources.map((s) => heb(s)), targets: targets.map((t) => en(t)) });

test("Reading a help above the review footer keeps its word visible when it fits", () => {
  const pane = { top: 85, bottom: 620 };
  const word = { top: 365, bottom: 391 };
  const card = { top: 545, bottom: 1100 };
  const shift = readingShift(pane, card, word);
  assert.ok(word.top - shift >= pane.top);
  assert.ok(pane.bottom - (card.top - shift) >= 200);
  assert.equal(readingShift({ ...pane, bottom: 800 }, card, word), 0);
  assert.equal(readingShift(pane, { top: 485, bottom: 595 }, word), 0);
  // An enlarged verse can be too tall to keep both in sight.
  const tall = { top: 900, bottom: 1500 };
  const start = tall.top - readingShift(pane, tall, word);
  assert.ok(start >= pane.top && start <= pane.bottom - 180);
  assert.equal(readingShift(pane, { top: 30, bottom: 800 }, word), -67);
});

// Nehemiah 2:2, shortened: the literal and the simple text, both aligned to the same Hebrew words.
const ult: StudySource = {
  short: "ULT",
  verses: { 2: "And the king said to me, “Why is your face unpleasant?”" },
  alignments: {
    "NEH 2:2": [
      group(["וַיֹּאמֶר"], ["And", "said"]),
      group(["לִי"], ["to", "me,"]),
      group(["הַמֶּלֶךְ"], ["the", "king"]),
      group(["מַדּוּעַ"], ["“Why", "is"]),
      group(["פָּנֶיךָ"], ["your", "face"]),
      group(["רָעִים"], ["unpleasant?”"]),
    ],
  },
};
const ust: StudySource = {
  short: "UST",
  verses: { 2: "{The king noticed it.} So he asked me, “Why are you sad?”" },
  alignments: {
    "NEH 2:2": [group(["וַיֹּאמֶר"], ["So", "asked"]), group(["לִי"], ["me,"]), group(["הַמֶּלֶךְ"], ["he"]), group(["מַדּוּעַ"], ["“Why", "are"]), group(["פָּנֶיךָ", "רָעִים"], ["you", "sad?”"])],
  },
};
const notes: StudyHelp[] = [
  { id: "ue51", title: "פָּנֶיךָ", body: "The face shows the feelings.", quote: "פָּנֶיךָ", occurrence: 1, verse: 2 },
  { id: "a37b", title: "מַדּוּעַ פָּנֶיךָ רָעִים", body: "Unpleasant means sad.", quote: "מַדּוּעַ פָּנֶיךָ רָעִים", occurrence: 1, verse: 2 },
  { id: "x1", title: "Implied", body: "A note whose words are in no text.", quote: "שָׁלוֹם", occurrence: 1, verse: 2 },
  { id: "v3", title: "Another verse", body: "Of verse 3.", quote: "לֵב", occurrence: 1, verse: 3 },
];
const keywords: StudyHelp[] = [{ id: "kw1", title: "king", body: "# king", quote: "הַמֶּלֶךְ", occurrence: 1, verse: 2 }];
test("A single word recovers both phrases, preserving gaps and the exact selection", () => {
  const face = alignedPhrases(ult, ust, "NEH", 2, 2, 9)!;
  assert.deepEqual(face.map(row => row.indices), [[8, 9, 10], [10, 11]]);
  assert.deepEqual(face.map(row => row.selected), [9, -1]);
  assert.deepEqual(alignedPhrases(ult, ust, "NEH", 2, 2, 0)?.map(row => row.indices), [[0, 3], [4, 6]]);
  assert.equal(alignedPhrases(ust, ult, "NEH", 2, 2, 0), null);
});
test("One page per article keeps each occurrence and its aligned indices", () => {
  const rows = [keywords[0]!, { ...keywords[0]!, id: "again", quote: "לִי" }].map(row => ({ ...row, articlePath: "kt/king" }));
  const verse = studyVerse({ source: ult, book: "NEH", chapter: 2, verse: 2, notes: [], keywords: rows, questions: [] });
  assert.deepEqual(readingArticles(verse).map(page => page.map(row => row.at)), [[[1, 2], [4, 5]]]);
});
const questions: StudyHelp[] = [{ id: "q1", title: "Why was Nehemiah afraid?", body: "Because…", verse: 2 }];
const at = (source: StudySource) => studyVerse({ source, book: "NEH", chapter: 2, verse: 2, notes, keywords, questions });
const index = (verse: ReturnType<typeof at>, word: string) => verse.words.findIndex((row) => row.text.replace(/[^\p{L}]/gu, "") === word);

test("en el literal, cada nota cae sobre las palabras de las que habla, por su cita del hebreo", () => {
  const verse = at(ult);
  assert.equal(verse.notes.length, 3, "las notas de este versículo, y no las del siguiente");
  assert.deepEqual(notesAtWord(verse, index(verse, "face")).map((row) => row.help.id), ["ue51", "a37b"], "las dos notas de «face», en su orden");
  assert.deepEqual(notesAtWord(verse, index(verse, "unpleasant")).map((row) => row.help.id), ["a37b"]);
  assert.equal(phraseOf(verse, notesAtWord(verse, index(verse, "face"))[1]!.at), "Why is your face unpleasant");
});

test("una nota que no se encuentra en el texto sigue siendo del versículo: se lee en «Notas»", () => {
  const verse = at(ult);
  const lost = verse.notes.find((row) => row.help.id === "x1")!;
  assert.deepEqual(lost.at, []);
  assert.equal(phraseOf(verse, lost.at), null);
});

test("solo las palabras clave llevan marca, y se encuentran por la alineación", () => {
  const verse = at(ult);
  assert.deepEqual(keywordAtWord(verse, index(verse, "the"))?.help.id, "kw1", "«the king» va junto en la alineación: tocar «the» también la abre");
  assert.deepEqual([...keywordIndices(verse)], [index(verse, "king")], "pero la marca va solo en «king», el término del artículo");
  assert.equal(keywordAtWord(verse, index(verse, "king"))?.help.id, "kw1");
  assert.deepEqual(articlesAtWord(verse, index(verse, "the")), [], "La consulta de una palabra no ofrece artículos de las demás palabras del grupo");
  assert.deepEqual(articlesAtWord(verse, index(verse, "king")).map(row => row.help.id), ["kw1"]);
  assert.equal(keywordAtWord(verse, index(verse, "face")), null);
  // An article whose title is not in the text («face» said as «your face» for «presence»): the little words go.
  const other = studyVerse({ source: ult, book: "NEH", chapter: 2, verse: 2, notes: [], keywords: [{ id: "kw2", title: "presence", body: "", quote: "פָּנֶיךָ", occurrence: 1, verse: 2 }], questions: [] });
  assert.deepEqual([...keywordIndices(other)], [index(other, "face")], "sin «your»");
  // A title with a little word («the king») does not mark every «the»; a short term is only itself («sin» ≠ «single»).
  const titled = studyVerse({ source: ult, book: "NEH", chapter: 2, verse: 2, notes: [], keywords: [{ id: "kw3", title: "the king", body: "", quote: "הַמֶּלֶךְ", occurrence: 1, verse: 2 }], questions: [] });
  assert.deepEqual([...keywordIndices(titled)], [index(titled, "king")]);
  const single: StudySource = { short: "ULT", verses: { 1: "A single sin" }, alignments: { "NEH 2:1": [group(["חַטָּאת"], ["single", "sin"])] } };
  const short = studyVerse({ source: single, book: "NEH", chapter: 2, verse: 1, notes: [], keywords: [{ id: "kw4", title: "sin", body: "", quote: "חַטָּאת", occurrence: 1, verse: 1 }], questions: [] });
  assert.deepEqual([...keywordIndices(short)], [2], "solo «sin»");
  const plural = studyVerse({ ...{ book: "NEH", chapter: 2, verse: 1, notes: [], questions: [] }, source: { short: "ULT", verses: { 1: "A single sins" }, alignments: { "NEH 2:1": [group(["חַטָּאת"], ["single", "sins"])] } }, keywords: [{ id: "kw4", title: "sin", body: "", quote: "חַטָּאת", occurrence: 1, verse: 1 }] });
  assert.deepEqual([...keywordIndices(plural)], [2], "«sins» es «sin»");
});

test("en el simple, las mismas notas caen sobre sus palabras; lo que añade se muestra sin llaves", () => {
  const verse = at(ust);
  assert.deepEqual(notesAtWord(verse, index(verse, "sad")).map((row) => row.help.id), ["ue51", "a37b"]);
  assert.equal(verse.words[0]!.text, "The", "sin la llave");
  assert.equal(verse.words[0]!.implied, true, "lo añadido por el simple se sabe");
  assert.equal(verse.words[index(verse, "asked")]!.implied, false);
});

test("lo que dice el original y lo que dice el otro texto, para una palabra o una frase", () => {
  const verse = at(ult);
  assert.equal(originalOfWord({ source: ult, book: "NEH", chapter: 2, verse: 2, index: index(verse, "face") }), "פָּנֶיךָ");
  assert.equal(otherSays({ from: ult, to: ust, book: "NEH", chapter: 2, verse: 2, indices: [index(verse, "king")] }), "he");
  assert.equal(otherSays({ from: ult, to: ust, book: "NEH", chapter: 2, verse: 2, indices: notesAtWord(verse, index(verse, "face"))[1]!.at }), "Why are you sad");
  assert.equal(otherSays({ from: ust, to: ult, book: "NEH", chapter: 2, verse: 2, indices: [0] }), null, "lo que el simple añade, el literal no lo dice");
});

test("las preguntas son del versículo, y un texto sin alineación no rompe nada", () => {
  assert.deepEqual(at(ult).questions.map((row) => row.id), ["q1"]);
  const bare = studyVerse({ source: { short: "ULT", verses: ult.verses }, book: "NEH", chapter: 2, verse: 2, notes, keywords, questions });
  assert.equal(bare.notes.length, 3);
  assert.equal(bare.keywords.length, 0);
  assert.equal(originalOfWord({ source: { short: "ULT", verses: ult.verses }, book: "NEH", chapter: 2, verse: 2, index: 0 }), "");
});

// Nehemiah 1:3 in the UST, shortened: words between braces, aligned without them (`{they}` is the target `they`).
test("la revisión lee la fuente con sus llaves, y las notas caen igual sobre las palabras entre llaves", () => {
  const simple: StudySource = {
    short: "UST",
    verses: { 3: "{The Babylonian soldiers} broke down the wall {to get into the city}, and {they} burned its gates." },
    alignments: { "NEH 1:3": [group(["מְפֹרָצֶת"], ["broke", "down"]), group(["נִצְּתוּ"], ["they", "burned"]), group(["שְׁעָרֶיהָ"], ["its", "gates."])] },
  };
  const burned: StudyHelp = { id: "pk3f", title: "", body: "Active form.", quote: "נִצְּתוּ", occurrence: 1, verse: 3 };
  const verse = studyVerse({ source: simple, book: "NEH", chapter: 1, verse: 3, notes: [burned], keywords: [], questions: [] });
  assert.equal(verse.words.map((word) => word.written).join(" "), simple.verses[3], "las palabras como el texto las escribe: con sus llaves, sin perder ninguna");
  assert.equal(verse.words.map((word) => word.text).join(" "), simple.verses[3]!.replace(/[{}]/g, ""), "«Estudiar» y la afinación las siguen mostrando sin llaves");
  const they = verse.words.findIndex((word) => word.written === "{they}");
  assert.deepEqual(verse.words[they]!.implied, true);
  assert.deepEqual(verse.notes[0]!.at, [they, they + 1], "la nota cae sobre «{they} burned», aunque la alineación diga «they» sin llaves");
  // A brace left alone by a space is still a word of the verse: what is written and what is shown stay one to one.
  const loose = studyVerse({ source: { short: "UST", verses: { 3: "{ The soldiers } broke it" } }, book: "NEH", chapter: 1, verse: 3, notes: [], keywords: [], questions: [] });
  assert.equal(loose.words.map((word) => word.written).join(" "), "{ The soldiers } broke it", "ninguna llave suelta se pierde");
  assert.deepEqual(loose.words.map((word) => word.implied), [true, true, true, true, false, false]);
});

console.log(`\nverify-passage-helps: ${passed} checks passed.`);
