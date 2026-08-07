const path = require('path');
const db = require('../server/db');
const { generateMasterPrompt } = require('../server/prompt-generator');
const { v4: uuidv4 } = require('uuid');

const projId = 'proj_myvibe';
const storyKey = 'STORY-304';

console.log(`Executing /bmad-create-story workflow for ${storyKey}...`);

// 1. Fetch story
const story = db.prepare('SELECT * FROM stories WHERE story_key = ?').get(storyKey);
if (!story) {
    console.error(`Story ${storyKey} not found in database!`);
    process.exit(1);
}

console.log('Found story:', story.id, story.title, story.status);

// 2. Clear pre-existing tasks for STORY-304 if any
db.prepare('DELETE FROM tasks WHERE story_id = ?').run(story.id);

// 3. Define implementation tasks for STORY-304
const tasks = [
    {
        order: 1,
        desc: 'Add Agent & Model selection dropdown controls to the Story Drawer UI (src/components/KanbanTab.jsx) for per-story agent/model configuration and persist changes via PUT /api/stories/:id'
    },
    {
        order: 2,
        desc: 'Add backend API endpoints/handlers in server/index.js & server/db.js to support fetching workflow runs and updating assigned_agent & assigned_model for a story'
    },
    {
        order: 3,
        desc: 'Implement Live BMAD Workflow Runs terminal/log viewer panel inside the Story Drawer (src/components/KanbanTab.jsx), rendering execution logs with auto-scroll and status badges'
    },
    {
        order: 4,
        desc: 'Integration test & verify Agent/Model dropdowns and Live Log Viewer functionality in the Story Drawer'
    }
];

const insertTaskStmt = db.prepare(`
    INSERT INTO tasks (id, story_id, task_order, description, status)
    VALUES (?, ?, ?, ?, 'PENDING')
`);

for (const t of tasks) {
    const taskId = `task_${uuidv4().slice(0, 8)}`;
    insertTaskStmt.run(taskId, story.id, t.order, t.desc);
}

// 4. Update story status to READY_FOR_DEV and assign persona paige
const updateStoryStmt = db.prepare(`
    UPDATE stories
    SET status = 'READY_FOR_DEV',
        assigned_persona = 'paige',
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
`);
updateStoryStmt.run(story.id);

// 5. Insert persona log
const sqlSummary = `UPDATE stories SET status = 'READY_FOR_DEV', assigned_persona = 'paige' WHERE story_key = 'STORY-304'; INSERT INTO tasks (id, story_id, task_order, description, status) VALUES (${tasks.length} tasks)`;
const logId = `log_${uuidv4().slice(0, 8)}`;

db.prepare(`
    INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
    VALUES (?, ?, 'paige', 'REQUIREMENTS', ?, ?)
`).run(
    logId,
    projId,
    `Executed /bmad-create-story workflow for STORY-304 (Story Drawer Runner Selector & Live Log Viewer): created ${tasks.length} implementation tasks and set status to READY_FOR_DEV`,
    sqlSummary
);

// 6. Regenerate MYVIBE.md
const mdPath = path.join(__dirname, '..', 'MYVIBE.md');
generateMasterPrompt(db, mdPath);

console.log('✅ Successfully executed /bmad-create-story workflow for STORY-304!');
console.log(`- Updated status to READY_FOR_DEV`);
console.log(`- Assigned persona: @paige`);
console.log(`- Created ${tasks.length} tasks in database`);
console.log(`- Inserted audit entry in persona_logs (${logId})`);
console.log(`- Regenerated ${mdPath}`);
