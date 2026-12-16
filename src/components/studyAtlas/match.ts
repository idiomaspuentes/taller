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

export function atlasMatch({ at, source, index, word }: AtlasProps) {
  const book = at.book.trim().toUpperCase();
  if (book !== "NEH" || !word || !source.alignments?.[`NEH ${at.chapter}:${at.verse}`]) return;
  const form = clean(word);
  if (clean(tokenizeVersePlainText(source.verses[at.verse] ?? "")[index] ?? "") !== form) return;
  const group = groupOfWordAt({ source, ...at, index });
  if (!group) return;
  const has = (code: string) => group.sources.some((s) => s.strong.split(":").includes(code));
  // A preposition can share a single alignment with the proper noun.
  if (at.chapter === 1 && at.verse === 1) {
    if (has("H7800") && ["susa", "susan", "shushan"].includes(form)) return "susa";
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
