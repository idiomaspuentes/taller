export interface Env {
  SUBSCRIPTIONS: KVNamespace;
  /** Set with `wrangler secret put`. */
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  /** Shared with the Door43 webhook so only Door43 can announce notices. */
  WEBHOOK_SECRET: string;
  VAPID_SUBJECT: string;
  ALLOWED_HOSTS: string;
  ALLOWED_ORIGINS: string;
  APP_URL: string;
  /** The Taller account (`src/domain/systemComment.ts`): its tokens are secrets, one for each Door43. */
  BOT_TOKEN_QA?: string;
  BOT_TOKEN_DOOR43?: string;
  /** Its login, as `botLogin` in `taller.config.ts` (default `taller`). */
  /** Repositories of suggestions outside the organization where Taller may answer, as `owner/repo`, comma separated. */
  BOT_REPOS_EXTRA?: string;
  /** Anything here switches the account off: the app posts with each person's account, as before. */
  BOT_DISABLED?: string;
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export function list(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((x) => x.trim().replace(/\/$/, ""))
    .filter(Boolean);
}
