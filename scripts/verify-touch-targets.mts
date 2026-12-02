/**
 * The controls drawn lower than 44 px answer a finger on 44 all the same (#132). What a browser measures is not
 * checked here: that the shared rule still covers each of them, and that nothing else in the stylesheet takes the
 * pseudo-element it uses or clips it.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const css = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "styles", "components.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Every rule as its selector and what is inside its braces; an `@media` opening is not part of the first one. */
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({ selector: match[1]!.trim(), body: match[2]! }));

/** The selectors a `:where(...)` list names. */
const listed = (selector: string) =>
  selector.slice(selector.indexOf(":where(") + 7, selector.lastIndexOf(")")).split(",").map((one) => one.trim());

const shared = rules.filter((rule) => rule.selector.startsWith(":where(.rv-toggle"));
const placed = shared.find((rule) => /position:\s*relative/.test(rule.body));
const reach = shared.find((rule) => rule.selector.endsWith("::after"));

// The controls of the issue, and the others under 44 px found on the same screens. `.pc-portion__row` is not among
// them: it is not touched itself, its two buttons are.
const CONTROLS = [
  ".rv-toggle", ".step-hints__open", "button.step-ask__manage", "a.step-ask__glossary", ".al-modes button", ".gl-used .gl-word", ".gl-more > summary", ".pe-back", ".pe-seg__opt", ".pe-list button", ".pe-steps button", ".pf-steps button", ".pc-act", ".pc-join",
  ".al-reference > summary", ".dialog-close", ".user-menu__button", ".pf-back", ".pf-actions .btn", ".wp-suggest__actions .btn", ".pe-actions .btn", ".pe-add", ".pe-more", ".pe-chip", ".pe-icon", ".pe-row__fold",
  ".pe-crumb button", ".ce-remove", ".ce-actions .btn", ".pj-order .btn", ".wa-remove", ".wa-add",
];

test("la regla compartida nombra cada control, y los dos que la forman nombran los mismos", () => {
  assert.ok(placed && reach, "faltan la regla que posiciona el control o la que amplía su toque");
  assert.deepEqual(listed(reach.selector.replace(/::after$/, "")), listed(placed.selector));
  for (const control of CONTROLS) assert.ok(listed(placed.selector).includes(control), `falta ${control}`);
});

test("lo que amplía el toque no pinta nada y llega a 44 px", () => {
  assert.match(reach!.body, /content:\s*""/);
  assert.match(reach!.body, /position:\s*absolute/);
  assert.match(reach!.body, /width:\s*max\(100%, min\(44px,/);
  assert.match(reach!.body, /height:\s*max\(100%, min\(44px,/);
  assert.doesNotMatch(reach!.body, /background|border|shadow|outline|color/);
});

/** Whether a selector of a list ends on this control, whatever states or attributes it adds. */
function aims(selector: string, control: string, ending: string): boolean {
  const escaped = control.replace(/^(button|a)(?=\.)/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const state = "(?:\\[[^\\]]*\\]|:(?!:)[a-z-]+(?:\\([^)]*\\))?|\\.[a-zA-Z][\\w-]*)*";
  return selector.split(",").some((one) => new RegExp(`${escaped}${state}${ending}$`).test(one.trim()));
}

test("ningún control de la lista dibuja otro ::after: se pisarían", () => {
  for (const control of CONTROLS)
    for (const rule of rules) {
      if (rule === reach || !aims(rule.selector, control, "::?after")) continue;
      assert.doesNotMatch(rule.body, /content:/, `${rule.selector} usa el ::after de ${control}`);
    }
});

test("la regla vale en el teléfono y con el dedo", () => {
  const before = css.slice(0, css.indexOf(":where(.rv-toggle"));
  assert.match(before.slice(before.lastIndexOf("@media")), /^@media \(max-width: 767px\), \(pointer: coarse\)\s*\{\s*$/);
});

test("ninguna regla general de botones o desplegables usa ese ::after", () => {
  // `.pf-actions .btn` or `.dialog-close` are buttons too: a pseudo-element given to all of them would land here.
  for (const rule of rules) {
    if (!rule.selector.split(",").some((one) => /^(button|summary|label|\.btn)(\[[^\]]*\]|:(?!:)[a-z-]+)*::?after$/.test(one.trim()))) continue;
    assert.doesNotMatch(rule.body, /content:/, `${rule.selector} usa el ::after de los controles`);
  }
});

test("ninguno recorta lo que sale de él, salvo el botón de la persona, que la regla suelta", () => {
  for (const control of CONTROLS) {
    const clipped = rules.filter((rule) => aims(rule.selector, control, "") && /overflow(-[xy])?:\s*(hidden|clip|auto|scroll)/.test(rule.body));
    if (control !== ".user-menu__button") assert.deepEqual(clipped.map((rule) => rule.selector), [], `${control} recorta su ::after`);
  }
  assert.ok(rules.some((rule) => rule.selector === ".user-menu__button" && /overflow:\s*visible/.test(rule.body)));
});

test("los números de versículo de la alineación llegan con su ::before, y la fila les deja ese sitio (#185)", () => {
  const before = rules.find((rule) => rule.selector === ".al-verse-tab::before");
  assert.ok(before && /content:\s*""/.test(before.body) && /inset:\s*-0\.3125rem/.test(before.body));
  assert.ok(rules.some((rule) => rule.selector.endsWith(".al-verses") && /padding-block:\s*0\.25rem/.test(rule.body) && /margin-block:\s*-0\.25rem/.test(rule.body)));
});

test("los huecos que dan sitio al dedo no los pisa una utilidad leída después (#185)", () => {
  // `utilities.css` comes after this file: a single class loses to the `gap-*` the same element carries.
  assert.ok(rules.some((rule) => rule.selector === ".wa.grid" && /row-gap:\s*0\.625rem/.test(rule.body)));
  assert.ok(rules.some((rule) => rule.selector === ".wa-list.flex" && /row-gap:\s*0\.5rem/.test(rule.body)));
  assert.ok(rules.some((rule) => rule.selector === ".pe-crumb--two" && /row-gap:\s*1\.625rem/.test(rule.body)));
});

console.log(`\n${passed} comprobaciones en verde`);
