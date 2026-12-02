import { openedFromScreen } from "../domain/returnTo";
import type { MessageKey } from "../i18n/messages";

/**
 * What a tool's way back says: the screen it goes back to. Opened from «Mi trabajo», it said «Volver a mis tareas»
 * and went to «Mi trabajo» (Abel, 2 December 2026: never to «Mis tareas» from there).
 */
export function backWord(t: (key: MessageKey) => string, key: MessageKey = "fa.back"): string {
  return openedFromScreen() === "mi-trabajo" ? t("mw.back") : t(key);
}
