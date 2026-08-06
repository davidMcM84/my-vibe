---
stepsCompleted:
  - step-01-validate-prerequisites
  - step-02-design-epics
  - step-03-create-stories
inputDocuments:
  - _bmad-output/planning-artifacts/prds/prd-MyVibe-2026-08-03/prd.md
  - _bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md
  - _bmad-output/planning-artifacts/ux-designs/ux-MyVibe-2026-08-03/DESIGN.md
  - _bmad-output/planning-artifacts/ux-designs/ux-MyVibe-2026-08-03/EXPERIENCE.md
---

# MyVibe - Epic Breakdown

## Overview

This document provides the complete epic and story breakdown for MyVibe, decomposing the requirements from the PRD, UX Design, and Architecture requirements into implementable stories.

## Requirements Inventory

### Functional Requirements

- **FR-1**: Project Initialization & SQLite Setup — System must create `.vibe/project.db` with zero external database server dependencies upon running initialization command (`npx myvibe init`).
- **FR-2**: SQLite DDL Schema Management — System must enforce canonical 7-table schema (`projects`, `sprints`, `epics`, `stories`, `tasks`, `architecture_invariants`, `persona_logs`) with foreign key constraints (`PRAGMA foreign_keys = ON;`) and WAL mode.
- **FR-3**: Prompt File Generation & Full Dynamic Regeneration — System must construct `MYVIBE.md` containing mandatory AI execution directives, full SQLite DDL, and persona prompt hooks (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`). Must automatically re-generate `MYVIBE.md` completely whenever schema migrations occur.
- **FR-4**: Entity REST APIs — Express backend REST API providing endpoints for Projects, Sprints, Epics, Stories, Tasks, Invariants, and Persona Logs with < 20ms response time.
- **FR-5**: Project & Sprint Metrics Overview — Display project health, active sprint progress bars, velocity metrics, and epic breakdowns using Recharts visualization.
- **FR-6**: Interactive Drag-and-Drop Kanban Board — Render stories and tasks categorized into status columns (`BACKLOG`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`) with drag-and-drop status mutations calling `PUT /api/stories/:id`.
- **FR-7**: Persona Activity & Audit Log Viewer — Filterable real-time activity timeline showing persona actions, timestamps, summaries, and executed SQL statements.
- **FR-8**: Local SQLite MCP Tool Server (`sqlite-mcp`) — Provide MCP-compliant tool server allowing tool-enabled AI agents to run SQL queries and mutations (`vibe_execute_sql`, `vibe_read_stories`, `vibe_log_persona_action`).

### NonFunctional Requirements

- **NFR-1**: Performance - Initialization Speed — Setup time to initialize fresh MyVibe project is < 5 seconds.
- **NFR-2**: Performance - REST API Latency — API response execution latency is < 20ms for standard queries.
- **NFR-3**: Performance - Dashboard Interaction Latency — Kanban drag-and-drop state update completes in < 50ms locally.
- **NFR-4**: Footprint Constraint - Database Bloat — Total size of `.vibe` directory (excluding logs) must remain under 10MB.
- **NFR-5**: Accessibility Floor — WCAG AAA contrast floor (`#f1f5f9` text on `#090d16` background), full keyboard navigation, visible focus indicators (`ring-2 ring-indigo-500`), and semantic HTML with descriptive ARIA attributes.

### Additional Requirements

- **AD-1**: Single Local SQLite Database (`.vibe/project.db`) with `PRAGMA foreign_keys = ON;` and `PRAGMA journal_mode = WAL;`.
- **AD-2**: Express REST API Backend running on port 3001 using `better-sqlite3` driver for synchronous query execution.
- **AD-3**: Dynamic Master Prompt Bridge (`MYVIBE.md`) stored at project root and auto-regenerated on database schema updates.
- **AD-4**: Native MCP Tool Integration (`sqlite-mcp`) exposing `vibe_execute_sql`, `vibe_read_stories`, and `vibe_log_persona_action`.
- **AD-5**: React 19 + Vite 6 + Tailwind CSS v4 Dashboard SPA with Recharts and Lucide React icons, updating via fast local REST polling (< 500ms).
- **AD-6**: Mandatory Persona Audit Trail Logging into `persona_logs` for all state mutations by AI personas (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`).
- **AD-7**: Dual-process dev server lifecycle via `concurrently` with automated pre-dev port cleanup (`scripts/clean-ports.js`) targeting ports 3000 and 3001.
- **CLI-1**: Executable CLI entry point at `bin/myvibe.js` for `npx myvibe init`.

### UX Design Requirements

- **UX-DR-1**: Design Token System — Implement dark obsidian palette (`#090d16` background, `rgba(15, 23, 42, 0.75)` glass surface, `rgba(255, 255, 255, 0.08)` border, `#6366f1` indigo primary, `#a855f7` purple accent, `#06b6d4` cyan highlight) and Google Fonts (`Outfit`, `Plus Jakarta Sans`, `JetBrains Mono`).
- **UX-DR-2**: Top Navigation Header — Glassmorphic persistent header with logo, project switcher, 8 surface tab buttons, "+ New Project" button, and "+ New Story" button.
- **UX-DR-3**: Overview Dashboard Surface — High-level metric visualizer featuring sprint progress bars, velocity charts, epic status breakdowns, active invariants list, and recent persona logs.
- **UX-DR-4**: Interactive Kanban Board Surface — 4-column drag-and-drop story board (`BACKLOG`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`) with priority pills, epic tags, agent badges, and status transition controls.
- **UX-DR-5**: Epics & Stories Breakdown Surface — Epic listing and management view with story breakdowns, "+ Create Epic" modal, and "+ Create Story" modal.
- **UX-DR-6**: BMAD Workflows & Prompt Generator Surface — Interactive workflow runner for personas (@mary, @winston, @amelia, @john, @paige) with template prompt generator.
- **UX-DR-7**: Architecture Invariants Surface — Dedicated system rules inspector displaying active rules and "+ Add Invariant" modal/action.
- **UX-DR-8**: Real-Time Persona Log Inspector Surface — Filterable activity stream with persona filters, timestamps, action summaries, and executed SQL code blocks.
- **UX-DR-9**: Master Prompt Bridge Surface — Live Markdown and DDL code viewer with character counter, validation badge, and one-click "Copy `MYVIBE.md` to Clipboard" button with confirmation toast.
- **UX-DR-10**: Interactive SQL Console Surface — Multiline editor with syntax highlighting, `Ctrl + Enter` shortcut, execution latency timer, tabular results display, and error log panel.
- **UX-DR-11**: Project Scaffolding Modal Surface — Glassmorphic modal overlay with Project Name and Vision fields triggering database and `MYVIBE.md` initialization.

### FR Coverage Map

- **FR-1**: Epic 1 — Project Scaffolding & Master Prompt Bridge Engine (CLI `npx myvibe init` & zero-dependency SQLite setup)
- **FR-2**: Epic 1 — Project Scaffolding & Master Prompt Bridge Engine (SQLite DDL schema enforcement across 7 tables)
- **FR-3**: Epic 1 — Project Scaffolding & Master Prompt Bridge Engine (`MYVIBE.md` generation & auto-regeneration on DDL changes)
- **FR-4**: Epic 2 — Core Entity REST API & Real-Time Persona Audit Infrastructure (Express REST API entity CRUD endpoints)
- **FR-5**: Epic 3 — Interactive Visual Dashboard Shell & Project Management Surfaces (Overview metrics, sprint progress bars & velocity charts)
- **FR-6**: Epic 4 — Interactive Drag-and-Drop Kanban Board & Velocity Tracking (4-column Kanban board with instant status updates)
- **FR-7**: Epic 2 & Epic 3 — Persona Audit Infrastructure (Epic 2 backend audit trail logging into `persona_logs`; Epic 3 UI log inspector surface)
- **FR-8**: Epic 1 — Project Scaffolding & Master Prompt Bridge Engine (Local SQLite MCP tool server `sqlite-mcp`)

## Epic List

### Epic 1: Project Scaffolding & Master Prompt Bridge Engine
Developers can initialize local projects via CLI (`npx myvibe init`) or UI modal, creating `.vibe/project.db` with the canonical 7-table SQLite schema (`PRAGMA foreign_keys = ON;`, WAL mode), serving the `sqlite-mcp` tool server for AI agents, and generating an auto-updating `MYVIBE.md` master prompt bridge file.
**FRs covered:** FR-1, FR-2, FR-3, FR-8

### Epic 2: Core Entity REST API & Persona Audit Trail Infrastructure
AI agent personas (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`) and external dashboard clients can query and mutate project entity states (Projects, Sprints, Epics, Stories, Tasks, Invariants, Persona Logs) via an Express REST API on port 3001 with mandatory audit logging in SQLite.
**FRs covered:** FR-4, FR-7

### Epic 3: Interactive Visual Dashboard Shell & Workflow Surfaces
Developers can monitor project health, manage epics and stories, inspect active invariants, view agent audit logs, execute raw SQL queries, and copy generated prompts via a high-contrast obsidian glassmorphic React 19 single-page dashboard.
**FRs covered:** FR-5, FR-7

### Epic 4: Interactive Drag-and-Drop Kanban Board & Velocity Tracking
Developers and AI agent personas can manage story execution lifecycles in real time on a 4-column drag-and-drop Kanban board with optimistic status transitions and live sprint velocity metrics.
**FRs covered:** FR-6

---

## Epic 1: Project Scaffolding & Master Prompt Bridge Engine

Developers can initialize local projects via CLI (`npx myvibe init`) or UI modal, creating `.vibe/project.db` with the canonical 7-table SQLite schema (`PRAGMA foreign_keys = ON;`, WAL mode), serving the `sqlite-mcp` tool server for AI agents, and generating an auto-updating `MYVIBE.md` master prompt bridge file.

### Story 1.1: CLI Initializer & SQLite Database Scaffolder

As a developer,
I want to execute `npx myvibe init` in my project directory,
So that `.vibe/project.db` is created with zero external server dependencies and initialized with the canonical 7-table SQLite schema.

**Acceptance Criteria:**

**Given** a project directory without a `.vibe` folder
**When** the user executes `npx myvibe init` (via `bin/myvibe.js`)
**Then** `.vibe/project.db` is created within 5 seconds (NFR-1)
**And** foreign keys (`PRAGMA foreign_keys = ON;`) and WAL mode (`PRAGMA journal_mode = WAL;`) are enabled
**And** all 7 core tables (`projects`, `sprints`, `epics`, `stories`, `tasks`, `architecture_invariants`, `persona_logs`) are created with foreign key constraints (FR-1, FR-2, AD-1)
**And** a default initial project record is created in the `projects` table.

### Story 1.2: Master Prompt Bridge Generator

As an AI agent user,
I want `MYVIBE.md` generated at the project root upon initialization,
So that AI agents have an immediate master prompt context with DDL schema definitions and persona hooks.

**Given** an initialized `.vibe/project.db` database
**When** the initialization command finishes creating the schema
**Then** `MYVIBE.md` is generated at the project root containing mandatory AI execution directives, full 7-table SQLite DDL reference, and persona prompt hooks (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`) (FR-3, AD-3)
**And** `MYVIBE.md` contains explicit SQL state mutation instructions requiring agents to run `UPDATE` statements when mutating work items.

### Story 1.3: Dynamic Schema Mutation & Prompt Regeneration Engine

As a developer or AI agent,
I want `MYVIBE.md` to automatically re-generate whenever schema migrations or structural updates occur on `.vibe/project.db`,
So that the master prompt bridge never suffers DDL schema drift from the actual database state.

**Given** an existing `MYVIBE.md` file and active `.vibe/project.db`
**When** a database schema migration or structural table update occurs
**Then** the system triggers a full dynamic re-rendering of `MYVIBE.md` at the project root (FR-3, AD-3)
**And** the DDL in `MYVIBE.md` reflects 100% of the updated database tables, columns, and constraints.

### Story 1.4: Local SQLite MCP Tool Server (`sqlite-mcp`)

As a tool-enabled AI agent (such as Antigravity / AGY),
I want a local MCP-compliant tool server (`sqlite-mcp`) connected to `.vibe/project.db`,
So that I can query and mutate project entities directly via structured tool calls.

**Given** an AI agent operating with Model Context Protocol support
**When** the agent invokes `vibe_execute_sql`, `vibe_read_stories`, or `vibe_log_persona_action`
**Then** the `sqlite-mcp` tool server executes the query synchronously against `.vibe/project.db` (FR-8, AD-4)
**And** returns structured JSON output containing query results or execution status.

---

## Epic 2: Core Entity REST API & Persona Audit Trail Infrastructure

AI agent personas (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`) and external dashboard clients can query and mutate project entity states (Projects, Sprints, Epics, Stories, Tasks, Invariants, Persona Logs) via an Express REST API on port 3001 with mandatory audit logging in SQLite.

### Story 2.1: Express REST Server Setup & Port Cleanup Utility

As a developer,
I want an Express backend server running on port 3001 with synchronous `better-sqlite3` access and an automated port cleanup utility,
So that backend REST APIs are available with low latency and zero `EADDRINUSE` port collision errors during development restarts.

**Acceptance Criteria:**

**Given** the MyVibe backend application package
**When** `npm run dev` or the server script starts
**Then** `scripts/clean-ports.js` runs automatically to release any stuck processes on ports 3000 and 3001 (AD-7)
**And** an Express REST API server boots on port 3001 connected to `.vibe/project.db` via `better-sqlite3` native driver (`server/db.js` & `server/index.js`) (FR-4, AD-2).

### Story 2.2: Projects, Sprints & Epics Entity REST APIs

As a client or AI agent,
I want HTTP REST endpoints for Projects, Sprints, and Epics,
So that project organizational structures can be retrieved and updated over HTTP with < 20ms execution latency.

**Acceptance Criteria:**

**Given** a running Express backend server on port 3001
**When** HTTP GET/POST/PUT requests are made to `/api/projects`, `/api/sprints`, or `/api/epics`
**Then** the server executes synchronous `better-sqlite3` queries and returns JSON standard responses `{ ok: true, data: [...] }` in < 20ms (FR-4, NFR-2)
**And** invalid payload inputs return HTTP 400 Bad Request with descriptive JSON error details.

### Story 2.3: Story & Task Mutation REST APIs

As a developer or AI agent persona,
I want REST API endpoints to fetch, create, and update Stories and Tasks,
So that work item status transitions (`BACKLOG`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`) can be executed deterministically.

**Acceptance Criteria:**

**Given** active stories and tasks in `.vibe/project.db`
**When** a PUT request is sent to `/api/stories/:id` or `/api/tasks/:id` with updated status or details
**Then** the database record is updated immediately via SQL `UPDATE` (FR-4)
**And** the endpoint returns the updated entity JSON in < 20ms (NFR-2).

### Story 2.4: Architecture Invariants & Interactive SQL Query APIs

As a developer or dashboard client,
I want REST endpoints for Architecture Invariants (`/api/invariants`) and raw SQL execution (`POST /api/sql/execute`),
So that system rules can be managed and custom database queries can be executed safely.

**Acceptance Criteria:**

**Given** a running Express server
**When** a client sends a GET/POST request to `/api/invariants` or a POST request to `/api/sql/execute` with `{ sql: "SELECT * FROM stories;" }`
**Then** the server executes the query against `.vibe/project.db` and returns column definitions, rows, and execution duration in milliseconds (FR-4)
**And** SQL syntax errors return formatted error messages without crashing the server process.

### Story 2.5: Mandatory Persona Audit Trail Logging Service

As a project manager or lead developer,
I want every state mutation executed by an AI persona (@mary, @winston, @amelia, @john, @paige) logged into `persona_logs`,
So that all agent actions, executed SQL queries, and timestamps are auditably tracked.

**Acceptance Criteria:**

**Given** an AI persona executing a story or task state update
**When** the state mutation API endpoint or MCP tool is invoked
**Then** a record is automatically inserted into `persona_logs` capturing `persona_name`, `action_type`, `summary`, `executed_sql`, and `created_at` timestamp (FR-7, AD-6)
**And** `GET /api/persona-logs` returns the activity log stream sorted chronologically.

---

## Epic 3: Interactive Visual Dashboard Shell & Workflow Surfaces

Developers can monitor project health, manage epics and stories, inspect active invariants, view agent audit logs, execute raw SQL queries, and copy generated prompts via a high-contrast obsidian glassmorphic React 19 single-page dashboard.

### Story 3.1: React 19 Dashboard Shell, Obsidian Dark Theme & Navigation Header

As a developer,
I want a responsive dark obsidian dashboard shell (`#090d16`) with glassmorphism panels, Google fonts, and a top navigation header,
So that I have a single-surface visual application for monitoring and navigating my project.

**Acceptance Criteria:**

**Given** a Vite + React 19 + Tailwind CSS v4 setup (`src/App.jsx`, `src/index.css`)
**When** the user accesses `http://localhost:3000`
**Then** the interface renders in obsidian dark aesthetic (`#090d16` background, `rgba(15, 23, 42, 0.75)` glass surfaces, `#6366f1` indigo accents) using `Outfit`, `Plus Jakarta Sans`, and `JetBrains Mono` fonts (UX-DR-1, NFR-5)
**And** the fixed Header navigation bar displays the glowing MyVibe logo, project selector dropdown, 8 navigation surface tab buttons, "+ New Project" button, and "+ New Story" button (UX-DR-2, AD-5).

### Story 3.2: Project & Sprint Metrics Overview Surface

As a project owner,
I want an Overview dashboard tab featuring sprint progress bars, velocity charts, epic status breakdowns, active invariants, and recent logs,
So that I can immediately assess real-time project progress and agent velocity.

**Acceptance Criteria:**

**Given** the dashboard on tab `overview`
**When** project data is fetched via REST API polling (< 500ms intervals)
**Then** sprint progress bars, epic breakdowns, active invariants count, and story velocity metrics are visually rendered using Recharts components (FR-5, UX-DR-3)
**And** recent persona log activity is displayed in a glass panel list.

### Story 3.3: Epics, Stories & Invariants Management Surfaces

As a developer,
I want dedicated `epics` and `invariants` tabs with creation modals,
So that I can manage epics, view story breakdowns, and add system architecture invariants directly from the dashboard.

**Acceptance Criteria:**

**Given** the dashboard interface
**When** the user navigates to tab `epics` or `invariants`
**Then** the Epics surface lists all epics with story breakdown counts and provides "+ Create Epic" and "+ Create Story" modals (UX-DR-5)
**And** the Invariants surface displays active safety rules with an "+ Add Invariant" modal action (UX-DR-7).

### Story 3.4: BMAD Workflows Runner & Master Prompt Inspector Surfaces

As a developer or AI vibe-coder,
I want a `workflows` tab for persona runner directives and a `prompt` tab with live `MYVIBE.md` code inspection and copy toast confirmation,
So that I can guide AI agents and easily copy updated master prompt contexts into my LLM session.

**Acceptance Criteria:**

**Given** the dashboard on tab `workflows` or `prompt`
**When** the user selects tab `workflows`, persona prompt directives for `@mary`, `@winston`, `@amelia`, `@john`, and `@paige` are accessible with a template generator (UX-DR-6)
**When** the user selects tab `prompt`, the live content of `MYVIBE.md` is rendered in `JetBrains Mono` with character count, schema status, and a "Copy `MYVIBE.md` to Clipboard" button triggering a visual toast confirmation (UX-DR-9).

### Story 3.5: Real-Time Persona Log Inspector & Interactive SQL Console Surfaces

As a developer,
I want a `logs` audit trail inspector and a `sql` interactive query console tab,
So that I can filter agent SQL executions and run raw database queries against `.vibe/project.db`.

**Acceptance Criteria:**

**Given** the dashboard on tab `logs` or `sql`
**When** navigating to `logs`, a filterable timeline displays persona actions, timestamps, persona badges (`@amelia`, `@winston`, etc.), summaries, and formatted SQL code blocks (FR-7, UX-DR-8)
**When** navigating to `sql`, a multiline query editor allows entering SQL, running via `Ctrl + Enter` / "Run Query" button, and displaying query latency and tabular result data (UX-DR-10).

### Story 3.6: Project Scaffolding Modal Surface

As a developer,
I want a "+ New Project" scaffolding modal available in the header,
So that I can initialize a new local project database and master prompt directly from the UI.

**Acceptance Criteria:**

**Given** the top navigation header bar
**When** the user clicks "+ New Project"
**Then** a glassmorphism modal opens with input fields for Project Name and Vision statement (UX-DR-11)
**And** clicking "Initialize Project" triggers SQLite database creation, inserts initial project records, generates `MYVIBE.md`, and updates current dashboard context (UJ-1, UJ-2).

---

## Epic 4: Interactive Drag-and-Drop Kanban Board & Velocity Tracking

Developers and AI agent personas can manage story execution lifecycles in real time on a 4-column drag-and-drop Kanban board with optimistic status transitions and live sprint velocity metrics.

### Story 4.1: 4-Column Drag-and-Drop Kanban Board UI

As a developer or AI agent,
I want an interactive Kanban board categorized into `BACKLOG`, `IN_PROGRESS`, `IN_REVIEW`, and `DONE` status columns,
So that active stories and tasks can be visually inspected and organized by status.

**Acceptance Criteria:**

**Given** active stories in `.vibe/project.db`
**When** the user selects the `kanban` tab
**Then** stories are rendered as glassmorphic cards grouped under `BACKLOG`, `IN_PROGRESS`, `IN_REVIEW`, and `DONE` columns (FR-6, UX-DR-4)
**And** each card displays the story title, epic tag, priority pill, assigned persona badge, and status transition movement controls (`←`, `→` buttons / dropdown).

### Story 4.2: Real-Time Status Mutation & Velocity Sync

As a developer,
I want dragging a story card or changing its status control to immediately execute a database update and log audit trail,
So that the board updates optimistically in under 50ms and keeps sprint velocity metrics perfectly in sync.

**Acceptance Criteria:**

**Given** a story card on the Kanban board
**When** a developer or AI persona moves a card to a new status column
**Then** the UI updates optimistically, sends a `PUT /api/stories/:id` request executing SQL `UPDATE`, and completes in < 50ms locally (FR-6, NFR-3)
**And** a corresponding audit entry is automatically inserted into `persona_logs` (AD-6)
**And** the sprint velocity indicators on the Overview tab update dynamically to reflect the updated story completion status.
