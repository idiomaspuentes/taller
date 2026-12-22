import { OriginalSummary, OriginalWords } from "./OriginalSummary";
import { useId, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { CorrectionReason } from "../domain/correctionLog";
import { diffWords } from "../domain/reviewItems";
import { Check, CircleHelp, MessageSquare, Pencil, Text } from "lucide-react";
import { useT } from "../i18n/messages";
import { reasonLine } from "./CorrectionReasons";
import { ReasonField } from "./ReasonField";
import type { GtSession } from "../dcs/auth";
import type { SolverLaunchContext } from "../domain/solverLaunch";

export function CorrectionQuestion({
  related, readOnly,
  who,
  refLabel,
  adjusted,
  before,
  now,
  reasons,
  note,
  original,
  agreed,
  needed,
  mine,
  busy,
  error,
  step,
  late,
  onAgree,
  onOtherWay,
  onPrefer,
  onDoubt,
  cite,
}: {
  /** Who corrected it, as the team calls them. */
  related?: React.ReactNode;
  readOnly?: boolean;
  who: string;
  refLabel: string;
  /** Someone changed it after it was first saved. */
  adjusted: boolean;
  before: string;
  now: string;
  reasons: CorrectionReason[];
  note: string;
  /** The verse in the original, a touch away. */
  original?: { label: string; words: readonly { surface: string }[]; onInspect: (index: number) => void; lang?: string; rtl?: boolean };
  /** Who agrees with it as it is now, by name. */
  agreed: string[];
  needed: number;
  /** What this person answered to this version, if anything. */
  mine?: "approved" | "rejected" | "revise";
  busy: boolean;
  error: string;
  /** «1 de 2 · El borrador» when the alignment is asked next. */
  step?: string;
  /** Said to whoever coordinates once its time is over: their answer counts as one more. */
  late?: string;
  onAgree: () => void;
  onOtherWay: () => void;
  onPrefer: (why: string) => void;
  onDoubt: (doubt: string) => void;
  cite?: { session: GtSession | null | undefined; ctx: SolverLaunchContext | null | undefined; chapter: number; verse: number };
}) {
  const t = useT();
  const dialogTitle = useId();
  const [choosing, setChoosing] = useState<"menu" | "prefer" | "doubt" | null>(null);
  const [drafts, setDrafts] = useState({ prefer: "", doubt: "" });
  const writing = choosing === "prefer" || choosing === "doubt" ? choosing : null;
  const because = reasonLine(reasons, note, t);
  const title = t(adjusted ? "av.draftAdjusted" : "av.draftBy").replace("{who}", who);
  // A line break can be the entire proposal. Preserve both layouts in that case.
  const lines = now.split(/\r?\n/);
  const previous = before.split(/\r?\n/);
  const moved = lines.length !== previous.length || (lines.length > 1 && before.replace(/\s+/g, " ") === now.replace(/\s+/g, " "));

  return (
    <section className="de-question" aria-label={title}>
      <header className="av-intro">
        <h2>{refLabel}</h2>
        <span>{t("av.pendingDraft")}</span>
        {step && <small>{step}</small>}
      </header>
      {late && <p className="ws-meta de-late">{late}</p>}
      {related}
      <div className="av-change">
        <h3>{title}</h3>
        <div className="original-pair">
          <div>
            {moved ? <>
              <strong>{t("av.draftOriginal")}</strong><p className="de-compare__text">{before}</p>
              <strong>{t("av.draftProposed")}</strong><p className="de-compare__text">{now}</p>
            </> : <div className="de-compare__text">
              {lines.map((line, i) => <p key={i}>{diffWords(previous[i]!, line).map((part, j) =>
                part.kind === "same" ? part.text : part.kind === "added" ? <ins key={j}>{part.text}</ins> : <del key={j}>{part.text}</del>
              )}</p>)}
            </div>}
          </div>
          {original ? (
            <details className="de-original">
              <OriginalSummary language={original.label.toLocaleLowerCase()} />
              <p className="af-orig de-compare__text" lang={original.lang} dir={original.rtl ? "rtl" : undefined}>
                <OriginalWords words={original.words} onInspect={original.onInspect} />
              </p>
            </details>
          ) : null}
        </div>
        {because ? (
          <p className="de-because">
            <strong>{t("av.draftExplanation")}</strong>{because}
          </p>
        ) : null}
        <div className="av-support">
          <strong>{t("av.draftSupport").replace("{count}", String(agreed.length)).replace("{needed}", String(needed))}</strong>
          {agreed.length > 0 && <span>{t("av.draftSupporters").replace("{names}", agreed.join(", "))}</span>}
          <span>{t("av.draftPending")}</span>
        </div>

        {!readOnly && <div className="av-vote">
          <Button type="button" variant="outline" size="lg" disabled={busy} aria-haspopup="dialog" onClick={() => setChoosing("menu")}>
            <MessageSquare size={17} aria-hidden />{t("av.draftReply")}
          </Button>
          <Button type="button" size="lg" disabled={busy} aria-pressed={mine === "approved"} onClick={onAgree}>
            <Check size={17} aria-hidden />{t("av.draftYes")}
          </Button>
        </div>}
        {!choosing && error && <p className="ws-error" role="alert">{error}</p>}
      </div>
      <Dialog open={!!choosing} onOpenChange={open => { if (!open && !busy) setChoosing(null); }}>
        <DialogContent className="fix-sheet av-menu av-reply" aria-labelledby={dialogTitle}
          onCancel={event => { if (busy) event.preventDefault(); }}>
          <header className="fx-head">
            <DialogTitle id={dialogTitle} className="fx-title">
              {t(writing === "prefer" ? "de.prefer" : writing === "doubt" ? "de.doubt" : "av.replyTitle")}
            </DialogTitle>
            <p className="ws-meta">{refLabel} · {title}</p>
          </header>
          {writing ? (
            <div className="fx-body">
              <label className="af-lbl" htmlFor="de-prefer-why">
                {t(writing === "doubt" ? "de.doubtLabel" : "de.preferLabel")}
              </label>
              <ReasonField id="de-prefer-why" rows={3} value={drafts[writing]} onChange={value => setDrafts(prev => ({ ...prev, [writing]: value }))}
                session={cite?.session} ctx={cite?.ctx} chapter={cite?.chapter ?? 0} verse={cite?.verse ?? 0} autoFocus />
              {error && <p className="ws-error" role="alert">{error}</p>}
              <div className="av-vote">
                <button type="button" className="af-link" disabled={busy} onClick={() => setChoosing("menu")}>{t("af.back")}</button>
                <Button type="button" size="lg" disabled={busy || !drafts[writing].trim()}
                  onClick={() => (writing === "doubt" ? onDoubt : onPrefer)(drafts[writing].trim())}>
                  {busy ? t("af.saving") : t("de.preferSend")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="fx-body af-no-sheet__body">
              <button type="button" className="af-opt" disabled={busy} onClick={() => { setChoosing(null); onOtherWay(); }}>
                <Pencil size={20} aria-hidden /><b>{t("de.otherWay")}</b><span>{t("de.otherWayHint")}</span>
              </button>
              <button type="button" className="af-opt" disabled={busy} onClick={() => setChoosing("prefer")}>
                <Text size={20} aria-hidden /><b>{t("de.prefer")}</b><span>{t("de.preferHint")}</span>
              </button>
              <button type="button" className="af-opt" disabled={busy} onClick={() => setChoosing("doubt")}>
                <CircleHelp size={20} aria-hidden /><b>{t("de.doubt")}</b><span>{t("de.doubtHint")}</span>
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
