/** Workspaces that share an organization must never see each other's issues, projects or files. */
import { checkCoordination } from "../push-worker/src/coordinationCheck";
import { teamRulesPath } from "../src/domain/teamRules";
import { articleOwners } from "../src/domain/articleHome";
import { parseTermRows } from "../src/domain/afinacionWords";
import type { DcsIssue } from "@ip-lms/dcs-client";
import { diagramsPath } from "../src/domain/diagrams";
import assert from "node:assert/strict";
import { listMyIssues, listPmTouchedSince, listSpaceWork, listProjectOpenIssues, pmIssueLabelNames } from "../src/dcs/issues";
import { assignmentsPath, projectsIndexPath, teamsPath, workflowsPath, inventoryPath } from "../src/domain/store";
import { issueInScope, projectFromMilestone, scopeKey, scopeLabelName, scopedMilestone, setActiveScope } from "../src/domain/scope";
import { issueProjectId } from "../src/domain/myTasks";
import { endorsementKey, endorsementStore, reportsKey } from "../src/dcs/unitPublish";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  setActiveScope("");
  await fn();
  setActiveScope("");
  passed++;
  console.log(`ok  ${name}`);
}

const issue = (number: number, labels: string[], milestone?: string) => ({
  number,
  title: `Subtarea ${number}`,
  state: "open",
  labels: labels.map((name, i) => ({ id: i + 1, name })),
  milestone: milestone ? { title: milestone } : undefined,
  repository: { name: "taller", full_name: "es-419_gl/taller" },
});
const legacy = issue(1, ["pm", "pm/tarea:t1"], "NEH");
const portuguese = issue(2, ["pm", "pm/tarea:t1", scopeLabelName("pt")], "pt/NEH");
const spanish = issue(3, ["pm", "pm/tarea:t2", scopeLabelName("es")], "es/NEH");

await test("cada espacio solo reconoce sus subtareas; el que no tiene scope no ve las de los demás", () => {
  assert.equal(issueInScope(legacy, ""), true);
  assert.equal(issueInScope(portuguese, ""), false, "sin scope no se ven las que llevan scope");
  assert.equal(issueInScope(spanish, ""), false);
  assert.equal(issueInScope(portuguese, "pt"), true);
  assert.equal(issueInScope(spanish, "pt"), false, "otro scope");
  assert.equal(issueInScope(legacy, "pt"), false, "las de siempre tampoco entran en un espacio con scope");
});

await test("los hitos y los proyectos: el prefijo se pone al escribir y se quita al leer", () => {
  assert.equal(scopedMilestone("NEH", "pt"), "pt/NEH");
  assert.equal(scopedMilestone("NEH", ""), "NEH");
  assert.equal(projectFromMilestone("pt/NEH"), "NEH");
  assert.equal(projectFromMilestone("NEH"), "NEH");
  assert.equal(issueProjectId(portuguese as never), "NEH", "el proyecto de una subtarea no lleva el prefijo");
});

await test("las subtareas nuevas llevan la etiqueta del espacio solo si el espacio tiene scope", () => {
  const order = { resource: "tpl", teamId: "t1", teamName: "Equipo", chapter: 1, book: "NEH" } as never;
  assert.ok(!pmIssueLabelNames(order).some((l) => l.includes("espacio")));
  setActiveScope("pt");
  assert.ok(pmIssueLabelNames(order).includes("pm/espacio:pt"));
});

await test("los archivos del plan y las copias del navegador se separan por scope", () => {
  assert.equal(assignmentsPath("es-419", "NEH"), "es-419/NEH/assignments.json", "sin scope, como siempre");
  assert.equal(projectsIndexPath("es-419"), "es-419/projects.json");
  setActiveScope("pt");
  assert.equal(assignmentsPath("es-419", "NEH"), "pt/es-419/NEH/assignments.json", "el mismo idioma en otro espacio no choca");
  assert.equal(teamsPath("es-419"), "pt/es-419/teams.json");
  assert.equal(inventoryPath("es-419", "NEH"), "pt/es-419/NEH/inventory.json");
  assert.equal(projectsIndexPath("es-419"), "pt/es-419/projects.json");
  assert.equal(teamRulesPath("pm-traductores-tpl"), "pt/reglas/pm-traductores-tpl.json", "las reglas de un equipo son de su espacio");
  assert.equal(diagramsPath("jon", 2), "pt/diagramas/JON/2.json", "los diagramas que un equipo corrige son de su espacio");
  assert.equal(workflowsPath(), "pt/workflows.json");
  assert.equal(scopeKey(), "pt:");
});

await test("los reportes y el aval de una validación van al repositorio del plan, en la carpeta del espacio", () => {
  // The committee writes there and nowhere in the texts (Abel, 17 October): it only comments and asks for changes.
  assert.deepEqual(endorsementStore("es-419_gl"), { owner: "es-419_gl", repo: "taller" });
  const ctx = { book: "ezr", projectId: "EZR", issueNumber: 640, taskId: "validar" };
  assert.equal(reportsKey(ctx), "EZR.640.aval");
  assert.equal(endorsementKey({ book: "EZR", range: { chapter: 1, from: 1, to: 11 } }).startsWith("EZR.aval-unidad."), true);
  setActiveScope("pt");
  assert.equal(reportsKey(ctx), "pt/EZR.640.aval", "la misma subtarea en otro espacio no choca");
  assert.equal(endorsementKey({ book: "EZR", range: { chapter: 1, from: 1, to: 11 } }).startsWith("pt/EZR.aval-unidad."), true);
});

// A Door43 whose search returns issues of every workspace, as it does: it cannot tell them apart.
function fakeDoor43(all: unknown[]) {
  const urls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    urls.push(url);
    if (url.includes("/issues/search") || /\/repos\/[^/]+\/taller\/issues\?/.test(url)) return new Response(JSON.stringify(all), { status: 200, headers: { "content-type": "application/json" } });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  return urls;
}
const session = { host: "https://qa.door43.org", username: "ana", token: "t" } as never;

await test("«mis tareas» de cada espacio: aunque Door43 devuelva las de todos, solo quedan las suyas", async () => {
  fakeDoor43([legacy, portuguese, spanish]);
  assert.deepEqual((await listMyIssues(session, "es-419_gl")).map((i) => i.number), [1], "sin scope: solo las de siempre");
  setActiveScope("pt");
  assert.deepEqual((await listMyIssues(session, "es-419_gl")).map((i) => i.number), [2]);
  setActiveScope("es");
  assert.deepEqual((await listMyIssues(session, "es-419_gl")).map((i) => i.number), [3]);
});

await test("al pedir un proyecto se pide el hito con el prefijo del espacio", async () => {
  const urls = fakeDoor43([portuguese]);
  setActiveScope("pt");
  const rows = await listProjectOpenIssues(session, "es-419_gl", "neh");
  assert.equal(rows.length, 1);
  assert.ok(urls.some((u) => decodeURIComponent(u).includes("milestones=pt/NEH")), urls.join("\n"));
});

await test("lo que se movió en el plan se mira solo en el espacio propio: lo de otro espacio no refresca esta lista", async () => {
  const touched = (row: object, at: string) => ({ ...row, updated_at: at });
  const urls = fakeDoor43([touched(legacy, "2026-10-06T10:00:00Z"), touched(portuguese, "2026-10-06T10:01:00Z"), touched(spanish, "2026-10-06T10:02:00Z")]);
  assert.deepEqual(await listPmTouchedSince(session, "es-419_gl", "2026-10-06T09:58:00Z"), ["1:2026-10-06T10:00:00Z"]);
  assert.ok(urls.some((u) => decodeURIComponent(u).includes("since=2026-10-06T09:58:00Z")), urls.join("\n"));
  setActiveScope("pt");
  assert.deepEqual(await listPmTouchedSince(session, "es-419_gl", "2026-10-06T09:58:00Z"), ["2:2026-10-06T10:01:00Z"]);
});

await test("«Mi trabajo» lee solo las subtareas del espacio propio, todas o las que cambiaron desde la última vez", async () => {
  setActiveScope("");
  const urls = fakeDoor43([legacy, portuguese, spanish]);
  const all = await listSpaceWork(session, "es-419_gl");
  assert.deepEqual(all.issues.map((i) => i.number), [1], "sin scope: solo las de siempre");
  assert.equal(all.whole, true, "una página corta: se leyó todo");
  assert.ok(urls.some((u) => decodeURIComponent(u).includes("state=all")), urls.join("\n"));
  setActiveScope("pt");
  assert.deepEqual((await listSpaceWork(session, "es-419_gl", new Date("2026-10-06T09:58:00Z"))).issues.map((i) => i.number), [2]);
  assert.ok(urls.some((u) => decodeURIComponent(u).includes("since=2026-10-06T09:58:00")), urls.join("\n"));
});

await test("«Mi trabajo» sabe cuando la lectura se cortó en su última página, aunque lo de otros espacios se aparte", async () => {
  setActiveScope("es");
  // Every page comes back full, and none of it is of this space: the count that says «cut» is of what Door43 answered.
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const limit = Number(url.searchParams.get("limit")) || 50;
    const page = Number(url.searchParams.get("page")) || 1;
    const rows = Array.from({ length: limit }, (_, i) => ({ ...(portuguese as object), number: page * 1000 + i, id: page * 1000 + i }));
    return new Response(JSON.stringify(rows), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const read = await listSpaceWork(session, "es-419_gl");
  assert.equal(read.issues.length, 0);
  assert.equal(read.whole, false);
});

await test("el artículo de Palabras se revisa solo en una subtarea del espacio activo", () => {
  const terms = parseTermRows([{ Reference: "1:1", ID: "a", TWLink: "rc://*/tw/dict/bible/kt/rey" }]);
  const issue = (number: number, scope: string) => ({ number, title: "EST 1", state: "open",
    labels: [{ name: "pm/tarea:words" }, { name: scopeLabelName(scope) }] }) as DcsIssue;
  const list = [issue(1, "uno"), issue(2, "dos")];
  const owner = (scope: string) => articleOwners(list, terms, { taskId: "words", stepId: "read", book: "EST", scope });
  assert.equal(owner("uno").get("bible/kt/rey.md")?.issueNumber, 1);
  assert.equal(owner("").size, 0);
});

await test("el aviso de coordinación descarta otro espacio antes de leer el libro o el equipo", async () => {
  const org = "es-419_gl";
  let reads = 0;
  const result = await checkCoordination({
    host: "https://test.invalid", token: "mock",
    fetch: async (url) => {
      reads++;
      assert.ok(url.endsWith("/issues/12"));
      return Response.json({ state: "open", milestone: { title: "TIT" }, labels: [{ name: scopeLabelName("otro") }] });
    },
  }, {
    org, scope: "", project: "TIT", book: "TIT", task: "task", step: "step", lang: "es", issue: 12,
    draft: { owner: org, repo: "es-419_glt", filepath: "57-TIT.usfm", branch: "tit" }, points: [],
  }, Date.now());
  assert.equal(reads, 1);
  assert.deepEqual(result, { who: [], due: [], future: [] });
});

console.log(`\nverify-scope: ${passed} checks passed.`);
