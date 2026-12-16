import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { DEFAULT_HOST } from "../dcs/config";
import { parseArticleTitle } from "../domain/afinacionWords";
import { BOOKS, bookLabel, bookNamesIn } from "../domain/books";
import { DEFAULT_SOURCE_PACKAGE } from "../domain/sourcePackage";
import { useUiLanguage } from "../i18n/language";
import { useT } from "../i18n/messages";

export type CatalogRepo = { owner: string; ta?: string; tw?: string };
export const Catalogs = createContext<{ host: string; lang?: string; repos: CatalogRepo[] }>({ host: DEFAULT_HOST, repos: [DEFAULT_SOURCE_PACKAGE] });

export function useBookName() {
  const language = useUiLanguage();
  const { lang } = useContext(Catalogs);
  return (code: string) => lang ? bookNamesIn(lang)?.(code) : bookLabel(code, language);
}

export function BookSelect({ book, value, change }: { book?: string; value: string; change: (s: string) => void }) {
  const t = useT();
  const language = useUiLanguage();
  return <label className="mde-field link-book">{t("mde.book")}
    <select className="af-input" value={value === book?.toUpperCase() ? "" : value} onChange={e => change(e.target.value)}>
      {!BOOKS.some(b => b.code === book?.toUpperCase()) && <option value="">{t("mde.thisBook")}</option>}
      {BOOKS.map(({ code }) => <option key={code} value={code === book?.toUpperCase() ? "" : code}>{bookLabel(code, language)}</option>)}
    </select>
  </label>;
}

type Titles = Map<string, string>;
const cache = new Map<string, Promise<Titles>>();
async function readTitles(url: string, kind: "ta" | "tw") {
  const response = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error(String(response.status));
  const pattern = kind === "ta" ? /^[^/]+\/([\w-]+\/[\w-]+)\/title\.md$/ : /^[^/]+\/bible\/([\w-]+\/[\w-]+)\.md$/;
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Empty response");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 8 * 1024 * 1024) {
      await reader.cancel();
      throw new Error("Archive too large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  const { unzip, strFromU8 } = await import("fflate");
  let expanded = 0;
  const files = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(bytes, { filter: file => {
      if (!pattern.test(file.name)) return false;
      expanded += file.originalSize;
      return expanded <= 16 * 1024 * 1024;
    } }, (error, data) => error ? reject(error) : resolve(data));
  });
  if (expanded > 16 * 1024 * 1024) throw new Error("Catalog too large");
  const result: Titles = new Map();
  for (const [path, data] of Object.entries(files)) {
    const text = strFromU8(data).trim();
    const id = pattern.exec(path)![1]!;
    result.set(id, (kind === "ta" ? text.split("\n")[0] : parseArticleTitle(text)) || id.split("/")[1]!.replaceAll("-", " "));
  }
  if (!result.size) throw new Error("Empty catalog");
  return result;
}

function titles(url: string, kind: "ta" | "tw") {
  const key = kind + url;
  if (!cache.has(key)) cache.set(key, readTitles(url, kind).catch(error => { cache.delete(key); throw error; }));
  return cache.get(key)!;
}
const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[-_/]/g, " ");

function useTitles(kind: "ta" | "tw", enabled: boolean) {
  const { host, repos } = useContext(Catalogs);
  const urls = repos.flatMap(r => r[kind] ? [host.replace(/\/$/, "") + "/" + encodeURIComponent(r.owner) + "/" + encodeURIComponent(r[kind]!) + "/archive/master.zip"] : []).join("|");

  const [retry, reload] = useState(0);
  const [results, setResults] = useState<(Titles | null | undefined)[]>();
  useEffect(() => {
    if (!enabled || !urls) return;
    let active = true;
    setResults(undefined);
    const list = urls.split("|").filter(Boolean);
    list.forEach((url, i) => {
      void titles(url, kind).catch(() => null).then(data => {
        if (active) setResults(old => {
          const next = old?.slice() ?? Array(list.length);
          next[i] = data;
          return next;
        });
      });
    });
    return () => { active = false; };
  }, [urls, kind, retry, enabled]);
  return { results, retry: () => reload(retry + 1) };
}

export function useChipTitles(box: React.RefObject<HTMLElement>, value: string, enabled: boolean, names: { academia: string; palabra: string }) {
  const ta = useTitles("ta", enabled && value.includes("/ta/man/")).results;
  const tw = useTitles("tw", enabled && value.includes("/tw/dict/bible/")).results;
  useEffect(() => {
    if (!enabled) return;
    for (const node of box.current?.querySelectorAll<HTMLElement>(".note-link-chip[data-rc]") ?? []) {
      const href = node.dataset.rc!;
      const id = href.split("/").slice(-2).join("/");
      const academy = href.includes("/ta/man/");
      const title = (academy ? ta : tw)?.find(dict => dict?.has(id))?.get(id);
      if (title) {
        const text = (academy ? names.academia : names.palabra) + ": " + title;
        if (node.firstChild instanceof Text && node.firstChild.data !== text) node.firstChild.data = text;
      }
    }
  }, [ta, tw, value, box, names, enabled]);
}

export function ArticlePicker({ kind, value, change }: { kind: "ta" | "tw"; value: string; change: (s: string) => void }) {
  const t = useT();
  const { results, retry } = useTitles(kind, true);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(40);
  const [manual, setManual] = useState("");
  const rows = useMemo(() => {
    const merged = new Map<string, Set<string>>();
    results?.forEach(dict => dict?.forEach((name, id) => {
      if (!merged.has(id)) merged.set(id, new Set());
      merged.get(id)!.add(name);
    }));
    return Array.from(merged, ([id, names]) => {
      const name = [...names].join(" · ");
      return { id, name, search: normalize(name + " " + id) };
    }).sort((a,b) => a.name.localeCompare(b.name));
  }, [results]);
  const words = normalize(query.trim()).split(/\s+/);
  const matches = rows.filter(r => words.every(w => r.search.includes(w)))
    .sort((a,b) => Number(b.search.startsWith(words[0]!)) - Number(a.search.startsWith(words[0]!)));
  const selected = rows.find(r => r.id === value);
  return <div className="link-search">
    <label className="mde-field">{t(kind === "ta" ? "mde.article" : "mde.word")}
      <input className="af-input" type="search" autoComplete="off" value={value ? selected?.name ?? value.split("/")[1]?.replaceAll("-", " ") : query}
        placeholder={t("mde.findTitle")} onFocus={e => e.target.select()}
        onChange={e => { setLimit(40); setQuery(e.target.value); change(""); }} />
    </label>
    {value ? <button type="button" onClick={() => { change(""); setQuery(""); }}>{t("mde.chooseAnother")}</button> :
      <div className="link-options" key={query}>
        {matches.slice(0, limit).map(({ id, name }) => <button type="button" key={id} onClick={() => change(id)}>{name}
          {kind === "tw" && <small>{t(id.startsWith("kt/") ? "mde.wordKt" : id.startsWith("names/") ? "mde.wordNames" : "mde.wordOther")}</small>}
        </button>)}
        {matches.length > limit && <button type="button" onClick={() => setLimit(limit + 40)}>{t("mde.moreTitles")}</button>}
        {!matches.length && <span role="status">{t(!results || results.includes(undefined) ? "mde.loadingTitles" : "mde.noTitles")}</span>}
      </div>}
    {results?.includes(null) && <button type="button" onClick={retry}>{t("mde.retryTitles")}</button>}
    {!value && results?.includes(null) && <details>
      <summary>{t("mde.manual")}</summary>
      <label className="mde-field">{t("mde.resourceCode")}
        <input className="af-input" placeholder={kind === "ta" ? "translate/figs-metaphor" : "kt/grace"} value={manual} onChange={e => setManual(e.target.value)} />
      </label>
      <button type="button" disabled={!/^[a-z0-9_-]+\/[a-z0-9_-]+$/.test(manual)} onClick={() => change(manual)}>{t("mde.useCode")}</button>
    </details>}
  </div>;
}
