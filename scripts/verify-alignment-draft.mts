import { act, create } from "react-test-renderer";
import assert from "node:assert/strict";
import React from "react";
import { useAlignmentDraft } from "../src/components/useAlignmentDraft";
import { setActiveScope } from "../src/domain/scope";

const copies = new Map<string, string>();
const events = new EventTarget();
Object.defineProperty(globalThis, "window", { value: events, configurable: true });
function notifyStorage(key: string) {
  act(() => { events.dispatchEvent(Object.assign(new Event("storage"), { key })); });
}
let blocked = false;
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  get length() { return copies.size; },
  key: (index: number) => [...copies.keys()][index] ?? null,
  getItem: (key: string) => copies.get(key) ?? null,
  setItem(key: string, value: string) {
    if (blocked) throw new Error("Quota exceeded");
    copies.set(key, value);
  },
  removeItem: (key: string) => copies.delete(key),
} });

type Options = Parameters<typeof useAlignmentDraft>[0];
const occurrence = { occurrence: 1, occurrences: 1 };
const source = { ...occurrence, content: "A", lemma: "a", strong: "1" };
const links = [{ sources: [source], targets: [{ ...occurrence, word: "Uno" }] }];
const clean = {
  user: "Ana", ctx: { taskId: "t", projectId: "p", issueNumber: 3 },
  data: { book: "TIT", chapter: 1, draft: { repo: "tps", branch: "main" }, source: { id: "g" } },
  verse: { verse: 1, text: "Uno", draft: [{ ...occurrence, surface: "Uno" }], original: [{ ...source, surface: "A" }] },
  opened: { 1: "" }, groups: { 1: [] }, dirty: {}, enabled: true,
} as Options;
const edited = { ...clean, dirty: { 1: true }, groups: { 1: links } };
let result: ReturnType<typeof useAlignmentDraft>;
function Probe(props: Options) {
  result = useAlignmentDraft(props);
  return null;
}
let root: ReturnType<typeof create>;
function show(options: Options) {
  act(() => {
    const probe = React.createElement(Probe, options);
    if (root) root.update(probe);
    else root = create(probe);
  });
  return result;
}

show(edited);
act(() => root.unmount());
root = undefined;
assert.equal(copies.size, 1);
assert.deepEqual(show(clean).recover(), links);
assert.equal(copies.size, 1);
for (const patch of [
  { user: "bea" }, { ctx: { ...clean.ctx!, taskId: "other" } },
  { verse: { ...clean.verse!, verse: 2 }, opened: { 2: "" } },
  { correctionId: "fix" }, { enabled: false },
]) assert.equal(show({ ...clean, ...patch }).recover(), null);
setActiveScope("other");
assert.equal(show(clean).recover(), null);
setActiveScope("");
for (const patch of [
  { opened: { 1: "changed" } }, { verse: { ...clean.verse!, text: "Uno." } },
  { verse: { ...clean.verse!, original: [] } },
]) {
  const prompt = show({ ...clean, ...patch });
  assert.equal(prompt.stale, true);
  assert.equal(prompt.recover(), null);
}
console.log("OK · Explicit recovery, identity, scope, correction, original, text and base");

show({ ...edited, enabled: false, groups: { 1: [] } });
assert.deepEqual(show(clean).recover(), links);
const previous = show(edited);
assert.equal(show({ ...edited, opened: { 1: "new" } }).failed, true);
assert.equal(show({ ...edited, user: "bea" }).failed, true);
assert.equal(copies.size, 1);
assert.deepEqual(show(clean).recover(), links);
const last = show({ ...edited, groups: { 1: [] } });
act(() => { assert.equal(previous.clearSaved(1), false); });
assert.deepEqual(show(clean).recover(), []);
assert.equal(last.clearSaved(2), false);
act(() => { assert.equal(last.clearSaved(1), true); });
assert.equal(copies.size, 0);
show(edited);
const clash = show({ ...edited, enabled: false });
act(() => { assert.equal(clash.clearSaved(1), true); });
assert.equal(copies.size, 0);
console.log("OK · Disabled proposals, late save, intentional empty alignment and accepted clash");

blocked = true;
assert.equal(show(edited).failed, true);
blocked = false;
show(clean);
show(edited);
const prompt = show(clean);
const [key] = copies.keys();
copies.set(key!, "{");
act(() => { assert.equal(prompt.recover(), null); });
assert.equal(show(clean).failed, true);
act(() => { result.discard(); });
assert.equal(copies.size, 0);
console.log("OK · Storage failure, concurrent change, malformed copy and explicit discard");

// Two editors can both become dirty before either receives a storage event.
let other: ReturnType<typeof useAlignmentDraft>;
function Other(props: Options) {
  other = useAlignmentDraft(props);
  return null;
}
let tab: ReturnType<typeof create>;
act(() => { tab = create(React.createElement(Other, clean)); });
const first = show(edited);
const [[firstSlot, firstRaw]] = copies;
act(() => { tab.update(React.createElement(Other, { ...edited, groups: { 1: [] } })); });
assert.equal(copies.size, 2);
assert.equal(copies.get(firstSlot), firstRaw);
const secondSlot = [...copies.keys()].find(slot => slot !== firstSlot)!;
const secondRaw = copies.get(secondSlot);
show({ ...edited, groups: { 1: [] } });
show(edited);
act(() => { assert.equal(first.clearSaved(1), false); });
assert.equal(copies.size, 2);
assert.equal(copies.get(secondSlot), secondRaw);
act(() => { assert.equal(other.clearSaved(1), true); });
assert.equal(copies.size, 1);
act(() => tab.unmount());
blocked = true;
assert.equal(show({ ...edited, groups: { 1: [] } }).failed, true);
blocked = false;
assert.deepEqual(show(clean).recover(), links);
act(() => { result.discard(); });
assert.equal(copies.size, 0);
console.log("OK · Independent concurrent revisions, delayed identical save and quota rollback");

copies.set(firstSlot, firstRaw);
copies.set(secondSlot, secondRaw!);
notifyStorage(firstSlot);
assert.equal(result!.available, true);
act(() => { assert.equal(result.discard(), true); });
assert.equal(copies.size, 1);
assert.deepEqual(result!.recover(), []);
act(() => { result.discard(); });
assert.equal(copies.size, 0);
console.log("OK · Discarding one revision leaves the next available");

const legacyKey = firstSlot.slice(0, firstSlot.lastIndexOf(":"));
const old = show({ ...clean, opened: { 1: "different" } });
assert.equal(old.download(), false);
copies.set(legacyKey, firstRaw);
notifyStorage(legacyKey);
assert.equal(result!.stale, true);
let clicked = 0;
let filename = "";
let exported: Promise<string> | undefined;
Object.defineProperty(globalThis, "document", { configurable: true, value: {
  createElement(tag: string) {
    assert.equal(tag, "a");
    return {
      href: "", download: "",
      click() {
        clicked++;
        filename = this.download;
        exported = fetch(this.href).then(response => response.text());
      },
    };
  },
} });
const stale = result!;
assert.equal(stale.download(), true);
assert.equal(filename, "alignment-TIT-1-1.json");
assert.equal(await exported, firstRaw);
assert.equal(copies.get(legacyKey), firstRaw);
assert.equal(stale.recover(), null);
copies.delete(legacyKey);
notifyStorage(legacyKey);
assert.equal(result!.stale, false);
act(() => { assert.equal(stale.download(), false); });
assert.equal(clicked, 1);
act(() => root.unmount());
console.log("OK · Live storage events and non-destructive JSON export of a stale legacy draft");
