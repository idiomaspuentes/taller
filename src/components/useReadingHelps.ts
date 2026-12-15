import { useContext, useEffect, useState } from "react";
import type { StudyHelp } from "../domain/passageHelps";
import { ReadingLexicon } from "./WordSheet";
import { readingNotes, readingWords, loadReadingAcademy, type ReadingNote } from "./readingHelps";

export { loadReadingAcademy };

const empty: StudyHelp[] = [];

type Helps = { notes: StudyHelp[]; keywords: StudyHelp[] };
const none: Helps = { notes: empty, keywords: empty };

/** Only the current request may supply the card. A different chapter can have the same verse number. */
export function useReadingHelps(book: string, chapter: number, verse: number, enabled: boolean): Helps {
  const { session, workspace } = useContext(ReadingLexicon);
  const [loaded, setLoaded] = useState<{ key: string; helps: Helps }>();
  const code = book.trim().toUpperCase();
  const key = enabled && session?.token && code && chapter && verse
    ? [session.host, session.username, workspace?.id, workspace?.contentOrg, workspace?.lang, workspace?.pmOrg, code, chapter, verse].join("|")
    : "";
  useEffect(() => {
    if (!key || !session) return;
    let alive = true;
    const update = (part: Partial<Helps>) => {
      if (alive) setLoaded((old) => ({ key, helps: { ...(old?.key === key ? old.helps : none), ...part } }));
    };
    void readingNotes(session, workspace, code, chapter).then((rows) => {
      update({ notes: rows.filter(note => note.verse === verse) });
    });
    void readingWords(session, workspace, code, chapter, verse).then((keywords) => update({ keywords }));
    return () => { alive = false; };
  }, [key, session, workspace, code, chapter, verse]);
  return loaded?.key === key ? loaded.helps : none;
}

/** Counts on collapsed review rows share the chapter request without fetching every article. */
export function useReadingNotes(book: string, chapter: number) {
  const { session, workspace } = useContext(ReadingLexicon);
  const [loaded, setLoaded] = useState<{ key: string; rows: ReadingNote[] }>();
  const key = session?.token && book && chapter
    ? [session.host, session.username, workspace?.id, workspace?.contentOrg, workspace?.lang, workspace?.pmOrg, book, chapter].join("|")
    : "";
  useEffect(() => {
    if (!key || !session) return;
    let alive = true;
    void readingNotes(session, workspace, book, chapter).then((rows) => {
      if (alive) setLoaded({ key, rows });
    });
    return () => { alive = false; };
  }, [key, session, workspace, book, chapter]);
  return loaded?.key === key ? loaded.rows : [];
}
