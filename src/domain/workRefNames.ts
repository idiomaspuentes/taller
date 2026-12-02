/**
 * The names of a subtarea's refs that both the app and the push Worker read: the book a work branch is of, and the
 * tag that keeps its work once delivered. Kept apart from `portionPr.ts` so the Worker can import them alone.
 */
import { branchNames, isWorkWord } from "./branchNames";

export function slug(value: string): string {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "x"
  );
}

export function bookCode(book: string): string {
  return slug(book) || "book";
}

export function normalizeGitRefName(name: string): string {
  return name.trim().replace(/^\/+|\/+$/g, "");
}

/** Book code from a work ref (`trabajo/neh/...`, `w/neh/...`, `neh/...`, or `tas/neh/...`). */
export function bookCodeFromWorkHead(head: string): string {
  const parts = normalizeGitRefName(head).split("/").filter(Boolean);
  if (isWorkWord(parts[0]) && parts[1]) return parts[1];
  if (parts[0] === "tas" && parts[1]) return parts[1];
  return parts[0] || "";
}

/** The subtarea a work ref is of: its last word (`trabajo/neh/tpl/ana/41` → 41), or null when that is not a number. */
export function issueOfWorkHead(head: string): number | null {
  const last = normalizeGitRefName(head).split("/").filter(Boolean).at(-1) ?? "";
  return /^[1-9][0-9]{0,8}$/.test(last) ? Number(last) : null;
}

/**
 * Keeps the work-branch tip reachable after the work branch is deleted. Lives under its own word, never under a
 * group draft or a work branch. Example: `archivo/neh/41`.
 */
export function archiveRefName(book: string, issueNumber: number): string {
  const n = Math.floor(Number(issueNumber));
  return `${branchNames().archive}/${bookCode(book)}/${Number.isFinite(n) && n > 0 ? n : 0}`;
}
