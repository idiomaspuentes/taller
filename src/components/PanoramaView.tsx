import type { GtSession } from "../dcs/auth";
import { displayOrgTeamName } from "../domain/roles";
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
 */
export function PanoramaView({ session, pmOrg, lang, contentOrg, teams, onOpenToday }: Props) {
  const t = useT();
  const work = useSpaceWork({ session, pmOrg, lang, contentOrg, teams });
  // Only what has stood still: open decisions are not «quietas».
  const stuck = work.rows.stuck.length;
  const teamNames = (teams ?? []).map((name) => displayOrgTeamName(name)).join(", ");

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

      {work.loaded && (work.books.length || work.people.length || stuck) ? (
        <div className="panorama-body">
          {/* The books are what the screen answers: on a phone first, on a computer the wide column. */}
          {work.books.length ? (
            <div className="panorama-main">
              <BooksPanel books={work.books} recordMissing={work.elsewhere === null} page />
            </div>
          ) : null}
          {/* Beside the books on a computer (under them on a phone): what stands still, and the people. */}
          <div className="panorama-side">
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
            <TeamPeople session={session} people={work.people} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
