import { Fragment, useContext, useEffect, useState } from "react";
import { BookOpen, BookText, Languages, Network } from "lucide-react";
import { lexiconRepos, loadLexiconEntry } from "../dcs/lexicon";
import { loadOriginalWords, loadTrees } from "../dcs/syntaxTree";
import { bookLabel } from "../domain/books";
import { alignmentGroupsForVerse, buildGatewayTokenOccurrences, mapTargetToTokenIndex, tokenizeVersePlainText } from "../domain/helpQuoteMatch";
import { sensesOfWord, strongCode, strongParts, type LexiconFile, type LexiconSense, type StrongPart } from "../domain/lexicon";
import { describeMorph } from "../domain/morphology";
import { groupOfWordAt, type StudySource } from "../domain/passageHelps";
import { loadIntroNotes } from "../domain/referenceResources";
import { isNewTestament } from "../domain/sourcePackage";
import { isLeaf, leavesOf, LINK, sentencesAt, type TreeFile, type TreeNode } from "../domain/syntaxTree";
import { useUiLanguage } from "../i18n/language";
import { useT, type MessageKey } from "../i18n/messages";
import { ConsultBlock } from "./ConsultBlock";
import { HelpMarkdownView } from "./HelpMarkdownView";
import { ReadingLexicon } from "./WordSheet";

type Props = {
  at: { book: string; chapter: number; verse: number };
  source: StudySource;
  index: number;
  word: string;
  tokens: string[];
  showHebrew: boolean;
};

type Chapter = { trees: TreeFile | null; words: Awaited<ReturnType<typeof loadOriginalWords>> };
const roles: Record<string, MessageKey> = {
  s: "grammar.subject", v: "grammar.verb", o: "grammar.object", p: "grammar.predicate",
  pp: "grammar.preposition", io: "grammar.indirect", o2: "grammar.second", adv: "grammar.adverb",
  vc: "st.vc", aux: "st.aux", [LINK]: "st.link",
};

const clean = (value: string) => value.normalize("NFC").replace(/[\u2060\u200d]/g, "").trim();

function Diagram({ at, source, tokens, index, words, roots }: Props & { words: { surface: string }[]; roots: TreeNode[] }) {
  const t = useT();
  const { book, chapter, verse } = at;

  // MACULA numbers the original in reading order. Translation groups can be reordered or discontinuous.
  const positions = new Map<string, number[]>();
  words.forEach(({ surface }, i) => {
    const form = clean(surface);
    if (!positions.has(form)) positions.set(form, []);
    positions.get(form)!.push(i + 1);
  });
  const meta = buildGatewayTokenOccurrences(tokenizeVersePlainText(source.verses[verse] ?? ""));
  const links = tokens.map(() => new Set<number>());
  for (const group of alignmentGroupsForVerse(source.alignments, book, chapter, verse) ?? []) {
    for (const original of group.sources) {
      const id = positions.get(clean(original.content))?.[(original.occurrence || 1) - 1];
      if (id) for (const target of group.targets) links[mapTargetToTokenIndex(meta, target)]?.add(id);
    }
  }

  function branch(node: TreeNode, depth: number, id: number): React.ReactNode {
    const ids = leavesOf(node).filter(p => p.chapter === chapter && p.verse === verse).map(p => p.word);
    if (!ids.length) return null;
    const hits = links.flatMap((set, i) => ids.some(n => set.has(n)) ? [i] : []);
    const parts = node.kids.filter((kid): kid is TreeNode => !isLeaf(kid) && kid.role !== LINK);
    return <li key={id}>
      <div className={hits.includes(index) ? "is-selected" : undefined}>
        <b>{t(roles[node.role] ?? (depth ? "grammar.clause" : "st.clause"))}</b>
        {node.role && (hits.length ? <div dir="auto">{hits.map((i, k) => <Fragment key={i}>
          {k ? hits[k - 1] + 1 === i ? " " : " … " : ""}
          {index === i ? <u>{tokens[i]}</u> : tokens[i]}
        </Fragment>)}</div> : <em>{t("grammar.unmatched")}</em>)}
      </div>
      {!!parts.length && <ul>{parts.map((part, i) => branch(part, depth + 1, i))}</ul>}
    </li>;
  }

  return <ConsultBlock title={t("grammar.diagram")} icon={Network}>
    <div className="sp-syntax">
      <small>{t("grammar.explain").replace("{source}", source.short)} {index >= 0 && t(links[index]?.size ? "grammar.selected" : "grammar.unaligned")}</small>
      <ul>{roots.map((root, i) => branch(root, 0, i))}</ul>
      <small>{t("st.credit")}</small>
    </div>
  </ConsultBlock>;
}

export function PassageContext(props: Props) {
  return <ChapterContext key={props.at.book + ":" + props.at.chapter} {...props} />;
}

function ChapterContext(props: Props) {
  const { session, workspace } = useContext(ReadingLexicon);
  const { book, chapter } = props.at;
  const t = useT();
  const language = useUiLanguage();
  const [intros, setIntros] = useState<Awaited<ReturnType<typeof loadIntroNotes>>>();
  const [data, setData] = useState<Chapter>();
  useEffect(() => {
    setIntros(undefined);
    setData(undefined);
    if (!session?.token) return;
    let active = true;
    void loadIntroNotes(session, book, chapter, workspace).then(notes => { if (active) setIntros(notes); });
    void Promise.all([loadTrees(book), loadOriginalWords(session, book, chapter)]).then(([trees, words]) => {
      if (active) setData({ trees, words });
    });
    return () => { active = false; };
  }, [session, book, chapter, workspace]);

  const intro = (title: string, body: string, translated: boolean) => <ConsultBlock title={title} icon={BookOpen}>
    <div lang={translated ? workspace?.lang : "en"} className="sp-card__body"><HelpMarkdownView content={body} /></div>
    {translated ? <small>{workspace?.contentOrg} · {workspace?.lang}</small> : <small lang="en">unfoldingWord® Translation Notes · en_tn · CC BY-SA 4.0</small>}
  </ConsultBlock>;
  const key = `${chapter}:${props.at.verse}`;
  const words = data?.words[key] ?? [];
  const roots = words.length && data?.trees?.counts.get(key) === words.length
    ? sentencesAt(data.trees, props.at).map(sentence => sentence.root) : [];
  if (!roots.length && !intros?.chapter && !intros?.book) return null;
  return <div className="sp-passage-context">
    <ConsultBlock title={t("grammar.context")} icon={BookText} initial={false}>
      {!!roots.length && <Diagram {...props} words={words} roots={roots} />}
      {intros?.chapter && intro(t("grammar.chapter").replace("{chapter}", String(chapter)), intros.chapter, intros.translated.chapter)}
      {intros?.book && intro(t("grammar.book").replace("{book}", bookLabel(book, language)), intros.book, intros.translated.book)}
    </ConsultBlock>
  </div>;
}

function Entry({ part, at, showHebrew }: Pick<Props, "at" | "showHebrew"> & { part: StrongPart }) {
  const t = useT();
  const language = useUiLanguage();
  const { session, workspace } = useContext(ReadingLexicon);
  const [file, setFile] = useState<LexiconFile>();
  useEffect(() => {
    setFile(undefined);
    if (!session?.token) return;
    let active = true;
    void loadLexiconEntry(session, lexiconRepos(workspace, part.kind), part.number).then(entry => {
      if (active) setFile(entry?.file);
    });
    return () => { active = false; };
  }, [session, workspace, part.kind, part.number]);
  if (!file) return null;
  const senses = sensesOfWord(file, at, part.letter);
  const visible = (text?: string) => text && (showHebrew || !/[\u0590-\u05ff]/.test(text)) ? text : "";
  const render = ({ glosses, definition, domain }: LexiconSense, i: number) => {
    const title = glosses?.filter(visible).join(", ");
    if (!title && !visible(definition)) return null;
    return <div key={i} className="sp-sense">
      {title && <b>{title}</b>}
      {visible(definition) && <p>{definition}</p>}
      {visible(domain) && <small>{domain}</small>}
    </div>;
  };
  const here = senses.here.map(render).filter(Boolean);
  const other = senses.other.map(render).filter(Boolean);
  const fallback = !here.length && render({ glosses: [file.brief], definition: file.long }, 0);
  if (!here.length && !fallback && !other.length) return null;
  const ref = `${bookLabel(at.book, language)} ${at.chapter}:${at.verse}`;
  return <div className="sp-lex-entry">
    <small>{t("grammar.lexicon").replace("{name}", part.kind === "greek" ? "UGL" : "UHL")} · {strongCode(part)}
      {senses.entries.some(e => e.review === "pending") && " · " + t("lx.pending")}
    </small>
    <h4>{senses.byVerse && here.length ? t("grammar.here").replace("{ref}", ref) : t("grammar.senses")}</h4>
    {here.slice(0, 2)}{fallback}
    {here.length > 2 && <details><summary>{t("grammar.more").replace("{n}", String(here.length - 2))}</summary>{here.slice(2)}</details>}
    {!!other.length && <details><summary>{t("lx.others").replace("{n}", String(other.length))}</summary>{other}</details>}
  </div>;
}

export function WordGrammar({ at, source, index, word, showHebrew, originalText }: Props & { originalText?: boolean }) {
  const t = useT();
  const group = groupOfWordAt({ ...at, source, index });
  if (!group?.sources.length) return null;
  const greek = isNewTestament(at.book);
  const phrase = group.targets.map(target => target.word).join(" ") || word;
  return <ConsultBlock title={t("grammar.title")} icon={Languages}>
    <div className="sp-grammar">
      {group.sources.length > 1 && <p>{t("grammar.group")}</p>}
      {group.sources.map((original, i) => {
        const parts = describeMorph(original.morph).map(labels => {
          const names = labels.map(label => "key" in label ? t(`mo.${label.key}` as MessageKey) : label.text);
          const type = labels[1];
          const split = type && "key" in type && type.key === "pronominal" ? 2 : 1;
          return { title: names.slice(0, split).join(" "), traits: names.slice(split).join(", ") };
        });
        return <section key={i}>
          {!originalText && <small>{t("grammar.form").replace("{source}", source.short)}</small>}
          <h3>{!originalText && <>«{phrase}» </>}{(originalText || greek || showHebrew) && <bdi lang={greek ? "grc" : "hbo"}>{original.content}</bdi>}</h3>
          {originalText && !parts.length && !strongParts(original.strong).length && <p>{t("grammar.unavailable")}</p>}
          {parts.length === 1 && <p className="sp-form-line">{[parts[0]!.title, parts[0]!.traits].filter(Boolean).join(", ")}</p>}
          {parts.length > 1 && <ol className="sp-form-parts">
            {parts.map(({ title, traits }, n) => (
              <li key={n}>
                <strong className="sp-form-line">{title}</strong>
                {traits && <span className="sp-form-line">{traits}</span>}
              </li>
            ))}
          </ol>}
          {strongParts(original.strong).map(part => <Entry key={strongCode(part)} part={part} at={at} showHebrew={showHebrew} />)}
        </section>;
      })}
    </div>
  </ConsultBlock>;
}
