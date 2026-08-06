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

- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md`
  summary: No error state exists when any of the six startup fetches fails -- the dashboard renders fully empty with nothing announced.
  evidence: `refreshData`'s `.catch` only calls `console.error` and `setLoading(false)`, so a backend outage is indistinguishable from an empty project. Pre-existing behaviour predating this story.

- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md`
  summary: The project `<select>` desyncs when `currentProjectId` names a project absent from `projects` (deleted or filtered).
  evidence: `value={currentProjectId || projects[0]?.id}` renders the first option while state still holds the missing id, and React warns about an unmatched controlled value. Pre-existing selector logic.

- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md`
  summary: The `role="status"` loading region announces neither start nor completion, because live regions announce changes and this one mounts with its text then unmounts.
  evidence: Screen readers generally do not announce a live region that is present with content on first paint, and the region is removed rather than updated when loading ends. A persistent `sr-only` status region whose text changes would fix it; still strictly better than the no-region baseline.

- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md`
  summary: `App` gained an `initialLoading` prop that exists only so the accessibility suite can reach the loaded shell.
  evidence: Server rendering never runs effects, so without the seam the landmarks, skip link and tabpanel are untestable with zero dependencies. It defaults to `true` and `main.jsx` passes nothing, so browser behaviour is unchanged -- but it is test-shaped API on a production component. Extracting a named shell export would remove it.

- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md`
  summary: The installed dependency tree does not satisfy `package.json`, and the new test suite's runtime path depends on the installed version.
  evidence: `npm ls` reports `vite@8.2.0 invalid: "^6.1.0"` and `@vitejs/plugin-react@6.0.5 invalid: "^4.3.4"`. `test/dashboard-shell.test.js` renders components through `vite.runnerImport`, which is newer and less stable on Vite 6, so a clean `npm ci` could behave differently from this working tree.
