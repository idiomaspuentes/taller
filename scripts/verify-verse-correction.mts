/**
 * «El borrador tiene un error»: a correction that lives in its verse. The rule that closes it (pure), and saving,
 * aligning on it, answering, closing and withdrawing it against a fake Door43: the draft does not change until the
 * team accepts it, and then it is written in the lines the person left, with its footnote, keeping the alignment of
 * the words that did not change, and nothing else of the book moves (idiomaspuentes/taller#259).
 */
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import type { AlignmentGroup } from "@usfm-tools/types";
import { extractAlignmentDocumentFromUsfm } from "@usfm-tools/editor-core";
import type { GtSession } from "../src/dcs/auth";
import { saveVerseAlignment } from "../src/dcs/alignmentStore";
import { claimLateNotice } from "../src/dcs/alignmentTalkStore";
import { talkLatePath } from "../src/domain/alignmentTalk";
import { loadDecisionFiles, saveCorrection } from "../src/dcs/afinacionStore";
import { currentVerseHash, loadProposalFiles } from "../src/dcs/alignmentDecisionStore";
import { answerVerseCorrection, closeVerseCorrection, saveCorrectionLinks, saveVerseCorrection, withdrawVerseCorrection } from "../src/dcs/verseCorrectionStore";
import { claimLateNotice, holdsLateNotice, markLateNoticeTold } from "../src/dcs/alignmentTalkStore";
import { talkLatePath } from "../src/domain/alignmentTalk";
import { alignmentHash } from "../src/domain/alignmentHash";
import { alignerToTell } from "../src/domain/alignerNotice";
import { PROPOSAL_SCHEMA, resultPath, type ResultFile, type ProposalFile } from "../src/domain/alignmentDecision";
import { mergeDecisionFiles, type ReviewDecision } from "../src/domain/reviewRound";
import { applyVerseEdits, listVerseSpans, skeletonUsfmFromSource, verseLeads, verseParts } from "../src/domain/usfmEdit";
import { tokensFromText, wordDiffInLines } from "../src/domain/verseEditView";
import {
  asksMe,
  carriedOver,
  correctionItemId,
  correctionStanding,
  correctionSummary,
  correctionVersionHash,
  currentVersion,
  draftVerseLines,
  firstOpenCorrection,
  flatText,
  newWordCount,
  newWordIndices,
  openCorrections,
  tallyVerseCorrection,
} from "../src/domain/verseCorrection";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

const BS = String.fromCharCode(92);
const NL = String.fromCharCode(10);
const mark = (line: string) => (line ? BS + line : line);

// ---------------------------------------------------------------- the rule

const levels = { ana: "habilitada", bea: "habilitada", carla: "habilitada", dani: "habilitada", eli: "aprendiz" } as const;
const thresholds = { minAgree: 3, minIndependent: 2 };
const created = "2026-12-01T10:00:00.000Z";
const correction = (extra: Partial<ProposalFile> = {}): ProposalFile => ({
  schema: PROPOSAL_SCHEMA,
  id: "ana-1",
  kind: "proposal",
  via: "verse",
  book: "TIT",
  chapter: 1,
  verse: 1,
  by: "ana",
  createdAt: created,
  baseHash: "x",
  note: "",
  oldText: "la fe de los escogidos y el conocimiento",
  newText: "la fe de los escogidos de Dios y el conocimiento",
  ...extra,
});
let tick = 0;
const answer = (who: string, status: "approved" | "rejected" | "revise", p: ProposalFile, note = ""): ReviewDecision => ({
  itemId: correctionItemId(p.chapter, p.verse),
  ref: { start: { chapter: p.chapter, verse: p.verse } },
  sessionId: "1",
  stageId: "afinacion",
  status,
  reviewer: who,
  timestamp: new Date(Date.parse(created) + ++tick * 60_000).toISOString(),
  textHash: correctionVersionHash(currentVersion(p).newText),
  proposalId: p.id,
  ...(note ? { note } : {}),
});
const before = new Date("2026-12-02T10:00:00.000Z");
const after = new Date("2026-12-04T10:00:01.000Z");
const tally = (p: ProposalFile, decisions: ReviewDecision[], now = before, aligners = ["ana"]) => tallyVerseCorrection({ correction: p, decisions, aligners, levels, thresholds, now });

await test("quien corrige cuenta como una: con dos más de acuerdo se cierra enseguida", () => {
  const p = correction();
  assert.equal(tally(p, [answer("bea", "approved", p)]).state, "abierta");
  const t = tally(p, [answer("bea", "approved", p), answer("carla", "approved", p)]);
  assert.equal(t.state, "aceptada");
  assert.equal(t.how, "consenso");
  assert.deepEqual(t.agree, ["ana", "bea", "carla"]);
});

await test("con alguien que prefiere el texto de antes no se cierra antes del plazo; al vencer, sí, con 3 de acuerdo", () => {
  const p = correction();
  const answers = [answer("bea", "approved", p), answer("dani", "rejected", p, "Así está bien"), answer("carla", "approved", p)];
  assert.equal(tally(p, answers).state, "abierta");
  const late = tally(p, answers, after);
  assert.equal(late.state, "aceptada");
  assert.equal(late.how, "plazo");
  assert.deepEqual(late.against, [{ by: "dani", note: "Así está bien" }]);
});

await test("al vencer sin 3 de acuerdo sigue abierta, para quien venga: nadie la decide solo", () => {
  const p = correction();
  const t = tally(p, [answer("bea", "approved", p)], after);
  assert.equal(t.state, "plazo");
  assert.equal(t.how, undefined);
});

await test("cuentan los niveles del equipo y los independientes: quien alineó no lo es", () => {
  const p = correction();
  // Eli is an apprentice: agreeing is said, but does not count for the minimum.
  assert.equal(tally(p, [answer("bea", "approved", p), answer("eli", "approved", p)]).state, "abierta");
  // Bea aligned the verse: three agree, but only Carla is independent.
  const t = tally(p, [answer("bea", "approved", p), answer("carla", "approved", p)], before, ["bea"]);
  assert.equal(t.counted, 3);
  assert.equal(t.independent, 1);
  assert.equal(t.state, "abierta");
});

await test("un ajuste deja viejos los acuerdos: quien estaba de acuerdo y quien corrigió primero vuelven a verla", () => {
  const p0 = correction();
  const agreed = answer("carla", "approved", p0);
  const p = correction({ newText: "la fe de los elegidos de Dios y el conocimiento", versions: [{ by: "bea", at: "2026-12-01T12:00:00.000Z", newText: "la fe de los elegidos de Dios y el conocimiento" }] });
  const t = tally(p, [agreed]);
  assert.deepEqual(t.agree, ["bea"], "quien ajusta cuenta como de acuerdo con su versión");
  assert.deepEqual(t.toSeeAgain.sort(), ["ana", "carla"]);
  assert.equal(asksMe(p, [agreed], "carla"), true);
  assert.equal(asksMe(p, [agreed], "bea"), false, "a su autora no se le pregunta");
  assert.equal(asksMe(p, [agreed], "ana"), true);
  // The time is still the first one: an adjustment does not start it again.
  assert.equal(tally(p, [agreed, answer("ana", "approved", p), answer("dani", "approved", p), answer("carla", "approved", p)], after, []).how, "consenso");
});

await test("quien corrigió primero no es independiente de un ajuste de su corrección (#261)", () => {
  const p = correction({ newText: "la fe de los elegidos de Dios y el conocimiento", versions: [{ by: "bea", at: "2026-12-01T12:00:00.000Z", newText: "la fe de los elegidos de Dios y el conocimiento" }] });
  const t = tally(p, [answer("ana", "approved", p), answer("dani", "approved", p)], before, []);
  assert.equal(t.counted, 3, "Bea, Ana y Dani cuentan");
  assert.equal(t.independent, 1, "solo Dani: Ana escribió la primera redacción");
  assert.equal(t.state, "abierta");
  assert.equal(tally(p, [answer("ana", "approved", p), answer("dani", "approved", p), answer("carla", "approved", p)], before, []).how, "consenso");
});

await test("un «no» o una duda frenan el cierre según el nivel de quien lo dice, como los acuerdos (#261)", () => {
  const p = correction();
  const yes = [answer("bea", "approved", p), answer("carla", "approved", p)];
  // Eli is an apprentice: her «no» is read under the correction, but does not hold what the team agreed.
  const t = tally(p, [...yes, answer("eli", "rejected", p, "prefiero el de antes")]);
  assert.equal(t.how, "consenso");
  assert.deepEqual(t.against.map((a) => a.by), ["eli"], "y se sigue leyendo");
  assert.equal(tally(p, [...yes, answer("eli", "revise", p, "¿y el griego?")]).how, "consenso", "una duda, igual");
  assert.equal(tally(p, [...yes, answer("dani", "rejected", p)]).state, "abierta", "el de alguien que cuenta, sí frena");
});

await test("«Prefiero el texto de antes» cuenta aunque la corrección se ajuste, hasta que su autora lo cambie", () => {
  const p0 = correction();
  const no = answer("dani", "rejected", p0, "No hace falta");
  const p = correction({ versions: [{ by: "bea", at: "2026-12-01T12:00:00.000Z", newText: "la fe de los escogidos de Dios, y el conocimiento" }], newText: "la fe de los escogidos de Dios, y el conocimiento" });
  assert.deepEqual(tally(p, [no]).against.map((a) => a.by), ["dani"]);
  assert.equal(asksMe(p, [no], "dani"), false);
  const yes = { ...answer("dani", "approved", p) };
  assert.deepEqual(tally(p, [no, yes]).against, []);
});

await test("«Tengo una duda» se lee bajo la corrección y frena el cierre antes del plazo; al vencer se cierra con 3", () => {
  const p = correction();
  const answers = [answer("bea", "approved", p), answer("dani", "revise", p, "¿«de Dios» está en el griego?"), answer("carla", "approved", p)];
  const t = tally(p, answers);
  assert.equal(t.state, "abierta");
  assert.deepEqual(t.doubts, [{ by: "dani", note: "¿«de Dios» está en el griego?" }]);
  assert.deepEqual(t.against, []);
  assert.equal(asksMe(p, answers, "dani"), false, "ya respondió con su duda");
  const late = tally(p, answers, after);
  assert.equal(late.state, "aceptada");
  assert.equal(late.how, "plazo");
});

await test("una duda es sobre una redacción: al ajustarla, se le vuelve a preguntar a quien dudó", () => {
  const p0 = correction();
  const doubt = answer("dani", "revise", p0, "¿Falta algo?");
  const p = correction({ versions: [{ by: "ana", at: "2026-12-01T12:00:00.000Z", newText: "la fe de los escogidos de Dios, y el conocimiento" }], newText: "la fe de los escogidos de Dios, y el conocimiento" });
  assert.deepEqual(tally(p, [doubt]).doubts, []);
  assert.deepEqual(tally(p, [doubt]).toSeeAgain, ["dani"]);
  assert.equal(asksMe(p, [doubt], "dani"), true);
  // Agreeing afterwards, the doubt no longer holds it.
  assert.deepEqual(tally(p0, [doubt, answer("dani", "approved", p0)]).doubts, []);
});

await test("lo que cambia, dicho corto, y las palabras nuevas", () => {
  assert.deepEqual(correctionSummary("los escogidos y el", "los escogidos de Dios y el"), { kind: "added", to: "de Dios" });
  assert.deepEqual(correctionSummary("siervo de Dios", "esclavo de Dios"), { kind: "changed", from: "siervo", to: "esclavo" });
  assert.deepEqual(correctionSummary("y el conocimiento y", "y el conocimiento"), { kind: "removed", from: "y" });
  assert.deepEqual(correctionSummary(`uno dos${NL}tres`, `uno${NL}dos tres`), { kind: "lines" });
  assert.equal(newWordCount("los escogidos y el", "los escogidos de Dios y el"), 2);
  assert.deepEqual([...newWordIndices("los escogidos y el", "los escogidos de Dios y el")], [2, 3]);
});

await test("una propuesta vieja, con subtarea y sin «via», no es una corrección en el versículo", () => {
  const old = { ...correction(), via: undefined, issue: 12 } as ProposalFile;
  assert.deepEqual(openCorrections([old, correction()], []).map((p) => p.id), ["ana-1"]);
  assert.deepEqual(openCorrections([correction()], [{ id: "ana-1" } as never]), []);
});

// ---------------------------------------------------------------- a tiny Door43

const files = new Map<string, { text: string; sha: string }>();
let counter = 0;
let writes = 0;
let refuseNext = 0;
let refuseDelete = false;
let slowWrites = "";
const key = (branch: string, path: string) => `${branch}::${path}`;
const put = (branch: string, path: string, text: string) => files.set(key(branch, path), { text, sha: `sha${++counter}` });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  const m = /\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/.exec(url.pathname);
  if (!m) return json({ message: "not found" }, 404);
  const path = decodeURIComponent(m[3]!);
  const method = init?.method ?? "GET";
  if (method === "GET") {
    const branch = url.searchParams.get("ref") ?? "main";
    const hit = files.get(key(branch, path));
    if (hit) return json({ name: path.split("/").pop(), path, sha: hit.sha, size: hit.text.length, type: "file", content: Buffer.from(hit.text, "utf-8").toString("base64"), encoding: "base64" });
    const prefix = `${branch}::${path}/`;
    const inDir = [...files.entries()].filter(([k]) => k.startsWith(prefix));
    if (inDir.length) return json(inDir.map(([k, v]) => ({ name: k.slice(prefix.length), path: k.slice(`${branch}::`.length), sha: v.sha, size: v.text.length, type: "file" })));
    return json({ message: "not found" }, 404);
  }
  // A write Door43 refuses for its own reasons (a 422 that is not a file already there).
  if (refuseNext) {
    const status = refuseNext;
    refuseNext = 0;
    return json({ message: "refused" }, status);
  }
  const body = JSON.parse(String(init?.body ?? "{}")) as { content: string; sha?: string; branch?: string; message?: string };
  // One of two results written at the same moment reaches Door43 later than the other.
  if (slowWrites && !body.sha && path.endsWith(".result.json") && body.message?.includes(slowWrites)) await new Promise((resolve) => setTimeout(resolve, 30));
  const target = key(body.branch ?? "main", path);
  const current = files.get(target);
  if (current && body.sha !== current.sha) return json({ message: "sha mismatch" }, 409);
  if (!current && body.sha) return json({ message: "not found" }, 404);
  if (method === "DELETE") {
    if (refuseDelete) {
      refuseDelete = false;
      return json({ message: "refused" }, 403);
    }
    if (!current || !body.sha) return json({ message: "missing sha" }, 409);
    files.delete(target);
    return json({ content: null, commit: { sha: "c", message: "m" } });
  }
  writes++;
  files.set(target, { text: Buffer.from(body.content, "base64").toString("utf-8"), sha: `sha${++counter}` });
  return json({ content: { sha: files.get(target)!.sha }, commit: { sha: "c", message: "m" } });
}) as typeof fetch;

const session = (username: string) => ({ host: "http://fake.local", token: "t", username }) as unknown as GtSession;
const target = { owner: "es-419_gl", repo: "es-419_glt", branch: "borrador/jon/tpl" };
const draftPath = "32-JON.usfm";
const source = { id: "unfoldingWord/hbo_uhb", layerDir: "hbo_uhb" };
const draft = () => files.get(key(target.branch, draftPath))!.text;
const group = (content: string, ...targets: string[]): AlignmentGroup => ({
  sources: [{ strong: "H0001", lemma: content, morph: "He,Ncmsa", content, occurrence: 1, occurrences: 1 }],
  targets: targets.map((word) => ({ word, occurrence: 1, occurrences: 1 })),
});
const bodyOf = (usfm: string, verse: number) => {
  const span = listVerseSpans(usfm).find((s) => s.chapter === 2 && s.verse === verse)!;
  return usfm.slice(span.start, verseParts(usfm, span).textEnd);
};
const restOf = (usfm: string, verse: number) => {
  const span = listVerseSpans(usfm).find((s) => s.chapter === 2 && s.verse === verse)!;
  return usfm.slice(0, span.start) + usfm.slice(verseParts(usfm, span).textEnd);
};
const leadsOf = (usfm: string, verse: number) => {
  const span = listVerseSpans(usfm).find((s) => s.chapter === 2 && s.verse === verse)!;
  return verseParts(usfm, span).lines.map((line) => line.lead.split(BS).join("@"));
};
const linked = (usfm: string, verse: number) =>
  (extractAlignmentDocumentFromUsfm(usfm, { id: "JON" }, { id: "x" }).verses[`JON 2:${verse}`] ?? []).flatMap((g) => g.targets.map((t) => t.word)).sort();
const allDecisions = async () => mergeDecisionFiles(await loadDecisionFiles(session("ana"), target, "JON"));
const openOf = async (verse: number) => {
  const { proposals, results } = await loadProposalFiles(session("ana"), target, "JON");
  return openCorrections(proposals, results).find((p) => p.chapter === 2 && p.verse === verse);
};

await test("antes de comentar se comprueba la reserva real: dueño, fecha, vencimiento, aviso y cierre", async () => {
  const p = correction({ id: "late-ownership" });
  const start = new Date("2026-12-08T10:00:00Z");
  const now = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
  const first = await claimLateNotice({ session: session("ana"), target, talk: p, now: start });
  assert.ok(first.took);
  const check = (who: string, at: string, minutes: number) => holdsLateNotice({ session: session(who), target, talk: p, at, now: now(minutes) });
  assert.equal(await check("ana", first.at, 1), true);
  assert.equal(await check("bea", first.at, 1), false);
  assert.equal(await check("ana", first.at, 10), false, "una reserva vencida no permite comentar aunque nadie la haya retomado");
  const second = await claimLateNotice({ session: session("ana"), target, talk: p, now: now(11) });
  assert.ok(second.took);
  assert.equal(await check("ana", first.at, 11), false, "misma cuenta, otra reserva");
  assert.equal(await check("ana", second.at, 11), true);
  await markLateNoticeTold({ session: session("ana"), target, talk: p, at: second.at, now: now(11) });
  assert.equal(await check("ana", second.at, 11), false, "ya avisado");
  // Even a still-live claim must stop when the conversation has closed.
  put(target.branch, talkLatePath(p.book, p.chapter, p.verse, p.id), JSON.stringify({ id: p.id, by: "ana", at: second.at, telling: true }));
  put(target.branch, resultPath(p.book, p.chapter, p.verse, p.id), "{}");
  assert.equal(await check("ana", second.at, 11), false, "cerrada");
});

// Jonah 2 as a source has it: 2:2 a psalm in three lines of two depths; the draft has a footnote in 2:1 and 2:2.
const ult = ["id JON EN_ULT", "usfm 3.0", "c 2", "p", "v 1 And Jonah prayed to Yahweh.", "v 2 And he said,", "q1 “I cried out to Yahweh,", "q2 from the belly of Sheol.", "q1", "v 3 Now you had cast me;", "q2 all your waves.", ""].map(mark).join(NL);
const leads = verseLeads(ult, 2);
let book = skeletonUsfmFromSource("JON", ult, "Jonás");
book = applyVerseEdits(book, 2, [
  { from: 1, to: 1, text: "Y Jonás oró a Jehová su Dios." },
  { from: 2, to: 2, text: `Y dijo:${NL}«Clamé a Jehová desde mi angustia,${NL}desde el vientre del Seol clamé.`, leads: leads[2] },
  { from: 3, to: 3, text: `Me echaste a lo profundo;${NL}todas tus ondas pasaron.`, leads: leads[3] },
]);
book = book.replace("su Dios.", `su Dios.${BS}f + ${BS}fr 2:1 ${BS}ft O: rogó.${BS}f*`).replace("desde mi angustia,", `desde mi angustia,${BS}f + ${BS}fr 2:2 ${BS}ft Nota de prueba.${BS}f*`);
put(target.branch, draftPath, book);
await saveVerseAlignment({ session: session("ana"), target, filepath: draftPath, book: "JON", chapter: 2, verse: 1, groups: [group("יונה", "Jonás"), group("פלל", "oró"), group("יהוה", "Jehová")], source });
await saveVerseAlignment({ session: session("ana"), target, filepath: draftPath, book: "JON", chapter: 2, verse: 2, groups: [group("קראתי", "Clamé"), group("צרה", "angustia"), group("שאול", "Seol")], source });
const aligned = draft();
const reasons = ["wordChoice" as const];

await test("guardar la corrección no toca el borrador: vive en su archivo, con los enlaces de las palabras que siguen", async () => {
  const lines = draftVerseLines(aligned, 2, 2);
  assert.equal(lines, `Y dijo:${NL}«Clamé a Jehová desde mi angustia,${NL}desde el vientre del Seol clamé.`, "el versículo se lee en sus renglones, sin la nota");
  // A word changed, and a line break moved: «desde mi angustia,» goes down to the third line.
  const p = await saveVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 2, resource: "tpl", newText: `Y dijo:${NL}«Grité a Jehová${NL}desde mi angustia, desde el vientre del Seol clamé.`, reasons, note: "«Clamé» es más literal, pero se repite", leads: leads[2] });
  assert.equal(draft(), aligned, "el borrador sigue igual, byte por byte");
  assert.equal(p.via, "verse");
  assert.equal(p.issue, undefined, "sin subtarea");
  assert.equal(p.lines, true);
  assert.deepEqual(p.proposed!.flatMap((g) => g.targets.map((t) => t.word)).sort(), ["Seol", "angustia"], "«Clamé» cambió: pierde su enlace; los demás siguen");
  assert.equal((await openOf(2))?.id, p.id);
});

await test("quien alinea sigue sobre el texto corregido: los enlaces van al archivo de la corrección, con la regla de choque", async () => {
  const p = (await openOf(2))!;
  const grité = group("קראתי", "Grité");
  const stored = await saveCorrectionLinks({ session: session("ana"), target, correction: p, groups: [...p.proposed!, grité], opened: (await import("../src/dcs/alignmentStore")).linksFingerprint(p.proposed!) });
  assert.equal(stored.length, 3);
  assert.equal(draft(), aligned, "el borrador sigue igual");
  // Somebody saving over links they did not see is stopped, as in the draft.
  await assert.rejects(() => saveCorrectionLinks({ session: session("bea"), target, correction: p, groups: [], opened: "otra" }), /alignment-clash/);
});

let redoAsked = 0;
async function overdue(p: ProposalFile) {
  const notice = key(target.branch, talkLatePath(p.book, p.chapter, p.verse, p.id));
  assert.ok((await claimLateNotice({ session: session("ana"), target, talk: p })).took);
  assert.ok(files.has(notice));
  return () => files.has(notice);
}
await test("la responden dos más y se acepta: se escribe en los renglones que dejó, con su nota, y lo demás del libro no se mueve", async () => {
  const p = (await openOf(2))!;
  await answerVerseCorrection({ session: session("bea"), target, correction: p, status: "approved", sessionId: "7" });
  let t = tallyVerseCorrection({ correction: p, decisions: await allDecisions(), aligners: ["ana"], levels, thresholds, now: before });
  assert.equal(t.state, "abierta");
  await answerVerseCorrection({ session: session("carla"), target, correction: p, status: "approved", sessionId: "7" });
  t = tallyVerseCorrection({ correction: p, decisions: await allDecisions(), aligners: ["ana"], levels, thresholds, now: before });
  assert.equal(t.state, "aceptada");

  const pending = await overdue(p);
  const closed = await closeVerseCorrection({ session: session("carla"), target, draftFilepath: draftPath, source, correction: p, how: t.how!, agreed: t.agree, redo: async () => void redoAsked++ });
  assert.equal(pending(), false, "la aceptación quita el aviso vencido");
  assert.equal(closed.outcome, "aceptada");
  const now = draft();
  assert.equal(draftVerseLines(now, 2, 2), `Y dijo:${NL}«Grité a Jehová${NL}desde mi angustia, desde el vientre del Seol clamé.`, "en los renglones que dejó la persona");
  assert.deepEqual(leadsOf(now, 2), ["", "@q1", "@q2"], "con las marcas de sus renglones");
  assert.ok(bodyOf(now, 2).includes(`${BS}f + ${BS}fr 2:2 ${BS}ft Nota de prueba.${BS}f*`), "con su nota al pie");
  assert.deepEqual(linked(now, 2), ["Grité", "Seol", "angustia"], "y alineado: lo que se alineó sobre la corrección");
  assert.equal(restOf(now, 2), restOf(aligned, 2), "el resto del libro, byte por byte");
  assert.equal(redoAsked, 1, "se pide rehacer lo que dependía del texto, una vez");
  const result = JSON.parse(files.get(key(target.branch, `checkings/proposals/JON.2-2.${p.id}.result.json`))!.text);
  assert.equal(result.outcome, "aceptada");
  assert.deepEqual(result.agreed, ["ana", "bea", "carla"]);
  // What was marked «Terminé» over the corrected verse while it was open is what the draft is now.
  const words = tokensFromText(flatText(currentVersion(p).newText), "JON 2:2").map((w) => w.surface);
  const stored = (await import("../src/dcs/alignmentStore")).alignmentOfDraft(now, "JON", source).verses["JON 2:2"]!;
  assert.equal(alignmentHash(words, stored), currentVerseHash(now, "JON", 2, 2, source), "la huella del versículo abierto es la del borrador");
  assert.equal(result.newHash, currentVerseHash(now, "JON", 2, 2, source));
});

await test("cerrarla otra vez no escribe nada ni pide rehacer de nuevo", async () => {
  const { proposals } = await loadProposalFiles(session("ana"), target, "JON");
  const p = proposals.find((x) => x.chapter === 2 && x.verse === 2)!;
  const count = writes;
  const again = await closeVerseCorrection({ session: session("dani"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [], redo: async () => void redoAsked++ });
  assert.equal(again.outcome, "ya-cerrada");
  assert.equal(writes, count);
  assert.equal(redoAsked, 1);
});

await test("un versículo con nota al pie, ya alineado: la nota y la alineación de lo que no cambió siguen", async () => {
  const start = draft();
  const p = await saveVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 1, resource: "tpl", newText: "Y Jonás oró a Jehová, su Dios.", reasons: ["punctuation"], note: "" });
  await answerVerseCorrection({ session: session("ana"), target, correction: p, status: "approved", sessionId: "7" });
  await answerVerseCorrection({ session: session("carla"), target, correction: p, status: "approved", sessionId: "7" });
  // Bea did not align it, and neither did Carla: two independent with Ana, who aligned it, makes three.
  const t = tallyVerseCorrection({ correction: p, decisions: await allDecisions(), aligners: ["dani"], levels, thresholds, now: before });
  assert.equal(t.state, "aceptada");
  await closeVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: t.agree });
  const now = draft();
  assert.equal(draftVerseLines(now, 2, 1), "Y Jonás oró a Jehová, su Dios.");
  assert.ok(bodyOf(now, 1).includes(`${BS}f + ${BS}fr 2:1 ${BS}ft O: rogó.${BS}f*`), "la nota al pie sigue");
  assert.deepEqual(linked(now, 1), ["Jehová", "Jonás", "oró"]);
  assert.equal(restOf(now, 1), restOf(start, 1), "el resto del libro, byte por byte");
});

await test("retirarla: el borrador no cambia de texto, y lo alineado mientras tanto en las palabras que siguen se queda", async () => {
  // 2:3 has no alignment yet: Bea corrects it and aligns over the correction, then withdraws it.
  const start = draft();
  const p = await saveVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: `Me arrojaste a lo profundo;${NL}todas tus ondas pasaron.`, reasons, note: "" });
  await saveCorrectionLinks({ session: session("bea"), target, correction: p, groups: [group("גל", "ondas"), group("השליך", "arrojaste")] });
  await assert.rejects(() => withdrawVerseCorrection({ session: session("carla"), target, draftFilepath: draftPath, source, correction: p }), /Solo quien hizo/);
  const pending = await overdue(p);
  assert.equal(await withdrawVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, correction: p }), "retirada");
  assert.equal(pending(), false, "la retirada quita el aviso vencido");
  const now = draft();
  assert.equal(draftVerseLines(now, 2, 3), draftVerseLines(start, 2, 3), "dice lo mismo que antes");
  assert.deepEqual(linked(now, 3), ["ondas"], "«ondas» sigue alineada; «arrojaste» no está en el texto");
  assert.deepEqual(leadsOf(now, 3), leadsOf(start, 3), "en sus renglones");
  assert.equal(restOf(now, 3), restOf(start, 3));
  assert.equal(await openOf(3), undefined, "ya no está abierta");
});

await test("si el versículo cambió por otro lado no se aplica; ajustada sobre el texto nuevo, sí", async () => {
  const p = await saveVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 1, resource: "tpl", newText: "Y Jonás rogó a Jehová, su Dios.", reasons, note: "" });
  // Somebody corrects the verse in another tool meanwhile.
  await saveCorrection({ session: session("dani"), target, filepath: draftPath, book: "JON", chapter: 2, verse: 1, text: "Entonces Jonás oró a Jehová, su Dios.", reason: "otra herramienta" });
  const changed = draft();
  const closed = await closeVerseCorrection({ session: session("carla"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [] });
  assert.equal(closed.outcome, "cambio");
  assert.equal(draft(), changed, "no se escribe nada");
  const adjusted = await saveVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 1, resource: "tpl", newText: "Entonces Jonás rogó a Jehová, su Dios.", reasons, note: "", adjusting: p });
  assert.equal(adjusted.id, p.id, "una corrección por versículo: se ajusta la misma");
  assert.equal(currentVersion(adjusted).oldText, "Entonces Jonás oró a Jehová, su Dios.");
  const pending = await overdue(adjusted);
  refuseDelete = true;
  const done = await closeVerseCorrection({ session: session("carla"), target, draftFilepath: draftPath, source, correction: adjusted, how: "consenso", agreed: [] });
  assert.equal(refuseDelete, false, "se intentó borrar el aviso");
  assert.ok(pending(), "un fallo al borrar el aviso no impide cerrar la corrección");
  const retry = await closeVerseCorrection({ session: session("carla"), target, draftFilepath: draftPath, source, correction: adjusted, how: "consenso", agreed: [] });
  assert.equal(retry.outcome, "ya-cerrada");
  assert.equal(pending(), false, "un reintento limpia el aviso sin volver a aplicar el texto");
  assert.equal(done.outcome, "aceptada");
  assert.equal(draftVerseLines(draft(), 2, 1), "Entonces Jonás rogó a Jehová, su Dios.");
});

await test("un cierre cortado tras escribir el texto se termina en la siguiente visita, sin escribirlo dos veces", async () => {
  const p = await saveVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 1, resource: "tpl", newText: "Entonces Jonás rogó a Jehová su Dios.", reasons, note: "" });
  await saveCorrectionLinks({ session: session("ana"), target, correction: p, groups: [group("יונה", "Jonás")] });
  // The first close wrote the text and was cut off there.
  await saveCorrection({ session: session("carla"), target, filepath: draftPath, book: "JON", chapter: 2, verse: 1, text: currentVersion(p).newText, reason: "", lines: true });
  const text = draftVerseLines(draft(), 2, 1);
  const closed = await closeVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [] });
  assert.equal(closed.outcome, "aceptada");
  assert.equal(draftVerseLines(draft(), 2, 1), text);
  assert.deepEqual(linked(draft(), 1), ["Jonás"], "la alineación de la corrección se escribe");
});

await test("una corrección por versículo: guardar otra en el mismo versículo ajusta la abierta", async () => {
  const p = await saveVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: `Me echaste a lo hondo;${NL}todas tus ondas pasaron.`, reasons, note: "" });
  const q = await saveVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: `Me echaste a lo más hondo;${NL}todas tus ondas pasaron.`, reasons, note: "" });
  assert.equal(q.id, p.id);
  assert.equal(currentVersion(q).by, "bea");
  assert.equal(q.newText, `Me echaste a lo más hondo;${NL}todas tus ondas pasaron.`, "el archivo repite la versión vigente");
  await assert.rejects(() => saveVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: q.newText!, reasons, note: "" }), /ya se está viendo/);
});

await test("lo que el equipo aceptó es lo que se aplica: ajustada mientras tanto, no se escribe", async () => {
  const p = (await openOf(3))!;
  const first = `Me echaste a lo hondo;${NL}todas tus ondas pasaron.`;
  const start = draft();
  // The agreement was given to Ana's wording; Bea's adjustment came after.
  const closed = await closeVerseCorrection({ session: session("carla"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [], version: correctionVersionHash(first) });
  assert.equal(closed.outcome, "ajustada");
  assert.equal(draft(), start, "no se escribe nada");
  assert.ok(await openOf(3), "sigue abierta");
});

await test("una corrección cerrada no se ajusta ni se realinea desde una pantalla vieja", async () => {
  const { proposals } = await loadProposalFiles(session("ana"), target, "JON");
  const closed = proposals.find((x) => x.chapter === 2 && x.verse === 2)!;
  await assert.rejects(() => saveVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 2, resource: "tpl", newText: "Y dijo otra cosa.", reasons, note: "", adjusting: closed }), /ya se cerró|ya dice lo que propone/);
  await assert.rejects(() => saveCorrectionLinks({ session: session("ana"), target, correction: closed, groups: [] }), /ya se cerró/);
});

await test("una corrección que solo mueve un renglón también se aplica, y un acuerdo a otros renglones no vale", async () => {
  const p = (await openOf(3))!;
  assert.equal(await withdrawVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, correction: p }), "retirada");
  const was = draftVerseLines(draft(), 2, 3);
  const joined = was.split(NL).join(" ");
  const q = await saveVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: joined, reasons: ["other"], note: "un solo renglón" });
  assert.equal(correctionStanding(q, was), "vigente", "abierta: el borrador aún tiene dos renglones");
  assert.notEqual(correctionVersionHash(joined), correctionVersionHash(was), "otros renglones, otra versión");
  const closed = await closeVerseCorrection({ session: session("carla"), target, draftFilepath: draftPath, source, correction: q, how: "consenso", agreed: [] });
  assert.equal(closed.outcome, "aceptada");
  assert.equal(draftVerseLines(draft(), 2, 3), joined);
});

await test("retirar lo que ya está en el borrador no se puede: un cierre cortado se termina, no se deshace", async () => {
  const p = await saveVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 1, resource: "tpl", newText: "Así Jonás rogó a Jehová su Dios.", reasons, note: "" });
  await saveCorrection({ session: session("carla"), target, filepath: draftPath, book: "JON", chapter: 2, verse: 1, text: currentVersion(p).newText, reason: "", lines: true });
  await assert.rejects(() => withdrawVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, correction: p }), /ya dice lo que propone/);
  await assert.rejects(
    () => saveVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 1, resource: "tpl", newText: "Así Jonás oró a Jehová su Dios.", reasons, note: "" }),
    /ya dice lo que propone/,
    "ni se ajusta: lo acordado se termina",
  );
  assert.equal((await closeVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [] })).outcome, "aceptada");
});

// ---------------------------------------------------------------- races and cut-off closes (#261)

const resultOf = (p: ProposalFile) => {
  const hit = files.get(key(target.branch, `checkings/proposals/JON.${p.chapter}-${p.verse}.${p.id}.result.json`));
  return hit ? (JSON.parse(hit.text) as { outcome: string; applying?: true; newHash?: string; how: string; lease?: string; tries?: number; redoFailed?: true }) : undefined;
};
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);
const cutOffClaim = (p: ProposalFile, extra: Record<string, unknown> = {}) =>
  put(target.branch, `checkings/proposals/JON.${p.chapter}-${p.verse}.${p.id}.result.json`, JSON.stringify({ schema: "gateway-alignment-result-1", id: p.id, kind: "proposal", book: "JON", chapter: p.chapter, verse: p.verse, outcome: "aceptada", by: "carla", how: "consenso", at: new Date().toISOString(), agreed: ["ana", "bea", "carla"], proposer: p.by, baseHash: p.baseHash, applying: true, version: correctionVersionHash(currentVersion(p).newText), lease: "carla1", tries: 1, ...extra }));

await test("retirar y cerrar a la vez: gana quien escribe el resultado primero, y el borrador dice lo que el resultado dice", async () => {
  const seen = new Set<string>();
  for (const slow of ["aceptada", "retirada", "aceptada", "retirada"]) {
    const start = draftVerseLines(draft(), 2, 3);
    const p = await saveVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: `${start.replace(/\.$/, "")} ${seen.size}${slow}.`, reasons, note: "" });
    // Both read that it is open; the write of the result of one of them reaches Door43 later than the other's.
    slowWrites = slow;
    const [closed, withdrawn] = await Promise.allSettled([
      closeVerseCorrection({ session: session("carla"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [] }),
      withdrawVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, correction: p }),
    ]);
    slowWrites = "";
    const result = resultOf(p)!;
    seen.add(result.outcome);
    const now = draftVerseLines(draft(), 2, 3);
    if (result.outcome === "aceptada") {
      assert.equal(now, currentVersion(p).newText, "aceptada: el texto nuevo está en el borrador");
      assert.equal(withdrawn.status === "fulfilled" ? withdrawn.value : "falló", "ya-cerrada", "y la retirada lo dice, sin tocar nada");
    } else {
      assert.equal(result.how, "retirada");
      assert.equal(now, start, "retirada: el borrador no cambió");
      assert.equal(closed.status === "fulfilled" ? closed.value.outcome : "falló", "ya-cerrada");
    }
    assert.equal(result.applying, undefined, "nada queda a medias");
  }
  assert.deepEqual([...seen].sort(), ["aceptada", "rechazada"], "se probaron los dos órdenes");
});

await test("un cierre en curso no se pisa; uno cortado lo retoma quien llega después, con su texto y su rehacer", async () => {
  const start = draftVerseLines(draft(), 2, 3);
  const p = await saveVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: `${start} Selah.`, reasons, note: "" });
  // Carla's close wrote its result and the device dropped: no text, no redo.
  cutOffClaim(p);
  let asked = 0;
  const redo = async () => void asked++;
  assert.equal(await withdrawVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, correction: p }), "ya-cerrada", "ya no se retira");
  const soon = await closeVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [], redo, now: later(3) });
  assert.equal(soon.outcome, "ya-cerrada", "recién empezado: puede seguir en curso, no se toca");
  assert.equal(draftVerseLines(draft(), 2, 3), start);
  const done = await closeVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [], redo, now: later(15) });
  assert.equal(done.outcome, "terminada");
  assert.equal(draftVerseLines(draft(), 2, 3), currentVersion(p).newText, "el texto se escribe");
  assert.equal(asked, 1, "se pide rehacer");
  const result = resultOf(p)!;
  assert.equal(result.applying, undefined, "ya no está a medias");
  assert.equal(result.lease, undefined);
  assert.equal(result.newHash, currentVerseHash(draft(), "JON", 2, 3, source));
  const count = writes;
  assert.equal((await closeVerseCorrection({ session: session("dani"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [], redo, now: later(30) })).outcome, "ya-cerrada");
  assert.equal(writes, count, "terminado, nadie vuelve a escribir");
  assert.equal(asked, 1);
});

await test("quien cerraba y vuelve tras ser relevado se detiene sin escribir; el rehacer pedido dos veces no añade nada dos veces", async () => {
  const start = draftVerseLines(draft(), 2, 3);
  const p = await saveVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: start.replace(" Selah.", ""), reasons, note: "" });
  // Carla's close stalls in its redo (a phone asleep); Bea, much later, takes it over and finishes it.
  let release: () => void = () => undefined;
  const stalled = new Promise<void>((resolve) => (release = resolve));
  let carlaAsked = 0;
  let beaAsked = 0;
  const carla = closeVerseCorrection({ session: session("carla"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [], redo: async () => { carlaAsked++; await stalled; } });
  while (!carlaAsked) await new Promise((resolve) => setTimeout(resolve, 1));
  const bea = await closeVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [], redo: async () => void beaAsked++, now: later(15) });
  assert.equal(bea.outcome, "terminada");
  assert.equal(resultOf(p)!.applying, undefined);
  const count = writes;
  release();
  await carla;
  assert.equal(writes, count, "Carla, de vuelta, ya no escribe nada");
  assert.equal(draftVerseLines(draft(), 2, 3), currentVersion(p).newText);
  assert.equal(beaAsked, 1, "el rehacer de Bea va: el de Carla quedó a medias, y pedirlo dos veces no añade nada dos veces");
});

await test("si rehacer falla, el texto queda y otro lo vuelve a pedir; tras unos intentos se deja, y el resultado lo dice", async () => {
  const start = draftVerseLines(draft(), 2, 3);
  const p = await saveVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: `${start} Amén.`, reasons, note: "" });
  const fails = async () => { throw new Error("sin red"); };
  const pending = await overdue(p);
  await assert.rejects(() => closeVerseCorrection({ session: session("carla"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [], redo: fails }), /sin red/);
  assert.equal(draftVerseLines(draft(), 2, 3), currentVersion(p).newText, "el texto ya está en el borrador");
  assert.equal(resultOf(p)!.applying, true, "y el resultado dice que falta algo");
  assert.ok(pending(), "el cierre provisional conserva el aviso");
  await assert.rejects(() => closeVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [], redo: fails, now: later(15) }), /sin red/);
  assert.equal(resultOf(p)!.tries, 2);
  const completed = await closeVerseCorrection({ session: session("dani"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [], redo: fails, now: later(30) });
  assert.equal(completed.outcome, "terminada", "el fallo de rehacer no oculta el cierre que sí aplicó texto");
  assert.equal(completed.usfm, draft(), "el llamador recibe el texto necesario para avisar al alineador");
  const previous: ReviewDecision = { itemId: "al-done:2:3", ref: { start: { chapter: 2, verse: 3 } }, sessionId: "41", stageId: "afinacion", status: "approved", reviewer: "bea", timestamp: created, textHash: p.baseHash };
  const newHash = currentVerseHash(completed.usfm!, "JON", 2, 3, source);
  assert.deepEqual(alignerToTell({ decisions: carriedOver([previous], { proposals: [p], results: [{ id: p.id, outcome: "aceptada", newHash } as ResultFile] }), chapter: 2, verse: 3, except: ["dani", currentVersion(p).by], newHash }), { login: "bea", issue: 41 });
  const result = resultOf(p)!;
  assert.equal(result.applying, undefined, "al tercer intento se deja");
  assert.equal(result.redoFailed, true, "y se dice que no se pudo pedir");
  assert.equal(pending(), false, "el cierre definitivo quita el aviso aunque falle la nueva revisión");
  assert.equal(result.newHash, currentVerseHash(draft(), "JON", 2, 3, source));
  assert.equal((await closeVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [], redo: fails, now: later(60) })).outcome, "ya-cerrada", "nadie más lo intenta");
});

await test("un ajuste que llega tras el resultado no es lo que se aplica: se aplica lo acordado", async () => {
  const start = draftVerseLines(draft(), 2, 3);
  const p = await saveVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: start.replace(" Amén.", " Así sea."), reasons, note: "" });
  const agreed = currentVersion(p).newText;
  const adjusted = await saveVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: start.replace(" Amén.", " Así sea, amén."), reasons, note: "", adjusting: p });
  const second = await saveVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: start.replace(" Amén.", " Que así sea."), reasons, note: "", adjusting: adjusted });
  // The close agreed to Bea's wording; Ana's second adjustment slipped in after the result was written.
  cutOffClaim(second, { version: correctionVersionHash(currentVersion(adjusted).newText) });
  assert.notEqual(agreed, currentVersion(adjusted).newText);
  assert.equal((await closeVerseCorrection({ session: session("dani"), target, draftFilepath: draftPath, source, correction: second, how: "consenso", agreed: [], now: later(15) })).outcome, "terminada");
  assert.equal(draftVerseLines(draft(), 2, 3), currentVersion(adjusted).newText, "lo que el equipo aceptó");
});

await test("una primera redacción ajustada tras el resultado: se aplica la acordada, que el resultado guarda", async () => {
  const start = draftVerseLines(draft(), 2, 3);
  const p = await saveVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: `${start} Primera.`, reasons, note: "" });
  const adjusted = await saveVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: `${start} Segunda.`, reasons, note: "", adjusting: p });
  cutOffClaim(adjusted, { version: correctionVersionHash(currentVersion(p).newText), wording: currentVersion(p) });
  assert.equal((await closeVerseCorrection({ session: session("dani"), target, draftFilepath: draftPath, source, correction: adjusted, how: "consenso", agreed: [], now: later(15) })).outcome, "terminada");
  assert.equal(draftVerseLines(draft(), 2, 3), `${start} Primera.`, "la de Ana, que es la que se acordó");
  assert.equal(resultOf(adjusted)!.outcome, "aceptada");
});

await test("si el versículo cambió por otro lado tras el resultado, la corrección se cierra como caducada, sin texto", async () => {
  const start = draftVerseLines(draft(), 2, 3);
  const p = await saveVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: `${start} Fin.`, reasons, note: "" });
  const pending = await overdue(p);
  cutOffClaim(p);
  await saveCorrection({ session: session("dani"), target, filepath: draftPath, book: "JON", chapter: 2, verse: 3, text: `${start} Otro.`, reason: "otra herramienta", lines: true });
  const changed = draft();
  assert.equal((await closeVerseCorrection({ session: session("bea"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [], now: later(15) })).outcome, "ya-cerrada", "no se dice aceptada");
  assert.equal(draft(), changed, "no se escribe sobre lo otro");
  const result = resultOf(p)!;
  assert.equal(result.outcome, "caducada", "ni queda aceptada con su texto en ninguna parte");
  assert.equal(pending(), false, "al caducar también se quita el aviso");
  assert.equal(result.applying, undefined, "ni a medias para siempre");
});

await test("un 422 que no es un archivo ya escrito es un error, y no se toma por otra persona que cerró antes", async () => {
  const start = draftVerseLines(draft(), 2, 3);
  const p = await saveVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 3, resource: "tpl", newText: `${start} Amén.`, reasons, note: "" });
  refuseNext = 422;
  await assert.rejects(() => closeVerseCorrection({ session: session("carla"), target, draftFilepath: draftPath, source, correction: p, how: "consenso", agreed: [] }));
  assert.equal(resultOf(p), undefined, "no hay resultado");
  assert.equal(draftVerseLines(draft(), 2, 3), start, "ni texto");
  assert.ok(await openOf(3), "sigue abierta");
  refuseNext = 422;
  await assert.rejects(() => withdrawVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, correction: p }));
  assert.ok(await openOf(3), "retirarla tampoco se da por hecho");
  assert.equal(await withdrawVerseCorrection({ session: session("ana"), target, draftFilepath: draftPath, source, correction: p }), "retirada");
});

await test("la pregunta muestra cada lado en sus renglones: un renglón movido se ve", () => {
  const d = wordDiffInLines(`Clamé a Jehová y él me respondió;${NL}desde el vientre clamé.`, `Clamé a Jehová${NL}y él me respondió;${NL}desde el vientre clamé, y tú.`);
  const plain = (lines: { text: string }[][]) => lines.map((l) => l.map((x) => x.text).join(" "));
  assert.deepEqual(plain(d.before), ["Clamé a Jehová y él me respondió;", "desde el vientre clamé."]);
  assert.deepEqual(plain(d.now), ["Clamé a Jehová", "y él me respondió;", "desde el vientre clamé, y tú."]);
  assert.deepEqual(d.now[2]!.filter((x) => x.kind === "ins").map((x) => x.text), ["y tú."], "lo nuevo, marcado");
  assert.ok(d.before.flat().every((x) => x.kind === "same" || x.text === "clamé."), "cada lado con sus palabras");
});

await test("lo respondido sobre la corrección pasa al versículo escrito, y nada más", () => {
  const p = correction({ id: "ana-c", chapter: 2, verse: 3, newText: "Me echaste al mar.", proposed: [group("מצולה", "mar.")] });
  const over = alignmentHash(tokensFromText("Me echaste al mar.", "JON 2:3").map((w) => w.surface), p.proposed!);
  const result = { schema: "x", id: "ana-c", kind: "proposal", book: "JON", chapter: 2, verse: 3, outcome: "aceptada", by: "carla", at: "", newHash: "escrito" } as never;
  const at = (verse: number, itemId: string, textHash: string): ReviewDecision => ({ itemId, ref: { start: { chapter: 2, verse } }, sessionId: "1", stageId: "afinacion", status: "approved", reviewer: "bea", timestamp: "", textHash });
  const out = carriedOver([at(3, "al-done:2:3", over), at(3, "al:2:3", over), at(4, "al:2:4", over), at(3, "al:2:3", "otro"), at(3, "fx:2:3", correctionVersionHash("Me echaste al mar."))], { proposals: [p], results: [result] });
  assert.deepEqual(out.map((d) => d.textHash), ["escrito", "escrito", over, "otro", correctionVersionHash("Me echaste al mar.")]);
  assert.equal(carriedOver(out, { proposals: [p], results: [] })[0]!.textHash, "escrito", "sin resultado, nada se mueve");
});

await test("un renglón de solo puntuación no se pierde en la pregunta", () => {
  const d = wordDiffInLines(`Dijo:${NL}—${NL}Vete.`, `Dijo:${NL}—${NL}Vete ya.`);
  assert.equal(d.now.length, d.before.length, "los mismos renglones");
});

await test("una palabra junto a comillas cuenta como la misma palabra, como en el borrador", () => {
  const words = tokensFromText(`Yo mismo dije: "Yo he sido apartado`, "JON 2:4");
  assert.deepEqual(words.filter((w) => /Yo/.test(w.surface)).map((w) => `${w.surface} ${w.occurrence}/${w.occurrences}`), ["Yo 1/2", `"Yo 2/2`]);
});

await test("dos guardadas a la vez: todas las pantallas toman la misma, la primera", () => {
  const a = correction({ id: "bea-2", createdAt: "2026-12-01T10:00:05.000Z" });
  const b = correction({ id: "ana-1", createdAt: "2026-12-01T10:00:01.000Z" });
  assert.equal(firstOpenCorrection([a, b], a.chapter, a.verse)?.id, "ana-1");
  assert.equal(firstOpenCorrection([b, a], a.chapter, a.verse)?.id, "ana-1");
  assert.deepEqual(correctionSummary("de Jesucristo, conforme", "de Jesús el Cristo, conforme"), { kind: "changed", from: "Jesucristo", to: "Jesús el Cristo" }, "sin la puntuación de los bordes");
});

// ---------------------------------------------------------------- whoever aligned the verse is told (#241)

const doneMark = (reviewer: string, issue: number, hours: number, textHash: string): ReviewDecision =>
  ({ itemId: "al-done:2:3", ref: { start: { chapter: 2, verse: 3 } }, sessionId: String(issue), stageId: "afinacion", status: "approved", reviewer, timestamp: new Date(Date.UTC(2026, 11, 8, hours)).toISOString(), textHash }) as ReviewDecision;

await test("una corrección aceptada desde Alinear avisa a quien dio el último «Terminé», en la subtarea donde lo dio (#241)", () => {
  const decisions = [doneMark("bea", 40, 1, "antes"), doneMark("ana", 41, 2, "antes")];
  assert.deepEqual(alignerToTell({ decisions, chapter: 2, verse: 3, except: ["carla"], newHash: "nuevo" }), { login: "ana", issue: 41 });
  assert.equal(alignerToTell({ decisions, chapter: 2, verse: 4, except: [], newHash: "nuevo" }), undefined, "otro versículo: nadie");
});

await test("no se avisa a quien hizo la corrección ni a quien la cierra, sin importar mayúsculas", () => {
  const decisions = [doneMark("Ana", 41, 2, "antes")];
  assert.equal(alignerToTell({ decisions, chapter: 2, verse: 3, except: ["ana"], newHash: "nuevo" }), undefined);
  assert.equal(alignerToTell({ decisions, chapter: 2, verse: 3, except: [" ANA "], newHash: "nuevo" }), undefined);
});

await test("quien ya dio «Terminé» sobre el texto corregido no recibe aviso: su trabajo sigue valiendo", () => {
  assert.equal(alignerToTell({ decisions: [doneMark("bea", 40, 1, "nuevo")], chapter: 2, verse: 3, except: [], newHash: "nuevo" }), undefined);
});

await test("una marca sin subtarea no tiene dónde avisarse", () => {
  const mark = { ...doneMark("bea", 40, 1, "antes"), sessionId: "TIT-alinear" } as ReviewDecision;
  assert.equal(alignerToTell({ decisions: [mark], chapter: 2, verse: 3, except: [], newHash: "nuevo" }), undefined);
});

for (const scenario of [
  { name: "quitar «el» conserva Él/es", oldText: "Él es el", newText: "Él es", groups: [group("הוא", "Él", "es", "el")], expected: [group("הוא", "Él", "es")] },
  {
    name: "quitar el primer «el» conserva y renumera el segundo",
    oldText: "Él es el rey y el juez", newText: "Él es rey y el juez",
    groups: [
      { ...group("הוא", "Él", "es", "el"), targets: [{ word: "Él", occurrence: 1, occurrences: 1 }, { word: "es", occurrence: 1, occurrences: 1 }, { word: "el", occurrence: 1, occurrences: 2 }] },
      { ...group("שפט", "el", "juez"), targets: [{ word: "el", occurrence: 2, occurrences: 2 }, { word: "juez", occurrence: 1, occurrences: 1 }] },
    ],
    expected: [group("הוא", "Él", "es"), group("שפט", "el", "juez")],
  },
  { name: "quitar el único grupo deja el texto restante sin alinear", oldText: "Él es el rey", newText: "rey", groups: [group("הוא", "Él", "es", "el")], expected: [] },
  { name: "quitar el grupo completo conserva el vecino", oldText: "Él es el rey", newText: "rey", groups: [group("הוא", "Él", "es", "el"), group("מלך", "rey")], expected: [group("מלך", "rey")] },
]) {
  await test(`guardar y aplicar: ${scenario.name}, con fuente hebrea (#289)`, async () => {
    // Each scenario uses an isolated branch of the in-memory fake, leaving the other fixtures intact.
    const isolated = { ...target, branch: `regression-289-${counter}` };
    const readDraft = () => files.get(key(isolated.branch, draftPath))!.text;
    put(isolated.branch, draftPath, ["id JON", "usfm 3.0", "c 2", "p", `v 1 ${scenario.oldText}`, "v 2 Vecino intacto.", ""].map(mark).join(NL));
    await saveVerseAlignment({ session: session("ana"), target: isolated, filepath: draftPath, book: "JON", chapter: 2, verse: 1, groups: scenario.groups, source });
    const start = readDraft();
    const readGroups = (usfm: string) => extractAlignmentDocumentFromUsfm(usfm, { id: "JON" }, source).verses["JON 2:1"] ?? [];
    assert.deepEqual(readGroups(start), scenario.groups, "la prueba parte de los grupos completos, con sus fuentes y ocurrencias");
    const p = await saveVerseCorrection({ session: session("ana"), target: isolated, draftFilepath: draftPath, source, book: "JON", chapter: 2, verse: 1, resource: "tpl", newText: scenario.newText, reasons, note: "" });
    assert.equal(readDraft(), start, "guardar la propuesta no toca el borrador");
    assert.deepEqual(p.proposed, scenario.expected, "la propuesta conserva los grupos esperados");
    const { proposals } = await loadProposalFiles(session("bea"), isolated, "JON");
    const saved = proposals.find((candidate) => candidate.id === p.id)!;
    assert.ok(saved, "la propuesta se puede recargar del fake");
    assert.deepEqual(saved.proposed, scenario.expected, "las fuentes y ocurrencias sobreviven al guardado");
    const closed = await closeVerseCorrection({ session: session("carla"), target: isolated, draftFilepath: draftPath, source, correction: saved, how: "consenso", agreed: ["ana", "bea", "carla"] });
    assert.equal(closed.outcome, "aceptada");
    assert.equal(draftVerseLines(readDraft(), 2, 1), scenario.newText);
    assert.deepEqual(readGroups(readDraft()), scenario.expected, "el USFM aplicado conserva exactamente las uniones, fuentes y ocurrencias");
    assert.equal(restOf(readDraft(), 1), restOf(start, 1), "el resto del libro no cambia");
  });
}

console.log(`\nverify-verse-correction: ${passed} checks passed.`);
