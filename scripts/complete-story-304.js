const db = require('../server/db');
const { v4: uuidv4 } = require('uuid');

db.transaction(() => {
    // 1. Complete all tasks for STORY-304
    db.prepare(`UPDATE tasks SET status = 'COMPLETED', dev_notes = 'Verified via unit and integration tests (test/story-drawer-304.test.js & test/kanban-*.test.js)', updated_at = CURRENT_TIMESTAMP WHERE story_id = 'story_5ddcfff2'`).run();
    
    // 2. Mark story as DONE
    db.prepare(`UPDATE stories SET status = 'DONE', updated_at = CURRENT_TIMESTAMP WHERE id = 'story_5ddcfff2'`).run();

    // 3. Insert persona log entry for @paige
    const logId = 'log_' + uuidv4().slice(0, 8);
    const sqlExecuted = `UPDATE tasks SET status = 'COMPLETED' WHERE story_id = 'story_5ddcfff2'; UPDATE stories SET status = 'DONE' WHERE id = 'story_5ddcfff2';`;
    db.prepare(`
        INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
        VALUES (?, ?, ?, ?, ?, ?)
    `).run(
        logId,
        'proj_myvibe',
        'paige',
        'CODE_REVIEW',
        'Completed STORY-304: Story Drawer Runner Selector & Live Log Viewer with Agent/Model selection and SSE Live Log Viewer.',
        sqlExecuted
    );
})();

console.log('Database updated successfully.');
