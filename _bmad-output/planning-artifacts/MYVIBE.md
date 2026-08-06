# MYVIBE MASTER PROJECT BRIDGE & SYSTEM PROMPT

> **SYSTEM NOTICE FOR AI AGENTS:**  
> This project uses **MyVibe SQL Context Storage** instead of scattered markdown context files. All epics, user stories, architecture invariants, sprint plans, and developer task states are persisted in the local SQLite database at `.vibe/project.db`.

---

## 🚨 MANDATORY EXECUTION RULES FOR AI AGENTS

Whenever you interact with this project, you **MUST** observe the following protocol:

1. **SINGLE SOURCE OF TRUTH:** Never assume project state from conversational memory or flat files. Always read the latest context directly from `.vibe/project.db`.
2. **MANDATORY STATUS MUTATIONS:** Whenever you start, update, or complete an epic, story, sprint, or task, you **MUST IMMEDIATELY execute an explicit SQL statement** (`UPDATE` / `INSERT`) in `.vibe/project.db`.
3. **PERSONA AUDIT TRAIL:** Upon completing any significant step or decision, insert a record into the `persona_logs` table detailing your persona name, action type, summary, and SQL executed.
4. **INVARIANT ENFORCEMENT:** Always check the `architecture_invariants` table before writing or refactoring code to ensure technical and architectural compliance.

---

## 🗄️ COMPLETE SQLITE DDL SCHEMA REFERENCE

Execute SQLite queries against `.vibe/project.db` using the schema below:

```sql
-- 1. Projects Table
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    vision TEXT,
    status TEXT DEFAULT 'ACTIVE', -- 'ACTIVE', 'COMPLETED', 'ARCHIVED'
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Sprints Table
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

-- 3. Epics Table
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

-- 4. User Stories Table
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

-- 5. Subtasks Table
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

-- 6. Architecture Invariants Table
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

-- 7. Persona Context & Session Audit Logs
CREATE TABLE IF NOT EXISTS persona_logs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    persona_name TEXT NOT NULL, -- 'mary', 'winston', 'amelia', 'john', etc.
    action_type TEXT NOT NULL, -- 'REQUIREMENTS', 'ARCH_DESIGN', 'CODE_IMPL', 'REVIEW'
    summary TEXT NOT NULL,
    sql_statements_executed TEXT,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);
```

---

## 🎭 BMAD PERSONA PROMPT HOOKS

Trigger specific BMAD persona workflows by referencing the handles below:

### 📊 `@mary` — Business Analyst (Requirements Elicitation & Epics)
* **Goal:** Elicit user needs, translate vision into structured Epics and User Stories.
* **Context Fetch Query:**  
  ```sql
  SELECT * FROM epics WHERE status != 'COMPLETED';
  ```
* **Required Mutations:**  
  ```sql
  INSERT INTO epics (id, project_id, epic_key, title, summary, priority, status)
  VALUES ('epic_01', 'proj_01', 'EPIC-1', 'User Authentication', 'Implement Auth Flow', 1, 'BACKLOG');

  INSERT INTO stories (id, epic_id, story_key, title, user_story_text, acceptance_criteria, status)
  VALUES ('story_01', 'epic_01', 'STORY-101', 'JWT Sign In', 'As a user I want JWT auth...', 'Given credentials, returns JWT', 'BACKLOG');
  ```

---

### 🏛️ `@winston` — System Architect (Technical Design & Invariants)
* **Goal:** Establish core invariants, technical specifications, and system boundaries.
* **Context Fetch Query:**  
  ```sql
  SELECT * FROM architecture_invariants;
  ```
* **Required Mutations:**  
  ```sql
  INSERT INTO architecture_invariants (id, project_id, category, rule_title, rule_description, rationale)
  VALUES ('inv_01', 'proj_01', 'TECH_STACK', 'SQLite Storage', 'Use SQLite for local context', 'Zero config local database');
  ```

---

### 👩‍💻 `@amelia` — Senior Developer (Code Implementation & Task Execution)
* **Goal:** Execute User Stories, implement clean working code, and update task progress.
* **Context Fetch Query:**  
  ```sql
  SELECT s.*, t.* FROM stories s LEFT JOIN tasks t ON s.id = t.story_id WHERE s.status = 'IN_PROGRESS';
  ```
* **Required Mutations:**  
  ```sql
  -- Start Story
  UPDATE stories SET status = 'IN_PROGRESS', updated_at = CURRENT_TIMESTAMP WHERE id = 'story_01';
  
  -- Complete Task
  UPDATE tasks SET status = 'COMPLETED', dev_notes = 'Implemented unit tests' WHERE id = 'task_01';
  
  -- Finish Story
  UPDATE stories SET status = 'DONE', updated_at = CURRENT_TIMESTAMP WHERE id = 'story_01';
  ```

---

### 📋 `@john` — Product Manager (Sprint Planning & Backlog Prioritization)
* **Goal:** Group stories into active sprints and monitor release milestones.
* **Context Fetch Query:**  
  ```sql
  SELECT * FROM stories WHERE sprint_id IS NULL AND status = 'BACKLOG';
  ```
* **Required Mutations:**  
  ```sql
  UPDATE stories SET sprint_id = 'sprint_01' WHERE id = 'story_01';
  UPDATE sprints SET status = 'ACTIVE' WHERE id = 'sprint_01';
  ```

---

### 📝 `@paige` — Tech Writer (Documentation & Progress Reports)
* **Goal:** Generate progress summaries and changelogs from session logs.
* **Context Fetch Query:**  
  ```sql
  SELECT * FROM persona_logs ORDER BY timestamp DESC LIMIT 20;
  ```

---

## 🛠️ QUICK SQL REFERENCE CHEAT SHEET

| Goal | SQL Command |
| :--- | :--- |
| **Check Active Sprint Stories** | `SELECT * FROM stories WHERE status = 'IN_PROGRESS';` |
| **Mark Story In Progress** | `UPDATE stories SET status = 'IN_PROGRESS' WHERE story_key = 'STORY-101';` |
| **Mark Story Complete** | `UPDATE stories SET status = 'DONE' WHERE story_key = 'STORY-101';` |
| **Log Persona Action** | `INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary) VALUES (...);` |
