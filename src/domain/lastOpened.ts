/**
 * The subtarea a person opened last (see `continueTask.ts`), as the app keeps it and the push Worker keeps it.
 * Without imports: the Worker uses it, and must not take the app along.
 */
/** The subtarea whose tool was opened last, and when. */
export type LastOpened = { issue: number; org: string; repo: string; at: number };

/** The later of two records (one kept on this device, one told by the Worker from any device). */
export function latestOpened(a: LastOpened | null | undefined, b: LastOpened | null | undefined): LastOpened | null {
  if (!a?.issue) return b?.issue ? b : null;
  if (!b?.issue) return a;
  return b.at > a.at ? b : a;
}

/** A record as it may be trusted from storage or the network, or null. */
export function cleanOpened(raw: unknown): LastOpened | null {
  const r = raw as Partial<LastOpened> | null;
  if (!r || typeof r !== "object") return null;
  const issue = Number(r.issue), at = Number(r.at);
  // A name of dots only (`..`) would walk the address to another place of Door43.
  const name = /^(?!\.+$)[A-Za-z0-9._-]{1,100}$/;
  if (!Number.isInteger(issue) || issue < 1 || !Number.isFinite(at) || at < 0) return null;
  if (typeof r.org !== "string" || !name.test(r.org) || typeof r.repo !== "string" || !name.test(r.repo)) return null;
  return { issue, org: r.org, repo: r.repo, at };
}
