/**
 * La conversación en el versículo (alinear, entrega 4): who decides first, when two people on one side settle it, who
 * it waits on, the coordination past its time, and what a suggestion changes, said in words. Pure; no Door43.
 */
import assert from "node:assert/strict";
import type { AlignmentGroup } from "@usfm-tools/types";
import { LATE_RETAKE_MS, agreementsOf, alignmentChanges, dealsTo, firstOpenTalk, isTalk, lateNoticeLeft, noticeLateOnce, openTalks, tallyTalk, talkItemId, talkLatePath, talkMessages, talkOutcome, toldOnClose, waitingOf, waitsOn, type LateNoticeFile } from "../src/domain/alignmentTalk";
import { PROPOSAL_SCHEMA, RESULT_SCHEMA, parseProposalFilename, type ProposalFile, type ResultFile } from "../src/domain/alignmentDecision";
import { isVerseCorrection, openCorrections } from "../src/domain/verseCorrection";
import type { ReviewDecision } from "../src/domain/reviewRound";
import type { PersonLevel } from "../src/domain/levels";

let passed = 0;
const pending: Promise<void>[] = [];
function test(name: string, fn: () => void | Promise<void>) {
  // In order: an async test runs after the one before it has finished.
  const before = pending[pending.length - 1] ?? Promise.resolve();
  pending.push(
    before.then(async () => {
      await fn();
      passed++;
      console.log(`ok  ${name}`);
    }),
  );
}

const HOUR = 3_600_000;
const T0 = Date.parse("2026-12-08T10:00:00Z");
const at = (hours: number) => new Date(T0 + hours * HOUR).toISOString();
const levels: Record<string, PersonLevel> = { ana: "habilitada", bea: "habilitada", carla: "habilitada", dora: "habilitada" };

const talk = (over: Partial<ProposalFile> = {}): ProposalFile => ({
  schema: PROPOSAL_SCHEMA,
  id: "bea-1",
  kind: "proposal",
  book: "TIT",
  chapter: 1,
  verse: 1,
  by: "bea",
  createdAt: at(0),
  baseHash: "h0",
  note: "«a» va con κατά, como en 1:4.",
  via: "talk",
  aligners: ["ana"],
  proposed: [],
  ...over,
});
const say = (reviewer: string, status: "approved" | "rejected" | "revise", hours: number, note?: string, id = "bea-1"): ReviewDecision =>
  ({ itemId: talkItemId(1, 1), ref: { start: { chapter: 1, verse: 1 } }, sessionId: "1", stageId: "afinacion", status, reviewer, timestamp: at(hours), proposalId: id, ...(note ? { note } : {}) }) as ReviewDecision;
const tally = (decisions: ReviewDecision[], over: Partial<ProposalFile> = {}, hours = 1) => tallyTalk({ talk: talk(over), decisions, levels, now: new Date(T0 + hours * HOUR) });
const coordinates = (login: string) => login === "dora";

// ---------------------------------------------------------------- what it is

test("una conversación es una propuesta «via: talk» sin subtarea; no se confunde con una corrección del borrador", () => {
  const p = talk();
  assert.ok(isTalk(p));
  assert.equal(isVerseCorrection(p), false);
  assert.deepEqual(openCorrections([p], []), []);
});

test("cerrada (con su resultado) ya no está abierta; con dos a la vez, todas las pantallas toman la primera guardada", () => {
  const a = talk({ id: "bea-2", createdAt: at(1) });
  const b = talk({ id: "carla-1", by: "carla", createdAt: at(0) });
  assert.equal(firstOpenTalk(openTalks([a, b], []), 1, 1)?.id, "carla-1");
  const closed = { id: "carla-1" } as ResultFile;
  assert.equal(firstOpenTalk(openTalks([a, b], [closed]), 1, 1)?.id, "bea-2");
});

// ---------------------------------------------------------------- who decides first

test("recién abierta, espera solo a quien alineó (Ana): ni a Carla ni a quien sugirió", () => {
  const t = tally([]);
  assert.equal(t.decided, undefined);
  assert.equal(t.alignersSpoke, false);
  assert.ok(waitsOn(t, talk(), "ana"));
  assert.equal(waitsOn(t, talk(), "carla"), false);
  assert.equal(waitsOn(t, talk(), "bea"), false);
});

test("Ana está de acuerdo con Bea: dos del mismo lado, queda la de Bea (se aplica)", () => {
  const t = tally([say("ana", "approved", 1)]);
  assert.equal(t.decided, "theirs");
  assert.deepEqual(t.agreed, ["bea", "ana"]);
  assert.equal(talkOutcome(talk(), "theirs"), "aceptada");
});

test("Ana lo deja como está: ahora espera a cualquiera del equipo, que ve las dos formas", () => {
  const t = tally([say("ana", "rejected", 1)]);
  assert.equal(t.decided, undefined);
  assert.ok(t.alignersSpoke);
  assert.ok(waitsOn(t, talk(), "carla"));
  assert.equal(waitsOn(t, talk(), "ana"), false, "Ana ya dijo lo suyo");
  assert.deepEqual(waitingOf(t, talk(), ["ana", "bea", "carla"]), ["carla"]);
});

test("Carla coincide con Ana: queda como está; cuentan como acuerdo Ana, Carla y también Bea (dos de tres lo deciden)", () => {
  const t = tally([say("ana", "rejected", 1), say("carla", "rejected", 2)]);
  assert.equal(t.decided, "current");
  assert.deepEqual(t.agreed, ["ana", "carla", "bea"]);
  assert.equal(talkOutcome(talk(), "current"), "mantenida");
});

test("Carla coincide con Bea: queda la de Bea", () => {
  const t = tally([say("ana", "rejected", 1), say("carla", "approved", 2)]);
  assert.equal(t.decided, "theirs");
  assert.deepEqual(t.agreed, ["bea", "carla", "ana"], "Ana no vuelve a revisar lo que la conversación decidió");
});

test("un mensaje solo («Escribirle a Bea») no es una postura: sigue esperando a Ana", () => {
  const t = tally([say("ana", "revise", 1, "¿Por qué κατά?")]);
  assert.equal(t.decided, undefined);
  assert.ok(waitsOn(t, talk(), "ana"));
  assert.deepEqual(
    talkMessages(talk(), [say("ana", "revise", 1, "¿Por qué κατά?")]).map((m) => `${m.by}: ${m.note}`),
    ["bea: «a» va con κατά, como en 1:4.", "ana: ¿Por qué κατά?"],
  );
});

test("una postura sin palabras también se dice: quien responde después ve los dos lados", () => {
  const said = talkMessages(talk(), [say("ana", "rejected", 1)]);
  assert.deepEqual(said.map((m) => [m.by, m.stance ?? "", m.note]), [["bea", "", "«a» va con κατά, como en 1:4."], ["ana", "current", ""]]);
});

test("quien escribió lo último, solo con palabras, espera respuesta: no se le vuelve a repartir hasta que otra persona hable", () => {
  const t = tally([say("ana", "revise", 1, "¿Por qué κατά?")]);
  assert.equal(dealsTo(t, talk(), "ana"), false);
  assert.ok(waitsOn(t, talk(), "ana"), "pero puede abrirla y decidir");
  const answered = tally([say("ana", "revise", 1, "¿Por qué κατά?"), say("bea", "revise", 2, "Por 1:4.")]);
  assert.ok(dealsTo(answered, talk(), "ana"), "Bea respondió: se le da a Ana otra vez");
});

test("Bea la retira (elige dejarlo como está): queda como está, aunque nadie más haya hablado", () => {
  const t = tally([say("bea", "rejected", 1)]);
  assert.equal(t.decided, "current");
  assert.ok(t.withdrawn);
});

test("lo que se dijo después de decidirse no cambia lo decidido", () => {
  const t = tally([say("ana", "approved", 1), say("carla", "rejected", 2), say("dora", "rejected", 3)]);
  assert.equal(t.decided, "theirs");
});

test("quien no cuenta para el mínimo habla, pero no decide", () => {
  const t = tallyTalk({ talk: talk(), decisions: [say("eva", "approved", 1)], levels: { ...levels, eva: "aprendiz" as PersonLevel }, now: new Date(T0 + 2 * HOUR) });
  assert.equal(t.decided, undefined);
});

// ---------------------------------------------------------------- a verse that came aligned

test("sin quien lo alineó, nadie decide primero: espera a cualquiera menos a Bea", () => {
  const t = tally([], { aligners: [] });
  assert.ok(t.alignersSpoke);
  assert.ok(waitsOn(t, talk({ aligners: [] }), "carla"));
  assert.equal(waitsOn(t, talk({ aligners: [] }), "bea"), false);
});

// ---------------------------------------------------------------- the deadline

test("al vencer el plazo, la coordinación también la recibe, y su respuesta cuenta como una más", () => {
  const before = tally([], {}, 71);
  assert.equal(before.late, false);
  assert.equal(waitsOn(before, talk(), "dora", { coordinates }), false, "antes del plazo, solo Ana");
  const late = tally([], {}, 73);
  assert.ok(late.late);
  assert.ok(waitsOn(late, talk(), "dora", { coordinates }));
  assert.ok(waitsOn(late, talk(), "ana", { coordinates }), "Ana sigue pudiendo decidir");
  const answered = tally([say("dora", "approved", 73)], {}, 74);
  assert.equal(answered.decided, "theirs", "la coordinación coincide con Bea: dos del mismo lado");
});

test("pasado el plazo, nadie ausente la detiene: si Ana no responde y la coordinación deja el versículo, Carla puede responder", () => {
  const t = tally([say("dora", "rejected", 73)], {}, 74);
  assert.equal(t.decided, undefined, "uno de cada lado");
  assert.ok(waitsOn(t, talk(), "carla", { coordinates }));
  assert.equal(waitsOn(t, talk(), "dora", { coordinates }), false, "la coordinación ya respondió");
  assert.equal(tally([say("dora", "rejected", 73), say("carla", "rejected", 75)], {}, 76).decided, "current");
});

// ---------------------------------------------------------------- a doubt

test("una duda que Ana acepta («Lo cambio yo») vuelve a alinearse", () => {
  const t = tally([say("ana", "approved", 1)], { kind: "objection", proposed: undefined });
  assert.equal(t.decided, "theirs");
  assert.equal(talkOutcome(talk({ kind: "objection" }), "theirs"), "realinear");
});

// ---------------------------------------------------------------- what it changes, in words

const src = (content: string, occurrence = 1) => ({ strong: "", lemma: content, content, occurrence, occurrences: 1 });
const tgt = (word: string, occurrence = 1) => ({ word, occurrence, occurrences: 1 });
const g = (sources: string[], targets: string[]): AlignmentGroup => ({ sources: sources.map((s) => src(s)), targets: targets.map((t) => tgt(t)) });

test("lo que cambia se dice por palabra del borrador, en su orden; lo que no cambia no se dice", () => {
  const draft = [{ surface: "conforme" }, { surface: "a" }, { surface: "la" }, { surface: "fe," }];
  const before = [g(["κατὰ"], ["conforme"]), g(["πίστιν"], ["a", "la", "fe"])];
  const proposed = [g(["κατὰ"], ["conforme", "a"]), g(["πίστιν"], ["la", "fe"])];
  assert.deepEqual(alignmentChanges(before, proposed, draft), [{ word: "a", was: "πίστιν", now: "κατὰ" }]);
});

test("palabras vecinas con el mismo cambio se dicen juntas: «de la vida» con ζωῆς, no tres líneas", () => {
  const draft = [{ surface: "de" }, { surface: "la" }, { surface: "vida" }, { surface: "eterna," }];
  const before = [g(["ζωῆς"], ["de", "la", "vida"]), g(["αἰωνίου"], ["eterna"])];
  const proposed = [g(["αἰωνίου"], ["eterna"])];
  assert.deepEqual(alignmentChanges(before, proposed, draft), [{ word: "de la vida", was: "ζωῆς", now: "" }]);
});

test("una palabra que queda sin alinear se dice así", () => {
  const draft = [{ surface: "Pablo," }];
  assert.deepEqual(alignmentChanges([g(["Παῦλος"], ["Pablo"])], [], draft), [{ word: "Pablo", was: "Παῦλος", now: "" }]);
});

// ---------------------------------------------------------------- what it leaves

test("lo acordado en la conversación cuenta como «Sí» del versículo que quedó", () => {
  const result = { schema: RESULT_SCHEMA, id: "bea-1", chapter: 1, verse: 1, agreed: ["bea", "ana"], at: at(2) } as ResultFile;
  const yes = agreementsOf(result, "h1", "al:1:1");
  assert.deepEqual(yes.map((d) => [d.reviewer, d.status, d.textHash, d.itemId]), [["bea", "approved", "h1", "al:1:1"], ["ana", "approved", "h1", "al:1:1"]]);
});

// ---------------------------------------------------------------- notices (#280)

/** A moment for another app to run: what Door43 takes to answer. */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

/** Apps that see the conversation past its time at once, each with the marks it read, over one shared repository. */
async function appsAtOnce(people: string[], opts: { readMarks?: string[] } = {}) {
  const marks = [...(opts.readMarks ?? [])];
  const files = new Set<string>();
  const notices: string[] = [];
  // Each app read the marks before any of them wrote one.
  const read = [...marks];
  const app = (who: string) =>
    noticeLateOnce({
      marked: read.length > 0,
      // Creating a file that must not exist is one step in Door43: the second one is refused.
      claim: async () => {
        await tick();
        if (files.has("late")) return { took: false as const };
        files.add("late");
        return { took: true as const, at: who };
      },
      holds: async () => true,
      mark: async () => {
        await tick();
        marks.push(who);
      },
      say: async () => {
        notices.push(who);
        return true;
      },
      told: async () => undefined,
    });
  await Promise.all(people.map(app));
  return { notices, marks: marks.slice(opts.readMarks?.length ?? 0) };
}

test("plazo vencido con dos Taller abiertos a la vez: la coordinación recibe un solo aviso (#280)", async () => {
  const { notices } = await appsAtOnce(["ana", "carla"]);
  assert.equal(notices.length, 1);
});

test("plazo vencido con tres Taller abiertos a la vez: también un solo aviso, y una sola marca", async () => {
  const { notices, marks } = await appsAtOnce(["ana", "bea", "carla"]);
  assert.equal(notices.length, 1);
  assert.deepEqual(marks, notices);
});

test("un Taller que ya leyó la marca del aviso no intenta avisar otra vez", async () => {
  const { notices, marks } = await appsAtOnce(["carla"], { readMarks: ["ana"] });
  assert.deepEqual(notices, []);
  assert.deepEqual(marks, []);
});

// ---------------------------------------------------------------- a notice taken and never said (#284)

/**
 * One notice file in a repository, as `claimLateNotice` and `markLateNoticeTold` treat it: created by one app only,
 * taken over over the version read once its notice is old enough and unsaid, and marked said by whoever holds it.
 */
function lateRepo() {
  let file: (LateNoticeFile & { version: number }) | null = null;
  const notices: string[] = [];
  const app = (who: string, opts: { now: Date; cutOff?: boolean; sayFails?: boolean; beforeCheck?: () => Promise<void> }) =>
    noticeLateOnce({
      marked: false,
      claim: async () => {
        await tick();
        if (!file) {
          file = { id: "bea-1", by: who, at: opts.now.toISOString(), telling: true, version: 1 };
          return { took: true as const, at: file.at };
        }
        const read = file.version;
        const left = lateNoticeLeft(file, opts.now);
        if (!left.take) return left.waitMs ? { took: false as const, waitMs: left.waitMs } : { took: false as const };
        await tick();
        // Written over the version read: somebody else took it over first.
        if (file.version !== read) return { took: false as const };
        file = { id: "bea-1", by: who, at: opts.now.toISOString(), telling: true, version: read + 1 };
        return { took: true as const, at: file.at };
      },
      holds: async (at) => {
        await opts.beforeCheck?.();
        return Boolean(file && file.by === who && file.at === at && !file.told);
      },
      say: async () => {
        // The app closed right after taking it: nothing after this runs.
        if (opts.cutOff) await new Promise(() => undefined);
        if (opts.sayFails) return false;
        notices.push(who);
        return true;
      },
      told: async (at) => {
        if (file && file.by === who && file.at === at) file = { ...file, told: opts.now.toISOString(), version: file.version + 1 };
      },
      mark: async () => undefined,
    });
  return { app, notices, file: () => file, put: (f: LateNoticeFile) => (file = { ...f, version: 1 }) };
}

const minutes = (n: number) => new Date(Date.parse(at(0)) + n * 60_000);

test("la app que tomó el aviso se cierra antes de comentar: pasados unos minutos, otra lo da, una sola vez (#284)", async () => {
  const repo = lateRepo();
  void repo.app("ana", { now: minutes(0), cutOff: true });
  await tick();
  await tick();
  assert.equal(repo.file()?.by, "ana", "Ana tomó el archivo");
  const early = await repo.app("carla", { now: minutes(3) });
  assert.deepEqual(repo.notices, [], "antes de tiempo nadie lo retoma");
  assert.equal(early.said, false);
  assert.ok(early.retryInMs && early.retryInMs > 6 * 60_000 && early.retryInMs <= 7 * 60_000, "dice cuándo volver a mirar");
  const later = await Promise.all([repo.app("carla", { now: minutes(11) }), repo.app("bea", { now: minutes(11) })]);
  assert.equal(repo.notices.length, 1, "de dos que lo retoman a la vez, uno solo avisa");
  assert.equal(later.filter((out) => out.said).length, 1);
  assert.ok(repo.file()?.told, "el archivo dice que ya se avisó");
  const after = await repo.app("bea", { now: minutes(30) });
  assert.equal(after.said, false);
  assert.equal(after.retryInMs, undefined, "ya avisado: nadie vuelve a mirar");
  assert.equal(repo.notices.length, 1);
});

test("la app suspendida vuelve después del relevo y no comenta ni marca la reserva ajena", async () => {
  for (const next of ["bea", "ana"]) {
    const repo = lateRepo();
    let release!: () => void;
    let entered!: () => void;
    const paused = new Promise<void>((resolve) => { release = resolve; });
    const checking = new Promise<void>((resolve) => { entered = resolve; });
    const old = repo.app("ana", { now: minutes(0), beforeCheck: async () => { entered(); await paused; } });
    await checking;
    assert.equal((await repo.app(next, { now: minutes(11) })).said, true);
    const saved = { ...repo.file()! };
    release();
    assert.equal((await old).said, false);
    assert.deepEqual(repo.notices, [next], "también se distingue a la misma persona en otro dispositivo");
    assert.deepEqual(repo.file(), saved, "la reserva del relevo no se modifica");
  }
});

test("el comentario no sale: el archivo queda sin «avisado» y se vuelve a intentar más tarde", async () => {
  const repo = lateRepo();
  const out = await repo.app("ana", { now: minutes(0), sayFails: true });
  assert.deepEqual(out, { said: false, retryInMs: LATE_RETAKE_MS });
  assert.equal(repo.file()?.told, undefined);
  const again = await repo.app("ana", { now: minutes(11) });
  assert.equal(again.said, true, "la misma app lo retoma");
  assert.deepEqual(repo.notices, ["ana"]);
});

test("un archivo de un Taller de antes (sin «telling») cuenta como avisado: nadie repite el aviso", async () => {
  const repo = lateRepo();
  repo.put({ id: "bea-1", by: "ana", at: minutes(0).toISOString() });
  const out = await repo.app("carla", { now: minutes(60) });
  assert.deepEqual(out, { said: false });
  assert.deepEqual(repo.notices, []);
});

test("lo que deja un archivo de aviso: nada si ya se dijo, esperar si es reciente, retomarlo si quedó sin decir", () => {
  const base = { id: "x", by: "ana", at: minutes(0).toISOString(), telling: true };
  assert.deepEqual(lateNoticeLeft(null, minutes(20)), { take: false });
  assert.deepEqual(lateNoticeLeft({ ...base, told: minutes(1).toISOString() }, minutes(20)), { take: false });
  assert.deepEqual(lateNoticeLeft({ ...base, at: "no es una fecha" }, minutes(20)), { take: false });
  assert.deepEqual(lateNoticeLeft(base, minutes(4)), { take: false, waitMs: 6 * 60_000 });
  assert.deepEqual(lateNoticeLeft(base, minutes(10)), { take: true });
});

const seated = ["ana", "bea", "carla"];
const verseYes = (reviewer: string, hash: string): ReviewDecision =>
  ({ itemId: "al:1:1", ref: { start: { chapter: 1, verse: 1 } }, sessionId: "1", stageId: "afinacion", status: "approved", reviewer, timestamp: at(-1), textHash: hash }) as ReviewDecision;

test("Ana acepta la sugerencia de Bea: el cierre también menciona a Carla, que ahora revisa el versículo (#280)", () => {
  const decisions = [say("ana", "approved", 1)];
  const told = toldOnClose({ talk: talk(), tally: tally(decisions), outcome: "aceptada", seated, decisions });
  assert.deepEqual(told.took, ["bea", "ana"]);
  assert.deepEqual(told.review, ["carla"]);
});

test("aceptada: aunque Carla ya hubiera dicho «Sí» antes, se le menciona, porque el versículo cambió", () => {
  const decisions = [verseYes("carla", "h0"), say("ana", "approved", 1)];
  const told = toldOnClose({ talk: talk(), tally: tally(decisions), outcome: "aceptada", seated, decisions });
  assert.deepEqual(told.review, ["carla"]);
});

test("Bea la retira: queda como está, y Carla, que aún no lo revisó, recibe la mención", () => {
  const decisions = [say("bea", "rejected", 1)];
  const told = toldOnClose({ talk: talk(), tally: tally(decisions), outcome: "mantenida", seated, decisions });
  assert.deepEqual(told.review, ["carla"]);
});

test("queda como está y Carla ya dijo «Sí» a esa forma: no se le menciona otra vez", () => {
  const decisions = [verseYes("carla", "h0"), say("bea", "rejected", 1)];
  const told = toldOnClose({ talk: talk(), tally: tally(decisions), outcome: "mantenida", seated, decisions });
  assert.deepEqual(told.review, []);
});

test("las tres personas hablaron: nadie más que mencionar para revisar; tampoco la coordinación, que no está en el paso", () => {
  const decisions = [say("ana", "rejected", 1), say("carla", "rejected", 2)];
  const told = toldOnClose({ talk: talk(), tally: tally(decisions), outcome: "mantenida", seated, decisions });
  assert.deepEqual(told.review, []);
  assert.ok(!told.took.includes("dora"));
});

test("se vuelve a alinear o terminó caducada: todavía no hay nada que revisar", () => {
  const decisions = [say("ana", "approved", 1)];
  for (const outcome of ["realinear", "caducada"] as const) {
    const told = toldOnClose({ talk: talk({ kind: "objection" }), tally: tally(decisions, { kind: "objection" }), outcome, seated, decisions });
    assert.deepEqual(told.review, [], outcome);
  }
});

test("queda como está y Carla dijo «Sí» a otra forma del versículo: sí se le menciona", () => {
  const decisions = [verseYes("carla", "h-antes"), say("bea", "rejected", 1)];
  const told = toldOnClose({ talk: talk(), tally: tally(decisions), outcome: "mantenida", seated, decisions });
  assert.deepEqual(told.review, ["carla"]);
});

test("el archivo del aviso de plazo no se lee como una propuesta ni como un resultado", () => {
  const name = talkLatePath("tit", 1, 2, "bea-1").split("/").pop()!;
  assert.equal(name, "TIT.1-2.bea-1.late.json");
  assert.equal(parseProposalFilename(name), null);
});

await Promise.all(pending);
console.log(`\n${passed} pruebas pasaron`);
