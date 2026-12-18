import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, FilePenLine, MessageSquare, Pencil, Quote, X } from "lucide-react";
import { helpsAddressOf } from "../config";
import { samePiece } from "../domain/reviewProposals";
import { sourceLinks, translatedLink, withSourceLinks } from "../domain/passageLinks";
import { NOTE_FYI } from "../domain/reviewComments";
import { useT } from "../i18n/messages";
import { HelpChecksHint } from "./HelpChecksHint";
import { MarkdownEditor, type MarkdownEditorHandle } from "./MarkdownEditor";
import { useReviewQuote } from "./ReviewQuote";
import "./NoteReviewDialog.css";

type Props = {
  title: string;
  book: string;
  org?: string;
  lang?: string;
  original: string;
  draft: string;
  busy: boolean;
  close: () => void;
  propose: (words: string, why?: string) => Promise<boolean>;
} & (
  | { editing: true; startWhy?: string; comment?: never }
  | { editing?: false; startWhy?: never; comment: (body: string) => Promise<boolean> }
);

export function NoteReviewDialog({ title, book, org, lang, original, draft, busy, close, comment, propose, editing, startWhy }: Props) {
  const t = useT();
  const context = { lang, book };
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const editor = useRef<MarkdownEditorHandle>(null);
  const [ask, setAsk] = useState(Boolean(editing));
  const [rewrite, setRewrite] = useState(Boolean(editing));
  const [links, setLinks] = useState(false);
  const [note, setNote] = useState(startWhy ?? "");
  const [value, setValue] = useState(draft);
  const latest = useRef(value);
  const [failed, setFailed] = useState(false);
  const quote = useReviewQuote(draft);
  const replacing = ask && rewrite;
  const present = sourceLinks(value).map(link => link.target);
  const lost = sourceLinks(original).filter(link => {
    const i = present.indexOf(link.target);
    if (i < 0) return true;
    present.splice(i, 1);
    return false;
  });
  const changed = !samePiece({ text: value }, { text: draft });
  const reasonChanged = note.trim() !== (startWhy ?? "").trim();
  const ready = replacing
    ? (Boolean(value.trim()) && changed) || (editing && reasonChanged && !changed)
    : Boolean(note.trim()) && (!ask || Boolean(quote.parts));

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (links) dialog.current?.querySelector<HTMLElement>(".mde-kind[aria-selected=true]")?.focus();
  }, [links]);

  function change(next: string) {
    latest.current = next;
    setValue(next);
  }

  async function submit() {
    if (!ready || busy || links) return;
    if (!replacing && value !== draft && !window.confirm(t("nr.leaveRewrite"))) return;
    setFailed(false);
    const ok = editing || replacing
      ? await propose(editing ? (changed ? value : draft) : value.trim(), note.trim() || undefined)
      : await comment((ask ? "" : NOTE_FYI + "\n") + quote.body(note));
    if (ok) close();
    else setFailed(true);
  }

  function exit() {
    if (busy) return;
    if (links) editor.current?.closeLinkPanel();
    else if ((!reasonChanged && value === draft) || window.confirm(t("wf.discard"))) close();
  }

  return createPortal(
    <dialog className="nr-dialog" aria-labelledby={heading} ref={dialog}
      onCancel={e => { e.preventDefault(); exit(); }}>
      <div className="nr-head">
        <div>
          <h2 id={heading}>{t(links ? "nr.insert" : editing ? "nr.editProposal" : "rv.notQuite")}</h2>
          <small>{title}</small>
        </div>
        <button type="button" aria-label={t("se.close")} disabled={busy} onClick={exit}><X aria-hidden /></button>
      </div>
      <div className="nr-body" data-linking={links || undefined}>
        <fieldset disabled={busy} className="nr-options" hidden={editing || links} aria-label={t("nr.kind")}>
          <label><input type="radio" name="kind" checked={!ask} onChange={() => setAsk(false)} />
            <MessageSquare aria-hidden />{t("nr.comment")}</label>
          <label><input type="radio" name="kind" checked={ask} onChange={() => setAsk(true)} />
            <Pencil aria-hidden />{t("nr.change")}</label>
        </fieldset>
        <fieldset disabled={busy} className="nr-options nr-methods" hidden={editing || !ask || links} aria-label={t("nr.change")}>
          <label><input type="radio" name="method" checked={!rewrite} onChange={() => setRewrite(false)} />
            <Quote aria-hidden />{t("nr.fragment")}</label>
          <label><input type="radio" name="method" checked={rewrite} onChange={() => setRewrite(true)} />
            <FilePenLine aria-hidden />{t("nr.rewrite")}</label>
        </fieldset>
        <div className="nr-reference" hidden={replacing}>
          <strong>{t("nr.translation")}</strong>
          {quote.picker}
          {quote.parts ? <div aria-live="polite"><mark>{quote.parts.quote}</mark>
            <button type="button" disabled={busy} onClick={quote.clear}>{t("nr.clear")}</button>
          </div> : <small>{t(ask ? "rv.selectQuote" : "nr.optionalQuote")}</small>}
        </div>
        {replacing && <div className="he-screen nr-editor" data-note-draft="" ref={el => { if (el) el.inert = busy; }}>
          <div className="he-translation">
            <div className="nr-editor-label" hidden={links}>
              <strong>{t("nr.proposed")}</strong>
              {!value.trim() && original && <button type="button" onClick={() => change(original)} aria-label={t("ab.copy")}><Copy aria-hidden />{t("ab.copyShort")}</button>}
            </div>
            <MarkdownEditor ref={editor} book={book} compact linkBlocks onLinkPanel={setLinks}
              value={value} onChange={change} placeholder={t("ab.placeholder")} />
            {!links && <HelpChecksHint text={value} kind="notas" address={helpsAddressOf(org)}
              onFix={change} quiet settle={1000}
              preview={{
                context, lost,
                insert: link => {
                  const restored = withSourceLinks(link.raw, value, context).text;
                  if (restored !== value) {
                    change(restored);
                    return restored;
                  }
                  if (editor.current?.insertAtCursor(link, context)) return latest.current;
                  const next = [value.trimEnd(), translatedLink(link, context, value).raw].filter(Boolean).join(" ");
                  change(next);
                  return next;
                },
              }} />}
          </div>
        </div>}
        <label className="nr-message" hidden={links}>
          {t(ask ? "nr.why" : "nr.comment")}
          <textarea rows={3} disabled={busy} value={note} required={!replacing} onChange={e => setNote(e.target.value)}
            placeholder={t(!ask ? "nr.message" : replacing ? "nr.reason" : "nr.explain")} />
        </label>
        {failed && <p role="alert">{t("rv.quoteError")}</p>}
      </div>
      <div className="nr-foot" hidden={links}>
        <button type="button" disabled={busy} onClick={exit}>{t("rv.cancelEdit")}</button>
        <button type="button" disabled={busy || !ready} onClick={submit}>{t(busy ? "wf.saving" : editing ? "rv.saveEdit" : ask ? "rv.sendProposal" : "rv.comment")}</button>
      </div>
    </dialog>, document.body,
  );
}
