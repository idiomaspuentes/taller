import type { GtSession } from "../dcs/auth";
import { useT } from "../i18n/messages";
import { PhaseCounts } from "./PhaseCounts";

type Props = { session: GtSession; pmOrg: string; lang: string; contentOrg: string; rolesRead: boolean; onReadRoles: () => void };

/**
 * «Mi equipo», the level of «Avance» between «Lo mío» and «Todo» (Abel, 7 December 2026): how the person's phase goes
 * in each current book. It counts the work of the whole team, not what the person did. Its title is «Avance».
 */
export function MyTeamView({ session, pmOrg, lang, contentOrg, rolesRead, onReadRoles }: Props) {
  const t = useT();
  return (
    <div className="task-home my-team">
      {/* Without a space there is no work to read: said, rather than a blank page. */}
      {pmOrg ? <PhaseCounts session={session} pmOrg={pmOrg} lang={lang} contentOrg={contentOrg} rolesRead={rolesRead} onReadRoles={onReadRoles} /> : <p className="task-board__empty">{t("mw.noSpace")}</p>}
    </div>
  );
}
