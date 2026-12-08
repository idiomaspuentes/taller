import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { wordDiffInLines } from "../domain/verseEditView";
import { correctionSummary } from "../domain/verseCorrection";
import { useT } from "../i18n/messages";

/**
 * When the team accepted a correction of the draft (screen E9 of the design approved on 4 December 2026): what the
 * verse says now, with what was added marked, and who agreed. Whoever made it sees it the next time they enter, once.
 * It ends with what it is for, not with a risk.
 */
export function CorrectionClosed({
  refLabel,
  before,
  now,
  agreed,
  onDone,
}: {
  refLabel: string;
  before: string;
  now: string;
  /** Who agreed, by name, whoever made it first and said as «usted». */
  agreed: { name: string; author: boolean }[];
  onDone: () => void;
}) {
  const t = useT();
  const lines = wordDiffInLines(before, now).now;
  const said = correctionSummary(before, now);
  const added = said.to ?? "";
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onDone())}>
      <DialogContent className="fix-sheet hint-sheet de-closed" aria-describedby={undefined}>
        <header className="fx-head">
          <DialogTitle className="fx-title de-closed__title">
            <Check size={20} aria-hidden className="de-closed__tick" /> {t("de.closedTitle").replace("{ref}", refLabel)}
          </DialogTitle>
        </header>
        <div className="fx-body de-closed__body">
          <p className="de-compare__text">
            {lines.map((pieces, l) => (
              <span key={l} className="de-compare__line">
                {pieces.map((piece, i) => (
                  <span key={i}>
                    {i ? " " : ""}
                    {piece.kind === "ins" ? <ins>{piece.text}</ins> : piece.text}
                  </span>
                ))}
              </span>
            ))}
          </p>
          <div className="de-closed__who">
            <p className="af-lbl">{t("de.closedAgreed")}</p>
            <ul>
              {agreed.map((person) => (
                <li key={person.name}>{person.author ? t("de.closedYou") : person.name}</li>
              ))}
            </ul>
          </div>
          <p className="de-closed__for">{added ? t("de.closedForWord").replace("{word}", added) : t("de.closedFor")}</p>
          <Button type="button" size="lg" onClick={onDone}>
            {t("de.closedGo")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
