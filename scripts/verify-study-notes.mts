/**
 * Study notes: who sees which, and which ones matter for the passage in hand.
 *
 *   npm run verify:study-notes
 */
import assert from "node:assert/strict";
import { articleMessageKey, attendedMessages, canEditMessage, helpMessageAbout, editStudyNote, messageRef, messagesAbout, normalizeStudyNotes, notesByResource, type StudyNote, studyNotesFor, studyNotesPath, termMessageKey, visibleStudyNotes } from "../src/domain/studyNotes";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const note = (id: string, by: string, shared: boolean, chapter: number, verse?: number, book = "3JN"): StudyNote => ({ id, by, book, chapter, ...(verse ? { verse } : {}), kind: "found", text: id, shared, at: `2026-10-02T10:00:0${id.length}Z` });
const all = [note("a", "ana", false, 1, 2), note("b", "ana", true, 1), note("c", "bea", true, 1, 3), note("d", "bea", false, 1, 1), note("e", "bea", true, 1, 9), note("f", "ana", true, 0), note("g", "ana", true, 2, 1), note("h", "ana", true, 1, 1, "2JN")];

test("cada quien ve sus apuntes y los que los demás compartieron, nunca los privados de otra persona", () => {
  assert.deepEqual(visibleStudyNotes(all, "Ana").map((n) => n.id).sort(), ["a", "b", "c", "e", "f", "g", "h"]);
  assert.deepEqual(visibleStudyNotes(all, "bea").map((n) => n.id).sort(), ["b", "c", "d", "e", "f", "g", "h"]);
  assert.ok(!visibleStudyNotes(all, "carla").some((n) => !n.shared));
});

test("al trabajar un pasaje salen primero sus versículos, luego el capítulo y luego el libro; lo demás no", () => {
  const here = studyNotesFor(visibleStudyNotes(all, "ana"), { book: "3jn", chapter: 1, from: 1, to: 4 });
  assert.deepEqual(here.map((n) => n.id), ["a", "c", "b", "f"]);
  assert.deepEqual(studyNotesFor(all, { book: "3JN", chapter: 1 }).map((n) => n.id).sort(), ["a", "b", "c", "d", "e", "f"], "sin pasaje, todo el capítulo");
  const about = { ...note("p", "ana", true, 1, 5), to: 8 };
  assert.deepEqual(studyNotesFor([about], { book: "3JN", chapter: 1, from: 7, to: 10 }).map((n) => n.id), ["p"], "un apunte de un pasaje sale donde sus versículos se cruzan con los que se trabajan");
  assert.deepEqual(studyNotesFor([about], { book: "3JN", chapter: 1, from: 9, to: 10 }), []);
});

test("cada persona tiene su archivo, y lo que dice un archivo es de su dueño", () => {
  assert.equal(studyNotesPath("es-419", "3jn", "Valeska"), "es-419/3JN/apuntes/valeska.json");
  const read = normalizeStudyNotes({ notes: [{ id: "x", by: "otra", book: "3jn", chapter: 1, text: " Hola ", shared: true }, { id: "x", book: "3JN", chapter: 1, text: "repetida" }, { id: "y", book: "3JN", chapter: 1, text: "" }] }, "valeska");
  assert.deepEqual(read.map((n) => [n.id, n.by, n.book, n.text, n.shared, n.kind]), [["x", "valeska", "3JN", "Hola", true, "found"]]);
  assert.deepEqual(normalizeStudyNotes(null, "valeska"), []);
});

test("los apuntes son del recurso en el que se escribieron: primero los de ese recurso, aparte los de los demás", () => {
  const ofText = { ...note("t", "ana", true, 1, 1), resource: "tpl", resourceName: "TPL", task: "Traducir TPL" };
  const ofNotes = { ...note("n", "bea", true, 1, 1), resource: "notas", resourceName: "Notas", task: "Traducir Notas" };
  const general = note("g", "ana", true, 1);
  const split = notesByResource([ofText, ofNotes, general], "TPL");
  assert.deepEqual([split.own.map((n) => n.id), split.others.map((n) => n.id)], [["t", "g"], ["n"]]);
  assert.deepEqual(notesByResource([ofText, ofNotes, general], undefined).others, [], "en una tarea de varios recursos se ven todos juntos");
  const read = normalizeStudyNotes({ notes: [{ id: "x", book: "3JN", chapter: 1, text: "a", resource: "NOTAS", resourceName: " Notas ", task: "Traducir Notas" }] }, "bea")[0]!;
  assert.deepEqual([read.resource, read.resourceName, read.task], ["notas", "Notas", "Traducir Notas"]);
});

test("un mensaje sobre una nota llega a quien trabaje esa nota después: se busca por la nota, no por el pasaje", () => {
  const left = { ...note("m1", "ana", true, 1, 3), about: "abc1", resource: "notas", task: "Afinar TPL" };
  const mine = { ...note("m2", "bea", false, 1, 3), about: "abc1" };
  const other = { ...note("m3", "ana", true, 1, 3), about: "zzz9" };
  assert.deepEqual(messagesAbout([left, mine, other, note("m4", "ana", true, 1, 3)], "3jn", "abc1").map((n) => n.id), ["m1"], "solo los compartidos de esa nota");
  assert.equal(normalizeStudyNotes({ notes: [{ id: "x", book: "3JN", chapter: 1, text: "a", about: " abc1 " }] }, "ana")[0]!.about, "abc1");
  assert.equal(termMessageKey("KT", "Truth"), "tw:kt/truth", "de un término se habla una vez, no por cada uso");
});

test("un mensaje para otro equipo se da por evaluado con una nota de quien lo evaluó, y un artículo de la academia tiene los suyos", () => {
  const base = { book: "JON", chapter: 2, verse: 2, kind: "remember" as const, shared: true };
  const left: StudyNote = { ...base, id: "n-1", by: "ana", about: "ta:translate/figs-metaphor", resource: "academia", text: "Aquí no es metáfora sino metonimia.", at: "2026-10-12T10:00:00Z" };
  const other: StudyNote = { ...base, id: "n-2", by: "bea", about: "ta:translate/figs-metaphor", resource: "academia", text: "El ejemplo no se entiende.", at: "2026-10-12T11:00:00Z" };
  const mark: StudyNote = { ...base, id: "n-9", by: "carla", about: "ta:translate/figs-metaphor", resource: "academia", attends: messageRef(left), text: "Evaluado por el equipo.", at: "2026-10-13T09:00:00Z" };
  const all = [left, other, mark];
  assert.equal(articleMessageKey("Translate/Figs-Metaphor"), "ta:translate/figs-metaphor", "el artículo se nombra igual lo lea quien lo lea");
  assert.equal(messageRef(left), "ana/n-1");
  assert.deepEqual(messagesAbout(all, "jon", "ta:translate/figs-metaphor").map((note) => note.id), ["n-1", "n-2"], "la marca de evaluado no es un mensaje más");
  const attended = attendedMessages(all, "JON", "ta:translate/figs-metaphor");
  assert.deepEqual([...attended.keys()], ["ana/n-1"]);
  assert.deepEqual(attended.get("ana/n-1"), { by: "carla", at: "2026-10-13T09:00:00Z", text: "Evaluado por el equipo." }, "dice quién lo evaluó y cuándo");
  assert.equal(attended.has(messageRef(other)), false, "el otro sigue por evaluar");
  // Two people say so: the first is kept.
  const again: StudyNote = { ...mark, id: "n-10", by: "dani", at: "2026-10-14T09:00:00Z" };
  assert.equal(attendedMessages([...all, again], "JON", "ta:translate/figs-metaphor").get("ana/n-1")!.by, "carla");
  assert.deepEqual(studyNotesFor(all, { book: "JON", chapter: 2, from: 2, to: 2 }).map((note) => note.id), ["n-1", "n-2"], "y no sale entre los apuntes del pasaje");
  // What is written to a file is read back with what it attends to.
  assert.equal(normalizeStudyNotes({ notes: [mark] }, "carla")[0]!.attends, "ana/n-1");
});

test("quien dejó un mensaje puede corregirlo mientras nadie lo haya evaluado, y se sabe que lo corrigió", () => {
  const mine: StudyNote = { id: "m-1", by: "ana", book: "EST", chapter: 1, verse: 1, kind: "remember", resource: "notas", about: "jdr1", text: "habitual suena mjor", shared: true, at: "2026-10-18T10:00:00Z" };
  const changed = editStudyNote([mine], "m-1", " «habitual» suena mejor como «común» ", "2026-10-18T10:05:00Z");
  assert.equal(changed[0]!.text, "«habitual» suena mejor como «común»");
  assert.equal(changed[0]!.edited, "2026-10-18T10:05:00Z");
  assert.equal(changed[0]!.at, mine.at, "conserva cuándo se escribió");
  assert.deepEqual(editStudyNote([mine], "m-1", "   ", "x"), [mine], "un texto vacío no borra el mensaje");
  assert.deepEqual(editStudyNote([mine], "otro", "algo", "x"), [mine]);
  assert.equal(normalizeStudyNotes({ notes: changed }, "ana")[0]!.edited, "2026-10-18T10:05:00Z", "se lee de vuelta del archivo");
  assert.equal(canEditMessage(mine, "Ana", new Map()), true);
  assert.equal(canEditMessage(mine, "bea", new Map()), false, "el de otra persona no");
  assert.equal(canEditMessage(mine, "ana", new Map([["ana/m-1", {}]])), false, "evaluado ya no: lo evaluado dejaría de ser lo que dice");
});


test("lo que se dejó dicho sobre una ayuda se nombra igual donde se escribe y donde se lee", () => {
  assert.equal(helpMessageAbout("notas", { id: "ab12" }), "ab12");
  assert.equal(helpMessageAbout("preguntas", { id: "q7" }), "q7");
  assert.equal(helpMessageAbout("palabras", { id: "kt/god", filepath: "bible/kt/god.md" }), termMessageKey("kt", "god"));
  assert.equal(helpMessageAbout("academia", { id: "x", filepath: "translate/figs-metaphor/01.md" }), articleMessageKey("translate/figs-metaphor"));
  assert.equal(helpMessageAbout("academia", { id: "x#title", filepath: "translate/figs-metaphor/title.md" }), articleMessageKey("translate/figs-metaphor"), "el título es del mismo artículo");
  assert.equal(helpMessageAbout("palabras", { id: "x", filepath: "otra/cosa.md" }), "", "sin nombre conocido, ninguno");
  assert.equal(helpMessageAbout(undefined, { id: "x" }), "");
});

console.log(`\nverify-study-notes: ${passed} checks passed.`);
