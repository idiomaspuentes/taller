import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Columns2, Plus, RotateCcw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { samePiece, type PieceText } from "../domain/reviewProposals";
import { useTextSize } from "../textSize";
import { useT } from "../i18n/messages";
import { ConfirmDialog } from "./ConfirmDialog";
import type { ProposalDraft } from "./ProposalBox";
import type { StudySource } from "../domain/passageHelps";
import { ReviewSourceBar } from "./ReviewSource";
import { markedWords } from "./ProposalMarked";

type VerseDraft = ProposalDraft & { over: PieceText };

export function VerseProposalEditor({ box, draft, onChange, busy }: {
  box: string;
  draft: VerseDraft;
  onChange: (draft: VerseDraft) => void;
  busy: boolean;
}) {
  const t = useT();
  const id = useId();
  const textSize = useTextSize();
  const words = useRef<HTMLTextAreaElement>(null);
  const [compare, setCompare] = useState(false);
  const [restore, setRestore] = useState(false);
  const [reason, setReason] = useState(draft.why !== undefined);
  const before = draft.over.text;
  const text = draft.words.text;

  // Fit wrapped lines too, including after rotation or a reading size change.
  useLayoutEffect(() => {
    const field = words.current!;
    const fit = () => {
      field.style.height = "auto";
      field.style.height = field.scrollHeight + field.offsetHeight - field.clientHeight + "px";
    };
    fit();
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width !== field.clientWidth) {
        width = field.clientWidth;
        fit();
      }
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, [text, textSize]);

  useLayoutEffect(() => {
    words.current?.focus({ preventScroll: true });
    words.current?.closest(".rv-verse-editor")?.scrollIntoView({ block: "start" });
  }, [box]);

  return (
    <div className="rv-verse-editor" data-box-kind="proposal">
      <div className="rv-verse-tools">
        <label htmlFor={id}>{t("rv.yourProposal")}</label>
        <button type="button" aria-expanded={compare} onClick={() => setCompare(!compare)}>
          <Columns2 size={17} aria-hidden /> {t(compare ? "rv.hideDiff" : "rv.compareDraft")}
        </button>
        <button type="button" title={t("rv.restoreDraft")} aria-label={t("rv.restoreDraft")}
          disabled={busy || before === text} onClick={() => setRestore(true)}>
          <RotateCcw size={18} aria-hidden />
        </button>
      </div>
      <textarea ref={words} id={id} className="af-textarea" data-box={box} data-part="text" rows={2}
        readOnly={busy} value={text} onChange={e => onChange({ ...draft, words: { ...draft.words, text: e.target.value } })} />
      {compare && <div className="rv-verse-diff">
        <strong>{t(text === before ? "rv.unchangedDraft" : "rv.draftDiff")}</strong>
        <p className="ab-marked">{markedWords(before, text)}</p>
      </div>}
      <button type="button" className="rv-verse-reason" aria-expanded={reason} onClick={() => setReason(!reason)}>
        {reason ? <ChevronDown size={18} aria-hidden /> : <Plus size={18} aria-hidden />}
        {t("rv.explainChange")} <span>{t("rv.optionalReason")}</span>
      </button>
      {reason && <textarea className="af-textarea" rows={2} data-part="why" autoFocus={draft.why === undefined}
        readOnly={busy} aria-label={t("rv.whyPlaceholder")} placeholder={t("rv.whyPlaceholder")}
        value={draft.why ?? ""} onChange={e => onChange({ ...draft, why: e.target.value })} />}
      <ConfirmDialog open={restore} safe title={t("rv.restoreDraft")} text={t("rv.restoreExplain")}
        yes={t("rv.restoreAction")} no={t("rv.keepEditing")} onNo={() => setRestore(false)}
        onYes={() => { onChange({ ...draft, words: draft.over }); setRestore(false); }} />
    </div>
  );
}

export function VerseProposalSource({ sources, selected, onSelect, children }: {
  sources: StudySource[]; selected: StudySource; onSelect: (source: StudySource) => void; children: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(true);
  return (
    <div className="rv-source rv-verse-source">
      <div className="rv-verse-tools">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {t(open ? "rv.proposalSource" : "rv.showSource")} <ChevronDown size={16} aria-hidden />
        </button>
        <ReviewSourceBar label="" sources={sources} selected={selected} onSelect={s => { setOpen(true); onSelect(s); }} />
      </div>
      <div hidden={!open}>{children}</div>
    </div>
  );
}

export function VerseProposalActions({ draft, busy, onCancel, onSend }: {
  draft: VerseDraft;
  busy: boolean;
  onCancel: () => void;
  onSend: () => void;
}) {
  const t = useT();
  const [discard, setDiscard] = useState(false);
  const [review, setReview] = useState(false);
  const [compare, setCompare] = useState(false);
  const changed = !samePiece(draft.over, draft.words);
  const empty = !draft.words.text.trim();
  const disabled = busy || !changed || empty;
  const hint = empty ? "rv.enterProposal" : changed ? "rv.proposalOnly"
    : draft.words.text !== draft.over.text ? "rv.changeWords" : "rv.changeToSend";
  return (
    <div className="rv-verse-actions">
      <Button type="button" variant="outline" disabled={busy}
        onClick={() => draft.words.text !== draft.over.text || draft.why?.trim() ? setDiscard(true) : onCancel()}>
        {t("rv.cancelEdit")}
      </Button>
      <small role="status">{t(hint)}</small>
      <Button type="button" disabled={disabled} onClick={() => { setCompare(false); setReview(true); }}>
        <Send size={17} aria-hidden />{t("rv.sendProposal")}
      </Button>
      <ConfirmDialog open={discard} safe title={t("rv.discardProposal")} text={t("rv.discardExplain")}
        yes={t("rv.discardAction")} no={t("rv.keepEditing")} onYes={onCancel} onNo={() => setDiscard(false)} />
      <Dialog open={review} onOpenChange={setReview}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>{t("rv.reviewProposal")}</DialogTitle></DialogHeader>
          <div className="rv-source__switch rv-preview-mode" role="group" aria-label={t("rv.compareMode")}>
            <button type="button" aria-pressed={!compare} onClick={() => setCompare(false)}>{t("rv.yourProposal")}</button>
            <button type="button" aria-pressed={compare} onClick={() => setCompare(true)}>{t("rv.compareDraft")}</button>
          </div>
          <div className="rv-verse-preview" key={review ? "open" : "closed"}>
            <p className={compare ? "ab-marked" : undefined}>
              {compare ? markedWords(draft.over.text, draft.words.text) : draft.words.text}
            </p>
            {draft.why?.trim() && <><strong>{t("rv.reasonLabel")}</strong><p>{draft.why}</p></>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setReview(false)}>{t("rv.keepEditing")}</Button>
            <Button type="button" disabled={disabled} onClick={() => { setReview(false); onSend(); }}>{t("rv.sendProposal")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
