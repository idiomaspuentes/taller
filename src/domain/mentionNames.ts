/**
 * Lines the app builds with «@login» in them (a decision card, who a wait is for) are also written to Door43, where
 * the «@» is what notifies. A screen says the same line with each person's name; what is stored does not change.
 * What somebody wrote, quoted in the line between «», is left as they wrote it.
 */
const MENTION = /(^|[\s(])@([\w.-]*\w)/g;
/** Lines that are what somebody wrote after a few words of the app's, with no «» around it. */
const AS_TYPED = /^(?:En el glosario|No glossário|Comentario (?:resuelto|reabierto)|Comentário (?:resolvido|reaberto)): /;

/** Applies `change` to what is not inside «», which may hold other «» of its own. */
function outsideQuotes(text: string, change: (part: string) => string): string {
  if (AS_TYPED.test(text)) return text;
  let depth = 0;
  return text
    .split(/([«»])/)
    .map((part) => {
      if (part === "«") depth += 1;
      else if (part === "»") depth = Math.max(0, depth - 1);
      else if (!depth) return change(part);
      return part;
    })
    .join("");
}

/** The people a line mentions, to ask Door43 their names. */
export function mentionedLogins(text: string): string[] {
  const found: string[] = [];
  outsideQuotes(text, (part) => {
    for (const match of part.matchAll(MENTION)) found.push(match[2]!);
    return part;
  });
  return found;
}

export function nameMentions(text: string, nameOf: (login: string) => string): string {
  return outsideQuotes(text, (part) => part.replace(MENTION, (_, before: string, login: string) => before + nameOf(login)));
}
