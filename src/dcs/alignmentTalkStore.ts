import { createOrUpdateContents, deleteContents } from "@ip-lms/dcs-client";
import type { AlignmentGroup } from "@usfm-tools/types";
import type { GtSession } from "./auth";
import { dcsConfig } from "./config";
import { appendMyDecision, isShaConflict, isWriteRace, raceDelay, readRepoFile, type RepoTarget } from "./afinacionStore";
import { saveVerseAlignment, type AlignmentSourceRef } from "./alignmentStore";
import { currentVerseHash, draftWordsOf } from "./alignmentDecisionStore";
import { alignmentHash } from "../domain/alignmentHash";
import { PROPOSAL_SCHEMA, RESULT_SCHEMA, newDecisionId, proposalPath, resultPath, type DecisionKind, type ProposalFile, type ResultFile } from "../domain/alignmentDecision";
import { LATE_RETAKE_MS, lateNoticeLeft, talkItemId, talkLatePath, talkOutcome, type LateClaim, type LateNoticeFile, type TalkTally } from "../domain/alignmentTalk";
import type { ReviewDecision } from "../domain/reviewRound";

/**
 * A conversation in the verse in Door43 (`domain/alignmentTalk.ts`): the suggestion or the doubt is a file in the text
 * repository next to the proposals of today, with no subtarea; each answer goes in its author's decisions file; and
 * how it ended is written once, as a result. Nothing is written to the draft until it is settled.
 */

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/**
 * Writes a file that must not exist yet. `false` when somebody wrote it first: theirs stays. Door43 refuses two writes
 * to one branch at the same moment (409, 422 or 403): then it looks whether the file is there, and tries again a
 * moment later if it is not.
 */
async function writeNewFile(session: GtSession, target: RepoTarget, path: string, content: string, message: string): Promise<boolean> {
  for (let attempt = 1; ; attempt++) {
    try {
      await createOrUpdateContents(dcsConfig(session.host), target.owner, target.repo, path, { content, message, branch: target.branch, token: session.token });
      return true;
    } catch (err) {
      if (!isWriteRace(err)) throw err;
      if (await readRepoFile(session, target, path)) return false;
      if (attempt >= 3) throw err;
      await raceDelay(attempt);
    }
  }
}

/**
 * «No del todo…» in the verse: «Creo que va de otra manera» (a `proposal` with the links wanted) or «Tengo una duda»
 * (an `objection`, its words in `note`). It also keeps the sender's open answer to the verse, which keeps it from being
 * agreed while it is talked over, as a proposal always did.
 */
export async function openVerseTalk(params: {
  session: GtSession;
  target: RepoTarget;
  book: string;
  chapter: number;
  verse: number;
  kind: DecisionKind;
  note: string;
  /** Fingerprint of the verse as it was when the person disagreed: the suggestion applies only to that version. */
  baseHash: string;
  proposed?: AlignmentGroup[];
  aligners: string[];
  sessionId: string;
  now?: Date;
  /**
   * This person's own conversation on the verse, already written, whose answer was not (a write cut off): it is
   * used again, never a second conversation on one verse.
   */
  reuse?: ProposalFile;
}): Promise<{ talk: ProposalFile; answer: ReviewDecision }> {
  const { session, target } = params;
  const note = params.note.trim();
  if (params.kind === "objection" && !note) throw new Error("Escriba su duda.");
  if (params.kind === "proposal" && !params.proposed) throw new Error("Falta la alineación propuesta.");
  const now = params.now ?? new Date();
  const book = params.book.toUpperCase();
  const id = params.reuse?.id ?? newDecisionId(session.username, now);
  const talk: ProposalFile = params.reuse ?? {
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
    via: "talk",
    aligners: [...new Set(params.aligners.filter((a) => a.trim() && a.trim().toLowerCase() !== session.username.toLowerCase()))],
    ...(params.kind === "proposal" ? { proposed: params.proposed } : {}),
  };
  if (!params.reuse) await writeNewFile(session, target, proposalPath(book, params.chapter, params.verse, id), json(talk), `TAS: ${params.kind === "proposal" ? "sugerencia" : "duda"} ${book} ${params.chapter}:${params.verse} · ${id}`);
  const answer: ReviewDecision = {
    itemId: `al:${params.chapter}:${params.verse}`,
    ref: { start: { chapter: params.chapter, verse: params.verse } },
    sessionId: params.sessionId,
    stageId: "afinacion",
    status: params.kind === "proposal" ? "revise" : "rejected",
    reviewer: session.username,
    timestamp: now.toISOString(),
    ...(note ? { note } : {}),
    textHash: talk.baseHash,
    proposalId: id,
  };
  await appendMyDecision(session, target, book, answer);
  return { talk, answer };
}

/**
 * An answer in the conversation, in this person's decisions file: `approved` stands with what was suggested,
 * `rejected` with the verse as it is, `revise` only says something (`note`).
 */
export async function answerVerseTalk(params: { session: GtSession; target: RepoTarget; talk: ProposalFile; status: "approved" | "rejected" | "revise"; note?: string; sessionId: string; now?: Date }): Promise<ReviewDecision> {
  const { talk } = params;
  const note = params.note?.trim();
  if (params.status === "revise" && !note) throw new Error("Escriba un mensaje.");
  const decision: ReviewDecision = {
    itemId: talkItemId(talk.chapter, talk.verse),
    ref: { start: { chapter: talk.chapter, verse: talk.verse } },
    sessionId: params.sessionId,
    stageId: "afinacion",
    status: params.status,
    reviewer: params.session.username,
    timestamp: (params.now ?? new Date()).toISOString(),
    textHash: talk.baseHash,
    proposalId: talk.id,
    ...(note ? { note } : {}),
  };
  await appendMyDecision(params.session, params.target, talk.book, decision);
  return decision;
}

/** The notice file as it is in Door43, with what it says. `null` when there is none. */
async function readLateNotice(session: GtSession, target: RepoTarget, path: string): Promise<{ file: LateNoticeFile | null; sha: string } | null> {
  const there = await readRepoFile(session, target, path);
  if (!there) return null;
  try {
    return { file: JSON.parse(there.text) as LateNoticeFile, sha: there.sha };
  } catch {
    return { file: null, sha: there.sha };
  }
}

/**
 * Takes the notice past its time for this app (`talkLatePath`): the one app that created the file holds it. A file
 * whose notice was never said, taken long enough ago (`lateNoticeLeft`), is taken over by writing this app's name
 * over the very version read: of two apps taking it over at once, one write wins (#284). The times are each
 * device's own clock: one many minutes off may take a notice over while it is being said, a double mention that is
 * better than none.
 */
export async function claimLateNotice(params: { session: GtSession; target: RepoTarget; talk: ProposalFile; now?: Date }): Promise<LateClaim> {
  const { session, target, talk } = params;
  const now = params.now ?? new Date();
  const ended = async () => Boolean(await readRepoFile(session, target, resultPath(talk.book, talk.chapter, talk.verse, talk.id)));
  // Already ended: a screen that has not read it yet says nothing. The notice file goes when it ends, so it no
  // longer stops such a screen by itself. Looked at before and after taking it: a close in between is still
  // possible, only much less likely.
  if (await ended()) return { took: false };
  const path = talkLatePath(talk.book, talk.chapter, talk.verse, talk.id);
  const at = now.toISOString();
  const body: LateNoticeFile = { id: talk.id, by: session.username, at, telling: true };
  const where = `${talk.book} ${talk.chapter}:${talk.verse} · ${talk.id}`;
  /** Taken: unless it ended meanwhile, and then the file just written goes, as the close would have taken it. */
  const taken = async (): Promise<LateClaim> => {
    if (!(await ended())) return { took: true, at };
    await dropLateNotice(session, target, talk).catch(() => undefined);
    return { took: false };
  };
  if (await writeNewFile(session, target, path, json(body), `TAS: plazo vencido ${where}`)) return taken();
  const there = await readLateNotice(session, target, path);
  if (!there) return { took: false };
  const left = lateNoticeLeft(there.file, now);
  if (!left.take) return left.waitMs ? { took: false, waitMs: left.waitMs } : { took: false };
  // A 403 may be Door43 refusing one of two writes to the branch at the same moment: tried once more, a moment later.
  // Twice refused, it is taken as not allowed, and not tried again every ten minutes.
  for (let attempt = 1; ; attempt++) {
    try {
      await createOrUpdateContents(dcsConfig(session.host), target.owner, target.repo, path, { content: json(body), message: `TAS: plazo vencido, retomado ${where}`, sha: there.sha, branch: target.branch, token: session.token });
      return taken();
    } catch (err) {
      // Another app took it first, or saved over it: looked at again later, when it is either said (and nothing is
      // done) or still free to take.
      if (isShaConflict(err)) return { took: false, waitMs: LATE_RETAKE_MS };
      if (!isWriteRace(err)) throw err;
      if (attempt >= 2) return { took: false };
      await raceDelay(attempt);
    }
  }
}

/**
 * Recheck the exact claim before sending, including closure and expiry. This is not a lock across the comment
 * request: a device can suspend after this read, or a close/takeover can race the subsequent comment in Door43.
 */
export async function holdsLateNotice(params: { session: GtSession; target: RepoTarget; talk: ProposalFile; at: string; now?: Date }): Promise<boolean> {
  const { session, target, talk } = params;
  if (await readRepoFile(session, target, resultPath(talk.book, talk.chapter, talk.verse, talk.id))) return false;
  const there = await readLateNotice(session, target, talkLatePath(talk.book, talk.chapter, talk.verse, talk.id));
  const file = there?.file;
  if (!file || file.id !== talk.id || file.at !== params.at || file.by.trim().toLowerCase() !== session.username.trim().toLowerCase() || file.telling !== true || file.told) return false;
  const left = lateNoticeLeft(file, params.now ?? new Date());
  return !left.take && Boolean(left.waitMs);
}

/**
 * The notice was said: written in its file, so no app takes it over. Only over the very claim this app made (`at`):
 * the same person on another device may have taken it over meanwhile. Tried again when Door43 refuses a write made
 * at the same moment as another, since a `told` that is lost lets another app say it again.
 */
export async function markLateNoticeTold(params: { session: GtSession; target: RepoTarget; talk: ProposalFile; at: string; now?: Date }): Promise<void> {
  const { session, target, talk } = params;
  const path = talkLatePath(talk.book, talk.chapter, talk.verse, talk.id);
  // Three tries, the reading included: a network that drops for a moment loses `told` as surely as a race.
  for (let attempt = 1; ; attempt++) {
    try {
      const there = await readLateNotice(session, target, path);
      const mine = there?.file && there.file.at === params.at && there.file.by.trim().toLowerCase() === session.username.trim().toLowerCase();
      if (!there || !mine || there.file!.told) return;
      const told: LateNoticeFile = { ...there.file!, told: (params.now ?? new Date()).toISOString() };
      await createOrUpdateContents(dcsConfig(session.host), target.owner, target.repo, path, { content: json(told), message: `TAS: plazo vencido, avisado ${talk.book} ${talk.chapter}:${talk.verse} · ${talk.id}`, sha: there.sha, branch: target.branch, token: session.token });
      return;
    } catch (err) {
      if (attempt >= 3) throw err;
      await raceDelay(attempt);
    }
  }
}

/** The notice file of a conversation that ended: nothing is left to say, and the files would pile up (#284). */
export async function dropLateNotice(session: GtSession, target: RepoTarget, talk: ProposalFile): Promise<void> {
  const path = talkLatePath(talk.book, talk.chapter, talk.verse, talk.id);
  const there = await readRepoFile(session, target, path);
  if (!there) return;
  await deleteContents(dcsConfig(session.host), target.owner, target.repo, path, { message: `TAS: conversación cerrada, sin aviso de plazo ${talk.book} ${talk.chapter}:${talk.verse} · ${talk.id}`, sha: there.sha, branch: target.branch, token: session.token });
}

/** `sigue`: it looked stale here, but the draft is as it was suggested on: this screen read an older draft. */
export type TalkClose = { outcome: ResultFile["outcome"] | "ya-cerrada" | "sigue"; result?: ResultFile };

/**
 * Ends a settled conversation, once. What was suggested is written into the draft only if the verse is still as it
 * was when it was suggested; otherwise it ends `caducada`, and nothing is written. Two people closing at once write
 * one result; the second finds it there. Whoever comes after a close cut off halfway finishes it.
 */
export async function closeVerseTalk(params: {
  session: GtSession;
  target: RepoTarget;
  draftFilepath: string;
  source: AlignmentSourceRef;
  talk: ProposalFile;
  tally: TalkTally;
  /** The verse changed since it was suggested, outside the conversation: it ends `caducada`, settled or not. */
  stale?: boolean;
  now?: Date;
}): Promise<TalkClose> {
  const { session, target, talk, tally } = params;
  if (!tally.decided && !params.stale) throw new Error("La conversación todavía no se decidió.");
  const path = resultPath(talk.book, talk.chapter, talk.verse, talk.id);
  const there = await readRepoFile(session, target, path);
  if (there) return { outcome: "ya-cerrada", result: JSON.parse(there.text) as ResultFile };
  let outcome: ResultFile["outcome"] = !tally.decided ? "caducada" : talkOutcome(talk, tally.decided);
  if (!tally.decided) {
    // Seen stale by a screen that may have read the draft before it changed: only the draft itself says so.
    const current = await readRepoFile(session, target, params.draftFilepath);
    if (!current) throw new Error("No se encontró el borrador grupal de este libro.");
    if (currentVerseHash(current.text, talk.book, talk.chapter, talk.verse, params.source) === talk.baseHash) return { outcome: "sigue" };
  }
  let newHash: string | undefined;
  if (outcome === "aceptada") {
    const current = await readRepoFile(session, target, params.draftFilepath);
    if (!current) throw new Error("No se encontró el borrador grupal de este libro.");
    const hashNow = currentVerseHash(current.text, talk.book, talk.chapter, talk.verse, params.source);
    const proposed = talk.proposed ?? [];
    if (hashNow === alignmentHash(draftWordsOf(current.text, talk.chapter, talk.verse), proposed)) {
      // Somebody applied it a moment ago and was cut off before writing the result: the draft already has it.
      newHash = hashNow;
    } else if (hashNow !== talk.baseHash) {
      outcome = "caducada";
    } else {
      try {
        const saved = await saveVerseAlignment({ session, target, filepath: params.draftFilepath, book: talk.book, chapter: talk.chapter, verse: talk.verse, groups: proposed, source: params.source });
        newHash = currentVerseHash(saved.usfm, talk.book, talk.chapter, talk.verse, params.source);
      } catch (err) {
        // Two people closing it at once: whoever wrote first also writes the result, which the next reading finds.
        if (!isWriteRace(err)) throw err;
        const after = await readRepoFile(session, target, path);
        if (after) return { outcome: "ya-cerrada", result: JSON.parse(after.text) as ResultFile };
        throw err;
      }
    }
  }
  const result: ResultFile = {
    schema: RESULT_SCHEMA,
    id: talk.id,
    kind: talk.kind,
    book: talk.book,
    chapter: talk.chapter,
    verse: talk.verse,
    outcome,
    by: session.username,
    how: "conversacion",
    at: (params.now ?? new Date()).toISOString(),
    agreed: outcome === "caducada" ? [] : tally.agreed,
    proposer: talk.by,
    baseHash: talk.baseHash,
    ...(newHash ? { newHash } : {}),
  };
  const wrote = await writeNewFile(session, target, path, json(result), `TAS: conversación ${talk.book} ${talk.chapter}:${talk.verse} · ${outcome} · ${talk.id}`);
  if (!wrote) {
    const after = await readRepoFile(session, target, path);
    return { outcome: "ya-cerrada", ...(after ? { result: JSON.parse(after.text) as ResultFile } : {}) };
  }
  // Whoever wrote how it ended takes the notice file away; failing that, it stays, as harmless as before.
  await dropLateNotice(session, target, talk).catch(() => undefined);
  return { outcome, result };
}
