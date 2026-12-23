import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BoxHistory, type VerseHistory } from "./AlignmentHistory";
import { ArrowLeft, BookOpen, Check, ChevronLeft, ChevronRight, Columns2, LocateFixed, Rows2 } from "lucide-react";
import { getRawContent } from "@ip-lms/dcs-client";
import type { AlignmentGroup, AlignmentMap } from "@usfm-tools/types";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { ConsultBlock } from "./ConsultBlock";
import { Card as ReadingCard, StudyReading } from "./StudyPassage";
import { ReadingGlossary } from "./ReadingGlossary";
import { useReadingHelps } from "./useReadingHelps";
import { ReadingLexicon } from "./WordSheet";
import type { Workspace } from "../config/types";
import type { GtSession } from "../dcs/auth";
import type { AlineacionData, AlignmentVerse } from "../dcs/alignmentLoad";
import { chapterTextOf, draftTaskId, groupDraftBranches, originalWordsOf, readRaw, type OriginalWord } from "../dcs/afinacionLoad";
import { tryReadExistingBookUsfm } from "../dcs/bookBootstrap";
import { dcsConfig } from "../dcs/config";
import { loadPmConfig } from "../dcs/issues";
import { loadAssignmentsFromDcs } from "../dcs/persist";
import { bookLabel } from "../domain/books";
import { alignmentGroupsForVerse, buildGatewayTokenOccurrences, mapTargetToTokenIndex, tokenizeVersePlainText } from "../domain/helpQuoteMatch";
import { groupOfWordAt, studyVerse, type StudySource } from "../domain/passageHelps";
import { chapterRows, chaptersOf, toggleShown } from "../domain/parallelChapter";
import { scopeKey } from "../domain/scope";
import { referentKey } from "../domain/referents";
import { resolveScriptureTarget } from "../domain/scriptureTarget";
import type { SolverLaunchContext } from "../domain/solverLaunch";
import { originalTextRef, sourcePackageLang, type SourcePackage } from "../domain/sourcePackage";
import { useUiLanguage } from "../i18n/language";
import { useT } from "../i18n/messages";
import { bookUsfmName } from "../prep/discover";
import "./AlignmentStudy.css";

export type AlignmentStudyProps = {
  history?: VerseHistory;
  boxWords?: AlignmentVerse["original"];
  alternative?: {name:string; groups: AlignmentGroup[]};
  fromSummary?: boolean;
  session: GtSession;
  data: AlineacionData;
  pkg: SourcePackage;
  ctx?: SolverLaunchContext | null;
  verse: AlignmentVerse;
  groups: Record<number, AlignmentGroup[]>;
  workspace?: Workspace;
  wordIndex?: number;
  onClose: () => void;
  onSeparate?: () => void;
};

type Version = {
  id: "draft" | "other" | "ult" | "ust" | "orig";
  label: string;
  book: Record<string, string>;
  joined: Record<string, number>;
  links: AlignmentMap;
  originals?: Record<string, OriginalWord[]>;
};

async function companion(session: GtSession, ctx: SolverLaunchContext, resource: string) {
  const [config, plan] = await Promise.all([
    loadPmConfig(session, ctx.pmOrg),
    loadAssignmentsFromDcs(session, ctx.pmOrg, ctx.lang, ctx.projectId, ctx.contentOrg),
  ]);
  const target = resolveScriptureTarget({ ...ctx, resource }, config);
  if ("error" in target) return null;
  const task = plan && draftTaskId(plan.teams, resource);
  const branches = task ? groupDraftBranches(target.book, task) : [];
  const file = await tryReadExistingBookUsfm({ session, ...target, branches: [...branches, undefined] });
  return file?.text;
}

function parseVersion(id: Version["id"], label: string, raw?: string | null): Version | null {
  if (!raw) return null;
  const { book, joined = {}, alignments } = chapterTextOf(id, label, raw);
  if (!Object.keys(book).length) return null;
  const links: AlignmentMap = {};
  for (const [sid, groups] of Object.entries(alignments ?? {})) {
    const key = /(\d+:\d+)(?:[-–]\d+)?$/.exec(sid)?.[1];
    if (key) links[key] = groups;
  }
  return { id, label, book, joined, links, originals: id === "orig" ? originalWordsOf(raw) : undefined };
}

function useVersions({ data, session, ctx, pkg, verse, groups }: AlignmentStudyProps, enabled = true) {
  const [attempt, retry] = useState(0);
  const [loaded, setLoaded] = useState<Version[]>([]);
  const [pending, setPending] = useState(true);
  const { draft, book, resource, originalLabel } = data;
  const other = resource === "tpl" ? "tps" : "tpl";
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setPending(true);
    if (attempt === 0) setLoaded([]);
    const ref = originalTextRef(book);
    const reads: [Version["id"], string, Promise<string | null | undefined>][] = [
      ["draft", resource.toUpperCase(), getRawContent(dcsConfig(session.host), draft.owner, draft.repo, draft.filepath, { token: session.token, ref: draft.branch })],
      ["ult", pkg.ult.replace(/^.*_/, "").toUpperCase(), readRaw(session, pkg.owner, pkg.ult, bookUsfmName(book))],
      ["ust", pkg.ust.replace(/^.*_/, "").toUpperCase(), readRaw(session, pkg.owner, pkg.ust, bookUsfmName(book))],
      ["orig", originalLabel, readRaw(session, ref.owner, ref.repo, ref.filepath)],
    ];
    if (ctx) reads.push(["other", other.toUpperCase(), companion(session, ctx, other)]);
    void Promise.allSettled(reads.map(async ([id, label, read]) => {
      const raw = await read;
      if (!active) return;
      const version = parseVersion(id, label, raw);
      if (version && active) setLoaded(rows => [...rows.filter(row => row.id !== id), version]);
    })).then(() => { if (active) setPending(false); });
    return () => { active = false; };
  }, [enabled, attempt, book, ctx, draft, originalLabel, other, pkg, resource, session]);

  const versions = useMemo(() => {
    const local = (id: Version["id"], label: string): Version => {
      const saved = loaded.find(v => v.id === id);
      return { id, label, book: { ...saved?.book }, joined: { ...saved?.joined }, links: { ...saved?.links } };
    };
    const own = local("draft", resource.toUpperCase());
    const orig = local("orig", originalLabel);
    orig.originals = { ...loaded.find(v => v.id === "orig")?.originals };
    // The solver may have a corrected text and unsaved groups. Never mix them with older links on the branch.
    for (const saved of data.verses) {
      const row = saved.verse === verse.verse ? verse : saved;
      const key = data.chapter + ":" + row.verse;
      const text = row.draft !== saved.draft ? row.draft.map(w => w.surface).join(" ") : row.text;
      if (!sameWords(own.book[key], text)) own.book[key] = text;
      own.links[key] = groups[row.verse] ?? row.groups;
      if (row.to) {
        own.joined[key] = row.to;
        for (let n = row.verse + 1; n <= row.to; n++) delete own.book[data.chapter + ":" + n];
      } else delete own.joined[key];
      if (!row.to && row.original.length) {
        orig.originals[key] = row.original;
        orig.book[key] = row.original.map(w => w.surface).join(" ");
      }
    }
    const others = (["other", "ult", "ust"] as const).flatMap(id => {
      const reference = data.referenceSource;
      if (!reference || id !== (resource === "tpl" ? "ult" : "ust")) return loaded.filter(v => v.id === id);
      const version = local(id, reference.short);
      for (const [number, text] of Object.entries(reference.verses)) {
        if (!text) continue;
        const key = data.chapter + ":" + number;
        const links = alignmentGroupsForVerse(reference.alignments, book, data.chapter, Number(number));
        if (!sameWords(version.book[key], text)) {
          version.book[key] = text;
          delete version.links[key];
        }
        if (links) version.links[key] = links;
      }
      return [version];
    });
    return [own, ...others, orig];
  }, [book, data, groups, loaded, originalLabel, resource, verse]);
  return { versions, pending, partial: !pending && loaded.length < (ctx ? 5 : 4), retry: () => retry(n => n + 1) };
}

// Keep the line breaks of the USFM only while it still says what the solver displays.
function sameWords(saved: string | undefined, live: string) {
  return saved?.trim().replace(/\s+/g, " ") === live.trim().replace(/\s+/g, " ");
}

type Place = { chapter: number; verse: number; index: number };
type Match = { indices: number[]; targets: { word: string; pos: number }[] };

// Occurrences in a joined verse are counted across the entire span, independently in each version.
function span(version: Version, chapter: number, verse: number) {
  let from = verse;
  for (const [key, to] of Object.entries(version.joined)) {
    const [c, v] = key.split(":").map(Number);
    if (chapter === c && v < verse && verse <= to) from = v;
  }
  const key = chapter + ":" + from;
  return { key, from, to: version.joined[key] ?? from };
}

function wordsIn(originals: Record<string, OriginalWord[]>, chapter: number, from: number, to: number) {
  const words: (OriginalWord & Place)[] = [];
  for (let verse = from; verse <= to; verse++) {
    const tokens = originals[chapter + ":" + verse];
    if (!tokens?.length) return [];
    tokens.forEach((word, index) => words.push({ ...word, chapter, verse, index }));
  }
  return words;
}

const exact = (s: string) => s.normalize("NFC").replace(/[\u200b-\u200f\u2060\u05be\u05c3\s]/gu, "");

function locate(words: OriginalWord[], source: AlignmentGroup["sources"][number]) {
  for (const key of [exact, referentKey]) {
    const form = key(source.content);
    if (!form) continue;
    const hits = words.flatMap((word, i) => key(word.surface) === form ? [i] : []);
    if (!hits.length || (source.occurrences && hits.length !== source.occurrences)) continue;
    if (!source.occurrence && hits.length !== 1) return -1;
    return hits[(source.occurrence || 1) - 1] ?? -1;
  }
  return -1;
}

function matches(version: Version, key: string, words: OriginalWord[]): Match[] {
  const meta = buildGatewayTokenOccurrences(tokenizeVersePlainText(version.book[key] ?? ""));
  const merged = new Map<string, Match>();
  for (const group of version.links[key] ?? []) {
    const indices = group.sources.map(source => locate(words, source)).sort((a, b) => a - b);
    if (!indices.length || indices.includes(-1) || !group.targets.length) continue;
    const id = indices.join();
    const match: Match = merged.get(id) ?? { indices, targets: [] };
    for (const target of group.targets) {
      const pos = mapTargetToTokenIndex(meta, target);
      if (pos < 0 || !match.targets.some(t => t.pos === pos)) match.targets.push({ word: target.word, pos });
    }
    merged.set(id, match);
  }
  for (const { targets } of merged.values()) if (targets.every(t => t.pos >= 0)) targets.sort((a, b) => a.pos - b.pos);
  return [...merged.values()];
}

export function useComparisonReferences(study: AlignmentStudyProps, enabled: boolean, includeCompanion = false) {
  const { versions, pending, retry } = useVersions(study, enabled);
  const { pkg, data, verse } = study;
  const labels: {id:string; name:string}[] = (["ult", "ust"] as const).map(id => ({id, name:pkg[id].replace(/^.*_/, "").toUpperCase()}));
  if (includeCompanion && study.ctx) labels.push({id:"other", name:data.resource === "tpl" ? "TPS" : "TPL"});
  const list = versions.flatMap(v => {
    if (!enabled || !labels.some(label => label.id === v.id)) return [];
    const tokens: {word:string; indices:number[]}[] = [];
    const originals = versions.find(row => row.id === "orig")?.originals ?? {};
    const end = verse.to ?? verse.verse;
    for (let n = verse.verse; n <= end;) {
      const {key,from,to} = span(v,data.chapter,n);
      if (from < verse.verse || to > end || !v.book[key]) return [];
      // Occurrences belong to the reference's span, not necessarily the draft's.
      // Show the text even if the individual original verses could not be loaded.
      const whole = from === verse.verse && to === end;
      const prior = from === verse.verse ? [] : wordsIn(originals,data.chapter,verse.verse,from-1);
      const words = whole ? verse.original : wordsIn(originals,data.chapter,from,to);
      const links = from !== verse.verse && !prior.length ? [] : matches(v,key,words);
      tokens.push(...tokenizeVersePlainText(v.book[key]!).map((word,pos) => ({
        word, indices: [...new Set(links.filter(m=>m.targets.some(t=>t.pos===pos)).flatMap(m=>m.indices.map(i=>i+prior.length)))],
      })));
      n = to + 1;
    }
    return [{id:v.id,name:v.label,tokens}];
  });
  return {list,labels,pending,retry};
}

// A joined draft uses one continuous index, while the lexicon needs the actual verse and local occurrence.
function directPlace(props: AlignmentStudyProps, originals: Record<string, OriginalWord[]>) {
  const { data, verse, wordIndex } = props;
  if (wordIndex === undefined) return;
  const words = wordsIn(originals, data.chapter, verse.verse, verse.to ?? verse.verse);
  if (words.length !== verse.original.length || words.some((w, i) => exact(w.surface) !== exact(verse.original[i]!.surface))) return;
  return words[wordIndex];
}

type Selection = { chapter: number; verse: number; to: number; choices: Place[]; word?: Place };

function WordPanel({ solver, versions, selection, onPick, onBack, status }: {
  solver: AlignmentStudyProps;
  versions: Version[];
  selection: Selection;
  status: React.ReactNode;
  onPick: (word: Place) => void;
  onBack: () => void;
}) {
  const t = useT();
  const { data, wordIndex, onSeparate } = solver;
  const originals = versions.find(v => v.id === "orig")!.originals!;
  const [page, setPage] = useState(0);
  const at = selection.word;
  const tokens = at ? originals[at.chapter + ":" + at.verse] ?? [] : [];
  const word = at && tokens[at.index];
  const fallback = wordIndex === undefined ? undefined : solver.verse.original[wordIndex];
  const lang = data.originalRtl ? "hbo" : "grc";
  const dir = data.originalRtl ? "rtl" : "ltr";
  const draft = versions.find(v => v.id === "draft");
  const keyOfVerse = data.chapter + ":" + solver.verse.verse;
  const alternative = solver.alternative && draft && wordIndex !== undefined
    ? [{...draft, label:draft.label + " · " + solver.alternative.name, links:{[keyOfVerse]:solver.alternative.groups}}] : [];
  const rows = [...alternative, ...versions].flatMap(version => {
    if (version.id === "orig") return [];
    if (!at) {
      if (!fallback || version.id !== "draft") return [];
      const key = data.chapter + ":" + solver.verse.verse;
      return matches(version, key, solver.verse.original).filter(m => m.indices.includes(wordIndex!))
        .map(match => ({ ...match, version, words: solver.verse.original, selected: wordIndex! }));
    }
    const { key, from, to } = span(version, at.chapter, at.verse);
    const words = wordsIn(originals, at.chapter, from, to);
    const selected = words.findIndex(w => w.verse === at.verse && w.index === at.index);
    return matches(version, key, words).filter(m => m.indices.includes(selected))
      .map(match => ({ ...match, version, words, selected }));
  });
  // A removed link is itself a difference. Keep the selected proposal visible beside the current alignment.
  const proposal = alternative[0];
  if (proposal && wordIndex !== undefined && fallback && !rows.some(row => row.version === proposal)) {
    rows.unshift({ version:proposal, words:solver.verse.original, selected:wordIndex, indices:[wordIndex], targets:[] });
  }
  const surface = word ?? fallback;
  const { book } = data;
  const chapter = selection.chapter;
  const verse = at?.verse ?? selection.verse;
  const index = at?.index ?? wordIndex ?? 0;
  const { notes, keywords } = useReadingHelps(book, chapter, verse, !!at);
  const choices = <>
      {((!at && !fallback) || selection.choices.length > 1) && <>
        <h3>{t("al.studyChoose")}</h3>
        <div className="als-choices" lang={lang} dir={dir}>
          {selection.choices.map(choice => <button key={choice.verse + ":" + choice.index} type="button"
            aria-pressed={choice.index === at?.index && choice.verse === at.verse} onClick={() => onPick(choice)}>
            {originals[choice.chapter + ":" + choice.verse]?.[choice.index]?.surface}
          </button>)}
        </div>
      </>}
  </>;
  if (!surface) return <div className="als-word">
    <header><button type="button" onClick={onBack}><ArrowLeft />{t("al.studyReturn")}</button></header>
    {choices}
  </div>;
  // The reader maps a displayed token back to its original. Here the displayed text
  // is the original itself. Keep this identity map separate from the team's groups.
  const forms = (at ? tokens : solver.verse.original).map(w => w.surface);
  const meta = buildGatewayTokenOccurrences(forms);
  const links = (at ? tokens : solver.verse.original).map((w, i) => {
    const occurrence = meta[i]!.occurrence;
    const occurrences = meta.filter(row => row.norm === meta[i]!.norm).length;
    return {
      sources: [{ ...w, content: w.surface, occurrence, occurrences }],
      targets: [{ word: w.surface, occurrence, occurrences }],
    };
  });
  const source: StudySource = { short: data.originalLabel, verses: { [verse]: forms.join(" ") },
    alignments: { [book + " " + chapter + ":" + verse]: links } };
  const study = studyVerse({ source, book, chapter, verse, notes, keywords, questions: [] });
  const part = <>
    {choices}
    <ConsultBlock icon={Columns2} title={t("al.studyLinks")} count={rows.length}>
        {rows.map(({ version, indices, targets, words, selected }) => (
          <section className="als-match" key={version.label + version.id + version.label + indices.join()}>
            <strong>{version.label}</strong>
            <div>
              <div dir={dir} lang={lang}>{indices.map((i, j) => <Fragment key={i}>
                {j > 0 && i > indices[j - 1]! + 1 ? " … " : " "}
                <span data-picked={i === selected}>{words[i]!.surface}</span>
              </Fragment>)}</div>
              <p>{!targets.length && t("al.readingPending")}{targets.map(({ word, pos }, j) => <Fragment key={j}>
                {j > 0 && targets[j - 1]!.pos >= 0 && pos > targets[j - 1]!.pos + 1 ? " … " : " "}{word}
              </Fragment>)}</p>
            </div>
          </section>
        ))}
        {status ?? (!rows.length && <p>{t("al.studyNoLink")}</p>)}
    </ConsultBlock>
    {solver.history && wordIndex !== undefined && fallback && (
      <BoxHistory history={solver.history} resource={data.resource} rtl={data.originalRtl}
        words={solver.boxWords ?? [fallback]} />
    )}
    {wordIndex !== undefined && onSeparate && <div className="als-actions"><button type="button" onClick={onSeparate}>{t("lx.separate")}</button></div>}
  </>;
  return <div className="als-lookup">
    <ReadingCard id="als-inspector" verse={study} open={{ kind: "word", index, verse, page }}
      where={chapter + ":" + verse} extra={null} jotted="" onPage={setPage}
      context={{ source, book, chapter, at: index, other: null, embedded: true, lang, originalText: true,
        alignedNames: rows.flatMap(row => row.targets.map(target => target.word)) }}
      wordPart={() => ({ part })} onDismiss={onBack} onClose={onBack} />
  </div>;
}

export function AlignmentStudy(props: AlignmentStudyProps) {
  const { data, verse, wordIndex, onClose } = props;
  const scope = useMemo(() => ({ session: props.session, workspace: props.workspace }), [props.session, props.workspace]);
  const readerEscape = useRef(false);
  const backdropPress = useRef(false);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className={wordIndex === undefined ? "als" : "als als-direct"} showCloseButton={false} aria-labelledby="als-title"
      // A long press starts on a word. Its synthesized click can land on the
      // newly opened backdrop. Only dismiss taps that also started there.
      onPointerDownCapture={event => { backdropPress.current = event.target === event.currentTarget; }}
      onClickCapture={event => {
        if (event.target === event.currentTarget && !backdropPress.current) event.stopPropagation();
        backdropPress.current = false;
      }}
      onKeyDownCapture={event => {
        // The production reader handles Escape, but the native dialog would close as well.
        if (event.key !== "Escape" || !(event.target instanceof Element) || event.target.closest("dialog") !== event.currentTarget) return;
        // Keep Escape from also dismissing an editor underneath the word sheet.
        if (wordIndex !== undefined) {
          event.preventDefault();
          event.stopPropagation();
          onClose();
          return;
        }
        readerEscape.current = Boolean(event.target.closest(".sp-reader, .sp-verse [aria-expanded=true]"));
      }}
      onKeyUpCapture={() => { readerEscape.current = false; }}
      onCancel={event => {
        if (event.currentTarget === event.target && readerEscape.current) event.preventDefault();
        readerEscape.current = false;
      }}
      onClose={event => { if (event.target === event.currentTarget) onClose(); }}>
      <ReadingLexicon.Provider value={scope}>
        <Reader key={[props.session.host, props.session.username, props.ctx?.pmOrg, props.ctx?.projectId, data.draft.owner,
          data.draft.repo, data.draft.branch, data.book, data.chapter, verse.verse, wordIndex].join(":")} {...props} />
      </ReadingLexicon.Provider>
    </DialogContent>
  </Dialog>;
}

/** The reader expects full verse IDs. Never give a joined verse the alignments of its first verse alone. */
function readingSource(version: Version, book: string, chapter: number, verse: number): StudySource {
  const key = chapter + ":" + verse;
  const links = version.joined[key] ? undefined : version.links[key];
  return {
    short: version.label, verses: { [verse]: version.book[key] ?? "" },
    alignments: links && { [book + " " + key]: links },
  };
}

type WordFocus = { version: Version["id"]; verse: number; index: number };

function StudyCell({ version, versions, book, chapter, verse, resource, lang, inspect, marked, onWord }: {
  version: Version; versions: Version[]; book: string; chapter: number; verse: number;
  resource: AlineacionData["resource"]; lang: string; inspect?: (index: number) => void;
  marked?: number[];
  onWord: (index: number | undefined) => void;
}) {
  const t = useT();
  const [requested, request] = useState(false);
  const { notes, keywords } = useReadingHelps(book, chapter, verse, requested);
  const at = { book, chapter, verse };
  const source = readingSource(version, book, chapter, verse);
  const literal = version.id === "draft" ? resource === "tpl" : resource === "tps";
  const compare = version.id === "ult" ? "ust" : version.id === "ust" ? "ult" : literal ? "ult" : "ust";
  const companion = versions.find(v => v.id === compare && v.book[chapter + ":" + verse]);
  const other = companion ? readingSource(companion, book, chapter, verse) : null;
  // Use the same reading card as ScriptureVerse. A wordPart replaces its default glossary slot.
  return <StudyReading source={source} other={other} book={book} range={{ chapter, from: verse, to: verse }}
    notes={notes} keywords={keywords} questions={[]} asWritten
    onOpenChange={open => onWord(open?.kind === "word" ? open.index : undefined)}
    display={{ lang, showHebrew: true, marked, onActivate: () => request(true) }}
    wordPart={({ index, word }) => {
      const group = groupOfWordAt({ source, ...at, index });
      if (!inspect && !group) return null;
      return { part: <>
        {inspect && <button type="button" className="als-inspect" onClick={() => inspect(index)}>
          <BookOpen size={18} aria-hidden />{t(group ? "al.studyLinks" : "al.studyChoose")}
        </button>}
        {group && <ReadingGlossary at={at} source={source} index={index} word={word} />}
      </> };
    }} />;
}

// Keep the full selection even while some versions are loading or temporarily unavailable.
const contextVersions: Version["id"][] = ["draft", "other", "ult", "ust", "orig"];
function readContextVersions(key: string, resource: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    const ids = contextVersions.filter(id => Array.isArray(saved) && saved.includes(id));
    if (ids.length) return ids;
  } catch { /* Storage may be disabled. */ }
  return ["draft", resource === "tpl" ? "ult" : "ust"];
}

function Reader(props: AlignmentStudyProps) {
  const t = useT();
  const language = useUiLanguage();
  const { data, verse, wordIndex, onClose, pkg } = props;
  const { versions, pending, partial, retry } = useVersions(props);
  const originals = versions.find(v => v.id === "orig")!.originals!;
  const [chapter, setChapter] = useState(data.chapter);
  const versionsKey = scopeKey() + "alignment-context:v1:" + JSON.stringify([
    props.session.host, props.session.username.toLowerCase(), props.ctx?.pmOrg, data.resource,
  ]);
  const [shown, setShown] = useState(() => readContextVersions(versionsKey, data.resource));
  const [stack, setStack] = useState(() => !window.matchMedia?.("(min-width: 740px)").matches);
  const [menu, setMenu] = useState(false);
  const [picked, setPicked] = useState<Selection>();
  const [wordFocus, setWordFocus] = useState<WordFocus>();
  const [anchor, setAnchor] = useState({ verse: verse.verse });
  const page = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  const focus = useRef<HTMLElement | null>(null);
  const active = useMemo(() => {
    const visible = versions.filter(v => shown.includes(v.id));
    return visible.length ? visible : versions.slice(0, 1);
  }, [versions, shown]);
  // Resolve the exact occurrence against live links. A joined translation can map
  // to words in more than one original verse, each with its own local indices.
  const marked = useMemo(() => {
    if (!wordFocus) return;
    const version = active.find(v => v.id === wordFocus.version);
    if (!version) return;
    const { key, from, to } = span(version, chapter, wordFocus.verse);
    const words = wordsIn(originals, chapter, from, to);
    const groups = matches(version, key, words).filter(m => m.targets.some(t => t.pos === wordFocus.index));
    return {
      original: groups.flatMap(m => m.indices.map(i => words[i]!)),
      translation: groups.flatMap(m => m.targets.filter(t => t.pos >= 0).map(t => t.pos)),
    };
  }, [wordFocus, active, chapter, originals]);
  const chapters = useMemo(() => chaptersOf(versions), [versions]);
  const rows = useMemo(() => chapterRows(active, chapter), [active, chapter]);
  const pos = chapters.indexOf(chapter);
  const book = bookLabel(data.book, language);
  const selected = wordIndex === undefined ? picked : {
    chapter: data.chapter, verse: verse.verse, to: verse.to ?? verse.verse, choices: [], word: directPlace(props, originals),
  };

  useLayoutEffect(() => {
    const root = page.current;
    if (!root || wordIndex !== undefined || scrolled.current) return;
    const target = root.querySelector<HTMLElement>('[data-verse="' + anchor.verse + '"]');
    if (target) root.scrollTop = target.offsetTop;
  }, [anchor, chapter, stack, shown, versions, wordIndex]);

  // In a stack the original follows the translation. Reveal the match above
  // the mobile sheet only when the touched word can stay in view.
  useLayoutEffect(() => {
    const root = page.current;
    if (!root || !stack || !marked?.original.length) return;
    const cell = root.querySelector("[data-focused]");
    const sheet = cell?.querySelector(".sp-sheet")?.getBoundingClientRect();
    const word = cell?.querySelector(".sp-w--touched")?.getBoundingClientRect();
    const matches = root.querySelectorAll(".als-choices button:has(mark)");
    const last = matches[matches.length - 1]?.getBoundingClientRect();
    if (!sheet || !word || !last) return;
    const shift = last.bottom + 10 - sheet.top;
    if (shift > 0 && word.top - shift >= root.getBoundingClientRect().top + 8) {
      root.scrollTop += shift;
    }
  }, [stack, marked]);

  function keepPlace() {
    scrolled.current = false;
    const root = page.current;
    if (!root) return;
    const top = root.getBoundingClientRect().top;
    const first = Array.from(root.children).find(el => el.getBoundingClientRect().bottom > top + 12);
    if (first) setAnchor({ verse: Number(first.getAttribute("data-verse")) });
  }
  function go(c: number, n = 1) {
    document.dispatchEvent(new Event("reading-sheet-open"));
    scrolled.current = false;
    if (c !== chapter) setWordFocus(undefined);
    setChapter(c);
    setAnchor({ verse: n });
    if (page.current) page.current.scrollTo(0, 0);
  }
  function consult(version: Version, n: number, index: number) {
    const { key, from, to } = span(version, chapter, n);
    const words = wordsIn(originals, chapter, from, to);
    const hits = version.id === "orig" ? [index] : matches(version, key, words)
      .filter(m => m.targets.some(target => target.pos === index)).flatMap(m => m.indices);
    const choices = hits.length ? words.filter((_, i) => hits.includes(i)) : words;
    if (!choices.length) return;
    const trigger = document.activeElement as HTMLElement;
    focus.current = trigger.closest(".sp-verse")?.querySelector<HTMLElement>(".sp-w--touched") ?? trigger;
    document.dispatchEvent(new Event("reading-sheet-open"));
    setPicked({ chapter, verse: from, to, choices, word: hits.length && choices.length === 1 ? choices[0] : undefined });
  }
  function back() {
    if (wordIndex !== undefined) return onClose();
    setPicked(undefined);
    requestAnimationFrame(() => focus.current?.focus({ preventScroll: true }));
  }
  const caption = (id: string) => id === "orig" ? t("al.studyOriginal") :
    t(id === "ult" || (id === "draft" && data.resource === "tpl") || (id === "other" && data.resource === "tps") ? "fa.literal" : "fa.simple");
  const status = pending ? <div className="als-status" role="status">{t("tb.loading")}</div> : partial ?
      <div className="als-status" role="status">{t("al.studyPartial")} <button type="button" onClick={retry}>{t("cv.retry")}</button></div> : null;
  return <div className="als-root" onKeyDown={event => {
    if (event.key === "Escape" && picked && !menu && (event.target as HTMLElement).closest("dialog")?.classList.contains("als")) {
      event.preventDefault();
      back();
    }
  }}>
    <DialogTitle id="als-title" className="sr-only">{t("al.studyContext")}</DialogTitle>
    {wordIndex === undefined && <div className="als-reader" hidden={!!selected && !selected.word}>
      <header>
        <button type="button" onClick={onClose}><ArrowLeft />{t(props.fromSummary ? "al.seeSummary" : "al.studyBack")}</button>
        <strong>{t("al.studyContext")}</strong>
        <button type="button" onClick={() => go(data.chapter, verse.verse)}><LocateFixed />{t("al.studyJump").replace("{ref}", data.chapter + ":" + verse.verse)}</button>
      </header>
      <nav>
        <div>
          <button type="button" aria-label={t("al.studyPrev")} disabled={pos <= 0} onClick={() => go(chapters[pos - 1]!)}><ChevronLeft /></button>
          <select aria-label={t("af.chapterPick")} value={chapter} onChange={e => go(Number(e.target.value))}>
            {chapters.map(c => <option key={c} value={c}>{book} {c}</option>)}
          </select>
          <button type="button" aria-label={t("al.studyNext")} disabled={pos < 0 || pos === chapters.length - 1} onClick={() => go(chapters[pos + 1]!)}><ChevronRight /></button>
        </div>
        <button type="button" onClick={() => setMenu(true)}><BookOpen />{t("al.studyVersions")} ({active.length})</button>
        <div>
          {[false, true].map(s => {
            const label = t(s ? "al.studyStack" : "al.studyParallel");
            return <button key={label} type="button" aria-label={label} aria-pressed={stack === s} onClick={() => { keepPlace(); setStack(s); }}>
              {s ? <Rows2 /> : <Columns2 />}<span>{label}</span>
            </button>;
          })}
        </div>
      </nav>
      <div className="als-page" data-reading-pane ref={page} onWheel={() => { scrolled.current = true; }}
        onTouchMove={() => { scrolled.current = true; }} onKeyDown={() => { scrolled.current = true; }}>
        {rows.map(({ verse: n, cells }) => <section key={chapter + ":" + n} data-verse={n}
          data-current={chapter === data.chapter && n >= verse.verse && n <= (verse.to ?? verse.verse)}>
          <div className="als-num">{chapter}:{n} <span>{t("al.studyHere")}</span></div>
          <div className="als-columns" style={{ gridTemplateColumns: stack ? "1fr" : "repeat(" + active.length + ", minmax(min(16rem, 80vw), 1fr))" }}>
            {active.map((version, i) => {
              const cell = cells[i]!;
              const tokens = originals[chapter + ":" + n];
              const focused = wordFocus?.version === version.id && wordFocus.verse === n;
              const lang = data.originalRtl ? "hbo" : "grc";
              return <article key={version.id} data-focused={focused || undefined}>
                <div className="als-label"><strong>{version.label}</strong> {caption(version.id)} {cell.kind === "text" && cell.to && n + "–" + cell.to}</div>
                {cell.kind === "joined" ? t("cr.joinedWith").replace("{n}", String(cell.from)) :
                  cell.kind === "missing" ? t("cr.missing") :
                  version.id === "orig" ? <div className="als-choices" lang={lang} dir={data.originalRtl ? "rtl" : "ltr"}>
                    {tokens?.length ? tokens.map((w, j) => <button type="button" key={j} onClick={() => consult(version, n, j)}>
                      {marked?.original.some(place => place.verse === n && place.index === j) ? <mark>{w.surface}</mark> : w.surface}
                    </button>) : cell.text}
                  </div> : <StudyCell key={cell.text} version={version} versions={versions} book={data.book}
                    chapter={chapter} verse={n} resource={data.resource}
                    lang={version.id === "ult" || version.id === "ust" ? sourcePackageLang(pkg) : props.ctx?.lang ?? ""}
                    marked={focused ? marked?.translation : undefined}
                    onWord={index => {
                      if (index !== undefined) setWordFocus({ version: version.id, verse: n, index });
                      else if (focused) setWordFocus(prev => prev === wordFocus ? undefined : prev);
                    }}
                    inspect={tokens?.length ? index => consult(version, n, index) : undefined} />}
              </article>;
            })}
          </div>
        </section>)}
      </div>
      {menu && <Dialog open onOpenChange={setMenu}><DialogContent className="als-menu">
        <DialogTitle>{t("al.studyVersions")}</DialogTitle>
        {versions.map(v => <button type="button" key={v.id} aria-pressed={active.includes(v)}
          disabled={active.length === 1 && active.includes(v)} onClick={() => {
            keepPlace();
            if (v.id === wordFocus?.version) setWordFocus(undefined);
            const next = toggleShown(active.map(row => row.id), v.id, versions.map(row => row.id), versions.length);
            setShown(next);
            try { localStorage.setItem(versionsKey, JSON.stringify(next)); }
            catch { /* Keep reading with the current selection even without storage. */ }
          }}>
          <strong>{v.label}</strong> {caption(v.id)} {active.includes(v) && <Check />}
        </button>)}
        <button className="als-primary" type="button" onClick={() => setMenu(false)}>{t("al.studyDone")}</button>
      </DialogContent></Dialog>}
    </div>}
    {selected && <WordPanel key={selected.word?.index} status={status} solver={props} versions={versions} selection={selected}
      onPick={word => setPicked({ ...selected, word })} onBack={back} />}
    {!selected && status}
  </div>;
}
