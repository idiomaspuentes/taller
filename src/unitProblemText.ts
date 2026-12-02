import { scopeLabel } from "./domain/resourceNames";
import type { AssignmentsDoc } from "./domain/types";
import type { UnitCheckId, UnitProblem } from "./domain/unitPublish";
import { translate, type MessageKey } from "./i18n/messages";
import { PROBLEM_KEY as DOMAIN_PROBLEM_KEY } from "./domain/unitProblemKeys";

/** The sentence of each check a unit can fail (the keys live in the domain, which the push Worker reads too). */
export const PROBLEM_KEY = DOMAIN_PROBLEM_KEY as Record<UnitCheckId, MessageKey>;

/**
 * A failed check as one line of a conversation: «TPL: faltan versículos 3, 4». Written in Spanish, like everything
 * the app posts; the conversation shows it in the reader's language.
 */
export function problemLine(problem: UnitProblem, board: Pick<AssignmentsDoc, "settings"> | null | undefined): string {
  const where = problem.where.length ? ` ${problem.where.slice(0, 12).join(", ")}${problem.where.length > 12 ? "…" : ""}` : "";
  return `${problem.resource ? `${scopeLabel(problem.resource, board?.settings?.resourceNames, "es")}: ` : ""}${translate("es", PROBLEM_KEY[problem.id])}${where}`;
}
