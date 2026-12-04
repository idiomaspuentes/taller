import { useState } from "react";
import { backWord } from "./backWord";
import { Button } from "@/components/ui/button";
import type { ItemTally, RoundSummary } from "../domain/reviewRound";
import { useT } from "../i18n/messages";
import { useSayUntil } from "../useOpenWindow";
import { useDoor43Names } from "../useDoor43Names";

/**
 * How a round of review stands, for any tool that reviews item by item: what is still without agreement (the agenda
 * of a meeting), and closing the step once everything is agreed. It knows nothing of what the items are.
 */
export function RoundPanel(props: {
  summary: RoundSummary;
  /** How to name an item in the list («2:13 · gracia»). */
  labelOf: (itemId: string) => string;
  onJump: (itemId: string) => void;
  /** The step closes here, by consensus (see `closesInItsTool`); otherwise only the standing is shown. */
  closesHere: boolean;
  /** Whether this person may close it: who coordinates or a persona habilitada. Anybody, when it is not said. */
  canClose?: boolean;
  stepDone: boolean;
  /** Closing the round delivered the subtarea too: nothing is left for anybody to do. */
  delivered?: boolean;
  busy: boolean;
  onClose: () => void;
  /** Where to go once the review is closed: there is nothing left to do here. */
  onLeave?: () => void;
  /** The points without agreement are said elsewhere (see `MeetingChip`): only closing is shown here. */
  meetingElsewhere?: boolean;
}) {
  const t = useT();
  const sayUntil = useSayUntil();
  const { summary } = props;
  // Folded: it is the agenda of whoever settles the points, and it stood open, some two hundred pixels of it, over
  // every point of everybody else.
  const [open, setOpen] = useState(false);
  const nameOf = useDoor43Names(summary.meeting.flatMap((item) => item.open));
  if (!summary.items.length) return null;
  // Nothing to say yet (no meeting needed, nothing to close): no empty box taking room.
  const meeting = props.meetingElsewhere ? [] : summary.meeting;
  // Everything agreed but still open to the rest of the team: said without a button, until the date.
  const waiting = !props.stepDone && props.closesHere && summary.allAgreed && Boolean(summary.closesAt);
  if (!props.stepDone && !(summary.complete && props.closesHere) && !waiting && !meeting.length) return null;

  return (
    <section className="round" aria-label={t("round.aria")}>
      {props.stepDone ? (
        props.onLeave ? (
          // Closed, and the tool stayed as it was, its answers still to be touched: the way on is said.
          <div className="round__done round__done--leave">
            <p>{t(props.delivered ? "round.closedDeliveredLong" : "round.closed")}</p>
            <Button type="button" size="lg" variant="outline" onClick={props.onLeave}>
              {backWord(t)}
            </Button>
          </div>
        ) : (
          <p className="round__done">{t("round.closed")}</p>
        )
      ) : summary.complete && props.closesHere ? (
        props.canClose === false ? (
          // Somebody whose answers do not count yet found the one large button of the page offering to end the
          // review of the whole team, before answering anything.
          <p className="round__done">{t("round.allAgreedWait")}</p>
        ) : (
          <div className="round__ready">
            <p>{t("round.allAgreed")}</p>
            <Button type="button" size="lg" disabled={props.busy} onClick={props.onClose} data-guide="round-close">
              {props.busy ? t("round.closing") : t("round.close")}
            </Button>
          </div>
        )
      ) : waiting && summary.closesAt ? (
        <div className="round__ready">
          <p>{sayUntil("round.allAgreedOpen", summary.closesAt)}</p>
        </div>
      ) : null}

      {meeting.length ? (
        <div className="round__meeting">
          <button type="button" className="round__toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {t(summary.meeting.length === 1 ? "round.disputedOne" : "round.disputedMany").replace("{n}", String(summary.meeting.length))}
          </button>
          {open ? (
            <>
              <p className="round__hint">{t("round.meetingHint")}</p>
              <ul className="round__list">
                {summary.meeting.map((item) => (
                  <li key={item.itemId}>
                    <button type="button" className="round__item" onClick={() => props.onJump(item.itemId)}>
                      <span>{props.labelOf(item.itemId)}</span>
                      <span className="round__who">{item.open.map(nameOf).join(", ")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/**
 * The points still without agreement, as a small mark in the row of the point, that opens their list: a band the
 * width of the screen, in the colour of a warning, stood over every point of everybody, about the whole chapter
 * (19 October). The list opens under the row, each point a way to it.
 */
export function MeetingChip(props: { summary: RoundSummary; labelOf: (itemId: string) => string; onJump: (itemId: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { meeting } = props.summary;
  const whoOf = (item: ItemTally) => (item.open.length ? item.open : (item.selections ?? []).flatMap((group) => group.by));
  const nameOf = useDoor43Names(meeting.flatMap(whoOf));
  if (!meeting.length) return null;
  return (
    <>
      <button type="button" className="round-chip" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {t(meeting.length === 1 ? "round.chipOne" : "round.chipMany").replace("{n}", String(meeting.length))}
      </button>
      {open ? (
        <div className="round-chip__list">
          <p className="round__hint">{t("round.meetingHint")}</p>
          <ul className="round__list">
            {meeting.map((item) => (
              <li key={item.itemId}>
                <button
                  type="button"
                  className="round__item"
                  onClick={() => {
                    setOpen(false);
                    props.onJump(item.itemId);
                  }}
                >
                  <span>{props.labelOf(item.itemId)}</span>
                  {/* Who disagrees: an objection, or agreements on different words. */}
                  <span className="round__who">{whoOf(item).map(nameOf).join(", ")}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

/**
 * The team's final decision on one item: shown when it was taken; offered to whoever may confirm (the team's
 * coordinator or a persona habilitada) while the item is in dispute.
 */
export function FinalDecision(props: {
  tally: ItemTally;
  canConfirm: boolean;
  /** The point went to the coordination (see `withCoordination`): it is decided even without objections. */
  atCoordination?: boolean;
  busy: boolean;
  onDecide: (note: string) => void;
}) {
  const t = useT();
  const [note, setNote] = useState("");
  const [writing, setWriting] = useState(false);
  const { tally } = props;
  const nameOf = useDoor43Names([tally.decided?.by]);

  if (tally.decided) {
    return (
      <p className="round__decided">
        {t(tally.decided.inTc ? "round.checkedInTc" : "round.decidedBy").replace("{who}", nameOf(tally.decided.by))}
        {tally.decided.note ? ` ${tally.decided.note}` : ""}
      </p>
    );
  }
  if ((tally.state !== "disputed" && !(props.atCoordination && tally.state === "pending")) || !props.canConfirm) return null;
  if (!writing) {
    return (
      <Button type="button" variant="outline" onClick={() => setWriting(true)}>
        {t("round.decide")}
      </Button>
    );
  }
  return (
    <div className="round__decide">
      <label htmlFor="round-note" className="af-lbl">
        {t("round.whatAgreed")}
      </label>
      <textarea id="round-note" className="af-textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="round__hint">{t("round.decideHint")}</p>
      <div className="af-buttons">
        <Button type="button" disabled={props.busy || !note.trim()} onClick={() => props.onDecide(note.trim())}>
          {props.busy ? t("af.saving") : t("round.saveDecision")}
        </Button>
        <Button type="button" variant="secondary" onClick={() => setWriting(false)}>
          {t("af.cancel")}
        </Button>
      </div>
    </div>
  );
}
