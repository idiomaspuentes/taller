/**
 * End to end against the mock Door43, seeded with a book (`MOCK_PM_ORG=es-419_gl MOCK_SEED_BOOK=TIT npm run
 * mock:door43`): the list in which a team harmonizes its notes, as it is worked today. One person proposes a change
 * to a note; what somebody else writes over it is an adjustment its author takes or not; two others agree, which
 * leaves the note open a while for whoever else is on the step; closing the list writes the note on the team's draft
 * and asks of another team what was agreed about its text; and the subtarea is handed in. In between, what writing a
 * proposal refuses and repeats: a note changed meanwhile, two people at once, a note added or parted in two, an
 * article.
 * Run: npm run verify:proposals-mock   (MOCK_HOST=http://localhost:8797 for a mock on another port)
 */
import assert from "node:assert/strict";
import { createIssue, createOrUpdateContents, listIssueComments } from "@ip-lms/dcs-client";
import { HelpChangedError, applyProposal, checkedSteps, loadTaskAnswers, readProposedWords, sendProposal } from "../src/dcs/checkProposals";
import { appendCheckAnswers } from "../src/dcs/checkStore";
import { loadChecklist } from "../src/dcs/checklistLoad";
import { dcsConfig } from "../src/dcs/config";
import { handInSubtask } from "../src/dcs/handIn";
import { takeStepSeat } from "../src/dcs/listStepActions";
import { loadAssignmentsFromDcs, saveProjectToDcs } from "../src/dcs/persist";
import { getPmIssue } from "../src/dcs/portionPr";
import { completeStepFromTool, stepSeated } from "../src/dcs/roundClose";
import { readTeamHelps } from "../src/dcs/teamHelps";
import { articlePathOf } from "../src/domain/afinacionNotes";
import { itemSaying, proposalAnswer, proposalDone, proposalFit, proposalKeeping, proposalSaying, proposalWords, proposalsOf, proposalsSettled, withoutWithdrawn, type ProposalPayload, type ProposalView } from "../src/domain/checkProposal";
import { asksOf, questionsFor, summarizeChecklist, withVerseStops, type CheckAnswer, type CheckItem } from "../src/domain/checklist";
import { issueTaskId } from "../src/domain/myTasks";
import { agreementRows, noteSituation } from "../src/domain/noteSituation";
import { openWindowFor } from "../src/domain/openWindow";
import { archiveRefName } from "../src/domain/portionPr";
import { shippedWorkflow } from "../src/domain/processes";
import { ownerTaskOf } from "../src/domain/resourceOwner";
import { DEFAULT_PM_CONFIG } from "../src/domain/roles";
import { adjustmentDeclined, proposalMark } from "../src/domain/singleProposal";
import { SOLVER_LAUNCH_SCHEMA, type SolverLaunchContext } from "../src/domain/solverLaunch";
import { stepMinAssignees } from "../src/domain/stepClaim";
import { isStepDone, parseTaskProgressMarker } from "../src/domain/taskProgress";
import type { AssignmentsDoc, InventoryDoc } from "../src/domain/types";
import { workOrderIssueBody, type WorkOrder } from "../src/domain/workOrder";
import { applyWorkflowToBoard } from "../src/domain/workflows";

const HOST = process.env.MOCK_HOST || "http://localhost:8787";
const ORG = "es-419_gl";
const BOOK = "TIT";
const as = (who: string) => ({ host: HOST, username: who, token: `token-${who}`, scopes: [], scopesVersion: 3 }) as never;
// Dina is on the step too and says nothing: what the others agree on stays open for her.
const [ana, bea, carla, dina] = [as("ana"), as("bea"), as("carla"), as("dina")];

/** A file as the mock has it on a branch, read apart from the app (`/__mock/files`). */
const kept = (repo: string, branch: string, path: string): Promise<string> =>
  fetch(`${HOST}/__mock/files?repo=${ORG}/${repo}&branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}`).then(async (r) => (r.ok ? (((await r.json()) as { text?: string }).text ?? "") : ""), () => "");

const seeded = Boolean(await kept("es-419_tn", "master", `tn_${BOOK}.tsv`));
if (!seeded) {
  console.log(`verify-proposals-mock: no hay un mock de Door43 con ${BOOK} en ${HOST} (MOCK_PM_ORG=${ORG} MOCK_SEED_BOOK=${BOOK} npm run mock:door43); no se ejecutó.`);
  process.exit(0);
}

// It starts from a team with no draft of its notes yet: on a mock somebody has worked on, that is not so.
if (await kept("es-419_tn", `borrador/${BOOK.toLowerCase()}/notas-ayuda`, `tn_${BOOK}.tsv`)) {
  console.log(`verify-proposals-mock: el mock de ${HOST} ya tiene trabajo sobre ${BOOK} (reinícielo, o MOCK_HOST con otro); no se ejecutó.`);
  process.exit(0);
}

let passed = 0;
async function step(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

const empty = { projectId: BOOK, book: BOOK, lang: "es-419", teams: [], phases: [], people: [], assignments: [] } as unknown as AssignmentsDoc;
const board = applyWorkflowToBoard(empty, shippedWorkflow("fcr-base")!);
const task = board.teams.find((row) => row.id === "armonizar-notas")!;
const listStep = task.steps!.find((row) => row.id === "notas-textos")!;
const needed = stepMinAssignees(listStep);
const openHours = listStep.openHours!;

// The project as it is published, and the subtarea of chapter 1: its body says which task it is of.
const order: WorkOrder = { key: `${BOOK}|${task.id}|c1`, teamId: task.id, teamName: task.name, book: BOOK, resource: "notas", chapter: 1, portionIds: ["c1"], itemIds: [], itemTypes: [], label: `1:1–4 · ${task.name}` };
const inventory: InventoryDoc = { book: BOOK, lang: "es-419", contentOrg: ORG, portions: [{ id: "c1", ref: "1:1-4", chapter: 1, verses: [1, 2, 3, 4], tpl: 1, tps: 1, notas: 1, preguntas: 1, tplItems: [], tpsItems: [], notasItems: [], preguntasItems: [], academia: [], palabras: [] }], articles: [] };
await saveProjectToDcs({ session: ana, org: ORG, lang: "es-419", book: BOOK, assignments: board, inventory });
const issue = await createIssue(dcsConfig(HOST), ORG, "taller", { title: `${BOOK} 1 · ${task.name}`, body: workOrderIssueBody(order), token: "token-ana" } as never);

const ctx: SolverLaunchContext = {
  schema: SOLVER_LAUNCH_SCHEMA, lang: "es-419", pmOrg: ORG, contentOrg: ORG, projectId: BOOK, taskId: task.id, taskName: task.name, book: BOOK, chapter: 1,
  resource: "notas", phaseSlug: "", ref: "1", portionIds: ["c1"], itemIds: [], workOrderKey: "", issueNumber: issue.number, issueUrl: "", username: "ana", stepId: listStep.id,
};
const steps = checkedSteps(ctx, task, DEFAULT_PM_CONFIG);
const list = steps[0]!;
const ours = (resource: string) => task.rules.some((rule) => rule.resource === resource);
const notes = async (who = ana) => (await readTeamHelps({ session: who, ctx, pmConfig: DEFAULT_PM_CONFIG, board, kind: "notas" }))!;
const rowsOf = (text: string) => {
  const [head, ...lines] = text.split("\n");
  const cols = head!.split("\t");
  return lines.filter(Boolean).map((line) => Object.fromEntries(line.split("\t").map((cell, i) => [cols[i]!, cell])) as Record<string, string>);
};

// The list as its screen reads it, and the walk over it: every note, and a stop at the end of each verse.
const screen = await loadChecklist({ session: ana, ctx, kind: "notas", texts: list.texts as never });
const questions = screen.step!.checklist!;
const items: CheckItem[] = withVerseStops(screen.items.map((item) => ({ id: item.id, verseKey: `${item.chapter}:${item.verse}`, text: item.body, linked: Boolean(item.supportRef), ...(item.supportRef ? { article: articlePathOf(item.supportRef) } : {}) })), questions);

const before = await notes();
const long = rowsOf(before.text).filter((r) => r.Note && r.Note.length > 40 && screen.items.some((item) => item.id === r.ID));
const row = long[0]!;
const other = long[1]!;
const proposal: ProposalPayload = { id: "pr-e2e-1", resource: "notas", field: "Note", rowId: row.ID!, where: row.Reference!, before: row.Note!, after: `${row.Note} (cambiado por acuerdo del equipo)` };
// What somebody else writes over the same note, from the note as it still is.
const rival: ProposalPayload = { ...proposal, id: "pr-e2e-rival", after: `${row.Note} (otra versión, de otra persona)` };
// An adjustment its proposer takes, and the version of theirs that comes out of it: what the team ends up agreeing on.
const adjustment: ProposalPayload = { ...proposal, id: "pr-e2e-adj", suggests: proposal.id, after: `${row.Note} (cambiado por acuerdo del equipo, con un ajuste)` };
const agreed: ProposalPayload = { ...proposal, id: "pr-e2e-1b", replaces: proposal.id, accepts: adjustment.id, adjustedBy: "bea", after: adjustment.after! };
/** How many times the notes of the book were written, on any branch. */
const noteWrites = async () => ((await fetch(`${HOST}/__mock/log`).then((r) => r.json())) as { write?: string }[]).filter((entry) => (entry.write ?? "").endsWith(`tn_${BOOK}.tsv`)).length;

/** The questions a version of a note is checked with, as the screen picks them: the step's, asked once per note, that apply to what it says. */
const questionsOfProposal = (view: ProposalView): string[] => {
  if (view.proposal.resource !== "notas") return [];
  const help = screen.items.find((item) => item.id === view.proposal.rowId);
  return questions.filter((q) => (q.per ?? "item") === "item" && asksOf(q, { ...(view.proposal.after !== undefined ? { text: view.proposal.after } : {}), ...(help ? { linked: Boolean(help.supportRef) } : {}) })).map((q) => q.id);
};
const answers = async (who = bea) => (await loadTaskAnswers(who, steps)).flatMap((r) => r.answers);
// A list the team decides together: read as the screen reads it, by agreement of all.
const readAs = (rows: CheckAnswer[]) => proposalsOf(rows, needed, ours, { consensus: true, decides: () => false, questionsOf: questionsOfProposal });
const views = async (who = bea) => readAs(await answers(who));
const viewOf = async (id: string, who = bea) => (await views(who)).find((v) => v.proposal.id === id)!;
/** How the list stands `later` hours from now, with the time the step leaves an agreed note open. */
const standing = async (later = 0) => {
  const rows = await answers();
  const seated = await stepSeated({ session: ana, pmOrg: ORG, issueNumber: issue.number, stepId: listStep.id });
  const open = openWindowFor(listStep, seated, Date.now() + later * 3_600_000);
  return summarizeChecklist({ items, questions, answers: withoutWithdrawn(rows), agreement: { people: needed, proposals: readAs(rows), ...(open ? { open } : {}) } });
};
const tallyOf = async (itemId: string, later = 0) => (await standing(later)).items.find((item) => item.itemId === itemId)!;
const now = () => new Date().toISOString();
const say = (who: typeof ana, rows: CheckAnswer[]) => appendCheckAnswers(who, list.target, list.key, rows);
const name = (who: typeof ana) => (who as unknown as { username: string }).username;
/** The questions that apply to an item, each with where it is answered. */
const rowsAsked = (itemId: string) => questionsFor(items.find((item) => item.id === itemId)!, items, questions).map(({ question, answerItemId }) => ({ questionId: question.id, answerItemId }));
/** «Estoy de acuerdo» on a note with a proposal: what the screen writes then. */
const agreeOn = async (who: typeof ana, itemId: string) => {
  const rows = await answers(who);
  const head = readAs(rows).find((v) => v.itemId === itemId && v.proposal.resource === "notas" && v.state === "open" && !v.adjusts)!;
  const situation = noteSituation({ me: name(who), itemId, stepRows: rowsAsked(itemId), answers: rows, options: [head] });
  assert.ok(situation.kind === "proposal" || situation.kind === "ownProposal", `lo que se le muestra es la propuesta (${situation.kind})`);
  await say(who, agreementRows({ me: name(who), at: now(), situation, stepRows: rowsAsked(itemId), proposalQuestions: questionsOfProposal(head) }));
};
const propose = (who: typeof ana, itemId: string, payload: ProposalPayload, reason: string) =>
  say(who, [proposalAnswer({ itemId, questionId: questions[0]!.id, by: name(who), at: now(), reason, proposal: payload })]);

await step("la tarea tiene una sola lista, compartida y sin paso de acuerdo aparte; sus respuestas se guardan con las notas, bajo la subtarea y el paso", async () => {
  assert.deepEqual(task.steps!.map((s) => s.id), [listStep.id]);
  assert.deepEqual([listStep.closing, listStep.claimMode, needed], ["checklist", "pool", 3]);
  assert.deepEqual(steps.map((s) => s.key), [`${BOOK}.${issue.number}.${listStep.id}`]);
  assert.deepEqual(list.texts, ["tpl", "tps"], "cada nota frente a los dos textos");
  assert.ok(list.target.owner === ORG && list.target.repo);
  assert.ok(ours("notas") && !ours("tps"), "las notas son de este equipo; el texto no");
  assert.equal(before.branch, undefined, "el equipo todavía no tiene borrador de las notas: se leen las publicadas");
  for (const who of [ana, bea, carla, dina]) await takeStepSeat({ session: who, pmOrg: ORG, issueNumber: issue.number, steps: task.steps!, step: listStep });
  assert.deepEqual(await stepSeated({ session: ana, pmOrg: ORG, issueNumber: issue.number, stepId: listStep.id }), ["ana", "bea", "carla", "dina"]);
});

await step("una persona propone un cambio a una nota: queda por acordar, y la nota no cambia", async () => {
  await propose(ana, row.ID!, proposal, "No coincide con el texto");
  await agreeOn(ana, row.ID!);
  const view = await viewOf(proposal.id);
  assert.equal(view.state, "open");
  assert.deepEqual(view.inFavour, ["ana"], "quien la propuso, que la revisó con las preguntas del paso");
  assert.equal(view.proposal.after, proposal.after);
  assert.equal((await notes()).text, before.text, "nada cambia al proponer");
});

await step("lo que otra persona escribe sobre la misma nota no compite: es un ajuste, que quien propuso acepta o no", async () => {
  await propose(carla, row.ID!, { ...rival, suggests: proposal.id }, "No coincide con el otro texto");
  const adjustment = await viewOf(rival.id);
  assert.deepEqual([adjustment.adjusts, adjustment.adjustment], [proposal.id, "pending"]);
  // Both were written from the note as the team has it.
  const words = await readProposedWords({ session: ana, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposals: [proposal, rival] });
  assert.deepEqual([proposalFit(proposal, words[proposalWords(proposal)]!), proposalFit(rival, words[proposalWords(rival)]!)], ["fits", "fits"]);
  await say(ana, [adjustmentDeclined(rival.id, "ana", now())]);
  assert.deepEqual([(await viewOf(rival.id)).adjustment, (await viewOf(proposal.id)).state], ["declined", "open"]);
});

await step("el ajuste que sí acepta pasa a ser una nueva versión de su propuesta, que se revisa de nuevo", async () => {
  await propose(bea, row.ID!, adjustment, "Falta algo");
  // «Aceptar el ajuste»: the proposer writes their next version with its words, saying whose they were.
  await propose(ana, row.ID!, agreed, "Falta algo");
  await agreeOn(ana, row.ID!);
  const [was, taken, is] = [await viewOf(proposal.id), await viewOf(adjustment.id), await viewOf(agreed.id)];
  assert.deepEqual([was.state, taken.adjustment, taken.state], ["replaced", "accepted", "replaced"]);
  assert.deepEqual([is.state, is.inFavour, is.proposal.after], ["open", ["ana"], adjustment.after], "lo apoyado antes no vale para el texto nuevo");
});

await step("con una persona más no basta; con la segunda que no la propuso queda acordada, todavía sin escribir", async () => {
  await agreeOn(bea, row.ID!);
  const two = await viewOf(agreed.id);
  assert.deepEqual([two.state, two.inFavour], ["open", ["ana", "bea"]]);
  await agreeOn(carla, row.ID!);
  const view = await viewOf(agreed.id);
  assert.deepEqual([view.state, view.inFavour, view.against], ["agreed", ["ana", "bea", "carla"], []]);
  assert.equal(proposalsSettled([view]), false, "acordada no es hecha");
  assert.equal((await notes()).text, before.text, "se escribe al cerrar la lista");
});

await step(`acordada, la nota queda abierta ${openHours} horas para quien falta opinar, y después se cierra`, async () => {
  const view = await viewOf(agreed.id);
  // What the proposal settles: the questions it is checked with. The others of the note wait for their own answers.
  const asked = questionsOfProposal(view);
  const open = await tallyOf(row.ID!);
  assert.ok(asked.length && asked.every((q) => open.slots![q]!.settled && open.slots![q]!.openUntil), "decidida y todavía abierta: Dina no ha opinado");
  assert.equal(Date.parse(open.openUntil!) - Date.parse(view.agreedAt!), openHours * 3_600_000, "el plazo corre desde que se acordó");
  const later = await tallyOf(row.ID!, openHours + 1);
  assert.ok(asked.every((q) => !later.slots![q]!.openUntil));
});

// What the team does not maintain: the text. Agreed on in the same list, it is asked of whoever refined it. Each is
// proposed from a note of its verse, and not from the note with a change of its own: there the two are taken as
// options of one item, and agreeing on the text drops the note's change (#175).
const noteAt = (verse: number) => screen.items.find((item) => item.verse === verse && item.id !== row.ID && item.id !== other.ID)!.id;
const theirs: ProposalPayload = { id: "pr-e2e-tps", resource: "tps", where: "1:2", before: "con la esperanza de la vida eterna", after: "con la esperanza segura de la vida eterna" };
const alsoTheirs: ProposalPayload = { id: "pr-e2e-tps-2", resource: "tps", where: "1:3", before: "a su debido tiempo", after: "en el momento que él había decidido" };

await step("un cambio al texto, que mantiene otro equipo, se acuerda en la misma lista con el apoyo de dos personas más", async () => {
  for (const [payload, itemId] of [[theirs, noteAt(2)], [alsoTheirs, noteAt(3)]] as const) {
    await propose(ana, itemId, payload, "El texto dice menos que la nota");
    await say(bea, [proposalSaying(payload.id, "bea", now(), true)]);
    assert.equal((await viewOf(payload.id)).state, "open");
    await say(carla, [proposalSaying(payload.id, "carla", now(), true)]);
    assert.equal((await viewOf(payload.id)).state, "agreed");
  }
  assert.equal((await viewOf(agreed.id)).state, "agreed", "el cambio acordado de la otra nota sigue acordado");
});

await step("si otras dicen «No del todo», no gana nadie: queda por conversar, y quien la propuso puede retirarla", async () => {
  const unwanted: ProposalPayload = { id: "pr-e2e-no", resource: "notas", field: "Note", rowId: other.ID!, where: other.Reference!, before: other.Note!, after: `${other.Note} (un cambio que el equipo no quiere)` };
  await propose(carla, other.ID!, unwanted, "");
  await agreeOn(carla, other.ID!);
  const point = questionsOfProposal(await viewOf(unwanted.id))[0]!;
  for (const who of [ana, bea]) {
    const why = "Así dice más que el texto";
    await say(who, [itemSaying(other.ID!, name(who), now(), why), proposalMark(unwanted.id, point, name(who), now(), "no", why)]);
  }
  const disputed = await viewOf(unwanted.id);
  assert.deepEqual([disputed.state, disputed.inFavour, disputed.noBy], ["open", ["carla"], ["ana", "bea"]]);
  assert.ok(disputed.disputedSince);
  assert.equal(proposalsSettled([disputed]), false);
  await say(carla, [proposalSaying(unwanted.id, "carla", now(), false)]);
  assert.equal((await viewOf(unwanted.id)).state, "withdrawn");
});

await step("la lista no se cierra mientras falte algo; revisada entera por tres, se puede cerrar cuando pasa el plazo", async () => {
  assert.equal((await standing(openHours + 1)).allSettled, false, "faltan las demás notas");
  for (const who of [ana, bea, carla]) {
    // Everything this person has not spoken of yet, said right: what a proposal decided is not asked again.
    const rows = (await standing()).items.flatMap((item) =>
      rowsAsked(item.itemId).filter((r) => !item.slots![r.questionId]!.decided && !item.slots![r.questionId]!.voices.includes(name(who))),
    );
    await say(who, rows.map((r) => ({ itemId: r.answerItemId, questionId: r.questionId, value: "yes" as const, by: name(who), at: now() })));
  }
  const open = await standing();
  assert.deepEqual([open.allSettled, open.complete], [true, false], `sin decidir: ${open.items.filter((i) => i.state !== "ok").map((i) => i.itemId).join(", ")}`);
  assert.ok(open.closesAt, "dice hasta cuándo");
  assert.equal((await standing(openHours + 1)).complete, true);
});

const plan = async () => (await loadAssignmentsFromDcs(carla, ORG, "es-419", BOOK, ORG))!;
const numberOf = (sentAs: string) => Number(sentAs.replace("#", ""));

await step("al cerrar la lista se lleva a cabo lo acordado y el paso queda hecho: la nota se escribe en el borrador del equipo, solo ella", async () => {
  // What «Cerrar el paso» does once touched: each agreed proposal carried out and said done, then the step. The screen
  // offers it once the open hours are over, or everybody seated has spoken; nothing written here depends on the time, so they are not waited out.
  for (const view of (await views()).filter((v) => v.state === "agreed")) {
    if (ours(view.proposal.resource)) {
      await applyProposal({ session: bea, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: view.proposal });
      await say(bea, [proposalDone(view.proposal.id, "bea", now())]);
    } else {
      const sentAs = await sendProposal({ session: bea, ctx, board, task, view });
      await say(bea, [proposalDone(view.proposal.id, "bea", now(), sentAs)]);
    }
  }
  assert.equal(await completeStepFromTool({ session: bea, pmOrg: ORG, issueNumber: issue.number, stepId: listStep.id }), true);
  const after = await notes();
  assert.ok(after.branch, "ahora el equipo tiene borrador de sus notas");
  const [was, is] = [rowsOf(before.text), rowsOf(after.text)];
  assert.equal(is.length, was.length);
  assert.deepEqual(is.filter((r, i) => JSON.stringify(r) !== JSON.stringify(was[i])).map((r) => [r.ID, r.Note]), [[row.ID, agreed.after]]);
  assert.equal(await kept(list.target.repo, "master", `tn_${BOOK}.tsv`), before.text, "lo publicado no se toca");
  // The adjustment that was taken is left out: it shows as open again once the version that took it is written (#176).
  const all = (await views(ana)).filter((v) => v.proposal.id !== adjustment.id);
  assert.deepEqual(all.map((v) => [v.proposal.id, v.state]), [[proposal.id, "replaced"], [rival.id, "rejected"], [agreed.id, "applied"],[theirs.id, "sent"], [alsoTheirs.id, "sent"], ["pr-e2e-no", "withdrawn"]]);
  assert.equal(proposalsSettled(all), true);
  assert.ok(isStepDone(parseTaskProgressMarker((await getPmIssue(ana, ORG, issue.number)).body), listStep.id));
});

await step("lo del texto se le pidió a su equipo: una subtarea de corrección por cambio, con la propuesta dicha en su conversación, y las dos en el plan", async () => {
  const [first, second] = [await viewOf(theirs.id), await viewOf(alsoTheirs.id)];
  assert.notEqual(first!.sentAs, second!.sentAs, "cada una es su subtarea");
  const made = await getPmIssue(ana, ORG, numberOf(first!.sentAs!));
  assert.equal(issueTaskId(made), ownerTaskOf("tps", board, task)!.id, "en la tarea que mantiene ese texto");
  assert.equal(made.state, "open");
  assert.match(made.title, /1:2/, "nombrada por el versículo del que habla");
  const said = (await listIssueComments(dcsConfig(HOST), ORG, "taller", made.number, "token-ana")).map((comment) => comment.body ?? "").join("\n");
  assert.ok(said.includes(theirs.after!) && said.includes(theirs.before!) && said.includes("@ana"), "la versión nueva, la de ahora y quién la propuso");
  const extra = (await plan()).settings?.extraWork ?? [];
  assert.deepEqual(extra.map((work) => [work.taskId, work.ref, work.portionId, work.askedBy, work.askedIn]), ["1:2", "1:3"].map((ref) => [issueTaskId(made), ref, "c1", "ana", issue.number]));
  // Somebody else, whose screen still shows it as agreed and not asked.
  assert.equal(await sendProposal({ session: carla, ctx, board, task, view: { ...second!, state: "agreed" } }), second!.sentAs, "ya pedida: se dice cuál es");
  assert.equal(((await plan()).settings?.extraWork ?? []).length, 2);
  assert.equal((await listIssueComments(dcsConfig(HOST), ORG, "taller", numberOf(second!.sentAs!), "token-ana")).length, 1, "y no se le dice dos veces a quien la corrige");
});

// From here on, the writing of a proposal itself, which other screens use too: what it refuses and repeats.
await step("al escribir, una versión hecha de la nota como estaba ya no pasa encima: se rechaza diciendo cómo quedó", async () => {
  const drafted = await notes();
  const written = await noteWrites();
  const refused = await applyProposal({ session: carla, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: rival }).then(() => null, (err: unknown) => err);
  assert.ok(refused instanceof HelpChangedError, "no se aplica: la nota cambió desde que se propuso");
  assert.equal(refused.current, agreed.after, "y dice lo que la nota dice ahora, para escribir la propuesta de nuevo");
  assert.equal((await notes()).text, drafted.text, "la nota conserva el cambio acordado");
  assert.equal(await noteWrites(), written, "no se escribió nada");
  // Read beforehand, it is told the same way: the version no longer fits.
  const words = await readProposedWords({ session: ana, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposals: [rival] });
  assert.equal(proposalFit(rival, words[proposalWords(rival)]!), "changed");
});

await step("la que ya está escrita, aplicada otra vez (no se pudo anotar que estaba hecha), ni escribe ni se rechaza", async () => {
  const written = await noteWrites();
  await applyProposal({ session: ana, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: agreed });
  assert.equal(await noteWrites(), written);
});

await step("otra nota escrita después va al mismo borrador, sin perder la primera", async () => {
  const drafted = await notes();
  await applyProposal({ session: ana, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: { id: "pr-e2e-2", resource: "notas", field: "Note", rowId: other.ID!, where: other.Reference!, before: other.Note!, after: "Otra nota, entera." } });
  const after = await notes(bea);
  assert.equal(after.branch, drafted.branch);
  const byId = new Map(rowsOf(after.text).map((r) => [r.ID, r.Note]));
  assert.equal(byId.get(other.ID!), "Otra nota, entera.");
  assert.equal(byId.get(row.ID!), agreed.after);
});

await step("al escribir, una versión hecha de la nota como está ahora sí pasa, y conserva el cambio anterior", async () => {
  const current = (await readProposedWords({ session: carla, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposals: [rival] }))[proposalWords(rival)]!;
  const again = { ...rival, id: "pr-e2e-rival-2", before: current, after: `${current} (y lo que pedía la otra persona)` };
  await applyProposal({ session: ana, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: again });
  const note = rowsOf((await notes()).text).find((r) => r.ID === row.ID)!.Note!;
  assert.equal(note, again.after);
  assert.ok(note.includes("(cambiado por acuerdo del equipo, con un ajuste)") && note.includes("(y lo que pedía la otra persona)"), "lo de las dos personas");
});

await step("al escribir, una nota que faltaba se agrega a las notas del equipo en su versículo, y aplicada otra vez no se repite", async () => {
  const was = rowsOf((await notes()).text);
  const fresh = { id: "pr-e2e-new", resource: "notas", field: "Note", rowId: "zz9z", where: row.Reference!, after: "Una nota que faltaba en este versículo.", add: true as const, fields: { Quote: "δοῦλος", Occurrence: "1" }, about: "siervo" };
  assert.ok(!was.some((r) => r.ID === fresh.rowId));
  await applyProposal({ session: ana, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: fresh });
  const now = rowsOf((await notes(bea)).text);
  assert.equal(now.length, was.length + 1);
  const at = now.findIndex((r) => r.ID === fresh.rowId);
  assert.deepEqual([now[at]!.Reference, now[at]!.Note, now[at]!.Quote, now[at]!.Occurrence], [row.Reference, fresh.after, "δοῦλος", "1"], "con las palabras del original que se marcaron");
  assert.equal(now[at - 1]!.Reference, row.Reference, "tras las notas de ese versículo");
  assert.notEqual(now[at + 1]?.Reference, row.Reference, "y antes de las del siguiente");
  const written = await noteWrites();
  await applyProposal({ session: bea, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: fresh });
  assert.equal(await noteWrites(), written, "ya estaba: no se escribe otra vez");
  assert.equal(rowsOf((await notes()).text).filter((r) => r.ID === fresh.rowId).length, 1);
  assert.equal(await kept(list.target.repo, "master", `tn_${BOOK}.tsv`), before.text, "lo publicado no se toca");
});

await step("dos personas aplican a la vez dos versiones de una nota: se escribe una sola, y a la otra se le dice que la nota cambió", async () => {
  const third = rowsOf((await notes()).text).filter((r) => r.Note && r.Note.length > 40 && r.Reference !== "front:intro" && r.ID !== row.ID && r.ID !== other.ID)[1]!;
  const version = (id: string, text: string) => ({ id, resource: "notas", field: "Note", rowId: third.ID!, where: third.Reference!, before: third.Note!, after: text });
  const [one, two] = [version("pr-e2e-a", `${third.Note} (versión de Ana)`), version("pr-e2e-b", `${third.Note} (versión de Bea)`)];
  const ended = await Promise.allSettled([applyProposal({ session: ana, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: one }), applyProposal({ session: bea, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: two })]);
  assert.deepEqual(ended.map((end) => end.status).sort(), ["fulfilled", "rejected"]);
  const won = ended[0]!.status === "fulfilled" ? one : two;
  const lost = ended.find((end) => end.status === "rejected") as PromiseRejectedResult;
  assert.ok(lost.reason instanceof HelpChangedError);
  assert.equal(lost.reason.current, won.after);
  assert.equal(rowsOf((await notes()).text).find((r) => r.ID === third.ID)!.Note, won.after);
});

await step("una propuesta para una nota que el equipo ya no tiene no se da por aplicada", async () => {
  const written = await noteWrites();
  const gone = await applyProposal({ session: ana, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: { id: "pr-e2e-gone", resource: "notas", field: "Note", rowId: "zzzz", where: "1:1", before: "Una nota que no está.", after: "Otra." } }).then(() => null, (err: unknown) => err);
  assert.ok(gone instanceof Error && !(gone instanceof HelpChangedError), "falla, y no como una nota que cambió");
  assert.equal(await noteWrites(), written);
});

await step("la nueva versión de un artículo se escribe en el borrador de los artículos, y la siguiente sobre ella", async () => {
  const article = { id: "pr-e2e-3", resource: "academia", path: "translate/prueba-e2e/01.md", where: "prueba-e2e" };
  const published = "# Metáfora\n\nComo está publicado.\n";
  // Not one of the articles the mock seeds: the team's published one is put there first.
  await createOrUpdateContents(dcsConfig(HOST), ORG, "es-419_ta", article.path, { content: published, message: "seed", branch: "master", token: "token-ana" } as never);
  await applyProposal({ session: bea, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: { ...article, before: published, after: "# Metáfora\n\nPrimera versión acordada.\n" } });
  await applyProposal({ session: ana, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: { ...article, id: "pr-e2e-4", before: "# Metáfora\n\nPrimera versión acordada.\n", after: "# Metáfora\n\nSegunda versión acordada.\n" } });
  const log = (await fetch(`${HOST}/__mock/log`).then((r) => r.json())) as { write?: string }[];
  const writes = log.map((entry) => entry.write ?? "").filter((write) => write.endsWith(article.path) && !write.includes("@master:"));
  assert.equal(writes.length, 2, "las dos versiones, en el borrador");
  const branch = /@(.+):/.exec(writes[1]!)![1]!;
  assert.equal(await kept("es-419_ta", branch, article.path), "# Metáfora\n\nSegunda versión acordada.\n");
  assert.equal(await kept("es-419_ta", "master", article.path), published, "lo publicado no se toca");
  // A third one, written from the article as published: the draft says something else by now.
  const late = await applyProposal({ session: carla, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: { ...article, id: "pr-e2e-5", before: published, after: "# Metáfora\n\nEscrita de lo publicado.\n" } }).then(() => null, (err: unknown) => err);
  assert.ok(late instanceof HelpChangedError, "no se escribe encima de la segunda");
  assert.equal(await kept("es-419_ta", branch, article.path), "# Metáfora\n\nSegunda versión acordada.\n");
});

await step("una nota dividida en dos: la que estaba queda con su parte y la otra se agrega a su lado, las dos de una vez o ninguna", async () => {
  const was = rowsOf((await notes()).text);
  const whole = was.filter((r) => r.Note && r.Note.length > 40 && r.Reference !== "front:intro" && r.ID !== row.ID && r.ID !== other.ID)[5]!;
  const parted = { id: "pr-e2e-split", resource: "notas", field: "Note", rowId: whole.ID!, where: whole.Reference!, before: whole.Note!, after: "La primera mitad de la nota.", split: { rowId: "zz8y", after: "La otra mitad, que es de otras palabras.", fields: { Quote: "Θεοῦ", Occurrence: "1" }, about: "de Dios" } };
  const written = await noteWrites();
  // Written from words the note no longer has: neither half is written.
  const stale = await applyProposal({ session: ana, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: { ...parted, id: "pr-e2e-split-0", before: "Lo que la nota no dice." } }).then(() => null, (err: unknown) => err);
  assert.ok(stale instanceof HelpChangedError);
  assert.equal(await noteWrites(), written, "ni la que queda ni la nueva");
  await applyProposal({ session: ana, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: parted });
  assert.equal(await noteWrites(), written + 1, "las dos en una sola escritura");
  const now = rowsOf((await notes(bea)).text);
  assert.equal(now.length, was.length + 1);
  const at = now.findIndex((r) => r.ID === whole.ID);
  assert.deepEqual([now[at]!.Note, now[at]!.Quote, now[at]!.Occurrence], [parted.after, whole.Quote, whole.Occurrence], "la que estaba, con su parte y su cita");
  assert.deepEqual([now[at + 1]!.ID, now[at + 1]!.Reference, now[at + 1]!.Note, now[at + 1]!.Quote, now[at + 1]!.Occurrence], [parted.split.rowId, whole.Reference, parted.split.after, "Θεοῦ", "1"], "la nueva a su lado, con las palabras que explica");
  await applyProposal({ session: bea, ctx, pmConfig: DEFAULT_PM_CONFIG, board, proposal: parted });
  assert.equal(await noteWrites(), written + 1, "aplicada otra vez, no escribe nada");
  assert.equal(await kept(list.target.repo, "master", `tn_${BOOK}.tsv`), before.text, "lo publicado no se toca");
});

// Back to the list that was closed: its subtask is handed in from «Mis tareas».
await step("cerrado su último paso, la subtarea se entrega («Entregar»): queda cerrada, con una marca de cómo dejó las notas", async () => {
  const finished = await getPmIssue(bea, ORG, issue.number);
  assert.equal(finished.state, "open", "cerrar la lista no la entrega");
  await handInSubtask({ session: bea, pmOrg: ORG, lang: "es-419", contentOrg: ORG, board: await plan(), issue: finished, nextBook: false });
  assert.equal((await getPmIssue(ana, ORG, issue.number)).state, "closed");
  const tags = (await fetch(`${HOST}/api/v1/repos/${ORG}/${list.target.repo}/tags`, { headers: { Authorization: "token token-ana" } }).then((r) => r.json())) as { name: string }[];
  assert.ok(tags.some((tag) => tag.name === archiveRefName(BOOK, issue.number)), "el borrador de las notas, como quedó");
});

console.log(`\nverify-proposals-mock: ${passed} checks passed.`);
process.exit(0);
