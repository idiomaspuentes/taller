/**
 * A tool screen is as tall as what is seen of the phone, never taller: its foot (the button of a review, «Terminé el
 * borrador») must not be cut off under the address bar. On Android, 100vh is the height with the bar hidden; a screen
 * whose min-height says 100vh is taller than what is seen while the bar shows, and a min-height wins over a height.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(path.join(root, "src", "styles", "components.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of the rules whose whole selector is one class, in the order of the file (later wins). */
function declarationsOf(className: string): [string, string][] {
  const out: [string, string][] = [];
  const rule = new RegExp(`(^|[}\\s])\\.${className}\\s*\\{([^}]*)\\}`, "g");
  for (const match of css.matchAll(rule)) {
    for (const part of match[2]!.split(";")) {
      const at = part.indexOf(":");
      if (at > 0) out.push([part.slice(0, at).trim(), part.slice(at + 1).trim()]);
    }
  }
  return out;
}

/** What an element with these classes ends up with for a property, from the one-class rules, in the file's order. */
function cascaded(classes: string[], property: string): string | undefined {
  const positioned = classes.flatMap((name) => {
    const rule = new RegExp(`(^|[}\\s])\\.${name}\\s*\\{([^}]*)\\}`, "g");
    return [...css.matchAll(rule)].map((match) => ({ index: match.index!, body: match[2]! }));
  });
  positioned.sort((a, b) => a.index - b.index);
  let value: string | undefined;
  for (const rule of positioned) {
    for (const part of rule.body.split(";")) {
      const at = part.indexOf(":");
      if (at > 0 && part.slice(0, at).trim() === property) value = part.slice(at + 1).trim();
    }
  }
  return value;
}

test("la lectura de una regla toma la última declaración del archivo", () => {
  assert.equal(declarationsOf("fam").some(([name]) => name === "height"), true, ".fam tiene su altura");
});

test("una pantalla de herramienta (.scripture-editor .fam) no es más alta que lo que se ve del teléfono", () => {
  const screens = new Set<string>();
  const dir = path.join(root, "src", "components");
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".tsx"))) {
    const text = readFileSync(path.join(dir, file), "utf8");
    for (const match of text.matchAll(/className="([^"]*)"/g)) {
      const classes = match[1]!.split(/\s+/);
      if (classes.includes("scripture-editor") && classes.includes("fam")) screens.add(file);
    }
  }
  assert.ok(screens.size >= 3, `se esperaban las pantallas de «Estudiar», el editor de ayudas y la revisión; hay ${[...screens].join(", ")}`);
  assert.match(cascaded(["scripture-editor", "fam"], "height") ?? "", /dvh/, "la altura es la de lo que se ve");
  const min = cascaded(["scripture-editor", "fam"], "min-height") ?? "";
  assert.doesNotMatch(min, /\d\s*vh/, `min-height ${min} haría la pantalla más alta que lo que se ve con la barra del navegador`);
});

console.log(`\nverify-screen-height: ${passed} checks passed.`);
