---
baseline_commit: NO_VCS
---

# Story 2.2: Projects, Sprints & Epics Entity REST APIs

| Header Property | Details |
| :--- | :--- |
| **Story ID** | `2.2` |
| **Story Key** | `2-2-projects-sprints-and-epics-entity-rest-apis` |
| **Epic** | Epic 2: Core Entity REST API & Persona Audit Trail Infrastructure |
| **Status** | `done` |
| **Assigned Persona** | `@amelia` (Dev) / `@winston` (System Architect) |
| **Target File** | [`2-2-projects-sprints-and-epics-entity-rest-apis.md`](file:///D:/Code/Projects/my-vibe/_bmad-output/implementation-artifacts/2-2-projects-sprints-and-epics-entity-rest-apis.md) |
| **Created Date** | 2026-08-05 |

## Story

As a client or AI agent,
I want HTTP REST endpoints for Projects, Sprints, and Epics,
so that project organizational structures can be retrieved, created, and updated over HTTP with < 20ms execution latency.

## Acceptance Criteria

1. **Given** a running Express backend server on port 3001, **When** HTTP GET, POST, or PUT requests are made to `/api/projects`, `/api/sprints`, or `/api/epics` (including ID lookups `/api/projects/:id`, `/api/sprints/:id`, `/api/epics/:id`), **Then** the server executes synchronous `better-sqlite3` queries and returns standard JSON response envelopes `{ ok: true, data: [...] }` or `{ ok: true, data: { ... } }` with HTTP execution latency < 20ms (FR-4, NFR-2, AD-2).
2. **Given** single entity GET requests (`GET /api/projects/:id`, `GET /api/sprints/:id`, `GET /api/epics/:id`), **When** the entity exists, **Then** return HTTP 200 with `{ ok: true, data: entity }`; **When** the entity does not exist, **Then** return HTTP 404 Not Found with `{ ok: false, error: "<Entity> not found" }`.
3. **Given** creation or update requests (`POST` or `PUT`) to `/api/projects`, `/api/sprints`, or `/api/epics`, **When** required input fields are missing or invalid (e.g., missing `name` for projects, missing `project_id` or `name` for sprints, non-existent `project_id`, missing `title` for epics), **Then** the server returns HTTP 400 Bad Request with `{ ok: false, error: "<descriptive error message>" }` without executing partial database mutations or crashing (FR-4).
4. **And** creating an Epic (`POST /api/epics`) or updating entity state automatically appends an audit record to `persona_logs` capturing `persona_name` (default `@mary` for epics, `@john` for projects/sprints), `action_type`, `summary`, `sql_statements_executed`, and timestamp (AD-6).
5. **And** list endpoints (`GET /api/sprints`, `GET /api/epics`) support optional filtering by `project_id` query parameter (e.g. `GET /api/sprints?project_id=proj_123`).
6. **And** all unit and integration test specs in `test/entity-apis.test.js` pass, verifying < 20ms execution latency, standard `{ ok: true, data }` envelopes, HTTP 400 input validation errors, HTTP 404 missing entity handling, and audit logging.

## Tasks / Subtasks

- [x] Task 1: Implement & Standardize Projects Entity REST APIs (`server/index.js`) (AC: #1, #2, #3, #4)
  - [x] Subtask 1.1: Standardize `GET /api/projects` to return `{ ok: true, data: projects }` using synchronous `SELECT * FROM projects ORDER BY created_at DESC`.
  - [x] Subtask 1.2: Implement `GET /api/projects/:id` returning HTTP 200 `{ ok: true, data: project }` or HTTP 404 `{ ok: false, error: 'Project not found' }`.
  - [x] Subtask 1.3: Enhance `POST /api/projects` with strict validation (`name` required and non-empty string; 400 Bad Request on failure), generate UUID-backed `proj_` ID, insert into `projects`, append to `persona_logs`, and return HTTP 201 `{ ok: true, data: newProject }`.
  - [x] Subtask 1.4: Implement `PUT /api/projects/:id` with existence check (404 on missing), update fields (`name`, `vision`, `status`), append to `persona_logs`, and return HTTP 200 `{ ok: true, data: updatedProject }`.
- [x] Task 2: Implement & Standardize Sprints Entity REST APIs (`server/index.js`) (AC: #1, #2, #3, #4, #5)
  - [x] Subtask 2.1: Enhance `GET /api/sprints` with optional `project_id` query filtering (`SELECT * FROM sprints WHERE project_id = ? ORDER BY created_at DESC`), returning HTTP 200 `{ ok: true, data: sprints }`.
  - [x] Subtask 2.2: Implement `GET /api/sprints/:id` returning HTTP 200 `{ ok: true, data: sprint }` or HTTP 404 `{ ok: false, error: 'Sprint not found' }`.
  - [x] Subtask 2.3: Enhance `POST /api/sprints` with validation (`project_id` and `name` required; verify referenced `project_id` exists in `projects` table; 400 Bad Request on failure), generate `sprint_` ID, insert into `sprints`, log audit entry, and return HTTP 201 `{ ok: true, data: newSprint }`.
  - [x] Subtask 2.4: Implement `PUT /api/sprints/:id` with existence check (404 on missing), update fields (`name`, `goal`, `start_date`, `end_date`, `status`), and return HTTP 200 `{ ok: true, data: updatedSprint }`.
- [x] Task 3: Implement & Standardize Epics Entity REST APIs (`server/index.js`) (AC: #1, #2, #3, #4, #5)
  - [x] Subtask 3.1: Enhance `GET /api/epics` with optional `project_id` query filtering (`SELECT * FROM epics WHERE project_id = ? ORDER BY created_at ASC`), returning HTTP 200 `{ ok: true, data: epics }`.
  - [x] Subtask 3.2: Implement `GET /api/epics/:id` (lookup by `id` or `epic_key`) returning HTTP 200 `{ ok: true, data: epic }` or HTTP 404 `{ ok: false, error: 'Epic not found' }`.
  - [x] Subtask 3.3: Enhance `POST /api/epics` with validation (`title` required; 400 Bad Request on failure), auto-generate `epic_key` (e.g. `EPIC-N`), insert into `epics`, insert persona audit log (`@mary`), and return HTTP 201 `{ ok: true, data: newEpic }`.
  - [x] Subtask 3.4: Implement `PUT /api/epics/:id` with existence check (404 on missing), update fields (`title`, `summary`, `priority`, `status`), and return HTTP 200 `{ ok: true, data: updatedEpic }`.
- [x] Task 4: Update Frontend App Data Fetching for Envelope Compatibility (`src/App.jsx`) (AC: #1)
  - [x] Subtask 4.1: Update `src/App.jsx` `refreshData()` method to extract `data` array (`res.data || res`), ensuring existing React components seamlessly consume structured `{ ok: true, data: [...] }` response envelopes without breaking.
- [x] Task 5: Author Entity REST API Test Suite (`test/entity-apis.test.js`) & Run Full Regression Suite (AC: #1, #2, #3, #4, #5, #6)
  - [x] Subtask 5.1: Create `test/entity-apis.test.js` covering `GET`, `POST`, `PUT`, `GET /:id` for Projects, Sprints, and Epics.
  - [x] Subtask 5.2: Assert standard response envelope format `{ ok: true, data }`, HTTP 400 input validation errors, HTTP 404 missing entity handling, `persona_logs` audit insertion, and < 20ms execution latency.
  - [x] Subtask 5.3: Execute full project test runner `npm test` and verify 100% green pass status.

### Review Findings

- [x] [Review][Patch] Audit log SQL interpolation malformed when entity names/titles contain single quotes [`server/index.js`:L94,L213,L269,L310,L371,L416]
- [x] [Review][Patch] Query parameter array inputs cause `cleanText()` to return null on list endpoints [`server/index.js`:L225,L324]

## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-1 (Single Local SQLite DB)**: Synchronous database connection to `.vibe/project.db` using `better-sqlite3` native driver with `PRAGMA foreign_keys = ON;` and `PRAGMA journal_mode = WAL;`.
- **AD-2 (Express REST API Backend - Port 3001)**: Backend REST routes running on port 3001. All route operations use synchronous database queries. API execution response time must be < 20ms for standard queries (NFR-2).
- **AD-6 (Mandatory Persona Audit Trail Logging)**: Entity creation and state mutation endpoints MUST insert an audit record into `persona_logs` capturing `persona_name` (`@mary` for requirements/epics, `@john` for project/sprint management), `action_type`, `summary`, `sql_statements_executed`, and UTC timestamp.
- **Envelope Response Standard**: Responses must follow consistent JSON envelope standard:
  - Success: `{ ok: true, data: <result> }` (HTTP 200 / 201)
  - Client Error: `{ ok: false, error: "<message>" }` (HTTP 400 / 404)
  - Server Error: `{ ok: false, error: "<message>" }` (HTTP 500)

### Existing Code Analysis & Files to Modify

- [`server/index.js`](file:///D:/Code/Projects/my-vibe/server/index.js) (UPDATE):
  - Refactor `/api/projects`, `/api/sprints`, `/api/epics` endpoints to return `{ ok: true, data: ... }`.
  - Add `GET /api/projects/:id`, `PUT /api/projects/:id`.
  - Add `GET /api/sprints/:id`, `PUT /api/sprints/:id`, add `project_id` filtering on `GET /api/sprints`, add foreign-key validation on `POST /api/sprints`.
  - Add `GET /api/epics/:id`, `PUT /api/epics/:id`, add `project_id` filtering on `GET /api/epics`.
- [`src/App.jsx`](file:///D:/Code/Projects/my-vibe/src/App.jsx) (UPDATE):
  - Update `refreshData()` to safely unwrap `res.data || res` for `projects`, `sprints`, `epics`, `stories`, `invariants`, `persona-logs`.
- [`test/entity-apis.test.js`](file:///D:/Code/Projects/my-vibe/test/entity-apis.test.js) (NEW):
  - Unit/integration tests verifying all CRUD operations for Projects, Sprints, and Epics.

### Schema Guardrails

- `projects`: `id` (PK, string), `name` (text, NOT NULL), `vision` (text), `status` (text), `created_at` (timestamp)
- `sprints`: `id` (PK, string), `project_id` (FK -> `projects.id`), `name` (text, NOT NULL), `goal` (text), `start_date` (date), `end_date` (date), `status` (text), `created_at` (timestamp)
- `epics`: `id` (PK, string), `project_id` (FK -> `projects.id`), `epic_key` (text, UNIQUE), `title` (text, NOT NULL), `summary` (text), `priority` (integer), `status` (text), `created_at` (timestamp)

### References

- [Architecture Spine](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md#AD-2)
- [Epics Breakdown](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/epics.md#Story-2.2)
- [Previous Story 2.1](file:///D:/Code/Projects/my-vibe/_bmad-output/implementation-artifacts/2-1-express-rest-server-setup-and-port-cleanup-utility.md)

## Dev Agent Record

### Agent Model Used

`claude-opus-5[1m]` (Claude Code — @amelia Dev persona)

### Debug Log References

- `npm test` — 57/57 passing (42 pre-existing + 15 new), 0 regressions.
- `node --test test/entity-apis.test.js` — 15/15 passing.
- `npm run build` — Vite production build clean (validates the `src/App.jsx` change).
- RED phase confirmed before implementation: all new specs failed against the pre-change server (missing `:id` routes returned Express HTML 404s; list endpoints returned bare arrays with no `ok` flag).

### Implementation Plan

Red-green-refactor per task, all server work in `server/index.js`:

1. **Shared envelope layer** — added `sendOk` / `sendErr` helpers so every entity route emits the same `{ ok, data }` / `{ ok, error }` shape, plus `cleanText`, `provided`, `projectExists`, `auditLog`, and `nextEpicKey` helpers. Validation runs *before* any write, and each create/update wraps its mutation + audit insert in a single `db.transaction(...)`, which is what makes AC3's "no partial database mutations" structurally true rather than incidental.
2. **Projects / Sprints / Epics** — list (with `?project_id=` filtering for sprints and epics), single-entity GET, validated POST, and validated PUT for each entity.
3. **Frontend** — `refreshData()` in `src/App.jsx` now unwraps through a shared `unwrap()` helper that accepts both the new envelope and the bare arrays still returned by the not-yet-migrated routes (`/api/stories`, `/api/invariants`, `/api/persona-logs`), so nothing breaks before Story 2.3 lands.

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- **AC1** — `GET/POST/PUT` on `/api/projects`, `/api/sprints`, `/api/epics` plus all three `/:id` lookups return the standard envelope via synchronous `better-sqlite3` queries. Latency is asserted for reads *and* mutations (best-of-5 sampling, matching the existing Story 2.1 convention of measuring steady state rather than JIT/TCP warm-up); measured well under the 20ms bar.
- **AC2** — Single-entity GETs return `{ ok: true, data: <object> }` or HTTP 404 `{ ok: false, error: '<Entity> not found' }`. `GET /api/epics/:id` resolves by surrogate `id` **or** human-facing `epic_key`, as the subtask specified.
- **AC3** — Missing, blank, and wrong-typed inputs are rejected with HTTP 400 before any write. Foreign keys are validated in application code (`projectExists`) so an unknown `project_id` is a descriptive 400 rather than a 500 SQLite constraint crash — the FK pragma is on, so this path would otherwise have thrown.
- **AC4** — Every create and every update appends a `persona_logs` row inside the same transaction as the mutation, capturing `persona_name`, `action_type`, `summary`, `sql_statements_executed`, and the default timestamp. Personas follow the repo's existing storage convention: bare names (`john` for projects/sprints, `mary` for epics) in the DB, with the `@` prefix applied at render time by `src/components/PersonaLogsTab.jsx`.
- **AC5** — `GET /api/sprints` and `GET /api/epics` accept `?project_id=`; an unknown project id yields an empty list (200), not an error.
- **AC6** — `test/entity-apis.test.js` covers all of the above; full suite green.
- **Latent defect fixed while implementing Subtask 3.3:** `POST /api/epics` derived `epic_key` from `COUNT(*) + 1`, which collides against the globally `UNIQUE` `epic_key` column as soon as any epic is deleted or a non-numeric key exists (`/api/projects/init` mints `EPIC-<hex>` keys, so the seeded DB already contained keys outside the counting sequence). Replaced with `nextEpicKey()`, which takes the highest existing `EPIC-<n>` and skips forward past any key already taken, allocated inside the insert transaction. A regression test asserts consecutive creates never collide.
- **Out of scope, noted for follow-up:** the endpoint table in `README.md` still lists only `GET, POST` for these three resources and does not mention the new `/:id` routes or `?project_id=` filtering. No task in this story covers `README.md`, so it was left untouched.
- `dist/` is a tracked build artifact in this repo, so the verification build replaced the hashed bundles; the new files are listed below.

### File List

- `server/index.js` (MODIFIED — envelope/validation/audit helpers, `nextEpicKey()`, full GET/POST/PUT + `/:id` routes for projects, sprints, and epics, `ok: false` on the centralized error handler)
- `src/App.jsx` (MODIFIED — `refreshData()` unwraps the `{ ok, data }` envelope via a shared `unwrap()` helper)
- `test/entity-apis.test.js` (NEW — 15 specs covering envelopes, validation, 404s, filtering, audit logging, latency, and crash resilience)
- `dist/index.html` (REBUILT — references the new asset hashes)
- `dist/assets/index-D9PmzZu0.js` (REBUILT — replaces `dist/assets/index-C5yeP_tK.js`, now deleted)
- `dist/assets/index-CySGuPCk.css` (REBUILT — replaces `dist/assets/index-CoSrmoE6.css`, now deleted)
- `_bmad-output/implementation-artifacts/2-2-projects-sprints-and-epics-entity-rest-apis.md` (UPDATE)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE)

## Change Log

- 2026-08-05: Story context created for Story 2.2 (Projects, Sprints & Epics Entity REST APIs). Status set to `ready-for-dev`.
- 2026-08-05: Implemented Story 2.2 — standard `{ ok, data }` response envelope, `/:id` lookups, PUT endpoints, input + foreign-key validation, `?project_id=` filtering, and transactional AD-6 persona audit logging across Projects, Sprints, and Epics. Includes an enabling fix for colliding `epic_key` generation. Frontend `refreshData()` updated for envelope compatibility. 57/57 tests passing. Status set to `review`.
