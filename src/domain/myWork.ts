import type { DcsIssue } from "@ip-lms/dcs-client";
import { issueProjectId } from "./myTasks";
import { parseTaskProgressMarker } from "./taskProgress";
import { isAutomaticComment } from "./chatEvent";

/**
 * «Mi trabajo» (Abel, 1 December 2026): what a person did or is doing, in three lists, each with its count.
 *  - «Mías»: subtareas assigned to the person, finished or not;
 *  - «De otros» (once «En las que participé»): somebody else's subtareas where the person sat in a step, approved it, closed it or
 *    commented;
 *  - «Grupales»: subtareas nobody has (a group reading, aligning a chapter) that the person joined the same way.
 * All of it, by book, the newest first. Nothing compares people, and nothing is counted as a pace.
 *
 * Reading every subtarea of a space each time is heavy (2.771 in es-419_gl on 1 December, nearly 10 MB), so what
 * matters of each is kept in the device as a `WorkEntry` and only what changed since is read again (`mergeWork`).
 */
export type WorkList = "mine" | "tookPart" | "group";

/** What the person did on a subtarea of somebody else or of the group. */
export type WorkRole = "seated" | "approved" | "closedStep" | "commented";

export type WorkEntry = {
  number: number;
  list: WorkList;
  /** What names the subtarea (`subtaskName`): its title, milestone, book label and the lines of its order. */
  title: string;
  milestone?: string;
  labels: string[];
  /** Only the «- Tarea:» and «- Fase:» lines of the body: enough for its name, without the markers. */
  body: string;
  closed: boolean;
  /** The last moment that matters to the person: when it closed, the last step they closed, or when it changed. */
  at: string;
  closedAt?: string;
  /** Whether `at` is the person's own moment (closing, a step, a comment) and can be shown as theirs. */
  dated: boolean;
  projectId: string;
  /** Who has it (for «De otros»). */
  owner?: string;
  /** Their name as Door43 has it, when they wrote one: «Bea», not «bea». */
  ownerName?: string;
  roles: WorkRole[];
  /** The one thing said of it on its card: what set `at` when it is the person's, else the most telling. */
  role?: WorkRole;
};

export type WorkBook = { projectId: string; entries: WorkEntry[] };
export type MyWork = Record<WorkList, { count: number; books: WorkBook[] }>;

const same = (a: string | undefined | null, b: string) => Boolean(a) && a!.trim().toLowerCase() === b.trim().toLowerCase();
const assigneesOf = (issue: DcsIssue) => [issue.assignee?.login, ...(issue.assignees ?? []).map((a) => a.login)].filter((l): l is string => Boolean(l));
const time = (at: string | undefined | null) => {
  const t = Date.parse(at ?? "");
  return Number.isFinite(t) ? t : 0;
};
const NAME_LINES = /^- (?:Tarea|Fase): .*$/gm;

/**
 * What a subtarea is to the person, or nothing if they had no part in it. `commentedAt` is when the person last
 * commented on it, if they did (comments are not in the subtarea: they are read apart).
 */
export function workEntry(issue: DcsIssue, login: string, commentedAt?: string): WorkEntry | undefined {
  if ((issue as { pull_request?: unknown }).pull_request) return undefined;
  const progress = parseTaskProgressMarker(issue.body ?? undefined);
  // Work done before the team came to Taller and brought in by a migration: not done here by anybody.
  if (progress.brought) return undefined;
  const assignees = assigneesOf(issue);
  const owner = assignees[0] ?? "";
  const ownerName = [issue.assignee, ...(issue.assignees ?? [])].find((who) => who?.login && same(who.login, owner))?.full_name?.trim();
  const roles = new Set<WorkRole>();
  let lastStep = 0;
  for (const step of Object.values(progress.steps ?? {})) {
    if (step.assignees.some((who) => same(who, login))) roles.add("seated");
    if (step.approvals.some((who) => same(who, login))) roles.add("approved");
    if (step.done && same(step.done.by, login)) {
      roles.add("closedStep");
      lastStep = Math.max(lastStep, time(step.done.at));
    }
  }
  if (commentedAt) roles.add("commented");
  const list: WorkList | undefined = assignees.some((who) => same(who, login)) ? "mine" : !roles.size ? undefined : owner ? "tookPart" : "group";
  if (!list) return undefined;
  const closed = (issue.state ?? "").toLowerCase() === "closed";
  const closedAt = closed ? issue.closed_at ?? undefined : undefined;
  // When the person worked on it (Abel, 1 December: the date filter goes by it): when their subtarea closed, or the
  // last step they closed or comment they made. A seat keeps no date: then the last time the subtarea changed.
  const own = Math.max(lastStep, time(commentedAt));
  const at = list === "mine" && closedAt ? closedAt : own ? new Date(own).toISOString() : issue.updated_at ?? closedAt ?? "";
  // What is said of it: what set its date, if the person's own; else the most telling of what they did.
  const role: WorkRole | undefined = own
    ? time(commentedAt) > lastStep
      ? "commented"
      : "closedStep"
    : (["approved", "seated", "commented"] as const).find((r) => roles.has(r));
  return {
    number: issue.number,
    list,
    title: issue.title ?? "",
    ...(issue.milestone?.title ? { milestone: issue.milestone.title } : {}),
    labels: (issue.labels ?? []).map((l) => l.name).filter((name) => name.startsWith("pm/libro:") || name.includes("/libro:")),
    body: (issue.body ?? "").match(NAME_LINES)?.join("\n") ?? "",
    closed,
    at,
    ...(closedAt ? { closedAt } : {}),
    dated: Boolean(own) || (list === "mine" && Boolean(closedAt)),
    projectId: issueProjectId(issue),
    ...(owner && list === "tookPart" ? { owner, ...(ownerName ? { ownerName } : {}) } : {}),
    roles: [...roles],
    ...(role ? { role } : {}),
  };
}

/** The issue number a comment of the repository belongs to (`…/issues/12`). */
export function commentIssueNumber(comment: { issue_url?: string }): number | undefined {
  const n = Number(/\/issues\/(\d+)$/.exec(comment.issue_url ?? "")?.[1]);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/**
 * The subtareas the person commented on, with when: of the comments of the plan repository, the ones that are theirs.
 * What the app posted by itself from their device (a reminder to vote, `isAutomaticComment`) is not theirs: it put a
 * decision of another team in Elisha's «De otros» (EZR 1:7, 1 December 2026).
 */
export function commentedBy(comments: { body?: string | null; user?: { login?: string } | null; issue_url?: string; created_at?: string; updated_at?: string }[], login: string): { number: number; at: string }[] {
  const me = login.trim().toLowerCase();
  return comments.flatMap((c) => {
    if ((c.user?.login ?? "").toLowerCase() !== me || isAutomaticComment(c.body)) return [];
    const number = commentIssueNumber(c);
    const at = c.updated_at ?? c.created_at;
    return number && at ? [{ number, at }] : [];
  });
}

export type KeptWork = {
  /** When the subtareas were last read (what changed after it is read next time). */
  readAt: string;
  entries: WorkEntry[];
  /** The subtareas the person commented on, with their last comment: kept apart, as a comment is not in the subtarea. */
  commented: Record<string, string>;
};

/**
 * What is kept, brought up to date with the subtareas that changed (`fresh`, every one of them, the person's or not)
 * and the comments made since. A subtarea read again replaces what was kept of it, or drops it when the person no
 * longer has a part in it (taken back, a seat left).
 */
export function mergeWork(kept: KeptWork | undefined, fresh: DcsIssue[], commentedNow: { number: number; at: string }[], login: string, readAt: string): KeptWork {
  const commented: Record<string, string> = { ...(kept?.commented ?? {}) };
  for (const { number, at } of commentedNow) if (time(at) > time(commented[number])) commented[number] = at;
  const entries = new Map((kept?.entries ?? []).map((e) => [e.number, e]));
  for (const issue of fresh) {
    const entry = workEntry(issue, login, commented[issue.number]);
    if (entry) entries.set(issue.number, entry);
    else entries.delete(issue.number);
  }
  return { readAt, entries: [...entries.values()], commented };
}

/** The dates the person picks: everything, this week (from Monday), this month, or from one day to another. */
export type WorkPeriod = { kind: "all" } | { kind: "week" } | { kind: "month" } | { kind: "days"; from?: string; to?: string };

/** The moments a period covers, local time: from its first day at 00:00 to the end of its last day (or now). */
export function periodBounds(period: WorkPeriod, now: Date): { from: number; to: number } {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const ymd = (s: string | undefined) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? "");
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
  };
  switch (period.kind) {
    case "all":
      return { from: -Infinity, to: Infinity };
    case "week": {
      const start = day(now);
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
      return { from: start.getTime(), to: Infinity };
    }
    case "month":
      return { from: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), to: Infinity };
    case "days": {
      const from = ymd(period.from);
      const to = ymd(period.to);
      // The end of the last day, by the calendar: a day when the clocks change is not 24 hours long.
      return { from: from?.getTime() ?? -Infinity, to: to ? new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1).getTime() - 1 : Infinity };
    }
  }
}

/** A month of the calendar: its year and its month, 0 for January. */
export type WorkMonth = { year: number; month: number };

const ymdOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** A month whole, as the dates the person picks (Abel, 2 December 2026: one month without picking both days). */
export function monthDays({ year, month }: WorkMonth): { from: string; to: string } {
  return { from: ymdOf(new Date(year, month, 1)), to: ymdOf(new Date(year, month + 1, 0)) };
}

/** The month the dates picked cover from its first day to its last, if they do; a stretch changed by hand is none. */
export function monthOfDays(period: WorkPeriod): WorkMonth | undefined {
  if (period.kind !== "days" || !period.from) return undefined;
  const m = /^(\d{4})-(\d{2})-01$/.exec(period.from);
  if (!m) return undefined;
  const month = { year: Number(m[1]), month: Number(m[2]) - 1 };
  return monthDays(month).to === period.to ? month : undefined;
}

/** The month before or after another; never past the one `now` is in, as there is no work in the future. */
export function stepMonth({ year, month }: WorkMonth, by: number, now: Date): WorkMonth {
  const d = new Date(year, month + by, 1);
  const latest = new Date(now.getFullYear(), now.getMonth(), 1);
  const at = d > latest ? latest : d;
  return { year: at.getFullYear(), month: at.getMonth() };
}

/** What the person worked on within a period. */
export function workIn(entries: WorkEntry[], period: WorkPeriod, now: Date = new Date()): WorkEntry[] {
  if (period.kind === "all") return entries;
  const { from, to } = periodBounds(period, now);
  return entries.filter((e) => {
    const at = time(e.at);
    return at >= from && at <= to;
  });
}

/**
 * What the lists show (Abel, 7 December 2026): what is still open, and the finished only when the person asks for them,
 * so they do not fill the screen. The table of numbers counts everything all the same.
 */
export function workShown(entries: WorkEntry[], showDone: boolean): WorkEntry[] {
  return showDone ? entries : entries.filter((e) => !e.closed);
}

const SHOW_DONE_KEY = "taller-work-show-done";

/** Whether the person last chose to see the finished, kept in the device; hidden until then. */
export function keptShowDone(): boolean {
  try {
    return localStorage.getItem(SHOW_DONE_KEY) === "1";
  } catch {
    return false;
  }
}

export function keepShowDone(show: boolean): void {
  try {
    if (show) localStorage.setItem(SHOW_DONE_KEY, "1");
    else localStorage.removeItem(SHOW_DONE_KEY);
  } catch {
    // Without storage it is only for this visit.
  }
}

/** The three lists, each by book: the book with the newest work first, and in each book the newest first. */
export function myWork(entries: WorkEntry[]): MyWork {
  const out = {} as MyWork;
  for (const list of ["mine", "tookPart", "group"] as const) {
    const byBook = new Map<string, WorkEntry[]>();
    for (const entry of entries) if (entry.list === list) byBook.set(entry.projectId, [...(byBook.get(entry.projectId) ?? []), entry]);
    const books = [...byBook.entries()]
      .map(([projectId, rows]) => ({ projectId, entries: rows.sort((a, b) => time(b.at) - time(a.at) || b.number - a.number) }))
      .sort((a, b) => time(b.entries[0]!.at) - time(a.entries[0]!.at));
    out[list] = { count: books.reduce((n, b) => n + b.entries.length, 0), books };
  }
  return out;
}

/**
 * The same work in numbers, as a table (Abel, 1 December 2026): open, finished and both, each with its whole count and
 * how much of it is the person's own, others' they took part in, and the group's. Of what the dates let through;
 * never compared with anybody.
 */
export type WorkRow = { all: number } & Record<WorkList, number>;
export type WorkTotals = { open: WorkRow; closed: WorkRow; all: WorkRow };

export function workTotals(entries: WorkEntry[]): WorkTotals {
  const row = (): WorkRow => ({ all: 0, mine: 0, tookPart: 0, group: 0 });
  const totals: WorkTotals = { open: row(), closed: row(), all: row() };
  for (const entry of entries) {
    for (const r of [totals[entry.closed ? "closed" : "open"], totals.all]) {
      r.all += 1;
      r[entry.list] += 1;
    }
  }
  return totals;
}
