---
title: 'Seed Architecture Invariants on Project Initialization and Backfill Existing Projects'
type: 'bugfix'
created: '2026-08-09T14:08:00Z'
status: 'done'
baseline_commit: 'f445adb19b1f6dbff1f092200699d94ea46bd27b'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Newly initialized projects (such as `proj_3b9e3f56`) have zero architecture invariants seeded in `.vibe/project.db`, causing the Architecture Invariants tab to display "No architecture invariants recorded".

**Approach:** Update `POST /api/projects/init` in `server/index.js` to seed starter architecture invariants, add a backfill pass in `server/db.js` to seed starter invariants for existing projects lacking invariants (including `proj_3b9e3f56`), and update `server/init-verifier.js` to assert invariant seed presence.

## Boundaries & Constraints

**Always:** Ensure foreign keys, audit log entries (@winston), and WAL mode constraints are maintained. Seeding must be idempotent.

**Ask First:** Modifying non-invariant table schemas or deleting existing project data.

**Never:** Delete existing custom invariants or hardcode project-specific logic outside standard scaffolding.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Project Initialization | `POST /api/projects/init` with name & vision | Project created with starter architecture invariants in `architecture_invariants` table | Rollback transaction on failure |
| Existing Project Without Invariants | Booting server with database containing project without invariants (e.g. `proj_3b9e3f56`) | Server backfills starter architecture invariants for `proj_3b9e3f56` | Log warning / repair on stderr |

</frozen-after-approval>

## Code Map

- `server/index.js` -- Add default invariants seeding in `POST /api/projects/init`
- `server/db.js` -- Add idempotent repair/backfill function `repairMissingProjectInvariants()` on server init
- `server/init-verifier.js` -- Add `architecture_invariants` to `SEED_ROW_CHECKS`
- `test/project-scaffolding-ui.test.js` -- Add test verifying project initialization seeds invariants

## Tasks & Acceptance

**Execution:**
- [x] `server/index.js` -- Seed starter invariants during `POST /api/projects/init` -- Ensures new projects have architecture invariants
- [x] `server/db.js` -- Add `repairMissingProjectInvariants()` transaction pass in `initDb()` -- Backfills missing invariants for projects like `proj_3b9e3f56`
- [x] `server/init-verifier.js` -- Add `architecture_invariants` to `SEED_ROW_CHECKS` -- Validates project seed completeness
- [x] `test/project-scaffolding-ui.test.js` -- Add assertions verifying architecture invariants exist after project init -- Prevents regression

**Acceptance Criteria:**
- Given a newly initialized project via `POST /api/projects/init`, when initialized, then starter architecture invariants exist in `architecture_invariants` for that project.
- Given an existing project without invariants (`proj_3b9e3f56`), when server boots, then starter architecture invariants are populated for `proj_3b9e3f56`.
- Given `verifyProjectSeed` is executed on an initialized project, then it verifies that `architecture_invariants` rows exist and returns `ok: true`.

## Verification

**Commands:**
- `npm test` -- expected: all 990+ tests pass cleanly including scaffolding verification tests

## Suggested Review Order

**Project Initialization & Seed Automation**

- Seeds starter architecture invariants during project creation API endpoint.
  [`index.js:409`](../../server/index.js#L409)

- Seeds starter architecture invariants during `myvibe init` CLI command.
  [`myvibe.js:245`](../../bin/myvibe.js#L245)

**Database Maintenance & Integrity Verification**

- Backfills starter architecture invariants for pre-existing projects lacking invariants on server startup.
  [`db.js:498`](../../server/db.js#L498)

- Adds `architecture_invariants` to project seed verification assertions.
  [`init-verifier.js:51`](../../server/init-verifier.js#L51)

