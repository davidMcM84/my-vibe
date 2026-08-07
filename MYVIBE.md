# MYVIBE Framework Project State & Schema Mirror
*Last Synchronized: 2026-08-07 21:01:13 UTC*

## 1. Executive Summary
- **Project ID**: `proj_myvibe`
- **Project Name**: MyVibe Framework
- **Active Epics**: 11
- **Total Stories**: 37
- **Architecture Invariants**: 4
- **Status**: Live DB-Backed BMAD State

## 2. Database Schema Definition (`.vibe/project.db`)

```sql
-- Projects Table
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    vision TEXT,
    status TEXT DEFAULT 'ACTIVE',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Stories Table
CREATE TABLE IF NOT EXISTS stories (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    epic_id TEXT,
    sprint_id TEXT,
    story_key TEXT UNIQUE,
    title TEXT,
    user_story_text TEXT,
    acceptance_criteria TEXT,
    status TEXT DEFAULT 'TODO',
    assigned_persona TEXT,
    assigned_agent TEXT,
    assigned_model TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Tasks Table
CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    story_id TEXT,
    task_order INTEGER,
    description TEXT,
    status TEXT DEFAULT 'PENDING',
    dev_notes TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(story_id) REFERENCES stories(id)
);

-- Skill Definitions Table
CREATE TABLE IF NOT EXISTS skill_definitions (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    skill_name TEXT UNIQUE,
    persona_name TEXT,
    role TEXT,
    identity TEXT,
    communication_style TEXT,
    principles TEXT,
    system_prompt TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Persona Logs Table
CREATE TABLE IF NOT EXISTS persona_logs (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    persona_name TEXT,
    action_type TEXT,
    summary TEXT,
    sql_statements_executed TEXT,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Workflow Runs Table
CREATE TABLE IF NOT EXISTS workflow_runs (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    story_id TEXT,
    workflow_name TEXT,
    runner_agent TEXT,
    runner_model TEXT,
    status TEXT,
    logs TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Sprints Table
CREATE TABLE IF NOT EXISTS sprints (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    name TEXT,
    goal TEXT,
    start_date DATE,
    end_date DATE,
    status TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```
