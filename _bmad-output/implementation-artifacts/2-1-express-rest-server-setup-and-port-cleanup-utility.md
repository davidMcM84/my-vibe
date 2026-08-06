---
baseline_commit: NO_VCS
---

# Story 2.1: Express REST Server Setup & Port Cleanup Utility

Status: done

## Story

As a developer,
I want an Express backend server running on port 3001 with synchronous `better-sqlite3` access and an automated port cleanup utility,
so that backend REST APIs are available with low latency and zero `EADDRINUSE` port collision errors during development restarts.

## Acceptance Criteria

1. **Given** the MyVibe backend application package, **When** `npm run dev` or the server script starts (via `predev` lifecycle hook or explicit command), **Then** `scripts/clean-ports.js` executes automatically and releases any active or stuck processes listening on ports 3000 and 3001 on both Windows and Unix platforms (AD-7).
2. **And** `scripts/clean-ports.js` removes the `.vibe/server.pid` lockfile if present.
3. **And** an Express REST API server boots on port 3001 connected to `.vibe/project.db` via `better-sqlite3` native driver (`server/db.js` & `server/index.js`) (FR-4, AD-2).
4. **And** `GET /api/health` endpoint responds with `{ status: "ok", port: 3001, database: "connected" }` and HTTP 200 within < 20ms (NFR-2).
5. **And** Express middleware (`cors`, `express.json()`, error handling middleware) is properly configured so unhandled route errors return formatted JSON `{ error: message }` without crashing the server process.

## Tasks / Subtasks

- [x] Task 1: Port Cleanup & Pre-Dev Lifecycle Hook (`scripts/clean-ports.js` & `package.json`) (AC: #1, #2)
  - [x] Subtask 1.1: Verify cross-platform port killing logic in `scripts/clean-ports.js` (`netstat -ano | findstr :<port>` + `taskkill /F /PID` for Windows; `fuser -k <port>/tcp` for Unix).
  - [x] Subtask 1.2: Ensure `.vibe/server.pid` lockfile deletion logic safely handles missing file / directory states without throwing.
  - [x] Subtask 1.3: Validate `"predev": "node scripts/clean-ports.js"` and `"clean-ports": "node scripts/clean-ports.js"` hooks in `package.json`.
- [x] Task 2: Express REST Server Core Bootstrap (`server/index.js` & `server/db.js`) (AC: #3, #4, #5)
  - [x] Subtask 2.1: Verify Express server initialization, middleware setup (`cors()`, `express.json()`), and port configuration (`PORT = process.env.PORT || 3001`).
  - [x] Subtask 2.2: Add/verify `GET /api/health` endpoint returning health status, port, and database connectivity check.
  - [x] Subtask 2.3: Add centralized JSON error handling middleware (`(err, req, res, next) => res.status(500).json({ error: err.message })`) at bottom of route definitions.
  - [x] Subtask 2.4: Ensure server startup writes PID to `.vibe/server.pid` on launch and cleans it up on process SIGINT/SIGTERM gracefully.
- [x] Task 3: Server & Port Cleanup Unit/Integration Tests (`test/server-startup.test.js`) (AC: #1, #2, #3, #4, #5)
  - [x] Subtask 3.1: Create `test/server-startup.test.js` to verify server HTTP boot, health check response < 20ms, and error handling middleware.
  - [x] Subtask 3.2: Verify port cleanup script execution when ports are bound.
  - [x] Subtask 3.3: Verify all test suite specs remain green (`npm test`).

## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-2 (Express REST API Backend - Port 3001)**: Backend services run via Express on port 3001. All database access uses synchronous native calls via `better-sqlite3` (`server/db.js`). API response time must remain < 20ms for standard queries (NFR-2).
- **AD-7 (Process Execution & Port Cleanup)**: Pre-dev lifecycle hook runs `node scripts/clean-ports.js` to kill lingering processes on 3000/3001 before `concurrently` launches `server` (nodemon) and `client` (vite).
- **AD-1 (Single Local SQLite DB)**: Synchronous database connection to `.vibe/project.db` with `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL`.
- **AD-3 (Dynamic Master Prompt Bridge)**: DB initialization or DDL migrations trigger dynamic re-rendering of `MYVIBE.md` via `db.regeneratePromptBridge(db)`.

### Existing Code Analysis & Guardrails

- [`scripts/clean-ports.js`](file:///D:/Code/Projects/my-vibe/scripts/clean-ports.js) (UPDATE/VERIFY): Already checks ports 3000 and 3001, kills processes using netstat/taskkill on Windows and fuser on Unix, and unlinks `.vibe/server.pid`. Ensure error handling when PID file is locked or missing.
- [`server/index.js`](file:///D:/Code/Projects/my-vibe/server/index.js) (UPDATE): Express app setup exists. Add explicit `/api/health` endpoint if missing or verify implementation. Ensure PID tracking in `.vibe/server.pid` and graceful shutdown hooks (`process.on('SIGINT')`, `process.on('SIGTERM')`).
- [`server/db.js`](file:///D:/Code/Projects/my-vibe/server/db.js) (UPDATE/PRESERVE): Ensure connection timeout (5000ms), WAL mode, foreign keys ON, and export of `db` + `regeneratePromptBridge`.
- [`package.json`](file:///D:/Code/Projects/my-vibe/package.json) (PRESERVE): `predev` script calls `node scripts/clean-ports.js`. `dev` script calls `concurrently "npm run server" "npm run client"`.

### Project Structure Notes

- Alignment with unified project structure:
  - [`server/db.js`](file:///D:/Code/Projects/my-vibe/server/db.js) -> Database instantiation & DDL schema
  - [`server/index.js`](file:///D:/Code/Projects/my-vibe/server/index.js) -> Express HTTP REST API
  - [`scripts/clean-ports.js`](file:///D:/Code/Projects/my-vibe/scripts/clean-ports.js) -> Port cleanup utility
  - `test/server-startup.test.js` -> Server startup & health test suite

### References

- [Architecture Spine](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md#AD-2)
- [Epics Breakdown](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/epics.md#Story-2.1)
- [Previous Story 1.4](file:///D:/Code/Projects/my-vibe/_bmad-output/implementation-artifacts/1-4-local-sqlite-mcp-tool-server.md)

## Dev Agent Record

### Agent Model Used

Gemini 3.6 Flash (High)

### Debug Log References

- RED phase: `node --test test/server-startup.test.js` → 3 failures as expected (`/api/health` 404, error responses were HTML not JSON). clean-ports tests passed immediately (existing logic already correct).
- GREEN phase: same command → 6/6 pass. Full regression: `npm test` → 42/42 pass.
- Note: repo has no commits yet (unborn HEAD), so `baseline_commit` recorded as `NO_VCS`.
- Note: Unix `fuser -k` branch of clean-ports verified by inspection only — dev machine is win32; the Windows branch is exercised live by tests.

### Completion Notes List

- Story file created for Story 2.1: Express REST Server Setup & Port Cleanup Utility.
- Implementation plan: most infrastructure pre-existed (clean-ports, Express bootstrap, PID lockfile, SIGINT/SIGTERM cleanup); gaps were `GET /api/health` and centralized error middleware. Followed red-green-refactor: authored failing tests first, then implemented.
- Added `GET /api/health` to `server/index.js`: runs `SELECT 1` against better-sqlite3 and returns `{ status: "ok", port: 3001, database: "connected" }` with HTTP 200 (AC #4); returns 500 `{ status: "error", database: "disconnected" }` if the DB check throws.
- Added centralized JSON error-handling middleware at the bottom of the route stack (AC #5): returns `err.status || 500` with `{ error: message }`; guards `res.headersSent`. Verified via malformed-JSON request — server responds JSON and stays alive.
- Hardened Windows port matching in `scripts/clean-ports.js`: `findstr :3001` substring-matches ports like `:30011`, so PID rows are now filtered to local addresses ending in the exact target port before `taskkill`.
- Verified (no changes needed): `server/db.js` (5000ms timeout, WAL, foreign_keys ON, `regeneratePromptBridge` export), `package.json` `predev`/`clean-ports` hooks, PID lockfile write-on-listen and cleanup on SIGINT/SIGTERM/exit.
- Tests: `test/server-startup.test.js` (6 specs) covers clean-ports no-op safety, killing a bound port + stale pid removal, server boot + PID file content, health payload/latency (<20ms, best-of-5 after warm-up), JSON error handling survival, and cleanup killing a live server. Full suite 42/42 green.

### File List

- `_bmad-output/implementation-artifacts/2-1-express-rest-server-setup-and-port-cleanup-utility.md` (UPDATE)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE)
- `server/index.js` (UPDATE — added `/api/health` endpoint and centralized JSON error middleware)
- `scripts/clean-ports.js` (UPDATE — exact-port match filter for Windows netstat rows)
- `test/server-startup.test.js` (NEW — server startup, health, error-handling, and port-cleanup test suite)

## Change Log

- 2026-08-04: Implemented Story 2.1 — added `GET /api/health` and centralized JSON error middleware to `server/index.js`, hardened Windows port matching in `scripts/clean-ports.js`, added `test/server-startup.test.js` (6 specs). All 42 project tests pass. Status → review.

### Review Findings

- [x] [Review][Patch] Windows netstat PID parsing trailing CRLF cleanup [`scripts/clean-ports.js`:12]
- [x] [Review][Patch] Fallback for macOS port cleanup (`lsof` fallback when `fuser` unavailable) [`scripts/clean-ports.js`:42]
- [x] [Review][Patch] Centralized error middleware fallback for errors lacking `.message` property [`server/index.js`:493]
- [x] [Review][Patch] Non-EADDRINUSE server listen error handling process exit [`server/index.js`:520]
- [x] [Review][Patch] Test helper child process `once('error')` handling [`test/server-startup.test.js`:27]
- [x] [Review][Defer] Pre-existing unauthenticated `/api/sql` endpoint, open CORS policy, and inline query preparation [`server/index.js`] — deferred, pre-existing

