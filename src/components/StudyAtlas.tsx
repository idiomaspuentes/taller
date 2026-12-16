import { lazy, Suspense } from "react";
import type { AtlasProps } from "./studyAtlas/match";

const AtlasLookup = lazy(() => import("./studyAtlas/AtlasLookup"));

export function StudyAtlas(props: AtlasProps) {
  return <Suspense fallback={null}><AtlasLookup {...props} /></Suspense>;
}
