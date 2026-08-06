---
baseline_commit: NO_VCS
---

# Story 2.5: Mandatory Persona Audit Trail Logging Service

Status: done

## Story

As a project manager or lead developer,
I want every state mutation executed by an AI persona (@mary, @winston, @amelia, @john, @paige) logged into `persona_logs`,
so that all agent actions, executed SQL queries, and timestamps are auditably tracked across REST APIs and MCP tools.

## Acceptance Criteria

1. **Given** an AI persona (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`) or client executing a project, sprint, epic, story, task, invariant, or raw SQL state mutation over REST API or MCP tool server, **When** the mutation is processed, **Then** a record is automatically inserted into `persona_logs` capturing `id`, `project_id`, `persona_name`, `action_type`, `summary`, `sql_statements_executed`, and `timestamp` (FR-7, AD-6).
2. **And** state mutation database operations and audit log insertions are executed atomically within a single `db.transaction()`, ensuring database integrity and preventing orphaned mutations or audit logs.
3. **And** `GET /api/persona-logs` returns the activity log stream wrapped in the standard response envelope `{ ok: true, data: [...] }` sorted chronologically (`timestamp DESC`) in < 20ms (FR-4, FR-7, NFR-2).
4. **And** `GET /api/persona-logs` supports optional query parameters for filtering (`?project_id=`, `?persona_name=`, `?action_type=`) and limiting query results (`?limit=50`).
5. **And** invalid query parameters (e.g. non-numeric limit) or unhandled route errors return HTTP 400 Bad Request / HTTP 500 Internal Server Error JSON envelopes `{ ok: false, error: message }` without crashing the Express server process.

## Tasks / Subtasks

- [x] Task 1: Audit Trail Logging Helper & Transaction Integrity (`server/index.js`) (AC: #1, #2)
  - [x] Subtask 1.1: Verify and standardize `auditLog(projectId, persona, actionType, summary, sqlExecuted)` in `server/index.js` to ensure consistent column mapping into `persona_logs`.
  - [x] Subtask 1.2: Audit all mutation endpoints (`POST /api/projects`, `PUT /api/projects/:id`, `POST /api/sprints`, `PUT /api/sprints/:id`, `POST /api/epics`, `PUT /api/epics/:id`, `POST /api/stories`, `PUT /api/stories/:id`, `POST /api/tasks`, `PUT /api/tasks/:id`, `POST /api/invariants`, `POST /api/sql`) to confirm atomic execution via `db.transaction()` and mandatory `auditLog()` calls.
  - [x] Subtask 1.3: Ensure fallback persona handles default deterministically to standard personas (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`) when omitted in mutation requests.
- [x] Task 2: Refine Persona Logs REST API (`server/index.js`) (AC: #3, #4, #5)
  - [x] Subtask 2.1: Refine `GET /api/persona-logs` to support query filters (`project_id`, `persona_name`, `action_type`, `limit`) returning sorted log entries in the `{ ok: true, data: [...] }` envelope.
  - [x] Subtask 2.2: Add validation for `limit` parameter (return HTTP 400 Bad Request with `{ ok: false, error }` if limit is non-numeric or negative).
  - [x] Subtask 2.3: Verify route execution completes in < 20ms execution latency for standard queries (NFR-2).
- [x] Task 3: Integration & Persona Audit Verification Test Suite (`test/persona-logs-api.test.js`) (AC: #1, #2, #3, #4, #5)
  - [x] Subtask 3.1: Create `test/persona-logs-api.test.js` testing `GET /api/persona-logs` listing, filtering by `project_id`, `persona_name`, and `action_type`, and limit parameter validation.
  - [x] Subtask 3.2: Verify audit entries are written automatically across entity mutation endpoints (`POST /api/projects`, `PUT /api/stories/:id`, `POST /api/tasks`, `POST /api/invariants`, `POST /api/sql`).
  - [x] Subtask 3.3: Benchmark response execution latency (< 20ms) and confirm full project test suite (`npm test`) remains 100% green.

## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-1 (Single Local SQLite DB)**: Database access via `better-sqlite3` driver on `.vibe/project.db` with `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL`.
- **AD-2 (Express REST API Backend - Port 3001)**: REST API endpoints running on port 3001 with execution latency < 20ms (NFR-2).
- **AD-6 (Mandatory Persona Audit Trail Logging)**: Every state mutation executed by an AI persona (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`) must insert an audit record into `persona_logs` detailing `persona_name`, `action_type`, `summary`, `sql_statements_executed`, `project_id`, and `timestamp`.
- **Consistency Conventions**: JSON envelopes `{ ok: true, data }` for success and `{ ok: false, error }` for errors. SQLite table `persona_logs` schema: `id`, `project_id`, `persona_name`, `action_type`, `summary`, `sql_statements_executed`, `timestamp`.

### Existing Code Analysis & Guardrails

- [`server/db.js`](file:///D:/Code/Projects/my-vibe/server/db.js) (PRESERVE):
  - Table `persona_logs` defined with `id` (TEXT PK), `project_id` (TEXT FK), `persona_name` (TEXT), `action_type` (TEXT), `summary` (TEXT), `sql_statements_executed` (TEXT), `timestamp` (TIMESTAMP DEFAULT CURRENT_TIMESTAMP).
  - Index `idx_persona_logs_project` on `(project_id, timestamp)`.
- [`server/index.js`](file:///D:/Code/Projects/my-vibe/server/index.js) (UPDATE):
  - `auditLog(projectId, persona, actionType, summary, sqlExecuted)` helper writes to `persona_logs`.
  - Update `GET /api/persona-logs` to use `sendOk(res, logs)` envelope format and add optional query filtering (`project_id`, `persona_name`, `action_type`, `limit`).
  - Ensure all entity POST/PUT endpoints (`/api/projects`, `/api/sprints`, `/api/epics`, `/api/stories`, `/api/tasks`, `/api/invariants`, `/api/sql`) use `db.transaction()` so database entity changes and audit log entries commit atomically.
- [`server/mcp.js`](file:///D:/Code/Projects/my-vibe/server/mcp.js) (PRESERVE):
  - MCP stdio tool server includes `vibe_log_persona_action` and `auditSqlMutation()`.

### Project Structure Notes

- `server/db.js` -> Database connection & schema DDL
- `server/index.js` -> Express HTTP REST API
- `server/mcp.js` -> Local SQLite MCP Tool Server
- `test/persona-logs-api.test.js` -> Integration test suite for persona audit log REST APIs

### References

- [Architecture Spine](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md#AD-6)
- [Epics Breakdown](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/epics.md#Story-2.5)
- [Previous Story 2.3](file:///D:/Code/Projects/my-vibe/_bmad-output/implementation-artifacts/2-3-story-and-task-mutation-rest-apis.md)

## Dev Agent Record

### Agent Model Used

Gemini 3.6 Flash (High) — story authoring
Claude Opus 5 (1M context) — implementation

### Debug Log References

- **`ALTER TABLE persona_logs RENAME` through the SQL console answers HTTP 400, not 200.** The renaming statement's own AD-6 audit insert targets `persona_logs`, which no longer exists by the time the audit runs, so the statement fails and (now) rolls back. Confirmed pre-existing — the identical failure reproduced against the untouched route during the red phase. The AC #5 500-path test therefore forces the failure from a second `better-sqlite3` connection to the same database file, which is also a truer model of external schema drift.
- **`VACUUM` / `ATTACH` / `BEGIN` cannot run inside an explicit transaction.** Wrapping every console mutation in `db.transaction()` would have broken them, so `NON_TRANSACTIONAL_SQL` runs that small class of statements bare (`server/index.js:960`). DML — the class AC #2 is actually about — is always wrapped.
- **`CURRENT_TIMESTAMP` resolves only to the second.** Ordering by `timestamp DESC` alone leaves same-second entries tied and effectively unordered, so the listing orders by `timestamp DESC, rowid DESC` to make the stream genuinely newest-first (AC #3).

### Completion Notes List

- Story file created for Story 2.5: Mandatory Persona Audit Trail Logging Service.
- Detailed acceptance criteria, subtasks, architecture invariants, and existing code guardrails.
- **AC #1 — audit coverage (Task 1):** `auditLog()` standardized in `server/index.js:74` — it now normalizes the persona (`@Mary` → `mary`), uppercases `action_type`, and coerces the executed SQL to a string-or-null, so every row lands in `persona_logs` with the same column shape. All twelve enumerated mutation endpoints were audited and verified to call it.
- **AC #1 — persona resolution (Subtask 1.3):** added `STANDARD_PERSONAS`, `normalizePersona()` and `resolvePersona()` (`server/index.js:52-71`). A mutation request may now name the acting persona via `persona` / `persona_name`; anything outside the `@mary`/`@winston`/`@amelia`/`@john`/`@paige` roster falls back deterministically to the endpoint's own default (`john` for projects & sprints, `mary` for epics & stories, `amelia` for tasks, `winston` for invariants, the story's `assigned_persona` for story updates, `sql_console` for the raw SQL console). Existing attribution behaviour is unchanged when no persona is supplied.
- **AC #2 — transaction integrity (Subtask 1.2):** ten of the twelve endpoints already committed their mutation and audit inside one `db.transaction()`. Two gaps were closed: the raw SQL console (`server/index.js:989`) now runs `statement.run()` and its audit insert in a single transaction, and `POST /api/projects/init` (`server/index.js:215`) now commits its five-table scaffold plus audit row as one unit instead of six independent writes. Its hand-rolled `INSERT INTO persona_logs` was replaced with `auditLog()` and its malformed audit SQL text (`INSERT INTO projects (<name>)`) corrected to a real statement.
- **AC #3, #4, #5 — persona logs API (Task 2):** `GET /api/persona-logs` (`server/index.js:888`) now answers the standard `{ ok: true, data }` envelope, supports `?project_id=`, `?persona_name=`, `?action_type=` and `?limit=`, and orders by `timestamp DESC, rowid DESC`. Persona and action filters match case-insensitively and the persona filter accepts `@`-prefixed names. `limit` must be a positive integer (default 50, capped at 500) or the route answers 400; a repeated or non-scalar query parameter is likewise a 400 rather than a silently widened query. Failures answer 500 in the `{ ok: false, error }` envelope without crashing the process.
- **NFR-2:** listing and filtered-listing latency benchmarked at < 20ms (best-of-5 sampling, matching the Story 2.4 harness).
- **Task 3:** `test/persona-logs-api.test.js` adds 18 tests across five suites, covering audit coverage on every mutation endpoint, persona attribution and override/fallback, atomic rollback (proved with a trigger that aborts the audit insert and asserts the entity mutation rolls back with it), listing/ordering, all four query filters, and the 400/500 error envelopes.
- **Full regression suite green:** `npm test` → 103 tests, 103 pass, 0 fail.
- **Not changed (out of story scope):** `README.md:214` still documents `GET /api/persona-logs` without the new query parameters, and `server/mcp.js` was left untouched per its PRESERVE guardrail.

### File List

- `_bmad-output/implementation-artifacts/2-5-mandatory-persona-audit-trail-logging-service.md` (UPDATE)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE)
- `server/index.js` (UPDATE)
- `test/persona-logs-api.test.js` (NEW)

## Change Log

| Date | Change |
| --- | --- |
| 2026-08-05 | Standardized `auditLog()` column mapping and added deterministic persona resolution across all mutation endpoints (AC #1). |
| 2026-08-05 | Closed the two remaining atomicity gaps — raw SQL console and `POST /api/projects/init` now commit mutation + audit in one `db.transaction()` (AC #2). |
| 2026-08-05 | Rebuilt `GET /api/persona-logs` with the standard envelope, `project_id` / `persona_name` / `action_type` / `limit` filters, tie-broken newest-first ordering, and 400/500 error envelopes (AC #3, #4, #5). |
| 2026-08-05 | Added `test/persona-logs-api.test.js` — 18 integration tests; full suite 103/103 green. |

### Review Findings

- [x] [Review][Patch] Fix audit bypass in SQL console when database has zero projects [`server/index.js`:951]
- [x] [Review][Patch] Standardize audit log ID generation to full UUID to prevent collision risk [`server/index.js`:79]
- [x] [Review][Patch] Add missing integration test for POST /api/projects/init persona audit trail [`test/persona-logs-api.test.js`:165]
- [x] [Review][Defer] Inconsistent SQL string escaping in pseudo-SQL audit log summary strings [`server/index.js`:374] — deferred, pre-existing
- [x] [Review][Defer] Pre-existing SQL index optimization on LOWER(persona_name) in GET /api/persona-logs [`server/index.js`:882] — deferred, pre-existing

