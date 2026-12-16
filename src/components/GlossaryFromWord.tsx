import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { GtSession } from "../dcs/auth";
import { saveGlossaryEntry } from "../dcs/glossaryStore";
import { BootstrapError } from "../dcs/repoFile";
import type { GlossaryEntry } from "../domain/glossary";
import { draftPieces, entryFromDraft, formsFrom, renderingFrom, touchPiece, type GlossaryTarget, type PieceRange } from "../domain/glossaryFromDraft";
import { useT } from "../i18n/messages";
import { glossaryEntrySaved } from "../useGlossary";

/**
 * The glossary in the help of a touched word (Abel, 1 December: «la forma de agregar de Servos»): what was decided for
 * it, or a way to add it. Adding asks one thing, how the word is translated, and the answer is touched in the person's
 * own draft of the verse; the keyboard is the last resort. What is saved is the glossary's own entry, as a proposal.
 */

type Word = Extract<GlossaryTarget, { kind: "word" }>;

/** The heading of what took the help's place: the focus goes to it, as the button that opened it is gone. */
function useTakesFocus() {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    ref.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return ref;
}

/** The decision as it is said beside a verse: «gates» → «puertas». */
function useLine() {
  const t = useT();
  return (english: string, rendering: string) => t("gl.at").replace("{english}", english).replace("{rendering}", rendering);
}

/** The part «Glosario» of the help of a word: what is decided, or that nothing is yet; and the way to add or change it. */
export function GlossaryPart({ target, onAdd }: { target: GlossaryTarget; onAdd: () => void }) {
  const t = useT();
  const line = useLine();
  if (target.kind === "little") return null;
  let body;
  if (target.kind === "unaligned") body = <p className="gw-none">{t("gl.wordNotAligned")}</p>;
  else if (target.existing?.rendering.trim()) {
    const entry = target.existing;
    body = (
      <>
        <p className="gw-line">
          <span>{line(target.english, entry.rendering)}</span> <span className="gw-status">{t(entry.status === "agreed" ? "gl.agreed" : "gl.proposal")}</span>
        </p>
        <Button type="button" variant="outline" className="gw-add" onClick={onAdd}>
          {t(entry.status === "agreed" ? "gl.proposeChange" : "gl.changeProposal")}
        </Button>
      </>
    );
  } else {
    // Another English word over the same word of the original may have its decision («gate»): said, as «Fíjese en
    // esto» says it, and this word can still have its own.
    body = (
      <>
        {target.other ? (
          <p className="gw-line">{t("gl.atFor").replace("{line}", line(target.english, target.other.rendering)).replace("{term}", target.other.english[0] ?? target.other.lemma)}</p>
        ) : (
          <p className="gw-none">{t("gl.notInYet")}</p>
        )}
        <Button type="button" variant="outline" className="gw-add" onClick={onAdd}>
          {t("gl.add")}
        </Button>
      </>
    );
  }
  return (
    <div className="sp-card__part gw-part">
      <p className="sp-tag">{t("gl.title")}</p>
      {body}
    </div>
  );
}

/** Where the entry goes, and who saves it. */
export type GlossaryPlace = { session: GtSession; owner: string; lang: string; entries: GlossaryEntry[] };

export type GlossarySaved = { entry: GlossaryEntry; proposed: boolean };

/**
 * «¿Cómo se traduce «gates»?»: the person's draft of the verse in pieces to touch (the first and the last, for several
 * words), a field to write it as the last resort, and what is not needed folded away. «Quedó en el glosario» is said
 * only once Door43 kept it.
 */
export function GlossaryAsk({
  target,
  original,
  draft,
  fromReader = false,
  example,
  place,
  onBack,
  onSaved,
}: {
  target: Word;
  /** The word(s) of the original, as the original writes them. */
  original: string;
  /** What the person wrote in this verse: its words are what is touched. */
  draft: string;
  fromReader?: boolean;
  /** Where the word was found, kept with a new entry: «NEH 2:3». */
  example: string;
  place: GlossaryPlace;
  onBack: () => void;
  onSaved: (saved: GlossarySaved) => void;
}) {
  const t = useT();
  const line = useLine();
  const heading = useTakesFocus();
  const before = target.existing;
  const pieces = useMemo(() => draftPieces(draft), [draft]);
  const [range, setRange] = useState<PieceRange | null>(null);
  // Without a draft of the verse there is nothing to touch: the field is there from the start.
  const [typed, setTyped] = useState<string | null>(pieces.length ? null : "");
  const [others, setOthers] = useState(before?.alternatives.join("; ") ?? "");
  // Whether the person wrote in the field of the other forms: if not, the entry keeps the ones it has.
  const [othersTouched, setOthersTouched] = useState(false);
  // More English words may lead to another entry: its other forms are the ones shown, until the person writes.
  useEffect(() => {
    if (!othersTouched) setOthers(before?.alternatives.join("; ") ?? "");
  }, [before?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState("");
  // The draft changed while the question is open (the box beside it): its words are read again.
  useEffect(() => setRange(null), [draft]);
  const rendering = (typed ?? renderingFrom(draft, pieces, range)).trim();
  // The other forms as they were, unless the field was touched: an alternative may carry its own comma («rescatar: liberación, física»).
  const alternatives = othersTouched ? formsFrom(others) : undefined;
  const changed = !before || rendering !== before.rendering.trim() || alternatives !== undefined || Boolean(note.trim());

  async function save() {
    if (!rendering || saving) return;
    setSaving(true);
    setFailed("");
    try {
      const { entry } = entryFromDraft({ entries: place.entries, target, rendering, alternatives, note, example });
      const result = await saveGlossaryEntry({ session: place.session, owner: place.owner, lang: place.lang, entry, before, reason: note.trim() || undefined });
      // A change to an agreed decision waits in a proposal: the glossary everyone reads still says the agreed one.
      if (result.status === "saved") glossaryEntrySaved(place.session, place.owner, place.lang, entry);
      onSaved({ entry, proposed: result.status === "proposed" });
    } catch (err) {
      // The glossary of the language does not exist yet, and this account cannot make it.
      setFailed(err instanceof BootstrapError && err.step === "repo" && (err.status === 401 || err.status === 403) ? t("gl.cannotCreate") : t("gl.saveFailed"));
      setSaving(false);
    }
  }

  return (
    <div className="gw-ask">
      <p className="gw-q" ref={heading} tabIndex={-1}>
        <span>{t("gl.askHow").replace("{w}", target.english)}</span>
        {original ? (
          <bdi className="sp-heb" lang="hbo" dir="rtl">
            {original}
          </bdi>
        ) : null}
      </p>
      {before?.rendering.trim() ? (
        <p className="gw-line">
          <span>{line(target.english, before.rendering)}</span> <span className="gw-status">{t(before.status === "agreed" ? "gl.agreed" : "gl.proposal")}</span>
        </p>
      ) : null}
      {before?.status === "agreed" ? <p className="gw-hint">{t("gl.agreedHint")}</p> : null}

      <div className="gw-group">
        {pieces.length ? (
          <>
            <p className="gw-hint">{t("gl.askTap")}</p>
            <div className="gw-pieces" role="group" aria-label={t("gl.askTap")}>
              {pieces.map((piece, index) => {
                const inside = typed === null && range !== null && index >= range.from && index <= range.to;
                return (
                  <button
                    key={`${index}-${piece.text}`}
                    type="button"
                    className="gw-piece"
                    aria-pressed={inside}
                    data-edge={inside && (index === range!.from || index === range!.to) ? "true" : undefined}
                    onClick={() => {
                      setTyped(null);
                      setRange((now) => touchPiece(now, index));
                    }}
                  >
                    {piece.text}
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          !fromReader && <p className="gw-hint">{t("gl.askNoDraft")}</p>
        )}
        {!fromReader && <p className="gw-hint">{t("gl.askMore")}</p>}
        {typed === null ? (
          <button type="button" className="pe-link gw-type" onClick={() => setTyped(rendering)}>
            {t("gl.askType")}
          </button>
        ) : (
          <label className="gw-field">
            <span className="gw-label">{t("gl.askType")}</span>
            <input className="gw-input" value={typed} autoFocus={pieces.length > 0} onChange={(e) => setTyped(e.target.value)} />
          </label>
        )}
      </div>

      <details className="gw-more">
        <summary>{t("gl.more")}</summary>
        <label className="gw-field">
          <span className="gw-label">{t("gl.fAlternatives")}</span>
          <input className="gw-input" value={others} onChange={(e) => {
              setOthers(e.target.value);
              setOthersTouched(true);
            }} />
          <span className="gw-hint">{t("gl.fAlternativesHint")}</span>
        </label>
        <label className="gw-field">
          <span className="gw-label">{t("gl.fNote")}</span>
          <textarea className="gw-input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </details>

      {/* What happens on saving and the one button: at the foot, in view on a phone even with the draft's words above. */}
      <div className="gw-foot">
        {rendering ? (
          <p className="gw-what">
            <b>{line(target.english, rendering)}</b> {before?.status === "agreed" ? "" : t("gl.askWhat").replace("{w}", target.english)}
          </p>
        ) : null}
        {failed ? (
          <p className="gw-failed" role="alert">
            {failed}
          </p>
        ) : null}
        <Button type="button" className="gw-save" disabled={!rendering || !changed || saving} onClick={() => void save()}>
          {saving ? t("af.saving") : failed ? t("gl.tryAgain") : rendering ? t("gl.saveHere") : t("gl.askWait")}
        </Button>
        <button type="button" className="pe-link gw-back" disabled={saving} onClick={onBack}>
          {t("gl.backToWord")}
        </button>
      </div>
    </div>
  );
}

/** Kept: the decision as everyone will see it, and the way back to the draft. */
export function GlossaryDone({ saved, english, onDraft, onChange }: { saved: GlossarySaved; english: string; onDraft: () => void; onChange: () => void }) {
  const t = useT();
  const line = useLine();
  const heading = useTakesFocus();
  return (
    <div className="gw-ask gw-done" role="status">
      <p className="gw-q" ref={heading} tabIndex={-1}>{t(saved.proposed ? "gl.proposedTitle" : "gl.savedTitle")}</p>
      <p className="gw-line">{line(english, saved.entry.rendering)}</p>
      <p className="gw-hint">{saved.proposed ? t("gl.proposedHint").replace("{pending}", t("gl.viewPending")) : t("gl.savedHint").replace("{mind}", t("sa.mind")).replace("{w}", english)}</p>
      <div className="gw-foot">
        <Button type="button" className="gw-save" onClick={onDraft}>
          {t("gl.backToDraft")}
        </Button>
        <button type="button" className="pe-link gw-back" onClick={onChange}>
          {t("gl.changeRendering")}
        </button>
      </div>
    </div>
  );
}
