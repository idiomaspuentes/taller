import { useLayoutEffect, useRef, useState } from "react";
import type { AlignmentGroup } from "@usfm-tools/types";
import type { AlineacionData, AlignmentVerse } from "../dcs/alignmentLoad";
import type { SolverLaunchContext } from "../domain/solverLaunch";
import { scopeKey } from "../domain/scope";
import { textFingerprint } from "../domain/reviewRound";

type Options = {
  user: string;
  ctx: SolverLaunchContext | null;
  data: AlineacionData | null;
  verse: AlignmentVerse | undefined;
  opened: Record<number, string>;
  groups: Record<number, AlignmentGroup[]>;
  dirty: Record<number, boolean>;
  enabled: boolean;
  correctionId?: string;
};

function identity({ user, ctx, data, verse, opened, correctionId }: Options) {
  if (!user.trim() || !ctx?.taskId || !data || !verse || opened[verse.verse] === undefined) return null;
  const { owner, repo, branch, filepath } = data.draft;
  const key = scopeKey() + "alignment-draft:v1:" + JSON.stringify([
    user.trim().toLowerCase(), ctx.pmOrg, ctx.lang, ctx.projectId, ctx.taskId, ctx.issueNumber, ctx.stepId,
    owner, repo, branch, filepath, data.resource, data.book, data.chapter, verse.verse, correctionId,
  ]);
  // Include punctuation, repeated words and original metadata, but not editor offsets or glosses.
  const text = textFingerprint(JSON.stringify([
    data.source.id, data.source.layerDir, verse.to, verse.text,
    verse.draft.map(w => [w.surface, w.occurrence, w.occurrences]),
    verse.original.map(w => [w.surface, w.occurrence, w.occurrences, w.strong, w.lemma, w.morph]),
  ]));
  return { key, text, base: opened[verse.verse] };
}

function validGroups(value: unknown): value is AlignmentGroup[] {
  const valid = (w: { occurrence: number; occurrences: number }) =>
    w && Number.isSafeInteger(w.occurrence) && w.occurrence > 0 &&
    Number.isSafeInteger(w.occurrences) && w.occurrences >= w.occurrence;
  // A merged box may still be empty. An empty list also represents an intentional edit.
  return Array.isArray(value) && value.every((g: AlignmentGroup) =>
    g && Array.isArray(g.sources) && g.sources.length > 0 &&
    g.sources.every(w => valid(w) && typeof w.content === "string" && typeof w.strong === "string" &&
      typeof w.lemma === "string" && (w.morph === undefined || typeof w.morph === "string")) &&
    Array.isArray(g.targets) && g.targets.every(w => valid(w) && typeof w.word === "string"));
}

type Copy = { key: string; slot: string; raw: string };

function belongsTo(key: string, slot: string) {
  return slot === key || slot.startsWith(key + ":");
}

// Old clients wrote directly to key. New revisions have immutable slots so even
// two simultaneous writers cannot overwrite each other between getItem and setItem.
function readCopy(key: string): Copy | null {
  const legacy = localStorage.getItem(key);
  if (legacy !== null) return { key, slot: key, raw: legacy };
  for (let i = 0; i < localStorage.length; i++) {
    const slot = localStorage.key(i);
    if (!slot || !belongsTo(key, slot)) continue;
    const raw = localStorage.getItem(slot);
    if (raw !== null) return { key, slot, raw };
  }
  return null;
}

/** Only the active, editable verse is backed up. Recovery is always a user action. */
export function useAlignmentDraft(options: Options) {
  const { verse, enabled, groups, dirty, data } = options;
  const id = identity(options);
  const key = id?.key;
  const pending = verse && dirty[verse.verse];
  const payload = id && verse && pending && groups[verse.verse]
    ? JSON.stringify({ text: id.text, base: id.base, groups: groups[verse.verse] })
    : null;
  const [prompt, setPrompt] = useState<Copy | null>(null);
  const [written, setWritten] = useState<Copy | null>(null);
  const [error, setError] = useState(false);
  const activeKey = useRef(key);
  const owned = useRef<Copy | null>(null);
  const editing = useRef<string | null>(null);
  const version = id && JSON.stringify([key, id.text, id.base]);
  const changedWhileEditing = !!pending && editing.current !== null && editing.current !== version;

  useLayoutEffect(() => {
    activeKey.current = key;
    if (!pending) {
      editing.current = null;
      owned.current = null;
      setWritten(null);
    }
    if (!enabled || !key || changedWhileEditing) return;
    if (pending) editing.current = version;
    if (payload) {
      try {
        const previous = owned.current;
        const slot = key + ":" + crypto.getRandomValues(new Uint32Array(4)).join("-");
        // Write first: a quota failure must leave the last successful backup intact.
        localStorage.setItem(slot, payload);
        owned.current = { key, slot, raw: payload };
        setWritten(owned.current);
        if (previous?.key === key && localStorage.getItem(previous.slot) === previous.raw) {
          localStorage.removeItem(previous.slot);
        }
        setPrompt(null);
        setError(false);
      } catch {
        setError(true);
      }
      return;
    }
    function refresh() {
      if (!key) return;
      try {
        setPrompt(readCopy(key));
        setError(false);
      } catch {
        setPrompt(null);
        setError(true);
      }
    }
    function onStorage(event: StorageEvent) {
      if (key && (event.key === null || belongsTo(key, event.key))) refresh();
    }
    window.addEventListener("storage", onStorage);
    refresh();
    return () => window.removeEventListener("storage", onStorage);
  }, [enabled, key, payload, pending, version, changedWhileEditing]);

  let stale = false;
  let failed = enabled && !!id && (error || changedWhileEditing);
  let candidate: AlignmentGroup[] | null = null;
  const copy = enabled && id && !pending && prompt?.key === key ? prompt : null;
  if (id && copy) {
    try {
      const parsed = JSON.parse(copy.raw);
      if (typeof parsed?.text !== "string" || typeof parsed.base !== "string" || !validGroups(parsed.groups)) failed = true;
      else if (parsed.text !== id.text || parsed.base !== id.base) stale = true;
      else candidate = parsed.groups;
    } catch {
      failed = true;
    }
  }

  function matches(target: Copy | null, remove: boolean) {
    if (!target || !key || target.key !== key) return false;
    try {
      const same = localStorage.getItem(target.slot) === target.raw;
      if (same && remove) localStorage.removeItem(target.slot);
      if ((!same || remove) && activeKey.current === key) setPrompt(readCopy(key));
      return same;
    } catch {
      if (activeKey.current === key) setError(true);
      return false;
    }
  }

  function download(): boolean {
    if (!copy || !data || !verse || activeKey.current !== key || !matches(copy, false)) return false;
    try {
      const url = URL.createObjectURL(new Blob([copy.raw], { type: "application/json" }));
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = `alignment-${data.book}-${data.chapter}-${verse.verse}.json`;
        link.click();
        return true;
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      return false;
    }
  }

  return {
    available: candidate !== null, stale, failed, download,
    recover: () => {
      if (!candidate || activeKey.current !== key || !matches(copy, false)) return null;
      owned.current = copy;
      return candidate;
    },
    discard: () => activeKey.current === key && matches(copy, true),
    clearSaved: (at: number) => verse?.verse === at && written?.raw === payload && matches(written, true),
  };
}
