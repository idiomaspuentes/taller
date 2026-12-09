import type { ReactNode } from "react";
import { useT } from "../i18n/messages";

/** Keep the full alignment available without pushing the conversation off screen. */
export function ConversationReference({ folded, children }: { folded: boolean; children: ReactNode }) {
  const t = useT();
  if (!folded) return <>{children}</>;
  return (
    <details className="al-conversation-reference" data-guide="al-read">
      <summary>{t("al.conversationReference")}</summary>
      {children}
    </details>
  );
}
