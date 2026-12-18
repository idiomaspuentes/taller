import type { AlignmentGroup } from "@usfm-tools/types";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { LexiconRepo, Workspace } from "../config/types";
import type { GtSession } from "../dcs/auth";
import { lexiconRepos, loadLexiconEntry, loadLexiconField, reportLexiconEntry } from "../dcs/lexicon";
import { explainError } from "../dcs/userError";
import { glossOfWord, lexiconReport, otherWordsOfField, sensesOfWord, strongCode, strongParts, type FieldWord, type LexiconField, type LexiconFile, type LexiconSense, type StrongPart } from "../domain/lexicon";
import { loadReferents } from "../dcs/referents";
import { bookLabel } from "../domain/books";
import { alignmentGroupsForVerse } from "../domain/helpQuoteMatch";
import { loadEnglishScriptureChapterUsfm } from "../domain/referenceResources";
import type { StudySource } from "../domain/passageHelps";
import { extractDraftVerses, sourceReadingLines, parseSourceUsfm, verseTextsFromUsj } from "../domain/usfmAst";
import { refCards, referenceGloss, referenceQuote, selectedPronoun, visibleText, type RefCard } from "../domain/refCard";
import { REFERENT_ORDER, referentsOf, type ReferentFile, type ReferentKind, type ReferentTarget } from "../domain/referents";
import { describeMorph, type MorphLabel } from "../domain/morphology";
import { useT, type MessageKey } from "../i18n/messages";
import { useUiLanguage } from "../i18n/language";
import { SentenceSheet } from "./SentenceSheet";
import { LoadingState } from "./LoadingState";

/**
 * A word of the original as the text tags it. `occurrence` says which one it is among the words of its verse
 * that are written with the same letters, from 0: a verse may say «él» of two people.
 */
export type SheetWord = { surface: string; lemma: string; strong: string; morph?: string; occurrence?: number };

type Found = { part: StrongPart; file: LexiconFile | null; repo: LexiconRepo | undefined };

/** How the app's readers write a word's number: the texts add a digit to the Greek ones. */
const asTagged = (strong: string) => (strong.startsWith("G") ? `${strong}0` : strong);

/**
 * The other words of the field of meaning a sense is filed under: what else the original could have said, and
 * says elsewhere. Read when it is opened; each word opens its own entry.
 */
function FieldWords({ sense, strong, load, onOpen }: { sense: LexiconSense; strong: string; load: (code: string) => Promise<LexiconField | null>; onOpen: (word: FieldWord) => void }) {
  const t = useT();
  const [field, setField] = useState<LexiconField | null | undefined>(undefined);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked || !sense.domainCode) return;
    let alive = true;
    void load(sense.domainCode).then((found) => {
      if (alive) setField(found);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, sense.domainCode]);
  if (!sense.domainCode) return null;
  const others = field ? otherWordsOfField(field, strong) : [];
  const hebrew = strong.includes("H");
  return (
    <details className="ws-more ws-field" onToggle={(e) => (e.currentTarget.open ? setAsked(true) : undefined)}>
      <summary>{t("lx.field").replace("{name}", (sense.domain ?? "").split(" · ").pop() ?? "")}</summary>
      {field === undefined ? <p className="af-hint">{t("lx.fieldLoading")}</p> : null}
      {field === null || (field && !others.length) ? <p className="af-hint">{t("lx.fieldNone")}</p> : null}
      {others.length ? (
        <ul className="ws-field__words">
          {others.map((word) => (
            <li key={word.strong}>
              <button type="button" className="ws-field__word" onClick={() => onOpen(word)}>
                <span lang={hebrew ? "hbo" : "grc"}>{word.lemma}</span>
                {word.gloss ? <span className="ws-field__gloss">{word.gloss}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}

/** A word another one points to: how it is written, what it means, and where it is when it is in another verse. */
function TargetWord({ target, at, session, workspace, onOpen }: { target: ReferentTarget; at: { book: string; chapter: number; verse: number }; session: GtSession | null; workspace: Workspace | undefined; onOpen: () => void }) {
  const [gloss, setGloss] = useState("");
  const hebrew = target.strong.startsWith("H");
  useEffect(() => {
    setGloss("");
    const part = strongParts(asTagged(target.strong))[0];
    if (!part || !session) return;
    let alive = true;
    void loadLexiconEntry(session, lexiconRepos(workspace, part.kind), part.number).then((entry) => {
      if (alive && entry) setGloss(glossOfWord(entry.file, { book: at.book, chapter: target.chapter, verse: target.verse }, part.letter));
    });
    return () => {
      alive = false;
    };
  }, [target.strong, target.chapter, target.verse, at.book, session, workspace]);
  const elsewhere = target.chapter !== at.chapter || target.verse !== at.verse;
  return (
    <button type="button" className="ws-field__word" disabled={!target.strong} onClick={onOpen}>
      <span lang={hebrew ? "hbo" : "grc"}>{target.text}</span>
      {gloss || elsewhere ? <span className="ws-field__gloss">{[gloss, elsewhere ? `${target.chapter}:${target.verse}` : ""].filter(Boolean).join(" · ")}</span> : null}
    </button>
  );
}

const REFERENT_ASK: Record<ReferentKind, MessageKey> = { causer: "lx.causer", agent: "lx.agent", subject: "lx.subject", patient: "lx.patient", other: "lx.otherPart", refers: "lx.refers" };

/**
 * Who the word is about: what a pronoun stands for, and for a verb, who does it and to whom. Nothing is shown
 * for a word that points to no other.
 */
function Referents({ word, at, session, workspace, onOpen }: { word: SheetWord; at: { book: string; chapter: number; verse: number }; session: GtSession | null; workspace: Workspace | undefined; onOpen: (target: ReferentTarget) => void }) {
  const [targets, setTargets] = useState<ReferentTarget[]>([]);
  useEffect(() => {
    setTargets([]);
    if (!at.book || !at.chapter) return;
    let alive = true;
    void loadReferents(at.book).then((file) => {
      if (alive) setTargets(referentsOf(file, at, word.surface, word.occurrence));
    });
    return () => {
      alive = false;
    };
  }, [at.book, at.chapter, at.verse, word.surface, word.occurrence]);
  return <ReferentList targets={targets} at={at} session={session} workspace={workspace} onOpen={onOpen} />;
}

type ReadingContext = { session: GtSession | null; workspace?: Workspace };
export const ReadingLexicon = createContext<ReadingContext>({ session: null });
type Place = { book: string; chapter: number; verse: number };

type VerseReader = typeof import("./StudyPassage").ScriptureVerse;

type RefCardProps = {
  Reader: VerseReader;
  group: AlignmentGroup;
  groups: AlignmentGroup[];
  at: Place;
  showHebrew?: boolean;
  selectedWord?: string;
  alignedWords?: string[];
  emphasizeHebrew?: boolean;
  onAvailabilityChange?: (available: boolean) => void;
};

function useRefGloss(strong: string, at: Place) {
  const { session, workspace } = useContext(ReadingLexicon);
  const [result, setResult] = useState<{ key: string; gloss: string; session: GtSession; workspace?: Workspace }>();
  const key = [strong, at.book, at.chapter, at.verse].join("|");
  const { book, chapter, verse } = at;
  useEffect(() => {
    const part = strongParts(strong)[0];
    if (!session || !workspace || !part) return;
    let alive = true;
    void loadLexiconEntry(session, lexiconRepos(workspace, part.kind), part.number).then((entry) => {
      if (alive && entry) setResult({ key, session, workspace, gloss: referenceGloss(entry.file, { book, chapter, verse }, part.letter) });
    });
    return () => { alive = false; };
  }, [session, workspace, key, strong, book, chapter, verse]);
  return result?.key === key && result.session === session && result.workspace === workspace ? result.gloss : "";
}

/** The quoted words must come from a published alignment, never from a working translation. */
function useLiteralReference(book: string, target: ReferentTarget) {
  const { session } = useContext(ReadingLexicon);
  const { chapter, verse, strong, text } = target;
  const key = [book, chapter, verse, strong, text].join("|");
  const [result, setResult] = useState<{ key: string; quote: string; session: GtSession; source: StudySource }>();
  useEffect(() => {
    if (!session) return;
    let alive = true;
    void loadEnglishScriptureChapterUsfm(session, "ult", book, chapter).then((loaded) => {
      if (!loaded || !alive) return;
      const range = { chapter, from: verse, to: verse };
      const parsed = parseSourceUsfm(loaded.usfm);
      const flat = (parsed && verseTextsFromUsj(parsed.usj, range)) ?? extractDraftVerses(loaded.usfm, range).verses;
      const body = flat[verse];
      if (!body) return;
      const groups = alignmentGroupsForVerse(parsed?.alignments, book, chapter, verse);
      const quote = groups && referenceQuote({ strong, text }, groups, body);
      const source = { short: loaded.meta.short, verses: sourceReadingLines(loaded.usfm, chapter, flat), alignments: parsed?.alignments };
      setResult({ key, session, quote: quote || "", source });
    }).catch(() => { /* Keep the plain reference when the verse is unavailable. */ });
    return () => { alive = false; };
  }, [session, key, book, chapter, verse, strong, text]);
  return result?.key === key && result.session === session ? result : null;
}

function RefEntry({ target, book, showHebrew, onOpen, Reader }: {
  Reader: VerseReader;
  target: ReferentTarget; book: string; showHebrew: boolean; onOpen: () => void;
}) {
  const t = useT();
  const language = useUiLanguage();
  const ref = `${bookLabel(book, language)} ${target.chapter}:${target.verse}`;
  const gloss = visibleText(useRefGloss(asTagged(target.strong), { book, chapter: target.chapter, verse: target.verse }), showHebrew);
  const literal = useLiteralReference(book, target);
  const quote = visibleText(literal?.quote ?? "", showHebrew);
  const [expanded, setExpanded] = useState(false);
  const link = literal ? (
    <button type="button" className="ref-card__link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {ref} · {literal.source.short}
    </button>
  ) : ref;
  const hebrew = target.strong.startsWith("H") || /\p{Script=Hebrew}/u.test(target.text);
  const original = <bdi lang={hebrew ? "hbo" : "grc"} dir="auto">{target.text}</bdi>;
  return (
    <div className="ref-card__entry">
      {gloss ? <h4>{gloss}</h4> : null}
      {quote ? <p className="ref-card__quote"><span className="sp-tag">{literal?.source.short}</span> <span lang="en">«{quote}»</span></p> : null}
      {!hebrew || showHebrew ? (
        <dl>
          <div>
            <dt>{t(hebrew ? "refCard.hebrew" : "refCard.greek")}</dt>
            <dd>
              {target.strong ? (
                <button type="button" aria-haspopup="dialog" onClick={onOpen}>
                  {original}<span className="sr-only"> {t("refCard.open").replace("{ref}", ref)}</span>
                  <span aria-hidden="true">›</span>
                </button>
              ) : original}
            </dd>
          </div>
          <div><dt>{t("refCard.reference")}</dt><dd>{link}</dd></div>
        </dl>
      ) : <p className={gloss || quote ? "ref-card__ref" : "ref-card__place"}>{link}</p>}
      {expanded && literal && <Reader source={literal.source} book={book} chapter={target.chapter} verse={target.verse} showHebrew={showHebrew} lang="en" />}
    </div>
  );
}

function Companion({ value, selected, at, showHebrew }: {
  value: NonNullable<RefCard["companion"]>; selected: string; at: Place; showHebrew: boolean;
}) {
  const t = useT();
  const gloss = visibleText(useRefGloss(value.strong, at), showHebrew);
  return (
    <div className="ref-card__companion">
      <p>{t("refCard.companion").replace("{word}", selected)}</p>
      <strong>{value.word}</strong>{gloss ? ` (${gloss})` : null}
    </div>
  );
}

export function AlignedReferents({ Reader, group, groups, at, selectedWord = "", alignedWords, showHebrew = true, emphasizeHebrew, onAvailabilityChange }: RefCardProps) {
  const t = useT();
  const { session, workspace } = useContext(ReadingLexicon);
  const [read, setRead] = useState<{ book: string; file: ReferentFile | null }>();
  const [target, setTarget] = useState<ReferentTarget | null>(null);
  const { book } = at;
  useEffect(() => {
    let alive = true;
    void loadReferents(book).then((file) => { if (alive) setRead({ book, file }); });
    return () => { alive = false; };
  }, [book]);
  const file = read?.book === book ? read.file : null;
  const cards = refCards(file, at, group, groups, selectedWord, alignedWords);
  const available = cards.length > 0;
  // A hidden sheet must not reopen on the next word or when the original becomes visible again.
  useEffect(() => { setTarget(null); }, [book, at.chapter, at.verse, selectedWord, showHebrew, available]);
  const notify = useRef(onAvailabilityChange);
  useEffect(() => { notify.current = onAvailabilityChange; }, [onAvailabilityChange]);
  useEffect(() => {
    notify.current?.(available);
  }, [available]);
  useEffect(() => () => notify.current?.(false), []);
  const selected = selectedPronoun(visibleText(selectedWord, showHebrew));
  if (!available) return null;
  return (
    <div className="ref-card" data-emphasis={showHebrew && emphasizeHebrew || undefined}>
      {cards.map(({ role, targets, joint, companion }) => {
        const multiple = targets.length > 1;
        const uncertain = multiple && !joint;
        const question = !selected ? t(REFERENT_ASK[role])
          : joint ? t("refCard.joint").replace("{word}", selected)
          : uncertain ? t("refCard.possible").replace("{word}", selected)
          : t("refCard.refers").replace("{word}", selected);
        return (
          <section key={role} className="ref-card__group">
            <h3>{question}</h3>
            {uncertain ? <p className="ref-card__uncertain">{t("refCard.uncertain")}</p> : null}
            <ul role="list" data-kind={joint ? "joint" : multiple ? "possible" : "single"}>
              {targets.map((entry, index) => (
                <li key={index}>
                  {joint && index > 0 ? <div className="ref-card__join"><span aria-hidden="true">+</span><span className="sr-only">{t("refCard.and")}</span></div> : null}
                  <RefEntry key={book + ":" + entry.chapter + ":" + entry.verse} Reader={Reader} target={entry} book={book} showHebrew={showHebrew} onOpen={() => setTarget(entry)} />
                </li>
              ))}
            </ul>
            {companion && selected && visibleText(companion.word, showHebrew) ? <Companion value={companion} selected={selected} at={at} showHebrew={showHebrew} /> : null}
          </section>
        );
      })}
      <small>{cards.some((card) => card.role !== "refers") ? t("refCard.participant") + " · " : ""}{t("lx.refCredit")}</small>
      {target && (showHebrew || target.strong.startsWith("G")) ? (
        <div onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }}>
          <WordSheet word={{ surface: target.text, lemma: target.text, strong: asTagged(target.strong) }}
            at={{ book, chapter: target.chapter, verse: target.verse }}
            session={session} workspace={workspace} readOnly onClose={() => setTarget(null)} />
        </div>
      ) : null}
    </div>
  );
}

function ReferentList({ targets, at, surface, session, workspace, onOpen }: ReadingContext & {
  targets: ReferentTarget[]; at: Place; surface?: string; onOpen: (target: ReferentTarget) => void;
}) {
  const t = useT();
  if (!targets.length) return null;
  // A word of Hebrew may be a verb and its object in one: each piece under its own question.
  const groups = new Map<string, ReferentTarget[]>();
  for (const target of targets) groups.set(`${target.kind}|${target.piece ?? ""}`, [...(groups.get(`${target.kind}|${target.piece ?? ""}`) ?? []), target]);
  const ordered = [...groups.values()].sort((a, b) => REFERENT_ORDER.indexOf(a[0]!.kind) - REFERENT_ORDER.indexOf(b[0]!.kind));
  return (
    <section className="ws-refs">
      {surface ? <bdi dir="auto">{surface}</bdi> : null}
      {ordered.map((group) => {
        const first = group[0]!;
        return (
          <div key={`${first.kind}|${first.piece ?? ""}`} className="ws-refs__group">
            <p className="af-lbl">{first.kind === "refers" && first.piece ? t("lx.refersPiece").replace("{piece}", first.piece) : t(REFERENT_ASK[first.kind])}</p>
            <ul className="ws-field__words">
              {group.map((target, i) => (
                <li key={i}>
                  <TargetWord target={target} at={at} session={session} workspace={workspace} onOpen={() => onOpen(target)} />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <p className="ws-meta">{t("lx.refCredit")}</p>
    </section>
  );
}

function Sense({ sense, field }: { sense: LexiconSense; field?: Omit<Parameters<typeof FieldWords>[0], "sense"> }) {
  const t = useT();
  const english = sense.lang === "en" || sense.definitionLang === "en";
  return (
    <li className="ws-sense">
      {sense.glosses?.length ? <p className="ws-glosses">{sense.glosses.join(", ")}</p> : null}
      {sense.definition ? (
        <p className="ws-def" lang={english ? "en" : undefined}>
          {sense.definition}
          {english ? <span className="ws-tag"> {t("lx.inEnglish")}</span> : null}
        </p>
      ) : null}
      {sense.domain ? <p className="ws-meta">{sense.domain}</p> : null}
      {field ? <FieldWords sense={sense} {...field} /> : null}
      {sense.comments ? (
        <p className="ws-note">
          <strong>{t("lx.comments")}</strong> {sense.comments}
        </p>
      ) : null}
      {sense.etymology ? (
        <p className="ws-meta">
          <strong>{t("lx.origin")}</strong> {sense.etymology}
        </p>
      ) : null}
    </li>
  );
}

/**
 * What a word of the original means, over the tool: the sense the lexicon gives for the verse in hand first, the
 * word's other senses one tap away. A sheet from the bottom on a phone, where the thumb is; a dialog on a desk.
 * Whoever sees something wrong in an entry says so from here, and it reaches the people who keep the lexicon.
 */
export function WordSheet({
  word: asked,
  at,
  session,
  workspace,
  onClose,
  onSeparate,
  readOnly,
  inDiagram,
  literal,
}: {
  /** The word to show, or `null` while the sheet is closed. */
  word: SheetWord | null;
  at: { book: string; chapter: number; verse: number };
  session: GtSession | null;
  workspace: Workspace | undefined;
  onClose: () => void;
  /** Given when the word shares its box with others and can be taken out of it. */
  onSeparate?: () => void;
  /** On a screen that is only being tried, the diagram of the sentence is read and not changed. */
  readOnly?: boolean;
  /** Opened over the diagram of its sentence: closing it goes back there, so it does not offer to open it again. */
  inDiagram?: boolean;
  /** Read for a literal text (the TPL): the sense a lexicon gives is said not to be, always, the literal rendering. */
  literal?: boolean;
}) {
  const t = useT();
  const language = useUiLanguage();
  /** A word of the same field that was opened from the sheet, in place of the one the text was touched at. */
  const [other, setOther] = useState<(SheetWord & { at?: { chapter: number; verse: number } }) | null>(null);
  // The word that was asked for, by what it is: a screen that draws itself again hands the same word as a new
  // object, and that must not close what was opened from the sheet.
  const askedKey = asked ? `${asked.surface}|${asked.strong}|${asked.occurrence ?? ""}|${at.chapter}:${at.verse}` : "";
  useEffect(() => setOther(null), [askedKey]);
  const word = asked ? (other ?? asked) : null;
  /** The verse the word in hand is read in: one opened from its sentence has its own, one from a field has none. */
  const here = other?.at ? { book: at.book, ...other.at } : at;
  const placed = !other || Boolean(other.at);
  /** The sentence of the word, shown over this sheet. */
  const [sentence, setSentence] = useState(false);
  /** A word touched in that diagram, opened over it: the diagram stays where it was, under the word. */
  const [inSentence, setInSentence] = useState<{ word: SheetWord; chapter: number; verse: number } | null>(null);
  useEffect(() => setSentence(false), [askedKey]);
  const [found, setFound] = useState<Found[] | null>(null);
  /** The report being written about the entry; `null` while nobody is writing one. */
  const [report, setReport] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ number: number; url: string } | null>(null);
  const [error, setError] = useState("");
  const strong = word?.strong ?? "";

  useEffect(() => {
    let alive = true;
    setFound(null);
    setReport(null);
    setSent(null);
    setError("");
    if (!strong || !session) {
      setFound([]);
      return;
    }
    void Promise.all(
      strongParts(strong).map(async (part) => {
        const repos = lexiconRepos(workspace, part.kind);
        const entry = await loadLexiconEntry(session, repos, part.number);
        // With no entry, a report (the word is missing) goes to the first lexicon the workspace reads.
        return { part, file: entry?.file ?? null, repo: entry?.repo ?? repos[0] };
      }),
    ).then((rows) => {
      if (alive) setFound(rows);
    });
    return () => {
      alive = false;
    };
  }, [strong, session, workspace]);

  const parts = strongParts(strong);
  const hebrew = parts[0]?.kind === "hebrew";
  const main = found?.find((row) => row.file) ?? found?.[0];
  const mainSenses = main?.file ? sensesOfWord(main.file, at, main.part.letter) : undefined;
  const pos = mainSenses?.entries[0]?.pos?.join(", ");
  const credit = workspace?.lexicons?.credit?.[language];
  // The grammar of this very form, from the text; the lexicon's part of speech only when the text gives none.
  const say = (labels: MorphLabel[]) => labels.map((label) => ("key" in label ? t(`mo.${label.key}` as MessageKey) : label.text)).join(", ");
  const morph = describeMorph(word?.morph).map(say).filter(Boolean);

  async function send() {
    if (!word || !session || !main?.repo || !report?.trim()) return;
    setSending(true);
    setError("");
    try {
      const shown = mainSenses?.here[0];
      const issue = lexiconReport({
        text: report,
        surface: word.surface,
        lemma: word.lemma,
        part: main.part,
        at,
        shown: shown ? [shown.glosses?.join(", "), shown.definition].filter(Boolean).join(" — ") : "",
        username: session.username,
        labels: { word: t("lx.rWord"), lemma: t("lx.lemma"), entry: t("lx.rEntry"), verse: t("lx.rVerse"), shown: t("lx.rShown"), missing: t("lx.rMissing"), from: t("lx.rFrom") },
      });
      setSent(await reportLexiconEntry(session, main.repo, issue));
      setReport(null);
    } catch (err) {
      setError(explainError(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <>
    <Dialog open={Boolean(word)} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="word-sheet" aria-label={t("lx.aria")}>
        {word ? (
          <>
            <header className="ws-head">
              <DialogTitle className="ws-word" lang={hebrew ? "hbo" : "grc"} dir={hebrew ? "rtl" : undefined}>
                {word.surface}
              </DialogTitle>
            </header>
            {other && asked ? (
              <button type="button" className="af-link" onClick={() => setOther(null)}>
                {t("lx.back").replace("{word}", asked.surface)}
              </button>
            ) : null}
            <dl className="ws-facts">
              {word.lemma ? (
                <div>
                  <dt>{t("lx.lemma")}</dt>
                  <dd lang={hebrew ? "hbo" : "grc"}>{word.lemma}</dd>
                </div>
              ) : null}
              {morph.length || pos ? (
                <div>
                  <dt>{t("lx.morph")}</dt>
                  <dd>{morph.length ? morph.join(" + ") : pos}</dd>
                </div>
              ) : null}
              {parts.length ? (
                <div>
                  <dt>{t("lx.strong")}</dt>
                  <dd>{parts.map(strongCode).join(" · ")}</dd>
                </div>
              ) : null}
            </dl>

            {/* Only of the word the text was touched at: one opened from here is not read in its verse. */}
            {placed ? <Referents word={word} at={here} session={session} workspace={workspace} onOpen={(target) => setOther({ surface: target.text, lemma: target.text, strong: asTagged(target.strong) })} /> : null}
            {placed && here.book && here.chapter && !inDiagram ? (
              <button type="button" className="af-link ws-sentence-open" onClick={() => setSentence(true)}>
                {t("st.open")}
              </button>
            ) : null}

            {/* Translators took the sense a lexicon gives for the literal way to say a word (16 October). */}
            {literal && found !== null && found.some((row) => row.file) ? <p className="af-hint ws-literal">{t("lx.notLiteral")}</p> : null}
            {found === null ? <LoadingState shape="text" label={t("lx.loading")} lines={4} /> : null}
            {found !== null && !found.some((row) => row.file) ? <p className="af-hint">{t("lx.none")}</p> : null}

            {(found ?? []).map(({ part, file, repo }) => {
              if (!file) return null;
              // A word opened from its field is not of the verse in hand: all its senses are shown.
              const senses = sensesOfWord(file, placed ? here : { book: "", chapter: 0, verse: 0 }, part.letter);
              const field = session && repo ? { strong: word.strong, load: (code: string) => loadLexiconField(session, repo, code), onOpen: (next: FieldWord) => setOther({ surface: next.lemma, lemma: next.lemma, strong: asTagged(next.strong) }) } : undefined;
              const pending = senses.entries.some((e) => e.review === "pending");
              return (
                <section key={`${part.kind}-${part.number}`} className="ws-part">
                  {senses.entries.length ? (
                    <>
                      {senses.byVerse ? <p className="af-lbl">{t("lx.here")}</p> : senses.here.length > 1 ? <p className="af-lbl">{t("lx.senses").replace("{n}", String(senses.here.length))}</p> : null}
                      <ul className="ws-senses">
                        {senses.here.map((sense, i) => (
                          <Sense key={i} sense={sense} field={field} />
                        ))}
                      </ul>
                      {senses.other.length ? (
                        <details className="ws-more">
                          <summary>{t("lx.others").replace("{n}", String(senses.other.length))}</summary>
                          <ul className="ws-senses">
                            {senses.other.map((sense, i) => (
                              <Sense key={i} sense={sense} field={field} />
                            ))}
                          </ul>
                        </details>
                      ) : null}
                    </>
                  ) : (
                    // A plain Door43 lexicon: a gloss and a line, no senses.
                    <ul className="ws-senses">
                      <Sense sense={{ glosses: file.brief ? [file.brief] : [], definition: file.long }} />
                    </ul>
                  )}
                  {pending ? <p className="ws-meta">{t("lx.pending")}</p> : null}
                </section>
              );
            })}

            {onSeparate ? (
              <Button type="button" size="sm" variant="outline" onClick={onSeparate}>
                {t("lx.separate")}
              </Button>
            ) : null}

            {report !== null ? (
              <div className="ws-report" role="group" aria-label={t("lx.report")}>
                <label className="af-lbl" htmlFor="ws-report-text">
                  {t("lx.reportAsk")}
                </label>
                <textarea id="ws-report-text" className="af-textarea" rows={3} value={report} autoFocus onChange={(e) => setReport(e.target.value)} />
                <p className="ws-meta">{t("lx.reportHint")}</p>
                {error ? (
                  <p className="ws-error" role="alert">
                    {error}
                  </p>
                ) : null}
                <div className="af-row-buttons">
                  <Button type="button" size="sm" disabled={sending || !report.trim()} onClick={() => void send()}>
                    {sending ? t("lx.reportSending") : t("lx.reportSend")}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" disabled={sending} onClick={() => setReport(null)}>
                    {t("af.cancel")}
                  </Button>
                </div>
              </div>
            ) : sent ? (
              <p className="ws-sent" role="status">
                {t("lx.reportSent")}{" "}
                <a href={sent.url} target="_blank" rel="noreferrer">
                  {t("lx.reportSee").replace("{n}", String(sent.number))}
                </a>
              </p>
            ) : found !== null && session && main?.repo ? (
              <button type="button" className="af-link ws-report-open" onClick={() => setReport("")}>
                {t("lx.report")}
              </button>
            ) : null}

            {credit && found?.some((row) => row.file) ? <p className="ws-credit">{credit}</p> : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
    {sentence && word && placed ? (
      <SentenceSheet
        at={here}
        focus={{ surface: word.surface, occurrence: word.occurrence }}
        session={session}
        workspace={workspace}
        teamOrg={readOnly ? undefined : workspace?.pmOrg}
        onWord={(next, place) => setInSentence({ word: next, chapter: place.chapter, verse: place.verse })}
        onClose={() => {
          setInSentence(null);
          setSentence(false);
        }}
      />
    ) : null}
    {sentence && inSentence ? (
      <WordSheet word={inSentence.word} at={{ book: here.book, chapter: inSentence.chapter, verse: inSentence.verse }} session={session} workspace={workspace} onClose={() => setInSentence(null)} readOnly inDiagram />
    ) : null}
    </>
  );
}
