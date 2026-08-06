const db = require('../server/db');
const { v4: uuidv4 } = require('uuid');
// The runner selection is written explicitly below rather than left to the
// stories column DEFAULT: on a database created by an older build that default
// is still the id the catalogue carried then, and a seeded story would be born
// pointing at a model the CLI no longer accepts.
const { DEFAULT_AGENT, defaultModelFor } = require('../server/model-catalog');

const projId = 'proj_myvibe';
const sprintId = 'sprint_01';

console.log('🚀 Seeding EPIC-6 and EPIC-7 into .vibe/project.db...\n');

// Insert EPIC-6
const epic6Id = 'epic_06';
const existingEpic6 = db.prepare('SELECT id FROM epics WHERE epic_key = ?').get('EPIC-6');
if (existingEpic6) {
    db.prepare('UPDATE epics SET title = ?, summary = ? WHERE id = ?')
      .run('DB-Backed BMAD Workflows & /bmad-x-x Execution Protocol', 'Store and execute all 49 BMAD skill workflows directly from SQLite tables', existingEpic6.id);
} else {
    db.prepare(`
        INSERT INTO epics (id, project_id, epic_key, title, summary, priority, status)
        VALUES (?, ?, 'EPIC-6', 'DB-Backed BMAD Workflows & /bmad-x-x Execution Protocol', 'Store and execute all 49 BMAD skill workflows directly from SQLite tables', 1, 'IN_PROGRESS')
    `).run(epic6Id, projId);
}

// Insert EPIC-7
const epic7Id = 'epic_07';
const existingEpic7 = db.prepare('SELECT id FROM epics WHERE epic_key = ?').get('EPIC-7');
if (existingEpic7) {
    db.prepare('UPDATE epics SET title = ?, summary = ? WHERE id = ?')
      .run('Multi-Tenant Project Bootstrap Engine (CLI & UI)', 'Initialize new projects via CLI or UI with full DB-backed BMAD setup', existingEpic7.id);
} else {
    db.prepare(`
        INSERT INTO epics (id, project_id, epic_key, title, summary, priority, status)
        VALUES (?, ?, 'EPIC-7', 'Multi-Tenant Project Bootstrap Engine (CLI & UI)', 'Initialize new projects via CLI or UI with full DB-backed BMAD setup', 1, 'IN_PROGRESS')
    `).run(epic7Id, projId);
}

const targetEpic6Id = existingEpic6 ? existingEpic6.id : epic6Id;
const targetEpic7Id = existingEpic7 ? existingEpic7.id : epic7Id;

// Stories for EPIC-6
const storiesEpic6 = [
    {
        key: 'STORY-601',
        title: 'Express REST API for DB Skill Definitions & Dynamic Prompt Resolution',
        text: 'As an AI agent or UI user, I want REST endpoints to query skill definitions and resolve dynamic prompts from SQLite so that workflow execution relies 100% on the database.',
        ac: 'GET /api/skills lists all 49 skills; GET /api/skills/:skillName/prompt assembles complete system prompt + DB context.'
    },
    {
        key: 'STORY-602',
        title: 'CLI Workflow Execution Engine (myvibe run <workflow>)',
        text: 'As a vibe coder, I want to call /bmad-x-x workflows via CLI (e.g. myvibe run bmad-prd) so that the CLI fetches context and prompts straight from .vibe/project.db.',
        ac: 'myvibe run <skill-name> fetches skill_definitions row and active project_id context from SQLite.'
    },
    {
        key: 'STORY-603',
        title: 'Interactive Web Dashboard Workflows Tab',
        text: 'As a user, I want a dedicated Workflows tab in the web UI to browse, filter, inspect prompts, and run all 49 DB-backed BMAD workflows.',
        ac: 'UI presents searchable grid of skills with execution preview and DB context inspector.'
    }
];

// Stories for EPIC-7
const storiesEpic7 = [
    {
        key: 'STORY-701',
        title: 'DB-Backed BMAD Project Initializer Engine',
        text: 'As a system engine, I want a core initialization routine that bootstraps projects, system context, default epics, and skill definitions in SQLite.',
        ac: 'POST /api/projects/init creates project row, seeds system_context, skill_definitions overrides, default sprint & epics.'
    },
    {
        key: 'STORY-702',
        title: 'CLI Project Initialization Command (myvibe init)',
        text: 'As a developer, I want a CLI command (myvibe init --name ... --vision ...) to spin up new projects with complete DB-backed BMAD context.',
        ac: 'myvibe init runs project initialization and verifies SQLite tables are seeded.'
    },
    {
        key: 'STORY-703',
        title: 'UI + New Project Modal & Project Switcher',
        text: 'As a UI user, I want a modal to create new projects and a header dropdown to switch active project context dynamically.',
        ac: 'Header contains project switcher dropdown and + New Project button triggering initialization modal.'
    }
];

for (const s of storiesEpic6) {
    const existing = db.prepare('SELECT id FROM stories WHERE story_key = ?').get(s.key);
    if (!existing) {
        db.prepare(`
            INSERT INTO stories (id, project_id, epic_id, sprint_id, story_key, title, user_story_text, acceptance_criteria, status, assigned_persona, assigned_agent, assigned_model)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'IN_PROGRESS', 'john', ?, ?)
        `).run('story_' + uuidv4().slice(0, 8), projId, targetEpic6Id, sprintId, s.key, s.title, s.text, s.ac, DEFAULT_AGENT, defaultModelFor(DEFAULT_AGENT));
    }
}

for (const s of storiesEpic7) {
    const existing = db.prepare('SELECT id FROM stories WHERE story_key = ?').get(s.key);
    if (!existing) {
        db.prepare(`
            INSERT INTO stories (id, project_id, epic_id, sprint_id, story_key, title, user_story_text, acceptance_criteria, status, assigned_persona, assigned_agent, assigned_model)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'IN_PROGRESS', 'john', ?, ?)
        `).run('story_' + uuidv4().slice(0, 8), projId, targetEpic7Id, sprintId, s.key, s.title, s.text, s.ac, DEFAULT_AGENT, defaultModelFor(DEFAULT_AGENT));
    }
}

// Log persona action
db.prepare(`
    INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
    VALUES (?, ?, 'john', 'REQUIREMENTS', 'Authored EPIC-6 and EPIC-7 with 6 User Stories for DB-Backed Workflows and Project Setup Engine', 'INSERT INTO epics, stories...')
`).run('log_' + uuidv4().slice(0, 8), projId);

console.log('✅ EPIC-6, EPIC-7, and 6 User Stories successfully written to .vibe/project.db!');
