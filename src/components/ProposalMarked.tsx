/**
 * The words a reviewer proposed, with what changed marked against `against` (what the piece says now, in the form of
 * the editor box; when it is not known, how it stood when the proposal was written). Read by the author in the review
 * and in her editors, where «Usar estas palabras» is under it.
 */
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
  const runs: { kind: StyledPart["kind"]; parts: StyledPart[] }[] = [];
  for (const part of diffStyled(before, now)) {
    // A space taken away (from inside a bold, say) is a mark nobody can read: it is left out.
    if (part.kind === "removed" && part.text !== "\n" && !part.text.trim()) continue;
    const last = runs[runs.length - 1];
    if (last && last.kind === part.kind) last.parts.push(part);
    else runs.push({ kind: part.kind, parts: [part] });
  }
  return runs.map((run, index) => {
    const words = run.parts.map((part, at) => styled(part, at));
    return run.kind === "same" ? <span key={index}>{words}</span> : run.kind === "added" ? <ins key={index}>{words}</ins> : <del key={index}>{words}</del>;
  });
}

/** `markdown`: the piece is of an article, whose bold and italics are read, not shown as asterisks. */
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
      {proposal.why ? <p className="rv-comment__text">{proposal.why}</p> : null}
    </div>
  );
}
