# «Equipo hoy» rediseñado (entrega 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** «Equipo hoy» answers one question, «¿qué necesita mi mano hoy?»: what needs a hand on top in one list, everything else folded below.

**Architecture:** The classification (`classifyToday`) does not change. A small pure helper picks and orders the rows that need a hand; `TeamTodayView.tsx` is laid out again around it. Books and People stay on this screen for now, folded at the end: they move to «Panorama» in delivery 2, so this PR never leaves them without a home.

**Tech Stack:** React 18 + Vite + TypeScript, `useT()` with `src/i18n/locales/es.json` / `pt.json`, tests as `scripts/verify-*.mts` run with `tsx`.

**Spec:** `docs/superpowers/specs/2026-12-03-equipo-hoy-y-panorama-design.md`

## Global Constraints

- Interface text through `useT()`, keys in `es.json` (source) and `pt.json`; `npm run verify:config` must pass.
- The interface treats the reader as «usted». Every `td.*` text touched here moves from «tú» to «usted». `td.pingText` (a comment to a teammate) stays as it is.
- Nothing of the FCR in `src/` (`npm run verify:decoupling`).
- Layout: 24–32 px between groups, 8–12 px inside; hierarchy by size and weight; one obvious thing per screen; controls ≥ 44 px at 375 px (`docs/FILOSOFIA_DE_DISENO.md`).
- Nothing is pushed, merged or published without Abel's OK.

## Review Focus

1. **Many stuck rows** (a book just laid out leaves ~90 untaken portions after 3 days): the hand list shows 5 rows and «Ver las demás (N)», never a wall of rows. → Task 2 browser check with the seeded mock.
2. **Whoever coordinates without managing** sees no Assign buttons, still sees Remind. → Task 2 browser check with a coordinator session.
3. **Nothing needs a hand but work runs**: the empty line says so with how many tasks move, and the rest stays reachable. → Task 1 test + Task 2 check.
4. **Portuguese**: every new line translated; nothing Spanish on the screen with `pt`. → Task 2 check in pt.
5. **Fresh free work** (under 3 days, not stuck) is not in the hand list but keeps its Assign button inside «Todo lo demás». → Task 1 test.

## Decisions after the cold read (3-12)

- `handRows` sorts each group by `days` descending itself, so rows of several projects come out in one order (test
  «con varios libros…»).
- «Ver las demás ({n})»: `n` = rows not shown. Shown only when there are more than `HAND_SHOWN` (6 rows → 5 + «Ver las
  demás (1)»). Expanded state is local and resets on reload.
- Each `<li className="today-row">` carries `data-group={row.group}`; the warning colour rule becomes
  `.today-row[data-group="stuck"] .today-row__reason` (was `.today-group[data-group="stuck"] …`).
- Rest groups keep today's default open state (`running`, `waiting` open; `free`, `done` closed) inside the fold.
- Spacing: `.hub` has `gap: 1.25rem` (20 px). The hand section and the rest fold get `margin-top: 0.75rem` (→ 32 px).
  New classes: `.today-hand` (section), `.today-hand__title` (h2, 1.25rem, 800, `--font-display`), `.today-more`
  (link-styled button, ≥ 44 px), `.today-rest__line` (the fold's one-line summary, `--text-muted`, 0.875rem). The
  hand rows sit in a `.today-group`-like card (reuse `.today-group` for the box).
- Fold line: non-empty rest groups as `«{title} {n}»` joined with « · »; all empty → `td.restEmpty` «Nada más por ahora.»
  / pt «Nada mais por enquanto.».
- Hand section, rest fold and their empty lines only when `projects.length` > 0 (as the groups today).
- `TodayItem` is a component inside `TeamTodayView.tsx` taking `{ row, meta, children }` (the buttons are rendered by
  the view as today and passed as children), so no state moves.
- Button labels stay as they are in code (`td.remindVoters` «Recordar a quien falta»).
- «Usted» scope: the keys this PR adds or changes (table above) plus `td.pickOrg`, `td.emptyBody`. pt already uses
  «você», which is its polite form: pt `td.pickOrg` stays; pt `td.emptyBody` stays; `td.didRemind`/`Many` pt
  «Você lembrou {who}» stay; es → «Se le recordó a {who}», `td.didAssign` es → «Se asignó la tarea a {who}» (pt stays).
  Other `td.*` keys are untouched.
- Coordinator check in the mock: write `config.json` of `es-419_gl/taller` with `coordinators` through the mock's
  contents API from a one-off script, or skip and say so in the PR.

---

### Task 1: Which rows need a hand

My call, narrowing the spec's «lo libre sin tomar»: free work counts as needing a hand only once it is stuck (nobody took it in `freeDays` = 3 days); `classifyToday` already puts that in `stuck`. Fresh free work goes to the rest, or a newly laid-out book would fill the list on its first day.

**Files:**
- Modify: `src/domain/teamToday.ts` (add at the end)
- Test: `scripts/verify-team-today.mts`

**Interfaces:**
- Consumes: `TodayGroup`, `TodayRow`, `classifyToday` (unchanged).
- Produces:
  - `export const HAND_GROUPS: TodayGroup[] = ["decisions", "stuck"]`
  - `export const REST_GROUPS: TodayGroup[] = ["running", "free", "waiting", "done"]`
  - `export function handRows<R extends TodayRow>(rows: Record<TodayGroup, R[]>): R[]` — decisions first (in the order given: oldest, so the nearest deadline, first), then stuck (in the order given: longest still first).
  - `export const HAND_SHOWN = 5` — rows shown before «Ver las demás».

- [ ] **Step 1: Write the failing tests** in `scripts/verify-team-today.mts`:
  - `test("the hand list holds decisions first, then stuck work, and nothing else", …)`: build `rows` with one row in each of the six groups (use `classifyToday` on issues already in the file: a stuck unassigned issue created 5 days ago, a running one, a fresh free one, a closed one 1 day ago; add a decision row by hand with `group: "decisions"`). Assert `handRows(rows).map((r) => r.group)` deep-equals `["decisions", "stuck"]`.
  - `test("fresh free work is not in the hand list", …)`: only a free issue created today → `handRows(classified)` has length 0 and `classified.free` length 1.
  - `test("every group is either in the hand or in the rest, once", …)`: `[...HAND_GROUPS, ...REST_GROUPS].sort()` deep-equals `["decisions","done","free","running","stuck","waiting"]`.
- [ ] **Step 2:** `npm run verify:team-today` → fails (`handRows` not exported).
- [ ] **Step 3:** Implement the three exports in `src/domain/teamToday.ts`.
- [ ] **Step 4:** `npm run verify:team-today` → all `ok`, and `npx tsc --noEmit -p .` clean.
- [ ] **Step 5: Commit** `Pick out what needs a hand in «Equipo hoy»` with a body saying why fresh free work stays out.

### Task 2: Lay out «Equipo hoy» around the hand list

**Files:**
- Modify: `src/components/TeamTodayView.tsx`
- Modify: `src/i18n/locales/es.json`, `src/i18n/locales/pt.json` (`td.*`)
- Modify: `src/styles/components.css` (remove `.today-summary*` rules at ~5351–5357; add the few new classes next to `.today-group`)

**Interfaces:**
- Consumes: `handRows`, `HAND_GROUPS`, `REST_GROUPS`, `HAND_SHOWN` from Task 1; `BooksPanel` with its existing `folded` prop.
- Produces: nothing new for later tasks. Delivery 2 will remove the folded Books and People sections from here and add the «Ver el panorama ›» link.

The screen, top to bottom:

1. Header as today (title, lede, «Actualizar»). Lede: `td.lede` = «Lo que necesita su mano hoy.»; `td.ledeTeams` = «Lo que necesita su mano hoy en {teams}.».
2. Error, `pickOrg`, loading, empty-project panel: as today.
3. **Hand section** (`<section className="today-hand">`, not foldable): `<h2>` «Necesita su mano» (`td.gHand`) with its count; then the rows of `handRows(rows)`, the first `HAND_SHOWN`, then a link-styled button «Ver las demás ({n})» (`td.showMore`) that shows them all. Each row renders exactly as rows render today (title, meta, reason, and its button). Pull the row markup out into a local `TodayItem` component so the hand list and the rest share it.
   - Empty (projects loaded, `handRows` empty): `td.handEmptyTitle` «Hoy nada necesita su mano.» and `td.handEmptyBody` «{n} tareas avanzan.» with `n = rows.running.length` (when 0, `td.handEmptyQuiet` «No hay tareas en marcha.»).
4. Outside-suggestions line, as today, moved here (after the hand).
5. **«Todo lo demás»** (`td.rest`), one fold, closed by default. Its head shows one line built from the non-empty rest groups: `${t(title)} ${n}` joined with « · ». Open: the four `REST_GROUPS` sections as today (each with its own fold, open), with their buttons as today.
6. `BooksPanel` with `folded` and the People section (folded as today), after «Todo lo demás».
7. Remove the six-counter summary (`today-summary`) and the `td.summary` key.

Text changes («usted»), es → pt:

| key | es | pt |
|---|---|---|
| `td.lede` | Lo que necesita su mano hoy. | O que precisa da sua mão hoje. |
| `td.ledeTeams` | Lo que necesita su mano hoy en {teams}. | O que precisa da sua mão hoje em {teams}. |
| `td.gHand` | Necesita su mano | Precisa da sua mão |
| `td.showMore` | Ver las demás ({n}) | Ver as demais ({n}) |
| `td.handEmptyTitle` | Hoy nada necesita su mano. | Hoje nada precisa da sua mão. |
| `td.handEmptyBody` | {n} tareas avanzan. | {n} tarefas avançam. |
| `td.handEmptyQuiet` | No hay tareas en marcha. | Não há tarefas em andamento. |
| `td.rest` | Todo lo demás | Todo o resto |
| `td.pickOrg` | Elija la organización del equipo para ver el trabajo. | (check pt, keep «o senhor» form) |
| `td.emptyBody` | Cuando reparta las subtareas de un proyecto, aquí verá cómo avanzan. | (same, «usted» form) |
| `td.didRemind`, `td.didRemindMany` | Se le recordó a {who} | Foi lembrado(a) {who} → write as «Lembrete enviado a {who}» |
| `td.didAssign` | Se asignó la tarea a {who} | Tarefa atribuída a {who} |

(Before editing the JSON files, read them with a script that reads first and writes after; never one expression that opens for write and read — see memory.)

CSS: `.today-hand` and the rest fold sit 32 px apart (`margin-block-start: 2rem` on top-level sections of `.hub`, or the gap the hub already uses — measure); the hand `<h2>` 1.25 rem, weight 800; no new colours.

- [ ] **Step 1:** Edit `es.json` / `pt.json`, then `npm run verify:config` → passes.
- [ ] **Step 2:** Rework `TeamTodayView.tsx` as above; remove the `.today-summary*` CSS; `npx tsc --noEmit -p .` clean; `npm run verify:decoupling` and `npm run verify:team-today` pass.
- [ ] **Step 3: Browser, mock.** `npm run mock:door43` (own port if 8787 is busy, see memory «Worktree: enlace a usfm-ast y mock propio») with `MOCK_PM_ORG=es-419_gl MOCK_SEED_BOOK=TIT`; dev server with `?mockUser=ana` (manager). At 375 and 1280 px, es and pt:
  - Hand list first, 5 rows + «Ver las demás (N)» when there are more; each row's single button works (Asignar opens the picker; Recordar → «Recordado»).
  - «Todo lo demás» closed, its line right; opening it shows the four groups.
  - Empty case (no stuck, no decisions): the empty lines.
  - A coordinator who does not manage (`coordinators` in the mock `config.json`): no Assign buttons, Remind still there.
  - Run `.claude/relevos/audit.js` (controls < 44 px, filled buttons) and measure gaps between groups (24–32 px).
- [ ] **Step 4:** Walk the checklist in `docs/FILOSOFIA_DE_DISENO.md`; fix what fails.
- [ ] **Step 5: Commit** `Lay out «Equipo hoy» around what needs a hand` with a body saying what moved and why the books stay folded here until «Panorama».

### Task 3: Review and hand-off

- [ ] **Step 1:** Elephant Goldfish: one fresh Sonnet subagent gets the spec, this plan and `git diff main...HEAD`; it reports what is wrong, unclear or missing. Fix or explain; a fresh one re-reads what changed until clean.
- [ ] **Step 2:** Screenshots at 375 and 1280 px (es) for the PR, on an image-only branch (memory «Capturas de un PR»).
- [ ] **Step 3:** Ask Abel for the OK to push and open the PR. Do not merge or publish.
- [ ] **Step 4:** Findings outside this delivery go to issues (memory «Los hallazgos van a issues»).

---

## Later deliveries (each its own plan and PR)

2. **Role and «Panorama» with books and phases.** `followTeam` in `PmConfig` (default `acompanamiento`), `canFollowOrg()` in `roles.ts`, `canFollow` on the session; `NavRole` gains `follow`; route `panorama`; `PanoramaView` with `BooksPanel` (first book open) and the People section moved from «Equipo hoy»; «Ver el panorama ›» link on «Equipo hoy»; desktop nav link; `docs/CONFIGURACION.md` says how to create the Door43 team (read on `taller`).
3. **Estimates.** New pure `src/domain/forecast.ts`: weekly share of each phase closed (weights of `bookStanding`, from `StepDone.at` and `closed_at`, `brought` excluded), last 6 weeks, range from the fast and slow halves, phase-not-started from the same phase id in the previous book, phases in sequence, firmness Firme / Aproximado / Aún no. `verify:forecast`. Panorama shows ranges in months.
4. **Teams and people.** Teams from `orgTeamName` of the plans; per team: people count, where it works, steps closed per week for 8 weeks (against itself); per person, alphabetical: in hand, steps closed in 4 weeks, «Sin tarea desde hace N días». No ranking.
5. *(Only if Abel asks)* target date per book in `config.json`.
