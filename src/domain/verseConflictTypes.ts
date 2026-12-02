/** A verse two subtareas wrote differently, as the merge at «Cerrar» records it (`usfmVerseMerge.ts`). */
export type VerseConflictCandidate = {
  source: "tronco" | "entrante";
  /** Index into `sides` for `entrante`; -1 for `tronco`. */
  sideIndex: number;
  from: number;
  to: number;
  text: string;
};

export type VerseConflict = {
  chapter: number;
  from: number;
  to: number;
  kind: "texto" | "estructura";
  kept: "ultimo" | "tronco";
  candidates: VerseConflictCandidate[];
};
