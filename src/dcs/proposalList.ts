import { getRawContent, listIssueComments, listRepoIssues, type DcsIssue } from "@ip-lms/dcs-client";
import type { AlignmentMap } from "@usfm-tools/types";
import type { UsjDocument } from "@usfm-tools/usj-core";
import { alignedGatewayQuoteForHelpQuote } from "../domain/helpQuoteMatch";
import { tryParseUsjWithAlignments, verseTextsFromUsj } from "../domain/usfmAst";
import type { GtSession } from "./auth";
import { dcsConfig } from "./config";
import { closeIssue, listProjectIssues, loadPmConfig } from "./issues";
import { readRaw } from "./afinacionLoad";
import { readTeamHelps } from "./teamHelps";
import { helpsTsvFilename } from "../domain/helpsTarget";
import { DEFAULT_PM_CONFIG } from "../domain/roles";
import type { SolverLaunchContext } from "../domain/solverLaunch";
import { resolveSourcePackage } from "../domain/sourcePackage";
import { parseTsvTable } from "../prep/tsv";
import { supportReferenceOf } from "../prep/inventory";
import { loadAssignmentsFromDcs } from "./persist";
import { getPmIssue } from "./portionPr";
import { updateIssueBody } from "./issueQueue";
import { commentToItem, type ThreadItem } from "../domain/conversation";
import { isDecisionIssue } from "../domain/decisionAccess";
import { issueProjectId, issueTaskId } from "../domain/myTasks";
import { isProposalList, proposalsOfList } from "../domain/proposalList";
import { decidesInside } from "../domain/processes";
import { parseTaskProgressMarker, upsertTaskProgressInBody } from "../domain/taskProgress";
import { PM_REPO_NAME, type AssignmentsDoc } from "../domain/types";

export type ProposalListData = {
  /** The subtarea that lists the proposals. */
  card: DcsIssue;
  board: AssignmentsDoc;
  /** The decisions opened from it, open and closed, in the order of the text. */
  proposals: DcsIssue[];
  /** One proposal opened on its own, not a list: `card` is the decision itself. */
  single?: true;
  /**
   * The proposals of a step that decides inside its card (the group reading, `TaskStep.decisionsInside`), read as a
   * list: `card` is that subtarea, which is not a list and is not finished from here.
   */
  inside?: true;
};

/**
 * The subtareas of the task and chapter of a list, open and closed: its decisions carry the same labels. Reading every
 * subtarea of the book to find them took 14 seconds for Ezra (a thousand of them); these are a page.
 */
async function issuesNear(session: GtSession, pmOrg: string, card: DcsIssue): Promise<DcsIssue[]> {
  const facets = (card.labels ?? []).map((label) => label.name ?? "").filter((name) => /\/(tarea|cap):/.test(name));
  const milestone = card.milestone?.title;
  if (facets.length !== 2 || !milestone) return (await listProjectIssues(session, pmOrg, issueProjectId(card))).issues;
  const out = new Map<number, DcsIssue>();
  for (let page = 1; page <= 10; page++) {
    const batch = await listRepoIssues(dcsConfig(session.host), pmOrg, PM_REPO_NAME, { token: session.token, state: "all", labels: facets, milestones: [milestone], page, limit: 50 });
    const had = out.size;
    for (const issue of batch) out.set(issue.number, issue);
    // A server that does not page answers the same page again: nothing new is the end too.
    if (batch.length < 50 || out.size === had) break;
  }
  return [...out.values()];
}

/**
 * A list of proposals and the decisions it has, as they stand; or one decision about the text, read the same way.
 * Throws when the subtarea is neither.
 */
export async function loadProposalList(params: { session: GtSession; pmOrg: string; lang: string; contentOrg: string; issueNumber: number }): Promise<ProposalListData> {
  const { session, pmOrg } = params;
  const card = await getPmIssue(session, pmOrg, params.issueNumber);
  const projectId = issueProjectId(card);
  if (isDecisionIssue(card)) {
    const board = await loadAssignmentsFromDcs(session, pmOrg, params.lang, projectId, params.contentOrg);
    if (!board) throw new Error("No se pudo leer el plan del proyecto.");
    return { card, board, proposals: [card], single: true };
  }
  const [board, issues] = await Promise.all([loadAssignmentsFromDcs(session, pmOrg, params.lang, projectId, params.contentOrg), issuesNear(session, pmOrg, card)]);
  if (board && !isProposalList(board.settings, card) && decidesInside(board.teams.find((task) => task.id === issueTaskId(card)))) return { card, board, proposals: proposalsOfList(issues, card.number), inside: true };
  if (!board || !isProposalList(board.settings, card)) throw new Error("Esta subtarea no es una lista de propuestas.");
  return { card, board, proposals: proposalsOfList(issues, card.number) };
}

/** The conversation of one decision, as the conversation screen reads it. */
export async function loadDecisionThread(session: GtSession, pmOrg: string, issueNumber: number): Promise<ThreadItem[]> {
  const comments = await listIssueComments(dcsConfig(session.host), pmOrg, PM_REPO_NAME, issueNumber, session.token);
  return comments.map((comment) => commentToItem(comment, "issue", { owner: pmOrg, repo: PM_REPO_NAME }));
}

/**
 * Every proposal of the list was decided: the subtarea is delivered, its steps done, and whoever asked for it is
 * told as for any correction finished.
 */
export async function finishProposalList(params: { session: GtSession; pmOrg: string; card: DcsIssue; board: AssignmentsDoc }): Promise<DcsIssue> {
  const { session, pmOrg, card } = params;
  const steps = (params.board.teams.find((task) => task.id === issueTaskId(card))?.steps ?? []).map((step) => step.id);
  // On the subtarea read again (see `updateIssueBody`): the screen's copy may be older than a count saved meanwhile.
  await updateIssueBody({
    session,
    pmOrg,
    issueNumber: card.number,
    change: (issue) => {
      const had = parseTaskProgressMarker(issue.body ?? "");
      return upsertTaskProgressInBody(issue.body ?? "", { ...had, doneStepIds: [...new Set([...had.doneStepIds, ...steps])] });
    },
  });
  return closeIssue(session, pmOrg, card.number);
}

/** A note of the book, as one opened from a reason reads it. */
export type BookNote = { id: string; ref: string; quote: string; occurrence: number; note: string; supportRef: string };

/**
 * The notes of a book, by their id: the team's own when it has them (its draft, or what it published), else the
 * source package's. A reason names a note by its id, and the id is the same in both.
 */
export async function loadBookNotes(session: GtSession, ctx: SolverLaunchContext, board: AssignmentsDoc): Promise<Map<string, BookNote>> {
  const book = (ctx.book || ctx.projectId || "").toUpperCase();
  const pmConfig = await loadPmConfig(session, ctx.pmOrg).catch(() => DEFAULT_PM_CONFIG);
  const own = await readTeamHelps({ session, ctx, pmConfig, board, kind: "notas" }).catch(() => null);
  const pkg = resolveSourcePackage(board.settings);
  const text = own?.text ?? (await readRaw(session, pkg.owner, pkg.tn, helpsTsvFilename("notas", book)));
  const out = new Map<string, BookNote>();
  for (const row of text ? parseTsvTable(text).rows : []) {
    const id = (row.ID ?? row.Id ?? row.id ?? "").trim();
    if (!id) continue;
    out.set(id, { id, ref: (row.Reference ?? row.reference ?? "").trim(), quote: (row.Quote ?? row.OrigQuote ?? "").trim(), occurrence: Math.max(1, parseInt(row.Occurrence ?? "1", 10) || 1), note: (row.Note ?? row.OccurrenceNote ?? "").replace(/\\n/g, "\n").trim(), supportRef: supportReferenceOf(row) });
  }
  return out;
}

/** The team's text of a book with its alignment: what the quote of a note is found in, as the team words it. */
export type AlignedText = { usj: UsjDocument; alignments: AlignmentMap };

export async function loadAlignedText(session: GtSession, draft: { owner: string; repo: string; branch: string; filepath: string }): Promise<AlignedText | null> {
  const raw = await getRawContent(dcsConfig(session.host), draft.owner, draft.repo, draft.filepath, { token: session.token, ref: draft.branch }).catch(() => null);
  return raw ? tryParseUsjWithAlignments(raw) : null;
}

/**
 * The words of the team's text a quote of the original stands for, found through the alignment, as notes are called
 * by in the other screens: «בְּאֵימָה עֲלֵיהֶם» is «había terror sobre ellos». `null` when the verse is not aligned
 * there, or the quote is not found.
 */
export function quoteInText(text: AlignedText, book: string, ref: string, quote: string, occurrence: number): string | null {
  const at = /^(\d+):(\d+)/.exec(ref.trim());
  if (!at || !quote) return null;
  const chapter = Number(at[1]);
  const verse = Number(at[2]);
  const verseText = (verseTextsFromUsj(text.usj, { chapter, from: verse, to: verse }) ?? {})[verse];
  if (!verseText) return null;
  return alignedGatewayQuoteForHelpQuote({ verseText, quote, occurrence, alignments: text.alignments, book, chapter, verse }).gatewayText;
}
