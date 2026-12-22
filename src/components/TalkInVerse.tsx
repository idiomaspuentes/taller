import { useEffect, useId, useRef, useState } from "react";
import { CommentHeader } from "./NoteReviewThread";
import { Check, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "../i18n/messages";
import type { LinkChange } from "../domain/alignmentTalk";

/**
 * A disagreement about the alignment of a verse, talked over in the verse (boceto v2, screen 9): what was suggested,
 * said in words (only what changes), what was said, and the answers of whoever it waits on. Whoever aligned the verse
 * decides first; then whoever comes next; past its time, whoever coordinates too. No votes and no other subtarea.
 */
export type TalkRole = "aligner" | "proposer" | "other";

/** How many changes are listed before the rest is folded: a whole verse moved listed every word twice. */
const FOLD_AFTER = 5;

type TeamMessage = { who: string; at: string; note: string; key: string; label?: string; stance?: string };

export function TeamMessages({ messages, label }: { messages: TeamMessage[]; label: string }) {
  return (
    <ul className="al-tv__said rv-comments" aria-label={label}>
      {messages.map((m) => (
        <li key={m.key} className="al-tv__msg rv-comment review-card">
          <CommentHeader author={m.who} at={m.at}>{m.label && <span className="review-label">{m.label}</span>}</CommentHeader>
          {m.stance && m.note && <p className="rv-comment__lead">{m.stance}</p>}
          <p className="rv-comment__text">{m.note || m.stance}</p>
        </li>
      ))}
    </ul>
  );
}

export function TalkInVerse({
  refLabel,
  kind,
  who,
  aligner,
  role,
  discussionOnly,
  commentDisabled,
  blockVotes,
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
  discussionOnly?: boolean;
  commentDisabled?: boolean;
  blockVotes?: boolean;
  waitsOnMe: boolean;
  changes: LinkChange[];
  messages: TeamMessage[];
  /** Whoever aligned it has not answered yet: they decide first. */
  firstName?: string;
  late: boolean;
  /** This person's side, when they took one. */
  mine?: "theirs" | "current";
  busy: boolean;
  error: string;
  /** Resolves true once saved: a message is cleared only then, so a bad connection never loses what was written. */
  onAnswer: (status: "approved" | "rejected" | "revise", note?: string) => Promise<boolean>;
}) {
  const t = useT();
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState("");
  /** A suggestion that changes the whole verse is folded after a few changes (#282). */
  const [allChanges, setAllChanges] = useState(false);
  const titleId = useId();
  const writeGo = useRef<HTMLButtonElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (writing) composer.current?.closest(".al-tv__write")?.scrollIntoView({ block: "nearest" });
  }, [writing]);
  const wasWriting = useRef(false);
  // Back from writing (sent or cancelled), the focus returns to where it was, not to the top of the page.
  // Waits for the save to end too: a disabled button does not take the focus.
  useEffect(() => {
    if (writing) {
      wasWriting.current = true;
      return;
    }
    if (wasWriting.current && !busy) {
      wasWriting.current = false;
      writeGo.current?.focus();
    }
  }, [writing, busy]);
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
  // Whose turn it is, said to this person: their own side first, then who decides (themselves, when it waits on them).
  const side = mine ? (mine === "theirs" ? (role === "proposer" ? "" : fill(doubt ? "al.talkYouSame" : "al.talkYouTheirs")) : t("al.talkYouKeep")) : "";
  const turn =
    firstName && role === "aligner" ? t("al.talkFirstYou") : waitsOnMe ? t("al.talkYourTurn") : firstName && !late ? fill("al.talkFirst", { first: firstName }) : t("al.talkNext");
  const shown = allChanges ? changes : changes.slice(0, FOLD_AFTER);
  const writeTo = role === "proposer" ? (aligner ? fill("al.talkWriteTo", { who: aligner }) : t("al.talkWrite")) : fill("al.talkWriteTo");

  return (
    <section className="al-tv" aria-labelledby={titleId}>
      <div className="al-tv__head">
        <h2 id={titleId} className="al-ask al-tv__title">
          {discussionOnly ? t("av.conversation") : title}
        </h2>
        {discussionOnly && !writing && (
          <button type="button" className="ao-comment" ref={writeGo} disabled={busy || commentDisabled} onClick={() => setWriting(true)}>
            <MessageSquare size={18} aria-hidden />{t("ao.comment")}
          </button>
        )}
      </div>

      {!discussionOnly && !doubt && changes.length ? (
        <div className="al-tv__compare">
          <div className="al-tv__row">
            <p className="al-tv__lbl">{t("al.talkNow")}</p>
            {shown.map((c, i) => (
              <p key={`n${i}`} className="al-tv__link">
                {link(c.word, c.was)}
              </p>
            ))}
          </div>
          <div className="al-tv__row al-tv__row--theirs">
            <p className="al-tv__lbl">{role === "proposer" ? t("al.talkMineSuggest") : fill("al.talkTheirs")}</p>
            {shown.map((c, i) => (
              <p key={`t${i}`} className="al-tv__link">
                <ins>{link(c.word, c.now)}</ins>
              </p>
            ))}
          </div>
          {changes.length > FOLD_AFTER ? (
            <button type="button" className="af-link al-tv__more" aria-expanded={allChanges} onClick={() => setAllChanges(!allChanges)}>
              {allChanges ? t("al.talkFewer") : t("al.talkAllChanges").replace("{n}", String(changes.length))}
            </button>
          ) : null}
        </div>
      ) : null}

      {messages.length ? (
        <TeamMessages messages={messages} label={t("al.talkSaid")} />
      ) : null}

      <p hidden={discussionOnly} className="al-tv__state" role="status">
        {[side, <strong key="turn">{turn}</strong>, late ? t("al.talkLate") : ""].filter(Boolean).flatMap((part, i) => (i ? [" ", part] : [part]))}
      </p>

      {writing ? (
        <div className="al-tv__write">
          <label className="af-field">
            <span>{t("al.talkWriteLabel")}</span>
            <textarea disabled={busy} ref={composer} value={text} onChange={(e) => setText(e.target.value)} rows={3} autoFocus />
          </label>
          <Button
            type="button"
            size="lg"
            disabled={busy || !text.trim()}
            onClick={() => {
              void onAnswer("revise", text.trim()).then((saved) => {
                if (!saved) return;
                setText("");
                setWriting(false);
              });
            }}
          >
            {busy ? t("af.saving") : t("al.talkSend")}
          </Button>
          <button type="button" className="af-link al-tv__back" disabled={busy} onClick={() => setWriting(false)}>
            {t("al.cancel")}
          </button>
        </div>
      ) : discussionOnly ? null : (
        <div className="al-tv__answers">
          {waitsOnMe ? (
            <>
              <Button type="button" size="lg" data-kind="save" disabled={busy || blockVotes} onClick={() => void onAnswer("approved")}>
                {role === "aligner" && !doubt ? <Check size={16} aria-hidden /> : null} {yes}
              </Button>
              <Button type="button" size="lg" variant="outline" disabled={busy || blockVotes} onClick={() => void onAnswer("rejected")}>
                {keep}
              </Button>
            </>
          ) : role === "proposer" && mine !== "current" ? (
            // Whoever suggested it may take it back: it stays as it is.
            <Button type="button" size="lg" variant="outline" disabled={busy || blockVotes} onClick={() => void onAnswer("rejected")}>
              {t("al.talkKeep")}
            </Button>
          ) : null}
          <button ref={writeGo} type="button" className="af-link al-tv__write-go" disabled={busy} onClick={() => setWriting(true)}>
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
