import type { WorkPath } from "../domain/workPath";

/**
 * Where on its way a piece of work is: one segment per step of its path in the phase (done, now, still to come),
 * measured in `em`, so they grow with the letter. Only the bar: the words under it («Ahora: Borrador · Sigue: Revisión
 * en pares») left the card on 30 November (proposal C); the steps, named, are under «Ver detalles».
 */
export function PathBar({ path }: { path: WorkPath }) {
  return (
    <div className="task-card__path">
      <span className="task-card__path-bar" aria-hidden>
        {path.segments.map((segment, at) => (
          <span key={`${segment.taskId}:${segment.step.id}:${at}`} className="task-card__path-seg" data-state={segment.state} />
        ))}
      </span>
    </div>
  );
}
