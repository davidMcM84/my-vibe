const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../server/db');
const { triggerWorkflowRun } = require('../server/runner');

test('workflow execution engine - triggerWorkflowRun', async (t) => {
  const project = db.prepare("SELECT * FROM projects LIMIT 1").get();
  assert.ok(project, 'Project should exist');

  const story = db.prepare("SELECT * FROM stories LIMIT 1").get();
  assert.ok(story, 'Story should exist');

  const run = await triggerWorkflowRun({
    projectId: project.id,
    storyId: story.id,
    workflowName: 'bmad-dev-story',
    runnerAgent: 'antigravity',
    runnerModel: 'gemini-3.6-flash',
  });

  assert.ok(run.id, 'Run ID should be generated');
  assert.equal(run.story_id, story.id);
  assert.equal(run.workflow_name, 'bmad-dev-story');
  assert.equal(run.runner_agent, 'antigravity');
  assert.equal(run.runner_model, 'gemini-3.6-flash');

  await new Promise((resolve) => setTimeout(resolve, 300));

  const updatedRun = db.prepare("SELECT * FROM workflow_runs WHERE id = ?").get(run.id);
  assert.equal(updatedRun.status, 'COMPLETED', 'Workflow run should be COMPLETED');
  assert.ok(updatedRun.logs.includes('completed successfully'), 'Logs should report success');
});

test('workflow_configs - DB persistence', (t) => {
  const cfg = db.prepare("SELECT * FROM workflow_configs WHERE stage = 'IN_PROGRESS' LIMIT 1").get();
  assert.ok(cfg, 'Workflow config should exist for IN_PROGRESS');
  assert.equal(cfg.workflow_name, 'bmad-dev-story');
});
