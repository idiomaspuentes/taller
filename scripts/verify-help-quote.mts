/**
 * The words of a text a help's quote of the original points at, found through the alignment: which occurrence of
 * the quote, when the verse says it more than once.
 */
import assert from "node:assert/strict";
import type { AlignmentGroup } from "@usfm-tools/types";
import { notesAtWord, studyVerse, type StudyHelp, type StudySource } from "../src/domain/passageHelps";
import { alignedGatewayQuoteForHelpQuote, gatewayQuoteFromTokenIndices, helpQuoteInTexts, matchHelpEntryToTokenIndicesByAlignment, matchHelpQuoteThroughOriginal, matchHelpQuoteToTokenIndices, tokenizeVersePlainText, tokensSayingTheSame } from "../src/domain/helpQuoteMatch";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const src = (content: string, occurrence = 1, occurrences = 1) => ({ strong: "", lemma: content, content, occurrence, occurrences });
const tgt = (word: string, occurrence = 1, occurrences = 1) => ({ word, occurrence, occurrences });
const group = (source: ReturnType<typeof src>, ...targets: ReturnType<typeof tgt>[]): AlignmentGroup => ({ sources: [source], targets });

// Titus 1:1 as the team's literal text has it aligned: «Θεοῦ» twice, each over its own «de Dios».
const verse = "Pablo, siervo de Dios y apóstol de Jesucristo, conforme a la fe de los elegidos de Dios y al conocimiento";
const tokens = tokenizeVersePlainText(verse);
const groups: AlignmentGroup[] = [
  group(src("Παῦλος"), tgt("Pablo")),
  group(src("δοῦλος"), tgt("siervo")),
  group(src("Θεοῦ", 1, 2), tgt("de", 1, 4), tgt("Dios", 1, 2)),
  group(src("δὲ"), tgt("y", 1, 2)),
  group(src("ἀπόστολος"), tgt("apóstol")),
  group(src("Ἰησοῦ"), tgt("de", 2, 4), tgt("Jesucristo")),
  group(src("κατὰ"), tgt("conforme")),
  group(src("πίστιν"), tgt("a"), tgt("la"), tgt("fe")),
  group(src("ἐκλεκτῶν"), tgt("de", 3, 4), tgt("los"), tgt("elegidos")),
  group(src("Θεοῦ", 2, 2), tgt("de", 4, 4), tgt("Dios", 2, 2)),
  group(src("καὶ"), tgt("y", 2, 2)),
  group(src("ἐπίγνωσιν"), tgt("al"), tgt("conocimiento")),
];
const at = (quote: string, occurrence: number) => matchHelpEntryToTokenIndicesByAlignment(tokens, quote, occurrence, groups).map((i) => `${i}:${tokens[i]}`);

test("la segunda vez que el versículo dice una palabra es la segunda, no otra vez la primera", () => {
  assert.deepEqual(at("Θεοῦ", 1), ["2:de", "3:Dios"]);
  // It used to be «2:de 3:Dios» again: every word before the first «Θεοῦ» found that same one, and each was counted.
  assert.deepEqual(at("Θεοῦ", 2), ["15:de", "16:Dios"]);
  assert.deepEqual(at("Θεοῦ", 3), [], "no hay una tercera");
  assert.deepEqual(at("δοῦλος", 1), ["1:siervo"]);
  assert.deepEqual(at("δοῦλος", 2), [], "ni una segunda de lo que se dice una vez");
});

test("una cita de varias palabras también cuenta sus apariciones una vez cada una", () => {
  assert.deepEqual(at("δοῦλος Θεοῦ", 1), ["1:siervo", "2:de", "3:Dios"]);
  assert.deepEqual(at("ἐκλεκτῶν Θεοῦ", 1), ["12:de", "13:los", "14:elegidos", "15:de", "16:Dios"]);
  assert.deepEqual(at("ἐκλεκτῶν Θεοῦ", 2), []);
  // Two parts joined by «&» are found each on its own.
  assert.deepEqual(at("δοῦλος & ἀπόστολος", 1), ["1:siervo", "5:apóstol"]);
});

test("la frase que se le muestra a la persona es la del lugar correcto", () => {
  const phrase = (occurrence: number) => alignedGatewayQuoteForHelpQuote({ verseText: verse, quote: "Θεοῦ", occurrence, alignments: { "TIT 1:1": groups }, book: "TIT", chapter: 1, verse: 1 });
  assert.deepEqual(phrase(1), { gatewayText: "de Dios", writtenText: "de Dios", tokenIndices: [2, 3] });
  assert.deepEqual(phrase(2), { gatewayText: "de Dios", writtenText: "de Dios", tokenIndices: [15, 16] }, "dice lo mismo, pero está en otro sitio del versículo");
  assert.deepEqual(alignedGatewayQuoteForHelpQuote({ verseText: verse, quote: "χάρις", occurrence: 1, alignments: { "TIT 1:1": groups }, book: "TIT", chapter: 1, verse: 1 }), { gatewayText: null, writtenText: null, tokenIndices: [] });
});

test("la frase de una nota se muestra al traducirla o revisarla con las llaves del UST, y se compara sin ellas", () => {
  // NEH 2:10 and 1:3 of the UST, as the team copies them into the TPS (Abel, 5 December).
  const ust = "{One of the people I showed my letters to was} Sanballat, from Horonaim. {They did not want anyone to help the Israelites.}";
  const ustGroups: AlignmentGroup[] = [
    group(src("סַנְבַלַּט"), tgt("Sanballat")),
    group(src("הַחֹרֹנִי"), tgt("from"), tgt("Horonaim")),
    group(src("וַיֵּרַע"), tgt("One"), tgt("of"), tgt("the", 1, 2), tgt("people"), tgt("I"), tgt("showed"), tgt("my"), tgt("letters"), tgt("to"), tgt("was")),
    group(src("לְבַקֵּשׁ"), tgt("They"), tgt("did"), tgt("not"), tgt("want"), tgt("anyone"), tgt("to", 2, 2), tgt("help"), tgt("the", 2, 2), tgt("Israelites")),
  ];
  const hit = (quote: string) => alignedGatewayQuoteForHelpQuote({ verseText: ust, quote, occurrence: 1, alignments: { "NEH 2:10": ustGroups }, book: "NEH", chapter: 2, verse: 10 });
  const whole = hit("וַיֵּרַע");
  assert.equal(whole.writtenText, "{One of the people I showed my letters to was}", "las dos llaves de la frase");
  assert.equal(whole.gatewayText, "One of the people I showed my letters to was", "lo que se compara y se guarda sigue sin ellas");
  assert.equal(hit("הַחֹרֹנִי").writtenText, "from Horonaim", "una frase sin llaves no gana nada; la coma del borde se va como antes");
  assert.equal(hit("לְבַקֵּשׁ").writtenText, "{They did not want anyone to help the Israelites}", "el punto antes de la llave se va, la llave queda");
  assert.equal(hit("סַנְבַלַּט וַיֵּרַע").writtenText, "{One of the people I showed my letters to was} Sanballat", "una frase que cruza la llave la muestra donde está");
  const burned = "Its gates {they} burned.";
  const own = alignedGatewayQuoteForHelpQuote({ verseText: burned, quote: "{they} burned", occurrence: 1 });
  assert.deepEqual([own.gatewayText, own.writtenText], ["they burned", "{they} burned"], "una sola palabra entre llaves");
  const apart = ["{", "did", "}"];
  assert.equal(gatewayQuoteFromTokenIndices(apart, [0, 1, 2], true), "{ did }", "una llave escrita aparte también se ve");
  assert.equal(gatewayQuoteFromTokenIndices(apart, [0, 1, 2]), "did", "y no entra en lo que se compara");
  const joined = ["was}{They", "did"];
  assert.equal(gatewayQuoteFromTokenIndices(joined, [0, 1]), "wasThey did", "lo que se compara no lleva llaves ni dentro de una palabra");
  assert.equal(gatewayQuoteFromTokenIndices(joined, [0, 1], true), "was}{They did", "lo que se muestra las lleva como están");
});

test("una cita con una coma dentro se encuentra en el versículo, que también la tiene", () => {
  // Jude 1:1–2 as the notes quote them: the comma is inside the quote.
  const one = tokenizeVersePlainText("Ἰούδας, Ἰησοῦ Χριστοῦ δοῦλος, ἀδελφὸς δὲ Ἰακώβου; τοῖς ἐν Θεῷ Πατρὶ ἠγαπημένοις,");
  assert.deepEqual(matchHelpQuoteToTokenIndices(one, "Ἰησοῦ Χριστοῦ δοῦλος, ἀδελφὸς δὲ Ἰακώβου", 1), [1, 2, 3, 4, 5, 6]);
  const two = tokenizeVersePlainText("ἔλεος ὑμῖν, καὶ εἰρήνη, καὶ ἀγάπη πληθυνθείη.");
  assert.deepEqual(matchHelpQuoteToTokenIndices(two, "ἔλεος ὑμῖν, καὶ εἰρήνη, καὶ ἀγάπη πληθυνθείη", 1), [0, 1, 2, 3, 4, 5, 6]);
  // In two stretches, the second with commas of its own.
  assert.deepEqual(matchHelpQuoteToTokenIndices(two, "ἔλεος & καὶ εἰρήνη, καὶ ἀγάπη πληθυνθείη", 1), [0, 2, 3, 4, 5, 6]);
  // What was found before is found as before.
  assert.deepEqual(matchHelpQuoteToTokenIndices(two, "ὑμῖν", 1), [1]);
  assert.deepEqual(matchHelpQuoteToTokenIndices(two, "καὶ", 2), [4]);
  assert.deepEqual(matchHelpQuoteToTokenIndices(one, "ἀδελφὸς & Ἰακώβου", 1), [4, 6]);
});

test("las palabras de un texto que dicen lo que dice una palabra del otro: las enlazadas al mismo original", () => {
  // The simple text of the same verse: it says «sirvo» where the literal one says «siervo», and «Dios» once.
  const simple = tokenizeVersePlainText("Yo, Pablo, sirvo a Dios y soy apóstol de Jesucristo.");
  const simpleGroups: AlignmentGroup[] = [
    group(src("Παῦλος"), tgt("Yo"), tgt("Pablo")),
    group(src("δοῦλος"), tgt("sirvo")),
    group(src("Θεοῦ", 1, 2), tgt("a"), tgt("Dios")),
    group(src("ἀπόστολος"), tgt("soy"), tgt("apóstol")),
    group(src("Ἰησοῦ"), tgt("de"), tgt("Jesucristo")),
  ];
  const literal = { tokens, groups };
  const other = { tokens: simple, groups: simpleGroups };
  const says = (index: number, to = other) => tokensSayingTheSame({ from: literal, indices: [index], to }).map((i) => `${i}:${to.tokens[i]}`);
  assert.deepEqual(says(1), ["2:sirvo"], "«siervo»");
  assert.deepEqual(says(0), ["0:Yo,", "1:Pablo,"], "una palabra del literal puede ser dos del sencillo");
  assert.deepEqual(says(3), ["3:a", "4:Dios"], "el primer «Dios»");
  assert.deepEqual(says(16), [], "el segundo «Dios» del literal no está en el sencillo: no se marca el primero");
  assert.deepEqual(says(3, literal), ["2:de", "3:Dios"], "y en su propio texto, lo que va con ella");
  // The other way round, from the simple text to the literal one.
  assert.deepEqual(tokensSayingTheSame({ from: other, indices: [6], to: literal }).map((i) => tokens[i]), ["apóstol"]);
  assert.deepEqual(tokensSayingTheSame({ from: literal, indices: [1], to: { tokens: simple } }), [], "un texto sin alinear no marca nada");
});

// Jude 1:3–4 as the team's literal text has them aligned by hand in QA: «τῆς» and «ὑμῖν» have no word of their own
// in Spanish and were left untied, and «nuestra salvación común» says the three words in another order than the
// original («κοινῆς ἡμῶν σωτηρίας»).
const jude3 = tokenizeVersePlainText("Amados, haciendo todo esfuerzo por escribirles sobre nuestra salvación común, tengo necesidad de escribirles,");
const jude3Groups: AlignmentGroup[] = [
  group(src("ἀγαπητοί"), tgt("Amados")),
  group(src("ποιούμενος"), tgt("haciendo")),
  group(src("πᾶσαν"), tgt("todo")),
  group(src("σπουδὴν"), tgt("esfuerzo")),
  group(src("γράφειν"), tgt("por"), tgt("escribirles", 1, 2)),
  group(src("περὶ"), tgt("sobre")),
  group(src("ἡμῶν"), tgt("nuestra")),
  group(src("σωτηρίας"), tgt("salvación")),
  group(src("κοινῆς"), tgt("común")),
  group(src("ἔσχον"), tgt("tengo")),
  group(src("ἀνάγκην"), tgt("necesidad")),
  group(src("γράψαι"), tgt("de"), tgt("escribirles", 2, 2)),
];
const greek = (text: string) => {
  const seen = new Map<string, number>();
  return text.split(" ").map((content) => {
    seen.set(content, (seen.get(content) ?? 0) + 1);
    return { content, occurrence: seen.get(content)! };
  });
};
const jude3Original = greek("ἀγαπητοί πᾶσαν σπουδὴν ποιούμενος γράφειν ὑμῖν περὶ τῆς κοινῆς ἡμῶν σωτηρίας ἀνάγκην ἔσχον γράψαι ὑμῖν");

test("una palabra de la cita que el texto no dice no esconde el resto: «τῆς … σωτηρίας» marca «salvación»", () => {
  const through = (quote: string) => (matchHelpQuoteThroughOriginal(jude3, quote, 1, jude3Groups, jude3Original) ?? []).map((i) => jude3[i]);
  // The two notes and the key term of «salvación»: with «τῆς» untied, they had no place in the verse.
  assert.deepEqual(through("περὶ τῆς κοινῆς ἡμῶν σωτηρίας"), ["sobre", "nuestra", "salvación", "común,"]);
  assert.deepEqual(through("τῆς & σωτηρίας"), ["salvación"]);
  assert.deepEqual(through("πᾶσαν σπουδὴν ποιούμενος γράφειν ὑμῖν"), ["haciendo", "todo", "esfuerzo", "por", "escribirles"]);
  assert.deepEqual(through("τῆς"), [], "una cita de la que el texto no dice nada no marca nada");
  assert.equal(matchHelpQuoteThroughOriginal(jude3, "χάρις", 1, jude3Groups, jude3Original), null, "y la que no está en el versículo se busca de la otra manera");
  // Without the original at hand, the same quotes are found too.
  const guessed = (quote: string) => matchHelpEntryToTokenIndicesByAlignment(jude3, quote, 1, jude3Groups).map((i) => jude3[i]);
  assert.deepEqual(guessed("περὶ τῆς κοινῆς ἡμῶν σωτηρίας"), ["sobre", "nuestra", "salvación", "común,"]);
  assert.deepEqual(guessed("τῆς & σωτηρίας"), ["salvación"]);
  assert.deepEqual(guessed("τῆς"), []);
  // And by the way the screens ask for it.
  const asked = alignedGatewayQuoteForHelpQuote({ verseText: jude3.join(" "), quote: "τῆς & σωτηρίας", occurrence: 1, alignments: { "JUD 1:3": jude3Groups }, book: "JUD", chapter: 1, verse: 3, original: jude3Original });
  assert.deepEqual(asked, { gatewayText: "salvación", writtenText: "salvación", tokenIndices: [8] });
});

test("de una palabra que el versículo dice dos veces se marca la de la cita, no la primera que aparece", () => {
  // Jude 1:4: «…la gracia de nuestro Dios en libertinaje y niegan a nuestro único Amo y Señor, Jesucristo».
  const four = tokenizeVersePlainText("la gracia de nuestro Dios en libertinaje y niegan a nuestro único Amo y Señor, Jesucristo.");
  const fourGroups: AlignmentGroup[] = [
    group(src("χάριτα"), tgt("la"), tgt("gracia")),
    group(src("Θεοῦ"), tgt("de"), tgt("Dios")),
    group(src("ἡμῶν", 1, 2), tgt("nuestro", 1, 2)),
    group(src("ἀσέλγειαν"), tgt("en"), tgt("libertinaje")),
    group(src("καὶ", 1, 2), tgt("y", 1, 2)),
    group(src("ἀρνούμενοι"), tgt("niegan"), tgt("a")),
    group(src("ἡμῶν", 2, 2), tgt("nuestro", 2, 2)),
    group(src("μόνον"), tgt("único")),
    group(src("Δεσπότην"), tgt("Amo")),
    group(src("καὶ", 2, 2), tgt("y", 2, 2)),
    group(src("Κύριον"), tgt("Señor")),
    group(src("Ἰησοῦν"), tgt("Jesucristo")),
  ];
  const fourOriginal = greek("Θεοῦ ἡμῶν χάριτα ἀσέλγειαν καὶ τὸν μόνον Δεσπότην καὶ Κύριον ἡμῶν Ἰησοῦν Χριστὸν ἀρνούμενοι");
  const quote = "τὸν μόνον Δεσπότην καὶ Κύριον ἡμῶν, Ἰησοῦν Χριστὸν, ἀρνούμενοι";
  assert.deepEqual((matchHelpQuoteThroughOriginal(four, quote, 1, fourGroups, fourOriginal) ?? []).map((i) => `${i}:${four[i]}`), ["8:niegan", "9:a", "10:nuestro", "11:único", "12:Amo", "13:y", "14:Señor,", "15:Jesucristo."]);
  // Guessed from the alignment alone it took the first «nuestro», of «nuestro Dios», and left the one quoted out.
  assert.ok(matchHelpEntryToTokenIndicesByAlignment(four, quote, 1, fourGroups).includes(3), "sin el original, sigue tomando el primero");
});

test("una palabra que el versículo dice dos veces con acentos distintos se marca solo donde la cita la dice", () => {
  // Esther 1:10: «הַ⁠מֶּ֖לֶךְ» of «the heart of the king» and «הַ⁠מֶּ֥לֶךְ» of «before the king», each the first of
  // its exact form. The quote is about the first: «ante el rostro del rey» was marked too.
  const ten = tokenizeVersePlainText("cuando el corazón del rey estaba alegre por el vino, los siete eunucos que servían ante el rostro del rey Asuero");
  const first = "הַ⁠מֶּ֖לֶךְ";
  const second = "הַ⁠מֶּ֥לֶךְ";
  const tenGroups: AlignmentGroup[] = [
    group(src("כְּ⁠ט֥וֹב"), tgt("cuando"), tgt("estaba"), tgt("alegre")),
    group(src("לֵב"), tgt("el", 1, 4), tgt("corazón"), tgt("del", 1, 2)),
    group(src(first), tgt("rey", 1, 2)),
    group(src("בַּ⁠יָּ֑יִן"), tgt("por"), tgt("el", 2, 4), tgt("vino,")),
    { sources: [src("פְּנֵ֖י"), src(second)], targets: [tgt("ante"), tgt("el", 4, 4), tgt("rostro"), tgt("del", 2, 2), tgt("rey", 2, 2)] },
  ];
  const tenOriginal = [first, second, "כְּ⁠ט֥וֹב", "לֵב", "בַּ⁠יָּ֑יִן", "פְּנֵ֖י"].map((content) => ({ content: content.normalize("NFC"), occurrence: 1 }));
  const order = ["כְּ⁠ט֥וֹב", "לֵב", first, "בַּ⁠יָּ֑יִן", "פְּנֵ֖י", second].map((content) => ({ content: content.normalize("NFC"), occurrence: 1 }));
  const marked = (matchHelpQuoteThroughOriginal(ten, `כְּ⁠ט֥וֹב לֵב־${first} בַּ⁠יָּ֑יִן`, 1, tenGroups, order) ?? []).map((i) => ten[i]);
  assert.ok(marked.includes("corazón") && marked.includes("vino,"), "marca lo que la cita dice");
  assert.ok(!marked.includes("rostro") && !marked.includes("ante"), `no marca «ante el rostro del rey»: ${marked.join(" ")}`);
  assert.equal(tenOriginal.length, 6);
});

// Nehemiah 2:1 as unfoldingWord's ULT has it aligned (git.door43.org, 30 November). «לְ⁠פָנָ֑י⁠ו» (with atnach) and
// «לְ⁠פָנָֽי⁠ו» (with silluq) are both «before his face», each the first of its exact form. The passage in «Estudiar»
// and the note under a verse place a help through the alignment alone, and a note about the first lit up both.
const nehText = "And it happened that, in the month of Nisan, in year 20 of Artaxerxes the king, wine was before his face. And I lifted the wine, and I gave it to the king, and I was not unpleasant before his face.";
const neh = tokenizeVersePlainText(nehText);
const atnach = "לְ⁠פָנָ֑י⁠ו";
const silluq = "לְ⁠פָנָֽי⁠ו";
const nehGroups: AlignmentGroup[] = [
  group(src("וַ⁠יְהִ֣י"), tgt("And", 1, 2), tgt("it", 1, 2), tgt("happened"), tgt("that")),
  group(src("בְּ⁠חֹ֣דֶשׁ"), tgt("in", 1, 2), tgt("the", 1, 4), tgt("month"), tgt("of", 1, 2)),
  group(src("נִיסָ֗ן"), tgt("Nisan")),
  group(src("שְׁנַ֥ת"), tgt("in", 2, 2), tgt("year")),
  group(src("עֶשְׂרִ֛ים"), tgt("20")),
  group(src("לְ⁠אַרְתַּחְשַׁ֥סְתְּא"), tgt("of", 2, 2), tgt("Artaxerxes")),
  group(src("הַ⁠מֶּ֖לֶךְ"), tgt("the", 2, 4), tgt("king", 1, 2)),
  group(src("יַ֣יִן"), tgt("wine", 1, 2)),
  group(src(atnach), tgt("was", 1, 2), tgt("before", 1, 2), tgt("his", 1, 2), tgt("face", 1, 2)),
  group(src("וָ⁠אֶשָּׂ֤א"), tgt("And", 2, 2), tgt("I", 1, 3), tgt("lifted")),
  { sources: [src("אֶת"), src("הַ⁠יַּ֨יִן֙")], targets: [tgt("the", 3, 4), tgt("wine", 2, 2)] },
  group(src("וָ⁠אֶתְּנָ֣⁠ה"), tgt("and", 1, 2), tgt("I", 2, 3), tgt("gave"), tgt("it", 2, 2)),
  group(src("לַ⁠מֶּ֔לֶךְ"), tgt("to"), tgt("the", 4, 4), tgt("king", 2, 2)),
  group(src("וְ⁠לֹא"), tgt("and", 2, 2)),
  group(src("הָיִ֥יתִי"), tgt("I", 3, 3), tgt("was", 2, 2)),
  group(src("וְ⁠לֹא"), tgt("not")),
  group(src("רַ֖ע"), tgt("unpleasant")),
  group(src(silluq), tgt("before", 2, 2), tgt("his", 2, 2), tgt("face", 2, 2)),
];

test("sin el original, una palabra que el versículo dice dos veces con acentos distintos se marca solo en la vez citada (NEH 2:1)", () => {
  const marks = (quote: string, occurrence = 1) => matchHelpEntryToTokenIndicesByAlignment(neh, quote, occurrence, nehGroups).map((i) => neh[i]).join(" ");
  // The notes a38p («face» as presence) and k1vf, a24b of unfoldingWord's tN for 2:1.
  assert.equal(marks(atnach), "was before his face.", "«לְ⁠פָנָ֑י⁠ו» es solo el primer «before his face»");
  assert.equal(marks(`יַ֣יִן ${atnach}`), "wine was before his face.");
  // A quote of the second one alone is the first of its exact form, and not the first «before his face» of the verse.
  assert.equal(marks(silluq), "before his face.", "«לְ⁠פָנָֽי⁠ו» es solo el segundo");
  // Note a31b: the second, after the words it goes with; «וְ⁠לֹא» is aligned in two places and both are marked.
  assert.equal(marks(`וְ⁠לֹא־הָיִ֥יתִי רַ֖ע ${silluq}`), "and I was not unpleasant before his face.");
  // A quote whose accents are not the verse's (a help written by hand) is still found, by its bare letters.
  assert.equal(marks("לְפָנָיו"), "was before his face.");
  assert.equal(marks("לְפָנָיו", 2), "before his face.");
  // What the other text says for a touched word goes through the same original word: the second «face» is only the
  // second «before his face», and not «When it was time to serve the wine» of the first one too.
  const same = (index: number) => tokensSayingTheSame({ from: { tokens: neh, groups: nehGroups }, indices: [index], to: { tokens: neh, groups: nehGroups } }).map((i) => neh[i]).join(" ");
  assert.equal(same(neh.lastIndexOf("face.")), "before his face.", "lo que dice el otro texto por el segundo «face»");
  assert.equal(same(neh.indexOf("face.")), "was before his face.");
  // A word the other text has aligned without its accents is still found, by its bare letters, and the words it has
  // with them keep telling the two apart.
  const strip = (content: string) => content.normalize("NFD").replace(/[֑-֯]/g, "");
  const mixed = nehGroups.map((row) => (row.sources.some((source) => source.content === silluq) ? { ...row, sources: row.sources.map((source) => ({ ...source, content: strip(source.content) })) } : row));
  assert.equal(tokensSayingTheSame({ from: { tokens: neh, groups: nehGroups }, indices: [neh.lastIndexOf("face.")], to: { tokens: neh, groups: mixed } }).map((i) => neh[i]).join(" "), "before his face.");
  assert.equal(tokensSayingTheSame({ from: { tokens: neh, groups: nehGroups }, indices: [neh.indexOf("face.")], to: { tokens: neh, groups: mixed } }).map((i) => neh[i]).join(" "), "was before his face.");
  // A word the other text has with its accents does not also take an unaccented word with the same letters.
  const plainTwin = [...nehGroups, group(src(strip(atnach)), tgt("I", 3, 3))];
  assert.equal(tokensSayingTheSame({ from: { tokens: neh, groups: nehGroups }, indices: [neh.lastIndexOf("face.")], to: { tokens: neh, groups: plainTwin } }).map((i) => neh[i]).join(" "), "before his face.");
  // A quote with the verse's accents counts its occurrence over that form: the atnach one is said once, so a second
  // one is nowhere, and the silluq one is not taken in its place.
  assert.equal(marks(atnach, 2), "");
  // A quote of two parts, one of them the repeated word.
  assert.equal(marks(`יַ֣יִן & ${silluq}`), "wine before his face.");
});

test("al tocar el segundo «face» de NEH 2:1 en el editor del borrador salen solo sus notas, no la del primero (#140)", () => {
  // The draft editor opens a touched word's helps with `studyVerse` and `notesAtWord`, as «Estudiar» does (since #144;
  // the loose `helpQuoteMatchesWord` of the old filter is no longer on that path). The notes of unfoldingWord's tN for
  // 2:1 as they are on git.door43.org (1 December), with their quotes and occurrences.
  const tn: StudyHelp[] = [
    ["a23b", "וַ⁠יְהִ֣י"],
    ["a25b", "בְּ⁠חֹ֣דֶשׁ נִיסָ֗ן שְׁנַ֥ת עֶשְׂרִ֛ים לְ⁠אַרְתַּחְשַׁ֥סְתְּא הַ⁠מֶּ֖לֶךְ"],
    ["h3hu", "בְּ⁠חֹ֣דֶשׁ נִיסָ֗ן"],
    ["l63f", "שְׁנַ֥ת עֶשְׂרִ֛ים לְ⁠אַרְתַּחְשַׁ֥סְתְּא הַ⁠מֶּ֖לֶךְ"],
    ["k1vf", `יַ֣יִן ${atnach}`],
    ["a24b", `יַ֣יִן ${atnach}`],
    ["a29b", "וָ⁠אֶשָּׂ֤א אֶת־הַ⁠יַּ֨יִן֙ וָ⁠אֶתְּנָ֣⁠ה לַ⁠מֶּ֔לֶךְ"],
    ["a31b", `וְ⁠לֹא־הָיִ֥יתִי רַ֖ע ${silluq}`],
    ["a33b", "וְ⁠לֹא־הָיִ֥יתִי"],
    ["a38p", atnach],
  ].map(([id, quote]) => ({ id, title: id, body: "", quote, occurrence: 1, verse: 1 }));
  const ult: StudySource = { short: "ULT", verses: { 1: nehText }, alignments: { "NEH 2:1": nehGroups } };
  const verse = studyVerse({ source: ult, book: "NEH", chapter: 2, verse: 1, notes: tn, keywords: [], questions: [] });
  const faces = verse.words.filter((word) => word.text.startsWith("face")).map((word) => word.index);
  assert.equal(faces.length, 2, "el versículo dice «face» dos veces");
  const ids = (index: number) => notesAtWord(verse, index).map((row) => row.help.id).join(" ");
  assert.equal(ids(faces[1]!), "a31b", "el segundo «face» trae solo la nota que lo cita");
  assert.equal(ids(faces[0]!), "k1vf a24b a38p", "el primero trae las suyas");
});

test("en la revisión del versículo, la cita de cada nota se marca en el TPL y en el TPS, cada uno por su alineación", () => {
  // The TPS says it in other words, and is aligned on its own: «Θεοῦ» is «Dios» there, without the «de».
  const tps = "Pablo sirve a Dios y es apóstol de Jesucristo";
  const tpsGroups: AlignmentGroup[] = [group(src("Παῦλος"), tgt("Pablo")), group(src("δοῦλος"), tgt("sirve"), tgt("a")), group(src("Θεοῦ", 1, 2), tgt("Dios")), group(src("ἀπόστολος"), tgt("es"), tgt("apóstol")), group(src("Ἰησοῦ"), tgt("de"), tgt("Jesucristo"))];
  const texts = { tpl: { verses: { 1: verse }, alignments: { "TIT 1:1": groups } }, tps: { verses: { 1: tps }, alignments: { "TIT 1:1": tpsGroups } } };
  const marks = (quote: string, occurrence = 1) => helpQuoteInTexts({ texts, help: { quote, occurrence, chapter: 1, verse: 1 }, book: "TIT" });
  assert.deepEqual(marks("δοῦλος Θεοῦ"), { tpl: { gatewayText: "siervo de Dios", writtenText: "siervo de Dios", tokenIndices: [1, 2, 3] }, tps: { gatewayText: "sirve a Dios", writtenText: "sirve a Dios", tokenIndices: [1, 2, 3] } });
  // The second «Θεοῦ» the TPS does not say: marked in the TPL alone, so it is seen that the TPS leaves it out.
  assert.deepEqual(marks("Θεοῦ", 2), { tpl: { gatewayText: "de Dios", writtenText: "de Dios", tokenIndices: [15, 16] }, tps: { gatewayText: null, writtenText: null, tokenIndices: [] } });
  assert.deepEqual(helpQuoteInTexts({ texts: { ...texts, tps: { verses: { 1: tps } } }, help: { quote: "δοῦλος", occurrence: 1, chapter: 1, verse: 1 }, book: "TIT" }).tps, { gatewayText: null, writtenText: null, tokenIndices: [] }, "un texto sin alinear no marca nada");
  assert.deepEqual(helpQuoteInTexts({ texts, help: { chapter: 1, verse: 1 }, book: "TIT" }), { tpl: { gatewayText: null, writtenText: null, tokenIndices: [] }, tps: { gatewayText: null, writtenText: null, tokenIndices: [] } }, "una ayuda sin cita no marca nada");
});

console.log(`\nverify-help-quote: ${passed} checks passed.`);
