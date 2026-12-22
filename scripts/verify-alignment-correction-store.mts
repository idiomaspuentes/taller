import { loadAlignmentHistory } from "../src/dcs/alignmentHistory";
import assert from "node:assert/strict";
import type { GtSession } from "../src/dcs/auth";
import { closeVerseTalk } from "../src/dcs/alignmentTalkStore";
import { alignmentOfDraft } from "../src/dcs/alignmentStore";
import { closeVerseCorrection, saveCorrectionLinks, saveVerseCorrection } from "../src/dcs/verseCorrectionStore";
import type { TalkTally } from "../src/domain/alignmentTalk";

const files = new Map<string, string>();
const encode = (text: string) => Buffer.from(text).toString("base64");
globalThis.fetch = async (input, init) => {
  const path = decodeURIComponent(new URL(String(input)).pathname.split("/contents/")[1]!);
  const text = files.get(path);
  if (!init?.method || init.method === "GET") {
    if (text !== undefined) return Response.json({ path, type: "file", sha: encode(text), encoding: "base64", content: encode(text) });
    const entries = [...files.keys()].filter(k => k.startsWith(path + "/")).map(k => ({ name: k.slice(path.length + 1), type: "file", path: k }));
    return entries.length ? Response.json(entries) : Response.json({}, { status: 404 });
  }
  const body = JSON.parse(String(init.body));
  if (text !== undefined && body.sha !== encode(text)) return Response.json({}, { status: 409 });
  files.set(path, Buffer.from(body.content, "base64").toString());
  return Response.json({ content: { sha: body.content }, commit: { sha: "commit" + body.content } });
};
const session = { username: "ana", host: "http://fake.local", token: "test" } as GtSession;
const target = { owner: "org", repo: "test", branch: "main" };
const draftFilepath = "57-TIT.usfm";
const source = { id: "test/grc", layerDir: "grc" };
const params = { session, target, draftFilepath, source };
const group = (content: string, word: string) => ({
  sources: [{ strong: "G1234", lemma: content, morph: "Gr,N", content, occurrence: 1, occurrences: 1 }],
  targets: [{ word, occurrence: 1, occurrences: 1 }],
});
for (const order of ["talk", "correction", "overlap", "concurrent"]) {
  files.clear();
  files.set(draftFilepath, "\\id TIT\n\\c 1\n\\p\n\\v 1 La fe crece\n");
  const correction = await saveVerseCorrection({ ...params, book: "TIT", chapter: 1, verse: 1, resource: "tpl", newText: "La fe aumenta", reasons: ["other"], note: "" });
  assert.deepEqual(correction.baseGroups, []);
  await saveCorrectionLinks({ session: { ...session, username: "carla" }, target, correction, groups: [group("α", "aumenta")] });
  const proposed = [group("β", order === "overlap" ? "crece" : "fe")];
  const talk = { ...correction, via: "talk" as const, id: "bea-1", proposed };
  const tally = { decided: "theirs", agreed: ["ana", "bea"] } as TalkTally;
  const suggest = async () => (await closeVerseTalk({ ...params, talk, tally })).outcome;
  const correct = async () => (await closeVerseCorrection({ ...params, correction, how: "consenso", agreed: [] })).outcome;
  if (order === "concurrent") {
    assert.deepEqual(await Promise.all([suggest(), correct()]), ["aceptada", "aceptada"]);
  } else {
    if (order === "talk") assert.equal(await suggest(), "aceptada");
    if (order === "overlap") assert.equal(await suggest(), "sigue");
    assert.equal(await correct(), "aceptada");
    if (order !== "talk") assert.equal(await suggest(), order === "overlap" ? "caducada" : "aceptada");
  }
  const groups = alignmentOfDraft(files.get(draftFilepath)!, "TIT", source).verses["TIT 1:1"]!;
  assert.deepEqual(groups.flatMap(g => g.targets.map(t => t.word)).sort(), order === "overlap" ? ["aumenta"] : ["aumenta", "fe"]);
  const changes = await loadAlignmentHistory(session, target, "TIT 1:1");
  const corrected = changes.find(e => e.correction);
  assert.equal(corrected?.proposedBy, "ana");
  assert.equal(corrected?.added.find(b => b.translation[0]?.[0] === "aumenta")?.alignedBy, "carla");
  console.log("ok", order);
}
