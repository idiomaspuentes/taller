// A subtarea of an article of Palabras or Academia on the mock, to open its editor and its peer review in the browser
// (#77, #67). Needs the mock seeded with a book and its articles:
//   MOCK_PM_ORG=es-419_gl MOCK_SEED_BOOK=EST npm run mock:door43
// From a dev tab of the app (http://localhost:<port>/):
//   await import("/scripts/mock-door43/articles-setup.js?v=" + Date.now());
//   await window.__article("palabras")            // Ana's subtarea, not started: the URL of her editor
//   await window.__article("academia", { review: true }) // Ana's draft with one paragraph changed, in review: the URL for Bea
//   window.__as("bea"); location.reload()         // whose session the tab has
// Every call publishes the same plan again, whose passage cites the first article of each: a call does not undo another.
// Another port or book: set `window.__mockHost` («http://localhost:8797») or `window.__mockBook` («TIT») before loading.
const HOST = window.__mockHost ?? "http://localhost:8787";
const ORG = "es-419_gl";
const BOOK = window.__mockBook ?? "EST";
const SCOPES = ["read:user", "read:organization", "write:repository", "write:issue", "write:organization", "read:notification", "write:notification"];
const PEOPLE = ["ana", "bea", "carla"];
const sessionOf = (user) => ({ host: HOST, username: user, token: `token-${user}`, avatarUrl: "", scopes: SCOPES, scopesVersion: 3, isOwner: false, canManage: user === "ana", teams: [] });

window.__as = (user) => {
  localStorage.setItem("gt-dcs-session", JSON.stringify(sessionOf(user)));
  localStorage.setItem("gt-context", JSON.stringify({ book: BOOK, contentOrg: ORG, host: HOST, lang: "es-419", pmOrg: ORG }));
  localStorage.setItem("gt-context-confirmed", "1");
  localStorage.setItem("taller-workspace", "es");
};

const api = async (user, method, path, body) => {
  const res = await fetch(`${HOST}/api/v1${path}`, { method, headers: { Authorization: `token token-${user}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
};
const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
const unb64 = (s) => decodeURIComponent(escape(atob(s)));

/** The first seeded article of the resource: its id and folder or file, as the inventory has them. */
async function seededArticle(resource) {
  const repo = resource === "academia" ? "es-419_ta" : "es-419_tw";
  const files = await fetch(`${HOST}/__mock/files?repo=${ORG}/${repo}&branch=master`).then((r) => r.json());
  const first = resource === "academia" ? files.map((f) => f.path).find((path) => path.endsWith("/01.md")) : files[0]?.path;
  if (!first) throw new Error(`${repo} has no articles: start the mock with MOCK_SEED_BOOK (and MOCK_SEED_ARTICLES not 0)`);
  if (resource === "academia") {
    const dir = first.replace(/\/01\.md$/, "");
    return { repo, id: dir.split("/").pop(), path: dir, kind: "Translation Academy", file: `${dir}/01.md` };
  }
  const path = first.replace(/\.md$/, "");
  return { repo, id: path.split("/").pop(), path, kind: "Translation Words", file: `${path}.md` };
}

/**
 * Publishes a plan (the FCR process) with one passage that cites the article, the subtarea of the article assigned to
 * Ana, and returns where to open it. `review`: Ana's draft changes the first paragraph of the article, every step
 * before the peer review is done and the review is open: the URL is Bea's.
 */
window.__article = async (resource = "palabras", opts = {}) => {
  const { applyWorkflowToBoard } = await import("/src/domain/workflows.ts");
  const { emptyAssignments, normalizeInventory } = await import("/src/domain/store.ts");
  const { shippedWorkflow } = await import("/src/domain/processes.ts");
  const { saveProjectToDcs } = await import("/src/dcs/persist.ts");
  const { publishWorkOrders } = await import("/src/dcs/issues.ts");
  const { ensurePortionPr } = await import("/src/dcs/portionPr.ts");
  const { upsertTaskProgressInBody } = await import("/src/domain/taskProgress.ts");
  const { buildSolverLaunchContext, resolveSolverLaunchUrl } = await import("/src/domain/solverLaunch.ts");
  const { DEFAULT_SOLVERS_CATALOG, findSolverApp } = await import("/src/domain/solvers.ts");

  const article = await seededArticle(resource);
  // The first article of both, whichever is asked for: the plan is published again by each call, and its inventory
  // must still know the article of the call before.
  const other = await seededArticle(resource === "academia" ? "palabras" : "academia").catch(() => null);
  const cited = [article, ...(other ? [other] : [])];
  const citedIn = (kind) => cited.filter((row) => row.kind === kind).map((row) => ({ id: row.id, firstSeenInBook: true }));
  const plan = applyWorkflowToBoard(emptyAssignments(BOOK, "es-419", ORG, ORG), shippedWorkflow("fcr-base"));
  plan.people = PEOPLE.map((id) => ({ id, name: id, login: id }));
  plan.settings = { ...(plan.settings ?? {}), allowSelfAssign: true };
  for (const task of plan.teams) {
    task.memberIds = [...PEOPLE];
    task.orgTeamName = "Equipo";
  }
  const items = (kind) => [{ id: `${kind}-${BOOK}-01-01`, ref: `${BOOK} 1:1-3`, chapter: 1, portionId: `${BOOK}-01-01`, resource: kind }];
  const inventory = normalizeInventory({
    book: BOOK,
    portions: [{
      id: `${BOOK}-01-01`, ref: `${BOOK} 1:1-3`, chapter: 1, verses: [1, 2, 3], tpl: 1, tps: 1, notas: 1, preguntas: 1,
      tplItems: items("tpl"), tpsItems: items("tps"), notasItems: items("notas"), preguntasItems: items("preguntas"),
      academia: citedIn("Translation Academy"),
      palabras: citedIn("Translation Words"),
    }],
    articles: cited.map((row) => ({ id: row.id, kind: row.kind, path: row.path, status: "english", title: row.id })),
  });
  await saveProjectToDcs({ session: sessionOf("ana"), org: ORG, lang: "es-419", book: BOOK, assignments: plan, inventory });

  // The translation task of the resource: the first of the plan that works on it.
  const firstPhase = [...plan.phases].sort((a, b) => a.order - b.order)[0].id;
  const task = plan.teams.find((t) => t.phaseId === firstPhase && t.rules.some((rule) => rule.resource === resource));
  const { issues } = await publishWorkOrders({ session: sessionOf("ana"), org: ORG, board: plan, inventory, retireOrphans: false });
  const subtarea = issues.find((issue) => (issue.labels ?? []).some((l) => l.name.endsWith(`:${task.id}`)) && issue.title.includes(article.id)) ?? issues.find((issue) => (issue.labels ?? []).some((l) => l.name.endsWith(`:${task.id}`)));
  if (!subtarea) throw new Error(`no subtarea for ${task.id}: ${issues.map((i) => i.title).join(" | ")}`);
  await api("ana", "PATCH", `/repos/${ORG}/taller/issues/${subtarea.number}`, { assignees: ["ana"] });

  const pares = task.steps.find((step) => step.id === "pares");
  if (!opts.review) {
    const first = task.steps[0];
    const issue = await api("ana", "GET", `/repos/${ORG}/taller/issues/${subtarea.number}`);
    const ctx = buildSolverLaunchContext({ username: "ana", lang: "es-419", pmOrg: ORG, contentOrg: ORG, board: plan, issue, stepId: first.id, stepName: first.name });
    return { issue: subtarea.number, article: article.file, task: task.id, url: resolveSolverLaunchUrl(findSolverApp(DEFAULT_SOLVERS_CATALOG, first.solverAppId), ctx) };
  }

  // Every step before the review done by Ana, and her draft with the first paragraph changed.
  const before = task.steps.slice(0, task.steps.indexOf(pares)).map((step) => step.id);
  let issue = await api("ana", "GET", `/repos/${ORG}/taller/issues/${subtarea.number}`);
  const progress = { schema: "gateway-task-progress-2", doneStepIds: before, steps: Object.fromEntries(before.map((id) => [id, { assignees: ["ana"], approvals: [] }])) };
  issue = await api("ana", "PATCH", `/repos/${ORG}/taller/issues/${subtarea.number}`, { body: upsertTaskProgressInBody(issue.body, progress) });
  const { marker } = await ensurePortionPr({ session: sessionOf("ana"), pmOrg: ORG, lang: "es-419", contentOrg: ORG, board: plan, issue });
  const file = await api("ana", "GET", `/repos/${ORG}/${article.repo}/contents/${article.file}?ref=${encodeURIComponent(marker.head)}`);
  const text = unb64(file.content.replace(/\n/g, ""));
  // The first line of running text after the heading: a sentence the review can mark.
  const lines = text.split("\n");
  const at = lines.findIndex((line, index) => index > 0 && line.trim() && !line.startsWith("#"));
  lines[at] = `${lines[at].trim()} (corregido por Ana)`;
  await api("ana", "PUT", `/repos/${ORG}/${article.repo}/contents/${article.file}`, { content: b64(lines.join("\n")), sha: file.sha, branch: marker.head, message: "Borrador" });
  const fresh = await api("ana", "GET", `/repos/${ORG}/taller/issues/${subtarea.number}`);
  const ctx = buildSolverLaunchContext({ username: "bea", lang: "es-419", pmOrg: ORG, contentOrg: ORG, board: plan, issue: fresh, stepId: "pares", stepName: pares.name });
  window.__issue = subtarea.number;
  window.__plan = plan;
  return { issue: subtarea.number, article: article.file, task: task.id, head: marker.head, pull: marker.number, url: resolveSolverLaunchUrl(findSolverApp(DEFAULT_SOLVERS_CATALOG, pares.solverAppId), ctx) };
};
/** Where `user` opens a step of the subtarea set up last (`__article`): Ana's draft after a review sent it back, say. */
window.__stepUrl = async (user, stepId) => {
  const { buildSolverLaunchContext, resolveSolverLaunchUrl } = await import("/src/domain/solverLaunch.ts");
  const { DEFAULT_SOLVERS_CATALOG, findSolverApp } = await import("/src/domain/solvers.ts");
  const { loadAssignmentsFromDcs } = await import("/src/dcs/persist.ts");
  const plan = window.__plan ?? (await loadAssignmentsFromDcs(sessionOf(user), ORG, "es-419", BOOK, ORG));
  const issue = await api(user, "GET", `/repos/${ORG}/taller/issues/${window.__issue}`);
  const task = plan.teams.find((t) => (issue.labels ?? []).some((l) => l.name.endsWith(`:${t.id}`)));
  const step = task.steps.find((s) => s.id === stepId);
  const ctx = buildSolverLaunchContext({ username: user, lang: "es-419", pmOrg: ORG, contentOrg: ORG, board: plan, issue, stepId, stepName: step.name });
  return resolveSolverLaunchUrl(findSolverApp(DEFAULT_SOLVERS_CATALOG, step.solverAppId), ctx);
};
"ok";
