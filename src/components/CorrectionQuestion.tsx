import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { CorrectionReason } from "../domain/correctionLog";
import { wordDiffInLines, type DiffPiece } from "../domain/verseEditView";
import { useT } from "../i18n/messages";
import { reasonLine } from "./CorrectionReasons";
import { ReasonField } from "./ReasonField";
import type { GtSession } from "../dcs/auth";
import type { SolverLaunchContext } from "../domain/solverLaunch";

/**
 * The first question of a review when the draft of the verse was corrected (screen E5 of the design approved on
 * 4 December 2026): before, now and why, and one answer. «No del todo…» (E7) offers three: correct it another way
 * (the same sheet, from this correction), keep the text as it was saying why, or say a doubt. Both of the last are
 * answers with their text that the team reads under the correction (Abel, 8 December), not a conversation apart.
 */
/** One side of the comparison, a line of the verse on each line. */
function Lines({ lines }: { lines: DiffPiece[][] }) {
  return (
    <p className="de-compare__text">
      {lines.map((pieces, l) => (
        <span key={l} className="de-compare__line">
          {pieces.map((piece, i) => (
            <span key={i}>
              {i ? " " : ""}
              {piece.kind === "del" ? <del>{piece.text}</del> : piece.kind === "ins" ? <ins>{piece.text}</ins> : piece.text}
            </span>
          ))}
        </span>
      ))}
    </p>
  );
}

export function CorrectionQuestion({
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
  who: string;
  refLabel: string;
  /** Someone changed it after it was first saved. */
  adjusted: boolean;
  before: string;
  now: string;
  reasons: CorrectionReason[];
  note: string;
  /** The verse in the original, a touch away. */
  original?: { label: string; text: string; lang?: string; rtl?: boolean };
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
  const [choosing, setChoosing] = useState<"no" | "prefer" | "doubt" | null>(null);
  const [why, setWhy] = useState("");
  // In their lines: a correction may only move where a line of a poem breaks, and that is what is agreed to.
  const diff = wordDiffInLines(before, now);
  const because = reasonLine(reasons, note, t);
  const ask = t(adjusted ? "de.askAdjusted" : "de.ask").replace("{who}", who).replace("{ref}", refLabel);

  return (
    <section className="de-question" aria-label={ask}>
      {step ? <p className="af-lbl de-step">{step}</p> : null}
      <p className="de-ask">{ask}</p>
      {late ? <p className="ws-meta de-late">{late}</p> : null}

      <div className="de-compare">
        <div className="de-compare__row">
          <p className="af-lbl">{t("de.before")}</p>
          <Lines lines={diff.before} />
        </div>
        <div className="de-compare__row">
          <p className="af-lbl">{t("de.now")}</p>
          <Lines lines={diff.now} />
        </div>
        {original ? (
          <details className="de-original">
            <summary>{original.label}</summary>
            <p className="af-orig de-compare__text" lang={original.lang} dir={original.rtl ? "rtl" : undefined}>
              {original.text}
            </p>
          </details>
        ) : null}
        {because ? (
          <p className="de-because">
            <span className="af-lbl">{t("de.why")}</span> {because}
          </p>
        ) : null}
      </div>

      {choosing === null ? (
        <div className="de-answers">
          <Button type="button" size="lg" disabled={busy} aria-pressed={mine === "approved"} onClick={onAgree}>
            {t("de.agree")}
          </Button>
          <Button type="button" variant="outline" size="lg" disabled={busy} aria-pressed={mine === "rejected" || mine === "revise"} onClick={() => setChoosing("no")}>
            {t("de.notQuite")}
          </Button>
        </div>
      ) : choosing === "no" ? (
        <div className="de-answers" role="group" aria-label={t("de.whatSay")}>
          <p className="af-lbl">{t("de.whatSay")}</p>
          <button type="button" className="de-choice" disabled={busy} onClick={onOtherWay}>
            <span className="de-choice__name">{t("de.otherWay")}</span>
            <span className="ws-meta">{t("de.otherWayHint")}</span>
          </button>
          <button type="button" className="de-choice" disabled={busy} onClick={() => setChoosing("prefer")}>
            <span className="de-choice__name">{t("de.prefer")}</span>
            <span className="ws-meta">{t("de.preferHint")}</span>
          </button>
          <button type="button" className="de-choice" disabled={busy} onClick={() => setChoosing("doubt")}>
            <span className="de-choice__name">{t("de.doubt")}</span>
            <span className="ws-meta">{t("de.doubtHint")}</span>
          </button>
          <button type="button" className="af-link de-back" disabled={busy} onClick={() => setChoosing(null)}>
            {t("de.backToQuestion")}
          </button>
        </div>
      ) : (
        <div className="de-answers">
          <label className="af-lbl" htmlFor="de-prefer-why">
            {t(choosing === "doubt" ? "de.doubtLabel" : "de.preferLabel")}
          </label>
          <ReasonField id="de-prefer-why" rows={3} value={why} onChange={setWhy} session={cite?.session} ctx={cite?.ctx} chapter={cite?.chapter ?? 0} verse={cite?.verse ?? 0} autoFocus />
          <Button type="button" size="lg" disabled={busy || !why.trim()} onClick={() => (choosing === "doubt" ? onDoubt : onPrefer)(why.trim())}>
            {busy ? t("af.saving") : t("de.preferSend")}
          </Button>
          <button type="button" className="af-link de-back" disabled={busy} onClick={() => setChoosing("no")}>
            {t("de.backToQuestion")}
          </button>
        </div>
      )}

      {error ? (
        <p className="ws-error" role="alert">
          {error}
        </p>
      ) : null}
      <p className="ws-meta de-sofar">
        {t("de.soFar").replace("{n}", String(needed)).replace("{names}", agreed.join(", ") || "—")}
      </p>
    </section>
  );
}
