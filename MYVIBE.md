# MYVIBE MASTER PROMPT BRIDGE

| Attribute | Value |
| --- | --- |
| **Framework** | MyVibe — Local SQL-Backed BMAD Vibe-Coding Framework |
| **Project Name** | MyVibe Framework |
| **Vision** | Local SQL-Backed BMAD Vibe-Coding Framework & Visual Dashboard |
| **Database Path** | `.vibe/project.db` |
| **Journal Mode** | WAL |
| **Foreign Keys** | ON |
| **Active Sprint** | Sprint 1: Core Dashboard & Engine |
| **Table Count** | 13 |
| **DDL Size** | 7914 chars |
| **Generated Date** | 2026-08-07T23:35:20.253Z |
| **Status** | ACTIVE |

> **SYSTEM NOTICE FOR AI AGENTS:** This project persists all epics, stories, sprints, tasks, architecture invariants, and persona audit logs in the local SQLite database at `.vibe/project.db`. This file is auto-generated from the **live database schema** — do not edit it by hand; it is regenerated on every initialization and schema mutation.

---

## 🚨 MANDATORY EXECUTION RULES FOR AI AGENTS

1. **SINGLE SOURCE OF TRUTH:** Never assume project state from conversational memory or flat files. Always read the latest context directly from `.vibe/project.db` via SQL `SELECT` queries.
2. **MANDATORY SQL STATUS MUTATIONS:** Whenever you start, update, or complete an epic, story, sprint, or task, you MUST immediately execute an explicit `UPDATE` (or `INSERT`) statement against `.vibe/project.db`. Never report a status change without running the corresponding SQL mutation.
3. **PERSONA AUDIT LOGGING:** After completing any significant step or decision, you MUST `INSERT` a record into the `persona_logs` table capturing your persona name, action type, summary, and the SQL you executed.
4. **INVARIANT ENFORCEMENT:** Before writing or refactoring code, you MUST check the `architecture_invariants` table and comply with every rule it contains.

---

## 🗄️ SQLITE DDL SCHEMA REFERENCE (LIVE — EXTRACTED FROM `sqlite_schema`)

> **Note:** The DDL below is extracted directly from `.vibe/project.db` at generation time and reflects the exact live schema, including all tables, indexes, and any migrations applied since project creation.

Execute SQLite queries against `.vibe/project.db` using the live schema below:

```sql
CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            vision TEXT,
            status TEXT DEFAULT 'ACTIVE',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        , directory TEXT);

CREATE TABLE IF NOT EXISTS sprints (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            name TEXT NOT NULL,
            goal TEXT,
            start_date DATE,
            end_date DATE,
            status TEXT DEFAULT 'PLANNED',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

CREATE TABLE IF NOT EXISTS epics (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            epic_key TEXT UNIQUE NOT NULL,
            title TEXT NOT NULL,
            summary TEXT,
            priority INTEGER DEFAULT 2,
            status TEXT DEFAULT 'BACKLOG',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

CREATE TABLE IF NOT EXISTS stories (
            id TEXT PRIMARY KEY,
            project_id TEXT,
            epic_id TEXT NOT NULL,
            sprint_id TEXT,
            story_key TEXT NOT NULL,
            title TEXT NOT NULL,
            user_story_text TEXT NOT NULL,
            acceptance_criteria TEXT NOT NULL,
            status TEXT DEFAULT 'BACKLOG',
            assigned_persona TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, assigned_agent TEXT DEFAULT 'antigravity', assigned_model TEXT DEFAULT 'gemini-3.6-flash-high',
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
            FOREIGN KEY (epic_id) REFERENCES epics(id) ON DELETE CASCADE,
            FOREIGN KEY (sprint_id) REFERENCES sprints(id) ON DELETE SET NULL
        );

CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            story_id TEXT NOT NULL,
            task_order INTEGER DEFAULT 1,
            description TEXT NOT NULL,
            status TEXT DEFAULT 'PENDING',
            dev_notes TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE
        );

CREATE TABLE IF NOT EXISTS architecture_invariants (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            category TEXT NOT NULL,
            rule_title TEXT NOT NULL,
            rule_description TEXT NOT NULL,
            rationale TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

CREATE TABLE IF NOT EXISTS persona_logs (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            persona_name TEXT NOT NULL,
            action_type TEXT NOT NULL,
            summary TEXT NOT NULL,
            sql_statements_executed TEXT,
            timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

CREATE TABLE IF NOT EXISTS skill_definitions (
            id TEXT PRIMARY KEY,
            project_id TEXT, -- NULL for global skills, project_id for custom overrides
            skill_name TEXT NOT NULL,
            persona_name TEXT,
            role TEXT,
            identity TEXT,
            communication_style TEXT,
            principles TEXT,
            system_prompt TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

CREATE TABLE IF NOT EXISTS prd_documents (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            doc_type TEXT NOT NULL,
            doc_title TEXT NOT NULL,
            section_name TEXT NOT NULL,
            content_markdown TEXT NOT NULL,
            version INTEGER DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

CREATE TABLE IF NOT EXISTS system_context (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            context_key TEXT NOT NULL,
            title TEXT,
            content_markdown TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

CREATE TABLE IF NOT EXISTS headers (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            header_key TEXT NOT NULL,
            title TEXT NOT NULL,
            subtitle TEXT,
            logo_url TEXT,
            navigation_links TEXT,
            status TEXT DEFAULT 'ACTIVE',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

CREATE TABLE workflow_configs (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            stage TEXT NOT NULL,
            workflow_name TEXT NOT NULL,
            -- Interpolated from shared/runner-catalog.json so a database created
            -- by this build starts with a default the API would accept. It says
            -- nothing about an existing database: CREATE TABLE IF NOT EXISTS
            -- never rewrites a table that is already there, so an older column
            -- default survives untouched. repairRunnerSelections() below is what
            -- brings the stored *values* back in line on every boot.
            runner_agent TEXT DEFAULT 'antigravity',
            runner_model TEXT DEFAULT 'gemini-3.6-flash-high',
            auto_trigger INTEGER DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
            UNIQUE(project_id, stage)
        );

CREATE TABLE IF NOT EXISTS workflow_runs (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            story_id TEXT NOT NULL,
            workflow_name TEXT NOT NULL,
            runner_agent TEXT NOT NULL,
            runner_model TEXT NOT NULL,
            status TEXT DEFAULT 'PENDING',
            logs TEXT DEFAULT '',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
            FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE
        );

CREATE INDEX IF NOT EXISTS idx_epics_project ON epics(project_id, epic_key);

CREATE INDEX IF NOT EXISTS idx_stories_project ON stories(project_id, story_key);

CREATE INDEX IF NOT EXISTS idx_invariants_project ON architecture_invariants(project_id, category);

CREATE INDEX IF NOT EXISTS idx_persona_logs_project ON persona_logs(project_id, timestamp);

CREATE INDEX IF NOT EXISTS idx_prd_docs_project ON prd_documents(project_id, doc_type);

CREATE INDEX IF NOT EXISTS idx_skill_defs ON skill_definitions(skill_name, project_id);

CREATE INDEX IF NOT EXISTS idx_headers_project ON headers(project_id, header_key);

CREATE INDEX IF NOT EXISTS idx_workflow_runs_story ON workflow_runs(story_id, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sys_context ON system_context(project_id, context_key);
```

---

## 🎭 BMAD PERSONA PROMPT HOOKS

### 📊 `@mary` — Business Analyst
* **Goal:** Requirements elicitation & epic definition.
* **Context Fetch Query:**
  ```sql
  SELECT * FROM epics WHERE status != 'COMPLETED';
  ```
* **Required Mutation Template:**
  ```sql
  UPDATE epics SET status = 'IN_PROGRESS', updated_at = CURRENT_TIMESTAMP WHERE epic_key = :epic_key;
  INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
  VALUES (:id, :project_id, 'mary', 'REQUIREMENTS', :summary, :sql);
  ```

### 🏛️ `@winston` — System Architect
* **Goal:** Technical design & architecture invariants.
* **Context Fetch Query:**
  ```sql
  SELECT * FROM architecture_invariants;
  ```
* **Required Mutation Template:**
  ```sql
  INSERT INTO architecture_invariants (id, project_id, category, rule_title, rule_description, rationale)
  VALUES (:id, :project_id, :category, :title, :description, :rationale);
  INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
  VALUES (:id, :project_id, 'winston', 'ARCH_DESIGN', :summary, :sql);
  ```

### 👩‍💻 `@amelia` — Senior Developer
* **Goal:** Code implementation & task execution.
* **Context Fetch Query:**
  ```sql
  SELECT s.id AS story_id, s.story_key, s.title AS story_title, s.status AS story_status, t.id AS task_id, t.description AS task_description, t.status AS task_status FROM stories s LEFT JOIN tasks t ON s.id = t.story_id WHERE s.status = 'IN_PROGRESS';
  ```
* **Required Mutation Template:**
  ```sql
  UPDATE tasks SET status = 'COMPLETED', dev_notes = :notes, updated_at = CURRENT_TIMESTAMP WHERE id = :task_id;
  UPDATE stories SET status = 'DONE', updated_at = CURRENT_TIMESTAMP WHERE story_key = :story_key;
  INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
  VALUES (:id, :project_id, 'amelia', 'CODE_IMPL', :summary, :sql);
  ```

### 📋 `@john` — Product Manager
* **Goal:** Sprint planning & backlog prioritization.
* **Context Fetch Query:**
  ```sql
  SELECT * FROM stories WHERE sprint_id IS NULL AND status = 'BACKLOG';
  ```
* **Required Mutation Template:**
  ```sql
  UPDATE stories SET sprint_id = :sprint_id, updated_at = CURRENT_TIMESTAMP WHERE story_key = :story_key;
  INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
  VALUES (:id, :project_id, 'john', 'SPRINT_PLANNING', :summary, :sql);
  ```

### 📝 `@paige` — Tech Writer
* **Goal:** Documentation & audit summaries.
* **Context Fetch Query:**
  ```sql
  SELECT * FROM persona_logs ORDER BY timestamp DESC LIMIT 20;
  ```
* **Required Mutation Template:**
  ```sql
  INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
  VALUES (:id, :project_id, 'paige', 'REVIEW', :summary, :sql);
  ```

---

## 📈 ACTIVE PROJECT METRICS (LIVE)

| Metric | Live Value |
| :--- | :--- |
| **Open Epics** | 2 |
| **Active/Backlog Stories** | 2 |
| **Open Tasks** | 1 |
| **Architecture Invariants** | 2 |
| **Persona Audit Log Entries** | 3 |

---

## 🛠️ QUICK SQL REFERENCE CHEAT SHEET

| Goal | SQL Command |
| :--- | :--- |
| **Check active sprint stories** | `SELECT * FROM stories WHERE status = 'IN_PROGRESS';` |
| **Start a story** | `UPDATE stories SET status = 'IN_PROGRESS', updated_at = CURRENT_TIMESTAMP WHERE story_key = 'STORY-101';` |
| **Mark story complete** | `UPDATE stories SET status = 'DONE', updated_at = CURRENT_TIMESTAMP WHERE story_key = 'STORY-101';` |
| **Complete a task** | `UPDATE tasks SET status = 'COMPLETED', updated_at = CURRENT_TIMESTAMP WHERE id = 'task_1';` |
| **Review invariants** | `SELECT * FROM architecture_invariants;` |
| **Log persona action** | `INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary) VALUES ('log_' \|\| lower(hex(randomblob(4))), :project_id, 'amelia', 'CODE_IMPL', 'Implemented feature');` |
