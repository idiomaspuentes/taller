import type { BoardCard } from "./myTasksBoard";
import { findSolverApp, isUrlSolver, resolveSolverForIssue } from "./solvers";
import type { SolverApp, SolversCatalog } from "./solvers";

/**
 * The tool a card's button opens: its step's, its task's, or the one the subtarea itself names. Shared by «Mis
 * tareas» and «Mi trabajo», whose buttons must say the same (an outside tool says «se abre aparte»).
 */
export function cardTool(card: BoardCard, catalog: SolversCatalog): SolverApp | undefined {
  const step = card.action.kind === "begin" || card.action.kind === "continue" ? card.action.step : undefined;
  const id = step?.solverAppId ?? card.task?.solverAppId;
  return id ? findSolverApp(catalog, id) : card.bucket ? resolveSolverForIssue(catalog, card.bucket.board, card.issue) : undefined;
}

/** Whether the card's tool opens outside Taller. */
export function cardOpensOutside(card: BoardCard, catalog: SolversCatalog): boolean {
  const app = cardTool(card, catalog);
  return Boolean(app && (app.openMode === "external" || isUrlSolver(app)));
}
