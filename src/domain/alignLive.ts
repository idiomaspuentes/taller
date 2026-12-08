import type { AlignmentGroup, OriginalWord } from "@usfm-tools/types";
import type { Peer } from "./presence";

/**
 * «Trabajar juntos en línea» (alinear entrega 6; Abel, 4 December 2026): who else is in the chapter and what they do,
 * and the boxes of whoever aligns, sent live to whoever watches. Pure. Nothing here is kept: what counts is what is
 * saved in Door43, and the relay server only passes messages on (it drops any over 4096 bytes).
 */

/** The words of a verse as both sides have them: enough to rebuild the groups from indices. */
export type LiveWord = { surface: string; occurrence: number; occurrences: number };
export type LiveOriginalWord = LiveWord & { strong: string; lemma: string; morph?: string };

/** The relay server drops larger messages; whatever does not fit goes without its boxes. */
export const LIVE_MAX_BYTES = 3800;
/** Changes in a row are sent together, once this long has passed without another (each one is a tap). */
export const LIVE_DEBOUNCE_MS = 250;
/** How long whoever is watched may be missing from the verse before the watcher is told they left. */
export const LIVE_LEFT_GRACE_MS = 4000;
/** While somebody watches, the boxes are sent again this often: a watcher who joined late, or lost a message, catches up. */
export const LIVE_RESEND_MS = 20_000;

const nfc = (w: string) => w.normalize("NFC");

/**
 * A short signature of the verse's words (FNV-1a, 32 bits): the indices only mean the same words if both sides have
 * the same draft and the same original.
 */
export function liveSignature(draft: LiveWord[], original: LiveWord[]): string {
  let h = 0x811c9dc5;
  const text = `${draft.map((w) => nfc(w.surface)).join(" ")}\u0000${original.length}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

function indexOfWord(words: LiveWord[], surface: string, occurrence: number, used: Set<number>): number {
  const want = nfc(surface);
  for (let i = 0; i < words.length; i++) {
    if (used.has(i)) continue;
    if (nfc(words[i]!.surface) === want && words[i]!.occurrence === occurrence) return i;
  }
  return -1;
}

/**
 * The groups as indices: one group per `;`, each the indices of the original joined by `.`, a `-`, and those of the
 * draft (`4.5-` is a joined box with no words yet). A word that is not in the verse is left out.
 */
export function encodeLiveLinks(groups: AlignmentGroup[], original: LiveWord[], draft: LiveWord[]): string {
  const usedO = new Set<number>();
  const usedD = new Set<number>();
  const parts: string[] = [];
  for (const g of groups) {
    const src = g.sources.map((s) => indexOfWord(original, s.content, s.occurrence, usedO)).filter((i) => i >= 0);
    src.forEach((i) => usedO.add(i));
    const tgt = g.targets.map((w) => indexOfWord(draft, w.word, w.occurrence, usedD)).filter((i) => i >= 0);
    tgt.forEach((i) => usedD.add(i));
    if (!src.length) continue;
    parts.push(`${src.join(".")}-${tgt.join(".")}`);
  }
  return parts.join(";");
}

const INDEX = /^\d{1,4}$/;

/**
 * The groups back from their indices, over this side's own copy of the verse; `null` when anything is not an index
 * of the verse or a word comes twice (a message from another text, or a broken one: nothing of it is drawn).
 */
export function decodeLiveLinks(links: string, original: LiveOriginalWord[], draft: LiveWord[]): AlignmentGroup[] | null {
  if (typeof links !== "string") return null;
  if (!links) return [];
  const usedO = new Set<number>();
  const usedD = new Set<number>();
  const groups: AlignmentGroup[] = [];
  for (const part of links.split(";")) {
    const dash = part.indexOf("-");
    if (dash <= 0 || part.indexOf("-", dash + 1) >= 0) return null;
    const read = (s: string, max: number, used: Set<number>): number[] | null => {
      if (!s) return [];
      const out: number[] = [];
      for (const piece of s.split(".")) {
        if (!INDEX.test(piece)) return null;
        const i = Number(piece);
        if (i >= max || used.has(i)) return null;
        used.add(i);
        out.push(i);
      }
      return out;
    };
    const src = read(part.slice(0, dash), original.length, usedO);
    const tgt = read(part.slice(dash + 1), draft.length, usedD);
    if (!src || !tgt || !src.length) return null;
    groups.push({
      sources: src.map((i): OriginalWord => {
        const t = original[i]!;
        return { strong: t.strong, lemma: t.lemma, ...(t.morph !== undefined ? { morph: t.morph } : {}), content: t.surface, occurrence: t.occurrence, occurrences: t.occurrences };
      }),
      targets: tgt.map((i) => ({ word: draft[i]!.surface, occurrence: draft[i]!.occurrence, occurrences: draft[i]!.occurrences })),
    });
  }
  return groups;
}

/** What goes on the wire for the boxes of a verse. */
export type LiveBoxes = { type: "taller:boxes"; item: string; sig: string; seq: number; links?: string; big?: true };

/** The message for the boxes of a verse; without its boxes (`big`) when it would not fit through the relay server. */
export function liveBoxesMessage(p: { item: string; sig: string; seq: number; links: string; sender: string }): LiveBoxes {
  const full: LiveBoxes = { type: "taller:boxes", item: p.item, sig: p.sig, seq: p.seq, links: p.links };
  // As the connection wraps it: {type:"relay", message:{type, senderId, payload}}.
  const wire = JSON.stringify({ type: "relay", message: { type: full.type, senderId: p.sender, payload: full } });
  if (new TextEncoder().encode(wire).byteLength <= LIVE_MAX_BYTES) return full;
  return { type: "taller:boxes", item: p.item, sig: p.sig, seq: p.seq, big: true };
}

/** A message of boxes as it came: kept only if well formed. */
export function readLiveBoxes(payload: unknown): LiveBoxes | null {
  const m = payload as Partial<LiveBoxes> | null;
  if (!m || typeof m !== "object" || typeof m.item !== "string" || typeof m.sig !== "string" || typeof m.seq !== "number" || !Number.isFinite(m.seq)) return null;
  if (m.big === true) return { type: "taller:boxes", item: m.item, sig: m.sig, seq: m.seq, big: true };
  if (typeof m.links !== "string") return null;
  return { type: "taller:boxes", item: m.item, sig: m.sig, seq: m.seq, links: m.links };
}

// ---------------------------------------------------------------- who is here, and doing what

/** The item of a verse in the room of the step: `al:<chapter>:<verse>`. */
export function verseOfItem(item: string | undefined, chapter: number): number | null {
  const m = /^al:(\d+):(\d+)$/.exec(item ?? "");
  if (!m || Number(m[1]) !== chapter) return null;
  return Number(m[2]);
}

export type PeerDoing =
  | { kind: "aligning"; verse: number }
  | { kind: "reviewing"; verse: number }
  | { kind: "watching"; verse: number; whom: string }
  | { kind: "waiting" };

/** What a person in the room is doing, as their focus says it. Watching: whom, from who is aligning that verse. */
export function peerDoing(peer: Peer, peers: Peer[], chapter: number): PeerDoing {
  const verse = verseOfItem(peer.focus?.item, chapter);
  if (verse === null || !peer.focus) return { kind: "waiting" };
  if (peer.focus.doing === "writing") return { kind: "aligning", verse };
  if (peer.focus.doing === "watching") {
    const whom = peers.find((p) => p.login !== peer.login && p.focus?.doing === "writing" && p.focus.item === peer.focus!.item)?.login ?? "";
    return { kind: "watching", verse, whom };
  }
  return { kind: "reviewing", verse };
}

/** Who is aligning a verse now, by the room ("" when nobody): Taller does not give it to anybody else to align. */
export function aligningNow(peers: Peer[], item: string, me: string): string {
  const self = me.trim().toLowerCase();
  return peers.find((p) => p.login !== self && p.focus?.doing === "writing" && p.focus.item === item)?.login ?? "";
}

/** Who is watching a verse now (its aligner sends them the boxes). */
export function watchersOf(peers: Peer[], item: string): string[] {
  return peers
    .filter((p) => p.focus?.doing === "watching" && p.focus.item === item)
    .map((p) => p.login)
    .sort();
}

/**
 * The names in the line of people (boceto v2, screen 12), as the key to say them with: one, two, three, or two and
 * how many more.
 */
export function namesLine(names: string[]): { key: "one" | "two" | "three" | "many"; a: string; b: string; c: string; n: number } {
  const [a = "", b = "", c = ""] = names;
  if (names.length <= 1) return { key: "one", a, b: "", c: "", n: 0 };
  if (names.length === 2) return { key: "two", a, b, c: "", n: 0 };
  if (names.length === 3) return { key: "three", a, b, c, n: 0 };
  return { key: "many", a, b, c: "", n: names.length - 2 };
}

/** Boxes (by the indices of their words of the original) that are new or hold other words than before: shown in green. */
export function changedBoxes(before: AlignmentGroup[] | null, after: AlignmentGroup[], original: LiveWord[], draft: LiveWord[]): Set<number> {
  const keyOf = (groups: AlignmentGroup[]) => {
    const enc = encodeLiveLinks(groups, original, draft);
    return new Map(
      (enc ? enc.split(";") : []).map((part) => {
        const [src = "", tgt = ""] = part.split("-");
        return [src, tgt] as const;
      }),
    );
  };
  const out = new Set<number>();
  if (!before) return out;
  const was = keyOf(before);
  for (const [src, tgt] of keyOf(after)) {
    if (was.get(src) === tgt || !tgt) continue;
    for (const i of src.split(".")) out.add(Number(i));
  }
  return out;
}

// ---------------------------------------------------------------- «Escribirle a…» from watching

/** A message left to whoever aligns a verse, from watching it. In the writer's own file of decisions. */
export const sayId = (chapter: number, verse: number) => `al-say:${chapter}:${verse}`;

/**
 * The messages that wait for whoever aligns a verse: written after their last «Terminé» of it (none: all), and not
 * by them.
 */
export function sayingsFor<T extends { itemId: string; reviewer: string; timestamp: string; note?: string }>(decisions: T[], chapter: number, verse: number, aligner: string, lastDoneAt: number): T[] {
  const self = aligner.trim().toLowerCase();
  return decisions
    .filter((d) => d.itemId === sayId(chapter, verse) && d.reviewer.trim().toLowerCase() !== self && Boolean(d.note?.trim()) && Date.parse(d.timestamp) > lastDoneAt)
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
}
