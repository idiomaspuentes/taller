import places from "./places.json";
import { strongKey } from "../../domain/termStrong";
import { groupOfWordAt, type StudySource } from "../../domain/passageHelps";
import { tokenizeVersePlainText } from "../../domain/helpQuoteMatch";

export type AtlasProps = {
  at: { book: string; chapter: number; verse: number };
  source: StudySource;
  index: number;
  word: string;
};

const clean = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[^\p{L}]/gu, "")
    .toLowerCase();

export type Place = keyof typeof places;
export function isPlace(id: string): id is Place {
  return Object.prototype.hasOwnProperty.call(places, id);
}

// An aligned group can cover more than one noun. Require both the selected name and its lexicon key.
const cities = (Object.keys(places) as Place[]).map(id => ({
  id, names: places[id].names.map(clean), strong: places[id].strong,
}));

export function atlasMatch({ at, source, index, word }: AtlasProps) {
  const book = at.book.trim().toUpperCase();
  if (!word || !source.alignments?.[`${book} ${at.chapter}:${at.verse}`]) return;
  const form = clean(word);
  if (clean(tokenizeVersePlainText(source.verses[at.verse] ?? "")[index] ?? "") !== form) return;
  const group = groupOfWordAt({ source, ...at, index });
  if (!group) return;
  const has = (code: string) => group.sources.some((s) => s.strong.split(":").includes(code));
  const matches = cities.filter(city => city.names.includes(form) &&
    group.sources.some(source => city.strong.includes(strongKey(source.strong) ?? "")));
  if (matches.length === 1) return matches[0]!.id;
  if (book !== "NEH") return;
  // A preposition can share a single alignment with the proper noun.
  if (at.chapter === 1 && at.verse === 1) {
    if (has("H5166") && ["nehemiah", "nehemias", "neemias"].includes(form)) return "per:nehemiah-neh-1-1";
    if (has("H2446") && ["hacaliah", "hacalias", "hakalya", "jacalias"].includes(form)) return "per:hacaliah";
  }
  if (at.chapter === 1 && at.verse === 2 && has("H2607") && ["hanani", "janani"].includes(form))
    return "per:hanani-neh-1-2";
  // Only the narrator's singular forms, excluding the people's reply.
  if (
    at.chapter === 2 &&
    at.verse === 18 &&
    ["i", "me", "my", "yo", "mi", "eu", "mim", "meu"].includes(form) &&
    group.sources.some((s) => ["ואגיד", "אלהי", "עלי", "לי"].includes(clean(s.content)))
  )
    return "per:nehemiah-neh-1-1";
}
