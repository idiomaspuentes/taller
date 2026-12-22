import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Columns2, Link2, X } from "lucide-react";
import type { AlignmentGroup } from "@usfm-tools/types";
import {
  deriveAlignmentBoxes,
  finalizeAlignmentGroups,
  orderedAlignedTransIndices,
  refTokenToOriginalWord,
} from "@usfm-ast/alignment-box-model";
import type { AlignmentVerse } from "../dcs/alignmentLoad";
import { useT } from "../i18n/messages";
import "./AlignmentReading.css";

type Props = {
  verse: AlignmentVerse;
  groups: AlignmentGroup[];
  editable: boolean;
  review?: boolean;
  /** The parent's comment and agreement buttons, in that order. */
  reviewActions?: ReactNode;
  originalLabel: string;
  draftLabel: string;
  onChange: (groups: AlignmentGroup[]) => void;
  onInspect: (index: number) => void;
  onBoxes: (index?: number) => void;
  onBusy: (busy: boolean) => void;
};

type Side = "original" | "draft";
type Pair = Record<Side, number[]>;
type Link = Pair & { group: number };
type Selection = Pair & { mode: "view" | "edit"; group?: number };
type Conflict = { link: Link; side: Side; index: number };

function union(a: number[], b: number[]) {
  return [...new Set([...a, ...b])].sort((x, y) => x - y);
}

function combine(a: Pair, b: Pair): Pair {
  return { original: union(a.original, b.original), draft: union(a.draft, b.draft) };
}

function complete(pair: Pair) {
  return pair.original.length > 0 && pair.draft.length > 0;
}

function phrase(tokens: { surface: string }[], ids: number[]) {
  return ids.map((i, n) => (n && ids[n - 1] !== i - 1 ? "… " : "") + tokens[i].surface).join(" ");
}

// Remove the edited group and subtract moved occurrences from their previous owners.
// Keep untouched groups intact, including metadata that isn't displayed in reading mode.
function regroup(verse: AlignmentVerse, groups: AlignmentGroup[], links: Link[], pair: Pair, replace?: number) {
  const groupOf = ({ original, draft }: Pair): AlignmentGroup => ({
    sources: original.map((i) => refTokenToOriginalWord(verse.original[i])),
    targets: draft.map((i) => {
      const { surface, occurrence, occurrences } = verse.draft[i];
      return { word: surface, occurrence, occurrences };
    }),
  });
  const next = groups.flatMap((group, index) => {
    if (index === replace) return [];
    const link = links.find((item) => item.group === index);
    if (!link) return [group];
    const rest = {
      original: link.original.filter((i) => !pair.original.includes(i)),
      draft: link.draft.filter((i) => !pair.draft.includes(i)),
    };
    if (rest.original.length === link.original.length && rest.draft.length === link.draft.length) return [group];
    return complete(rest) ? [groupOf(rest)] : [];
  });
  return finalizeAlignmentGroups(verse.original, verse.draft, [...next, groupOf(pair)]);
}

function useWordPress(onInspect: Props["onInspect"]) {
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const inspected = useRef<number | null>(null);
  function cancel() {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  }
  useEffect(() => {
    window.addEventListener("scroll", cancel, true);
    window.addEventListener("blur", cancel);
    return () => {
      cancel();
      window.removeEventListener("scroll", cancel, true);
      window.removeEventListener("blur", cancel);
    };
  }, []);
  function inspect(i: number) {
    cancel();
    if (inspected.current === i) return;
    inspected.current = i;
    onInspect(i);
  }
  return (i: number, select: () => void): React.ButtonHTMLAttributes<HTMLButtonElement> => ({
    "aria-keyshortcuts": "Shift+F10",
    onPointerDown(e) {
      cancel();
      inspected.current = null;
      if (!e.isPrimary || e.pointerType === "mouse" || e.button !== 0) return;
      press.current = { x: e.clientX, y: e.clientY, timer: window.setTimeout(() => inspect(i), 500) };
    },
    onPointerMove(e) {
      const p = press.current;
      if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onContextMenu(e) {
      e.preventDefault();
      inspect(i);
    },
    onKeyDown(e) {
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
        e.preventDefault();
        if (!e.repeat) {
          inspected.current = null;
          inspect(i);
        }
      }
    },
    onClick(e) {
      if (e.detail === 0 || inspected.current !== i) select();
      inspected.current = null;
    },
  });
}

export function AlignmentReading(props: Props) {
  // Never apply a pending selection to another verse, proposal or incoming revision.
  const { verse, groups, editable } = props;
  const key = JSON.stringify([verse.verse, verse.original, verse.draft, groups, editable]);
  return <Reading key={props.review ? "review:" + key : key} {...props} editable={!props.review && editable} />;
}

function Reading({ verse, groups, editable, review, reviewActions, originalLabel, draftLabel, onChange, onInspect, onBoxes, onBusy }: Props) {
  const t = useT();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [hover, setHover] = useState<number | undefined>();
  const flows = useRef<HTMLDivElement>(null);
  const wordPress = useWordPress(onInspect);
  const hebrew = /UHB/i.test(originalLabel) || verse.original.some(word => /\p{Script=Hebrew}/u.test(word.surface));
  const language = hebrew ? "hbo" : "grc";
  const originalName = hebrew ? t("af.langHebrew") : t("af.langGreek");
  const busy = Boolean(selection);
  const notify = useRef(onBusy);
  useLayoutEffect(() => { notify.current = onBusy; }, [onBusy]);
  useLayoutEffect(() => {
    if (!busy) return;
    notify.current(true);
    return () => notify.current(false);
  }, [busy]);

  const links = useMemo(() => deriveAlignmentBoxes(verse.original, groups, verse.draft).flatMap((box) => {
    if (box.groupIndex === null) return [];
    const draft = orderedAlignedTransIndices(box, verse.draft);
    return draft.length ? [{ group: box.groupIndex, original: box.targetTokenIndices, draft }] : [];
  }), [verse.original, verse.draft, groups]);

  useLayoutEffect(() => {
    if (selection?.mode !== "view" || conflict) return;
    flows.current?.querySelectorAll(".ar-text").forEach((line) => {
      const token = line.querySelector('[aria-pressed="true"]');
      if (!token) return;
      const a = line.getBoundingClientRect();
      const b = token.getBoundingClientRect();
      if (b.top < a.top || b.bottom > a.bottom) line.scrollTop += b.top - a.top - line.clientHeight / 3;
    });
  }, [selection, conflict]);

  function clear() {
    setConflict(null);
    setSelection(null);
    setHover(undefined);
  }

  function select(side: Side, index: number, link?: Link) {
    setHover(undefined);
    if (link && (!editable || !selection || (selection.mode === "view" && selection.group === link.group))) {
      setSelection(selection?.group === link.group ? null : { ...link, mode: "view" });
      return;
    }
    if (!editable) {
      if (side === "original") onInspect(index);
      return;
    }
    if (link && selection && link.group !== selection.group) {
      if (selection.group === undefined) {
        setSelection({ ...combine(selection, link), group: link.group, mode: "edit" });
      } else {
        setConflict({ link, side, index });
      }
      return;
    }
    const pair: Pair = selection ?? { original: [], draft: [] };
    const ids = pair[side];
    const next: Selection = {
      ...pair,
      mode: "edit",
      group: selection?.group,
      [side]: ids.includes(index) ? ids.filter((i) => i !== index) : union(ids, [index]),
    };
    setSelection(!next.original.length && !next.draft.length && selection?.group === undefined ? null : next);
  }

  function save(pair: Pair) {
    if (!editable || !complete(pair)) return;
    const next = regroup(verse, groups, links, pair, selection?.group);
    clear();
    onChange(next);
  }

  function pane(side: Side, label: string) {
    const original = side === "original";
    const tokens = verse[side];
    const owners = new Map(links.flatMap((link) => link[side].map((i) => [i, link] as const)));
    const left = tokens.length - owners.size;
    return (
      <section>
        <div className="ar-top">
          <strong title={original ? originalLabel : undefined}>{label}</strong>
          {original && <button type="button" disabled={busy && !review} onClick={() => onBoxes(review ? selection?.original[0] : undefined)}>
            {!review && <Columns2 size={16} aria-hidden />}{t("al.readingBoxes")}
          </button>}
          {!review && <span>{left ? t("al.readingLeft").replace("{n}", String(left)) : t("al.readingDone")}</span>}
        </div>
        {original && !review && <div className="ar-progress"><div style={{ width: `${100 * owners.size / (tokens.length || 1)}%` }} /></div>}
        {original && <span className="sr-only">{t("al.readingHint")}</span>}
        <div className="ar-text" lang={original ? language : undefined} dir={original && hebrew ? "rtl" : "ltr"}>
          {tokens.map(({ surface }, i) => {
            const link = owners.get(i);
            const picked = selection?.[side].includes(i) ?? false;
            const tap = () => select(side, i, link);
            return (
              <Fragment key={i}>
                {i > 0 && " "}
                <button type="button" className="ar-word" disabled={!!conflict || (!editable && !original && !link)}
                  aria-pressed={picked} aria-label={surface + ", " + t(link ? "al.readingLinked" : "al.readingPending")}
                  data-free={!review && !link || undefined} data-origin={link && conflict?.link.group === link.group || undefined}
                  data-hover={(review || !busy) && link && hover === link.group || undefined}
                  onMouseEnter={() => setHover(link?.group)} onMouseLeave={() => setHover(undefined)}
                  {...(original ? wordPress(i, tap) : { onClick: tap })}>
                  {surface}
                </button>
              </Fragment>
            );
          })}
        </div>
        {review && !original && !selection && (
          <div className="ar-review-bottom">
            <small>{t("ar.reviewHint")}</small>
            {reviewActions && <div className="ar-review-tools">{reviewActions}</div>}
          </div>
        )}
      </section>
    );
  }

  function choices(pair: Selection, { link, index, side }: Conflict) {
    const word = verse[side][index].surface;
    const other = side === "original" ? "draft" : "original";
    const released = link[side].length === 1 ? phrase(verse[other], link[other]) : "";
    const move = combine(pair, { original: [], draft: [], [side]: [index] });
    return (
      <div className="ar-decision">
        <div className="ar-question">
          <strong>{t("al.readingConflict").replace("{word}", word)}</strong>
          <button type="button" autoFocus onClick={() => setConflict(null)}>{t("al.cancel")}</button>
        </div>
        <div className="ar-options">
          {[move, combine(pair, link)].map((candidate, i) => (
            <button key={i} type="button" disabled={!complete(candidate)} onClick={() => save(candidate)}>
              <strong>{t(i ? "al.readingMerge" : "al.readingMove")}</strong>
              <bdi>{phrase(verse.original, candidate.original)}</bdi>
              <span>{phrase(verse.draft, candidate.draft)}</span>
              {!i && released && <small>{t("al.readingRelease").replace("{words}", released)}</small>}
            </button>
          ))}
        </div>
      </div>
    );
  }

  function bar(pair: Selection) {
    const before = links.find((link) => link.group === pair.group);
    const unchanged = before && before.original.join() === pair.original.join() && before.draft.join() === pair.draft.join();
    return (
      <div className="ar-bar">
        <div className="ar-pair" aria-live="polite">
          <small>{pair.original.length ? t("al.readingInspect").replace("{word}", originalName.toLowerCase()) : originalName}</small><small>{draftLabel}</small>
          <span dir={hebrew ? "rtl" : "ltr"} lang={language}>
            {pair.original.length ? pair.original.map((i, n) => (
              <Fragment key={i}>
                {n > 0 && (pair.original[n - 1] !== i - 1 ? " … " : " ")}
                <button type="button" aria-label={t("al.readingInspect").replace("{word}", verse.original[i].surface)}
                  onClick={() => onInspect(i)}>{verse.original[i].surface}</button>
              </Fragment>
            )) : <em>{t("al.readingChoose")}</em>}
          </span>
          <Link2 aria-hidden size={22} />
          <span>{phrase(verse.draft, pair.draft) || <em>{t("al.readingChoose")}</em>}</span>
        </div>
        <div className="ar-actions">
          {pair.mode === "view" && <>
            <button type="button" onClick={() => { clear(); onBoxes(pair.original[0]); }}><Link2 size={18} aria-hidden />{t("al.readingBox")}</button>
            {review && reviewActions && <div className="ar-review-comment">{reviewActions}</div>}
            {editable && <button type="button" className="ar-primary" onClick={() => setSelection({ ...pair, mode: "edit" })}>{t("al.readingEdit")}</button>}
          </>}
          <button type="button" onClick={clear}>{pair.mode === "view" && <X size={18} aria-hidden />}{t("al.cancel")}</button>
          {pair.mode === "edit" && <button type="button" className="ar-primary" disabled={!complete(pair) || unchanged} onClick={() => save(pair)}>
            <Check size={17} aria-hidden />{t(before ? "al.readingSave" : "al.readingAlign")}
          </button>}
        </div>
      </div>
    );
  }

  return (
    <div className={review ? "alignment-reading ar-review" : "alignment-reading"} onKeyDown={(e) => {
      if (e.key === "Escape" && busy) {
        e.stopPropagation();
        if (conflict) setConflict(null);
        else clear();
      }
    }}>
      <div className="ar-flows" ref={flows} data-guide={review ? "al-read" : undefined}>
        {pane("original", originalName)}
        {pane("draft", `${t("af.draftLabel2")} · ${draftLabel}`)}
      </div>
      {selection && (conflict ? choices(selection, conflict) : bar(selection))}
    </div>
  );
}
