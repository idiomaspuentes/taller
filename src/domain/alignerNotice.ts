import type { ReviewDecision } from "./reviewRound";

/**
 * Whoever aligned a verse is told when its text changes under them (#237): the person who gave the last «Terminé»
 * (`al-done`) on it, in the subtarea where they gave it, which the mark keeps as its `sessionId`. Shared by the two
 * places a text is corrected: the tuning tools, and the tool that aligns (#241).
 */
export function alignerToTell(params: {
  decisions: ReviewDecision[];
  chapter: number;
  verse: number;
  /** Never these: whoever changed the text, whoever is telling. */
  except: string[];
  /**
   * The verse as it is now (`alignmentFingerprint`). A «Terminé» given over this very version is not undone by the
   * change: whoever gave it already aligned the corrected text, and is not told.
   */
  newHash?: string;
}): { login: string; issue: number } | undefined {
  const id = `al-done:${params.chapter}:${params.verse}`;
  const last = params.decisions
    .filter((d) => d.itemId === id)
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0];
  const login = last?.reviewer.trim() ?? "";
  const issue = Number(last?.sessionId);
  if (!last || !login || !Number.isInteger(issue) || issue <= 0) return undefined;
  if (params.except.some((who) => who.trim().toLowerCase() === login.toLowerCase())) return undefined;
  if (params.newHash && last.textHash === params.newHash) return undefined;
  return { login, issue };
}
