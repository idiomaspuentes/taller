/** No credentials, draft text or recipients travel with a scheduled check. */
export type CoordinationWatch = {
  org: string;
  issue: number;
  scope: string;
  project: string;
  task: string;
  step: string;
  book: string;
  draft: { owner: string; repo: string; branch: string; filepath: string };
  lang: "es" | "pt";
  points: { id: string; chapter: number; verse: number; hash: string; at: number }[];
};
