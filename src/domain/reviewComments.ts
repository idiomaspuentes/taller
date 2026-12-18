/**
 * What was said about a draft in its review, and whether each thing said still stands.
 *
 * A review ended with two approvals, and nothing tied them to what had been said: a reviewer could approve with an
 * observation of their own still unanswered, and so could the author. A comment is now open until whoever made it
 * gives it as resolved (the paragraph was corrected, or the answer convinced them), and a review is not approved
 * while one is open.
 *
 * Giving a comment as resolved, or opening it again, is itself a comment on the review: a typed event that names
 * the comment. Nothing is edited, so it is seen in the conversation by whoever was waiting for it. Pure.
 *
 * So is what a comment became: when how a word is translated was kept in the glossary from it, an event says so.
 * The comment reads «Está en el glosario» to everyone from then on, and the author of the draft learns of the
 * decision where they read what was said about their work.
 */
import { formatChatEvent, parseChatEvent } from "./chatEvent";
import { parseRefComment } from "./commentPlace";
import { classifyComment, type RawComment } from "./conversation";
import { parseProposal, proposalUsed, withoutProposalMarker, type PieceText, type Proposal } from "./reviewProposals";

// Only explicit FYIs are non-blocking. Unmarked reviews retain their historical meaning.
export const NOTE_FYI = "<!--ip-note-fyi-->";

export type ReviewComment = {
  informational?: boolean;
  id: number;
  by: string;
  /** The place it is about (`1:2`, «figs-metaphor ¶5»); empty when it is about the whole draft. */
  ref: string;
  text: string;
  at: string;
  /** Given as resolved: by whom, and when. */
  resolved?: { by: string; at: string };
  /** The entry of the glossary that was made from it. */
  glossary?: string;
  /** Changed by whoever wrote it after it was first read (see `canEditComment`). */
  edited?: boolean;
  /** The comment as it is kept on the review, with the place it is about: what an edit rewrites. */
  raw?: string;
  /** Other words proposed for the place (`reviewProposals`); `text` is then the sentence that is read, without its marker. */
  proposal?: Proposal;
  accepted?: boolean;
  proposalVersion?: string;
};

const PROPOSAL_ACCEPTED = "proposal-accepted";

export function acceptanceComment(id: number, version: string, issue: number): string {
  return formatChatEvent({
    type: PROPOSAL_ACCEPTED, emitter: "tas", issue, summary: "Propuesta usada",
    data: { comment: id, version },
  });
}

export const COMMENT_RESOLVED = "comment-resolved";
export const COMMENT_REOPENED = "comment-reopened";
export const COMMENT_IN_GLOSSARY = "comment-glossary";

/** Comments the app leaves for itself on the review (markers): not part of what people said. */
const isMachineComment = (body: string) => /<!--\s*(tas|gateway)[:-]/.test(body);
const same = (a: string | undefined, b: string | undefined) => Boolean(a && b) && a!.trim().toLowerCase() === b!.trim().toLowerCase();

/**
 * The conversation of a draft's review, oldest first, each comment with how it stands. `draftAuthor`: whoever wrote
 * the draft does not close what was said about it, but can accept a specific version of a proposal.
 */
export function reviewCommentsFrom(rows: RawComment[], draftAuthor?: string): ReviewComment[] {
  const accepted = new Set<string>();
  const reopened = new Map<number, number>();
  const standing = new Map<number, { by: string; at: string } | null>();
  const kept = new Map<number, string>();
  // In the order they were written: the last word about a comment says how it stands.
  for (const row of [...rows].sort((a, b) => a.id - b.id)) {
    const event = parseChatEvent(row.body);
    const target = Number(event?.data?.comment);
    if (!event || !target) continue;
    // Whoever keeps a decision from a comment may be its writer or the author of the draft: it counts from anyone.
    if (event.type === COMMENT_IN_GLOSSARY) kept.set(target, String(event.data?.entry ?? ""));
    if (event.type === PROPOSAL_ACCEPTED && same(row.user?.login, draftAuthor) && row.id > target) {
      accepted.add(JSON.stringify([target, event.data?.version]));
    }
    if (event.type !== COMMENT_RESOLVED && event.type !== COMMENT_REOPENED) continue;
    const by = row.user?.login ?? "";
    if (same(by, draftAuthor)) continue;
    if (event.type === COMMENT_REOPENED) reopened.set(target, row.id);
    standing.set(target, event.type === COMMENT_RESOLVED ? { by, at: row.created_at ?? "" } : null);
  }
  return rows
    .filter((row) => row.body && !isMachineComment(row.body) && classifyComment(row.body).kind === "humano")
    .map((row) => {
      // A marker that names another place than the comment's own is not its proposal.
      const parsedAny = parseProposal(row.body ?? "");
      const parsed = parsedAny && parsedAny.ref === parseRefComment(row.body ?? "").ref ? parsedAny : null;
      // The place is the one the comment already carries; the data of the proposal are its words.
      const proposal: Proposal | undefined = parsed ? { over: parsed.over, words: parsed.words, ...(parsed.why ? { why: parsed.why } : {}) } : undefined;
      // A delayed retry must not accept an edited or explicitly reopened proposal.
      const proposalVersion = JSON.stringify([row.updated_at || row.created_at || "", reopened.get(row.id) ?? 0]);
      const resolved = standing.get(row.id);
      // Door43 gives a comment the same time for both when it is written; a later one is an edit.
      const edited = Date.parse(row.updated_at ?? "") - Date.parse(row.created_at ?? "") > 1000;
      return {
        id: row.id,
        by: row.user?.login ?? "",
        at: row.created_at ?? "",
        ...(() => {
          const place = parseRefComment(row.body ?? "");
          if (!proposal && place.ref && place.text.startsWith(NOTE_FYI)) {
            return { ...place, informational: true, text: place.text.slice(NOTE_FYI.length).trimStart() };
          }
          return { ...place, text: withoutProposalMarker(place.text) };
        })(),
        raw: row.body ?? "",
        ...(proposal ? { proposal, proposalVersion, accepted: accepted.has(JSON.stringify([row.id, proposalVersion])) } : {}),
        ...(resolved ? { resolved } : {}),
        ...(kept.has(row.id) ? { glossary: kept.get(row.id)! } : {}),
        ...(edited ? { edited } : {}),
      };
    });
}

/**
 * Whether somebody else said something about the same place after this comment: an answer to it, which would speak
 * of words the comment no longer says if it changed. About the whole draft, whatever else is said about the whole.
 */
function answered(comment: ReviewComment, all: ReviewComment[]): boolean {
  return all.some((other) => other.id > comment.id && other.ref === comment.ref && !same(other.by, comment.by));
}

/**
 * Who may change or take back a comment, and until when (6 November 2026: a reviewer of Nehemiah left one she could
 * not correct). Only whoever wrote it, and only while it is still just what they said:
 * - the review is open (`reviewOpen`: its step not finished, the work not handed in); once it is finished, what
 *   was said there is the record of it;
 * - nobody answered it in the same place, and it was not given as resolved: the author already acted on it as it
 *   was, and changing it would leave the answer or the correction speaking of something else;
 * - it did not become a rule of the team or a decision of the glossary (`kept`), which were copied from its words;
 * - it is not the message the app writes by itself when changes are asked for (`isBareRequest`).
 */
export function canEditComment(comment: ReviewComment, all: ReviewComment[], login: string, opts: { reviewOpen: boolean; kept?: boolean; used?: boolean }): boolean {
  if (!opts.reviewOpen || !login.trim() || !same(comment.by, login)) return false;
  if (comment.accepted || comment.resolved || comment.glossary !== undefined || opts.kept || opts.used || isBareRequest(comment)) return false;
  return !answered(comment, all);
}

/** «@abelper8 Pido cambios: »: what a comment that asks for changes starts with, which an edit keeps. */
const REQUEST_LEAD = /^(?:@\S+\s+)?(?:Pido cambios|Peço mudanças):\s+/;

export function quotedDraft(text: string) {
  return /^> ([^*\n]*)\*\*([^*\n]+)\*\*([^*\n]*)\n\n([\s\S]+)\n<!--ip-quote:([0-9a-f]+):(\d+):(\d+)-->$/.exec(text);
}

/** What a comment says, apart from what it starts with when it asked for changes: the words that may be edited. */
export function commentWords(comment: Pick<ReviewComment, "text">): { lead: string; words: string } {
  const lead = REQUEST_LEAD.exec(comment.text)?.[0] ?? "";
  const body = comment.text.slice(lead.length);
  return { lead, words: quotedDraft(body)?.[4] ?? body };
}

/** The comment as it is to be kept after an edit: the same place, the same request for changes, the new words. */
export function editedCommentBody(comment: Pick<ReviewComment, "text" | "raw">, words: string): string {
  const raw = (comment.raw ?? comment.text).trimEnd();
  // What comes before the text is the place it is about (`**NEH 1:3** — `), as it was written.
  const head = raw.endsWith(comment.text) ? raw.slice(0, raw.length - comment.text.length) : "";
  const { lead } = commentWords(comment);
  const body = comment.text.slice(lead.length);
  const quote = quotedDraft(body);
  const revised = quote ? body.slice(0, body.indexOf("\n\n") + 2) + words.trim() + body.slice(body.lastIndexOf("\n<!--ip-quote:")) : words.trim();
  return head + lead + revised;
}

/**
 * The message the review writes by itself when changes are asked for from the foot of the screen («Te dejé 2
 * comentarios en el borrador», «Quedan 3 partes sin traducir»), in either language. It tells the author to look,
 * and asks nothing of its own: whether a part is still to be translated is seen in the draft, not in a comment.
 * The Spanish became «Le dejé» on 9 November; «Te dejé» stays in the comments published before, so both are read.
 */
const BARE_REQUEST =
  /^(?:@\S+\s+)?(?:Pido cambios|Peço mudanças):\s+(?:(?:Te|Le) dejé \d+ comentarios? en el borrador|Deixei \d+ comentários? no rascunho|Quedan? \d+ partes? sin traducir|Faltam? \d+ partes? por traduzir)\.$/;

/** Whether a comment only says «I asked for changes: look at my comments», with nothing to attend in itself. */
export function isBareRequest(comment: Pick<ReviewComment, "ref" | "text">): boolean {
  return !comment.ref && BARE_REQUEST.test(comment.text.trim());
}

/**
 * The comments that hold a review: what somebody other than the author said, and has not been given as resolved.
 * What the author writes there is an answer, and holds nothing. Nor does the message that only says changes were
 * asked for: it had to be marked as resolved like the comments it pointed to, one more touch for nothing.
 */
export function openComments(
  comments: ReviewComment[],
  draftAuthor?: string,
  textAt?: (ref: string) => PieceText | undefined,
  frozen?: boolean,
): ReviewComment[] {
  return comments.filter((comment) => {
    if (comment.informational || comment.resolved || same(comment.by, draftAuthor) || isBareRequest(comment)) return false;
    // A proposal that the piece now says is used. Once the step is closed it is not compared with anything.
    if (comment.proposal && (comment.accepted || frozen || (textAt && proposalUsed(comment.proposal, textAt(comment.ref))))) return false;
    return true;
  });
}

/**
 * Who may give a comment as resolved, or open it again: whoever made it, and a person who coordinates (for a comment
 * whose writer is no longer there). Never the author of the draft, whose part is to answer it.
 */
export function canResolveComment(comment: ReviewComment, login: string, opts: { draftAuthor?: string; canManage?: boolean }): boolean {
  if (comment.informational || isBareRequest(comment)) return false;
  if (!login.trim() || same(login, opts.draftAuthor) || same(comment.by, opts.draftAuthor)) return false;
  return same(comment.by, login) || Boolean(opts.canManage);
}

/**
 * The comment that says what another one became in the glossary, to be written on the review. `decision`: as it is
 * read beside a verse («Messiah» → «Mesías»); `entry`: the id of the entry.
 */
export function glossaryComment(comment: ReviewComment, issueNumber: number, decision: string, entry: string): string {
  return formatChatEvent({ type: COMMENT_IN_GLOSSARY, emitter: "tas", issue: issueNumber, summary: `En el glosario: ${decision}`, data: { comment: comment.id, entry } });
}

/** The comment that gives another one as resolved (or opens it again), to be written on the review. */
export function resolutionComment(comment: ReviewComment, issueNumber: number, reopen = false): string {
  const said = comment.text.replace(/\s+/g, " ").trim();
  const short = said.length > 80 ? `${said.slice(0, 79).trimEnd()}…` : said;
  return formatChatEvent({
    type: reopen ? COMMENT_REOPENED : COMMENT_RESOLVED,
    emitter: "tas",
    issue: issueNumber,
    summary: `${reopen ? "Comentario reabierto" : "Comentario resuelto"}: ${short}`,
    data: { comment: comment.id },
  });
}
