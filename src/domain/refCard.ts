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

type RefRow = { target: ReferentTarget; index: number; word: Original };
type Traits = Set<string>;

function traits(word: Original) {
  const parts = describeMorph(word.morph).map(part => new Set(part.flatMap(label => "key" in label ? [label.key] : [])));
  return {
    verb: parts.find(part => part.has("verb")),
    suffix: parts.find(part => part.has("pronominal")),
    pronoun: parts.find(part => part.has("pronoun")),
    adjective: parts.find(part => part.has("possessive")),
    noun: parts.some(part => part.has("noun")),
  };
}

// The verb and its object suffix can have different persons and numbers.
// Grammatical gender in the original need not match English (e.g. "it").
function agrees(part: Traits, key: string) {
  const person = /^(i|me|my|mine|myself|we|us|our|ours|ourselves)$/.test(key) ? "first"
    : key.startsWith("you") ? "second" : "third";
  const plural = /^(we|us|our|ours|ourselves|they|them|their|theirs|themselves|yourselves)$/.test(key);
  if (["first", "second", "third"].some(p => p !== person && part.has(p))) return false;
  // Greek possessive adjectives agree in number with the possessed noun.
  return part.has("possessive") || /^(you|your|yours)$/.test(key) || !(plural ? part.has("singular") : part.has("plural") || part.has("dual"));
}

function pronounRows(rows: RefRow[], group: AlignmentGroup, key: string, aligned: string[]) {
  const forms = group.sources.map(traits);
  const words = aligned.map(word => clean(word).toLowerCase());
  const pos = words.indexOf(key);
  const ambiguous = key === "it" || key === "you";
  const possessive = possessives.has(key) || independent.has(key);
  const otherSubject = words.slice(0, pos).some(w => subjects.has(w) && w !== key);
  const direct = rows.filter(({ target, index }) => {
    if (target.kind !== "refers") return false;
    const { suffix, pronoun, noun, adjective, verb } = forms[index]!;
    if (adjective) return possessive && agrees(adjective, key);
    const part = suffix ?? pronoun;
    if (!part || !agrees(part, key)) return false;
    if (suffix && subjects.has(key) && !ambiguous && (verb || forms.length > 1)) return false;
    if (noun && suffix && !possessive && words.some(w => possessives.has(w))) return false;
    if (possessive && !objects.has(key) && !suffix && !part.has("genitive")) return false;
    if (part.has("genitive") && !possessive && words.some(w => possessives.has(w))) return false;
    return true;
  });
  if (direct.length) return direct;
  if (independent.has(key) || (ambiguous && words.lastIndexOf(key) !== pos)) return [];

  // English can add participants in a paraphrase. Don't assign a frame from
  // another verb, or interpret an independent possessive as the verb's patient.
  const frames = forms.flatMap(({ verb, suffix }, index) => {
    if (!verb) return [];
    const frame = rows.filter(row => row.index === index && row.target.kind !== "refers");
    if (!frame.length) return [];
    const of = (role: ReferentTarget["kind"]) => frame.filter(row => row.target.kind === role);
    const explicit = verb.has("first") || verb.has("second") || verb.has("third");
    const passive = verb.has("passive") || verb.has("participle_passive") || verb.has("qal_passive");
    const roles = passive ? [of("subject")] : [of("subject"), of("causer"), of("agent")];
    // A participle can support "he was prophesying", but has no first-
    // or second-person marker to support a paraphrase like "I could speak".
    const participle = verb.has("participle_active") || verb.has("participle");
    const participialSubject = participle && /^(he|she|they)$/.test(key) &&
      (verb.has("singular") || verb.has("plural")) && !otherSubject && forms.length === 1;
    const subject = (explicit || participialSubject) && agrees(verb, key)
      ? roles.find(set => set.length) ?? [] : [];
    // With an extra causer or recipient the suffix need not point to A1.
    const patient = of("causer").length || of("other").length ? [] : of("patient");
    const objectMatch = !!suffix && agrees(suffix, key);
    return [{ subject, patient, objectMatch, infinitive: verb.has("infinitive_construct") }];
  });
  if (frames.length > 1) {
    if (!subjects.has(key) || ambiguous) return [];
    // Coordinated verbs may repeat the same subject. Do not merge distinct frames.
    const ids = frames.map(f => JSON.stringify(f.subject.map(row => row.target)));
    return ids.every(id => id === ids[0]) ? frames.flatMap(f => f.subject) : [];
  }
  if (!frames.length) return [];
  const { subject, patient, objectMatch, infinitive } = frames[0]!;
  // A suffix on an infinitive can identify its subject instead of its object.
  if (infinitive && !otherSubject) return [];
  if (ambiguous) {
    // "They consecrated it" and "you sent me" share one source word each.
    if (objectMatch && (!subject.length || otherSubject || (key === "it" && pos === words.length - 1))) return patient;
    if (objectMatch || pos < 0 || otherSubject) return [];
    // An inserted "it" (e.g. "ate it") is not evidence for an implicit subject.
    if (key === "it" && pos === words.length - 1) return [];
  }
  if (subjects.has(key)) return subject;
  return objectMatch ? patient : [];
}

export function refCards(file: ReferentFile | null, at: Place, group: AlignmentGroup, groups: AlignmentGroup[], selected = "", aligned: string[] = []): RefCard[] {
  if (!file) return [];
  const surfaces = groups.flatMap((row) => row.sources.map((word) => word.content));
  const rows = group.sources.flatMap((word, index) =>
    alignedReferents(file, at, word, surfaces).map((target) => ({ target, index, word })));
  if (!rows.length) return [];
  const key = clean(selected).toLowerCase();
  const companion = companionOf(key, group, aligned);
  // In “my house” the suffix identifies the possessor, never the house.
  if (group.sources.length === 1 && aligned.length === 2 && key === clean(aligned[1]!).toLowerCase() &&
      companionOf(clean(aligned[0]!).toLowerCase(), group, aligned)) return [];
  const matches = selectedPronoun(key) ? pronounRows(rows, group, key, aligned.length ? aligned : group.targets.map(t => t.word)) : rows;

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
