import { createOrUpdateContents, getContents, getRawContent } from "@ip-lms/dcs-client";
import type { GtSession } from "./auth";
import { dcsConfig } from "./config";
import { normalizeStudyNotes, STUDY_NOTES_SCHEMA, studyNotesFolder, studyNotesPath, visibleStudyNotes, type StudyNote } from "../domain/studyNotes";
import { PM_REPO_NAME } from "../domain/types";

type Where = { session: GtSession; pmOrg: string; lang: string; projectId: string };

/**
 * What was read lately, by project and person: a screen that shows messages under every help (one per piece) reads the
 * project once, not once per piece. Writing drops it, and it is not trusted for long (others write too).
 */
const READ_FOR_MS = 60_000;
const read = new Map<string, { at: number; notes: Promise<StudyNote[]> }>();
const readKey = ({ session, pmOrg, lang, projectId }: Where) => [session.host, pmOrg, lang, projectId, session.username.toLowerCase()].join("|");

/** Every study note of a project the signed-in person may see: their own, and what the others shared. */
export function loadStudyNotes(where: Where): Promise<StudyNote[]> {
  const key = readKey(where);
  const kept = read.get(key);
  if (kept && Date.now() - kept.at < READ_FOR_MS) return kept.notes;
  const reading = readStudyNotes(where);
  const notes = reading.then((got) => got.notes);
  read.set(key, { at: Date.now(), notes });
  // A read that could not be done is not kept as «no notes»: the next screen asks again.
  void reading.then((got) => {
    if (!got.sure && read.get(key)?.notes === notes) read.delete(key);
  });
  return notes;
}

async function readStudyNotes({ session, pmOrg, lang, projectId }: Where): Promise<{ notes: StudyNote[]; sure: boolean }> {
  const config = dcsConfig(session.host);
  let sure = true;
  const listing = await getContents(config, pmOrg, PM_REPO_NAME, studyNotesFolder(lang, projectId), { token: session.token }).catch((err: unknown) => {
    // No folder yet is no notes; anything else (the network, the server) is not known.
    if ((err as { status?: number })?.status !== 404) sure = false;
    return null;
  });
  if (!Array.isArray(listing)) return { notes: [], sure };
  const files = listing.filter((entry) => entry.type === "file" && entry.name.endsWith(".json"));
  const all = await Promise.all(
    files.map(async (entry) => {
      try {
        const raw = await getRawContent(config, pmOrg, PM_REPO_NAME, entry.path, { token: session.token });
        return normalizeStudyNotes(JSON.parse(raw), entry.name.replace(/\.json$/, ""));
      } catch {
        sure = false;
        return [] as StudyNote[];
      }
    }),
  );
  return { notes: visibleStudyNotes(all.flat(), session.username), sure };
}

/**
 * Write the signed-in person's notes. Their file is read again first and `change` applied to what it has now, so a
 * note written on another device meanwhile is kept.
 */
export async function changeMyStudyNotes(where: Where, change: (mine: StudyNote[]) => StudyNote[]): Promise<StudyNote[]> {
  const { session, pmOrg, lang, projectId } = where;
  const config = dcsConfig(session.host);
  const path = studyNotesPath(lang, projectId, session.username);
  let sha: string | undefined;
  let mine: StudyNote[] = [];
  try {
    const existing = await getContents(config, pmOrg, PM_REPO_NAME, path, { token: session.token });
    if (!Array.isArray(existing) && existing.sha) {
      sha = existing.sha;
      mine = normalizeStudyNotes(JSON.parse(await getRawContent(config, pmOrg, PM_REPO_NAME, path, { token: session.token })), session.username.toLowerCase());
    }
  } catch {
    /* no notes yet */
  }
  const next = change(mine);
  await createOrUpdateContents(config, pmOrg, PM_REPO_NAME, path, {
    content: `${JSON.stringify({ schema: STUDY_NOTES_SCHEMA, notes: next.map(({ by: _owner, ...note }) => note) }, null, 2)}\n`,
    message: `Apuntes de estudio de ${session.username} (${projectId})`,
    sha,
    token: session.token,
  });
  read.delete(readKey(where));
  return next;
}
