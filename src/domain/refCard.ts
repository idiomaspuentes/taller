import type { AlignmentGroup } from "@usfm-tools/types";
import { alignedReferents, referentKey, type ReferentFile, type ReferentTarget } from "./referents";
import { describeMorph } from "./morphology";
import { strongParts, sensesOfWord, glossOfWord, type LexiconFile } from "./lexicon";
import { buildGatewayTokenOccurrences, gatewayQuoteFromTokenIndices, mapTargetToTokenIndex, tokenizeVersePlainText } from "./helpQuoteMatch";

type Original = AlignmentGroup["sources"][number];
type Place = { chapter: number; verse: number };
export type RefCard = {
  role: ReferentTarget["kind"];
  targets: ReferentTarget[];
  joint: boolean;
  companion?: { word: string; strong: string };
};

const clean = (text: string) => text.replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "");
const subjects = new Set(["i", "you", "he", "she", "it", "we", "they"]);
const objects = new Set(["me", "him", "her", "us", "them", "myself", "yourself", "himself", "herself", "itself", "ourselves", "yourselves", "themselves"]);
const possessives = new Set(["my", "our", "your", "his", "her", "its", "their"]);
const independent = new Set(["mine", "ours", "yours", "hers", "theirs"]);

export function selectedPronoun(text: string): string {
  const word = clean(text);
  const key = word.toLowerCase();
  return subjects.has(key) || objects.has(key) || possessives.has(key) || independent.has(key) ? word : "";
}

// A translated pair alone cannot establish possession. Require a single noun with a
// pronominal suffix, and the same two words in the alignment and in the reading.
function companionOf(key: string, group: AlignmentGroup, aligned: string[]) {
  const source = group.sources[0];
  if (!possessives.has(key) || group.sources.length !== 1 || !source || aligned.length !== 2 || group.targets.length !== 2) return;
  if (!/^(He|Ar),(?:[CRT][^:]*:)*N[^:]*:Sp[123][mfc][sp]$/i.test(source.morph ?? "")) return;
  const suffix = source.morph!.slice(-3);
  const person = key === "my" || key === "our" ? "1" : key === "your" ? "2" : "3";
  const number = key === "our" || key === "their" ? "p" : key === "your" ? "" : "s";
  if (!suffix.startsWith(person) || !suffix.endsWith(number)) return;
  const [first, second] = aligned.map(clean);
  if (first?.toLowerCase() !== key || !second || !/^\p{L}[\p{L}\p{M}'’-]*$/u.test(second)) return;
  if (group.targets.some((target, i) => clean(target.word).toLowerCase() !== clean(aligned[i]!).toLowerCase())) return;
  return { word: second, strong: source.strong };
}

function pluralVerb(word: Original) {
  return describeMorph(word.morph).some((part) =>
    part.some((label) => "key" in label && label.key === "verb") &&
    part.some((label) => "key" in label && label.key === "plural"));
}

export function refCards(file: ReferentFile | null, at: Place, group: AlignmentGroup, groups: AlignmentGroup[], selected = "", aligned: string[] = []): RefCard[] {
  if (!file) return [];
  const surfaces = groups.flatMap((row) => row.sources.map((word) => word.content));
  const rows = group.sources.flatMap((word, index) =>
    alignedReferents(file, at, word, surfaces).map((target) => ({ target, index, word })));
  if (!rows.length) return [];
  const key = clean(selected).toLowerCase();
  const of = (kind: ReferentTarget["kind"]) => rows.filter(({ target }) => target.kind === kind);
  const direct = of("refers");
  const companion = companionOf(key, group, aligned);
  // In “my house” the suffix identifies the possessor, never the house.
  if (group.sources.length === 1 && aligned.length === 2 && key === clean(aligned[1]!).toLowerCase() &&
      companionOf(clean(aligned[0]!).toLowerCase(), group, aligned)) return [];
  let matches = rows;

  // A broad alignment may include a third-person pronoun as well as a suffix.
  // Prefer a matching grammatical person only when the morphology identifies it.
  if (direct.length && (objects.has(key) || possessives.has(key) || independent.has(key) || key === "it" || key === "you")) {
    matches = direct;
    const person = /^(me|my|myself)$/.test(key) ? "1cs" : /^(us|our|ourselves)$/.test(key) ? "1cp" : "";
    if (person) {
      const exact = direct.filter(({ word, target }) => target.piece && word.morph?.endsWith("Sp" + person));
      if (exact.length) matches = exact;
    }
  } else if (subjects.has(key)) {
    matches = [of("subject"), of("causer"), of("agent"), direct].find((set) => set.length) ?? [];
  } else if (objects.has(key) || possessives.has(key)) {
    matches = of("patient");
  }

  const cards: RefCard[] = [];
  for (const role of ["refers", "subject", "causer", "agent", "patient", "other"] as const) {
    const same = matches.filter(({ target }) => target.kind === role);
    if (!same.length) continue;
    // Test the provenance before collapsing repeated targets across an alignment.
    const joint = role === "agent" && same.every((row) => row.index === same[0]!.index) && pluralVerb(same[0]!.word);
    const unique = new Map<string, ReferentTarget>();
    for (const { target } of same) {
      const id = [target.chapter, target.verse, target.strong, referentKey(target.text)].join("|");
      unique.set(id, target);
    }
    cards.push({
      role, targets: [...unique.values()], joint: joint && unique.size > 1,
      ...(role === "refers" && companion && same.every(({ target }) => target.piece) ? { companion } : {}),
    });
  }
  return cards;
}

/** Only quote a uniquely aligned occurrence in the published literal source. */
export function referenceQuote(target: Pick<ReferentTarget, "strong" | "text">, groups: AlignmentGroup[], text: string): string | null {
  if (!target.strong || !text) return null;
  const matches = groups.filter((group) => group.sources.some((word) => strongParts(word.strong).some((part) => {
    const number = Number(target.strong.slice(1).replace(/[a-z]$/, ""));
    if (part.number !== number || target.strong[0] !== (part.kind === "hebrew" ? "H" : "G")) return false;
    if (part.letter && /[a-z]$/.test(target.strong) && !target.strong.endsWith(part.letter)) return false;
    return [word.content, word.lemma].some((form) => referentKey(form) === referentKey(target.text));
  })));
  if (matches.length !== 1 || matches[0]!.sources.length !== 1 || matches[0]!.sources[0]!.occurrences !== 1) return null;
  const tokens = tokenizeVersePlainText(text);
  const meta = buildGatewayTokenOccurrences(tokens);
  const indices = matches[0]!.targets.map((word) => mapTargetToTokenIndex(meta, word)).sort((a, b) => a - b);
  if (indices.some((i) => i < 0)) return null;
  return gatewayQuoteFromTokenIndices(tokens, indices);
}

export function referenceGloss(file: LexiconFile, at: Place & { book: string }, letter: string) {
  const senses = sensesOfWord(file, at, letter);
  if (senses.here.length > 1 && !senses.byVerse) return "";
  return glossOfWord(file, at, letter);
}

export function visibleText(text: string, showHebrew: boolean) {
  return !showHebrew && /\p{Script=Hebrew}/u.test(text) ? "" : text;
}
