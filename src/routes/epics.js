const express = require('express');
const { getDbPath } = require('../workflowEngine');
const { DatabaseSync } = require('node:sqlite');
const crypto = require('crypto');

const router = express.Router();

/**
 * GET /api/epics
 * Lists all epics for a project along with story completion metrics.
 */
router.get('/', (req, res) => {
  try {
    const projectId = req.query.project_id || 'proj_myvibe';
    const db = new DatabaseSync(getDbPath());

    const epicsStmt = db.prepare(`
      SELECT id, project_id, epic_key, title, summary, priority, status, created_at, updated_at
      FROM epics
      WHERE project_id = ?
      ORDER BY priority ASC, epic_key ASC
    `);
    const epics = epicsStmt.all(projectId);

    // Attach story completion stats to each epic
    const enrichedEpics = epics.map(epic => {
      const storyStatsStmt = db.prepare(`
        SELECT 
          COUNT(*) as total_stories,
          SUM(CASE WHEN status IN ('DONE', 'COMPLETED') THEN 1 ELSE 0 END) as completed_stories
        FROM stories
        WHERE epic_id = ? OR epic_id = ?
      `);
      const stats = storyStatsStmt.get(epic.id, epic.epic_key) || { total_stories: 0, completed_stories: 0 };
      const total = stats.total_stories || 0;
      const completed = stats.completed_stories || 0;
      const can_close = total > 0 && total === completed && epic.status !== 'COMPLETE';

      return {
        ...epic,
        total_stories: total,
        completed_stories: completed,
        can_close: can_close
      };
    });

    db.close();

    res.json({
      success: true,
      count: enrichedEpics.length,
      epics: enrichedEpics
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve epics',
      details: error.message
    });
  }
});

/**
 * GET /api/epics/kanban
 * Retrieves stories grouped by Kanban columns (BACKLOG, TODO, IN_PROGRESS, DONE)
 * filtered ONLY to active epics (epic status != 'COMPLETE').
 */
router.get('/kanban', (req, res) => {
  try {
    const projectId = req.query.project_id || 'proj_myvibe';
    const db = new DatabaseSync(getDbPath());

    const kanbanStmt = db.prepare(`
      SELECT 
        s.id, s.project_id, s.epic_id, s.sprint_id, s.story_key, s.title, 
        s.user_story_text, s.acceptance_criteria, s.status, s.assigned_persona, 
        s.assigned_agent, s.assigned_model, s.created_at, s.updated_at,
        e.title as epic_title, e.epic_key, e.status as epic_status,
        (
          SELECT wr.status 
          FROM workflow_runs wr 
          WHERE wr.story_id = s.id OR wr.story_id = s.story_key 
          ORDER BY wr.created_at DESC, wr.rowid DESC LIMIT 1
        ) as agent_run_status
      FROM stories s
      JOIN epics e ON (s.epic_id = e.id OR s.epic_id = e.epic_key)
      WHERE s.project_id = ? AND e.status != 'COMPLETE'
      ORDER BY s.story_key ASC
    `);

    const stories = kanbanStmt.all(projectId);
    db.close();

    // Group stories into columns
    const columns = {
      BACKLOG: [],
      TODO: [],
      IN_PROGRESS: [],
      DONE: []
    };

    stories.forEach(story => {
      const col = story.status === 'COMPLETED' ? 'DONE' : (columns[story.status] ? story.status : 'BACKLOG');
      columns[col].push(story);
    });

    res.json({
      success: true,
      count: stories.length,
      columns,
      stories
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve Kanban stories',
      details: error.message
    });
  }
});

/**
 * PUT /api/epics/:id/status
 * Updates epic status to COMPLETE (or requested status), validating story completion
 * and logging mandatory persona audit log for @amelia.
 */
router.put('/:id/status', (req, res) => {
  const epicId = req.params.id;
  const newStatus = (req.body.status || 'COMPLETE').toUpperCase();
  const persona = req.body.persona || 'amelia';
  const force = Boolean(req.body.force);

  try {
    const db = new DatabaseSync(getDbPath());

    // 1. Fetch Epic
    const findStmt = db.prepare(`
      SELECT id, project_id, epic_key, title, status FROM epics WHERE id = ? OR epic_key = ?
    `);
    const epic = findStmt.get(epicId, epicId);

    if (!epic) {
      db.close();
      return res.status(404).json({
        success: false,
        error: `Epic '${epicId}' not found.`
      });
    }

    // 2. Validate Story Completion if transitioning to COMPLETE
    if (newStatus === 'COMPLETE' && !force) {
      const uncompletedStmt = db.prepare(`
        SELECT COUNT(*) as uncompleted_count
        FROM stories
        WHERE (epic_id = ? OR epic_id = ?) AND status NOT IN ('DONE', 'COMPLETED')
      `);
      const uncompletedRes = uncompletedStmt.get(epic.id, epic.epic_key);
      const uncompletedCount = uncompletedRes ? uncompletedRes.uncompleted_count : 0;

      if (uncompletedCount > 0) {
        db.close();
        return res.status(400).json({
          success: false,
          error: `Cannot close Epic '${epic.epic_key}': ${uncompletedCount} story/stories are not completed yet. All stories must be DONE before closing an epic.`,
          uncompleted_count: uncompletedCount
        });
      }
    }

    // 3. Update Epic Status
    const updateStmt = db.prepare(`
      UPDATE epics
      SET status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `);
    updateStmt.run(newStatus, epic.id);

    // 4. Register Persona Log Audit Trail for @amelia
    const logId = `log_${crypto.randomBytes(4).toString('hex')}`;
    const logSummary = `Executed epic status transition to '${newStatus}' for epic [${epic.epic_key}] (${epic.title}) by persona @${persona}. Active Kanban filter will exclude closed epic stories.`;
    const sqlExecuted = `UPDATE epics SET status = '${newStatus}', updated_at = CURRENT_TIMESTAMP WHERE id = '${epic.id}';`;

    const logStmt = db.prepare(`
      INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed, timestamp)
      VALUES (?, ?, ?, 'EPIC_STATUS_MUTATION', ?, ?, CURRENT_TIMESTAMP)
    `);
    logStmt.run(logId, epic.project_id, persona, logSummary, sqlExecuted);

    db.close();

    res.json({
      success: true,
      message: `Epic '${epic.epic_key}' status updated to '${newStatus}' successfully by @${persona}.`,
      epic: {
        id: epic.id,
        epic_key: epic.epic_key,
        title: epic.title,
        status: newStatus
      },
      audit_log_id: logId
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      error: `Failed to update epic status for '${epicId}'`,
      details: error.message
    });
  }
});

module.exports = router;
