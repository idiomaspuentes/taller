/**
 * The mock Door43 (scripts/mock-door43/server.mjs) behaves like Door43 where the app's tests lean on it.
 * Run: npm run verify:mock-door43
 * Starts the mock on a free port, talks to it over HTTP, and stops it.
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";

const ORG = "es-419_gl";

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

let child: ChildProcess | undefined;
let base = "";

async function api<T = any>(user: string, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: { Authorization: `token token-${user}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : null) as T;
}
const b64 = (text: string) => Buffer.from(text, "utf-8").toString("base64");
const fromB64 = (text: string) => Buffer.from(text, "base64").toString("utf-8");
const readAt = async (repo: string, path: string, ref: string) => fromB64((await api("ana", "GET", `/repos/${ORG}/${repo}/contents/${path}?ref=${encodeURIComponent(ref)}`)).content);
const write = async (repo: string, path: string, branch: string, text: string) => {
  const now = await api("ana", "GET", `/repos/${ORG}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`).catch(() => null);
  await api("ana", now ? "PUT" : "POST", `/repos/${ORG}/${repo}/contents/${path}`, { content: b64(text), branch, message: "edit", ...(now ? { sha: now.sha } : {}) });
};

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

async function main() {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ["scripts/mock-door43/server.mjs"], { env: { ...process.env, MOCK_PORT: String(port), MOCK_PM_ORG: ORG, MOCK_SEED_BOOK: "" }, stdio: ["ignore", "ignore", "inherit"] });
  for (let i = 0; ; i++) {
    try {
      await fetch(`${base}/__mock/log`);
      break;
    } catch {
      if (i > 100) throw new Error("the mock did not start");
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  await test("agregar etiquetas a un issue que ya existe las agrega, por id o por nombre, sin repetirlas (#114)", async () => {
    const conflict = await api("ana", "POST", `/repos/${ORG}/taller/labels`, { name: "pm/estado:conflicto", color: "e11d21" });
    const started = await api("ana", "POST", `/repos/${ORG}/taller/labels`, { name: "pm/estado:en-curso", color: "0075ca" });
    const issue = await api("ana", "POST", `/repos/${ORG}/taller/issues`, { title: "EST 1:1–3 · TPL", body: "", labels: [started.id] });
    const added = await api<{ name: string }[]>("ana", "POST", `/repos/${ORG}/taller/issues/${issue.number}/labels`, { labels: [conflict.id, started.id] });
    assert.deepEqual(added.map((l) => l.name).sort(), ["pm/estado:conflicto", "pm/estado:en-curso"]);
    const read = await api("ana", "GET", `/repos/${ORG}/taller/issues/${issue.number}`);
    assert.deepEqual(read.labels.map((l: { name: string }) => l.name).sort(), ["pm/estado:conflicto", "pm/estado:en-curso"]);
    await api("ana", "POST", `/repos/${ORG}/taller/issues/${issue.number}/labels`, { labels: ["pm/estado:conflicto"] });
    assert.equal((await api("ana", "GET", `/repos/${ORG}/taller/issues/${issue.number}`)).labels.length, 2, "una etiqueta que ya tiene no se repite");
    const replaced = await api<{ name: string }[]>("ana", "PUT", `/repos/${ORG}/taller/issues/${issue.number}/labels`, { labels: [started.id] });
    assert.deepEqual(replaced.map((l) => l.name), ["pm/estado:en-curso"], "PUT las reemplaza todas");
  });

  await test("el merge_base de un PR es donde se cortó la rama de trabajo, no la punta de la base al abrirlo (#114)", async () => {
    await api("ana", "POST", `/orgs/${ORG}/repos`, { name: "prueba_glt", auto_init: true });
    await api("ana", "POST", `/repos/${ORG}/prueba_glt/branches`, { new_branch_name: "borrador/est/tpl", old_branch_name: "master" });
    await write("prueba_glt", "17-EST.usfm", "borrador/est/tpl", "\\c 1\n\\v 1 Antes.\n\\v 2 Igual.\n");
    const cut = (await api("ana", "GET", `/repos/${ORG}/prueba_glt/branches`)).find((b: { name: string }) => b.name === "borrador/est/tpl").commit.id;
    await api("ana", "POST", `/repos/${ORG}/prueba_glt/branches`, { new_branch_name: "trabajo/est/tpl/ana/3", old_branch_name: "borrador/est/tpl" });
    await write("prueba_glt", "17-EST.usfm", "trabajo/est/tpl/ana/3", "\\c 1\n\\v 1 De Ana.\n\\v 2 Igual.\n");
    // The team's draft moves on after the branch was cut, before the pull is opened.
    await write("prueba_glt", "17-EST.usfm", "borrador/est/tpl", "\\c 1\n\\v 1 Del equipo.\n\\v 2 Igual.\n");
    const pull = await api("ana", "POST", `/repos/${ORG}/prueba_glt/pulls`, { head: "trabajo/est/tpl/ana/3", base: "borrador/est/tpl", title: "EST 1:1–3" });
    assert.equal(pull.merge_base, cut, "el ancestro común");
    assert.notEqual(pull.merge_base, pull.base.sha);
    // What the app compares to find a verse both changed (the team's and Ana's, against this one).
    assert.equal(await readAt("prueba_glt", "17-EST.usfm", pull.merge_base), "\\c 1\n\\v 1 Antes.\n\\v 2 Igual.\n", "se lee el texto del ancestro");
  });

  await test("un PR de una rama cortada de un commit (no de un nombre) también toma ese ancestro (#114)", async () => {
    const tip = (await api("ana", "GET", `/repos/${ORG}/prueba_glt/branches`)).find((b: { name: string }) => b.name === "borrador/est/tpl").commit.id;
    await api("ana", "POST", `/repos/${ORG}/prueba_glt/branches`, { new_branch_name: "trabajo/est/tpl/bea/4", old_ref_name: tip });
    await write("prueba_glt", "17-EST.usfm", "trabajo/est/tpl/bea/4", "\\c 1\n\\v 1 De Bea.\n\\v 2 Igual.\n");
    await write("prueba_glt", "17-EST.usfm", "borrador/est/tpl", "\\c 1\n\\v 1 Otra vez el equipo.\n\\v 2 Igual.\n");
    const pull = await api("ana", "POST", `/repos/${ORG}/prueba_glt/pulls`, { head: "trabajo/est/tpl/bea/4", base: "borrador/est/tpl", title: "EST 1:1–3" });
    assert.equal(pull.merge_base, tip);
  });

  await test("el ancestro se conserva al guardar y volver a cargar el estado del mock", async () => {
    const dump = await fetch(`${base}/__mock/dump`).then((r) => r.json());
    await fetch(`${base}/__mock/load`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(dump) });
    await api("ana", "POST", `/repos/${ORG}/prueba_glt/branches`, { new_branch_name: "trabajo/est/tpl/carla/5", old_branch_name: "borrador/est/tpl" });
    const cut = (await api("ana", "GET", `/repos/${ORG}/prueba_glt/branches`)).find((b: { name: string }) => b.name === "borrador/est/tpl").commit.id;
    await fetch(`${base}/__mock/load`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(await fetch(`${base}/__mock/dump`).then((r) => r.json())) });
    await write("prueba_glt", "17-EST.usfm", "borrador/est/tpl", "\\c 1\n\\v 1 Y otra.\n\\v 2 Igual.\n");
    const pull = await api("ana", "POST", `/repos/${ORG}/prueba_glt/pulls`, { head: "trabajo/est/tpl/carla/5", base: "borrador/est/tpl", title: "EST 1:1–3" });
    assert.equal(pull.merge_base, cut);
    assert.equal(await readAt("prueba_glt", "17-EST.usfm", pull.merge_base), "\\c 1\n\\v 1 Otra vez el equipo.\n\\v 2 Igual.\n");
  });

  await test("fusionar un PR no pisa con su copia vieja un archivo que la rama de trabajo no tocó", async () => {
    await write("prueba_glt", "notas.md", "borrador/est/tpl", "una\n");
    await api("ana", "POST", `/repos/${ORG}/prueba_glt/branches`, { new_branch_name: "trabajo/est/tpl/dina/6", old_branch_name: "borrador/est/tpl" });
    await write("prueba_glt", "17-EST.usfm", "trabajo/est/tpl/dina/6", "\\c 1\n\\v 1 De Dina.\n\\v 2 Igual.\n");
    // The team adds a line to a file Dina never opened.
    await write("prueba_glt", "notas.md", "borrador/est/tpl", "una\ndos\n");
    const pull = await api("ana", "POST", `/repos/${ORG}/prueba_glt/pulls`, { head: "trabajo/est/tpl/dina/6", base: "borrador/est/tpl", title: "EST 1:1–3" });
    await api("ana", "POST", `/repos/${ORG}/prueba_glt/pulls/${pull.number}/merge`, { Do: "merge" });
    assert.equal(await readAt("prueba_glt", "notas.md", "borrador/est/tpl"), "una\ndos\n");
    assert.equal(await readAt("prueba_glt", "17-EST.usfm", "borrador/est/tpl"), "\\c 1\n\\v 1 De Dina.\n\\v 2 Igual.\n");
  });

  await test("un archivo se lee tal cual por la ruta raw de la API, en una rama o en un commit (#67)", async () => {
    const raw = (path: string) => fetch(`${base}/api/v1/repos/${ORG}/prueba_glt/raw/${path}`, { headers: { Authorization: "token token-ana" } });
    const atMaster = await raw("README.md");
    assert.equal(atMaster.status, 200);
    assert.match(await atMaster.text(), /^# prueba_glt/);
    assert.equal(await (await raw(`17-EST.usfm?ref=${encodeURIComponent("trabajo/est/tpl/ana/3")}`)).text(), "\\c 1\n\\v 1 De Ana.\n\\v 2 Igual.\n");
    assert.equal((await raw("no-esta.md")).status, 404);
  });

  console.log(`\nverify-mock-door43: ${passed} checks passed.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => child?.kill());
