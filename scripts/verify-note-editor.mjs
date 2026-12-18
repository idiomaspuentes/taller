import { zipSync, strToU8 } from "fflate";
// Run with node scripts/verify-note-editor.mjs. Use the installed Edge on Windows.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const server = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false, open: false }, logLevel: "error" });
let browser;
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || (process.platform === "win32" ? "msedge" : undefined) });
  const body = await server.transformIndexHtml("/test.html", `<!doctype html><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <div id="root"></div>
    <script type="module">
      import "/src/index.css";
      import React from "react";
      import { createRoot } from "react-dom/client";
      import { MarkdownEditor } from "/src/components/MarkdownEditor.tsx";
      import { ProposalMarked } from "/src/components/ProposalMarked.tsx";
      import { NoteReviewDialog } from "/src/components/NoteReviewDialog.tsx";
      import { NoteReviewThread, CommentHeader } from "/src/components/NoteReviewThread.tsx";
      import { ProposalUse } from "/src/components/ProposalUse.tsx";
      function Thread() {
        const proposal = {over:{text:"Era aceptable."}, words:{text:"Fue aceptable."}};
        const [now, onUse] = React.useState(proposal.over);
        return React.createElement("main", {className:"he-screen"},
          React.createElement(NoteReviewThread, {count:1},
            React.createElement("ul", {className:"rv-comments"},
              React.createElement("li", {className:"rv-comment"},
                React.createElement(CommentHeader, {author:"Ana", at:"2026-12-17", edited:true}),
                React.createElement(ProposalUse, {proposal, now, own:location.hash === "#author", onUse, what:"piece", markdown:true})
              ))));
      }
      function Demo() {
        const ref = React.useRef();
        const [review, setReview] = React.useState(false);
        const [value, onChange] = React.useState("Vea [Nehemías 2:19](../02/19.md). [[rc://*/ta/man/translate/figs-metaphor]]");
        return React.createElement("main", null,
          React.createElement(MarkdownEditor, {ref, value, onChange, book:"NEH", compact:true, linkBlocks:true}),
          React.createElement("button",{id:"missing",onMouseDown:e=>e.preventDefault(),onClick:()=>ref.current.insertAtCursor("[final](../02/21.md)")},"Insert"),
          React.createElement("button",{id:"verse",onMouseDown:e=>e.preventDefault(),onClick:()=>{
            const link = {text:"verse 5",target:"../02/05.md",raw:"[verse 5](../02/05.md)"};
            ref.current.insertAtCursor(link,{lang:"es-419",book:"NEH"});
          }},"Verse"),
          React.createElement("button",{id:"review",onClick:()=>setReview(true)},"Review"),
          React.createElement("button",{id:"edit",onClick:()=>setReview("edit")},"Edit"),
          React.createElement("button",{id:"empty",onClick:()=>setReview("empty")},"Empty"),
          review === "edit" || review === "empty" ? React.createElement(NoteReviewDialog,{editing:true,title:"Nehemías 2:6",book:"NEH",lang:"es-419",
            original:"As in [verse 5](../02/05.md).",draft:review === "empty" ? "" : "  En el versículo [5](../02/05.md), **fue** aceptable.",
            startWhy:"Más claro",busy:false,close:()=>setReview(false),
            propose:async (text, why)=>{onChange(JSON.stringify([text,why]));return true}
          }) : review && React.createElement(NoteReviewDialog,{title:"2:6",book:"NEH",lang:"es-419",
            original:"As in [verse 5](../02/05.md).",draft:"En el versículo [verse 5](../02/05.md).",
            busy:false,close:()=>setReview(false),propose:async text=>{onChange(text);return true}}),
          React.createElement("output", null, value),
          React.createElement(ProposalMarked, {markdown:true, proposal:{
            over:{text:"En el versículo [verse 5](../02/05.md), **era** *aceptable*. [5](../../mat/02/05.md)"},
            words:{text:"En el versículo [5](../02/05.md), **fue** *aceptable*. [5](../../mrk/02/05.md)",
              secondary:"[[rc://*/ta/man/translate/figs-metaphor]] [guía](javascript:alert)"}
          }}));
      }
      createRoot(document.querySelector("#root")).render(React.createElement(location.hash ? Thread : Demo));
    </script>`);
  for (const width of [375, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 760 }, hasTouch: true });
    page.setDefaultTimeout(12000);
    page.on("pageerror", e => console.error(e.message));
    await page.route(base + "test.html", route => route.fulfill({ contentType: "text/html", body }));
    await page.route("**/archive/*.zip", route => {
      const file = route.request().url().includes("_tw/") ? "tw/bible/kt/grace.md" : "ta/translate/figs-simile/title.md";
      return route.fulfill({ headers: { "Access-Control-Allow-Origin": "*" }, body: Buffer.from(zipSync({ [file]: strToU8(file.startsWith("tw") ? "# Gracia" : "Símil") })) });
    });
    await page.goto(base + "test.html");
    const chips = page.locator(".note-link-chip");
    const dialog = page.locator(".note-link-dialog");
    const output = page.locator("output");
    const open = chip => width === 375 ? chip.tap() : chip.click();
    await open(chips.first());
    assert.equal(await chips.first().getAttribute("contenteditable"), "false");
    await dialog.locator("input").nth(1).fill("20");
    await dialog.locator("[type=submit]").click();
    const expected = "Vea [Nehemías 2:20](../02/20.md). [[rc://*/ta/man/translate/figs-metaphor]]";
    assert.equal(await output.textContent(), expected);
    assert.equal(await chips.first().innerText(), "Nehemías 2:20");
    await open(chips.last());
    await dialog.locator("input").fill("figs-simile");
    await page.keyboard.press("Escape");
    assert.equal(await output.textContent(), expected);
    await chips.last().focus();
    await page.keyboard.press("Enter");
    await dialog.locator("input").fill("simil");
    await dialog.locator(".link-options button").filter({hasText:/símil/i}).first().click();
    await dialog.locator("[type=submit]").click();
    assert.equal(await output.textContent(), expected.replace("figs-metaphor", "figs-simile"));
    await open(chips.first());
    await dialog.locator("select").selectOption({label:"Tito"});
    await dialog.locator("[type=submit]").click();
    assert.ok((await output.textContent()).includes("[Tito 2:20](../../tit/02/20.md)"));
    await page.locator(".mde-box").focus();
    await page.locator(".mde-tool[aria-expanded]").click();
    await page.getByRole("tab").nth(1).click();
    await page.locator(".link-search input").fill("grac");
    await page.locator(".link-options button").filter({hasText:/gracia/i}).first().click();
    await page.locator(".mde-link .mde-row button").first().click();
    assert.ok((await output.textContent()).includes("[[rc://*/tw/dict/bible/kt/grace]]"));
    assert.equal(await dialog.count(), 0);
    await open(chips.first());
    assert.equal(await dialog.locator("select option").count(), 66);
    await page.keyboard.press("Escape");
    await page.reload();
    // Direct insertion from the missing-link action must work before the editor receives focus.
    const direct = page.locator("#missing");
    await direct.click();
    assert.match((await output.textContent()).trimEnd(), /\[final\]\(\.\.\/02\/21\.md\)$/);
    const endChip = chips.last();
    await page.locator(".mde-box").evaluate(el => {
      el.focus();
      const text = el.querySelector("p").firstChild;
      getSelection().collapse(text, 0);
    });
    await direct.press("Enter");
    assert.match(await output.textContent(), /^\[final\]\(\.\.\/02\/21\.md\) Vea/);
    const beforeMove = await output.textContent();
    const grip = endChip.locator(".note-grip");
    const client = await page.context().newCDPSession(page);
    async function dragTo(x,y) {
      const bounds = await grip.boundingBox();
      const start = {x:bounds.x + bounds.width/2,y:bounds.y + bounds.height/2};
      if (width === 375) {
        const touch = (type,touchPoints) => client.send("Input.dispatchTouchEvent",{type,touchPoints});
        await touch("touchStart",[start]);
        await touch("touchMove",[{x,y}]);
        await touch("touchEnd",[]);
      } else {
        await page.mouse.move(start.x,start.y);
        await page.mouse.down();
        await page.mouse.move(x,y,{steps:6});
        await page.mouse.up();
      }
    }
    await dragTo(20,700);
    assert.equal(await output.textContent(), beforeMove);
    const point = await page.locator(".mde-box").evaluate(el => {
      const text = Array.from(el.querySelector("p").childNodes).find(n => n.nodeType === 3 && n.data.includes("Vea"));
      const range = document.createRange();
      range.setStart(text, text.data.indexOf("Vea")+3);
      range.collapse(true);
      const rect = range.getBoundingClientRect();
      return {x:rect.x,y:rect.y+rect.height/2};
    });
    await dragTo(point.x,point.y);
    assert.ok((await output.textContent()).includes("Vea [final](../02/21.md) [Nehemías"),await output.textContent());
    assert.equal((await output.textContent()).split("[final]").length,3);
    assert.equal(await dialog.count(),0);
    await page.keyboard.press("Control+z");
    assert.equal(await output.textContent(), beforeMove);
    await dragTo(point.x,point.y);
    await page.keyboard.type("!");
    assert.ok((await output.textContent()).includes("[final](../02/21.md)!"));
    console.log("ok", width, "verse, resource, cancel, keyboard, Markdown round trip");
    await page.locator(".mde-box").fill("En el versículo ");
    await page.keyboard.press("End");
    await page.locator("#verse").click();
    assert.equal((await output.textContent()).trim(), "En el versículo [5](../02/05.md)");
    await page.reload();
    await page.locator("#review").click();
    await page.locator(".nr-options:not(.nr-methods) label").last().click();
    await page.locator(".nr-methods label").last().click();
    await page.locator(".nr-editor .note-fix .note-actions button").last().click();
    await page.locator(".nr-foot button").last().click();
    assert.equal(await output.textContent(),"En el versículo [5](../02/05.md).");
    const proposal = page.locator("[data-proposal-read]");
    assert.doesNotMatch(await proposal.innerText(), /\.md|rc:|javascript:|\*|\[|\]/);
    assert.equal(await proposal.locator(".proposal-link[title='2:5']").count(), 1);
    assert.equal((await proposal.locator(".proposal-link[title='2:5'] del").innerText()).trim(), "verse");
    assert.match(await proposal.innerText(), /Mateo 2:5/);
    assert.match(await proposal.innerText(), /Marcos 2:5/);
    assert.equal(await proposal.locator("ins strong").innerText(), "fue");
    assert.equal(await proposal.locator("em").innerText(), "aceptable");
    assert.equal(await proposal.locator("a").count(), 0);
    assert.ok(await proposal.evaluate(el => el.scrollWidth <= el.clientWidth));
    const modal = page.locator(".nr-dialog");
    const save = modal.locator(".nr-foot button").last();
    await page.locator("#edit").click();
    assert.equal(await modal.locator(".nr-options:visible").count(), 0);
    assert.equal(await modal.locator(".note-link-chip").count(), 1);
    assert.equal(await modal.locator(".mde-box strong").innerText(), "fue");
    assert.doesNotMatch(await modal.innerText(), /\.md|\*\*/);
    assert.equal(await modal.locator("textarea").inputValue(), "Más claro");
    assert.equal(await save.isDisabled(), true);
    await modal.locator("textarea").fill("Otra explicación");
    page.once("dialog", d => d.accept());
    await modal.locator(".nr-foot button").first().click();
    await page.locator("#edit").click();
    assert.equal(await modal.locator("textarea").inputValue(), "Más claro");
    await modal.locator("textarea").fill("");
    await save.click();
    await modal.waitFor({state:"detached"});
    assert.deepEqual(JSON.parse(await output.textContent()), ["  En el versículo [5](../02/05.md), **fue** aceptable.",null]);
    await page.locator("#edit").click();
    await modal.locator(".mde-box").focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" Otra frase.");
    await save.click();
    await modal.waitFor({state:"detached"});
    const [words,why] = JSON.parse(await output.textContent());
    assert.equal(words.trim(), "En el versículo [5](../02/05.md), **fue** aceptable. Otra frase.");
    assert.equal(why, "Más claro");
    await page.locator("#empty").click();
    await modal.locator("textarea").fill("Explicación corregida");
    await save.click();
    await modal.waitFor({state:"detached"});
    assert.deepEqual(JSON.parse(await output.textContent()), ["","Explicación corregida"]);
    for (const role of ["shared", "author"]) {
      await page.goto(base + "test.html#" + role);
      await page.reload();
      const thread = page.locator(".note-thread");
      await thread.locator(".rv-comment__who").waitFor();
      assert.equal(await thread.locator(".rv-comment__who").innerText(), "Ana");
      assert.ok(await thread.evaluate(el => el.scrollWidth <= el.clientWidth));
      const use = thread.locator("[data-use-words]");
      assert.equal(await use.count(), role === "author" ? 1 : 0);
      if (role === "author") {
        await use.click();
        await thread.locator(".pu__done").waitFor();
        assert.equal(await use.count(), 0);
      }
    }
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
