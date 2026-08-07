const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const app = require('./src/server');
const { DatabaseSync } = require('node:sqlite');
const { getDbPath } = require('./src/workflowEngine');

const PORT = 3991;

function request(method, reqPath, body = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: '127.0.0.1',
      port: PORT,
      path: reqPath,
      method,
      headers: {
        'Content-Type': 'application/json'
      }
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const isJson = res.headers['content-type'] && res.headers['content-type'].includes('application/json');
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body: isJson ? JSON.parse(data) : data
          });
        } catch (e) {
          resolve({ statusCode: res.statusCode, headers: res.headers, body: data });
        }
      });
    });

    req.on('error', reject);

    if (body) {
      req.write(JSON.stringify(body));
    }
    req.end();
  });
}

async function runTests() {
  console.log('Starting STORY-708 Kanban Notification Icons Test Suite...');

  const server = app.listen(PORT, async () => {
    console.log(`Test server listening on port ${PORT}`);

    try {
      // 1. Verify CSS styles in public/style.css
      console.log('\n--- 1. Verifying public/style.css Notification Icons Styles ---');
      const cssContent = fs.readFileSync(path.join(__dirname, 'public/style.css'), 'utf8');
      assert.ok(cssContent.includes('.agent-status-dot'), 'style.css must contain .agent-status-dot styling');
      assert.ok(cssContent.includes('.agent-status-dot.running'), 'style.css must contain .agent-status-dot.running');
      assert.ok(cssContent.includes('.agent-status-dot.completed'), 'style.css must contain .agent-status-dot.completed');
      assert.ok(cssContent.includes('.agent-status-dot.failed'), 'style.css must contain .agent-status-dot.failed');
      assert.ok(cssContent.includes('@keyframes agent-glow-pulse'), 'style.css must define agent-glow-pulse animation');
      console.log('✓ public/style.css glowing dot CSS assertions passed.');

      // 2. Verify app.js rendering logic for agent dots
      console.log('\n--- 2. Verifying public/app.js Rendering Logic ---');
      const jsContent = fs.readFileSync(path.join(__dirname, 'public/app.js'), 'utf8');
      assert.ok(jsContent.includes('agent-status-dot running'), 'app.js must render running agent dot');
      assert.ok(jsContent.includes('agent-status-dot completed'), 'app.js must render completed agent dot');
      assert.ok(jsContent.includes('agent-status-dot failed'), 'app.js must render failed agent dot');
      console.log('✓ public/app.js story card dot rendering assertions passed.');

      // 3. Test GET /api/epics/kanban returns agent_run_status property
      console.log('\n--- 3. Testing REST API GET /api/epics/kanban Status Mapping ---');
      const kanbanRes = await request('GET', '/api/epics/kanban?project_id=proj_myvibe');
      assert.strictEqual(kanbanRes.statusCode, 200);
      assert.strictEqual(kanbanRes.body.success, true);
      assert.ok(Array.isArray(kanbanRes.body.stories));
      
      const sampleStory = kanbanRes.body.stories[0];
      assert.ok('agent_run_status' in sampleStory, 'Stories returned from /api/epics/kanban must contain agent_run_status');
      console.log(`✓ GET /api/epics/kanban returned ${kanbanRes.body.stories.length} stories with agent_run_status field.`);

      // 4. Inject test workflow runs with RUNNING, COMPLETED, and FAILED status into SQLite DB
      console.log('\n--- 4. Testing Dynamic Status Mapping with Workflow Runs ---');
      const db = new DatabaseSync(getDbPath());

      // Insert workflow runs for test tracking
      const getStoryId = (key) => {
        const row = db.prepare(`SELECT id FROM stories WHERE story_key = ? OR id = ?`).get(key, key);
        return row ? row.id : key;
      };

      const insertRun = db.prepare(`
        INSERT INTO workflow_runs (id, project_id, story_id, workflow_name, runner_agent, runner_model, status, logs, created_at, updated_at)
        VALUES (?, 'proj_myvibe', ?, 'test_workflow', 'antigravity', 'gemini-3.6-flash-high', ?, 'Test run log', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `);

      const testRun1 = `test_run_running_${Date.now()}`;
      const testRun2 = `test_run_completed_${Date.now()}`;
      const testRun3 = `test_run_failed_${Date.now()}`;

      insertRun.run(testRun1, getStoryId('STORY-708'), 'RUNNING');
      insertRun.run(testRun2, getStoryId('STORY-701'), 'COMPLETED');
      insertRun.run(testRun3, getStoryId('STORY-702'), 'FAILED');

      db.close();

      // Query /api/epics/kanban to confirm mapped agent_run_status values
      const updatedKanban = await request('GET', '/api/epics/kanban?project_id=proj_myvibe');
      assert.strictEqual(updatedKanban.statusCode, 200);

      const story708 = updatedKanban.body.stories.find(s => s.story_key === 'STORY-708' || s.id === 'STORY-708');
      const story701 = updatedKanban.body.stories.find(s => s.story_key === 'STORY-701' || s.id === 'STORY-701');
      const story702 = updatedKanban.body.stories.find(s => s.story_key === 'STORY-702' || s.id === 'STORY-702');

      if (story708) {
        assert.strictEqual(story708.agent_run_status, 'RUNNING', 'STORY-708 agent_run_status should be RUNNING');
      }
      if (story701) {
        assert.strictEqual(story701.agent_run_status, 'COMPLETED', 'STORY-701 agent_run_status should be COMPLETED');
      }
      if (story702) {
        assert.strictEqual(story702.agent_run_status, 'FAILED', 'STORY-702 agent_run_status should be FAILED');
      }

      console.log('✓ Dynamic status mapping for RUNNING, COMPLETED, and FAILED workflow runs verified cleanly.');

      console.log('\n==================================================');
      console.log('🎉 ALL STORY-708 KANBAN NOTIFICATION ICONS TESTS PASSED!');
      console.log('==================================================');

    } catch (err) {
      console.error('\n❌ TEST FAILED:', err);
      process.exitCode = 1;
    } finally {
      server.close();
      process.exit(process.exitCode || 0);
    }
  });
}

runTests();
