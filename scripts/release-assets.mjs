import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { retrying } from "./publish-guard.mjs";

const asset = /^assets\/[\w.-]+-[\w-]{8,}\.(?:js|css|woff2)$/;
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const read = (dist, name) => fs.readFileSync(path.join(dist, name));
const entry = html => html.match(/assets\/index-[\w-]+\.js/)?.[0];

export function prepareRelease(dist) {
  const bundle = entry(read(dist, "index.html").toString());
  const files = {};
  for (const name of fs.readdirSync(path.join(dist, "assets"))) {
    const file = "assets/" + name;
    if (asset.test(file)) files[file] = digest(read(dist, file));
  }
  if (!files[bundle]) throw new Error("Missing application entry");
  const worker = read(dist, "sw.js").toString();
  const marker = "/* RELEASE_FILES */ []";
  if (!worker.includes(marker)) throw new Error("Missing cache marker");
  fs.writeFileSync(path.join(dist, "sw.js"), worker.replace(marker, JSON.stringify(Object.keys(files))));
  fs.writeFileSync(path.join(dist, "release.json"), JSON.stringify([{ bundle, files }]));
}

async function download(base, file) {
  return retrying(async () => {
    const response = await fetch(new URL(file, base), { redirect: "error", signal: AbortSignal.timeout(30000) });
    if (file === "release.json" && response.status === 404) return download(base, "");
    const type = response.headers.get("content-type") || "";
    if (!response.ok || (asset.test(file) && (/html/i.test(type) || (file.endsWith(".js") && !/javascript/i.test(type))))) {
      throw new Error("Invalid deployed file " + file);
    }
    return Buffer.from(await response.arrayBuffer());
  });
}

// The last pre-manifest release only has Vite's references in HTML, JS and CSS.
async function legacy(base, bundle, html) {
  const files = {};
  const pending = new Set([bundle]);
  const discover = text => {
    for (const [file] of text.matchAll(/(?:assets\/|\.\/)[\w.-]+-[\w-]{8,}\.(?:js|css|woff2)\b/g)) {
      pending.add(file.replace(/^\.\//, "assets/"));
    }
  };
  discover(html);
  for (const file of pending) {
    if (pending.size > 150) throw new Error("Unexpected asset count");
    const bytes = await download(base, file);
    files[file] = digest(bytes);
    if (!file.endsWith(".woff2")) discover(bytes.toString());
  }
  return [{ bundle, files }];
}

// Only immutable public build files. Never copy an old shell, service worker or user data.
export async function retainReleases(dist, base, liveBundle) {
  const [current] = JSON.parse(read(dist, "release.json"));
  const raw = (await download(base, "release.json")).toString();
  const history = raw.trimStart().startsWith("<")
    ? await legacy(base, liveBundle, raw) : JSON.parse(raw);
  if (history[0]?.bundle !== liveBundle) throw new Error("Unexpected live release");
  const keep = history.filter(r => r.bundle !== current.bundle).slice(0, 3);
  const files = new Map(Object.entries(current.files));
  const missing = [];
  for (const release of keep) {
    if (!asset.test(release.bundle) || !release.files[release.bundle]) throw new Error("Invalid entry");
    for (const [file, hash] of Object.entries(release.files)) {
      if (!asset.test(file) || !/^[a-f0-9]{64}$/.test(hash) || files.size > 600) throw new Error("Invalid asset");
      if (files.has(file)) {
        if (files.get(file) !== hash) throw new Error("Asset collision " + file);
        continue;
      }
      files.set(file, hash);
      missing.push(file);
    }
  }
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (missing.length) {
      const file = missing.pop();
      const bytes = await download(base, file);
      if (digest(bytes) !== files.get(file)) throw new Error("Invalid digest " + file);
      fs.writeFileSync(path.join(dist, file), bytes, { flag: "wx" });
    }
  }));
  fs.writeFileSync(path.join(dist, "release.json"), JSON.stringify([current, ...keep]));
  console.log("Versiones anteriores conservadas:", keep.length);
}
