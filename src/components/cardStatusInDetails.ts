import type { CardState } from "../domain/cardSituation";
import type { BoardCard } from "../domain/myTasksBoard";

/**
 * Whether «Ver detalles» opens with the card's status line (`cardWords().line`). The line left the face of the card
 * (proposal C, 30 November): the button, the group and the bar say most of it. It comes back first in the panel only
 * where it says something the card no longer does: whose draft is reviewed, that a draft came back, who corrected,
 * what arrived of a reading. Where it only repeats the button («Escriba su traducción…» beside «Seguir con mi
 * borrador») or the group («Libre para su equipo.» under «Libres»), it stays out.
 */
const SAYS_MORE: Record<CardState, boolean> = {
  // Repeat the button or the group.
  free: false,
  toStart: false,
  ownStep: false,
  finishStep: false,
  correcting: false,
  toDeliver: false,
  groupToDeliver: false,
  groupOffered: false,
  reviewOffered: false,
  decide: false,
  // Only the line says it.
  reviewing: true,
  changesAsked: true,
  yourAgreement: true,
  correctedLook: true,
  proposals: true,
  paused: true,
  nextBook: true,
  held: true,
  noReviewer: true,
  beingReviewed: true,
  askedChanges: true,
  authorCorrecting: true,
  authorDelivers: true,
  othersApprove: true,
  othersTurn: true,
  groupWaits: true,
  cannotTake: true,
  groupNotYet: true,
  answered: true,
  coordination: false,
  noAgreement: false,
  // On the face too: without it the card waits with nothing said, as #2773 stayed in «Esperan» (3 December).
  needsCounted: false,
  // Said on the face of the card, as «noAgreement»: without it «Corregir mi borrador» reads as a mistake found.
  unopened: false,
  approved: true,
  done: true,
  withdrawn: true,
  // Of a reading: what arrived. Without arrivals it is the package's «Lea con su equipo…», the button again.
  group: true,
};

export function statusInDetails(card: Pick<BoardCard, "situation" | "arrivals">): boolean {
  const { state } = card.situation;
  if (state === "group") return Boolean(card.arrivals);
  return SAYS_MORE[state];
}
