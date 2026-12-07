import type { GtSession } from "../dcs/auth";
import { useT } from "../i18n/messages";
import { PhaseCounts } from "./PhaseCounts";

type Props = { session: GtSession; pmOrg: string; lang: string; contentOrg: string; rolesRead: boolean; onReadRoles: () => void };

/**
 * «Mi equipo» (Abel, 7 December 2026): how the person's phase goes in each current book. It counts the work of the
 * whole team, not what the person did, so it has its own place beside «Mi trabajo» rather than inside it.
 */
export function MyTeamView({ session, pmOrg, lang, contentOrg, rolesRead, onReadRoles }: Props) {
  const t = useT();
  return (
    <div className="task-home my-team">
      <h1 className="hub-title">{t("nav.myTeam")}</h1>
      {/* Without a space there is no work to read: said, rather than a blank page. */}
      {pmOrg ? <PhaseCounts session={session} pmOrg={pmOrg} lang={lang} contentOrg={contentOrg} rolesRead={rolesRead} onReadRoles={onReadRoles} /> : <p className="task-board__empty">{t("mw.noSpace")}</p>}
    </div>
  );
}
