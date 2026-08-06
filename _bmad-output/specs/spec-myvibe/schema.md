# Database DDL Schema — MyVibe (`schema.md`)

This companion defines the 7 SQLite tables managed by `.vibe/project.db`.

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sprints (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL FOREIGN KEY REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    status TEXT CHECK(status IN ('PLANNED', 'ACTIVE', 'COMPLETED')) DEFAULT 'PLANNED',
    start_date DATE,
    end_date DATE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS epics (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL FOREIGN KEY REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    status TEXT CHECK(status IN ('BACKLOG', 'IN_PROGRESS', 'COMPLETED')) DEFAULT 'BACKLOG',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS stories (
    id TEXT PRIMARY KEY,
    epic_id TEXT NOT NULL FOREIGN KEY REFERENCES epics(id) ON DELETE CASCADE,
    sprint_id TEXT FOREIGN KEY REFERENCES sprints(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT,
    status TEXT CHECK(status IN ('BACKLOG', 'IN_PROGRESS', 'IN_REVIEW', 'DONE')) DEFAULT 'BACKLOG',
    priority TEXT CHECK(priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')) DEFAULT 'MEDIUM',
    points INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    story_id TEXT NOT NULL FOREIGN KEY REFERENCES stories(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    status TEXT CHECK(status IN ('TODO', 'IN_PROGRESS', 'COMPLETED')) DEFAULT 'TODO',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS architecture_invariants (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL FOREIGN KEY REFERENCES projects(id) ON DELETE CASCADE,
    rule_code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    enforcement_level TEXT CHECK(enforcement_level IN ('STRICT', 'WARNING')) DEFAULT 'STRICT',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS persona_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    persona_handle TEXT NOT NULL, -- @mary, @winston, @amelia, @john, @paige
    action_type TEXT NOT NULL,    -- QUERY, MUTATION, INVARIANT_CHECK, STORY_COMPLETE
    summary TEXT NOT NULL,
    executed_sql TEXT,
    target_entity_id TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```
