import {
  DcsApiError,
  createOrUpdateContents,
  decodeBase64,
  getContents,
  getRawContent,
  type ContentsResponse,
} from "@ip-lms/dcs-client";
import type { CheckingDecisionsFile } from "@usfm-tools/types";
import type { GtSession } from "./auth";
import { dcsConfig } from "./config";
import { applyVerseEditsKeepingAlignment } from "../domain/alignmentKeep";
import { spanOfVerse } from "../domain/joinedVerses";
import { parsePreferredTerms, serializePreferredTerms, withPreferredTerm, type PreferredTerms } from "../domain/afinacionWords";
import type { CorrectionFrom, CorrectionReason } from "../domain/correctionLog";
import { decisionsFilePath, type ReviewDecision } from "../domain/reviewRound";

/**
 * Reading and writing the checking data of a Afinación in the text repository
 * (enhanced project model): one decisions file per person, so two people
 * never write the same file, and the group draft itself for corrections.
 */

export type RepoTarget = { owner: string; repo: string; branch: string };

const DECISIONS_DIR = "checkings/decisions";

function isNotFound(err: unknown): boolean {
  return err instanceof DcsApiError && err.status === 404;
}

export function isShaConflict(err: unknown): boolean {
  return err instanceof DcsApiError && (err.status === 409 || err.status === 422);
}

/**
 * A write that lost a race and is worth one more try. Besides the stale-file answers (409, 422), Door43 answers 403
 * to one of two people who save to the same branch at the same moment, each in a file of their own: seen when a
 * team answered a review together, where it was told to the person as "your account may not do this". A real
 * refusal still fails after the tries.
 */
export function isWriteRace(err: unknown): boolean {
  return isShaConflict(err) || (err instanceof DcsApiError && err.status === 403);
}

/** A short wait before trying again, longer each time and never the same for two people. */
export const raceDelay = (attempt: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, 250 * attempt + Math.random() * 400));

export async function readRepoFile(
  session: GtSession,
  target: RepoTarget,
  filepath: string,
): Promise<{ text: string; sha: string } | null> {
  try {
    const hit = await getContents(dcsConfig(session.host), target.owner, target.repo, filepath, {
      ref: target.branch,
      token: session.token,
    });
    if (Array.isArray(hit) || hit.content === undefined) return null;
    return { text: decodeBase64(hit.content), sha: hit.sha };
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

function parseDecisionsFile(text: string, book: string): CheckingDecisionsFile | null {
  try {
    const parsed = JSON.parse(text) as Partial<CheckingDecisionsFile>;
    if (!parsed || !Array.isArray(parsed.decisions)) return null;
    return { book: String(parsed.book ?? book), decisions: parsed.decisions };
  } catch {
    return null;
  }
}

/** Every person's decisions file of the book, read as they are on the branch. */
export async function loadDecisionFiles(
  session: GtSession,
  target: RepoTarget,
  book: string,
  options?: { strict: boolean },
): Promise<CheckingDecisionsFile[]> {
  const code = book.trim().toUpperCase();
  let entries: ContentsResponse[] = [];
  try {
    const listing = await getContents(dcsConfig(session.host), target.owner, target.repo, DECISIONS_DIR, {
      ref: target.branch,
      token: session.token,
    });
    if (options?.strict && !Array.isArray(listing)) throw new Error("Invalid decisions listing");
    entries = Array.isArray(listing) ? listing : [];
  } catch (err) {
    if (isNotFound(err)) return [];
    throw err;
  }
  const mine = entries.filter((e) => e.type === "file" && e.name.startsWith(`${code}.`) && e.name.endsWith(".decisions.json"));
  const files = await Promise.all(
    mine.map(async (entry) => {
      try {
        const text = await getRawContent(dcsConfig(session.host), target.owner, target.repo, entry.path, {
          ref: target.branch,
          token: session.token,
        });
        const parsed = parseDecisionsFile(text, code);
        if (options?.strict && !parsed) throw new Error("Invalid decisions file");
        return parsed;
      } catch (error) {
        if (options?.strict) throw error;
        return null;
      }
    }),
  );
  return files.filter((f): f is CheckingDecisionsFile => f !== null);
}

/** Writes to a person's file go one after another: two answers given in a row must not race each other. */
const turns = new Map<string, Promise<unknown>>();

/** Add one answer to the signed-in person's own file. Retries if the file moved meanwhile. */
export function appendMyDecision(
  session: GtSession,
  target: RepoTarget,
  book: string,
  decision: ReviewDecision,
): Promise<void> {
  return appendMyDecisions(session, target, book, [decision]);
}

/** Several answers given at once (a whole passage agreed) are one write. */
export function appendMyDecisions(session: GtSession, target: RepoTarget, book: string, decisions: ReviewDecision[]): Promise<void> {
  if (!decisions.length) return Promise.resolve();
  const filepath = decisionsFilePath(book, session.username);
  const key = `${target.owner}/${target.repo}@${target.branch ?? ""}:${filepath}`;
  const next = (turns.get(key) ?? Promise.resolve()).catch(() => undefined).then(() => appendDecisionsNow(session, target, book, filepath, decisions));
  turns.set(key, next);
  return next;
}

async function appendDecisionsNow(session: GtSession, target: RepoTarget, book: string, filepath: string, decisions: ReviewDecision[]): Promise<void> {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const existing = await readRepoFile(session, target, filepath);
    const file = (existing && parseDecisionsFile(existing.text, book)) || { book: book.toUpperCase(), decisions: [] };
    file.decisions = [...file.decisions, ...decisions];
    try {
      await createOrUpdateContents(dcsConfig(session.host), target.owner, target.repo, filepath, {
        content: `${JSON.stringify(file, null, 2)}
`,
        message: `TAS: respuesta de revisión ${book.toUpperCase()} · ${decisions.length === 1 ? decisions[0]!.itemId : `${decisions.length} respuestas`}`,
        sha: existing?.sha,
        branch: target.branch,
        token: session.token,
      });
      return;
    } catch (err) {
      if (!isWriteRace(err) || attempt === 4) throw err;
      await raceDelay(attempt);
    }
  }
}

export type CorrectionResult = { clearedVerses: number[]; reducedVerses: number[]; usfm: string };

/**
 * Anyone on the team may correct the text at any time. The verse is written
 * on the group draft; the word alignment of the words that did not change
 * is kept, and whatever depended on the old text turns stale by itself
 * (answers carry the fingerprint of the text they reviewed).
 *
 * Every correction of a group draft passes here, so this is where it is recorded: what the verse said, what it
 * says now, why, and what the person had in hand (see `domain/correctionLog`).
 */
export async function saveCorrection(params: {
  session: GtSession;
  target: RepoTarget;
  filepath: string;
  chapter: number;
  verse: number;
  text: string;
  proposedBy?: string;
  linkAuthors?: Record<string, string>;
  /** Why, as one line: it goes with the change in the history of the file. */
  reason: string;
  book: string;
  /** The verse as it was, for the record. */
  before?: string;
  /** Why, by its kinds, and what the person wrote about it. */
  reasons?: CorrectionReason[];
  note?: string;
  from?: CorrectionFrom;
  /**
   * `text` is in its lines, as the person left them (the verse field of «El borrador tiene un error»): it is written
   * on those lines, not spread over the ones the verse had. `leads` are the marks of the source for a line the verse
   * did not have.
   */
  lines?: boolean;
  leads?: string[];
  /** Reconcile links against this attempt's draft, in the same commit as the text. */
  align?: (before: string, edited: string) => string;
}): Promise<CorrectionResult> {
  const { session, target, filepath } = params;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const current = await readRepoFile(session, target, filepath);
    if (!current) throw new Error("No se encontró el borrador grupal de este libro.");
    // Whoever corrects reads the verse as one run of text: a verse of a poem keeps the lines it has. A verse
    // written as one with others (`\v 4-5`) is corrected as the whole it is: written under one of its numbers
    // alone it would lose the others.
    const span = spanOfVerse(current.text, params.chapter, params.verse);
    const shape = params.lines ? { exact: true, ...(params.leads?.length ? { leads: params.leads } : {}) } : { flat: true as const };
    const kept = applyVerseEditsKeepingAlignment(current.text, params.chapter, [
      span.to > span.from ? { from: span.from, to: span.to, text: params.text, ...shape } : { verse: params.verse, text: params.text, ...shape },
    ]);
    const usfm = params.align ? params.align(current.text, kept.usfm) : kept.usfm;
    if (usfm === current.text) return { clearedVerses: [], reducedVerses: [], usfm: current.text };
    const why = params.reason.trim();
    try {
      const saved = await createOrUpdateContents(dcsConfig(session.host), target.owner, target.repo, filepath, {
        content: usfm,
        message: `TAS: corrección ${params.book.toUpperCase()} ${params.chapter}:${params.verse}${why ? ` · ${why}` : ""}`,
        sha: current.sha,
        branch: target.branch,
        token: session.token,
      });
      if (current.text.includes("\\zaln-s") || usfm.includes("\\zaln-s")) {
        await import("./alignmentHistory").then(({ recordCorrectedBoxes }) =>
          recordCorrectedBoxes(params, saved.commit.sha, current.text, usfm)).catch(() => undefined);
      }
      // The verse is corrected: a record that could not be written does not undo it.
      await import("./correctionLog")
        .then(({ appendMyCorrection }) =>
          appendMyCorrection(session, target, params.book, { chapter: params.chapter, verse: params.verse, before: params.before ?? "", after: params.text, reasons: params.reasons ?? [], note: params.note ?? (params.reasons ? "" : why), from: params.from }),
        )
        .catch(() => undefined);
      return { clearedVerses: kept.clearedVerses, reducedVerses: kept.reducedVerses, usfm };
    } catch (err) {
      if (!isWriteRace(err) || attempt === 3) throw err;
      await raceDelay(attempt);
    }
  }
  throw new Error("El borrador grupal cambió mientras se guardaba. Inténtalo de nuevo.");
}

const PREFERRED_TERMS_PATH = "checkings/preferred-terms.json";

/** The translation of each key term the team chose to keep across the book. */
export async function loadPreferredTerms(session: GtSession, target: RepoTarget): Promise<PreferredTerms> {
  const file = await readRepoFile(session, target, PREFERRED_TERMS_PATH);
  return file ? parsePreferredTerms(file.text) : {};
}

/** Choose (or, with an empty text, clear) the preferred translation of a term. Reads again and retries if the file moved. */
export async function savePreferredTerm(params: {
  session: GtSession;
  target: RepoTarget;
  slug: string;
  text: string;
}): Promise<PreferredTerms> {
  const { session, target } = params;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const existing = await readRepoFile(session, target, PREFERRED_TERMS_PATH);
    const next = withPreferredTerm(existing ? parsePreferredTerms(existing.text) : {}, params.slug, params.text, session.username, new Date().toISOString());
    try {
      await createOrUpdateContents(dcsConfig(session.host), target.owner, target.repo, PREFERRED_TERMS_PATH, {
        content: serializePreferredTerms(next),
        message: `TAS: traducción preferida · ${params.slug}`,
        sha: existing?.sha,
        branch: target.branch,
        token: session.token,
      });
      return next;
    } catch (err) {
      if (!isWriteRace(err) || attempt === 3) throw err;
      await raceDelay(attempt);
    }
  }
  throw new Error("La lista de traducciones preferidas cambió mientras se guardaba. Inténtalo de nuevo.");
}
