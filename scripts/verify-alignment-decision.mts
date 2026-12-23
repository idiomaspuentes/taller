/** A proposal or an objection as a decision of the team: who counts, when it is decided. */
import { alineacionDecisionType, reminderSaid, buildCloseEvent, buildConsensusEvent, buildDecisionEvent, buildVoteEvent, mayEdit, toldOf, waitsOnVote, type DecisionEventData } from "../src/domain/chatEvents/alineacionDecision";
import { staleUntilResolved } from "../src/domain/chatEvents/registry";
import type { ChatEvent } from "../src/domain/chatEvent";
import assert from "node:assert/strict";
import type { AlignmentGroup } from "@usfm-tools/types";
import type { PersonLevel } from "../src/domain/levels";
import { alignmentHash, groupsToLines } from "../src/domain/alignmentHash";
import {
  canEditOwnAlignment,
  deadlineFrom,
  decisionLevels,
  latestVotes,
  mayBeNearDeadline,
  newDecisionId,
  optionsFor,
  outcomeOf,
  parseProposalFilename,
  proposalPath,
  reminderDue,
  remindsByItself,
  resultPath,
  settledProposalIds,
  tallyDecision,
  waitingOn,
  type DecisionVote,
  type ProposalFile,
  type ResultFile,
} from "../src/domain/alignmentDecision";
import type { ReviewDecision } from "../src/domain/reviewRound";

let passed = 0;
test("solo quien terminó la alineación puede editarla directamente antes de la primera revisión", () => {
  const done = { itemId: "al-done:1:2", textHash: "current", reviewer: "Ana", status: "approved" } as ReviewDecision;
  const response = { ...done, itemId: "al:1:2", reviewer: "bea" };
  const allowed = (records: ReviewDecision[], proposals: ProposalFile[] = [], results: ResultFile[] = []) =>
    canEditOwnAlignment(1, 2, "current", "ana", records, { proposals, results });
  assert.ok(allowed([done]));
  assert.ok(allowed([done, { ...response, textHash: "previous" }]));
  assert.ok(allowed([done, { ...response, itemId: "al:1:3" }]));
  assert.ok(!allowed([]));
  assert.ok(!allowed([{ ...done, textHash: "previous" }]));
  assert.ok(!allowed([{ ...done, reviewer: "bea" }]));
  assert.ok(!allowed([done, { ...done, reviewer: "bea" }]));
  assert.ok(!allowed([done, response]));
  assert.ok(!allowed([done, { ...response, status: "revise" }]));
  assert.ok(!allowed([done, { ...response, itemId: "al-ask:1:2" }]));
  const proposal = { id: "p", chapter: 1, verse: 2, baseHash: "current" } as ProposalFile;
  assert.ok(!allowed([done], [proposal]));
  assert.ok(!allowed([done], [], [{ ...proposal, outcome: "aceptada", newHash: "current" } as ResultFile]));
});

function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const levels: Record<string, PersonLevel> = { ana: "habilitada", bea: "habilitada", carla: "habilitada", dora: "practicante", eva: "aprendiz" };
const now = new Date("2026-10-02T12:00:00Z");
const deadline = deadlineFrom(new Date("2026-10-01T12:00:00Z"));
const vote = (by: string, option: DecisionVote["option"], at = "2026-10-01T13:00:00Z"): DecisionVote => ({ by, option, at });
const base = { kind: "proposal" as const, proposer: "bea", authors: ["ana"], levels, thresholds: { minAgree: 2, minIndependent: 1 }, deadline, now };

test("los archivos de una propuesta tienen rutas legibles y se reconocen por su nombre", () => {
  assert.equal(proposalPath("neh", 1, 1, "bea-lx3k"), "checkings/proposals/NEH.1-1.bea-lx3k.proposal.json");
  assert.equal(resultPath("NEH", 1, 1, "bea-lx3k"), "checkings/proposals/NEH.1-1.bea-lx3k.result.json");
  assert.deepEqual(parseProposalFilename("NEH.1-1.bea-lx3k.result.json"), { book: "NEH", chapter: 1, verse: 1, id: "bea-lx3k", part: "result" });
  assert.equal(parseProposalFilename("NEH.ana.decisions.json"), null);
  assert.match(newDecisionId("Bea_Pérez", new Date(0)), /^beaprez-0$/);
});

test("quien propone apoya su propuesta sin votar, pero no cuenta como independiente", () => {
  const t = tallyDecision({ ...base, votes: [] });
  assert.deepEqual([t.counts.aceptar.agree, t.counts.aceptar.independent], [1, 0]);
  assert.equal(t.state, "abierta");
});

test("se acepta cuando hay el mínimo de habilitadas, con una independiente, y nadie a favor de lo contrario", () => {
  const t = tallyDecision({ ...base, votes: [vote("carla", "aceptar")] });
  assert.equal(t.winner, "aceptar");
  assert.equal(t.state, "decidida");
});

test("quien alineó cuenta para el mínimo pero no como independiente", () => {
  const t = tallyDecision({ ...base, votes: [vote("ana", "aceptar")] });
  assert.equal(t.counts.aceptar.agree, 2);
  assert.equal(t.counts.aceptar.independent, 0);
  assert.equal(t.winner, undefined, "falta una persona independiente");
});

test("un voto en contra impide que se decida a favor", () => {
  const t = tallyDecision({ ...base, votes: [vote("carla", "aceptar"), vote("ana", "rechazar")] });
  assert.equal(t.winner, undefined);
  assert.equal(t.state, "abierta");
});

test("se rechaza cuando el mínimo de habilitadas, con una independiente, lo pide y nadie más apoya la propuesta", () => {
  const t = tallyDecision({ ...base, votes: [vote("carla", "rechazar"), vote("ana", "rechazar")] });
  assert.equal(t.winner, "rechazar");
});

test("solo cuenta el último voto de cada persona", () => {
  const votes = [vote("carla", "rechazar", "2026-10-01T13:00:00Z"), vote("carla", "aceptar", "2026-10-01T14:00:00Z")];
  assert.deepEqual(latestVotes(votes).map((v) => v.option), ["aceptar"]);
  assert.equal(tallyDecision({ ...base, votes }).winner, "aceptar");
});

test("los votos de quien no es habilitada se ven pero no cuentan para el mínimo", () => {
  const t = tallyDecision({ ...base, votes: [vote("dora", "aceptar"), vote("eva", "aceptar")] });
  assert.equal(t.counts.aceptar.agree, 1);
  assert.deepEqual(t.counts.aceptar.people, ["bea", "dora", "eva"]);
  assert.equal(t.winner, undefined);
});

test("quien propone no puede votar contra su propia propuesta", () => {
  const t = tallyDecision({ ...base, votes: [vote("bea", "rechazar"), vote("carla", "aceptar")] });
  assert.equal(t.winner, "aceptar");
  assert.equal(t.counts.rechazar.people.length, 0);
});

test("pasado el plazo sin consenso queda esperando a quien coordina", () => {
  const t = tallyDecision({ ...base, votes: [vote("ana", "rechazar")], now: new Date("2026-10-05T00:00:00Z") });
  assert.equal(t.state, "plazo");
});

test("pasado el plazo, una propuesta se acepta con dos personas de fuera, o con las que el equipo pida si son menos", () => {
  const late = new Date("2026-10-05T00:00:00Z");
  const many = { ...base, thresholds: { minAgree: 5, minIndependent: 3 }, levels: { ...levels, dora: "habilitada" as const, eva: "habilitada" as const } };
  // Cinco acuerdos y tres de fuera es mucho para un equipo que no contesta: con el plazo cumplido bastan dos de fuera.
  assert.equal(tallyDecision({ ...many, votes: [vote("carla", "aceptar"), vote("dora", "aceptar")] }).state, "abierta", "antes del plazo, dos no alcanzan");
  const two = tallyDecision({ ...many, votes: [vote("carla", "aceptar"), vote("dora", "aceptar")], now: late });
  assert.equal(two.winner, "aceptar");
  assert.equal(two.state, "decidida");
  assert.equal(tallyDecision({ ...many, votes: [vote("carla", "aceptar")], now: late }).state, "plazo", "una sola de fuera no basta donde el equipo pide más");
  // Quien alineó el versículo no es de fuera, y quien propone tampoco.
  assert.equal(tallyDecision({ ...many, votes: [vote("ana", "aceptar"), vote("carla", "aceptar")], now: late }).state, "plazo");
  // Con alguien en contra no se aplica sola: espera a quien coordina.
  assert.equal(tallyDecision({ ...many, votes: [vote("carla", "aceptar"), vote("dora", "aceptar"), vote("eva", "rechazar")], now: late }).state, "plazo");
  // Donde el equipo pide una sola persona de fuera, pasado el plazo sigue bastando una.
  const few = { ...base, thresholds: { minAgree: 4, minIndependent: 1 } };
  assert.equal(tallyDecision({ ...few, votes: [vote("carla", "aceptar")], now: late }).winner, "aceptar");
  // Una objeción no cambia el texto: pasado el plazo sigue esperando a quien coordina.
  assert.equal(tallyDecision({ ...many, kind: "objection", votes: [vote("carla", "cambiar"), vote("dora", "cambiar")], now: late }).state, "plazo");
});

test("abrir una propuesta y aplicarla avisa a todo el equipo, a cada persona una vez y no a quien lo hace", () => {
  const data = { id: "x1", kind: "proposal", book: "JON", chapter: 2, verse: 5, by: "bea", aligners: ["ana"], tell: ["Ana", "bea", "carla", "dora"], deadline, oldText: "a", newText: "b" } as unknown as DecisionEventData;
  assert.deepEqual(toldOf(data, "bea"), ["ana", "carla", "dora"]);
  assert.deepEqual(buildDecisionEvent(data, 7).mentions, ["ana", "carla", "dora"], "al abrirla: quien alineó y el equipo, no quien la propone");
  assert.deepEqual(buildCloseEvent({ issue: 7, data, outcome: "aceptada", how: "consenso", by: "carla" }).mentions, ["bea", "ana", "dora"], "al aplicarla: quien la propuso, quien alineó y el equipo, no quien la confirma");
  assert.deepEqual(buildCloseEvent({ issue: 7, data, outcome: "aceptada", how: "consenso", by: "bea" }).mentions, ["ana", "carla", "dora"], "quien la propuso también puede aplicarla");
  // Una decisión abierta antes de esto no dice a quién avisar: se avisa a quien ya se avisaba.
  assert.deepEqual(toldOf({ by: "bea", aligners: ["ana"], tell: undefined as unknown as string[] }, "carla"), ["bea", "ana"]);
});

test("al pedir que se ajuste la alineación, a una persona se le habla de «tú» y a varias de «ustedes»", () => {
  const data = { id: "x2", kind: "objection", book: "NEH", chapter: 1, verse: 1, by: "bea", aligners: ["ana"], tell: [], deadline } as unknown as DecisionEventData;
  assert.match(buildCloseEvent({ issue: 7, data, outcome: "realinear", how: "consenso", by: "carla", aligners: ["ana"] }).summary, / @ana, por favor ajústala\.$/);
  assert.match(buildCloseEvent({ issue: 7, data, outcome: "realinear", how: "consenso", by: "carla", aligners: ["ana", "dora"] }).summary, / @ana y @dora, por favor ajústenla\.$/);
});

test("una objeción usa sus propias opciones y nunca aplica una alineación", () => {
  assert.deepEqual(optionsFor("objection"), { yes: "cambiar", no: "mantener" });
  const t = tallyDecision({ ...base, kind: "objection", votes: [vote("carla", "cambiar")] });
  assert.equal(t.winner, "cambiar");
  assert.equal(outcomeOf("objection", "cambiar"), "realinear");
  assert.equal(outcomeOf("objection", "mantener"), "mantenida");
  assert.equal(outcomeOf("proposal", "aceptar"), "aceptada");
});

test("a quién falta preguntar: habilitadas del equipo que no votaron y no propusieron", () => {
  assert.deepEqual(waitingOn({ team: ["ana", "bea", "carla", "dora"], levels, votes: [vote("ana", "aceptar")], proposer: "bea" }), ["carla"]);
});

test("rechazar, mantener o caducar sueltan la respuesta abierta de quien propuso; aceptar o realinear no", () => {
  const r = (id: string, outcome: ResultFile["outcome"]): ResultFile => ({ schema: "gateway-alignment-result-1", id, kind: "proposal", book: "NEH", chapter: 1, verse: 1, outcome, by: "x", how: "consenso", at: "t", proposer: "bea", baseHash: "h" });
  assert.deepEqual([...settledProposalIds([r("a", "rechazada"), r("b", "aceptada"), r("c", "mantenida"), r("d", "realinear"), r("e", "caducada")])].sort(), ["a", "c", "e"]);
});

test("la huella no cambia por la puntuación de las palabras pero sí por cualquier unión", () => {
  const g = (word: string): AlignmentGroup[] => [{ sources: [{ strong: "H1", lemma: "x", content: "דבר", occurrence: 1, occurrences: 1 }], targets: [{ word, occurrence: 1, occurrences: 1 }] }];
  assert.equal(alignmentHash(["Las", "palabras,"], g("palabras,")), alignmentHash(["Las", "palabras"], g("palabras")));
  assert.notEqual(alignmentHash(["Las", "palabras"], g("palabras")), alignmentHash(["Las", "palabras"], g("Las")));
  assert.deepEqual(groupsToLines(g("Las")), ["דבר → Las"]);
});

test("el recordatorio automático: solo si falta alguien, el plazo está a menos de un día o pasó, y no hubo otro en el último día", () => {
  const deadline = "2026-10-04T12:00:00Z";
  const due = (nowIso: string, waiting: string[], last?: string) => reminderDue({ deadline, now: new Date(nowIso), waiting, lastReminderAt: last });
  assert.equal(due("2026-10-02T11:00:00Z", ["ana"]), null, "a más de un día: todavía no");
  assert.equal(due("2026-10-03T13:00:00Z", ["ana"]), "cerca", "a menos de un día");
  assert.equal(due("2026-10-03T13:00:00Z", []), null, "ya votaron todas");
  assert.equal(due("2026-10-03T13:00:00Z", ["ana"], "2026-10-03T02:00:00Z"), null, "hubo uno hace 11 horas");
  assert.equal(due("2026-10-03T13:00:00Z", ["ana"], "2026-10-02T12:00:00Z"), "cerca", "el anterior fue hace más de un día");
  assert.equal(due("2026-10-04T13:00:00Z", ["ana"]), "vencido", "pasó el plazo");
  assert.equal(due("2026-10-04T13:00:00Z", ["ana"], "2026-10-04T12:30:00Z"), null, "aun vencido, no más de uno al día");
});

test("solo se lee el hilo de una decisión que puede estar cerca del plazo", () => {
  assert.equal(mayBeNearDeadline("2026-10-01T12:00:00Z", new Date("2026-10-01T20:00:00Z")), false);
  assert.equal(mayBeNearDeadline("2026-10-01T12:00:00Z", new Date("2026-10-03T12:00:00Z")), true, "a los 2 días queda 1");
  assert.equal(mayBeNearDeadline(undefined, new Date()), false);
});

test("cuentan los niveles del equipo que tiene la tarea, no los generales de la organización", () => {
  // The organization has nobody enabled as a whole; the team that aligns has its own ladder.
  const book = { levels: { rut: "aprendiz" as PersonLevel }, teamLevels: { "afinadores tpl": { tomas: "habilitada", priscila: "habilitada", ruben: "habilitada", elena: "practicante" } as Record<string, PersonLevel> } };
  const votes: DecisionVote[] = [
    { by: "priscila", option: "aceptar", at: "2026-10-07T01:15:00Z" },
    { by: "ruben", option: "aceptar", at: "2026-10-07T01:16:00Z" },
  ];
  const tally = (levels: Record<string, PersonLevel>) =>
    tallyDecision({ kind: "proposal", votes, proposer: "tomas", authors: ["elena"], levels, thresholds: { minAgree: 2, minIndependent: 2 }, deadline: "2026-10-10T00:00:00Z", now: new Date("2026-10-07T02:00:00Z") });
  assert.equal(tally(decisionLevels(book, "Afinadores TPL")).winner, "aceptar", "tres habilitadas del equipo, dos de ellas independientes");
  assert.equal(tally(book.levels).winner, undefined, "con los niveles generales nadie del equipo contaba");
  assert.deepEqual(decisionLevels(book, "Otro equipo"), book.levels, "un equipo sin niveles propios usa los generales");
  assert.deepEqual(decisionLevels(null, "Afinadores TPL"), {});
});

test("quien propone edita su propuesta mientras nadie ha votado esa versión; con un voto, ya no", () => {
  const d = { by: "ana", kind: "proposal" as const, oldText: "tenían miedo", newText: "había terror" };
  const none = { votes: [], closed: undefined };
  assert.equal(mayEdit(d, "ana", none), true);
  assert.equal(mayEdit(d, "Ana", none), true, "sin importar mayúsculas");
  assert.equal(mayEdit(d, "bea", none), false, "solo quien la propuso");
  assert.equal(mayEdit({ ...d, newText: d.oldText }, "ana", none), false, "una que no cambia el texto, no");
  assert.equal(mayEdit(d, "ana", { votes: [{ by: "bea", option: "aceptar", at: "2026-10-14T10:00:00Z" }], closed: undefined }), false, "con un voto, se propone otra versión");
  assert.equal(mayEdit(d, "ana", { votes: [{ by: "bea", option: "rechazar", at: "2026-10-14T10:00:00Z" }], since: "2026-10-14T11:00:00Z", closed: undefined }), true, "los votos de una versión anterior no cuentan");
  assert.equal(mayEdit(d, "ana", { votes: [], closed: {} as never }), false, "cerrada, no");
});

test("una propuesta espera el voto de quien no la propuso y no votó esa versión; después, lo lleno es «Siguiente»", () => {
  const d = { by: "ana" };
  const vote = (by: string, at: string, option: "aceptar" | "retirado" = "aceptar") => ({ by, option, at });
  assert.equal(waitsOnVote(d, "bea", { votes: [], closed: undefined }), true);
  assert.equal(waitsOnVote(d, "ana", { votes: [], closed: undefined }), false, "la suya ya cuenta a favor");
  assert.equal(waitsOnVote(d, "bea", { votes: [vote("Bea", "2026-10-14T10:00:00Z")], closed: undefined }), false, "ya votó");
  assert.equal(waitsOnVote(d, "bea", { votes: [vote("bea", "2026-10-14T10:00:00Z")], since: "2026-10-14T11:00:00Z", closed: undefined }), true, "votó otra versión");
  assert.equal(waitsOnVote(d, "bea", { votes: [vote("bea", "2026-10-14T10:00:00Z"), vote("bea", "2026-10-14T12:00:00Z", "retirado")], closed: undefined }), true, "el equipo le retiró el voto");
  assert.equal(waitsOnVote(d, "bea", { votes: [], closed: {} as never }), false, "cerrada, nada espera");
});

test("quien propuso no ve botones para votar su propuesta: el aviso dice cuántos van; los demás sí los ven", () => {
  const data = {
    id: "x2", kind: "proposal", book: "EPH", chapter: 6, verse: 11, by: "bea", aligners: [], tell: [], deadline, oldText: "Póngase", newText: "Pónganse",
    thresholds: { minAgree: 2, minIndependent: 1 }, baseHash: "h", path: "checkings/proposals/EPH.6-11.x2.proposal.json",
    draft: { owner: "es-419_gl", repo: "es-419_glt", branch: "borrador/eph/tpl", filepath: "50-EPH.usfm" }, source: { id: "ugnt" },
  } as unknown as DecisionEventData;
  const event = { schema: "tas-chat-event-1", ...buildDecisionEvent(data, 9) } as never;
  const prepared = { votes: [], levels, now: now.toISOString() };
  const viewer = (username: string) => ({ username, canManage: false, assignees: [] });
  const own = alineacionDecisionType.options!(event, { viewer: viewer("bea"), prepared });
  assert.ok(own.length > 0, "la propuesta se lee y tiene opciones");
  const shown = own.filter((option) => !option.hidden).map((option) => option.id);
  assert.ok(!shown.includes("aceptar") && !shown.includes("rechazar"), `botones de quien propuso: ${shown.join(", ")}`);
  assert.equal(own.find((option) => option.id === "aceptar")?.blockReason, "Es suya: ya cuenta a favor. Van 1 de 2 votos para aceptarla.");
  const other = alineacionDecisionType.options!(event, { viewer: viewer("carla"), prepared });
  assert.deepEqual(other.filter((option) => !option.hidden && !option.blockReason).map((option) => option.id).slice(0, 2), ["aceptar", "rechazar"], "quien no la propuso vota");
});

test("confirmar una propuesta del texto dice que se aplica el texto, no una alineación, y trata de «usted» (#112)", () => {
  const data = {
    id: "x3", kind: "proposal", book: "EST", chapter: 1, verse: 2, by: "bea", aligners: [], tell: [], deadline, oldText: "en aquellos días", newText: "en esos días",
    thresholds: { minAgree: 2, minIndependent: 1 }, baseHash: "h", path: "checkings/proposals/EST.1-2.x3.proposal.json",
    draft: { owner: "es-419_gl", repo: "es-419_glt", branch: "borrador/est/tpl", filepath: "17-EST.usfm" }, source: { id: "uhb" },
  } as unknown as DecisionEventData;
  const confirmOf = (d: DecisionEventData) => {
    const event = { schema: "tas-chat-event-1", ...buildDecisionEvent(d, 9) } as never;
    const prepared = { votes: [vote("carla", "aceptar"), vote("ana", "aceptar")], levels, now: now.toISOString() };
    const options = alineacionDecisionType.options!(event, { viewer: { username: "ana", canManage: false, assignees: [] }, prepared });
    return options.find((option) => option.id === "confirmar")?.confirm ?? "";
  };
  const text = confirmOf(data);
  assert.match(text, /Se aplicará el texto propuesto\./);
  assert.doesNotMatch(text, /alineación/);
  assert.match(text, /¿Confirma que el equipo está de acuerdo y se cierra\?/);
  assert.match(confirmOf({ ...data, newText: "en aquellos días" }), /Se aplicará la alineación propuesta\./, "una propuesta de la alineación sigue diciéndolo");
});

test("los votos, el acuerdo y el cierre se dicen como los diría una persona, y lo que solo pedía confirmar se calla al cerrarse", () => {
  const data = { id: "x2", kind: "proposal", book: "EZR", chapter: 4, verse: 13, by: "Keneramk", aligners: [], tell: ["anerg", "bismarck"], deadline: "2026-11-02T01:07:01.353Z", oldText: "que si ellos", newText: "que, si ellos", path: "p", baseHash: "h", draft: { owner: "o", repo: "r", branch: "b", filepath: "f" }, source: { id: "s", layerDir: "l" } } as unknown as DecisionEventData;
  assert.match(buildDecisionEvent(data, 1474).summary, /^Propuesta de @Keneramk para cambiar el texto de EZR 4:13\. Digan aquí si están de acuerdo, antes del \d de noviembre\.$/);
  assert.equal(buildVoteEvent({ issue: 1474, data, by: "AnerG", option: "aceptar" }).summary, "@AnerG está de acuerdo con la propuesta.");
  assert.equal(buildVoteEvent({ issue: 1474, data, by: "bea", option: "rechazar", reason: "falta  la coma" }).summary, "@bea no está de acuerdo con la propuesta: «falta la coma»");
  const consensus = buildConsensusEvent({ issue: 1474, data, winner: "aceptar", people: ["Keneramk", "AnerG", "bismarck"] });
  assert.equal(consensus.summary, "@Keneramk, @AnerG y @bismarck están de acuerdo con la propuesta. Falta que una persona habilitada del equipo lo confirme para cerrar la decisión.");
  const close = buildCloseEvent({ issue: 1474, data, outcome: "aceptada", how: "consenso", by: "bismarck" });
  assert.equal(close.summary, "Se aceptó la propuesta de @Keneramk: el texto de EZR 4:13 ya está cambiado. Lo confirmó @bismarck por el equipo.", "un cambio de texto no dice que cambió la alineación");
  // The decided card names what was decided under how it ended, not the ending twice.
  const cardEvent = { schema: "tas-chat-event-1", ...buildDecisionEvent(data, 1474) } as ChatEvent;
  const closeEvent = { schema: "tas-chat-event-1", ...close } as ChatEvent;
  assert.equal(alineacionDecisionType.decided!(cardEvent, closeEvent)!.title, "Propuesta de @Keneramk para cambiar el texto de EZR 4:13");
  const items = [
    { key: "card", event: cardEvent },
    { key: "consenso", event: { schema: "tas-chat-event-1", ...consensus } as ChatEvent },
  ];
  assert.deepEqual([...staleUntilResolved(items)], [], "mientras no se cierra, el aviso de acuerdo se ve");
  assert.deepEqual([...staleUntilResolved([...items, { key: "cierre", event: closeEvent }])], ["consenso"], "cerrada, ya no pide nada");
});

test("el recordatorio de plazo vencido dice lo que de verdad cierra la decisión: una propuesta, con pocas personas; una objeción, quien coordina", () => {
  const base = { who: "@ana y @carla", many: true, by: "bea", ref: "NEH 1:1", deadline: "2026-11-20T12:00:00Z" };
  const proposal = reminderSaid({ ...base, due: "vencido", kind: "proposal", minIndependent: 3 });
  assert.match(proposal, /basta con que 2 personas/);
  assert.match(reminderSaid({ ...base, due: "vencido", kind: "proposal", minIndependent: 1 }), /basta con que una persona/);
  const objection = reminderSaid({ ...base, due: "vencido", kind: "objection", minIndependent: 3 });
  // tallyDecision accepts nothing late for an objection: it waits for whoever coordinates.
  assert.doesNotMatch(objection, /basta con/);
  assert.match(objection, /^@ana y @carla: ya pasó el plazo para opinar sobre la objeción de bea sobre NEH 1:1\. Ahora la decide quien coordina el equipo\./);
  assert.match(reminderSaid({ ...base, due: "cerca", kind: "objection", minIndependent: 3 }), /mañana vence el plazo/);
  assert.match(reminderSaid({ ...base, due: null, kind: "proposal", minIndependent: 3 }), /Se decide antes del \d+ de noviembre\.$/);
});

test("el recordatorio trata de «tú» a una sola persona y de «ustedes» a varias, como los avisos", () => {
  const one = { who: "@ana", many: false, by: "bea", ref: "NEH 1:1", deadline: "2026-11-20T12:00:00Z", kind: "proposal" as const, minIndependent: 3 };
  assert.match(reminderSaid({ ...one, due: null }), /^@ana: falta tu voto sobre /);
  assert.match(reminderSaid({ ...one, due: "cerca" }), /\. Falta tu voto\.$/);
  assert.match(reminderSaid({ ...one, due: "vencido" }), / Si quieres opinar, todavía puedes\.$/);
  const many = { ...one, who: "@ana y @carla", many: true };
  assert.match(reminderSaid({ ...many, due: null }), /^@ana y @carla: falta su voto sobre /);
  assert.match(reminderSaid({ ...many, due: "cerca" }), /\. Falta su voto\.$/);
  assert.match(reminderSaid({ ...many, due: "vencido" }), / Si quieren opinar, todavía pueden\.$/);
  for (const due of [null, "cerca", "vencido"] as const) assert.doesNotMatch(reminderSaid({ ...one, due }), /\bsu voto\b|quieren|pueden/, "a una persona nunca de «usted»");
});

test("el recordatorio automático lo publica solo alguien del equipo que no esté entre los recordados", () => {
  const team = ["bismarck", "miguelcordero", "AnerG", "Keneramk"];
  const waiting = ["AnerG", "Keneramk"];
  assert.equal(remindsByItself({ me: "Elisha", team, waiting }), false, "Elisha no es del equipo que decide (EZR 1:7)");
  assert.equal(remindsByItself({ me: "abelper8", team, waiting }), false, "quien coordina tampoco: recuerda a mano desde «El equipo hoy»");
  assert.equal(remindsByItself({ me: "miguelcordero", team, waiting }), true, "quien propuso");
  assert.equal(remindsByItself({ me: "Bismarck", team, waiting }), true, "quien ya votó, sin importar mayúsculas");
  assert.equal(remindsByItself({ me: "anerg", team, waiting }), false, "no se recuerda a sí misma");
  assert.equal(remindsByItself({ me: "", team, waiting }), false);
});

console.log(`\nverify-alignment-decision: ${passed} checks passed.`);
