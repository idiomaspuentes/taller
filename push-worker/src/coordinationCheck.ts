import { tallerConfig } from "../../taller.config";
import { normalizeProjectId } from "../../src/domain/books";
import { draftTaskId, mergeBranchNames } from "../../src/domain/branchNames";
import type { CoordinationWatch } from "../../src/domain/coordination";
import { confirmersOf, levelsForTeam } from "../../src/domain/levels";
import { openWindowFor, toCoordinationAt } from "../../src/domain/openWindow";
import { mergeDecisionFiles, standingAnswers, tallyItem, textFingerprint, type ReviewDecision } from "../../src/domain/reviewRound";
import { normalizePmConfig, parsePmFacetValue, resolveResourceRepo } from "../../src/domain/roles";
import { issueInScope, scopeFolder, scopedMilestone } from "../../src/domain/scope";
import type { AssignmentsPersistDoc, ProjectTask } from "../../src/domain/types";
import { readVerse } from "../../src/domain/verseMarkup";
import { bookCode, slug } from "../../src/domain/workRefNames";
import { bookUsfmName } from "../../src/prep/discover";
import { call, readJson, type Door43 } from "./sistema";

type Points = CoordinationWatch["points"];
type Issue = { state: string; body?: string; labels: { name: string }[]; milestone?: { title: string }; pull_request?: unknown };
type Board = AssignmentsPersistDoc & { teams?: ProjectTask[] };
type Order = { parentIssue?: number; teamId?: string; book?: string; resource?: string };
type Progress = { doneStepIds?: string[]; steps?: Record<string, { assignees?: string[] }> };
const enc = encodeURIComponent;

async function file(d: Door43, path: string): Promise<string> {
  const data = await readJson<{ content: string; truncated?: boolean }>(d, path);
  if (!data?.content || data.truncated) throw new Error("Incomplete Door43 file");
  const bytes = Uint8Array.from(atob(data.content), (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
}

async function answers(d: Door43, root: string, ref: string, book: string) {
  const dir = root + "checkings/decisions";
  const response = await call(d, dir + ref);
  if (!response.ok || /rel="?next/i.test(response.headers.get("link") ?? "")) throw new Error("Incomplete decisions directory");
  const entries = await response.json<{ name: string; type: string }[]>();
  if (!Array.isArray(entries) || Number(response.headers.get("x-total-count")) > entries.length) throw new Error("Incomplete decisions list");
  const names = entries.filter(e => e.name.startsWith(book + ".") && e.name.endsWith(".decisions.json"));
  // Issue, board, config, draft and directory leave 25 reads. Never count a sample.
  if (new Set(names.map(e => e.name)).size !== names.length) throw new Error("Duplicate decision entry");
  if (names.length > 25) throw new Error("Too many decision files");
  const files = await Promise.all(names.map(async entry => {
    if (entry.type !== "file" || /[\\/]/.test(entry.name)) throw new Error("Invalid decision entry");
    const data: { book: string; decisions: ReviewDecision[] } = JSON.parse(await file(d, dir + "/" + enc(entry.name) + ref));
    if (data.book?.toUpperCase() !== book || !Array.isArray(data.decisions) ||
        data.decisions.some(a => !a?.reviewer?.trim() || !a.status || !a.ref?.start || !a.sessionId ||
          !Number.isFinite(Date.parse(a.timestamp)) || (a.stageId === "afinacion" && !a.itemId?.trim()))) {
      throw new Error("Incomplete decisions");
    }
    return data;
  }));
  return mergeDecisionFiles(files);
}

// Keep USFM handling small: split verse boundaries and let the editor read markup and aligned words.
function verseTexts(usfm: string) {
  const texts = new Map<string, string>();
  let chapter = 0;
  for (const part of usfm.split(/(?=\\[cv]\s+\d)/)) {
    const c = /^\\c\s+(\d+)/.exec(part);
    if (c) chapter = Number(c[1]);
    const v = /^\\v\s+(\d+)(?:[-\u2013]\d+)?[a-z]?\s+/.exec(part);
    if (!v) continue;
    const text = readVerse(part.slice(v[0].length).split(/\r?\n/)).text;
    if (text.trim()) texts.set(chapter + ":" + Number(v[1]), text);
  }
  return texts;
}

export async function checkCoordination(d: Door43, watch: CoordinationWatch, now: number): Promise<{ who: string[]; due: Points; future: Points }> {
  const due: Points = [];
  const future: Points = [];
  const skip = { who: [], due, future };
  const { org, project, scope, book, draft } = watch;
  const ws = tallerConfig.workspaces.find(w => w.pmOrg.toLowerCase() === org.toLowerCase() && (w.scope ?? "") === scope);
  if (!ws || !/^[\w-][\w.-]*$/.test(project) || !/^[A-Z0-9]{3}$/.test(book) ||
      !Number.isSafeInteger(watch.issue) || watch.issue <= 0 || draft.owner !== ws.contentOrg || draft.filepath !== bookUsfmName(book)) return skip;

  const plan = "/repos/" + enc(ws.pmOrg) + "/" + enc(tallerConfig.pmRepo);
  const issue = await readJson<Issue>(d, plan + "/issues/" + watch.issue);
  if (!issue || issue.pull_request || issue.state !== "open" || !issueInScope(issue, scope) ||
      issue.milestone?.title !== scopedMilestone(project, scope)) return skip;
  const body = issue.body ?? "";
  const progress: Progress = JSON.parse(body.match(/<!--\s*gateway-task-progress\s+(\{[\s\S]*?\})\s*-->/)?.[1] ?? "{}");
  const order: Order = JSON.parse(body.match(/<!--\s*gateway-work-order\s+(\{[\s\S]*?\})\s*-->/)?.[1] ?? "{}");
  if (order.parentIssue || (order.teamId && order.teamId !== watch.task) || (order.book && order.book !== book)) return skip;

  const base = plan + "/contents/" + scopeFolder(scope);
  const board: Board = JSON.parse(await file(d, base + ws.lang.toLowerCase() + "/" + enc(normalizeProjectId(project)) + "/assignments.json"));
  if ((board.projectId ?? board.book) !== project || board.pmOrg !== ws.pmOrg || board.contentOrg !== ws.contentOrg ||
      board.lang !== ws.lang || !(board.books ?? [board.book]).includes(book)) return skip;
  const tasks = board.tasks ?? board.teams ?? [];
  const task = tasks.find(t => t.id === watch.task);
  const steps = task?.steps ?? [];
  const step = steps.find(s => !progress.doneStepIds?.includes(s.id));
  if (!task || !step || step.id !== watch.step) return skip;
  const window = openWindowFor(step, progress.steps?.[step.id]?.assignees ?? [], now);
  if (!window) return skip;

  const config = normalizePmConfig(JSON.parse(await file(d, base + "config.json")));
  const facet = (key: Parameters<typeof parsePmFacetValue>[1]) =>
    issue.labels.map(l => parsePmFacetValue(l.name, key, config.namespaceId)).find(Boolean);
  const resource = facet("recurso") ?? order.resource;
  if ((facet("tarea") ?? order.teamId) !== task.id || (facet("libro") ?? order.book ?? project) !== book ||
      (order.resource && order.resource !== resource) || (resource !== "tpl" && resource !== "tps") ||
      !task.rules.some(r => r.resource === resource) || draft.repo !== resolveResourceRepo(resource, ws.lang, config) ||
      !/^[\w-][\w.-]*$/.test(draft.repo) || draft.repo === tallerConfig.pmRepo) return skip;

  const source = draftTaskId(tasks, resource);
  if (!source) return skip;
  const stem = bookCode(book) + "/" + slug(source);
  const prefix = mergeBranchNames(tallerConfig.branchNames, ws.branchNames).draft;
  if (![prefix + "/" + stem, stem, "t/" + stem, bookCode(book)].includes(draft.branch)) return skip;

  const team = task.orgTeamName || tasks.find(t => t.phaseId === task.phaseId && t.orgTeamName)?.orgTeamName;
  const who = confirmersOf(config, team);
  if (!who.length) return skip;
  const levels = levelsForTeam(config, team);
  const thresholds = { minAgree: step.minAgree ?? step.minAssignees ?? 3, minIndependent: step.minIndependent ?? 2 };
  const root = "/repos/" + enc(ws.contentOrg) + "/" + enc(draft.repo) + "/contents/";
  const ref = "?ref=" + enc(draft.branch);
  const texts = verseTexts(await file(d, root + enc(draft.filepath) + ref));
  const decisions = standingAnswers(await answers(d, root, ref, book), a => {
    const at = a.ref?.start;
    return at && texts.get(at.chapter + ":" + at.verse);
  });
  // Only a live answer from this issue can tie a queued id to this verse.
  const seen = new Set<string>();
  const chapter = facet("cap");
  for (const point of watch.points) {
    const { id, hash } = point;
    const text = texts.get(point.chapter + ":" + point.verse);
    if (seen.has(id) || id.startsWith("coord:") || (chapter && Number(chapter) !== point.chapter) ||
        !text || textFingerprint(text) !== hash ||
        decisions.some(a => a.itemId === "coord:" + id && a.textHash === hash)) continue;
    const tally = tallyItem({ itemId: id, decisions, currentHash: hash, levels, thresholds, authors: [], confirmers: who });
    if (!tally.answers.some(a => a.sessionId === String(watch.issue) && a.ref?.start.chapter === point.chapter &&
        a.ref.start.verse === point.verse && a.textHash === hash)) continue;
    const deadline = toCoordinationAt({ ...tally, window });
    if (!deadline) continue;
    const at = Date.parse(deadline);
    seen.add(id);
    (at <= now ? due : future).push({ ...point, at });
  }
  return { who, due, future };
}
