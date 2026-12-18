/**
 * The markdown of the helps, read into a tree to be edited as it looks and written back as it was.
 *
 *   npm run verify:help-markup
 */
import assert from "node:assert/strict";
import { academyLink, articleAsWritten, describeRc, normalizeMarkdown, noteFromTsv, noteToTsv, parseInline, parseMarkdown, referenceLink, roundTrips, serializeMarkdown, tidyEmphasis, wordLink } from "../src/domain/helpMarkup";
import { diffStyled, showsChange, styledWords } from "../src/domain/markedMarkdown";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const note = "Aquí, **anciano** puede ser un *cargo*. Mira [[rc://*/ta/man/translate/figs-metaphor]] y [1:5](../01/05.md).";
const article = `# Metáfora

## Descripción

Una metáfora es una figura. Por ejemplo:

> La chica que amo es una rosa roja.

* primero
* segundo con **negrita**

1. uno
2. dos

Ver [[rc://*/tw/dict/bible/kt/love]].`;

test("una negrita de un carácter termina antes del texto que la separa de otra", () => {
  // Serializing even a misparsed tree can reproduce the original markers.
  for (const [first, between, second] of [["a", " y ", "b"], ["1", " … ", "2"], ["y", " o ", "palabra"]]) {
    const source = `**${first}**${between}**${second}** c`;
    assert.deepEqual(parseInline(source), [
      { t: "b", c: [{ t: "text", v: first }] },
      { t: "text", v: between },
      { t: "b", c: [{ t: "text", v: second }] },
      { t: "text", v: " c" },
    ]);
    assert.ok(roundTrips(source));
  }
});

test("una nota y un artículo vuelven iguales después de leerse", () => {
  assert.equal(serializeMarkdown(parseMarkdown(note)), note);
  assert.equal(serializeMarkdown(parseMarkdown(article)), article);
  assert.ok(roundTrips(note) && roundTrips(article));
});

test("se entiende lo que las ayudas usan: títulos, listas, citas, negrita, cursiva y enlaces", () => {
  const blocks = parseMarkdown(article);
  assert.deepEqual(blocks.map((b) => b.t), ["h", "h", "p", "quote", "ul", "ol", "p"]);
  const inline = parseMarkdown(note)[0]!;
  assert.deepEqual(inline.t === "p" ? inline.c.map((n) => n.t) : [], ["text", "b", "text", "i", "text", "rc", "text", "link", "text"]);
});

test("lo que el editor no maneja se reconoce, para no reescribirlo", () => {
  assert.equal(roundTrips("* uno\n  * anidado"), false, "listas anidadas");
  assert.equal(roundTrips("| a | b |\n|---|---|\n| 1 | 2 |"), true, "una tabla queda como texto, sin tocar");
  assert.equal(roundTrips("texto con __subrayas__ y `código`"), true, "lo que no se entiende se deja como texto");
});

test("los saltos de línea de una nota se escriben como en su archivo", () => {
  assert.equal(noteFromTsv("Uno.\\n\\nDos.<br>Tres."), "Uno.\n\nDos.\nTres.");
  assert.equal(noteToTsv("Uno.\n\nDos."), "Uno.\\n\\nDos.");
});

test("los enlaces a otros recursos y a versículos se escriben como los escriben las ayudas", () => {
  assert.equal(academyLink("Figs-Metaphor"), "[[rc://*/ta/man/translate/figs-metaphor]]");
  assert.equal(wordLink("kt", "grace"), "[[rc://*/tw/dict/bible/kt/grace]]");
  assert.equal(referenceLink({ chapter: 2, verse: 3 }), "[2:3](../02/03.md)");
  assert.equal(referenceLink({ chapter: 1, verse: 5, book: "TIT", label: "Tito 1:5" }), "[Tito 1:5](../../tit/01/05.md)");
  assert.equal(referenceLink({ chapter: 23, verse: 1, inBook: "PSA" }), "[23:1](../023/001.md)");
  assert.deepEqual(describeRc("rc://*/ta/man/translate/figs-metaphor"), { kind: "academia", slug: "figs-metaphor" });
  assert.deepEqual(describeRc("rc://*/tw/dict/bible/kt/grace"), { kind: "palabra", slug: "grace" });
});

test("los artículos reales vuelven iguales: marcas con dos espacios, listas numeradas entre líneas en blanco, citas con línea vacía", () => {
  const article = ["### Razones", "", "*  Uno con dos espacios.", "*  Otro.", "", "1. Primera estrategia.", "", "2. Segunda, tras una línea en blanco.", "", "3. Tercera.", "", "> Una cita", ">", "> que sigue."].join("\n");
  assert.ok(roundTrips(article));
  const blocks = parseMarkdown(article);
  assert.deepEqual(blocks.filter((b) => b.t === "ol").map((b) => (b.t === "ol" ? (b.start ?? 1) : 0)), [1, 2, 3]);
  assert.equal(serializeMarkdown(blocks), article);
  const under = ["Un párrafo y, pegada a él, su lista:", "1. Uno.", "2. Dos.", "", "Otro párrafo.", "> y su cita debajo"].join("\n");
  assert.ok(roundTrips(under), "una lista o una cita pegada al párrafo de arriba");
  assert.ok(roundTrips(["> Un ejemplo. (Rut 2:16 TPL).", ">> Su alternativa, citada dentro.", "", ">Sin espacio", ">", ">sigue."].join("\n")), "una cita dentro de otra, y una cita sin espacio");
  assert.ok(roundTrips("1. uno\n2. dos\n3. tres") && roundTrips("5. cinco\n6. seis"));
});

// ---------------------------------------------------------------- an article on the lines its file has
// As the articles the team has published are written: spaces at the ends of lines, a line with nothing but spaces,
// two empty lines where one would do, a line broken with two spaces, and a line end at the end.
const onFile = ["# Gracia  ", "", "## Definición: ", "", "", "La gracia es un **don**.  ", "Se da sin merecerlo.", "    ", "* primero ", "* segundo", "", "> Una cita.  ", ">  ", "> Sigue.", ""].join("\n");
const asEdited = (md: string) => serializeMarkdown(parseMarkdown(md));

test("un artículo que nadie cambió se guarda igual, byte por byte", () => {
  assert.ok(roundTrips(onFile));
  assert.notEqual(asEdited(onFile), onFile, "el árbol lo devuelve sin sus espacios ni su final");
  assert.equal(articleAsWritten(onFile, asEdited(onFile)), onFile);
  const windows = onFile.replace(/\n/g, "\r\n");
  assert.equal(articleAsWritten(windows, asEdited(windows)), windows);
  const noEnd = onFile.replace(/\n$/, "");
  assert.equal(articleAsWritten(noEnd, asEdited(noEnd)), noEnd, "ni gana un fin de línea que no tenía");
  const padded = `\n\n${onFile}\n\n`;
  assert.equal(articleAsWritten(padded, asEdited(padded)), padded);
});

test("corregir una palabra cambia su línea y ninguna otra", () => {
  const saved = articleAsWritten(onFile, asEdited(onFile).replace("sin merecerlo", "sin que se merezca"));
  const was = onFile.split("\n");
  assert.deepEqual(saved.split("\n").filter((line, index) => line !== was[index]), ["Se da sin que se merezca."]);
  assert.equal(saved.split("\n").length, was.length);
  const windows = onFile.replace(/\n/g, "\r\n");
  const savedWindows = articleAsWritten(windows, asEdited(windows).replace("sin merecerlo", "sin que se merezca"));
  assert.equal(savedWindows, saved.replace(/\n/g, "\r\n"), "con el fin de línea que el archivo tiene");
});

test("un párrafo nuevo entra donde se escribió, y uno que se quita sale, sin mover lo demás", () => {
  const added = articleAsWritten(onFile, asEdited(onFile).replace("* primero", "Un párrafo nuevo.\n\n* primero"));
  assert.deepEqual(added.split("\n"), ["# Gracia  ", "", "## Definición: ", "", "", "La gracia es un **don**.  ", "Se da sin merecerlo.", "    ", "Un párrafo nuevo.", "", "* primero ", "* segundo", "", "> Una cita.  ", ">  ", "> Sigue.", ""]);
  const removed = articleAsWritten(onFile, asEdited(onFile).replace("\n\n* primero\n* segundo", ""));
  assert.deepEqual(removed.split("\n"), ["# Gracia  ", "", "## Definición: ", "", "", "La gracia es un **don**.  ", "Se da sin merecerlo.", "    ", "> Una cita.  ", ">  ", "> Sigue.", ""]);
  const atEnd = articleAsWritten(onFile, `${asEdited(onFile)}\n\nUn párrafo al final.`);
  assert.ok(atEnd.endsWith("> Sigue.\n\nUn párrafo al final.\n"), "el archivo termina como terminaba");
  assert.ok(atEnd.startsWith(onFile.replace(/\n$/, "")));
});

test("lo que alguien teclea en la fuente del artículo se guarda como lo tecleó", () => {
  // Two spaces at the end of a line (a line break in Markdown), and three empty lines where the file had two.
  const typed = onFile.replace("Se da sin merecerlo.", "Se da sin merecerlo.  ").replace("## Definición: \n\n\n", "## Definición: \n\n\n\n");
  const saved = articleAsWritten(onFile, typed);
  assert.ok(saved.includes("Se da sin merecerlo.  \n"));
  assert.ok(saved.includes("## Definición: \n\n\n\nLa gracia"));
  assert.ok(saved.startsWith("# Gracia  \n"), "y el resto, como el archivo lo tiene");
});

test("un artículo que el equipo no tiene todavía termina con un fin de línea, y uno vacío no se inventa", () => {
  assert.equal(articleAsWritten("", "# Gracia\n\nUn don."), "# Gracia\n\nUn don.\n");
  assert.equal(articleAsWritten("", "\n# Gracia\n\nUn don.\n\n\n"), "# Gracia\n\nUn don.\n");
  assert.equal(articleAsWritten("", ""), "");
  assert.equal(articleAsWritten("Gracia\n", "Gracia"), "Gracia\n", "un título, que es un archivo de una línea");
  assert.equal(articleAsWritten("Gracia", "La gracia"), "La gracia");
});

// ---------------------------------------------------------------- a line broken with two spaces
// As the articles of the Academy in English write a poem in a quote, and a list in a paragraph.
const poem = ["> My well beloved had a **vineyard** on a very fertile hill.  ", "> He spaded it, removed the stones.  ", "> He built a tower in the middle of it.  ", ">  ", "> (Isaiah 5:1b-2a ULT)", "", "(1) Use the third person.  ", "(2) Simply use the first person.", "", "Two spaces at the end of a block are nothing.  "].join("\n");
const breaksOf = (md: string) => parseMarkdown(md).flatMap((block) => (block.t === "p" || block.t === "quote" ? block.c : [])).filter((node) => node.t === "br").map((node) => (node.t === "br" && node.hard ? "hard" : "soft"));

test("dos espacios al final de un renglón lo cortan: el árbol lo lee y lo escribe así", () => {
  assert.deepEqual(breaksOf(poem), ["hard", "hard", "soft", "soft", "hard"], "tres del poema, la línea vacía de la cita y el párrafo");
  assert.equal(
    serializeMarkdown(parseMarkdown(poem)),
    ["> My well beloved had a **vineyard** on a very fertile hill.  ", "> He spaded it, removed the stones.  ", "> He built a tower in the middle of it.", ">", "> (Isaiah 5:1b-2a ULT)", "", "(1) Use the third person.  ", "(2) Simply use the first person.", "", "Two spaces at the end of a block are nothing."].join("\n"),
    "se escriben donde cortan un renglón: no junto a una línea vacía ni al final de un bloque",
  );
  assert.ok(roundTrips(poem));
  const once = normalizeMarkdown(poem);
  assert.equal(normalizeMarkdown(once), once, "lo que el árbol escribe, leído otra vez, se escribe igual");
  assert.equal(normalizeMarkdown(poem.replace(/ {2}$/gm, "    ")), once, "más de dos espacios son dos");
});

test("un renglón que el archivo tiene sin sus dos espacios se queda sin ellos", () => {
  const soft = "> Un renglón\n> y otro\n\nUna línea\ny la siguiente";
  assert.deepEqual(breaksOf(soft), ["soft", "soft"]);
  assert.equal(serializeMarkdown(parseMarkdown(soft)), soft);
});

test("un renglón que alguien corta al escribir se guarda con sus dos espacios, y una línea vacía en una cita es otro párrafo de la cita", () => {
  // As the editor reads them from the page: a break somebody made is `hard`.
  const typed = serializeMarkdown([{ t: "quote", c: [{ t: "text", v: "Primer renglón" }, { t: "br", hard: true }, { t: "text", v: "Segundo renglón" }, { t: "br", hard: true }, { t: "br", hard: true }, { t: "text", v: "Otro párrafo" }] }]);
  assert.equal(typed, "> Primer renglón  \n> Segundo renglón\n>\n> Otro párrafo");
  assert.equal(serializeMarkdown([{ t: "p", c: [{ t: "text", v: "Uno " }, { t: "br", hard: true }, { t: "text", v: "Dos  " }] }]), "Uno  \nDos", "ni tres espacios, ni dos al final del bloque");
});

test("corregir una palabra de un renglón de un poema le deja sus dos espacios, y los demás renglones quedan como el archivo los tiene", () => {
  const file = `${poem.replace("removed the stones.  ", "removed the stones.   ")}\n`;
  assert.equal(articleAsWritten(file, normalizeMarkdown(file)), file, "sin cambios, igual: también el renglón con tres espacios");
  const saved = articleAsWritten(file, normalizeMarkdown(file).replace("fertile hill", "fertile slope"));
  const was = file.split("\n");
  assert.deepEqual(saved.split("\n").filter((line, index) => line !== was[index]), ["> My well beloved had a **vineyard** on a very fertile slope.  "]);
});

test("una nota guarda en su celda el renglón cortado, y se lee igual", () => {
  const note = "Primera línea  \nSegunda línea\n\nOtro párrafo";
  assert.equal(noteToTsv(note), "Primera línea  \\nSegunda línea\\n\\nOtro párrafo");
  assert.equal(normalizeMarkdown(noteFromTsv(noteToTsv(note))), note);
});

// Fractions (4-12): made bold in the editor and quoted after, the words were written with one quote outside the bold;
// a bold that began or ended with a space showed its asterisks in the review. What is typed is now written tidy.
const typed = (md: string) => serializeMarkdown(tidyEmphasis(parseMarkdown(md)));

test("una negrita entre comillas se escribe con las dos comillas dentro", () => {
  assert.equal(typed('También debes preparar "**un cuarto"** de hin.'), 'También debes preparar **"un cuarto"** de hin.');
  assert.equal(typed('> … "**ocho gramos"** de plata …'), '> … **"ocho gramos"** de plata …');
  assert.equal(typed('el mar "**en tres partes"**, y "**una de ellas"** se'), 'el mar **"en tres partes"**, y **"una de ellas"** se');
  assert.equal(typed("dijo **«basta**» y se fue"), "dijo **«basta»** y se fue", "la que cierra, fuera");
  assert.equal(typed("dijo «**basta»** y se fue"), "dijo **«basta»** y se fue");
  assert.equal(typed("dijo “**basta”** y se fue"), "dijo **“basta”** y se fue");
});

test("una negrita no empieza ni termina en un espacio", () => {
  assert.equal(typed('> … "**dos tercios de un siclo" **… (1 Samuel 13:21b TPL)'), '> … **"dos tercios de un siclo"** … (1 Samuel 13:21b TPL)');
  assert.equal(typed('mezclada con** "medio hin"** de aceite.'), 'mezclada con **"medio hin"** de aceite.');
  // As the editor reads it from what is on the screen: an italic that took the space after the word.
  assert.equal(serializeMarkdown(tidyEmphasis([{ t: "p", c: [{ t: "text", v: "una " }, { t: "i", c: [{ t: "text", v: "palabra " }] }, { t: "text", v: "sola" }] }])), "una *palabra* sola", "la cursiva también");
  assert.equal(typed("un **  ** hueco"), "un hueco", "una negrita de solo espacios no queda");
  assert.equal(typed("a ** x ** b"), "a **x** b", "un solo espacio a cada lado");
  assert.equal(typed("un **  **"), "un", "una negrita vacía al final no deja espacio");
  assert.equal(typed("**  ** un"), "un", "ni al principio");
  assert.equal(typed("un**  **hueco"), "un hueco", "entre dos palabras queda un espacio");
  assert.equal(typed("a **x **"), "a **x**", "ni un espacio al final de la línea");
  assert.equal(typed(typed("a **x **")), typed("a **x **"), "ordenar dos veces da lo mismo");
  const nested = serializeMarkdown(tidyEmphasis([{ t: "p", c: [{ t: "text", v: "a " }, { t: "b", c: [{ t: "text", v: "foo " }, { t: "i", c: [{ t: "text", v: "x " }] }] }, { t: "text", v: "b" }] }]));
  assert.equal(nested, "a **foo *x*** b", "el espacio al final de una marca dentro de otra sale después de las dos");
  assert.equal(serializeMarkdown(tidyEmphasis([{ t: "p", c: [{ t: "b", c: [{ t: "text", v: "x" }] }, { t: "br" }, { t: "i", c: [{ t: "text", v: " y" }] }] }])), serializeMarkdown([{ t: "p", c: [{ t: "b", c: [{ t: "text", v: "x" }] }, { t: "br" }, { t: "i", c: [{ t: "text", v: "y" }] }] }]), "ni un espacio al empezar la línea después de un salto");
});

test("lo que ya está bien no cambia, ni lo que no es una cita", () => {
  for (const md of [
    'debes preparar **"un cuarto"** de hin.',
    "Un **tercio** del mar.",
    'Dijo "no" y **se fue"** sin más.',
    'la medida de 5" y **dos**',
    "* **Lista** con *énfasis*\n* otra",
    "Vea [[rc://*/ta/man/translate/figs-metaphor]] y **[1:5](../01/05.md)**.",
  ]) {
    assert.equal(typed(md), md, md);
  }
  // A bold of one letter before another bold is read wrong by the parser (one run with asterisks inside): left alone.
  for (const md of ['**a** y **b** c', 'say "**a** and **b"**', '**a**"**b"**', '**"**"', 'mide 5"**cm"** y']) {
    assert.equal(typed(md), md, md);
  }
  // Spaces taken out of a bold: none left at the start of a line, nor two where there was one.
  assert.equal(typed("** bar** baz"), "**bar** baz");
  assert.equal(typed("foo **bar ** baz"), "foo **bar** baz");
  // Opened and not typed in, a file is written back as it was: roundTrips does not use it.
  assert.equal(roundTrips('preparar "**un cuarto"** de hin.'), true);
});

// A proposal is shown to the author as it reads: Abel's proposal for Fractions ¶27 came to Elisha as asterisks struck
// out and added beside the bold.
test("una propuesta en un artículo se compara como se lee, sin asteriscos", () => {
  const over = '> … "**dos tercios de un siclo" **… (1 Samuel 13:21b TPL)\n\n> … "**tres décimas de efa"** de harina fina mezclada con** "medio hin"** de aceite. (Números 15:9b TPL)';
  const words = '> … **"dos tercios de un siclo"**… (1 Samuel 13:21b TPL)\n\n> … **"tres décimas de efa"** de harina fina mezclada con **"medio hin"** de aceite. (Números 15:9b TPL)';
  const parts = diffStyled(over, words);
  assert.ok(parts.every((part) => !part.text.includes("*")), "ningún asterisco a la vista");
  assert.ok(parts.some((part) => part.b && part.text.startsWith('"dos')), "la negrita se lee como negrita");
  const changed = parts.filter((part) => part.kind !== "same").map((part) => part.text.trim());
  assert.ok(!changed.includes("harina"), "lo que no cambió no se marca");
  assert.ok(changed.some((word) => word.startsWith('"dos')), "lo que pasó a negrita se marca");
  // A word made bold is a change; the same words in the same style are not.
  assert.ok(diffStyled("un **tercio** del mar", "un **tercio** del mar").every((part) => part.kind === "same"));
  assert.deepEqual(
    diffStyled("un tercio", "un **tercio**").filter((part) => !part.shape).map((part) => [part.text, part.kind, Boolean(part.b)]),
    [["un ", "same", false], ["tercio", "removed", false], ["tercio", "added", true]],
  );
  // A change of format only leaves nothing to mark: the card says so (`showsChange`). A line made another thing, or a
  // link that goes elsewhere, is still a change of the comparison.
  assert.equal(showsChange(diffStyled('con** "medio hin"** de', 'con **"medio hin"** de')), false, "solo el formato");
  assert.equal(showsChange(diffStyled("un tercio", "un cuarto")), true);
  for (const [a, b] of [["# Título", "Título"], ["> a", "a"]]) {
    assert.ok(diffStyled(a!, b!).some((part) => part.kind !== "same"), `${a} → ${b}`);
    assert.equal(showsChange(diffStyled(a!, b!)), false, `${a} → ${b} no se ve`);
  }
  assert.equal(showsChange(diffStyled("[x](http://a)", "[x](http://b)")), true, "un enlace que va a otra parte se marca");
  // Lines stay lines: an item of a list, a quote under another.
  assert.ok(showsChange(diffStyled("1. Uno", "2. Uno")));
  assert.ok(showsChange(diffStyled("* a\n* b", "1. a\n2. b")));
  assert.deepEqual(styledWords("* uno\n* dos").map((word) => word.shape ?? word.text), ["ul*", "uno", "\n", "ul*", "dos"]);
});

console.log(`\nverify-help-markup: ${passed} checks passed.`);
