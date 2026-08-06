---
baseline_commit: NO_VCS
---

# Story 1.4: Local SQLite MCP Tool Server (`sqlite-mcp`)

| Property | Value |
|---|---|
| **Status** | `done` |
| **Story Key** | `1-4-local-sqlite-mcp-tool-server` |
| **Epic** | Epic 1: Project Scaffolding & Master Prompt Bridge Engine |

## Story

As a tool-enabled AI agent (such as Antigravity / AGY),
I want a local MCP-compliant tool server (`sqlite-mcp`) connected to `.vibe/project.db`,
so that I can query and mutate project entities directly via structured tool calls.

## Acceptance Criteria

1. **Given** an AI agent operating with Model Context Protocol support, **When** the agent connects to `sqlite-mcp` or invokes tools via JSON-RPC stdio protocol, **Then** `sqlite-mcp` responds with available tools `vibe_execute_sql`, `vibe_read_stories`, and `vibe_log_persona_action` (FR-8, AD-4).
2. **And** `vibe_execute_sql` executes SQL queries (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) synchronously against `.vibe/project.db` using `better-sqlite3`, returning JSON output with rows, column names, affected row count, or error messages.
3. **And** `vibe_read_stories` allows querying stories by status, epic_id, or project_id, returning structured story records with subtask breakdowns.
4. **And** `vibe_log_persona_action` explicitly records persona execution details (`persona_name`, `action_type`, `summary`, `sql_statements_executed`) into the `persona_logs` table (AD-6).
5. **And** the `sqlite-mcp` entry point (`server/mcp.js`) communicates via stdio JSON-RPC 2.0 (compatible with standard MCP client initialization and tool execution messages) and handles errors gracefully without crashing process stream.
6. **And** `myvibe mcp` or `npx myvibe mcp` CLI command launches the MCP tool server binary (`server/mcp.js`).

## Tasks / Subtasks

- [x] Task 1: Build MCP Server Core Module (`server/mcp.js`) (AC: #1, #2, #3, #4, #5)
  - [x] Subtask 1.1: Implement stdio JSON-RPC 2.0 message parser and handler for MCP protocol (`initialize`, `notifications/initialized`, `tools/list`, `tools/call`, `ping`).
  - [x] Subtask 1.2: Implement `vibe_execute_sql` tool handler: validates SQL input, executes via `better-sqlite3`, returns `{ columns, rows, changes, lastInsertRowid }` or formatted SQL error.
  - [x] Subtask 1.3: Implement `vibe_read_stories` tool handler: accepts optional filters (`status`, `epic_id`, `project_id`, `story_key`), queries `stories` and associated `tasks`, returning formatted JSON.
  - [x] Subtask 1.4: Implement `vibe_log_persona_action` tool handler: validates inputs (`persona_name`, `action_type`, `summary`, `sql_statements_executed`), generates UUID primary key, inserts record into `persona_logs`, returning success status and inserted log ID.
  - [x] Subtask 1.5: Wire tool handlers to `tools/list` schema definitions (specifying tool names, descriptions, input JSON schemas).
- [x] Task 2: Add CLI & Package Integration (`bin/myvibe.js` & `package.json`) (AC: #6)
  - [x] Subtask 2.1: Add `mcp` command handler in `bin/myvibe.js` to run `server/mcp.js`.
  - [x] Subtask 2.2: Add `"mcp": "node server/mcp.js"` script in `package.json` and add executable bin entry for `sqlite-mcp`.
- [x] Task 3: Verification & Integration Test (AC: #1, #2, #3, #4, #5, #6)
  - [x] Subtask 3.1: Test JSON-RPC `tools/list` request to verify tool registration (`vibe_execute_sql`, `vibe_read_stories`, `vibe_log_persona_action`).
  - [x] Subtask 3.2: Test JSON-RPC `tools/call` for `vibe_execute_sql` with `SELECT` and `UPDATE` statements.
  - [x] Subtask 3.3: Test JSON-RPC `tools/call` for `vibe_read_stories` and `vibe_log_persona_action`.
  - [x] Subtask 3.4: Verify `node bin/myvibe.js mcp` executes stdio JSON-RPC loop cleanly without error.

### Review Findings

- [x] [Review][Patch] Fix potential secondary TypeError on invalid/primitive JSON-RPC frames [server/mcp.js:205,513]
- [x] [Review][Patch] Handle null arguments object in MCP tool handlers to prevent null dereference [server/mcp.js:116,140,195]
- [x] [Review][Patch] Safely serialize BigInt values in vibe_execute_sql SELECT query row sets [server/mcp.js:98]
- [x] [Review][Patch] Strip block comments before regex check in auditSqlMutation [server/mcp.js:81]
- [x] [Review][Patch] Catch EPIPE errors on process.stdout to prevent crash on unpipe [server/mcp.js:175]
- [x] [Review][Defer] Pre-existing unescaped SQL string interpolation in bin/myvibe.js [bin/myvibe.js:142] — deferred, pre-existing
- [x] [Review][Defer] Pre-existing missing null guard on skill.system_prompt in bin/myvibe.js [bin/myvibe.js:125] — deferred, pre-existing
- [x] [Review][Defer] Pre-existing malformed SQL statement written to audit log in myvibe init [bin/myvibe.js:212] — deferred, pre-existing



## Dev Notes

### Architecture & System Invariants

- **AD-4 (Native Model Context Protocol Tool Integration - `sqlite-mcp`)**: The system must provide a local MCP-compliant tool server (`sqlite-mcp`) exposing standard tools (`vibe_execute_sql`, `vibe_read_stories`, `vibe_log_persona_action`). Tool-capable AI agents execute state changes via these structured MCP functions.
- **AD-1 (Single Local SQLite DB)**: Connects synchronously to `.vibe/project.db` using `better-sqlite3`. Foreign keys (`PRAGMA foreign_keys = ON;`) and WAL mode (`PRAGMA journal_mode = WAL;`) enabled.
- **AD-6 (Mandatory Persona Audit Trail Logging)**: State updates performed via `vibe_log_persona_action` or state-mutating SQL calls via `vibe_execute_sql` insert records into `persona_logs`.
- **JSON-RPC Stdio Transport**: Standard MCP stdio interface reads line-delimited JSON-RPC 2.0 messages from stdin and writes responses to stdout. Diagnostic log messages must be directed to `console.error` (stderr) so stdin/stdout text streams remain clean for JSON-RPC parsing.

### Tool Definitions & Schemas

1. **`vibe_execute_sql`**
   - Description: Execute a raw SQL query or mutation against `.vibe/project.db`.
   - Input Schema: `{ "sql": { "type": "string", "description": "SQL statement to execute" }, "params": { "type": "array", "description": "Optional SQL bind parameters" } }`
   - Output: `{ "ok": true, "columns": [...], "rows": [...], "changes": number, "lastInsertRowid": number }`

2. **`vibe_read_stories`**
   - Description: Read stories and tasks from `.vibe/project.db` with optional filtering.
   - Input Schema: `{ "status": { "type": "string" }, "epic_id": { "type": "string" }, "project_id": { "type": "string" }, "story_key": { "type": "string" } }`
   - Output: `{ "ok": true, "count": number, "stories": [...] }`

3. **`vibe_log_persona_action`**
   - Description: Log an AI persona action and executed SQL into `persona_logs`.
   - Input Schema: `{ "persona_name": { "type": "string" }, "action_type": { "type": "string" }, "summary": { "type": "string" }, "sql_statements_executed": { "type": "string" }, "project_id": { "type": "string" } }`
   - Output: `{ "ok": true, "log_id": "string", "message": "Persona action logged successfully" }`

### Source Files to Touch

- [`server/mcp.js`](file:///D:/Code/Projects/my-vibe/server/mcp.js) (NEW): Standalone MCP tool server communicating via stdio JSON-RPC.
- [`bin/myvibe.js`](file:///D:/Code/Projects/my-vibe/bin/myvibe.js) (UPDATE): Add `mcp` command handler (`myvibe mcp`).
- [`package.json`](file:///D:/Code/Projects/my-vibe/package.json) (UPDATE): Add `mcp` npm script and `sqlite-mcp` bin target.

### References

- [Architecture Spine](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md#AD-4)
- [Epics Breakdown](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/epics.md#Story-1.4)
- [PRD Specification](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/prds/prd-MyVibe-2026-08-03/prd.md#FR-8)

## Dev Agent Record

### Agent Model Used

Gemini 3.6 Flash (High)

### Debug Log References

- Red phase: all 11 tests in `test/mcp-server.test.js` failed before implementation (missing `server/mcp.js`, CLI fell through to help output, no package wiring).
- Green phase: 11/11 MCP tests pass; full regression suite 36/36 pass (`npm test`).

### Implementation Plan

- Reused `server/db.js` as the single connection module (AD-1 pragmas, schema init, seed) — it writes nothing to stdout, keeping the JSON-RPC stream clean.
- `server/mcp.js` reads line-delimited JSON-RPC 2.0 via `node:readline`; handles `initialize`, `notifications/initialized`, `tools/list`, `tools/call`, `ping`; unknown methods → `-32601`, malformed JSON → `-32700`, unknown tool → `-32602`. All diagnostics go to stderr.
- `vibe_execute_sql` uses `stmt.reader` to branch SELECT (`.all()` + `columns()`) vs mutation (`.run()`); tool failures return `{ ok: false, error }` with MCP `isError: true` and never crash the process (AC #5). `lastInsertRowid` is stringified when BigInt so JSON serialization never throws.
- AD-6: successful state-mutating SQL through `vibe_execute_sql` auto-inserts a `persona_logs` audit record (`persona_name: 'sqlite-mcp'`, `action_type: 'SQL_MUTATION'`) attached to the active project; direct mutations of `persona_logs` itself are skipped to avoid recursive noise.
- `vibe_read_stories` builds a parameterized WHERE clause from the four whitelisted filters and attaches each story's `tasks` ordered by `task_order`.
- `vibe_log_persona_action` validates required string fields, generates a UUID v4 primary key, defaults `project_id` to the active project, and returns `{ ok, log_id, message }`.
- CLI `mcp` command deliberately skips `printHeader()` — the banner would corrupt the stdout JSON-RPC stream.

### Completion Notes List

- Story file created for Story 1.4: Local SQLite MCP Tool Server (`sqlite-mcp`).
- Includes full acceptance criteria, tasks/subtasks, MCP tool schema contracts, stdio transport rules, and file touch list.
- Implemented `server/mcp.js` stdio MCP tool server exposing `vibe_execute_sql`, `vibe_read_stories`, and `vibe_log_persona_action` per the Dev Notes schema contracts (AC #1–#5).
- Wired `myvibe mcp` CLI command, `npm run mcp` script, and `sqlite-mcp` bin entry (AC #6).
- Added `test/mcp-server.test.js`: 11 integration tests driving the real server process over stdio, covering handshake, tool registration, SELECT/UPDATE execution, AD-6 audit logging, story filtering with subtasks, persona logging, validation failures, transport error codes, and CLI launch. All acceptance criteria verified by passing tests; no regressions (36/36 suite green).

### File List

- `_bmad-output/implementation-artifacts/1-4-local-sqlite-mcp-tool-server.md` (UPDATE)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE)
- `server/mcp.js` (NEW)
- `bin/myvibe.js` (UPDATE)
- `package.json` (UPDATE)
- `test/mcp-server.test.js` (NEW)

## Change Log

- 2026-08-04: Implemented Story 1.4 — local `sqlite-mcp` MCP tool server (`server/mcp.js`) with stdio JSON-RPC 2.0 transport, three vibe tools, AD-6 audit logging, CLI/package integration (`myvibe mcp`, `npm run mcp`, `sqlite-mcp` bin), and 11 integration tests. Status → review.
