---
title: 'Fix Story Termination on Server & Repository File Changes'
type: 'bugfix'
created: '2026-08-06'
status: 'done'
baseline_commit: '8f4054d03dbb06f0111c2fb909f87ff8a4bdb28f'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Background story workflow runs (`agy` / `claude` child processes) are terminated unexpectedly during development with `Run marked as FAILED due to process restart/termination` because `nodemon` ignorer globs (`src/*`, `_bmad-output/*`, etc.) fail to recursively match nested file edits, and server code changes in `server/` trigger immediate restarts that kill active agent processes.

**Approach:** Upgrade `nodemon.json` to use recursive glob ignores (`src/**`, `_bmad-output/**`, etc.), extend nodemon shutdown timeout, and implement deferred restart signal handling in `server/index.js` so server reboots wait until active workflow runs complete.

## Boundaries & Constraints

**Always:** Ensure nodemon ignores all nested file changes in non-server directories (`_bmad-output`, `src`, `.vibe`, `.agent`, `.agents`, `.bmad-loop`, `dist`, `test`, `docs`), and ensure active background runs are protected from premature SIGUSR2 shutdown.

**Ask First:** Any changes that alter the public API endpoints or runner process model.

**Never:** Terminate active child processes when a restart signal is received due to a file modification while a workflow run is in progress.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| File edit in `src/components/*` or `_bmad-output/implementation-artifacts/*` | Background story agent edits nested UI or artifact files | `nodemon` ignores recursive file changes; server and active story runner remain active | N/A |
| DB write to `.vibe/project.db` | Background run writes logs or mutations | `nodemon` ignores `.vibe/**` and `.db` changes; process does not restart | N/A |
| Server code edit in `server/` while active run exists | Agent or developer edits server source code during active run | Server logs restart deferral, sets pending restart flag, and waits for run completion before rebooting | N/A |
| Server code edit in `server/` with no active run | Developer edits server source code when idle | `nodemon` restarts server immediately | N/A |

</frozen-after-approval>

## Code Map

- `nodemon.json` -- Defines watch target (`server`), recursive ignore patterns (`src/**`, `_bmad-output/**`, `.vibe/**`, etc.), and `timeout: 1800000`.
- `package.json` -- Specifies `nodemon --config nodemon.json server/index.js` script.
- `server/runner.js` -- Exports `hasActiveRuns()` and notifies `runnerEvents` when active runs list becomes empty.
- `server/index.js` -- Handles SIGUSR2 / restart signals, deferring shutdown if `hasActiveRuns()` is true.
- `test/server-startup.test.js` -- Regression tests verifying recursive ignore rules, `hasActiveRuns()` export, and deferred SIGUSR2 restart handling.

## Tasks & Acceptance

**Execution:**
- [x] `nodemon.json` -- Update configuration -- Scope watch to `server/`, add recursive ignore patterns (`src/**`, `_bmad-output/**`, `.vibe/**`, `.agent/**`, `.agents/**`, `.bmad-loop/**`, `dist/**`, `test/**`, `docs/**`, `node_modules/**`, directory basenames, `*.db`), and set `"timeout": 1800000`.
- [x] `server/runner.js` -- Export run activity check -- Export `hasActiveRuns()` helper to query active runs state.
- [x] `server/index.js` -- Add deferred restart signal handling -- Intercept `SIGUSR2`, check `hasActiveRuns()`, and defer shutdown until active runs complete.
- [x] `test/server-startup.test.js` -- Add regression tests -- Verify nodemon recursive ignore rules, `hasActiveRuns()`, and deferred SIGUSR2 restart behavior.

**Acceptance Criteria:**
- Given a running server under nodemon, when nested files in `src/components/`, `_bmad-output/implementation-artifacts/`, `.vibe/`, `.agent/`, or `test/` are edited, then nodemon does not trigger a server restart.
- Given a running server with an active workflow run, when a file in `server/` is modified triggering SIGUSR2, then the server defers its restart until the workflow run completes without marking the run as FAILED.

## Design Notes

Nodemon uses minimatch for ignore patterns where `folder/*` only matches 1-level deep children, whereas `folder/**` matches arbitrary nesting depths. When server files are edited during an active run, holding SIGUSR2 shutdown until `hasActiveRuns()` returns false ensures background agent execution reaches completion cleanly.

## Verification

**Commands:**
- `npm test -- test/server-startup.test.js` -- expected: Tests pass asserting recursive nodemon ignores and deferred SIGUSR2 restart handling.

## Suggested Review Order

**Nodemon Watch & Recursive Ignore Configuration**

- Restricts file watching to server/ and ignores all recursive non-server paths (`src/**`, `_bmad-output/**`, `.vibe/**`, `.agent/**`, `test/**`, etc.).
  [`nodemon.json:1`](../../nodemon.json#L1)

**Run Activity Querying & Deferred Signal Handling**

- Exports `hasActiveRuns()` helper to inspect active background workflow executions.
  [`server/runner.js:843`](../../server/runner.js#L843)

- Intercepts SIGUSR2 nodemon restart signal during active runs and defers restart until workflow completion.
  [`server/index.js:1560`](../../server/index.js#L1560)

**Automated Regression Testing**

- Asserts recursive ignore rules, runner exports, and startup behavior.
  [`test/server-startup.test.js:181`](../../test/server-startup.test.js#L181)
