/**
 * The organization's own account, «Taller», which posts what the app says by itself (`systemComment.ts`). Its marks
 * (`requestedBy`, `key`) are read only on its own comments: anybody may write them by hand in theirs.
 */
import { tallerConfig } from "../../taller.config";
import { parseChatEvent } from "./chatEvent";

/** The login of the Taller account, lower case (see `botLogin` in `taller.config.ts`). */
export const BOT_LOGIN = (tallerConfig.botLogin ?? "taller").trim().toLowerCase();

type Authored = { user?: { login?: string } | null; body?: string | null };

const lower = (login: string | undefined | null) => (login ?? "").trim().toLowerCase();

/** Whether Taller posted this comment. */
export function isBotComment(comment: Authored, bot = BOT_LOGIN): boolean {
  return Boolean(bot) && lower(comment.user?.login) === bot;
}

/**
 * Who a comment is of, for whoever reads who did what (what is theirs is not news to them, a mention they answered…):
 * the person whose action made Taller post it, or else its author. Only Taller's own comments are read for it: the
 * mark on a person's comment is whatever they wrote, and it is still theirs.
 */
export function causedBy(comment: Authored, bot = BOT_LOGIN): string {
  const author = comment.user?.login ?? "";
  if (!isBotComment(comment, bot)) return author;
  return parseChatEvent(comment.body)?.requestedBy ?? author;
}

/** The key that makes a comment of the app posted once, when Taller posted it. */
export function botKey(comment: Authored, bot = BOT_LOGIN): string {
  return isBotComment(comment, bot) ? (parseChatEvent(comment.body)?.key ?? "") : "";
}
