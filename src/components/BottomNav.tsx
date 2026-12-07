import { Bell, BookCheck, ChartBarStacked, FolderKanban, ListChecks, Telescope, UserRound, Users } from "lucide-react";
import type { NavRole } from "../domain/roles";
import { useT, type MessageKey } from "../i18n/messages";

export type BottomNavId = "mis-tareas" | "mi-trabajo" | "mi-equipo" | "avisos" | "hoy" | "panorama" | "proyectos" | "perfil";

export type { NavRole };

type Props = {
  active: BottomNavId | null;
  attentionCount: number;
  /** People who manage start from the team and have projects at hand; whoever coordinates a team has its day too. */
  role: NavRole;
  onSelect: (id: BottomNavId) => void;
};

type Item = { id: BottomNavId; label: MessageKey; Icon: typeof Bell };

/** How the person's phase goes, the same for the whole team (Abel, 7 December 2026): not personal, so not in «Mi trabajo». */
const MY_TEAM: Item = { id: "mi-equipo", label: "nav.myTeam", Icon: ChartBarStacked };

// «Mi trabajo» right after «Mis tareas»: what is left to do, and what was done (Abel, 1 December 2026).
const TEAM: Item[] = [
  { id: "mis-tareas", label: "nav.myTasks", Icon: ListChecks },
  { id: "mi-trabajo", label: "nav.myWork", Icon: BookCheck },
  MY_TEAM,
  { id: "avisos", label: "nav.alerts", Icon: Bell },
  { id: "perfil", label: "nav.me", Icon: UserRound },
];

const COORDINATION: Item[] = [
  { id: "hoy", label: "nav.teamToday", Icon: Users },
  { id: "mis-tareas", label: "nav.myTasks", Icon: ListChecks },
  { id: "mi-trabajo", label: "nav.myWork", Icon: BookCheck },
  { id: "avisos", label: "nav.alerts", Icon: Bell },
  { id: "proyectos", label: "nav.projects", Icon: FolderKanban },
];

/**
 * Whoever coordinates a team: their tasks first, as anybody in the team, and the day of their team beside them. Five
 * is all a phone holds, so «Yo» gives its place to «Mi equipo»: the profile is also behind the picture in the header.
 */
const TEAM_COORDINATION: Item[] = [
  { id: "mis-tareas", label: "nav.myTasks", Icon: ListChecks },
  { id: "mi-trabajo", label: "nav.myWork", Icon: BookCheck },
  MY_TEAM,
  { id: "hoy", label: "nav.teamToday", Icon: Users },
  { id: "avisos", label: "nav.alerts", Icon: Bell },
];

/** Whoever only follows how the books go («Acompañamiento»): nothing to do, so nothing of the team's work. */
const FOLLOW: Item[] = [
  { id: "panorama", label: "nav.panorama", Icon: Telescope },
  { id: "avisos", label: "nav.alerts", Icon: Bell },
  { id: "perfil", label: "nav.me", Icon: UserRound },
];

/** Whoever follows and also works in a team: their tasks first, as anybody in the team, and «Panorama» beside them. «Yo» is in the header. */
const FOLLOW_TEAM: Item[] = [
  { id: "mis-tareas", label: "nav.myTasks", Icon: ListChecks },
  { id: "mi-trabajo", label: "nav.myWork", Icon: BookCheck },
  MY_TEAM,
  { id: "panorama", label: "nav.panorama", Icon: Telescope },
  { id: "avisos", label: "nav.alerts", Icon: Bell },
];

// Whoever manages or coordinates reaches «Panorama» from «Equipo hoy»: a sixth tab would not fit a phone. Whoever
// manages sees every team in «Equipo hoy», so «Mi equipo» is only in the wide screen's bar for them.
const ITEMS: Record<NavRole, Item[]> = { manage: COORDINATION, coordinate: TEAM_COORDINATION, follow: FOLLOW, "follow-team": FOLLOW_TEAM, team: TEAM };

/** Phone navigation: the places a person goes every day, by role. Hidden on wide screens. */
export function itemsFor(role: NavRole): BottomNavId[] {
  return ITEMS[role].map((item) => item.id);
}

export function BottomNav({ active, attentionCount, role, onSelect }: Props) {
  const t = useT();
  return (
    <nav className="bottom-nav" aria-label={t("nav.main")}>
      {ITEMS[role].map(({ id, label: labelKey, Icon }) => {
        const label = t(labelKey);
        return (
          <button
            key={id}
            type="button"
            className="bottom-nav__item"
            data-guide={`nav-${id}`}
            aria-current={active === id ? "page" : undefined}
            aria-label={id === "avisos" && attentionCount > 0 ? `${label}, ${attentionCount}` : label}
            onClick={() => onSelect(id)}
          >
            <span className="bottom-nav__icon">
              <Icon aria-hidden />
              {id === "avisos" && attentionCount > 0 ? (
                <span className="bottom-nav__count" aria-hidden>
                  {attentionCount > 99 ? "99+" : attentionCount}
                </span>
              ) : null}
            </span>
            <span className="bottom-nav__label">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
