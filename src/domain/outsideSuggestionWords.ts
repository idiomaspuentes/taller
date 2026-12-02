/**
 * What somebody who suggested a change from outside the organization is told, in the issue where they suggested it.
 * Only words: the push Worker builds these comments of the Taller account too (`systemComment.ts`).
 */

/** What the person is told when their suggestion is taken to the team. */
export function takenComment(ref: string): string {
  return `Gracias. Tu sugerencia para ${ref} pasó al equipo de traducción, que la decide con su texto original y las demás traducciones. Te avisamos aquí lo que se decida.`;
}

/** What the person is told when it does not go ahead, with the reason whoever looked at it gave. */
export function refusedComment(reason: string): string {
  return `Gracias por tu sugerencia. No la llevamos al equipo de traducción: ${reason.trim()}`;
}

/** What the person is told when the team has decided. */
export function decidedComment(outcome: string, ref: string, text: string): string {
  if (outcome === "aceptada") return `El equipo aceptó tu sugerencia. ${ref} queda así:\n\n> ${text}\n\nGracias por ayudar.`;
  if (outcome === "caducada") return `El versículo ${ref} cambió mientras el equipo decidía tu sugerencia, y ya no se aplica tal como estaba. Si todavía hace falta, puedes sugerirla de nuevo sobre el texto de ahora.`;
  return `El equipo decidió dejar ${ref} como está. Gracias por tu sugerencia.`;
}
