import { translatedLink, type SourceLink, type LinkContext } from "../domain/passageLinks";
import { ArticlePicker, BookSelect, useBookName, useChipTitles } from "./LinkPicker";
import { NoteLinkDialog, type NoteLink } from "./NoteLinkDialog";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Bold, BookOpen, Code2, Heading2, Italic, Link2, List, ListOrdered, Quote } from "lucide-react";
import { Button } from "@/components/ui/button";
import { KNOWN_ARTICLES } from "../domain/afinacionNotes";
import { academyLink, describeRc, normalizeMarkdown, parseMarkdown, referenceLink, roundTrips, serializeMarkdown, tidyEmphasis, wordLink, type Block, type Inline } from "../domain/helpMarkup";
import { useT, tNow } from "../i18n/messages";

type Props = {
  onLinkPanel?: (open: boolean) => void;
  id?: string;
  value: string;
  onChange: (markdown: string) => void;
  placeholder?: string;
  /** The book the text belongs to, for the links to verses of the same book. */
  book?: string;
  /** Rows of the plain box, when the text is shown as its source. */
  rows?: number;
  /**
   * One piece of a longer text (a paragraph of an article): the box is as tall as what it holds, and the tools are
   * only the ones a paragraph needs (bold, italics, a link), shown under it while it is being written.
   */
  compact?: boolean;
  linkBlocks?: boolean;
  /** What an empty box starts as: a heading, a quote, an item of a list. What is typed in it then is one. */
  emptyAs?: Block;
  /** Shown beside the tools of a compact box: what is to be said about the piece, and done with it. */
  aside?: React.ReactNode;
  /** Shown at the end of that line, always: where the way on from this piece goes. */
  trailing?: React.ReactNode;
  /** A row of its own under the tools, in the same bar: it holds to the foot with them, over the keyboard. */
  footer?: React.ReactNode;
  /** The `data-guide` a screen's guide points at the box by. */
  guide?: string;
  /** A plain sentence (a question, its answer): nothing in it is made bold or linked, and no tool offers to. */
  plain?: boolean;
};

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** How a resource link reads where it is shown: the kind of resource and what it points at. */
function chipLabel(href: string, names: { academia: string; palabra: string; blocks?: boolean }): string {
  const what = describeRc(href);
  if (what.kind === "academia") return `${names.academia}: ${KNOWN_ARTICLES.find((row) => row.slug === what.slug)?.label ?? what.slug}`;
  if (what.kind === "palabra") return `${names.palabra}: ${what.slug}`;
  return what.slug;
}

function inlineHtml(nodes: Inline[], names: { academia: string; palabra: string; blocks?: boolean }): string {
  const grip = names.blocks ? '<span class="note-grip" aria-hidden="true" title="' + esc(tNow("mde.moveLink")) + '"></span>' : "";
  return nodes
    .map((node) => {
      if (node.t === "text") return esc(node.v);
      // A break the file has without its two spaces says so on its element: any other break is one somebody made.
      if (node.t === "br") return node.hard ? "<br>" : '<br data-soft="1">';
      if (node.t === "b") return `<strong>${inlineHtml(node.c, names)}</strong>`;
      if (node.t === "i") return `<em>${inlineHtml(node.c, names)}</em>`;
      // A resource link is one piece: it is put in and taken out whole, never typed into.
      const attrs = names.blocks ? ' class="note-link-chip" role="button" tabindex="0" contenteditable="false"' : "";
      if (node.t === "rc" && names.blocks) return `<span${attrs} data-rc="${esc(node.href)}">${esc(chipLabel(node.href, names))}${grip}</span>`;
      if (node.t === "rc") return `<span class="mde-chip" contenteditable="false" data-rc="${esc(node.href)}">${esc(chipLabel(node.href, names))}</span>`;
      return `<a${attrs} data-href="${esc(node.href)}" title="${esc(node.href)}">${inlineHtml(node.c, names)}${grip}</a>`;
    })
    .join("");
}

function blocksHtml(blocks: Block[], names: { academia: string; palabra: string; blocks?: boolean }): string {
  return blocks
    .map((block) => {
      if (block.t === "h") return `<h${Math.min(6, block.level)}>${inlineHtml(block.c, names)}</h${Math.min(6, block.level)}>`;
      // How the list was written (its spaces, its first number) rides on the element, to write it back the same.
      const gap = `${(block.t === "ul" || block.t === "ol") && block.gap ? ` data-gap="${block.gap.length}"` : ""}${(block.t === "ul" || block.t === "ol" || block.t === "quote") && block.tight ? ' data-tight="1"' : ""}`;
      if (block.t === "ul") return `<ul data-marker="${block.marker}"${gap}>${block.items.map((item) => `<li>${inlineHtml(item, names)}</li>`).join("")}</ul>`;
      if (block.t === "ol") return `<ol${block.start ? ` start="${block.start}"` : ""}${gap}>${block.items.map((item) => `<li>${inlineHtml(item, names)}</li>`).join("")}</ol>`;
      if (block.t === "quote") return `<blockquote${gap}${block.depth ? ` data-depth="${block.depth}"` : ""}${block.bare ? ' data-bare="1"' : ""}>${inlineHtml(block.c, names)}</blockquote>`;
      return `<p>${inlineHtml(block.c, names)}</p>`;
    })
    .join("");
}

/** What was written, read back from the page into the tree. */
function inlineOf(parent: Node): Inline[] {
  const out: Inline[] = [];
  parent.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? "").replace(/ /g, " ");
      if (text) out.push({ t: "text", v: text });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    const tag = node.tagName;
    if (node.dataset.rc) out.push({ t: "rc", href: node.dataset.rc });
    else if (tag === "BR") out.push(node.dataset.soft ? { t: "br" } : { t: "br", hard: true });
    else if (tag === "B" || tag === "STRONG") out.push({ t: "b", c: inlineOf(node) });
    else if (tag === "I" || tag === "EM") out.push({ t: "i", c: inlineOf(node) });
    else if (tag === "A") out.push({ t: "link", href: node.dataset.href || node.getAttribute("href") || "", c: inlineOf(node) });
    else out.push(...inlineOf(node));
  });
  // A break at the very end of a block is how browsers keep an empty line open: it is not part of the text.
  while (out.length && out[out.length - 1]!.t === "br") out.pop();
  return out.filter((node) => !((node.t === "b" || node.t === "i") && !node.c.length));
}

function blocksOf(root: HTMLElement): Block[] {
  const blocks: Block[] = [];
  let loose: ChildNode[] = [];
  const flush = () => {
    if (!loose.length) return;
    const holder = document.createElement("div");
    loose.forEach((node) => holder.appendChild(node.cloneNode(true)));
    const c = inlineOf(holder);
    if (c.length) blocks.push({ t: "p", c });
    loose = [];
  };
  root.childNodes.forEach((node) => {
    const el = node instanceof HTMLElement ? node : null;
    const tag = el?.tagName ?? "";
    if (el && /^H[1-6]$/.test(tag)) {
      flush();
      const c = inlineOf(el);
      if (c.length) blocks.push({ t: "h", level: Number(tag[1]), c });
    } else if (el && (tag === "UL" || tag === "OL")) {
      flush();
      const items = [...el.children].filter((li) => li.tagName === "LI").map((li) => inlineOf(li)).filter((item) => item.length);
      const gap = Number(el.dataset.gap) > 1 ? { gap: " ".repeat(Number(el.dataset.gap)) } : {};
      const start = Number(el.getAttribute("start")) > 1 ? { start: Number(el.getAttribute("start")) } : {};
      const tight = el.dataset.tight && blocks.length ? { tight: true } : {};
      if (items.length) blocks.push(tag === "UL" ? { t: "ul", marker: el.dataset.marker || "*", ...gap, ...tight, items } : { t: "ol", ...start, ...gap, ...tight, items });
    } else if (el && tag === "BLOCKQUOTE") {
      flush();
      const c = inlineOf(el);
      if (c.length) blocks.push({ t: "quote", ...(el.dataset.tight && blocks.length ? { tight: true } : {}), ...(Number(el.dataset.depth) > 1 ? { depth: Number(el.dataset.depth) } : {}), ...(el.dataset.bare ? { bare: true } : {}), c });
    } else if (el && (tag === "P" || tag === "DIV")) {
      flush();
      const c = inlineOf(el);
      if (c.length) blocks.push({ t: "p", c });
    } else loose.push(node);
  });
  flush();
  return blocks;
}

type LinkKind = "academia" | "palabra" | "versiculo" | "web";

/**
 * A help edited as it looks: bold is bold, a heading is a heading, a link to another resource is a piece that is put
 * in from a button and reads «Academia: Metáfora» instead of its address. What is kept is still the same markdown.
 * A text that uses something this editor does not handle is shown as its source, so that nothing is rewritten by
 * opening it; the source is always one button away.
 */
/** The empty box of a piece that is not a plain paragraph: its element, with the line a browser needs to write in it. */
/** What ends a line: a line break, or the start or end of a block. */
const LINE_END = new Set(["BR", "P", "LI", "H2", "BLOCKQUOTE", "DIV", "UL", "OL"]);

/**
 * The character right before (`back`) or after a place in the box, on the same line: across bold words and links,
 * and nothing ("") when a line break or a block comes first.
 */
function charBeside(box: HTMLElement, container: Node, offset: number, back: boolean): string {
  if (container.nodeType === Node.TEXT_NODE) {
    const data = (container as Text).data;
    if (back ? offset > 0 : offset < data.length) return data.charAt(back ? offset - 1 : offset);
  }
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let node: Node | null;
  if (container.nodeType === Node.TEXT_NODE) {
    walker.currentNode = container;
    node = back ? walker.previousNode() : walker.nextNode();
  } else if (back) {
    // The node before the place, from its last leaf; at the start of an element, the element itself.
    let leaf: Node | undefined = container.childNodes[offset - 1];
    if (!leaf) node = container;
    else {
      while (leaf.lastChild && !LINE_END.has(leaf.nodeName)) leaf = leaf.lastChild;
      node = leaf;
    }
    walker.currentNode = node;
  } else {
    node = container.childNodes[offset] ?? null;
    if (node) walker.currentNode = node;
    else {
      walker.currentNode = container;
      // Past the last child: what comes after the element.
      let next: Node | null = null;
      for (let at: Node | null = container; at && at !== box && !next; at = at.parentNode) next = at.nextSibling;
      node = next;
      if (node) walker.currentNode = node;
    }
  }
  while (node && node !== box) {
    if (LINE_END.has(node.nodeName)) return "";
    if (node.nodeType === Node.TEXT_NODE && (node as Text).data) {
      const data = (node as Text).data;
      return back ? data.charAt(data.length - 1) : data.charAt(0);
    }
    node = back ? walker.previousNode() : walker.nextNode();
  }
  return "";
}

function shapeHtml(shape: Block | undefined, names: { academia: string; palabra: string; blocks?: boolean }): string {
  return shape && shape.t !== "p" ? blocksHtml([shape], names) : "";
}

/** What a screen can ask of the box from outside it. */
export type MarkdownEditorHandle = {
  closeLinkPanel: () => void;
  insertAtCursor: (input: string | SourceLink, context?: LinkContext) => boolean;
};

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, Props>(function MarkdownEditor({ onLinkPanel, id, value, onChange, placeholder, book, rows = 6, compact, linkBlocks, emptyAs, aside, trailing, footer, plain, guide }, ref) {
  const t = useT();
  const names = useMemo(() => ({ academia: t("mde.academy"), palabra: t("mde.word"), blocks: linkBlocks }), [t, linkBlocks]);
  const safe = useMemo(() => roundTrips(value), [value]);
  const [source, setSource] = useState(!safe);
  const [editing, setEditing] = useState<{ node: HTMLElement; link: NoteLink } | null>(null);
  const [linking, setLinking] = useState<LinkKind | null>(null);
  const bookName = useBookName();
  const [article, setArticle] = useState("");
  const [fields, setFields] = useState({ chapter: "", verse: "", label: "", book: "", url: "" });
  const box = useRef<HTMLDivElement | null>(null);
  /** What this editor last said the text is: a different `value` came from outside, and is shown. */
  const said = useRef<string | null>(null);
  const range = useRef<Range | null>(null);

  useEffect(() => {
    if (source || !box.current) return;
    if (said.current === value) return;
    setEditing(null);
    setLastMove(null);
    box.current.innerHTML = value.trim() ? blocksHtml(parseMarkdown(value), names) : shapeHtml(emptyAs, names);
    // The cursor kept was in what was just replaced: the browser moves it to the start of the box, where nobody put it.
    range.current = null;
    if (marker.current) marker.current.hidden = true;
    said.current = value;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, source, names]);
  useChipTitles(box, value, !!linkBlocks && !source, names);

  // In a piece that is a quote, Enter is the next line of the same quote: a poem is written a line at a time. The
  // browser makes another quote of it instead, which is saved as a quote of its own with an empty line before it,
  // and a phone has no other key for a line. Twice, it leaves an empty line: another paragraph of the quote.
  // Only in a piece, which is one block: in a whole text Enter is still how a quote is left behind.
  useEffect(() => {
    const el = box.current;
    if (source || !compact || !el) return;
    const onBeforeInput = (event: InputEvent) => {
      if (event.inputType !== "insertParagraph") return;
      const at = window.getSelection()?.anchorNode;
      const quote = (at instanceof Element ? at : at?.parentElement)?.closest("blockquote");
      if (!quote || !el.contains(quote)) return;
      event.preventDefault();
      document.execCommand("insertLineBreak");
    };
    el.addEventListener("beforeinput", onBeforeInput);
    return () => el.removeEventListener("beforeinput", onBeforeInput);
  }, [source, compact]);

  function emit() {
    if (!box.current) return;
    // What was typed, with bold and italics as other programs read them (`tidyEmphasis`).
    const next = serializeMarkdown(tidyEmphasis(blocksOf(box.current)));
    said.current = next;
    // Opening a text and leaving it is not a change: only what reads differently is said. Nor is the tidying of a
    // bold nobody touched: a text only opened is written back as it was.
    if (next !== normalizeMarkdown(value) && next !== serializeMarkdown(tidyEmphasis(parseMarkdown(value)))) onChange(next);
  }

  const marker = useRef<HTMLSpanElement | null>(null);
  const [lastMove, setLastMove] = useState<{ before: string; after: string } | null>(null);
  const canUndoMove = lastMove && lastMove.after === value;
  function undoMove() {
    if (!canUndoMove) return;
    setLastMove(null);
    onChange(lastMove.before);
  }

  const drag = useRef<{ id: number; chip: HTMLElement; x: number; y: number } | null>(null);

  function stopDrag() {
    drag.current?.chip.classList.remove("is-moving");
    drag.current = null;
    if (marker.current) marker.current.hidden = true;
  }

  function destination(e: React.PointerEvent<HTMLDivElement>) {
    const el = e.currentTarget, bar = marker.current, move = drag.current;
    if (!bar || !move || move.id !== e.pointerId) return;
    bar.hidden = true;
    const x = e.clientX, y = e.clientY;
    const rect = el.getBoundingClientRect();
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom ||
        Math.hypot(x - move.x, y - move.y) < 5 || !el.contains(move.chip)) return;
    const pos = document.caretPositionFromPoint?.(x, y);
    const at = pos ? document.createRange() : document.caretRangeFromPoint?.(x, y);
    if (!at) return;
    if (pos) at.setStart(pos.offsetNode, pos.offset);
    at.collapse(true);
    const node = at.startContainer;
    if (!el.contains(node) || (node instanceof Element ? node : node.parentElement)?.closest("a,[contenteditable=false]")) return;
    const caret = at.getBoundingClientRect();
    const area = el.parentElement!.getBoundingClientRect();
    bar.style.left = (caret.height ? caret.left : x) - area.left + "px";
    bar.style.top = (caret.height ? caret.top : y - 10) - area.top + "px";
    bar.style.height = (caret.height || 20) + "px";
    bar.hidden = false;
    return at;
  }

  function drop(e: React.PointerEvent<HTMLDivElement>) {
    const move = drag.current;
    if (!move || move.id !== e.pointerId) return;
    const at = destination(e);
    stopDrag();
    if (!at) return;
    const { chip } = move;
    const original = serializeMarkdown(tidyEmphasis(blocksOf(e.currentTarget)));
    const left = chip.previousSibling, right = chip.nextSibling;
    if ((at.startContainer === left && at.startOffset === left?.textContent?.length) ||
        (at.startContainer === right && !at.startOffset) ||
        (at.startContainer === chip.parentNode && [chip, right].includes(at.startContainer.childNodes[at.startOffset] ?? null))) return;
    // The live range follows the target even when the old link preceded it.
    const prev = left instanceof Text ? left.data : "";
    const next = right instanceof Text ? right.data : "";
    if (right instanceof Text && /^\s/.test(next) && (!left || /\s$/.test(prev))) right.deleteData(0, 1);
    else if (left instanceof Text && /\s$/.test(prev) && (!right || /^[.,;:!?]/.test(next))) left.deleteData(left.length - 1, 1);
    chip.remove();
    const before = charBeside(e.currentTarget, at.startContainer, at.startOffset, true);
    const after = charBeside(e.currentTarget, at.startContainer, at.startOffset, false);
    const fragment = document.createDocumentFragment();
    if (/[^\s(«“‘]/u.test(before)) fragment.append(" ");
    fragment.append(chip);
    if (/[^\s.,;:!?)»”’]/u.test(after)) fragment.append(" ");
    at.insertNode(fragment);
    at.setStartAfter(chip);
    at.collapse(true);
    range.current = at;
    backToSelection();
    emit();
    if (said.current && said.current !== original) setLastMove({ before: original, after: said.current });
  }

  function keepSelection() {
    if (drag.current !== null) return;
    const sel = window.getSelection();
    if (sel?.rangeCount && box.current?.contains(sel.anchorNode)) {
      range.current = sel.getRangeAt(0).cloneRange();

    }
  }

  function backToSelection() {
    box.current?.focus();
    const sel = window.getSelection();
    if (range.current && sel) {
      sel.removeAllRanges();
      sel.addRange(range.current);
    }
  }

  function run(command: string, arg?: string) {
    backToSelection();
    document.execCommand(command, false, arg);
    emit();
  }

  /** A heading or a quote, or back to a plain paragraph when the line already is one. */
  function block(tag: "h2" | "blockquote") {
    backToSelection();
    const at = window.getSelection()?.anchorNode;
    const el = (at instanceof HTMLElement ? at : at?.parentElement)?.closest(tag);
    document.execCommand("formatBlock", false, el ? "p" : tag);
    emit();
  }

  /**
   * `before`: the cursor is right after a word, and the piece is not to be glued to it. `after` (unless a stop follows):
   * the space that leaves the cursor outside the piece, so that typing goes on after it.
   */
  function insert(markdown: string, { before = false, after = true }: { before?: boolean; after?: boolean } = {}) {
    const html = inlineHtml(parseMarkdown(markdown).flatMap((b) => (b.t === "p" ? b.c : [])), names);
    backToSelection();
    const markup = (before ? "&nbsp;" : "") + html + (after ? "&nbsp;" : "");
    const editor = box.current;
    if (!editor) return false;
    const previous = editor.innerHTML;
    if ((linkBlocks && range.current) || (!document.execCommand("insertHTML", false, markup) && editor.innerHTML === previous)) {
      const at = range.current;
      if (!at || !editor.contains(at.commonAncestorContainer)) return false;
      const fragment = at.createContextualFragment(markup);
      const last = fragment.lastChild;
      if (!last) return false;
      at.deleteContents();
      at.insertNode(fragment);
      at.setStartAfter(last);
      at.collapse(true);
      backToSelection();
    }
    // Chromium can extend a data-href anchor even with the caret at offset 0 of
    // the following text. Protect the boundary only until typing or repositioning.
    const el = box.current;
    const selection = window.getSelection();
    const node = selection?.focusNode;
    const link = (node instanceof Element ? node : node?.parentElement)?.closest("a[data-href]");
    if (!linkBlocks && el && selection && link && el.contains(link)) {
      link.setAttribute("contenteditable", "false");
      const caret = document.createRange();
      caret.setStartAfter(link);
      caret.collapse(true);
      selection.removeAllRanges();
      selection.addRange(caret);
      const events = new AbortController();
      const release = () => {
        link.removeAttribute("contenteditable");
        events.abort();
      };
      for (const event of ["input", "pointerdown", "blur"]) {
        el.addEventListener(event, release, { signal: events.signal });
      }
      el.addEventListener("keydown", event => {
        if (/^(Arrow|Home|End|Backspace|Delete)/.test(event.key)) release();
      }, { signal: events.signal });
    }
    keepSelection();
    emit();
    setLinking(null);
    setArticle("");
    setFields({ chapter: "", verse: "", label: "", book: "", url: "" });
    return true;
  }

  function insertAtCursor(input: string | SourceLink, context?: LinkContext) {
    const el = box.current;
    if (source || !el) return false;
    let at = range.current?.cloneRange();
    const node = at?.endContainer;
    if (!at || !node || !el.contains(node) || (node instanceof Element ? node : node.parentElement)?.closest("a,[contenteditable=false]")) {
      at = document.createRange();
      const last = el.lastElementChild;
      at.selectNodeContents(last && last.matches("p,blockquote,h1,h2,h3,h4,h5,h6") ? last : el);
      at.collapse(false);
    }
    if (linkBlocks) at.collapse(false);
    range.current = at;
    let markdown = typeof input === "string" ? input : input.raw;
    if (typeof input !== "string" && context) {
      const prefix = at.cloneRange();
      prefix.selectNodeContents(el);
      prefix.setEnd(at.startContainer, at.startOffset);
      markdown = translatedLink(input, context, prefix.toString()).raw;
    }
    // What is beside the cursor on its line, across bold words and links.
    const before = charBeside(el, at.startContainer, at.startOffset, true);
    let after = charBeside(el, at.endContainer, at.endOffset, false);
    // The space that follows the cursor is the one put after the link: kept, it would be a doubled space.
    const end = at.endContainer;
    if (end.nodeType === Node.TEXT_NODE && /^\s/.test((end as Text).data.slice(at.endOffset))) {
      at.setEnd(end, at.endOffset + 1);
      after = charBeside(el, end, at.endOffset, false);
    }
    return insert(markdown, { before: /[^\s(«“‘]/u.test(before), after: !/[.,;:!?)»”’]/u.test(after) });
  }
  useImperativeHandle(ref, () => ({ insertAtCursor, closeLinkPanel: () => setLinking(null) }));
  useEffect(() => { onLinkPanel?.(linking !== null); }, [linking, onLinkPanel]);

  // Where the cursor is, as it moves: a phone moves it with its own handles, with no key or mouse to tell.
  useEffect(() => {
    if (source) return;
    const onChange = () => keepSelection();
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, [source]);

  function openLink(target: EventTarget) {
    if (!linkBlocks || !(target instanceof Element) || target.closest(".note-grip")) return false;
    const node = target.closest<HTMLElement>(".note-link-chip");
    if (!node || !box.current?.contains(node)) return false;
    const link: NoteLink = node.dataset.rc ? { t: "rc", href: node.dataset.rc } :
      { t: "link", href: node.dataset.href!, c: inlineOf(node) };
    setLinking(null);
    setArticle("");
    setEditing({ node, link });
    return true;
  }

  function saveLink(next: NoteLink) {
    if (!editing || !box.current?.contains(editing.node)) return;
    // Replacing the last noneditable span with insertHTML can split its paragraph.
    const template = document.createElement("template");
    template.innerHTML = inlineHtml([next], names);
    const replacement = template.content.firstElementChild!;
    editing.node.replaceWith(replacement);
    setEditing(null);
    const at = document.createRange();
    at.setStartAfter(replacement);
    at.collapse(true);
    range.current = at;
    backToSelection();
    emit();
  }

  function addLink() {
    const chapter = Number(fields.chapter);
    const verse = Number(fields.verse);
    const putLink = linkBlocks ? insertAtCursor : insert;
    const [group, slug] = article.split("/");
    if (linking === "academia" && slug) putLink(academyLink(slug, group));
    else if (linking === "palabra" && group && slug) putLink(wordLink(group, slug));
    else if (linking === "versiculo" && chapter > 0 && verse > 0) {
      const label = fields.label.trim() || (fields.book && bookName(fields.book) ? bookName(fields.book) + " " + chapter + ":" + verse : "");
      putLink(referenceLink({ chapter, verse, label, book: fields.book, inBook: book }));
    } else if (linking === "web" && fields.url.trim()) putLink(`[${fields.label.trim() || fields.url.trim()}](${fields.url.trim()})`);
  }

  const tool = (label: string, icon: React.ReactNode, onPress: () => void) => (
    // The press must not take the cursor out of the text.
    <button type="button" className="mde-tool" aria-label={label} title={label} onMouseDown={(e) => e.preventDefault()} onClick={onPress}>
      {icon}
    </button>
  );
  const field = (key: keyof typeof fields, label: string, extra?: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label className="mde-field">
      <span>{label}</span>
      <input className="af-input" value={fields[key]} onChange={(e) => setFields({ ...fields, [key]: e.target.value })} {...extra} />
    </label>
  );

  return (
    <div className={compact ? `mde mde--compact${value.trim() ? "" : " mde--empty"}` : "mde"} data-guide={guide}>
      {editing && <NoteLinkDialog link={editing.link} book={book} close={() => setEditing(null)} save={saveLink} />}
      {linkBlocks && <span ref={marker} hidden aria-hidden className="note-caret" />}
      <div className="mde-bar" role="toolbar" aria-label={t("mde.toolbar")}>
        {compact && aside ? <div className="mde-aside">{aside}</div> : null}
        {source || plain ? null : (
          <span className="mde-tools">
            {tool(t("mde.bold"), <Bold size={16} aria-hidden />, () => run("bold"))}
            {tool(t("mde.italic"), <Italic size={16} aria-hidden />, () => run("italic"))}
            {compact ? null : (
              <>
                {tool(t("mde.heading"), <Heading2 size={16} aria-hidden />, () => block("h2"))}
                {tool(t("mde.list"), <List size={16} aria-hidden />, () => run("insertUnorderedList"))}
                {tool(t("mde.numbered"), <ListOrdered size={16} aria-hidden />, () => run("insertOrderedList"))}
                {tool(t("mde.quote"), <Quote size={16} aria-hidden />, () => block("blockquote"))}
              </>
            )}
            <span className="mde-sep" aria-hidden />
            <button
              type="button"
              className="mde-tool mde-tool--text"
              aria-expanded={linking !== null}
              onMouseDown={(e) => {
                e.preventDefault();
                keepSelection();
              }}
              onClick={() => { setArticle(""); setLinking(linking ? null : "academia"); }}
            >
              <Link2 size={16} aria-hidden /> {t("mde.link")}
            </button>
          </span>
        )}
        {/* A piece is not read as its source: the whole text has that, one switch away. */}
        {compact && !source ? null : (
          <button type="button" className="mde-tool mde-tool--text mde-tool--end" aria-pressed={source}
            onClick={() => {
              // The box is made anew when coming back to it: it must be filled again.
              said.current = null;
              setSource(!source);
            }}
          >
            {source ? <BookOpen size={16} aria-hidden /> : <Code2 size={16} aria-hidden />} {t(source ? "mde.visual" : "mde.source")}
          </button>
        )}
        {canUndoMove && <button type="button" className="mde-tool mde-tool--text" onClick={undoMove}>{t("mde.undoMove")}</button>}
        {compact && trailing ? <div className="mde-trailing">{trailing}</div> : null}
        {compact && footer ? <div className="mde-footer">{footer}</div> : null}
      </div>

      {linking && !source ? (
        <div className="mde-link">
          <div className="mde-kinds" role="tablist" aria-label={t("mde.linkTo")}>
            {(["academia", "palabra", "versiculo", "web"] as const).map((kind) => (
              <button key={kind} type="button" role="tab" aria-selected={linking === kind} className="mde-kind" onClick={() => { setArticle(""); setLinking(kind); }}>
                {t(`mde.kind.${kind}`)}
              </button>
            ))}
          </div>
          {linking === "academia" || linking === "palabra" ? (
            <ArticlePicker key={linking} kind={linking === "academia" ? "ta" : "tw"} value={article} change={setArticle} />
          ) : linking === "versiculo" ? (
            <>
              <BookSelect book={book} value={fields.book} change={book => setFields({ ...fields, book })} />
              <div className="mde-row">
                {field("chapter", t("mde.chapter"), { inputMode: "numeric" })}
                {field("verse", t("mde.verse"), { inputMode: "numeric" })}
              </div>
              {field("label", t("mde.linkText"), { placeholder: fields.chapter && fields.verse ? `${fields.chapter}:${fields.verse}` : "" })}
            </>
          ) : (
            <>
              {field("url", t("mde.url"), { inputMode: "url", placeholder: "https://" })}
              {field("label", t("mde.linkText"))}
            </>
          )}
          <div className="mde-row">
            <Button type="button" size="sm" disabled={(linking === "academia" || linking === "palabra") && !article} onClick={addLink}>
              {t("mde.insert")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setLinking(null)}>
              {t("af.cancel")}
            </Button>
          </div>
        </div>
      ) : null}

      {source ? (
        <>
          {!safe ? <p className="af-hint">{t("mde.sourceOnly")}</p> : null}
          <textarea id={id} className="scripture-editor__input" rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
        </>
      ) : (
        <div
          id={id}
          ref={box}
          className="mde-box scripture-editor__help-md"
          onPointerDown={e => {
            if (!e.isPrimary || e.button !== 0 || !(e.target instanceof Element) || !e.target.closest(".note-grip")) return;
            const chip = e.target.closest<HTMLElement>(".note-link-chip");
            if (!chip) return;
            e.preventDefault();
            drag.current = { id: e.pointerId, chip, x: e.clientX, y: e.clientY };
            chip.classList.add("is-moving");
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={e => { if (drag.current) destination(e); }}
          onPointerUp={drop}
          onPointerCancel={stopDrag}
          onLostPointerCapture={stopDrag}
          onClick={e => { if (openLink(e.target)) e.preventDefault(); }}
          onKeyDown={e => {
            if (e.key === "Escape") stopDrag();
            if (canUndoMove && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
              e.preventDefault();
              undoMove();
            }
            if ((e.key === "Enter" || e.key === " ") && openLink(e.target)) e.preventDefault();
          }}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          data-placeholder={placeholder}
          data-empty={value.trim() ? undefined : "true"}
          data-shaped={!value.trim() && emptyAs && emptyAs.t !== "p" ? (emptyAs.t === "ul" || emptyAs.t === "ol" ? "item" : emptyAs.t) : undefined}
          onInput={() => { setLastMove(null); emit(); }}
          onBlur={() => {
            keepSelection();
            emit();
            // Emptied by hand, the box may have lost its shape: it gets it back for the next thing written in it.
            if (box.current && !value.trim() && !serializeMarkdown(blocksOf(box.current)) && emptyAs) {
              box.current.innerHTML = shapeHtml(emptyAs, names);
              range.current = null;
            }
          }}
          onKeyUp={keepSelection}
          onMouseUp={keepSelection}
          onPaste={(e) => {
            // What is pasted comes in as plain text: the formatting of another page is not markdown of ours.
            e.preventDefault();
            document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
          }}
        />
      )}
    </div>
  );
});
