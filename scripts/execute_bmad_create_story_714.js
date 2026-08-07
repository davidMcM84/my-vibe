const path = require('path');
const db = require('../server/db');
const { generateMasterPrompt } = require('../server/prompt-generator');
const { v4: uuidv4 } = require('uuid');

const projId = 'proj_myvibe';
const storyKey = 'STORY-714';

console.log(`Executing /bmad-create-story workflow for ${storyKey}...`);

// 1. Fetch story
const story = db.prepare('SELECT * FROM stories WHERE story_key = ?').get(storyKey);
if (!story) {
    console.error(`Story ${storyKey} not found in database!`);
    process.exit(1);
}

console.log('Found story:', story.id, story.title, story.status);

// 2. Clear pre-existing tasks for STORY-714 if any
db.prepare('DELETE FROM tasks WHERE story_id = ?').run(story.id);

// 3. Define implementation tasks for STORY-714
const tasks = [
    {
        order: 1,
        desc: 'Backend Data Model & API Projection — Ensure GET /api/projects/:id (or Overview endpoints) projects project directory path, project name, description/vision, epic status summary, sprint status, and overall focus.'
    },
    {
        order: 2,
        desc: 'Overview Tab UI Component — Enhance src/components/OverviewTab.jsx to render Project Directory path, Name, Description/Vision, Epic Status breakdown, Sprint Status, and Overall Focus in a clear obsidian-styled glassmorphic surface.'
    },
    {
        order: 3,
        desc: 'Integration & Render Tests — Add test suite (test/overview-project-info-714.test.js) verifying OverviewTab and project endpoints correctly present directory, info, epic/sprint status, and focus without regressions.'
    },
    {
        order: 4,
        desc: 'Persona Audit & Status Synchronization — Record @amelia persona log entry and ensure status transitions are persisted in .vibe/project.db.'
    }
];

const insertTaskStmt = db.prepare(`
    INSERT INTO tasks (id, story_id, task_order, description, status)
    VALUES (?, ?, ?, ?, 'PENDING')
`);

const taskIds = [];
for (const t of tasks) {
    const taskId = `task_${uuidv4().slice(0, 8)}`;
    taskIds.push(taskId);
    insertTaskStmt.run(taskId, story.id, t.order, t.desc);
}

// 4. Update story status to READY_FOR_DEV and assign persona amelia
const updateStoryStmt = db.prepare(`
    UPDATE stories
    SET status = 'READY_FOR_DEV',
        assigned_persona = 'amelia',
        assigned_agent = 'antigravity',
        assigned_model = 'gemini-3.6-flash-high',
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
`);
updateStoryStmt.run(story.id);

// 5. Insert persona log for @amelia
const sqlSummary = `UPDATE stories SET status = 'READY_FOR_DEV', assigned_persona = 'amelia' WHERE story_key = '${storyKey}'; INSERT INTO tasks (4 tasks created); Git branch feat/story-714-project-information created.`;
const logId = `log_${uuidv4().slice(0, 8)}`;

db.prepare(`
    INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
    VALUES (?, ?, 'amelia', 'REQUIREMENTS', ?, ?)
`).run(
    logId,
    projId,
    `Executed /bmad-create-story workflow for STORY-714 (STORY 9.2 - Project Information): created ${tasks.length} implementation tasks, assigned @amelia on working branch feat/story-714-project-information, and updated status to READY_FOR_DEV.`,
    sqlSummary
);

// 6. Regenerate MYVIBE.md
const mdPath = path.join(__dirname, '..', 'MYVIBE.md');
generateMasterPrompt(db, mdPath);

console.log('✅ Successfully executed /bmad-create-story workflow for STORY-714!');
console.log(`- Updated status to READY_FOR_DEV`);
console.log(`- Assigned persona: @amelia`);
console.log(`- Working branch: feat/story-714-project-information`);
console.log(`- Created ${tasks.length} tasks in database`);
console.log(`- Inserted audit entry in persona_logs (${logId})`);
console.log(`- Regenerated ${mdPath}`);
