import { useEffect, useId, useRef, useState } from "react";
import {
  BookOpen, Check, ChevronDown, ChevronRight, Circle, CircleCheck, CircleDashed, CircleDot, CircleHelp,
  Eye, ListChecks, MessageSquare, MessagesSquare, Pencil, RotateCcw, TriangleAlert, User, UserCheck, X,
  type LucideIcon,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useT } from "../i18n/messages";
import "./AlignmentHub.css";

type VerseRow = {
  ref: string;
  text: string;
  state: string;
  label: string;
  detail: string;
  alternatives?: number;
  needsAction: boolean;
};

type PickerProps = {
  title: string;
  rows: VerseRow[];
  current: number;
  onChoose: (index: number) => void;
  onClose: () => void;
  open: boolean;
  busy: boolean;
};

export type AlignmentHubProps = Omit<PickerProps, "onClose"> & {
  header: React.ReactNode;
  completion?: React.ReactNode;
  error: string;
  chapterTitle: string;
  onContext: () => void;
};

const marks: Record<string, LucideIcon> = {
  free: Circle, pending: Circle, mine: CircleDashed, taken: User, own: UserCheck,
  review: Eye, check: ListChecks, complete: CircleDot, reply: MessageSquare, talk: MessagesSquare,
  discussion: MessageSquare, answered: Check, done: Check, agreed: CircleCheck,
  adjust: TriangleAlert, changed: RotateCcw, fix: Pencil,
};

const order = ["free", "mine", "review", "reply", "talk", "agreed", "answered"];

// A single filter covers both new and resumed work. The jump grid distinguishes them.
function describe(row: VerseRow, t: ReturnType<typeof useT>) {
  const { state, label, detail, alternatives } = row;
  const unsaved = detail === t("al.unsavedSuffix").trim();
  const defaults = { state, filter: state, action: label, detail, legend: label, filterLabel: label };
  if (state === "fix") return { ...defaults, legend: t("av.draftChanges"), filterLabel: t("av.draftChanges") };
  if (state === "mine" || state === "free" || (state === "pending" && label === t("al.stPending"))) {
    const zeroPrefix = t("al.progressWords").replace("{n}", "0").split("{total}")[0];
    const started = unsaved || !detail.startsWith(zeroPrefix);
    return {
      state: started ? "mine" : "free", filter: "free", filterLabel: t("ah.align"),
      action: started ? t("al.hubResume") : t("ah.align"),
      legend: started ? t("ah.started") : t("ah.unstarted"),
      detail: started ? detail : t("ah.unstarted"),
    };
  }
  if (state === "review" || (state === "complete" && label === t("al.stToAnswer"))) {
    return {
      state: "review", filter: "review", filterLabel: t("ah.review"), action: t("ah.review"),
      detail: unsaved ? detail : t("ah.ready"), legend: t("ah.toReview"),
    };
  }
  if (state === "reply" || state === "talk" || state === "discussion") {
    const reply = state === "reply";
    const legend = reply ? t("al.hubReply") : t("ah.talking");
    return {
      state: reply ? "reply" : "talk", filter: reply ? "reply" : "talk", filterLabel: legend, legend,
      action: reply ? t("ah.opinion") : legend,
      detail: !unsaved && alternatives ? t(alternatives === 1 ? "ah.oneOption" : "ah.options").replace("{n}", String(alternatives)) : detail,
    };
  }
  if (state === "agreed") {
    return { ...defaults, filterLabel: t("ah.agreements"), detail: unsaved ? detail : t("ah.view") };
  }
  if (state === "answered" || (state === "done" && label === t("al.stAnswered"))) {
    return { ...defaults, state: "answered", filter: "answered", filterLabel: t("ah.reviewedAll"), action: t("ah.reviewed"), legend: t("ah.reviewed") };
  }
  if (state === "taken") return { ...defaults, filterLabel: t("al.hubTaken"), legend: t("al.hubTaken") };
  return defaults;
}

function useVerses(rows: VerseRow[]) {
  const t = useT();
  return rows.map((row, index) => ({ ...row, index, ...describe(row, t) }));
}

function Close({ onClose }: Pick<PickerProps, "onClose">) {
  const t = useT();
  return <button type="button" className="ah-close" onClick={onClose}><X size={18} aria-hidden />{t("tv.close")}</button>;
}

export function AlignmentHub(props: AlignmentHubProps) {
  const { header, rows, current, onChoose, onContext, open, busy } = props;
  const t = useT();
  const id = useId();
  const verses = useVerses(rows);
  const [filter, setFilter] = useState({ state: "", label: "" });
  const [jump, setJump] = useState(false);
  const [visited, setVisited] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const scroll = useRef(0);
  const sawCompletion = useRef(false);
  const hasCompletion = Boolean(props.completion);
  const returningFromContext = useRef(false);
  const filters = new Map<string, { label: string; count: number }>();
  for (const row of verses) {
    const entry = filters.get(row.filter);
    if (entry) entry.count++;
    else filters.set(row.filter, { label: row.filterLabel, count: 1 });
  }
  const pending = verses.filter(row => row.needsAction);
  if (pending.length) filters.set("myPending", { label: t("ah.myPending"), count: pending.length });
  if (filter.state && !filters.has(filter.state)) filters.set(filter.state, { label: filter.label, count: 0 });
  const states = [...new Set(["myPending", ...order, ...filters.keys()])].filter((key) => filters.has(key));
  const visible = filter.state === "myPending" ? pending : verses.filter((row) => !filter.state || row.filter === filter.state);

  useEffect(() => {
    if (!open) setJump(false);
    else if (list.current) {
      // The last vote can unlock a chapter action above the saved verse position.
      const justCompleted = hasCompletion && !sawCompletion.current;
      sawCompletion.current = hasCompletion;
      if (justCompleted) {
        list.current.scrollTop = 0;
        returningFromContext.current = false;
        return;
      }
      list.current.scrollTop = scroll.current;
      if (!returningFromContext.current) {
        const active = list.current.querySelector<HTMLButtonElement>("[aria-current]");
        active?.focus({ preventScroll: true });
        active?.scrollIntoView({ block: "nearest" });
      }
      returningFromContext.current = false;
    }
  }, [open, hasCompletion]);

  function showContext() {
    returningFromContext.current = true;
    onContext();
  }

  function select(state: string) {
    scroll.current = 0;
    if (list.current) list.current.scrollTop = 0;
    setFilter({ state, label: filters.get(state)?.label ?? "" });
  }

  function choose(index: number) {
    if (busy) return;
    if (filter.state && !visible.some(row => row.index === index)) select("");
    setJump(false);
    setVisited(true);
    onChoose(index);
  }

  return (
    <>
      {open && (
        <section className="ah-hub ah-page" aria-labelledby={id}>
          {header}
          <div className="ah-content">
            <div className="ah-nav">
              <strong id={id}>{t("ah.summary")}</strong>
              <button type="button" onClick={showContext}><BookOpen size={19} aria-hidden />{t("al.seeContext")}</button>
            </div>
            {props.error && <p role="alert" className="ws-error">{props.error}</p>}
            <div className="ah-scroll" ref={list} onScroll={(e) => { if (open) scroll.current = e.currentTarget.scrollTop; }}>
              {hasCompletion && <div className="ah-completion" role="region" aria-labelledby={id}>{props.completion}</div>}
              <div className="ah-tools">
                <select aria-label={t("al.hubFilter")} value={filter.state} onChange={(e) => select(e.target.value)}>
                  <option value="">{t("al.hubAll")} ({rows.length})</option>
                  {states.map((state) => {
                    const entry = filters.get(state)!;
                    return <option key={state} value={state}>{entry.label} ({entry.count})</option>;
                  })}
                </select>
                <button type="button" aria-haspopup="dialog" onClick={() => setJump(true)}>
                  {t("al.hubJump")}<ChevronDown size={16} aria-hidden />
                </button>
              </div>
              <div className="ah-list" aria-busy={busy}>
                {visible.map((row) => (
                  <button type="button" key={row.ref} className="ah-row" data-state={row.state}
                    disabled={busy} aria-current={visited && row.index === current || undefined} onClick={() => choose(row.index)}>
                    <b>{row.ref}</b>
                    <span className="ah-copy">
                      <span dir="auto">{row.text}</span>
                      {row.detail && <small>{row.detail}</small>}
                    </span>
                    <span className="ah-action">{row.action}<ChevronRight size={19} aria-hidden /></span>
                  </button>
                ))}
                {!visible.length && filter.state && (
                  <div className="ah-empty">
                    <p role="status">{t("al.hubEmpty")}</p>
                    <button type="button" onClick={() => select("")}>{t("al.hubShowAll")}</button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}
      {open && jump && <AlignmentJump {...props} onClose={() => setJump(false)} onChoose={choose} />}
    </>
  );
}

export function AlignmentJump({ title, chapterTitle, rows, current, onChoose, onClose, open, busy }: PickerProps & { chapterTitle?: string }) {
  const t = useT();
  const id = useId();
  const verses = useVerses(rows);
  const states = new Map(verses.map((row) => [row.state, row.legend] as const));
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !grid.current) return;
    const cell = grid.current.querySelector<HTMLButtonElement>("[aria-current]");
    if (cell) {
      cell.focus({ preventScroll: true });
      cell.scrollIntoView({ block: "nearest" });
    } else grid.current.scrollTop = 0;
  }, [open, current, rows.length]);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && open) onClose(); }}>
      <DialogContent className="ah-jump" aria-labelledby={id} showCloseButton={false}>
        <div className="ah-heading">
          <DialogTitle id={id}>{t("al.hubJump")}</DialogTitle>
          <Close onClose={onClose} />
        </div>
        <p>{chapterTitle || title}</p>
        <div className="ah-grid" ref={grid} aria-busy={busy}>
          {verses.map((row) => {
            const Mark = marks[row.state] ?? CircleHelp;
            const span = row.ref.slice(row.ref.lastIndexOf(":") + 1).trim();
            return (
              <button key={row.ref} type="button" data-state={row.state} disabled={busy} data-wide={span.length > 4 || undefined}
                aria-current={row.index === current || undefined} title={row.legend}
                aria-label={[row.ref, row.action, row.detail].filter(Boolean).join(", ")}
                onClick={() => onChoose(row.index)}>
                {span}<Mark size={15} aria-hidden />
              </button>
            );
          })}
        </div>
        <div className="ah-key">
          {[...new Set([...order, ...states.keys()])].filter((state) => states.has(state)).map((state) => {
            const Mark = marks[state] ?? CircleHelp;
            return <span key={state} data-state={state}><Mark size={15} aria-hidden />{states.get(state)}</span>;
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
