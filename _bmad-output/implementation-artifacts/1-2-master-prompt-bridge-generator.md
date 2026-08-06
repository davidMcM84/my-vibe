---
baseline_commit: NO_VCS
---

# Story 1.2: Master Prompt Bridge Generator

| Attribute | Value |
| --- | --- |
| **Story ID** | 1.2 |
| **Story Key** | `1-2-master-prompt-bridge-generator` |
| **Epic** | Epic 1: Project Scaffolding & Master Prompt Bridge Engine |
| **Status** | `done` |
| **Assigned Persona** | `@winston` (System Architect) / `@amelia` (Senior Developer) |
| **Target Output** | `MYVIBE.md` (Project Root) |
| **Last Updated** | 2026-08-04 |

## Story

As an AI agent user,
I want `MYVIBE.md` generated at the project root upon initialization with a structured header table and metadata,
so that AI agents have an immediate master prompt context with DDL schema definitions, persona hooks, and project summary.

## Acceptance Criteria

1. **Given** an initialized `.vibe/project.db` database  
   **When** the initialization command finishes creating the schema  
   **Then** `MYVIBE.md` is generated at the project root containing a top-level Header Metadata Table (framework name, database path `.vibe/project.db`, generated timestamp, status), mandatory AI execution directives, full 7-table SQLite DDL reference, and persona prompt hooks (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`) (FR-3, AD-3).
2. **And** `MYVIBE.md` contains explicit SQL state mutation instructions requiring agents to run `UPDATE` statements when mutating work items.
3. **And** initialization speed remains under 5 seconds (NFR-1).

## Tasks / Subtasks

- [x] Task 1: Implement `generateMyVibeMd()` generator function in `server/db.js` (AC: #1, #2)
  - [x] Subtask 1.1: Construct top-level Header Metadata Table (`Framework`, `Database Path`, `Generated Date`, `Status`) and mandatory AI execution directives (single source of truth in SQLite, mandatory SQL status mutations via `UPDATE`/`INSERT`, persona audit logging in `persona_logs`, invariant enforcement).
  - [x] Subtask 1.2: Embed full 7-table canonical SQLite DDL schema reference (`projects`, `sprints`, `epics`, `stories`, `tasks`, `architecture_invariants`, `persona_logs`) with foreign keys, cascades, and indexes.
  - [x] Subtask 1.3: Include BMAD persona prompt hooks for `@mary`, `@winston`, `@amelia`, `@john`, `@paige` with operational goals, context fetch queries (`SELECT`), and required mutation templates (`UPDATE`/`INSERT`).
  - [x] Subtask 1.4: Include quick SQL reference cheat sheet table.
  - [x] Subtask 1.5: Write `MYVIBE.md` to project root using synchronous filesystem I/O (root resolved via `process.cwd()` — see Completion Notes).
- [x] Task 2: Integrate `MYVIBE.md` generation into DB initialization & CLI `myvibe init` (AC: #1)
  - [x] Subtask 2.1: Invoke `generateMyVibeMd()` automatically inside `initDb()` in `server/db.js`.
  - [x] Subtask 2.2: Invoke `generateMyVibeMd()` in `bin/myvibe.js` for `myvibe init` command and log success confirmation.
  - [x] Subtask 2.3: Export `generateMyVibeMd` from `server/db.js` for standalone or programmatic re-generation.
- [x] Task 3: Verification & Integration Test (AC: #1, #2, #3)
  - [x] Subtask 3.1: Execute `node bin/myvibe.js init --name "Test Project"` and verify `MYVIBE.md` is generated at project root in < 5s with header table present.
  - [x] Subtask 3.2: Verify generated `MYVIBE.md` contains top header table, all 7 tables, 5 persona hooks, mandatory execution rules, and explicit `UPDATE` instructions.

## Dev Notes

### Architecture & Design Rules

- **AD-3 (Dynamic Master Prompt Bridge Generation):** `MYVIBE.md` MUST reside at the root of the project repository. It serves as the primary bridge between LLM coding agents (Antigravity/AGY, Claude Code, Cursor) and the SQLite state database (`.vibe/project.db`).
- **Header Metadata Table:** `MYVIBE.md` MUST include a top markdown header table summarizing framework context before execution rules.
- **Single Source of Truth:** `MYVIBE.md` explicitly instructs agents to query SQLite instead of relying on flat file state or memory.
- **Synchronous Execution:** Use `better-sqlite3` and `fs.writeFileSync` for fast, zero-latency synchronous execution (< 50ms generation time).

### Relevant Files to Touch (UPDATE)

1. `server/db.js`: Add `generateMyVibeMd()` function, call it during `initDb()`, and export it.
2. `bin/myvibe.js`: Import `generateMyVibeMd` (or invoke via `db`) during `myvibe init` command execution.
3. `MYVIBE.md`: Target generated output file at project root.

### File Structure & Schema Notes

- Root path: `path.join(__dirname, '..', 'MYVIBE.md')`
- Canonical 7-Table DDL required in prompt output:
  1. `projects` (`id`, `name`, `vision`, `status`, `created_at`, `updated_at`)
  2. `sprints` (`id`, `project_id`, `name`, `goal`, `start_date`, `end_date`, `status`, `created_at`)
  3. `epics` (`id`, `project_id`, `epic_key`, `title`, `summary`, `priority`, `status`, `created_at`, `updated_at`)
  4. `stories` (`id`, `project_id`, `epic_id`, `sprint_id`, `story_key`, `title`, `user_story_text`, `acceptance_criteria`, `status`, `assigned_persona`, `created_at`, `updated_at`)
  5. `tasks` (`id`, `story_id`, `task_order`, `description`, `status`, `dev_notes`, `updated_at`)
  6. `architecture_invariants` (`id`, `project_id`, `category`, `rule_title`, `rule_description`, `rationale`, `created_at`)
  7. `persona_logs` (`id`, `project_id`, `persona_name`, `action_type`, `summary`, `sql_statements_executed`, `timestamp`)

### Persona Hooks Specifications

- `@mary` (Business Analyst): Goal: Requirements & Epics. Context query: `SELECT * FROM epics WHERE status != 'COMPLETED';`.
- `@winston` (System Architect): Goal: Technical Design & Invariants. Context query: `SELECT * FROM architecture_invariants;`.
- `@amelia` (Senior Developer): Goal: Code Implementation & Task Execution. Context query: `SELECT s.*, t.* FROM stories s LEFT JOIN tasks t ON s.id = t.story_id WHERE s.status = 'IN_PROGRESS';`.
- `@john` (Product Manager): Goal: Sprint Planning & Prioritization. Context query: `SELECT * FROM stories WHERE sprint_id IS NULL AND status = 'BACKLOG';`.
- `@paige` (Tech Writer): Goal: Documentation & Audit Summaries. Context query: `SELECT * FROM persona_logs ORDER BY timestamp DESC LIMIT 20;`.

### References

- [PRD Specification](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/prds/prd-MyVibe-2026-08-03/prd.md#FR-3)
- [Architecture Spine](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md#AD-3)
- [System Architecture Document (SAD)](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/SAD.md#Section-1.3)
- [Master Prompt Sample Template](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/MYVIBE.md)

## Dev Agent Record

### Agent Model Used

- Story creation: Gemini 3.6 Flash (High)
- Implementation: Claude Fable 5 (claude-fable-5)

### Debug Log References

- `node --test test/myvibe-md.test.js` — 7/7 pass (RED phase confirmed all 7 failing before implementation).
- `npm test` — 14/14 pass (7 new story-1.2 tests + 7 story-1.1 regression tests, no regressions).
- `node bin/myvibe.js init --name "Test Project"` (temp dir) — MYVIBE.md generated in 75ms (< 5s, NFR-1) with success confirmation log.
- Generated-content verification: 4 header metadata rows, 7 `CREATE TABLE` statements, 5 persona hooks, mandatory rules section present, 7 explicit `UPDATE` instructions.

### Completion Notes List

- Comprehensive story created via `bmad-create-story` workflow.
- Top-level Header Metadata Table added to story file and added as an explicit Acceptance Criterion and Task for `MYVIBE.md` generation.
- Target output file: `MYVIBE.md` at repository root.
- Implementation dependencies: `server/db.js`, `bin/myvibe.js`.
- Implemented `generateMyVibeMd()` in `server/db.js`: emits Header Metadata Table (Framework / Database Path / Generated Date / Status), 4 mandatory AI execution directives, canonical 7-table DDL reference with FKs/cascades/indexes, 5 persona prompt hooks (goal + `SELECT` context query + `UPDATE`/`INSERT` mutation template each), and a quick SQL cheat sheet. Written synchronously via `fs.writeFileSync`.
- **Design deviation (documented):** Subtask 1.5 suggested `path.join(__dirname, '..', 'MYVIBE.md')`, but that resolves to the *package install* directory when run via `npx`. Root is instead resolved via `process.cwd()`, consistent with the `.vibe/` resolution rule established in Story 1.1 (AD-1), which is the faithful reading of AD-3's "root of the project repository". Using `__dirname` would also have clobbered the repo's file during isolated temp-dir tests.
- `generateMyVibeMd()` is invoked automatically at the end of `initDb()` (so every DB initialization/server start refreshes the bridge) and explicitly in the CLI `init` command with a confirmation log line. Exported as `module.exports.generateMyVibeMd` for programmatic re-generation.
- Repo root `MYVIBE.md` regenerated from the new generator (previous hand-authored version superseded; the original sample template remains at `_bmad-output/planning-artifacts/MYVIBE.md`).
- Pre-existing state discrepancy corrected: `sprint-status.yaml` had this story marked `done` while the story file said `ready-for-dev` and no implementation existed in code. Sprint status was reset to `in-progress` at start of this run, now advanced to `review`.
- Tests use Node's built-in `node:test` runner (no new dependencies), following the story-1.1 test pattern of spawning the CLI in isolated temp directories.

### File List

- `server/db.js` (UPDATE — added `generateMyVibeMd()`, initDb() hook, export)
- `bin/myvibe.js` (UPDATE — init command invokes generator and logs confirmation)
- `MYVIBE.md` (UPDATE — regenerated by new generator)
- `test/myvibe-md.test.js` (NEW — 7 integration tests covering AC #1–#3)
- `_bmad-output/implementation-artifacts/1-2-master-prompt-bridge-generator.md` (UPDATE — story tracking)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE — status tracking)


## Change Log

- 2026-08-04: Implemented Story 1.2 — `generateMyVibeMd()` master prompt bridge generator in `server/db.js`, wired into `initDb()` and CLI `myvibe init`, exported for programmatic use; added 7 integration tests (all 14 project tests pass); regenerated root `MYVIBE.md`. Status → review.

### Review Findings

- [x] [Review][Patch] Remove redundant double invocation of generateMyVibeMd in CLI [`bin/myvibe.js:199`](file:///D:/Code/Projects/my-vibe/bin/myvibe.js#L199)
- [x] [Review][Patch] Add SQLite connection busy timeout to prevent database locks [`server/db.js:13`](file:///D:/Code/Projects/my-vibe/server/db.js#L13)
- [x] [Review][Patch] Wrap fs.writeFileSync in try/catch in generateMyVibeMd [`server/db.js:411`](file:///D:/Code/Projects/my-vibe/server/db.js#L411)
- [x] [Review][Patch] Document multi-tenant tables alongside 7 core tables in MYVIBE.md [`server/db.js:222`](file:///D:/Code/Projects/my-vibe/server/db.js#L222)
- [x] [Review][Patch] Replace hardcoded project ID with parameterized placeholder in SQL cheat sheet [`server/db.js:407`](file:///D:/Code/Projects/my-vibe/server/db.js#L407)
- [x] [Review][Patch] Resolve ambiguous column names in @amelia prompt hook query [`server/db.js:363`](file:///D:/Code/Projects/my-vibe/server/db.js#L363)
- [x] [Review][Patch] Escape single quotes in CLI audit log SQL string and handle --name=val flag [`bin/myvibe.js:140`](file:///D:/Code/Projects/my-vibe/bin/myvibe.js#L140)
- [x] [Review][Patch] Add fallback project name if process.cwd() basename is empty [`bin/myvibe.js:156`](file:///D:/Code/Projects/my-vibe/bin/myvibe.js#L156)
- [x] [Review][Patch] Add fs.existsSync guard to readMd test helper [`test/myvibe-md.test.js:29`](file:///D:/Code/Projects/my-vibe/test/myvibe-md.test.js#L29)
- [x] [Review][Defer] Pre-existing top-level module import side effect and sample data seeding [`server/db.js:490`](file:///D:/Code/Projects/my-vibe/server/db.js#L490) — deferred, pre-existing

