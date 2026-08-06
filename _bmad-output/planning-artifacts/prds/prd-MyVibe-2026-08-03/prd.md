---
title: MyVibe — Local SQL-Backed BMAD Vibe-Coding Framework
status: final
created: 2026-08-03
updated: 2026-08-03
---

# PRD: MyVibe — Local SQL-Backed BMAD Vibe-Coding Framework

## 0. Document Purpose
This PRD establishes the core requirements, system architecture, database specifications, master prompt bridge contract, and interactive web dashboard features for **MyVibe**. It is intended for software engineers, product managers, and AI agent orchestrators operating under the BMAD methodology. This document synthesizes existing inputs from [`product-brief-myvibe.md`](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/product-brief-myvibe.md) and [`MYVIBE.md`](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/MYVIBE.md).

## 1. Vision
Traditional AI-assisted software development using the BMAD framework relies on numerous Markdown files scattered across folders (`_bmad-output/planning-artifacts/`, `docs/`, `epics/`, `stories/`). While Markdown is human-readable, managing multi-file context during rapid "vibe coding" leads to severe context drift, token bloat, and a lack of real-time project visibility.

**MyVibe** solves this by shifting BMAD project state from scattered flat files to a **centralized local SQLite relational database** (`.vibe/project.db`), interfaced through a **single master prompt bridge file (`MYVIBE.md`)**, and visualized via a modern **React Web Dashboard**. By mandating explicit SQL state updates from AI agents, MyVibe delivers a deterministic, queryable single source of truth for rapid AI-assisted development.

## 2. Target User

### 2.1 Jobs To Be Done
- **Maintain Deterministic Project Context:** As a developer/vibe coder using AI agents, I want a queryable relational database holding project state so that context window limits do not cause drift or hallucinated ticket states.
- **Single Prompt Entry Point:** As an AI agent user, I want a single master prompt file (`MYVIBE.md`) embedding the DDL schema and persona hooks so I can initialize any LLM session in one step.
- **Visual Progress Tracking:** As a project owner or developer, I want a visual Kanban board and persona activity log viewer to monitor real-time project velocity and agent execution logs without reading raw files.

### 2.2 Non-Users (v1)
- **Multi-Tenant Enterprise Organizations:** v1 is explicitly built for local, single-developer / solo vibe coding projects, not multi-tenant cloud-hosted SaaS teams. [ASSUMPTION: Remote team sync and multi-tenant auth are deferred to post-v1]

### 2.3 Key User Journeys

- **UJ-1. Developer bootstraps a new project with MyVibe.**
  - **Persona + context:** Alex, a developer starting a new AI-assisted web application using BMAD methodology.
  - **Entry state:** Developer runs the initialization command inside a clean repository directory.
  - **Path:** Developer executes `npx myvibe init`. The CLI creates `.vibe/project.db` with standard SQLite DDL tables and writes `MYVIBE.md` populated with project metadata and schema references.
  - **Climax:** Alex opens `MYVIBE.md` or points the AI assistant (e.g. Antigravity) to it, instantly establishing project rules and database state access.
  - **Resolution:** The project is ready for vibe coding; database state is primed and queryable.

- **UJ-2. AI Agent (`@amelia`) executes a story and updates database state.**
  - **Persona + context:** AI Developer Persona (`@amelia`) implementing a feature story.
  - **Entry state:** `@amelia` reads `MYVIBE.md` instructions and executes a SQL fetch query (`SELECT * FROM stories WHERE status = 'IN_PROGRESS';`).
  - **Path:** `@amelia` writes code for the story, runs test verification commands, updates story subtasks to `COMPLETED` via SQL `UPDATE`, marks story status as `DONE`, and writes an entry into `persona_logs`.
  - **Climax:** Database state immediately reflects completed story and subtask progress.
  - **Resolution:** Web dashboard updates instantly via WebSocket/polling, displaying progress metrics to the developer.

- **UJ-3. Developer inspects real-time velocity and persona logs on the Web Dashboard.**
  - **Persona + context:** Alex monitoring progress during an active coding session.
  - **Entry state:** Alex opens `http://localhost:3000` in the browser.
  - **Path:** Alex reviews the Kanban board to verify story progression, views sprint completion charts rendered via Recharts, and opens the Persona Log Inspector to inspect SQL statements executed by `@amelia`.
  - **Climax:** Alex gets complete visibility into agent decisions and progress without opening terminal logs or text files.
  - **Resolution:** Alex prioritizes the next backlog item directly on the dashboard.

## 3. Glossary

- **MyVibe Engine** — The core CLI and server application that initializes local SQLite databases and serves the dashboard and prompt generator.
- **Master Prompt Bridge (`MYVIBE.md`)** — A generated, top-level Markdown file acting as the primary instruction set and DDL reference for AI agents.
- **Local Context Database (`.vibe/project.db`)** — The SQLite database storing all project entities (`projects`, `sprints`, `epics`, `stories`, `tasks`, `architecture_invariants`, `persona_logs`).
- **Persona Hook** — A predefined handle (e.g., `@mary`, `@winston`, `@amelia`, `@john`, `@paige`) associated with specific SQL query templates and operational directives.
- **State Mutation Directive** — The strict instruction within `MYVIBE.md` forcing AI agents to execute SQL `UPDATE` / `INSERT` statements when mutating work items.

## 4. Features

### 4.1 Local Relational Storage & Database Scaffolder
**Description:** Provides single-step initialization of local SQLite database files and transparent schema migration. Realizes UJ-1.

**Functional Requirements:**

#### FR-1: Project Initialization & SQLite Setup
The system must create `.vibe/project.db` with zero external database server dependencies upon running initialization command. Realizes UJ-1.
**Consequences (testable):**
- Running initialization creates `.vibe/project.db` file containing all 7 required schema tables.
- Database operations require no running background daemon outside the local application process.

#### FR-2: SQLite DDL Schema Management
The system must enforce the canonical 7-table schema (`projects`, `sprints`, `epics`, `stories`, `tasks`, `architecture_invariants`, `persona_logs`) with foreign key constraints and automatic timestamp defaults. Realizes UJ-1, UJ-2.
**Consequences (testable):**
- Cascading deletes function as defined (deleting an epic cascades to stories and subtasks).
- Invalid status values trigger schema constraint failures or application-level validation errors.

### 4.2 Master Prompt Generator & MCP Bridge (`MYVIBE.md` & `sqlite-mcp`)
**Description:** Automatically generates and updates `MYVIBE.md` at the project root containing mandatory execution rules, DDL schema reference, and persona hooks, while serving a local SQLite MCP (Model Context Protocol) tool server (`sqlite-mcp`) for tool-capable AI agents. Realizes UJ-1, UJ-2.

**Functional Requirements:**

#### FR-3: Prompt File Generation & Full Dynamic Regeneration
The system must construct `MYVIBE.md` containing mandatory AI execution directives, full SQLite DDL, and persona prompt hooks (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`). Furthermore, the system must automatically re-generate `MYVIBE.md` completely whenever schema migrations or table updates occur on `.vibe/project.db`. Realizes UJ-1.
**Consequences (testable):**
- Generated `MYVIBE.md` includes explicit SQL query templates for each persona handle.
- Directives explicitly mandate SQL `UPDATE` execution upon story state transitions.
- Running a schema migration immediately triggers a complete re-render of `MYVIBE.md` to ensure zero DDL drift.

#### FR-8: Local SQLite MCP Tool Server (`sqlite-mcp`)
The system must provide an MCP-compliant tool server allowing tool-enabled AI agents (such as Antigravity / AGY) to run SQL queries and mutations directly against `.vibe/project.db`. Realizes UJ-2.
**Consequences (testable):**
- Exposes tools like `vibe_execute_sql`, `vibe_read_stories`, and `vibe_log_persona_action`.
- AI agents with MCP support can perform database state updates via structured function calls.

### 4.3 Backend REST API Server
**Description:** A local Node.js Express server with `better-sqlite3` driver providing high-performance HTTP endpoints for project entity CRUD and state management. Realizes UJ-2, UJ-3.

**Functional Requirements:**

#### FR-4: Entity REST APIs
The system must provide REST API endpoints for Projects, Sprints, Epics, Stories, Tasks, Invariants, and Persona Logs. Realizes UJ-2, UJ-3.
**Consequences (testable):**
- `GET /api/stories?status=IN_PROGRESS` returns matching active stories in JSON format in < 20ms.
- `POST /api/persona-logs` records agent execution details and returns HTTP 201 Created.

### 4.4 Interactive Visual Dashboard (Web App)
**Description:** A responsive React SPA enabling visual management of sprints, drag-and-drop Kanban boards, and persona log auditing. Realizes UJ-3.

**Functional Requirements:**

#### FR-5: Project & Sprint Metrics Overview
The system must display project health, active sprint progress bars, velocity metrics, and epic breakdowns using Recharts visualization. Realizes UJ-3.
**Consequences (testable):**
- Sprint progress updates dynamically based on story completion states.

#### FR-6: Interactive Drag-and-Drop Kanban Board
The system must render stories and tasks categorized into status columns (`BACKLOG`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`) and support drag-and-drop status mutations. Realizes UJ-3.
**Consequences (testable):**
- Dragging a story card from `IN_PROGRESS` to `DONE` immediately executes a SQL `UPDATE` call to `.vibe/project.db`.

#### FR-7: Persona Activity & Audit Log Viewer
The system must present a filterable, real-time activity timeline showing persona actions, timestamps, summaries, and executed SQL statements. Realizes UJ-3.
**Consequences (testable):**
- Filtering by persona (e.g. `@amelia`) narrows log entries strictly to that persona's actions.

## 5. Non-Goals (Explicit)

- **Cloud Multi-Tenant SaaS Hosting:** MyVibe v1 will NOT provide cloud database hosting or multi-user access control. [NON-GOAL for v1]
- **Direct LLM API Wrapper / Chat Interface:** MyVibe is NOT a chat interface or LLM API proxy; it relies on external AI coding environments (e.g., Antigravity, Claude Code, Cursor) reading `MYVIBE.md` and querying SQLite. [NON-GOAL for v1]
- **No Heavy ORM Dependencies:** MyVibe will NOT use complex ORMs (e.g., Prisma or TypeORM); it relies on synchronous, light-weight `better-sqlite3` queries for maximum speed and simplicity. [NON-GOAL for v1]

## 6. MVP Scope

### 6.1 In Scope
- Single-command initialization CLI (`npx myvibe init`).
- Local SQLite database engine (`.vibe/project.db`) with 7 core tables.
- Auto-generated `MYVIBE.md` master prompt bridge.
- Local SQLite MCP tool server (`sqlite-mcp`) for tool-enabled agents.
- Express backend REST API (`better-sqlite3`).
- React + Vite + Tailwind CSS Web Dashboard (Overview, Kanban board, Persona log inspector).

### 6.2 Out of Scope for MVP
- Multi-project unified dashboard view (v1 supports single active project workspace).
- Real-time WebSocket subscriptions (v1 uses fast local HTTP polling for dashboard updates).
- Git hook automation for automatic DB backups (deferred to v2).

## 7. Success Metrics

### Primary
- **SM-1 (Setup Time):** Time required to initialize a fresh MyVibe project is < 5 seconds. Validates FR-1, FR-3.
- **SM-2 (Context Drift Elimination):** 0% context drift reported during AI coding sessions using SQL state mutations vs flat Markdown files. Validates FR-2, FR-3, FR-8.

### Secondary
- **SM-3 (Dashboard Response Latency):** Kanban board drag-and-drop state update completes in < 50ms locally. Validates FR-4, FR-6.

### Counter-metrics (do not optimize)
- **SM-C1 (Codebase Bloat):** Total size of `.vibe` directory (excluding logs) must remain under 10MB to avoid repository bloat. Counterbalances FR-2.

## 8. Open Questions

*(All initial open questions have been resolved and incorporated into Section 4 features.)*
- **`MYVIBE.md` Regeneration Policy:** Resolved — Option A (Full Dynamic Regeneration on every schema migration).
- **SQLite MCP Server Scope:** Resolved — Included as FR-8 in MVP scope.

## 9. Assumptions Index

- `[ASSUMPTION: Remote team sync and multi-tenant auth are deferred to post-v1]` — v1 focuses strictly on local single-developer workflows.
- `[ASSUMPTION: SQLite better-sqlite3 driver provides sufficient synchronous throughput for single-user web dashboard polling]` — No external DB service needed.
