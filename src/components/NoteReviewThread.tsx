import type { ReactNode } from "react";
import { MessageSquare } from "lucide-react";
import { useUiLanguage } from "../i18n/language";
import { useT } from "../i18n/messages";
import "./NoteReviewThread.css";

export function NoteReviewThread({ count, children, verse }: { count: number; verse?: string; children: ReactNode }) {
  const t = useT();
  if (!count) return null;
  return (
    <section className="note-thread">
      <h3>
        {verse && <span className="note-thread__verse">{t("rv.verseRef").replace("{ref}", verse)}</span>}
        <MessageSquare size={17} aria-hidden />
        {t(count === 1 ? "rv.metaCommentsOne" : "rv.metaCommentsMany").replace("{n}", String(count))}
      </h3>
      {children}
    </section>
  );
}

export function CommentHeader({ author, at, edited, children, card = true }: {
  card?: boolean;
  author: string;
  at: string;
  edited?: boolean;
  children?: ReactNode;
}) {
  const t = useT();
  const language = useUiLanguage();
  const date = at ? new Date(at).toLocaleDateString(language, { day: "numeric", month: "short" }) : "";
  return (
    <p className="rv-comment__meta">
      {card && author && <span className="review-initial" aria-hidden>{Array.from(author.replace(/^@/, ""))[0]?.toLocaleUpperCase(language)}</span>}
      <span className="rv-comment__who">{author}</span>
      <span className="rv-comment__when">{[date, edited ? t("rv.edited") : ""].filter(Boolean).join(" · ")}</span>
      {children}
    </p>
  );
}
