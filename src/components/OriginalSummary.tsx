import { BookOpen } from "lucide-react";
import { useT } from "../i18n/messages";
import "./OriginalSummary.css";

export function OriginalSummary({ language }: { language: string }) {
  const t = useT();
  return (
    <summary className="original-summary">
      <BookOpen size={17} aria-hidden />
      <span>{t("ao.show").replace("{language}", language)}</span>
      <span>{t("ao.hide").replace("{language}", language)}</span>
    </summary>
  );
}

export function OriginalWords({ words, marked, onInspect }: {
  words: readonly { surface: string }[];
  marked?: Set<number>;
  onInspect: (index: number) => void;
}) {
  return words.map(({ surface }, i) => (
    <span key={i}>{i ? " " : ""}<button className="original-word" type="button" onClick={() => onInspect(i)}>
      {marked?.has(i) ? <mark>{surface}</mark> : surface}
    </button></span>
  ));
}
