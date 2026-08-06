---
baseline_commit: NO_VCS
---

# Story 2.4: Architecture Invariants & Interactive SQL Query APIs

Status: done

## Story

As a developer or dashboard client,
I want REST endpoints for Architecture Invariants (`/api/invariants`) and raw SQL execution (`POST /api/sql/execute`),
so that system rules can be managed and custom database queries can be executed safely with execution latency tracking, dynamic prompt bridge regeneration, and persona audit logging.

## Acceptance Criteria

1. **Given** a running Express backend server on port 3001, **When** a `GET` request is sent to `/api/invariants` (with optional `project_id` query filter), **Then** the server returns all matching architecture invariant records ordered by `created_at DESC` wrapped in standard JSON response envelope `{ ok: true, data: [...] }` in < 20ms (FR-4, NFR-2).
2. **Given** valid invariant parameters (`category`, `rule_title`, `rule_description`, `rationale`, optional `project_id`), **When** a `POST` request is sent to `/api/invariants`, **Then** the system validates that required fields (`rule_title`, `rule_description`) are present (returning HTTP 400 Bad Request with `{ ok: false, error: message }` if missing), inserts the record into `architecture_invariants`, records a persona audit log entry into `persona_logs` with persona `winston` (`ARCH_DESIGN`), and returns HTTP 201 Created with `{ ok: true, data: newInvariant }` (FR-4, AD-6).
3. **Given** raw SQL query requests from the UI SQL console or AI agents, **When** a client sends a `POST` request to `/api/sql/execute` (or `/api/sql` compatibility route) containing `{ sql: "SELECT * FROM stories;" }`, **Then** the server executes the query synchronously via `better-sqlite3`, measures query duration in milliseconds (`executionTimeMs`), and returns `{ ok: true, data: { type: "SELECT", columns: [...], rows: [...], rowsCount: N, executionTimeMs: X } }` in < 20ms for standard queries (FR-4, NFR-2, UX-DR-10).
4. **Given** a SQL state mutation (`INSERT`, `UPDATE`, `DELETE`), **When** sent to `POST /api/sql/execute`, **Then** the server executes the mutation, automatically writes an audit record to `persona_logs` capturing `persona_name: 'sql_console'`, `action_type: 'MUTATION'`, summary, and executed SQL (AD-6), and returns `{ ok: true, data: { type: "MUTATION", changes: N, lastInsertRowid: ID, executionTimeMs: X } }`.
5. **Given** a DDL query (`CREATE TABLE`, `ALTER TABLE`, `DROP TABLE`), **When** executed via `POST /api/sql/execute`, **Then** the server automatically triggers dynamic master prompt regeneration via `db.regeneratePromptBridge(db)` to keep `MYVIBE.md` schema DDL in 100% alignment without context drift (FR-3, AD-3).
6. **Given** invalid or malformed SQL queries, **When** sent to `POST /api/sql/execute`, **Then** the server catches the SQLite syntax error cleanly and returns HTTP 400 Bad Request with `{ ok: false, error: "SQLite Error: ..." }` without crashing the server process (FR-4).

## Tasks / Subtasks

- [x] Task 1: Refine Architecture Invariants REST API Endpoints (`server/index.js`) (AC: #1, #2)
  - [x] Subtask 1.1: Refine `GET /api/invariants` to accept optional `project_id` query parameter and return invariants ordered by `created_at DESC` wrapped in standard envelope `sendOk(res, data)`.
  - [x] Subtask 1.2: Refine `POST /api/invariants` to validate required fields (`rule_title`, `rule_description`), return HTTP 400 with `{ ok: false, error }` if missing/invalid, insert record into `architecture_invariants`, record persona audit log (`winston`, `ARCH_DESIGN`), and return HTTP 201 Created with `{ ok: true, data }`.
- [x] Task 2: Refine Interactive SQL Execution REST API Endpoints (`server/index.js`) (AC: #3, #4, #5, #6)
  - [x] Subtask 2.1: Implement `POST /api/sql/execute` endpoint and retain `/api/sql` route alias for backward compatibility.
  - [x] Subtask 2.2: Validate input parameter `sql` (return HTTP 400 Bad Request if missing, empty, or not a string).
  - [x] Subtask 2.3: Record execution duration (`executionTimeMs`) using high-resolution timer (`performance.now()`).
  - [x] Subtask 2.4: For `SELECT`, `PRAGMA`, `WITH`, `EXPLAIN` queries, extract array of column names (`columns`) and return `{ ok: true, data: { type: "SELECT", columns, rows, rowsCount, executionTimeMs } }`.
  - [x] Subtask 2.5: For `MUTATION` queries (`INSERT`, `UPDATE`, `DELETE`), write audit record to `persona_logs` (`sql_console`, `MUTATION`), and return `{ ok: true, data: { type: "MUTATION", changes, lastInsertRowid, executionTimeMs } }`.
  - [x] Subtask 2.6: For `DDL` queries (`isDDL(sql)`), invoke `db.regeneratePromptBridge(db)` to re-render `MYVIBE.md` dynamically (AD-3).
  - [x] Subtask 2.7: Catch all SQLite execution/syntax errors and return HTTP 400 Bad Request with `{ ok: false, error: message }` without crashing the Express server process.
- [x] Task 3: Automated Server & API Integration Test Suite (`test/invariants-sql-api.test.js`) (AC: #1, #2, #3, #4, #5, #6)
  - [x] Subtask 3.1: Create `test/invariants-sql-api.test.js` to test `GET /api/invariants` and `POST /api/invariants` with field validation and audit log verification.
  - [x] Subtask 3.2: Test `POST /api/sql/execute` with SELECT queries, checking `columns`, `rows`, `rowsCount`, and `executionTimeMs`.
  - [x] Subtask 3.3: Test `POST /api/sql/execute` with MUTATION queries, verifying `persona_logs` audit entry creation.
  - [x] Subtask 3.4: Test `POST /api/sql/execute` with DDL queries, verifying dynamic prompt bridge `MYVIBE.md` regeneration.
  - [x] Subtask 3.5: Test error handling for invalid SQL syntax (returning HTTP 400 with descriptive JSON error).
  - [x] Subtask 3.6: Verify execution response latency (< 20ms) and confirm full project test suite (`npm test`) remains green.

### Review Findings

- [x] [Review][Patch] SQL Console MUTATION queries with `RETURNING` clause bypass audit log recording and DDL regeneration [`server/index.js:863`]
- [x] [Review][Patch] Frontend `SqlConsoleTab` ignores `result.columns` for empty SELECT result sets and fails to render schema table headers [`src/components/SqlConsoleTab.jsx:121`]
- [x] [Review][Patch] Frontend `SqlConsoleTab.jsx` throws unhandled `SyntaxError` on non-JSON HTTP errors [`src/components/SqlConsoleTab.jsx:22`]
- [x] [Review][Patch] `POST /api/invariants` leaves `rationale` field uncleaned via `cleanText()` [`server/index.js:789`]
- [x] [Review][Defer] Pre-existing unauthenticated `/api/sql/execute` endpoint and open raw SQL execution console — deferred, pre-existing
- [x] [Review][Defer] Unbounded row fetch in raw SQL console (`statement.all()`) without explicit pagination/limits — deferred, pre-existing console behavior
- [x] [Review][Defer] Insecure string interpolation in persona log audit entry query text (`server/index.js:799`) — deferred, pre-existing audit logging pattern
- [x] [Review][Defer] Multi-statement SQL execution trailing statement drop (`server/index.js:856`) — deferred, pre-existing better-sqlite3 behavior


## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-1 (Single Local SQLite DB)**: Synchronous database connection to `.vibe/project.db` with `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL`.
- **AD-2 (Express REST API Backend - Port 3001)**: Backend services run via Express on port 3001. All database access uses synchronous native calls via `better-sqlite3` (`server/db.js`). API response time must remain < 20ms for standard queries (NFR-2). Standard response envelope: `{ ok: true, data }` or `{ ok: false, error }`.
- **AD-3 (Dynamic Master Prompt Bridge)**: Dynamic re-rendering of `MYVIBE.md` triggered when DDL statements (`CREATE TABLE`, `ALTER TABLE`, `DROP TABLE`) are executed via `POST /api/sql/execute`.
- **AD-6 (Mandatory Persona Audit Trail Logging)**: Every invariant addition inserts an audit entry into `persona_logs` with persona `winston` (`ARCH_DESIGN`). Every SQL console mutation inserts an audit entry with persona `sql_console` (`MUTATION`).
- **UX-DR-10 (Interactive SQL Console)**: Supports execution latency timer (`executionTimeMs`), column definitions (`columns`), and tabular row results (`rows`).

### Existing Code Analysis & Guardrails

- [`server/index.js`](file:///D:/Code/Projects/my-vibe/server/index.js) (UPDATE):
  - Invariants endpoints (lines 549-578): Refine `GET /api/invariants` to accept `project_id` filter and use `sendOk`. Refine `POST /api/invariants` to validate `rule_title` and `rule_description` (return HTTP 400 if missing), default `project_id` to `'proj_myvibe'`, write `persona_logs` audit entry (`winston`, `ARCH_DESIGN`), and return HTTP 201 Created via `sendOk`.
  - SQL Console endpoint (lines 610-643): Refine `POST /api/sql/execute` (and alias `/api/sql`). Add `performance.now()` duration measurement. Extract `columns` array (`Object.keys(rows[0] || {})` or statement `columns()`). Return `{ ok: true, data: { type, columns, rows, rowsCount, executionTimeMs } }` for SELECT, and `{ ok: true, data: { type, changes, lastInsertRowid, executionTimeMs } }` for MUTATION. Trigger `db.regeneratePromptBridge(db)` if `isDDL(sql)`. Return HTTP 400 Bad Request on SQLite errors via `sendErr`.
- [`server/db.js`](file:///D:/Code/Projects/my-vibe/server/db.js) (PRESERVE): Table `architecture_invariants` exists with schema (`id`, `project_id`, `category`, `rule_title`, `rule_description`, `rationale`, `created_at`). `regeneratePromptBridge` export exists.
- [`server/prompt-generator.js`](file:///D:/Code/Projects/my-vibe/server/prompt-generator.js) (PRESERVE): `isDDL(sql)` helper exported for DDL detection.

### Project Structure Notes

- Alignment with project architecture:
  - [`server/db.js`](file:///D:/Code/Projects/my-vibe/server/db.js) -> Database connection & schema definitions
  - [`server/index.js`](file:///D:/Code/Projects/my-vibe/server/index.js) -> Express HTTP REST API
  - `test/invariants-sql-api.test.js` -> Integration test suite for invariants and interactive SQL REST APIs

### References

- [Architecture Spine](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md#AD-2)
- [Epics Breakdown](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/epics.md#Story-2.4)
- [Previous Story 2.3](file:///D:/Code/Projects/my-vibe/_bmad-output/implementation-artifacts/2-3-story-and-task-mutation-rest-apis.md)

## Dev Agent Record

### Agent Model Used

Story context: Gemini 3.6 Flash (High) · Implementation: Claude Opus 5 (1M context)

### Debug Log References

- RED phase: `node --test test/invariants-sql-api.test.js` — all 15 tests failed (`/api/sql/execute` answered 404 HTML; invariants routes returned bare arrays without the envelope).
- GREEN phase: 14/15 passing. The remaining failure was a wrong assumption in the *test*, not the implementation: it expected console mutations to be audited against the project referenced inside the SQL text. The SQL console is not project-scoped (it audits against the default project, matching pre-existing behaviour), so the audit assertions were re-anchored on `persona_name = 'sql_console'`.
- Final: `npm test` → 85 tests, 85 pass, 0 fail (17 suites).

### Implementation Plan (as executed)

1. **Invariants (`server/index.js`)** — `GET` gained the optional `project_id` filter (array-tolerant, same pattern as `/api/sprints`) and the `sendOk` envelope. `POST` validates `rule_title` / `rule_description` via `cleanText`, validates the `project_id` FK up front so a bad reference is a 400 rather than a 500 constraint crash, and wraps insert + audit in one `db.transaction` so a failure can never leave a half-written record.
2. **SQL console (`server/index.js`)** — the handler was extracted into a shared `executeSql` function mounted at both `POST /api/sql/execute` (canonical) and `POST /api/sql` (alias), so the two routes cannot drift.
3. **Read/write classification** — replaced the old `^(SELECT|PRAGMA|WITH|EXPLAIN)` regex with better-sqlite3's `statement.reader` flag. The regex misclassified `WITH ... INSERT INTO` (reads as a SELECT, returns no rows), which would have thrown "this statement does not return data" and surfaced as a spurious 400.
4. **Columns** — taken from `statement.columns()` rather than `Object.keys(rows[0])`, so the console still gets its table headers when a query matches zero rows.
5. **Audit ownership** — `consoleProjectId()` resolves the default project, falling back to the oldest project on record. `persona_logs.project_id` is `NOT NULL` with an FK, so an unresolvable owner would make the audit insert throw *after* the mutation already committed, turning a successful write into a 400. The audit is skipped in that (only-if-no-projects-exist) case rather than failing the request.

### Completion Notes List

- Ultimate BMad story context created for Story 2.4: Architecture Invariants & Interactive SQL Query APIs.
- Outlined explicit BDD acceptance criteria, subtasks, architecture compliance rules, and source code guardrails.
- **AC #1** — `GET /api/invariants` returns `{ ok: true, data: [...] }` ordered by `created_at DESC`, honours the optional `?project_id=` filter with no cross-project leakage, and measures < 20ms best-of-5.
- **AC #2** — `POST /api/invariants` rejects missing/blank/non-string `rule_title` and `rule_description` and unknown `project_id` with HTTP 400 `{ ok: false, error }`, defaults `category` → `GENERAL`, `rationale` → `''`, `project_id` → `proj_myvibe`, writes a `winston` / `ARCH_DESIGN` audit row capturing the executed SQL, and answers HTTP 201.
- **AC #3** — `POST /api/sql/execute` (and the `/api/sql` alias, verified byte-identical) returns `{ type, columns, rows, rowsCount, executionTimeMs }` for reads; `PRAGMA`, `WITH` and `EXPLAIN` are covered.
- **AC #4** — `INSERT` / `UPDATE` / `DELETE` return `{ type: "MUTATION", changes, lastInsertRowid, executionTimeMs }` and each appends exactly one `sql_console` / `MUTATION` audit row; failed mutations append none.
- **AC #5** — `CREATE TABLE`, `ALTER TABLE` and `DROP TABLE` each re-render `MYVIBE.md` through `db.regeneratePromptBridge(db)`; DML and reads leave the file's mtime untouched.
- **AC #6** — syntax errors, unknown tables, constraint violations and empty statements all answer HTTP 400 with `SQLite Error: ...`; `/api/health` stays 200 throughout, and a malformed JSON body is still handled by the central error handler.
- **Consumers updated for the envelope change** (required to keep the suite and UI working): `test/story-task-api.test.js`'s `projectLogs` helper now reads `body.data.rows`, and `SqlConsoleTab.jsx` calls `/api/sql/execute` and unwraps `payload.data`. The React console's own rendering of `columns` / `executionTimeMs` is left to Story 3.5, which owns that surface.

### File List

- `_bmad-output/implementation-artifacts/2-4-architecture-invariants-and-interactive-sql-query-apis.md` (UPDATE)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE)
- `server/index.js` (UPDATE)
- `test/invariants-sql-api.test.js` (NEW)
- `test/story-task-api.test.js` (UPDATE)
- `src/components/SqlConsoleTab.jsx` (UPDATE)
- `README.md` (UPDATE)

## Change Log

| Date | Change |
| :--- | :--- |
| 2026-08-05 | Implemented Story 2.4: refined `/api/invariants` (envelope, `project_id` filter, field + FK validation, transactional `winston`/`ARCH_DESIGN` audit, HTTP 201) and added `POST /api/sql/execute` with `/api/sql` alias (reader-flag classification, `columns`, `executionTimeMs`, `sql_console` mutation audit, DDL-triggered `MYVIBE.md` regeneration, `SQLite Error:` 400s). Added `test/invariants-sql-api.test.js` (15 tests). Updated the `/api/sql` consumers in `test/story-task-api.test.js` and `src/components/SqlConsoleTab.jsx` for the new envelope, and documented both routes in `README.md`. Full suite: 85/85 green. |
