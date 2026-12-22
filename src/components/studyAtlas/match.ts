import { BOOKS } from "../../domain/books";
import { strongKey } from "../../domain/termStrong";
import { groupOfWordAt, type StudySource } from "../../domain/passageHelps";
import { alignmentGroupsForVerse, tokenizeVersePlainText } from "../../domain/helpQuoteMatch";
import { refCards, selectedPronoun } from "../../domain/refCard";
import type { ReferentFile } from "../../domain/referents";

export type AtlasProps = {
  at: { book: string; chapter: number; verse: number };
  source: StudySource;
  index: number;
  word: string;
  alignedNames?: string[];
};

export type Relation = "parents" | "children" | "siblings" | "partners";
type Kin = [string, [number, number]];
export type Entity = {
  names: string[];
  strong: string[];
  point?: { lat: number; lon: number; sure: number; form: number };
  terrain?: string;
  primary?: string;
  personalNames?: string[];
  gender?: number;
  family?: Partial<Record<Relation, Kin[]>>;
};
export type Atlas = {
  records: Record<string, Entity>;
  byBook: Record<string, Record<number, string[]>>;
};

const clean = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/['’]s\b/g, "").replace(/[^\p{L}]/gu, "");

export function atlasMatch(atlas: Atlas, { at, source, index, word, alignedNames }: AtlasProps, refs?: ReferentFile | null) {
  const book = at.book.trim().toUpperCase();
  const verses = atlas.byBook[book];
  const group = groupOfWordAt({ source, ...at, index });
  const form = clean(word);
  if (!verses || !group || !form || clean(tokenizeVersePlainText(source.verses[at.verse] ?? "")[index] ?? "") !== form) return;

  // Resolve homonyms within the verse before checking whether the entity has a map or relatives.
  function unique(chapter: number, verse: number, keys: (string | null)[], name?: string) {
    const candidates = (verses[chapter * 1000 + verse] ?? []).filter(id => {
      const entity = atlas.records[id];
      if (!entity || !entity.strong.some(s => {
        const key = strongKey(s);
        return key && keys.includes(key);
      })) return false;
      // Some topics represent both a patriarch and a nation. Require a personal alias or a cited family link.
      if (entity.personalNames && !entity.personalNames.some(n => clean(n) === name)) {
        const ref = BOOKS.findIndex(b => b.code === book) + 1;
        const at = ref * 1000000 + chapter * 1000 + verse;
        if (!Object.values(entity.family ?? {}).some(links => links.some(([, [a, z]]) => a <= at && at <= z))) return false;
      }
      // Pronouns have no name check. Only accept the person's primary key, never a related topic's alias.
      if (!name) return !!entity.primary && keys.includes(strongKey(entity.primary));
      return entity.names.some(n => clean(n) === name ||
        n.split(/[\s-]+/).some(part => /^\p{Lu}/u.test(part) && clean(part) === name && name.length >= 3));
    });
    return candidates.length === 1 ? candidates[0] : undefined;
  }
  // Verify names against both the source key and names in the same verse.
  // Strong numbers alone can also match a different place's compound name.
  if (alignedNames && group.sources.length === 1 && clean(group.sources[0]!.content) === form) {
    const key = strongKey(group.sources[0]!.strong);
    if (!key) return;
    const ids = new Set(alignedNames.map(clean).filter(Boolean)
      .map(name => unique(at.chapter, at.verse, [key], name)).filter(Boolean));
    if (ids.size === 1) return [...ids][0];
  }
  const direct = unique(at.chapter, at.verse, group.sources.map(s => strongKey(s.strong)), form);
  if (direct || !refs || !selectedPronoun(word)) return direct;
  const groups = alignmentGroupsForVerse(source.alignments, book, at.chapter, at.verse) ?? [];
  const cards = refCards(refs, at, group, groups, word, group.targets.map(w => w.word));
  if (cards.length !== 1 || cards[0].targets.length !== 1) return;
  const target = cards[0].targets[0];
  if (!target.strong) return;
  return unique(target.chapter, target.verse, [strongKey(target.strong)]);
}
