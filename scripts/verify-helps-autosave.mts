/**
 * The helps editor saves by itself on the person's own draft, a moment after the last key, and never on the team's
 * draft. After a failure it waits for another key, the connection or «Reintentar»: it does not knock on Door43 every
 * few seconds.
 *
 *   npm run verify:helps-autosave
 */
import assert from "node:assert/strict";
import { DcsApiError } from "@ip-lms/dcs-client";
import { AUTOSAVE_DELAY_MS, articleChangeAlreadyIn, autosaveDue, blankOnlyWhenMissing, changedByOthers, composeOnBranch, readOpening, sentAsWritten, type AutosaveState } from "../src/domain/helpsAutosave";
import { articleRows, rowsMarkdown } from "../src/domain/articleBlocks";
import { articleAsWritten } from "../src/domain/helpMarkup";
import type { HelpsDraftItem } from "../src/domain/helpsDraft";
import { tsvRowsToDraftItems } from "../src/domain/helpsDraft";
import { BootstrapError, writeRefusedStatus } from "../src/dcs/repoFile";
import { parseTsvTable } from "../src/prep/tsv";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

/** Ana typed a note on her own draft, and nothing else is going on. */
const typed: AutosaveState = {
  shared: false,
  hasSession: true,
  dirty: true,
  saving: false,
  finishing: false,
  openingPr: false,
  busy: false,
  hasItems: true,
  confirming: false,
  blocked: false,
  failedSinceEdit: false,
};

test("se guarda solo con algo por guardar en el borrador propio", () => {
  assert.equal(autosaveDue(typed), true);
  assert.equal(AUTOSAVE_DELAY_MS, 3500, "como el editor del texto");
  assert.equal(autosaveDue({ ...typed, dirty: false }), false, "sin nada por guardar, nada");
  assert.equal(autosaveDue({ ...typed, hasItems: false }), false, "sin ayudas en pantalla, nada");
});

test("el borrador del equipo nunca se guarda solo", () => {
  assert.equal(autosaveDue({ ...typed, shared: true }), false);
});

test("sin sesión, guardando, terminando, abriendo la revisión, con la pregunta de entregar abierta o bloqueado, no", () => {
  const not: Partial<AutosaveState>[] = [
    { hasSession: false },
    { saving: true },
    { finishing: true },
    { openingPr: true },
    { busy: true },
    { confirming: true },
    { blocked: true },
  ];
  for (const over of not) assert.equal(autosaveDue({ ...typed, ...over }), false, JSON.stringify(over));
});

test("tras un fallo no se reintenta hasta otra tecla o hasta que vuelva la red", () => {
  assert.equal(autosaveDue({ ...typed, failedSinceEdit: true }), false);
});

// ── Never a write without the sha read on the same branch ──

const HEAD = ["Reference", "ID", "Tags", "SupportReference", "Quote", "Occurrence", "Note"].join("\t");
const row = (ref: string, id: string, note: string) => [ref, id, "", "", "Quote", "1", note].join("\t");
const tn = (one: string, two: string) => [HEAD, row("1:1", "abc1", one), row("2:1", "xy9z", two), ""].join("\n");
const passage = (text: string) => tsvRowsToDraftItems("notas", "tn_NEH.tsv", parseTsvTable(text).rows.filter((r) => r.Reference.startsWith("1:")));
const noteOf = (text: string, id: string) => parseTsvTable(text).rows.find((r) => r.ID === id)?.Note;
const edits = [{ id: "abc1", fields: { Note: "Nota de ana" } }];

test("un archivo que no está en la rama se crea, y solo se crea", () => {
  const made = composeOnBranch({ kind: "tsv", onBranch: null, base: tn("inglés", "inglés"), edits, passage });
  assert.ok(!("conflict" in made));
  assert.equal(made.mustCreate, true);
  assert.equal(made.sha, undefined);
  assert.equal(noteOf(made.content, "abc1"), "Nota de ana");
  const article = composeOnBranch({ kind: "markdown", onBranch: null, base: "", text: "# Metáfora" });
  assert.ok(!("conflict" in article) && article.mustCreate === true && article.content === "# Metáfora\n");
});

test("notas con el pasaje igual en la rama: se escriben sobre ella y las filas de otro pasaje se conservan", () => {
  const onBranch = { text: tn("inglés", "Nota del grupo dos"), sha: "sha-rama" };
  const made = composeOnBranch({ kind: "tsv", onBranch, base: tn("inglés", "inglés"), edits, passage });
  assert.ok(!("conflict" in made));
  assert.equal(made.sha, "sha-rama", "con el sha leído en la rama");
  assert.equal(made.mustCreate, undefined);
  assert.equal(noteOf(made.content, "abc1"), "Nota de ana");
  assert.equal(noteOf(made.content, "xy9z"), "Nota del grupo dos");
});

test("notas con el pasaje distinto en la rama: es un conflicto y no se escribe", () => {
  const onBranch = { text: tn("lo que otra pestaña guardó", "inglés"), sha: "sha-rama" };
  assert.deepEqual(composeOnBranch({ kind: "tsv", onBranch, base: tn("inglés", "inglés"), edits, passage }), { conflict: true });
});

// ── Help by help (#205): a note changed elsewhere does not stop the others, nor is written over ──

/** A passage of two notes (1:1 and 1:2) and one of another passage. */
const tn3 = (a: string, b: string, c = "inglés") => [HEAD, row("1:1", "abc1", a), row("1:2", "abc2", b), row("2:1", "xy9z", c), ""].join("\n");
const both = (a: string, b: string) => [
  { id: "abc1", fields: { Note: a } },
  { id: "abc2", fields: { Note: b } },
];

test("otra pestaña cambió otra nota del pasaje: se escribe la propia y la suya se conserva", () => {
  const onBranch = { text: tn3("inglés", "Lo que otra pestaña guardó"), sha: "sha-rama" };
  const made = composeOnBranch({ kind: "tsv", onBranch, base: tn3("inglés", "inglés"), edits: both("Nota de ana", "inglés"), passage });
  assert.ok(!("conflict" in made), "no es un conflicto");
  assert.equal(made.sha, "sha-rama");
  assert.equal(noteOf(made.content, "abc1"), "Nota de ana");
  assert.equal(noteOf(made.content, "abc2"), "Lo que otra pestaña guardó", "la nota que ana no tocó no se pisa");
});

test("lo que ana no cambió nunca se escribe encima, aunque el editor lo tenga en pantalla", () => {
  const onBranch = { text: tn3("Del otro aparato", "Del otro aparato"), sha: "s" };
  const made = composeOnBranch({ kind: "tsv", onBranch, base: tn3("inglés", "inglés"), edits: both("inglés", "inglés"), passage });
  assert.ok(!("conflict" in made));
  assert.equal(made.content, onBranch.text, "nada que escribir");
});

test("la misma nota cambiada en los dos lados: igual, se escribe; distinta, es un conflicto", () => {
  const same = composeOnBranch({ kind: "tsv", onBranch: { text: tn3("Nota de ana", "inglés"), sha: "s" }, base: tn3("inglés", "inglés"), edits: both("Nota de ana", "inglés"), passage });
  assert.ok(!("conflict" in same));
  assert.deepEqual(
    composeOnBranch({ kind: "tsv", onBranch: { text: tn3("Otra cosa", "inglés"), sha: "s" }, base: tn3("inglés", "inglés"), edits: both("Nota de ana", "inglés"), passage }),
    { conflict: true },
  );
});

test("una nota que ana cambió y que la rama ya no tiene es un conflicto", () => {
  const gone = { text: [HEAD, row("1:2", "abc2", "inglés"), ""].join("\n"), sha: "s" };
  assert.deepEqual(composeOnBranch({ kind: "tsv", onBranch: gone, base: tn3("inglés", "inglés"), edits: both("Nota de ana", "inglés"), passage }), { conflict: true });
});

test("un artículo igual en la rama se escribe sobre ella; distinto, es un conflicto", () => {
  const same = composeOnBranch({ kind: "markdown", onBranch: { text: "# Antes\n", sha: "s1" }, base: "# Antes\n", text: "# Después" });
  assert.ok(!("conflict" in same) && same.sha === "s1" && same.content === "# Después\n");
  assert.deepEqual(composeOnBranch({ kind: "markdown", onBranch: { text: "# Otro\n", sha: "s1" }, base: "# Antes\n", text: "# Después" }), { conflict: true });
});

test("un artículo que ana no cambió no se escribe: la rama se queda con lo que otro guardó", () => {
  const kept = composeOnBranch({ kind: "markdown", onBranch: { text: "# Del otro aparato\n", sha: "s2" }, base: "# Antes\n", text: "# Antes" });
  assert.ok(!("conflict" in kept), "no es un conflicto");
  assert.equal(kept.content, "# Del otro aparato\n", "lo de la rama, sin tocar");
  assert.equal(kept.sha, "s2");
});

test("una nota que el archivo leído no tiene no se da por guardada: es un conflicto", () => {
  const empty = composeOnBranch({ kind: "tsv", onBranch: { text: tn3("inglés", "inglés"), sha: "s" }, base: "", edits: both("Nota de ana", "inglés"), passage });
  assert.deepEqual(empty, { conflict: true });
});

test("el rechazo de Door43 se reconoce por su estado, venga como venga envuelto", () => {
  const refused = new DcsApiError("sha does not match", 409);
  assert.equal(writeRefusedStatus(refused), 409);
  assert.equal(writeRefusedStatus(new BootstrapError("no se pudo", "file-create", 422, refused)), 422);
  assert.equal(writeRefusedStatus(new BootstrapError("no se pudo", "file-create", undefined, refused)), 409, "o el de su causa");
  assert.equal(writeRefusedStatus(new Error("No se pudo guardar", { cause: refused })), 409, "un Error sin estado lleva el original en cause");
  assert.equal(writeRefusedStatus(new Error("sin red")), undefined);
});

test("un artículo que no se lee queda vacío solo si no existe", () => {
  assert.equal(blankOnlyWhenMissing(new DcsApiError("not found", 404)), true);
  assert.equal(blankOnlyWhenMissing(new DcsApiError("server", 500)), false);
  assert.equal(blankOnlyWhenMissing(new TypeError("Failed to fetch")), false);
});

// ── What the editor opens with no own branch yet: the group's draft, which the first save cuts it from (#95) ──

/** A repository with a main branch and the group's draft, where Ana has no branch of her own yet. */
const repo: Record<string, string> = { main: tn("inglés", "inglés"), "NEH-notas": tn("Nota del grupo", "inglés") };
const readOn = async (ref?: string) => {
  const text = repo[ref ?? "main"];
  if (text == null) throw new DcsApiError("not found", 404);
  return text;
};

async function asyncTest(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

await asyncTest("sin rama propia, el editor abre el borrador del grupo y el primer guardado no da un conflicto falso", async () => {
  // Before: the main branch was read, and the branch cut from the group's draft had other rows in the passage.
  assert.deepEqual(
    composeOnBranch({ kind: "tsv", onBranch: { text: repo["NEH-notas"]!, sha: "s" }, base: repo.main!, edits, passage }),
    { conflict: true },
    "leer la principal y escribir sobre el borrador del grupo es el conflicto falso",
  );
  const opened = await readOpening(readOn, "ana/NEH-notas", async () => "NEH-notas");
  assert.equal(opened, repo["NEH-notas"], "abre lo que tiene el borrador del grupo");
  const made = composeOnBranch({ kind: "tsv", onBranch: { text: repo["NEH-notas"]!, sha: "s" }, base: opened, edits, passage });
  assert.ok(!("conflict" in made), "el primer guardado escribe");
  assert.equal(noteOf(made.content, "abc1"), "Nota de ana");
});

await asyncTest("con rama propia se abre la propia; sin borrador del grupo, la principal", async () => {
  repo["ana/NEH-notas"] = tn("Nota de ana", "inglés");
  assert.equal(await readOpening(readOn, "ana/NEH-notas", async () => "NEH-notas"), repo["ana/NEH-notas"]);
  delete repo["ana/NEH-notas"];
  assert.equal(await readOpening(readOn, "ana/NEH-notas", async () => "TIT-notas"), repo.main, "el borrador del grupo no existe");
  assert.equal(await readOpening(readOn, "ana/NEH-notas", async () => undefined), repo.main, "no se sabe cuál es");
  assert.equal(
    await readOpening(readOn, "ana/NEH-notas", async () => {
      throw new Error("sin red");
    }),
    repo.main,
    "no se pudo saber cuál es",
  );
});

// Fractions (4-12): Elisha corrected a paragraph asked in the review; that save reached Door43, and every save after
// it was refused as a conflict. The article is joined from its pieces without the line end the file ends with.
const fractionSource = "# Description\n\nA fraction is a number.\n\nWhen something is divided into parts.\n\n### Examples\n\nHalf of the tribe.\n";
const fractionFile = "# Descripción\n\nUna fracción es un número.\n\nCuando un elemento se divide en partes.\n\n### Ejemplos\n\nLa mitad de la tribu.\n\n";
const articleItem = (text: string): HelpsDraftItem => ({ id: "translate-fraction", label: "Fractions", meta: "", text, filepath: "translate/translate-fraction/01.md", kind: "markdown" });
const stamp = (item: HelpsDraftItem) => JSON.stringify([item.text, item.secondary ?? ""]);
/** What the editor holds after the person changed one piece of the article, joined back as `ArticleBlocks` joins it. */
const typedInPieces = (file: string, from: string, to: string) => {
  const rows = articleRows(fractionSource, file)!;
  assert.ok(rows, "el artículo se trabaja por piezas");
  return rowsMarkdown(rows.map((row) => ({ ...row, draft: row.draft.replace(from, to) })));
};

test("un artículo guardado se lee de vuelta como lo que ella mandó, no como de otra persona (Fractions)", () => {
  const sent = articleItem(typedInPieces(fractionFile, "un elemento", "algo"));
  assert.notEqual(sent.text, fractionFile, "el editor no lo tiene con el fin de línea del archivo");
  const written = articleAsWritten(fractionFile, sent.text);
  assert.ok(written.endsWith("\n\n"), "se escribe con las líneas del archivo");
  const before = { [sent.id]: stamp(articleItem(fractionFile)) };
  const after = { [sent.id]: stamp(articleItem(written)) };
  // Before the fix the stamp of what was sent was the editor's text: her own save looked like somebody else's.
  assert.deepEqual(changedByOthers(before, { [sent.id]: stamp(sent) }, after), [sent.id], "así se veía antes");
  const files = { [sent.filepath]: { text: written } };
  assert.deepEqual(changedByOthers(before, { [sent.id]: stamp(sentAsWritten([sent], files)[0]!) }, after), [], "es suyo");
  // The next save reads the branch over what this one wrote: no conflict.
  const next = typedInPieces(written, "un número", "un número entero");
  assert.ok(!("conflict" in composeOnBranch({ kind: "markdown", onBranch: { text: written, sha: "b" }, base: written, text: next })));
  // Taken for somebody else's, the file was kept as it was before the save: the next one was refused.
  assert.ok("conflict" in composeOnBranch({ kind: "markdown", onBranch: { text: written, sha: "b" }, base: fractionFile, text: next }), "así fallaba");
});

test("lo que otra persona escribió entre medio sigue contándose como suyo", () => {
  const sent = articleItem(typedInPieces(fractionFile, "un elemento", "algo"));
  const theirs = fractionFile.replace("La mitad", "Media");
  const files = { [sent.filepath]: { text: theirs } };
  const before = { [sent.id]: stamp(articleItem(fractionFile)) };
  assert.deepEqual(changedByOthers(before, { [sent.id]: stamp(sentAsWritten([sent], files)[0]!) }, { [sent.id]: stamp(articleItem(theirs)) }), [sent.id]);
  const note: HelpsDraftItem = { id: "a1b2", label: "", meta: "", text: "Nota", filepath: "tn_NEH.tsv", kind: "tsv" };
  assert.deepEqual(sentAsWritten([note], { "tn_NEH.tsv": { text: "otra cosa" } }), [note], "una nota no se toca");
});

test("al volver a abrir, un borrador que ya tiene lo que cambió en Door43 se pone de vuelta", () => {
  // What Elisha's device kept: typed over the text before her own save, with that save and more in it.
  const saved = articleAsWritten(fractionFile, typedInPieces(fractionFile, "un elemento", "algo"));
  const kept = typedInPieces(saved, "La mitad", "Media");
  assert.equal(articleChangeAlreadyIn(fractionFile, saved, kept), true);
  // Somebody else changed a paragraph she did not have that way: set apart, as before.
  const theirs = fractionFile.replace("Una fracción es un número.", "Una fracción es una parte.");
  assert.equal(articleChangeAlreadyIn(fractionFile, theirs, kept), false, "cambio de otra persona que el borrador no tiene");
  // A paragraph Door43 took away that the draft still has is a change on both sides too.
  assert.equal(articleChangeAlreadyIn(fractionFile, fractionFile.replace("La mitad de la tribu.\n\n", ""), fractionFile), false, "quitado en Door43");
  assert.equal(articleChangeAlreadyIn(fractionFile, fractionFile, kept), true, "nada cambió en Door43");
  // Saved by itself in the middle of a paragraph (even of a word), and written on after it.
  const half = articleAsWritten(fractionFile, typedInPieces(fractionFile, "un elemento", "alg"));
  assert.equal(articleChangeAlreadyIn(fractionFile, half, typedInPieces(half, "alg se", "algo grande se")), true, "siguió escribiendo en el mismo párrafo");
  // Somebody else wrote where she wrote too, something else: changed on both sides.
  const other = fractionFile.replace("La mitad de la tribu.", "Media tribu.");
  assert.equal(articleChangeAlreadyIn(fractionFile, other, typedInPieces(fractionFile, "La mitad de la tribu.", "La mitad de toda la tribu.")), false, "los dos en el mismo párrafo");
  // Door43 took a word away, or put a short one in, where she wrote something else.
  const noWord = fractionFile.replace("es un número", "es número");
  assert.equal(articleChangeAlreadyIn(fractionFile, noWord, typedInPieces(fractionFile, "es un número", "es cierto número")), false, "quitó una palabra que ella reescribió");
  const inserted = fractionFile.replace("es un número", "no es un número");
  assert.equal(articleChangeAlreadyIn(fractionFile, inserted, typedInPieces(fractionFile, "es un número", "nunca es un número")), false, "puso una palabra corta donde ella escribió otra");
  // A word Door43 shortened that the draft still has whole; a word it replaced that comes back after its own.
  assert.equal(articleChangeAlreadyIn("a los b\n", "a lo b\n", "a los hombres b"), false, "palabra acortada en Door43");
  assert.equal(articleChangeAlreadyIn("a b c\n", "a X c\n", "a X b c"), false, "lo reemplazado vuelve detrás");
  // Paragraphs Door43 joined or cut are a change the draft must have too.
  assert.equal(articleChangeAlreadyIn("a b\n\nc\n", "a b c\n", "a b c d"), true, "el borrador también los unió");
  assert.equal(articleChangeAlreadyIn("a b\n\nc\n", "a b c\n", "a b\n\nc d"), false, "Door43 unió dos párrafos");
  assert.equal(articleChangeAlreadyIn("a b c\n", "a b\n\nc\n", "a b c d"), false, "Door43 partió un párrafo");
  assert.equal(articleChangeAlreadyIn("- a\n- b\n\nfin\n", "- a - b\n\nfin\n", "- a\n- b\n\nfin ya"), false, "Door43 juntó dos líneas");
  // On its own output the way a file is written changes nothing: the next save compares the same text.
  const once = articleAsWritten(fractionFile, typedInPieces(fractionFile, "un elemento", "algo"));
  assert.equal(articleAsWritten(once, typedInPieces(once, "", "")), once, "escribir lo mismo otra vez no cambia el archivo");
});

console.log(`\nverify-helps-autosave: ${passed} checks passed.`);
