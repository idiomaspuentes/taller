import { Bell, ChartBarStacked, FolderKanban, ListChecks, UserRound, Users } from "lucide-react";
import type { NavRole } from "../domain/roles";
import { useT, type MessageKey } from "../i18n/messages";

export type BottomNavId = "mis-tareas" | "avance" | "avisos" | "hoy" | "proyectos" | "perfil";

export type { NavRole };

type Props = {
  active: BottomNavId | null;
  attentionCount: number;
  /** People who manage start from the team and have projects at hand; whoever coordinates a team has its day too. */
  role: NavRole;
  onSelect: (id: BottomNavId) => void;
};

type Item = { id: BottomNavId; label: MessageKey; Icon: typeof Bell };

/**
 * «Avance» (Abel, 7 December 2026): what the person did, how their phase goes and how every book goes, in one place
 * with three levels, instead of «Mi trabajo», «Mi equipo» and «Panorama». «Equipo hoy» stays apart: it is for acting.
 */
const AVANCE: Item = { id: "avance", label: "nav.avance", Icon: ChartBarStacked };
const MY_TASKS: Item = { id: "mis-tareas", label: "nav.myTasks", Icon: ListChecks };
const ALERTS: Item = { id: "avisos", label: "nav.alerts", Icon: Bell };
const ME: Item = { id: "perfil", label: "nav.me", Icon: UserRound };
const TODAY: Item = { id: "hoy", label: "nav.teamToday", Icon: Users };

// «Avance» right after «Mis tareas»: what is left to do, and how it goes.
const TEAM: Item[] = [MY_TASKS, AVANCE, ALERTS, ME];

/** Whoever manages starts from every team's day, and has the projects at hand. */
const COORDINATION: Item[] = [TODAY, MY_TASKS, AVANCE, ALERTS, { id: "proyectos", label: "nav.projects", Icon: FolderKanban }];

/** Whoever coordinates a team: their tasks first, as anybody in the team, and the day of their team beside them. */
const TEAM_COORDINATION: Item[] = [MY_TASKS, AVANCE, TODAY, ALERTS, ME];

/** Whoever only follows how the books go («Acompañamiento»): nothing to do, so «Avance» first (only its «Todo»). */
const FOLLOW: Item[] = [AVANCE, ALERTS, ME];

const ITEMS: Record<NavRole, Item[]> = { manage: COORDINATION, coordinate: TEAM_COORDINATION, follow: FOLLOW, "follow-team": TEAM, team: TEAM };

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
