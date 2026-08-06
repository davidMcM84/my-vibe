# ⚡ MyVibe — Local SQL-Backed BMAD Vibe-Coding Framework & Visual Dashboard

> **State Synchronization & Context Engine for AI-Assisted Development**  
> MyVibe replaces scattered markdown context files with a high-performance local SQLite database (`.vibe/project.db`). It provides a deterministic single source of truth for epics, user stories, architecture invariants, AI persona skill prompts, PRD specs, and real-time audit logs.

---

## 📐 System Architecture

MyVibe connects your local development workflow, interactive web dashboard, CLI tool, and AI coding agents through a unified SQLite engine.

```mermaid
flowchart TD
    subgraph Storage ["📁 Local Storage (.vibe/project.db)"]
        DB[(SQLite WAL DB)]
        PID[server.pid Lockfile]
    end

    subgraph CoreEngine ["⚡ Core Backend & CLI"]
        Server["Express REST API (Port 3001)"]
        CLI["myvibe CLI Framework"]
        Migrator["Markdown Ingestion Pipeline"]
    end

    subgraph VisualUI ["💻 React Web Dashboard (Port 5173)"]
        OverviewTab["Overview & Metrics"]
        KanbanTab["Interactive Kanban Board"]
        EpicsTab["Epic & Story Manager"]
        WorkflowsTab["BMAD Skill Launcher"]
        InvariantsTab["Architecture Invariants"]
        LogsTab["Persona Audit Logs"]
        SqlTab["SQL Console"]
    end

    subgraph Agents ["🤖 AI Coding Agents & Personas"]
        Mary["@mary (Business Analyst)"]
        Winston["@winston (System Architect)"]
        Amelia["@amelia (Senior Dev)"]
        John["@john (Product Manager)"]
        Paige["@paige (Tech Writer)"]
    end

    VisualUI <-->|"HTTP REST / API Calls"| Server
    CLI <-->|"Direct SQLite Connection"| DB
    Server <-->|"better-sqlite3 (WAL Mode)"| DB
    Migrator -->|"Parses & Ingests Markdown"| DB
    Agents <-->|"Reads Context & Mutates State via SQL"| DB
    Agents <-->|"Fetches Dynamic System Prompts"| Server
```

---

## ✨ Core Features

* **🗄️ Deterministic SQLite Context Engine**: Eliminates context drift, token waste, and stale files by housing all project metadata, stories, epics, and invariants in a single SQLite database (`.vibe/project.db`).
* **💻 Interactive Visual Dashboard**: Modern React 19 + Tailwind CSS frontend featuring a real-time Kanban board, sprint progress metrics, epic/story managers, persona audit timeline, and raw SQL console.
* **⚡ `myvibe` CLI Engine**: Command-line interface to launch DB-backed BMAD workflows, inspect active sprint status, list available skills, and initialize new projects.
* **🎭 Multi-Tenant BMAD Persona System**: Native support for AI persona prompt resolution (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`, etc.) stored directly in `skill_definitions`.
* **🔒 Single-Instance Server Protection**: Automatic PID lockfile management (`.vibe/server.pid`) and port cleaning utilities to prevent duplicate server conflicts.
* **🔄 Markdown Ingestion Pipeline**: Script to parse legacy `.agent/skills/*` markdown definitions and `_bmad-output/` planning artifacts into SQLite tables.

---

## 🛠️ SQLite Database Schema

The SQLite database (`.vibe/project.db`) contains 10 relational tables designed with compound indexes and foreign key cascades:

| Table | Description | Key Fields |
| :--- | :--- | :--- |
| `projects` | Project registry & visions | `id`, `name`, `vision`, `status` |
| `sprints` | Sprint cycles and goals | `id`, `project_id`, `name`, `goal`, `status` |
| `epics` | High-level epics | `id`, `project_id`, `epic_key`, `title`, `priority`, `status` |
| `stories` | User stories with acceptance criteria | `id`, `project_id`, `epic_id`, `story_key`, `title`, `status`, `assigned_persona` |
| `tasks` | Subtasks per story | `id`, `story_id`, `task_order`, `description`, `status`, `dev_notes` |
| `architecture_invariants` | System guardrails & technical rules | `id`, `project_id`, `category`, `rule_title`, `rule_description` |
| `persona_logs` | Audit trail of AI agent actions | `id`, `project_id`, `persona_name`, `action_type`, `summary`, `sql_statements_executed` |
| `skill_definitions` | Dynamic BMAD agent system prompts | `id`, `project_id`, `skill_name`, `persona_name`, `system_prompt` |
| `prd_documents` | PRD sections & specifications | `id`, `project_id`, `doc_type`, `doc_title`, `section_name`, `content_markdown` |
| `system_context` | Global bridge rules & system prompts | `id`, `project_id`, `context_key`, `content_markdown` |

---

## 🚀 Quick Start & Installation

### Prerequisites
* **Node.js**: v18.x or higher
* **npm**: v9.x or higher

### Installation Steps

1. **Clone the repository**:
   ```bash
   git clone https://github.com/your-org/my-vibe.git
   cd my-vibe
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Start the full-stack development environment**:
   ```bash
   npm run dev
   ```
   * **Backend API Server**: Runs on [http://localhost:3001](http://localhost:3001)
   * **Frontend Dashboard UI**: Runs on [http://localhost:5173](http://localhost:5173)

---

## 📖 Practical How-To Guides

### 1. How to Initialize a New Project via CLI

Use `myvibe init` to seed a brand-new project, starter sprint, foundation epic, and initial user story into `.vibe/project.db`:

```bash
npm run vibe -- init --name "E-Commerce AI" --vision "AI-powered shopping recommendation engine"
```

*Output Example:*
```text
✅ Project 'E-Commerce AI' successfully initialized in .vibe/project.db!
📌 Project ID: proj_a8f3b1c2
📌 Created Sprint: sprint_e912f4a1
📌 Created Epic: EPIC-1 (epic_712ab456)
📌 Created Story: STORY-101 (story_39801bcd)
```

---

### 2. How to Run a DB-Backed BMAD Workflow via CLI

List all 49 available skill workflows stored in the database:
```bash
npm run vibe -- list-workflows
```

Run a specific BMAD workflow (e.g. `bmad-prd` or `bmad-agent-pm`):
```bash
npm run vibe -- run bmad-prd
```

---

### 3. How to Check Active Sprint & Database Status

To get a snapshot of all projects, epics, stories, and database metrics:
```bash
npm run vibe -- status
```

---

### 4. How to Ingest Markdown Skills & Docs into SQLite

If you add or update markdown skills under `.agent/skills/` or planning documents in `_bmad-output/planning-artifacts/`, run the ingestion script to sync them into `.vibe/project.db`:

```bash
node scripts/migrate-bmad-to-sqlite.js
```

---

### 5. How AI Agents Interact with MyVibe (Mandatory Protocol)

When AI coding agents (such as `@amelia`, `@winston`, `@mary`) work within this repository, they follow the **MYVIBE Master Protocol**:

1. **Read Context from SQLite**: Always query `.vibe/project.db` for the active project's state.
2. **Execute Mandatory SQL Mutations**: When starting, updating, or completing a story or task, execute an explicit SQL statement:
   ```sql
   UPDATE stories 
   SET status = 'DONE', updated_at = CURRENT_TIMESTAMP 
   WHERE project_id = 'proj_myvibe' AND story_key = 'STORY-101';
   ```
3. **Record Persona Audit Log**:
   ```sql
   INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
   VALUES ('log_8f12a34b', 'proj_myvibe', 'amelia', 'CODE_IMPL', 'Completed STORY-101 API endpoints', 'UPDATE stories SET status = ''DONE''...');
   ```
4. **Fetch System Prompts Dynamically**:
   ```sql
   SELECT system_prompt FROM skill_definitions 
   WHERE persona_name = 'amelia' AND (project_id = 'proj_myvibe' OR project_id IS NULL) 
   ORDER BY project_id DESC LIMIT 1;
   ```

---

### 6. How to Resolve Port Conflicts or Stale Server Locks

If server startup fails with an `EADDRINUSE` error or an orphaned process holds port `3001`, run the port cleaner:

```bash
npm run clean-ports
```

This utility safely kills process locks on port `3001` and removes stale `.vibe/server.pid` lockfiles.

---

## 📡 REST API Reference

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/api/projects` | `GET`, `POST` | List all projects or create a basic project |
| `/api/projects/init` | `POST` | Full DB-backed project initializer (creates project, sprint, epic, story, context) |
| `/api/sprints` | `GET`, `POST` | List or create sprint cycles |
| `/api/epics` | `GET`, `POST` | List or create epics |
| `/api/stories` | `GET`, `POST` | List or create user stories |
| `/api/stories/:id` | `PUT` | Update story status, assigned persona, title, or criteria |
| `/api/tasks` | `POST`, `PUT` | Add subtask or update subtask status/dev notes |
| `/api/invariants` | `GET`, `POST` | Query (optionally by `?project_id=`) or insert architecture invariant rules |
| `/api/persona-logs` | `GET` | Retrieve latest persona audit log records |
| `/api/skills` | `GET` | List available skill definitions |
| `/api/skills/:skillName/prompt` | `GET` | Resolve dynamic system prompt + active DB context bundle |
| `/api/sql/execute` | `POST` | Execute raw `SELECT` or `MUTATION` SQL with `columns`, `rowsCount` and `executionTimeMs` (DDL auto-regenerates `MYVIBE.md`) |
| `/api/sql` | `POST` | Backward-compatible alias of `/api/sql/execute` |

---

## 📁 Repository Directory Structure

```text
my-vibe/
├── .agent/skills/          # BMAD skill definitions (ingested into SQLite)
├── .vibe/                  # Local SQLite storage directory
│   ├── project.db          # Main SQLite database file
│   └── server.pid          # Active server process PID lockfile
├── bin/
│   └── myvibe.js           # CLI framework entrypoint
├── scripts/
│   ├── clean-ports.js      # Port cleaner & PID lock file release script
│   ├── migrate-bmad-to-sqlite.js  # Ingestion pipeline for skills & docs
│   ├── seed_roadmap.js     # Roadmap seeder script
│   └── seed_deliverables.js # Deliverables seeder script
├── server/
│   ├── db.js               # better-sqlite3 database initialization & schema DDL
│   └── index.js            # Express REST API backend server
├── src/                    # React 19 + Tailwind CSS Visual Dashboard
│   ├── components/         # Dashboard tab components (Kanban, Epics, SqlConsole, etc.)
│   ├── App.jsx             # Main React application component
│   └── index.css           # Global Tailwind CSS styles
├── MYVIBE.md               # Master Project Bridge & System Prompt
├── package.json            # Scripts & project dependencies
└── vite.config.mjs         # Vite bundler configuration
```

---

## 📄 License

ISC License © 2026 Mr. McMonigle
