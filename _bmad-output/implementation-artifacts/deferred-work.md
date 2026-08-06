# Deferred Work Ledger

- source_spec: `_bmad-output/implementation-artifacts/spec-fix-npm-run-dev-error.md`
  summary: Pre-existing adversarial review findings in server/index.js (SQL console endpoint safety, key generation race conditions, missing transactions, error leakage).
  evidence: Adversarial review of server/index.js surfaced pre-existing backend architecture & security findings un-related to syntax fix.

## Deferred from: code review of 1-1-cli-initializer-sqlite-database-scaffolder.md (2026-08-04)
- Short string primary keys in sample data seeder (`server/db.js:190`) — pre-existing sample seed structure.
- Unsanitized user input string formatting in log messages (`bin/myvibe.js:118`) — cosmetic log formatting.
- Global UNIQUE constraint on epic_key (`server/db.js:46`) — pre-existing schema definition.


## Deferred from: code review of 1-2-master-prompt-bridge-generator.md (2026-08-04)
- Pre-existing top-level module import side effect and sample data seeding (`server/db.js:490`) — pre-existing architecture pattern.

## Deferred from: code review of 1-3-dynamic-schema-mutation-and-prompt-regeneration-engine.md (2026-08-04)
- Multi-project `ORDER BY rowid DESC` project selection (`server/prompt-generator.js:48`) — pre-existing multi-project schema design in database substrate.
- 4-char hex key collision risk for `EPIC-XXXX` / `STORY-XXXX` (`server/index.js:49`, `bin/myvibe.js:182`) — pre-existing key generator pattern.
- `myvibe init` duplicate project ID error handling (`bin/myvibe.js:165`) — pre-existing CLI behavior when initializing existing project ID.


## Deferred from: code review of 1-4-local-sqlite-mcp-tool-server.md (2026-08-04)
- Pre-existing unescaped SQL string interpolation in CLI run command (`bin/myvibe.js:142`) — pre-existing CLI runner behavior.
- Pre-existing missing null guard on skill.system_prompt in CLI list-workflows command (`bin/myvibe.js:125`) — pre-existing CLI error handling.
- Pre-existing malformed SQL statement string written to audit log during init (`bin/myvibe.js:212`) — pre-existing audit logging behavior.


## Deferred from: code review of 2-1-express-rest-server-setup-and-port-cleanup-utility.md (2026-08-04)
- Pre-existing unauthenticated `/api/sql` endpoint, open CORS policy (`app.use(cors())`), and inline database statement preparation — pre-existing backend architecture patterns.


## Deferred from: code review of 2-3-story-and-task-mutation-rest-apis.md (2026-08-05)
- `GET /api/stories` ignores `?project_id=` and `?sprint_id=` query parameters (`server/index.js:483-497`) — pre-existing endpoint query behavior.
- Missing payload character length bounds (`server/index.js:509-516`) — pre-existing input validation scope across entity endpoints.
- Response envelope deviation `{ ok: false, error }` vs raw `{ error }` (`server/index.js:18-19`) — documented design convention in story dev notes matching Story 2.2 entity routes.
- Test helper raw SQL string interpolation (`test/story-task-api.test.js:89`) — test helper scope.


## Deferred from: code review of 2-4-architecture-invariants-and-interactive-sql-query-apis.md (2026-08-05)
- Pre-existing unauthenticated `/api/sql/execute` endpoint and open raw SQL execution console — deferred, pre-existing backend architecture.
- Unbounded row fetch in raw SQL console (`statement.all()`) without explicit pagination/limits — deferred, pre-existing console behavior.
- Insecure string interpolation in persona log audit entry query text (`server/index.js:799`) — deferred, pre-existing audit logging pattern.
- Multi-statement SQL execution trailing statement drop (`server/index.js:856`) — deferred, pre-existing better-sqlite3 behavior.


## Deferred from: code review of 2-5-mandatory-persona-audit-trail-logging-service.md (2026-08-05)
- Inconsistent SQL string escaping in pseudo-SQL audit log summary strings (`server/index.js:374`) — deferred, pre-existing audit log formatting pattern.
- Pre-existing SQL index optimization on LOWER(persona_name) in GET /api/persona-logs (`server/index.js:882`) — deferred, pre-existing index design.


## Deferred from: code review of spec-3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md (2026-08-05)

- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md`
  summary: Seventeen `focus:outline-none` utilities across nine non-shell surface components nullify the new global `:focus-visible` ring, so NFR-5's visible focus indicator is header-only.
  evidence: The base-layer rule is outranked by the utilities layer. EpicsTab (7x), InvariantsTab (4x), NewProjectModal (2x), KanbanTab, PersonaLogsTab, WorkflowsTab, SqlConsoleTab strip the outline; most substitute only a border-colour shift and SqlConsoleTab's SQL textarea substitutes nothing. Story 3.1's `Never` clause excluded these components from scope.

- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md`
  summary: The obsidian token migration is shell-deep -- roughly 46 sub-AAA text tokens and 25 `bg-slate-950` panels remain across the nine untouched surface components, leaving a two-tone background.
  evidence: `text-slate-500` measures 4.08:1 on `#090d16` (fails WCAG AA). Panels still paint `#020617`, which is darker than the new `#090d16` page background; before this story everything was uniformly `#020617`. Stories 3.2-3.6 own those surfaces.

- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md`
  summary: `text-white` on the indigo-to-purple "New Story" CTA gradient measures 5.4-6.3:1, below the AAA floor, and reaching 7:1 requires changing the brand gradient.
  evidence: White on `#4f46e5` is 6.29:1 and on `#9333ea` is 5.38:1. The contrast suite scores every token against `#090d16` only, so on-gradient text is never measured. Darkening the gradient would contradict the UX-DR-1 palette, making this a design decision rather than a code fix.

- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md`
  summary: `handleProjectCreated` sets the new project id and then calls `refreshData`, whose stale closure re-selects `projects[0]`, clobbering the selection.
  evidence: `refreshData` is defined with an empty dependency array and closes over `currentProjectId`, so its `!currentProjectId` guard still sees the pre-update value. Pre-existing data-flow from Story 2.x; this story did not alter the fetch layer.
  - **Resolved by Story 3.6 (2026-08-06):** the selection rule is now the pure, exported `resolveSelectedProjectId(projects, currentId, preferredId)`, applied through the functional form of `setState` so no stale value is read, and `refreshData(preferredProjectId)` is told which project to keep selected. AC #4 depended on this working. Enforced by `test/project-scaffolding-ui.test.js`.

- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md`
  summary: No error state exists when any of the six startup fetches fails -- the dashboard renders fully empty with nothing announced.
  evidence: `refreshData`'s `.catch` only calls `console.error` and `setLoading(false)`, so a backend outage is indistinguishable from an empty project. Pre-existing behaviour predating this story.

- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md`
  summary: The project `<select>` desyncs when `currentProjectId` names a project absent from `projects` (deleted or filtered).
  evidence: `value={currentProjectId || projects[0]?.id}` renders the first option while state still holds the missing id, and React warns about an unmatched controlled value. Pre-existing selector logic.
  - **Resolved by Story 3.6 (2026-08-06):** `resolveSelectedProjectId` repairs a dangling selection on every refresh — an id naming no project in the list falls back to the first project, so state and the rendered option can no longer disagree. The `Header` expression itself is unchanged; the state feeding it is now always a real id (or `''` when there are no projects).

- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md`
  summary: The `role="status"` loading region announces neither start nor completion, because live regions announce changes and this one mounts with its text then unmounts.
  evidence: Screen readers generally do not announce a live region that is present with content on first paint, and the region is removed rather than updated when loading ends. A persistent `sr-only` status region whose text changes would fix it; still strictly better than the no-region baseline.

- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md`
  summary: `App` gained an `initialLoading` prop that exists only so the accessibility suite can reach the loaded shell.
  evidence: Server rendering never runs effects, so without the seam the landmarks, skip link and tabpanel are untestable with zero dependencies. It defaults to `true` and `main.jsx` passes nothing, so browser behaviour is unchanged -- but it is test-shaped API on a production component. Extracting a named shell export would remove it.

- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md`
  summary: The installed dependency tree does not satisfy `package.json`, and the new test suite's runtime path depends on the installed version.
  evidence: `npm ls` reports `vite@8.2.0 invalid: "^6.1.0"` and `@vitejs/plugin-react@6.0.5 invalid: "^4.3.4"`. `test/dashboard-shell.test.js` renders components through `vite.runnerImport`, which is newer and less stable on Vite 6, so a clean `npm ci` could behave differently from this working tree.

## Deferred from: development of 3-2-project-and-sprint-metrics-overview-surface.md (2026-08-05)

- source_spec: `_bmad-output/implementation-artifacts/3-2-project-and-sprint-metrics-overview-surface.md`
  summary: The REST test suites derive their listen port from `process.pid % N` over overlapping ranges, so concurrently executed test files can collide on a port and have their tests cancelled rather than failed.
  evidence: `test/api-regeneration.test.js:52` uses `3800 + (process.pid % 150)` while `test/persona-logs-api.test.js:10` uses `3800 + (process.pid % 90)` and `test/entity-apis.test.js:10` uses `3600 + (process.pid % 90)`. `node --test test/*.test.js` runs files concurrently. One run during Story 3.2 reported `pass 196 / fail 0 / cancelled 19`; six subsequent runs were clean at 215/215. Pre-existing harness design predating this story — the two component suites spawn no server. An ephemeral port (`listen(0)`) read back from the server would remove the collision entirely.

## Deferred from: code review of story-3.1 (2026-08-05)
- Sub-AAA text contrast retained in non-shell surface components (`OverviewTab`, `KanbanTab`, etc.) — pre-existing out of scope for Story 3.1 (`src/components/*`)
  - **Partially resolved by Story 3.2 (2026-08-05):** `OverviewTab.jsx` is now token-clean — every `text-*` utility clears 7:1 on `#090d16`, the `bg-slate-950` panels were migrated to `bg-obsidian`, and opacity-dimmed colour tokens were removed. Enforced by `test/overview-tab.test.js`. `KanbanTab`, `EpicsTab`, `WorkflowsTab`, `InvariantsTab`, `PersonaLogsTab`, `MasterPromptTab`, `SqlConsoleTab` and `NewProjectModal` are still outstanding — Stories 3.3-3.6 own them.
  - **Further resolved by Story 3.3 (2026-08-05):** `EpicsTab.jsx`, `InvariantsTab.jsx` and the new `Modal.jsx` are token-clean — `text-slate-500` and `text-indigo-400` are gone, no `bg-slate-950` panels or raw hex remain, and no colour token is dimmed by an opacity modifier. Enforced by `test/epics-invariants-ui.test.js`. `KanbanTab`, `WorkflowsTab`, `PersonaLogsTab`, `MasterPromptTab`, `SqlConsoleTab` and `NewProjectModal` are still outstanding — Stories 3.4-3.6 own them.
  - **Further resolved by Story 3.4 (2026-08-06):** `WorkflowsTab.jsx` and `MasterPromptTab.jsx` are token-clean, enforced by `test/workflows-prompt-surfaces.test.js`. `KanbanTab`, `PersonaLogsTab`, `SqlConsoleTab` and `NewProjectModal` are still outstanding — Stories 3.5-3.6 own them.
- Focus ring override by pre-existing surface component utility classes (`src/components/*`) — pre-existing surface component styling (`src/components/*`)
  - **Partially resolved by Story 3.2 (2026-08-05):** `OverviewTab.jsx` has no `focus:outline-none`; its three tab shortcuts draw `focus-visible:ring-2 ring-indigo-500` with an obsidian offset. The seventeen overrides in the other eight components remain.
  - **Further resolved by Story 3.3 (2026-08-05):** the 11 overrides in `EpicsTab.jsx` (7x) and `InvariantsTab.jsx` (4x) are gone. Every button, input, textarea and select on both surfaces — and inside all three dialogs — draws the shared `FOCUS_RING` from `Modal.jsx` (`focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500` with an obsidian offset), enumerated by `test/epics-invariants-ui.test.js`. The remaining 6 overrides live in `NewProjectModal` (2x), `KanbanTab`, `PersonaLogsTab`, `WorkflowsTab` and `SqlConsoleTab`.

## Deferred from: code review of story-3.2 (2026-08-05)
- Sort persona logs array before slicing top 6 activity feed items (`src/components/OverviewTab.jsx:486`) — pre-existing activity feed payload processing.
- Deduplicate `VALID_TABS` array between `App.jsx` and `Header.jsx` (`src/App.jsx:15`) — pre-existing navigation tab validation pattern.



## Deferred from: development of 3-3-epics-stories-and-invariants-management-surfaces.md (2026-08-05)

- source_spec: `_bmad-output/implementation-artifacts/3-3-epics-stories-and-invariants-management-surfaces.md`
  summary: `POST /api/stories` ignores the `project_id` that `App.jsx` now sends with every creation payload; a story's project is derived solely from its parent epic.
  evidence: Subtask 3.1 contracts "sending HTTP POST requests to /api/epics, /api/stories, /api/invariants with current project_id", so `buildMutationBody` attaches it uniformly. `server/index.js:556` never reads `body.project_id` for stories -- it resolves the project from the epic row inside the transaction. The field is therefore inert rather than wrong, but it implies a cross-project capability the endpoint does not offer. Either the endpoint should validate it or the client should stop sending it; both are API-shape decisions beyond this story.

- source_spec: `_bmad-output/implementation-artifacts/3-3-epics-stories-and-invariants-management-surfaces.md`
  summary: A rejected creation is logged to the console but never surfaced in the UI -- the modal simply stays open with no message.
  evidence: `postEntity` returns `{ ok:false, error }` and `createEntity` logs it, but the dialogs close on client-side validation success and the surfaces render no server-error region. A 400 from a server-side guard the client does not mirror (a duplicate key, a missing project) is therefore invisible. This is the same gap deferred from Story 3.1 for the six startup fetches; a shared error-surface pattern should resolve both at once.

- source_spec: `_bmad-output/implementation-artifacts/3-3-epics-stories-and-invariants-management-surfaces.md`
  summary: The epic modal enforces a non-empty Summary that the REST endpoint accepts as null, so the client is deliberately stricter than the API.
  evidence: AC #5 names "Title, Summary/Description" as the enforced non-empty fields, and `validateEpicForm` implements that literally. `POST /api/epics` stores `summary` as nullable. An epic legitimately created without a summary through the MCP tool server or the CLI is unaffected, but the dashboard cannot create one.

- source_spec: `_bmad-output/implementation-artifacts/3-3-epics-stories-and-invariants-management-surfaces.md`
  summary: `NewProjectModal.jsx` still hand-rolls its own overlay and is not built on the new accessible `Modal.jsx`.
  evidence: It has no `role="dialog"`, no `aria-modal`, no Escape handler and no focus trap, and it retains 2 of the remaining `focus:outline-none` overrides. Story 3.6 owns that surface, so converting it here would have reached outside this story's scope.
  - **Resolved by Story 3.6 (2026-08-06):** the conversion is done. `NewProjectModal` now renders through `Modal`, inheriting `role="dialog"`, `aria-modal`, `aria-labelledby`, the Escape handler, the Tab focus trap, backdrop dismissal, focus return to the opener, the `noValidate` form and the `role="alert"` field errors. `Modal` gained two backward-compatible props (`submitIcon`, `submitDisabled`) to carry the Sparkles glyph and the `Initializing...` lock.

## Deferred from: code review of 3-3-epics-stories-and-invariants-management-surfaces.md (2026-08-05)
- Test Suite Omits Direct SQLite Database Integration / Endpoint Persistence Tests (`test/epics-invariants-ui.test.js:4-8`) — deferred, pre-existing zero-dependency UI component test architecture pattern matching `test/dashboard-shell.test.js`.
  - **Resolved for Story 3.4 (2026-08-06):** `test/workflows-prompt-surfaces.test.js` pairs the component harness with a live Express + SQLite integration block, so this story's endpoints are exercised over real HTTP rather than only through injected fetch doubles.

## Deferred from: development of 3-4-bmad-workflows-runner-and-master-prompt-inspector-surfaces.md (2026-08-06)

- source_spec: `_bmad-output/implementation-artifacts/3-4-bmad-workflows-runner-and-master-prompt-inspector-surfaces.md`
  summary: `skill_definitions` carries a sixth persona, `sally`, that AC #1 does not name, so her workflow has no dedicated filter chip.
  evidence: The live `.vibe/project.db` holds 49 skills across six personas — `amelia`, `john`, `mary`, `paige`, `winston` and `sally` (`bmad-agent-ux-designer`), plus 43 with `persona_name IS NULL`. AC #1 enumerates exactly five handles, so `PERSONA_FILTERS` implements that literally. `sally`'s workflow stays reachable through the `All` chip and the search box, but not through a chip of her own. Either the AC should gain the sixth persona or the chips should be derived from `SELECT DISTINCT persona_name` — both are contract decisions beyond this story.

- source_spec: `_bmad-output/implementation-artifacts/3-4-bmad-workflows-runner-and-master-prompt-inspector-surfaces.md`
  summary: 43 of the 49 workflows have no `persona_name`, so five of the six filter chips match exactly one workflow each.
  evidence: `scripts/migrate-bmad-to-sqlite.js` only assigns a persona to the six `bmad-agent-*` skills; every other ingested skill lands with `persona_name IS NULL`. The persona filter therefore partitions 6 of 49 rows, which is a data-completeness gap in the migration rather than a defect in the surface. Backfilling the column would make the chips meaningfully selective.

- source_spec: `_bmad-output/implementation-artifacts/3-4-bmad-workflows-runner-and-master-prompt-inspector-surfaces.md`
  summary: The simulated "Run Workflow" action was removed rather than implemented, so no surface can execute a workflow against the database.
  evidence: The previous `WorkflowsTab.handleRunWorkflow` used a `setTimeout` to fabricate a `SUCCESS` log claiming the workflow "executed successfully against SQLite" with a random `log_` id; nothing ran and nothing reached `persona_logs`. No AC in Story 3.4 contracts execution, so it was replaced with the honest "Copy Directive" action. Real execution would need a backend runner endpoint and an audit write — an architecture decision, not a UI one.

- source_spec: `_bmad-output/implementation-artifacts/3-4-bmad-workflows-runner-and-master-prompt-inspector-surfaces.md`
  summary: `GET /api/skills` and `GET /api/skills/:skillName/prompt` still answer bare JSON rather than the `{ ok, data }` envelope the entity routes use.
  evidence: `server/index.js:1037` and `:1104` call `res.json(rows)` / `res.json({ skill, … })` directly, and errors answer `{ error }` rather than `{ ok: false, error }`. `loadSkills()` accepts both shapes so the surface is unaffected, but the inconsistency is the same envelope deviation already deferred from Story 2.3. Migrating these two routes is an API-shape decision touching every existing caller.

- source_spec: `_bmad-output/implementation-artifacts/3-4-bmad-workflows-runner-and-master-prompt-inspector-surfaces.md`
  summary: `GET /api/myvibe-md` rewrites `MYVIBE.md` on every request, so merely opening the prompt tab mutates a tracked file in the working tree.
  evidence: AD-3 requires the regeneration, and the endpoint honours it (`server/index.js:935`), but the file is committed to git rather than ignored — `git status` shows `M MYVIBE.md` after any visit to the tab. Serving the regenerated content without writing it to disk, or ignoring the generated file, would resolve it; both change the AD-3 contract.

- source_spec: `_bmad-output/implementation-artifacts/3-4-bmad-workflows-runner-and-master-prompt-inspector-surfaces.md`
  summary: The `WorkflowsTab` `focus:outline-none` override is cleared, leaving 5 occurrences across 4 components.
  evidence: `WorkflowsTab.jsx` and `MasterPromptTab.jsx` are now token-clean and draw the shared `FOCUS_RING` from `Modal.jsx` on every control, enforced by `test/workflows-prompt-surfaces.test.js`. Verified remaining: `NewProjectModal.jsx` (2), `KanbanTab.jsx` (1), `PersonaLogsTab.jsx` (1), `SqlConsoleTab.jsx` (1). The same four files still carry all remaining `bg-slate-950` / `text-slate-500` / `text-indigo-400` occurrences. Stories 3.5 and 3.6 own those surfaces.
  - **Further resolved by Story 3.5 (2026-08-06):** `PersonaLogsTab.jsx` and `SqlConsoleTab.jsx` are token-clean and draw the shared `FOCUS_RING` on every control, enforced by `test/logs-sql-surfaces.test.js`. Verified remaining: `NewProjectModal.jsx` (2) and `KanbanTab.jsx` (1) `focus:outline-none` overrides, and the same two files carry the last `bg-slate-950` / `text-slate-500` / `text-indigo-400` occurrences. Story 3.6 owns `NewProjectModal`; `KanbanTab` is owned by Epic 4.
  - **Further resolved by Story 3.6 (2026-08-06):** `NewProjectModal.jsx` was rebuilt on the shared `Modal`, so its 2 focus-outline overrides are gone and every control draws the shared indigo ring. It is token-clean: no `bg-slate-950` panel, no raw hex, no opacity-dimmed colour token, and every `text-*` utility clears 7:1 on `#090d16`. Enforced by `test/project-scaffolding-ui.test.js`. `KanbanTab.jsx` (1 override, and the last two-tone panels) is all that remains — Epic 4 owns it.

## Deferred from: development of 3-5-real-time-persona-log-inspector-and-interactive-sql-console-surfaces.md (2026-08-06)

- source_spec: `_bmad-output/implementation-artifacts/3-5-real-time-persona-log-inspector-and-interactive-sql-console-surfaces.md`
  summary: The persona filter chips and the `PERSONA_BADGES` map are a hardcoded list of six handles, so a seventh agent writing to `persona_logs` gets a generic fallback badge and no filter option.
  evidence: AC #1 and AC #2 enumerate exactly `@mary`, `@winston`, `@amelia`, `@john`, `@paige` and `@sql_console`, so `PERSONA_BADGES` implements that literally. `resolvePersona` degrades unmapped agents to `@<handle>` with the role "AI Agent" rather than printing `@undefined`, and the search box still finds their entries, but they are unreachable through the dropdown. This is the same contract gap already deferred from Story 3.4 for `sally` (`bmad-agent-ux-designer`). Deriving the options from `SELECT DISTINCT persona_name FROM persona_logs` would close both at once — a contract decision, not a UI one.

- source_spec: `_bmad-output/implementation-artifacts/3-5-real-time-persona-log-inspector-and-interactive-sql-console-surfaces.md`
  summary: The log inspector paginates nothing — it renders whatever `App` loaded, and `App` never asks for more than the server's default 50 rows.
  evidence: `GET /api/persona-logs` answers `PERSONA_LOG_PAGE_SIZE = 50` unless `?limit=` is supplied, and `App.refreshData` supplies nothing, so the "complete historical log" the surface advertises is the newest 50 entries. The surface's own refresh can request more (`loadLogs({ limit })`) but no control exposes it, and `PERSONA_LOG_MAX_LIMIT = 500` caps it regardless. No AC contracts pagination; a "Load more" control plus an offset parameter on the endpoint would be the real fix.

- source_spec: `_bmad-output/implementation-artifacts/3-5-real-time-persona-log-inspector-and-interactive-sql-console-surfaces.md`
  summary: `PersonaLogsTab` keeps a local copy of the trail that a `logs` prop change resets, so a self-refresh and an `App`-level refresh race.
  evidence: AC #3 asks the surface to re-read `/api/persona-logs` itself *and* Subtask 3.1 wires `onRefreshLogs={refreshData}`, which are two sources for one list. The component holds `fetched` as an override and clears it in an effect keyed on the `logs` prop; whichever request lands last wins. Both carry fresh data so the visible outcome is correct either way, but the double fetch is redundant — one refresh issues two reads of the same endpoint. Lifting the trail entirely into `App` (and passing a loading flag down) would remove the duplication.

- source_spec: `_bmad-output/implementation-artifacts/3-5-real-time-persona-log-inspector-and-interactive-sql-console-surfaces.md`
  summary: A console mutation refreshes the sibling tabs but not the console's own view of the audit trail, and the SQL console remains unauthenticated.
  evidence: `shouldRefreshSiblings` fires `onRefreshData()` after a mutation, which refetches `/api/persona-logs` into `App` state — so the logs tab is current when next opened. Nothing re-runs the *console's* last SELECT, so a developer who mutates and then re-reads must press Run again. Separately, `POST /api/sql/execute` still accepts arbitrary SQL with no authentication; that is the pre-existing backend finding already deferred from Stories 2.1 and 2.4, and this story widened its UI surface without widening its exposure.

- source_spec: `_bmad-output/implementation-artifacts/3-5-real-time-persona-log-inspector-and-interactive-sql-console-surfaces.md`
  summary: The single-instance lockfile now resolves from `process.cwd()`, which changes `myvibe` CLI behaviour for anyone who ran the server from outside the project root.
  evidence: `server/index.js` and `scripts/clean-ports.js` previously resolved `.vibe/server.pid` from `__dirname/..`, so the lock was global to the installed package while `server/db.js:8` resolved `.vibe/project.db` from `process.cwd()` (AD-1). The fix aligns them, which is what made this story's REST block able to boot an isolated server at all — but a user who ran `node server/index.js` from a subdirectory previously locked the package root and now locks that subdirectory. `npm run dev`, `npm run predev` and every test suite run from the project root, so no supported path changes. A `MYVIBE_HOME` override, or resolving upward to the nearest `.vibe/`, would make the intent explicit.

## Deferred from: development of 3-6-project-scaffolding-modal-surface.md (2026-08-06)

- source_spec: `_bmad-output/implementation-artifacts/3-6-project-scaffolding-modal-surface.md`
  summary: `POST /api/projects/init` still answers a bare `{ project, sprintId, epicId, storyId, message }` success body rather than the `{ ok, data }` envelope AD-2 contracts.
  evidence: The error path was migrated to `sendErr` this story, so a rejection now answers `{ ok: false, error }`. The 201 could not follow: AC #4 contracts `onProjectCreated(data.project)` and `test/persona-logs-api.test.js:220` reads `initRes.body.project.id`, so changing the success shape breaks a passing suite and the story's own acceptance criterion at once. `extractCreatedProject` already accepts both shapes, so the client is ready whenever the route migrates. This is the same envelope deviation deferred from Stories 2.3 and 3.4 — migrating all of them together is the real fix.

- source_spec: `_bmad-output/implementation-artifacts/3-6-project-scaffolding-modal-surface.md`
  summary: `NewProjectModal` gained four render seams (`initialValues`, `initialErrors`, `initialError`, `initialSubmitting`) that exist only so the zero-dependency suite can reach the error and loading states.
  evidence: Effects and events never run under `renderToStaticMarkup`, so without them the inline field error, the server-error live region and the `Initializing...` lock are unreachable without adding jsdom or testing-library — which the harness forbids. All four default to the pristine state and `App.jsx` passes none of them, so browser behaviour is unchanged, but it is test-shaped API on a production component. This is the same trade-off already recorded for `App.initialLoading` (Story 3.1) and `EpicsTab.initialModal` (Story 3.3); extracting a presentational inner component would remove all three at once.

- source_spec: `_bmad-output/implementation-artifacts/3-6-project-scaffolding-modal-surface.md`
  summary: Nothing stops a user from scaffolding several identically named projects, and the switcher renders them indistinguishably.
  evidence: `projects.name` carries no UNIQUE constraint and neither `POST /api/projects` nor `POST /api/projects/init` checks for a collision, so two "My App" projects differ only by an opaque `proj_xxxxxxxx` id that the header `<select>` never shows. AC #5 names Project Name as the only validated field and says nothing about uniqueness, so enforcing it here would have exceeded the story. Either a UNIQUE index plus a 409, or a disambiguating suffix in the switcher, would resolve it — both are contract decisions.

## Deferred from: code review of story-3.5 (2026-08-06)
- Silent transaction failure for PRAGMA statements inside transactions (`server/index.js:1000`) — pre-existing SQLite transaction execution behavior.
- Silent permission failure in `scripts/clean-ports.js` Windows taskkill execution (`scripts/clean-ports.js:25`) — pre-existing taskkill error handling.
- PID lockfile cleanup on abrupt process exit / SIGKILL (`server/index.js:1134`) — pre-existing process lifecycle cleanup behavior.


## Deferred from: development of STORY-301 Workflow Automation Config Schema & API (2026-08-06)

- source_spec: `STORY-301` (project DB `.vibe/project.db`, epic_03 / sprint_01 — no markdown spec file)
  summary: `test/server-startup.test.js` fails 3 of 6 tests both in isolation and under `npm test`, and the failures predate this story.
  evidence: Verified pre-existing by re-running the file with `server/db.js` stashed (3 fail either way) and by running the full suite with `test/workflow-configs-api.test.js` removed (same 4 failures, 473/477). The three are `kills a process bound to port 3001 and removes stale server.pid` (the disposable occupier exits before it binds), `boots on port 3001 and writes .vibe/server.pid`, and `clean-ports terminates the running server and frees the port`. Unlike every other REST suite, this file hard-codes `PORT = 3001` and writes `.vibe/server.pid` into the real repo root instead of a temp cwd, so it cannot run concurrently with a dev server or with itself. Giving it a private port band and temp cwd — the pattern the other seven suites already use — would isolate it. Out of scope here: STORY-301 touches only `workflow_configs` seeding and the `/api/workflow-configs` routes.

- source_spec: `STORY-301` (project DB `.vibe/project.db`, epic_03 / sprint_01 — no markdown spec file)
  summary: `test/logs-sql-surfaces.test.js:1267` ("the maximum page a caller can request stays bounded") fails under `npm test` but passes in isolation — a CPU-contention-sensitive perf ceiling, not a correctness regression.
  evidence: The file passes 82/82 standalone and fails only when the suites run concurrently; the test's own comment acknowledges the 150ms `CEILING_MS` "carries wide headroom because `npm test` runs the suites concurrently and the CPU is shared", so the headroom is simply no longer wide enough on this machine. Confirmed independent of this story by removing `test/workflow-configs-api.test.js` and re-running (still fails). A render-cost ceiling asserted against wall-clock under an unbounded concurrent load will keep drifting; measuring it in a dedicated serial pass, or asserting relative cost against a baseline render, would make it stable.

- source_spec: `STORY-301` (project DB `.vibe/project.db`, epic_03 / sprint_01 — no markdown spec file)
  summary: Only `proj_myvibe` ever gets default workflow configs — a project scaffolded through the UI starts with an empty automation map.
  evidence: `seedWorkflowConfigs()` in `server/db.js` runs once at `initDb()` and hard-codes `proj_myvibe`; neither `POST /api/projects` nor `POST /api/projects/init` calls it. Confirmed against the live database, where `proj_abba53d7` ("Schema Check") holds a single hand-written `IN_PROGRESS` row and the other four scaffolded projects hold none, so the status-change auto-trigger at `server/index.js:700` never fires for them. AC #1 contracts seeding of the tables, not per-project defaults, so seeding on project creation would have exceeded this story. Calling `seedWorkflowConfigs(projectId)` from the project-creation routes is the fix, and it is a product decision whether a new project should inherit the BMAD stage map or opt in.


## Deferred from: development of STORY-302 Background Workflow Execution Engine & Runner (2026-08-06)

- source_spec: `STORY-302` (project DB `.vibe/project.db`, epic_03 / sprint_01 — no markdown spec file)
  summary: The default `antigravity` argument template is unverified against a real Antigravity CLI installation.
  evidence: `RUNNER_AGENTS` in `server/runner.js` ships `antigravity -p --model {model}`, mirroring the `claude -p` shape, because no Antigravity CLI is installed on this machine to check its flags or whether it reads a prompt from stdin at all. The Claude Code entry is verified in shape (`claude -p` reads stdin, `--model` selects the model); the Antigravity one is a guess. It is deliberately not blocking — `MYVIBE_RUNNER_ANTIGRAVITY_COMMAND` / `_ARGS` override both without a code change, and an unknown agent's error message names the variables — but the shipped default should be confirmed against a real install and corrected in the table.
  - **Resolved by `spec-runner-agy-cli-headless-launch.md` (2026-08-06):** the guess was wrong in four separate ways, each now verified against the installed CLI. `antigravity` on PATH is the IDE launcher, so the command is `agy` (`C:\Users\mcmon\AppData\Local\agy\bin\agy.exe`). `agy -p` takes its prompt as an *argument* and fails on stdin with `flag needs an argument: -p`, so the template is `-p {prompt} --model {model} --output-format stream-json --dangerously-skip-permissions --print-timeout {timeout}` with `promptVia: 'arg'`. Every Gemini id in the catalogue was rejected for want of an effort suffix, so `shared/runner-catalog.json` now holds exactly what `agy models` reports for those families. And `--print-timeout` defaulted to 5 minutes inside a 30-minute budget, so it is now derived from that same budget in `resolveRunnerCommand`. Enforced by `test/workflow-runner.test.js` (spawn shape, Go-duration timeout, `.cmd`-shim refusal) and `test/agent-stream.test.js` (the NDJSON log rendering).

- source_spec: `STORY-302` (project DB `.vibe/project.db`, epic_03 / sprint_01 — no markdown spec file)
  summary: `workflow_runs.logs` is an unbounded TEXT column and `GET /api/stories/:id/workflow-runs` returns up to 20 of them in full.
  evidence: A headless agent session can emit megabytes of transcript, and every chunk is appended to a single column with `logs = logs || ?`. The runs list endpoint then selects `*` for the 20 most recent rows, so one story with a few long runs can return a very large JSON body — and the SSE snapshot event carries a whole log in one frame. AC #2 contracts real-time capture, not retention policy, so truncation was out of scope. A cap with head/tail elision, a separate `workflow_run_logs` append table, or simply omitting `logs` from the list projection would each resolve it; which one depends on what STORY-304's log viewer wants to render.

- source_spec: `STORY-302` (project DB `.vibe/project.db`, epic_03 / sprint_01 — no markdown spec file)
  summary: A running workflow can be cancelled from the engine but not over REST.
  evidence: `cancelWorkflowRun(runId)` and `cancelAllRuns()` are exported from `server/runner.js` and are wired into server shutdown, but no route exposes them, so a user who auto-triggers a 30-minute agent run by dragging a Kanban card can only wait for the timeout or kill the server. AC #1 and #2 name execution and logging only, so adding a route would have exceeded the story. `DELETE /api/workflow-runs/:id` is the obvious shape and belongs with STORY-304's runner UI, where there is a button to attach it to.

- source_spec: `STORY-302` (project DB `.vibe/project.db`, epic_03 / sprint_01 — no markdown spec file)
  summary: The `logs & sql :: the maximum page a caller can request stays bounded` flake logged under STORY-301 recurred, once in three full runs.
  evidence: Same test, same cause — `test/logs-sql-surfaces.test.js:1267` asserts a wall-clock render ceiling while `node --test` runs every suite concurrently. It passed 82/82 in isolation and passed in two of three consecutive `npm test` runs during this story; nothing in STORY-302 touches that render path. Re-recorded here only so the ledger shows it is still open, not as a new finding — the fix proposed under STORY-301 (measure it in a serial pass, or assert relative cost against a baseline render) still applies.

- source_spec: `_bmad-output/implementation-artifacts/spec-kanban-runner-model-selection.md`
  summary: The `custom` runner agent is offered in both dashboard surfaces and accepted by the API, but the runner cannot launch it without an environment override.
  evidence: `RUNNER_AGENTS` in `server/runner.js:57` registers only `claude-code` and `antigravity`; `resolveRunnerCommand('custom', ...)` throws `RUNNER_UNKNOWN_AGENT` (verified directly). Both the Kanban drawer and the Workflows matrix have offered `custom` since before this change, so it is pre-existing rather than newly introduced, and this spec's frozen Boundaries explicitly ruled it out of scope ("catalogue it as a valid agent and leave the env-override behaviour alone"). The closed-set guarantee is still incomplete while the API accepts an agent that cannot succeed unless `MYVIBE_RUNNER_CUSTOM_COMMAND` happens to be set: either register a default command for it, or gate the option on the env var being present.

- source_spec: `_bmad-output/implementation-artifacts/spec-kanban-runner-model-selection.md`
  summary: The `logs & sql` wall-clock render assertions flaked again during this story, now failing in isolation as well as under concurrency.
  evidence: Same two assertions already logged under STORY-301 and STORY-302 (`test/logs-sql-surfaces.test.js:1261` 16ms budget, `:1302` 150ms ceiling). Measured across five runs this story: 521/521 clean on an idle machine at session start, then 30.51ms / 48.58ms / 221ms as the machine got busier. It fails *harder* with this story's two new test files excluded (2 failures vs 1), and fails in isolation now where it passed in isolation earlier — so it tracks machine load, not this change. Re-recorded to show the ledger entry is still open and now degrading; the previously proposed fix (serial timing pass, or a relative-cost assertion against a baseline render) still applies.

- source_spec: `_bmad-output/implementation-artifacts/spec-kanban-runner-model-selection.md`
  summary: An operator-registered runner agent cannot round-trip through the API, and any already stored is rewritten to the default agent at boot.
  evidence: `POST /api/stories/:id/run-workflow` deliberately accepts an uncatalogued agent so an env-registered runner stays launchable, but `PUT /api/stories/:id` and `PUT /api/workflow-configs` reject one, and `repairRunnerSelections` rewrites it to `DEFAULT_AGENT`. An operator who registered `gpt-runner` via `MYVIBE_RUNNER_GPT_RUNNER_COMMAND` and pinned it to a stage loses that config on the next boot and cannot set it again through the dashboard. Not fixed here because the resolution is a product decision that interacts with this spec's frozen scope rule on env overrides: either the catalogue gains a way to declare env-registered agents, or the repair learns to leave unknown-but-launchable agents alone.

- source_spec: `_bmad-output/implementation-artifacts/spec-kanban-runner-model-selection.md`
  summary: `PUT /api/workflow-configs` still resets the runner pair to catalogue defaults when the request omits the runner fields.
  evidence: The fallback is `DEFAULT_AGENT` rather than the existing row, and `ON CONFLICT DO UPDATE` overwrites `runner_agent`/`runner_model` unconditionally, so a request that changes only `auto_trigger` or `workflow_name` downgrades a `claude-code` stage config to `antigravity`/`gemini-3.6-flash`. This is pre-existing (the original route did `cleanText(body.runner_agent) || 'antigravity'`) and the dashboard now always sends both fields, so it is not reachable from the UI — but it is reachable from any other API client. The story route was given existing-row fallbacks; this route should match.

- source_spec: `_bmad-output/implementation-artifacts/spec-kanban-runner-model-selection.md`
  summary: The Kanban agent/model tests assert rendered markup only, so the onChange pairing logic is never executed.
  evidence: `test/kanban-model-selection.test.js` uses `renderToStaticMarkup`, which never fires an event handler. The central behavioural claim of the drawer — that switching agent carries that agent's default model with it, and that the Run buttons post the resolved pair — is covered only indirectly, via the server-side tests and manual verification. Closing this needs an interaction-capable harness, which the repo currently forbids (no jsdom/testing-library/vitest), so it is a deliberate gap rather than an oversight.

- source_spec: `_bmad-output/implementation-artifacts/spec-runner-agy-cli-headless-launch.md`
  summary: The `logs & sql` wall-clock render ceiling now fails on every full `npm test` run, having previously flaked intermittently.
  evidence: `test/logs-sql-surfaces.test.js:1267` ("the maximum page a caller can request stays bounded") failed 3/3 consecutive `npm test` runs during this story at 306-346ms against its 150ms ceiling, while passing 82/82 in three isolated runs of the same file. Already logged three times (STORY-301, STORY-302, spec-kanban-runner-model-selection); re-recorded because the failure rate has gone from intermittent to consistent. Not attributable to this change: this story adds no code on the persona-log render path, and the prior entry documents it failing harder with new test files excluded. This story does add 12 tests, raising concurrent suite load, which is the variable the assertion is actually sensitive to — which is the argument for the fix already proposed twice: measure it in a dedicated serial pass, or assert relative cost against a baseline render instead of wall-clock.

- source_spec: `_bmad-output/implementation-artifacts/spec-kanban-ready-for-dev-swimlane.md`
  summary: `seedWorkflowConfigs()` only ever seeds `proj_myvibe`, so no other project's lanes can auto-trigger anything.
  evidence: `server/db.js` declares `seedWorkflowConfigs(projectId = 'proj_myvibe')` and `initDb()` calls it with no argument. `POST /api/projects` and `NewProjectModal` both create further projects, and `server/index.js` looks up the auto-trigger config by `(project_id, stage)` — so for any project other than `proj_myvibe` that lookup finds no row and no lane ever fires. `WorkflowsTab` renders fallback cards that are visually indistinguishable from saved configuration, so the surface looks configured while nothing is. Pre-existing rather than caused by this story: the previous `COUNT(*) = 0` gate was global across all projects, so once `proj_myvibe` was seeded no project was ever seeded again. This story made the top-up per-stage but kept the single hardcoded project id, and added an early return when that id is absent. Closing it means deciding whether every new project auto-seeds the default automation map — a product decision, and the spec's "Ask First" list already covers changes to auto_trigger defaults.

- source_spec: `_bmad-output/implementation-artifacts/spec-kanban-ready-for-dev-swimlane.md`
  summary: The Overview banner labelled "sprint completion" is computed across every story, not the active sprint's.
  evidence: `computeOverviewMetrics` returns `toPercentage(doneStories, totalStories)` over all `storyRows`, while the surface presents it beside the ACTIVE sprint's name and progress bar. The mislabel predates this story, but this story made it observable: adding a `READY_FOR_DEV` fixture row with no `sprint_id` moved the pinned figure from 50% to 43% and froze that number into three assertions in `test/overview-tab.test.js`. Fixing it means choosing between two different metrics (all-stories progress vs active-sprint progress) and re-pinning those assertions, which is a product call rather than a defect fix.

- source_spec: `_bmad-output/implementation-artifacts/spec-kanban-ready-for-dev-swimlane.md`
  summary: `src/story-statuses.js` performs no catalogue validation, so a bad hand-edit fails late and opaquely on the dashboard half.
  evidence: `server/story-statuses.js` runs `validateCatalog()` at require time and throws messages naming `shared/story-statuses.json` and the offending entry. The ESM half validates nothing and evaluates `STATUS_OPTIONS[0].id` at module scope, so emptying or renaming the `statuses` array kills the Vite build with `TypeError: Cannot read properties of undefined (reading 'id')`. Low severity in practice — the catalogue's `$comment` invites hand-edits, but the server refuses to boot first with the precise message, so the cause is discoverable. Closing it cleanly means extracting the validator to a third shared module that both halves import, which is more restructuring than the defect warrants on its own.

- source_spec: `_bmad-output/implementation-artifacts/spec-kanban-ready-for-dev-swimlane.md`
  summary: The Kanban lane grid hardcodes `lg:grid-cols-5` while the lanes themselves are catalogue-driven.
  evidence: `src/components/KanbanTab.jsx` builds `columns` from `STATUS_OPTIONS` but lays them out in a fixed five-column grid, so adding a sixth entry to `shared/story-statuses.json` renders a lane that wraps below the row (and leaves an orphan at the `md:grid-cols-2` breakpoint). Not currently reachable — the catalogue has exactly five entries and the spec specified this class — and Tailwind cannot consume a computed class name, so the fix needs either an inline `gridTemplateColumns` style or a safelist. Recorded because "add a status to the JSON" is framed by that file's own `$comment` as a supported product decision.

- source_spec: `_bmad-output/implementation-artifacts/spec-kanban-ready-for-dev-swimlane.md`
  summary: The lane-count assertion in `test/kanban-columns.test.js` anchors on the first `rounded-full` element in each lane slice.
  evidence: Lane bodies are sliced on the header span and the count read with `/rounded-full[^>]*>(\d+)</`. Today the header badge is the only `rounded-full` element in a lane, but the moment a card gains a rounded-full numeric badge (a task count, a run count) the sum would silently measure card badges instead of lane counts. Mitigated rather than urgent: the same test independently asserts `holders.length === 1` per story by searching each lane slice for the story key, and that check does not depend on the count regex — so the "no row renders nowhere" guarantee survives the regex going stale. A `data-lane-count` attribute on the badge would make the supplementary sum honest too.

- source_spec: `_bmad-output/implementation-artifacts/spec-kanban-ready-for-dev-swimlane.md`
  summary: The `logs & sql` wall-clock render ceilings were proven to fail at the pristine baseline commit, not just under added suite load.
  evidence: New evidence for the flake logged three times above. `test/logs-sql-surfaces.test.js:1267` was run with this story's entire working tree stashed (`git stash push -u`, tree at baseline `64070e0`): it failed at **380.47ms** against the 150ms ceiling, versus **386.11ms** with the changes applied — a 1.5% difference, i.e. no attributable effect. Earlier in the same session the identical file passed 82/82. Neither `PersonaLogsTab.jsx` nor `SqlConsoleTab.jsx` imports the status catalogue, and neither file is touched by this story. This closes the "is it us?" question that each prior entry left open: the assertion is measuring machine state, not the code. It should be re-expressed as a relative cost against a baseline render, or moved to a dedicated serial pass.
