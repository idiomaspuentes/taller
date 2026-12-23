import { useComparisonReferences, type AlignmentStudyProps } from "./AlignmentStudy";
import { CommentHeader } from "./NoteReviewThread";
import { ReviewSourceSwitch } from "./ReviewSource";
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

type ReferenceProps = {
  study: AlignmentStudyProps;
  label: string;
  onInspect: (index: number) => void;
};

function DraftReferences({ study, label, onInspect }: ReferenceProps) {
  const t = useT();
  const [active, setActive] = useState("orig");
  const [requested, setRequested] = useState(false);
  const [hit, setHit] = useState<number[]>([]);
  const [choices, setChoices] = useState<number[]>([]);
  const refs = useComparisonReferences(study, requested, true);
  const sources = [{ id: "orig", name: label.replace(/\s*\(.*\)$/, "") }, ...refs.labels];
  const { verse, data } = study;
  const direction = data.originalRtl ? "rtl" : "ltr";
  const language = data.originalRtl ? "hbo" : "grc";
  const orig = active === "orig";
  const tokens = orig ? verse.original.map((w, i) => ({ word: w.surface, indices: [i] }))
    : refs.list.find(v => v.id === active)?.tokens;
  return <section className="av-refs">
    <div className="av-refs__toolbar rv-source__bar">
      <ReviewSourceSwitch label={t("alignCompare.version")}
        options={sources.map(({ id, name }) => ({
          id, name, description: id === "orig" ? label : undefined, selected: active === id,
          onSelect: () => {
            setHit([]);
            if (id !== "orig") setRequested(true);
            setActive(id);
          },
        }))} />
    </div>
    <div className="av-refs__source" key={active}>
      {tokens ? <p className="de-compare__text" dir={orig ? direction : "auto"} lang={orig ? language : undefined}
        onMouseLeave={() => setHit([])}>
        {tokens.map(({word,indices},i) => <span key={i}>{i ? " " : ""}{indices.length ?
          <button type="button" className="original-word" data-hit={indices.some(j => hit.includes(j))}
            onMouseEnter={() => setHit(indices)} onFocus={() => setHit(indices)} onBlur={() => setHit([])}
            onClick={() => indices.length === 1 ? onInspect(indices[0]!) : setChoices(indices)}>{word}</button>
          : word}</span>)}
      </p> : <div role="status">{refs.pending ? t("alignCompare.loading") : t("alignCompare.noRef")}
        {!refs.pending && <button type="button" className="af-link" onClick={refs.retry}>{t("alignCompare.retry")}</button>}
      </div>}
    </div>
    <Dialog open={choices.length > 0} onOpenChange={open => {if (!open) setChoices([]);}}>
      <DialogContent className="ac-dialog" aria-describedby={undefined}>
        <DialogTitle>{t("alignCompare.word")}</DialogTitle>
        <div className="ac-choices" dir={direction} lang={language}>
          {choices.map(i => <button type="button" key={i} onClick={() => {setChoices([]);onInspect(i);}}>{verse.original[i]?.surface}</button>)}
        </div>
      </DialogContent>
    </Dialog>
  </section>;
}

export function CorrectionQuestion({
  related, readOnly, paused, onEdit, canWithdraw,
  who, at,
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
  paused?: boolean;
  onEdit?: () => void;
  canWithdraw?: boolean;
  who: string;
  at: string;
  refLabel: string;
  /** Someone changed it after it was first saved. */
  adjusted: boolean;
  before: string;
  now: string;
  reasons: CorrectionReason[];
  note: string;
  /** The verse in the original, a touch away. */
  original?: ReferenceProps;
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
  onPrefer: (why: string) => Promise<boolean>;
  onDoubt: (doubt: string) => Promise<boolean>;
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
        <div className="original-pair av-draft-pair">
          <div className="rv-comments">
            <div className="review-card">
              <CommentHeader author={who} at={at}>
                <span className="review-label">{t(adjusted ? "av.updatedWording" : "av.proposedWording")}</span>
              </CommentHeader>
              {moved ? <>
                <strong>{t("av.draftOriginal")}</strong><p className="de-compare__text">{before}</p>
                <strong>{t("av.draftProposed")}</strong><p className="de-compare__text">{now}</p>
              </> : <div className="de-compare__text">
                {lines.map((line, i) => <p key={i}>{diffWords(previous[i]!, line).map((part, j) =>
                  part.kind === "same" ? part.text : part.kind === "added" ? <ins key={j}>{part.text}</ins> : <del key={j}>{part.text}</del>
                )}</p>)}
              </div>}
              {because && <div className="de-because">
                <strong className="rv-comment__lead">{t("av.draftExplanation")}</strong>
                <p className="rv-comment__text">{because}</p>
              </div>}
            </div>
          </div>
          {original && <DraftReferences {...original} />}
          <div className="av-draft-decision">
            <div className="av-support">
              <strong>{t("av.draftSupport").replace("{count}", String(agreed.length)).replace("{needed}", String(needed))}</strong>
              {agreed.length > 0 && <span>{t("av.draftSupporters").replace("{names}", agreed.join(", "))}</span>}
              {mine && <b role="status">{t("al.myAnswer").replace("{stance}", t(mine === "approved" ? "av.draftYes" : mine === "rejected" ? "de.prefer" : "de.doubt"))}</b>}
              <span>{t(paused ? "av.draftPaused" : "av.draftPending")}</span>
            </div>

            {onEdit && <div className="av-vote">
              <Button type="button" variant="outline" disabled={busy} onClick={onEdit}>{t(canWithdraw ? "av.editDraftProposal" : "de.seeOrChange")}</Button>
            </div>}
            {!readOnly && <div className="av-vote">
              <Button type="button" variant="outline" size="lg" disabled={busy} aria-haspopup="dialog" onClick={() => setChoosing("menu")}>
                <MessageSquare size={17} aria-hidden />{t("av.draftReply")}
              </Button>
              <Button type="button" size="lg" disabled={busy || mine === "approved"} aria-pressed={mine === "approved"} onClick={onAgree}>
                <Check size={17} aria-hidden />{t("av.draftYes")}
              </Button>
            </div>}
            {!choosing && error && <p className="ws-error" role="alert">{error}</p>}
          </div>
        </div>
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
                  onClick={async () => {
                    const sent = await (writing === "doubt" ? onDoubt : onPrefer)(drafts[writing].trim());
                    if (sent) {
                      setDrafts(prev => ({ ...prev, [writing]: "" }));
                      setChoosing(null);
                    }
                  }}>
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
