/**
 * The words a reviewer proposed, with what changed marked against `against` (what the piece says now, in the form of
 * the editor box; when it is not known, how it stood when the proposal was written). Read by the author in the review
 * and in her editors, where «Usar estas palabras» is under it.
 */
import { BookOpen, Link2 } from "lucide-react";
import { bookLabel } from "../domain/books";
import { useUiLanguage } from "../i18n/language";
import { useT } from "../i18n/messages";
import { diffWords } from "../domain/reviewItems";
import { diffStyled, showsChange, type StyledPart } from "../domain/markedMarkdown";
import type { PieceText, Proposal } from "../domain/reviewProposals";

export function markedWords(before: string, now: string): React.ReactNode[] {
  return diffWords(before, now).map((part, index) => (part.kind === "same" ? part.text : part.kind === "added" ? <ins key={index}>{part.text}</ins> : <del key={index}>{part.text}</del>));
}

/** A word as it reads: bold or italic as the text has it, and a line end as a line end. */
function styled(part: StyledPart, key: number): React.ReactNode {
  if (part.text === "\n") return <br key={key} />;
  const italic = part.i ? <em>{part.text}</em> : part.text;
  return part.b ? <strong key={key}>{italic}</strong> : part.i ? <em key={key}>{part.text}</em> : part.text;
}

/** `markedWords` for the text of an article: compared as it reads, not as its markdown (see `diffStyled`). */
export function markedMarkdown(before: string, now: string): React.ReactNode[] {
  const runs: { kind: StyledPart["kind"]; href?: string; parts: StyledPart[] }[] = [];
  for (const part of diffStyled(before, now)) {
    // A space taken away (from inside a bold, say) is a mark nobody can read: it is left out.
    if (part.kind === "removed" && part.text !== "\n" && !part.text.trim()) continue;
    const last = runs[runs.length - 1];
    if (last && last.kind === part.kind && last.href === part.href) last.parts.push(part);
    else runs.push({ kind: part.kind, href: part.href, parts: [part] });
  }
  // A label can have both unchanged and deleted words. Keep one icon for the whole reference.
  const groups: { href?: string; text: string; children: React.ReactNode[] }[] = [];
  runs.forEach((run, index) => {
    const words = run.parts.map((part, at) => styled(part, at));
    const content = run.kind === "same" ? <span key={index}>{words}</span> : run.kind === "added" ? <ins key={index}>{words}</ins> : <del key={index}>{words}</del>;
    const previous = groups[groups.length - 1];
    const text = run.parts.map(part => part.text).join("");
    if (previous && previous.href === run.href) {
      previous.children.push(content);
      previous.text += text;
    } else groups.push({ href: run.href, text, children: [content] });
  });
  const targets = new Map<string, Set<string>>();
  for (const { href, text } of groups) {
    if (!href) continue;
    if (!targets.has(text)) targets.set(text, new Set());
    targets.get(text)!.add(href);
  }
  return groups.map((group, i) => group.href
    ? <ReadingLink key={i} href={group.href} distinguish={targets.get(group.text)!.size > 1}>{group.children}</ReadingLink>
    : <span key={i}>{group.children}</span>);
}

/** Relative references belong to the resource, not to the current browser URL. */
function ReadingLink({ href, distinguish, children }: { href: string; distinguish: boolean; children: React.ReactNode }) {
  const language = useUiLanguage();
  const ref = /(?:^|\/)(?:([a-z0-9]{3})\/)?(\d+)\/(\d+)(?:\.md)?$/i.exec(href);
  const book = ref?.[1] ? bookLabel(ref[1].toUpperCase(), language) + " " : "";
  const reference = ref ? book + Number(ref[2]) + ":" + Number(ref[3]) : undefined;
  const resource = /^rc:\/\/([^/]+)\/([^/]+)\/(.*)/i.exec(href);
  const detail = reference ?? (resource
    ? [resource[2]!.toUpperCase(), resource[1], resource[3]!.split("/").at(-1)?.replaceAll("-", " ")].join(" · ")
    : href.replace(/^https?:\/\//, "").split(/[?#]/)[0]?.replace(/^(?:\.\.?\/)+/, "").replace(/\.md$/, ""));
  const Icon = ref ? BookOpen : Link2;
  const label = <><Icon size="0.9em" aria-hidden />{children}{distinguish && <small> ({detail})</small>}</>;
  if (/^https?:\/\//i.test(href)) {
    return <a className="proposal-link" href={href} target="_blank" rel="noopener noreferrer">{label}</a>;
  }
  return <span className="proposal-link" title={reference}>{label}</span>;
}

/** Help proposals are compared as the reader sees them. */
export function ProposalMarked({ proposal, against, markdown = false }: { proposal: Proposal; against?: PieceText; markdown?: boolean }) {
  const t = useT();
  const was = against ?? proposal.over;
  const marked = markdown ? markedMarkdown : markedWords;
  // Only the format changes (a bold put right, a line made an item of a list): nothing would be marked, and it is said.
  const formatOnly =
    markdown &&
    (was.text !== proposal.words.text || (was.secondary ?? "") !== (proposal.words.secondary ?? was.secondary ?? "")) &&
    !showsChange(diffStyled(was.text, proposal.words.text)) &&
    (proposal.words.secondary === undefined || !showsChange(diffStyled(was.secondary ?? "", proposal.words.secondary)));
  return (
    <div className="rv-proposal-read" data-proposal-read>
      <p className="rv-comment__lead">{t("rv.proposes")}</p>
      <p className="rv-comment__text ab-marked">{marked(was.text, proposal.words.text)}</p>
      {proposal.words.secondary !== undefined ? <p className="rv-comment__text ab-marked">{marked(was.secondary ?? "", proposal.words.secondary)}</p> : null}
      {formatOnly ? <p className="rv-comment__text pu__format">{t("rv.formatOnly")}</p> : null}
      {proposal.why?.trim() && (
        <div className="rv-proposal-reason">
          <p className="rv-comment__lead">{t("nr.why")}</p>
          <p className="rv-comment__text">{proposal.why}</p>
        </div>
      )}
    </div>
  );
}
