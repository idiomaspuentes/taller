import { useState, type KeyboardEvent } from "react";
import type { GtSession } from "../dcs/auth";
import { bookLabel } from "../domain/books";
import { displayOrgTeamName } from "../domain/roles";
import { percentOf } from "../domain/workProgress";
import { useUiLanguage } from "../i18n/language";
import { useT } from "../i18n/messages";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { BooksPanel } from "./BooksPanel";
import { LoadingState } from "./LoadingState";
import { TeamPeople } from "./TeamPeople";
import { useSpaceWork } from "./useSpaceWork";

type Props = {
  session: GtSession;
  pmOrg: string;
  lang: string;
  contentOrg: string;
  /** The org teams of whoever coordinates without managing: only their work. Absent for everybody else. */
  teams?: string[];
  /** To «Equipo hoy», for whoever can act on what is stuck. */
  onOpenToday?: () => void;
};

const TABS = [
  { id: "resumen", label: "pn.tabSummary" },
  { id: "libros", label: "pn.tabBooks" },
  { id: "personas", label: "pn.tabPeople" },
] as const;
type Tab = (typeof TABS)[number]["id"];
const TAB_KEY = "taller-panorama-tab";

/** The part last looked at in this tab of the browser, so coming back from «Equipo hoy» lands where one was. */
function keptTab(): Tab {
  try {
    const kept = sessionStorage.getItem(TAB_KEY);
    return kept === "libros" || kept === "personas" ? kept : "resumen";
  } catch {
    return "resumen";
  }
}

/** «{n} cosas llevan días quietas»: the number in bold, so it is read first. */
function stuckText(text: string, n: number) {
  const [before, after] = text.split("{n}");
  return (
    <>
      {before}
      <strong>{n}</strong>
      {after}
    </>
  );
}

/**
 * «Panorama»: how each book of the space goes, for whoever follows the work without handing it out
 * («Acompañamiento»), and for whoever manages or coordinates. Nothing is done here, so nothing is filled.
 *
 * One part at a time, so the screen never grows into a long scroll: «Resumen» (every book in a line, and what stands
 * still), «Libros» (one book with its phases) and «Personas». Tabs under the title on a phone; on a computer a column
 * on the left, with the books listed under «Libros», as in a project dashboard.
 */
export function PanoramaView({ session, pmOrg, lang, contentOrg, teams, onOpenToday }: Props) {
  const t = useT();
  const language = useUiLanguage();
  const work = useSpaceWork({ session, pmOrg, lang, contentOrg, teams });
  // Only what has stood still: open decisions are not «quietas».
  const stuck = work.rows.stuck.length;
  const teamNames = (teams ?? []).map((name) => displayOrgTeamName(name)).join(", ");
  const [tab, setTabState] = useState<Tab>(keptTab);
  const [picked, setPicked] = useState("");
  // The book shown in «Libros»: the one picked, or the first (the order of «Proyectos»).
  const book = work.books.some((row) => row.book === picked) ? picked : (work.books[0]?.book ?? "");

  function setTab(next: Tab) {
    setTabState(next);
    try {
      sessionStorage.setItem(TAB_KEY, next);
    } catch {
      /* blocked storage: the part is not kept */
    }
  }
  // The tabs as the keyboard expects them: arrows move between them, Home and End go to the ends.
  function onTabKey(event: KeyboardEvent<HTMLDivElement>) {
    const at = TABS.findIndex((item) => item.id === tab);
    const to =
      event.key === "ArrowRight" ? (at + 1) % TABS.length
      : event.key === "ArrowLeft" ? (at + TABS.length - 1) % TABS.length
      : event.key === "Home" ? 0
      : event.key === "End" ? TABS.length - 1
      : -1;
    if (to < 0) return;
    event.preventDefault();
    setTab(TABS[to].id);
    document.getElementById(`pn-tab-${TABS[to].id}`)?.focus();
  }
  function openBook(code: string) {
    setPicked(code);
    setTab("libros");
  }

  const hasWork = work.loaded && (work.books.length > 0 || work.people.length > 0 || stuck > 0);

  return (
    <div className="hub panorama">
      <div className="hub-header">
        <div>
          <h1 className="hub-title">{t("pn.title")}</h1>
          <p className="hub-lede">{teams ? t("pn.ledeTeams").replace("{teams}", teamNames) : t("pn.lede")}</p>
        </div>
        <Button type="button" size="sm" variant="outline" className="panorama-refresh" disabled={work.busy} onClick={() => void work.reload()}>
          {work.busy ? t("td.refreshing") : t("td.refresh")}
        </Button>
      </div>

      {work.error ? (
        <Alert variant="destructive">
          <AlertDescription>{work.error}</AlertDescription>
        </Alert>
      ) : null}
      {work.busy && !work.loaded ? <LoadingState shape="list" label={t("td.loading")} /> : null}

      {work.loaded && !work.projects.length && !work.books.length && !work.error ? (
        <div className="hub-empty-panel">
          <span className="hub-empty-panel__kicker">{t("pn.title")}</span>
          <h2 className="hub-empty-panel__title">{t("td.emptyTitle")}</h2>
          <p className="hub-empty-panel__body">{t("pn.emptyBody")}</p>
        </div>
      ) : null}

      {hasWork ? (
        <div className="panorama-layout">
          {/* On a phone: the three parts as tabs under the title. */}
          <div className="panorama-tabs" role="tablist" aria-label={t("pn.sections")} onKeyDown={onTabKey}>
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`pn-tab-${item.id}`}
                aria-selected={tab === item.id}
                aria-controls={tab === item.id ? "pn-panel" : undefined}
                tabIndex={tab === item.id ? 0 : -1}
                className="panorama-tab"
                onClick={() => setTab(item.id)}
              >
                {t(item.label)}
              </button>
            ))}
          </div>

          {/* On a computer: the same parts as a column, with every book under «Libros». */}
          <nav className="panorama-nav" aria-label={t("pn.sections")}>
            {TABS.map((item) => (
              <div key={item.id} className="panorama-nav__group">
                <button
                  type="button"
                  className="panorama-nav__item"
                  // «Libros» is marked through its book; the section itself reads strong while it is open.
                  aria-current={tab === item.id && item.id !== "libros" ? "page" : undefined}
                  data-open={tab === item.id || undefined}
                  onClick={() => setTab(item.id)}
                >
                  {t(item.label)}
                </button>
                {item.id === "libros" && work.books.length ? (
                  <ul className="panorama-nav__books">
                    {work.books.map((row) => (
                      <li key={row.book}>
                        <button
                          type="button"
                          className="panorama-nav__book"
                          aria-current={tab === "libros" && book === row.book ? "page" : undefined}
                          onClick={() => openBook(row.book)}
                        >
                          <span>{bookLabel(row.book, language)}</span>
                          <span className="panorama-nav__percent">{t("pg.percent").replace("{n}", String(percentOf(row.standing.fraction)))}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
          </nav>

          {/* Named by itself: on a computer the tabs are hidden and the column names the part. */}
          <div className="panorama-panel" id="pn-panel" role="tabpanel" aria-label={t(TABS.find((item) => item.id === tab)!.label)}>
            {tab === "resumen" ? (
              <>
                {/* What is stuck, only as a number: whoever can act on it has «Equipo hoy». */}
                {stuck ? (
                  <p className="panorama-stuck">
                    <span>{stuckText(stuck === 1 ? t("pn.stuckOne") : t("pn.stuck"), stuck)}</span>
                    {onOpenToday ? (
                      <button type="button" className="chat-link" onClick={onOpenToday}>
                        {t("pn.toToday")}
                      </button>
                    ) : null}
                  </p>
                ) : null}
                {/* Every book in a line; touching one opens it in «Libros». */}
                <BooksPanel books={work.books} recordMissing={work.elsewhere === null} page onPick={openBook} />
              </>
            ) : null}

            {tab === "libros" ? (
              <>
                {/* On a phone, which book: one touch each (on a computer the column has them). */}
                {work.books.length > 1 ? (
                  <div className="panorama-chips" role="group" aria-label={t("pn.tabBooks")}>
                    {work.books.map((row) => (
                      <button key={row.book} type="button" className="panorama-chip" aria-pressed={book === row.book} onClick={() => setPicked(row.book)}>
                        {bookLabel(row.book, language)}
                      </button>
                    ))}
                  </div>
                ) : null}
                {book ? (
                  <BooksPanel key={book} books={work.books} recordMissing={work.elsewhere === null} page only={book} />
                ) : (
                  <p className="books__note">{t("pn.noBooks")}</p>
                )}
              </>
            ) : null}

            {tab === "personas" ? (
              work.people.length ? (
                <TeamPeople session={session} people={work.people} startOpen />
              ) : (
                <p className="books__note">{t("pn.noPeople")}</p>
              )
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
