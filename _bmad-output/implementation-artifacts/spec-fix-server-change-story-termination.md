---
title: 'Fix Story Termination on Server File Changes'
type: 'bugfix'
created: '2026-08-06'
status: 'done'
baseline_commit: '8f4054d03dbb06f0111c2fb909f87ff8a4bdb28f'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Background story workflow runs (`agy` / `claude` child processes) are terminated unexpectedly whenever files are edited during development because `nodemon` monitors the entire root repository and restarts `server/index.js`, firing process exit hooks that cancel active runs.

**Approach:** Scope `nodemon` file watching to the `server/` directory using a root `nodemon.json` configuration with strict ignore rules for runtime outputs (`_bmad-output/`, `.vibe/`, `src/`, `test/`, `.agent/`, `*.db`), update `package.json` script, and refine signal handling in `server/index.js`.

## Boundaries & Constraints

**Always:** Ensure nodemon ignores all files generated or modified by background story runners, database operations, or frontend vite builds.

**Ask First:** Any changes that alter the public API endpoints or runner process model.

**Never:** Allow nodemon to watch `_bmad-output/`, `.vibe/`, `src/`, or database files.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| File edit in `src/` or `_bmad-output/` | Story edits frontend code or spec files | `nodemon` ignores the change; backend server and story runner remain active | N/A |
| DB write to `.vibe/project.db` | Background run writes logs or mutations | `nodemon` ignores `.vibe/` and `.db` changes; process does not restart | N/A |
| Server code edit in `server/` | Developer manually edits server code | `nodemon` restarts server gracefully | Active runs are cancelled cleanly on server shutdown |

</frozen-after-approval>

## Code Map

- `nodemon.json` -- Defines watch target (`server`) and ignore patterns for output directories, DB files, and client assets.
- `package.json` -- Specifies `nodemon --config nodemon.json server/index.js` for the server script.
- `server/index.js` -- Process exit and signal handling for server shutdown and SIGUSR2/SIGTERM/SIGINT.
- `test/server-startup.test.js` -- Tests verifying `nodemon.json` configuration and server startup behavior.

## Tasks & Acceptance

**Execution:**
- [x] `nodemon.json` -- Create configuration -- Scope file watching to `server/` and exclude `_bmad-output`, `.vibe`, `src`, `dist`, `test`, `docs`, `.agent`, `.agents`, `*.db`, `server/db.js`.
- [x] `package.json` -- Update `server` script -- Point nodemon explicitly to `--config nodemon.json`.
- [x] `server/index.js` -- Refine signal handling -- Ensure SIGUSR2, SIGTERM, and exit hooks handle shutdown cleanly.
- [x] `test/server-startup.test.js` -- Add regression test -- Assert `nodemon.json` exists, parses correctly, and contains required watch and ignore paths.

**Acceptance Criteria:**
- Given a running MyVibe server started via `npm run server` or `npm run dev`, when files in `src/`, `_bmad-output/`, `.vibe/`, `.agent/`, or `test/` are edited, then `nodemon` does not trigger a server restart and running background stories continue execution.
- Given a `nodemon.json` config file, when parsed, then `watch` includes `["server"]` and `ignore` includes all runtime output directories, database files, and frontend assets.

## Design Notes

`nodemon` by default watches `.` (current working directory). When a story agent modifies code in `src/` or artifacts in `_bmad-output/` or database records in `.vibe/project.db`, nodemon sees the file change and emits `SIGUSR2` to restart `server/index.js`. The exit/shutdown handlers in `server/index.js` run `cancelAllRuns()`, terminating the active child process (`agy` / `claude`). By providing `nodemon.json` with targeted `watch` and `ignore` patterns, nodemon reboots only when true backend source files in `server/` are modified.

## Verification

**Commands:**
- `npm test -- test/server-startup.test.js` -- expected: Tests pass asserting nodemon.json configuration and server startup behavior.

## Suggested Review Order

**Nodemon Watch & Ignore Configuration**

- Restricts file watching to server/ and ignores all runtime output, database, and client files.
  [`nodemon.json:1`](../../nodemon.json#L1)

- Configures server npm script to load nodemon.json explicitly.
  [`package.json:13`](../../package.json#L13)

**Process Lifecycle & Signal Handling**

- Adds explicit SIGUSR2 handling for smooth nodemon process reboots without orphan processes.
  [`server/index.js:1554`](../../server/index.js#L1554)

**Automated Testing**

- Asserts nodemon.json existence, watch scope, and ignore rules.
  [`test/server-startup.test.js:181`](../../test/server-startup.test.js#L181)

