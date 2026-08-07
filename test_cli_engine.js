const assert = require('assert');
const { execSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const { fetchSkillDefinition, fetchDbContext, assemblePrompt, getDbPath } = require('./src/workflowEngine');

const DB_PATH = getDbPath();

console.log('--- Starting CLI Workflow Execution Engine Tests ---');

// 1. Direct Engine Unit Tests
console.log('[Test 1] Fetching skill definition from SQLite...');
const prdSkill = fetchSkillDefinition('bmad-prd', DB_PATH);
assert(prdSkill, 'bmad-prd skill should exist in SQLite database');
assert.strictEqual(prdSkill.skill_name, 'bmad-prd');
console.log('✓ Test 1 passed: Skill definition fetched successfully.');

// 2. Fetch Live DB Context Unit Test
console.log('[Test 2] Fetching live database context...');
const projectId = prdSkill.project_id || 'proj_myvibe';
const dbContext = fetchDbContext(projectId, DB_PATH);
assert(dbContext.activeEpics.length > 0, 'Should have active epics');
assert(dbContext.totalStories > 0, 'Should have total stories count');
assert(dbContext.invariants.length > 0, 'Should have architecture invariants');
console.log(`✓ Test 2 passed: Active Epics: ${dbContext.activeEpics.length}, Total Stories: ${dbContext.totalStories}, Invariants: ${dbContext.invariants.length}`);

// 3. Dynamic Prompt Assembly Test
console.log('[Test 3] Testing dynamic prompt assembly...');
const assembledPrompt = assemblePrompt(prdSkill, dbContext);
assert(assembledPrompt.includes('Live Database Context (proj_myvibe)'), 'Prompt must contain Live Database Context');
assert(assembledPrompt.includes('Active Epics'), 'Prompt must contain Active Epics section');
assert(assembledPrompt.includes('Architecture Invariants'), 'Prompt must contain Architecture Invariants');
console.log('✓ Test 3 passed: Dynamic prompt assembled with live DB context.');

// 4. CLI Execution via Binary (node bin/myvibe.js run bmad-prd)
console.log('[Test 4] Executing CLI binary (myvibe run bmad-prd)...');
const cliOutput = execSync('node bin/myvibe.js run bmad-prd', { encoding: 'utf8' });
assert(cliOutput.includes('[MyVibe CLI Success]'), 'CLI output should indicate success');
assert(cliOutput.includes("Workflow execution completed for 'bmad-prd'"), 'CLI should output workflow execution completion');
console.log('✓ Test 4 passed: CLI command executed successfully.');

// 5. CLI Execution with --dry-run
console.log('[Test 5] Executing CLI binary with --dry-run...');
const dryRunOutput = execSync('node bin/myvibe.js run bmad-dev-story --story STORY-602 --dry-run', { encoding: 'utf8' });
assert(dryRunOutput.includes('[MyVibe CLI Dry-Run]'), 'CLI output should indicate dry-run');
assert(dryRunOutput.includes('bmad-dev-story'), 'CLI should reference skill name');
console.log('✓ Test 5 passed: CLI dry-run executed successfully.');

// 6. CLI Execution with Unknown Skill
console.log('[Test 6] Testing CLI error handling for non-existent skill...');
try {
  execSync('node bin/myvibe.js run non-existent-skill', { encoding: 'utf8', stdio: 'pipe' });
  assert.fail('Should have failed for non-existent skill');
} catch (err) {
  assert(err.status !== 0, 'Exit code should be non-zero for unknown skill');
  assert(err.stderr.includes("Skill workflow 'non-existent-skill' not found"), 'Error message should report missing skill');
  console.log('✓ Test 6 passed: Non-existent skill handled with error status 1.');
}

// 7. DB Verification of workflow_runs and persona_logs
console.log('[Test 7] Verifying database records in workflow_runs and persona_logs...');
const db = new DatabaseSync(DB_PATH);
const latestRun = db.prepare(`
  SELECT * FROM workflow_runs WHERE workflow_name = 'bmad-prd' ORDER BY created_at DESC LIMIT 1
`).get();
assert(latestRun, 'workflow_runs record should exist for bmad-prd');
assert.strictEqual(latestRun.status, 'COMPLETED');
assert(latestRun.logs.includes('CLI Workflow Engine execution started'), 'Logs should match CLI execution');

const latestPersonaLog = db.prepare(`
  SELECT * FROM persona_logs WHERE action_type = 'CLI_WORKFLOW_RUN' ORDER BY timestamp DESC LIMIT 1
`).get();
assert(latestPersonaLog, 'persona_logs audit record should exist');
assert(latestPersonaLog.summary.includes("Executed workflow 'bmad-prd'"), 'Persona log summary should detail workflow run');
db.close();
console.log('✓ Test 7 passed: workflow_runs and persona_logs verified in SQLite database.');

console.log('\n========================================');
console.log('ALL CLI ENGINE TESTS PASSED SUCCESSFULLY!');
console.log('========================================\n');
