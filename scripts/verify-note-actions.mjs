// Run after npm run build. The development server can load these styles in a different order.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const dist = resolve(process.argv[2] || "dist");
const html = await readFile(resolve(dist, "index.html"), "utf8");
const sheets = [...html.matchAll(/href="\/?(assets\/[^"]+\.css)"/g)];
assert.ok(sheets.length, "Build Taller before checking the note actions");
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } :
  { channel: process.platform === "win32" ? "msedge" : "chrome" });
try {
  const page = await browser.newPage();
  await page.setContent(`<main class="rv-screen" data-note-focus>
    <section class="rv-one" data-note-review>
      <div class="review-pair" style="max-width:44rem;margin:auto">
        <section class="note-thread">
          <ul class="rv-comments"><li class="rv-comment review-card">
            <p class="rv-comment__meta">
              <span class="review-initial">M</span><span class="rv-comment__who">Maria Fernanda da Silva</span>
              <span class="rv-comment__when">17 dez · editado</span>
              <span class="rv-comment__state">Aberto</span>
            </p>
            <blockquote class="review-cite">Fragmento</blockquote><p class="rv-comment__text">Comentario</p>
            <div class="rv-comment__foot">
              <button class="rv-comment__resolve">Marcar como resolvido</button>
              <button class="rv-comment__act rv-comment__more">Mais</button>
            </div>
          </li><li class="rv-comment review-card"><p class="rv-comment__lead">Propone</p></li></ul>
        </section>
        <div class="focus-choice">
          <div class="rv-say"><div class="rv-say__row"><button class="rv-notquite">Comentar</button></div></div>
          <button class="btn">De acuerdo</button>
        </div>
      </div>
    </section>
    <div class="review-bar" data-note-review>
      <div class="rv-say"><div class="rv-say__row">
        <button class="work-back">Anterior</button><button class="rv-notquite">Comentar</button><button class="rv-next work-forward">Siguiente</button>
      </div></div>
    </div>
  </main>`);
  for (const [, file] of sheets) await page.addStyleTag({ path: resolve(dist, file) });
  for (const width of [320, 375, 768, 1280, 1536]) {
    await page.setViewportSize({ width, height: 686 });
    const readable = await page.locator(".note-thread").evaluate(thread => {
      const [who, when, state] = Array.from(thread.querySelectorAll(".rv-comment__meta span:not(.review-initial)"), el => el.getBoundingClientRect());
      const actions = Array.from(thread.querySelectorAll("button"));
      return thread.scrollWidth <= thread.clientWidth && who.right <= state.left &&
        (thread.clientWidth > 480 || when.top >= who.bottom) &&
        actions.every(button => button.offsetHeight >= 44 && button.offsetWidth >= 44);
    });
    assert.ok(readable, "Comment metadata and actions must fit at " + width);
    const spacing = await page.locator(".note-thread").evaluate(thread => {
      const cards = Array.from(thread.querySelectorAll(".review-card"));
      const [first, second] = cards.map(card => card.getBoundingClientRect());
      return {
        inset: parseFloat(getComputedStyle(cards[0]).paddingTop),
        gap: second.top - first.bottom,
      };
    });
    assert.ok(spacing.inset >= 14, width + "px: first comment lacks top padding");
    assert.ok(spacing.gap >= 15.9, width + "px: comment cards must be separated");
    for (const label of ["Comentar", "Añadir comentario"]) {
      await page.locator(".focus-choice .rv-notquite").evaluate((el, text) => { el.textContent = text; }, label);
      const gap = await page.locator(".focus-choice").evaluate(row => {
        const [a, b] = Array.from(row.querySelectorAll("button"), el => el.getBoundingClientRect());
        return Math.max(b.left - a.right, b.top - a.bottom);
      });
      assert.ok(gap >= 7.9, `${width}px: ${label} has only ${gap}px of clearance`);
    }
    const aligned = await page.locator(".review-bar").evaluate(row => {
      const [a, b, c] = Array.from(row.querySelectorAll("button"), el => el.getBoundingClientRect());
      return a.right <= b.left && b.right <= c.left && a.bottom > b.top && b.bottom > c.top;
    });
    assert.ok(aligned, "Navigation must keep three separate actions at " + width);
    console.log("ok", width, "px");
  }
} finally {
  await browser.close();
}
