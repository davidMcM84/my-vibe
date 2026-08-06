---
baseline_commit: NO_VCS
---

# Story 1.1: CLI Initializer & SQLite Database Scaffolder

| Header Property | Details |
| :--- | :--- |
| **Story ID** | `1.1` |
| **Story Key** | `1-1-cli-initializer-sqlite-database-scaffolder` |
| **Epic** | Epic 1: Project Scaffolding & Master Prompt Bridge Engine |
| **Status** | `done` |
| **Assigned Persona** | `@winston` (System Architect) / `@amelia` (Dev) |
| **Target File** | [`1-1-cli-initializer-sqlite-database-scaffolder.md`](file:///D:/Code/Projects/my-vibe/_bmad-output/implementation-artifacts/1-1-cli-initializer-sqlite-database-scaffolder.md) |
| **Created Date** | 2026-08-04 |

## Story

As a developer,
I want to execute `npx myvibe init` in my project directory,
so that `.vibe/project.db` is created with zero external server dependencies and initialized with the canonical 7-table SQLite schema.

## Acceptance Criteria

1. **Given** a project directory without a `.vibe` folder, **When** the user executes `npx myvibe init` (or `npx myvibe init --name "Project Name"` via `bin/myvibe.js`), **Then** `.vibe/project.db` is created within 5 seconds (NFR-1).
2. **And** foreign key constraints (`PRAGMA foreign_keys = ON;`) and WAL mode (`PRAGMA journal_mode = WAL;`) are enabled on the database connection (AD-1).
3. **And** all 7 core tables (`projects`, `sprints`, `epics`, `stories`, `tasks`, `architecture_invariants`, `persona_logs`) are created with proper DDL schemas and foreign key constraints (FR-1, FR-2, AD-1).
4. **And** multi-tenant BMAD support tables (`skill_definitions`, `prd_documents`, `system_context`), navigation configuration table (`headers`), and performance indexes are created ([ARCHITECTURE-SPINE.md](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md)).
5. **And** default initial project and header configuration records are created in the `projects` and `headers` tables upon initialization.

## Tasks / Subtasks

- [x] Task 1: Verify & Enhance CLI `init` command handler in `bin/myvibe.js` (AC: #1, #5)
  - [x] Ensure `npx myvibe init` parses `--name` and `--vision` flags or provides sensible defaults if run bare
  - [x] Generate UUID primary keys for initial `projects`, `headers`, `sprints`, `epics`, and `stories` records
  - [x] Ensure exit status code is 0 and output confirms successful initialization within 5 seconds
- [x] Task 2: Ensure database DDL initialization in `server/db.js` (AC: #2, #3, #4)
  - [x] Verify `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL` are executed immediately on DB open
  - [x] Verify creation of canonical 7 tables (`projects`, `sprints`, `epics`, `stories`, `tasks`, `architecture_invariants`, `persona_logs`)
  - [x] Verify creation of support tables (`skill_definitions`, `prd_documents`, `system_context`, `headers`)
  - [x] Verify performance indexes (`idx_epics_project`, `idx_stories_project`, `idx_headers_project`, etc.)
- [x] Task 3: Test CLI initialization end-to-end (AC: #1, #2, #3, #4, #5)
  - [x] Test execution of `node bin/myvibe.js init --name "Test Project"`
  - [x] Validate database creation at `.vibe/project.db` and query pragma / tables including `headers`

## Dev Notes

### Architecture & System Invariants
- **AD-1 (Single Local SQLite DB)**: All project entity state must be stored in a single local SQLite database located at `.vibe/project.db`.
- **Pragma Directives**: `db.pragma('foreign_keys = ON')` and `db.pragma('journal_mode = WAL')` must run on initialization.
- **Node Driver**: `better-sqlite3` native C++ bindings (^11.8.1).
- **Primary Keys**: UUID v4 strings for primary keys (`id`).
- **Timestamps**: ISO 8601 UTC strings (`CURRENT_TIMESTAMP`).
- **Logging**: All state mutations by CLI or personas must insert audit records into `persona_logs`.

### Source Files to Touch
- [`bin/myvibe.js`](file:///D:/Code/Projects/my-vibe/bin/myvibe.js) (UPDATE): CLI entry point handling `init`, `run`, `status`, and `list-workflows` commands.
- [`server/db.js`](file:///D:/Code/Projects/my-vibe/server/db.js) (UPDATE): DB module creating `.vibe/project.db` and initializing DDL schemas and indexes.

### Existing Implementation Analysis
- `server/db.js` already contains `initDb()` with the 7 core tables, foreign key constraints, WAL mode pragma, support tables, indexes, and initial data seeding.
- `bin/myvibe.js` already handles `init`, `run`, `status`, `workflows`, and `stop` commands.
- Developer agent must inspect existing behavior before making edits to ensure existing interactions are preserved.

### File Structure & Conventions
- `snake_case` for SQLite table and column names (`epic_key`, `user_story_text`, `assigned_persona`, `executed_sql`).
- `camelCase` for JS variables.

### References
- [Architecture Spine](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md#L51-L55)
- [Epics Document](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/epics.md#L100-L114)
- [PRD Document](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/prds/prd-MyVibe-2026-08-03/prd.md)

## Dev Agent Record

### Agent Model Used
Gemini 3.6 Flash (High) — story context engine
Claude Fable 5 (claude-fable-5) — implementation

### Implementation Plan
- Existing `server/db.js` and `bin/myvibe.js` already provided most of the DDL and CLI behavior; work focused on closing gaps against ACs via red-green-refactor with Node's built-in `node:test` runner (no new dependencies).
- Gap fixes: `.vibe/` was resolved from the package directory (`__dirname/..`) instead of the invoking project directory — changed to `process.cwd()` so `npx myvibe init` scaffolds the DB where the user runs it (AC #1, AD-1). All existing npm scripts run from the repo root, so existing interactions are preserved.
- `init` required `--name`; now defaults to the current directory basename when run bare (AC #1). `--project-id` flag (already documented in help) is now actually parsed.
- Primary keys generated by `init` changed from truncated 8-char UUID slices to full UUID v4 strings per the Dev Notes invariant.
- Success output now prints the actual generated `epic_key`/`story_key` instead of hardcoded `EPIC-1`/`STORY-101`.

### Debug Log References
- Pre-existing (out of scope, NOT introduced by this story): `server/index.js` fails `node --check` with "Unexpected end of input" (~line 498) — unclosed brace somewhere in the file; the Express server cannot start. Belongs to Story 2.1 scope; flagged for follow-up.
- Sprint status discrepancy on activation: sprint-status.yaml had this story `done` under key `1-1-cli-initializer-and-sqlite-database-scaffolder` (note extra "and") while the story file was `ready-for-dev` with no tasks checked. Story file treated as authoritative; sprint key updated in place.

### Completion Notes List
- Ultimate story context engine analysis completed. Comprehensive developer guide created for Story 1.1.
- All 7 automated tests pass (`npm test`): bare + named `init` (< 5s, exit 0), cwd-relative `.vibe/project.db` creation, UUID v4 key format, `--project-id` override, `PRAGMA foreign_keys = ON` (including behavioral FK-violation check) and `journal_mode = WAL` on the db.js connection, all 7 core + 4 support tables, all 8 performance indexes, and default project/header seed records (AC #1–#5).
- Regression-checked existing CLI commands (`status`, `list-workflows`, help) against the live repo database — behavior unchanged.
- Live smoke run of `node bin/myvibe.js init --name "Test Project"` in a scratch directory succeeded within ~90ms.

### File List
- `_bmad-output/implementation-artifacts/1-1-cli-initializer-sqlite-database-scaffolder.md` (modified)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (modified)
- `bin/myvibe.js` (modified)
- `server/db.js` (modified)
- `test/cli-init.test.js` (new)
- `package.json` (modified — added `test` script)

## Change Log
- 2026-08-04: Implemented Story 1.1 — cwd-relative `.vibe/project.db` scaffolding, bare-init defaults, `--project-id` parsing, full UUID v4 primary keys, accurate init output; added 7-test e2e suite (`test/cli-init.test.js`) and `npm test` script. Status → review.

### Review Findings
- [x] [Review][Patch] Defer database initialization until required by command (`bin/myvibe.js` & `server/db.js`) [`bin/myvibe.js:13`](file:///D:/Code/Projects/my-vibe/bin/myvibe.js#L13)
- [x] [Review][Patch] Include `project_id` in sample seeded stories [`server/db.js:217`](file:///D:/Code/Projects/my-vibe/server/db.js#L217)
- [x] [Review][Patch] Strict argument parsing for `--name`, `--vision`, `--project-id` [`bin/myvibe.js:129`](file:///D:/Code/Projects/my-vibe/bin/myvibe.js#L129)
- [x] [Review][Patch] Multi-tenant skill lookup matching active project [`bin/myvibe.js:80`](file:///D:/Code/Projects/my-vibe/bin/myvibe.js#L80)
- [x] [Review][Patch] Register test directory teardown hook before setup calls [`test/cli-init.test.js:37`](file:///D:/Code/Projects/my-vibe/test/cli-init.test.js#L37)
- [x] [Review][Patch] Use full UUID v4 primary key in CLI workflow logging [`bin/myvibe.js:114`](file:///D:/Code/Projects/my-vibe/bin/myvibe.js#L114)
- [x] [Review][Defer] Short string primary keys in sample data seeder [`server/db.js:190`](file:///D:/Code/Projects/my-vibe/server/db.js#L190) — deferred, pre-existing sample seed structure
- [x] [Review][Defer] Unsanitized user input string formatting in log messages [`bin/myvibe.js:118`](file:///D:/Code/Projects/my-vibe/bin/myvibe.js#L118) — deferred, cosmetic log formatting
- [x] [Review][Defer] Global UNIQUE constraint on epic_key [`server/db.js:46`](file:///D:/Code/Projects/my-vibe/server/db.js#L46) — deferred, pre-existing schema definition

