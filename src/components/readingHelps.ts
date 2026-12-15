import type { Workspace } from "../config/types";
import { readRaw } from "../dcs/afinacionLoad";
import type { GtSession } from "../dcs/auth";
import { loadPmConfig } from "../dcs/issues";
import { articlePathOf } from "../domain/afinacionNotes";
import { articleBody, parseArticleTitle, termLabel } from "../domain/afinacionWords";
import { tsvRowId } from "../domain/helpsDraft";
import { helpsMarkdownPath } from "../domain/helpsTarget";
import type { StudyHelp } from "../domain/passageHelps";
import { loadNotesForRange, type ReferenceHelpRow } from "../domain/referenceResources";
import { DEFAULT_PM_CONFIG, resolveResourceRepo } from "../domain/roles";
import { DEFAULT_SOURCE_PACKAGE as english } from "../domain/sourcePackage";
import { parseVerseRef, twPathFromRc } from "../prep/inventory";
import { parseTsvTable } from "../prep/tsv";

type Article = { title: string; body: string };
export type ReadingNote = ReferenceHelpRow & { academyPath?: string; academy?: Article };
type Space = Pick<Workspace, "contentOrg" | "lang" | "pmOrg">;

// Multiple verses and both translations share the same requests. Don't keep a session alive for the cache.
function shared<T>() {
  const sessions = new WeakMap<GtSession, Map<string, { until: number; value: Promise<T> }>>();
  return (session: GtSession, key: string, read: () => Promise<T>, fallback: T) => {
    const cache = sessions.get(session) ?? new Map<string, { until: number; value: Promise<T> }>();
    sessions.set(session, cache);
    const known = cache.get(key);
    if (known && known.until > Date.now()) return known.value;
    const value = read().catch(() => fallback);
    cache.set(key, { until: Date.now() + 300_000, value });
    void value.then(result => {
      if ((!result || (Array.isArray(result) && !result.length)) && cache.get(key)?.value === value) cache.delete(key);
    });
    if (cache.size > 200) cache.delete(cache.keys().next().value!);
    return value;
  };
}

const chapterNotes = shared<ReadingNote[]>();
const wordLinks = shared<Record<string, string>[]>();
const articles = shared<Article | null>();
const spaceKey = (space?: Space) => [space?.pmOrg, space?.contentOrg, space?.lang].join("|");
const config = async (session: GtSession, space?: Space) =>
  space?.pmOrg ? loadPmConfig(session, space.pmOrg).catch(() => DEFAULT_PM_CONFIG) : DEFAULT_PM_CONFIG;

export function readingNotes(session: GtSession, space: Space | undefined, book: string, chapter: number) {
  return chapterNotes(session, `${spaceKey(space)}|${book}|${chapter}`, async () => {
    const ctx = { book, chapter, ref: `${chapter}:1-200`, lang: space?.lang ?? "en", contentOrg: space?.contentOrg ?? "" };
    const result = await loadNotesForRange(session, ctx, { chapter, from: 1, to: 200 }, await config(session, space));
    if (result.source !== "gl") return result.notes;
    // A translated note elsewhere in the chapter must not mask a verse available only in English.
    const covered = new Set(result.notes.map(note => note.verse));
    const fallback = await loadNotesForRange(session, { ...ctx, contentOrg: "" }, { chapter, from: 1, to: 200 });
    return result.notes.concat(fallback.notes.filter(note => !covered.has(note.verse)));
  }, []);
}

function readArticle(session: GtSession, space: Space | undefined, resource: "academia" | "palabras", path: string) {
  // Only article identifiers from the resource container belong in a repository path.
  if (!/^[a-z0-9_-]+(?:\/[a-z0-9_-]+)+$/i.test(path)) return Promise.resolve(null);
  return articles(session, `${spaceKey(space)}|${resource}|${path}`, async () => {
    const file = helpsMarkdownPath(resource, { path });
    const own = space?.contentOrg && resolveResourceRepo(resource, space.lang, await config(session, space));
    const fallback = resource === "academia" ? english.ta : english.tw;
    const repos: [string, string][] = [[english.owner, fallback]];
    if (own && space && (space.contentOrg !== english.owner || own !== fallback)) repos.unshift([space.contentOrg, own]);
    for (const [owner, repo] of repos) {
      const markdown = await readRaw(session, owner, repo, file);
      if (!markdown?.trim()) continue;
      const heading = resource === "academia" ? await readRaw(session, owner, repo, `${path}/title.md`) : null;
      const title = heading?.trim().replace(/^#+\s*/, "") || parseArticleTitle(markdown) || termLabel(path.split("/").pop()!);
      return { title, body: heading?.trim() ? markdown.trim() : articleBody(markdown).trim() };
    }
    return null;
  }, null);
}

export async function loadReadingAcademy(session: GtSession | null | undefined, workspace: Space | undefined, supportReference: string) {
  if (!session?.token || !supportReference) return null;
  return readArticle(session, workspace, "academia", articlePathOf(supportReference));
}

export async function readingWords(session: GtSession, space: Space | undefined, book: string, chapter: number, verse: number): Promise<StudyHelp[]> {
  if (!/^[A-Z0-9]{3}$/.test(book)) return [];
  const links = await wordLinks(session, book, async () => {
    const tsv = await readRaw(session, english.owner, english.twl, `twl_${book}.tsv`);
    return tsv ? parseTsvTable(tsv).rows : [];
  }, []);
  const here = links.filter((row) => {
    const ref = parseVerseRef(row.Reference || row.reference || "");
    return ref?.chapter === chapter && ref.verses.includes(verse);
  });
  const words = await Promise.all(here.map(async (row, index): Promise<StudyHelp | null> => {
    const path = twPathFromRc(row.TWLink || row.twlink || "");
    const quote = row.OrigWords || row.Quote || row.origWords;
    if (!path || !quote) return null;
    const article = await readArticle(session, space, "palabras", path);
    if (!article) return null;
    return { ...article, articlePath: path, id: tsvRowId(row) || `${path}-${index}`, verse, quote, occurrence: Math.max(1, Number(row.Occurrence || row.occurrence) || 1) };
  }));
  return words.filter((word): word is StudyHelp => word !== null);
}
