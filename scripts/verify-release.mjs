import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createServer } from "node:http";
import { once } from "node:events";
import { build } from "vite";
import { chromium } from "playwright-core";
import { prepareRelease, retainReleases } from "./release-assets.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "taller-release-"));
let live = path.join(dir, "a");
let broken = false;
let browser;
const server = createServer((req, res) => {
  const file = new URL(req.url, "http://localhost").pathname.slice(1) || "index.html";
  if (!/^(assets\/)?[\w.-]+$/.test(file)) return res.writeHead(404).end();
  const target = path.join(live, file);
  const type = { ".js": "application/javascript", ".html": "text/html", ".css": "text/css", ".json": "application/json" };
  if (!fs.existsSync(target) || !fs.statSync(target).isFile() || (broken && file.startsWith("assets/missing-"))) {
    return res.writeHead(200, { "Content-Type": "text/html" }).end(fs.readFileSync(path.join(live, "index.html")));
  }
  res.writeHead(200, { "Content-Type": type[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
  res.end(fs.readFileSync(target));
});

try {
  await build({
    configFile: path.resolve("vite.config.ts"), root: path.resolve("scripts/release-fixture"),
    publicDir: false, logLevel: "error", build: { outDir: live, minify: false },
  });
  for (const name of ["sw.js", "manifest.webmanifest", "icon-192.png"]) fs.copyFileSync("public/" + name, path.join(live, name));
  prepareRelease(live);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/";
  const first = live;
  const history = folder => JSON.parse(fs.readFileSync(path.join(folder, "release.json")));
  const original = history(first)[0];
  const next = async n => {
    const folder = path.join(dir, "release-" + n);
    fs.mkdirSync(path.join(folder, "assets"), { recursive: true });
    const bundle = "assets/index-version" + n + ".js";
    fs.writeFileSync(path.join(folder, bundle), 'document.body.textContent="Version ' + n + '"');
    fs.writeFileSync(path.join(folder, "index.html"), '<script type="module" src="/' + bundle + '"></script>');
    for (const name of ["sw.js", "manifest.webmanifest", "icon-192.png"]) fs.copyFileSync("public/" + name, path.join(folder, name));
    prepareRelease(folder);
    await retainReleases(folder, base, history(live)[0].bundle);
    live = folder;
  };
  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } :
    { channel: process.platform === "win32" ? "msedge" : "chrome" });
  const page = await browser.newPage({ viewport: { width: 375, height: 700 }, locale: "es" });
  page.setDefaultTimeout(15000);
  const value = "Una propuesta sin guardar, con dos renglones.\nSigue aquí.";
  const field = page.locator("textarea[data-part=text]");
  const button = name => page.getByRole("button", { name, exact: true });
  // A pre-upgrade service worker may have stored new HTML without the matching JS.
  await page.goto(base + "release.json");
  await page.evaluate(async () => {
    const cache = await caches.open("taller-shell-v3");
    await cache.put("/", new Response("stale HTML", { headers: { "Content-Type": "text/html" } }));
  });
  broken = true;
  await page.goto(base);

  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.evaluate(async () => {
    const old = await caches.open("taller-shell-v3");
    await old.put("/", new Response("stale HTML", { headers: { "Content-Type": "text/html" } }));
  });
  await page.context().setOffline(true);
  await page.reload();
  await field.waitFor();
  await page.context().setOffline(false);
  await field.fill(value);
  assert.equal(await page.evaluate(async () => (await caches.keys()).length > 0), true);
  broken = false;
  await next(1);
  assert.equal((await fetch(base + original.bundle)).headers.get("content-type"), "application/javascript");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await button("Actualizar ahora").waitFor();
  const check = async () => {
    assert.equal(await field.inputValue(), value);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  };
  await check();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    await check();
    if (process.env.RELEASE_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.RELEASE_SCREENSHOTS, width + ".png") });
  }
  page.once("dialog", dialog => dialog.dismiss());
  await button("Actualizar ahora").click();
  await check();
  await button("Más tarde").click();
  await page.waitForSelector(".release-banner", { state: "hidden" });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.evaluate(async () => { const reg = await navigator.serviceWorker.ready; await reg.update(); });
  await page.waitForFunction(async () => {
    const shell = await caches.match("/", { cacheName: "taller-shell-v4" });
    return shell && (await shell.text()).includes("index-version1.js");
  });
  assert.equal(await page.locator(".release-banner").count(), 0);
  for (const n of [2, 3, 4]) await next(n);
  assert.equal(history(live).length, 4);
  assert.ok(!fs.existsSync(path.join(live, original.bundle)));
  // An old, never opened panel must work from the cache alone. The missing
  // panel received HTML during prefetch and fails locally, without unmounting the editor.
  await button("Consultar").click();
  await page.getByText("cached", { exact: true }).waitFor();
  await page.getByText(/No se pudo abrir esta sección/).waitFor();
  await check();
  await field.press("End");
  await field.press("!");
  assert.equal(await field.inputValue(), value + "!");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await button("Actualizar ahora").waitFor();
  await field.fill("");
  page.once("dialog", dialog => dialog.accept());
  await button("Actualizar ahora").click();
  await page.getByText("Version 4").waitFor();
  console.log("OK · El editor conserva la propuesta tras cuatro publicaciones, un fallo y una actualización aplazada.");
} finally {
  await browser?.close();
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
