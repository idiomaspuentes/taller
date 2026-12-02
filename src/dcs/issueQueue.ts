import { editIssue, getIssue, type DcsIssue, type EditIssueParams } from "@ip-lms/dcs-client";
import { PM_REPO_NAME } from "../domain/types";
import type { GtSession } from "./auth";
import { dcsConfig } from "./config";

/**
 * A subtarea's body holds several markers (its progress, its review, «en curso»), and Door43 only takes the body
 * whole: whatever writes one of them writes all the others back as it read them. So the body is read again right
 * before each write and only the change is made on it, and the writes of one subtarea from this tab go one after
 * another, so two from here never read the same body (#158, #159). This only narrows the window to the moment
 * between a read and its write: Door43 cannot refuse a write over a body changed since it was read.
 *
 * Nothing run in the queue may wait for another write of the same subtarea through it: that one would wait for it.
 */

/** The writes of each subtarea from this tab, one after another. */
const queues = new Map<string, Promise<unknown>>();

/** Runs `run` once the writes of this subtarea already asked from this tab are over (done or failed). */
export function inIssueQueue<T>(session: GtSession, pmOrg: string, issueNumber: number, run: () => Promise<T>): Promise<T> {
  const key = `${session.host}|${pmOrg}#${issueNumber}`;
  const previous = queues.get(key) ?? Promise.resolve();
  const done = previous.then(run, run);
  const settled = done.catch(() => undefined);
  queues.set(key, settled);
  void settled.then(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });
  return done;
}

/** The subtarea as Door43 has it now. */
export function readPmIssue(session: GtSession, pmOrg: string, issueNumber: number): Promise<DcsIssue> {
  return getIssue(dcsConfig(session.host), pmOrg, PM_REPO_NAME, issueNumber, session.token);
}

/**
 * Changes a subtarea's body on the body read again, in the queue. `change` gives the new body (the same text: the body
 * stays as it is), or `null` when nothing is to be done at all (then `also` is not applied either). `also`: other
 * fields written with it (its state). Returns the subtarea as saved, or as read when nothing was written.
 */
export function updateIssueBody(params: { session: GtSession; pmOrg: string; issueNumber: number; change: (issue: DcsIssue) => string | null; also?: Omit<EditIssueParams, "token" | "body"> }): Promise<DcsIssue> {
  const { session, pmOrg, issueNumber, change, also } = params;
  return inIssueQueue(session, pmOrg, issueNumber, async () => {
    const issue = await readPmIssue(session, pmOrg, issueNumber);
    const body = change(issue);
    if (body === null) return issue;
    const changed = body !== (issue.body ?? "");
    if (!changed && !also) return issue;
    return editIssue(dcsConfig(session.host), pmOrg, PM_REPO_NAME, issueNumber, { token: session.token, ...(changed ? { body } : {}), ...also });
  });
}
