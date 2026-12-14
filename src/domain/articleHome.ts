import type { DcsIssue } from "@ip-lms/dcs-client";
import { termArticlePath, type TermItem } from "./afinacionWords";
import { isDecisionIssue } from "./decisionAccess";
import { sectionsOf } from "./chapterRoster";
import { articleItemId, type CheckAnswer } from "./checklist";
import { issueTaskId } from "./myTasks";
import { issueInScope } from "./scope";
import { bookCodeFromIssueTitle, chapterFromIssue, refFromIssueTitle } from "./solverLaunch";
import { isStepDone, parseTaskProgressMarker } from "./taskProgress";
import { parseRefRange } from "./usfmEdit";
import { parseWorkOrderMarker } from "./workOrder";

export type ArticleOwner = { chapter: number; issueNumber: number; done: boolean };

export function wordPath(ref?: string): string | undefined {
  const [kind, ...rest] = (ref ?? "").split("/");
  const slug = rest.join("/");
  if (slug && (kind === "kt" || kind === "names" || kind === "other")) return termArticlePath(kind, slug);
}

/** Use the earliest occurrence covered by a real subtask, including when a chapter is split.
 * For a reissued passage prefer the newest open copy, then the newest closed one.
 * Every chapter must choose the same owner, regardless of which screen was opened first. */
export function articleOwners(issues: DcsIssue[], terms: TermItem[], where: {
  book: string; taskId: string; stepId: string; scope: string; portions?: { id: string; ref: string }[];
}, candidates?: Map<string, ArticleOwner[]>): Map<string, ArticleOwner> {
  const byChapter = new Map<number, { issue: DcsIssue; range: ReturnType<typeof parseRefRange>; sections: ReturnType<typeof sectionsOf> }[]>();
  for (const issue of issues) {
    if (!issueInScope(issue, where.scope) || isDecisionIssue(issue) || issueTaskId(issue) !== where.taskId) continue;
    const marker = parseWorkOrderMarker(issue.body);
    if (marker?.parentIssue || (marker?.book || bookCodeFromIssueTitle(issue.title)).toUpperCase() !== where.book.toUpperCase()) continue;
    const chapter = chapterFromIssue(issue);
    const ref = refFromIssueTitle(issue.title);
    const range = parseRefRange(ref);
    if (!chapter || (range ? range.chapter !== chapter : ref !== String(chapter) && !marker?.portionIds.length)) continue;
    const list = byChapter.get(chapter) ?? [];
    const ids = marker?.portionIds ?? [];
    // Match the checklist's treatment of help verses between inventory portions.
    const local = terms.filter(term => term.chapter === chapter && (!range || (term.verse >= range.from && term.verse <= range.to)));
    const sections = sectionsOf(ids, chapter, where.portions, local);
    if (!range && ids.some(id => !where.portions?.some(p => p.id === id) &&
        sectionsOf([id], chapter)[0]?.ref === String(chapter))) throw new Error("Unresolved chapter sections");
    list.push({ issue, range, sections });
    byChapter.set(chapter, list);
  }
  for (const list of byChapter.values()) {
    list.sort(({ issue: a }, { issue: b }) => Number(a.state === "closed") - Number(b.state === "closed") || b.number - a.number);
  }
  const owners = new Map<string, ArticleOwner>();
  for (const term of [...terms].sort((a, b) => a.chapter - b.chapter || a.verse - b.verse)) {
    const path = termArticlePath(term.termKind, term.termSlug);
    if (!candidates && owners.has(path)) continue;
    const hits = byChapter.get(term.chapter)?.filter(({ range, sections }) =>
      (!range || (range.from <= term.verse && term.verse <= range.to)) &&
      sections.some(section => section.from <= term.verse && term.verse <= section.to));
    for (const { issue } of hits ?? []) {
      const list = candidates?.get(path) ?? [];
      if (list.some(home => home.issueNumber === issue.number)) continue;
      const home = { chapter: term.chapter, issueNumber: issue.number,
        done: issue.state === "closed" || isStepDone(parseTaskProgressMarker(issue.body), where.stepId) };
      if (!owners.has(path)) owners.set(path, home);
      if (candidates) candidates.set(path, [...list, home]);
    }
  }
  return owners;
}

/** An earlier chapter may be added after work began. Only older issue numbers could
 * have owned the article before the current first occurrence was scheduled. */
export async function keepStartedArticles(owners: Map<string, ArticleOwner>, candidates: Map<string, ArticleOwner[]>,
  read: (issue: number) => Promise<CheckAnswer[]>) {
  const history = new Map<number, Set<string>>();
  for (const [path, list] of candidates) {
    const first = owners.get(path)!;
    for (const home of list.filter(h => h.issueNumber < first.issueNumber).sort((a, b) => a.issueNumber - b.issueNumber)) {
      if (!history.has(home.issueNumber)) {
        const keys = new Set<string>();
        for (const answer of await read(home.issueNumber)) {
          keys.add(answer.itemId);
          if (answer.proposal?.resource === "palabras" && answer.proposal.path) keys.add(articleItemId(answer.proposal.path));
        }
        history.set(home.issueNumber, keys);
      }
      if (history.get(home.issueNumber)!.has(articleItemId(path))) {
        owners.set(path, home);
        break;
      }
    }
  }
  return owners;
}
