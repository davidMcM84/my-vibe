# Solution Architecture Document (SAD) — MyVibe

## Executive Summary
This Solution Architecture Document presents the technical architecture of **MyVibe**, a local-first, SQL-backed BMAD vibe-coding framework and interactive visual dashboard. MyVibe replaces fragile flat-file markdown state management with a central SQLite state hub (`.vibe/project.db`), exposed via REST endpoints, an MCP tool bridge, and a generated master prompt bridge (`MYVIBE.md`).

---

## 1. C4 Architecture Diagrams

### 1.1 Level 1: System Context Diagram
The System Context diagram shows how external actors (Vibe Coder / User and AI Agent Personas) interact with the MyVibe System Boundary.

```mermaid
graph TB
    User["👤 Developer / Vibe Coder<br/>(Manages Sprints, Backlog & Audits)"]
    AIAgent["🤖 AI Agents (Antigravity / AGY / Claude Code)<br/>(Reads MYVIBE.md, Executes SQL Tools)"]

    subgraph SystemBoundary["MyVibe Local Framework"]
        MyVibeSystem["MyVibe Core System<br/>(SQLite State Hub, Express API, React Dashboard)"]
    end

    User -->|Views Dashboard / Drag-and-Drop Kanban| MyVibeSystem
    AIAgent -->|Executes vibe_* SQL Tools via MCP| MyVibeSystem
    AIAgent -->|Reads DDL Schema & Directives| MyVibeSystem
```

---

### 1.2 Level 2: Container Diagram
The Container diagram illustrates the runtime boundaries, port allocations, and communication protocols between MyVibe subsystems.

```mermaid
graph TB
    subgraph ClientLayer["Client Layer"]
        Browser["🌐 React Dashboard SPA<br/>(Vite / React 19 / Tailwind CSS v4)<br/>Port: 3000"]
    end

    subgraph ServerLayer["Local Engine Layer"]
        ExpressServer["⚡ Backend REST API Server<br/>(Node.js Express)<br/>Port: 3001"]
        MCPBridge["🔌 Model Context Protocol Server<br/>(sqlite-mcp)<br/>Stdio / IPC"]
        MasterPrompt["📄 Master Prompt Generator<br/>(MYVIBE.md)"]
    end

    subgraph StorageLayer["Data & Persistence Layer"]
        SQLiteDB[("🗄️ .vibe/project.db<br/>(SQLite WAL Mode & FK Constraints)")]
    end

    Browser -->|HTTP REST / Polling (< 500ms)| ExpressServer
    ExpressServer -->|Synchronous better-sqlite3| SQLiteDB
    ExpressServer -->|Regenerates DDL on Schema Change| MasterPrompt
    MCPBridge -->|Reads / Writes Entity State| SQLiteDB
```

---

### 1.3 Level 3: Component Diagram (Express Backend & Storage Engine)
The Component diagram breaks down the internal services of the Express server and database bindings.

```mermaid
graph TB
    subgraph ExpressServer["Express REST API (server/index.js)"]
        ProjectRoutes["Projects API Endpoint<br/>(/api/projects)"]
        SprintRoutes["Sprints API Endpoint<br/>(/api/sprints)"]
        EpicRoutes["Epics API Endpoint<br/>(/api/epics)"]
        StoryRoutes["Stories API Endpoint<br/>(/api/stories)"]
        TaskRoutes["Tasks API Endpoint<br/>(/api/tasks)"]
        LogsRoutes["Persona Logs API Endpoint<br/>(/api/persona-logs)"]
        SqlConsoleRoute["Raw SQL Console Endpoint<br/>(/api/sql/execute)"]
    end

    subgraph DBEngine["Database Module (server/db.js)"]
        DBConn["better-sqlite3 Driver<br/>(PRAGMA foreign_keys = ON; WAL Mode)"]
        DDLScaffolder["DDL Schema Scaffolder<br/>(7 Core Entity Tables)"]
        PromptWriter["MYVIBE.md Generator Engine"]
    end

    ProjectRoutes --> DBConn
    SprintRoutes --> DBConn
    EpicRoutes --> DBConn
    StoryRoutes --> DBConn
    TaskRoutes --> DBConn
    LogsRoutes --> DBConn
    SqlConsoleRoute --> DBConn

    DDLScaffolder --> DBConn
    DDLScaffolder --> PromptWriter
```

---

## 2. Data Flow Specifications

### 2.1 Story State Mutation & Audit Flow (UJ-2)

```mermaid
sequenceDiagram
    autonumber
    actor Amelia as 🤖 @amelia (AI Developer)
    participant MCP as 🔌 sqlite-mcp Server
    participant DB as 🗄️ .vibe/project.db
    participant Express as ⚡ Express API (Port 3001)
    participant UI as 🌐 React Dashboard (Port 3000)

    Amelia->>MCP: vibe_execute_sql("UPDATE stories SET status='DONE' WHERE story_key='STORY-101';")
    MCP->>DB: Execute SQL Update
    DB-->>MCP: Query OK (1 row affected)

    Amelia->>MCP: vibe_log_persona_action(@amelia, 'STORY_COMPLETED', 'Finished story STORY-101')
    MCP->>DB: INSERT INTO persona_logs (...)
    DB-->>MCP: Log Created

    loop Local Health & Velocity Polling (< 500ms)
        UI->>Express: GET /api/stories & GET /api/persona-logs
        Express->>DB: SELECT * FROM stories & persona_logs
        DB-->>Express: Return fresh datasets
        Express-->>UI: JSON Payload ({ stories, logs })
        UI->>UI: Update Kanban Board & Persona Audit Inspector
    end
```

---

## 3. Database Schema Blueprint (7 Core Entity Tables)

```mermaid
erDiagram
    projects ||--o{ sprints : "1:N"
    projects ||--o{ epics : "1:N"
    projects ||--o{ architecture_invariants : "1:N"
    projects ||--o{ persona_logs : "1:N"
    epics ||--o{ stories : "1:N"
    sprints ||--o{ stories : "0:N"
    stories ||--o{ tasks : "1:N"
```

1. **`projects`**: Top-level workspace entity storing vision, status, and creation timestamps.
2. **`sprints`**: Time-boxed execution iterations with dates and sprint goals.
3. **`epics`**: High-level feature groupings linked to project vision.
4. **`stories`**: Functional user stories carrying acceptance criteria, persona assignments, and Kanban status.
5. **`tasks`**: Granular subtasks linked to stories.
6. **`architecture_invariants`**: Architectural rules and non-negotiable design constraints.
7. **`persona_logs`**: Immutable audit logs capturing every automated agent SQL mutation.

---

## 4. Operational & Infrastructure Topology

- **Deployment**: Zero-cloud, local-first workstation execution.
- **Process Management**: Single-command startup (`npm run dev`) executing concurrent Node.js API and Vite dev server processes.
- **Port Management**: Pre-dev utility (`scripts/clean-ports.js`) automatically terminates orphaned process bindings on ports 3000 and 3001.
