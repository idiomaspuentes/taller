import { OriginalWords } from "./OriginalSummary";
import { type ReactNode, useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { CorrectionReason } from "../domain/correctionLog";
import { flatText, newWordCount, normLines } from "../domain/verseCorrection";
import { wordDiff } from "../domain/verseEditView";
import type { VerseShape } from "../domain/verseShape";
import type { VerseMarkup } from "../domain/verseMarkup";
import { useT } from "../i18n/messages";
import { CorrectionReasons } from "./CorrectionReasons";
import { ReasonField } from "./ReasonField";
import type { HintLine } from "./StepAsk";
import { VerseField } from "./VerseField";
import type { GtSession } from "../dcs/auth";
import type { SolverLaunchContext } from "../domain/solverLaunch";

/** The reasons this sheet offers, in the order of the design: «Falta o sobra algo» instead of «Gramática». */
const REASONS: readonly CorrectionReason[] = ["spelling", "punctuation", "missing", "wordChoice", "meaning", "other"];

/** A text the verse is read against while it is corrected: the original (with the words to look at marked) or the English. */
export type DraftErrorSource = { id: string; label: string; words: string[]; reading?: ReactNode; marked?: Set<number>; lang?: string; rtl?: boolean; original?: boolean; onInspect?: (index: number) => void };

/**
 * «El borrador tiene un error» (screens E2 and E3 of the design approved on 4 December 2026). The verse opens whole,
 * in the field of the phase 1 editor, ready to write; above it, the original to compare with (the box left empty
 * marked) and the English a touch away. Once it says something else, under the field: what changes, how many words
 * will be left to align, and why, by a touch. One full button. It is the same sheet for whoever aligns and whoever
 * reviews, and for adjusting a correction that is open.
 */
export function DraftErrorSheet({
  open,
  review,
  refLabel,
  verseText,
  start,
  shape,
  pattern,
  markup,
  sources,
  hints,
  hintSource,
  rule,
  busy,
  error,
  onSave,
  onClose,
  onWithdraw,
  cite,
}: {
  open: boolean;
  review?: { editOnly?: boolean; warning?: string; label: string; back: () => void; quote: (message: string) => void };
  /** «Tito 1:1» */
  refLabel: string;
  /** The verse as the draft has it, in its lines. */
  verseText: string;
  /** What the field opens with: the correction being adjusted, or the verse. */
  start?: { text: string; reasons: CorrectionReason[]; note: string };
  shape?: VerseShape;
  pattern: string[];
  markup?: VerseMarkup;
  sources: DraftErrorSource[];
  hints: HintLine[];
  /** The English text of the verse, which the hints are read against. */
  hintSource?: { name: string; text: string };
  /** Who will see it and what closes it. */
  rule: string;
  busy: boolean;
  error: string;
  onSave: (text: string, reasons: CorrectionReason[], note: string) => void;
  onClose: () => void;
  /** Whoever made the correction may take it back. */
  onWithdraw?: () => void;
  cite?: { session: GtSession | null | undefined; ctx: SolverLaunchContext | null | undefined; chapter: number; verse: number };
}) {
  const t = useT();
  const [step, setStep] = useState<"quote" | "edit" | "preview">("quote");
  const [selection, setSelection] = useState<number[]>([]);
  const [explanation, setExplanation] = useState("");
  const [text, setText] = useState(start?.text ?? verseText);
  const [reasons, setReasons] = useState<CorrectionReason[]>(start?.reasons ?? []);
  const [note, setNote] = useState(start?.note ?? "");
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? "");

  // Each opening starts from the verse, or from the correction being adjusted, as they are now: done while rendering,
  // so a sheet opened right after moving to another verse never shows the text of the one before.
  const shown = open ? `${refLabel}|${start?.text ?? verseText}` : null;
  const [last, setLast] = useState<string | null>(null);
  if (shown !== last) {
    setLast(shown);
    if (open) {
      setStep(review?.editOnly ? "edit" : "quote");
      setSelection([]);
      setExplanation("");
      setText(start?.text ?? verseText);
      setReasons(start?.reasons ?? []);
      setNote(start?.note ?? "");
      setSourceId((id) => (sources.some((s) => s.id === id) ? id : (sources[0]?.id ?? "")));
    }
  }
  // The first field takes the cursor, so whoever opens the sheet can write at once.
  useEffect(() => {
    if (!open || review) return;
    const timer = window.setTimeout(() => document.getElementById("de-verse")?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, [open, refLabel, review]);

  const source = sources.find((s) => s.id === sourceId) ?? sources[0];
  const was = start?.text ?? verseText;
  // What the verse would say against what it says now; a line moved is a change too.
  const changed = Boolean(normLines(text)) && normLines(text) !== normLines(was);
  const differs = Boolean(normLines(text)) && normLines(text) !== normLines(verseText);
  const pieces = differs ? wordDiff(flatText(verseText), flatText(text)) : [];
  const added = differs ? newWordCount(verseText, text) : 0;
  const saying = reasons.length > 0 || Boolean(note.trim());

  if (review && open) {
    const quoting = step === "quote";
    const preview = step === "preview";
    const words = verseText.trim().split(/\s+/);
    const first = Math.min(...selection);
    const lastWord = Math.max(...selection);
    const picked = words.slice(first, lastWord + 1);
    const ready = quoting ? picked.length > 0 && !!explanation.trim() : changed;
    function submit() {
      if (!ready || busy || !review) return;
      if (quoting) review.quote(t("av.excerpt").replace("{text}", picked.join(" ")) + "\n" + explanation.trim());
      else if (preview) onSave(normLines(text), [], note.trim());
      else setStep("preview");
    }
    return <Dialog open onOpenChange={next => { if (!next && !busy) onClose(); }}>
      <DialogContent className="fix-sheet av-draft">
        <header className="fx-head">
          <DialogTitle className="fx-title">{t(preview ? "av.check" : review.editOnly ? "ao.changeDraft" : "av.draftTitle")}</DialogTitle>
          <p className="ws-meta">{review.label}</p>
        </header>
        <div className="fx-body" key={preview ? "preview" : "compose"}>
          {preview ? <>
            <p className="al-diff de-diff">{pieces.map((piece, i) => <span key={i}>
              {i ? " " : ""}{piece.kind === "del" ? <del>{piece.text}</del> : piece.kind === "ins" ? <ins>{piece.text}</ins> : piece.text}
            </span>)}</p>
            {!pieces.some(p => p.kind !== "same") && <p style={{whiteSpace:"pre-wrap"}}>{text}</p>}
            {note.trim() && <p>{note}</p>}
            <p className="ws-meta">{rule}</p>
            {review.warning && <p role="status"><strong>{review.warning}</strong></p>}
          </> : <>
            {!review.editOnly && <div className="av-switch">
              <button type="button" aria-pressed={quoting} disabled={busy} onClick={() => setStep("quote")}>{t("av.cite")}</button>
              <button type="button" aria-pressed={!quoting} disabled={busy} onClick={() => setStep("edit")}>{t("rv.proposeWords")}</button>
            </div>}
            {quoting ? <>
              <p>{t("av.pick")}</p>
              <div className="av-pick">{words.map((w,i) => <button key={i} type="button" disabled={busy}
                aria-pressed={first <= i && i <= lastWord}
                onClick={() => setSelection(prev => prev.length === 1 ? [...prev,i] : [i])}>{w}</button>)}</div>
              <div className="av-count">
                <span role="status">{t(!picked.length ? "av.none" : picked.length === 1 ? "av.one" : "av.many").replace("{n}", String(picked.length))}</span>
                <button type="button" className="af-link" disabled={!picked.length || busy} onClick={() => setSelection([])}>{t("av.clear")}</button>
              </div>
            </> : <div className="fx-field de-field">
              <label className="af-lbl" htmlFor="de-verse">{t("rv.yourProposal")}</label>
              <VerseField id="de-verse" text={text} shape={shape} pattern={pattern} markup={markup} hints={hints}
                hintContext={hintSource ? { ref: refLabel, sourceName: hintSource.name, source: hintSource.text, translation: text } : undefined}
                disabled={busy} onChange={setText} />
            </div>}
            <label className="fx-field">
              <span className="af-lbl">{t("av.explain")} {!quoting && <small>({t("rv.optionalReason")})</small>}</span>
              <textarea className="af-textarea" rows={2} disabled={busy} required={quoting} value={quoting ? explanation : note}
                placeholder={t("av.why")} onChange={e => (quoting ? setExplanation : setNote)(e.target.value)} />
            </label>
          </>}
          {error && <p className="ws-error" role="alert">{error}</p>}
        </div>
        <footer className="fx-foot">
          <button type="button" className="af-link" disabled={busy} onClick={preview ? () => setStep("edit") : review.back}>{t(preview ? "rv.editComment" : review.editOnly ? "af.cancel" : "af.back")}</button>
          <Button type="button" size="lg" disabled={busy || !ready} onClick={submit}>
            {t(busy ? "af.saving" : quoting ? "av.saveReply" : preview ? "av.saveDraft" : "av.check")}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>;
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next || busy ? undefined : onClose())}>
      <DialogContent className="fix-sheet de-sheet" aria-label={t("de.title")}>
        <header className="fx-head">
          <DialogTitle className="fx-title">{t("de.title")}</DialogTitle>
          <p className="ws-meta">{refLabel}</p>
        </header>

        <div className="fx-body de-body">
          {source ? (
            <section className="af-ref fx-ref de-source" aria-label={t("af.readAgainst")}>
              {sources.length > 1 ? (
                <div className="af-ref__texts" role="tablist" aria-label={t("af.readAgainst")}>
                  {sources.map((row) => (
                    <button key={row.id} type="button" role="tab" aria-selected={row.id === source.id} onClick={() => setSourceId(row.id)}>
                      {row.label}
                    </button>
                  ))}
                </div>
              ) : null}
              {source.reading ?? <p className={source.original ? "fx-ref__text af-orig de-source__text" : "fx-ref__text de-source__text"} lang={source.lang} dir={source.rtl ? "rtl" : undefined}>
                {source.onInspect ? <OriginalWords words={source.words.map(surface => ({ surface }))} marked={source.marked} onInspect={source.onInspect} /> : source.words.map((word, i) => (
                  <span key={i}>
                    {i ? " " : ""}
                    {source.marked?.has(i) ? <mark className="de-empty">{word}</mark> : word}
                  </span>
                ))}
              </p>}
              {source.marked?.size ? <p className="ws-meta">{t("de.markedEmpty")}</p> : null}
            </section>
          ) : null}

          <div className="fx-field de-field">
            <label className="af-lbl" htmlFor="de-verse">
              {t("af.verseText")}
            </label>
            <VerseField
              id="de-verse"
              text={text}
              shape={shape}
              pattern={pattern}
              markup={markup}
              hints={hints}
              hintContext={hintSource ? { ref: refLabel, sourceName: hintSource.name, source: hintSource.text, translation: text } : undefined}
              disabled={busy}
              onChange={setText}
            />
          </div>

          {differs ? (
            <section className="de-effect" aria-label={t("de.wouldRead")}>
              <p className="af-lbl">{t("de.wouldRead")}</p>
              <p className="al-diff de-diff" aria-label={t("al.textDiffAria")}>
                {pieces.map((piece, i) => (
                  <span key={i}>
                    {i ? " " : ""}
                    {piece.kind === "del" ? <del>{piece.text}</del> : piece.kind === "ins" ? <ins>{piece.text}</ins> : piece.text}
                  </span>
                ))}
              </p>
              <p className="ws-meta">
                {added ? t(added === 1 ? "de.newWordsOne" : "de.newWordsMany").replace("{n}", String(added)) : pieces.some((p) => p.kind !== "same") ? t("fx.keeps") : t("de.linesOnly")}
              </p>
            </section>
          ) : null}

          {differs ? (
            <div className="fx-field de-why" role="group" aria-label={t("de.why")}>
              <p className="af-lbl">{t("de.why")}</p>
              <CorrectionReasons value={reasons} onChange={setReasons} options={REASONS} />
              <ReasonField rows={2} value={note} onChange={setNote} session={cite?.session} ctx={cite?.ctx} chapter={cite?.chapter ?? 0} verse={cite?.verse ?? 0} ariaLabel={t("de.more")} placeholder={t("de.more")} />
            </div>
          ) : null}

          {error ? (
            <p className="ws-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <footer className="fx-foot de-foot">
          <Button type="button" size="lg" disabled={busy || !changed || !saying} onClick={() => onSave(normLines(text), reasons, note.trim())}>
            {busy ? t("af.saving") : t("de.save")}
          </Button>
          <p className="ws-meta">{changed && !saying ? t("de.needsWhy") : rule}</p>
          <div className="de-foot__links">
            <button type="button" className="af-link" disabled={busy} onClick={onClose}>
              {t("al.cancel")}
            </button>
            {onWithdraw ? (
              <button type="button" className="af-link de-withdraw" disabled={busy} onClick={onWithdraw}>
                {t("de.withdraw")}
              </button>
            ) : null}
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
