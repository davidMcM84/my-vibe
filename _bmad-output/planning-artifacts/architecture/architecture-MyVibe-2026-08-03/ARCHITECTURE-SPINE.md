---
name: MyVibe System Architecture
type: architecture-spine
purpose: build-substrate
altitude: initiative
paradigm: Monolithic Local-First Single-Process Engine + React SPA (SQLite-Centric State Hub)
scope: MyVibe Local SQL-Backed BMAD Vibe-Coding Framework & Visual Dashboard
status: final
created: '2026-08-03'
updated: '2026-08-03'
binds:
- FR-1
- FR-2
- FR-3
- FR-4
- FR-5
- FR-6
- FR-7
- FR-8
sources:
- prd.md
- MYVIBE.md
companions: []
---

# Architecture Spine — MyVibe

## Design Paradigm

MyVibe follows a **Monolithic Local-First Single-Process Engine + React SPA (SQLite-Centric State Hub)** paradigm. 

Instead of distributing project state across scattered flat Markdown files, the system positions a local SQLite database (`.vibe/project.db`) as the single, queryable source of truth. All system components—the Express REST API, the Model Context Protocol (`sqlite-mcp`) bridge, the Master Prompt Bridge (`MYVIBE.md`), and the React Dashboard—interact directly with this single state hub.

```mermaid
graph TD
    SubGraph_AI["AI Agents (Antigravity / AGY / Claude Code)"] -->|Execute SQL via Tool Calls| MCP["Local SQLite MCP Server (sqlite-mcp)"]
    SubGraph_AI -->|Read Master Prompt Context| MYVIBE["Master Prompt Bridge (MYVIBE.md)"]
    
    SubGraph_User["Developer / Vibe Coder"] -->|HTTP SPA Access (Port 3000)| ReactUI["React Dashboard SPA (Vite)"]
    ReactUI -->|REST API Requests (Port 3001)| ExpressAPI["Express REST API (server/index.js)"]
    
    MCP -->|Synchronous SQL Execution| DB[(".vibe/project.db (SQLite WAL Mode)")]
    ExpressAPI -->|better-sqlite3 Driver| DB
    ExpressAPI -->|Trigger Regeneration on Schema Mutation| MYVIBE
```

---

## Invariants & Rules

### AD-1 — Single Local SQLite Database (`.vibe/project.db`) [ADOPTED]
- **Binds:** FR-1, FR-2, All entity state (`projects`, `sprints`, `epics`, `stories`, `tasks`, `architecture_invariants`, `persona_logs`)
- **Prevents:** Context drift across scattered flat Markdown files, token bloat, database concurrency locks, and heavy external ORM abstractions.
- **Rule:** All project entity state must be stored in a single local SQLite database file located at `.vibe/project.db`. Foreign keys must be explicitly enabled (`PRAGMA foreign_keys = ON;`) and WAL mode must be active (`PRAGMA journal_mode = WAL;`).

### AD-2 — Express REST API Backend (Port 3001) [ADOPTED]
- **Binds:** FR-4, FR-6, FR-7
- **Prevents:** Direct client-side filesystem access limitations and monolithic server-side rendering (SSR) complexity.
- **Rule:** Backend services must run via a lightweight Node.js Express server on port 3001. Database access within Express routes must use synchronous native calls through the `better-sqlite3` driver. API response times must maintain < 20ms execution latency for standard queries.

### AD-3 — Dynamic Master Prompt Bridge Regeneration (`MYVIBE.md`) [ADOPTED]
- **Binds:** FR-3
- **Prevents:** Stale DDL schema references, out-of-sync persona prompt handles, and context drift between LLM sessions and the database.
- **Rule:** A master prompt file (`MYVIBE.md`) must exist at the project root. Whenever database schema migrations or structural DDL updates occur, the system must trigger a complete dynamic re-rendering of `MYVIBE.md` to guarantee 100% schema alignment.

### AD-4 — Native Model Context Protocol (MCP) Tool Integration (`sqlite-mcp`) [ADOPTED]
- **Binds:** FR-8, UJ-2
- **Prevents:** LLM hallucination during database mutation and reliance on fragile shell scripts or manual text editing by AI agents.
- **Rule:** The system must provide a local MCP-compliant tool server (`sqlite-mcp`) exposing standard tools (`vibe_execute_sql`, `vibe_read_stories`, `vibe_log_persona_action`). Tool-capable AI agents must execute state changes via these structured MCP functions.

### AD-5 — React 19 + Vite 6 + Tailwind CSS v4 Dashboard SPA [ADOPTED]
- **Binds:** FR-5, FR-6, FR-7
- **Prevents:** UI styling fragmentation, slow client build cycles, and complex global state management boilerplate.
- **Rule:** The visual dashboard must be built as a single-page React application bundled with Vite and styled using Tailwind CSS v4. Data visualizations must utilize Recharts, and iconography must use Lucide React. UI state syncs with the REST API via fast local polling (< 500ms intervals).

### AD-6 — Mandatory Persona Audit Trail Logging [ADOPTED]
- **Binds:** FR-7, UJ-2, UJ-3
- **Prevents:** Un-audited AI agent state mutations, silent background failures, and untraceable work item modifications.
- **Rule:** Every story or task state mutation executed by an AI agent persona (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`) must insert a corresponding audit record into the `persona_logs` table detailing the persona, action type, summary, executed SQL statement, and target entity ID.

### AD-7 — Process Execution & Port Cleanup [ADOPTED]
- **Binds:** FR-1, Development Server Lifecycle
- **Prevents:** Port contention errors (EADDRINUSE) on ports 3000 (Vite) and 3001 (Express) during rapid iterative restarts.
- **Rule:** Development bootstrapping (`npm run dev`) must execute dual processes via `concurrently`, preceded by an automated pre-dev port cleanup script (`node scripts/clean-ports.js`).

### AD-8 — Pre-Story Working Branch Creation [ADOPTED]
- **Binds:** FR-2, Git Branch Management
- **Prevents:** Direct commits on main/master, unisolated features, and loss of story context in source control history.
- **Rule:** A dedicated feature branch (e.g. `feature/STORY-xxx` or `story/xxx`) MUST be created from `master`/`main` prior to creating or beginning implementation on a story in `/bmad-create-story` or `/bmad-dev-story`.

### AD-9 — Review-Gated Merge to Master [ADOPTED]
- **Binds:** FR-2, Quality Control & Code Review
- **Prevents:** Merging untested or unreviewed code into master/main and introducing breaking changes to production state.
- **Rule:** Working feature branches MUST NOT be merged into `master`/`main` until code review and verification tests pass successfully. Upon successful review, the feature branch is merged into `master` and cleaned up.


```mermaid
graph TD
    subgraph Boundary Rules
        ExpressAPI["Express API (server/index.js)"] -->|Synchronous Import| DBModule["Database Module (server/db.js)"]
        DBModule -->|Native C++ Bindings| BetterSQLite["better-sqlite3"]
        BetterSQLite -->|File I/O| DBFile[".vibe/project.db"]
        
        ReactApp["React App (src/App.jsx)"] -->|HTTP REST Fetch| ExpressAPI
        ReactApp -->|Recharts & Lucide| Visuals["Visual Components"]
        
        MCPTool["sqlite-mcp Server"] -->|Direct Invocation| DBModule
    end
```

---

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| **Naming (Database & SQL)** | `snake_case` for SQLite table names (`projects`, `sprints`, `epics`, `stories`, `tasks`, `architecture_invariants`, `persona_logs`) and column attributes (`epic_key`, `user_story_text`, `assigned_persona`, `executed_sql`). |
| **Naming (Code & UI)** | `camelCase` for JavaScript variables and module exports; `PascalCase` for React components (`KanbanTab.jsx`, `PersonaLogsTab.jsx`, `SqlConsoleTab.jsx`). |
| **Data & Identifiers** | UUID v4 strings for primary keys (`id`); ISO 8601 UTC strings (`CURRENT_TIMESTAMP`) for temporal tracking; standard JSON envelopes for API responses (`{ ok: true, data: [...] }` or `{ ok: false, error: "..." }`). |
| **State Mutations & Logging** | Foreign key constraints enforced (`ON DELETE CASCADE`); all AI persona state modifications MUST append a record to `persona_logs`. |

---

## Stack

| Name | Version | Role |
| --- | --- | --- |
| **Node.js** | ^20.0.0 | Runtime Environment |
| **Express** | ^4.21.2 | Backend HTTP REST Server |
| **better-sqlite3** | ^11.8.1 | High-Performance Synchronous SQLite Driver |
| **React** | ^19.0.0 | Single-Page Application UI Framework |
| **Vite** | ^6.1.0 | Frontend Build Tool & Dev Server |
| **Tailwind CSS** | ^4.0.7 | Utility-First Styling Engine |
| **Recharts** | ^2.15.1 | Metrics & Progress Data Visualization |
| **Lucide React** | ^0.475.0 | UI Iconography System |
| **uuid** | ^11.1.0 | UUID Generation Library |
| **concurrently** | ^9.1.2 | Multi-Process Execution Management |

---

## Structural Seed

```text
my-vibe/
├── .vibe/
│   └── project.db              # SQLite Local Database (WAL mode enabled)
├── bin/
│   └── myvibe.js               # CLI Entry Point (npx myvibe init)
├── server/
│   ├── db.js                   # better-sqlite3 Connection & DDL Schema Definitions
│   └── index.js                # Express REST API Routes & Server Startup
├── src/
│   ├── components/
│   │   ├── EpicsTab.jsx        # Epic Breakdown & Management View
│   │   ├── Header.jsx          # Top Navigation Bar & Status Summary
│   │   ├── InvariantsTab.jsx   # Architecture Invariants List View
│   │   ├── KanbanTab.jsx       # Interactive Drag-and-Drop Story Board
│   │   ├── MasterPromptTab.jsx # MYVIBE.md Inspector & Copy Tool
│   │   ├── OverviewTab.jsx     # Sprint Velocity & Progress Visualizer
│   │   ├── PersonaLogsTab.jsx  # Persona Audit Log Inspector
│   │   ├── SqlConsoleTab.jsx   # Interactive SQL Query Console
│   │   └── WorkflowsTab.jsx    # Persona Workflow & Directive Guide
│   ├── App.jsx                 # Main Dashboard Application Layout
│   ├── index.css               # Tailwind CSS Base Styling Configuration
│   └── main.jsx                # React DOM Mount Entry Point
├── scripts/
│   └── clean-ports.js          # Port Release Utility for Ports 3000/3001
├── MYVIBE.md                   # Dynamic Master Prompt Bridge File
├── package.json                # Project Dependencies & Scripts
└── vite.config.mjs             # Vite Dev Server & Build Settings
```

### Core Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    PROJECTS ||--o{ SPRINTS : contains
    PROJECTS ||--o{ EPICS : contains
    PROJECTS ||--o{ ARCHITECTURE_INVARIANTS : defines
    PROJECTS ||--o{ PERSONA_LOGS : tracks
    EPICS ||--o{ STORIES : breaks_down_into
    SPRINTS ||--o{ STORIES : assigns
    STORIES ||--o{ TASKS : consists_of

    PROJECTS {
        string id PK
        string name
        string vision
        string status
        timestamp created_at
    }

    SPRINTS {
        string id PK
        string project_id FK
        string name
        string goal
        date start_date
        date end_date
        string status
    }

    EPICS {
        string id PK
        string project_id FK
        string epic_key UK
        string title
        string summary
        integer priority
        string status
    }

    STORIES {
        string id PK
        string project_id FK
        string epic_id FK
        string sprint_id FK
        string story_key
        string title
        text user_story_text
        text acceptance_criteria
        string status
        string assigned_persona
    }

    TASKS {
        string id PK
        string story_id FK
        integer task_order
        string description
        string status
        text dev_notes
    }

    ARCHITECTURE_INVARIANTS {
        string id PK
        string project_id FK
        string category
        string rule_title
        text rule_description
    }

    PERSONA_LOGS {
        string id PK
        string project_id FK
        string persona_name
        string action_type
        string summary
        text executed_sql
    }
```

---

## Capability → Architecture Map

| Capability / Requirement | Lives in | Governed by |
| --- | --- | --- |
| **FR-1: Project Initialization & SQLite Setup** | `bin/myvibe.js`, `server/db.js` | AD-1, AD-7 |
| **FR-2: SQLite DDL Schema Management** | `server/db.js` | AD-1 |
| **FR-3: Prompt File Generation & Regeneration** | `server/db.js`, `MYVIBE.md` | AD-3 |
| **FR-4: Entity REST APIs** | `server/index.js` | AD-2 |
| **FR-5: Project Metrics Overview** | `src/components/OverviewTab.jsx` | AD-5 |
| **FR-6: Interactive Drag-and-Drop Kanban Board** | `src/components/KanbanTab.jsx` | AD-5, AD-2 |
| **FR-7: Persona Activity & Audit Log Viewer** | `src/components/PersonaLogsTab.jsx` | AD-6, AD-5 |
| **FR-8: Local SQLite MCP Tool Server** | `sqlite-mcp` | AD-4 |

---

## Deferred

| Item | Deferred To | Rationale |
| --- | --- | --- |
| **Multi-Tenant Cloud DB Sync** | Post-v1 / Enterprise | v1 is strictly optimized for local single-developer workflows on `.vibe/project.db`. |
| **WebSocket Real-Time Subscriptions** | Post-v1 | Local HTTP REST polling (< 500ms response) delivers sufficient responsiveness for single-user web dashboard. |
| **Automated Git Hook DB Backups** | v2 | Manual export and local SQLite WAL journaling satisfy current data integrity goals. |
