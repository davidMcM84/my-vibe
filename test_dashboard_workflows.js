const assert = require('assert');
const http = require('http');
const app = require('./src/server');

const PORT = 3892;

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
  console.log('Starting MyVibe Web Dashboard & Workflows Tab test suite...');

  const server = app.listen(PORT, async () => {
    console.log(`Test server running on port ${PORT}`);

    try {
      // 1. Test Health Endpoint
      console.log('\n--- 1. Testing GET /api/health ---');
      const healthRes = await request('GET', '/api/health');
      assert.strictEqual(healthRes.statusCode, 200);
      assert.strictEqual(healthRes.body.status, 'OK');
      console.log('✓ GET /api/health passed.');

      // 2. Test Skills Endpoint (All 49 Skills)
      console.log('\n--- 2. Testing GET /api/skills ---');
      const skillsRes = await request('GET', '/api/skills');
      assert.strictEqual(skillsRes.statusCode, 200);
      assert.strictEqual(skillsRes.body.success, true);
      assert.strictEqual(skillsRes.body.count, 49);
      assert.strictEqual(skillsRes.body.skills.length, 49);
      console.log(`✓ GET /api/skills returned ${skillsRes.body.count} DB-backed skills.`);

      // 3. Test Live Context Endpoint
      console.log('\n--- 3. Testing GET /api/skills/context/live ---');
      const contextRes = await request('GET', '/api/skills/context/live');
      assert.strictEqual(contextRes.statusCode, 200);
      assert.strictEqual(contextRes.body.success, true);
      const ctx = contextRes.body.context;
      assert.ok(ctx.activeEpics.length > 0);
      assert.ok(ctx.totalStories > 0);
      assert.ok(ctx.invariants.length > 0);
      console.log(`✓ GET /api/skills/context/live verified (${ctx.activeEpics.length} epics, ${ctx.totalStories} stories, ${ctx.invariants.length} invariants).`);


      // 4. Test Prompt Resolution Endpoint for bmad-dev-story
      console.log('\n--- 4. Testing GET /api/skills/bmad-dev-story/prompt ---');
      const promptRes = await request('GET', '/api/skills/bmad-dev-story/prompt');
      assert.strictEqual(promptRes.statusCode, 200);
      assert.strictEqual(promptRes.body.success, true);
      assert.strictEqual(promptRes.body.skill_name, 'bmad-dev-story');
      assert.ok(promptRes.body.assembled_prompt.includes('Live Database Context (proj_myvibe)'));
      console.log('✓ GET /api/skills/bmad-dev-story/prompt assembled dynamic prompt correctly.');


      // 5. Test Workflow Run Endpoint
      console.log('\n--- 5. Testing POST /api/skills/bmad-dev-story/run ---');
      const runRes = await request('POST', '/api/skills/bmad-dev-story/run', { story: 'STORY-603' });
      assert.strictEqual(runRes.statusCode, 200);
      assert.strictEqual(runRes.body.success, true);
      assert.ok(runRes.body.runId.startsWith('run_'));
      assert.ok(runRes.body.logId.startsWith('log_'));
      console.log(`✓ POST /api/skills/bmad-dev-story/run executed cleanly (Run ID: ${runRes.body.runId}).`);

      // 6. Test Workflow Runs History Endpoint
      console.log('\n--- 6. Testing GET /api/skills/runs/history ---');
      const runsRes = await request('GET', '/api/skills/runs/history');
      assert.strictEqual(runsRes.statusCode, 200);
      assert.strictEqual(runsRes.body.success, true);
      assert.ok(runsRes.body.runs.length > 0);
      console.log(`✓ GET /api/skills/runs/history returned ${runsRes.body.count} workflow run records.`);

      // 7. Test Web Dashboard UI Serving
      console.log('\n--- 7. Testing Web Dashboard UI Static Files ---');
      const indexRes = await request('GET', '/');
      assert.strictEqual(indexRes.statusCode, 200);
      assert.ok(typeof indexRes.body === 'string' && indexRes.body.includes('MyVibe BMAD'));
      assert.ok(indexRes.body.includes('Workflows'));
      console.log('✓ GET / served Web Dashboard UI HTML cleanly.');

      const styleRes = await request('GET', '/style.css');
      assert.strictEqual(styleRes.statusCode, 200);
      assert.ok(typeof styleRes.body === 'string' && styleRes.body.includes('--bg-dark'));
      console.log('✓ GET /style.css served CSS styles cleanly.');

      const appJsRes = await request('GET', '/app.js');
      assert.strictEqual(appJsRes.statusCode, 200);
      assert.ok(typeof appJsRes.body === 'string' && appJsRes.body.includes('loadSkills'));
      console.log('✓ GET /app.js served JavaScript bundle cleanly.');

      console.log('\n==================================================');
      console.log('🎉 ALL 7 WORKFLOW & DASHBOARD TEST SUITE ASSERTIONS PASSED!');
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
