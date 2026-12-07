import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { GtSession } from "../dcs/auth";
import { bookLabel } from "../domain/books";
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
  /** The org teams of whoever coordinates without managing: what stands still and the people are only theirs. */
  teams?: string[];
  /**
   * Whether the people are shown: only to whoever can help them (manages, coordinates or follows). Between colleagues
   * it would be a comparison (Abel, 7 December 2026).
   */
  seePeople: boolean;
  /** To «Equipo hoy», for whoever can act on what is stuck. */
  onOpenToday?: () => void;
};

/** One part at a time: the summary, one book, or the people. */
type Part = { kind: "resumen" } | { kind: "libro"; book: string } | { kind: "personas" };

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
 * «Todo», the general level of «Avance» (it was «Panorama»): how each book of the space goes, for everybody. Nothing
 * is done here, so nothing is filled.
 *
 * One part at a time, so the screen never grows into a long scroll, and with no second row of tabs under the levels
 * of «Avance» (Abel, 7 December 2026): on a phone the summary lists the books, touching one opens it in the same place
 * with a way back, and «Personas» is a link at the end. On a computer a column on the left has the parts, with the
 * books listed under «Libros», as in a project dashboard.
 */
export function PanoramaView({ session, pmOrg, lang, contentOrg, teams, seePeople, onOpenToday }: Props) {
  const t = useT();
  const language = useUiLanguage();
  const work = useSpaceWork({ session, pmOrg, lang, contentOrg, teams });
  // Only what has stood still: open decisions are not «quietas».
  const stuck = work.rows.stuck.length;
  const [asked, setPart] = useState<Part>({ kind: "resumen" });
  // A book that is no longer in the space, or the people for whoever may not see them, fall back to the summary.
  const part: Part =
    asked.kind === "libro" && !work.books.some((row) => row.book === asked.book) ? { kind: "resumen" }
    : asked.kind === "personas" && !seePeople ? { kind: "resumen" }
    : asked;
  const openBook = (book: string) => setPart({ kind: "libro", book });
  const toSummary = () => setPart({ kind: "resumen" });

  const hasWork = work.loaded && (work.books.length > 0 || work.people.length > 0 || stuck > 0);
  const partLabel = part.kind === "libro" ? bookLabel(part.book, language) : t(part.kind === "personas" ? "pn.tabPeople" : "pn.tabSummary");

  return (
    <div className="hub panorama">
      <div className="panorama-head">
        <p className="hub-lede">{t("pn.lede")}</p>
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
          <span className="hub-empty-panel__kicker">{t("nav.avance")}</span>
          <h2 className="hub-empty-panel__title">{t("td.emptyTitle")}</h2>
          <p className="hub-empty-panel__body">{t("pn.emptyBody")}</p>
        </div>
      ) : null}

      {hasWork ? (
        <div className="panorama-layout">
          {/* On a computer: the parts as a column, with every book under «Libros». */}
          <nav className="panorama-nav" aria-label={t("pn.sections")}>
            <div className="panorama-nav__group">
              <button type="button" className="panorama-nav__item" aria-current={part.kind === "resumen" ? "page" : undefined} onClick={toSummary}>
                {t("pn.tabSummary")}
              </button>
            </div>
            {work.books.length ? (
              <div className="panorama-nav__group">
                {/* «Libros» is marked through its book; the section itself reads strong while one is open. */}
                <button
                  type="button"
                  className="panorama-nav__item"
                  data-open={part.kind === "libro" || undefined}
                  onClick={() => openBook(part.kind === "libro" ? part.book : work.books[0].book)}
                >
                  {t("pn.tabBooks")}
                </button>
                <ul className="panorama-nav__books">
                  {work.books.map((row) => (
                    <li key={row.book}>
                      <button
                        type="button"
                        className="panorama-nav__book"
                        aria-current={part.kind === "libro" && part.book === row.book ? "page" : undefined}
                        onClick={() => openBook(row.book)}
                      >
                        <span>{bookLabel(row.book, language)}</span>
                        <span className="panorama-nav__percent">{t("pg.percent").replace("{n}", String(percentOf(row.standing.fraction)))}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {seePeople ? (
              <div className="panorama-nav__group">
                <button type="button" className="panorama-nav__item" aria-current={part.kind === "personas" ? "page" : undefined} onClick={() => setPart({ kind: "personas" })}>
                  {t("pn.tabPeople")}
                </button>
              </div>
            ) : null}
          </nav>

          <section className="panorama-panel" aria-label={partLabel}>
            {part.kind === "resumen" ? (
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
                {/* Every book in a line; touching one opens it here. */}
                <BooksPanel books={work.books} recordMissing={work.elsewhere === null} page onPick={openBook} />
                {/* On a phone, the people at the end, for whoever may see them (on a computer the column has them). */}
                {seePeople ? (
                  <button type="button" className="panorama-to-people" onClick={() => setPart({ kind: "personas" })}>
                    {t("pn.toPeople")}
                    <ChevronRight aria-hidden />
                  </button>
                ) : null}
              </>
            ) : (
              <>
                {/* On a phone, the way back to the books (on a computer the column is the way). */}
                <button type="button" className="panorama-back" onClick={toSummary}>
                  <ChevronLeft aria-hidden />
                  {t("pn.backToBooks")}
                </button>
                {part.kind === "libro" ? (
                  <BooksPanel key={part.book} books={work.books} recordMissing={work.elsewhere === null} page only={part.book} />
                ) : work.people.length ? (
                  <TeamPeople session={session} people={work.people} startOpen />
                ) : (
                  <p className="books__note">{t("pn.noPeople")}</p>
                )}
              </>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
