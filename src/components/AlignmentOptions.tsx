import { TeamMessages } from "./TalkInVerse";
import { diffWords } from "../domain/reviewItems";
import { AlignmentCompare, type CompareSide } from "./AlignmentCompare";
import type { AlignmentStudyProps } from "./AlignmentStudy";
import { OriginalSummary, OriginalWords } from "./OriginalSummary";
import { type ReactNode, useId, useRef, useState } from "react";
import { Check, History, MessageSquare, Pencil, Plus, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { deriveAlignmentBoxes, orderedAlignedTransIndices } from "@usfm-ast/alignment-box-model";
import type { AlignmentGroup } from "@usfm-tools/types";
import type { AlignmentVerse } from "../dcs/alignmentLoad";
import { useUiLanguage } from "../i18n/language";
import { useT } from "../i18n/messages";
import "./AlignmentOptions.css";

type Option = {
  choice: string;
  by: string;
  groups: AlignmentGroup[];
  supporters: string[];
  holds: string[];
  note?: string;
  at?: string;
  comments?: {who:string;at:string;note:string;key:string}[];
  history?: Option[];
  requests?: { by: string; note: string }[];
};

type Props = {
  options: Option[];
  comparisonOnly?: boolean;
  verse: AlignmentVerse;
  rtl: boolean;
  originalLabel: string;
  onInspect: (index: number, side?: CompareSide) => void;
  study: AlignmentStudyProps;
  resource: string;
  header: HTMLDivElement | null;
  fixLine?: string;
  verseLabel: string;
  approved?: {by:string;oldText:string;newText:string;note?:string};
  affected?: Set<string>;
  onFix?: () => void;
  onComment: (choice:string, text:string) => Promise<boolean>;
  initial?: string[];
  onPair: (ids:string[])=>void;
  nameOf: (login: string) => string;
  me: string;
  busy: boolean;
  onVote: (choice: string, hold: boolean, note?: string) => Promise<boolean>;
  onPropose: () => void;
  onEdit: (choice: string) => void;
  historicalVerse?: AlignmentVerse;
  draftAction?: ReactNode;
};

function phrase(tokens: { surface: string }[], indices: number[]) {
  return indices.map((i, n) => (n && indices[n - 1] !== i - 1 ? "… " : "") + tokens[i].surface).join(" ");
}

// Compare occurrences, not spellings or group order. The box model also supplies
// a singleton when an alternative leaves an original word without a translation.
function compare(verse: AlignmentVerse, options: Option[]) {
  const rows = options.map((option) => {
    const pairs = deriveAlignmentBoxes(verse.original, option.groups, verse.draft).map((box) => {
      const source = box.targetTokenIndices;
      const target = orderedAlignedTransIndices(box, verse.draft);
      return {
        source, target,
        key: source.join(",") + "/" + target.join(","),
        original: phrase(verse.original, source),
        draft: phrase(verse.draft, target),
      };
    });
    return { option, pairs };
  });
  const counts = new Map<string, number>();
  for (const { pairs } of rows) {
    for (const { key } of pairs) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return rows.map((row) => ({
    ...row,
    changes: row.pairs.filter(({ key }) => counts.get(key) !== rows.length),
  }));
}

type TextProps = Pick<Props, "verse" | "rtl" | "originalLabel" | "onInspect">;

function AlignmentText({verse, rtl, originalLabel, onInspect, originals, drafts}: TextProps & {
  originals?: Set<number>; drafts?: Set<number>;
}) {
  const t = useT();
  const sourceName = t(rtl ? "ao.hebrew" : "ao.greek");
  const direction = rtl ? "rtl" : "ltr";
  return (
      <div className="ao-verse">
        <div className="original-pair">
          <p dir="auto">{verse.draft.length ? verse.draft.map((token, i) =>
            <span key={i}>{i ? " " : ""}{drafts?.has(i) ? <mark>{token.surface}</mark> : token.surface}</span>
          ) : verse.text}</p>
          <details>
            <OriginalSummary language={sourceName} />
            <div dir={direction} lang={rtl ? "hbo" : "grc"} role="group" aria-label={originalLabel}>
              <OriginalWords words={verse.original} marked={originals} onInspect={onInspect} />
            </div>
          </details>
        </div>
        {!!(drafts?.size || originals?.size) && (
          <small className="ao-legend">{t("ao.highlighted")}</small>
        )}
      </div>
  );
}

export function AlignmentPreview({groups, author, lastChange, children, ...props}: TextProps & {groups: AlignmentGroup[]; author: string; lastChange?: ReactNode; children?: ReactNode}) {
  const t = useT();
  const {verse, rtl, onInspect} = props;
  return (
    <div className="al-options ao-agreed">
      {author && <strong>{author}</strong>}
      {lastChange}
      <AlignmentText {...props} />
      {children}
      {!!groups.length && <div className="ao-pairs" dir={rtl ? "rtl" : "ltr"}>
        {deriveAlignmentBoxes(verse.original, groups, verse.draft).map(box => {
          const target = phrase(verse.draft, orderedAlignedTransIndices(box, verse.draft));
          return <div className="ao-pair" key={box.id}>
            <bdi lang={rtl ? "hbo" : "grc"} dir={rtl ? "rtl" : "ltr"}>
              {box.targetTokenIndices.map(i => <button key={i} type="button" onClick={() => onInspect(i)}>{verse.original[i]!.surface}</button>)}
            </bdi>
            <span dir="ltr" data-empty={!target || undefined}>{target || t("al.optionMissing")}</span>
          </div>;
        })}
      </div>}
    </div>
  );
}

export function AlignmentOptions(props: Props) {
  const { verse, me } = props;
  return <Comparison key={JSON.stringify([verse.verse, verse.text, me])} {...props} />;
}

function Comparison({ options, comparisonOnly, verse, rtl, originalLabel, onInspect, nameOf, me, busy, onVote, onPropose, onEdit, historicalVerse, draftAction, study, resource, header, fixLine, approved, verseLabel, affected, onFix, onComment, initial, onPair }: Props) {
  const t = useT();
  const language = useUiLanguage();
  const titleId = useId();
  const [showAllLinks, setShowAllLinks] = useState(false);
  const [historyOpen,showHistory] = useState(false);
  const [panel, setPanel] = useState<{ choice: string; mode: "history" | "comment" | "details" | "request" | "support" } | null>(null);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const pending = useRef(false);
  const locked = busy || sending;
  const rows = compare(verse, options);
  const multiple = rows.length > 1;
  const same = multiple && rows.every(({ changes }) => changes.length === 0);
  const list = new Intl.ListFormat(language, { type: "conjunction" });
  const displayName = (login: string) => nameOf(login) || login;
  const names = (users: string[]) => list.format(users.map(displayName));
  const mine = (login: string) => login.trim().toLowerCase() === me.trim().toLowerCase();

  function cancel() {
    setPanel(null);
    setNote("");
    setFailed(null);
  }

  async function vote(choice: string, hold: boolean) {
    if (busy || pending.current || (hold && !note.trim())) return;
    pending.current = true;
    setSending(true);
    setFailed(null);
    try {
      const saved = panel?.mode === "comment" ? await onComment(choice, note.trim()) : await (hold ? onVote(choice, true, note.trim()) : onVote(choice, false));
      if (saved) cancel();
      else setFailed(choice);
    } catch {
      setFailed(choice);
    } finally {
      pending.current = false;
      setSending(false);
    }
  }

  if (!rows.length) return null;
  const active = rows.find(({ option }) => option.choice === panel?.choice);
  const previous = options.find((option) => option.supporters.some(mine));
  const held = options.find((option) => option.holds.some(mine));
  const direction = rtl ? "rtl" : "ltr";
  const name = (option: Option) => option.choice === "current" ? t("ao.current") : option.by
    ? displayName(option.by) : t("al.optionUnnamed").replace("{n}", String(options.indexOf(option) + 1));
  const description = (option: Option) => option.choice === "current" ? t("ao.currentObject")
    : t("ao.proposalObject").replace("{who}", name(option));

  function groupBoxes(option: Option, pairs: typeof rows[number]["pairs"]) {
    return (
      <div className="ao-pairs" dir={direction}>
        {pairs.map((pair) => (
          <div className="ao-pair" key={pair.key}>
            <bdi dir={direction} lang={rtl ? "hbo" : "grc"}>{pair.source.map(i=><button type="button" key={i} onClick={()=>{cancel();onInspect(i,{id:option.choice,name:name(option),groups:option.groups});}}>{verse.original[i]!.surface}</button>)}</bdi>
            <span dir="ltr" data-empty={!pair.draft || undefined}>{pair.draft || t("al.optionMissing")}</span>
          </div>
        ))}
      </div>
    );
  }

  function messages(option: Option) {
    const thread = [
      ...(option.note ? [{who:name(option), at:option.at ?? "", key:"reason", note:option.note, label:t("av.draftExplanation")}] : []),
      ...(option.comments ?? []),
    ];
    return thread.length ? <TeamMessages label={t("al.talkSaid")} messages={thread}/> : null;
  }

  function side(option: Option): CompareSide {
    const { choice, supporters, holds } = option;
    const chosen = supporters.some(mine);
    const pending = affected?.has(choice);
    return {
      id: choice, name:name(option), groups:option.groups, note:option.note, pending,
      footer: <>
        {option.history?.length ? <button type="button" className="ac-history" onClick={()=>{setShowAllLinks(false);setPanel({choice, mode:"history"});}}>
          <History size={17} aria-hidden />{t("al.revisionLink")}
        </button> : null}
        {messages(option)}
        {approved && choice !== "current" && <button type="button" className="ac-history" onClick={()=>showHistory(true)}>{t("alignCompare.viewHistory").replace("{res}",resource)}</button>}
        {pending && <div className="ac-impact">
          <strong>{t("alignCompare.pending").replace("{res}",resource)}</strong>
          <p>{fixLine}</p>
          {t("alignCompare.impact")}
          <button type="button" onClick={onFix}>{t("av.viewDraft")}</button>
        </div>}
        {!comparisonOnly && <>
          <div className="ac-info">
            <small>{supporters.length
              ? t(supporters.length === 1 ? "al.optionOne" : "al.optionMany").replace("{who}", names(supporters))
              : t("al.optionNone")}</small>
            <button type="button" onClick={()=>setPanel({choice,mode:"details"})}>{t(holds.length ? "ao.viewRequest" : "ao.details")}</button>
          </div>
          <div className="ac-votes">
            <button type="button" disabled={locked} onClick={()=>setPanel({choice,mode:"comment"})}><MessageSquare size={17}/>{t("ao.comment")}</button>
            {choice !== "current" && mine(option.by) && chosen ?
            <button type="button" disabled={locked} onClick={()=>onEdit(choice)}><Pencil size={16} aria-hidden />{t("al.editProposal")}</button> :
            <button type="button" className="ac-primary" disabled={chosen || locked || pending}
              onClick={()=>setPanel({choice,mode:"support"})}>
              {chosen && <Check size={18}/>}
              {t(chosen ? "al.optionMine" : choice === "current" ? "al.optionKeep" : "al.optionVote")}
            </button>}
          </div>
        </>}
      </>,
    };
  }

  function dialog() {
    if (!panel || !active) return null;
    const { option, changes, pairs } = active;
    const { choice, by, holds } = option;
    const current = choice === "current";
    const chosen = option.supporters.some(mine);
    const ownRequest = holds.some(mine);
    const { mode } = panel;
    const versions = mode === "history" ? [option, ...(option.history ?? [])] : [];
    const differences = versions.length && !historicalVerse ? compare(verse,versions) : [];
    const canFilter = differences.some(row => row.changes.length > 0 && row.changes.length < row.pairs.length);
    const title = mode === "history" ? t("al.revisionHistory") : mode === "comment" ? t("ao.comment") : mode === "request" ? t("al.optionRequest") : mode === "support" ? t("ao.confirmSupport")
      : current ? t("al.optionCurrent") : by ? t("al.optionBy").replace("{who}", name(option)) : name(option);
    const back = <button type="button" disabled={sending} onClick={cancel}>{t("al.cancel")}</button>;
    return (
      <Dialog open onOpenChange={(open) => { if (!open && !pending.current) cancel(); }}>
        <DialogContent className="ao-dialog" aria-labelledby={titleId} showCloseButton={false}
          onCancel={(event) => { if (pending.current) event.preventDefault(); }}>
          <div className="ao-dialog-title">
            <DialogTitle id={titleId}>{title}</DialogTitle>
            <button type="button" disabled={sending} onClick={cancel}><X size={19} aria-hidden />{t("tv.close")}</button>
          </div>
          {mode === "history" ? <>
            <strong>{name(option)} · {verseLabel} · {resource}</strong>
            {canFilter && <div className="ao-filter">
              <span>{t(showAllLinks ? "al.revisionAll" : "al.optionDiff")}</span>
              <button type="button" onClick={()=>setShowAllLinks(!showAllLinks)}>{t(showAllLinks ? "al.optionDiff" : "al.optionFull")}</button>
            </div>}
            {versions.map((version, index, all) => {
              const row = differences[index] ?? compare(index ? historicalVerse ?? verse : verse, [version])[0]!;
              return <section className="ao-revision" key={version.choice}>
                <h3>{index ? t("al.revisionNumber").replace("{n}", String(all.length-index)) : t("al.revisionNow")}</h3>
                {version.at && <time dateTime={version.at}>{new Date(version.at).toLocaleString(language, {dateStyle:"medium",timeStyle:"short"})}</time>}
                {groupBoxes(version,canFilter && !showAllLinks && row.changes.length ? row.changes : row.pairs)}
                {!!version.supporters.length && <small>{t(version.supporters.length === 1 ? "al.optionOne" : "al.optionMany").replace("{who}",names(version.supporters))}</small>}
                {messages(version)}
              </section>;
            })}
          </> : mode === "details" ? (
            <>
              {current && by && <p>{t("al.optionAuthor").replace("{who}", displayName(by))}</p>}
              {messages(option)}
              {groupBoxes(option, multiple && !same ? changes : pairs)}
              {holds.map((login) => {
                const reason = option.requests?.find((item) => item.by.toLowerCase() === login.toLowerCase())?.note;
                return (
                  <div className="ao-hold" key={login}>
                    <strong>{t("al.optionHoldOne").replace("{who}", displayName(login))}</strong>
                    {reason && <p className="ao-note">{reason}</p>}
                  </div>
                );
              })}
              <div className="ao-detail-actions">
                {!current && mine(by) && !chosen && <button type="button" disabled={locked} onClick={()=>onEdit(choice)}>{t("al.editProposal")}</button>}
                {!chosen && (
                  <button type="button" disabled={locked || (ownRequest && affected?.has(choice))} onClick={() => setPanel({ choice, mode: ownRequest ? "support" : "request" })}>
                    {ownRequest ? t("ao.withdrawSupport") : t("al.optionRequest")}
                  </button>
                )}
                <button type="button" onClick={cancel}>{t("ao.back")}</button>
              </div>
            </>
          ) : mode === "comment" ? <>
            <label>{description(option)}
              <textarea rows={4} autoFocus required value={note} disabled={locked} onChange={e=>setNote(e.target.value)}/>
            </label>
            <div className="ao-dialog-actions">{back}
              <button type="button" className="ao-send" disabled={locked || !note.trim()} onClick={()=>void vote(choice,false)}>{t("al.talkSend")}</button>
            </div>
          </> : mode === "request" ? (
            <>
              <p>{t("ao.wait").replace("{option}", description(option))}</p>
              <label>
                {t("al.optionReason")}
                <textarea rows={3} required autoFocus value={note} disabled={locked} onChange={(e) => setNote(e.target.value)} />
              </label>
              <small>{t(previous ? "al.optionReplaceVote" : "al.optionHint")}</small>
              <div className="ao-dialog-actions">
                {back}
                <button type="button" className="ao-send" disabled={locked || chosen || !note.trim()} onClick={() => void vote(choice, true)}>
                  {t("al.optionRequest")}
                </button>
              </div>
            </>
          ) : (
            <>
              <p>{t("ao.support").replace("{option}", description(option))}</p>
              {previous && !chosen && <p>{t("ao.replace").replace("{option}", name(previous))}</p>}
              {held && <p>{t("ao.withdraw").replace("{option}", description(held))}</p>}
              <div className="ao-dialog-actions">
                {back}
                <button type="button" className="ao-send" disabled={locked || chosen || affected?.has(choice)} onClick={() => void vote(choice, false)}>
                  <Check size={19} aria-hidden />{t(ownRequest ? "ao.withdrawSupport" : "ao.confirm")}
                </button>
              </div>
            </>
          )}
          {failed === choice && <p className="ao-error" role="alert">{t("al.optionFailure")}</p>}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <>
      <AlignmentCompare {...{verse,rtl,originalLabel,study,resource,onInspect,header,initial,onPair}} sides={options.map(side)}/>
      {same && <p className="ao-same">{t("al.optionSame")}</p>}
      {(!comparisonOnly || draftAction) && <div className="ac-propose">
        {!comparisonOnly && <button type="button" className="ac-new" disabled={locked} onClick={onPropose}>
          <Plus size={19} aria-hidden />{t("al.optionPropose")}
        </button>}
        {draftAction}
      </div>}
      {dialog()}
      {approved && historyOpen && <Dialog open onOpenChange={showHistory}>
        <DialogContent className="ac-dialog" showCloseButton={false}>
          <div className="ac-title">
            <DialogTitle>{t("alignCompare.history")}</DialogTitle>
            <button type="button" aria-label={t("tv.close")} onClick={()=>showHistory(false)}><X size={19}/></button>
          </div>
          <strong>{displayName(approved.by)} · {verseLabel} · {t("alignCompare.draft").replace("{res}",resource)}</strong>
          {approved.oldText.includes("\n") || approved.newText.includes("\n") ? <>
            <strong>{t("av.draftOriginal")}</strong><p className="de-compare__text">{approved.oldText}</p>
            <strong>{t("av.draftProposed")}</strong><p className="de-compare__text">{approved.newText}</p>
          </> : <p className="de-compare__text">{diffWords(approved.oldText,approved.newText).map((part,i)=>part.kind==="same" ? part.text :
            part.kind==="added" ? <ins key={i}>{part.text}</ins> : <del key={i}>{part.text}</del>)}</p>}
          {approved.note && <p>{approved.note}</p>}
          <p className="ac-approved">{t("alignCompare.approved")}</p>
        </DialogContent>
      </Dialog>}
    </>
  );
}
