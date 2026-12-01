import { scopeKey } from "./scope";

/**
 * What the button of each card in «Mis tareas» says, kept in this device for «Mi trabajo» (Abel, 1 December 2026):
 * a task still open is entered from there with the same words as from its card («Seguir revisando el borrador de
 * Bea»), not a «Entrar a la tarea» that says nothing of what comes. «Mi trabajo» does not build the board of «Mis
 * tareas»; that screen writes these each time its list is read, and only for cards whose button opens the task.
 */
export type CardButtons = Record<string, string>;

const PREFIX = "gt-card-buttons:";

export type ButtonsPlace = { host: string; username: string; pmOrg: string; language: string };

export const cardButtonsKey = (where: ButtonsPlace): string =>
  `${PREFIX}${scopeKey()}${[where.host, where.username.toLowerCase(), where.pmOrg, where.language].join("|")}`;

export function keepCardButtons(where: ButtonsPlace, buttons: CardButtons): void {
  try {
    localStorage.setItem(cardButtonsKey(where), JSON.stringify(buttons));
  } catch {
    /* A full or private device: «Mi trabajo» says «Entrar a la tarea». */
  }
}

export function keptCardButtons(where: ButtonsPlace): CardButtons {
  try {
    const raw = JSON.parse(localStorage.getItem(cardButtonsKey(where)) ?? "null") as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((row): row is [string, string] => typeof row[1] === "string" && Boolean(row[1].trim())));
  } catch {
    return {};
  }
}
