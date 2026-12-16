import { ResourceBoundary } from "./ResourceBoundary";
import { lazy, Suspense } from "react";
import type { AtlasProps } from "./studyAtlas/match";
import { useAtlasText } from "./studyAtlas/text";

function AtlasUnavailable() {
  const t = useAtlasText();
  return <p role="status">{t("unavailable")}</p>;
}

// Open tabs can outlive a deployment. Never reload over an unfinished review.
const AtlasLookup = lazy(() => import("./studyAtlas/AtlasLookup").catch(() => ({ default: AtlasUnavailable })));

export function StudyAtlas(props: AtlasProps) {
  return <ResourceBoundary key={props.at.book + ":" + props.at.chapter + ":" + props.at.verse + ":" + props.index}>
    <Suspense fallback={null}><AtlasLookup {...props} /></Suspense>
  </ResourceBoundary>;
}
