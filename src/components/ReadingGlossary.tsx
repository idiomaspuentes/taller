import { useContext, useState } from "react";
import { BookMarked } from "lucide-react";
import { glossaryTarget } from "../domain/glossaryFromDraft";
import { groupOfWordAt, type StudySource } from "../domain/passageHelps";
import { glossaryRead, glossaryRetry, useGlossaryEntries } from "../useGlossary";
import { useT } from "../i18n/messages";
import { ConsultBlock } from "./ConsultBlock";
import { GlossaryAsk, GlossaryPart, type GlossaryPlace, type GlossarySaved } from "./GlossaryFromWord";
import { ReadingLexicon } from "./WordSheet";

type Props = {
  at: { book: string; chapter: number; verse: number };
  source: StudySource;
  word: string;
  index: number;
};

export function ReadingGlossary(props: Props) {
  const { session, workspace } = useContext(ReadingLexicon);
  const t = useT();
  const owner = workspace?.contentOrg;
  const lang = workspace?.lang;
  if (!session?.token || !owner || !lang || !/^(ULT|UST)$/i.test(props.source.short)) return null;
  const group = groupOfWordAt({ source: props.source, ...props.at, index: props.index });
  const picked = [{ word: props.word, group }];
  if (glossaryTarget([], picked).kind !== "word") return null;
  return <ConsultBlock title={t("gl.title")} icon={BookMarked}>
    <Decision key={[session.host, session.username, owner, lang, props.word].join("|")}
      session={session} owner={owner} lang={lang} picked={picked} at={props.at} />
  </ConsultBlock>;
}

// Outside the editor the reader has no draft selection. Use the same typed proposal and conflict checks.
function Decision({ session, owner, lang, picked, at }: Omit<GlossaryPlace, "entries"> & {
  picked: Parameters<typeof glossaryTarget>[1]; at: Props["at"];
}) {
  const entries = useGlossaryEntries(session, owner, lang);
  const [asking, ask] = useState(false);
  const [saved, setSaved] = useState<GlossarySaved>();
  const t = useT();
  const retry = glossaryRetry({ session, owner, lang });
  if (retry) return <button className="sp-resource" type="button" onClick={retry}>{t("gl.tryAgain")}</button>;
  if (!glossaryRead(session, owner, lang)) return <p role="status">{t("gl.loading")}</p>;
  const target = glossaryTarget(entries, picked);
  if (target.kind !== "word") return null;
  if (asking) return <GlossaryAsk fromReader target={target} original="" draft="" place={{ session, owner, lang, entries }}
    example={at.book.toUpperCase() + " " + at.chapter + ":" + at.verse} onBack={() => ask(false)}
    onSaved={result => { setSaved(result); ask(false); }} />;
  return <>
    {saved && <p role="status">{t(saved.proposed ? "gl.proposed" : "gl.saved")}</p>}
    <GlossaryPart target={target} onAdd={() => { setSaved(undefined); ask(true); }} />
  </>;
}
