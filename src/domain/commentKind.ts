/**
 * What kind of line a comment of a conversation is: a person's, a line of the app, or a decision. Apart from
 * `conversation.ts` so the push Worker can read it too.
 */
import { CHAT_EVENT_SCHEMA, parseChatEvent, type ChatEvent } from "./chatEvent";

export type ThreadItemKind = "humano" | "sistema" | "decision";

/** Remove every `<!-- … -->` (also an unterminated one) and the blank lines left behind. */
export function stripHtmlComments(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!--[\s\S]*$/, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function systemEvent(type: string, summary: string, issue = 0): ChatEvent {
  return { schema: CHAT_EVENT_SCHEMA, type, emitter: "tas", issue, summary };
}

const MERGED_RE = /^Versículos\s+(.+?)\s+de\s+#(\d+)\s+(fusionados|ya estaban)/i;
const APPROVED_RE = /^Aprobado en TAS:\s*«([^»]+)»(?:\s*·\s*subtarea\s*#(\d+))?/;
const LEGACY_CONFLICT_RE = /<!-- tas:verse-conflicts [A-Za-z0-9_-]+ -->/;

/**
 * Plan §6.1. Every non-human comment becomes a typed event, even from an
 * older format, so the view has one render path.
 */
export function classifyComment(body: string | null | undefined): {
  kind: ThreadItemKind;
  text: string;
  event?: ChatEvent;
} {
  const raw = body ?? "";
  const event = parseChatEvent(raw);
  if (event) {
    return { kind: event.decision ? "decision" : "sistema", text: event.summary, event };
  }
  const text = stripHtmlComments(raw);
  if (LEGACY_CONFLICT_RE.test(raw)) {
    const summary = "Conflicto de versículos al cerrar";
    return { kind: "sistema", text: summary, event: systemEvent("verse-conflicts-recorded", summary) };
  }
  const merged = MERGED_RE.exec(text);
  if (merged) {
    const summary =
      merged[3]!.toLowerCase() === "fusionados"
        ? `Versículos ${merged[1]} guardados en el borrador grupal`
        : `Versículos ${merged[1]} ya estaban en el borrador grupal`;
    return { kind: "sistema", text: summary, event: systemEvent("verses-merged", summary, Number(merged[2])) };
  }
  const approved = APPROVED_RE.exec(text);
  if (approved) {
    const summary = `Aprobado: ${approved[1]}`;
    return {
      kind: "sistema",
      text: summary,
      event: systemEvent("step-approved", summary, Number(approved[2]) || 0),
    };
  }
  return { kind: "humano", text };
}

