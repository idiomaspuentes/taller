import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Link2, SpellCheck, Undo2 } from "lucide-react";
import type { HelpCheck } from "../domain/helpChecks";
import { linkName, referenceEdits, translatedLink, type LinkContext, type SourceLink } from "../domain/passageLinks";
import { useT } from "../i18n/messages";

export type NotePreview = {
  lost: SourceLink[];
  context?: LinkContext;
  insert: (link: SourceLink) => string | undefined;
};

type Props = NotePreview & {
  text: string;
  checks: HelpCheck[];
  messageOf: (check: HelpCheck) => string;
  change: (next: string) => void;
};

type Ignored = { id: string; start: number; end: number };

// Follow an ignored fragment when edits before it move it. Editing the fragment reopens it.
function shiftIgnored(before: string, after: string, ignored: Ignored[]) {
  let left = 0, right = 0;
  const limit = Math.min(before.length, after.length);
  while (left < limit && before[left] === after[left]) left++;
  while (right < limit - left && before[before.length-1-right] === after[after.length-1-right]) right++;
  const shift = after.length - before.length;
  return ignored.flatMap(item => {
    if (item.end < left) return [item];
    if (item.start > before.length - right) return [{...item, start:item.start + shift, end:item.end + shift}];
    return [];
  });
}

export function NoteSuggestions({ text, lost, context, insert, checks, messageOf, change }: Props) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const [ignoredLinks, setIgnoredLinks] = useState<string[]>([]);
  const [muted, setMuted] = useState<{text: string; items: Ignored[]}>({text, items: []});
  const [undo, setUndo] = useState<{before: string; after: string; label: string} | null>(null);
  const ignored = muted.text === text ? muted.items : shiftIgnored(muted.text, text, muted.items);
  useEffect(() => {
    if (muted.text !== text) setMuted({text, items: ignored});
    if (undo && undo.after !== text) setUndo(null);
    if (ignoredLinks.some(target => !lost.some(link => link.target === target))) {
      setIgnoredLinks(ignoredLinks.filter(target => lost.some(link => link.target === target)));
    }
  }, [text, undo, muted, ignored, lost, ignoredLinks]);

  const links = lost.filter(link => !ignoredLinks.includes(link.target));
  const edits: HelpCheck[] = context ? referenceEdits(text, context).map(edit => ({
    ...edit, id: "link-label", fix: "auto", excerpt: "", message: { key: "ab.preview.reference" },
  })) : [];
  const issues = [...edits, ...checks].filter(c => !ignored.some(i => i.id === c.id && i.start === c.start && i.end === c.end));
  const total = links.length + issues.length;
  const more = total - 2;
  const visible = expanded ? issues : issues.slice(0, Math.max(0, 2 - links.length));
  const plain = (part: string) => part.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  const remember = (label: string, after: string) => setUndo({label, before: text, after});

  return <>
    {undo && undo.after === text && <div className="note-suggestion note-applied" role="status">
      {undo.label}
      <button type="button" onClick={() => { change(undo.before); setUndo(null); }}><Undo2 size={16} aria-hidden />{t("hc.undo")}</button>
    </div>}
    {(expanded ? links : links.slice(0, 2)).map((link, index) => {
      const name = linkName(context ? translatedLink(link, context) : link);
      return <div className="note-suggestion note-option" key={link.target + index}>
        <strong><Link2 size={17} aria-hidden />{t("ab.preview.missing").replace("{link}", name)}</strong>
        <div className="note-actions">
          <button type="button" className="note-ignore" onClick={() => { setIgnoredLinks([...ignoredLinks, link.target]); }}>{t("ab.preview.ignore")}</button>
          <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => {
            const after = insert(link);
            if (after && after !== text) remember(t("ab.preview.inserted").replace("{link}", name), after);
          }}>{t("mde.insert")}</button>
        </div>
      </div>;
    })}
    {visible.map(check => {
      const {start, end, replacement} = check;
      const prefix = plain(text.slice(0, start)).replace(/\[$/, ""), suffix = plain(text.slice(end)).replace(/^\]\([^)]+\)/, "");
      const removed = text.slice(start, end);
      return <div className="note-suggestion note-option note-fix" key={check.id + "-" + start}>
        <strong><SpellCheck size={18} aria-hidden />{check.id === "space-before" && text[end] === "," ? t("ab.preview.comma") : messageOf(check)}</strong>
        <div className="note-actions">
          <button type="button" className="note-ignore" onClick={() => setMuted({text, items: [...ignored, {id:check.id, start, end}]})}>{t("ab.preview.ignore")}</button>
          {check.fix === "auto" && replacement !== undefined && <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => {
            const next = text.slice(0, start) + replacement + text.slice(end);
            remember(t("hc.fixed"), next);
            change(next);
          }}>{t("ab.preview.apply")}</button>}
        </div>
        {check.fix === "auto" ? <p className="note-change">
          {prefix.length > 36 ? "…" : ""}{prefix.slice(-36)}
          {removed && <del>{removed.replace(/ /g, "·")}</del>}
          {replacement && <ins>{replacement.replace(/ /g, "·")}</ins>}
          {suffix.slice(0,36)}{suffix.length > 36 ? "…" : ""}
        </p> : <><p>{check.excerpt}</p>{check.why && <details><summary>{t("hc.why")}</summary>{check.why}</details>}</>}
      </div>;
    })}
    {more > 0 && <button type="button" className="note-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? t("af.seeLess") : t("hc.more").replace("{n}", String(more))}
      {expanded ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
    </button>}
  </>;
}
