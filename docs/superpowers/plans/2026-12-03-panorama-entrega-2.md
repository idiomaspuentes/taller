# «Panorama» y el rol Acompañamiento (entrega 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A new screen «Panorama» (how each book goes) for the new role Acompañamiento, and for whoever manages or coordinates; the Books and People folds leave «Equipo hoy» for it.

**Architecture:** The role is a Door43 team named in the space's `config.json` (`followTeam`, default `acompanamiento`), read with the other roles in `App.tsx`'s `refreshRoles`, like `coordinators`. The data «Equipo hoy» reads (projects, config, record of work done elsewhere) moves into a hook both screens use. `PanoramaView` shows `BooksPanel` (open) and the People list (moved out of `TeamTodayView` into its own component). No estimates yet (delivery 3).

**Spec:** `docs/superpowers/specs/2026-12-03-equipo-hoy-y-panorama-design.md` (sections «El rol», «Panorama» items 1–2 as they exist today, «Equipo hoy» item 1).

**Builds on:** branch `claude/equipo-hoy-seguimiento-3bacc3` (PR #221, not merged). This branch: `claude/panorama-entrega-2`; its PR targets #221's branch until that merges.

## Global Constraints

- Same as delivery 1: `useT()` with es/pt keys, «usted», nothing of the FCR in `src/`, 44 px controls, 24–32 px between groups, nothing pushed without Abel's OK.
- Whoever only follows never sees a button that writes (assign, remind): Panorama has none.

## Review Focus

1. **Someone in the follow team and also in a work team** keeps «Mis tareas» and «Mi trabajo»; only someone who just follows lands on Panorama with the short bar. → Task 1 test of `navRoleOf`.
2. **A follower who coordinates or manages** is treated as manager/coordinator (the stronger role wins). → Task 1 test.
3. **Coordinator without manage**: Panorama shows only their teams' books (as Books did on «Equipo hoy»). → browser check.
4. **A follower opening `#/hoy` or `#/proyectos` by link** is sent to Panorama, not shown an empty or broken screen. → browser check.
5. **`config.json` without `followTeam`** works with the default, and nobody is a follower when the team does not exist. → Task 1 test.

---

### Task 1: The role (`roles.ts`, `BottomNav.tsx`)

**Files:** `src/domain/roles.ts`, `src/components/BottomNav.tsx`, `src/router.tsx` (`landingRoute`), test `scripts/verify-team-rules.mts` (exists; add there).

**Interfaces (produced):**
- `PmConfig.followTeam: string`; `DEFAULT_PM_CONFIG.followTeam = "acompanamiento"`; `normalizePmConfig` keeps a trimmed non-empty string, else the default.
- `export function canFollowOrg(teams: DcsTeam[], org: string, followTeam = DEFAULT_PM_CONFIG.followTeam): boolean` — member of that team in that org, name compared case-insensitively.
- `export function inWorkTeam(teams: DcsTeam[], org: string, config: Pick<PmConfig, "teamPrefix" | "managerTeam" | "teamLevels" | "coordinators" | "followTeam">): boolean` — member of some team of `org` that `isAppTeam` accepts, other than the follow team and the manager team.
- `NavRole` gains `"follow"` (only follows) and `"follow-team"` (follows and works in a team).
- `export function navRoleOf(p: { manage: boolean; coordinate: boolean; follow: boolean; works: boolean }): NavRole` in `BottomNav.tsx`: manage → `"manage"`; coordinate → `"coordinate"`; follow && !works → `"follow"`; follow → `"follow-team"`; else `"team"`.
- Bars: `follow` = Panorama · Avisos · Perfil; `follow-team` = Mis tareas · Mi trabajo · Panorama · Avisos · Perfil. `manage` and `coordinate` unchanged (no new tab on the phone).
- `BottomNavId` gains `"panorama"` (icon `Telescope` from lucide-react, label `nav.panorama` «Panorama» / «Panorama»).
- `landingRoute(canManage: boolean, followOnly = false)`: followOnly → `{ name: "panorama" }`.

- [ ] Tests in `verify-team-rules.mts`: `canFollowOrg` true for a member of «Acompanamiento» (other case) in the org, false for another org and for no team; `normalizePmConfig({})` gives `followTeam: "acompanamiento"`; `inWorkTeam` false for a person only in the follow team and `translators`, true with a `pm-tpl` team; `navRoleOf` for the five combinations above.
- [ ] Implement; `npm run verify:team-rules`, `tsc` pass. Commit.

### Task 2: Route, data hook and screens

**Files:** `src/router.tsx` (route `panorama`, hash `#/panorama`), `src/App.tsx`, new `src/components/useSpaceWork.ts`, new `src/components/PanoramaView.tsx`, new `src/components/TeamPeople.tsx`, `src/components/TeamTodayView.tsx`, `src/i18n/locales/es.json`/`pt.json`, `src/styles/components.css`, `docs/CONFIGURACION.md`.

- `useSpaceWork({ session, pmOrg, lang, contentOrg, teams })` → `{ projects, books, people, elsewhere, levels, loaded, busy, error, reload }`: exactly what `TeamTodayView` reads and derives today (`loadTeamToday`, `loadPmConfig`, `loadDoneElsewhere`, `spaceBooks`, `peopleWork`/`mergePeople`), with the `teams` filter. `TeamTodayView` uses it.
- `TeamPeople({ session, people })`: the People fold moved as is (`PersonRow`, heatmaps when opened, `td.people*` keys).
- `PanoramaView({ session, pmOrg, lang, contentOrg, teams, onOpenToday? })`: header «Panorama» (`pn.title`) + lede «Cómo va cada libro y cuándo terminaría.» / «Como vai cada livro e quando terminaria.» (`pn.lede`; `pn.ledeTeams` «Cómo van los libros en {teams}.» / «Como vão os livros em {teams}.»), «Actualizar»; `BooksPanel` not folded, first book open (new optional prop `openFirst`); `TeamPeople`; when `onOpenToday` is given and `rows` of stuck work > 0: one line «{n} cosas llevan días quietas.» / «{n} coisas estão paradas há dias.» (`pn.stuck`, singular `pn.stuckOne`) with link «Equipo hoy ›» (`pn.toToday`). Empty: the same empty panel as «Equipo hoy» (`td.emptyTitle`/`td.emptyBody`).
- `TeamTodayView`: remove the folded Books and People; add under the lede a link «Ver el panorama ›» (`td.toPanorama` / «Ver o panorama ›») when given `onOpenPanorama`.
- `App.tsx`: in `refreshRoles` also `setFollowing(canFollowOrg(enriched.teams, org, config.followTeam))` and `setWorks(inWorkTeam(enriched.teams, org, config))`; `navRole = navRoleOf(...)`; `canSeePanorama = effectiveCanManage || coordinating || following`; render `PanoramaView` on `route.name === "panorama"` (teams filter = `coordinates` for a coordinator who does not manage, none otherwise); desktop nav: «Panorama» after «Equipo hoy» for manage, before «Avisos» for others who can see it; a follower-only person on `hoy`, `sugerencias`, `proyectos`, `proyecto` is sent to `panorama`; landing as Task 1; add `"panorama"` to `BOTTOM_NAV_ROUTES`.
- `docs/CONFIGURACION.md`: a short section «Acompañamiento»: create the Door43 team (`acompanamiento`, read permission on the `taller` repository), add people, optional `followTeam` in `config.json`.

- [ ] Keys in es/pt (script that reads first), `verify:config`.
- [ ] Code; `tsc`, `verify:decoupling`, `verify:team-today`, `verify:books-standing` pass.
- [ ] Browser on the private mock (8791, Ezra), 375 and 1280, es and pt: ana (manage) sees the link and Panorama; bea as coordinator of «equipo» sees her teams; bea as follower only (`config.json` `followTeam: "Equipo"`, no coordinators) lands on Panorama with the short bar and is sent there from `#/hoy`. Design checklist measured.
- [ ] Commit; Elephant Goldfish review; Abel's OK; push; PR against `claude/equipo-hoy-seguimiento-3bacc3`.

## Decisions after the cold read (3-12)

- `NavRole` and `navRoleOf` live in `src/domain/roles.ts` (`BottomNav.tsx` imports the type); role tests in a new
  `scripts/verify-roles.mts` (`npm run verify:roles`), not in `verify-team-rules`.
- `canFollowOrg(teams, org, followTeam)` takes the team name (the spec's «la sesión gana `canFollow`» is dropped: the
  role is App state, like `coordinates`, not stored in the session).
- `useSpaceWork` also returns `shown` (projects filtered to the teams) and handles `priority` and the team filter;
  Panorama counts stuck work with `classifyToday` + `handRows` over `shown`. The count shows for everybody; the link
  «Equipo hoy ›» only for who can see it.
- Lede until delivery 3: «Cómo va cada libro.» / «Como vai cada livro.» (`pn.lede`).
- `BooksPanel` gets `openFirst?: boolean`: its `book` state starts at `books[0]?.book` (Panorama renders it only once
  loaded).
- `following` and `works` are set in `refreshRoles` right after `enrichSessionRoles`, next to `setSession`, so manage
  and follow change together. They are also kept in `localStorage` (`taller-follow:<host>:<user>:<org>`, JSON
  `{follow, works}`) and read at start, so a follower does not see the team bar or land on «Mis tareas» first.
- A follower-only person (`navRole === "follow"`) on `home`, `mis-tareas`, `mi-trabajo`, `hoy`, `sugerencias`,
  `proyectos` or `proyecto` is sent to `panorama` (a new effect, not the preview one).
- A follower who coordinates: `coordinate` wins, Panorama filtered to their teams.
- Desktop nav: «Panorama» right after «Equipo hoy» for whoever has it; for a follower without «Equipo hoy», first.
