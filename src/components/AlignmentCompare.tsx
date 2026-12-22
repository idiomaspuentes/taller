import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Clock3, BookOpen, ChevronDown, ChevronLeft, ChevronRight, Grid2X2, List, X } from "lucide-react";
import { deriveAlignmentBoxes, orderedAlignedTransIndices } from "@usfm-ast/alignment-box-model";
import type { AlignmentGroup } from "@usfm-tools/types";
import type { AlignmentVerse } from "../dcs/alignmentLoad";
import { useT } from "../i18n/messages";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { LastAlignmentChange } from "./AlignmentHistory";
import { useComparisonReferences, type AlignmentStudyProps } from "./AlignmentStudy";
import "./AlignmentCompare.css";

export type CompareSide = {
  id: string;
  name: string;
  groups: AlignmentGroup[];
  note?: string;
  pending?: boolean;
  footer?: ReactNode;
};

type Props = {
  verse: AlignmentVerse;
  rtl: boolean;
  originalLabel: string;
  resource: string;
  header?: HTMLDivElement | null;
  study: AlignmentStudyProps;
  sides: CompareSide[];
  onInspect: (index: number, side: CompareSide) => void;
  reviewActions?: ReactNode;
  currentView?: {reading: boolean; onChange: (reading: boolean) => void};
  marking?: { selected: (indices: number[]) => boolean; toggle: (indices: number[]) => void; busy: boolean };
  initial?: string[];
  onPair?: (ids: string[]) => void;
};

type Hit = { source: number[]; target: number[] };
type Box = Hit & { key: string };
const overlaps = (a: number[], b: number[]) => a.some(index => b.includes(index));
function related(a: Hit, b?: Hit) {
  return !!b && (overlaps(a.source, b.source) || overlaps(a.target, b.target));
}
function runs<T>(tokens: T[], joins: (prev: T, next: T) => boolean) {
  const rows: T[][] = [];
  for (const token of tokens) {
    const last = rows.at(-1);
    if (last && joins(last[last.length - 1]!, token)) last.push(token);
    else rows.push([token]);
  }
  return rows;
}

function boxesOf(verse: AlignmentVerse, groups: AlignmentGroup[]): Box[] {
  return deriveAlignmentBoxes(verse.original, groups, verse.draft).map(box => {
    const source = box.targetTokenIndices.slice().sort((a,b) => a-b);
    const target = orderedAlignedTransIndices(box, verse.draft);
    return { source, target, key: source.join(",") + "/" + target.join(",") };
  });
}

// Place both versions on the same rows, but never cut a group in half.
function bands(verse: AlignmentVerse, lists: Box[][]) {
  const result: number[] = [];
  const all = lists.flat();
  let start = 0;
  for (let i = 1; i < verse.original.length; i++) {
    if (all.some(b => b.source[0]! < i && b.source.at(-1)! >= i)) continue;
    const n = lists.map(boxes => boxes.filter(b => b.source[0]! >= start && b.source[0]! < i).length);
    const next = lists.map(boxes=>boxes.filter(b=>b.source[0]! >= i).length);
    // Leave three boxes for the last row where possible.
    if (Math.max(...n) >= 3 && Math.max(...next) >= 3 && !(Math.max(...n) === 3 && Math.max(...next) === 4 && result.length)) {
      result.push(start);
      start = i;
    }
  }
  result.push(start);
  return result;
}

export function AlignmentCompare(props: Props) {
  const { verse, sides, onInspect, originalLabel, rtl, resource, reviewActions } = props;
  const t = useT();
  const single = sides.length < 2;
  const [ids, setIds] = useState(() => props.initial ?? sides.slice(0, 2).map(s => s.id));
  const root = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [lastChanged, setLastChanged] = useState(0);
  function resetScroll() {
    const panel = root.current?.closest(".av-discussion");
    if (panel) panel.scrollTop = 0;
  }
  const [localReading, setLocalReading] = useState(single && !props.marking);
  const reading = props.currentView?.reading ?? localReading;
  const setReading = props.currentView?.onChange ?? setLocalReading;
  const [mark, setMark] = useState(true);
  const [selection, select] = useState<Hit>();
  const [hover, preview] = useState<Hit>();
  const [picker, setPicker] = useState<CompareSide[]>();
  const [direct, setDirect] = useState(false);
  const [slot, setSlot] = useState<number>();
  const [filter, setFilter] = useState("");
  const [version, setVersion] = useState("orig");
  const [choices, choose] = useState<{indices: number[]; side: CompareSide}>();
  const refs = useComparisonReferences(props.study, reading && version !== "orig");
  const reference = refs.list.find(v => v.id === version);
  const current = ids.map(id => sides.find(s => s.id === id));
  const shown = current.every(s => !!s) && current.length === Math.min(2, sides.length)
    ? current as CompareSide[] : sides.slice(0, 2);
  const lists = shown.map(s => boxesOf(verse, s.groups));
  const starts = single || reading ? [0] : bands(verse, lists);
  const hit = hover ?? selection;
  const sourceLang = rtl ? "hbo" : "grc";
  const direction = rtl ? "rtl" : "ltr";
  const label = originalLabel.split(" (")[0];
  const total = (count: number) => t(count === 1 ? "alignCompare.box" : "alignCompare.boxes").replace("{n}", String(count));
  const avatar = (s: CompareSide) => <span className="ac-avatar" aria-hidden>{s.id === "current" ? <BookOpen size={17}/> : Array.from(s.name.replace(/^@/, ""))[0]?.toUpperCase()}</span>;
  function seen(h: Hit) {
    return {
      onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') preview(h); },
      onPointerLeave: () => preview(undefined),
      onFocus: (e: React.FocusEvent) => { if (e.target.matches(":focus-visible")) preview(h); },
      onBlur: () => preview(undefined),
    };
  }
  function pick(h: Hit) {
    preview(undefined);
    select(related(h, selection) ? undefined : h);
  }
  function inspect(indices: number[], side: CompareSide) {
    preview(undefined);
    if (indices.length === 1) onInspect(indices[0]!,side);
    else if (indices.length > 1) choose({indices,side});
  }
  function openPicker(index?: number) {
    preview(undefined);
    setDirect(index !== undefined);
    setLastChanged(active);
    setPicker(shown);
    setSlot(index);
    setFilter("");
  }

  function panel(s: CompareSide, side: number) {
    const boxes = lists[side]!;
    const other = new Set(lists[1-side]?.map(b => b.key));
    const differs = (b: Box) => mark && !single && !other.has(b.key);
    const unplaced = verse.draft.flatMap((_, j) => boxes.some(b => b.target.includes(j)) ? [] : [j]);

    function box(b: Box) {
      const marked = props.marking?.selected(b.source);
      return <div key={b.key} className="ac-box" data-diff={differs(b)} data-hit={marked ?? related(b,hit)}
        data-wide={b.target.some(j => verse.draft[j]!.surface.length >= 10)} style={{flexGrow: Math.max(1,b.source.length * .8,b.target.length * .65)}}>
        <bdi lang={sourceLang} dir={direction}>{runs(b.source,(a,c) => a+1 === c).map(part =>
          <span key={part[0]}>{part.map(j => <button type="button" key={j} {...seen(b)} onClick={() => inspect([j],s)}>{verse.original[j]!.surface}</button>)}</span>
        )}</bdi>
        <button type="button" dir="auto" className="ac-target" {...seen(b)} disabled={props.marking?.busy} onClick={() => props.marking ? props.marking.toggle(b.source) : pick(b)} aria-pressed={marked ?? related(b, selection)}>
          {b.target.length ? runs(b.target,(a,c) => a+1 === c).map(part => <span key={part[0]}>{part.map(j => verse.draft[j]!.surface).join(" ")}</span>) : t("al.optionMissing")}
        </button>
      </div>;
    }
    function line(original: boolean) {
      const external = original && version !== "orig";
      const seq = external ? reference?.tokens ?? [] : (original ? verse.original : verse.draft).map((w,j) => ({
        word:w.surface, indices:original ? [j] : [],
      }));
      const tokens = seq.map(({word,indices}, j) => {
        const point = { source: indices, target: original ? [] : [j] };
        const owners = boxes.filter(b => related(b,point));
        const on = related(point, hit) || owners.some(b => related(b,hit));
        return { word, j, point, owner:owners.length===1 ? owners[0]! : point, on, diff:owners.some(differs), key:owners.map(b=>b.key).join("|") || "free"+j };
      });
      return <section className="ac-line">
        {original && props.study && !verse.to ? <label className="ac-select">
          {external ? reference?.name ?? version.toUpperCase() : label}<ChevronDown size={16}/>
          <select aria-label={t("alignCompare.version")} value={version} onChange={e => {setVersion(e.target.value);preview(undefined);}}>
            <option value="orig">{label}</option>
            {refs.labels.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label> : <h3>{original ? label : t("alignCompare.draft").replace("{res}",resource)}</h3>}
        {external && !reference ? <div role="status">{refs.pending ? t("alignCompare.loading") : t("alignCompare.noRef")}
          {!refs.pending && <button type="button" onClick={refs.retry}>{t("alignCompare.retry")}</button>}</div> :
        <p dir={original && !external ? direction : "auto"} lang={original && !external ? sourceLang : undefined}>
          {runs(tokens,(a,b)=>a.key===b.key).map((part,n) => <span key={n}>{n ? " " : ""}<span className="ac-run" data-hit={part[0]?.on} data-diff={part[0]?.diff}>
            {part.map(({word,j,point,owner},k) => <span key={j}>{k>0?" ":""}<button type="button" disabled={original && !point.source.length}
              {...seen(owner)} onClick={()=>original ? inspect(point.source,s) : pick(owner)}>{word}</button></span>)}
          </span></span>)}
        </p>}
      </section>;
    }
    return <article dir={single && !reading ? direction : undefined} key={s.id} aria-label={s.name} data-active={side === (single ? 0 : active)}>
      {!single && <div className="ac-head"><button type="button" aria-haspopup="dialog" aria-label={t("alignCompare.change")+" "+s.name} onClick={()=>openPicker(side)}>{avatar(s)}{s.name}<ChevronDown size={16}/></button>
        <small>{s.pending ? <><Clock3 size={15} aria-hidden/> {t("alignCompare.pending").replace("{res}",resource)}</> : total(boxes.length)}</small></div>}
      {single && s.id === "current" && props.study.history && <LastAlignmentChange history={props.study.history}/>}
      {reading ? <>{line(true)}{line(false)}</> : starts.map((start,b) =>
        <div key={start} className="ac-boxes" dir={direction}>{boxes.filter(x => x.source[0]! >= start && x.source[0]! < (starts[b+1] ?? Infinity)).map(box)}</div>)}
      <div className="ac-end">
        {!reading && !!unplaced.length && <p>{t("al.optionMissing")} · {unplaced.map(j=>verse.draft[j]!.surface).join(" ")}</p>}
        {s.footer}
      </div>
    </article>;
  }

  const chooser = <button type="button" className="ac-pick" onClick={()=>openPicker()}><List size={18}/>{t("alignCompare.select")}</button>;
  const close = () => {setPicker(undefined); setSlot(undefined); choose(undefined);};
  function applyPair(pair: CompareSide[], index: number) {
    const next = pair.map(s => s.id);
    setIds(next);
    props.onPair?.(next);
    setActive(index);
    select(undefined);
    preview(undefined);
    close();
    resetScroll();
  }
  const candidates = sides.filter(s => s.id !== picker?.[1-(slot ?? 0)]?.id &&
    [s.name,s.note].join(" ").toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  return <div className="ac" data-current={props.currentView ? true : undefined} ref={root} data-single={single} data-guide={single ? "al-read" : undefined}>
    {props.header && createPortal(chooser,props.header)}
    {props.marking ? <p className="ac-instruction">{t("al.objectHint")}</p> : <div className="ac-controls">
      {!single && <div className="ac-tabs">{shown.map((s,i) =>
        <div className="ac-tab" key={i}>
          <button type="button" aria-pressed={i === active} onClick={()=>setActive(i)}>
            {avatar(s)}<span className="ac-name">{s.name}</span>
            {s.pending && <Clock3 size={15} aria-label={t("alignCompare.pending").replace("{res}",resource)}/>}
          </button>
          {sides.length > 2 && <button type="button" className="ac-replace" aria-haspopup="dialog"
            aria-label={t("alignCompare.change")+" "+s.name} onClick={()=>openPicker(i)}>
            <ChevronDown size={19} aria-hidden/>
          </button>}
        </div>
      )}</div>}
      <div className="ac-tools">
        {props.currentView && <h3>{shown[0]?.name}</h3>}
        <button type="button" onClick={()=>{setReading(!reading);resetScroll();}}>{reading ? <Grid2X2 size={18}/> : <BookOpen size={18}/>}{t(reading?"alignCompare.grid":"alignCompare.read")}</button>
        {!single && <button type="button" role="switch" aria-checked={mark} onClick={()=>setMark(!mark)}><span/>{t("alignCompare.mark")}</button>}
        {!single && !props.header && chooser}
      </div>
    </div>}
    <div className="ac-grid" style={{gridTemplateRows:!single ? "auto ".repeat((reading ? 2 : starts.length)+2) : undefined}}>
      {shown.map(panel)}
    </div>
    {reviewActions}
    {(picker || choices) && <Dialog open onOpenChange={open=>{if(!open) close();}}>
      <DialogContent className="ac-dialog" showCloseButton={false}>
        <div className="ac-title">
          <DialogTitle>{t(choices ? "alignCompare.word" : slot === undefined ? "alignCompare.select" : "alignCompare.choose")}</DialogTitle>
          <button type="button" aria-label={t("tv.close")} onClick={close}><X size={20}/></button>
        </div>
        {choices && <div className="ac-choices" dir={direction}>{choices.indices.map(i=>
          <button type="button" key={i} onClick={()=>{close();onInspect(i,choices.side);}}>{verse.original[i]!.surface}</button>)}</div>}
        {picker && (slot === undefined ? <>
          {picker.map((s,i)=><button type="button" key={s.id} className="ac-option" onClick={()=>{setSlot(i);setFilter("");}}>
            {avatar(s)}<strong>{s.name}</strong>{t("alignCompare.change")}<ChevronRight size={17}/>
          </button>)}
          <button type="button" className="ac-primary" onClick={()=>applyPair(picker,lastChanged)}>{t("alignCompare.compare")}</button>
        </> : <>
          {!direct && <button type="button" onClick={()=>setSlot(undefined)}><ChevronLeft size={18}/>{t("ao.back")}</button>}
          <input type="search" placeholder={t("alignCompare.search")} aria-label={t("alignCompare.search")} value={filter} onChange={e=>setFilter(e.target.value)}/>
          <div className="ac-list">
            {!candidates.length && <p>{t("alignCompare.empty")}</p>}
            {candidates.map(s=><button type="button" className="ac-option" key={s.id} aria-pressed={s.id===picker[slot]?.id}
              onClick={()=>{
                const next = picker.map((p,i)=>i===slot?s:p);
                if (direct) return applyPair(next,slot);
                setLastChanged(slot);
                setPicker(next);
                setSlot(undefined);
              }}>
              {avatar(s)}<span><strong>{s.name}</strong>{s.note && <small>{s.note}</small>}{s.pending && <small>{t("alignCompare.pending").replace("{res}",resource)}</small>}</span>
            </button>)}
          </div>
        </>)}
      </DialogContent>
    </Dialog>}
  </div>;
}
