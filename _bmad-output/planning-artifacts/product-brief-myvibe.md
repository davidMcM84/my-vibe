# Product Brief & System Architecture: MyVibe

**Author:** Mary (Business Analyst)  
**Target Project:** MyVibe — Local SQL-Backed BMAD Vibe-Coding Framework  
**Version:** 1.0.0  
**Date:** 2026-08-02  

---

## 1. Executive Summary

### 1.1 Vision & Problem Statement
Traditional AI-assisted software development using the BMAD method relies on numerous Markdown files scattered across folders (`_bmad-output/planning-artifacts/`, `docs/`, `epics/`, `stories/`). While Markdown is human-readable, managing multi-file context during rapid "vibe coding" leads to:
* **Context Drift & Fragmentation:** AI agents miss updates in nested files or duplicate information.
* **Token Bloat:** Passing whole directories of Markdown files into context windows wastes tokens and slows response times.
* **Lack of Real-Time Visibility:** Tracking sprint, epic, and story progress across text files requires manual parsing.

**MyVibe** solves this by shifting BMAD project context from scattered flat files to a **centralized local SQLite relational database**, interfaced through a **single master prompt file (`MYVIBE.md`)** and visualized via a modern **Web Dashboard**.

```
+-----------------------------------------------------------------------------------+
|                                 MYVIBE APP (GUI)                                  |
|  +--------------------+  +-----------------------+  +--------------------------+  |
|  | Project Scaffolder |  | Visual Dashboard      |  | Schema & Prompt Engine   |  |
|  | (Init SQLite DB)   |  | (Projects/Epics/Board)|  | (Generates MYVIBE.md)    |  |
|  +--------------------+  +-----------------------+  +--------------------------+  |
+-----------------------------------------+-----------------------------------------+
                                          |
                        +-----------------+-----------------+
                        |                                   |
                        v                                   v
+---------------------------------------+   +---------------------------------------+
|              MYVIBE.md                |   |          local_project.db             |
|                                       |   |              (SQLite)                 |
|  1. Master System Prompt              |   |                                       |
|  2. Full SQLite DDL Schema            |   |  • projects      • stories            |
|  3. Mandate: MUST Update SQL State    |<=>|  • sprints       • tasks              |
|  4. Agent Persona Prompt Hooks        |   |  • epics         • context_logs       |
|     (@mary, @winston, @amelia, etc.)  |   |  • invariants    • persona_sessions   |
+---------------------------------------+   +---------------------------------------+
                                          ^
                                          | (SQL Reads & State Mutations)
                                +-------------------+
                                |  AI Coding Agent  |
                                |  (Antigravity/etc)|
                                +-------------------+
```

---

## 2. Core Features & Functional Requirements

### 2.1 Project Scaffolder & Local Database Engine
* **Single-Step Initialization:** Initializing a project creates `.vibe/project.db` (SQLite) and `MYVIBE.md`.
* **Zero External Dependencies:** SQLite runs locally within the project directory without requiring external database servers or daemons.
* **Schema Auto-Migration:** `MyVibe` handles schema updates transparently as the application evolves.

### 2.2 Interactive Visual Dashboard (Web App)
* **Project & Sprint Overview:** Live dashboard showcasing active sprints, overall completion percentage, velocity metrics, and epic breakdown.
* **Kanban Board:** Interactive visual drag-and-drop board for Stories and Tasks categorized by status (`BACKLOG`, `IN_PROGRESS`, `REVIEW`, `DONE`).
* **Persona & Activity Log Viewer:** A real-time timeline showing AI agent activities, SQL state changes, and session notes.

### 2.3 Master Markdown Prompt Bridge (`MYVIBE.md`)
* **Single Entry Point for AI:** Replaces multiple documentation files with one concise, structured file (`MYVIBE.md`).
* **Embedded DDL Schema:** Includes the complete SQL schema so any LLM immediately understands the project context and relational structure.
* **Mandatory State Mutation Directive:** Explicit rule requiring the AI agent to run SQL `UPDATE` / `INSERT` statements as work progresses.
* **Persona Prompt Hooks:** Dedicated sections enabling instant invocation of BMAD agent roles (`@mary`, `@winston`, `@amelia`, etc.) with role-specific SQL queries.

---

## 3. SQLite Database Schema Specification (DDL)

```sql
-- Projects Table
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    vision TEXT,
    status TEXT DEFAULT 'ACTIVE', -- 'ACTIVE', 'COMPLETED', 'ARCHIVED'
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Sprints Table
CREATE TABLE IF NOT EXISTS sprints (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    name TEXT NOT NULL,
    goal TEXT,
    start_date DATE,
    end_date DATE,
    status TEXT DEFAULT 'PLANNED', -- 'PLANNED', 'ACTIVE', 'COMPLETED'
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

-- Epics Table
CREATE TABLE IF NOT EXISTS epics (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    epic_key TEXT UNIQUE NOT NULL, -- e.g., 'EPIC-1'
    title TEXT NOT NULL,
    summary TEXT,
    priority INTEGER DEFAULT 2, -- 1=High, 2=Medium, 3=Low
    status TEXT DEFAULT 'BACKLOG', -- 'BACKLOG', 'IN_PROGRESS', 'COMPLETED'
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

-- User Stories Table
CREATE TABLE IF NOT EXISTS stories (
    id TEXT PRIMARY KEY,
    epic_id TEXT NOT NULL,
    sprint_id TEXT,
    story_key TEXT UNIQUE NOT NULL, -- e.g., 'STORY-101'
    title TEXT NOT NULL,
    user_story_text TEXT NOT NULL, -- "As a... I want... So that..."
    acceptance_criteria TEXT NOT NULL,
    status TEXT DEFAULT 'BACKLOG', -- 'BACKLOG', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'
    assigned_persona TEXT, -- 'amelia', 'winston', etc.
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (epic_id) REFERENCES epics(id) ON DELETE CASCADE,
    FOREIGN KEY (sprint_id) REFERENCES sprints(id) ON DELETE SET NULL
);

-- Subtasks Table
CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    story_id TEXT NOT NULL,
    task_order INTEGER DEFAULT 1,
    description TEXT NOT NULL,
    status TEXT DEFAULT 'PENDING', -- 'PENDING', 'IN_PROGRESS', 'COMPLETED'
    dev_notes TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE
);

-- Architecture Invariants Table
CREATE TABLE IF NOT EXISTS architecture_invariants (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    category TEXT NOT NULL, -- 'SECURITY', 'DATA_MODEL', 'TECH_STACK', 'API'
    rule_title TEXT NOT NULL,
    rule_description TEXT NOT NULL,
    rationale TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

-- Persona Context & Session Logs
CREATE TABLE IF NOT EXISTS persona_logs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    persona_name TEXT NOT NULL, -- 'mary', 'winston', 'amelia', etc.
    action_type TEXT NOT NULL, -- 'REQUIREMENTS', 'ARCH_DESIGN', 'CODE_IMPL', 'REVIEW'
    summary TEXT NOT NULL,
    sql_statements_executed TEXT,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);
```

---

## 4. Master Prompt Bridge Specification (`MYVIBE.md`)

When `MyVibe` bootstraps a project, it generates a `MYVIBE.md` file formatted as follows:

```markdown
# MYVIBE PROJECT BRIDGE & MASTER INSTRUCTIONS

You are operating within a **MyVibe BMAD Project**. All project requirements, epics, stories, architecture invariants, and progress states are stored in the local SQLite database at `.vibe/project.db`.

---

## 🚨 MANDATORY EXECUTION RULES FOR AI AGENTS

1. **NEVER assume state from text files.** Always query `.vibe/project.db` for the latest context.
2. **MUST UPDATE DATABASE STATUS:** Whenever you begin, update, or complete a story or task, you MUST execute the appropriate SQL `UPDATE` statement in `.vibe/project.db`.
3. **LOG YOUR ACTIONS:** After completing any major step, insert a log record into `persona_logs`.

---

## 📊 PERSONA PROMPT HOOKS

Use the following SQL queries to activate specific BMAD persona workflows:

### `@mary` (Business Analyst — Requirements & Epics)
* **Context Query:** `SELECT * FROM epics WHERE status != 'COMPLETED';`
* **Action:** Elicit requirements and insert new Epics and Stories into the database.

### `@winston` (Architect — Technical Design & Invariants)
* **Context Query:** `SELECT * FROM architecture_invariants;`
* **Action:** Enforce invariants and attach design specs to Stories.

### `@amelia` (Developer — Implementation & Story Execution)
* **Context Query:** `SELECT * FROM stories WHERE status = 'IN_PROGRESS';`
* **Action:** Implement code, mark tasks as completed, and update story status to `DONE`.

### `@john` (Product Manager — Sprint Planning)
* **Context Query:** `SELECT * FROM sprints WHERE status = 'ACTIVE';`
* **Action:** Assign stories to sprints and prioritize backlog.

---

## 🗄️ DATABASE SCHEMA REFERENCE
[Embedded DDL Schema Here]
```

---

## 5. Technology Stack & Implementation Roadmap

### 5.1 Tech Stack
* **Frontend:** React + Vite + Tailwind CSS + Lucide Icons + Recharts (for visual progress metrics)
* **Backend API / Server:** Node.js Express server + `better-sqlite3` driver
* **Database:** SQLite 3 (`.vibe/project.db`)

### 5.2 Development Roadmap
* **Phase 1 (Core Schema & API):** Set up Node.js Express server with SQLite initialization and REST APIs for projects, epics, stories, and tasks.
* **Phase 2 (MYVIBE.md Generator):** Build template engine that outputs `MYVIBE.md` with DDL schema and persona prompt hooks.
* **Phase 3 (Visual Dashboard UI):** Construct responsive dashboard with Kanban board, sprint summary, and persona log inspector.
* **Phase 4 (Testing & Verification):** Test AI agent interaction with `MYVIBE.md` and database state synchronization.
