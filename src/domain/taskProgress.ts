import type { SourceStamp } from "./sourceVersions";

export const TASK_PROGRESS_SCHEMA_V1 = "gateway-task-progress-1" as const;
export const TASK_PROGRESS_SCHEMA = "gateway-task-progress-2" as const;

export type StepRuntime = {
  assignees: string[];
  approvals: string[];
  /**
   * A review whose work went back to its author: who sent it there (a reviewer who asked for changes, or the author,
   * who took it back to correct it). Read only while the work is back; it is not cleared when handed in again.
   */
  returnedBy?: string;
  /**
   * Closed: by whom and when. A step was only ever «done» or not: nothing said who had closed it or on what day,
   * so neither a person's work nor the pace of a book could be read from the plan. Forgotten when the step goes
   * back to its author.
   */
  done?: StepDone;
  /** The sources the step was done against, as they were when it was closed (see `sourceVersions`). */
  sources?: SourceStamp[];
  /**
   * How far the step is, as its tool counts it: verses written, notes translated, items agreed. Said by the tool
   * while the step is open, so the card of the subtarea and the project can show how far the work is without
   * opening it (see `workProgress`).
   */
  work?: StepWork;
  /**
   * The version of the draft at the moment it went back to its author (the head commit of its branch), and who sat
   * in the review then: they are the ones who read that version, so a second round compares against it. Replaced
   * when the draft goes back again; kept when it is handed in again, which is when it is used.
   */
  returned?: StepReturned;
  /**
   * Review by items (notes, questions): what each reviewer has gone through, by login and then by the place of the
   * item, with the stamp of the author's text when it was marked (see `textStamp`). An item counts as reviewed only
   * while its text is still the one that was read, so a second round re-opens by itself what the author changed.
   */
  reviewed?: Record<string, Record<string, string>>;
  /**
   * Who opened the review of a draft handed in again, and when (Abel, 1 December 2026): until a reviewer has, the
   * author may still take back what she sent and change it. Forgotten when the draft goes back to its author.
   */
  opened?: StepDone;
};

export type StepReturned = { sha: string; seated: string[]; approvedHead?: string };

export type StepDone = { by: string; at: string };

/**
 * A subtarea whose work was done before the team came to this app (in translationCore, in a spreadsheet), closed by
 * a migration: where it was done, and when it was brought. It counts for how far a book is, never for its pace: a
 * book brought in a day read as nearly six hundred subtareas finished that week (Ezra and Esther, October 2026).
 */
export type Brought = { from: string; at: string };
/**
 * How far an open step is. `open`, told by a round that closes by agreement, is how many of its points have none yet
 * (its `done` counts agreements, not points, so the points left cannot be worked out from it).
 */
/**
 * `openVerses`: the verses of the points still without agreement, which a task that starts before this one is
 * agreed (`WaitRule.perPerson`) marks, so they are left for last.
 */
/**
 * `short`: of the `open` points, those nobody objected to that only lack answers that count (a person without the
 * level the minimum asks gave hers, Esdras 1:7 on 4 December). They are not a disagreement: someone else must answer.
 */
/**
 * `coordinationAt`: epoch milliseconds per unresolved point, including points due at the same time.
 * How far a step is, as its tool counts it. In a step whose verses Taller deals one at a time (see `verseDeal.ts`):
 * `free`, the verses nobody has to align yet, and `turns`, what each person seated has (verses to review, their own
 * half aligned, and, apart, the verses that came aligned to check), for their card to say what is theirs.
 */
export type StepWork = { done: number; total: number; open?: number; short?: number; openVerses?: number[]; coordinationAt?: number[]; free?: number; turns?: Record<string, { review: number; own: number; check?: number; talk?: number; fix?: number }> };

function normalizeTurns(raw: unknown): StepWork["turns"] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: NonNullable<StepWork["turns"]> = {};
  for (const [login, row] of Object.entries(raw as Record<string, unknown>)) {
    const who = login.trim().toLowerCase();
    const r = row as { review?: unknown; own?: unknown; check?: unknown; talk?: unknown; fix?: unknown } | null;
    if (!who || !r || typeof r !== "object") continue;
    const review = Math.max(0, Math.floor(Number(r.review)) || 0);
    const own = Math.max(0, Math.floor(Number(r.own)) || 0);
    const check = Math.max(0, Math.floor(Number(r.check)) || 0);
    const talk = Math.max(0, Math.floor(Number(r.talk)) || 0);
    const fix = Math.max(0, Math.floor(Number(r.fix)) || 0);
    out[who] = { review, own, ...(check ? { check } : {}), ...(talk ? { talk } : {}), ...(fix ? { fix } : {}) };
  }
  return Object.keys(out).length ? out : undefined;
}

const turnsKey = (turns: StepWork["turns"]) => JSON.stringify(Object.entries(turns ?? {}).sort(([a], [b]) => a.localeCompare(b)));

export type TaskProgressMarker = {
  schema: typeof TASK_PROGRESS_SCHEMA | typeof TASK_PROGRESS_SCHEMA_V1;
  doneStepIds: string[];
  /** Per-step seating and approvals (v2). */
  steps?: Record<string, StepRuntime>;
  /** The work was done elsewhere and brought here (see `Brought`). */
  brought?: Brought;
};

function normalizeBrought(raw: unknown): Brought | undefined {
  const row = raw as Partial<Brought> | null;
  if (!row || typeof row !== "object" || typeof row.at !== "string" || !row.at.trim()) return undefined;
  return { from: typeof row.from === "string" ? row.from.trim() : "", at: row.at.trim() };
}

const MARKER_RE = /<!--\s*gateway-task-progress\s+(\{[\s\S]*?\})\s*-->/;

function normalizeLoginList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw
        .map(String)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}

function normalizeStepRuntimes(raw: unknown): Record<string, StepRuntime> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, StepRuntime> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const id = String(key).trim();
    if (!id || !value || typeof value !== "object") continue;
    const row = value as { assignees?: unknown; approvals?: unknown; returnedBy?: unknown; done?: unknown; sources?: unknown; work?: unknown; returned?: unknown; reviewed?: unknown; opened?: unknown };
    const returnedBy = typeof row.returnedBy === "string" ? row.returnedBy.trim() : "";
    out[id] = {
      assignees: normalizeLoginList(row.assignees),
      approvals: normalizeLoginList(row.approvals),
      ...(returnedBy ? { returnedBy } : {}),
      ...kept({ done: row.done, sources: row.sources, work: row.work, returned: row.returned, reviewed: row.reviewed, opened: row.opened }),
    };
  }
  return Object.keys(out).length ? out : undefined;
}

function normalizeDone(raw: unknown): StepDone | undefined {
  const row = raw as Partial<StepDone> | null;
  if (!row || typeof row !== "object" || typeof row.at !== "string" || !row.at.trim()) return undefined;
  return { by: typeof row.by === "string" ? row.by.trim() : "", at: row.at.trim() };
}

function normalizeSources(raw: unknown): SourceStamp[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: SourceStamp[] = [];
  for (const item of raw as Partial<SourceStamp>[]) {
    if (!item || typeof item !== "object") continue;
    const [kind, repo, path, sha] = [item.kind, item.repo, item.path, item.sha].map((x) => (typeof x === "string" ? x.trim() : ""));
    if (!kind || !repo || !path || !sha) continue;
    const release = typeof item.release === "string" ? item.release.trim() : "";
    out.push({ kind: kind as SourceStamp["kind"], repo: repo!, path: path!, sha: sha!, ...(release ? { release, released: item.released !== false } : {}) });
  }
  return out.length ? out : undefined;
}

function normalizeWork(raw: unknown): StepWork | undefined {
  const row = raw as Partial<StepWork> | null;
  if (!row || typeof row !== "object") return undefined;
  const total = Math.floor(Number(row.total));
  const done = Math.floor(Number(row.done));
  if (!(total > 0) || !Number.isFinite(done)) return undefined;
  const open = Math.floor(Number(row.open));
  const short = Math.floor(Number(row.short));
  const kept = typeof row.open === "number" && open >= 0 ? Math.min(open, total) : undefined;
  const verses = Array.isArray(row.openVerses) ? [...new Set(row.openVerses.map(Number).filter((v) => Number.isInteger(v) && v > 0))].sort((a, b) => a - b) : [];
  const coordinationAt = Array.isArray(row.coordinationAt)
    ? row.coordinationAt.filter((at) => Number.isSafeInteger(at) && at > 0 && at <= 8.64e15).sort((a, b) => a - b)
    : [];
  const free = Math.floor(Number(row.free));
  const turns = normalizeTurns(row.turns);
  return {
    done: Math.min(total, Math.max(0, done)),
    total,
    ...(kept !== undefined ? { open: kept } : {}),
    ...(kept && typeof row.short === "number" && short > 0 ? { short: Math.min(short, kept) } : {}),
    ...(coordinationAt.length ? { coordinationAt } : {}),
    ...(verses.length ? { openVerses: verses } : {}),
    ...(typeof row.free === "number" && free >= 0 ? { free: Math.min(free, total) } : {}),
    ...(turns ? { turns } : {}),
  };
}

/** What is kept of a step besides its seats, as it is read or about to be written: only what is well formed. */
function normalizeReturned(raw: unknown): StepReturned | undefined {
  const row = raw as Partial<StepReturned> | null;
  if (!row || typeof row !== "object" || typeof row.sha !== "string" || !row.sha.trim()) return undefined;
  return { sha: row.sha.trim(), seated: normalizeLoginList(row.seated),
    ...(typeof row.approvedHead === "string" && row.approvedHead.trim() ? { approvedHead: row.approvedHead.trim() } : {}) };
}

/** The marks of a review, only well formed ones: a login, a place and a stamp, all text. */
function normalizeReviewed(raw: unknown): StepRuntime["reviewed"] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, Record<string, string>> = {};
  for (const [login, marks] of Object.entries(raw as Record<string, unknown>)) {
    const who = login.trim().toLowerCase();
    if (!who || !marks || typeof marks !== "object" || Array.isArray(marks)) continue;
    const places: Record<string, string> = {};
    for (const [place, stamp] of Object.entries(marks as Record<string, unknown>)) if (place.trim() && typeof stamp === "string" && stamp.trim()) places[place] = stamp.trim();
    if (Object.keys(places).length) out[who] = { ...(out[who] ?? {}), ...places };
  }
  return Object.keys(out).length ? out : undefined;
}

function kept(row: { done?: unknown; sources?: unknown; work?: unknown; returned?: unknown; reviewed?: unknown; opened?: unknown }): Pick<StepRuntime, "done" | "sources" | "work" | "returned" | "reviewed" | "opened"> {
  const done = normalizeDone(row.done);
  const sources = normalizeSources(row.sources);
  const work = normalizeWork(row.work);
  const returned = normalizeReturned(row.returned);
  const reviewed = normalizeReviewed(row.reviewed);
  const opened = normalizeDone(row.opened);
  return { ...(done ? { done } : {}), ...(sources ? { sources } : {}), ...(work ? { work } : {}), ...(returned ? { returned } : {}), ...(reviewed ? { reviewed } : {}), ...(opened ? { opened } : {}) };
}

export function emptyTaskProgress(): TaskProgressMarker {
  return { schema: TASK_PROGRESS_SCHEMA, doneStepIds: [], steps: undefined };
}

export function parseTaskProgressMarker(body: string | undefined): TaskProgressMarker {
  if (!body) return emptyTaskProgress();
  const match = body.match(MARKER_RE);
  if (!match) return emptyTaskProgress();
  try {
    const parsed = JSON.parse(match[1]) as Partial<TaskProgressMarker> & {
      schema?: string;
    };
    const ids = normalizeLoginList(parsed.doneStepIds);
    const steps = normalizeStepRuntimes(parsed.steps);
    const brought = normalizeBrought(parsed.brought);
    return {
      schema: TASK_PROGRESS_SCHEMA,
      doneStepIds: ids,
      steps,
      ...(brought ? { brought } : {}),
    };
  } catch {
    return emptyTaskProgress();
  }
}

export function encodeTaskProgressMarker(marker: TaskProgressMarker): string {
  const steps = normalizeStepRuntimes(marker.steps);
  const brought = normalizeBrought(marker.brought);
  const body: TaskProgressMarker = {
    schema: TASK_PROGRESS_SCHEMA,
    doneStepIds: [...new Set(marker.doneStepIds.filter(Boolean))],
    ...(steps ? { steps } : {}),
    ...(brought ? { brought } : {}),
  };
  return `<!-- gateway-task-progress ${JSON.stringify(body)} -->`;
}

/** Insert or replace the progress marker in an issue body. */
export function upsertTaskProgressInBody(
  body: string | undefined,
  markerOrIds: TaskProgressMarker | string[],
): string {
  const marker = Array.isArray(markerOrIds)
    ? {
        schema: TASK_PROGRESS_SCHEMA,
        doneStepIds: markerOrIds,
        steps: undefined as TaskProgressMarker["steps"],
      }
    : markerOrIds;
  const current = body ?? "";
  // Whoever writes the progress may not know the work was brought from elsewhere: that is kept, whatever they say.
  const before = marker.brought ? undefined : parseTaskProgressMarker(current).brought;
  const encoded = encodeTaskProgressMarker(before ? { ...marker, brought: before } : marker);
  if (MARKER_RE.test(current)) {
    return current.replace(MARKER_RE, encoded);
  }
  const trimmed = current.replace(/\s*$/, "");
  return trimmed ? `${trimmed}\n\n${encoded}\n` : `${encoded}\n`;
}

export function getStepRuntime(
  marker: TaskProgressMarker,
  stepId: string,
): StepRuntime {
  return marker.steps?.[stepId] ?? { assignees: [], approvals: [] };
}

export function withStepRuntime(
  marker: TaskProgressMarker,
  stepId: string,
  runtime: StepRuntime,
): TaskProgressMarker {
  return {
    schema: TASK_PROGRESS_SCHEMA,
    doneStepIds: marker.doneStepIds,
    steps: {
      ...(marker.steps ?? {}),
      [stepId]: {
        assignees: normalizeLoginList(runtime.assignees),
        approvals: normalizeLoginList(runtime.approvals),
        ...(runtime.returnedBy?.trim() ? { returnedBy: runtime.returnedBy.trim() } : {}),
        // Who sits on a step changes without touching when it was closed, against what, or how far it is: those
        // are carried over.
        ...kept({ done: runtime.done ?? marker.steps?.[stepId]?.done, sources: runtime.sources ?? marker.steps?.[stepId]?.sources, work: runtime.work ?? marker.steps?.[stepId]?.work, returned: runtime.returned ?? marker.steps?.[stepId]?.returned, reviewed: runtime.reviewed ?? marker.steps?.[stepId]?.reviewed, opened: runtime.opened ?? marker.steps?.[stepId]?.opened }),
      },
    },
  };
}

/**
 * A marker about to be saved over another, with what the saving itself says: a step that became done is closed by
 * `by` at `at`; a step that is no longer done (its work went back to its author) forgets who closed it and against
 * which sources. `closed`: the steps that became done, for whoever notes their sources next.
 */
export function stampDoneSteps(before: TaskProgressMarker, after: TaskProgressMarker, by: string, at: string): { marker: TaskProgressMarker; closed: string[] } {
  const was = new Set(before.doneStepIds);
  const is = new Set(after.doneStepIds);
  const closed = after.doneStepIds.filter((id) => !was.has(id));
  const reopened = before.doneStepIds.filter((id) => !is.has(id));
  if (!closed.length && !reopened.length) return { marker: after, closed };
  const steps: Record<string, StepRuntime> = { ...(after.steps ?? {}) };
  for (const id of closed) steps[id] = { ...(steps[id] ?? { assignees: [], approvals: [] }), done: { by: by.trim(), at }, sources: undefined };
  for (const id of reopened) if (steps[id]) {
    const runtime = steps[id]!;
    const returned = runtime.returned;
    steps[id] = { ...runtime, done: undefined, sources: undefined,
      ...(returned?.approvedHead ? { returned: { sha: returned.sha, seated: returned.seated } } : {}) };
  }
  return { marker: { schema: TASK_PROGRESS_SCHEMA, doneStepIds: after.doneStepIds, steps }, closed };
}

/** The sources a closed step was done against, noted on it. */
export function withStepSources(marker: TaskProgressMarker, stepId: string, sources: SourceStamp[]): TaskProgressMarker {
  const runtime = marker.steps?.[stepId];
  if (!runtime || !sources.length) return marker;
  return { ...marker, steps: { ...marker.steps, [stepId]: { ...runtime, sources } } };
}

/**
 * How far an open step is, noted on it. The same marker comes back when there is nothing to say: the step is
 * closed, the count is not one, it is what the subtarea already has, or it is «nothing yet» of a step that never
 * said anything (so nothing is written for nothing: opening a tool to look does not move its subtarea).
 */
export function withStepWork(marker: TaskProgressMarker, stepId: string, work: StepWork): TaskProgressMarker {
  const next = normalizeWork(work);
  if (!stepId || !next || marker.doneStepIds.includes(stepId)) return marker;
  const runtime = marker.steps?.[stepId] ?? { assignees: [], approvals: [] };
  if (runtime.work ? runtime.work.done === next.done && runtime.work.total === next.total && runtime.work.open === next.open && runtime.work.short === next.short && (runtime.work.openVerses ?? []).join() === (next.openVerses ?? []).join() && (runtime.work.coordinationAt ?? []).join() === (next.coordinationAt ?? []).join() && runtime.work.free === next.free && turnsKey(runtime.work.turns) === turnsKey(next.turns) : next.done === 0 && !next.open && !next.coordinationAt && !next.turns) return marker;
  return { ...marker, steps: { ...(marker.steps ?? {}), [stepId]: { ...runtime, work: next } } };
}

/**
 * A person marked as done with their part of a step, or no longer. In a round that everybody answers (a step that
 * closes by consensus) it says who has answered everything; the step stays open for the others.
 */
export function withStepApproval(marker: TaskProgressMarker, stepId: string, login: string, on: boolean): TaskProgressMarker {
  const user = login.trim().toLowerCase();
  if (!stepId || !user || marker.doneStepIds.includes(stepId)) return marker;
  const runtime = getStepRuntime(marker, stepId);
  if (runtime.approvals.some((a) => a.toLowerCase() === user) === on) return marker;
  return withStepRuntime(marker, stepId, { ...runtime, approvals: on ? [...runtime.approvals, login.trim()] : runtime.approvals.filter((a) => a.toLowerCase() !== user) });
}

/** What a reviewer has marked as reviewed in a step: the stamp of each place's text when it was marked. */
export function reviewMarksOf(marker: TaskProgressMarker, stepId: string, login: string): Record<string, string> {
  return getStepRuntime(marker, stepId).reviewed?.[login.trim().toLowerCase()] ?? {};
}

/**
 * A place marked as reviewed by `login` with the stamp of the text that was read, or (`stamp` null) taken back. The
 * same marker comes back when it already says so. Read again before saving, so what another process wrote is kept.
 */
export function withReviewMark(marker: TaskProgressMarker, stepId: string, login: string, place: string, stamp: string | null): TaskProgressMarker {
  const who = login.trim().toLowerCase();
  if (!stepId || !who || !place.trim()) return marker;
  const runtime = getStepRuntime(marker, stepId);
  const mine = { ...(runtime.reviewed?.[who] ?? {}) };
  if ((stamp ?? undefined) === mine[place]) return marker;
  if (stamp) mine[place] = stamp;
  else delete mine[place];
  const reviewed = { ...(runtime.reviewed ?? {}), [who]: mine };
  if (!Object.keys(mine).length) delete reviewed[who];
  // `withStepRuntime` keeps what is not given: the marks are written whole here, even when none is left.
  const next = withStepRuntime(marker, stepId, { ...runtime, reviewed: undefined });
  const row = { ...next.steps![stepId]! };
  if (Object.keys(reviewed).length) row.reviewed = reviewed;
  else delete row.reviewed;
  return { ...next, steps: { ...next.steps, [stepId]: row } };
}

export function isStepDone(marker: TaskProgressMarker, stepId: string): boolean {
  return marker.doneStepIds.includes(stepId);
}

export function toggleStepDone(
  marker: TaskProgressMarker,
  stepId: string,
): TaskProgressMarker {
  const set = new Set(marker.doneStepIds);
  if (set.has(stepId)) set.delete(stepId);
  else set.add(stepId);
  return {
    schema: TASK_PROGRESS_SCHEMA,
    doneStepIds: [...set],
    steps: marker.steps,
  };
}

export function markStepDone(
  marker: TaskProgressMarker,
  stepId: string,
): TaskProgressMarker {
  if (marker.doneStepIds.includes(stepId)) return marker;
  return {
    schema: TASK_PROGRESS_SCHEMA,
    doneStepIds: [...marker.doneStepIds, stepId],
    steps: marker.steps,
  };
}

export function allStepsDone(
  stepIds: string[],
  marker: TaskProgressMarker,
): boolean {
  if (!stepIds.length) return true;
  return stepIds.every((id) => marker.doneStepIds.includes(id));
}
