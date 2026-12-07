import type { NavRole } from "./roles";

/**
 * «Avance» (Abel, 7 December 2026): one place for how the work goes, in three levels. «Lo mío» is what the person did
 * (`MyWorkView`), «Mi equipo» how the person's phase goes (`PhaseCounts`), «Todo» every book of the space
 * (`PanoramaView`).
 */
export type AvanceLevel = "mio" | "equipo" | "todo";

export const AVANCE_LEVELS: readonly AvanceLevel[] = ["mio", "equipo", "todo"];

const KEPT_KEY = "taller-avance-level";

/** Whoever only follows has no work of their own and no phase: only «Todo». Everybody else has the three. */
export function avanceLevels(role: NavRole): AvanceLevel[] {
  return role === "follow" ? ["todo"] : [...AVANCE_LEVELS];
}

/**
 * Who sees the people in «Todo»: whoever can help them (manages, coordinates or follows). Between colleagues it would
 * be a table of who is behind, and the team works to serve, not to compare.
 */
export function avanceSeesPeople(p: { manage: boolean; coordinate: boolean; follow: boolean }): boolean {
  return p.manage || p.coordinate || p.follow;
}

export function parseAvanceLevel(raw: string | null | undefined): AvanceLevel | undefined {
  return AVANCE_LEVELS.find((level) => level === raw);
}

/** The level asked for if the person has it; else the one last looked at; else the first they have. */
export function pickAvanceLevel(asked: AvanceLevel | undefined, kept: AvanceLevel | undefined, levels: readonly AvanceLevel[]): AvanceLevel {
  if (asked && levels.includes(asked)) return asked;
  if (kept && levels.includes(kept)) return kept;
  return levels[0] ?? "todo";
}

export function keptAvanceLevel(): AvanceLevel | undefined {
  try {
    return parseAvanceLevel(localStorage.getItem(KEPT_KEY));
  } catch {
    return undefined;
  }
}

export function keepAvanceLevel(level: AvanceLevel): void {
  try {
    localStorage.setItem(KEPT_KEY, level);
  } catch {
    /* blocked storage: the level is not kept */
  }
}
