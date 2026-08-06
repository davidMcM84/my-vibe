---
baseline_commit: NO_VCS
---

# Story 2.3: Story & Task Mutation REST APIs

Status: done

## Story

As a developer or AI agent persona,
I want REST API endpoints to fetch, create, and update Stories and Tasks,
so that work item status transitions (`BACKLOG`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`) and task updates can be executed deterministically with mandatory persona audit tracking.

## Acceptance Criteria

1. **Given** active stories in `.vibe/project.db`, **When** a `PUT` request is sent to `/api/stories/:id` with updated `status`, `assigned_persona`, `title`, `user_story_text`, or `acceptance_criteria`, **Then** the story record is updated synchronously via SQLite `UPDATE` and the endpoint returns the updated story JSON in < 20ms (FR-4, NFR-2).
2. **And** when a `PUT` request is sent to `/api/stories/:id` or `/api/tasks/:id` for a non-existent ID, the server returns HTTP 404 Not Found with JSON payload `{ error: "Story not found" }` or `{ error: "Task not found" }`.
3. **And** when `POST` or `PUT` requests omit required fields or provide invalid payload data, the server returns HTTP 400 Bad Request with descriptive JSON error details `{ error: message }` without crashing the server process.
4. **And** **Given** active tasks in `.vibe/project.db`, **When** a `POST` request is sent to `/api/tasks` or a `PUT` request is sent to `/api/tasks/:id`, **Then** the task record is created/updated synchronously, updating `status` (`PENDING`, `IN_PROGRESS`, `COMPLETED`), `dev_notes`, and `updated_at` in < 20ms (FR-4, NFR-2).
5. **And** `GET /api/stories` returns all stories joined with epic metadata (`epic_key`, `epic_title`), and `GET /api/stories/:storyId/tasks` returns all tasks assigned to that story ordered by `task_order ASC`.
6. **And** every story state update (`PUT /api/stories/:id`) and task mutation (`POST /api/tasks`, `PUT /api/tasks/:id`) inserts an audit record into `persona_logs` capturing `persona_name`, `action_type`, `summary`, `executed_sql`, and `project_id` (AD-6, FR-7).

## Tasks / Subtasks

- [x] Task 1: Refine Story REST API Endpoints (`server/index.js`) (AC: #1, #2, #3, #5, #6)
  - [x] Subtask 1.1: Verify `GET /api/stories` returns stories joined with `epics` metadata (`epic_key`, `epic_title`).
  - [x] Subtask 1.2: Validate input fields in `POST /api/stories` (`title`, `epic_id`, `user_story_text`, `acceptance_criteria`); return HTTP 400 if required fields are missing.
  - [x] Subtask 1.3: Refine `PUT /api/stories/:id` to handle non-existent story IDs (return 404), execute synchronous SQL update, write audit log to `persona_logs`, and return updated story JSON within < 20ms.
- [x] Task 2: Refine Task REST API Endpoints (`server/index.js`) (AC: #2, #3, #4, #5, #6)
  - [x] Subtask 2.1: Verify `GET /api/stories/:storyId/tasks` returns ordered task items for the given story ID.
  - [x] Subtask 2.2: Refine `POST /api/tasks` to validate required fields (`story_id`, `description`), compute `task_order`, insert task record, log persona audit entry to `persona_logs`, and return HTTP 201 Created.
  - [x] Subtask 2.3: Refine `PUT /api/tasks/:id` to check for non-existent task IDs (return 404), update `status` (`PENDING`, `IN_PROGRESS`, `COMPLETED`), `dev_notes`, and `updated_at`, record persona log audit entry, and return updated task JSON.
- [x] Task 3: Automated Server & API Integration Test Suite (`test/story-task-api.test.js`) (AC: #1, #2, #3, #4, #5, #6)
  - [x] Subtask 3.1: Create `test/story-task-api.test.js` to test story creation, retrieval, status mutations, 404 non-existent handling, and 400 validation errors.
  - [x] Subtask 3.2: Add test specs for task creation, task listing by story, task status mutations, and 404/400 handling.
  - [x] Subtask 3.3: Verify `persona_logs` entries are created for both story and task mutations.
  - [x] Subtask 3.4: Verify response execution latency (< 20ms) and confirm full project test suite (`npm test`) remains green.

## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-1 (Single Local SQLite DB)**: Synchronous database connection to `.vibe/project.db` with `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL`.
- **AD-2 (Express REST API Backend - Port 3001)**: Backend services run via Express on port 3001. All database access uses synchronous native calls via `better-sqlite3` (`server/db.js`). API response time must remain < 20ms for standard queries (NFR-2).
- **AD-6 (Mandatory Persona Audit Trail Logging)**: Every story or task state mutation executed by an AI persona (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`) must insert an audit record into `persona_logs` detailing `persona_name`, `action_type`, `summary`, `executed_sql`, and `project_id`.
- **Consistency Conventions**: JSON envelopes and standard HTTP status codes: 200 OK for successful reads/updates, 201 Created for inserts, 400 Bad Request for validation errors, 404 Not Found for missing entities, 500 Internal Server Error for unhandled runtime errors.

### Existing Code Analysis & Guardrails

- [`server/index.js`](file:///D:/Code/Projects/my-vibe/server/index.js) (UPDATE):
  - `GET /api/stories`: Currently performs `SELECT s.*, e.epic_key, e.title as epic_title FROM stories s LEFT JOIN epics e ON s.epic_id = e.id`. Keep and verify.
  - `POST /api/stories`: Needs required field checks (`epic_id`, `title`, `user_story_text`, `acceptance_criteria`). Return 400 if missing.
  - `PUT /api/stories/:id`: Checks existing story; returns 404 if not found. Updates fields and logs persona action to `persona_logs`. Ensure fast execution < 20ms.
  - `GET /api/stories/:storyId/tasks`: Returns tasks ordered by `task_order ASC`.
  - `POST /api/tasks`: Add validation for `story_id` and `description` (return 400 if missing). Add missing audit logging to `persona_logs` for task creation.
  - `PUT /api/tasks/:id`: Check if task exists; return 404 if not found. Update status, dev_notes, updated_at. Add persona audit log entry to `persona_logs`.
- [`server/db.js`](file:///D:/Code/Projects/my-vibe/server/db.js) (PRESERVE): Relational tables `stories`, `tasks`, and `persona_logs` pre-exist. Foreign keys are ON.

### Project Structure Notes

- Alignment with unified project structure:
  - [`server/db.js`](file:///D:/Code/Projects/my-vibe/server/db.js) -> Database instantiation & DDL schema
  - [`server/index.js`](file:///D:/Code/Projects/my-vibe/server/index.js) -> Express HTTP REST API
  - `test/story-task-api.test.js` -> Integration test suite for story and task REST API endpoints

### References

- [Architecture Spine](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md#AD-2)
- [Epics Breakdown](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/epics.md#Story-2.3)
- [Previous Story 2.1](file:///D:/Code/Projects/my-vibe/_bmad-output/implementation-artifacts/2-1-express-rest-server-setup-and-port-cleanup-utility.md)

## Dev Agent Record

### Agent Model Used

Gemini 3.6 Flash (High)

### Debug Log References

- `node --test test/story-task-api.test.js` — 13/13 passing.
- `npm test` — 70/70 passing (0 regressions; suite was 62 before this story).

### Completion Notes List

- Story file created for Story 2.3: Story & Task Mutation REST APIs.
- Outlined explicit BDD acceptance criteria, subtasks, architecture compliance rules, and source code guardrails.

**Implementation (Tasks 1–3):**

- **Response envelope:** stories and tasks now answer with the same `{ ok: true, data }` / `{ ok: false, error }` envelope the entity APIs adopted in Story 2.2, per the Dev Notes "Consistency Conventions". AC #2/#3 name the payloads `{ error: "Story not found" }` / `{ error: "Task not found" }` / `{ error: message }` — those exact `error` values are present, with `ok: false` alongside them. The client's `unwrap` helper in `src/App.jsx` already tolerates both shapes, so the dashboard needed no change.
- **`GET /api/stories`** keeps its `LEFT JOIN epics` and now returns `epic_key` / `epic_title` inside the envelope (AC #5).
- **`POST /api/stories`** validates `epic_id`, `title`, `user_story_text`, `acceptance_criteria` and rejects blanks/non-strings with 400 (AC #3). Foreign keys (`epic_id`, `sprint_id`) are checked in application code so a bad reference is a 400 rather than a 500 FK crash. `story_key` allocation moved from the collision-prone `COUNT(*)+1` to a `MAX(STORY-<n>)+1` scan inside the insert transaction (same pattern as `nextEpicKey`). Newly created stories now inherit `project_id` from their epic — previously left NULL — and default into the project's ACTIVE sprint instead of the hardcoded `sprint_01`.
- **`PUT /api/stories/:id`** returns 404 for unknown ids, validates `status` against `BACKLOG | IN_PROGRESS | IN_REVIEW | DONE` (AC #1), rejects blank values for the NOT NULL text columns, preserves omitted fields, and keeps `story_key` / `epic_id` immutable.
- **`GET /api/stories/:storyId/tasks`** returns tasks ordered by `task_order ASC` in the envelope; an unknown story lists `[]` rather than 404-ing, matching the filter convention from Story 2.2 (AC #5).
- **`POST /api/tasks`** validates `story_id` + `description`, verifies the parent story exists (400, not a 500), and computes `task_order` as `MAX+1` so deleting a middle task cannot reuse an order. Returns 201 (AC #4).
- **`PUT /api/tasks/:id`** now checks for a missing task and returns 404 — previously a mutation against an unknown id silently succeeded and returned `undefined`. Validates `status` against `PENDING | IN_PROGRESS | COMPLETED`, and a status-only update no longer wipes `dev_notes` (the old code coerced an absent `dev_notes` to `''`).
- **AD-6 audit trail (AC #6):** `POST /api/tasks` and `PUT /api/tasks/:id` had no `persona_logs` write at all; both now audit as `@amelia`. Story mutations audit as `@mary` (create) and the assigned persona (update). Every audit `project_id` is resolved from the real owning project (story → epic fallback for legacy rows with a NULL `project_id`) instead of the hardcoded `'proj_myvibe'`. Each mutation shares one transaction with its audit write, so a failure can never leave a half-written record, and rejected requests write nothing.
- **Test suite** (`test/story-task-api.test.js`, 13 tests): story CRUD + all four status transitions, task CRUD + all three status transitions, 404/400 handling on both, exhaustive `persona_logs` field verification, `< 20ms` best-of-N latency for every mutation, and a resilience test proving malformed input (including unparseable JSON) never kills the process. Audit assertions read `persona_logs` through `/api/sql` scoped to one project, because `/api/persona-logs` is capped at 50 rows and `CURRENT_TIMESTAMP` has 1-second resolution — ordering ties made the listing unreliable for exact-count checks.

### File List

- `_bmad-output/implementation-artifacts/2-3-story-and-task-mutation-rest-apis.md` (NEW)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE)
- `server/index.js` (UPDATE)
- `test/story-task-api.test.js` (NEW)

## Change Log

| Date | Change |
| --- | --- |
| 2026-08-05 | Story 2.3 implemented: story & task REST endpoints hardened with envelope responses, 400/404 handling, status-vocabulary validation, transactional AD-6 persona audit logging for all four mutation routes, and a 13-test integration suite. `npm test`: 70/70 green. |

### Review Findings

- [x] [Review][Patch] Inaccurate audit `executed_sql` and `summary` in `PUT /api/stories/:id` [`server/index.js:605-608`]
- [x] [Review][Patch] Inaccurate audit `executed_sql` and `summary` in `PUT /api/tasks/:id` [`server/index.js:711-713`]
- [x] [Review][Patch] Incomplete audit `executed_sql` in `POST /api/tasks` [`server/index.js:663-665`]
- [x] [Review][Patch] `PUT /api/tasks/:id` with `{ dev_notes: null }` wipes existing task notes [`server/index.js:694-696`]
- [x] [Review][Patch] `POST /api/stories` ignores explicit `sprint_id: null` and assigns active sprint [`server/index.js:519-533`]
- [x] [Review][Patch] `POST /api/stories` allows `sprint_id` from a different project [`server/index.js:522-524`]
- [x] [Review][Patch] Hardcoded `storyProjectId` fallback to `'proj_myvibe'` risks FK 500 crash [`server/index.js:100-104`]
- [x] [Review][Patch] Non-atomic validation and state checks outside transaction [`server/index.js:506-549`]
- [x] [Review][Defer] `GET /api/stories` ignores `?project_id=` and `?sprint_id=` params [`server/index.js:483-497`] — deferred, pre-existing endpoint listing behavior
- [x] [Review][Defer] Missing payload character length bounds [`server/index.js:509-516`] — deferred, pre-existing input validation scope
- [x] [Review][Defer] Response envelope deviation `{ ok: false, error }` vs raw `{ error }` [`server/index.js:18-19`] — deferred, documented design convention in dev notes
- [x] [Review][Defer] Test helper raw SQL string interpolation [`test/story-task-api.test.js:89`] — deferred, test utility helper scope

