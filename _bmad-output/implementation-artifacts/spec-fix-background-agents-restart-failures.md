---
title: 'Fix Background Agents Failing Due to Server Restarts'
type: 'bugfix'
created: '2026-08-06'
status: 'done'
baseline_commit: 'd1ccde648065f5cda362bddc48020a7d94a4fd75'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Background workflow agent runs (`agy` / `claude` child processes) fail with `Run marked as FAILED due to process restart/termination.` when nodemon triggers server restarts. This occurs primarily because signal handlers in `server/index.js` execute `process.kill(process.pid, 'SIGUSR2')`, which is unsupported on Windows (`process.platform === 'win32'`) and throws an unhandled `Error: Unknown signal: SIGUSR2`, causing node to crash abruptly with exit code 1. Additionally, on POSIX, calling `process.kill` inside a `SIGUSR2` event handler without removing the listener risks infinite event loop recursion.

**Approach:** Update signal restart handling in `server/index.js` to execute a cross-platform, graceful process exit (`process.exit(0)` when running under nodemon on Windows or POSIX after running cleanups), preventing node from throwing signal exceptions during nodemon restarts while preserving active run restart deferral.

## Boundaries & Constraints

**Always:** Ensure server restart logic handles nodemon restarts gracefully on both Windows (`win32`) and POSIX platforms without throwing unhandled signal exceptions. Ensure active runs remain protected via deferred restart until completion.

**Ask First:** Any changes that alter public API signatures or database schema.

**Never:** Use `process.kill(process.pid, 'SIGUSR2')` on Windows platforms where Node.js throws `Error: Unknown signal: SIGUSR2`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Server restart signal on Windows | Nodemon emits SIGUSR2 (or idle restart) on Windows | Server cleans up PID file/runs and exits cleanly with code 0; nodemon re-spawns server | N/A |
| Deferred restart after active run completes | Server receives restart signal during active run, run completes | Server logs deferred restart completion and exits cleanly with code 0; nodemon re-spawns server | N/A |

</frozen-after-approval>

## Code Map

- `server/index.js` -- Defines server process signal handling (`SIGUSR2`, `SIGTERM`, `SIGINT`) and deferred restart logic (`checkPendingRestart`).
- `test/server-startup.test.js` -- Contains server startup, nodemon configuration, and process lifecycle regression tests.

## Tasks & Acceptance

**Execution:**
- [x] `server/index.js` -- Update restart signal handling -- Replace platform-unsafe `process.kill(process.pid, 'SIGUSR2')` with cross-platform clean exit logic (`process.exit(0)` after `shutdown()`) so nodemon restarts the process cleanly without throwing signal errors on Windows or looping on POSIX.
- [x] `test/server-startup.test.js` -- Add regression test -- Add tests verifying that deferred restart logic and `SIGUSR2` signal handlers execute cleanly without throwing signal exceptions.

**Acceptance Criteria:**
- Given a running server under nodemon on Windows or POSIX, when a restart is triggered (idle or deferred after an active run), then the process exits cleanly and restarts without throwing `Error: Unknown signal: SIGUSR2` or marking completed runs as FAILED.

## Design Notes

On Windows, Node.js `process.kill()` does not support signal string names such as `'SIGUSR2'` and throws an `Error: Unknown signal: SIGUSR2`. Nodemon manages the process lifecycle by monitoring the child process exit; calling `process.exit(0)` after `shutdown()` allows nodemon to detect process termination and re-spawn Node smoothly across all operating systems.

## Verification

**Commands:**
- `npm test -- test/server-startup.test.js` -- expected: All server startup and nodemon restart tests pass.
- `npm test` -- expected: Full test suite passes without regressions.

## Suggested Review Order

**Server Process Signal Restart Handling**

- Implement platform-safe executeRestart() using process.exit(0) on Windows and listener removal on POSIX
  [`index.js:1553`](../../server/index.js#L1553)

**Automated Regression Testing**

- Add test asserting platform-safe check for win32 and clean process.exit(0) restart
  [`server-startup.test.js:209`](../../test/server-startup.test.js#L209)
