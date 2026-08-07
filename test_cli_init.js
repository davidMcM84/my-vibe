const assert = require('assert');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { DatabaseSync } = require('node:sqlite');

console.log('--- Starting STORY-702 CLI Project Initialization (myvibe init) Test Suite ---');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-cli-test-702-'));
const vibeDir = path.join(tmpDir, '.vibe');
fs.mkdirSync(vibeDir, { recursive: true });
const testDbPath = path.join(vibeDir, 'project.db');

console.log(`Using temporary test database: ${testDbPath}`);

try {
  // 1. Test CLI myvibe init command with flags --name, --vision, --project-id
  console.log('\n[Test 1] Executing CLI binary: myvibe init --name ... --vision ...');
  const projId = `proj_cli_702_${Date.now()}`;
  const cmd = `node bin/myvibe.js init --name "CLI Test Project" --vision "Automated test project via myvibe init" --project-id "${projId}" --db-path "${testDbPath}"`;
  const output = execSync(cmd, { encoding: 'utf8' });
  
  assert(output.includes('[MyVibe CLI Success]'), 'Output should indicate CLI success');
  assert(output.includes('Project initialization completed cleanly'), 'Output should state project initialization completed');
  assert(output.includes(projId), 'Output should display project ID');
  assert(output.includes('CLI Test Project'), 'Output should display project name');
  console.log('✓ Test 1 passed: myvibe init executed successfully via CLI.');

  // 2. Verify SQLite database tables are created & seeded
  console.log('\n[Test 2] Verifying SQLite database tables and seeded rows...');
  const db = new DatabaseSync(testDbPath);

  // Verify projects table
  const proj = db.prepare('SELECT * FROM projects WHERE id = ?').get(projId);
  assert.ok(proj, 'Project row should exist in SQLite');
  assert.strictEqual(proj.name, 'CLI Test Project');
  assert.strictEqual(proj.vision, 'Automated test project via myvibe init');
  assert.strictEqual(proj.status, 'ACTIVE');

  // Verify sprints table
  const sprint = db.prepare('SELECT * FROM sprints WHERE project_id = ?').get(projId);
  assert.ok(sprint, 'Sprint row should exist in SQLite');
  assert.strictEqual(sprint.status, 'ACTIVE');

  // Verify system_context table
  const contexts = db.prepare('SELECT * FROM system_context WHERE project_id = ?').all(projId);
  assert.ok(contexts.length >= 3, 'Should seed at least 3 system context entries');

  // Verify epics table
  const epics = db.prepare('SELECT * FROM epics WHERE project_id = ?').all(projId);
  assert.ok(epics.length >= 4, 'Should seed at least 4 default epics');

  // Verify architecture_invariants table
  const invariants = db.prepare('SELECT * FROM architecture_invariants WHERE project_id = ?').all(projId);
  assert.ok(invariants.length >= 4, 'Should seed at least 4 architecture invariants');

  // Verify skill_definitions table
  const skills = db.prepare('SELECT * FROM skill_definitions WHERE project_id = ?').all(projId);
  assert.ok(skills.length >= 1, 'Should seed default skill definitions');

  // Verify persona_logs table audit entry
  const log = db.prepare('SELECT * FROM persona_logs WHERE project_id = ? AND action_type = ?').get(projId, 'PROJECT_INIT');
  assert.ok(log, 'Persona audit log should exist for PROJECT_INIT');
  assert.strictEqual(log.persona_name, 'john');

  db.close();
  console.log('✓ Test 2 passed: All SQLite tables seeded and verified cleanly.');

  // 3. Test CLI myvibe init with --json flag
  console.log('\n[Test 3] Executing CLI binary with --json flag...');
  const jsonProjId = `proj_json_${Date.now()}`;
  const jsonCmd = `node bin/myvibe.js init --name "JSON Project" --vision "JSON format vision" --project-id "${jsonProjId}" --db-path "${testDbPath}" --json`;
  const jsonOutput = execSync(jsonCmd, { encoding: 'utf8' });
  const parsedRes = JSON.parse(jsonOutput);
  
  assert.strictEqual(parsedRes.success, true);
  assert.strictEqual(parsedRes.project.id, jsonProjId);
  assert.strictEqual(parsedRes.project.name, 'JSON Project');
  assert.ok(parsedRes.seeded.epics_count > 0);
  console.log('✓ Test 3 passed: CLI --json flag output structured JSON payload.');

  // 4. Verify MYVIBE.md synchronization
  console.log('\n[Test 4] Verifying MYVIBE.md file synchronization...');
  const myvibePath = path.join(tmpDir, 'MYVIBE.md');
  assert(fs.existsSync(myvibePath), 'MYVIBE.md file should be generated in project root');
  const mdContent = fs.readFileSync(myvibePath, 'utf8');
  assert(mdContent.includes('MYVIBE Framework Project State & Schema Mirror'), 'MYVIBE.md should have header');
  assert(mdContent.includes(jsonProjId), 'MYVIBE.md should reference initialized project');
  console.log('✓ Test 4 passed: MYVIBE.md file generated and synchronized cleanly.');

  console.log('\n========================================================');
  console.log('🎉 ALL STORY-702 CLI PROJECT INIT TEST ASSERTIONS PASSED!');
  console.log('========================================================\n');

} catch (err) {
  console.error('❌ Test failed with error:', err);
  process.exitCode = 1;
} finally {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch (e) {}
}
