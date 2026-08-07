const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const app = require('./src/server');
const { DatabaseSync } = require('node:sqlite');
const { getDbPath } = require('./src/workflowEngine');

const PORT = 3989;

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
  console.log('Starting STORY-703 Project Switcher & New Project Modal Test Suite...');

  const server = app.listen(PORT, async () => {
    console.log(`Test server listening on port ${PORT}`);

    try {
      // 1. Verify index.html contains required DOM elements
      console.log('\n--- 1. Verifying public/index.html UI Elements ---');
      const htmlContent = fs.readFileSync(path.join(__dirname, 'public/index.html'), 'utf8');
      assert.ok(htmlContent.includes('id="project-switcher"'), 'index.html must contain #project-switcher dropdown');
      assert.ok(htmlContent.includes('id="open-new-project-modal-btn"'), 'index.html must contain #open-new-project-modal-btn button');
      assert.ok(htmlContent.includes('id="new-project-modal"'), 'index.html must contain #new-project-modal modal window');
      assert.ok(htmlContent.includes('id="new-project-form"'), 'index.html must contain #new-project-form form element');
      assert.ok(htmlContent.includes('id="init-project-btn"'), 'index.html must contain #init-project-btn submit button');
      console.log('✓ index.html UI markup assertions passed.');

      // 2. Verify app.js contains Project Switcher & Modal logic
      console.log('\n--- 2. Verifying public/app.js Implementation ---');
      const jsContent = fs.readFileSync(path.join(__dirname, 'public/app.js'), 'utf8');
      assert.ok(jsContent.includes('initProjectSwitcher'), 'app.js must implement initProjectSwitcher()');
      assert.ok(jsContent.includes('loadProjectsList'), 'app.js must implement loadProjectsList()');
      assert.ok(jsContent.includes('initProjectModal'), 'app.js must implement initProjectModal()');
      assert.ok(jsContent.includes('handleNewProjectSubmit'), 'app.js must implement handleNewProjectSubmit()');
      console.log('✓ app.js script assertions passed.');

      // 3. Verify style.css contains design system tokens & layout rules
      console.log('\n--- 3. Verifying public/style.css Styles ---');
      const cssContent = fs.readFileSync(path.join(__dirname, 'public/style.css'), 'utf8');
      assert.ok(cssContent.includes('.header-project-group'), 'style.css must contain .header-project-group');
      assert.ok(cssContent.includes('.project-switcher-select'), 'style.css must contain .project-switcher-select');
      assert.ok(cssContent.includes('.modal-box-sm'), 'style.css must contain .modal-box-sm');
      console.log('✓ style.css visual styling assertions passed.');

      // 4. Verify REST API GET /api/projects
      console.log('\n--- 4. Testing REST API GET /api/projects ---');
      const getRes = await request('GET', '/api/projects');
      assert.strictEqual(getRes.statusCode, 200);
      assert.strictEqual(getRes.body.success, true);
      assert.ok(Array.isArray(getRes.body.projects));
      console.log(`✓ GET /api/projects returned ${getRes.body.count} projects.`);

      // 5. Verify POST /api/projects/init integration with dynamic context
      console.log('\n--- 5. Testing POST /api/projects/init project creation & context switching ---');
      const newProjId = `proj_switcher_test_${Date.now()}`;
      const newProjPayload = {
        projectId: newProjId,
        name: 'STORY-703 Switcher App',
        vision: 'Dynamic project switching test validation in SQLite database.',
        persona: 'john'
      };

      const initRes = await request('POST', '/api/projects/init', newProjPayload);
      assert.strictEqual(initRes.statusCode, 201);
      assert.strictEqual(initRes.body.success, true);
      assert.strictEqual(initRes.body.project.id, newProjId);

      // Verify created project is returned in GET /api/projects
      const updatedGetRes = await request('GET', '/api/projects');
      assert.ok(updatedGetRes.body.projects.some(p => p.id === newProjId), `Project ${newProjId} should appear in GET /api/projects`);

      // Verify GET /api/skills/context/live with project_id parameter
      const ctxRes = await request('GET', `/api/skills/context/live?project_id=${newProjId}`);
      assert.strictEqual(ctxRes.statusCode, 200);
      assert.strictEqual(ctxRes.body.success, true);
      assert.strictEqual(ctxRes.body.context.projectId, newProjId);
      console.log(`✓ POST /api/projects/init and GET /api/skills/context/live?project_id=${newProjId} verified clean.`);

      console.log('\n==================================================');
      console.log('🎉 ALL STORY-703 PROJECT SWITCHER & MODAL TEST ASSERTIONS PASSED!');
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
