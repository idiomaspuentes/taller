import { useState, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useT } from "../i18n/messages";
import type { HelpEntry } from "../domain/helpTexts";

export function NoteReviewSummary({ passage, entries, reviewed, asked, messages, general, name, open, back, notice }: {
  passage: string;
  entries: HelpEntry[];
  reviewed: Set<string>;
  asked: Set<string>;
  messages: Map<string, string[]>;
  general: ReactNode;
  name: (entry: HelpEntry) => string;
  open: (id: string) => void;
  back: () => void;
  notice: ReactNode;
}) {
  const t = useT();
  const [all, setAll] = useState(false);
  const pending = entries.filter(e => !asked.has(e.id) && !reviewed.has(e.id));
  const done = entries.length - pending.length;
  const showAll = all || !pending.length;
  const commented = entries.filter(e => messages.has(e.id));
  return <section className="focus-summary" aria-labelledby="rv-sum-title">
    <button type="button" onClick={back}><ChevronLeft size={18} aria-hidden />{t("af.back")}</button>
    <h2 id="rv-sum-title" tabIndex={-1}>{t("focus.title")}</h2>
    <p>{passage} · {t("focus.done").replace("{n}", String(done)).replace("{total}", String(entries.length))}</p>
    {notice}
    <div className="focus-counts">
      <span><Check size={16} aria-hidden />{t("focus.agree")} · {done - asked.size}</span>
      <span>{t("focus.changes")} · {asked.size}</span>
      <span>{t("focus.left")} · {pending.length}</span>
    </div>
    <progress value={done} max={entries.length} aria-label={t("focus.title")} />
    {general}
    {!!commented.length && <>
      <h3>{t("focus.comments")} · {commented.length}</h3>
      {commented.map(entry => <button type="button" key={entry.id} className="focus-row" onClick={() => open(entry.id)}>
        <span><small>{name(entry)}</small>{messages.get(entry.id)!.map((text, i) => <span key={i}>{text}</span>)}</span>
        <ChevronRight size={18} aria-hidden />
      </button>)}
    </>}
    <div className="focus-tools">
      <h3>{t(showAll ? "focus.all" : "focus.left")}</h3>
      {!!pending.length && <button type="button" onClick={() => setAll(!all)}>{t(all ? "focus.pendingOnly" : "focus.showAll")}</button>}
    </div>
    {(showAll ? entries : pending).map(entry => <button type="button" key={entry.id} className="focus-row" onClick={() => open(entry.id)}>
      <span><small>{name(entry)}</small><span>{entry.label}</span></span>
      <b>{t(asked.has(entry.id) ? "rv.sumOpen" : reviewed.has(entry.id) ? "focus.agree" : "ck.state.pending")}<ChevronRight size={16} aria-hidden /></b>
    </button>)}
  </section>;
}
