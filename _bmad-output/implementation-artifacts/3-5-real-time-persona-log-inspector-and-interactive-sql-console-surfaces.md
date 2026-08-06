# Story 3.5: Real-Time Persona Log Inspector & Interactive SQL Console Surfaces

Status: ready-for-dev

## Story

As a developer,
I want a `logs` audit trail inspector and a `sql` interactive query console tab,
So that I can filter agent SQL executions and run raw database queries against `.vibe/project.db`.

## Acceptance Criteria

1. **Given** the dashboard on tab `logs` (`src/components/PersonaLogsTab.jsx`), **When** rendered, **Then** a filterable audit timeline displays all persona log entries sorted chronologically (`timestamp DESC`), featuring persona badges (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`, `@sql_console`) with role labels and distinct color codings, action type badges (`MUTATION`, `ARCH_DESIGN`, `CREATE`, etc.), action summaries, timestamps formatted cleanly, and formatted SQL code blocks in `JetBrains Mono` font (FR-7, UX-DR-8).
2. **And** the `logs` surface provides filter controls for filtering logs by persona (`All Personas`, `@mary`, `@winston`, `@amelia`, `@john`, `@paige`, `@sql_console`) and search term / action type filter, updating the displayed log stream instantly (UX-DR-8).
3. **And** the `logs` surface supports a manual "Refresh Logs" trigger or auto-fetching from `GET /api/persona-logs` so new agent state mutations appear seamlessly without reloading the entire application page.
4. **Given** the dashboard on tab `sql` (`src/components/SqlConsoleTab.jsx`), **When** rendered, **Then** an interactive SQL console is displayed featuring quick preset query buttons ("All Stories", "Active Epics", "Persona Logs", "Invariants", "Complete STORY-102"), a multiline query editor textarea, execution keyboard shortcut (`Ctrl + Enter` / `Cmd + Enter`), and a "Run Query" execution button with active loading states (UX-DR-10).
5. **And** executing a `SELECT` query via `POST /api/sql/execute` displays query duration execution latency in milliseconds (`executionTimeMs`), returned row counts (`rowsCount`), column headers derived from `columns`, and scrollable tabular result data with formatting for null, string, numeric, and JSON values.
6. **And** executing a `MUTATION` or `DDL` statement (`INSERT`, `UPDATE`, `DELETE`, `CREATE TABLE`, etc.) displays mutation metrics (`changes`, `lastInsertRowid`, `executionTimeMs`), triggers automatic audit trail logging / master prompt bridge regeneration, and invokes `onRefreshData` callback so all sibling dashboard tabs update state automatically.
7. **And** execution errors (SQLite syntax errors, invalid SQL) display descriptive inline glassmorphism error banners (`SQL Error: ...`) without crashing the React application or failing silently.
8. **And** unit/integration test suite (`test/logs-sql-surfaces.test.js`) verifies `PersonaLogsTab` persona badge rendering, log filtering, `SqlConsoleTab` preset selection, query submission, `Ctrl+Enter` key shortcut handling, error state rendering, and table formatting.

## Tasks / Subtasks

- [ ] Task 1: Refine & Polish Persona Log Inspector Surface (`src/components/PersonaLogsTab.jsx`) (AC: #1, #2, #3)
  - [ ] Subtask 1.1: Audit and verify persona badge map in `PersonaLogsTab.jsx` covering `@mary`, `@winston`, `@amelia`, `@john`, `@paige`, and `@sql_console` with role labels, glass styling, and distinct color schemes.
  - [ ] Subtask 1.2: Implement persona dropdown filter and search input / action type filter for filtering log events.
  - [ ] Subtask 1.3: Render log entry timestamps cleanly, format SQL blocks with font `JetBrains Mono` and copy-to-clipboard or expansion toggles, and handle empty state gracefully.
  - [ ] Subtask 1.4: Support manual "Refresh Logs" button / prop trigger (`onRefreshLogs`) to fetch latest `/api/persona-logs` data dynamically.
- [ ] Task 2: Refine & Enhance Interactive SQL Console Surface (`src/components/SqlConsoleTab.jsx`) (AC: #4, #5, #6, #7)
  - [ ] Subtask 2.1: Implement multiline SQL query editor with monospace font `JetBrains Mono`, custom scrollbar, and `Ctrl + Enter` / `Cmd + Enter` keyboard shortcut hook for instant query execution.
  - [ ] Subtask 2.2: Verify and enhance preset query buttons ("All Stories", "Active Epics", "Persona Logs", "Invariants", "Complete STORY-102") to populate editor and execute on click or selection.
  - [ ] Subtask 2.3: Render query execution metrics header displaying `executionTimeMs` latency badge, query result count (`rowsCount` / `changes`), and success status indicator.
  - [ ] Subtask 2.4: Render interactive results data grid with horizontal/vertical scrolling for `SELECT` queries, column headers, cell value formatting (handling `null`, objects, booleans), and empty row states.
  - [ ] Subtask 2.5: Render `MUTATION` / `DDL` execution success banners with affected rows count and invoke `onRefreshData()` callback to keep sibling dashboard tabs synchronized.
  - [ ] Subtask 2.6: Handle error payloads (`{ ok: false, error }`) with styled inline alert banner (`AlertCircle` icon + red glass styling).
- [ ] Task 3: Root App Integration & State Sync (`src/App.jsx`) (AC: #3, #6)
  - [ ] Subtask 3.1: Pass `onRefreshData={refreshData}` prop to `SqlConsoleTab` and `onRefreshLogs={refreshData}` to `PersonaLogsTab`.
  - [ ] Subtask 3.2: Verify navigating to `logs` or `sql` tab loads fresh data from Express backend endpoints (`/api/persona-logs`, `/api/sql/execute`).
- [ ] Task 4: Component & Integration Test Suite (`test/logs-sql-surfaces.test.js`) (AC: #1-#8)
  - [ ] Subtask 4.1: Create `test/logs-sql-surfaces.test.js` to test `PersonaLogsTab` filtering and badge rendering.
  - [ ] Subtask 4.2: Test `SqlConsoleTab` query execution, shortcut key handling, preset population, tabular result grid, mutation callback, and error message display.
  - [ ] Subtask 4.3: Benchmark frontend render performance and confirm full project test suite (`npm test`) remains 100% green.

## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-1 (Single Local SQLite DB)**: Synchronous database connection to `.vibe/project.db` with `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL`.
- **AD-2 (Express REST API Backend - Port 3001)**: REST API endpoints running on port 3001 with execution latency < 20ms (NFR-2). Standard JSON envelope: `{ ok: true, data }` or `{ ok: false, error }`.
- **AD-5 (React 19 + Vite 6 + Tailwind CSS v4 Dashboard SPA)**: Single-page application architecture built with React 19, Vite 6, and Tailwind CSS v4 design system.
- **AD-6 (Mandatory Persona Audit Trail Logging)**: Every persona action and SQL console mutation inserts an audit record into `persona_logs`.
- **UX-DR-8 (Persona Audit Log Inspector View)**: Chronological timeline with persona badges, action badges, timestamps, and formatted SQL code blocks.
- **UX-DR-10 (Interactive SQL Console)**: Supports execution latency timer (`executionTimeMs`), column definitions (`columns`), tabular row results (`rows`), keyboard shortcuts (`Ctrl+Enter`), and preset query shortcuts.

### Existing Code Analysis & Guardrails

- [`src/components/PersonaLogsTab.jsx`](file:///D:/Code/Projects/my-vibe/src/components/PersonaLogsTab.jsx) (UPDATE):
  - Current state: Displays persona logs list filtered by persona (`ALL`, `mary`, `winston`, `amelia`, `john`, `paige`, `sql_console`).
  - What this story changes: Enhance with search filter / action type filter, manual refresh button (`onRefreshLogs`), formatted `JetBrains Mono` code blocks, and copy-to-clipboard functionality.
  - What must be preserved: `personaBadges` map, `logs` prop interface, and obsidian dark glass styling.
- [`src/components/SqlConsoleTab.jsx`](file:///D:/Code/Projects/my-vibe/src/components/SqlConsoleTab.jsx) (UPDATE):
  - Current state: Textarea editor, preset buttons, executes `POST /api/sql/execute`, renders SELECT table and MUTATION result banner.
  - What this story changes: Add `Ctrl + Enter` / `Cmd + Enter` keyboard shortcut listener on textarea, render `executionTimeMs` execution latency badge, and trigger `onRefreshData` callback on mutations.
  - What must be preserved: Preset query shortcuts, `/api/sql/execute` payload structure (`{ sql }`), and error handling logic.
- [`src/App.jsx`](file:///D:/Code/Projects/my-vibe/src/App.jsx) (UPDATE):
  - Pass `onRefreshData={refreshData}` to `<SqlConsoleTab />` and `onRefreshLogs={refreshData}` to `<PersonaLogsTab />`.

### Project Structure Notes

- `src/components/PersonaLogsTab.jsx` -> Persona Audit Log Inspector Surface
- `src/components/SqlConsoleTab.jsx` -> Interactive SQL Query & Mutation Console Surface
- `src/App.jsx` -> Root Application Shell & Tab Router
- `test/logs-sql-surfaces.test.js` -> Component & Integration Test Suite for Logs & SQL Console Surfaces

### References

- [Architecture Spine](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md#AD-6)
- [UX Design System](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/ux-designs/ux-MyVibe-2026-08-03/DESIGN.md)
- [Epics Breakdown](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/epics.md#Story-3.5)
- [Previous Story 2.4 (SQL API)](file:///D:/Code/Projects/my-vibe/_bmad-output/implementation-artifacts/2-4-architecture-invariants-and-interactive-sql-query-apis.md)
- [Previous Story 2.5 (Persona Logs API)](file:///D:/Code/Projects/my-vibe/_bmad-output/implementation-artifacts/2-5-mandatory-persona-audit-trail-logging-service.md)

## Dev Agent Record

### Agent Model Used

Gemini 3.6 Flash (High) — story authoring

### Debug Log References

### Completion Notes List

- Story file created for Story 3.5: Real-Time Persona Log Inspector & Interactive SQL Console Surfaces.
- Status set to `ready-for-dev`.

### File List

- `_bmad-output/implementation-artifacts/3-5-real-time-persona-log-inspector-and-interactive-sql-console-surfaces.md` (NEW)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE)
