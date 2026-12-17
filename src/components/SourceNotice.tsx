import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useT } from "../i18n/messages";
import type { useSourceChanges } from "../useSourcesNow";
import type { SourceKind } from "../domain/sourceVersions";
import { diffWords } from "../domain/reviewItems";
import "./SourceNotice.css";

export function SourceNotice({ review, book, label, step }: {
  review: ReturnType<typeof useSourceChanges>;
  book: string;
  label: (kind: SourceKind) => string;
  step: (id: string) => string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [marked, setMarked] = useState(true);
  const title = useId();
  const { changes, attended, acknowledge, failed } = review;
  if (!changes.length) return null;
  const kinds = [...new Set(changes.map(row => label(row.kind)))].join(", ");
  const reference = (row: typeof changes[number]) =>
    row.kind === "ta" || row.kind === "tw" ? row.ref : book + " " + row.ref;
  const refs = [...new Set(changes.map(reference))];
  return <>
    <div className={attended ? "source-checked" : "task-card__moved source-notice"}>
      {!attended && <strong>{t("tb.sourceUpdate")}</strong>}
      {!attended && <span>{kinds} · {refs.slice(0, 2).join(", ")}{refs.length > 2 ? "…" : ""}</span>}
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {t(attended ? "tb.sourceChecked" : "tb.sourceCompare")}
      </button>
    </div>
    {open && <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent aria-labelledby={title} className="source-dialog">
        <DialogTitle id={title}>{t("tb.sourceUpdate")}</DialogTitle>
        <p>{t("tb.sourceHint")}</p>
        <div className="source-modes">
          <button type="button" aria-pressed={marked} onClick={() => setMarked(true)}>{t("tb.sourceDiff")}</button>
          <button type="button" aria-pressed={!marked} onClick={() => setMarked(false)}>{t("tb.sourceBoth")}</button>
        </div>
        {marked && <div className="source-key"><del>{t("tb.sourceDeleted")}</del><ins>{t("tb.sourceAdded")}</ins></div>}
        {changes.map((row, index) => (
          <section key={index}>
            <h3>{reference(row)} · {label(row.kind)}</h3>
            <small>{t("tb.sourceSteps")} {row.steps.map(step).join(", ")}</small>
            {marked && row.before.replace(/\s+/g, " ") !== row.after.replace(/\s+/g, " ") ? (
              <p className="source-diff" dir="auto">
                {diffWords(row.before, row.after).map((part, i) => part.kind === "same" ? part.text :
                  part.kind === "added" ? <ins key={i}>{part.text}</ins> : <del key={i}>{part.text}</del>)}
              </p>
            ) : <div className="source-comparison">
              <div><strong>{t("tb.sourceOld")}</strong><p dir="auto">{row.before || t("tb.sourceNew")}</p></div>
              <div><strong>{t("tb.sourceNow")}</strong><p dir="auto">{row.after || t("tb.sourceRemoved")}</p></div>
            </div>}
          </section>
        ))}
        {review.incomplete ? <p role="alert">{t("tb.sourceIncomplete")}</p> : !attended && <p>{t("tb.sourceLocal")}</p>}
        {failed && <p role="alert">{t("tb.sourceFailed")}</p>}
        <footer>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>{t("tv.close")}</Button>
          {!attended && !review.incomplete && <Button type="button" onClick={() => { if (acknowledge()) setOpen(false); }}>{t("tb.sourceAck")}</Button>}
        </footer>
      </DialogContent>
    </Dialog>}
  </>;
}
