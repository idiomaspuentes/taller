import {
  findKeptDraft,
  keepDraft,
  keptDraftLostItsBranch,
  keptDraftOpening,
  parseKeptEntry,
  pruneSavedDrafts,
  rebaseKeptDraft,
  type DraftLaunch,
  type DraftLookup,
  type KeptDraft,
  type KeptEntry,
  type KeptKind,
} from "./draftCache";

export type HelpsDraftCacheEntry = KeptEntry & {
  texts: Record<string, string>;
  secondary?: Record<string, string>;
};

/** Only the fields edited here, never an unchanged answer copied along with a question (or vice versa). */
export function recoverableHelp(draft: KeptDraft<HelpsDraftCacheEntry>, item: { id: string; text: string; secondary?: string }) {
  const { entry } = draft;
  if (draft.why !== "changed" || entry.unsaved === false) return null;
  const base = entry.typedOver?.[item.id];
  if (!base) return null;
  let pair: unknown;
  try {
    pair = JSON.parse(base);
  } catch {
    return null;
  }
  if (!Array.isArray(pair) || pair.length !== 2 || !pair.every((part) => typeof part === "string")) return null;
  const text = entry.texts[item.id];
  const secondary = entry.secondary?.[item.id];
  const patch: { text?: string; secondary?: string } = {};
  if (typeof text === "string" && text.trim() && text !== pair[0] && text !== item.text) patch.text = text;
  if (item.secondary != null && typeof secondary === "string" && secondary.trim() && secondary !== pair[1] && secondary !== item.secondary) patch.secondary = secondary;
  return Object.keys(patch).length ? patch : null;
}

function textsOf(raw: unknown): Record<string, string> {
  const texts: Record<string, string> = {};
  if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw)) texts[k] = String(v ?? "");
  }
  return texts;
}

const HELPS_DRAFTS: KeptKind<HelpsDraftCacheEntry> = {
  name: "tas-helps-draft",
  parse(raw) {
    const from = (raw ?? {}) as { texts?: unknown; secondary?: unknown };
    if (!from.texts || typeof from.texts !== "object") return null;
    const secondary = textsOf(from.secondary);
    return {
      ...parseKeptEntry(raw),
      texts: textsOf(from.texts),
      secondary: Object.keys(secondary).length ? secondary : undefined,
    };
  },
  // Each text is kept under the name of its row or its article, and is only put back in the one with that name.
  fits: () => true,
  hasText: (entry) => [...Object.values(entry.texts), ...Object.values(entry.secondary ?? {})].some((text) => text.trim()),
};

/** The draft kept for a launch of the helps editor (see `DraftPlace`). */
export function loadHelpsDraftCache(launch: DraftLaunch): DraftLookup<HelpsDraftCacheEntry> {
  return findKeptDraft(HELPS_DRAFTS, launch);
}

export function saveHelpsDraftCache(launch: DraftLaunch, entry: Omit<HelpsDraftCacheEntry, "place">): boolean {
  const kept = keepDraft(HELPS_DRAFTS, launch, entry);
  // Only after both writes succeeded. A full or blocked store may refuse every retry.
  if (kept && entry.unsaved === false) pruneSavedDrafts(HELPS_DRAFTS, launch);
  return kept;
}

export function rebaseHelpsDraftCache(launch: DraftLaunch, saved: { branch?: string; typedOver: Record<string, string> }): boolean {
  return rebaseKeptDraft(HELPS_DRAFTS, launch, saved);
}

export function helpsDraftCacheOpening(launch: DraftLaunch, own: HelpsDraftCacheEntry | null) {
  return keptDraftOpening(HELPS_DRAFTS, launch, own);
}

/** The branch the helps were saved on is gone: what this device keeps of them is work not in Door43 again. */
export function helpsDraftCacheLostItsBranch(launch: DraftLaunch): boolean {
  return keptDraftLostItsBranch(HELPS_DRAFTS, launch);
}
