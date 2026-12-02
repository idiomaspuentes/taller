/** The checks a unit can fail before it goes to validation (`unitPublish.ts`). */
export type UnitCheckId =
  | "draft-missing"
  | "usfm-invalid"
  | "verses-missing"
  | "verses-empty"
  | "conflict-marks"
  | "not-aligned"
  | "tsv-header"
  | "rows-none"
  | "row-id"
  | "row-id-repeated"
  | "row-empty"
  | "row-quote"
  | "row-support"
  | "article-empty"
  | "changed-since-endorsement"
  | "not-endorsed";

/** The key of the sentence of each check a unit can fail (in `es.json` / `pt.json`). */
export const PROBLEM_KEY: Record<UnitCheckId, string> = {
  "draft-missing": "pu.p.draftMissing",
  "usfm-invalid": "pu.p.usfmInvalid",
  "verses-missing": "pu.p.versesMissing",
  "verses-empty": "pu.p.versesEmpty",
  "conflict-marks": "pu.p.conflictMarks",
  "not-aligned": "pu.p.notAligned",
  "tsv-header": "pu.p.tsvHeader",
  "rows-none": "pu.p.rowsNone",
  "row-id": "pu.p.rowId",
  "row-id-repeated": "pu.p.rowIdRepeated",
  "row-empty": "pu.p.rowEmpty",
  "row-quote": "pu.p.rowQuote",
  "row-support": "pu.p.rowSupport",
  "changed-since-endorsement": "pu.p.changed",
  "not-endorsed": "pu.p.notEndorsed",
  "article-empty": "pu.p.articleEmpty",
};

export const UNIT_CHECK_IDS = Object.keys(PROBLEM_KEY) as UnitCheckId[];
