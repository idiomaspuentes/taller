/**
 * A proposal or objection as a decision of the team, against a fake Door43 in memory:
 * opening it, voting, closing (applying the alignment only if the verse did not change),
 * and what is written where.
 */
import { openTextProposal } from "../src/dcs/alignmentDecisionStore";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import type { OriginalWordToken, WordToken } from "@usfm-tools/editor-core";
import { addSourcesToBox } from "@usfm-ast/alignment-box-model";
import type { GtSession } from "../src/dcs/auth";
import { closeAlignmentDecision, currentVerseHash, loadProposalFiles, openAlignmentDecision, postVote, readDecisionVotes, remindDecisionVoters, resetDecisionSweep, sweepDecisionReminders } from "../src/dcs/alignmentDecisionStore";
import { saveVerseAlignment } from "../src/dcs/alignmentStore";
import { loadDecisionFiles } from "../src/dcs/afinacionStore";
import { tallyOf, alineacionDecisionData, mayReword, DECISION_EVENT } from "../src/domain/chatEvents/alineacionDecision";
import { getChatEventType } from "../src/domain/chatEvents/registry";
import "../src/dcs/alignmentDecisionThread";
import { parseChatEvent } from "../src/domain/chatEvent";
import { mergeDecisionFiles } from "../src/domain/reviewRound";
import { tokensFromText, viewFromTokens } from "../src/domain/verseEditView";
import { resolveChatEvent } from "../src/domain/chatEvents/registry";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

// ---- a tiny Door43: files by repo/branch/path, issues, labels, milestones and comments ----
const files = new Map<string, { text: string; sha: string }>();
let counter = 0;
const fkey = (repo: string, branch: string, path: string) => `${repo}@${branch}::${path}`;
const put = (repo: string, branch: string, path: string, text: string) => files.set(fkey(repo, branch, path), { text, sha: `sha${++counter}` });
type FakeIssue = { id: number; number: number; title: string; body: string; state: string; labels: { id: number; name: string }[]; assignees: unknown[]; milestone?: unknown };
const issues: FakeIssue[] = [];
const comments = new Map<number, { id: number; body: string; created_at: string; user: { login: string } }[]>();
const labels: { id: number; name: string }[] = [];
const milestones: { id: number; title: string }[] = [];
let clock = Date.parse("2026-10-01T12:00:00Z");
let actor = "bea";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  const method = init?.method ?? "GET";
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
  const c = /\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/.exec(url.pathname);
  if (c) {
    const repo = `${c[1]}/${c[2]}`;
    const path = decodeURIComponent(c[3]!);
    const branch = method === "GET" ? (url.searchParams.get("ref") ?? "main") : String(body.branch ?? "main");
    if (method === "GET") {
      const hit = files.get(fkey(repo, branch, path));
      if (hit) return json({ name: path.split("/").pop(), path, sha: hit.sha, size: hit.text.length, type: "file", content: Buffer.from(hit.text, "utf-8").toString("base64"), encoding: "base64" });
      const prefix = `${repo}@${branch}::${path}/`;
      const inDir = [...files.entries()].filter(([k]) => k.startsWith(prefix));
      if (inDir.length) return json(inDir.map(([k, v]) => ({ name: k.slice(prefix.length), path: k.slice(`${repo}@${branch}::`.length), sha: v.sha, size: v.text.length, type: "file" })));
      return json({ message: "not found" }, 404);
    }
    const target = fkey(repo, branch, path);
    const current = files.get(target);
    if (current && body.sha !== current.sha) return json({ message: "sha mismatch" }, current ? 422 : 404);
    if (!current && body.sha) return json({ message: "not found" }, 404);
    files.set(target, { text: Buffer.from(String(body.content), "base64").toString("utf-8"), sha: `sha${++counter}` });
    return json({ content: { sha: files.get(target)!.sha }, commit: { sha: "c" } });
  }
  if (/\/repos\/BSOJ\/taller\/labels$/.test(url.pathname)) {
    if (method === "POST") {
      const l = { id: labels.length + 1, name: String(body.name) };
      labels.push(l);
      return json(l, 201);
    }
    return json(labels);
  }
  if (/\/repos\/BSOJ\/taller\/milestones$/.test(url.pathname)) {
    if (method === "POST") {
      const m = { id: milestones.length + 1, title: String(body.title) };
      milestones.push(m);
      return json(m, 201);
    }
    return json(milestones);
  }
  if (/\/repos\/BSOJ\/taller\/issues$/.test(url.pathname) && method === "POST") {
    const number = issues.length + 10;
    const ids = (body.labels as number[] | undefined) ?? [];
    const issue: FakeIssue = { id: number, number, title: String(body.title), body: String(body.body), state: "open", labels: labels.filter((l) => ids.includes(l.id)), assignees: [] };
    issues.push(issue);
    return json(issue, 201);
  }
  // A comment edited: ids repeat between issues here, so the newest issue that has it is the one.
  const ce = /\/repos\/BSOJ\/taller\/issues\/comments\/(\d+)$/.exec(url.pathname);
  if (ce && method === "PATCH") {
    for (const n of [...comments.keys()].sort((a, b) => b - a)) {
      const cm = (comments.get(n) ?? []).find((c) => c.id === Number(ce[1]));
      if (cm) {
        cm.body = String(body.body);
        return json(cm);
      }
    }
    return json({ message: "not found" }, 404);
  }
  const im = /\/repos\/BSOJ\/taller\/issues\/(\d+)(?:\/(comments))?$/.exec(url.pathname);
  if (im) {
    const number = Number(im[1]);
    if (im[2] === "comments") {
      const list = comments.get(number) ?? [];
      if (method === "POST") {
        clock += 60_000;
        const cm = { id: list.length + 1, body: String(body.body), created_at: new Date(clock).toISOString(), user: { login: actor } };
        comments.set(number, [...list, cm]);
        return json(cm, 201);
      }
      return json(list);
    }
    const issue = issues.find((i) => i.number === number);
    if (!issue && number >= 10) return json({ message: "not found" }, 404);
    if (method === "PATCH" && issue) {
      if (typeof body.state === "string") issue.state = body.state;
      return json(issue);
    }
    // parent subtarea (number < 10) accepts comments only
    return json({ number });
  }
  return json({ message: "not found" }, 404);
}) as typeof fetch;

const session = (username: string) => ({ host: "http://fake.local", token: "t", username, canManage: username === "ana" }) as unknown as GtSession;
const target = { owner: "es-419_gl", repo: "es-419_glt", branch: "neh" };
const REPO = "es-419_gl/es-419_glt";
const draftPath = "16-NEH.usfm";
const source = { id: "unfoldingWord/hbo_uhb", layerDir: "hbo_uhb" };
const BS = String.fromCharCode(92);
const NL = String.fromCharCode(10);
const draftUsfm = ["id NEH", "c 1", "p", "v 1 Las palabras de Nehemías", ""].map((l) => (l ? BS + l : l)).join(NL);
const draftNow = () => files.get(fkey(REPO, "neh", draftPath))!.text;
const wordsIn = (usfm: string) => [...usfm.matchAll(new RegExp(BS + BS + "w ([^|]+)" + BS + "|", "g"))].map((m) => m[1]);

const src = (index: number, surface: string) => ({ verseSid: "NEH 1:1", surface, strong: "H" + index, lemma: surface, occurrence: 1, occurrences: 1, index }) as OriginalWordToken;
const tw = (index: number, surface: string) => ({ verseSid: "NEH 1:1", surface, occurrence: 1, occurrences: 1, index }) as WordToken;
const so = [src(0, "דִּבְרֵי"), src(1, "נְחֶמְיָה")];
const tr = [tw(0, "Las"), tw(1, "palabras"), tw(2, "de"), tw(3, "Nehemías")];
// Ana's alignment: «דִּבְרֵי» = Las palabras de, «נְחֶמְיָה» = Nehemías
const anas = addSourcesToBox(so, tr, addSourcesToBox(so, tr, [], "u0", [0, 1, 2]), "u1", [3]);
// Bea's proposal: «דִּבְרֵי» = Las palabras, «נְחֶמְיָה» = de Nehemías
const beas = addSourcesToBox(so, tr, addSourcesToBox(so, tr, [], "u0", [0, 1]), "u1", [2, 3]);

const task = { projectId: "NEH", taskId: "afinar-tpl-1", taskName: "Afinar TPL 1", resource: "tpl" as const, parentIssue: 1 };
const view = viewFromTokens({ rtl: true, original: so, gloss: ["The words of", "Nehemiah"], draftBefore: tr });
const common = { pmOrg: "BSOJ", task, target, draftFilepath: draftPath, source, book: "NEH", chapter: 1, verse: 1, aligners: ["ana"], thresholds: { minAgree: 2, minIndependent: 1 }, view, oldText: "Las palabras de Nehemías" };

const cardOf = async (issueNumber: number) => {
  const first = (comments.get(issueNumber) ?? [])[0]!;
  return parseChatEvent(first.body)!;
};

put("BSOJ/taller", "main", "config.json", JSON.stringify({ levels: { ana: "habilitada", bea: "habilitada", carla: "habilitada" } }));
put(REPO, "neh", draftPath, draftUsfm);
actor = "ana";
await saveVerseAlignment({ session: session("ana"), target, filepath: draftPath, book: "NEH", chapter: 1, verse: 1, groups: anas, source });
const baseHash = currentVerseHash(draftNow(), "NEH", 1, 1, source);

await test("una propuesta se guarda en el repositorio del texto y abre una subtarea libre para el equipo", async () => {
  actor = "bea";
  const opened = await openAlignmentDecision({ ...common, session: session("bea"), kind: "proposal", note: "«de» va con Nehemías", baseHash, before: anas, proposed: beas, now: new Date("2026-10-01T12:00:00Z") });
  assert.match(opened.id, /^bea-/);
  assert.equal(opened.issue.state, "open");
  assert.ok(files.has(fkey(REPO, "neh", `checkings/proposals/NEH.1-1.${opened.id}.proposal.json`)), "el archivo de la propuesta");
  assert.ok(opened.issue.labels?.some((l) => l.name === "pm/tarea:afinar-tpl-1"), "queda en la misma tarea");
  assert.match(opened.issue.body ?? "", /gateway-work-order/, "tiene el marcador de subtarea");
  assert.deepEqual(opened.issue.assignees ?? [], [], "nadie la tiene: es libre para el equipo");
  const card = await cardOf(opened.issue.number);
  const data = alineacionDecisionData(card)!;
  assert.equal(data.baseHash, baseHash);
  assert.deepEqual(card.mentions, ["ana"], "se avisa a quien alineó");
  assert.ok(data.before[0]!.includes("דִּבְרֵי") && data.after[0]!.includes("Las palabras"), "la tarjeta muestra antes y después");
  const mine = mergeDecisionFiles(await loadDecisionFiles(session("bea"), target, "NEH")).filter((d) => d.reviewer === "bea");
  assert.equal(mine[0]!.status, "revise");
  assert.equal(mine[0]!.proposalId, opened.id, "la respuesta de quien propone lleva el número de la propuesta");
  assert.equal((await loadProposalFiles(session("bea"), target, "NEH")).proposals.length, 1);
});

await test("cada voto es un comentario; con el mínimo de habilitadas, una independiente y nadie en contra se decide y se aplica", async () => {
  const issue = issues[0]!;
  const data = alineacionDecisionData(await cardOf(issue.number))!;
  actor = "carla";
  await postVote(session("carla"), "BSOJ", issue.number, data, "aceptar");
  const read = await readDecisionVotes(session("carla"), "BSOJ", issue.number, `ad:${data.id}`);
  assert.deepEqual(read.votes.map((v) => `${v.by}:${v.option}`), ["carla:aceptar"]);
  const levels = { ana: "habilitada", bea: "habilitada", carla: "habilitada" } as const;
  const tally = tallyOf(data, { votes: read.votes, levels: { ...levels }, now: "2026-10-02T00:00:00Z" });
  assert.equal(tally.winner, "aceptar");

  const closed = await closeAlignmentDecision({ session: session("carla"), pmOrg: "BSOJ", threadIssue: issue.number, data, option: "aceptar", how: "consenso" });
  assert.equal(closed.outcome, "aceptada");
  assert.equal(issue.state, "closed", "la subtarea se cierra");
  assert.deepEqual(wordsIn(draftNow()), ["Las", "palabras", "de", "Nehemías"], "las palabras siguen, con la nueva alineación");
  assert.notEqual(currentVerseHash(draftNow(), "NEH", 1, 1, source), baseHash, "la alineación cambió");
  const { results } = await loadProposalFiles(session("carla"), target, "NEH");
  assert.equal(results[0]!.outcome, "aceptada");
  assert.equal(results[0]!.newHash, currentVerseHash(draftNow(), "NEH", 1, 1, source), "el resultado guarda la huella de la versión nueva");
  const thread = await readDecisionVotes(session("carla"), "BSOJ", issue.number, `ad:${data.id}`);
  assert.ok(thread.closed, "el hilo muestra que se cerró");
  // the words are still the same; only the links changed
  assert.equal(wordsIn(draftNow()).length, 4);
});

await test("si la alineación cambió mientras se decidía, la propuesta caduca y no se aplica", async () => {
  actor = "bea";
  const freshHash = currentVerseHash(draftNow(), "NEH", 1, 1, source);
  const opened = await openAlignmentDecision({ ...common, session: session("bea"), kind: "proposal", note: "otra idea", baseHash: freshHash, before: beas, proposed: anas, now: new Date("2026-10-01T13:00:00Z") });
  actor = "ana";
  await saveVerseAlignment({ session: session("ana"), target, filepath: draftPath, book: "NEH", chapter: 1, verse: 1, groups: addSourcesToBox(so, tr, [], "u0", [0]), source });
  const before = draftNow();
  const data = alineacionDecisionData(await cardOf(opened.issue.number))!;
  const closed = await closeAlignmentDecision({ session: session("carla"), pmOrg: "BSOJ", threadIssue: opened.issue.number, data, option: "aceptar", how: "consenso" });
  assert.equal(closed.outcome, "caducada");
  assert.equal(draftNow(), before, "el borrador no se toca");
});

await test("una propuesta rechazada deja la alineación como estaba y se registra", async () => {
  actor = "bea";
  const h = currentVerseHash(draftNow(), "NEH", 1, 1, source);
  const opened = await openAlignmentDecision({ ...common, session: session("bea"), kind: "proposal", note: "otra", baseHash: h, before: anas, proposed: beas, now: new Date("2026-10-01T14:00:00Z") });
  const before = draftNow();
  const data = alineacionDecisionData(await cardOf(opened.issue.number))!;
  const closed = await closeAlignmentDecision({ session: session("ana"), pmOrg: "BSOJ", threadIssue: opened.issue.number, data, option: "rechazar", how: "coordinacion" });
  assert.equal(closed.outcome, "rechazada");
  assert.equal(draftNow(), before);
  const { results } = await loadProposalFiles(session("ana"), target, "NEH");
  const mine = results.find((r) => r.id === opened.id)!;
  assert.deepEqual([mine.outcome, mine.how, mine.by], ["rechazada", "coordinacion", "ana"]);
});

await test("una objeción no lleva alineación; si prospera se le pide a quien alineó que la ajuste", async () => {
  actor = "bea";
  const h = currentVerseHash(draftNow(), "NEH", 1, 1, source);
  const opened = await openAlignmentDecision({ ...common, session: session("bea"), kind: "objection", note: "«Nehemías» está mal unida", baseHash: h, before: anas, words: ["נְחֶמְיָה#1"], now: new Date("2026-10-01T15:00:00Z") });
  const fileText = files.get(fkey(REPO, "neh", `checkings/proposals/NEH.1-1.${opened.id}.proposal.json`))!.text;
  assert.ok(!fileText.includes('"proposed"') && fileText.includes("נְחֶמְיָה#1"));
  const mine = mergeDecisionFiles(await loadDecisionFiles(session("bea"), target, "NEH")).filter((d) => d.proposalId === opened.id);
  assert.equal(mine[0]!.status, "rejected");
  const data = alineacionDecisionData(await cardOf(opened.issue.number))!;
  const before = draftNow();
  const closed = await closeAlignmentDecision({ session: session("carla"), pmOrg: "BSOJ", threadIssue: opened.issue.number, data, option: "cambiar", how: "consenso" });
  assert.equal(closed.outcome, "realinear");
  assert.equal(draftNow(), before, "una objeción nunca cambia la alineación");
  const last = (comments.get(opened.issue.number) ?? []).at(-1)!;
  assert.deepEqual(parseChatEvent(last.body)?.mentions, ["bea", "ana"], "se avisa a quien objetó y a quien alineó, no a quien lo confirma");
  assert.ok(last.body.includes("@bea @ana"), "y se les nombra donde Door43 lo lee");
});

await test("una objeción sin nota no abre nada: una duda sin escribir no dice nada", async () => {
  actor = "bea";
  const h = currentVerseHash(draftNow(), "NEH", 1, 1, source);
  const before = issues.length;
  await assert.rejects(() => openAlignmentDecision({ ...common, session: session("bea"), kind: "objection", note: "  ", baseHash: h, before: anas, words: ["נְחֶמְיָה#1"] }), /qué quieres cambiar/);
  assert.equal(issues.length, before);
});

const cardType = () => getChatEventType(DECISION_EVENT)!;
const envFor = (login: string, issueNumber: number) => ({ session: session(login), pmOrg: "BSOJ", issueNumber });
const viewerFor = (login: string) => ({ username: login, canManage: login === "ana", assignees: [] as string[] });
const optionsNow = async (login: string, issueNumber: number) => {
  const event = await cardOf(issueNumber);
  const prepared = await cardType().prepare!(event, envFor(login, issueNumber));
  return { event, options: cardType().options!(event, { viewer: viewerFor(login), prepared }) };
};

await test("los votos solo registran: al llegar al consenso se avisa, pero nada se cierra ni se aplica hasta que una persona lo confirma", async () => {
  actor = "bea";
  const h = currentVerseHash(draftNow(), "NEH", 1, 1, source);
  const opened = await openAlignmentDecision({ ...common, session: session("bea"), kind: "proposal", note: "unir distinto", baseHash: h, before: anas, proposed: beas, now: new Date("2026-10-01T16:00:00Z") });
  const n = opened.issue.number;
  const event = await cardOf(n);
  const before = draftNow();

  actor = "carla";
  const items = await cardType().run!("aceptar", event, envFor("carla", n));
  assert.equal(items.length, 2, "el voto y el aviso de consenso");
  assert.equal(issues.find((i) => i.number === n)!.state, "open", "sigue abierta");
  assert.equal(draftNow(), before, "la alineación no se tocó");
  const notice = parseChatEvent((comments.get(n) ?? []).at(-1)!.body)!;
  assert.equal(notice.type, "alineacion-consenso");
  assert.deepEqual([...notice.mentions!].sort(), ["ana", "bea"], "se avisa a quien propuso y a quien alineó");

  // The same vote again (two taps) writes nothing: neither the vote nor the notice.
  actor = "carla";
  const written = (comments.get(n) ?? []).length;
  const again = await cardType().run!("aceptar", event, envFor("carla", n));
  assert.equal(again.length, 0, "el mismo voto otra vez no se escribe");
  assert.equal((comments.get(n) ?? []).length, written);

  const { options } = await optionsNow("ana", n);
  assert.equal(options[0]!.id, "confirmar", "lo primero que se ofrece es confirmar");
  assert.match(options[0]!.confirm ?? "", /@carla/);
  assert.match(options[0]!.confirm ?? "", /Se aplicará la alineación propuesta/);
  assert.match(options[0]!.confirm ?? "", /¿Confirma que/);

  actor = "ana";
  const closed = await cardType().run!("confirmar", event, envFor("ana", n));
  assert.equal(issues.find((i) => i.number === n)!.state, "closed");
  assert.notEqual(draftNow(), before, "ahora sí se aplicó");
  assert.equal(closed.length, 1, "el cierre");
  assert.match(parseChatEvent((comments.get(n) ?? []).at(-1)!.body)!.summary, /Lo confirmó @ana por el equipo\./);
});

await test("si alguien cambia su voto antes de confirmar, ya no hay consenso y confirmar falla", async () => {
  actor = "bea";
  const h = currentVerseHash(draftNow(), "NEH", 1, 1, source);
  const opened = await openAlignmentDecision({ ...common, session: session("bea"), kind: "proposal", note: "de nuevo", baseHash: h, before: anas, proposed: beas, now: new Date("2026-10-01T17:00:00Z") });
  const n = opened.issue.number;
  const event = await cardOf(n);
  actor = "carla";
  await cardType().run!("aceptar", event, envFor("carla", n));
  actor = "ana";
  await assert.rejects(() => cardType().run!("rechazar", event, envFor("ana", n)), /Di por qué no/, "un no a una propuesta dice por qué");
  await cardType().run!("rechazar", event, { ...envFor("ana", n), input: "prefiero como estaba" });
  assert.match((comments.get(n) ?? []).at(-1)!.body, /prefiero como estaba/, "y queda dicho en la conversación");
  const { options } = await optionsNow("ana", n);
  assert.ok(!options.some((o) => o.id === "confirmar"), "ya no se ofrece confirmar");
  const before = draftNow();
  await assert.rejects(() => cardType().run!("confirmar", event, envFor("ana", n)), /Ya no hay consenso/);
  assert.equal(draftNow(), before);
  assert.equal(issues.find((i) => i.number === n)!.state, "open");
});

await test("quien propone no puede votar su propia propuesta", async () => {
  actor = "bea";
  const h = currentVerseHash(draftNow(), "NEH", 1, 1, source);
  const opened = await openAlignmentDecision({ ...common, session: session("bea"), kind: "proposal", note: "y otra", baseHash: h, before: anas, proposed: beas, now: new Date("2026-10-01T18:00:00Z") });
  const event = await cardOf(opened.issue.number);
  await assert.rejects(() => cardType().run!("aceptar", event, envFor("bea", opened.issue.number)), /Es tu propuesta/);
  const { options } = await optionsNow("bea", opened.issue.number);
  assert.ok(options.every((o) => o.blockReason), "sus botones salen bloqueados con el motivo");
});

await test("una propuesta puede cambiar el texto: la tarjeta muestra el diff y las cajas resaltadas, y al aceptarla se escribe el texto y la alineación", async () => {
  // start from a known state: the draft as Ana left it, aligned
  put(REPO, "neh", draftPath, draftUsfm);
  actor = "ana";
  await saveVerseAlignment({ session: session("ana"), target, filepath: draftPath, book: "NEH", chapter: 1, verse: 1, groups: anas, source });
  const h = currentVerseHash(draftNow(), "NEH", 1, 1, source);
  const newText = "Las palabras de Nehemías el profeta";
  const newTokens = tokensFromText(newText, "NEH 1:1");
  const wanted = addSourcesToBox(so, newTokens, addSourcesToBox(so, newTokens, [], "u0", [0, 1, 2]), "u1", [3]);
  actor = "bea";
  const opened = await openAlignmentDecision({
    ...common,
    session: session("bea"),
    kind: "proposal",
    note: "falta decir quién es",
    baseHash: h,
    before: anas,
    proposed: wanted,
    oldText: "Las palabras de Nehemías",
    newText,
    view: viewFromTokens({ rtl: true, original: so, gloss: ["The words of", "Nehemiah"], draftBefore: tr, draftAfter: newTokens }),
    now: new Date("2026-10-01T19:00:00Z"),
  });
  const event = await cardOf(opened.issue.number);
  const panels = resolveChatEvent(event).panels;
  const diff = panels.find((p) => p.custom?.kind === "diff");
  assert.ok(diff, "hay un panel con el diff");
  assert.match(JSON.stringify(diff!.custom), /"ins".*el profeta|el profeta.*"ins"/);
  const proposed = panels.find((p) => p.label === "Alineación propuesta")!;
  assert.equal((proposed.custom!.data as { draft: string }).draft, "after", "la alineación propuesta se dibuja con las palabras del texto nuevo");
  assert.equal(panels.filter((p) => p.custom?.kind === "cajas").length, 2, "las uniones de ahora y las propuestas, en cajas");

  const file = JSON.parse(files.get(fkey(REPO, "neh", `checkings/proposals/NEH.1-1.${opened.id}.proposal.json`))!.text);
  assert.equal(file.newText, newText);
  assert.equal(file.oldText, "Las palabras de Nehemías");

  const before = draftNow();
  const data = alineacionDecisionData(event)!;
  const closed = await closeAlignmentDecision({ session: session("carla"), pmOrg: "BSOJ", threadIssue: opened.issue.number, data, option: "aceptar", how: "consenso" });
  assert.equal(closed.outcome, "aceptada");
  assert.notEqual(draftNow(), before);
  assert.match(draftNow().replace(/\s+/g, " "), /el profeta/, "el texto nuevo quedó escrito");
  assert.deepEqual(wordsIn(draftNow()), ["Las", "palabras", "de", "Nehemías"], "las palabras alineadas siguen; las nuevas quedan sin unir");
  const { results } = await loadProposalFiles(session("carla"), target, "NEH");
  assert.equal(results.find((r) => r.id === opened.id)!.newHash, currentVerseHash(draftNow(), "NEH", 1, 1, source));
});

await test("una propuesta que solo cambia la alineación no muestra diff de texto, y una objeción resalta sus cajas en amarillo", async () => {
  actor = "bea";
  put(REPO, "neh", draftPath, draftUsfm);
  actor = "ana";
  await saveVerseAlignment({ session: session("ana"), target, filepath: draftPath, book: "NEH", chapter: 1, verse: 1, groups: anas, source });
  const h = currentVerseHash(draftNow(), "NEH", 1, 1, source);
  actor = "bea";
  const p = await openAlignmentDecision({ ...common, session: session("bea"), kind: "proposal", note: "solo unión", baseHash: h, before: anas, proposed: beas, now: new Date("2026-10-01T20:00:00Z") });
  const pp = resolveChatEvent(await cardOf(p.issue.number)).panels;
  assert.ok(!pp.some((x) => x.custom?.kind === "diff"), "sin cambio de texto no hay diff");
  const changed = (pp.find((x) => x.label === "Alineación propuesta")!.custom!.data as { highlight: { tone: string; keys: string[] } }).highlight;
  assert.equal(changed.tone, "changed");
  assert.deepEqual([...changed.keys].sort(), ["0", "1"], "cambian las dos primeras cajas");
  const o = await openAlignmentDecision({ ...common, session: session("bea"), kind: "objection", note: "mal unida", baseHash: h, before: anas, words: ["נְחֶמְיָה#1"], now: new Date("2026-10-01T21:00:00Z") });
  const op = resolveChatEvent(await cardOf(o.issue.number)).panels.find((x) => x.custom?.kind === "cajas")!;
  const hl = (op.custom!.data as { highlight: { tone: string; keys: string[] } }).highlight;
  assert.deepEqual([hl.tone, hl.keys], ["objected", ["1"]]);
  const quotedView = { ...view, original: view.original.map((word, i) => i === 1 ? { ...word, surface: `«${word.surface}»` } : word) };
  const quoted = await openAlignmentDecision({ ...common, view: quotedView, session: session("bea"), kind: "objection", note: "junto a comillas", baseHash: h, before: anas, words: ["נְחֶמְיָה#1"], now: new Date("2026-10-01T21:01:00Z") });
  const quotedPanel = resolveChatEvent(await cardOf(quoted.issue.number)).panels.find((x) => x.custom?.kind === "cajas")!;
  assert.deepEqual((quotedPanel.custom!.data as { highlight: { keys: string[] } }).highlight.keys, ["1"], "la tarjeta recargada marca la caja junto a comillas (#264)");
});

await test("el recordatorio menciona solo a quien falta por votar, y deja de hacerlo cuando ya votaron todas o se cerró", async () => {
  actor = "bea";
  put(REPO, "neh", draftPath, draftUsfm);
  actor = "ana";
  await saveVerseAlignment({ session: session("ana"), target, filepath: draftPath, book: "NEH", chapter: 1, verse: 1, groups: anas, source });
  const h = currentVerseHash(draftNow(), "NEH", 1, 1, source);
  actor = "bea";
  const opened = await openAlignmentDecision({ ...common, session: session("bea"), kind: "proposal", note: "recordar", baseHash: h, before: anas, proposed: beas, now: new Date("2026-10-01T22:00:00Z") });
  const n = opened.issue.number;
  const data = alineacionDecisionData(await cardOf(n))!;
  const team = ["ana", "bea", "carla", "dora"];
  actor = "carla";
  await postVote(session("carla"), "BSOJ", n, data, "aceptar");
  // Carla, who already voted, reminds the others (whoever asks is never among those named).
  // Days before the deadline: it says when it is decided (past it, it would say what closes it then).
  const { reminded: who } = await remindDecisionVoters({ session: session("carla"), pmOrg: "BSOJ", issue: n, team, now: new Date("2026-10-02T12:00:00Z") });
  assert.deepEqual(who, ["ana"], "ni bea (propuso) ni carla (votó); dora no es habilitada");
  const last = (comments.get(n) ?? []).at(-1)!;
  assert.deepEqual(parseChatEvent(last.body)?.mentions, ["ana"]);
  assert.match(parseChatEvent(last.body)!.summary, /^@ana: falta tu voto sobre la propuesta de @bea sobre NEH 1:1\. Se decide antes del \d+ de \p{L}+\.$/u);
  await postVote(session("ana"), "BSOJ", n, data, "aceptar");
  assert.deepEqual(await remindDecisionVoters({ session: session("ana"), pmOrg: "BSOJ", issue: n, team }), { reminded: [] }, "ya votaron todas");
  await closeAlignmentDecision({ session: session("carla"), pmOrg: "BSOJ", threadIssue: n, data, option: "aceptar", how: "consenso" });
  assert.deepEqual(await remindDecisionVoters({ session: session("ana"), pmOrg: "BSOJ", issue: n, team: ["ana", "bea", "carla", "eva"] }), { reminded: [] }, "cerrada: no se recuerda nada");
});

await test("la app recuerda sola cuando la abre alguien del equipo que no falta: una sola vez al día, solo a quien falta y solo cerca del plazo", async () => {
  resetDecisionSweep();
  actor = "ana";
  put(REPO, "neh", draftPath, draftUsfm);
  await saveVerseAlignment({ session: session("ana"), target, filepath: draftPath, book: "NEH", chapter: 1, verse: 1, groups: anas, source });
  const h = currentVerseHash(draftNow(), "NEH", 1, 1, source);
  actor = "bea";
  const created = new Date("2026-10-10T12:00:00Z");
  const opened = await openAlignmentDecision({ ...common, session: session("bea"), kind: "proposal", note: "automático", baseHash: h, before: anas, proposed: beas, now: created });
  const fakeIssue = { ...issues.find((i) => i.number === opened.issue.number)!, created_at: created.toISOString() } as never;
  const sweep = (now: string, who = "bea") => {
    clock = Date.parse(now); // the comments are dated with this clock
    return sweepDecisionReminders({ session: session(who), pmOrg: "BSOJ", issues: [fakeIssue], teamOf: () => ["ana", "bea", "carla"], isDecision: () => true, now: new Date(now) });
  };
  const countReminders = () => (comments.get(opened.issue.number) ?? []).filter((c) => parseChatEvent(c.body)?.type === "alineacion-recordatorio").length;

  // The comments are signed by whoever sweeps (bea): a reminder counts only from whoever it says asked for it.
  actor = "bea";
  assert.deepEqual(await sweep("2026-10-11T12:00:00Z"), [], "al día siguiente todavía falta mucho");
  assert.equal(countReminders(), 0);

  // Neither somebody of another team nor one of the people reminded posts it (Elisha on EZR 1:7, 1 December 2026).
  assert.deepEqual(await sweep("2026-10-12T13:00:00Z", "eva"), [], "eva no es del equipo");
  resetDecisionSweep();
  assert.deepEqual(await sweep("2026-10-12T13:00:00Z", "carla"), [], "carla es de las que faltan");
  assert.equal(countReminders(), 0);
  resetDecisionSweep();
  // two days and a bit: less than a day left; ana and carla have not voted, bea proposed
  assert.deepEqual(await sweep("2026-10-12T13:00:00Z"), [{ issue: opened.issue.number, who: ["ana", "carla"] }]);
  assert.equal(countReminders(), 1);
  assert.match(parseChatEvent((comments.get(opened.issue.number) ?? []).at(-1)!.body)!.summary, /mañana vence el plazo/);

  // opening the app again soon does not repeat it, and neither does another person a bit later
  assert.deepEqual(await sweep("2026-10-12T13:30:00Z"), []);
  resetDecisionSweep();
  assert.deepEqual(await sweep("2026-10-12T20:00:00Z"), [], "hubo uno hace menos de un día");
  assert.equal(countReminders(), 1);

  // the deadline passes: one more, telling them it is over
  resetDecisionSweep();
  assert.deepEqual((await sweep("2026-10-13T14:00:00Z")).map((r) => r.who), [["ana", "carla"]]);
  assert.match(parseChatEvent((comments.get(opened.issue.number) ?? []).at(-1)!.body)!.summary, /ya pasó el plazo para opinar/);

  // once carla has voted she is no longer reminded
  resetDecisionSweep();
  const data = alineacionDecisionData(await cardOf(opened.issue.number))!;
  actor = "carla";
  await postVote(session("carla"), "BSOJ", opened.issue.number, data, "aceptar");
  actor = "bea";
  assert.deepEqual((await sweep("2026-10-14T16:00:00Z")).map((r) => r.who), [["ana"]]);
});

await test("desde la lectura grupal, otra redacción se propone y no se escribe; quien la propuso puede aplicarla, y un poema sin alinear conserva sus líneas", async () => {
  const jonPath = "32-JON.usfm";
  const poem = ["id JON", "c 2", "q1", "v 5 Las aguas me rodearon", "q2 hasta el cuello;", ""].map((l) => (l ? BS + l : l)).join(NL);
  put(REPO, "neh", jonPath, poem);
  const jonNow = () => files.get(fkey(REPO, "neh", jonPath))!.text;
  actor = "bea";
  const opened = await openTextProposal({
    session: session("bea"),
    pmOrg: "BSOJ",
    task: { projectId: "JON", taskId: "revision-grupal-tpl", taskName: "Revisión grupal TPL", resource: "tpl", parentIssue: 1 },
    target,
    draftFilepath: jonPath,
    book: "JON",
    chapter: 2,
    verse: 5,
    oldText: "Las aguas me rodearon hasta el cuello;",
    newText: "Las aguas me cercaron hasta el cuello;",
    note: "Selección de palabra",
    tell: ["ana", "bea", "carla"],
    thresholds: { minAgree: 2, minIndependent: 1 },
    now: new Date("2026-10-01T12:00:00Z"),
  });
  assert.equal(jonNow(), poem, "proponer no cambia el borrador");
  const card = await cardOf(opened.issue.number);
  assert.deepEqual(card.mentions, ["ana", "carla"], "se avisa al equipo, no a quien propone");
  assert.ok((comments.get(opened.issue.number) ?? [])[0]!.body.includes("@ana @carla"), "nombrados donde Door43 lo lee");
  const data = alineacionDecisionData(card)!;
  assert.equal(data.newText, "Las aguas me cercaron hasta el cuello;");
  actor = "carla";
  await postVote(session("carla"), "BSOJ", opened.issue.number, data, "aceptar");
  // Quien la propuso es quien la aplica.
  actor = "bea";
  const closed = await closeAlignmentDecision({ session: session("bea"), pmOrg: "BSOJ", threadIssue: opened.issue.number, data, option: "aceptar", how: "consenso" });
  assert.equal(closed.outcome, "aceptada");
  assert.ok(jonNow().includes("cercaron") && !jonNow().includes("rodearon"), "el texto aceptado llega al borrador");
  assert.ok(jonNow().includes(BS + "q1") && jonNow().includes(BS + "q2"), "el versículo sigue en sus dos líneas");
  assert.ok(!jonNow().includes(BS + "w "), "a un versículo sin alinear no se le escriben enlaces");
  const last = (comments.get(opened.issue.number) ?? []).at(-1)!;
  assert.deepEqual(parseChatEvent(last.body)?.mentions, ["ana", "carla"], "al aplicarla se avisa al equipo, no a quien la aplica");
});

await test("una propuesta se conversa: se escribe de otra forma, los votos empiezan de nuevo, se puede volver a una versión anterior, y se aplica la última", async () => {
  const titPath = "57-TIT.usfm";
  const verse = "Pablo, siervo de Dios";
  put(REPO, "neh", titPath, ["id TIT", "c 1", "p", `v 1 ${verse}`, ""].map((l) => (l ? BS + l : l)).join(NL));
  const titNow = () => files.get(fkey(REPO, "neh", titPath))!.text;
  const start = titNow();
  actor = "bea";
  const opened = await openTextProposal({
    session: session("bea"), pmOrg: "BSOJ", task: { projectId: "TIT", taskId: "desafios-tpl", taskName: "Desafíos TPL", resource: "tpl", parentIssue: 1 }, target, draftFilepath: titPath,
    book: "TIT", chapter: 1, verse: 1, oldText: verse, newText: "Pablo, esclavo de Dios", note: "Selección de palabra", tell: ["ana", "bea", "carla"], thresholds: { minAgree: 2, minIndependent: 1 },
  });
  const n = opened.issue.number;
  /** The card that has the buttons: the newest of the decision. */
  const cardNow = () => (comments.get(n) ?? []).map((c) => parseChatEvent(c.body)).filter((e) => e && alineacionDecisionData(e)).at(-1)!;
  const optionsOf = async (login: string) => {
    const event = cardNow();
    return cardType().options!(event, { viewer: viewerFor(login), prepared: await cardType().prepare!(event, envFor(login, n)) });
  };
  const run = (login: string, option: string, input?: string) => {
    actor = login;
    return cardType().run!(option, cardNow(), { ...envFor(login, n), ...(input !== undefined ? { input } : {}) });
  };

  // Carla says no, and why; nothing is decided, and the reason is where everybody reads it.
  await run("carla", "rechazar", "«esclavo» suena muy duro aquí");
  assert.match((comments.get(n) ?? []).at(-1)!.body, /suena muy duro/);
  assert.ok((await optionsOf("carla")).some((o) => o.id === "version" && o.input?.initial === "Pablo, esclavo de Dios"), "quien es del equipo puede escribirla de otra forma, partiendo de la que hay");
  assert.ok(!(await optionsOf("zoe")).some((o) => o.id === "version"), "quien no es de ninguno de los dos equipos, no");
  // The other team the proposal concerns: the one that has the text, when it comes from outside it.
  const asZoe = cardType().options!(cardNow(), { viewer: viewerFor("zoe"), prepared: { ...((await cardType().prepare!(cardNow(), envFor("zoe", n))) as object), owners: ["zoe"] } });
  assert.ok(asZoe.some((o) => o.id === "version"), "quien es del equipo que tiene el texto, también");
  assert.equal(mayReword(alineacionDecisionData(cardNow())!, { username: "zoe", canManage: false }), false);
  assert.equal(mayReword(alineacionDecisionData(cardNow())!, { username: "Zoe", canManage: false }, ["zoe"]), true);

  // Carla words it again: a second card of the same decision; the first stays, and her no does not count against it.
  const [second] = await run("carla", "version", "Pablo, servidor de Dios");
  assert.ok(second);
  const v2 = alineacionDecisionData(cardNow())!;
  assert.deepEqual([v2.version, v2.by, v2.newText, v2.oldText], [2, "carla", "Pablo, servidor de Dios", verse]);
  assert.deepEqual(v2.history, [{ n: 1, by: "bea", text: "Pablo, esclavo de Dios" }], "lo que decía la anterior se conserva");
  assert.equal(cardNow().decision?.id, parseChatEvent((comments.get(n) ?? [])[0]!.body)!.decision?.id, "es la misma decisión: solo la más nueva tiene botones");
  assert.match(cardNow().summary, /Versión 2/);
  assert.ok(parseChatEvent((comments.get(n) ?? []).at(-1)!.body)!.mentions!.includes("bea"), "se avisa a quien había propuesto");
  assert.equal(titNow(), start, "nada se escribe en el borrador mientras se conversa");
  const afterV2 = await optionsOf("ana");
  assert.ok(!afterV2.some((o) => o.id === "confirmar"), "los votos empiezan de nuevo");
  assert.ok(afterV2.find((o) => o.id === "rechazar")!.label === "Rechazar" || !/\(1\)/.test(afterV2.find((o) => o.id === "rechazar")!.label), "el no de antes ya no cuenta");
  await assert.rejects(() => run("carla", "aceptar"), /Es tu propuesta/, "quien escribió esta versión ya cuenta a favor");
  await assert.rejects(() => run("ana", "version", "Pablo, servidor de Dios"), /ya se está decidiendo/);
  await assert.rejects(() => run("ana", "version", verse), /vota en contra/);

  // Bea prefers the first wording after all: the team goes back to it, as a third version.
  assert.ok((await optionsOf("bea")).some((o) => o.id === "volver:1" && /esclavo/.test(o.confirm ?? "")), "se ofrece volver a la primera, diciendo qué decía");
  await run("bea", "volver:1");
  const v3 = alineacionDecisionData(cardNow())!;
  assert.deepEqual([v3.version, v3.by, v3.newText], [3, "bea", "Pablo, esclavo de Dios"]);
  assert.deepEqual(v3.history?.map((row) => [row.n, row.by]), [[1, "bea"], [2, "carla"]], "con las dos anteriores en su historial");
  assert.ok((await optionsOf("ana")).some((o) => o.id === "volver:2") && !(await optionsOf("ana")).some((o) => o.id === "volver:1"), "y ahora se puede volver a la segunda; la primera es la que está");

  // The team settles on the second after talking: back to it, voted, confirmed and applied.
  await run("ana", "volver:2");
  const v4 = alineacionDecisionData(cardNow())!;
  assert.deepEqual([v4.version, v4.by, v4.newText], [4, "ana", "Pablo, servidor de Dios"]);
  await run("carla", "aceptar");
  const ready = await optionsOf("bea");
  assert.equal(ready[0]!.id, "confirmar", "con el voto de otra persona sobre esta versión, hay consenso");
  await run("bea", "confirmar");
  assert.equal(issues.find((i) => i.number === n)!.state, "closed");
  assert.ok(titNow().includes("Pablo, servidor de Dios") && !titNow().includes("esclavo"), "al borrador llega la última versión, no la primera que se guardó");
  await assert.rejects(() => run("ana", "version", "Pablo, criado de Dios"), /ya se cerró/, "cerrada, ya no se escribe de otra forma");
});

await test("pasado el plazo sin las aprobaciones, nadie la cierra en nombre del equipo, ni quien coordina", async () => {
  actor = "bea";
  const h = currentVerseHash(draftNow(), "NEH", 1, 1, source);
  const opened = await openAlignmentDecision({ ...common, session: session("bea"), kind: "proposal", note: "sin votos", baseHash: h, before: anas, proposed: beas, now: new Date("2026-09-01T10:00:00Z") });
  const n = opened.issue.number;
  const { event, options } = await optionsNow("ana", n);
  assert.deepEqual(options.map((o) => o.id).filter((id) => id.startsWith("coord:") || id === "confirmar"), [], "a quien coordina no se le ofrece cerrarla");
  actor = "ana";
  await assert.rejects(() => cardType().run!("coord:aceptar", event, envFor("ana", n)), /Opción desconocida/);
  assert.equal(issues.find((i) => i.number === n)!.state, "open", "sigue abierta hasta que tenga sus aprobaciones");
});

await test("cierra cualquier habilitada del equipo cuando los votos lo permiten; quien no es habilitada no", async () => {
  actor = "bea";
  const h = currentVerseHash(draftNow(), "NEH", 1, 1, source);
  const opened = await openAlignmentDecision({ ...common, session: session("bea"), kind: "proposal", note: "habilitadas", baseHash: h, before: anas, proposed: beas, now: new Date("2026-10-13T10:00:00Z") });
  const n = opened.issue.number;
  const event = await cardOf(n);
  actor = "carla";
  await cardType().run!("aceptar", event, envFor("carla", n));
  assert.ok(!(await optionsNow("zoe", n)).options.some((o) => o.id === "confirmar"), "a zoe no se le ofrece cerrar");
  actor = "zoe";
  await assert.rejects(() => cardType().run!("confirmar", event, envFor("zoe", n)), /habilitada/);
  assert.equal((await optionsNow("carla", n)).options[0]!.id, "confirmar", "carla, habilitada, sí");
});

await test("una habilitada retira el voto en contra de quien no está para retirarlo, dice por qué, y se le avisa", async () => {
  actor = "bea";
  const h = currentVerseHash(draftNow(), "NEH", 1, 1, source);
  const opened = await openAlignmentDecision({ ...common, session: session("bea"), kind: "proposal", note: "un voto en contra", baseHash: h, before: anas, proposed: beas, now: new Date("2026-10-13T11:00:00Z") });
  const n = opened.issue.number;
  const event = await cardOf(n);
  actor = "carla";
  await cardType().run!("rechazar", event, { ...envFor("carla", n), input: "No me convence" });
  const offered = (await optionsNow("ana", n)).options.map((o) => o.id);
  assert.ok(offered.includes("retirar:carla"), "a ana, habilitada, se le ofrece retirar el voto de carla");
  assert.ok(!(await optionsNow("zoe", n)).options.some((o) => o.id.startsWith("retirar:")), "a zoe, no");
  assert.ok(!(await optionsNow("carla", n)).options.some((o) => o.id === "retirar:carla"), "su propio voto se cambia votando");
  actor = "ana";
  await assert.rejects(() => cardType().run!("retirar:carla", event, { ...envFor("ana", n), input: "" }), /por qué/);
  await cardType().run!("retirar:carla", event, { ...envFor("ana", n), input: "Carla está de viaje" });
  const last = parseChatEvent((comments.get(n) ?? []).at(-1)!.body)!;
  assert.match(last.summary, /@ana retiró el voto en contra de @carla/);
  assert.deepEqual(last.mentions, ["carla"]);
  const prepared = (await cardType().prepare!(event, envFor("ana", n))) as { votes: { by: string; option: string }[] };
  const tally = tallyOf(alineacionDecisionData(event)!, { ...(prepared as never), now: new Date().toISOString() });
  assert.equal(tally.counts.rechazar.people.length, 0, "el voto en contra ya no cuenta");
  await assert.rejects(() => cardType().run!("retirar:carla", event, { ...envFor("ana", n), input: "otra vez" }), /ya no tiene un voto en contra/);
});

await test("«Creo que va de otra manera» sin porqué (#268): la propuesta se abre con las palabras que mueve, sin cita vacía", async () => {
  actor = "bea";
  const h = currentVerseHash(draftNow(), "NEH", 1, 1, source);
  const opened = await openAlignmentDecision({ ...common, session: session("bea"), kind: "proposal", note: "  ", baseHash: h, before: anas, proposed: beas, now: new Date("2026-10-13T12:00:00Z") });
  assert.doesNotMatch(opened.issue.body ?? "", /^> /m, "la subtarea no cita un porqué que no hay");
  const file = JSON.parse(files.get(fkey(REPO, "neh", `checkings/proposals/NEH.1-1.${opened.id}.proposal.json`))!.text);
  assert.equal(file.note, "", "el archivo de la propuesta guarda el porqué vacío");
  assert.ok(file.proposed?.length, "y la alineación propuesta");
  const answer = mergeDecisionFiles(await loadDecisionFiles(session("bea"), target, "NEH")).find((d) => d.proposalId === opened.id)!;
  assert.equal(answer.status, "revise", "la respuesta de quien propone sigue abierta mientras el equipo decide");
  assert.equal(answer.note, undefined, "sin nota");
  const card = parseChatEvent((comments.get(opened.issue.number) ?? [])[0]!.body)!;
  assert.doesNotMatch(card.summary + ((comments.get(opened.issue.number) ?? [])[0]!.body ?? ""), /\n> /, "la tarjeta tampoco");
});

await test("una propuesta de texto en sus renglones sobre un poema alineado con nota al pie: al aceptarla, texto y alineación se escriben y lo demás no se mueve (#259)", async () => {
  const { listVerseSpans, verseParts, verseLeads } = await import("../src/domain/usfmEdit");
  const { extractAlignmentDocumentFromUsfm } = await import("@usfm-tools/editor-core");
  const { draftVerseLines } = await import("../src/domain/verseCorrection");
  const path = "32-JON.usfm";
  const book = [
    "id JON", "c 3", "p", "v 1 Y vino palabra de Jehová por segunda vez a Jonás, diciendo:",
    "q1", "v 2 Levántate y ve a Nínive,", "q2 aquella gran ciudad,", "q1 y proclama en ella",
    "v 3 Y se levantó Jonás y fue a Nínive.", "",
  ].map((l) => (l ? BS + l : l)).join(NL).replace("gran ciudad,", `gran ciudad,${BS}f + ${BS}fr 3:2 ${BS}ft O: la ciudad grande.${BS}f*`);
  put(REPO, "neh", path, book);
  const now = () => files.get(fkey(REPO, "neh", path))!.text;
  const group = (content: string, ...targets: string[]) => ({
    sources: [{ strong: "H0001", lemma: content, morph: "He,Ncmsa", content, occurrence: 1, occurrences: 1 }],
    targets: targets.map((word) => ({ word, occurrence: 1, occurrences: 1 })),
  });
  actor = "ana";
  await saveVerseAlignment({ session: session("ana"), target, filepath: path, book: "JON", chapter: 3, verse: 2, groups: [group("קום", "Levántate"), group("נינוה", "Nínive"), group("עיר", "ciudad"), group("קרא", "proclama")], source });
  const aligned = now();
  const span = (usfm: string) => {
    const s = listVerseSpans(usfm).find((x) => x.chapter === 3 && x.verse === 2)!;
    return { start: s.start, end: verseParts(usfm, s).textEnd };
  };
  const rest = (usfm: string) => {
    const s = span(usfm);
    return usfm.slice(0, s.start) + usfm.slice(s.end);
  };
  const linked = (usfm: string) => (extractAlignmentDocumentFromUsfm(usfm, { id: "JON" }, { id: "x" }).verses["JON 3:2"] ?? []).flatMap((g) => g.targets.map((t) => t.word)).sort();
  assert.deepEqual(linked(aligned), ["Levántate", "Nínive", "ciudad", "proclama"]);
  const oldText = draftVerseLines(aligned, 3, 2);
  assert.equal(oldText, `Levántate y ve a Nínive,${NL}aquella gran ciudad,${NL}y proclama en ella`, "el campo lee el versículo en sus renglones");
  // A word changed («ve» → «anda») and a line break moved: «aquella gran ciudad,» goes up to the first line.
  const newText = `Levántate y anda a Nínive, aquella gran ciudad,${NL}y proclama en ella`;
  const leads = verseLeads(["id JON", "c 3", "q1", "v 2 Arise, go to Nineveh, that great city,", "q1 and call out against it", ""].map((l) => (l ? BS + l : l)).join(NL), 3)[2];

  actor = "bea";
  const opened = await openTextProposal({
    session: session("bea"),
    pmOrg: "BSOJ",
    task: { projectId: "JON", taskId: "afinar-tpl-3", taskName: "Afinar TPL 3", resource: "tpl", parentIssue: 1 },
    target,
    draftFilepath: path,
    book: "JON",
    chapter: 3,
    verse: 2,
    oldText,
    newText,
    lines: true,
    leads,
    note: "Selección de palabra",
    tell: ["ana", "bea", "carla"],
    thresholds: { minAgree: 2, minIndependent: 1 },
    now: new Date("2026-10-01T12:00:00Z"),
  });
  assert.equal(now(), aligned, "proponer no cambia el borrador");
  const data = alineacionDecisionData(await cardOf(opened.issue.number))!;
  actor = "carla";
  await postVote(session("carla"), "BSOJ", opened.issue.number, data, "aceptar");
  actor = "bea";
  const closed = await closeAlignmentDecision({ session: session("bea"), pmOrg: "BSOJ", threadIssue: opened.issue.number, data, option: "aceptar", how: "consenso" });
  assert.equal(closed.outcome, "aceptada");
  const after = now();
  assert.equal(draftVerseLines(after, 3, 2), newText, "en los renglones que dejó la persona, no repartido en los de antes");
  const body = after.slice(span(after).start, span(after).end);
  assert.ok(body.includes(`${BS}f + ${BS}fr 3:2 ${BS}ft O: la ciudad grande.${BS}f*`), "con su nota al pie");
  const marks = body.match(new RegExp(BS + BS + "q\\d", "g")) ?? [];
  assert.deepEqual(marks, [BS + "q2"], "dos renglones: el segundo con la marca que tenía, y el que subió ya no tiene la suya");
  assert.deepEqual(linked(after), ["Levántate", "Nínive", "ciudad", "proclama"], "lo alineado en las palabras que no cambiaron sigue");
  assert.equal(rest(after), rest(aligned), "el resto del libro, byte por byte");
});

for (const how of ["editada", "escrita de otra forma"] as const) {
  await test(`una propuesta en renglones ${how} en una sola línea se reparte en los renglones del poema, que no pierde sus marcas (#259)`, async () => {
    const { listVerseSpans, verseParts } = await import("../src/domain/usfmEdit");
    const { draftVerseLines } = await import("../src/domain/verseCorrection");
    const { editProposal, rewordProposal } = await import("../src/dcs/alignmentDecisionStore");
    const path = "32-JON.usfm";
    const book = ["id JON", "c 3", "p", "v 1 Y vino palabra de Jehová.", "q1", "v 2 Levántate y ve a Nínive,", "q2 aquella gran ciudad,", "q1 y proclama en ella", "v 3 Y se levantó Jonás.", ""]
      .map((l) => (l ? BS + l : l))
      .join(NL);
    put(REPO, "neh", path, book);
    const now = () => files.get(fkey(REPO, "neh", path))!.text;
    const span = (usfm: string) => {
      const s = listVerseSpans(usfm).find((x) => x.chapter === 3 && x.verse === 2)!;
      return { start: s.start, end: verseParts(usfm, s).textEnd };
    };
    const rest = (usfm: string) => usfm.slice(0, span(usfm).start) + usfm.slice(span(usfm).end);
    const oldText = draftVerseLines(book, 3, 2);
    actor = "bea";
    const opened = await openTextProposal({
      session: session("bea"),
      pmOrg: "BSOJ",
      task: { projectId: "JON", taskId: "afinar-tpl-3", taskName: "Afinar TPL 3", resource: "tpl", parentIssue: 1 },
      target,
      draftFilepath: path,
      book: "JON",
      chapter: 3,
      verse: 2,
      oldText,
      newText: `Levántate y anda a Nínive,${NL}aquella gran ciudad,${NL}y proclama en ella`,
      lines: true,
      note: "Selección de palabra",
      tell: ["ana", "bea", "carla"],
      thresholds: { minAgree: 2, minIndependent: 1 },
      now: new Date("2026-10-01T12:00:00Z"),
    });
    let data = alineacionDecisionData(await cardOf(opened.issue.number))!;
    const flat = "Levántate y camina a Nínive, aquella gran ciudad, y proclama en ella";
    if (how === "editada") {
      await editProposal({ session: session("bea"), pmOrg: "BSOJ", threadIssue: opened.issue.number, commentId: (comments.get(opened.issue.number) ?? [])[0]!.id, data, text: flat, note: "Selección de palabra" });
      const file = JSON.parse(files.get(fkey(REPO, "neh", data.path))!.text) as { lines?: boolean; newText: string };
      assert.equal(file.lines, undefined, "el archivo ya no dice que va en renglones");
      assert.equal(file.newText, flat);
      data = alineacionDecisionData(await cardOf(opened.issue.number))!;
    } else {
      await rewordProposal({ session: session("bea"), pmOrg: "BSOJ", threadIssue: opened.issue.number, data, text: flat });
      const list = comments.get(opened.issue.number) ?? [];
      data = alineacionDecisionData(parseChatEvent(list[list.length - 1]!.body)!)!;
      assert.equal(data.version, 2);
    }
    actor = "carla";
    await postVote(session("carla"), "BSOJ", opened.issue.number, data, "aceptar");
    actor = "bea";
    const closed = await closeAlignmentDecision({ session: session("bea"), pmOrg: "BSOJ", threadIssue: opened.issue.number, data, option: "aceptar", how: "consenso" });
    assert.equal(closed.outcome, "aceptada");
    const after = now();
    const body = after.slice(span(after).start, span(after).end);
    assert.ok(body.includes("camina"), "la palabra nueva está");
    assert.deepEqual(body.match(new RegExp(BS + BS + "q\\d", "g")) ?? [], [BS + "q2", BS + "q1"], "el poema sigue en sus renglones, no pasa a prosa");
    assert.equal(rest(after), rest(book), "el resto del libro, byte por byte");
  });
}

console.log(`\nverify-alignment-decision-store: ${passed} checks passed.`);
