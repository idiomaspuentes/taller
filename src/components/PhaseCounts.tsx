import { Fragment, useEffect, useState, type ReactNode } from "react";
import type { GtSession } from "../dcs/auth";
import { loadPhaseCounts } from "../dcs/phaseCounts";
import { BOOKS, bookLabel } from "../domain/books";
import type { BookPhaseCounts, PhaseCount } from "../domain/phaseCounts";
import { localizeName } from "../domain/templateNames";
import { useUiLanguage } from "../i18n/language";
import { useT, type MessageKey } from "../i18n/messages";

type Props = {
  session: GtSession;
  pmOrg: string;
  lang: string;
  contentOrg: string;
  /** The app finished reading the person's roles: without teams by then, they could not be read. */
  rolesRead: boolean;
  /** Read the person's roles again («Intentar de nuevo» when their teams could not be read). */
  onReadRoles: () => void;
};

/**
 * The three states in the order the bar fills, as every other bar of the app: finished first (Abel, 7 December 2026).
 * Each with its words for one and for several.
 */
const STATES: { key: "done" | "doing" | "pending"; one: MessageKey; many: MessageKey }[] = [
  { key: "done", one: "pf.doneOne", many: "pf.doneMany" },
  { key: "doing", one: "pf.doingOne", many: "pf.doingMany" },
  { key: "pending", one: "pf.pendingOne", many: "pf.pendingMany" },
];

/** «{n} terminadas» with the number in bold, so it is read first. */
function counted(text: string, n: number): ReactNode {
  const [before = "", after = ""] = text.split("{n}");
  return (
    <>
      {before}
      <strong>{n}</strong>
      {after}
    </>
  );
}

/**
 * «Su fase» (Abel, 7 December 2026): in each current book, how many subtareas of the person's phase are finished,
 * under way and not started. Each phase is a bar split in three and the same three numbers in words, so the share
 * reads at a glance and nothing rests on colour alone. Nothing is done here, so nothing is filled. While it is read, a
 * placeholder of its size keeps the screen from jumping; without a current book with work of the person's phases, that
 * is said.
 */
export function PhaseCounts({ session, pmOrg, lang, contentOrg, rolesRead, onReadRoles }: Props) {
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
  }, [session.host, session.username, session.token, teamsKey, pmOrg, lang, contentOrg, attempt]);

  // The roles were read and the teams did not come (no connection, Door43 down): said, rather than waiting for ever.
  const noTeams = rolesRead && session.teams === undefined;
  if (books === undefined && !noTeams)
    return (
      <section className="phase-counts" aria-busy="true" aria-labelledby="phase-counts-title">
        <h2 id="phase-counts-title" className="phase-counts__title">
          {t("pf.title")}
        </h2>
        <div className="phase-counts__skeleton" />
      </section>
    );
  if (!books || noTeams)
    return (
      <p className="phase-counts__failed">
        {t("pf.failed")}{" "}
        <button type="button" className="my-work__retry" onClick={() => (noTeams ? onReadRoles() : setAttempt((n) => n + 1))}>
          {t("mw.retry")}
        </button>
      </p>
    );
  if (!books.length) return <p className="task-board__empty">{t("pf.none")}</p>;

  // One phase in every book, the same one: it goes up to the title and is not said again in each book.
  const names = new Set(books.flatMap((row) => row.phases.map((phase) => phase.name)));
  const onePhase = names.size === 1 && books.every((row) => row.phases.length <= 1) ? localizeName([...names][0]!, language) : "";

  const totalOf = (phase: PhaseCount) => {
    const total = phase.done + phase.doing + phase.pending;
    return <span className="phase-counts__total">{(total === 1 ? t("pf.totalOne") : t("pf.totalMany")).replace("{n}", String(total))}</span>;
  };

  const phaseBlock = (phase: PhaseCount) => {
    return (
      <div key={phase.phaseId} className="phase-counts__phase">
        {/* With one phase its name is in the title and its total beside the book. */}
        {onePhase ? null : (
          <div className="phase-counts__phase-head">
            <h4 className="phase-counts__phase-name">{localizeName(phase.name, language)}</h4>
            {totalOf(phase)}
          </div>
        )}
        {/* The words below say all of it: the bar only shows the share. */}
        <span className="phase-split" aria-hidden="true">
          {STATES.map((state) => (phase[state.key] ? <i key={state.key} data-state={state.key} style={{ flexGrow: phase[state.key] }} /> : null))}
        </span>
        <p className="phase-counts__words">
          {STATES.map((state, index) => (
            <Fragment key={state.key}>
              {/* The separator outside the unbroken words: the line wraps between them, never inside one. */}
              {index ? " · " : null}
              <span className="phase-counts__word" data-state={state.key}>
                {counted(t(phase[state.key] === 1 ? state.one : state.many), phase[state.key])}
              </span>
            </Fragment>
          ))}
        </p>
      </div>
    );
  };

  return (
    <section className="phase-counts" aria-labelledby="phase-counts-title">
      <h2 id="phase-counts-title" className="phase-counts__title">
        {onePhase ? t("pf.titleOne").replace("{phase}", onePhase) : t("pf.title")}
      </h2>
      <div className="phase-counts__books">
        {books.map((row) => (
          <div key={row.projectId} className="phase-counts__book">
            <div className="phase-counts__phase-head">
              <h3 className="phase-counts__book-name">{BOOKS.some((known) => known.code === row.book) ? bookLabel(row.book, ui) : row.title}</h3>
              {onePhase && row.phases[0] ? totalOf(row.phases[0]) : null}
            </div>
            {row.failed ? <p className="phase-counts__failed">{t("pf.bookFailed")}</p> : null}
            {row.phases.map(phaseBlock)}
          </div>
        ))}
      </div>
    </section>
  );
}
