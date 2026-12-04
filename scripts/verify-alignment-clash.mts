/**
 * Two people aligning the same verse, against the mock Door43 (its own, on a port of its own, nothing seeded).
 *
 * Before: the second save read the file again and wrote its verse over whatever was there, so the first person's
 * alignment was lost and nobody was told. Now each save carries the links the verse had when it was opened; if
 * they changed meanwhile, nothing is written and the save says who aligned it. And «Lo tomo» is decided by who
 * took the verse first: a second take that did not see the first one does not win.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createOrUpdateContents } from "@ip-lms/dcs-client";
import { addSourcesToBox } from "@usfm-ast/alignment-box-model";
import type { OriginalWordToken, WordToken } from "@usfm-tools/editor-core";
import { readRepoFile } from "../src/dcs/afinacionStore";
import { AlignmentClash, alignmentOfDraft, linksFingerprint, saveVerseAlignment } from "../src/dcs/alignmentStore";
import { dcsConfig } from "../src/dcs/config";
import { takeNote, verseOwner } from "../src/domain/verseTake";
import type { ReviewDecision } from "../src/domain/reviewRound";

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

// ---------------------------------------------------------------- «Lo tomo» (no Door43 needed)

const take = (reviewer: string, minute: number, note?: string): ReviewDecision =>
  ({ itemId: "al-take:1:1", ref: { start: { chapter: 1, verse: 1 } }, sessionId: "1", stageId: "afinacion", status: "approved", reviewer, timestamp: `2026-12-03T10:${String(minute).padStart(2, "0")}:00Z`, ...(note ? { note } : {}) }) as ReviewDecision;

await test("dos personas toman el mismo versículo casi a la vez: se queda quien lo tomó primero", () => {
  // Both saw it free; Bea's take arrives a minute later and does not win.
  assert.equal(verseOwner([take("ana", 1, takeNote("")), take("bea", 2, takeNote(""))], "al-take:1:1"), "ana");
});

await test("tomarlo de quien lo tenía, sabiendo de quién era, sí lo pasa", () => {
  assert.equal(verseOwner([take("ana", 1, takeNote("")), take("bea", 2, takeNote("ana"))], "al-take:1:1"), "bea");
});

await test("pero no si entretanto lo tomó una tercera persona", () => {
  // Bea took it from Ana; Carla, who still saw Ana, does not take it from Bea.
  assert.equal(verseOwner([take("ana", 1, takeNote("")), take("bea", 2, takeNote("ana")), take("carla", 3, takeNote("ana"))], "al-take:1:1"), "bea");
});

await test("devolverlo lo deja libre, y solo lo devuelve quien lo tiene", () => {
  assert.equal(verseOwner([take("ana", 1, takeNote("")), take("ana", 2, "released")], "al-take:1:1"), "");
  assert.equal(verseOwner([take("ana", 1, takeNote("")), take("bea", 2, "released")], "al-take:1:1"), "ana");
});

await test("las tomas de antes (sin nota) siguen valiendo como valían: la última gana", () => {
  assert.equal(verseOwner([take("ana", 1), take("bea", 2)], "al-take:1:1"), "bea");
  assert.equal(verseOwner([take("ana", 1), take("bea", 2), take("bea", 3, "released")], "al-take:1:1"), "");
});

await test("una toma de antes y una nueva se entienden: la nueva que no vio a quien lo tenía no gana", () => {
  assert.equal(verseOwner([take("ana", 1), take("bea", 2, takeNote(""))], "al-take:1:1"), "ana");
  assert.equal(verseOwner([take("ana", 1), take("bea", 2, takeNote("Ana"))], "al-take:1:1"), "bea");
});

// ---------------------------------------------------------------- saving, through the mock Door43

const PORT = 8811;
const HOST = `http://localhost:${PORT}`;
const server = spawn(process.execPath, ["scripts/mock-door43/server.mjs"], { env: { ...process.env, MOCK_PORT: String(PORT), MOCK_PM_ORG: "es-419_gl", MOCK_NO_SEED: "1" }, stdio: "ignore" });
const up = async () => {
  for (let i = 0; i < 50; i++) {
    if (await fetch(`${HOST}/api/v1/user`, { headers: { authorization: "token token-ana" } }).then((r) => r.ok, () => false)) return true;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
};
const as = (username: string) => ({ host: HOST, username, token: `token-${username}`, scopes: [], scopesVersion: 3 }) as never;

const BS = String.fromCharCode(92);
const NL = String.fromCharCode(10);
const draft = ["id TIT", "c 1", "p", "v 1 Pablo siervo de Dios", "v 2 en esperanza", ""].map((l) => (l ? BS + l : l)).join(NL);
const target = { owner: "es-419_gl", repo: "es-419_glt", branch: "master" };
const filepath = "57-TIT.usfm";
const source = { id: "unfoldingword/el-x-koine_ugnt", layerDir: "el-x-koine_ugnt" };
const src = (index: number, surface: string) => ({ verseSid: "TIT 1:1", surface, strong: "G" + index, lemma: surface, occurrence: 1, occurrences: 1, index }) as OriginalWordToken;
const tw = (index: number, surface: string) => ({ verseSid: "TIT 1:1", surface, occurrence: 1, occurrences: 1, index }) as WordToken;
const s1 = [src(0, "Παῦλος"), src(1, "δοῦλος")];
const t1 = [tw(0, "Pablo"), tw(1, "siervo"), tw(2, "de"), tw(3, "Dios")];
/** Ana: «Pablo» with Παῦλος, «siervo» with δοῦλος. */
const anas = addSourcesToBox(s1, t1, addSourcesToBox(s1, t1, [], "u0", [0]), "u1", [1]);
/** Bea: «Pablo siervo» together with Παῦλος. */
const beas = addSourcesToBox(s1, t1, [], "u0", [0, 1]);
const stored = async () => alignmentOfDraft((await readRepoFile(as("ana"), target, filepath))!.text, "TIT", source).verses["TIT 1:1"] ?? [];

try {
  assert.ok(await up(), "el Door43 simulado no arrancó");
  await createOrUpdateContents(dcsConfig(HOST), target.owner, target.repo, filepath, { content: draft, message: "borrador", branch: target.branch, token: "token-ana" });
  // Both open the verse before anybody aligned it.
  const opened = linksFingerprint(await stored());

  await test("Ana guarda primero: su alineación queda", async () => {
    await saveVerseAlignment({ session: as("ana"), target, filepath, book: "TIT", chapter: 1, verse: 1, groups: anas, source, opened });
    assert.equal(linksFingerprint(await stored()), linksFingerprint(anas));
  });

  await test("Bea guarda después sobre lo que vio al abrir: no se escribe encima, y se sabe quién alineó", async () => {
    const clash = await saveVerseAlignment({ session: as("bea"), target, filepath, book: "TIT", chapter: 1, verse: 1, groups: beas, source, opened }).then(
      () => null,
      (err: unknown) => err,
    );
    assert.ok(clash instanceof AlignmentClash, `debía avisar del choque; la alineación de Ana quedó ${linksFingerprint(await stored()) === linksFingerprint(anas) ? "intacta" : "PISADA"}`);
    assert.equal(clash.who, "ana", "dice que fue Ana");
    assert.equal(linksFingerprint(clash.theirs), linksFingerprint(anas), "y trae la alineación de Ana, para quedarse con ella o proponer otra");
    assert.equal(linksFingerprint(await stored()), linksFingerprint(anas), "la de Ana sigue en el borrador");
  });

  await test("quedarse con la de Ana y volver a guardar desde ella sí guarda", async () => {
    await saveVerseAlignment({ session: as("bea"), target, filepath, book: "TIT", chapter: 1, verse: 1, groups: beas, source, opened: linksFingerprint(anas) });
    assert.equal(linksFingerprint(await stored()), linksFingerprint(beas));
  });

  await test("si las dos llegaron a lo mismo, no hay choque", async () => {
    await saveVerseAlignment({ session: as("ana"), target, filepath, book: "TIT", chapter: 1, verse: 1, groups: beas, source, opened: linksFingerprint(anas) });
    assert.equal(linksFingerprint(await stored()), linksFingerprint(beas));
  });

  await test("las mismas uniones en otro orden son las mismas", () => {
    assert.equal(linksFingerprint(anas), linksFingerprint([...anas].reverse()));
    assert.notEqual(linksFingerprint(anas), linksFingerprint(beas));
  });

  await test("otro versículo no choca con nada", async () => {
    const s2 = [src(0, "ἐλπίδι")];
    const t2 = [tw(0, "en"), tw(1, "esperanza")];
    await saveVerseAlignment({ session: as("bea"), target, filepath, book: "TIT", chapter: 1, verse: 2, groups: addSourcesToBox(s2, t2, [], "u0", [1]), source, opened: linksFingerprint([]) });
    assert.equal(linksFingerprint(await stored()), linksFingerprint(beas), "el 1 sigue como estaba");
  });

  await test("sin la huella de apertura (quien llama no la tiene) se guarda como antes", async () => {
    await saveVerseAlignment({ session: as("ana"), target, filepath, book: "TIT", chapter: 1, verse: 1, groups: anas, source });
    assert.equal(linksFingerprint(await stored()), linksFingerprint(anas));
  });
} finally {
  server.kill();
}

console.log(`\nverify-alignment-clash: ${passed} checks passed.`);
