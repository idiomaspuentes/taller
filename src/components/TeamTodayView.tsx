import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { GtSession } from "../dcs/auth";
import { commentOnIssue, reassignIssue } from "../dcs/issues";
import { remindDecisionVoters } from "../dcs/alignmentDecisionStore";
import { whileOpen } from "../domain/commentPlace";
import { displayOrgTeamName } from "../domain/roles";
import { HAND_SHOWN, handRows, REST_GROUPS, type TodayGroup, type TodayRow } from "../domain/teamToday";
import { intakeRepos, listSuggestions } from "../dcs/outsideSuggestions";
import { useDecisionReminders } from "../useDecisionReminders";
import { useT, type MessageKey } from "../i18n/messages";
import { useUiLanguage } from "../i18n/language";
import { localizeName, localizeToday } from "../domain/templateNames";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { explainError } from "../dcs/userError";
import { useSpaceWork } from "./useSpaceWork";
import { LoadingState } from "./LoadingState";
import { useDoor43Names } from "../useDoor43Names";
import { mentionedLogins, nameMentions } from "../domain/mentionNames";

type Props = {
  session: GtSession;
  pmOrg: string;
  lang: string;
  contentOrg: string;
  announce: (msg: string) => void;
  onOpenThread: (issue: number) => void;
  /** Opens the suggestions to the text that came from outside. */
  onOpenSuggestions?: () => void;
  /** Opens «Panorama»: how the books go, which this screen leaves out. */
  onOpenPanorama?: () => void;
  /**
   * The org teams this person coordinates, for whoever coordinates without managing: they see the work of these teams
   * only. Absent for whoever manages, who sees everything.
   */
  teams?: string[];
};

const GROUPS: { id: TodayGroup; title: MessageKey; empty: MessageKey }[] = [
  { id: "decisions", title: "td.gDecisions", empty: "td.eDecisions" },
  { id: "stuck", title: "td.gStuck", empty: "td.eStuck" },
  { id: "waiting", title: "td.gWaiting", empty: "td.eWaiting" },
  { id: "running", title: "td.gRunning", empty: "td.eRunning" },
  { id: "free", title: "td.gFree", empty: "td.eFree" },
  { id: "done", title: "td.gDone", empty: "td.eDone" },
];

function shortTitle(row: TodayRow): string {
  return row.issue.title.replace(/^[A-Z0-9]{3}\s+/i, "").trim() || row.issue.title;
}

/**
 * Equipo hoy: what needs the hand of whoever coordinates today. The team's decisions and the stuck work on top, each
 * row with what can be done about it from the same place; everything else folded under it.
 */
/** A computer: «Equipo hoy» in two columns. */
const WIDE = "(min-width: 1024px)";

export function TeamTodayView({ session, pmOrg, lang, contentOrg, announce, onOpenThread, onOpenSuggestions, onOpenPanorama, teams }: Props) {
  const t = useT();
  const language = useUiLanguage();
  const work = useSpaceWork({ session, pmOrg, lang, contentOrg, teams });
  const { projects, rows, books, loaded, busy, error, setError, reload } = work;
  useDecisionReminders(session, pmOrg, projects);
  const [reminded, setReminded] = useState<Set<number>>(new Set());
  const [assigning, setAssigning] = useState<number | null>(null);
  const [pick, setPick] = useState("");
  const [saving, setSaving] = useState(false);
  // Inside «Todo lo demás»: the work that moves and the work that waits, open; the rest, folded.
  const [open, setOpen] = useState<Set<TodayGroup>>(new Set(["waiting", "running"]));
  // On a computer «Todo lo demás» sits beside the hand list, with room to be open; on a phone it waits folded.
  const [restOpen, setRestOpen] = useState(() => typeof window !== "undefined" && window.matchMedia?.(WIDE).matches === true);
  const [handAll, setHandAll] = useState(false);
  // The groups of «Todo lo demás» whose every row was asked for with «Ver las demás».
  const [restAll, setRestAll] = useState<Set<TodayGroup>>(new Set());
  // What came from outside: how many suggestions wait, and whether the texts can receive them at all.
  const [outside, setOutside] = useState<{ waiting: number; ready: boolean } | null>(null);
  useEffect(() => {
    if (!pmOrg || !onOpenSuggestions) return;
    let alive = true;
    void (async () => {
      const repos = await intakeRepos({ session, pmOrg, lang, contentOrg });
      const rows = await listSuggestions(session, repos.filter((repo) => repo.ready));
      if (alive) setOutside({ waiting: rows.length, ready: repos.length > 0 && repos.every((repo) => repo.ready) });
    })().catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [session, pmOrg, lang, contentOrg, onOpenSuggestions]);

  const nameOf = useDoor43Names([
    ...Object.values(rows).flat().flatMap((row) => [row.assignee, ...(row.seated ?? []), ...row.candidates, ...mentionedLogins(row.reason)]),
  ]);

  async function remind(row: TodayRow) {
    if (!row.assignee) return;
    try {
      await commentOnIssue(session, pmOrg, row.issue.number, whileOpen(t("td.pingText").replace("{who}", row.assignee)));
      setReminded((prev) => new Set(prev).add(row.issue.number));
      announce(t("td.didRemind").replace("{who}", nameOf(row.assignee)));
    } catch (err) {
      setError(explainError(err));
    }
  }

  async function remindVoters(row: TodayRow) {
    try {
      const { reminded: who, already } = await remindDecisionVoters({ session, pmOrg, issue: row.issue.number, team: row.candidates });
      setReminded((prev) => new Set(prev).add(row.issue.number));
      announce(who.length ? t("td.didRemindMany").replace("{who}", who.map(nameOf).join(", ")) : t(already ? "td.remindedToday" : "td.allVoted"));
    } catch (err) {
      setError(explainError(err));
    }
  }

  async function assign(row: TodayRow) {
    if (!pick) return;
    setSaving(true);
    setError("");
    try {
      await reassignIssue(session, pmOrg, row.issue, pick, row.taskName || shortTitle(row));
      announce(t("td.didAssign").replace("{who}", nameOf(pick)));
      setAssigning(null);
      setPick("");
      await reload();
    } catch (err) {
      setError(explainError(err));
    } finally {
      setSaving(false);
    }
  }

  const multiProject = projects.length > 1;
  const teamNames = (teams ?? []).map((name) => displayOrgTeamName(name)).join(", ");

  // One row, the same in the hand list and in the rest: what it is, why it is here, and what can be done about it.
  // One bordered button at most; when there are two things to do (remind, or hand the task to someone else), the
  // second is a link, so the row still has one obvious thing to tap. Work that moves needs no hand: handing it to
  // someone else is a link there too.
  function renderRow(row: TodayRow & { project: string }) {
    const canAssign = session.canManage && row.group !== "done" && row.group !== "waiting" && row.group !== "decisions" && row.candidates.length > 0;
    const canRemind = row.group === "stuck" && !!row.assignee;
    const isAssigning = assigning === row.issue.number;
    const openAssign = () => {
      setAssigning(row.issue.number);
      setPick("");
    };
    // The picker replaces what opened it: focus goes to the select, and back to the opener on «Cancelar».
    const openerId = `assign-open-${row.issue.number}`;
    const cancelAssign = () => {
      setAssigning(null);
      requestAnimationFrame(() => document.getElementById(openerId)?.focus());
    };
    return (
      <li key={row.issue.number} className="today-row" data-group={row.group}>
        <div className="today-row__main">
          <button type="button" className="today-row__title" onClick={() => onOpenThread(row.issue.number)}>
            {localizeName(shortTitle(row), language)}
            <ChevronRight aria-hidden />
          </button>
          <p className="today-row__reason">{nameMentions(localizeToday(row.reason, language), nameOf)}</p>
          <p className="today-row__meta">
            {[multiProject ? row.project : "", localizeName(row.phaseName, language), row.assignee ? nameOf(row.assignee) : row.seated?.length ? row.seated.map(nameOf).join(", ") : t("td.noPerson")]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {row.group === "decisions" || canAssign || canRemind ? (
          <div className="today-row__actions">
            {row.group === "decisions" ? (
              <Button type="button" size="sm" variant="outline" disabled={reminded.has(row.issue.number)} onClick={() => void remindVoters(row)}>
                {reminded.has(row.issue.number) ? t("td.reminded") : t("td.remindVoters")}
              </Button>
            ) : null}
            {canRemind && !isAssigning ? (
              <Button type="button" size="sm" variant="outline" disabled={reminded.has(row.issue.number)} onClick={() => void remind(row)}>
                {reminded.has(row.issue.number) ? t("td.reminded") : t("td.remind")}
              </Button>
            ) : null}
            {canAssign ? (
              isAssigning ? (
                <div className="today-assign">
                  <label className="sr-only" htmlFor={`assign-${row.issue.number}`}>
                    {t("td.person")}
                  </label>
                  <select id={`assign-${row.issue.number}`} autoFocus value={pick} onChange={(e) => setPick(e.target.value)}>
                    <option value="">{t("td.choosePerson")}</option>
                    {row.candidates.map((login) => (
                      <option key={login} value={login}>
                        {nameOf(login)}
                      </option>
                    ))}
                  </select>
                  <Button type="button" size="sm" disabled={!pick || busy || saving} onClick={() => void assign(row)}>
                    {t("td.assign")}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={cancelAssign}>
                    {t("td.cancel")}
                  </Button>
                </div>
              ) : canRemind || row.group === "running" ? (
                <button type="button" id={openerId} className="chat-link today-row__link" onClick={openAssign}>
                  {row.assignee ? t("td.reassign") : t("td.assign")}
                </button>
              ) : (
                <Button type="button" id={openerId} size="sm" variant="outline" onClick={openAssign}>
                  {row.assignee ? t("td.reassign") : t("td.assign")}
                </Button>
              )
            ) : null}
          </div>
        ) : null}
      </li>
    );
  }

  const hand = handRows(rows);
  const handShown = handAll ? hand : hand.slice(0, HAND_SHOWN);
  const restLine = REST_GROUPS.filter((id) => rows[id].length)
    .map((id) => `${t(GROUPS.find((group) => group.id === id)!.title)} ${rows[id].length}`)
    .join(" · ");

  // What came from outside: when suggestions wait, they need a hand and sit right under that list; when none wait (or
  // the texts cannot receive them yet), the line says nothing urgent and goes to the foot of the screen.
  const outsideLine =
    outside && onOpenSuggestions ? (
      <p className="today-outside" data-waiting={outside.waiting > 0 || undefined}>
        <span>{outside.waiting ? t(outside.waiting === 1 ? "sg.waitingOne" : "sg.waiting").replace("{n}", String(outside.waiting)) : outside.ready ? t("sg.noneShort") : t("sg.notReadyShort")}</span>
        <button type="button" className="chat-link" onClick={onOpenSuggestions}>
          {outside.waiting ? t("sg.review") : outside.ready ? t("sg.see") : t("sg.setUp")}
        </button>
      </p>
    ) : null;
  const outsideWaits = !!outside && outside.waiting > 0;

  return (
    <div className="hub today">
      {/* The title and «Actualizar» share a line; the lede goes under them, the whole width, however long it is. */}
      <div className="hub-header today-head">
        <h1 className="hub-title">{t("td.title")}</h1>
        <Button type="button" size="sm" variant="outline" className="today-refresh" disabled={busy} onClick={() => void reload()}>
          {busy ? t("td.refreshing") : t("td.refresh")}
        </Button>
        <p className="hub-lede today-lede">{teams ? t("td.ledeTeams").replace("{teams}", teamNames) : t("td.lede")}</p>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {!pmOrg ? <p className="hub-hint">{t("td.pickOrg")}</p> : null}
      {busy && !loaded ? <LoadingState shape="list" label={t("td.loading")} /> : null}

      {loaded && !projects.length && !books.length && !error ? (
        <div className="hub-empty-panel">
          <span className="hub-empty-panel__kicker">{t("td.title")}</span>
          <h2 className="hub-empty-panel__title">{t("td.emptyTitle")}</h2>
          <p className="hub-empty-panel__body">{t("td.emptyBody")}</p>
        </div>
      ) : null}

      {/* What needs a hand today, and beside it on a computer (under it on a phone) everything else. */}
      {loaded && projects.length ? (
        <div className="today-body">
        {/* What needs a hand today: the one thing this screen is for, never folded. */}
        <section className="today-hand" aria-label={t("td.gHand")}>
          {/* With nothing in it, the empty line says it all: a title over it would say it twice. */}
          {hand.length ? (
            <h2 className="today-hand__title">
              {t("td.gHand")}
              <span className="today-hand__count">{hand.length}</span>
            </h2>
          ) : null}
          {hand.length ? (
            <div className="today-group">
              <ul className="today-list">{handShown.map(renderRow)}</ul>
              {hand.length > handShown.length ? (
                <button type="button" className="today-more" onClick={() => setHandAll(true)}>
                  {t("td.showMore").replace("{n}", String(hand.length - handShown.length))}
                </button>
              ) : null}
            </div>
          ) : (
            <div className="today-hand__empty">
              <p className="today-hand__empty-title">{t("td.handEmptyTitle")}</p>
              <p className="today-hand__empty-body">
                {rows.running.length === 1 ? t("td.handEmptyBodyOne") : rows.running.length ? t("td.handEmptyBody").replace("{n}", String(rows.running.length)) : t("td.handEmptyQuiet")}
              </p>
            </div>
          )}
          {outsideWaits ? outsideLine : null}
        </section>

      {/* Everything else, folded: work that moves, waits or is free for the team, and what closed this week. Each group
          shows its first rows only, as the hand list does: a book has hundreds of waiting tasks. */}
        <section className="today-rest">
          <button type="button" className="today-group__head today-rest__head" aria-expanded={restOpen} onClick={() => setRestOpen((prev) => !prev)}>
            <span>
              <span className="today-group__title">{t("td.rest")}</span>
              <span className="today-rest__line">{restLine || t("td.restEmpty")}</span>
            </span>
            <ChevronRight aria-hidden className="today-rest__chevron" />
          </button>
          {restOpen
            ? REST_GROUPS.map((id) => GROUPS.find((group) => group.id === id)!).map((group) => {
                const list = rows[group.id];
                const isOpen = open.has(group.id);
                const shown = restAll.has(group.id) ? list : list.slice(0, HAND_SHOWN);
                return (
                  <section key={group.id} className="today-group" data-group={group.id}>
                    <button
                      type="button"
                      className="today-group__head today-rest__group-head"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setOpen((prev) => {
                          const next = new Set(prev);
                          if (next.has(group.id)) next.delete(group.id);
                          else next.add(group.id);
                          return next;
                        })
                      }
                    >
                      <span className="today-group__title">{t(group.title)}</span>
                      <span className="today-rest__group-end">
                        <span className="today-group__count">{list.length}</span>
                        <ChevronRight aria-hidden className="today-rest__chevron" />
                      </span>
                    </button>
                    {isOpen ? (
                      list.length ? (
                        <>
                          <ul className="today-list">{shown.map(renderRow)}</ul>
                          {list.length > shown.length ? (
                            <button type="button" className="today-more" onClick={() => setRestAll((prev) => new Set(prev).add(group.id))}>
                              {t("td.showMore").replace("{n}", String(list.length - shown.length))}
                            </button>
                          ) : null}
                        </>
                      ) : (
                        <p className="today-group__empty">{t(group.empty)}</p>
                      )
                    ) : null}
                  </section>
                );
              })
            : null}
        </section>
        </div>
      ) : null}

      {/* The foot: what does not need a hand today, and the way to «Panorama» once today's work has been seen. */}
      {(!outsideWaits && outsideLine) || onOpenPanorama ? (
        <div className="today-foot">
          {outsideWaits ? null : outsideLine}
          {onOpenPanorama ? (
            <button type="button" className="chat-link today-to-panorama" onClick={onOpenPanorama}>
              {t("td.toPanorama")}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
