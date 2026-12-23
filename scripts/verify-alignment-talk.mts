/**
 * La conversación en el versículo (alinear, entrega 4): who decides first, when two people on one side settle it, who
 * it waits on, the coordination past its time, and persistence against an in-memory Door43.
 */
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { answerVerseTalk, closeVerseTalk, openVerseTalk } from "../src/dcs/alignmentTalkStore";
import { currentVerseHash } from "../src/dcs/alignmentDecisionStore";
import type { GtSession } from "../src/dcs/auth";
import type { AlignmentGroup } from "@usfm-tools/types";
import { LATE_RETAKE_MS, agreementsOf, alignmentChanges, dealsTo, firstOpenTalk, isTalk, lateNoticeLeft, noticeLateOnce, openTalks, tallyTalk, talkAnswerId, talkItemId, talkLatePath, talkMessages, reactedTo, talkOutcome, toldOnClose, usesAlignmentVotes, waitingOf, waitsOn, type LateNoticeFile } from "../src/domain/alignmentTalk";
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

// ---------------------------------------------------------------- alternatives

const v2 = (over: Partial<ProposalFile> = {}) => talk({ via: "talk-v2", ...over });
const tallyV2 = (decisions: ReviewDecision[], over: Partial<ProposalFile> = {}) => tally(decisions, v2(over));
const message = (by: string, hour: number, note: string) => ({ ...say(by, "revise", hour, note), itemId: talkAnswerId(v2()) });
const links = [g(["πίστιν"], ["fe"])];
const vote = (by: string, hour: number, choice: string, groups?: AlignmentGroup[]): ReviewDecision =>
  ({ ...say(by, "revise", hour), itemId: talkAnswerId(v2()), alignmentVote: { choice, ...(groups ? { groups } : {}) } });
const hold = (by: string, hour: number, choice: string): ReviewDecision =>
  ({ ...say(by, "revise", hour, "Cambie la unión."), itemId: talkAnswerId(v2()), alignmentVote: { choice, hold: true } });

test("la cola de producción solo reconoce talk; la nueva conserva ambas rutas y excluye otras decisiones", () => {
  const legacy = talk();
  const modern = v2({ id: "new" });
  const proposals = [legacy, modern, talk({ via: "verse" }), talk({ via: undefined })];
  assert.deepEqual(proposals.filter((p) => p.via === "talk"), [legacy]);
  assert.deepEqual(openTalks(proposals, []), [legacy, modern]);
  assert.equal(talkAnswerId(legacy), "al-talk:1:1");
  assert.equal(talkAnswerId(modern), "al-talk-v2:1:1");
  assert.equal(usesAlignmentVotes(talk()), false);
  assert.equal(usesAlignmentVotes(modern), true);
});

test("ni votos ni mensajes cruzan de protocolo aunque coincidan versículo e identificador", () => {
  const oldYes = say("ana", "approved", 1);
  const oldWithdrawal = say("bea", "rejected", 2);
  const wrongStatus = { ...oldYes, itemId: talkAnswerId(v2()) };
  const modernYes = vote("ana", 3, "theirs");
  const wrongItem = { ...modernYes, itemId: talkAnswerId(talk()) };
  const mixed = [oldYes, oldWithdrawal, wrongStatus, wrongItem, message("ana", 4, "Nueva"), say("ana", "revise", 5, "Anterior")];
  assert.equal(tallyV2(mixed).decided, undefined);
  assert.equal(tallyV2(mixed).withdrawn, false);
  assert.deepEqual(talkMessages(v2(), mixed).slice(1).map((m) => m.note), ["Nueva"]);
  assert.equal(tally([...mixed, modernYes]).options, undefined);
  assert.deepEqual(tally([...mixed, modernYes]), tally([oldYes, oldWithdrawal, say("ana", "revise", 5, "Anterior")]));
  assert.equal(tally([modernYes, wrongItem]).decided, undefined);
  assert.equal(tallyV2([...mixed, modernYes]).winner, "theirs");
});

test("la actual conserva sus grupos y la propuesta su apoyo inicial; una tercera opción cuenta como respuesta", () => {
  const decisions = [vote("ana", 1, "a", links)];
  const t = tallyTalk({ talk: v2(), decisions, levels, now: new Date(T0), currentGroups: links });
  assert.deepEqual(t.options, [
    { choice: "current", by: "ana", groups: links, supporters: [], holds: [] },
    { choice: "theirs", by: "bea", groups: [], supporters: ["bea"], holds: [] },
    { choice: "a", by: "ana", groups: links, supporters: ["ana"], holds: [] },
  ]);
  assert.deepEqual(waitingOf(t, v2(), ["ana", "bea", "carla"]), ["carla"]);
  assert.equal(talkMessages(v2(), decisions)[1]?.alignmentVote?.choice, "a");
});

const revise = (by: string, hour: number, replaces: string, choice: string): ReviewDecision =>
  ({ ...vote(by, hour, choice, links), alignmentVote: { choice, groups: links, replaces } });

test("el autor actualiza su propuesta sin crear otra opción ni heredar reacciones", () => {
  const d = [
    hold("ana", 1, "theirs"), vote("carla", 2, "theirs"),
    {...message("Dora", 3, "Revisar esto"), alignmentCommentOn:"theirs"}, revise("Bea", 4, "theirs", "v2"),
    vote("dora", 5, "theirs"),
  ];
  const t = tallyV2(d);
  assert.deepEqual(t.options?.map(o => o.choice), ["current", "v2"]);
  assert.deepEqual(t.withTheirs, ["Bea"]);
  assert.equal(t.decided, undefined);
  const current = t.options![1]!;
  assert.deepEqual(current.holds, []);
  assert.deepEqual(current.history?.[0]?.supporters, ["bea", "carla"]);
  assert.deepEqual(current.history?.[0]?.holds, ["ana"]);
  assert.deepEqual(reactedTo(v2(), d, "theirs"), ["ana","carla","dora"]);
  assert.ok(waitsOn(t, v2(), "carla"));
  assert.equal(tallyV2([...d, vote("ana", 6, "v2")]).winner, "v2");
});

test("las revisiones solo reemplazan la versión activa del autor y respetan los acuerdos", () => {
  const d = [vote("ana", 1, "a", links), revise("ana", 2, "a", "b"), revise("ana", 3, "b", "c")];
  const t = tallyV2(d);
  assert.deepEqual(t.options?.at(-1)?.history?.map(o=>o.choice), ["b","a"]);
  for (const stale of [revise("ana", 4, "a", "d"), revise("bea", 4, "c", "d"), revise("ana", 4, "c", "a"),
      revise("ana", 4, "current", "d"), revise("ana", 4, "theirs", "d")]) {
    assert.deepEqual(tallyV2([...d,stale]).options, t.options);
  }
  assert.equal(tallyV2([vote("ana", 1, "theirs"), revise("bea", 2, "theirs", "after")]).winner, "theirs");
});

test("cada persona apoya una sola alternativa, aunque cambie de mayúsculas o deje un mensaje", () => {
  const decisions = [vote("ana", 1, "a", links), vote("carla", 2, "b", []), vote("ANA", 3, "current"), message("ana", 4, "Sigo aquí")];
  const t = tallyV2(decisions);
  assert.deepEqual(t.options?.find((o) => o.choice === "a")?.supporters, []);
  assert.deepEqual(t.withCurrent, ["ANA"]);
  assert.equal(t.winner, undefined);
  assert.equal(tallyV2([...decisions, vote("bea", 5, "b")]).winner, "b");
  assert.equal(tallyV2([vote("bea", 1, "current")]).decided, undefined);
  assert.equal(tallyV2([vote("bea", 1, "current"), vote("ana", 2, "current")]).winner, "current");
});

test("pedir cambios retira el apoyo, bloquea solo esa opción y no se borra con un comentario", () => {
  const decisions = [vote("ana", 1, "a", links), hold("ana", 2, "theirs"), vote("carla", 3, "theirs"), message("ana", 4, "¿Se entiende?")];
  const t = tallyV2(decisions);
  assert.equal(t.winner, undefined);
  assert.deepEqual(t.options?.find((o) => o.choice === "a")?.supporters, []);
  assert.deepEqual(t.options?.find((o) => o.choice === "theirs")?.holds, ["ana"]);
  assert.equal(tallyV2([...decisions, vote("ana", 5, "current")]).winner, "theirs");
  const other = tallyV2([...decisions, vote("carla", 5, "a"), vote("dora", 6, "a")]);
  assert.equal(other.winner, "a");
  assert.equal(other.decided, "theirs");
  assert.deepEqual(other.agreed, ["carla", "dora", "bea"]);
  assert.deepEqual(toldOnClose({ talk: v2(), tally: other, outcome: "aceptada", seated: [...seated, "dora"], decisions }).review, []);
});

test("dos pedidos de cambios se retiran por separado y el primer acuerdo queda firme", () => {
  const decisions = [hold("ana", 1, "theirs"), hold("dora", 2, "theirs"), vote("carla", 3, "theirs"), vote("ana", 4, "theirs")];
  assert.equal(tallyV2(decisions).winner, undefined);
  const settled = tallyV2([...decisions, vote("dora", 5, "theirs"), hold("carla", 6, "theirs")]);
  assert.equal(settled.winner, "theirs");
  assert.deepEqual(settled.options?.find((option) => option.choice === "theirs")?.holds, []);
});

test("pedir cambios a la actual impide cerrarla incluso si quien propuso responde desde la versión anterior", () => {
  const decisions = [hold("ana", 1, "current"), say("bea", "rejected", 2), vote("carla", 3, "current"), vote("dora", 3.5, "current")];
  assert.equal(tallyV2(decisions).decided, undefined);
  assert.equal(tallyV2(decisions).withdrawn, false);
  const settled = tallyV2([...decisions, vote("ana", 4, "a", links)]);
  assert.equal(settled.winner, "current");
  assert.equal(settled.decided, "current");
});

test("no cuentan apoyos sin nivel, alternativas desconocidas, pedidos sin nota ni redefiniciones", () => {
  const t = tallyV2([vote("ana", 1, "a", links), vote("eva", 2, "a"), vote("carla", 3, "a", []), vote("ana", 4, "unknown"),
    { ...hold("ana", 5, "a"), note: " " }]);
  assert.equal(t.winner, undefined);
  assert.deepEqual(t.options?.find((o) => o.choice === "a"), { choice: "a", by: "ana", groups: links, supporters: ["ana", "eva"], holds: [] });
  assert.equal(t.options?.length, 3);
  const doubt = tally([vote("ana", 1, "theirs")], { kind: "objection" });
  assert.equal(doubt.options, undefined);
  assert.equal(doubt.decided, undefined);
});

test("el almacén exige motivo para pedir cambios y solo admite alternativas en revise de una propuesta", async () => {
  const params = { session: {} as GtSession, target: { owner: "org", repo: "test", branch: "main" }, sessionId: "s", talk: v2(), status: "revise" as const };
  await assert.rejects(answerVerseTalk({ ...params, alignmentVote: { choice: "current", hold: true }, note: " " }), /cambios/);
  await assert.rejects(answerVerseTalk({ ...params, alignmentVote: { choice: "current", groups: links } }), /nueva/);
  await assert.rejects(answerVerseTalk({ ...params, alignmentVote: { choice: "theirs" }, status: "approved" }), /alternativas/);
  await assert.rejects(answerVerseTalk({ ...params, alignmentVote: { choice: "theirs" }, talk: talk({ kind: "objection" }) }), /alternativas/);
  await assert.rejects(answerVerseTalk({ ...params, alignmentVote: { choice: "theirs" }, talk: talk() }), /alternativas/);
  await assert.rejects(answerVerseTalk({ ...params, status: "rejected" }), /binarios/);
  await assert.rejects(answerVerseTalk(params), /mensaje/);
});

test("al recargar los votos se aplica la alternativa ganadora al USFM una sola vez", async () => {
  const source = { id: "test/grc", layerDir: "grc" };
  const draftFilepath = "57-TIT.usfm";
  const draft = "\\id TIT\n\\c 1\n\\p\n\\v 1 La fe\n";
  const files = new Map([[draftFilepath, draft]]);
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const path = decodeURIComponent(new URL(String(input)).pathname.split("/contents/")[1]!);
    if (!init?.method || init.method === "GET") {
      const text = files.get(path);
      return text === undefined ? Response.json({}, { status: 404 }) :
        Response.json({ path, type: "file", sha: "sha", encoding: "base64", content: Buffer.from(text).toString("base64") });
    }
    files.set(path, Buffer.from(JSON.parse(String(init.body)).content, "base64").toString());
    return Response.json({ content: { sha: "sha" }, commit: { sha: "commit" } });
  };
  try {
    const session = (username: string) => ({ username, host: "http://fake.local", token: "test" }) as GtSession;
    const p = v2({ baseHash: currentVerseHash(draft, "TIT", 1, 1, source) });
    const target = { owner: "org", repo: "test", branch: "main" };
    const params = { target, talk: p, status: "revise" as const, sessionId: "s" };
    await answerVerseTalk({ ...params, session: session("ana"), alignmentVote: { choice: "a", groups: links }, now: new Date(at(1)) });
    await answerVerseTalk({ ...params, session: session("carla"), alignmentVote: { choice: "a", hold: true }, note: " Cambie esto ", now: new Date(at(2)) });
    await answerVerseTalk({ ...params, session: session("carla"), alignmentVote: { choice: "a" }, now: new Date(at(3)) });
    const decisions = [...files].filter(([path]) => path.endsWith(".decisions.json")).flatMap(([, text]) => JSON.parse(text).decisions as ReviewDecision[]);
    assert.equal(decisions.length, 3);
    assert.equal(decisions[1]?.note, "Cambie esto");
    assert.equal(decisions[1]?.alignmentVote?.hold, true);
    assert.equal(files.get(draftFilepath), draft);
    const reply = await answerVerseTalk({ ...params, session: session("carla"), alignmentCommentOn:"a", note:" Por separado ", now:new Date(at(4)) });
    const message = talkMessages(p,[...decisions,reply]).at(-1);
    assert.equal(message?.alignmentCommentOn,"a");
    assert.equal(message?.note,"Por separado");
    assert.equal(reply.alignmentVote,undefined);
    assert.equal(tallyV2([decisions[0]!,reply],p).winner,undefined);
    await assert.rejects(answerVerseTalk({...params,session:session("carla"),alignmentCommentOn:"a",note:"No",alignmentVote:{choice:"a"}}),/comentario/);
    const close = { session: session("ana"), target, talk: p, source, draftFilepath, tally: tallyV2(decisions, p) };
    assert.equal(close.tally.winner, "a");
    await assert.rejects(closeVerseTalk({ ...close, tally: tally([say("ana", "approved", 1)]) }), /recuento/);
    await assert.rejects(closeVerseTalk({ ...close, talk: talk() }), /recuento/);
    assert.equal(files.get(draftFilepath), draft);
    const result = await closeVerseTalk(close);
    assert.equal(result.outcome, "aceptada");
    assert.equal(result.result?.proposer, "ana", "la autoría corresponde a la alternativa ganadora");
    assert.equal(result.result?.proposer, "ana");
    assert.match(files.get(draftFilepath)!, /πίστιν/);
    assert.equal(result.result?.newHash, currentVerseHash(files.get(draftFilepath)!, "TIT", 1, 1, source));
    assert.equal((await closeVerseTalk(close)).outcome, "ya-cerrada");
    const saved = files.get(draftFilepath);
    const resumed = await closeVerseTalk({ ...close, talk: { ...p, id: "resumed" } });
    assert.equal(resumed.outcome, "aceptada", "si ya se aplicó la ganadora, se recupera el cierre interrumpido");
    files.set(draftFilepath, draft.replace("La fe", "La esperanza"));
    const changed = await closeVerseTalk({ ...close, talk: { ...p, id: "changed" } });
    assert.equal(changed.outcome, "caducada");
    assert.equal(files.get(draftFilepath), draft.replace("La fe", "La esperanza"));
    files.set(draftFilepath, saved!);
    const keep = tallyV2([vote("ana", 1, "current"), vote("carla", 2, "current")]);
    const kept = await closeVerseTalk({ ...close, talk: { ...p, id: "keep", baseHash: result.result!.newHash! }, tally: keep });
    assert.equal(kept.outcome, "mantenida");
    assert.equal(files.get(draftFilepath), saved);
    const open = { session: session("bea"), target, book: "TIT", chapter: 1, verse: 1, sessionId: "s", aligners: ["ana"], baseHash: p.baseHash, note: "¿Así?", now: new Date(at(6)) };
    const created = await openVerseTalk({ ...open, kind: "proposal", proposed: links });
    assert.equal(created.talk.via, "talk-v2");
    assert.equal(created.answer.itemId, "al:1:1");
    assert.ok([...files.values()].some((text) => text.includes('"via": "talk-v2"')));
    const reused = await openVerseTalk({ ...open, kind: "proposal", proposed: links, reuse: talk() });
    assert.equal(reused.talk.via, "talk");
    const objection = await openVerseTalk({ ...open, kind: "objection", now: new Date(at(7)) });
    assert.equal(objection.talk.via, "talk");
    for (const old of [reused.talk, objection.talk]) {
      const answer = await answerVerseTalk({ ...params, session: session("ana"), talk: old, status: "approved" });
      assert.equal(answer.itemId, "al-talk:1:1");
      assert.equal(tally([answer], old).decided, "theirs");
    }
  } finally {
    globalThis.fetch = original;
  }
});

await Promise.all(pending);
console.log(`\n${passed} pruebas pasaron`);
