import { createOrUpdateContents } from "@ip-lms/dcs-client";
import type { AlignmentGroup } from "@usfm-tools/types";
import type { GtSession } from "./auth";
import { dcsConfig } from "./config";
import { appendMyDecision, isWriteRace, raceDelay, readRepoFile, saveCorrection, type RepoTarget } from "./afinacionStore";
import { mergeCorrectionLinks } from "../domain/alignmentConflict";
import { alignedVerseUsfm, saveLayerVerse, AlignmentClash, alignmentOfDraft, draftVerseKey, linksFingerprint, saveVerseAlignment, type AlignmentSourceRef } from "./alignmentStore";
import { currentVerseHash, loadProposalFiles } from "./alignmentDecisionStore";
import { dropLateNotice } from "./alignmentTalkStore";
import {
  PROPOSAL_SCHEMA,
  RESULT_SCHEMA,
  newDecisionId,
  proposalPath,
  resultPath,
  type ProposalFile,
  type ResultFile,
} from "../domain/alignmentDecision";
import {
  correctionItemId,
  correctionStanding,
  correctionVersionHash,
  firstOpenCorrection,
  currentVersion,
  draftVerseLines,
  flatText,
  linksAdded,
  normLines,
  openCorrections,
} from "../domain/verseCorrection";
import { groupsAfterTextEdit } from "../domain/verseEditView";
import { withoutPunctuation } from "../domain/alignmentKeep";
import type { CorrectionReason } from "../domain/correctionLog";
import type { ReviewDecision } from "../domain/reviewRound";

/**
 * «El borrador tiene un error» in Door43: the correction is a file in the text repository, next to the proposals of
 * today, and lives there until the team accepts it (or whoever made it withdraws it). Nothing is written to the draft
 * before that, and no subtarea is opened (`domain/verseCorrection.ts`).
 */

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/**
 * Writes a file that must not exist yet. `false` when somebody wrote it first: theirs stays. Door43 answers 409 or
 * 422 to a file that exists, but 422 also to a request it refuses for other reasons: only a file that is there now
 * is taken as somebody else's; anything else is an error, and is said (#261).
 */
async function writeNewFile(session: GtSession, target: RepoTarget, path: string, content: string, message: string): Promise<boolean> {
  try {
    await createOrUpdateContents(dcsConfig(session.host), target.owner, target.repo, path, { content, message, branch: target.branch, token: session.token });
    return true;
  } catch (err) {
    // 403 too: Door43 answers it to one of two people writing to the same branch at the same moment.
    if (isWriteRace(err) && (await readRepoFile(session, target, path).catch(() => null))) return false;
    throw err;
  }
}

/**
 * How long a close may take before whoever comes next takes it over: long enough for a slow close (the redo
 * publishes subtareas) and for clocks a few minutes apart, short enough that a close cut off is finished the same day.
 * A close taken over that comes back finds another lease and stops (`applyAccepted`).
 */
export const FINISH_AFTER_MS = 10 * 60_000;

/** How many times a close asks again for what depended on the text before it gives up and says so. */
export const REDO_TRIES = 3;

/** A close that was cut off after its result was written: its text, its links or the redo may be missing. */
export function closeCutOff(result: Pick<ResultFile, "outcome" | "applying" | "at">, now: Date): boolean {
  return result.outcome === "aceptada" && result.applying === true && now.getTime() - Date.parse(result.at) >= FINISH_AFTER_MS;
}

/** Reads the correction, changes it and writes it back over the version read; another write meanwhile is read again. */
async function rewriteCorrection(session: GtSession, target: RepoTarget, p: Pick<ProposalFile, "book" | "chapter" | "verse" | "id">, message: string, change: (file: ProposalFile) => ProposalFile): Promise<ProposalFile> {
  const path = proposalPath(p.book, p.chapter, p.verse, p.id);
  for (let attempt = 1; attempt <= 4; attempt++) {
    const [saved, closed] = await Promise.all([readRepoFile(session, target, path), readRepoFile(session, target, resultPath(p.book, p.chapter, p.verse, p.id))]);
    if (!saved) throw new Error("No se encontró la corrección.");
    // A screen read before it closed must not change what was applied or taken back.
    if (closed) throw new Error("Esta corrección ya se cerró. Vuelva a abrir la herramienta para ver el versículo como está.");
    const next = change(JSON.parse(saved.text) as ProposalFile);
    try {
      await createOrUpdateContents(dcsConfig(session.host), target.owner, target.repo, path, { content: json(next), message, sha: saved.sha, branch: target.branch, token: session.token });
      return next;
    } catch (err) {
      if (!isWriteRace(err) || attempt === 4) throw err;
      await raceDelay(attempt);
    }
  }
  throw new Error("La corrección cambió mientras se guardaba. Inténtelo de nuevo.");
}

export type SaveVerseCorrectionParams = {
  session: GtSession;
  target: RepoTarget;
  draftFilepath: string;
  source: AlignmentSourceRef;
  book: string;
  chapter: number;
  verse: number;
  /** The text it corrects, as the process names it. */
  resource: string;
  /** The verse in its lines as the person left them. */
  newText: string;
  reasons: CorrectionReason[];
  note: string;
  /** The marks of the source's lines for this verse, for a line the verse did not have. */
  leads?: string[];
  /** The correction being adjusted; without it a new one is made (or the open one of the verse is adjusted). */
  adjusting?: ProposalFile;
  now?: Date;
};

/**
 * «Guardar la corrección». One correction per verse: if the verse has one open, this adjusts it. The verse is read
 * from the draft as it is now, so what the correction changes is that text; the links of the words that stay go to
 * the new text (`proposed`), and whoever aligns the verse goes on over it.
 */
export async function saveVerseCorrection(params: SaveVerseCorrectionParams): Promise<ProposalFile> {
  const { session, target } = params;
  const book = params.book.toUpperCase();
  const now = params.now ?? new Date();
  const draft = await readRepoFile(session, target, params.draftFilepath);
  if (!draft) throw new Error("No se encontró el borrador grupal de este libro.");
  const oldText = normLines(draftVerseLines(draft.text, params.chapter, params.verse));
  const newText = normLines(params.newText);
  if (!newText) throw new Error("Escriba cómo queda el versículo.");
  let open = params.adjusting;
  if (!open) {
    const files = await loadProposalFiles(session, target, book);
    open = firstOpenCorrection(openCorrections(files.proposals, files.results), params.chapter, params.verse);
  }

  // A line moved is a correction too: the texts are compared with their lines.
  if (open) {
    // Its text is already in the draft (a close cut off halfway): what was agreed is finished, not reopened.
    if (correctionStanding(open, oldText) === "aplicada") throw new Error("El borrador ya dice lo que propone esta corrección: se cierra cuando el equipo la acepte.");
    const was = currentVersion(open);
    const rebased = oldText !== normLines(was.oldText);
    if (newText === normLines(rebased ? oldText : was.oldText)) throw new Error("Así dice el versículo ahora: no hay nada que corregir.");
    if (!rebased && newText === normLines(was.newText)) throw new Error("Esa es la corrección que ya se está viendo.");
    return rewriteCorrection(session, target, open, `TAS: corrección ajustada ${book} ${params.chapter}:${params.verse} · ${open.id}`, (file) => {
      const before = currentVersion(file);
      // The links follow the words that stay; over a verse that changed meanwhile they start from its own.
      const base = rebased ? alignmentOfDraft(draft.text, book, params.source).verses[draftVerseKey(draft.text, book, params.chapter, params.verse)] ?? [] : file.proposed ?? [];
      const from = rebased ? oldText : before.newText;
      return {
        ...file,
        ...(rebased ? { linkAuthors: undefined, baseGroups: base, baseHash: currentVerseHash(draft.text, book, params.chapter, params.verse, params.source) } : {}),
        newText,
        reasons: params.reasons,
        note: params.note.trim(),
        proposed: withoutPunctuation(groupsAfterTextEdit(base, flatText(from), flatText(newText))),
        ...(params.leads?.length ? { leads: params.leads } : {}),
        versions: [...(file.versions ?? []), { by: session.username, at: now.toISOString(), newText, reasons: params.reasons, note: params.note.trim(), ...(rebased ? { oldText } : {}) }],
      };
    });
  }

  if (newText === oldText) throw new Error("Así dice el versículo ahora: no hay nada que corregir.");
  const before = alignmentOfDraft(draft.text, book, params.source).verses[draftVerseKey(draft.text, book, params.chapter, params.verse)] ?? [];
  const id = newDecisionId(session.username, now);
  const file: ProposalFile = {
    schema: PROPOSAL_SCHEMA,
    id,
    kind: "proposal",
    via: "verse",
    book,
    chapter: params.chapter,
    verse: params.verse,
    baseGroups: before,
    by: session.username,
    createdAt: now.toISOString(),
    baseHash: currentVerseHash(draft.text, book, params.chapter, params.verse, params.source),
    note: params.note.trim(),
    reasons: params.reasons,
    resource: params.resource,
    lines: true,
    ...(params.leads?.length ? { leads: params.leads } : {}),
    oldText,
    newText,
    proposed: withoutPunctuation(groupsAfterTextEdit(before, flatText(oldText), flatText(newText))),
  };
  await writeNewFile(session, target, proposalPath(book, params.chapter, params.verse, id), json(file), `TAS: corrección ${book} ${params.chapter}:${params.verse} · ${id}`);
  return file;
}

/**
 * The links of a verse whose correction is open, saved in the correction and not in the draft. The same rule as the
 * draft's: `opened` is how they were when this person opened them, and other links saved meanwhile are a clash.
 */
export async function saveCorrectionLinks(params: { session: GtSession; target: RepoTarget; correction: ProposalFile; groups: AlignmentGroup[]; opened?: string }): Promise<AlignmentGroup[]> {
  const { session, target, correction } = params;
  const next = await rewriteCorrection(session, target, correction, `TAS: alineación ${correction.book} ${correction.chapter}:${correction.verse} · corrección ${correction.id}`, (file) => {
    const theirs = file.proposed ?? [];
    if (currentVersion(file).newText !== currentVersion(correction).newText) throw new AlignmentClash(theirs, "");
    if (params.opened !== undefined && linksFingerprint(theirs) !== params.opened) throw new AlignmentClash(theirs, "");
    const old = new Set(theirs.map(group => linksFingerprint([group])));
    const linkAuthors: Record<string, string> = {};
    for (const group of params.groups) {
      const key = linksFingerprint([group]);
      const author = old.has(key) ? file.linkAuthors?.[key] : session.username;
      if (author) linkAuthors[key] = author;
    }
    return { ...file, proposed: params.groups, linkAuthors };
  });
  return next.proposed ?? [];
}

/**
 * «Estoy de acuerdo» (`approved`), «Prefiero el texto de antes» (`rejected`, with why) or «Tengo una duda» (`revise`,
 * with the doubt): in this person's decisions file, given to the wording in view.
 */
export async function answerVerseCorrection(params: { session: GtSession; target: RepoTarget; correction: ProposalFile; status: "approved" | "rejected" | "revise"; note?: string; sessionId: string; now?: Date }): Promise<ReviewDecision> {
  const { correction } = params;
  const decision: ReviewDecision = {
    itemId: correctionItemId(correction.chapter, correction.verse),
    ref: { start: { chapter: correction.chapter, verse: correction.verse } },
    sessionId: params.sessionId,
    stageId: "afinacion",
    status: params.status,
    reviewer: params.session.username,
    timestamp: (params.now ?? new Date()).toISOString(),
    textHash: correctionVersionHash(currentVersion(correction).newText),
    proposalId: correction.id,
    ...(params.note?.trim() ? { note: params.note.trim() } : {}),
  };
  await appendMyDecision(params.session, params.target, correction.book, decision);
  return decision;
}

export type CloseOutcome = "aceptada" | "retirada" | "ya-cerrada" | "cambio" | "ajustada" | "terminada";

/**
 * Applies an accepted correction, and says so once (idiomaspuentes/taller#261).
 *
 * The result is written first, marked `applying` with a lease of its own: whoever writes it is the only one who
 * applies the text, so a withdrawal at the same moment, or a second close, finds it and stops (`ya-cerrada`). The
 * result keeps the wording agreed to (`version`): an adjustment that slips in after it is not what is applied. Then
 * the text and its links go into the draft, what depended on the text is asked again, and the mark goes.
 *
 * A close cut off on the way (the device dropped) is taken over after `FINISH_AFTER_MS` by whoever comes next, who
 * writes their own lease over the result first (`terminada`); the one cut off, if it comes back, finds another lease
 * and stops. Each step looks first at whether it is done. A redo that keeps failing is given up after `REDO_TRIES`.
 * A verse that changed some other way is not written: before the result, nothing is (`cambio`); after it, the result
 * is closed as `caducada`, so the correction is not left accepted with its text nowhere.
 *
 * `redo` asks again for what depended on the text; it is called only once the text is in the draft, and must be safe
 * to call twice (`askRedoAfterCorrection` is).
 */
export async function closeVerseCorrection(params: {
  session: GtSession;
  target: RepoTarget;
  draftFilepath: string;
  source: AlignmentSourceRef;
  correction: ProposalFile;
  how: "consenso" | "plazo";
  agreed: string[];
  /** The wording the team agreed to (`correctionVersionHash`): if it was adjusted since, nothing is applied. */
  version?: string;
  redo?: (correction: ProposalFile) => Promise<unknown>;
  now?: Date;
}): Promise<{ outcome: CloseOutcome; usfm?: string }> {
  const { session, target, correction: p } = params;
  const now = params.now ?? new Date();
  const book = p.book.toUpperCase();
  const where = resultPath(book, p.chapter, p.verse, p.id);
  const closed = await readRepoFile(session, target, where);
  if (closed) {
    const result = JSON.parse(closed.text) as ResultFile;
    if (!closeCutOff(result, now)) {
      if (!result.applying) await dropLateNotice(session, target, p).catch(() => undefined);
      return { outcome: "ya-cerrada" };
    }
    // Taken over: a lease of one's own, written over the very result read. Somebody else taking it at the same
    // moment wins the write, and this one stops.
    const lease = newLease();
    const taken: ResultFile = { ...result, by: session.username, at: now.toISOString(), lease, tries: (result.tries ?? 1) + 1 };
    try {
      await createOrUpdateContents(dcsConfig(session.host), target.owner, target.repo, where, { content: json(taken), message: `TAS: corrección retomada ${book} ${p.chapter}:${p.verse} · ${p.id}`, sha: closed.sha, branch: target.branch, token: session.token });
    } catch (err) {
      if (isWriteRace(err)) return { outcome: "ya-cerrada" };
      throw err;
    }
    const usfm = await applyAccepted(params, book, taken);
    return usfm ? { outcome: "terminada", usfm } : { outcome: "ya-cerrada" };
  }
  const draft = await readRepoFile(session, target, params.draftFilepath);
  if (!draft) throw new Error("No se encontró el borrador grupal de este libro.");
  // The correction as it is saved, not as this screen read it: somebody may have adjusted it since.
  const saved = await readRepoFile(session, target, proposalPath(book, p.chapter, p.verse, p.id));
  const file = saved ? (JSON.parse(saved.text) as ProposalFile) : p;
  const version = correctionVersionHash(currentVersion(file).newText);
  if (params.version && version !== params.version) return { outcome: "ajustada" };
  const standing = correctionStanding(file, draftVerseLines(draft.text, p.chapter, p.verse));
  if (standing === "cambio") return { outcome: "cambio" };

  // The result first: from here on the correction can no longer be withdrawn, and only this close applies it.
  const claim: ResultFile = {
    schema: RESULT_SCHEMA,
    id: p.id,
    kind: "proposal",
    book,
    chapter: p.chapter,
    verse: p.verse,
    outcome: "aceptada",
    by: session.username,
    how: params.how,
    at: now.toISOString(),
    agreed: params.agreed,
    proposer: p.by,
    baseHash: p.baseHash,
    applying: true,
    version,
    wording: currentVersion(file),
    lease: newLease(),
    tries: 1,
  };
  if (!(await writeNewFile(session, target, where, json(claim), `TAS: corrección aceptada ${book} ${p.chapter}:${p.verse} · ${p.id}`))) return { outcome: "ya-cerrada" };
  const usfm = await applyAccepted(params, book, claim);
  // Nothing applied by this close (the verse changed after the result, or it was taken over): not said as accepted.
  return usfm ? { outcome: "aceptada", usfm } : { outcome: "ya-cerrada" };
}

const newLease = () => Math.random().toString(36).slice(2, 10);

/**
 * The correction as it stood at the wording agreed to: as saved when that is still the one in force; otherwise from
 * the wording the result kept (its links were made for another wording, and are left out); `undefined` if neither.
 */
function atVersion(file: ProposalFile, version: string | undefined, wording?: ResultFile["wording"]): ProposalFile | undefined {
  if (!version) return file;
  if (correctionVersionHash(currentVersion(file).newText) === version) return file;
  if (wording && correctionVersionHash(wording.newText) === version)
    return { ...file, by: wording.by, createdAt: wording.at, newText: wording.newText, oldText: wording.oldText, reasons: wording.reasons, note: wording.note ?? "", versions: [], proposed: undefined };
  const versions = file.versions ?? [];
  for (let i = versions.length - 2; i >= 0; i--) if (correctionVersionHash(versions[i]!.newText) === version) return { ...file, versions: versions.slice(0, i + 1), proposed: undefined };
  // The first wording is not kept once adjusted (`newText` repeats the one in force): it cannot be applied.
  return undefined;
}

/**
 * What follows the result of an accepted correction, each step only if it is not done and only while the result
 * still holds this lease: the text, its links, the redo, and the result without its mark and with the hash of the
 * verse. `undefined` when the verse changed some other way, or the lease went to somebody else.
 */
async function applyAccepted(params: Parameters<typeof closeVerseCorrection>[0], book: string, mine: ResultFile): Promise<string | undefined> {
  const { session, target, correction: p } = params;
  const where = resultPath(book, p.chapter, p.verse, p.id);
  /** The result as it is now, if this close still holds it. */
  const held = async () => {
    const read = await readRepoFile(session, target, where);
    const now = read ? (JSON.parse(read.text) as ResultFile) : undefined;
    return read && now && now.lease === mine.lease && now.applying ? { read, now } : undefined;
  };
  /** The result written once more, over the version read: without its mark, or with what is said. `false` if lost. */
  const settle = async (change: (result: ResultFile) => ResultFile, message: string): Promise<boolean> => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      const hold = await held();
      if (!hold) return false;
      try {
        await createOrUpdateContents(dcsConfig(session.host), target.owner, target.repo, where, { content: json(change(hold.now)), message, sha: hold.read.sha, branch: target.branch, token: session.token });
        // A provisional result may still need a retry. Clean up only after the final write.
        await dropLateNotice(session, target, p).catch(() => undefined);
        return true;
      } catch (err) {
        if (!isWriteRace(err) || attempt === 3) throw err;
        await raceDelay(attempt);
      }
    }
    return false;
  };
  const done = ({ applying: _a, lease: _l, ...result }: ResultFile): ResultFile => result;

  const draft = await readRepoFile(session, target, params.draftFilepath);
  if (!draft) throw new Error("No se encontró el borrador grupal de este libro.");
  const saved = await readRepoFile(session, target, proposalPath(book, p.chapter, p.verse, p.id));
  // What was agreed to, even if an adjustment slipped in after the result was written.
  const file = atVersion(saved ? (JSON.parse(saved.text) as ProposalFile) : p, mine.version, mine.wording);
  const standing = file ? correctionStanding(file, draftVerseLines(draft.text, p.chapter, p.verse)) : "cambio";
  if (!file || standing === "cambio") {
    await settle((result) => ({ ...done(result), outcome: "caducada", note: "El versículo cambió por otro lado antes de aplicarse la corrección." }), `TAS: corrección sin aplicar ${book} ${p.chapter}:${p.verse} · ${p.id}`);
    return undefined;
  }
  const version = currentVersion(file);

  class ChangedVerse extends Error {}
  let usfm = draft.text;
  if (standing === "vigente") {
    if (!(await held())) return undefined;
    try {
      const written = await saveCorrection({
        session,
        target,
        filepath: params.draftFilepath,
        book,
        chapter: p.chapter,
        verse: p.verse,
        text: version.newText,
        lines: file.lines !== false,
        leads: file.leads,
        proposedBy: version.by,
        linkAuthors: file.proposed ? file.linkAuthors : undefined,
        reason: `corrección de @${version.by} aceptada por el equipo`,
        before: version.oldText,
        reasons: (version.reasons ?? []) as CorrectionReason[],
        note: version.note ?? "",
        align(before, edited) {
          const state = correctionStanding(file, draftVerseLines(before, p.chapter, p.verse));
          if (state === "aplicada") return before;
          if (state !== "vigente") throw new ChangedVerse();
          if (!file.proposed) return edited;
          const key = draftVerseKey(before, book, p.chapter, p.verse);
          const latest = alignmentOfDraft(before, book, params.source).verses[key] ?? [];
          // Older files have no snapshot. Only the exact original hash proves their links still apply.
          const groups = currentVerseHash(before, book, p.chapter, p.verse, params.source) === file.baseHash
            ? file.proposed
            : file.baseGroups && mergeCorrectionLinks(file, file.baseGroups, latest);
          if (!groups) throw new ChangedVerse();
          const doc = alignmentOfDraft(edited, book, params.source);
          if (linksFingerprint(doc.verses[key] ?? []) === linksFingerprint(groups)) return edited;
          return alignedVerseUsfm(edited, doc, key, p.chapter, p.verse, groups);
        },
      });
      usfm = written.usfm;
    } catch (err) {
      if (!(err instanceof ChangedVerse)) throw err;
      await settle((result) => ({ ...done(result), outcome: "caducada", note: "El texto o la alineación cambió antes de aplicar la corrección." }), `TAS: corrección sin aplicar ${book} ${p.chapter}:${p.verse} · ${p.id}`);
      return undefined;
    }
  }
  // Older clients could write just the text. Finish that step only on an unchanged projection
  // of the original links. A takeover of our own atomic write must never replay the proposal.
  if (standing === "aplicada" && mine.tries === 1 && file.baseGroups && file.proposed) {
    const projected = groupsAfterTextEdit(file.baseGroups, flatText(version.oldText), flatText(version.newText));
    const key = draftVerseKey(usfm, book, p.chapter, p.verse);
    const latest = alignmentOfDraft(usfm, book, params.source).verses[key] ?? [];
    if (linksFingerprint(projected) === linksFingerprint(latest) && linksFingerprint(latest) !== linksFingerprint(file.proposed)) {
      if (!(await held())) return undefined;
      usfm = (await saveVerseAlignment({
        session, target, filepath: params.draftFilepath, book, chapter: p.chapter, verse: p.verse,
        groups: file.proposed, proposedBy: version.by, linkAuthors: file.linkAuthors, source: params.source, opened: linksFingerprint(latest),
        validateDraft(text) {
          if (correctionStanding(file, draftVerseLines(text, p.chapter, p.verse)) !== "aplicada") throw new ChangedVerse();
        },
      })).usfm;
    }
  }
  // A resumed close must never replay the proposal over links approved after the text was written.
  const key = draftVerseKey(usfm, book, p.chapter, p.verse);
  await saveLayerVerse({ session, target, filepath: params.draftFilepath, book, chapter: p.chapter, verse: p.verse, key, source: params.source });
  const newHash = currentVerseHash(usfm, book, p.chapter, p.verse, params.source);
  if (params.redo) {
    if (!(await held())) return undefined;
    try {
      await params.redo(file);
    } catch (err) {
      // Asked again by whoever comes next, a few times; then given up, and the result says so.
      if ((mine.tries ?? 1) < REDO_TRIES) throw err;
      // The text was applied. Once retries are exhausted, return it to the caller so its aligner is still told.
      // A lost lease must not report completion or send that notice from this device.
      if (!(await settle((result) => ({ ...done(result), newHash, redoFailed: true }), `TAS: corrección aplicada ${book} ${p.chapter}:${p.verse} · ${p.id}`))) return undefined;
      return usfm;
    }
  }
  // Taken over meanwhile: whoever holds it now says how it ended, not this close.
  if (!(await settle((result) => ({ ...done(result), newHash }), `TAS: corrección aplicada ${book} ${p.chapter}:${p.verse} · ${p.id}`))) return undefined;
  return usfm;
}

/**
 * Whoever made the correction takes it back. The draft never changed; what was aligned meanwhile on the words that
 * stay is kept, on the text as it is, and the new words lose theirs.
 */
export async function withdrawVerseCorrection(params: { session: GtSession; target: RepoTarget; draftFilepath: string; source: AlignmentSourceRef; correction: ProposalFile }): Promise<CloseOutcome> {
  const { session, target, correction: p } = params;
  if (p.by.trim().toLowerCase() !== session.username.trim().toLowerCase()) throw new Error("Solo quien hizo la corrección puede retirarla.");
  const book = p.book.toUpperCase();
  const where = resultPath(book, p.chapter, p.verse, p.id);
  const closed = await readRepoFile(session, target, where);
  if (closed) {
    if (!(JSON.parse(closed.text) as ResultFile).applying) await dropLateNotice(session, target, p).catch(() => undefined);
    return "ya-cerrada";
  }
  const draft = await readRepoFile(session, target, params.draftFilepath);
  if (!draft) throw new Error("No se encontró el borrador grupal de este libro.");
  const saved = await readRepoFile(session, target, proposalPath(book, p.chapter, p.verse, p.id));
  const file = saved ? (JSON.parse(saved.text) as ProposalFile) : p;
  const version = currentVersion(file);
  const lines = draftVerseLines(draft.text, p.chapter, p.verse);
  const standing = correctionStanding(file, lines);
  // Its text is already in the draft (a close cut off halfway): it was accepted, and the next visit finishes it.
  if (standing === "aplicada") throw new Error("El borrador ya dice lo que propone esta corrección: se cierra cuando el equipo la acepte.");
  // The result first, as a close does: whichever is written first wins, and the other leaves the draft alone (#261).
  const result: ResultFile = {
    schema: RESULT_SCHEMA,
    id: p.id,
    kind: "proposal",
    book,
    chapter: p.chapter,
    verse: p.verse,
    outcome: "rechazada",
    by: session.username,
    how: "retirada",
    at: new Date().toISOString(),
    proposer: p.by,
    baseHash: p.baseHash,
  };
  if (!(await writeNewFile(session, target, where, json(result), `TAS: corrección retirada ${book} ${p.chapter}:${p.verse} · ${p.id}`))) return "ya-cerrada";
  await dropLateNotice(session, target, p).catch(() => undefined);
  // What was aligned on the correction is kept on the words that stay, over the draft as it is now: somebody may have
  // aligned the verse meanwhile. If this is cut off, those links are lost; the text, which is what matters, never
  // changed.
  const fresh = standing === "vigente" && file.proposed?.length ? await readRepoFile(session, target, params.draftFilepath) : null;
  if (fresh && file.proposed?.length && correctionStanding(file, draftVerseLines(fresh.text, p.chapter, p.verse)) === "vigente") {
    const key = draftVerseKey(fresh.text, book, p.chapter, p.verse);
    const now = alignmentOfDraft(fresh.text, book, params.source).verses[key] ?? [];
    // What the draft had stays (a word the correction changed keeps its link there); what was aligned on the
    // correction is added where it touches nothing of that.
    // Never restore a base link deliberately removed by a later alignment.
    const carried = withoutPunctuation(groupsAfterTextEdit(file.proposed, flatText(version.newText), flatText(version.oldText)));
    const original = new Set(file.baseGroups?.map((group) => linksFingerprint([group])));
    const back = linksAdded(now, carried.filter((group) => !original.has(linksFingerprint([group]))));
    if (linksFingerprint(back) !== linksFingerprint(now)) {
      await saveVerseAlignment({ session, target, filepath: params.draftFilepath, book, chapter: p.chapter, verse: p.verse, groups: back, source: params.source, linkAuthors: file.linkAuthors,
        validateDraft(text) {
          if (currentVerseHash(text, book, p.chapter, p.verse, params.source) !== currentVerseHash(fresh.text, book, p.chapter, p.verse, params.source)) throw new AlignmentClash([], "");
        } });
    }
  }
  return "retirada";
}
