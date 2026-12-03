import { useEffect, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { GtSession } from "../dcs/auth";
import { loadPmConfig } from "../dcs/issues";
import { loadDoneElsewhere, loadTeamToday } from "../dcs/teamToday";
import { bookLabel } from "../domain/books";
import { spaceBooks, type SpaceBook } from "../domain/bookStanding";
import { processPlan } from "../domain/processes";
import { PUBLISHED_FROM } from "../domain/doneElsewhere";
import { endDateText, paceNumber, paceOf, PACE_WEEKS } from "../domain/pace";
import { localizeName } from "../domain/templateNames";
import { percentOf } from "../domain/workProgress";
import { useUiLanguage } from "../i18n/language";
import { useT } from "../i18n/messages";
import { ProgressBar } from "./ProgressBar";

type Props = {
  books: SpaceBook[];
  /** The record of the work done before Taller could not be read: only the books of Taller are shown. */
  recordMissing?: boolean;
  /** Folded until it is opened (where it is not the first thing on the screen). */
  folded?: boolean;
  /**
   * Where the books are what the screen is for («Panorama»): a heading instead of a fold, the first book open, and each
   * phase one row with its bar whose tasks open on a touch, so every book stays within reach on a phone.
   */
  page?: boolean;
  /** Only this book, open with its phases (one book at a time, picked elsewhere on the screen). */
  only?: string;
  /** Each book one line that leads to its detail instead of opening here (the summary of «Panorama»). */
  onPick?: (book: string) => void;
};

/**
 * «Libros»: every book of the space and how far it is, counting what was done before Taller. One bar and one line
 * each; touching a book shows its phases and tasks.
 */
export function BooksPanel({ books, recordMissing, folded, page, only, onPick }: Props) {
  const t = useT();
  const language = useUiLanguage();
  const [open, setOpen] = useState(!folded);
  const [book, setBook] = useState(() => (page ? (books[0]?.book ?? "") : ""));
  // On the page, the book whose tasks are shown under its phases (the phases alone until asked).
  const [tasksOf, setTasksOf] = useState("");
  const now = useMemo(() => new Date(), []);

  if (!books.length && !recordMissing) return null;
  const listed = only ? books.filter((row) => row.book === only) : books;

  function line(row: SpaceBook): string {
    const { fraction, before, started } = row.standing;
    if (fraction >= 1) return before >= 1 ? t(row.elsewhere?.from === PUBLISHED_FROM ? "bk.publishedBefore" : "bk.finishedBefore") : t("bk.finished");
    const parts: string[] = [];
    if (row.paused) parts.push(t("bk.paused"));
    if (started) {
      const pace = paceOf(row.issues, row.plan, now);
      parts.push(
        (pace.perWeek > 0 ? t("pc.pace").replace("{weeks}", String(PACE_WEEKS)).replace("{n}", paceNumber(pace.perWeek, language)) : t("pc.none").replace("{weeks}", String(PACE_WEEKS))) +
          (pace.endsAt ? ` ${t("pc.ends").replace("{date}", endDateText(pace.endsAt, language))}` : ""),
      );
    } else if (!row.paused) parts.push(t("bk.notInTaller"));
    if (before > 0) parts.push(t("bk.before").replace("{n}", String(percentOf(before))));
    return parts.join(" ");
  }

  return (
    <section className={page ? "books books--page" : "today-group books"} aria-labelledby="books-title">
      {only ? null : page ? (
        <h2 id="books-title" className="books__title">
          {t("bk.title")}{" "}
          <span className="books__count">{books.length}</span>
        </h2>
      ) : (
        <button type="button" className="today-group__head" aria-expanded={open} onClick={() => setOpen((prev) => !prev)}>
          <h2 id="books-title" className="today-group__title">
            {t("bk.title")}
          </h2>
          <span className="today-group__count">{books.length}</span>
        </button>
      )}
      {open || page ? (
        <>
          {recordMissing ? <p className={page ? "books__note" : "today-group__empty"}>{t("bk.recordMissing")}</p> : null}
          <ul className={page ? "books__list" : "today-list"}>
            {listed.map((row) => {
              const percent = percentOf(row.standing.fraction);
              const shown = only ? true : onPick ? false : book === row.book;
              const name = bookLabel(row.book, language);
              return (
                <li key={row.book} className="book-row" data-done={row.standing.fraction >= 1 || undefined}>
                  {only ? (
                    // The one book shown: its name as the heading, nothing to open or close.
                    <div className="book-row__head book-row__head--still">
                      <h2 id="books-title" className="book-row__name">
                        {name}
                      </h2>
                      <span className="book-row__percent">{t("pg.percent").replace("{n}", String(percent))}</span>
                      <ProgressBar value={row.standing.fraction} label={t("bk.barLabel").replace("{book}", name).replace("{n}", String(percent))} />
                      <span className="book-row__line">{line(row)}</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="book-row__head"
                      aria-expanded={onPick ? undefined : shown}
                      onClick={() => (onPick ? onPick(row.book) : setBook(shown ? "" : row.book))}
                    >
                      <span className="book-row__name">
                        {name}
                        <ChevronRight aria-hidden />
                      </span>
                      <span className="book-row__percent">{t("pg.percent").replace("{n}", String(percent))}</span>
                      <ProgressBar value={row.standing.fraction} label={t("bk.barLabel").replace("{book}", name).replace("{n}", String(percent))} />
                      <span className="book-row__line">{line(row)}</span>
                    </button>
                  )}
                  {shown && page ? (
                    <button type="button" className="book-row__tasks-toggle" aria-expanded={tasksOf === row.book} onClick={() => setTasksOf(tasksOf === row.book ? "" : row.book)}>
                      {t(tasksOf === row.book ? "bk.hideTasks" : "bk.showTasks")}
                    </button>
                  ) : null}
                  {shown ? (
                    <div className="book-row__phases">
                      {row.standing.phases.map((phase) => {
                        const named = row.plan.phases.find((p) => p.id === phase.phaseId);
                        const phaseName = named ? localizeName(named.name, language) : phase.phaseId;
                        const phasePercent = percentOf(phase.fraction);
                        const tasksShown = !page || tasksOf === row.book;
                        return (
                          <div key={phase.phaseId} className="book-phase">
                            {page ? (
                              <p className="book-phase__row">
                                <strong className="book-phase__name">{phaseName}</strong>
                                <span className="book-phase__percent">{phase.nothing ? t("bk.nothing") : t("pg.percent").replace("{n}", String(phasePercent))}</span>
                                {phase.nothing ? null : <ProgressBar value={phase.fraction} label={t("bk.barLabel").replace("{book}", phaseName).replace("{n}", String(phasePercent))} />}
                              </p>
                            ) : (
                              <p className="book-phase__head">
                                <strong>{phaseName}</strong>
                                <span>{phase.nothing ? t("bk.nothing") : t("pg.percent").replace("{n}", String(phasePercent))}</span>
                              </p>
                            )}
                            {tasksShown ? (
                              <ul className="book-phase__tasks">
                                {phase.tasks.map((task) => {
                                  const plan = row.plan.teams.find((p) => p.id === task.taskId);
                                  const taskName = plan ? localizeName(plan.name, language) : task.taskId;
                                  const p = percentOf(task.fraction);
                                  // Nothing to do in this book (all translated before): said, never as a bar at 0 %.
                                  if (task.nothing)
                                    return (
                                      <li key={task.taskId} className="book-task">
                                        <span className="book-task__name">{taskName}</span>
                                        <span className="book-task__percent">{t("bk.nothing")}</span>
                                      </li>
                                    );
                                  return (
                                    <li key={task.taskId} className="book-task">
                                      <span className="book-task__name">{taskName}</span>
                                      <span className="book-task__percent">{t("pg.percent").replace("{n}", String(p))}</span>
                                      <ProgressBar value={task.fraction} label={t("bk.barLabel").replace("{book}", taskName).replace("{n}", String(p))} />
                                      {task.before > 0 ? (
                                        <span className="book-task__before">
                                          {task.before >= task.fraction ? t("bk.allBefore") : t("bk.before").replace("{n}", String(percentOf(task.before)))}
                                        </span>
                                      ) : null}
                                    </li>
                                  );
                                })}
                              </ul>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </section>
  );
}

/**
 * The books of a space as one team sees them: how far each one is in that team's tasks, counting what was done
 * before Taller. Read on its own (the projects, their subtareas, the record and the order of «Proyectos»).
 */
export function TeamBooks({ session, pmOrg, lang, contentOrg, team }: { session: GtSession; pmOrg: string; lang: string; contentOrg: string; team: string }) {
  const [books, setBooks] = useState<SpaceBook[] | null>(null);
  const [recordMissing, setRecordMissing] = useState(false);
  useEffect(() => {
    if (!pmOrg || !team) return;
    let alive = true;
    void (async () => {
      const [projects, config, record] = await Promise.all([
        loadTeamToday({ session, pmOrg, lang, contentOrg }),
        loadPmConfig(session, pmOrg).catch(() => null),
        loadDoneElsewhere(session, pmOrg, lang),
      ]);
      const rows = spaceBooks({
        projects,
        doneElsewhere: record ?? { books: {} },
        process: processPlan(record?.process, { lang, contentOrg, pmOrg }),
        teams: [team],
        priority: { projectOrder: config?.projectOrder ?? [], paused: config?.paused ?? [] },
      });
      if (!alive) return;
      setBooks(rows);
      setRecordMissing(record === null);
    })().catch(() => {
      if (alive) setBooks([]);
    });
    return () => {
      alive = false;
    };
  }, [session, pmOrg, lang, contentOrg, team]);
  return books ? <BooksPanel books={books} recordMissing={recordMissing} folded /> : null;
}
