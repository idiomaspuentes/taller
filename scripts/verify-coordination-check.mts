import assert from "node:assert/strict";
import { checkCoordination } from "../push-worker/src/coordinationCheck";
import type { Door43 } from "../push-worker/src/sistema";
import type { CoordinationWatch } from "../src/domain/coordination";
import { textFingerprint } from "../src/domain/reviewRound";
import { tryParseUsj, verseTextsFromUsj } from "../src/domain/usfmAst";
import { groupDraftBranchNames, bookOnlyBranchName } from "../src/domain/portionPr";
import { encodeTaskProgressMarker, emptyTaskProgress } from "../src/domain/taskProgress";
import { scopeLabelName } from "../src/domain/scope";

const usfm = String.raw`\id TIT
\c 1
\p
\v 1 \zaln-s |x-strong="G39720"\*\w Pablo|x-occurrence="1"\w*\zaln-e\*, siervo de Dios.
\v 2 La esperanza
\q1 de la vida eterna.
\v 3 A su tiempo.
\v 4 A Tito\f + \ft Un nombre.\f* con amor.
\v 5 Por esta \add razón\add*.
\s1 Título
\p
\v 6 Pablo.
\c 2
\p
\v 1 Otra cosa.`;
const doc = tryParseUsj(usfm);
assert.ok(doc);
const verses = verseTextsFromUsj(doc, { chapter: 1, from: 1, to: 9 })!;
assert.equal(verses[1]?.trim(), "Pablo, siervo de Dios.");
const hour = 3600000;
const now = Date.parse("2026-12-14T12:00:00Z");
const org = "es-419_gl", project = "pastorales-r1", book = "TIT";
const source = "TPL-primera", task = "revision", step = "paso";
const branches = [...groupDraftBranchNames(book, source), bookOnlyBranchName(book)];
const point = (id: string, verse = 1) => ({ id, chapter: 1, verse, hash: textFingerprint(verses[verse]!), at: now - hour });
const vote = (id: string, reviewer = "ana", status = "revise", verse = 1, hours = 72) => ({
  itemId: id, ref: { start: { chapter: 1, verse } }, sessionId: "242", stageId: "afinacion",
  reviewer, status, timestamp: new Date(now - hours * hour).toISOString(), textHash: point(id, verse).hash,
});
const body = (doneStepIds = ["antes"], assignees = ["ana", "bea"]) =>
  "<!-- gateway-work-order " + JSON.stringify({ schema: "gateway-work-order-1", key: "test", book, teamId: task, resource: "tpl" }) + " -->\n" +
  encodeTaskProgressMarker({ ...emptyTaskProgress(), doneStepIds, steps: { [step]: { assignees, approvals: [] } } });

function fixture(branch = branches[0]!) {
  const watch: CoordinationWatch = {
    org, project, issue: 242, book, task, step, scope: "", lang: "pt",
    draft: { owner: org, repo: "es-419_texto", branch, filepath: "57-TIT.usfm" },
    points: [point("abcd")],
  };
  const issue = { state: "open", body: body(), milestone: { title: project },
    labels: ["pm/libro:TIT", "pm/tarea:revision", "pm/recurso:tpl", "pm/cap:1"].map(name => ({ name })) };
  const board = { projectId: project, book: project, books: ["1TI", book], lang: "es-419", pmOrg: org, contentOrg: org,
    tasks: [
      { id: source, rules: [{ resource: "tpl" }], phaseId: "draft" },
      { id: "otra", rules: [], phaseId: "revision", orgTeamName: "Equipo" },
      { id: task, phaseId: "revision", rules: [{ resource: "tpl" }], steps: [{ id: "antes" }, { id: step, openHours: 72, minAgree: 2, minIndependent: 2 }] },
    ] };
  const config = { resourceRepos: { tpl: "{lang}_texto" }, levels: { outside: "habilitada" },
    coordinators: { Equipo: ["Eva"] }, teamLevels: { Equipo: { ana: "habilitada", bea: "habilitada", carla: "oyente" } } };
  const files: Record<string, unknown> = { ana: { book, decisions: [vote("abcd")] } };
  const mock = { usfm, files, issue, board, watch, config, count: 0, partial: false };
  const content = (data: unknown) => Response.json({ type: "file", content: Buffer.from(typeof data === "string" ? data : JSON.stringify(data)).toString("base64") });
  const d: Door43 = { host: "https://mock.invalid", token: "mock", fetch: async (input, init) => {
    assert.equal(init?.method ?? "GET", "GET");
    assert.equal(new Headers(init?.headers).get("authorization"), "token mock");
    assert.ok(++mock.count <= 30);
    const url = new URL(input);
    const path = url.pathname.replace("/api/v1/repos/" + org + "/", "");
    if (path === "taller/issues/242") return Response.json(issue);
    if (path === "taller/contents/es-419/" + project + "/assignments.json") return content(board);
    if (path === "taller/contents/config.json") return content(config);
    assert.equal(url.searchParams.get("ref"), branch);
    const root = "es-419_texto/contents/";
    if (path === root + "57-TIT.usfm") return content(mock.usfm);
    const dir = root + "checkings/decisions";
    const entries = Object.keys(files).map(login => ({ type: "file", name: "TIT." + login + ".decisions.json" }));
    if (path === dir) return Response.json([...entries, { type: "file", name: "JUD.ana.decisions.json" }],
      mock.partial ? { headers: { Link: '<page2>; rel="next"' } } : {});
    const login = Object.keys(files).find(key => path === dir + "/TIT." + key + ".decisions.json");
    assert.ok(login, path);
    return files[login] === null ? new Response(null, { status: 404 }) : content(files[login]);
  } };
  return Object.assign(mock, { run: () => checkCoordination(d, watch, now) });
}

for (const branch of branches) {
  const f = fixture(branch);
  Object.assign(f.watch, { who: ["outside"] });
  assert.deepEqual(await f.run(), { who: ["eva", "ana", "bea"], due: [{ ...point("abcd"), at: now }], future: [] });
}
{
  const f = fixture();
  f.watch.points = [1, 2, 3, 4, 5, 6].map(n => point("note" + n, n));
  f.files.ana = { book, decisions: f.watch.points.map(p => vote(p.id, "ana", "revise", p.verse)) };
  assert.deepEqual((await f.run()).due, f.watch.points.map(p => ({ ...p, at: now })));
}
console.log("OK: real draft names, aligned USFM, poetry, notes, headings, team and exact deadline");

{
  const f = fixture();
  f.watch.points = [point("abcd"), point("abcd"), point("w:poem", 2), point("later", 3), point("old"), point("done"), point("marked")];
  f.files.ana = { book, decisions: [
    vote("abcd"), vote("w:poem", "ana", "rejected", 2), vote("later", "ana", "revise", 3, 96),
    vote("later", "ana", "revise", 3, 2), vote("old"), vote("done"), vote("marked"),
    { ...vote("coord:abcd", "ana", "approved"), textHash: "deadbeef" }, vote("coord:marked", "ana", "approved"),
    vote("old", "ana", "approved", 1, 1),
  ] };
  f.files.eva = { book, decisions: [{ ...vote("done", "eva", "approved", 1, 4), final: true }] };
  const result = await f.run();
  assert.deepEqual(result.due.map(p => p.id), ["abcd", "w:poem"]);
  assert.deepEqual(result.future, [{ ...point("later", 3), at: now + 70 * hour }]);
}
console.log("OK: poetry, duplicate, latest answer, final decision and marks per hash");

for (const [seats, words, expected] of [
  [["ana"], "Pablo", 0],
  [["ana", "bea"], "Saulo", 0],
  [["ana"], "Saulo", 1],
  [[], "Saulo", 0],
] as const) {
  const f = fixture();
  f.issue.body = body(["antes"], [...seats]);
  f.files.ana = { book, decisions: [vote("abcd", "ana", "approved")] };
  f.files.bea = { book, decisions: [{ ...vote("abcd", "bea", "approved"), textHash: "deadbeef", selectedText: { text: words } }] };
  assert.equal((await f.run()).due.length, expected);
}
{
  const f = fixture();
  f.issue.body = body(["antes"], ["ana", "carla"]);
  f.files.ana = { book, decisions: [vote("abcd", "ana", "approved")] };
  f.files.carla = { book, decisions: [vote("abcd", "carla", "approved")] };
  assert.equal((await f.run()).due.length, 1);
}
{
  const f = fixture();
  f.board.tasks[2]!.steps![1]!.openHours = 96;
  assert.deepEqual((await f.run()).future, [{ ...point("abcd"), at: now + 24 * hour }]);
}
console.log("OK: standing approvals, seats, level, minimum and changed window");

type Fixture = ReturnType<typeof fixture>;
const invalid: Record<string, (f: Fixture) => void> = {
  closed: f => f.issue.state = "closed",
  scope: f => f.issue.labels.push({ name: scopeLabelName("other") }),
  milestone: f => f.issue.milestone.title = book,
  project: f => f.board.projectId = "otro",
  book: f => f.board.books = ["1TI"],
  owner: f => f.watch.draft.owner = "other",
  repo: f => f.watch.draft.repo = "es-419_glt",
  filepath: f => f.watch.draft.filepath = "58-PHM.usfm",
  branch: f => f.watch.draft.branch = "borrador/tit/revision",
  task: f => f.watch.task = source,
  label: f => f.issue.labels[1]!.name = "pm/tarea:otra",
  locked: f => f.issue.body = body([]),
  done: f => f.issue.body = body(["antes", step]),
  changed: f => f.usfm = usfm.replace("siervo", "servidor"),
  session: f => f.files.ana = { book, decisions: [{ ...vote("abcd"), sessionId: "999" }] },
  reference: f => f.files.ana = { book, decisions: [{ ...vote("abcd"), ref: { start: { chapter: 2, verse: 1 } } }] },
  withdrawn: f => f.files.ana = { book, decisions: [] },
};
for (const [why, change] of Object.entries(invalid)) {
  const f = fixture();
  change(f);
  const { due, future } = await f.run();
  assert.deepEqual([...due, ...future], [], why);
}
console.log("OK: stale watches and mismatched project, issue, step, draft or answer");

for (const broken of [null, "{", { book, decisions: [{ ...vote("abcd"), ref: undefined }] }, { book: "JUD", decisions: [] }, { book }, { book, decisions: [{}] }]) {
  const f = fixture();
  f.files.bea = broken;
  await assert.rejects(f.run(), /Incomplete|JSON/);
}
{
  const f = fixture();
  f.partial = true;
  await assert.rejects(f.run(), /Incomplete/);
}
for (const total of [25, 26]) {
  const f = fixture();
  for (let i = 1; i < total; i++) f.files["user" + i] = { book, decisions: [] };
  if (total === 25) {
    assert.equal((await f.run()).due.length, 1);
    assert.equal(f.count, 30);
  } else {
    await assert.rejects(f.run(), /Too many/);
    assert.equal(f.count, 5);
  }
}
console.log("OK: incomplete decisions trigger retries, at most 30 reads");
