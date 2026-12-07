import { useCallback, useEffect, useMemo, useState } from "react";
import type { GtSession } from "../dcs/auth";
import { loadPmConfig } from "../dcs/issues";
import { loadDoneElsewhere, loadTeamToday, type TodayProject } from "../dcs/teamToday";
import { explainError } from "../dcs/userError";
import { mergePeople, peopleWork } from "../domain/activity";
import { spaceBooks } from "../domain/bookStanding";
import type { DoneElsewhereDoc } from "../domain/doneElsewhere";
import type { LevelBook } from "../domain/levels";
import { issueTaskId } from "../domain/myTasks";
import { processPlan } from "../domain/processes";
import { classifyToday, type TodayGroup, type TodayRow } from "../domain/teamToday";
import { WORK_WEEKS } from "./ActivityCalendar";

export type SpaceRow = TodayRow & { project: string };

/**
 * The work of a space as «Equipo hoy» and «Panorama» read it: every project with its plan and subtareas, the record of
 * what was done before Taller, the books and how far each is, where each subtarea stands, and what each person did.
 * With `teams` (whoever coordinates without managing), only the work of those teams.
 */
export function useSpaceWork({ session, pmOrg, lang, contentOrg, teams }: { session: GtSession; pmOrg: string; lang: string; contentOrg: string; teams?: string[] }) {
  const [projects, setProjects] = useState<TodayProject[]>([]);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [levels, setLevels] = useState<LevelBook>({ levels: {} });
  // The order of the projects and those set aside, and the record of what was done before Taller (null: not read).
  const [priority, setPriority] = useState<{ projectOrder: string[]; paused: string[] }>({ projectOrder: [], paused: [] });
  const [elsewhere, setElsewhere] = useState<DoneElsewhereDoc | null>(null);

  const reload = useCallback(async () => {
    if (!pmOrg) return;
    setBusy(true);
    setError("");
    try {
      const [loadedProjects, config, record] = await Promise.all([
        loadTeamToday({ session, pmOrg, lang, contentOrg }),
        loadPmConfig(session, pmOrg).catch(() => null),
        loadDoneElsewhere(session, pmOrg, lang),
      ]);
      setProjects(loadedProjects);
      setLevels(config ?? { levels: {} });
      setPriority({ projectOrder: config?.projectOrder ?? [], paused: config?.paused ?? [] });
      setElsewhere(record);
    } catch (err) {
      setError(explainError(err));
    } finally {
      setBusy(false);
      setLoaded(true);
    }
  }, [session, pmOrg, lang, contentOrg]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Whoever coordinates sees the subtareas of the tasks of their teams; whoever manages, all of them.
  const teamKey = (teams ?? []).map((name) => name.trim().toLowerCase()).sort().join("|");
  const shown = useMemo(() => {
    if (!teams) return projects;
    const mine = teamKey.split("|");
    return projects.map((project) => {
      const tasks = new Set(project.board.teams.filter((task) => mine.includes((task.orgTeamName ?? "").trim().toLowerCase())).map((task) => task.id));
      return { ...project, issues: project.issues.filter((issue) => tasks.has(issueTaskId(issue))) };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects, teamKey]);

  // Where each subtarea stands, all the projects together.
  const rows = useMemo(() => {
    const merged: Record<TodayGroup, SpaceRow[]> = { decisions: [], stuck: [], running: [], free: [], waiting: [], done: [] };
    const now = new Date();
    for (const project of shown) {
      const grouped = classifyToday({ issues: project.issues, board: project.board, now, levels });
      for (const group of Object.keys(merged) as TodayGroup[]) {
        for (const row of grouped[group]) merged[group].push({ ...row, project: project.title });
      }
    }
    return merged;
  }, [shown, levels]);

  // Every book of the space and how far it is, with what was done before Taller. A book without a project is laid out
  // by the process the record names. All of every book, whoever looks: «Todo» of «Avance» is the general view, also
  // for whoever coordinates (Abel, 7 December 2026); only what stands still and the people are of their teams.
  const books = useMemo(() => {
    const process = processPlan(elsewhere?.process, { lang, contentOrg, pmOrg });
    return spaceBooks({ projects, doneElsewhere: elsewhere ?? { books: {} }, process, priority });
  }, [projects, elsewhere, priority, lang, contentOrg, pmOrg]);

  const people = useMemo(() => {
    const since = new Date(Date.now() - WORK_WEEKS * 7 * 86_400_000);
    return mergePeople(shown.map((project) => peopleWork(project.issues, project.board, since)));
  }, [shown]);

  return { projects, shown, rows, books, people, elsewhere, levels, loaded, busy, error, setError, reload };
}
