import { createIssueComment, editIssueComment, listIssueComments, request } from "@ip-lms/dcs-client";
import type { GtSession } from "./auth";
import { dcsConfig } from "./config";
import { getBranchSha } from "./pulls";
import type { PortionPrMarker } from "../domain/portionPr";
import { formatProposal, type Proposal } from "../domain/reviewProposals";
import { acceptanceComment, editedCommentBody, glossaryComment, isBareRequest, resolutionComment, reviewCommentsFrom, type ReviewComment } from "../domain/reviewComments";

export type { ReviewComment } from "../domain/reviewComments";

/**
 * The conversation of a draft's review, oldest first, each comment with whether it was given as resolved. Read by
 * the review tool and by the editor of the draft. `draftAuthor`: see `reviewCommentsFrom`.
 */
export async function loadReviewComments(session: GtSession, marker: PortionPrMarker, draftAuthor?: string): Promise<ReviewComment[]> {
  const rows = await listIssueComments(dcsConfig(session.host), marker.owner, marker.repo, marker.number, session.token);
  return reviewCommentsFrom(rows, draftAuthor);
}

/**
 * Change what a comment says, in its place on the review (see `canEditComment` for when). Door43 keeps when it was
 * changed, and the comment says so to whoever had read it.
 */
export async function editReviewComment(session: GtSession, marker: PortionPrMarker, comment: ReviewComment, words: string): Promise<void> {
  await editIssueComment(dcsConfig(session.host), marker.owner, marker.repo, comment.id, editedCommentBody(comment, words), session.token);
}

/** Take a comment back, while nobody has answered it (see `canEditComment`). */
export async function deleteReviewComment(session: GtSession, marker: PortionPrMarker, comment: ReviewComment): Promise<void> {
  // A comment's id is unique in its repository (as for editing it); Door43 lets only its writer take it back.
  const path = `/repos/${encodeURIComponent(marker.owner)}/${encodeURIComponent(marker.repo)}/issues/comments/${comment.id}`;
  await request<void>(dcsConfig(session.host), { method: "DELETE", path, token: session.token });
}

export async function recordProposalUse(session: GtSession, marker: PortionPrMarker, issue: number, id: number, version: string): Promise<void> {
  await createIssueComment(dcsConfig(session.host), marker.owner, marker.repo, marker.number, acceptanceComment(id, version, issue), session.token);
}

/** Give a comment as resolved, or open it again: written on the review as a comment of its own, never an edit. */
export async function setReviewCommentResolved(session: GtSession, marker: PortionPrMarker, comment: ReviewComment, issueNumber: number, resolved: boolean): Promise<void> {
  if (isBareRequest(comment)) return;
  await createIssueComment(dcsConfig(session.host), marker.owner, marker.repo, marker.number, resolutionComment(comment, issueNumber, !resolved), session.token);
}

/** Say on the review that a comment became a decision of the glossary (see `reviewComments.ts`). */
export async function markReviewCommentInGlossary(session: GtSession, marker: PortionPrMarker, comment: ReviewComment, issueNumber: number, decision: string, entry: string): Promise<void> {
  await createIssueComment(dcsConfig(session.host), marker.owner, marker.repo, marker.number, glossaryComment(comment, issueNumber, decision, entry), session.token);
}

/** Write a proposal of other words for a piece as a comment of the review (see `formatProposal`); `visible` is the sentence that is read. */
export async function proposeWords(session: GtSession, marker: PortionPrMarker, book: string, ref: string, proposal: Proposal, visible: string): Promise<void> {
  await createIssueComment(dcsConfig(session.host), marker.owner, marker.repo, marker.number, formatProposal(book, ref, proposal, visible), session.token);
}

/**
 * Change a proposal: the whole body is written again (place, sentence and marker), since `editedCommentBody` would lose
 * the marker. The book is the review's, as when it was proposed: read from the branch name, a branch named otherwise
 * than `trabajo/<libro>/…` lost it (#70).
 */
export async function editProposal(session: GtSession, marker: PortionPrMarker, book: string, comment: ReviewComment, proposal: Proposal, visible: string): Promise<void> {
  await editIssueComment(dcsConfig(session.host), marker.owner, marker.repo, comment.id, formatProposal(book, comment.ref, proposal, visible), session.token);
}

/**
 * The commit the draft is at (the head of its review), to note it when the draft goes back to its author. `null` when
 * it cannot be read, whatever the reason: the draft goes back all the same, without that mark.
 */
export async function readReturnedSha(session: GtSession, marker: PortionPrMarker): Promise<string | null> {
  try {
    return await getBranchSha(dcsConfig(session.host), marker.owner, marker.repo, marker.head, session.token);
  } catch {
    return null;
  }
}
