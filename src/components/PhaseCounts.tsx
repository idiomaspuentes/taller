import { useEffect, useState } from "react";
import type { GtSession } from "../dcs/auth";
import { loadPhaseCounts } from "../dcs/phaseCounts";
import { BOOKS, bookLabel } from "../domain/books";
import type { BookPhaseCounts } from "../domain/phaseCounts";
import { localizeName } from "../domain/templateNames";
import { useUiLanguage } from "../i18n/language";
import { useT, type MessageKey } from "../i18n/messages";

type Props = {
  session: GtSession;
  pmOrg: string;
  lang: string;
  contentOrg: string;
  /** Goes up when the screen is read again («Intentar de nuevo», after a delivery). */
  again?: number;
};

const STATES: { key: "pending" | "doing" | "done"; label: MessageKey }[] = [
  { key: "pending", label: "pf.pending" },
  { key: "doing", label: "pf.doing" },
  { key: "done", label: "pf.done" },
];

/**
 * «Su fase» (Abel, 7 December 2026): in each current book, how many subtareas of the person's phase are still to
 * begin, under way and finished. Only numbers: nothing is done here, so nothing is filled. Shown once read; without
 * a current book with work of the person's phases it is not shown at all.
 */
export function PhaseCounts({ session, pmOrg, lang, contentOrg, again = 0 }: Props) {
  const t = useT();
  const language = useUiLanguage();
  const ui = language === "pt" ? "pt" : "es";
  const [books, setBooks] = useState<BookPhaseCounts[] | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  // The person's teams arrive after the first frame (read again from Door43): the count is read again when they change.
  const teamsKey = session.teams === undefined ? "?" : session.teams.map((team) => `${team.organization?.name ?? ""}/${team.name}`).sort().join("|");

  useEffect(() => {
    // Without the person's teams yet, every plan would be read for nothing and read again when they arrive.
    if (!pmOrg || session.teams === undefined) return;
    let live = true;
    setBooks(undefined);
    loadPhaseCounts({ session, pmOrg, lang, contentOrg })
      .then((rows) => live && setBooks(rows))
      .catch(() => live && setBooks(null));
    return () => {
      live = false;
    };
    // By what the session is, not the object: the app passes a new one on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.host, session.username, session.token, teamsKey, pmOrg, lang, contentOrg, again, attempt]);

  if (books === undefined) return null;
  if (books === null)
    return (
      <p className="phase-counts__failed">
        {t("pf.failed")}{" "}
        <button type="button" className="my-work__retry" onClick={() => setAttempt((n) => n + 1)}>
          {t("mw.retry")}
        </button>
      </p>
    );
  if (!books.length) return null;

  return (
    <section className="phase-counts" aria-labelledby="phase-counts-title">
      <h2 id="phase-counts-title" className="phase-counts__title">
        {t("pf.title")}
      </h2>
      <div className="phase-counts__books">
        {books.map((row) => (
          <div key={row.projectId} className="phase-counts__book">
            <h3 className="phase-counts__book-name">{BOOKS.some((known) => known.code === row.book) ? bookLabel(row.book, ui) : row.title}</h3>
            {row.failed ? <p className="phase-counts__failed">{t("pf.bookFailed")}</p> : null}
            {row.phases.length ? (
              <div className="phase-counts__phases">
                {row.phases.map((phase) => (
                  <div key={phase.phaseId} className="phase-counts__phase">
                    <p className="phase-counts__phase-name">{localizeName(phase.name, language)}</p>
                    <dl className="phase-counts__numbers">
                      {STATES.map((state) => (
                        <div key={state.key} className="phase-counts__number" data-state={state.key}>
                          <dt>{t(state.label)}</dt>
                          <dd>{phase[state.key]}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}
