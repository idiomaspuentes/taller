/**
 * After Cerrar with verse conflicts: post the `verse-conflict` decision on
 * the closer's PM issue and, when the trunk history says who wrote the
 * displaced text, on theirs with an @mention; label both subtareas.
 * Never touches the verse-merge engine or the PR comment.
 */
import { createIssueComment, listCommits } from "@ip-lms/dcs-client";
import type { GtSession } from "./auth";
import { dcsConfig } from "./config";
import { markIssueConflict } from "./issues";
import { commentToItem, type ThreadItem } from "../domain/conversation";
import { bookCodeFromWorkHead, bookTrunkFromWorkHead, type PortionPrMarker } from "../domain/portionPr";
import { findDisplacedAuthor } from "../domain/trunkAuthor";
import type { VerseConflictsPayload } from "../domain/verseConflicts";
import { buildVerseConflictPosts } from "../domain/verseConflictEvent";
import { PM_REPO_NAME } from "../domain/types";
import { bookUsfmName } from "../prep/discover";
import { conflictCardComment, fitsConflictRecord } from "../domain/systemComment";
import { issueOfWorkHead } from "../domain/workRefNames";
import { BOOKS } from "../domain/books";
import { loadPortionPrConflicts } from "./portionPr";
import { postSystemComment } from "./systemComment";

export async function deduceConflictAuthors(
  session: GtSession,
  marker: Pick<PortionPrMarker, "owner" | "repo">,
  bookRef: string,
  issueNumber: number,
  conflicts: VerseConflictsPayload["conflicts"],
): Promise<Array<{ otherIssue: number; otherLogin: string | null } | null>> {
  let commits: Awaited<ReturnType<typeof listCommits>> = [];
  try {
    commits = await listCommits(dcsConfig(session.host), marker.owner, marker.repo, {
      sha: bookRef,
      limit: 50,
      token: session.token,
    });
  } catch {
    return conflicts.map(() => null);
  }
  return conflicts.map((c) =>
    findDisplacedAuthor(commits, { issueNumber, chapter: c.chapter, from: c.from, to: c.to }),
  );
}

export type VerseConflictPublishResult = {
  /** Items for the closer's own thread, to show before the next poll. */
  ownItems: ThreadItem[];
  postedOn: number[];
  /** Ranges whose other author could not be deduced (card only on the closer's thread). */
  unknownOther: string[];
};

export async function publishVerseConflictEvents(
  session: GtSession,
  pmOrg: string,
  params: {
    issueNumber: number;
    closer: string;
    marker: PortionPrMarker;
    payload: Pick<VerseConflictsPayload, "issue" | "bookRef" | "trunkSha" | "conflicts">;
  },
): Promise<VerseConflictPublishResult> {
  const { marker, payload } = params;
  const bookRef = payload.bookRef || marker.base || bookTrunkFromWorkHead(marker.head);
  const book = bookCodeFromWorkHead(marker.head).toUpperCase();
  const others = await deduceConflictAuthors(session, marker, bookRef, params.issueNumber, payload.conflicts);
  const posts = buildVerseConflictPosts({
    payload: { ...payload, issue: params.issueNumber, bookRef },
    closer: params.closer,
    pr: { owner: marker.owner, repo: marker.repo, number: marker.number },
    book,
    usfmPath: bookUsfmName(book),
    others,
    stamp: payload.trunkSha?.slice(0, 12) || Date.now().toString(36),
  });
  const config = dcsConfig(session.host);
  const ownItems: ThreadItem[] = [];
  const postedOn = new Set<number>();
  // The Taller account posts the cards (`systemComment.ts`) when the record it reads them from is the one this person
  // left in the pull request, as it is here; otherwise (an old record, or none) this account does, as before.
  // Only as the Worker would take it: closed by this person, every range of the form a card is built from
  // (`fitsConflictRecord`), on the branch of the pull request. Anything else it would refuse, and nothing would be said.
  const own = await loadPortionPrConflicts(session, marker, params.issueNumber, session.username).catch(() => null);
  const sameRecord =
    own && own.issue === params.issueNumber && own.bookRef === bookRef && fitsConflictRecord(own, marker.base || bookRef) &&
    params.closer.toLowerCase() === session.username.toLowerCase() &&
    issueOfWorkHead(marker.head ?? "") === params.issueNumber && BOOKS.some((one) => one.code === book) &&
    own.trunkSha === payload.trunkSha && JSON.stringify(own.conflicts) === JSON.stringify(payload.conflicts);
  if (own && sameRecord) {
    const record = { issue: own.issue, bookRef: own.bookRef, trunkSha: own.trunkSha!, conflicts: own.conflicts };
    const pr = { owner: marker.owner, repo: marker.repo, number: marker.number };
    for (const [index] of own.conflicts.entries()) {
      const other = others[index]?.otherIssue ? others[index]! : null;
      for (const side of other ? (["entrante", "desplazado"] as const) : (["entrante"] as const)) {
        const issue = side === "entrante" ? params.issueNumber : other!.otherIssue;
        const datos = {
          owner: marker.owner, repo: marker.repo, pr: marker.number, subtarea: params.issueNumber, conflicto: index, lado: side, cerro: params.closer,
          ...(other ? { otra: { subtarea: other.otherIssue, ...(other.otherLogin && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(other.otherLogin) ? { login: other.otherLogin } : {}) } } : {}),
        };
        const said = await postSystemComment(session, { tipo: "conflicto-versos", org: pmOrg, repo: PM_REPO_NAME, numero: issue, datos }, () =>
          conflictCardComment({ by: session.username, pr, record, index, side, closer: params.closer, other, book })?.body ?? null,
        );
        // Marked in conflict only where a card is, or will be: a refused one leaves nothing there to decide.
        if (said.estado === "publicado" || said.estado === "ya-estaba" || said.estado === "pendiente") postedOn.add(issue);
        if (issue === params.issueNumber && said.comentario) ownItems.push(commentToItem(said.comentario, "issue", { owner: pmOrg, repo: PM_REPO_NAME }));
      }
    }
  } else {
    for (const post of posts) {
      const comment = await createIssueComment(config, pmOrg, PM_REPO_NAME, post.issue, post.body, session.token);
      postedOn.add(post.issue);
      if (post.issue === params.issueNumber) {
        ownItems.push(commentToItem(comment, "issue", { owner: pmOrg, repo: PM_REPO_NAME }));
      }
    }
  }
  for (const issue of postedOn) {
    await markIssueConflict(session, pmOrg, issue).catch(() => undefined);
  }
  return {
    ownItems,
    postedOn: [...postedOn],
    unknownOther: payload.conflicts
      .filter((_, i) => !others[i]?.otherIssue)
      .map((c) => (c.to > c.from ? `${c.chapter}:${c.from}–${c.to}` : `${c.chapter}:${c.from}`)),
  };
}
