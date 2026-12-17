/**
 * Marks of «revisada» on the items of a review (notes, questions, the paragraphs of an introduction): the stamp of
 * the author's text when it was read, and whether an item still counts as reviewed against the text it has now.
 */

/**
 * A short fingerprint of what the author wrote (a note, or a question and its answer). Spaces do not count: the
 * editor may re-wrap a text without anybody having changed a word. Not a secret, only a way to tell «same» from «changed».
 */
export function textStamp(text: string, secondary?: string): string {
  const flat = (value: string) => value.replace(/\s+/g, " ").trim();
  const input = `${flat(text)}\u0001${flat(secondary ?? "")}`;
  // FNV-1a over UTF-16 code units, 32 bits.
  let hash = 0x811c9dc5;
  for (let at = 0; at < input.length; at++) {
    hash ^= input.charCodeAt(at);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** Whether `place` was marked and its text is still the one that was read. */
export function isReviewed(marks: Record<string, string>, place: string, stamp: string): boolean {
  return marks[place] === stamp;
}

/** Only this reviewer's requests count toward their progress. A missing translation
 * cannot be signed off by the bulk action, even if it still has an old stamp. */
export function noteProgress(ids: string[], marks: ReadonlySet<string>, requests: ReadonlySet<string>, untranslated: ReadonlySet<string>) {
  const asked = new Set(ids.filter(id => requests.has(id)));
  const pending = ids.filter(id => !asked.has(id) && (untranslated.has(id) || !marks.has(id)));
  const bulk = new Set(pending.filter(id => !untranslated.has(id)));
  return { asked, pending, bulk, done: ids.length - pending.length };
}
