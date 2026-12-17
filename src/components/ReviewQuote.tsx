import { quotedDraft } from "../domain/reviewComments";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Quote } from "lucide-react";
import { parseMarkdown, type Inline } from "../domain/helpMarkup";
import { useT } from "../i18n/messages";
import { Button } from "@/components/ui/button";

function plain(nodes: Inline[]): string {
  return nodes.map(n => n.t === "text" ? n.v : n.t === "br" ? "\n" : n.t === "rc" ? n.href.split("/").pop() : plain(n.c)).join("");
}
function readable(source: string) {
  return parseMarkdown(source).map(b => "items" in b ? b.items.map(plain).join("\n") : plain(b.c)).join("\n");
}

type Span = { start: number; end: number };
function excerpt(text: string, { start, end }: Span) {
  const before = text.slice(0,start);
  const after = text.slice(end);
  return {
    left: before.length > 52 ? "…" + before.slice(-52).replace(/^\S*\s/, "") : before,
    quote: text.slice(start,end),
    right: after.length > 52 ? after.slice(0,52).replace(/\s\S*$/, "") + "…" : after,
  };
}

// Block breaks and Markdown whitespace are represented differently in the editor and reader.
const compact = (value: string) => value.replace(/\s/g, "");

// Highlight the saved occurrence only while its surrounding text still matches.
function fingerprint(text: string) {
  let result = 0;
  for (let i = 0; i < text.length; i++) result = Math.imul(result,31) + text.charCodeAt(i) | 0;
  return (result >>> 0).toString(16);
}
const active = new Set<Range>();
function refreshHighlights() {
  if (active.size) CSS.highlights.set("review-quote", new Highlight(...active));
  else CSS.highlights.delete("review-quote");
}

export function CitedComment({ text }: { text: string }) {
  const t = useT();
  const label = useRef<HTMLQuoteElement>(null);
  const match = quotedDraft(text);
  useEffect(() => {
    if (!match || !label.current || !CSS.highlights || typeof Highlight === "undefined") return;
    const root = label.current.closest(".rv-item,.ab-open,.scripture-editor__verse");
    if (!root) return;
    const start = Number(match[6]), end = Number(match[7]);
    let live: Range | undefined;
    function update() {
      if (live) active.delete(live);
      live = undefined;
      for (const el of root!.querySelectorAll(".rv-help__es,.rv-item__text,.mde-box,.se-shown")) {
        if (el.closest(".rv-comment") || el.querySelector("del") || el.textContent === null) continue;
        const raw = el.textContent;
        const normalized = compact(raw);
        if (fingerprint(normalized) !== match![5] || start >= end || end > normalized.length) continue;
        if (normalized.slice(start, end) !== compact(unescape(match![2]!))) continue;
        const positions = Array.from(raw.matchAll(/\S/g), m => m.index!);
        const from = positions[start]!, to = positions[end - 1]! + 1;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        let offset = 0;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const end = offset + (node.textContent?.length ?? 0);
          if (from >= offset && from < end) range.setStart(node, from-offset);
          if (to > offset && to <= end) {
            range.setEnd(node, to-offset);
            live = range;
            active.add(range);
            break;
          }
          offset = end;
        }
        break;
      }
      refreshHighlights();
    }
    update();
    const observer = new MutationObserver(update);
    observer.observe(root, {childList:true, subtree:true, characterData:true});
    return () => { observer.disconnect(); if (live) active.delete(live); refreshHighlights(); };
  }, [text]);
  if (!match) return <p className="rv-comment__text">{text}</p>;
  const unescape = (s: string) => s.replaceAll("&#42;", "*").replaceAll("&amp;", "&");
  return <>
    <blockquote ref={label} className="review-cite">
      <strong><Quote size={16} aria-hidden />{t("rv.quotedDraft")}</strong>
      {unescape(match[1]!)}<mark>{unescape(match[2]!)}</mark>{unescape(match[3]!)}
    </blockquote>
    <p className="rv-comment__text">{match[4]}</p>
  </>;
}

export function useReviewQuote(source: string) {
  const target = useRef<HTMLDivElement>(null);
  const [span, setSpan] = useState<Span>();
  const text = readable(source);
  const parts = span && excerpt(text, span);
  useEffect(() => { setSpan(undefined); }, [text]);
  useEffect(() => {
    function capture() {
      const area = target.current;
      const selection = window.getSelection();
      if (!area || !selection?.rangeCount || selection.isCollapsed) return;
      const r = selection.getRangeAt(0);
      if (!area.contains(r.commonAncestorContainer)) return;
      const first = r.cloneRange();
      first.selectNodeContents(area);
      first.setEnd(r.startContainer, r.startOffset);
      const raw = r.toString();
      if (!raw.trim()) return;
      const start = first.toString().length + raw.length - raw.trimStart().length;
      setSpan({ start, end: start + raw.trim().length });
    }
    document.addEventListener("selectionchange", capture);
    return () => document.removeEventListener("selectionchange", capture);
  }, [text]);
  function body(note: string) {
    if (!span || !parts) return note.trim();
    const safe = (s: string) => s.replaceAll("&","&amp;").replaceAll("*","&#42;").replace(/\s+/g," ");
    const line = "> " + safe(parts.left) + "**" + safe(parts.quote) + "**" + safe(parts.right);
    return line + "\n\n" + note.trim() + "\n<!--ip-quote:" + fingerprint(compact(text)) + ":" + compact(text.slice(0, span.start)).length + ":" + compact(text.slice(0, span.end)).length + "-->";
  }
  const picker = (
        <div className="quote-select" ref={target} tabIndex={0} onClick={e => {
          if (!window.getSelection()?.isCollapsed) return;
          const token = (e.target as Element).closest<HTMLElement>("[data-offset]");
          if (token) setSpan({start:Number(token.dataset.offset),end:Number(token.dataset.offset)+token.textContent!.length});
        }}>{Array.from(text.matchAll(/\s+|[^\s]+/gu), m => m[0].trim() ?
          <span key={m.index} data-offset={m.index}>{m[0]}</span> : m[0])}</div>
  );
  return { parts, body, picker, clear: () => { window.getSelection()?.removeAllRanges(); setSpan(undefined); } };
}

export function QuoteAction({ source, busy, send, done }: {
  source: string; busy: boolean; send: (text: string) => Promise<boolean>; done: () => void;
}) {
  const t = useT();
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [note, setNote] = useState("");
  const [failed, setFailed] = useState(false);
  const quote = useReviewQuote(source);
  const { parts } = quote;
  async function submit() {
    if (!parts || !note.trim() || busy) return;
    if (await send(quote.body(note))) {
      dialog.current?.close();
      done();
    } else setFailed(true);
  }
  return <>
    <Button type="button" variant="outline" data-choice="cite" onClick={() => dialog.current?.showModal()}>
      <Quote size={17} aria-hidden />{t("rv.cite")}
    </Button>
    {createPortal(<dialog className="review-quote" ref={dialog} aria-labelledby={heading}
      onCancel={e => { if (busy) e.preventDefault(); }}>
      <h2 id={heading}>{t("rv.cite")}</h2>
      <div className="quote-scroll">
        <p>{t("rv.selectQuote")}</p>
        {quote.picker}
        {parts && <blockquote className="review-cite" aria-live="polite"><strong>{t("rv.quotedDraft")}</strong><mark>{parts.quote}</mark></blockquote>}
        <label>{t("rv.yourComment")}<textarea className="af-textarea" rows={3} value={note} onChange={e => setNote(e.target.value)} /></label>
        {failed && <p role="alert">{t("rv.quoteError")}</p>}
      </div>
      <footer>
        <Button variant="ghost" type="button" disabled={busy} onClick={() => dialog.current?.close()}>{t("rv.cancelEdit")}</Button>
        <Button type="button" disabled={!parts || busy || !note.trim()} onClick={submit}>{t("rv.comment")}</Button>
      </footer>
    </dialog>,document.body)}
  </>;
}
