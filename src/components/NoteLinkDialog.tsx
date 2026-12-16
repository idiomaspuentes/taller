import { ArticlePicker, BookSelect, useBookName } from "./LinkPicker";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link2 } from "lucide-react";
import { useT } from "../i18n/messages";
import { bookNamesIn } from "../domain/books";
import { parseMarkdown, referenceLink, serializeInline, type Inline } from "../domain/helpMarkup";

export type NoteLink = Extract<Inline, { t: "link" | "rc" }>;

export function NoteLinkDialog({ link, book, close, save }: {
  link: NoteLink;
  book?: string;
  close: () => void;
  save: (next: NoteLink) => void;
}) {
  const t = useT();
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const ref = link.t === "link" && /^\.\.\/(?:(?:\.\.\/)([a-z0-9]{3})\/)?(\d+)\/(\d+)\.md$/i.exec(link.href);
  const bookName = useBookName();
  const resource = /^(rc:\/\/[^/]+\/(ta\/man|tw\/dict\/bible)\/)([\w-]+\/[\w-]+)$/.exec(link.href);
  const prefix = resource?.[1] ?? "";
  const [target, setTarget] = useState(link.href.slice(prefix.length));
  const original = link.t === "link" ? serializeInline(link.c) : "";
  const [label, setLabel] = useState(original);
  const [chapter, setChapter] = useState(ref ? String(+ref[2]!) : "");
  const [verse, setVerse] = useState(ref ? String(+ref[3]!) : "");
  const [other, setOther] = useState(ref ? (ref[1] ?? "").toUpperCase() : "");
  const suffix = ref ? Number(ref[2]) + ":" + Number(ref[3]) : "";
  const originalBook = (ref && ref[1]) || book || "";
  const [automatic, setAutomatic] = useState(!!ref && (original === suffix ||
    ["es", "pt"].some(lang => original === bookNamesIn(lang)?.(originalBook) + " " + suffix)));
  const name = ref && other === (ref[1] ?? "").toUpperCase() ? original.slice(0, -suffix.length) : other && bookName(other) ? bookName(other) + " " : "";
  const visible = automatic ? name + chapter + ":" + verse : label;
  const destination = prefix + target.trim();

  function result(): NoteLink | null {
    if (ref) {
      if (![chapter, verse].every(n => /^\d{1,3}$/.test(n) && +n > 0) || !/^(?:[a-z0-9]{3})?$/i.test(other.trim())) return null;
    } else if (!destination || /[\s\[\]()]/.test(destination) ||
      (resource && !target) ||
      (link.t === "rc" && !/^rc:\/\/.+\/.+/i.test(destination)) ||
      (link.t === "link" && !/^(https?:\/\/|rc:\/\/|\.\.?\/|#|mailto:)/i.test(destination) && destination !== link.href)) return null;
    if (link.t === "rc") return { t: "rc", href: destination };
    if (!visible.trim()) return null;
    const markdown = ref ? referenceLink({ chapter: +chapter, verse: +verse, book: other, inBook: book, label: visible })
      : "[" + visible.trim() + "](" + destination + ")";
    const blocks = parseMarkdown(markdown);
    const block = blocks[0];
    if (blocks.length !== 1 || block?.t !== "p" || block.c.length !== 1 || block.c[0]?.t !== "link" || serializeInline(block.c) !== markdown) return null;
    const next = block.c[0];
    if (ref && +chapter === +ref[2]! && +verse === +ref[3]! && other === (ref[1] ?? "").toUpperCase()) next.href = link.href;
    return next;
  }
  const next = result();
  return createPortal(<dialog ref={dialog} className="note-link-dialog" aria-labelledby={title} onCancel={close}>
    <form onSubmit={event => { event.preventDefault(); if (next) { dialog.current?.close(); save(next); } }}>
      <h2 id={title}><Link2 aria-hidden size={20} />{t("mde.editLink")}</h2>
      {ref ? <div className="note-link-ref">
        <BookSelect book={book} value={other} change={setOther} />
        <label>{t("mde.chapter")}<input className="af-input" inputMode="numeric" value={chapter} onChange={e => setChapter(e.target.value)} /></label>
        <label>{t("mde.verse")}<input className="af-input" inputMode="numeric" value={verse} onChange={e => setVerse(e.target.value)} /></label>
      </div> : resource ? <ArticlePicker kind={resource[2] === "ta/man" ? "ta" : "tw"} value={target} change={setTarget} /> : <label>{t("mde.url")}
        <input className="af-input" value={target} onChange={e => setTarget(e.target.value)} />
      </label>}
      {link.t === "link" && <label>{t("mde.linkText")}
        <input className="af-input" value={visible} onChange={e => { setAutomatic(false); setLabel(e.target.value); }} />
      </label>}
      {!next && !(resource && !target) && <p role="status">{t("mde.invalidLink")}</p>}
      <div className="note-actions">
        <button type="button" onClick={close}>{t("af.cancel")}</button>
        <button type="submit" disabled={!next}>{t("mde.saveLink")}</button>
      </div>
    </form>
  </dialog>, document.body);
}
