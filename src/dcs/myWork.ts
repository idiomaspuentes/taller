import type { GtSession } from "./auth";
import { listRepoComments } from "./comments";
import { listSpaceWork } from "./issues";
import { commentIssueNumber, mergeWork, type KeptWork } from "../domain/myWork";
import { scopeKey } from "../domain/scope";
import { PM_REPO_NAME } from "../domain/types";

const PREFIX = "gt-my-work:";
const VERSION = 1;
/** Read a little before the last read: a subtarea changed while it was being read is not missed. */
const OVERLAP_MS = 10 * 60_000;

const keyOf = (session: GtSession, org: string) => `${PREFIX}${scopeKey()}${[session.host, session.username.toLowerCase(), org].join("|")}`;

/** What was kept of «Mi trabajo» in this device, or nothing (never read, another version, broken). */
export function keptWork(session: GtSession, org: string): KeptWork | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(keyOf(session, org)) ?? "null") as (KeptWork & { v?: number }) | null;
    if (!raw || raw.v !== VERSION || !Array.isArray(raw.entries) || typeof raw.commented !== "object" || !raw.commented || Array.isArray(raw.commented) || typeof raw.readAt !== "string") return undefined;
    return raw;
  } catch {
    return undefined;
  }
}

function keep(session: GtSession, org: string, work: KeptWork): void {
  try {
    localStorage.setItem(keyOf(session, org), JSON.stringify({ v: VERSION, ...work }));
  } catch {
    /* A full device only means reading it all again next time. */
  }
}

/**
 * The person's work brought up to date: the subtareas of the space and the comments of the plan repository that
 * changed since the last read (all of them the first time), merged into what was kept, which is kept again.
 */
export async function refreshMyWork(session: GtSession, org: string): Promise<KeptWork> {
  const kept = keptWork(session, org);
  const startedAt = new Date();
  const since = kept ? new Date(Date.parse(kept.readAt) - OVERLAP_MS) : undefined;
  const [issues, comments] = await Promise.all([
    listSpaceWork(session, org, since),
    listRepoComments(session, org, PM_REPO_NAME, { ...(since ? { since: since.toISOString() } : {}), maxPages: 40 }),
  ]);
  const mine = comments.filter((c) => (c.user?.login ?? "").toLowerCase() === session.username.toLowerCase());
  const commented = mine.flatMap((c) => {
    const number = commentIssueNumber(c);
    return number ? [{ number, at: c.updated_at ?? c.created_at }] : [];
  });
  const work = mergeWork(kept, issues, commented, session.username, startedAt.toISOString());
  keep(session, org, work);
  return work;
}
