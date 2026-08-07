---
source_spec: project DB `.vibe/project.db` — `stories.story_key = 'STORY-702'` (`story_aa4e0d98`, epic_07 / sprint_01)
assigned_persona: john
assigned_agent: claude-code
assigned_model: claude-opus-5
baseline_commit: cc461de7bac786693dbf01b2a4007435ce3958f6
---

# STORY-702: Story 7.2 - CLI Project Initialization Command (myvibe init)

Status: review

## Story

As a developer,
I want a CLI command (`myvibe init --name ... --vision ...`) to spin up new projects with complete DB-backed BMAD context,
so that a new project is usable by BMAD agents immediately and I know for certain the SQLite state is complete.

> This story lives in the project database (`.vibe/project.db`), with its metadata, user story, acceptance criteria, and task list synchronized across SQLite and the BMAD master prompt bridge (`MYVIBE.md`).

## Acceptance Criteria

1. **Initialization**: `myvibe init` runs project initialization, seeding the project, system context, sprint, epic, story, header, and audit records into `.vibe/project.db`.
2. **Verification**: after seeding, `myvibe init` verifies the SQLite tables are seeded — schema tables and indexes present, every required seed row written for the new `project_id`, and referential integrity intact — and prints a per-check verification report.
3. **Failure is visible**: if any verification check fails, the CLI reports the failing checks and exits non-zero; a successful, fully verified init exits 0.
4. **Atomicity**: initialization commits as a single transaction, so a failure part-way through can never leave a half-seeded project behind for verification to find (AD-6 parity with `POST /api/projects/init`).
5. **Argument handling**: `--name` / `--vision` / `--project-id` accept both `--flag value` and `--flag=value` forms; a flag supplied without a value, or a `--project-id` that collides with an existing project, fails with a readable message and a non-zero exit rather than a raw SQLite stack trace.

## Tasks / Subtasks

- [x] Task 1: Add a reusable seed-verification routine `server/init-verifier.js` (AC: #2)
  - [x] Subtask 1.1: Export `REQUIRED_TABLES`, `REQUIRED_INDEXES`, and `SEED_ROW_CHECKS` describing the post-init expected state.
  - [x] Subtask 1.2: Implement `verifyProjectSeed(db, projectId)` returning `{ ok, checks[], failures[] }` covering schema tables, indexes, per-project seed row counts, and `PRAGMA foreign_key_check`.
  - [x] Subtask 1.3: Implement `formatVerificationReport(result)` producing the CLI-facing per-check output.
- [x] Task 2: Make `myvibe init` atomic and wire in verification (AC: #1, #2, #3, #4)
  - [x] Subtask 2.1: Wrap all seed inserts in `db.transaction()` so the scaffold commits or rolls back as one unit.
  - [x] Subtask 2.2: Run `verifyProjectSeed` after commit and print the report.
  - [x] Subtask 2.3: `process.exitCode = 1` with a clear failure summary when any check fails.
  - [x] Subtask 2.4: Write the verification outcome into `persona_logs` as part of the audit trail (AD-6).
- [x] Task 3: Argument validation and readable failures (AC: #5)
  - [x] Subtask 3.1: Reject a value-less `--name` / `--vision` / `--project-id` with a usage message and exit 1.
  - [x] Subtask 3.2: Reject an unknown `--flag` with a usage message and exit 1.
  - [x] Subtask 3.3: Detect a duplicate `--project-id` before seeding and exit 1 with a readable message.
- [x] Task 4: Tests — `test/cli-init-702.test.js` (AC: #1, #2, #3, #4, #5)
  - [x] Subtask 4.1: Verification report is emitted and every check passes on a clean init.
  - [x] Subtask 4.2: Verification detects a deliberately un-seeded project and exits non-zero.
  - [x] Subtask 4.3: Init is atomic — a mid-seed failure leaves no partial project rows.
  - [x] Subtask 4.4: Argument-validation cases (missing value, unknown flag, duplicate `--project-id`).

## Dev Notes

### Architecture & Technical Stack Compliance

- **inv_1 (Single Local SQLite DB)**: all verification reads go through `.vibe/project.db`; no filesystem-derived state.
- **inv_2 (Mandatory SQL State Mutations)**: the init and its verification outcome are both written to SQLite.
- **AD-6**: persona audit trail — `persona_logs` receives an `INIT` record inside the same transaction as the scaffold.
- Verification mirrors the table/index inventory in `server/db.js#initDb`, so schema drift surfaces as a failing check rather than a silent gap.

### Code Map

- `bin/myvibe.js` — `init` command: argument parsing, transactional seeding, verification reporting, exit codes.
- `server/init-verifier.js` — **new**: shared post-init verification routine and report formatter.
- `server/db.js` — owns the DDL (tables + indexes) that the verifier asserts against.
- `server/index.js` — `POST /api/projects/init` is the sibling engine (STORY-701); the CLI now matches its transactional shape.
- `test/cli-init-702.test.js` — **new**: verification, atomicity, and argument-handling coverage.
- `test/cli-init.test.js` — existing STORY 1.1 coverage of scaffolding/schema; must stay green.

### Learnings from prior stories

- STORY-701 (`POST /api/projects/init`) already wraps its scaffold in `db.transaction()`; the CLI did not, which is why atomicity is folded into this story.
- `epic_key` is globally `UNIQUE`, so per-project keys are derived from a UUID slice (same pattern in both engines).
- `assigned_agent` / `assigned_model` are supplied from `server/model-catalog` rather than relying on column DEFAULTs, which freeze at DB-creation time.

### Deviations / notes for review

- The DB `stories.title` for this story ("CLI Project Initialization Command (myvibe init)") does not carry the `Story <epic>.<story #>` prefix required by invariant `inv_6630a30b`. The story document heading applies the prefix; renaming the DB row is outside this story's acceptance criteria and is left for a spec-owner decision.
- Invariants `inv_6630a30b` and `inv_70f588ad` are exact duplicates in `architecture_invariants`. Flagged, not touched.

## Dev Agent Record

### Implementation Plan

Red-green-refactor per task. `server/init-verifier.js` is written first as the single source of "what a seeded project looks like", then `bin/myvibe.js` is restructured around it: parse → validate → transactional seed → verify → report → exit. Verification is deliberately read-only and re-runnable so it can later back the UI initializer (STORY-703) without change.

### Debug Log

- `node --test test/cli-init-702.test.js` — RED: 8/8 failing. `bin/myvibe.js` had no verification output, no transaction, and no argument validation; the duplicate-`--project-id` case printed a raw `SqliteError: UNIQUE constraint failed: projects.id` stack trace.
- Task 4's AC4 atomicity test originally injected its mid-seed failure by stubbing `model-catalog.defaultModelFor`. That collaborator is consumed by `server/db.js` during its own boot (`repairRunnerSelections`), so the stub killed the process before the schema existed and the test failed with `no such table: projects` — a false negative, not a rollback. The seam was moved to a `db.prepare` wrapper that throws on the `INSERT INTO headers` statement, which fires inside the transaction after six other seed writes have landed.
- `node --test test/cli-init-702.test.js` — GREEN: 8/8 pass.
- `node --test test/*.test.js` — 722 tests, 720 pass, 2 fail. Both failures are pre-existing and unrelated to this story, confirmed by re-running with `bin/myvibe.js` stashed to its baseline: (a) `logs-sql-surfaces.test.js` "one frame" render budget — flaky, 16.63ms against a 16ms threshold, passes on re-run; (b) `workflow-runner.test.js` "returns a persisted RUNNING row" — fails identically without this story's changes, caused by uncommitted `server/runner.js` work belonging to stories 4-1/4-2.
- Manual smoke test of a clean `myvibe init` in an empty directory: 30/30 checks pass, exit 0, and the `INIT` audit row reads `... via CLI — verification passed (30/30 checks)`.
- No lint script is configured in `package.json`; no static analysis step was available to run.
- AC5 coverage audit: `--flag value` was tested but `--flag=value` — which AC5 requires explicitly — was asserted nowhere (`grep -rn -- "--name=\|--vision=\|--project-id=" test/` returned nothing). Closed by driving the seeding init of the duplicate-`--project-id` test through the `=` form and asserting the persisted `name`/`vision`/`id`, rather than only its exit code.
- Mutation check on that new coverage: replacing `const eq = arg.indexOf('=')` with `const eq = -1` in `bin/myvibe.js` turns the duplicate-`--project-id` test red (7 pass / 1 fail) and leaves the rest green, so the assertion is coupled to the `=` branch rather than passing vacuously. `bin/myvibe.js` restored and re-verified against `git diff --numstat` afterwards.
- The `=` coverage was deliberately folded into an existing spawn instead of added as new tests. Two extra `spawnSync` CLI processes measurably destabilised `logs-sql-surfaces.test.js`: with them the suite failed a wall-clock render-budget assertion in 2/2 full runs (a different one each time), without them 0/2. At the original spawn count the same assertion still fails ~1/3 runs, which is the pre-existing flakiness rather than anything this story introduced.
- `workflow-runner.test.js` "returns a persisted RUNNING row" reproduces 3/3 running that file alone, where none of this story's code is loaded, and `git diff --numstat HEAD -- server/runner.js test/workflow-runner.test.js` reports no content change (line endings only). Pre-existing at `baseline_commit`, not a regression from this story.

### Completion Notes

- `myvibe init` now seeds inside a single `db.transaction()` and then runs `verifyProjectSeed()`, printing a per-check report (`✔`/`✘`) covering 13 schema tables, 9 indexes, 7 per-project seed row counts, and a `PRAGMA foreign_key_check` — 30 checks in total.
- Any failing check produces a failure summary and exit code 1; a fully verified init exits 0.
- The verification outcome (pass/fail plus failing check names) is appended to the `INIT` `persona_logs` record so the audit trail records what was verified, not just what was written.
- Argument parsing rejects value-less flags, unknown flags, repeated flags, unexpected positional arguments, and duplicate `--project-id` values with readable messages instead of raw SQLite errors. The duplicate id is pre-checked for the message and still caught at the `INSERT` so a concurrent init cannot slip past.
- A seed failure inside the transaction is caught and reported as one line stating the rollback happened, rather than an uncaught stack trace.
- `server/init-verifier.js` is read-only and re-runnable, so STORY-703's UI initializer can reuse it unchanged.
- AC5's `--flag=value` form is now actually asserted (it previously had no test at all), verified by mutation to be non-vacuous, and added without increasing the suite's subprocess count.
- `stories.status` for `STORY-702` was `DONE` in `.vibe/project.db` at the start of this run — set before any validation had been run. Corrected to `IN_REVIEW` (the canonical id in `shared/story-statuses.json` for the review lane) inside a transaction with a `STORY_UPDATE` `persona_logs` row, per inv_2/AD-6. The story has not been code-reviewed, so `DONE` was not a state it had earned.
- Scope note: Tasks 1 and 4 (`server/init-verifier.js`, `test/cli-init-702.test.js`) were already present as untracked files when this run began, but `bin/myvibe.js` was untouched — Tasks 2 and 3 were unimplemented and every test was red. This run implemented Tasks 2 and 3 and fixed the broken injection seam in Task 4's atomicity test.

## File List

- `bin/myvibe.js` (modified — `init` command rewritten: argument validation, transactional seed, verification report, exit codes)
- `server/init-verifier.js` (new)
- `test/cli-init-702.test.js` (new; AC4 atomicity test's injection seam repaired, AC5 `--flag=value` coverage added)
- `_bmad-output/implementation-artifacts/story-702-cli-project-initialization-command-myvibe-init.md` (new)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (modified)

## Change Log

| Date | Change |
| --- | --- |
| 2026-08-07 | Story file created from `.vibe/project.db` spec for STORY-702; status → in-progress. |
| 2026-08-07 | Added `server/init-verifier.js` and `test/cli-init-702.test.js` (Tasks 1 and 4). |
| 2026-08-07 | Implemented Tasks 2 and 3 in `bin/myvibe.js`: transactional seeding, post-commit verification reporting, non-zero exit on failed checks, verification outcome appended to the `INIT` audit row, and full argument validation. Repaired the AC4 atomicity test's injection seam. All 8 story tests green; status → review. |
| 2026-08-07 | Verification pass: closed AC5's untested `--flag=value` form in `test/cli-init-702.test.js` (mutation-checked, no added subprocess spawns); confirmed both full-suite failures are pre-existing and unrelated; corrected `stories.status` for STORY-702 from a premature `DONE` to `IN_REVIEW` in `.vibe/project.db` with a `STORY_UPDATE` audit row. |
