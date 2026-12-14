import type { CheckAnswer } from "./checklist";
import type { ProposalView } from "./checkProposal";

/**
 * One proposal per note (Abel, 27 October): a team that disagreed with a proposal wrote another one, and ended up
 * voting between two or three similar texts instead of writing one together. Now what anybody else writes about a
 * note that already has a proposal is an adjustment to it, which its author accepts or not; whoever coordinates the
 * team settles what stays in dispute. Read here; `proposalsOf` (by agreement of all) applies it.
 */

/**
 * From when a proposal written beside another one is read as an adjustment to it. Notes that had two or more
 * proposals before keep them as options until they are resolved: the team may already have chosen among them.
 */
export const SINGLE_PROPOSAL_FROM = "2026-10-27T21:05:00Z";

/** The row by which the author of a proposal (or whoever coordinates the team) does not accept an adjustment. */
export const ADJUSTMENT_SAYS = "@ajuste";

export function adjustmentDeclined(adjustmentId: string, by: string, at: string, note?: string): CheckAnswer {
  return { itemId: adjustmentId, questionId: ADJUSTMENT_SAYS, value: "no", by, at, ...(note?.trim() ? { note: note.trim() } : {}) };
}

/**
 * The «no» to a proposal with no questions to check it with (a change of a text). Not the question it was proposed
 * from: one proposed from «Otra cosa» has a mark of the app there, which is read as no mark.
 */
export const CHANGE_DOUBTED = "duda";

/**
 * What a person says of one question of a proposal (27 October): a proposal is checked as the note is, with the
 * step's questions, instead of being chosen with a touch. `versionId` is the version they read.
 */
export function proposalMark(versionId: string, questionId: string, by: string, at: string, value: "yes" | "no", note?: string): CheckAnswer {
  return { itemId: versionId, questionId, value, by, at, ...(note?.trim() ? { note: note.trim() } : {}) };
}

/**
 * Which of the proposals of one item are its options and which adjust one of them. `roots`: the first version of
 * each chain of versions, oldest first. `live`: whether a chain still stands (not taken back, not carried out).
 * `rootOf`: the chain a version belongs to. `declined`: an adjustment its option's author did not accept, which is
 * not the proposal even if that option is taken back. `closed`: when a chain was carried out, or left aside by
 * whoever coordinates; it is no option any more, but what was written about it until then still adjusts it.
 *
 * An adjustment names the version it was written over (`suggests`). One that names none, written since
 * `SINGLE_PROPOSAL_FROM` when the item already had a proposal (two people proposing at once), adjusts the first
 * option. When the option an adjustment was written for is taken back, the first adjustment still waiting is the
 * proposal, and the rest adjust it.
 */
export function optionsAndAdjustments(
  roots: ProposalView[],
  live: (rootId: string) => boolean,
  rootOf: (versionId: string) => string,
  declined: (rootId: string) => boolean = () => false,
  closed: (rootId: string) => string | undefined = () => undefined,
  decisions: CheckAnswer[] = [],
) {
  const options: string[] = [];
  const adjusts = new Map<string, string>();
  const round = new Map<string, number>();
  let current = 0;
  // The options and the closed proposals, in the order written: what an adjustment can be about.
  const targets: string[] = [];
  for (const root of roots) {
    const id = root.proposal.id;
    if (!closed(id) && !live(id)) continue;
    // A decision settles all options then on the table, even before the chosen text is written.
    // Keep the earlier options for their history, but start with no adjustment targets.
    if (decisions.some((row) => targets.includes(rootOf(row.itemId)) && Date.parse(row.at) < Date.parse(root.at))) {
      targets.length = 0;
      current++;
    }
    round.set(id, current);
    if (closed(id)) {
      targets.push(id);
      continue;
    }
    const open = (option: string) => Date.parse(root.at) <= Date.parse(closed(option) ?? root.at);
    const target = root.proposal.suggests ? rootOf(root.proposal.suggests) : undefined;
    const named = target === undefined ? undefined : targets.includes(target) ? target : adjusts.get(target);
    const first = targets.find(open);
    if (named && targets.includes(named) && open(named)) adjusts.set(id, named);
    else if ((root.proposal.suggests || root.at >= SINGLE_PROPOSAL_FROM) && first) adjusts.set(id, first);
    else if (!(root.proposal.suggests && declined(id))) {
      options.push(id);
      targets.push(id);
    }
  }
  return { options, adjusts, round };
}
