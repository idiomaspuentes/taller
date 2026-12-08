import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "../i18n/messages";
import type { LinkChange } from "../domain/alignmentTalk";

/**
 * A disagreement about the alignment of a verse, talked over in the verse (boceto v2, screen 9): what was suggested,
 * said in words (only what changes), what was said, and the answers of whoever it waits on. Whoever aligned the verse
 * decides first; then whoever comes next; past its time, whoever coordinates too. No votes and no other subtarea.
 */
export type TalkRole = "aligner" | "proposer" | "other";

export function TalkInVerse({
  refLabel,
  kind,
  who,
  aligner,
  role,
  waitsOnMe,
  changes,
  messages,
  firstName,
  late,
  mine,
  busy,
  error,
  onAnswer,
}: {
  refLabel: string;
  /** `proposal`: another alignment («Creo que va de otra manera»); `objection`: a doubt. */
  kind: "proposal" | "objection";
  /** Who suggested it, as the team calls them. */
  who: string;
  /** Who aligned the verse, by name; empty when it came aligned. */
  aligner: string;
  role: TalkRole;
  /** It waits on this person now: their answers are shown. */
  waitsOnMe: boolean;
  changes: LinkChange[];
  messages: { who: string; initials: string; note: string; key: string }[];
  /** Whoever aligned it has not answered yet: they decide first. */
  firstName?: string;
  late: boolean;
  /** This person's side, when they took one. */
  mine?: "theirs" | "current";
  busy: boolean;
  error: string;
  onAnswer: (status: "approved" | "rejected" | "revise", note?: string) => void;
}) {
  const t = useT();
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState("");
  const fill = (key: Parameters<typeof t>[0], values: Record<string, string> = {}) => Object.entries({ ref: refLabel, who, aligner, ...values }).reduce((s, [k, v]) => s.split(`{${k}}`).join(v), t(key));

  const doubt = kind === "objection";
  const title =
    role === "proposer"
      ? fill(doubt ? "al.talkDoubtMine" : "al.talkAskMine")
      : role === "aligner"
        ? fill(doubt ? "al.talkDoubtAligner" : "al.talkAskAligner")
        : aligner
          ? fill(doubt ? "al.talkDoubtOther" : "al.talkAskOther")
          : fill(doubt ? "al.talkDoubtAnon" : "al.talkAskAnon");
  const link = (word: string, orig: string) => (orig ? fill("al.talkWith", { word, orig }) : fill("al.talkWithout", { word }));

  // The answers of the person it waits on: with what was suggested, filled; with the verse as it is, outlined.
  const yes =
    role === "aligner" ? (doubt ? fill("al.talkChangeIt") : fill("al.talkAgreeWith")) : doubt ? fill("al.talkSameAs") : fill("al.talkAgreeWithPlain");
  const keep = role === "other" && aligner ? fill("al.talkAgreeWithPlain", { who: aligner }) : t("al.talkKeep");
  const writeTo = role === "proposer" ? (aligner ? fill("al.talkWriteTo", { who: aligner }) : t("al.talkWrite")) : fill("al.talkWriteTo");

  return (
    <section className="al-tv" aria-label={title}>
      <h2 className="al-ask al-tv__title">{title}</h2>

      {!doubt && changes.length ? (
        <div className="al-tv__compare">
          <div className="al-tv__row">
            <p className="af-lbl">{t("al.talkNow")}</p>
            {changes.map((c, i) => (
              <p key={`n${i}`} className="al-tv__link">
                {link(c.word, c.was)}
              </p>
            ))}
          </div>
          <div className="al-tv__row al-tv__row--theirs">
            <p className="af-lbl">{role === "proposer" ? t("al.talkMineSuggest") : fill("al.talkTheirs")}</p>
            {changes.map((c, i) => (
              <p key={`t${i}`} className="al-tv__link">
                <ins>{link(c.word, c.now)}</ins>
              </p>
            ))}
          </div>
        </div>
      ) : null}

      {messages.length ? (
        <ul className="al-tv__said" aria-label={t("al.talkSaid")}>
          {messages.map((m) => (
            <li key={m.key} className="al-tv__msg">
              <span className="al-tv__av" aria-hidden>
                {m.initials}
              </span>
              <p>
                <b>{m.who}</b> {m.note}
              </p>
            </li>
          ))}
        </ul>
      ) : null}

      <p className="al-tv__state" role="status">
        {mine ? (mine === "theirs" && role !== "proposer" ? fill(doubt ? "al.talkYouSame" : "al.talkYouTheirs") : role === "proposer" && mine === "theirs" ? null : t("al.talkYouKeep")) : null}{" "}
        {firstName ? (role === "aligner" ? t("al.talkFirstYou") : fill("al.talkFirst", { first: firstName })) : t("al.talkNext")}
        {late ? ` ${t("al.talkLate")}` : ""}
      </p>

      {writing ? (
        <div className="al-tv__write">
          <label className="af-field">
            <span>{t("al.talkWriteLabel")}</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} autoFocus />
          </label>
          <Button
            type="button"
            size="lg"
            disabled={busy || !text.trim()}
            onClick={() => {
              onAnswer("revise", text.trim());
              setText("");
              setWriting(false);
            }}
          >
            {busy ? t("af.saving") : t("al.talkSend")}
          </Button>
          <button type="button" className="af-link al-tv__back" onClick={() => setWriting(false)}>
            {t("al.cancel")}
          </button>
        </div>
      ) : (
        <div className="al-tv__answers">
          {waitsOnMe ? (
            <>
              <Button type="button" size="lg" data-kind="save" disabled={busy} onClick={() => onAnswer("approved")}>
                {role === "aligner" && !doubt ? <Check size={16} aria-hidden /> : null} {yes}
              </Button>
              <Button type="button" size="lg" variant="outline" disabled={busy} onClick={() => onAnswer("rejected")}>
                {keep}
              </Button>
            </>
          ) : role === "proposer" && mine !== "current" ? (
            // Whoever suggested it may take it back: it stays as it is.
            <Button type="button" size="lg" variant="outline" disabled={busy} onClick={() => onAnswer("rejected")}>
              {t("al.talkKeep")}
            </Button>
          ) : null}
          <button type="button" className="af-link al-tv__write-go" disabled={busy} onClick={() => setWriting(true)}>
            {writeTo}
          </button>
        </div>
      )}

      {error ? (
        <p className="ws-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
