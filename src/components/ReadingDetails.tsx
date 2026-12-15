import { Fragment, useContext, useEffect, useState } from "react";
import { BookOpen, ChevronDown, ChevronUp } from "lucide-react";
import { alignedPhrases, type StudyHelp } from "../domain/passageHelps";
import { useT } from "../i18n/messages";
import { ReadingLexicon } from "./WordSheet";
import { loadReadingAcademy } from "./useReadingHelps";
import { HelpMarkdownView } from "./HelpMarkdownView";

export function Phrase({ tokens, indices, selected, written }: {
  tokens: string[]; indices: number[]; selected: number[]; written?: boolean;
}) {
  return <>{indices.map((i, n) => {
    const text = written ? tokens[i] : tokens[i]?.replace(/[{}]/g, "");
    return <Fragment key={i}>
      {n ? indices[n - 1] === i - 1 ? " " : " … " : ""}
      {selected.includes(i) ? <u>{text}</u> : text}
    </Fragment>;
  })}</>;
}

export function Comparison({ pair, written }: { pair: NonNullable<ReturnType<typeof alignedPhrases>>; written?: boolean }) {
  const t = useT();
  const [expanded, setExpanded] = useState(true);
  const rows = pair[0]!.source.short.toLowerCase() === "ust" ? [...pair].reverse() : pair;
  const label = t("reader.compare").replace("{a}", rows[0]!.source.short).replace("{b}", rows[1]!.source.short);
  return <>
    {expanded && <div className="sp-pair">{rows.map(({ source, tokens, indices, selected }, i) =>
      <p key={i}><span className="sp-tag">{source.short}</span>
        <span lang=""><Phrase tokens={tokens} indices={indices} selected={[selected]} written={written} /></span>
      </p>)}</div>}
    <button type="button" className="sp-fold" aria-expanded={expanded} aria-label={expanded ? t("reader.hide") : label} onClick={() => setExpanded(!expanded)}>
      {expanded ? <ChevronUp size={18} /> : <>{label}<ChevronDown size={18} /></>}
    </button>
  </>;
}

export function Academy({ note }: { note: StudyHelp }) {
  const t = useT();
  const { session, workspace } = useContext(ReadingLexicon);
  const [expanded, setExpanded] = useState(false);
  const [loaded, setLoaded] = useState<StudyHelp["academy"] | null>();
  useEffect(() => {
    if (note.academy || !note.academyPath || loaded !== undefined) return;
    let current = true;
    void loadReadingAcademy(session, workspace, note.academyPath).then(value => { if (current) setLoaded(value); });
    return () => { current = false; };
  }, [expanded, session, workspace, note.academy, note.academyPath, loaded]);
  if (!note.academy && !(note.academyPath && session)) return null;
  const article = note.academy ?? loaded;
  return <>
    <button type="button" className="sp-resource" aria-expanded={expanded} onClick={() => { if (!loaded) setLoaded(undefined); setExpanded(!expanded); }}>
      <BookOpen size={18} aria-hidden /><span>{t("reader.ta")}<strong>{article?.title}</strong></span>
      {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
    </button>
    {expanded && <div className="sp-card__body">{article ? <HelpMarkdownView content={article.body} /> :
      <p role="status">{t(article === null ? "reader.missing" : "reader.loading")}</p>}</div>}
  </>;
}

export function Article({ help }: { help: StudyHelp }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const preview = help.body.split(/\n\s*\n/).map(p => p.trim()).find(p => p && !p.startsWith("#") && !p.endsWith(":"))
    ?.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_]/g, "");
  return <div className="sp-article">
    <h4>{help.title}</h4>
    {!expanded && preview && <p className="sp-preview">{preview}</p>}
    {help.body ? <button type="button" className="sp-foldArticle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? <>{t("reader.less")}<ChevronUp size={18} /></> : <>{t("reader.read")}<ChevronDown size={18} /></>}
    </button> : <p>{t("reader.missing")}</p>}
    {expanded && <div className="sp-card__body"><HelpMarkdownView content={help.body} /></div>}
  </div>;
}
