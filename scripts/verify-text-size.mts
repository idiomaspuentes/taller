/** The size of the texts of the tools: what a device kept is read back, and the styles have a rule for each text. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { asTextSize, TEXT_SCALE, TEXT_SIZES } from "../src/domain/textSize";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

test("lo guardado en el dispositivo se lee de vuelta, y cualquier otra cosa es el tamaño de siempre", () => {
  assert.deepEqual(TEXT_SIZES.map(asTextSize), ["normal", "large", "larger"]);
  assert.equal(asTextSize(null), "normal");
  assert.equal(asTextSize("enorme"), "normal");
  assert.equal(TEXT_SCALE.normal, 1, "el tamaño de siempre no cambia nada");
  assert.equal(TEXT_SCALE.large < TEXT_SCALE.larger, true);
});

test("una regla partida en varias líneas se lee hasta su llave", () => {
  const css = "html[data-text] .a,\r\n/* html[data-text] .c */\nhtml[data-text] .b { font-size: calc(1rem * var(--ts)); }\n.d { color: red; }";
  const rules = textRules(css);
  assert.equal(rules.length, 1, "una sola regla");
  assert.match(rules[0]!.selector, /\.a,\s*html\[data-text\] \.b$/);
  assert.match(rules[0]!.body, /calc\(1rem \* var\(--ts\)\)/);
  assert.equal(rules.some((rule) => rule.selector.includes(".c")), false, "lo comentado no cuenta");
});

test("cada texto que se lee o se escribe en una herramienta tiene su regla de tamaño", () => {
  const css = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "styles", "components.css"), "utf8");
  const rules = textRules(css);
  // The translation, what it is read against and the original, in each tool that shows them.
  for (const text of [".scripture-editor__verse textarea", ".se-shown", ".af-draft__words .af-word--tap", ".af-ref .af-word", ".af-orig .af-word","dl.rv-sources", ".al-word", ".al-ref__word", ".al-chip__word", ".al-hand__said", ".st-word__text", ".pp-original", ".usfm-ro-root", ".tc .al-diff", ".cr-words", ".cr-why", ".pl-note", ".ns-body", ".ns-article", ".ns-quote", ".vc-verse", ".vc .af-orig .af-word", ".word-sheet", ".st-sheet", ".rf-word", ".rf-item", ".chat-decision__text", ".chat-decision__panel .al-diff", ".plt-text", ".st-aligned", ".st-morph", ".ag-question", ".ag-today__text", ".ag-opt__text", ".ag-opt__why", ".ag-opt__who", ".ag-diff", ".tc[data-lines] .al-diff", ".ck-verse", ".ck-quote", ".addr-hint__text", ".crp__cell", ".crp__head", ".af-heading", ".af-about__rule", ".guide__text", ".alg-index__lead", ".alg-play__say", ".alg-item__title", ".alg-item__ex", ".alg-hint", ".alg-steps", ".alg-lex__note", ".alg-play__title", ".alg-play__n", ".alg-head__sub", ".alg-item__see", ".alg-lex__word",
    // The Translation phase: the notes wherever they are read, the box of the helps editor, what is reviewed in pairs, Words and Academy.
    ".scripture-editor__help-md", ".mde-box", ".rv-item__text", ".rv-piece__text", ".rv-piece__ref", ".ab-marked", ".rv-round", ".rv-foot .rv-foot__line", ".rv-foot .rv-foot__link", ".rv-foot .tool-foot__actions > button", ".tool-foot p", ".tool-foot__actions > button", ".rv-comment__where", ".rv-help__now", ".ab-text", ".ab-peek", ".ab-read", ".fam-notes__body", ".fam-sheet", ".fam-panel > .pe-hint", ".fam-aside > .pe-hint", ".sp-card", ".sp-card__w", ".sp-card__title", ".sp-heb", ".sp-vx__b", ".sp-passage__label", ".sp-passage__scope", ".sp-jot", ".sp-pg",
    // The column of the editor of the draft, read as «Estudiar», and adding to the glossary from a word.
    ".se-read__text", ".sp-now", ".se-read__other", ".se-read__intro > summary", ".se-read__loose-title", ".se-notes__open", ".se-notes__back", ".se-reading__hint", ".se-word-sheet .fx-body.sp-text",
    ".gw-q", ".gw-piece", ".gw-input", ".gw-save", ".gw-hint", ".gw-type", ".gw-more > summary", ".gw-what", ".gw-failed", ".gw-back", ".gw-add", ".gw-label", ".gw-status",
    ".fam-notes__quote", ".rv-comment__text", ".scripture-editor__help-body", ".ab-over .hs-quote", ".hs-verse p", ".ab-result__text", ".rv-notquite", ".rv-choose", ".rv-proposal__why", ".rv-fold", ".rv-proposal .af-textarea", ".rv-comment__lead", ".rv-menu__item", ".pu .pu__use", ".pu .pu__done", ".pu .pu__changed", ".rv-comment .rv-comment__fix", ".rv-screen .rv-state", ".rv-screen .rv-tap", ".rv-screen .rv-piece__meta", ".rv-screen .rv-piece__name", ".rv-screen .rv-piece__close", ".rv-screen .rv-band", ".rv-screen .rv-band__tag", ".rv-screen .rv-band__text", ".rv-screen .rv-link", ".rv-screen .rv-note__count", ".rv-screen .rv-note__body", ".rv-screen .rv-comment__meta", ".rv-screen .rv-comment__who", ".rv-screen .rv-comment__state", ".rv-screen .rv-comment__text", ".rv-screen .rv-next", ".rv-screen .rv-back", ".rv-screen .rv-general__title", ".rv-screen .rv-end__back", ".rv-screen .rv-col__text", ".rv-screen .rv-col__hand", ".rv-screen .rv-band .step-hints__lead", ".rv-screen .rv-band .step-hints__brief", ".rv-screen .rv-toggle", ".rv-screen .rv-comment__done", ".rv-screen .rv-comment__foot .rv-comment__act", ".rv-screen .rv-band .step-hints__n",
    // «Traducir notas»: the chapter beside the help, with the words of the help marked; the help on white.
    ".he-col__text", ".he-col__legend", ".he-panels__btn", ".rv-screen .rv-help__en", ".rv-screen .rv-help__es", ".rv-screen .rv-help__label", ".rv-screen .rv-help__none", ".rv-screen .rv-help__done", ".rv-screen .rv-help__error", ".rv-screen .rv-one .rv-help__say", ".rv-screen .he-position", ".hl-entry__tag--reviewed", ".he-screen .hs-phrases dd", ".he-screen .hs-phrases dt", ".he-screen .ab-peek", ".he-screen .ab-say", ".he-screen .ab-row__next", ".hm--said .hm__send", ".hm--said .hm__cancel", ".hm--said .rv-comment__text", ".hm--said .rv-comment__meta",
    // The group reading as a conversation (delivery 6): its verses are the review's pieces; what is around them.
    ".gr-top", ".gr-line", ".gr-passage__wait", ".gr-passage__place", ".gr-said__who", ".gr-faces__said", ".gr-faces__more", ".gr-pick .pe-seg__opt", ".rv-screen .rv-one .hs-phrases dd", ".gr-which__list > button", ".gr-end__agree", ".gr-said__gone",
    // «El borrador tiene un error»: the original and the verse in the sheet, what it changes, and the question of the review.
    ".de-source__text", ".de-diff", ".vf-box", ".vf .se-line__box", ".vf-note", ".de-compare__text", ".de-ask", ".de-because", ".de-choice__name"]) {
    assert.equal(rules.some((rule) => rule.selector.includes(text)), true, `falta la regla de ${text}`);
  }
  // `var(--ts, 1)` is the same size: a rule that also holds without `data-text` needs the fallback.
  for (const rule of rules) assert.match(rule.body, /calc\([\d.]+rem \* var\(--ts(?:, ?1)?\)\)/, `una regla que no crece con el tamaño elegido: ${rule.selector.slice(0, 80)}`);
});

/**
 * Each rule whose selector starts with `html[data-text]`, as its selector and what is inside its braces. A selector
 * may be split over several lines (one per text), so a rule is read up to its brace, not by the line; comments do not
 * count.
 */
function textRules(css: string): { selector: string; body: string }[] {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((match) => ({ selector: match[1]!.trim(), body: match[2]! }))
    .filter((rule) => rule.selector.startsWith("html[data-text]"));
}

console.log(`\nverify-text-size: ${passed} checks passed.`);
