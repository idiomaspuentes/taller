import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Check, ChevronRight } from "lucide-react";
import { Input } from "@/components/ui/input";
import { TASK_GROUPS, type TaskGroup } from "../domain/cardSituation";
import { keepFolds, keptFolds, type Folds } from "../domain/boardFolds";
import { nextCard, taskGroupOf, taskGroups, type Board, type BoardCard, type TaskGroups } from "../domain/myTasksBoard";
import { bookLabel } from "../domain/books";
import { mixesPhases, phaseOfCard } from "../domain/phaseBadges";
import { localized } from "../domain/processes";
import { localizeName } from "../domain/templateNames";
import { useUiLanguage } from "../i18n/language";
import { useT } from "../i18n/messages";
import { GROUP_TITLE, fill } from "./cardWords";
import { TaskCard, cardPlace } from "./TaskCard";

/** From this many cards the search box shows up; below it there is nothing to search. */
const SEARCH_FROM = 12;

/** An open section shows this many cards, and the rest on request: the first screen is what to do, not a list. */
const SECTION_SHOWN = 3;

/** From this width each group is a column, always open: below it four columns would be too narrow for a card. */
const COLUMNS = "(min-width: 1280px)";

/** Whether the screen is wide enough for the groups side by side. */
export function useColumns(): boolean {
  const [wide, setWide] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(COLUMNS).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(COLUMNS);
    const on = () => setWide(media.matches);
    on();
    media.addEventListener("change", on);
    return () => media.removeEventListener("change", on);
  }, []);
  return wide;
}


export type CardHandlers = {
  onPrimary: (card: BoardCard) => void;
  onOpenThread: (card: BoardCard) => (() => void) | undefined;
  onDeliver: (card: BoardCard) => void;
  /** The author takes the draft back to correct it, while its review is open; undefined when that is not theirs to do. */
  onCorrect: (card: BoardCard) => (() => void) | undefined;
  onRelease: (card: BoardCard) => void;
  onOpenNewTab: (card: BoardCard) => void;
  onClaimStep: (card: BoardCard, step: NonNullable<BoardCard["nextStep"]>) => void;
  onApproveStep: (card: BoardCard, step: NonNullable<BoardCard["nextStep"]>) => void;
  onOpenStep: (card: BoardCard, step: NonNullable<BoardCard["nextStep"]>) => void;
  /** A free step: mark it done, or take that back. */
  onToggleStep: (card: BoardCard, step: NonNullable<BoardCard["nextStep"]>) => void;
  isExternal: (card: BoardCard) => boolean;
  /** The tool of a step completes it itself: the card does not offer to. */
  finishesInTool: (card: BoardCard, step: NonNullable<BoardCard["nextStep"]>) => boolean;
  /** «Asignármela»: takes free work without opening it; undefined on a card the person may not take that way. */
  onTake: (card: BoardCard) => (() => void) | undefined;
  /** Of a review asked again after a correction: opens where the change was decided. */
  onOpenChange?: (card: BoardCard) => (() => void) | undefined;
};

/** Where the card just finished was: what it was, and what follows. Quiet, with nothing to press. */
export function DoneHereLine({ card, text }: { card: BoardCard; text: string }) {
  const t = useT();
  const language = useUiLanguage();
  return (
    <p className="task-board__done" data-issue={card.issue.number} role="status">
      <Check aria-hidden />
      <span>
        <span className="task-board__done-what">{fill(t("mt.doneHere"), { place: cardPlace(card, language) })}</span>
        {text ? <span className="task-board__done-then">{text}</span> : null}
      </span>
    </p>
  );
}

/**
 * The same handlers, each telling `touch` first which subtarea the person acted on (#84). Those that only say whether
 * an action is there (`onOpenThread`, `onCorrect`, `isExternal`, `finishesInTool`) touch when the action is run.
 */
export function touchingCards(handlers: CardHandlers, touch: (issue: number) => void): CardHandlers {
  const on = <A extends unknown[]>(run: (card: BoardCard, ...rest: A) => void) => (card: BoardCard, ...rest: A) => {
    touch(card.issue.number);
    run(card, ...rest);
  };
  const later = (offer: (card: BoardCard) => (() => void) | undefined) => (card: BoardCard) => {
    const run = offer(card);
    return run
      ? () => {
          touch(card.issue.number);
          run();
        }
      : undefined;
  };
  return {
    ...handlers,
    onPrimary: on(handlers.onPrimary),
    onDeliver: on(handlers.onDeliver),
    onRelease: on(handlers.onRelease),
    onOpenNewTab: on(handlers.onOpenNewTab),
    onClaimStep: on(handlers.onClaimStep),
    onApproveStep: on(handlers.onApproveStep),
    onOpenStep: on(handlers.onOpenStep),
    onToggleStep: on(handlers.onToggleStep),
    onOpenThread: later(handlers.onOpenThread),
    onCorrect: later(handlers.onCorrect),
    // «Asignármela» says it was seen once it is taken (`MyTasksView`): seen at the tap, the card sorted elsewhere and
    // «Ya la tomó…» was said away from where the person pressed.
  };
}

/**
 * A tap on the list kept in the device (`MyTasksView`'s `stale`), done once the list read now is there. Dropping it
 * made the first tap on a phone do nothing: there the kept list is on screen for seconds after every return to
 * «Mis tareas», and the notice that said so sat at the top, out of sight of a card further down.
 */
export type HeldTap = {
  issue: number;
  /** What the card offered when it was touched: done only if the list read now offers the same. */
  offered: BoardCard["action"]["kind"];
  /** Does it with the card as read now; false when that card no longer allows it. */
  run: (handlers: CardHandlers, card: BoardCard) => boolean;
  /** When it was touched (ms), and whether it opens another window: the browser allows that only shortly after a tap. */
  at: number;
  opensWindow: boolean;
};

/** How long after a tap a held one may still open another window (Chrome allows about five seconds). */
export const HELD_WINDOW_MS = 4000;

/**
 * The handlers of the kept list: nothing is done from it (a subtarea that reads free may already be somebody's), so
 * each tap is handed to `hold` and done later by `replayHeldTap`. Reading a conversation or a list of proposals does
 * not wait.
 */
export function holdingCards(handlers: CardHandlers, hold: (tap: HeldTap) => void): CardHandlers {
  const held = (card: BoardCard, run: HeldTap["run"], newTab = false) =>
    hold({ issue: card.issue.number, offered: card.action.kind, run, at: Date.now(), opensWindow: newTab || handlers.isExternal(card) });
  const step = (run: (h: CardHandlers, card: BoardCard, step: NonNullable<BoardCard["nextStep"]>) => void) => (card: BoardCard, was: NonNullable<BoardCard["nextStep"]>) =>
    held(card, (h, fresh) => {
      const now = fresh.task?.steps?.find((s) => s.id === was.id);
      if (!now) return false;
      run(h, fresh, now);
      return true;
    });
  return {
    ...handlers,
    onPrimary: (card) =>
      card.action.kind === "vote" || card.action.kind === "proposals"
        ? handlers.onPrimary(card)
        : held(card, (h, fresh) => {
            h.onPrimary(fresh);
            return true;
          }),
    onDeliver: (card) => held(card, (h, fresh) => Boolean(fresh.canDeliver) && (h.onDeliver(fresh), true)),
    onRelease: (card) => held(card, (h, fresh) => Boolean(fresh.canRelease) && (h.onRelease(fresh), true)),
    onOpenNewTab: (card) =>
      held(
        card,
        (h, fresh) => {
          h.onOpenNewTab(fresh);
          return true;
        },
        true,
      ),
    onClaimStep: step((h, card, s) => h.onClaimStep(card, s)),
    onApproveStep: step((h, card, s) => h.onApproveStep(card, s)),
    onOpenStep: step((h, card, s) => h.onOpenStep(card, s)),
    onToggleStep: step((h, card, s) => h.onToggleStep(card, s)),
    onCorrect: (card) =>
      handlers.onCorrect(card)
        ? () =>
            held(card, (h, fresh) => {
              const run = h.onCorrect(fresh);
              run?.();
              return Boolean(run);
            })
        : undefined,
    // Taken only if the card read now still offers it: free, and the person may take it.
    onTake: (card) =>
      handlers.onTake(card)
        ? () =>
            held(card, (h, fresh) => {
              const run = h.onTake(fresh);
              run?.();
              return Boolean(run);
            })
        : undefined,
  };
}

/**
 * Does a held tap on the list read now. Not when its card is gone or offers something else: the person sees the card
 * as it is and decides again. Nor when it opens another window and the list took too long: the browser would block it.
 */
export function replayHeldTap(board: Board, tap: HeldTap, handlers: CardHandlers, now = Date.now()): boolean {
  if (tap.opensWindow && now - tap.at > HELD_WINDOW_MS) return false;
  const card = Object.values(board)
    .flat()
    .find((c) => c.issue.number === tap.issue);
  if (!card || card.action.kind !== tap.offered) return false;
  return tap.run(handlers, card);
}

type Props = {
  board: Board;
  login: string;
  now: Date;
  acting: number | null;
  handlers: CardHandlers;
  /** Where the groups the person opened or closed are kept (`boardFoldsKey`); without it they are kept for this visit. */
  foldsKey?: string;
  /** Free work somebody took a moment before the person pressed: by subtarea, who took it. */
  taken?: ReadonlyMap<number, string>;
  /** A subtarea the person just took: its group is opened and the screen goes to its card. `at` tells two apart. */
  reveal?: { issue: number; at: number } | null;
  /** A card the person just finished or handed on, gone from the list: said where it was, with what follows. */
  doneHere?: { card: BoardCard; text: string } | null;
  /** The card of what the person just came back from (a tool): kept in sight, like a card taken, even below the cut. */
  keep?: number | null;
};

/**
 * «Mis tareas» in four groups by the kind of work (#79, see `TaskGroup`): «Mías», «Requieren mi
 * intervención», «Grupales» and «Libres». What waits for others, is held, paused, of the next book or done is not
 * shown. «Libres» opens by itself only when the filled button is there, or when nothing else is.
 */
export function MyTasksBoard({ board, login, now, acting, handlers, foldsKey, taken, reveal, doneHere, keep }: Props) {
  const t = useT();
  const language = useUiLanguage();
  const [search, setSearch] = useState("");
  const wide = useColumns();
  const sections = useMemo(() => taskGroups(board), [board]);
  // What the person opened or closed by hand; the rest follows the board as it is now. Decided once, «Para tomar»
  // stayed folded after the last card of the person's was handed in, with the filled button inside it.
  // Kept in the device, so a group closed stays closed when the person comes back (#81); read again when the space or
  // the person changes.
  const [folds, setFolds] = useState<{ key: string | undefined; toggled: Folds }>(() => ({ key: foldsKey, toggled: keptFolds(foldsKey) }));
  const toggled = folds.key === foldsKey ? folds.toggled : keptFolds(foldsKey);
  /** The groups shown whole because the person asked for the rest of their cards. */
  const [whole, setWhole] = useState<Set<string>>(() => new Set());

  const all = useMemo(() => TASK_GROUPS.flatMap((g) => sections[g]), [sections]);
  // One filled button on the screen, in the single list: the card of what to do now. Not in columns: there it can fall
  // in any column and read as that column's style (Abel, 30-11, the filled «Seguir revisando» only in «Grupales»), so
  // every card is a link. A wide screen with one group left is a single list again, and has it.
  const leadCard = nextCard(board);
  const lead = leadCard?.issue.number;
  // «Le toca a usted» and «Esperan» open; «Para tomar» open when the filled button is there (nothing of the person's
  // to press); «Más» folded.
  // What is the person's open; «Libres» only when the filled button is there, or nothing else is.
  const openByDefault = (group: TaskGroup) => group !== "free" || !leadCard || sections.free.includes(leadCard) || all.length === sections.free.length;
  const isOpenSection = (group: TaskGroup) => toggled.get(group) ?? openByDefault(group);
  const projects = new Set(all.map((c) => c.bucket?.projectId).filter(Boolean));
  // Whoever works in more than one team is told the phase of each card; whoever works in one, nothing more.
  const mixed = mixesPhases(all);
  const showSearch = all.length >= SEARCH_FROM;
  const needle = search.trim().toLowerCase();

  const filtered = useMemo((): TaskGroups => {
    if (!needle) return sections;
    // Only when the cards say their phase: a match on a word nobody can see on the card looks like a fault.
    const phaseName = (c: BoardCard) => {
      const phase = mixed ? phaseOfCard(c) : undefined;
      return phase ? localized(phase.name, phase.names, language) : "";
    };
    const match = (c: BoardCard) =>
      `${localizeName(c.taskName, language)} ${bookLabel(c.book, language)} ${c.place} ${c.issue.title} ${phaseName(c)}`.toLowerCase().includes(needle);
    return Object.fromEntries(TASK_GROUPS.map((g) => [g, sections[g].filter(match)])) as TaskGroups;
  }, [sections, needle, language, mixed]);

  // Work just taken from «Libres» is in «Mías» now: that group is opened, whole, and the screen goes to the card,
  // which shines for a moment as one does on coming back from a tool. The fold opened here is not kept.
  const revealed = useRef(0);
  useEffect(() => {
    if (!reveal || revealed.current === reveal.at) return;
    const group = TASK_GROUPS.find((g) => sections[g].some((c) => c.issue.number === reveal.issue));
    // Still free on the board (a reading started earlier landed last): the next reading brings it to «Mías».
    if (!group || group === "free") return;
    revealed.current = reveal.at;
    if (!wide && !isOpenSection(group)) setFolds({ key: foldsKey, toggled: new Map(toggled).set(group, true) });
    setWhole((prev) => (prev.has(group) ? prev : new Set(prev).add(group)));
    // Two frames: the first draws the group open, the second finds the card in it.
    // Not cancelled when the board changes again meanwhile: this runs once per take, and finds the card or does nothing.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const element = document.querySelector<HTMLElement>(`.task-card[data-issue="${reveal.issue}"]`);
        if (!element) return;
        element.scrollIntoView({ block: "center" });
        element.dataset.back = "true";
        window.setTimeout(() => delete element.dataset.back, 2400);
      });
    });
  }, [reveal?.at, sections]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (section: TaskGroup) => {
    const next = new Map(toggled).set(section, !isOpenSection(section));
    keepFolds(foldsKey, next);
    setFolds({ key: foldsKey, toggled: next });
  };

  const renderCards = (cards: BoardCard[], key: string, first: number) => {
    // Two cards more are not worth a button to see them.
    const cut = !needle && !whole.has(key) && cards.length > first + 1;
    // A card that says «Ya la tomó…» stays in sight: touched, it was seen, and could sort below the cut. So does the
    // card of what the person just finished: it may sort last now («Su borrador espera…»), and is the one they look for.
    const shown = cut ? cards.filter((card, at) => at < first || taken?.has(card.issue.number) || card.issue.number === keep) : cards;
    return (
      <div className="task-board__cards">
        {shown.map((card) => (
          <TaskCard
            key={card.issue.number}
            card={card}
            login={login}
            now={now}
            busy={acting === card.issue.number}
            externalTool={handlers.isExternal(card)}
            finishesInTool={(step) => handlers.finishesInTool(card, step)}
            projectLabel={projects.size > 1 ? card.bucket?.title : undefined}
            phase={mixed ? phaseOfCard(card) : undefined}
            lead={!columns && card.issue.number === lead}
            onPrimary={() => handlers.onPrimary(card)}
            onOpenThread={handlers.onOpenThread(card)}
            onOpenDecision={card.decisions?.length ? () => handlers.onPrimary({ ...card, action: { kind: "proposals" } }) : undefined}
            onOpenChange={handlers.onOpenChange?.(card)}
            onDeliver={card.canDeliver ? () => handlers.onDeliver(card) : undefined}
            onCorrect={handlers.onCorrect(card)}
            onRelease={card.canRelease ? () => handlers.onRelease(card) : undefined}
            onOpenNewTab={() => handlers.onOpenNewTab(card)}
            onClaimStep={(step) => handlers.onClaimStep(card, step)}
            onApproveStep={(step) => handlers.onApproveStep(card, step)}
            onOpenStep={(step) => handlers.onOpenStep(card, step)}
            onToggleStep={(step) => handlers.onToggleStep(card, step)}
            onTake={handlers.onTake(card)}
            takenBy={taken?.get(card.issue.number)}
          />
        ))}
        {cut ? (
          <button type="button" className="task-board__rest" onClick={() => setWhole((prev) => new Set(prev).add(key))}>
            {fill(t("tc.showRest"), { n: cards.length - shown.length })}
          </button>
        ) : null}
      </div>
    );
  };

  // The card just finished, gone from the list: a quiet line in its group says so, first, where the screen was left.
  const doneGroup = doneHere && !all.some((card) => card.issue.number === doneHere.card.issue.number) ? taskGroupOf(doneHere.card) : undefined;
  const doneLine = (section: TaskGroup) => (doneHere && section === doneGroup ? <DoneHereLine card={doneHere.card} text={doneHere.text} /> : null);

  // Side by side every group is seen at once, «Libres» last on the right: nothing folds, and the folds kept in the
  // device are left as they are for the phone.
  const shownGroups = TASK_GROUPS.filter((g) => filtered[g].length > 0 || g === doneGroup);
  const columns = wide && shownGroups.length > 1;
  return (
    <div
      className={columns ? "task-board task-board--columns" : "task-board"}
      style={columns ? ({ "--columns": shownGroups.length } as CSSProperties) : undefined}
    >
      {showSearch ? <Input className="task-board__search" placeholder={t("tb.search")} aria-label={t("tb.search")} value={search} onChange={(e) => setSearch(e.target.value)} /> : null}
      {shownGroups.map((section) => {
        const count = filtered[section].length;
        if (wide) {
          return (
            <section key={section} className="task-board__group" data-section={section}>
              <h2 className="task-board__head task-board__head--fixed">
                <span className="task-board__title">{t(GROUP_TITLE[section])}</span>
                {count ? <span className="task-board__count">{count}</span> : null}
              </h2>
              {doneLine(section)}
              {renderCards(filtered[section], section, SECTION_SHOWN)}
            </section>
          );
        }
        const isOpen = isOpenSection(section) || Boolean(needle);
        return (
          <section key={section} className="task-board__group" data-section={section}>
            <button type="button" className="task-board__head" aria-expanded={isOpen} onClick={() => toggle(section)}>
              <ChevronRight className="task-board__chevron" data-open={isOpen || undefined} aria-hidden />
              <span className="task-board__title">{t(GROUP_TITLE[section])}</span>
              {count ? <span className="task-board__count">{count}</span> : null}
            </button>
            {!isOpen ? null : (
              <>
                {doneLine(section)}
                {renderCards(filtered[section], section, SECTION_SHOWN)}
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
