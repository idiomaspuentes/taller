import { articleOwners, keepStartedArticles, type ArticleOwner } from "../domain/articleHome";
import { loadCheckAnswers, type CheckTarget } from "./checkStore";
import type { TermItem } from "../domain/afinacionWords";
import { activeScope } from "../domain/scope";
import type { SolverLaunchContext } from "../domain/solverLaunch";
import { tNow } from "../i18n/messages";
import type { GtSession } from "./auth";
import { listProjectIssues } from "./issues";

/** Use the same scoped project list as the plan. Never assume a failed read means no previous chapter. */
export async function readArticleOwners(session: GtSession, ctx: SolverLaunchContext, terms: TermItem[], target: CheckTarget, portions?: { id: string; ref: string }[], fresh = false) {
  const scope = activeScope();
  if (!ctx.pmOrg || !ctx.projectId || !ctx.issueNumber || !ctx.taskId || !ctx.stepId) throw new Error(tNow("ck.homeUnknown"));
  const { issues } = await listProjectIssues(session, ctx.pmOrg, ctx.projectId, fresh);
  if (scope !== activeScope() || !issues.some(issue => issue.number === ctx.issueNumber)) throw new Error(tNow("ck.homeUnknown"));
  try {
    const book = (ctx.book || ctx.projectId).toUpperCase();
    const candidates = new Map<string, ArticleOwner[]>();
    const owners = articleOwners(issues, terms, { taskId: ctx.taskId, book, stepId: ctx.stepId, scope, portions }, candidates);
    await keepStartedArticles(owners, candidates, issue =>
      loadCheckAnswers(session, target, `${book}.${issue}.${ctx.stepId}`, { strict: true }));
    if (scope !== activeScope()) throw new Error("Workspace changed");
    return owners;
  } catch {
    throw new Error(tNow("ck.homeUnknown"));
  }
}

export function ownerFor(homes: Map<string, ArticleOwner>, path: string): ArticleOwner {
  const owner = homes.get(path);
  if (!owner) throw new Error(tNow("ck.homeUnknown"));
  return owner;
}
