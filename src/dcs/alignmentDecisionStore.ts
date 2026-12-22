import {
  createIssueComment,
  createOrUpdateContents,
  editIssue,
  editIssueComment,
  getContents,
  getRawContent,
  listIssueComments,
  type DcsIssue,
} from "@ip-lms/dcs-client";
import { tokenizeDocument } from "@usfm-tools/editor-core";
import type { AlignmentGroup } from "@usfm-tools/types";
import type { GtSession } from "./auth";
import { dcsConfig } from "./config";
import { appendMyDecision, isShaConflict, readRepoFile, saveCorrection, type RepoTarget } from "./afinacionStore";
import { alignmentOfDraft, draftVerseKey, saveVerseAlignment, verseKey, type AlignmentSourceRef } from "./alignmentStore";
import { spanOfSid } from "../domain/joinedVerses";
import { closeIssue, createDecisionIssue, loadPmConfig } from "./issues";
import { alignmentHash, groupsToLines } from "../domain/alignmentHash";
import {
  decisionLevels,
  DECISION_DAYS,
  PROPOSALS_DIR,
  PROPOSAL_SCHEMA,
  RESULT_SCHEMA,
  deadlineFrom,
  newDecisionId,
  outcomeOf,
  mayBeNearDeadline,
  parseProposalFilename,
  reminderDue,
  remindsByItself,
  waitingOn,
  proposalPath,
  resultPath,
  type DecisionKind,
  type DecisionOptionId,
  type DecisionOutcome,
  type DecisionThresholds,
  type DecisionVote,
  type ProposalFile,
  type ResultFile,
} from "../domain/alignmentDecision";
import { formatChatEvent, parseChatEvent } from "../domain/chatEvent";
import {
  buildCloseEvent,
  buildDecisionEvent,
  buildEditEvent,
  buildVoteEvent,
  buildWithdrawEvent,
  decisionId,
  decisionTitle,
  alineacionDecisionData,
  editsText,
  readDecisionThread,
  type DecisionEventData,
  rewordedData,
} from "../domain/chatEvents/alineacionDecision";
import { groupsAfterTextEdit, sameText, tokensFromText, viewFromTokens, type DecisionView } from "../domain/verseEditView";
import { flatText, normLines } from "../domain/verseCorrection";
import { originalTextRef } from "../domain/sourcePackage";
import { commentToItem, type ThreadItem } from "../domain/conversation";
import { PM_REPO_NAME } from "../domain/types";
import { getPmIssue } from "./portionPr";
import { tryParseUsj } from "../domain/usfmAst";
import { decisionFacts, outsideComment, proposedComment, remindedLately, remindedOf, reminderComment, resultComment, type ThreadComment } from "../domain/systemComment";
import { postSystemComment } from "./systemComment";

/**
 * A proposal or objection about the alignment of a verse, as a decision of the team.
 * The conversation and the votes live in a subtarea (issue); what must travel with the
 * text — the proposed alignment and what was decided — lives in the text repository,
 * each file written once by one person.
 */

const isNotFound = (err: unknown) => typeof err === "object" && err !== null && (err as { status?: number }).status === 404;

async function writeNewFile(session: GtSession, target: RepoTarget, path: string, content: string, message: string): Promise<boolean> {
  try {
    await createOrUpdateContents(dcsConfig(session.host), target.owner, target.repo, path, {
      content,
      message,
      branch: target.branch,
      token: session.token,
    });
    return true;
  } catch (err) {
    // Somebody wrote it first (two people closing at once): it is already there, which is fine.
    if (isShaConflict(err)) return false;
    throw err;
  }
}

/** The words of one verse of the group draft, to hash what the verse looks like now. */
export function draftWordsOf(usfm: string, chapter: number, verse: number): string[] {
  const usj = tryParseUsj(usfm);
  if (!usj) return [];
  const tokens = tokenizeDocument(usj);
  // A verse written as one with others is found by any of its numbers.
  const sid = Object.keys(tokens).find((k) => {
    const span = spanOfSid(k, chapter);
    return span && span.from <= verse && span.to >= verse;
  });
  return sid ? tokens[sid]!.map((t) => t.surface) : [];
}

/** Hash of the alignment of a verse as it is in the group draft right now. */
export function currentVerseHash(usfm: string, book: string, chapter: number, verse: number, source: AlignmentSourceRef): string {
  const saved = alignmentOfDraft(usfm, book, source).verses[draftVerseKey(usfm, book, chapter, verse)] ?? [];
  return alignmentHash(draftWordsOf(usfm, chapter, verse), saved);
}

/** The people a comment tells, written so that Door43 tells them: «@ana @bea». Nothing when it tells nobody. */
function named(mentions: string[] | undefined): string {
  const missing = (mentions ?? []).filter(Boolean);
  return missing.length ? `\n\n${missing.map((login) => `@${login}`).join(" ")}` : "";
}

export type OpenDecisionParams = {
  session: GtSession;
  pmOrg: string;
  task: { projectId: string; taskId: string; taskName: string; resource: "tpl" | "tps"; parentIssue: number };
  target: RepoTarget;
  draftFilepath: string;
  source: AlignmentSourceRef;
  book: string;
  chapter: number;
  verse: number;
  kind: DecisionKind;
  note: string;
  baseHash: string;
  /** The alignment of the verse now (for the card). */
  before: AlignmentGroup[];
  /** Proposals: the alignment wanted (over the new text, when the text changes). */
  proposed?: AlignmentGroup[];
  /** The words of the verse as the card draws them. */
  view: DecisionView;
  /** The text of the verse now, and the text proposed (omit it to leave the text as it is). */
  oldText: string;
  newText?: string;
  /**
   * A text proposal written in the verse field, in its lines (#259): applied on those lines, not spread over the ones
   * the verse had; `leads` are the marks of the source for a line added.
   */
  lines?: boolean;
  leads?: string[];
  /** Objections: the words of the original it is about. */
  words?: string[];
  /** Who aligned the verse (they are told, and do not count as independent). */
  aligners: string[];
  /** The people of the team that has the task: told when the decision opens and when it is applied. */
  tell?: string[];
  thresholds: DecisionThresholds;
  now?: Date;
  /**
   * One of the proposals of the list `task.parentIssue` is (`proposalList.ts`), opened among many at once: it is
   * read in that list, nobody is told of each one, and the list is not written to for each.
   */
  listed?: boolean;
  /** A suggestion from outside the organization: the issue its author is answered in when it is decided. */
  outside?: DecisionEventData["outside"];
  /** Whoever opens it says so in the subtarea themselves, with what it changes (the tuning tools do). */
  quietParent?: boolean;
};

/**
 * Sends a proposal or an objection: saves it in the text repository, records the sender's
 * own answer, opens the subtarea for the team and posts the card with the votes.
 */
export async function openAlignmentDecision(params: OpenDecisionParams): Promise<{ id: string; issue: DcsIssue; card: ThreadItem }> {
  const { session, pmOrg, target } = params;
  const now = params.now ?? new Date();
  const book = params.book.toUpperCase();
  const note = params.note.trim();
  // A proposal says itself in the words it moves; why is said only if wanted (#268: «Creo que va de otra manera»). An
  // objection is only what is written.
  if (!note && params.kind === "objection") throw new Error("Escribe qué quieres cambiar y por qué.");
  /** The why, quoted, after the title; nothing when there is none. */
  const quoted = note ? `\n\n> ${note.replace(/\n/g, "\n> ")}` : "";
  if (params.kind === "proposal" && !params.proposed) throw new Error("Falta la alineación propuesta.");
  const id = newDecisionId(session.username, now);
  const path = proposalPath(book, params.chapter, params.verse, id);

  const data: DecisionEventData = {
    id,
    kind: params.kind,
    book,
    chapter: params.chapter,
    verse: params.verse,
    by: session.username,
    note,
    baseHash: params.baseHash,
    path,
    before: groupsToLines(params.before),
    after: params.proposed ? groupsToLines(params.proposed) : [],
    groupsBefore: params.before,
    groupsAfter: params.proposed ?? params.before,
    view: params.view,
    oldText: params.oldText,
    newText: params.kind === "proposal" && params.newText ? params.newText : params.oldText,
    words: params.words ?? [],
    deadline: deadlineFrom(now, DECISION_DAYS),
    thresholds: params.thresholds,
    aligners: params.aligners,
    tell: params.tell ?? [],
    draft: { owner: target.owner, repo: target.repo, branch: target.branch, filepath: params.draftFilepath },
    source: params.source,
    parentIssue: params.task.parentIssue,
    ...(params.outside ? { outside: params.outside } : {}),
  };
  const issue = await createDecisionIssue(session, pmOrg, {
    projectId: params.task.projectId,
    taskId: params.task.taskId,
    taskName: params.task.taskName,
    resource: params.task.resource,
    book,
    chapter: params.chapter,
    verse: params.verse,
    decisionId: id,
    title: `${book} ${params.chapter}:${params.verse} · Decidir: ${params.kind === "proposal" ? "propuesta" : "objeción"} de @${session.username}`,
    text: `${decisionTitle(data)}.${quoted}\n\nEl equipo decide aquí, con comentarios y un voto por persona.`,
    ...(params.task.parentIssue ? { parentIssue: params.task.parentIssue } : {}),
    ...(params.listed ? { listed: true } : {}),
  });
  const file: ProposalFile = {
    schema: PROPOSAL_SCHEMA,
    id,
    kind: params.kind,
    book,
    chapter: params.chapter,
    verse: params.verse,
    by: session.username,
    createdAt: now.toISOString(),
    baseHash: params.baseHash,
    note,
    issue: issue.number,
    ...(params.kind === "proposal" ? { proposed: params.proposed } : { words: params.words ?? [] }),
    ...(params.kind === "proposal" && params.newText ? { oldText: params.oldText, newText: params.newText } : {}),
    ...(params.kind === "proposal" && params.lines ? { lines: true, ...(params.leads?.length ? { leads: params.leads } : {}) } : {}),
  };
  await writeNewFile(session, target, path, `${JSON.stringify(file, null, 2)}\n`, `TAS: ${params.kind === "proposal" ? "propuesta" : "objeción"} ${book} ${params.chapter}:${params.verse} · ${id}`);

  // The sender's own answer: it keeps the verse from being agreed while the team decides.
  await appendMyDecision(session, target, book, {
    itemId: `al:${params.chapter}:${params.verse}`,
    ref: { start: { chapter: params.chapter, verse: params.verse } },
    sessionId: String(params.task.parentIssue || params.task.taskId),
    stageId: "afinacion",
    status: params.kind === "proposal" ? "revise" : "rejected",
    reviewer: session.username,
    timestamp: now.toISOString(),
    ...(note ? { note } : {}),
    textHash: params.baseHash,
    proposalId: id,
  });

  const event = buildDecisionEvent(data, issue.number);
  const comment = await createIssueComment(
    dcsConfig(session.host),
    pmOrg,
    PM_REPO_NAME,
    issue.number,
    // The people told are named where Door43 reads them: a mention it does not see is a notice nobody gets.
    formatChatEvent(event, { visible: `${event.summary}${quoted}${named(params.listed ? [] : event.mentions)}` }),
    session.token,
  );
  if (params.task.parentIssue && !params.listed && !params.quietParent) {
    // Said by Taller in the subtarea it was proposed from (`systemComment.ts`).
    const parent = params.task.parentIssue;
    await postSystemComment(
      session,
      { tipo: "propuesta-en-origen", org: pmOrg, repo: PM_REPO_NAME, numero: parent, datos: { decision: issue.number, id } },
      () => proposedComment({ by: session.username, parent, thread: issue.number, card: data }).body,
    ).catch(() => undefined);
  }
  return { id, issue, card: commentToItem(comment, "issue", { owner: pmOrg, repo: PM_REPO_NAME }) };
}

/** Every proposal and result saved for a book, to know what is open and what was decided. */
export async function loadProposalFiles(session: GtSession, target: RepoTarget, book: string, strictVerse?: { chapter: number; verse: number }): Promise<{ proposals: ProposalFile[]; results: ResultFile[] }> {
  const code = book.trim().toUpperCase();
  let names: { name: string; path: string }[] = [];
  try {
    const listing = await getContents(dcsConfig(session.host), target.owner, target.repo, PROPOSALS_DIR, { ref: target.branch, token: session.token });
    names = (Array.isArray(listing) ? listing : []).filter((e) => e.type === "file").map((e) => ({ name: e.name, path: e.path }));
  } catch (err) {
    if (isNotFound(err)) return { proposals: [], results: [] };
    throw err;
  }
  const proposals: ProposalFile[] = [];
  const results: ResultFile[] = [];
  await Promise.all(
    names.map(async (entry) => {
      const parts = parseProposalFilename(entry.name);
      if (!parts || parts.book !== code) return;
      if (strictVerse && (parts.chapter !== strictVerse.chapter || parts.verse !== strictVerse.verse)) return;
      try {
        const raw = JSON.parse(await getRawContent(dcsConfig(session.host), target.owner, target.repo, entry.path, { ref: target.branch, token: session.token })) as unknown;
        if (parts.part === "proposal") proposals.push(raw as ProposalFile);
        else results.push(raw as ResultFile);
      } catch (err) {
        if (strictVerse) throw err;
        /* an unreadable file is skipped: it cannot settle or block anything */
      }
    }),
  );
  return { proposals, results };
}

/** The votes so far and, if it is over, the closing event, read from the decision's thread. */
export async function readDecisionVotes(session: GtSession, pmOrg: string, threadIssue: number, id: string) {
  const comments = await listIssueComments(dcsConfig(session.host), pmOrg, PM_REPO_NAME, threadIssue, session.token);
  const events = comments.flatMap((c) => {
    const event = parseChatEvent(c.body);
    return event ? [{ event, at: c.created_at ?? "" }] : [];
  });
  return readDecisionThread(events, id);
}

export async function postVote(session: GtSession, pmOrg: string, threadIssue: number, data: DecisionEventData, option: DecisionOptionId, reason?: string): Promise<ThreadItem> {
  const event = buildVoteEvent({ issue: threadIssue, data, by: session.username, option, reason });
  // The reason of a no is said to whoever proposed, where Door43 reads it.
  const comment = await createIssueComment(dcsConfig(session.host), pmOrg, PM_REPO_NAME, threadIssue, formatChatEvent(event, event.mentions?.length ? { visible: `${event.summary}${named(event.mentions)}` } : undefined), session.token);
  return commentToItem(comment, "issue", { owner: pmOrg, repo: PM_REPO_NAME });
}

/** Withdraws, for the team, the vote against of somebody who is not there to withdraw it; they are told. */
export async function postWithdrawal(session: GtSession, pmOrg: string, threadIssue: number, data: DecisionEventData, of: string, reason: string): Promise<ThreadItem> {
  const event = buildWithdrawEvent({ issue: threadIssue, data, of, by: session.username, reason });
  const comment = await createIssueComment(dcsConfig(session.host), pmOrg, PM_REPO_NAME, threadIssue, formatChatEvent(event, { visible: `${event.summary}${named(event.mentions ?? [])}` }), session.token);
  return commentToItem(comment, "issue", { owner: pmOrg, repo: PM_REPO_NAME });
}

/**
 * Words a proposal again, in its own conversation: the next version, as a card of the same decision. The card
 * before it stays in the conversation as it was, without its buttons, so every wording the proposal had can be
 * read, and gone back to (`text` is then the text of that one). Nothing is written to the draft, and the verse the
 * proposal starts from is the same; the votes are asked again, and the team is told.
 */
export async function rewordProposal(params: { session: GtSession; pmOrg: string; threadIssue: number; data: DecisionEventData; text: string; note?: string; now?: Date }): Promise<ThreadItem> {
  const { session, pmOrg, data } = params;
  const text = params.text.replace(/\s+/g, " ").trim();
  if (data.kind !== "proposal" || !editsText(data)) throw new Error("Solo una propuesta que cambia el texto se puede escribir de otra forma.");
  if (!text) throw new Error("Escribe cómo quedaría el versículo.");
  if (sameText(text, data.newText)) throw new Error("Esa es la versión que ya se está decidiendo.");
  if (sameText(text, data.oldText)) throw new Error("Eso es lo que el versículo dice ahora: para dejarlo así, vota en contra de la propuesta.");
  const now = params.now ?? new Date();
  const sid = verseKey(data.book, data.chapter, data.verse);
  const groups = groupsAfterTextEdit(data.groupsBefore, data.oldText, text);
  const next = rewordedData(data, {
    by: session.username,
    text,
    note: params.note?.trim() || "",
    now,
    deadline: deadlineFrom(now, DECISION_DAYS),
    links: { groups, lines: groupsToLines(groups), draft: viewFromTokens({ rtl: data.view.rtl, original: [], gloss: [], draftBefore: [], draftAfter: tokensFromText(text, sid) }).draftAfter },
  });
  const event = buildDecisionEvent(next, params.threadIssue);
  const comment = await createIssueComment(dcsConfig(session.host), pmOrg, PM_REPO_NAME, params.threadIssue, formatChatEvent(event, { visible: `${event.summary}\n\n> ${text}${named(event.mentions)}` }), session.token);
  return commentToItem(comment, "issue", { owner: pmOrg, repo: PM_REPO_NAME });
}

/**
 * Whoever made a proposal puts it right before anybody has voted on it: its wording and what it says, in the card
 * itself, the file the proposal is applied from and the subtarea. Nothing is kept of what it said before, since
 * nobody answered it; the team is told it changed. With a vote given it is worded again instead (`rewordProposal`),
 * so that nobody's vote is counted for words they did not see. `commentId` is the card's comment.
 */
export async function editProposal(params: { session: GtSession; pmOrg: string; threadIssue: number; commentId: number; data: DecisionEventData; text: string; note: string }): Promise<ThreadItem[]> {
  const { session, pmOrg, data } = params;
  const text = params.text.replace(/\s+/g, " ").trim();
  const note = params.note.trim();
  if (data.kind !== "proposal" || !editsText(data)) throw new Error("Solo una propuesta que cambia el texto se puede editar.");
  if (!text) throw new Error("Escribe cómo quedaría el versículo.");
  if (sameText(text, data.oldText)) throw new Error("Eso es lo que el versículo dice ahora: no hay nada que proponer.");
  if (!note) throw new Error("Di por qué se propone.");
  const sid = verseKey(data.book, data.chapter, data.verse);
  const groups = groupsAfterTextEdit(data.groupsBefore, data.oldText, text);
  const next: DecisionEventData = {
    ...data,
    newText: text,
    note,
    groupsAfter: groups,
    after: groupsToLines(groups),
    view: { ...data.view, draftAfter: viewFromTokens({ rtl: data.view.rtl, original: [], gloss: [], draftBefore: [], draftAfter: tokensFromText(text, sid) }).draftAfter },
  };
  const config = dcsConfig(session.host);
  const event = buildDecisionEvent(next, params.threadIssue);
  // Nobody is named again: whoever was told of it reads it where they were told.
  const card = await editIssueComment(config, pmOrg, PM_REPO_NAME, params.commentId, formatChatEvent(event, { visible: `${event.summary}\n\n> ${text}` }), session.token);
  // The first wording is applied from its file: it says the wording edited.
  if ((data.version ?? 1) === 1) {
    const target: RepoTarget = { owner: data.draft.owner, repo: data.draft.repo, branch: data.draft.branch };
    const saved = await readRepoFile(session, target, data.path);
    if (saved) {
      // Edited in one line, the wording no longer has the lines it was written in: it is applied as one text.
      const { lines: _lines, leads: _leads, ...kept } = JSON.parse(saved.text) as ProposalFile;
      const file = { ...kept, proposed: groups, newText: text, note };
      await createOrUpdateContents(config, target.owner, target.repo, data.path, { content: `${JSON.stringify(file, null, 2)}\n`, message: `TAS: propuesta editada ${data.book} ${data.chapter}:${data.verse} · ${data.id}`, branch: target.branch, sha: saved.sha, token: session.token });
    }
  }
  // What the subtarea says above its marker, for whoever reads it on Door43.
  const issue = await getPmIssue(session, pmOrg, params.threadIssue).catch(() => null);
  const at = issue?.body?.indexOf("<!-- gateway-work-order") ?? -1;
  if (issue && at >= 0) {
    await editIssue(config, pmOrg, PM_REPO_NAME, params.threadIssue, { token: session.token, body: `${decisionTitle(next)}.\n\n> ${note.replace(/\n/g, "\n> ")}\n\nEl equipo decide aquí, con comentarios y un voto por persona.\n\n${issue.body!.slice(at)}` }).catch(() => undefined);
  }
  const told = await createIssueComment(config, pmOrg, PM_REPO_NAME, params.threadIssue, formatChatEvent(buildEditEvent({ issue: params.threadIssue, data, by: session.username })), session.token);
  return [commentToItem(card, "issue", { owner: pmOrg, repo: PM_REPO_NAME }), commentToItem(told, "issue", { owner: pmOrg, repo: PM_REPO_NAME })];
}

/**
 * Proposes another wording for a verse from a screen that has no alignment at hand (the group reading, the
 * review of challenges and key terms). A correction is a proposal: it reaches the draft when the team agrees to
 * it. The verse is read from the draft as it is now, so the proposal is tied to that text; what is aligned of
 * the words that stay is kept when it is applied, as with a proposal made while aligning.
 */
export async function openTextProposal(params: {
  session: GtSession;
  pmOrg: string;
  task: OpenDecisionParams["task"];
  target: RepoTarget;
  draftFilepath: string;
  book: string;
  chapter: number;
  verse: number;
  oldText: string;
  newText: string;
  /** Written in the verse field: the texts are in their lines, and are applied so. */
  lines?: boolean;
  leads?: string[];
  note: string;
  tell?: string[];
  thresholds: DecisionThresholds;
  now?: Date;
  listed?: boolean;
  outside?: DecisionEventData["outside"];
  quietParent?: boolean;
}): Promise<{ id: string; issue: DcsIssue; card: ThreadItem }> {
  const { session, target } = params;
  const current = await readRepoFile(session, target, params.draftFilepath);
  if (!current) throw new Error("No se encontró el borrador grupal de este libro.");
  const ref = originalTextRef(params.book);
  const source: AlignmentSourceRef = { id: `${ref.owner}/${ref.repo}`, layerDir: ref.repo };
  const sid = draftVerseKey(current.text, params.book, params.chapter, params.verse);
  const before = alignmentOfDraft(current.text, params.book, source).verses[sid] ?? [];
  return openAlignmentDecision({
    session,
    pmOrg: params.pmOrg,
    task: params.task,
    target,
    draftFilepath: params.draftFilepath,
    source,
    book: params.book,
    chapter: params.chapter,
    verse: params.verse,
    kind: "proposal",
    note: params.note,
    baseHash: currentVerseHash(current.text, params.book, params.chapter, params.verse, source),
    before,
    proposed: groupsAfterTextEdit(before, flatText(params.oldText), flatText(params.newText)),
    // The card shows the two wordings; the boxes of the original are drawn only where somebody was aligning.
    view: viewFromTokens({ rtl: ref.repo === "hbo_uhb", original: [], gloss: [], draftBefore: tokensFromText(params.oldText, sid), draftAfter: tokensFromText(params.newText, sid) }),
    oldText: params.oldText,
    newText: params.newText,
    ...(params.lines ? { lines: true, ...(params.leads?.length ? { leads: params.leads } : {}) } : {}),
    aligners: [],
    tell: params.tell,
    thresholds: params.thresholds,
    now: params.now,
    listed: params.listed,
    outside: params.outside,
    quietParent: params.quietParent,
  });
}

/**
 * Ends the decision. An accepted proposal is applied to the group draft only if the verse
 * is still as it was when the proposal was made; otherwise it expires. The outcome is
 * written once in the text repository and the subtarea is closed with a summary.
 */
export async function closeAlignmentDecision(params: {
  session: GtSession;
  pmOrg: string;
  threadIssue: number;
  data: DecisionEventData;
  option: DecisionOptionId;
  how: "consenso" | "coordinacion";
}): Promise<{ outcome: DecisionOutcome; items: ThreadItem[] }> {
  const { session, pmOrg, data } = params;
  const target: RepoTarget = { owner: data.draft.owner, repo: data.draft.repo, branch: data.draft.branch };
  let outcome = outcomeOf(data.kind, params.option);
  let newHash: string | undefined;

  if (outcome === "aceptada") {
    const current = await readRepoFile(session, target, data.draft.filepath);
    if (!current) throw new Error("No se encontró el borrador grupal de este libro.");
    if (currentVerseHash(current.text, data.book, data.chapter, data.verse, data.source) !== data.baseHash) {
      outcome = "caducada";
    } else {
      const proposalFile = await readRepoFile(session, target, data.path);
      const saved0 = proposalFile ? (JSON.parse(proposalFile.text) as ProposalFile) : null;
      // A proposal worded again in its conversation is the one of its card: the file keeps the first wording.
      const reworded = (data.version ?? 1) > 1;
      const proposed = reworded ? data.groupsAfter : (saved0?.proposed ?? null);
      if (!proposed) throw new Error("No se pudo leer la propuesta guardada.");
      // A proposal that edits the text writes the text first (the links of the words that did not
      // change are kept), and then the alignment the proposer wants over the new words.
      const newText = reworded ? data.newText : (saved0?.newText ?? data.newText);
      // Written in the verse field, it is applied on its lines, and a line moved is a change too (#259). Worded
      // again in the conversation it is one line: it is spread over the verse's lines as before.
      const inLines = saved0?.lines === true && !reworded;
      const oldText = saved0?.oldText ?? data.oldText;
      if (editsText({ kind: data.kind, oldText, newText }) || (inLines && normLines(oldText) !== normLines(newText))) {
        await saveCorrection({
          session,
          target,
          filepath: data.draft.filepath,
          book: data.book,
          chapter: data.chapter,
          verse: data.verse,
          text: newText,
          proposedBy: data.by,
          reason: `propuesta de @${data.by} aceptada por el equipo`,
          before: oldText,
          ...(inLines ? { lines: true, ...(saved0?.leads?.length ? { leads: saved0.leads } : {}) } : {}),
        });
      }
      if (proposed.length || data.groupsBefore.length) {
        const saved = await saveVerseAlignment({
          session,
          target,
          filepath: data.draft.filepath,
          book: data.book,
          chapter: data.chapter,
          verse: data.verse,
          groups: proposed,
          proposedBy: data.by,
          source: data.source,
        });
        newHash = currentVerseHash(saved.usfm, data.book, data.chapter, data.verse, data.source);
      } else {
        // A verse nobody has aligned yet has no links to write: only its text changed. Writing none would send
        // the verse through the alignment writer for nothing, and that writer does not keep the lines of a poem.
        const after = await readRepoFile(session, target, data.draft.filepath);
        newHash = after ? currentVerseHash(after.text, data.book, data.chapter, data.verse, data.source) : undefined;
      }
    }
  }

  const result: ResultFile = {
    schema: RESULT_SCHEMA,
    id: data.id,
    kind: data.kind,
    book: data.book,
    chapter: data.chapter,
    verse: data.verse,
    outcome,
    by: session.username,
    how: params.how,
    at: new Date().toISOString(),
    proposer: data.by,
    baseHash: data.baseHash,
    issue: params.threadIssue,
    ...(newHash ? { newHash } : {}),
  };
  await writeNewFile(session, target, resultPath(data.book, data.chapter, data.verse, data.id), `${JSON.stringify(result, null, 2)}\n`, `TAS: decisión ${data.book} ${data.chapter}:${data.verse} · ${outcome} · ${data.id}`);

  const event = buildCloseEvent({ issue: params.threadIssue, data, outcome, how: params.how, by: session.username, aligners: data.aligners });
  const comment = await createIssueComment(dcsConfig(session.host), pmOrg, PM_REPO_NAME, params.threadIssue, formatChatEvent(event, { visible: `${event.summary}${named(event.mentions)}` }), session.token);
  await closeIssue(session, pmOrg, params.threadIssue).catch(() => undefined);
  // How it ended is said by Taller where it was proposed from, and to whoever suggested it from outside, in their issue
  // (`systemComment.ts`); their suggestion is closed there by whoever confirmed it.
  const closed = { outcome, how: params.how, by: session.username };
  if (data.parentIssue) {
    const parent = data.parentIssue;
    await postSystemComment(
      session,
      { tipo: "resultado-decision", org: pmOrg, repo: PM_REPO_NAME, numero: parent, datos: { decision: params.threadIssue, id: data.id } },
      () => resultComment({ by: session.username, parent, thread: params.threadIssue, card: data, closed }).body,
    ).catch(() => undefined);
  }
  if (data.outside) {
    const { owner, repo, number } = data.outside;
    await postSystemComment(
      session,
      { tipo: "sugerencia-fuera", org: pmOrg, owner, repo, numero: number, datos: { estado: "decidida", decision: params.threadIssue, id: data.id } },
      () => outsideComment({ by: session.username, estado: "decidida", card: data, outcome, where: { owner, repo, number } }).body,
    ).catch(() => undefined);
    await editIssue(dcsConfig(session.host), owner, repo, number, { token: session.token, state: "closed" }).catch(() => undefined);
  }
  return { outcome, items: [commentToItem(comment, "issue", { owner: pmOrg, repo: PM_REPO_NAME })] };
}

export { decisionId };
export type { DecisionVote };

/**
 * Reminds the people of the team who still have not voted: habilitadas who did not propose and have no vote yet.
 * Taller says it (`systemComment.ts`), once a day at most whoever asks. Returns who was reminded, and `already`
 * when somebody had reminded them in the last day (nobody is reminded if everybody voted or it is over).
 *
 * `auto` is for the app doing it by itself: it only reminds when the deadline is less than a day away (or passed).
 * Without it a person asked for it.
 */
export async function remindDecisionVoters(params: {
  session: GtSession;
  pmOrg: string;
  issue: number;
  team: string[];
  /** The name of the team that has the task: its levels say who is still to be asked. */
  teamName?: string;
  auto?: boolean;
  now?: Date;
}): Promise<{ reminded: string[]; already?: boolean }> {
  const { session, pmOrg, issue } = params;
  const now = params.now ?? new Date();
  const comments = (await listIssueComments(dcsConfig(session.host), pmOrg, PM_REPO_NAME, issue, session.token)) as ThreadComment[];
  const first = comments.map((c) => parseChatEvent(c.body)).map((event) => (event ? alineacionDecisionData(event) : null)).find(Boolean);
  const facts = first ? decisionFacts(comments, first.id) : null;
  if (!facts) throw new Error("Esta subtarea no tiene una decisión abierta.");
  const { card } = facts;
  if (facts.closed) return { reminded: [] };
  const levels = decisionLevels(await loadPmConfig(session, pmOrg).catch(() => null), params.teamName);
  const waiting = waitingOn({ team: params.team, levels, votes: facts.votes, proposer: card.by }).slice(0, 12);
  if (!waiting.length) return { reminded: [] };
  if (remindedLately(facts.lastReminderAt, now)) return { reminded: [], already: true };
  if (params.auto && !reminderDue({ deadline: card.deadline, now, lastReminderAt: facts.lastReminderAt, waiting })) return { reminded: [] };
  const zone = now.getTimezoneOffset();
  const outcome = await postSystemComment(
    session,
    { tipo: "recordatorio-voto", org: pmOrg, repo: PM_REPO_NAME, numero: issue, datos: { id: card.id, faltan: waiting, zona: zone } },
    // With no Taller account the person's app says it, as before: by itself only from somebody of the team who is
    // not one of the people it reminds (`remindsByItself`).
    () => (params.auto && !remindsByItself({ me: session.username, team: params.team, waiting }) ? null : reminderComment({ by: session.username, issue, card, waiting, now, zone }).body),
  );
  // Whoever asked is not among those it names (`remindedOf`).
  if (outcome.estado === "publicado" || outcome.estado === "pendiente") return { reminded: remindedOf(waiting, session.username, card) };
  if (outcome.estado === "rechazado") throw new Error("Taller no pudo publicar el recordatorio.");
  return { reminded: [], already: outcome.estado === "ya-estaba" };
}

const checkedAt = new Map<number, number>();

/**
 * The app reminds by itself when somebody of the team opens it: for each open decision that may be
 * near its deadline, who has not voted is reminded, at most once a day. No server is needed.
 * An issue already looked at in the last hour is not read again.
 */
export async function sweepDecisionReminders(params: {
  session: GtSession;
  pmOrg: string;
  issues: DcsIssue[];
  teamOf: (issue: DcsIssue) => string[];
  teamNameOf?: (issue: DcsIssue) => string | undefined;
  isDecision: (issue: DcsIssue) => boolean;
  now?: Date;
}): Promise<{ issue: number; who: string[] }[]> {
  const now = params.now ?? new Date();
  const out: { issue: number; who: string[] }[] = [];
  for (const issue of params.issues) {
    if (issue.state === "closed" || !params.isDecision(issue) || !mayBeNearDeadline(issue.created_at, now)) continue;
    // Somebody of another team does not even read it: the reminder is never theirs to post (`remindsByItself`).
    if (!remindsByItself({ me: params.session.username, team: params.teamOf(issue), waiting: [] })) continue;
    const last = checkedAt.get(issue.number);
    if (last !== undefined && now.getTime() - last < 3_600_000) continue;
    checkedAt.set(issue.number, now.getTime());
    try {
      const { reminded } = await remindDecisionVoters({ session: params.session, pmOrg: params.pmOrg, issue: issue.number, team: params.teamOf(issue), teamName: params.teamNameOf?.(issue), auto: true, now });
      if (reminded.length) out.push({ issue: issue.number, who: reminded });
    } catch {
      /* a reminder that fails is not worth an error on screen */
    }
  }
  return out;
}

/** For tests: forget which decisions were looked at. */
export function resetDecisionSweep(): void {
  checkedAt.clear();
}
