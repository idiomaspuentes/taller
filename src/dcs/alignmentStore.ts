import { createOrUpdateContents, listCommits } from "@ip-lms/dcs-client";
import {
  createAlignmentDocument,
  extractAlignmentDocumentFromUsfm,
  mergeAlignmentIntoUsfm,
  parseAlignmentJson,
  serializeAlignmentJson,
} from "@usfm-tools/editor-core";
import type { AlignmentDocument, AlignmentGroup } from "@usfm-tools/types";
import type { GtSession } from "./auth";
import { dcsConfig } from "./config";
import { readRepoFile, isWriteRace, raceDelay, type RepoTarget } from "./afinacionStore";
import { withoutPunctuation } from "../domain/alignmentKeep";
import { alignmentHash } from "../domain/alignmentHash";
import { spanOfVerse } from "../domain/joinedVerses";
import { editedVersesInto } from "../domain/usfmEdit";

/**
 * Saving the alignment of one verse. The group draft carries the marks
 * (`\zaln-s … \w … \zaln-e`) and the alignment layer keeps the same links as
 * data, like the editor of the enhanced project model: the verse is lifted
 * out of the current file, replaced, and put back, so two people aligning
 * different verses never overwrite each other.
 */

export type AlignmentSourceRef = { id: string; layerDir: string };

export function alignmentLayerPath(source: AlignmentSourceRef, book: string): string {
  return `alignments/${source.layerDir}/${book.toUpperCase()}.alignment.json`;
}

export function verseKey(book: string, chapter: number, verse: number): string {
  return `${book.toUpperCase()} ${chapter}:${verse}`;
}

/**
 * What the alignment of a verse is kept under in a draft: the verse, or the verses it is written as one with
 * (`JUD 1:4-5`), which is how the draft itself names it.
 */
export function draftVerseKey(usfm: string, book: string, chapter: number, verse: number): string {
  const span = spanOfVerse(usfm, chapter, verse);
  return span.to > span.from ? `${book.toUpperCase()} ${chapter}:${span.from}-${span.to}` : verseKey(book, chapter, verse);
}

function withVerse(doc: AlignmentDocument, key: string, groups: AlignmentGroup[]): AlignmentDocument {
  const verses = { ...doc.verses };
  if (groups.length) verses[key] = groups;
  else delete verses[key];
  return { ...doc, updated: new Date().toISOString(), verses };
}

/**
 * The links of a verse alone, without its words: what tells whether somebody else aligned it since it was opened.
 * A correction of its text is not a clash of alignments, and is caught where the text is compared.
 */
export function linksFingerprint(groups: AlignmentGroup[]): string {
  // In any order: the same links read back from the draft may come in another order than they were made here.
  const links = groups.map((group) => alignmentHash([], [group])).sort();
  return links.join(",");
}

/** The links a verse has in the draft now, as a reload would show them. */
export async function storedVerseLinks(params: {
  session: GtSession;
  target: RepoTarget;
  filepath: string;
  book: string;
  chapter: number;
  verse: number;
  source: AlignmentSourceRef;
}): Promise<{ groups: AlignmentGroup[]; key: string }> {
  const current = await readRepoFile(params.session, params.target, params.filepath);
  if (!current) return { groups: [], key: verseKey(params.book, params.chapter, params.verse) };
  const key = draftVerseKey(current.text, params.book, params.chapter, params.verse);
  return { groups: alignmentOfDraft(current.text, params.book, params.source).verses[key] ?? [], key };
}

/**
 * The links every verse of a chapter has in the draft now, in one reading: what somebody else saved since the screen
 * was opened (alinear entrega 6: the next verse arrives without reloading). `null` when the draft could not be read.
 */
export async function storedChapterLinks(params: {
  session: GtSession;
  target: RepoTarget;
  filepath: string;
  book: string;
  chapter: number;
  verses: number[];
  source: AlignmentSourceRef;
  /** The draft as it was last read here: the same file is not parsed again (`links` null). */
  sinceSha?: string;
}): Promise<{ sha: string; links: Record<number, AlignmentGroup[]> | null } | null> {
  const current = await readRepoFile(params.session, params.target, params.filepath);
  if (!current) return null;
  if (params.sinceSha && current.sha === params.sinceSha) return { sha: current.sha, links: null };
  const doc = alignmentOfDraft(current.text, params.book, params.source);
  return { sha: current.sha, links: Object.fromEntries(params.verses.map((v) => [v, doc.verses[draftVerseKey(current.text, params.book, params.chapter, v)] ?? []])) };
}


/**
 * Somebody else saved another alignment of the verse after it was opened here. Nothing was written: the screen asks
 * whether to keep theirs or propose this one to the team.
 */
export class AlignmentClash extends Error {
  constructor(
    /** The alignment as it is saved now. */
    readonly theirs: AlignmentGroup[],
    /** Who saved it, when Door43 says so; "" when it does not. */
    readonly who: string,
  ) {
    super("alignment-clash");
    this.name = "AlignmentClash";
  }
}

/** Who wrote the last alignment of this verse on the branch: the commits of a save are named after the verse. */
export async function lastAlignerOf(session: GtSession, target: RepoTarget, key: string): Promise<string> {
  try {
    const commits = await listCommits(dcsConfig(session.host), target.owner, target.repo, { sha: target.branch, limit: 30, token: session.token });
    const hit = commits.find((c) => c.commit.message.trim() === `TAS: alineación ${key}`) as { author?: { login?: string } | null } | undefined;
    return hit?.author?.login ?? "";
  } catch {
    return "";
  }
}

/** Alignment of the verses of the group draft, as saved in its marks. */
export function alignmentOfDraft(usfm: string, book: string, source: AlignmentSourceRef): AlignmentDocument {
  return extractAlignmentDocumentFromUsfm(usfm, { id: book.toUpperCase() }, { id: source.id });
}

/** Only splice the edited verse. Rewriting the whole book can normalize unrelated marks. */
export function alignedVerseUsfm(text: string, doc: AlignmentDocument, key: string, chapter: number, verse: number, groups: AlignmentGroup[]): string {
  const whole = mergeAlignmentIntoUsfm(text, withVerse(doc, key, withoutPunctuation(groups)));
  const edited = editedVersesInto(text, whole, chapter, [spanOfVerse(text, chapter, verse)]);
  if (edited == null) throw new Error("No se pudo aislar el versículo para guardar la alineación.");
  return edited;
}

export async function saveVerseAlignment(params: {
  session: GtSession;
  target: RepoTarget;
  /** Path of the group draft inside the repository. */
  filepath: string;
  book: string;
  chapter: number;
  verse: number;
  groups: AlignmentGroup[];
  source: AlignmentSourceRef;
  /**
   * `linksFingerprint` of the verse as it was when it was opened (or last saved) here. When the file holds other
   * links now, nothing is written and an `AlignmentClash` is thrown: the second save used to write over the first
   * one without a word. Left out, the verse is saved over whatever is there, as before.
   */
  opened?: string;
  /** Recheck the decision against the exact draft covered by each SHA. */
  validateDraft?: (text: string) => void;
}): Promise<{ usfm: string; stored: AlignmentGroup[] }> {
  const { session, target, filepath, book, source } = params;
  let key = verseKey(book, params.chapter, params.verse);
  // A linked word is the word alone: "Hacalías." is saved as "Hacalías", or the period would be written twice.
  const groups = withoutPunctuation(params.groups);
  let usfm = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    const current = await readRepoFile(session, target, filepath);
    if (!current) throw new Error("No se encontró el borrador grupal de este libro.");
    // A verse written as one with others (`\v 4-5`) is aligned as the whole it is, under the name the draft gives it.
    params.validateDraft?.(current.text);
    key = draftVerseKey(current.text, book, params.chapter, params.verse);
    const now = alignmentOfDraft(current.text, book, source);
    if (params.opened !== undefined) {
      const theirs = now.verses[key] ?? [];
      const nowPrint = linksFingerprint(theirs);
      // Somebody else got to the same links: nothing to choose between.
      if (nowPrint !== params.opened && nowPrint !== linksFingerprint(groups)) {
        throw new AlignmentClash(theirs, await lastAlignerOf(session, target, key));
      }
    }
    usfm = alignedVerseUsfm(current.text, now, key, params.chapter, params.verse, groups);
    try {
      await createOrUpdateContents(dcsConfig(session.host), target.owner, target.repo, filepath, {
        content: usfm,
        message: `TAS: alineación ${key}`,
        sha: current.sha,
        branch: target.branch,
        token: session.token,
      });
      break;
    } catch (err) {
      if (!isWriteRace(err) || attempt === 3) throw err;
      await raceDelay(attempt);
    }
  }
  // What the marks of the draft can hold is what counts as saved: words that are not next to each other but go
  // with the same original word come back as one box with its neighbours. The layer keeps that same form, and the
  // caller gets it too, so the screen and any «Terminé» mark describe what a reload will show.
  const stored = alignmentOfDraft(usfm, book, source).verses[key] ?? [];
  await saveLayerVerse({ ...params, key });
  return { usfm, stored };
}

/** Same verse in `alignments/{source}/{BOOK}.alignment.json`, merged with whatever is there now. */
export async function saveLayerVerse(params: {
  session: GtSession;
  target: RepoTarget;
  book: string;
  chapter: number;
  verse: number;
  filepath: string;
  /** The name the draft gives the verse (`JUD 1:4-5` for verses written as one). */
  key: string;
  source: AlignmentSourceRef;
}): Promise<void> {
  const { session, target, book, source, key } = params;
  const path = alignmentLayerPath(source, book);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const existing = await readRepoFile(session, target, path);
    let doc: AlignmentDocument;
    try {
      doc = existing ? parseAlignmentJson(existing.text) : createAlignmentDocument({ id: book.toUpperCase() }, { id: source.id });
    } catch {
      doc = createAlignmentDocument({ id: book.toUpperCase() }, { id: source.id });
    }
    // A newer draft write may have reached the layer first. Read after its SHA on every retry.
    const draft = await readRepoFile(session, target, params.filepath);
    if (!draft) throw new Error("No se encontró el borrador grupal de este libro.");
    const groups = alignmentOfDraft(draft.text, book, source).verses[key] ?? [];
    const next = withVerse(doc, key, groups);
    try {
      await createOrUpdateContents(dcsConfig(session.host), target.owner, target.repo, path, {
        content: serializeAlignmentJson(next),
        message: `TAS: alineación ${key}`,
        sha: existing?.sha,
        branch: target.branch,
        token: session.token,
      });
      return;
    } catch (err) {
      if (!isWriteRace(err) || attempt === 3) throw err;
      await raceDelay(attempt);
    }
  }
}
