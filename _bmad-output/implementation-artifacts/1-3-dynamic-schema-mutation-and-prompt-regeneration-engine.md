---
baseline_commit: NO_VCS
---

# Story 1.3: Dynamic Schema Mutation & Prompt Regeneration Engine

Status: done

## Story

As a developer or AI agent,
I want `MYVIBE.md` to automatically re-generate whenever schema migrations or structural updates occur on `.vibe/project.db`,
so that the master prompt bridge never suffers DDL schema drift from the actual database state.

## Acceptance Criteria

1. **Automatic Prompt Regeneration Trigger**: Whenever `initDb()`, a DDL schema migration, or a structural database table update occurs, the system automatically triggers a full dynamic re-rendering of `MYVIBE.md` at the project root (`MYVIBE.md`). (FR-3, AD-3)
2. **Dynamic DDL Extraction**: The DDL section of `MYVIBE.md` is dynamically constructed by querying actual table definitions, columns, and constraints directly from SQLite (`sqlite_schema` / `sqlite_master` or `PRAGMA table_info`), ensuring 100% reflection of the live database schema without manual string template maintenance.
3. **Encapsulated Generator Module**: A dedicated generator module (`server/prompt-generator.js`) exports `generateMasterPrompt(db, outputPath)` to generate `MYVIBE.md` cleanly, incorporating a structured **Header Metadata Table** at the top (displaying Project Name, Vision, Database File, WAL mode status, Foreign Keys status, Active Sprint, Table count, and Last Regenerated Timestamp), mandatory execution rules, dynamic DDL schema references, persona prompt hooks (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`), and active project metrics.
4. **CLI & Express Server Integration**: Both CLI operations (`bin/myvibe.js`) and Express server startup (`server/db.js` / `server/index.js`) call `generateMasterPrompt()` upon initialization and schema migrations.
5. **Validation & Verification**: The regenerated `MYVIBE.md` contains an accurate top-level Header Metadata Table, accurate character counts, updated timestamp/metadata, valid Markdown formatting, and explicit SQL state mutation directives.

## Tasks / Subtasks

- [x] Task 1: Create Master Prompt Generator Module (`server/prompt-generator.js`) (AC: #2, #3)
  - [x] Implement `extractLiveDDL(db)` helper to query `sqlite_schema` for all `CREATE TABLE` and `CREATE INDEX` SQL statements in `.vibe/project.db`.
  - [x] Implement `buildHeaderTable(db)` helper to render a Markdown metadata table at the top of `MYVIBE.md` detailing Project Name, Vision, DB File, Journal Mode, Foreign Keys status, Active Sprint, Table Count, and Generation Timestamp.
  - [x] Implement `generateMasterPrompt(db, outputPath)` to assemble the Header Metadata Table, mandatory AI execution directives, dynamic SQLite DDL reference, persona prompt handles (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`), and state mutation directives.
  - [x] Write generated markdown content synchronously to `MYVIBE.md` at project root with UTF-8 encoding.
- [x] Task 2: Integrate Prompt Regeneration into `server/db.js` & `initDb()` (AC: #1, #4)
  - [x] Import `generateMasterPrompt` into `server/db.js`.
  - [x] Invoke `generateMasterPrompt(db)` at the end of `initDb()` after table creation and dynamic migrations complete.
  - [x] Expose `regeneratePromptBridge(db)` helper function on the database module for explicit trigger calls.
- [x] Task 3: Hook Schema Mutation & DDL REST Endpoints to Regeneration Engine (AC: #1, #4)
  - [x] Ensure any DDL execution or schema mutation in `server/index.js` (e.g. `/api/sql`, `/api/projects/init`) invokes `generateMasterPrompt(db)` when structural changes (`CREATE`, `ALTER`, `DROP`) occur.
  - [x] Update `/api/myvibe-md` endpoint in `server/index.js` to ensure the rendered content reflects the latest state.
- [x] Task 4: CLI Integration in `bin/myvibe.js` (AC: #4)
  - [x] Ensure `myvibe init` command outputs confirmation that `MYVIBE.md` has been dynamically generated from SQLite DDL.
- [x] Task 5: Automated Testing & Verification (AC: #1, #2, #5)
  - [x] Create test script `scripts/test-prompt-regeneration.js` verifying that adding/modifying a SQLite table automatically updates `MYVIBE.md` with the new schema DDL.

### Review Findings

- [x] [Review][Patch] `isDDL()` comment, whitespace, and multiline regex gap [`server/prompt-generator.js:30`]
- [x] [Review][Patch] `extractLiveDDL()` `IF NOT EXISTS` regex duplication & leading-whitespace bug [`server/prompt-generator.js:22`]
- [x] [Review][Patch] Non-atomic synchronous file writing to `MYVIBE.md` [`server/prompt-generator.js:211`]
- [x] [Review][Patch] SQL Console `isSelect` classifier missing `WITH` (CTE) and `EXPLAIN` [`server/index.js:360`]
- [x] [Review][Defer] Multi-project `ORDER BY rowid DESC` project selection [`server/prompt-generator.js:48`] — deferred, pre-existing
- [x] [Review][Defer] 4-char hex key collision risk for `EPIC-XXXX` / `STORY-XXXX` [`server/index.js:49`] — deferred, pre-existing
- [x] [Review][Defer] `myvibe init` duplicate project ID error handling [`bin/myvibe.js:165`] — deferred, pre-existing

## Dev Notes

- **Architecture Compliance**:
  - **AD-1**: Single Local SQLite Database (`.vibe/project.db`) with `PRAGMA foreign_keys = ON;` and `PRAGMA journal_mode = WAL;`.
  - **AD-3**: Dynamic Master Prompt Bridge Regeneration (`MYVIBE.md`). Must eliminate DDL schema drift between SQLite and LLM context.
  - **AD-2**: Node.js Express Backend on port 3001 with synchronous `better-sqlite3` calls.
- **Source Tree Components to Touch**:
  - `server/prompt-generator.js`: NEW file containing DDL extraction and `MYVIBE.md` generator logic.
  - `server/db.js`: UPDATE to import generator and trigger `generateMasterPrompt(db)` inside `initDb()`.
  - `server/index.js`: UPDATE `/api/sql` (when DDL executed) and `/api/projects/init` to trigger prompt regeneration.
  - `bin/myvibe.js`: UPDATE `init` command to confirm `MYVIBE.md` regeneration.
  - `scripts/test-prompt-regeneration.js`: NEW test script to verify prompt regeneration on DB schema mutation.

### Existing Codebase Context & Analysis

#### `server/db.js` Analysis:
- Current state: Initializes 10 tables (`projects`, `sprints`, `epics`, `stories`, `tasks`, `architecture_invariants`, `persona_logs`, `skill_definitions`, `prd_documents`, `system_context`) via `db.exec(...)` in `initDb()`.
- What this story changes: Adds call to `generateMasterPrompt(db)` at the end of `initDb()` and exports `regeneratePromptBridge(db)`.
- What must be preserved: Existing SQLite connection settings (`foreign_keys = ON`, `journal_mode = WAL`), table definitions, index definitions, and `seedSampleData()` logic.

#### `server/index.js` Analysis:
- Current state: Express REST server on port 3001 with endpoints for projects, sprints, epics, stories, tasks, invariants, logs, `/api/myvibe-md`, and `/api/sql`.
- What this story changes: When `/api/sql` executes DDL statements (`CREATE TABLE`, `ALTER TABLE`, `DROP TABLE`), it will automatically trigger `generateMasterPrompt(db)`.

#### `bin/myvibe.js` Analysis:
- Current state: CLI runner supporting `init`, `run`, `status`, `list-workflows`.
- What this story changes: `init` command displays confirmation that `MYVIBE.md` has been dynamically generated from the SQLite DDL schema.

### Project Structure Notes

- **Module path**: `server/prompt-generator.js`
- **Output file**: `MYVIBE.md` at root directory (`D:/Code/Projects/my-vibe/MYVIBE.md`).
- **Dependencies**: Node.js native `fs` and `path`, `better-sqlite3`. Zero extra third-party npm packages needed.

### References

- [Epics Document: Story 1.3](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/epics.md#L126-L136)
- [PRD: Section 4.2 FR-3](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/prds/prd-MyVibe-2026-08-03/prd.md#L83-L89)
- [Architecture Spine: AD-3 Invariant](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md#L61-L65)
- [Existing DB Substrate](file:///D:/Code/Projects/my-vibe/server/db.js)

## Dev Agent Record

### Agent Model Used

- Story creation: Gemini 3.6 Flash (High)
- Implementation: Claude Fable 5 (claude-fable-5)

### Implementation Plan

- Replace the Story 1.2 static `generateMyVibeMd()` template in `server/db.js` with a dedicated dynamic generator module (`server/prompt-generator.js`) that queries `sqlite_schema` and PRAGMAs at generation time, so no section describing database structure is hand-maintained.
- Expose `regeneratePromptBridge(db)` on the db module as the single explicit trigger, wired into `initDb()`, the REST DDL paths, and the CLI.
- TDD red-green-refactor per task: `test/prompt-generator.test.js` (unit + module integration) and `test/api-regeneration.test.js` (live Express server integration) written failing first.

### Debug Log References

- Discovered SQLite strips `IF NOT EXISTS` from SQL stored in `sqlite_schema`; `extractLiveDDL()` re-inserts it so the published DDL reference stays idempotent-runnable and the Story 1.2 test suite (which asserts `CREATE TABLE IF NOT EXISTS <table>`) stays green.
- `buildHeaderTable()` lookups initially ordered by `created_at`, which crashes on mutated schemas lacking that column; switched to `ORDER BY rowid` with per-query guards so a dropped/altered table degrades a metadata row to N/A instead of aborting regeneration.
- Pre-existing defect found while wiring Task 3: `/api/projects/init` hardcoded `epic_key = 'EPIC-1'`, which always collides with the seeded default project's UNIQUE `epic_key`, so the endpoint could never succeed (and thus never trigger regeneration). Applied the minimal enabling fix: per-project `EPIC-XXXX`/`STORY-XXXX` keys, mirroring the existing `bin/myvibe.js init` pattern.

### Completion Notes List

- Story file generated for Epic 1 Story 3: Dynamic Schema Mutation & Prompt Regeneration Engine.
- AC1: `initDb()` (startup + migrations), `/api/sql` DDL statements (`CREATE`/`ALTER`/`DROP` via new `isDDL()` classifier), and `/api/projects/init` all automatically regenerate `MYVIBE.md`. Non-DDL SQL verifiably does not rewrite the file.
- AC2: DDL section is built exclusively from `SELECT type, name, sql FROM sqlite_schema` (tables first in creation order, then indexes/views/triggers; `sqlite_%` internals excluded). Zero static DDL template remains anywhere.
- AC3: `server/prompt-generator.js` exports `generateMasterPrompt(db, outputPath)`, `extractLiveDDL(db)`, `buildHeaderTable(db)`, `isDDL(sql)`. Header Metadata Table renders Project Name, Vision, Database Path, Journal Mode (WAL), Foreign Keys, Active Sprint, Table Count, DDL Size (chars), Generated Date, and Status from live DB state. All 5 persona hooks and active project metrics included.
- AC4: `server/db.js` calls the generator at the end of `initDb()` and exports `regeneratePromptBridge` (with `generateMyVibeMd` kept as a back-compat alias); `bin/myvibe.js init` confirms "dynamically generated from live SQLite DDL schema".
- AC5: header table is asserted accurate by tests — Table Count matches live `sqlite_schema` count and the stated DDL character count exactly equals `extractLiveDDL(db).length`; `/api/myvibe-md` regenerates before serving so its content always reflects the latest schema.
- Test results: 25/25 passing (`npm test`) — 14 pre-existing Story 1.1/1.2 tests (no regressions), 9 new generator tests, 2 new live-server API integration tests. `scripts/test-prompt-regeneration.js` passes end-to-end in an isolated temp directory.

### File List

- `server/prompt-generator.js` (new — dynamic DDL extraction + MYVIBE.md generator)
- `server/db.js` (modified — static template removed; generator wired into `initDb()`; `regeneratePromptBridge` exported)
- `server/index.js` (modified — DDL hook on `/api/sql`, regeneration on `/api/projects/init`, freshness guarantee on `/api/myvibe-md`; enabling fix for unique `epic_key`)
- `bin/myvibe.js` (modified — `init` confirms dynamic generation from SQLite DDL)
- `scripts/test-prompt-regeneration.js` (new — standalone AC verification script)
- `test/prompt-generator.test.js` (new — unit + module integration tests)
- `test/api-regeneration.test.js` (new — Express server integration tests)
- `MYVIBE.md` (regenerated — now produced by the dynamic engine)

## Change Log

- 2026-08-04: Implemented Story 1.3 — dynamic schema-driven `MYVIBE.md` regeneration engine (`server/prompt-generator.js`), wired into `initDb()`, `/api/sql` DDL, `/api/projects/init`, `/api/myvibe-md`, and the CLI. Includes enabling fix for `/api/projects/init` UNIQUE `epic_key` collision. 25/25 tests passing.
