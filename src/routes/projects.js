const express = require('express');
const { initProject, getDbPath } = require('../workflowEngine');
const { DatabaseSync } = require('node:sqlite');

const router = express.Router();

/**
 * POST /api/projects/init
 * Creates project row, seeds system_context, skill_definitions overrides, default sprint & epics.
 */
router.post('/init', (req, res) => {
  try {
    const options = req.body || {};
    const result = initProject(options);
    res.status(201).json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Failed to initialize project',
      details: error.message
    });
  }
});

/**
 * GET /api/projects
 * Lists all projects in SQLite database.
 */
router.get('/', (req, res) => {
  try {
    const db = new DatabaseSync(getDbPath());
    const stmt = db.prepare(`SELECT id, name, vision, status, created_at, updated_at FROM projects ORDER BY created_at DESC`);
    const projects = stmt.all();
    db.close();

    res.json({
      success: true,
      count: projects.length,
      projects
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve projects list',
      details: error.message
    });
  }
});

module.exports = router;
