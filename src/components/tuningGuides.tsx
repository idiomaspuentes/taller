import { useEffect, useState } from "react";
import type { GuideStep } from "../domain/guide";
import { GuideScreen, guideSeen, markGuideSeen, useGuideOpener, useGuideRun } from "../guide";
import { useT, type MessageKey } from "../i18n/messages";
import { ALIGN_GUIDE_CLOSED, alignGuideMemory, alignGuideOpensByItself } from "../domain/alignGuide";
import { AlignGuideSheet, type AlignGuideView } from "./AlignGuideSheet";

/**
 * The guides of the tuning tools, as walks through the first piece of work (see `domain/guide.ts`): each step shows
 * one thing, says what to do in a sentence, and waits for it to be done. What has not had its turn is not on screen
 * yet (`hide`). The cases the first piece does not have (somebody answered before, a point the team closed, closing
 * the review) are said on their own the first time they come. Designed with Abel on 9 November, from the page
 * «Guía de afinación paso a paso».
 */

/** Where a point of tuning stands, as `AfinacionView` has it. */
export type TuningState = {
  kind: "notas" | "palabras";
  /** The step of the point on screen: 1 Estudiar, 2 Marcar, 3 Decidir, each with its own walk; 0 an answer just saved. */
  phase: 0 | 1 | 2 | 3;
  /** The language of the original, in a sentence: «hebreo». */
  orig: string;
  res: "TPL" | "TPS";
  /** What the point is a case of («Nombres»), for notes. */
  name: string;
  /** Another text to read the point in («ULT»), when there is one. */
  tab?: string;
  hasHelp: boolean;
  studied: boolean;
  /** «No, es otra cosa» was touched: the box to say what one sees is open. */
  doubting: boolean;
  marked: boolean;
  confirmed: boolean;
  /** Nothing of the translation renders it: there is no «Sí, está bien». */
  needsWords: boolean;
  /** The box of a proposal or an observation is open. */
  pending: string | null;
  /** This person's answer is on the point (and is not being changed). */
  answered: boolean;
  /** How the key word reads elsewhere is listed. */
  elsewhere: boolean;
  /** Somebody else had marked the words: the point opened at the question. */
  othersChose: boolean;
  /** Somebody of the team has answered the point: their messages are on screen. */
  others: boolean;
};

/**
 * A walk's step: one key per stage, so each stage's walk is seen as a whole. Asked for only («Muéstreme cómo» in the
 * window that opens the stage, or «Guía»): nothing comes by itself to the tuning team (11 November).
 */
const walkStep = (kind: TuningState["kind"], phase: number, id: string, rest: Omit<GuideStep, "id" | "seenKey" | "flow">): GuideStep => ({ id, seenKey: `flow:afinar-${kind}-${phase}`, flow: true, manual: true, ...rest });

export function TuningGuide({ ready, state: s }: { ready: boolean; state: TuningState }) {
  const t = useT();
  const fill = (key: MessageKey, values: Record<string, string>) => Object.entries(values).reduce((text, [name, value]) => text.split(`{${name}}`).join(value), t(key));
  const notes = s.kind === "notas";
  // Over every step: the round of the team, which is not the work of the step.
  const round = ["af-round"];
  const study = s.studied;
  const answer = s.doubting
    ? { kind: "do" as const, target: "af-doubt", text: fill("guide.afDoubt", { button: t("af.doubtContinue") }) }
    : { kind: "tap" as const, target: "af-answer", text: notes ? fill("guide.afN5", { name: s.name }) : fill("guide.afW5", { button: t("af.studyYesTerm") }) };
  const decide =
    s.pending === "revise"
      ? { kind: "do" as const, target: "af-why", text: fill("guide.afPropose", { button: t("af.sendToTeam") }) }
      : s.pending
        ? { kind: "do" as const, target: "af-why", text: fill("guide.afObserve", { button: t("af.sendToTeam") }) }
        : s.needsWords
          ? { kind: "tap" as const, target: "af-answer-final", text: fill("guide.afDecideMissing", { revise: t("af.proposeWords"), obs: t("af.commentTeam") }) }
          : {
              kind: "tap" as const,
              target: "af-answer-final",
              text: fill(notes ? (s.res === "TPS" ? "guide.afDecideTps" : "guide.afDecideTpl") : s.elsewhere ? "guide.afDecideW" : "guide.afDecideWFirst", { yes: t("af.yesFine"), orig: s.orig }),
              sub: fill("guide.afDecideSub", { no: t("af.notQuite") }),
            };
  const k = s.kind;
  // Each walk shows every button of its step, one by one, in the order they are met: where the point is, what is
  // read, what can be looked at, the way back, and the way on (Abel, 11 November: «que te muestre qué hace cada
  // botón»). What has not had its turn is hidden.
  const stage: GuideStep[] =
    s.phase === 1
      ? [
          // Estudiar
          walkStep(k, 1, "where", { target: "af-where", text: t(notes ? "guide.afWhere" : "guide.afWhereW"), done: study, hide: [...round, "af-title", "af-ref", "af-help", "af-more", "af-answer"] }),
          walkStep(k, 1, "ref", { target: "af-ref", text: fill(notes ? "guide.afN2" : "guide.afW2", { orig: s.orig }), sub: fill("guide.afWordsSub", { orig: s.orig }), done: study, hide: [...round, "af-help", "af-more", "af-answer"] }),
          walkStep(k, 1, "help", { target: "af-help", text: t(notes ? "guide.afN4" : "guide.afW4"), ok: t(notes ? "guide.readNote" : "guide.readArticle"), when: s.hasHelp, done: study, hide: [...round, "af-more", "af-answer"] }),
          walkStep(k, 1, "more", { target: "af-more", text: t("guide.afMore"), done: study, hide: [...round, "af-answer"] }),
          walkStep(k, 1, "answer", { ...answer, done: study, hide: round }),
        ]
      : s.phase === 2
        ? [
            // Marcar
            walkStep(k, 2, "seek", { target: "af-seek", text: fill("guide.afSeek", { res: s.res }), done: s.confirmed, hide: [...round, "af-words", "af-more", "af-back", "af-confirm"] }),
            walkStep(k, 2, "back", { target: "af-back", text: t("guide.afBackStudy"), done: s.confirmed, hide: [...round, "af-more", "af-confirm"] }),
            // One step of work, in two shapes: the screen stays free while words are marked, and once there is one, the
            // line says how to go on. As a step to touch, «¿Están todas?» held the words, and no second word could be marked.
            s.marked
              ? walkStep(k, 2, "mark", { kind: "do", target: "af-words", text: fill("guide.afConfirm", { button: t("af.confirmWords") }), sub: fill("guide.afConfirmSub", { res: s.res, none: fill("af.notThere", { res: s.res }) }), done: s.confirmed, hide: round })
              : walkStep(k, 2, "mark", { kind: "do", target: "af-words", text: fill(notes ? "guide.afMark" : "guide.afMarkW", { res: s.res }), sub: t("guide.afMarkSub"), done: s.confirmed, hide: round }),
          ]
        : s.phase === 3
          ? [
              // Decidir
              notes
                ? walkStep(k, 3, "compare", { target: "af-recap", text: t("guide.afCompare"), when: !s.needsWords, done: s.answered, hide: [...round, "af-more", "af-question", "af-answer-final"] })
                : walkStep(k, 3, "compare", { target: "af-elsewhere", text: t("guide.afElsewhere"), when: s.elsewhere, done: s.answered, hide: [...round, "af-more", "af-question", "af-answer-final", "af-recap"] }),
              walkStep(k, 3, "back", { target: "af-change", text: t("guide.afBackMark"), when: !s.needsWords, done: s.answered, hide: [...round, "af-thread", "af-answer-final"] }),
              walkStep(k, 3, "thread", { target: "af-thread", text: t("guide.afThread"), when: s.others, done: s.answered, hide: [...round, "af-answer-final"] }),
              walkStep(k, 3, "decide", { ...decide, until: ["af:answered"], done: s.answered, hide: round }),
            ]
          : [];
  const steps: GuideStep[] = [
    ...stage,
    // An answer is said kept, with the way on and the way to change it: in every list, since the screen leaves the step.
    walkStep(k, 3, "saved", { target: "af-saved-now", text: fill("guide.afSaved", { next: t(notes ? "af.nextNote" : "af.nextTerm"), change: t("af.changeMine") }), after: ["af:answered"] }),
    // The cases that come later: with «Guía», when they are on screen.
    { id: "others-chose", seenKey: "afinar:others-chose", manual: true, target: "af-change", text: fill("guide.afOthersChose", { button: t("af.changeTheWords") }), when: s.othersChose && s.confirmed && !s.answered },
    { id: "second", seenKey: "afinar:second", manual: true, target: "af-second", text: fill("guide.afSecond", { same: t("af.second") }) },
    { id: "alike", seenKey: "afinar:alike", manual: true, target: "af-alike", text: t("guide.afAlike") },
    { id: "closed", seenKey: "afinar:closed", manual: true, target: "af-closed", text: fill("guide.afClosed", { button: t("af.reopen") }) },
    { id: "round-close", seenKey: "afinar:round-close", manual: true, target: "round-close", text: fill("guide.afRoundClose", { button: t("round.close") }) },
  ];
  return <GuideScreen steps={steps} ready={ready} />;
}

/** Where the verse in hand stands, as `AlineacionView` has it. */
export type AligningState = {
  mode: "alinear" | "revisar";
  res: "TPL" | "TPS";
  /** What the original is called («Hebreo»). */
  orig: string;
  /** The original reads right to left (Hebrew): the guide's example is Hebrew too. */
  originalRtl: boolean;
  /**
   * What is on screen now, for the two buttons still pointed at in «Alinear» («Corregir o comentar» comes with a verse
   * taken, «Terminar el paso» with everything aligned): when it changes, the guide looks for them again.
   */
  onScreen?: string;
  /** «Empezar sin guía» for this task, when the tool was opened for one: the guide waits for «Guía». */
  quietKey?: string;
  /** What this step is for is said first, the first time (`GuidePurpose`): its key, and the key of its older card. */
  purposeKey?: string;
  purposeLegacyKey?: string;
  /** The verse is marked finished: in a review, it can be answered. */
  ready: boolean;
  answered: boolean;
  proposing: boolean;
  objecting: boolean;
  /** How many agree make a verse reviewed. */
  minAgree: number;
  /** The shared step answers with «Sí, está bien» / «No del todo…», not the three answers of a review. */
  twoAnswers?: boolean;
  reviewPage?: boolean;
};

export function AligningGuide({ ready, state: s }: { ready: boolean; state: AligningState }) {
  const t = useT();
  const fill = (key: MessageKey, values: Record<string, string>) => Object.entries(values).reduce((text, [name, value]) => text.split(`{${name}}`).join(value), t(key));
  const step = (id: string, rest: Omit<GuideStep, "id" | "seenKey" | "flow">): GuideStep => ({ id, seenKey: `flow:alinear-${s.mode}`, flow: true, ...rest });
  if (s.mode === "alinear") return <AligningIndex ready={ready} state={s} />;
  const answer = s.reviewPage
    ? { kind: "tap" as const, target: "al-yes", text: fill("guide.alAgree", { yes: t("rv.approved") }), sub: fill("guide.alAgreeTwoSub", { no: t("rv.notQuite") }) }
    : s.proposing
    ? { kind: "do" as const, target: "al-actionbar", text: fill("guide.alPropose", { button: t("al.sendProposal") }) }
    : s.objecting
      ? { kind: "do" as const, target: "al-actionbar", text: fill("guide.alObject", { button: t("al.sendObjection") }) }
      : s.twoAnswers
        ? { kind: "tap" as const, target: "al-actionbar", text: fill("guide.alAgree", { yes: t("af.yesFine") }), sub: fill("guide.alAgreeTwoSub", { no: t("af.notQuite") }) }
        : { kind: "tap" as const, target: "al-actionbar", text: fill("guide.alAgree", { yes: t("rv.approved") }), sub: fill("guide.alAgreeSub", { revise: t("rv.revise"), object: t("rv.rejected") }) };
  const steps: GuideStep[] = [
    step("read", { target: "al-read", text: s.reviewPage ? t("ar.reviewHint") : fill("guide.alRead", { orig: s.orig, res: s.res }), done: s.answered, hide: ["al-question", "al-actionbar", "al-verses", "al-round"] }),
    step("question", { target: s.reviewPage ? "al-comment" : "al-question", text: t(s.reviewPage ? "al.question" : "guide.alQuestion"), done: s.answered, hide: ["al-actionbar", "al-verses", "al-round"] }),
    step("answer", { ...answer, until: ["al:answered"], done: s.answered, hide: ["al-verses", "al-round"] }),
    // How a verse comes to be reviewed, said once it has an answer: the panel of the round has nothing to say yet.
    step("next", { target: "al-verses", text: fill("guide.alAnswered", { n: String(s.minAgree) }), after: ["al:answered"] }),
    { id: "not-marked", seenKey: "revisar:not-marked", target: "al-not-marked", text: fill("guide.alNotMarked", { button: t("al.continue") }) },
    { id: "own", seenKey: "revisar:own", target: "al-own", text: t("guide.alOwn") },
    { id: "tell", seenKey: "revisar:tell", target: "al-tell", text: t("guide.alTell") },
    { id: "round-close", seenKey: "afinar:round-close", target: "round-close", text: fill("guide.afRoundClose", { button: t("round.close") }) },
  ];
  return <GuideScreen steps={steps} ready={ready && s.ready} />;
}

/**
 * «Alinear» is taught by an index of animated guides (see `domain/alignGuide.ts`), not by a walk over the verse: it
 * opens by itself the first time, at its first guide, and «Guía» opens the index. Two buttons the guides do not show
 * («Terminar el paso», «Corregir o comentar») are still pointed at, once the index has been closed.
 */
function AligningIndex({ ready, state: s }: { ready: boolean; state: AligningState }) {
  const t = useT();
  const fill = (key: MessageKey, values: Record<string, string>) => Object.entries(values).reduce((text, [name, value]) => text.split(`{${name}}`).join(value), t(key));
  const run = useGuideRun();
  const [view, setView] = useState<AlignGuideView | null>(null);
  const memory = alignGuideMemory({ seen: guideSeen, mark: markGuideSeen });
  const show = (next: AlignGuideView) => {
    if (next.at === "guide") memory.opened(next.index);
    setView(next);
  };
  useGuideOpener(() => setView({ at: "index" }));
  let legacySeen = false;
  try {
    legacySeen = Boolean(s.purposeLegacyKey) && localStorage.getItem(s.purposeLegacyKey!) === "1";
  } catch {
    legacySeen = false;
  }
  const purposePending = Boolean(s.purposeKey) && !guideSeen(s.purposeKey!) && !legacySeen;
  // Closed in this visit: without a session (or a storage that refuses) the mark is not kept, and the index would
  // open again by itself right after being closed.
  const [closedNow, setClosedNow] = useState(false);
  const opensByItself = !view && !closedNow && alignGuideOpensByItself({ aligning: true, loaded: ready, otherGuideOnView: Boolean(run), purposePending, seen: guideSeen, quietKey: s.quietKey });
  useEffect(() => {
    if (!opensByItself) return;
    // A moment for the screen to settle, as the guide that points at the screen gives it.
    const timer = window.setTimeout(() => show({ at: "guide", index: 0 }), 900);
    return () => window.clearTimeout(timer);
  }, [opensByItself]); // eslint-disable-line react-hooks/exhaustive-deps
  const closed = closedNow || guideSeen(ALIGN_GUIDE_CLOSED);
  const steps: GuideStep[] = [
    { id: "finish", seenKey: "alinear:finish", target: "al-finish", text: fill("guide.alFinish", { button: t("al.finishStep") }), ...(closed ? {} : { manual: true }) },
    { id: "fix", seenKey: "alinear:fix", target: "al-fix", text: fill("guide.alFix", { button: t("ao.changeDraft") }), ...(closed ? {} : { manual: true }) },
  ];
  return (
    <>
      <GuideScreen steps={steps} ready={ready} watch={s.onScreen ?? ""} />
      <AlignGuideSheet
        view={view}
        onView={show}
        onClose={() => {
          memory.closed();
          setClosedNow(true);
          setView(null);
        }}
        script={s.originalRtl ? "hbo" : "grc"}
        res={s.res}
        // Named in the language of the interface: the label of the original comes in Spanish from its package.
        orig={t(s.originalRtl ? "alg.origHbo" : "alg.origGrc")}
        seen={memory.hasSeen}
      />
    </>
  );
}
