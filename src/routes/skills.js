const express = require('express');
const { fetchSkillDefinition, fetchDbContext, assemblePrompt, runWorkflow, getDbPath } = require('../workflowEngine');
const { DatabaseSync } = require('node:sqlite');

const router = express.Router();

/**
 * GET /api/skills
 * Lists all skill definitions from SQLite database.
 */
router.get('/', (req, res) => {
  try {
    const projectId = req.query.project_id || 'proj_myvibe';
    const db = new DatabaseSync(getDbPath());
    const stmt = db.prepare(`
      SELECT id, project_id, skill_name, persona_name, role, identity, communication_style, principles, system_prompt, created_at, updated_at
      FROM skill_definitions
      WHERE project_id IS NULL OR project_id = ?
      ORDER BY skill_name ASC
    `);
    const skills = stmt.all(projectId);
    db.close();

    res.json({
      success: true,
      count: skills.length,
      skills: skills
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve skill definitions',
      details: error.message
    });
  }
});

/**
 * GET /api/skills/context/live
 * Returns live database context (active epics, story breakdown, architecture invariants).
 */
router.get('/context/live', (req, res) => {
  try {
    const projectId = req.query.project_id || 'proj_myvibe';
    const dbContext = fetchDbContext(projectId);
    res.json({
      success: true,
      context: dbContext
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve live DB context',
      details: error.message
    });
  }
});

/**
 * GET /api/skills/runs/history
 * Returns recent workflow execution runs from SQLite database.
 */
router.get('/runs/history', (req, res) => {
  try {
    const db = new DatabaseSync(getDbPath());
    const stmt = db.prepare(`
      SELECT id, project_id, story_id, workflow_name, runner_agent, runner_model, status, logs, created_at
      FROM workflow_runs
      ORDER BY created_at DESC
      LIMIT 50
    `);
    const runs = stmt.all();
    db.close();

    res.json({
      success: true,
      count: runs.length,
      runs: runs
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve workflow runs',
      details: error.message
    });
  }
});

/**
 * GET /api/skills/:skillName/prompt
 * Assembles complete system prompt + DB context (epics, stories, architecture invariants).
 */
router.get('/:skillName/prompt', (req, res) => {
  const { skillName } = req.params;

  try {
    const skill = fetchSkillDefinition(skillName);

    if (!skill) {
      return res.status(404).json({
        success: false,
        error: `Skill definition '${skillName}' not found`
      });
    }

    const projectId = skill.project_id || 'proj_myvibe';
    const dbContext = fetchDbContext(projectId);
    const assembledPrompt = assemblePrompt(skill, dbContext);

    res.json({
      success: true,
      skill_name: skill.skill_name,
      persona_name: skill.persona_name,
      role: skill.role,
      system_prompt: skill.system_prompt,
      db_context: {
        active_epics_count: dbContext.activeEpics.length,
        total_stories_count: dbContext.totalStories,
        stories_breakdown: dbContext.storiesBreakdown,
        invariants_count: dbContext.invariants.length,
        epics: dbContext.activeEpics,
        invariants: dbContext.invariants
      },
      assembled_prompt: assembledPrompt
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Failed to assemble dynamic prompt for skill',
      details: error.message
    });
  }
});

/**
 * POST /api/skills/:skillName/run
 * Executes BMAD workflow, persists run logs & persona audit logs.
 */
router.post('/:skillName/run', (req, res) => {
  const { skillName } = req.params;
  const { story, dryRun, projectId } = req.body || {};

  try {
    const result = runWorkflow(skillName, {
      story,
      dryRun: Boolean(dryRun),
      projectId
    });

    if (!result.success) {
      return res.status(400).json(result);
    }

    res.json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      error: `Failed to execute workflow '${skillName}'`,
      details: error.message
    });
  }
});

module.exports = router;


