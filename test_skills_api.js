const http = require('http');
const app = require('./src/server');

const PORT = 4040;
let server;

function request(path) {
  return new Promise((resolve, reject) => {
    http.get(`http://localhost:${PORT}${path}`, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch (err) {
          resolve({ status: res.statusCode, body: data });
        }
      });
    }).on('error', reject);
  });
}

async function runTests() {
  console.log('--- STARTING EXPRESS REST API VERIFICATION FOR STORY-601 ---');
  
  server = app.listen(PORT);

  try {
    // Test 1: GET /api/skills
    console.log('\nTesting GET /api/skills...');
    const resSkills = await request('/api/skills');
    console.log(`Status: ${resSkills.status}`);
    console.log(`Success: ${resSkills.body.success}`);
    console.log(`Skills Count: ${resSkills.body.count}`);
    
    if (resSkills.status !== 200 || !resSkills.body.success || resSkills.body.count !== 49) {
      throw new Error(`GET /api/skills failed! Expected 49 skills, got ${resSkills.body.count}`);
    }
    console.log('✅ GET /api/skills verification PASSED (Returned all 49 skills)!');

    // Test 2: GET /api/skills/bmad-agent-dev/prompt
    console.log('\nTesting GET /api/skills/bmad-agent-dev/prompt...');
    const resPrompt = await request('/api/skills/bmad-agent-dev/prompt');
    console.log(`Status: ${resPrompt.status}`);
    console.log(`Skill Name: ${resPrompt.body.skill_name}`);
    console.log(`Persona: ${resPrompt.body.persona_name}`);
    console.log(`DB Context - Active Epics: ${resPrompt.body.db_context.active_epics_count}`);
    console.log(`DB Context - Total Stories: ${resPrompt.body.db_context.total_stories_count}`);
    console.log(`DB Context - Invariants: ${resPrompt.body.db_context.invariants_count}`);

    if (
      resPrompt.status !== 200 ||
      !resPrompt.body.success ||
      !resPrompt.body.assembled_prompt.includes('Live Database Context') ||
      !resPrompt.body.assembled_prompt.includes('Single Local SQLite DB')
    ) {
      throw new Error('GET /api/skills/bmad-agent-dev/prompt failed or missing assembled prompt context!');
    }
    console.log('✅ GET /api/skills/bmad-agent-dev/prompt verification PASSED!');

    // Test 3: GET /api/skills/non-existent-skill/prompt
    console.log('\nTesting GET /api/skills/non-existent-skill/prompt (404 expected)...');
    const res404 = await request('/api/skills/non-existent-skill/prompt');
    console.log(`Status: ${res404.status}`);
    console.log(`Error: ${res404.body.error}`);

    if (res404.status !== 404 || res404.body.success !== false) {
      throw new Error('404 test failed for unknown skill!');
    }
    console.log('✅ 404 handling for unknown skill PASSED!');

    console.log('\n🎉 ALL ACCEPTANCE CRITERIA FOR STORY-601 VERIFIED SUCCESSFULLY!');
  } catch (err) {
    console.error('❌ Test failed:', err);
    process.exitCode = 1;
  } finally {
    server.close();
  }
}

runTests();
