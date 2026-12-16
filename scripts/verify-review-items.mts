/**
 * What a reviewer is shown: the passage piece by piece, with what changed, never a file diff.
 *
 *   npm run verify:review-items
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canPairReviewLines, articleItems, changedSince, filesThen, diffWords, lastPieceToSee, secondRoundFor, introItems, parseRefComment, pendingParts, refComment, reviewItems, reviewedFilename, reviewedTexts, articlesToReview, wordsKnownFrom } from "../src/domain/reviewItems";
import { introPieceRef, pieceRef } from "../src/domain/articleBlocks";
import { commentPlace, commentsOnVerses, helpRowRef, placedMessage, plainLine } from "../src/domain/commentPlace";
import { commentNotice, placedLine } from "../src/domain/noticeText";
import { canResolveComment, glossaryComment, openComments, resolutionComment, reviewCommentsFrom, isBareRequest, type ReviewComment } from "../src/domain/reviewComments";
import { localizeThread } from "../src/domain/threadNames";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const range = { chapter: 1, from: 1, to: 3 };
const aligned = String.raw`\id 3JN
\c 1
\p
\v 1 \zaln-s |x-strong="G35880" x-content="ὁ"\*\w El|x-occurrence="1" x-occurrences="1"\w*\zaln-e\* \zaln-s |x-strong="G42450"\*\w anciano|x-occurrence="1" x-occurrences="1"\w*\zaln-e\* \w a|x-occurrence="1"\w* \w Gayo|x-occurrence="1"\w*
\v 2 Amado, oro por ti.
\v 3
\v 4 Fuera del pasaje.
`;
const draft = String.raw`\id 3JN
\c 1
\p
\v 1 El anciano al amado Gayo
\v 2 Amado, oro por ti.
\v 3 Me alegré mucho.
\v 4 Otro texto.
`;

test("se revisa el pasaje versículo por versículo, en texto limpio: sin marcas de alineación ni el resto del libro", () => {
  const items = reviewItems({ filename: "65-3JN.usfm", now: draft, before: aligned, range });
  assert.deepEqual(items.map((item) => [item.ref, item.state]), [["1:1", "changed"], ["1:2", "same"], ["1:3", "new"]]);
  assert.equal(items[0]!.before, "El anciano a Gayo");
  assert.ok(!items.some((item) => /zaln|x-strong|\\w/.test(item.now + item.before)));
});

test("un versículo sin escribir se dice vacío, y uno que ya no está, quitado", () => {
  const items = reviewItems({ filename: "65-3JN.usfm", now: "\\c 1\n\\v 1\n\\v 2\n", before: "\\c 1\n\\v 1 Antes\n\\v 2\n", range });
  assert.deepEqual(items.map((item) => item.state), ["removed", "empty"]);
});

test("lo que cambió se marca por palabras", () => {
  const parts = diffWords("El anciano a Gayo", "El anciano al amado Gayo");
  assert.deepEqual(parts.filter((part) => part.kind !== "same").map((part) => [part.kind, part.text.trim()]), [["removed", "a"], ["added", "al amado"]]);
  assert.equal(parts.filter((part) => part.kind !== "removed").map((part) => part.text).join(""), "El anciano al amado Gayo");
  assert.deepEqual(diffWords("", "Nuevo"), [{ text: "Nuevo", kind: "added" }]);
});

test("en una ayuda se revisan las filas del pasaje: las nuevas, las cambiadas y las quitadas", () => {
  const head = "Reference\tID\tTags\tSupportReference\tQuote\tOccurrence\tNote";
  const before = [head, "front:intro\tabcd\t\t\t\t0\tIntro", "1:1\ta001\t\t\tὁ πρεσβύτερος\t1\tNota vieja", "1:2\ta002\t\t\tx\t1\tSe quita", "1:9\ta009\t\t\tx\t1\tFuera"].join("\n");
  const now = [head, "front:intro\tabcd\t\t\t\t0\tIntro", "1:1\ta001\t\t\tὁ πρεσβύτερος\t1\tNota nueva", "1:3\ta003\t\t\ty\t1\tRecién escrita", "1:9\ta009\t\t\tx\t1\tFuera cambiada"].join("\n");
  const items = reviewItems({ filename: "tn_3JN.tsv", now, before, range });
  assert.deepEqual(items.map((item) => [item.key, item.ref, item.state]), [["a001", "1:1", "changed"], ["a002", "1:2", "removed"], ["a003", "1:3", "new"]]);
  assert.deepEqual(reviewItems({ filename: "manifest.yaml", now: "a", before: "b", range }), []);
  // What the row says is told apart from the columns that place it: nobody reviews an address, a line of Greek and a number.
  assert.deepEqual(items[0]!.help, { text: "Nota nueva", before: "Nota vieja", quote: "ὁ πρεσβύτερος", occurrence: 1 });
  assert.deepEqual(items[1]!.help, { text: "", before: "Se quita", quote: "x", occurrence: 1 }, "de la que se quitó queda lo que decía");
  assert.deepEqual(items[2]!.help, { text: "Recién escrita", before: "", quote: "y", occurrence: 1 });
});

test("de una pregunta se revisa la pregunta y su respuesta", () => {
  const head = "Reference\tID\tTags\tQuote\tOccurrence\tQuestion\tResponse";
  const before = [head, "1:1\tq001\t\t\t\tWho wrote this letter?\tThe elder wrote it."].join("\n");
  const now = [head, "1:1\tq001\t\t\t\t¿Quién escribió esta carta?\tLa escribió el anciano."].join("\n");
  const [item] = reviewItems({ filename: "tq_3JN.tsv", now, before, range });
  assert.deepEqual(item!.help, { text: "¿Quién escribió esta carta?", before: "Who wrote this letter?", secondary: "La escribió el anciano.", beforeSecondary: "The elder wrote it." });
  assert.equal(item!.state, "changed");
});

test("un comentario sobre un versículo dice cuál, y se vuelve a encontrar junto a él", () => {
  const body = refComment("3jn", "1:2", " ¿«amado» o «querido»? ");
  assert.equal(body, "**3JN 1:2** — ¿«amado» o «querido»?");
  assert.deepEqual(parseRefComment(body), { ref: "1:2", text: "¿«amado» o «querido»?" });
  assert.deepEqual(parseRefComment("Buen trabajo"), { ref: "", text: "Buen trabajo" });
});

test("un borrador de artículos se revisa artículo por artículo, nombrado por su título", () => {
  const items = articleItems([
    { filename: "translate/figs-metaphor/01.md", now: "### Descripción\n\nUna metáfora es…", before: "### Description\n\nA metaphor is…" },
    { filename: "translate/figs-metaphor/title.md", now: "Metáfora", before: "" },
    { filename: "bible/kt/love.md", now: "# amor, amar\n\nIgual.", before: "# amor, amar\n\nIgual." },
    { filename: "tn_3JN.tsv", now: "x", before: "" },
  ]);
  assert.deepEqual(items.map((item) => [item.ref, item.state]), [["Descripción", "changed"], ["figs-metaphor (title)", "new"], ["amor, amar", "same"]]);
  assert.deepEqual(parseRefComment(refComment("3jn", "amor, amar", "Falta el segundo sentido.")), { ref: "amor, amar", text: "Falta el segundo sentido." });
});

test("la introducción que un borrador de notas tradujo se revisa con él, como el texto largo que es", () => {
  const head = "Reference\tID\tTags\tSupportReference\tQuote\tOccurrence\tNote";
  const file = (book: string, one: string, two: string) => [head, `front:intro\tbk01\t\t\t\t0\t${book}`, `1:intro\tch01\t\t\t\t0\t${one}`, `2:intro\tch02\t\t\t\t0\t${two}`, "1:1\ta001\t\t\tx\t1\tNota"].join("\n");
  const before = file("# Introduction\\n\\nJude wrote this letter.", "# Jude 1 General Notes", "# Chapter 2");
  const now = file("# Introducción\\n\\nJudas escribió esta carta.", "# Jude 1 General Notes", "# Capítulo 2");
  // The book's was translated; chapter 1's was not, and nobody says it is of this passage; chapter 2's is of another chapter.
  assert.deepEqual(introItems(now, before, 1), [{ key: "bk01", chapter: undefined, now: "# Introducción\n\nJudas escribió esta carta.", before: "# Introduction\n\nJude wrote this letter." }]);
  // The plan gave chapter 1's to this passage: it is seen although the draft left it as it was.
  assert.deepEqual(introItems(now, before, 1, (id) => id === "ch01").map((row) => [row.key, row.chapter, row.now === row.before]), [["bk01", undefined, false], ["ch01", 1, true]]);
  assert.deepEqual(introItems(before, before, 1), [], "un borrador que no tocó ninguna no trae ninguna");
  assert.deepEqual(introItems("Reference\tID\tQuestion\tResponse\n1:1\tq1\t¿Quién?\tJudas", "", 1), [], "las preguntas no tienen introducciones");
});

test("lo que otro pasaje entregó después de abrir la rama del borrador no se revisa como suyo", () => {
  const head = "Reference\tID\tTags\tSupportReference\tQuote\tOccurrence\tNote";
  const file = (book: string, one: string, row10: string) => [head, `front:intro\tbk01\t\t\t\t0\t${book}`, `1:intro\tch01\t\t\t\t0\t${one}`, `1:10\ta010\t\t\tx\t1\t${row10}`].join("\n");
  // NEH 1:10–11: its branch was cut while the introductions were in English; 1:1–3 translated them into the team's
  // text afterwards, and someone fixed the row of 1:10 there too. The draft translated only its own row.
  const start = file("# Introduction to Nehemiah", "# Nehemiah 1 Chapter Introduction", "Nehemiah prays.");
  const base = file("# Introducción a Nehemías", "# Introducción al capítulo 1", "Nehemías ora (corregida).");
  const draft = file("# Introduction to Nehemiah", "# Nehemiah 1 Chapter Introduction", "Nehemías ora.");
  const texts = reviewedTexts({ head: draft, base, start });
  assert.equal(texts.before, start, "se compara con el texto del equipo tal como estaba al abrir la rama");
  assert.deepEqual(introItems(texts.now, texts.before, 1), [], "las introducciones que tradujo otro pasaje no se muestran");
  const [row] = reviewItems({ filename: "tn_NEH.tsv", ...texts, range: { chapter: 1, from: 10, to: 11 } });
  assert.deepEqual([row?.key, row?.help?.before, row?.help?.text], ["a010", "Nehemiah prays.", "Nehemías ora."], "la fila del pasaje muestra lo que el borrador cambió, no lo que cambió el equipo");
  // The first passage of the chapter still sees them: the plan gave them to it.
  assert.deepEqual(introItems(texts.now, texts.before, 1, (id) => id === "bk01" || id === "ch01").map((intro) => intro.key), ["bk01", "ch01"]);
  // Without the starting point (Door43 did not say it), the team's text of today; once the draft is in the team's
  // text and its branch is gone, the team's text, unchanged.
  assert.deepEqual(reviewedTexts({ head: draft, base }), { now: draft, before: base });
  assert.deepEqual(reviewedTexts({ head: null, base, start }), { now: base, before: base });
  // A file the draft created: someone else may have created it on the team's text since, but all of it is the draft's.
  assert.deepEqual(reviewedTexts({ head: draft, base, start: null }), { now: draft, before: "" });
});

test("un comentario sobre un párrafo de una introducción dice de cuál, y se vuelve a encontrar", () => {
  assert.equal(introPieceRef(undefined, 2), "intro ¶3");
  assert.equal(introPieceRef(1, 0), "1:intro ¶1");
  for (const ref of [introPieceRef(undefined, 2), introPieceRef(1, 0)]) {
    assert.deepEqual(parseRefComment(refComment("jud", ref, "Falta una frase.")), { ref, text: "Falta una frase." }, ref);
  }
});

test("de una pregunta se dice aparte si falta traducir la pregunta o su respuesta", () => {
  const source = { text: "What did the condemned and ungodly men do?", secondary: "They changed the grace of God into sexual immorality and denied Jesus Christ." };
  const none = new Set<string>();
  // The question was translated and its answer left as it was: judged together they read as half translated.
  const half = { text: "¿Qué hicieron los hombres condenados e impíos?", secondary: source.secondary };
  assert.deepEqual(pendingParts(half, source, none), { text: false, secondary: true });
  assert.deepEqual(pendingParts({ text: source.text, secondary: "Cambiaron la gracia de Dios en inmoralidad sexual y negaron a Jesucristo." }, source, none), { text: true, secondary: false });
  assert.deepEqual(pendingParts({ text: half.text, secondary: "Cambiaron la gracia de Dios en inmoralidad sexual y negaron a Jesucristo." }, source, none), { text: false, secondary: false });
  assert.deepEqual(pendingParts(source, source, none), { text: true, secondary: true });
  // A note has one part, and a row whose source was not read is not said to be missing.
  assert.deepEqual(pendingParts({ text: "Here Jude speaks of himself." }, { text: "Here Jude speaks of himself." }, none), { text: true, secondary: false });
  assert.deepEqual(pendingParts(half, undefined, none), { text: false, secondary: false });
  // What is known to be of the team's language comes from the part that was translated, not from the one left in English.
  const known = wordsKnownFrom(half, source);
  assert.ok(known.includes("hombres") && !known.includes("grace"), known.join(" "));
});

test("un comentario sobre una nota nombra esa nota, no solo su versículo: diez notas pueden ser de un versículo", () => {
  const ref = helpRowRef("1:3", "x7k2");
  assert.equal(ref, "1:3 §x7k2");
  const written = refComment("jud", ref, "Falta traducir esto.");
  assert.deepEqual(parseRefComment(written), { ref, text: "Falta traducir esto." }, "se vuelve a encontrar bajo su nota");
  assert.deepEqual(commentPlace(ref), { kind: "help", ref: "1:3", id: "x7k2" });
  assert.notEqual(parseRefComment(written).ref, "1:3", "no es de todas las notas del versículo");
  // In a notice and under a task it is told by its verse: the id of the row is for the tools.
  assert.equal(placedLine(written, "es"), "1:3 — Falta traducir esto.");
  assert.equal(placedMessage("JUD 1:3 §x7k2 — Falta traducir esto.")?.place.kind, "help", "sin sus marcas, sigue diciendo el lugar");
  // A row without an id of its own (its place among the rows stands for it) is named by the verse, as before.
  assert.equal(helpRowRef("1:3", "1:3#4"), "1:3");
  assert.equal(helpRowRef("1:3", ""), "1:3");
  // A comment from before, about the verse: still read as it was.
  assert.deepEqual(parseRefComment(refComment("jud", "1:3", "¿«llamados» o «convocados»?")), { ref: "1:3", text: "¿«llamados» o «convocados»?" });
});

test("de un comentario se saca el lugar del que habla, para decirlo con palabras y no con su dirección", () => {
  assert.deepEqual(commentPlace("1:3"), { kind: "verse", ref: "1:3" });
  assert.deepEqual(commentPlace("1:3-4"), { kind: "verse", ref: "1:3–4" });
  assert.deepEqual(commentPlace(pieceRef("translate/figs-pastforfuture/01.md", 1)), { kind: "paragraph", article: "figs-pastforfuture", index: 1 });
  assert.deepEqual(commentPlace(pieceRef("translate/figs-pastforfuture/title.md", 0)), { kind: "title", article: "figs-pastforfuture" });
  assert.deepEqual(commentPlace(pieceRef("translate/figs-pastforfuture/sub-title.md", 0)), { kind: "subtitle", article: "figs-pastforfuture" });
  assert.deepEqual(commentPlace(introPieceRef(undefined, 2)), { kind: "intro", index: 2 });
  assert.deepEqual(commentPlace(introPieceRef(1, 0)), { kind: "intro", chapter: 1, index: 0 });
  assert.equal(commentPlace("amor, amar"), null, "un comentario antiguo, nombrado por un título, no dice un lugar");

  const written = refComment("jud", pieceRef("translate/figs-pastforfuture/01.md", 1), "figura retorica o literaria?");
  assert.deepEqual(placedMessage(written), { ref: "figs-pastforfuture ¶2", place: { kind: "paragraph", article: "figs-pastforfuture", index: 1 }, text: "figura retorica o literaria?" });
  // The line under a task shows the message without its marks: the place is still told.
  assert.deepEqual(placedMessage("JUD figs-pastforfuture ¶2 — figura retorica o literaria?")?.place, { kind: "paragraph", article: "figs-pastforfuture", index: 1 });
  assert.equal(placedMessage("Buen trabajo"), null);
  assert.equal(placedMessage("JUD es corto — y directo"), null, "la frase de alguien no es un lugar");
  assert.equal(placedMessage("@valeska Pido cambios: revisa la introducción"), null);
});

test("un párrafo se cita en una línea de palabras, sin las marcas de su formato", () => {
  assert.equal(plainLine("### Descripción"), "Descripción");
  assert.equal(plainLine("> **Booz** dijo: «El Señor sea con ustedes». (Rut 2:4)"), "Booz dijo: «El Señor sea con ustedes». (Rut 2:4)");
  assert.equal(plainLine("*   Ver [[rc://*/ta/man/translate/figs-idiom]] y [la nota](../01/03.md)."), "Ver figs-idiom y la nota.");
  assert.equal(plainLine("1. Uno\n2. Dos"), "Uno Dos");
});

test("donde se muestra un comentario fuera de su herramienta, el lugar se dice con palabras", () => {
  const body = refComment("jud", pieceRef("translate/figs-pastforfuture/01.md", 1), "figura retorica o literaria?");
  assert.equal(placedLine(body, "es"), "Párrafo 2 — figura retorica o literaria?");
  assert.equal(placedLine(body, "pt"), "Parágrafo 2 — figura retorica o literaria?");
  assert.equal(placedLine(refComment("jud", pieceRef("translate/figs-pastforfuture/title.md", 0), "Falta."), "es"), "Título — Falta.");
  assert.equal(placedLine(refComment("jud", introPieceRef(undefined, 8), "Falta."), "es"), "Introducción al libro · párrafo 9 — Falta.");
  assert.equal(placedLine(refComment("jud", introPieceRef(1, 0), "Falta."), "es"), "Introducción al capítulo 1 · párrafo 1 — Falta.");
  assert.equal(placedLine(refComment("jud", "1:3", "¿«amados»?"), "es"), "1:3 — ¿«amados»?");
  assert.equal(placedLine("Buen trabajo", "es"), "Buen trabajo");
  // The notice on a phone's lock screen: who said it and about what, without the address or its marks.
  const notice = commentNotice({ issue: { number: 263, title: "JUD Predictive Past · Academia" }, body, author: "abelper8", mentioned: false }, "es");
  assert.equal(notice.body, "abelper8: Párrafo 2 — figura retorica o literaria?");
});

test("un comentario queda abierto hasta que quien lo dejó lo da por resuelto, y mientras tanto sostiene la revisión", () => {
  const said = (id: number, login: string, body: string) => ({ id, body, created_at: `2026-10-05T00:0${id}:00Z`, user: { login } });
  const first = said(1, "bob", refComment("jud", "figs-pastforfuture ¶2", "figura retorica o literaria?"));
  const answer = said(2, "alice", refComment("jud", "figs-pastforfuture ¶2", "Lo cambié a «literaria»."));
  const general = said(3, "bob", "@alice Pido cambios: revisa también el título.");
  const rows = [first, answer, general];
  const open = (list: typeof rows) => openComments(reviewCommentsFrom(list, "alice"), "alice").map((row) => row.id);
  assert.deepEqual(open(rows), [1, 3], "lo que dijo quien revisa está abierto; lo que responde la autora no sostiene nada");

  const [comment] = reviewCommentsFrom(rows, "alice");
  assert.equal(canResolveComment(comment!, "bob", { draftAuthor: "alice" }), true, "lo resuelve quien lo dejó");
  assert.equal(canResolveComment(comment!, "alice", { draftAuthor: "alice" }), false, "nunca la autora del borrador");
  assert.equal(canResolveComment(comment!, "carol", { draftAuthor: "alice" }), false, "ni otra persona cualquiera");
  assert.equal(canResolveComment(comment!, "carol", { draftAuthor: "alice", canManage: true }), true, "sí quien coordina, por si quien lo dejó ya no está");

  const resolved = [...rows, said(4, "bob", resolutionComment(comment!, 263))];
  assert.deepEqual(open(resolved), [3]);
  assert.deepEqual(reviewCommentsFrom(resolved, "alice")[0]!.resolved, { by: "bob", at: "2026-10-05T00:04:00Z" });
  assert.equal(reviewCommentsFrom(resolved, "alice").length, 3, "dar por resuelto no es un comentario más de la lista");
  // Opened again by the same hand: the last word says how it stands.
  assert.deepEqual(open([...resolved, said(5, "bob", resolutionComment(comment!, 263, true))]), [1, 3]);
  // The author of the draft does not close what was said about it, whatever they write on the review.
  assert.deepEqual(open([...rows, said(4, "alice", resolutionComment(comment!, 263))]), [1, 3]);
  assert.equal(localizeThread("Comentario resuelto: figura retorica o literaria?", "pt"), "Comentário resolvido: figura retorica o literaria?");
});

test("un comentario del que salió una entrada del glosario lo dice a todos, lo guarde quien lo guarde", () => {
  const said = (id: number, login: string, body: string) => ({ id, body, user: { login }, created_at: `2026-10-06T00:0${id}:00Z` });
  const rows = [said(1, "bob", refComment("JUD", "1:1", "En el TPS decimos «Mesías», no «Cristo».")), said(2, "bob", refComment("JUD", "1:2", "Falta una coma."))];
  const [first] = reviewCommentsFrom(rows, "alice");
  const event = glossaryComment(first!, 13, "«Messiah» → «Mesías»", "me01");
  const after = reviewCommentsFrom([...rows, said(3, "bob", event)], "alice");
  assert.deepEqual(after.map((row) => row.glossary), ["me01", undefined]);
  assert.equal(after.length, 2, "decirlo no es un comentario más de la lista");
  assert.deepEqual(openComments(after, "alice").map((row) => row.id), [1, 2], "guardar la decisión no da el comentario por resuelto");
  // The author of the draft may be who keeps it: it counts the same.
  assert.equal(reviewCommentsFrom([...rows, said(3, "alice", event)], "alice")[0]!.glossary, "me01");
  assert.equal(localizeThread("En el glosario: «Messiah» → «Mesías»", "pt"), "No glossário: «Messiah» → «Mesías»");
});

test("el mensaje que la revisión escribe sola al pedir cambios no es un comentario por resolver", () => {
  // The sentences are the app's own, in both languages: if one is reworded, this says so.
  const es = JSON.parse(readFileSync(new URL("../src/i18n/locales/es.json", import.meta.url), "utf8")) as Record<string, string>;
  const pt = JSON.parse(readFileSync(new URL("../src/i18n/locales/pt.json", import.meta.url), "utf8")) as Record<string, string>;
  const said = (lang: Record<string, string>, n: number) => `@alice ${lang["rv.changesAsked"]} ${lang[n === 1 ? "rv.changesAutoOne" : "rv.changesAutoMany"]!.replace("{n}", String(n))}`;
  const row = (id: number, text: string, ref = ""): ReviewComment => ({ id, by: "bob", ref, text, at: "2026-10-06T10:00:00Z" });
  const all = [row(1, "Falta una frase.", "1:3"), row(2, said(es, 1)), row(3, said(es, 4)), row(4, said(pt, 1)), row(5, said(pt, 3)), row(6, `@alice ${es["rv.changesAsked"]} revisa la puntuación de todo el pasaje.`)];
  assert.deepEqual(openComments(all, "alice").map((c) => c.id), [1, 6], "lo que alguien escribió al pedir cambios sí se atiende");
  // Published before 9 November, when the Spanish still said «Te dejé»: they stay in the reviews already open.
  for (const n of [1, 3]) assert.equal(isBareRequest(row(9, `@alice Pido cambios: Te dejé ${n} ${n === 1 ? "comentario" : "comentarios"} en el borrador.`)), true, `«Te dejé ${n}»`);
  // Without the name of the author (the reviewer was the author's coordinator, or the name was not known).
  assert.equal(isBareRequest(row(10, `${es["rv.changesAsked"]} ${es["rv.changesAutoOne"]!.replace("{n}", "1")}`)), true, "sin la mención también");
  assert.equal(isBareRequest(row(7, said(es, 2), "1:3")), false, "puesto en un versículo, es un comentario de ese versículo");
  // Sent back because parts are still untranslated: that is seen in the draft, and holds nothing as a comment.
  const unfinished = (lang: Record<string, string>, n: number) => `@alice ${lang["rv.changesAsked"]} ${lang[n === 1 ? "rv.missingAutoOne" : "rv.missingAutoMany"]!.replace("{n}", String(n))}`;
  for (const text of [unfinished(es, 1), unfinished(es, 10), unfinished(pt, 1), unfinished(pt, 10)]) assert.equal(isBareRequest(row(8, text)), true, text);
});

test("un comentario se muestra sobre el versículo del que habla (B5)", () => {
  const row = (id: number, ref: string): ReviewComment => ({ id, by: "bea", ref, text: "Falta una frase.", at: "2026-11-24T10:00:00Z" });
  const ids = (rows: ReviewComment[]) => rows.map((c) => c.id);
  const on13 = row(1, "1:3");
  assert.deepEqual(ids(commentsOnVerses([on13], 1, 3, 3)), [1], "un comentario sobre 1:3 está en el versículo 3");
  assert.deepEqual(ids(commentsOnVerses([on13], 1, 2, 3)), [1], "y en la fila 2–3");
  assert.deepEqual(ids(commentsOnVerses([on13], 1, 4, 4)), [], "y no en 1:4");
  const range = row(2, parseRefComment(refComment("est", "1:2-3", "Une los dos.")).ref);
  for (const verse of [2, 3]) assert.deepEqual(ids(commentsOnVerses([range], 1, verse, verse)), [2], `un comentario sobre un rango aparece en ${verse}`);
  assert.deepEqual(ids(commentsOnVerses([range], 1, 3, 5)), [2], "y en una fila que se cruza con él");
  assert.deepEqual(ids(commentsOnVerses([range], 1, 4, 5)), [], "pero no en la que no lo toca");
  assert.deepEqual(ids(commentsOnVerses([row(3, "")], 1, 1, 30)), [], "un comentario sin lugar no está en ningún versículo");
  assert.deepEqual(ids(commentsOnVerses([row(4, "2:3")], 1, 1, 30)), [], "un comentario de otro capítulo no entra");
  assert.deepEqual(ids(commentsOnVerses([row(5, "1:3a"), row(6, "1:3 §x7k2")], 1, 3, 3)), [5, 6], "la mitad de un versículo y una fila de ayuda son de ese versículo");
  assert.deepEqual(ids(commentsOnVerses([row(7, "amor, amar")], 1, 1, 30)), [], "un comentario sobre un artículo no es de un versículo");
});

const returnedAt = { assignees: ["ana", "Beto"], approvals: [], returned: { sha: "abc123", seated: ["Ana", "beto"] } };

test("solo quien estaba sentado ve la segunda vuelta", () => {
  assert.equal(secondRoundFor(returnedAt as never, "ANA"), "abc123", "sin importar mayúsculas");
  assert.equal(secondRoundFor(returnedAt as never, "carla"), null, "quien se sentó después lee una primera vuelta");
  assert.equal(secondRoundFor({ assignees: ["ana"], approvals: [] } as never, "ana"), null, "sin versión anotada, nada");
});

test("cambió un versículo de cuatro", () => {
  const then = ["\\id 3JN", "\\c 1", "\\p", "\\v 1 Uno.", "\\v 2 Dos.", "\\v 3 Tres.", "\\v 4 Cuatro.", ""].join("\n");
  const now = then.replace("Tres.", "Tres cambiado.");
  const four = { chapter: 1, from: 1, to: 4 };
  assert.deepEqual(changedSince({ filename: "3JN.usfm", now, then, range: four }), ["1:3"]);
  assert.deepEqual(changedSince({ filename: "3JN.usfm", now: then, then, range: four }), []);
});

test("versículos partidos, puentes y borrados: solo lo que cambió, en orden de lectura", () => {
  const base = ["\\id 3JN", "\\c 1", "\\p", "\\v 1 Uno.", "\\v 2a Dos a.", "\\v 2b Dos b.", "\\v 3-4 Tres y cuatro.", "\\v 5 Cinco.", ""].join("\n");
  const five = { chapter: 1, from: 1, to: 5 };
  const run = (now: string) => changedSince({ filename: "3JN.usfm", now, then: base, range: five });
  assert.deepEqual(run(base), [], "segmentos iguales no cambian");
  assert.deepEqual(run(base.replace("Dos b.", "Dos b nuevo.")), ["1:2b"]);
  assert.deepEqual(run(base.replace("Tres y cuatro.", "Tres y cuatro nuevo.")), ["1:3–4"]);
  assert.deepEqual(run(base.replace("\\v 2a Dos a.\n", "").replace("Cinco.", "Cinco nuevo.")), ["1:2a", "1:5"], "un versículo borrado cuenta, en su lugar");
});

test("una fila de ayuda cambió, otra no, otra se borró", () => {
  const head = "Reference\tID\tNote";
  const then = [head, "1:1\ta1b2\tUna.", "1:2\tc3d4\tDos.", "1:3\te5f6\tTres."].join("\n");
  const now = [head, "1:1\ta1b2\tUna distinta.", "1:2\tc3d4\tDos."].join("\n");
  assert.deepEqual(changedSince({ filename: "tn_3JN.tsv", now, then, range }).sort(), [helpRowRef("1:1", "a1b2"), helpRowRef("1:3", "e5f6")].sort());
});

test("un párrafo de un artículo cambió", () => {
  const source = "# Metaphor\n\nFirst paragraph.\n\nSecond paragraph.\n\nThird paragraph.";
  const then = "# Metáfora\n\nPrimer párrafo.\n\nSegundo párrafo.\n\nTercer párrafo.";
  const now = then.replace("Segundo", "Segundo, ya mejor,");
  assert.deepEqual(changedSince({ filename: "translate/figs-metaphor/01.md", now, then, range, source }), [pieceRef("translate/figs-metaphor/01.md", 2)]);
});

test("un párrafo de la introducción del capítulo cambió", () => {
  const head = "Reference\tID\tNote";
  const source = [head, "1:intro\tin01\tFirst paragraph.\\n\\nSecond paragraph."].join("\n");
  const then = [head, "1:intro\tin01\tPrimero.\\n\\nSegundo."].join("\n");
  const now = [head, "1:intro\tin01\tPrimero.\\n\\nSegundo cambiado."].join("\n");
  assert.deepEqual(changedSince({ filename: "tn_3JN.tsv", now, then, range, source }), [introPieceRef(1, 1)]);
});

test("sin cambios, se lee hasta el final", () => {
  assert.equal(lastPieceToSee(["a", "b", "c"], []), "c");
  assert.equal(lastPieceToSee(["a", "b", "c"], null), "c");
  assert.equal(lastPieceToSee(["a", "b", "c"], ["b", "a"]), "a", "la última de lo cambiado");
  assert.equal(lastPieceToSee([], []), undefined);
});

test("un borrador de Palabras o Academia entregado sin cambios se revisa en los artículos de la tarea (#118)", () => {
  const inventory = {
    portions: [{ id: "est-1-1", palabras: [{ id: "kt/god" }], academia: [{ id: "figs-metaphor" }] }],
    articles: [{ id: "kt/god", path: "bible/kt/god", title: "Dios" }, { id: "figs-metaphor", path: "translate/figs-metaphor", title: "Metáfora" }],
  } as never;
  const ctx = (resource: string, itemIds: string[] = []) => ({ resource, portionIds: ["est-1-1"], itemIds });
  assert.deepEqual(articlesToReview([], ctx("palabras"), inventory), ["bible/kt/god.md"]);
  assert.deepEqual(articlesToReview([], ctx("academia"), inventory), ["translate/figs-metaphor/01.md"], "el cuerpo; el título y el subtítulo los suma la revisión");
  assert.deepEqual(articlesToReview([], ctx("academia", ["articulo:figs-simile"]), inventory), ["figs-simile/01.md"], "la subtarea que nombra sus artículos");
  assert.deepEqual(articlesToReview(["bible/kt/love.md"], ctx("palabras"), inventory), ["bible/kt/love.md"], "con cambios, los cambiados");
  assert.deepEqual(articlesToReview([], ctx("notas"), inventory), [], "notas y texto no son artículos");
  assert.deepEqual(articlesToReview(["tn_EST.tsv"], ctx("palabras"), inventory), [], "un PR con otro archivo no se lee como artículos");
});

test("un borrador de notas o preguntas entregado sin cambios se revisa en su archivo, no en el USFM del libro (#66)", () => {
  assert.equal(reviewedFilename([], "notas", "neh"), "tn_NEH.tsv");
  assert.equal(reviewedFilename([], "preguntas", "NEH"), "tq_NEH.tsv");
  assert.equal(reviewedFilename([], "tpl", "NEH"), "16-NEH.usfm", "el texto sigue en su USFM");
  assert.equal(reviewedFilename(["tn_NEH.tsv"], "notas", "NEH"), "tn_NEH.tsv", "con cambios, el archivo cambiado");
  const tsv = ["Reference\tID\tTags\tSupportReference\tQuote\tOccurrence\tNote", "1:2\tab12\t\t\tq\t1\tUna nota del equipo", ""].join("\n");
  const items = reviewItems({ filename: reviewedFilename([], "notas", "NEH"), now: tsv, before: tsv, range });
  assert.equal(items.length, 1, "las filas del pasaje, para leer y aprobar");
  assert.equal(items[0]!.state, "same");
});

test("segunda vuelta: un archivo que no se lee en la versión devuelta cuenta como cambiado, no deja todo en primera vuelta (#70)", () => {
  const ok = (text: string) => ({ status: "fulfilled" as const, value: text });
  const failed = { status: "rejected" as const, reason: new Error("404") };
  const names = ["translate/figs-metaphor/01.md", "translate/figs-metaphor/title.md"];
  assert.deepEqual(filesThen(names, [ok("antes"), failed]), [
    { filename: names[0], text: "antes" },
    { filename: names[1], text: "" },
  ]);
  // A piece that was not there then counts as changed: the whole file is to be read again.
  const range = { chapter: 1, from: 1, to: 1 };
  assert.ok(changedSince({ filename: names[1]!, now: "Metáfora", then: "", range }).length > 0);
  // So does a book or a table read as empty: every verse, every row of the passage.
  assert.deepEqual(changedSince({ filename: "3JN.usfm", now: "\\c 1\n\\v 1 Uno.\n\\v 2 Dos.\n", then: "", range: { chapter: 1, from: 1, to: 2 } }), ["1:1", "1:2"]);
  const tsv = "Reference\tID\tTags\tSupportReference\tQuote\tOccurrence\tNote\n1:1\ta1b2\t\t\t\t0\tUna nota.\n";
  assert.equal(changedSince({ filename: "tn_3JN.tsv", now: tsv, then: "", range }).length, 1);
  // Nothing read at all (no internet): a first round, as before.
  assert.equal(filesThen(names, [failed, failed]), null);
  assert.equal(filesThen([], []), null);
});

console.log(`\nverify-review-items: ${passed} checks passed.`);

{
  const item = { key: "3:2", ref: "3:2", chapter: 3, verse: 2, state: "new" as const, now: "Uno. Dos.", before: "" };
  const lines = ["Uno.", "Dos."];
  assert.ok(canPairReviewLines(item, lines, 2));
  for (const count of [0, 1, 3]) assert.ok(!canPairReviewLines(item, lines, count));
  for (const ref of ["3:2–3", "3:2a"]) assert.ok(!canPairReviewLines({ ...item, ref }, lines, 2));
  assert.ok(!canPairReviewLines(item, ["Uno.", " "], 2));
  assert.ok(!canPairReviewLines({ ...item, state: "removed" }, lines, 2));
  const text = "Renglón 2 · «Dos.»\nVerifique la traducción.";
  assert.deepEqual(parseRefComment(refComment("NEH", item.ref, text)), { ref: item.ref, text });
}
