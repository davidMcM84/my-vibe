const db = require('../server/db');
const { v4: uuidv4 } = require('uuid');
// Supplied explicitly to the INSERT below rather than left to the stories column
// DEFAULT, which on an existing database is frozen at whatever the catalogue
// said when that database was created.
const { DEFAULT_AGENT, defaultModelFor } = require('../server/model-catalog');

const projId = 'proj_myvibe';
const sprintId = 'sprint_01';

console.log('🚀 Synchronizing canonical epics and stories into .vibe/project.db...\n');

// 1. Ensure project and sprint exist
db.prepare(`
    INSERT INTO projects (id, name, vision, status)
    VALUES (?, ?, ?, 'ACTIVE')
    ON CONFLICT(id) DO UPDATE SET updated_at = CURRENT_TIMESTAMP
`).run(projId, 'MyVibe Framework', 'Local SQL-Backed BMAD Vibe-Coding Framework & Visual Dashboard');

db.prepare(`
    INSERT INTO sprints (id, project_id, name, goal, start_date, end_date, status)
    VALUES (?, ?, ?, ?, DATE('now'), DATE('now', '+14 days'), 'ACTIVE')
    ON CONFLICT(id) DO UPDATE SET status = 'ACTIVE'
`).run(sprintId, projId, 'Sprint 1: Core Engine & Visual Dashboard', 'Complete Epics 1-4 for MyVibe Framework');

// 2. Define Canonical Epics
const canonicalEpics = [
    {
        key: 'EPIC-1',
        title: 'Project Scaffolding & Master Prompt Bridge Engine',
        summary: 'CLI initializer, 7-table SQLite schema enforcement, sqlite-mcp server, and dynamic MYVIBE.md master prompt bridge generation.',
        priority: 1,
        status: 'IN_PROGRESS'
    },
    {
        key: 'EPIC-2',
        title: 'Core Entity REST API & Persona Audit Trail Infrastructure',
        summary: 'Express REST backend on port 3001, entity CRUD APIs, and mandatory persona_logs audit trail logging.',
        priority: 1,
        status: 'IN_PROGRESS'
    },
    {
        key: 'EPIC-3',
        title: 'Interactive Visual Dashboard Shell & Workflow Surfaces',
        summary: 'React 19 obsidian glassmorphism UI, overview metrics, epics/invariants surfaces, workflow runner, prompt inspector, and SQL console.',
        priority: 1,
        status: 'DONE'
    },
    {
        key: 'EPIC-4',
        title: 'Interactive Drag-and-Drop Kanban Board & Velocity Tracking',
        summary: '4-column drag-and-drop Kanban board with instant status mutation, real-time velocity updates, and persona log auditing.',
        priority: 2,
        status: 'BACKLOG'
    }
];

const epicIdMap = {};

for (const ep of canonicalEpics) {
    const existing = db.prepare('SELECT id FROM epics WHERE epic_key = ?').get(ep.key);
    let epicId = existing ? existing.id : `epic_${ep.key.toLowerCase().replace('-', '_')}`;
    if (existing) {
        db.prepare(`
            UPDATE epics SET title = ?, summary = ?, priority = ?, status = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(ep.title, ep.summary, ep.priority, ep.status, epicId);
    } else {
        db.prepare(`
            INSERT INTO epics (id, project_id, epic_key, title, summary, priority, status)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(epicId, projId, ep.key, ep.title, ep.summary, ep.priority, ep.status);
    }
    epicIdMap[ep.key] = epicId;
}

// 3. Define 17 Canonical Stories
const canonicalStories = [
    // EPIC-1
    {
        epicKey: 'EPIC-1',
        key: 'STORY-1.1',
        title: 'CLI Initializer & SQLite Database Scaffolder',
        userStory: 'As a developer, I want to execute npx myvibe init so that .vibe/project.db is created with zero external server dependencies and canonical 7-table schema.',
        ac: 'Given a project directory without .vibe, running npx myvibe init creates project.db with foreign keys enabled, 7 tables initialized, and default project record.',
        status: 'DONE',
        persona: 'winston'
    },
    {
        epicKey: 'EPIC-1',
        key: 'STORY-1.2',
        title: 'Master Prompt Bridge Generator',
        userStory: 'As an AI agent user, I want MYVIBE.md generated at project root so that agents have immediate master prompt context with DDL schema definitions.',
        ac: 'MYVIBE.md is generated containing mandatory execution directives, 7-table DDL reference, and persona prompt hooks.',
        status: 'DONE',
        persona: 'winston'
    },
    {
        epicKey: 'EPIC-1',
        key: 'STORY-1.3',
        title: 'Dynamic Schema Mutation & Prompt Regeneration Engine',
        userStory: 'As a developer or AI agent, I want MYVIBE.md to automatically re-generate whenever schema migrations occur on project.db.',
        ac: 'System triggers full dynamic re-rendering of MYVIBE.md on schema mutation so DDL in MYVIBE.md mirrors database schema.',
        status: 'DONE',
        persona: 'winston'
    },
    {
        epicKey: 'EPIC-1',
        key: 'STORY-1.4',
        title: 'Local SQLite MCP Tool Server (sqlite-mcp)',
        userStory: 'As a tool-enabled AI agent, I want a local MCP-compliant tool server connected to project.db so that I can query and mutate entities via structured tool calls.',
        ac: 'sqlite-mcp executes vibe_execute_sql, vibe_read_stories, and vibe_log_persona_action synchronously against project.db.',
        status: 'DONE',
        persona: 'amelia'
    },

    // EPIC-2
    {
        epicKey: 'EPIC-2',
        key: 'STORY-2.1',
        title: 'Express REST Server Setup & Port Cleanup Utility',
        userStory: 'As a developer, I want an Express server on port 3001 with better-sqlite3 access and automated port cleanup to prevent EADDRINUSE collisions.',
        ac: 'scripts/clean-ports.js releases stuck processes on ports 3000 and 3001, Express REST server boots connected to .vibe/project.db.',
        status: 'DONE',
        persona: 'amelia'
    },
    {
        epicKey: 'EPIC-2',
        key: 'STORY-2.2',
        title: 'Projects, Sprints & Epics Entity REST APIs',
        userStory: 'As a client or AI agent, I want REST endpoints for Projects, Sprints, and Epics so that project structures can be queried and updated.',
        ac: 'GET/POST/PUT endpoints for /api/projects, /api/sprints, /api/epics execute synchronous SQLite queries in < 20ms.',
        status: 'DONE',
        persona: 'amelia'
    },
    {
        epicKey: 'EPIC-2',
        key: 'STORY-2.3',
        title: 'Story & Task Mutation REST APIs',
        userStory: 'As a developer or AI persona, I want REST API endpoints to fetch, create, and update Stories and Tasks.',
        ac: 'PUT /api/stories/:id and PUT /api/tasks/:id execute SQL updates immediately and return JSON response in < 20ms.',
        status: 'DONE',
        persona: 'amelia'
    },
    {
        epicKey: 'EPIC-2',
        key: 'STORY-2.4',
        title: 'Architecture Invariants & Interactive SQL Query APIs',
        userStory: 'As a developer or dashboard client, I want REST endpoints for Architecture Invariants and raw SQL execution.',
        ac: 'POST /api/sql/execute returns column definitions, rows, and execution duration without crashing on syntax errors.',
        status: 'DONE',
        persona: 'winston'
    },
    {
        epicKey: 'EPIC-2',
        key: 'STORY-2.5',
        title: 'Mandatory Persona Audit Trail Logging Service',
        userStory: 'As a PM or lead dev, I want every state mutation executed by an AI persona logged into persona_logs.',
        ac: 'State mutations insert records into persona_logs capturing persona_name, action_type, summary, executed_sql, and timestamp.',
        status: 'DONE',
        persona: 'mary'
    },

    // EPIC-3
    {
        epicKey: 'EPIC-3',
        key: 'STORY-3.1',
        title: 'React 19 Dashboard Shell, Obsidian Dark Theme & Navigation Header',
        userStory: 'As a developer, I want a dark obsidian dashboard shell (#090d16) with glassmorphism panels, Google fonts, and top nav header.',
        ac: 'App renders in obsidian dark aesthetic with persistent Header displaying logo, project switcher, 8 surface tabs, + New Project button.',
        status: 'DONE',
        persona: 'sally'
    },
    {
        epicKey: 'EPIC-3',
        key: 'STORY-3.2',
        title: 'Project & Sprint Metrics Overview Surface',
        userStory: 'As a project owner, I want an Overview dashboard tab featuring sprint progress bars, velocity charts, epic breakdowns, active invariants, and recent logs.',
        ac: 'Overview tab displays Recharts metrics, sprint progress bar, epic status breakdowns, and recent persona log activity panel.',
        status: 'DONE',
        persona: 'sally'
    },
    {
        epicKey: 'EPIC-3',
        key: 'STORY-3.3',
        title: 'Epics, Stories & Invariants Management Surfaces',
        userStory: 'As a developer, I want dedicated epics and invariants tabs with creation modals.',
        ac: 'Epics surface displays epic cards and story breakdowns with + Create Epic modal; Invariants surface displays safety rules with + Add Invariant modal.',
        status: 'DONE',
        persona: 'sally'
    },
    {
        epicKey: 'EPIC-3',
        key: 'STORY-3.4',
        title: 'BMAD Workflows Runner & Master Prompt Inspector Surfaces',
        userStory: 'As a developer or AI vibe-coder, I want a workflows tab for persona runner directives and a prompt tab with live MYVIBE.md inspection.',
        ac: 'Workflows tab renders persona directives; Prompt tab displays live MYVIBE.md in JetBrains Mono with Copy to Clipboard toast.',
        status: 'DONE',
        persona: 'paige'
    },
    {
        epicKey: 'EPIC-3',
        key: 'STORY-3.5',
        title: 'Real-Time Persona Log Inspector & Interactive SQL Console Surfaces',
        userStory: 'As a developer, I want a logs audit trail inspector and a sql interactive query console tab.',
        ac: 'Logs tab shows filterable activity timeline with formatted SQL blocks; SQL tab provides multiline editor with Ctrl+Enter shortcut.',
        status: 'DONE',
        persona: 'amelia'
    },
    {
        epicKey: 'EPIC-3',
        key: 'STORY-3.6',
        title: 'Project Scaffolding Modal Surface',
        userStory: 'As a developer, I want a + New Project scaffolding modal available in the header.',
        ac: 'Clicking + New Project opens glassmorphism modal with Project Name and Vision fields triggering project initialization.',
        status: 'DONE',
        persona: 'sally'
    },

    // EPIC-4
    {
        epicKey: 'EPIC-4',
        key: 'STORY-4.1',
        title: '4-Column Drag-and-Drop Kanban Board UI',
        userStory: 'As a developer or AI agent, I want an interactive Kanban board categorized into BACKLOG, IN_PROGRESS, IN_REVIEW, and DONE status columns.',
        ac: 'Kanban tab renders glassmorphic cards grouped in 4 columns with priority pills, epic tags, agent badges, and status transition controls.',
        status: 'IN_PROGRESS',
        persona: 'sally'
    },
    {
        epicKey: 'EPIC-4',
        key: 'STORY-4.2',
        title: 'Real-Time Status Mutation & Velocity Sync',
        userStory: 'As a developer, I want dragging a story card or changing its status control to immediately execute a database update and log audit trail.',
        ac: 'Status mutation updates UI optimistically (< 50ms), sends PUT /api/stories/:id, inserts persona_log entry, and syncs sprint velocity.',
        status: 'IN_PROGRESS',
        persona: 'amelia'
    }
];

let addedCount = 0;
let updatedCount = 0;

for (const s of canonicalStories) {
    const epicId = epicIdMap[s.epicKey];
    const existing = db.prepare('SELECT id FROM stories WHERE story_key = ?').get(s.key);
    
    if (existing) {
        db.prepare(`
            UPDATE stories
            SET project_id = ?, epic_id = ?, sprint_id = ?, title = ?, user_story_text = ?, acceptance_criteria = ?, status = ?, assigned_persona = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(projId, epicId, sprintId, s.title, s.userStory, s.ac, s.status, s.persona, existing.id);
        updatedCount++;
    } else {
        const storyId = `story_${s.key.toLowerCase().replace('.', '_').replace('-', '_')}`;
        db.prepare(`
            INSERT INTO stories (id, project_id, epic_id, sprint_id, story_key, title, user_story_text, acceptance_criteria, status, assigned_persona, assigned_agent, assigned_model)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(storyId, projId, epicId, sprintId, s.key, s.title, s.userStory, s.ac, s.status, s.persona, DEFAULT_AGENT, defaultModelFor(DEFAULT_AGENT));
        addedCount++;
    }
}

// 4. Remove legacy sample seed stories if present
db.prepare("DELETE FROM stories WHERE story_key IN ('STORY-101', 'STORY-102', 'STORY-103', 'STORY-104', 'STORY-105', 'STORY-106', 'STORY-107', 'STORY-108')").run();

// 5. Record audit entry in persona_logs
db.prepare(`
    INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
    VALUES (?, ?, 'john', 'REQUIREMENTS_SYNC', 'Synchronized all 17 canonical stories and 4 Epics into .vibe/project.db matching epics.md and sprint-status.yaml', 'UPSERT INTO epics... UPSERT INTO stories...')
`).run(`log_${uuidv4().slice(0, 8)}`, projId);

console.log(`✅ Success! Synchronized ${addedCount} new stories and updated ${updatedCount} existing stories across 4 Epics in .vibe/project.db.`);
