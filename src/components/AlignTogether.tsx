import { useEffect, useId, useState } from "react";
import type { OriginalWordToken, WordToken } from "@usfm-tools/editor-core";
import type { AlignmentGroup } from "@usfm-tools/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useT } from "../i18n/messages";
import { namesLine } from "../domain/alignLive";
import { AlignmentBoxes } from "./AlignmentBoxes";

/**
 * «Trabajar juntos en línea» (alinear entrega 6; boceto v2, screens 12–14): who else is in the chapter, what each one
 * is doing, and the boxes of whoever aligns, live and read only. Nothing here saves anything.
 */

export type HerePerson = { login: string; name: string; initials: string };

/** Screen 12: one line over the verse, only when somebody else is in the chapter. */
export function PeopleLine({ people, refLabel, onOpen }: { people: HerePerson[]; refLabel: string; onOpen: () => void }) {
  const t = useT();
  if (!people.length) return null;
  const line = namesLine(people.map((p) => p.name));
  const key = line.key === "one" ? "al.liveHereOne" : line.key === "two" ? "al.liveHereTwo" : line.key === "three" ? "al.liveHereThree" : "al.liveHereMany";
  const said = t(key).replace("{a}", line.a).replace("{b}", line.b).replace("{c}", line.c).replace("{n}", String(line.n)).replace("{ref}", refLabel);
  return (
    <button type="button" className="al-here" onClick={onOpen} aria-haspopup="dialog">
      <span className="al-here__faces" aria-hidden>
        {people.slice(0, 3).map((p) => (
          <span key={p.login} className="al-here__av">
            {p.initials}
          </span>
        ))}
      </span>
      <span className="al-here__said">{said}</span>
      <span className="al-here__go">{t(people.length === 1 ? "al.liveSeeOne" : "al.liveSee")}</span>
    </button>
  );
}

export type HereRow = HerePerson & { doing: string; watch?: { verse: number; label: string } };

/** Screen 13: people, not verses; one button each, «Mirar», only for whoever is aligning. */
export function PeopleSheet({
  open,
  onOpenChange,
  title,
  rows,
  backLabel,
  onlyLook,
  onWatch,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  rows: HereRow[];
  backLabel: string;
  onlyLook: string;
  onWatch: (login: string, verse: number) => void;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="fix-sheet hint-sheet al-here-sheet" aria-describedby={undefined}>
        <header className="fx-head">
          <DialogTitle className="fx-title">{title}</DialogTitle>
        </header>
        <div className="fx-body al-here-sheet__body">
          <ul className="al-people">
            {rows.map((r) => (
              <li key={r.login} className="al-person">
                <span className="al-here__av" aria-hidden>
                  {r.initials}
                </span>
                <span className="al-person__who">
                  <b className="al-person__name">{r.name}</b>
                  <span className="al-person__doing">{r.doing}</span>
                </span>
                {r.watch ? (
                  <Button type="button" variant="outline" className="al-person__watch" aria-label={r.watch.label} onClick={() => onWatch(r.login, r.watch!.verse)}>
                    {t("al.liveWatch")}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="al-here-sheet__only">{onlyLook}</p>
          <button type="button" className="af-link al-here-sheet__back" onClick={() => onOpenChange(false)}>
            {backLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export type WatchState = "live" | "saved" | "other" | "done" | "left";

/** Screen 14: watching somebody align, read only; the boxes that just changed, in green. */
export function WatchView({
  title,
  refLabel,
  state,
  said,
  original,
  draft,
  groups,
  rtl,
  fresh,
  freshSaid,
  origLabel,
  backLabel,
  writeLabel,
  onBack,
  onWrite,
  onWord,
}: {
  title: string;
  refLabel: string;
  state: WatchState;
  said: string;
  original: OriginalWordToken[];
  draft: WordToken[];
  groups: AlignmentGroup[];
  rtl: boolean;
  fresh: Set<string>;
  freshSaid: string;
  origLabel: string;
  backLabel: string;
  writeLabel: string;
  onBack: () => void;
  onWrite?: () => void;
  onWord?: (boxId: string, refIndex: number) => void;
}) {
  const over = state === "done" || state === "left";
  return (
    <section className="al-watch" aria-label={title}>
      <span className="al-watch__ref">{refLabel}</span>
      <h2 className="al-watch__title">{title}</h2>
      <p className="al-watch__lead" role="status" aria-live="polite">
        {said}
      </p>
      {over ? null : (
        <>
          <p className="af-lbl">{origLabel}</p>
          <AlignmentBoxes original={original} gloss={[]} draft={draft} groups={groups} rtl={rtl} highlight={fresh.size ? { keys: fresh, tone: "fresh" } : undefined} onWord={onWord} quietLoose />
          {fresh.size ? <p className="al-watch__fresh">{freshSaid}</p> : null}
        </>
      )}
      <div className="al-watch__ways">
        <Button type="button" size="lg" onClick={onBack}>
          {backLabel}
        </Button>
        {onWrite && !over ? (
          <Button type="button" size="lg" variant="outline" onClick={onWrite}>
            {writeLabel}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

/** «Escribirle a Ana» from watching: a few words that reach her over her boxes. */
export function SaySheet({
  open,
  onOpenChange,
  title,
  hint,
  busy,
  error,
  onSend,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  hint: string;
  busy: boolean;
  error: string;
  onSend: (text: string) => Promise<boolean>;
}) {
  const t = useT();
  const id = useId();
  const [text, setText] = useState("");
  useEffect(() => {
    if (!open) setText("");
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="fix-sheet hint-sheet al-say-sheet" aria-describedby={`${id}-hint`}>
        <header className="fx-head">
          <DialogTitle className="fx-title">{title}</DialogTitle>
        </header>
        <div className="fx-body al-say-sheet__body">
          <p id={`${id}-hint`} className="al-say-sheet__hint">
            {hint}
          </p>
          <label className="al-say-sheet__label" htmlFor={`${id}-text`}>
            {t("al.liveSayLabel")}
          </label>
          <textarea id={`${id}-text`} className="al-say-sheet__text" value={text} onChange={(e) => setText(e.target.value)} rows={3} autoFocus />
          {error ? (
            <p className="af-stale" role="alert">
              {error}
            </p>
          ) : null}
          <div className="al-say-sheet__ways">
            <Button
              type="button"
              size="lg"
              disabled={busy || !text.trim()}
              onClick={() => {
                void onSend(text.trim()).then((ok) => {
                  if (ok) onOpenChange(false);
                });
              }}
            >
              {t("al.liveSaySend")}
            </Button>
            <button type="button" className="af-link" onClick={() => onOpenChange(false)}>
              {t("al.liveSayCancel")}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
