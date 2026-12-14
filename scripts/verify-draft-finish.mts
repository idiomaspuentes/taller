/**
 * «Terminé el borrador» with verses still to write (8 November 2026). A translator of Nehemiah looked for a way to
 * save, found none on her phone but «Terminé», and her draft went to review with one verse of three written.
 * The editor now says what is missing before it hands the draft in, and leads to the first of it.
 */
import assert from "node:assert/strict";
import { draftSlots } from "../src/domain/usfmEdit";
import { shorterVerses, versesLeft } from "../src/domain/draftFinish";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const row = (from: number, text: string, to = from) => ({ from, to, text });

test("con un versículo escrito de tres, faltan dos y el primero que falta es el 2", () => {
  // NEH 1:1–3 · TPS (#1633), as it was handed in on 6 November.
  assert.deepEqual(versesLeft([row(1, "En el mes de Quisleu…"), row(2, ""), row(3, "")]), { count: 2, first: 2 });
});

test("un versículo con solo espacios o saltos de línea no está escrito", () => {
  assert.deepEqual(versesLeft([row(1, "Uno."), row(2, "  \n "), row(3, "Tres.")]), { count: 1, first: 2 });
});

test("con todo escrito no falta nada, y no hay a dónde llevar", () => {
  assert.deepEqual(versesLeft([row(1, "Uno."), row(2, "Dos.")]), { count: 0, first: undefined });
});

test("versículos unidos cuentan como uno, nombrado por el primero", () => {
  assert.deepEqual(versesLeft([row(1, "Uno."), row(2, "", 3), row(4, "Cuatro.")]), { count: 1, first: 2 });
});

test("sin versículos no falta nada", () => {
  assert.deepEqual(versesLeft([]), { count: 0, first: undefined });
});

const range = { chapter: 3, from: 8, to: 9 };
const source = draftSlots("\\c 3\n\\p\n\\v 8 Uzziel\n\\b\n\\q1 And Hananiah\n\\v 9 One\nphysical wrap", range);

test("NEH 3:8 compara renglones con texto, no marcas vacías ni saltos físicos", () => {
  const differences = shorterVerses([row(8, "Uziel\r\n  "), row(9, "Uno")], source);
  assert.deepEqual([...differences], [[8, { source: 2, draft: 1 }]]);
});

test("al completar o superar los renglones de la fuente desaparece el aviso", () => {
  for (const text of ["Uno\nDos", "Uno\nDos\nTres"]) {
    assert.equal(shorterVerses([row(8, text)], source).size, 0);
  }
});

test("no compara versículos unidos en ninguno de los dos textos", () => {
  assert.equal(shorterVerses([row(8, "Uno", 9)], source).size, 0);
  const joined = draftSlots("\\c 3\n\\v 8-9 One\n\\q2 Two", range);
  assert.equal(shorterVerses([row(8, "Uno"), row(9, "Dos")], joined).size, 0);
});

test("sin fuente, sin texto o con renglones en blanco no inventa diferencias", () => {
  assert.equal(shorterVerses([row(8, "Uno")], []).size, 0);
  assert.equal(shorterVerses([row(8, "Uno")], [row(8, "One\n \n"), row(9, "Two\nThree")]).size, 0);
  assert.equal(shorterVerses([row(8, " \n ")], source).size, 0);
});

test("conserva el orden y las cantidades de cada versículo por revisar", () => {
  const drafts = [row(8, "Uno\n \nDos"), row(9, "Tres")];
  const refs = [row(8, "A\nB\nC"), row(9, "D\nE")];
  assert.deepEqual([...shorterVerses(drafts, refs)], [[8, { source: 3, draft: 2 }], [9, { source: 2, draft: 1 }]]);
});

console.log(`\n${passed} pruebas pasaron`);
