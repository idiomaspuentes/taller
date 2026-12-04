import type { AlignmentGroup } from "@usfm-tools/types";

/**
 * The guide of «Alinear»: an index of short animated guides, one per thing to learn (Abel, 4 December 2026: «todo en
 * un índice de guía», to go straight to the one needed). It replaced a walk through the first verse, which pointed at
 * the screen, skipped its steps when the verse came already aligned, and gave itself as seen without being shown
 * (#236).
 *
 * Each guide is a small copy of the tool (the bank, the boxes, the words with their ×) that plays by itself with a
 * finger. The example is a real verse, in the language of the interface (Abel, 4 December: Portuguese gets its own
 * words), against the Greek or, for a Hebrew original, the Hebrew, right to left.
 */

/** The guides, in the order they are told. Each one's texts are `alg.<id>.*` in the locales. */
export const ALIGN_GUIDES = ["one", "drag", "many", "join", "manyMany", "remove", "lexicon"] as const;
export type AlignGuideId = (typeof ALIGN_GUIDES)[number];

/** What is remembered, per person: the index was closed by them (it no longer opens by itself), and each guide opened. */
export const ALIGN_GUIDE_CLOSED = "alinear-guia:abierta";
export const alignGuideKey = (index: number) => `alinear-guia:${index + 1}`;

/**
 * Whether the index opens by itself now: the first time a person is aligning, once the verse is read and nothing else
 * of the guide is on view (what the step is for comes first). Not when they closed it before, nor when they chose
 * «Empezar sin guía» for this task. Whose the verse is, or whether it is complete, does not count: the guide teaches
 * how words are moved, not this verse.
 */
export function alignGuideOpensByItself(input: { aligning: boolean; loaded: boolean; otherGuideOnView: boolean; purposePending: boolean; seen: (key: string) => boolean; quietKey?: string }): boolean {
  if (!input.aligning || !input.loaded || input.otherGuideOnView || input.purposePending) return false;
  if (input.seen(ALIGN_GUIDE_CLOSED)) return false;
  if (input.quietKey && input.seen(input.quietKey)) return false;
  return true;
}

/**
 * What the index remembers as it is used: a guide opened gets its ✓; the index counts as seen only when the person
 * closes it («Cerrar», «Empezar a alinear», Escape). Never by time, by the verse being complete, or by leaving the
 * screen: whoever leaves without closing it finds it again next time.
 */
export function alignGuideMemory(deps: { seen: (key: string) => boolean; mark: (keys: string[]) => void }) {
  return {
    opened(index: number) {
      deps.mark([alignGuideKey(index)]);
    },
    closed() {
      deps.mark([ALIGN_GUIDE_CLOSED]);
    },
    hasSeen: (index: number) => deps.seen(alignGuideKey(index)),
  };
}

/** A verse comes already aligned when at least one of its boxes holds words of the draft. */
export function alignedAlready(groups: readonly AlignmentGroup[]): boolean {
  return groups.some((group) => group.targets.length > 0);
}

/** The script of the original of the project: its example, and which way its boxes read. */
export type AlignScript = "grc" | "hbo";

/**
 * A box of an example: its words of the original and, by the key of its phrase, the words of the draft that go in it
 * (`alg.<script>.<say>`, words split by spaces, so each language has as many as it needs).
 */
export type DemoBox = { id: string; src: string[]; say: string; filled?: boolean };

export type DemoGuide = {
  id: AlignGuideId;
  /** In the order of the original. */
  boxes: DemoBox[];
  /** The bank, in the order of the draft: the boxes whose phrases it holds. */
  bank: string[];
  /** The box the guide works on. */
  target: string;
  /** For «join»: the box joined to the target. */
  second?: string;
};

const box = (id: string, src: string[], say: string, filled = false): DemoBox => ({ id, src, say, ...(filled ? { filled } : {}) });

/**
 * The examples. Greek: Titus 1:1 («Pablo, siervo de Dios… de Jesucristo») and, for one draft word over two boxes,
 * John 1:1 («con Dios»: τὸν Θεόν, the article joined to its noun). Hebrew: Genesis 1:1 and, for one word over two
 * boxes, Genesis 28:19 («Betel»: בֵּית־אֵל).
 */
export const DEMOS: Record<AlignScript, DemoGuide[]> = {
  grc: [
    { id: "one", boxes: [box("paulos", ["Παῦλος"], "paulos"), box("doulos", ["δοῦλος"], "doulos"), box("theou", ["Θεοῦ"], "theou")], bank: ["paulos", "doulos", "theou"], target: "paulos" },
    { id: "drag", boxes: [box("paulos", ["Παῦλος"], "paulos", true), box("doulos", ["δοῦλος"], "doulos"), box("theou", ["Θεοῦ"], "theou")], bank: ["paulos", "doulos", "theou"], target: "doulos" },
    { id: "many", boxes: [box("paulos", ["Παῦλος"], "paulos", true), box("doulos", ["δοῦλος"], "doulos", true), box("theou", ["Θεοῦ"], "theou")], bank: ["paulos", "doulos", "theou"], target: "theou" },
    { id: "join", boxes: [box("pros", ["πρὸς"], "pros", true), box("ton", ["τὸν"], "tonTheon"), box("theon", ["Θεόν"], "tonTheon")], bank: ["pros", "ton"], target: "ton", second: "theon" },
    { id: "manyMany", boxes: [box("apostolos", ["ἀπόστολος"], "apostolos", true), box("iesou", ["Ἰησοῦ", "Χριστοῦ"], "iesou")], bank: ["apostolos", "iesou"], target: "iesou" },
    { id: "remove", boxes: [box("apostolos", ["ἀπόστολος"], "apostolos", true), box("iesou", ["Ἰησοῦ", "Χριστοῦ"], "iesou", true)], bank: ["apostolos", "iesou"], target: "iesou" },
    { id: "lexicon", boxes: [box("paulos", ["Παῦλος"], "paulos"), box("doulos", ["δοῦλος"], "doulos"), box("theou", ["Θεοῦ"], "theou")], bank: ["paulos", "doulos", "theou"], target: "theou" },
  ],
  hbo: [
    { id: "one", boxes: [box("bereshit", ["בְּרֵאשִׁית"], "bereshit"), box("bara", ["בָּרָא"], "bara"), box("elohim", ["אֱלֹהִים"], "elohim")], bank: ["bereshit", "bara", "elohim"], target: "elohim" },
    { id: "drag", boxes: [box("bereshit", ["בְּרֵאשִׁית"], "bereshit"), box("bara", ["בָּרָא"], "bara"), box("elohim", ["אֱלֹהִים"], "elohim", true)], bank: ["bereshit", "bara", "elohim"], target: "bara" },
    { id: "many", boxes: [box("bereshit", ["בְּרֵאשִׁית"], "bereshit"), box("bara", ["בָּרָא"], "bara", true), box("elohim", ["אֱלֹהִים"], "elohim", true)], bank: ["bereshit", "bara", "elohim"], target: "bereshit" },
    { id: "join", boxes: [box("hamakom", ["הַמָּקוֹם"], "hamakom", true), box("hahu", ["הַהוּא"], "hahu", true), box("beit", ["בֵּית"], "betEl"), box("el", ["אֵל"], "betEl")], bank: ["hahu", "hamakom", "beit"], target: "beit", second: "el" },
    { id: "manyMany", boxes: [box("elohim", ["אֱלֹהִים"], "elohim", true), box("et", ["אֵת", "הַשָּׁמַיִם"], "etHashamayim")], bank: ["elohim", "et"], target: "et" },
    { id: "remove", boxes: [box("elohim", ["אֱלֹהִים"], "elohim", true), box("et", ["אֵת", "הַשָּׁמַיִם"], "etHashamayim", true)], bank: ["elohim", "et"], target: "et" },
    { id: "lexicon", boxes: [box("bereshit", ["בְּרֵאשִׁית"], "bereshit"), box("bara", ["בָּרָא"], "bara"), box("elohim", ["אֱלֹהִים"], "elohim")], bank: ["bereshit", "bara", "elohim"], target: "elohim" },
  ],
};

/** What the lexicon sheet of the last guide shows: the word, its lemma and number (its meaning is in the locales). */
export const DEMO_LEXICON: Record<AlignScript, { word: string; lemma: string; strong: string }> = {
  grc: { word: "Θεοῦ", lemma: "θεός", strong: "G2316" },
  hbo: { word: "אֱלֹהִים", lemma: "אֱלֹהִים", strong: "H430" },
};

/** The words of a phrase of the draft, as the bank shows them. */
export const phraseWords = (phrase: string): string[] => phrase.split(/\s+/).filter(Boolean);
