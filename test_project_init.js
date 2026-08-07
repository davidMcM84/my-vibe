const assert = require('assert');
const http = require('http');
const app = require('./src/server');
const { DatabaseSync } = require('node:sqlite');
const { getDbPath } = require('./src/workflowEngine');

const PORT = 3988;

function request(method, path, body = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: '127.0.0.1',
      port: PORT,
      path,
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
  console.log('Starting STORY-701 Project Initializer Engine test suite...');

  const server = app.listen(PORT, async () => {
    console.log(`Test server running on port ${PORT}`);

    try {
      // 1. Test GET /api/projects
      console.log('\n--- 1. Testing GET /api/projects ---');
      const getProjRes = await request('GET', '/api/projects');
      assert.strictEqual(getProjRes.statusCode, 200);
      assert.strictEqual(getProjRes.body.success, true);
      assert.ok(Array.isArray(getProjRes.body.projects));
      console.log(`✓ GET /api/projects returned ${getProjRes.body.count} projects.`);

      // 2. Test POST /api/projects/init (Default Bootstrapping)
      console.log('\n--- 2. Testing POST /api/projects/init (Default Bootstrapping) ---');
      const testProjId = `proj_test_701_${Date.now()}`;
      const initPayload = {
        projectId: testProjId,
        name: 'STORY-701 Initializer App',
        vision: 'Test suite validation of project initializer engine in SQLite database.',
        persona: 'john'
      };

      const initRes = await request('POST', '/api/projects/init', initPayload);
      assert.strictEqual(initRes.statusCode, 201);
      assert.strictEqual(initRes.body.success, true);
      assert.strictEqual(initRes.body.project.id, testProjId);
      assert.strictEqual(initRes.body.project.name, 'STORY-701 Initializer App');
      assert.ok(initRes.body.sprint.id);
      assert.ok(initRes.body.seeded.system_context_count > 0);
      assert.ok(initRes.body.seeded.epics_count > 0);
      assert.ok(initRes.body.seeded.invariants_count > 0);
      assert.ok(initRes.body.seeded.skill_definitions_count > 0);
      console.log(`✓ POST /api/projects/init created project '${testProjId}' with default sprint & epics.`);

      // 3. Verify SQLite DB Persistence for test project
      console.log('\n--- 3. Verifying SQLite Database Rows ---');
      const db = new DatabaseSync(getDbPath());

      // Check projects row
      const projRow = db.prepare('SELECT * FROM projects WHERE id = ?').get(testProjId);
      assert.ok(projRow);
      assert.strictEqual(projRow.name, 'STORY-701 Initializer App');

      // Check sprints row
      const sprintRow = db.prepare('SELECT * FROM sprints WHERE project_id = ?').get(testProjId);
      assert.ok(sprintRow);

      // Check system_context rows
      const ctxRows = db.prepare('SELECT * FROM system_context WHERE project_id = ?').all(testProjId);
      assert.ok(ctxRows.length >= 3);

      // Check epics rows
      const epicRows = db.prepare('SELECT * FROM epics WHERE project_id = ?').all(testProjId);
      assert.ok(epicRows.length >= 4);

      // Check invariants rows
      const invRows = db.prepare('SELECT * FROM architecture_invariants WHERE project_id = ?').all(testProjId);
      assert.ok(invRows.length >= 4);

      // Check persona log entry
      const logRow = db.prepare('SELECT * FROM persona_logs WHERE project_id = ? AND action_type = ?').get(testProjId, 'PROJECT_INIT');
      assert.ok(logRow);
      assert.strictEqual(logRow.persona_name, 'john');

      db.close();
      console.log('✓ SQLite database tables verified cleanly for bootstrapped project state.');

      // 4. Test POST /api/projects/init with Custom Overrides
      console.log('\n--- 4. Testing POST /api/projects/init with Custom Overrides ---');
      const customProjId = `proj_custom_${Date.now()}`;
      const customPayload = {
        projectId: customProjId,
        name: 'Custom Vibe App',
        vision: 'App with customized system context and epic suite.',
        systemContext: [
          { context_key: 'CUSTOM_CTX', title: 'Custom Title', content_markdown: '# Custom Markdown' }
        ],
        epics: [
          { epic_key: 'EPIC-C1', title: 'Custom Scaffolding Epic', summary: 'Custom epic overview.', priority: 'HIGH' }
        ],
        invariants: [
          { category: 'SECURITY', rule_title: 'STRICT_AUTH', rule_description: 'Require authorization header.', rationale: 'Security requirement.' }
        ]
      };

      const customInitRes = await request('POST', '/api/projects/init', customPayload);
      assert.strictEqual(customInitRes.statusCode, 201);
      assert.strictEqual(customInitRes.body.success, true);
      assert.strictEqual(customInitRes.body.project.id, customProjId);
      assert.strictEqual(customInitRes.body.seeded.system_context_count, 1);
      assert.strictEqual(customInitRes.body.seeded.epics_count, 1);
      assert.strictEqual(customInitRes.body.seeded.invariants_count, 1);
      console.log('✓ POST /api/projects/init custom overrides verified successfully.');

      console.log('\n==================================================');
      console.log('🎉 ALL STORY-701 PROJECT INITIALIZER TEST ASSERTIONS PASSED!');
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
