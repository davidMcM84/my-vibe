const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const app = require('./src/server');
const { DatabaseSync } = require('node:sqlite');
const { getDbPath } = require('./src/workflowEngine');

const PORT = 3990;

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
  console.log('Starting STORY-706 Epic Closure & Kanban Active Filtering Test Suite...');

  const server = app.listen(PORT, async () => {
    console.log(`Test server listening on port ${PORT}`);

    try {
      // 1. Verify index.html UI elements for Epics & Kanban
      console.log('\n--- 1. Verifying public/index.html UI Elements ---');
      const htmlContent = fs.readFileSync(path.join(__dirname, 'public/index.html'), 'utf8');
      assert.ok(htmlContent.includes('data-tab="epics-kanban-tab"'), 'index.html must contain epics-kanban-tab button');
      assert.ok(htmlContent.includes('id="epics-grid"'), 'index.html must contain #epics-grid container');
      assert.ok(htmlContent.includes('class="kanban-board"'), 'index.html must contain .kanban-board container');
      console.log('✓ index.html Epics & Kanban UI markup assertions passed.');

      // 2. Verify app.js implementation of loadEpicsAndKanban and closeEpic
      console.log('\n--- 2. Verifying public/app.js Script Logic ---');
      const jsContent = fs.readFileSync(path.join(__dirname, 'public/app.js'), 'utf8');
      assert.ok(jsContent.includes('loadEpicsAndKanban'), 'app.js must implement loadEpicsAndKanban()');
      assert.ok(jsContent.includes('closeEpic'), 'app.js must implement closeEpic()');
      console.log('✓ app.js script assertions passed.');

      // 3. Test GET /api/epics
      console.log('\n--- 3. Testing REST API GET /api/epics ---');
      const epicsRes = await request('GET', '/api/epics?project_id=proj_myvibe');
      assert.strictEqual(epicsRes.statusCode, 200);
      assert.strictEqual(epicsRes.body.success, true);
      assert.ok(Array.isArray(epicsRes.body.epics));
      console.log(`✓ GET /api/epics returned ${epicsRes.body.count} epics for proj_myvibe.`);

      // 4. Test GET /api/epics/kanban BEFORE epic closure
      console.log('\n--- 4. Testing REST API GET /api/epics/kanban (Active Epics Filtering) ---');
      const initialKanbanRes = await request('GET', '/api/epics/kanban?project_id=proj_myvibe');
      assert.strictEqual(initialKanbanRes.statusCode, 200);
      assert.strictEqual(initialKanbanRes.body.success, true);
      const initialCount = initialKanbanRes.body.count;
      console.log(`✓ Initial active Kanban stories count: ${initialCount}`);

      // 5. Test PUT /api/epics/:id/status validation failure (uncompleted epic)
      console.log('\n--- 5. Testing PUT /api/epics/:id/status Validation (Uncompleted Epic) ---');
      const uncompletedEpicRes = await request('PUT', '/api/epics/epic_03/status', { status: 'COMPLETE', persona: 'amelia' });
      assert.strictEqual(uncompletedEpicRes.statusCode, 400, 'Closing epic with pending stories should fail with 400');
      assert.strictEqual(uncompletedEpicRes.body.success, false);
      assert.ok(uncompletedEpicRes.body.error.includes('not completed yet'));
      console.log('✓ Validation correctly prevented closing epic_03 with uncompleted stories.');

      // 6. Test PUT /api/epics/:id/status success on epic with all stories DONE (e.g. epic_01)
      console.log('\n--- 6. Testing PUT /api/epics/epic_01/status (Closing Completed Epic) ---');
      const closeRes = await request('PUT', '/api/epics/epic_01/status', { status: 'COMPLETE', persona: 'amelia' });
      assert.strictEqual(closeRes.statusCode, 200);
      assert.strictEqual(closeRes.body.success, true);
      assert.strictEqual(closeRes.body.epic.status, 'COMPLETE');
      console.log(`✓ Epic epic_01 status successfully set to COMPLETE.`);

      // 7. Verify Persona Audit Log for @amelia
      console.log('\n--- 7. Verifying Persona Audit Log Registration for @amelia ---');
      const db = new DatabaseSync(getDbPath());
      const auditLog = db.prepare(`
        SELECT * FROM persona_logs 
        WHERE persona_name = 'amelia' AND action_type = 'EPIC_STATUS_MUTATION'
        ORDER BY timestamp DESC LIMIT 1
      `).get();
      db.close();

      assert.ok(auditLog, 'Persona audit log for @amelia must be present');
      assert.strictEqual(auditLog.persona_name, 'amelia');
      assert.strictEqual(auditLog.action_type, 'EPIC_STATUS_MUTATION');
      console.log(`✓ Persona audit log for @amelia verified (Log ID: ${auditLog.id}).`);

      // 8. Test GET /api/epics/kanban AFTER epic closure (verifying closed epic stories are filtered out)
      console.log('\n--- 8. Verifying Kanban Filtering Excludes Closed Epic Stories ---');
      const filteredKanbanRes = await request('GET', '/api/epics/kanban?project_id=proj_myvibe');
      assert.strictEqual(filteredKanbanRes.statusCode, 200);
      
      const closedEpicStories = filteredKanbanRes.body.stories.filter(s => s.epic_id === 'epic_01' || s.epic_key === 'EPIC-1');
      assert.strictEqual(closedEpicStories.length, 0, 'Kanban board must not return stories belonging to COMPLETED epic_01');
      console.log(`✓ Kanban board successfully filtered out all stories for COMPLETED epic epic_01 (Stories before: ${initialCount}, after: ${filteredKanbanRes.body.count}).`);

      // Reset epic_01 back to IN_PROGRESS so project remains clean for dev story update script
      const dbReset = new DatabaseSync(getDbPath());
      dbReset.prepare(`UPDATE epics SET status = 'IN_PROGRESS' WHERE id = 'epic_01'`).run();
      dbReset.close();

      console.log('\n==================================================');
      console.log('🎉 ALL STORY-706 EPIC CLOSURE & KANBAN FILTERING TESTS PASSED!');
      console.log('==================================================\n');

    } catch (err) {
      console.error('❌ Test failed with error:', err);
      process.exitCode = 1;
    } finally {
      server.close();
    }
  });
}

runTests();
