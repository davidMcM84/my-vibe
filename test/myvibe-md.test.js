const { test } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CLI = path.join(__dirname, '..', 'bin', 'myvibe.js');
const DB_MODULE = path.join(__dirname, '..', 'server', 'db.js');

const CORE_TABLES = [
    'projects', 'sprints', 'epics', 'stories', 'tasks',
    'architecture_invariants', 'persona_logs',
];
const PERSONAS = ['@mary', '@winston', '@amelia', '@john', '@paige'];
const CORE_INDEXES = [
    'idx_epics_project', 'idx_stories_project',
    'idx_invariants_project', 'idx_persona_logs_project',
];

function freshDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-test-'));
}

function runCli(cwd, ...cliArgs) {
    return spawnSync(process.execPath, [CLI, ...cliArgs], { cwd, encoding: 'utf8' });
}

function readMd(dir) {
    const p = path.join(dir, 'MYVIBE.md');
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}

test('AC1/AC3: `myvibe init` generates MYVIBE.md at project root within 5s with header metadata table', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const start = Date.now();
    const result = runCli(dir, 'init', '--name', 'Test Project');
    const elapsed = Date.now() - start;

    assert.strictEqual(result.status, 0, `expected exit 0, got ${result.status}: ${result.stderr}`);
    assert.ok(elapsed < 5000, `init took ${elapsed}ms, must be under 5000ms (NFR-1)`);
    assert.ok(fs.existsSync(path.join(dir, 'MYVIBE.md')), 'MYVIBE.md not generated at project root (cwd)');
    assert.match(result.stdout, /MYVIBE\.md/, 'init output must confirm MYVIBE.md generation');

    const md = readMd(dir);
    assert.match(md, /\|\s*\*\*Framework\*\*\s*\|/, 'header table must contain a Framework row');
    assert.match(md, /\|\s*\*\*Database Path\*\*\s*\|\s*`\.vibe\/project\.db`\s*\|/, 'header table must reference .vibe/project.db');
    assert.match(md, /\|\s*\*\*Generated Date\*\*\s*\|/, 'header table must contain a Generated Date row');
    assert.match(md, /\|\s*\*\*Status\*\*\s*\|/, 'header table must contain a Status row');
});

test('AC1: MYVIBE.md embeds the full 7-table DDL with foreign keys, cascades, and indexes', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const result = runCli(dir, 'init', '--name', 'DDL Check');
    assert.strictEqual(result.status, 0, result.stderr);
    const md = readMd(dir);

    for (const table of CORE_TABLES) {
        assert.match(md, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`), `missing DDL for table: ${table}`);
    }
    assert.match(md, /FOREIGN KEY \(project_id\) REFERENCES projects\(id\) ON DELETE CASCADE/, 'DDL must include FK cascades');
    assert.match(md, /FOREIGN KEY \(sprint_id\) REFERENCES sprints\(id\) ON DELETE SET NULL/, 'stories DDL must include sprint FK');
    for (const index of CORE_INDEXES) {
        assert.match(md, new RegExp(index), `missing index in DDL reference: ${index}`);
    }
});

test('AC1: MYVIBE.md contains all 5 persona hooks with goals, SELECT context queries, and mutation templates', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const result = runCli(dir, 'init', '--name', 'Persona Check');
    assert.strictEqual(result.status, 0, result.stderr);
    const md = readMd(dir);

    for (const persona of PERSONAS) {
        assert.match(md, new RegExp(`\`${persona}\``), `missing persona hook: ${persona}`);
    }
    // Context fetch queries from story spec
    assert.match(md, /SELECT \* FROM epics WHERE status != 'COMPLETED';/, '@mary context query missing');
    assert.match(md, /SELECT \* FROM architecture_invariants;/, '@winston context query missing');
    assert.match(md, /LEFT JOIN tasks t ON s\.id = t\.story_id/, '@amelia context query missing');
    assert.match(md, /WHERE sprint_id IS NULL AND status = 'BACKLOG';/, '@john context query missing');
    assert.match(md, /SELECT \* FROM persona_logs ORDER BY timestamp DESC LIMIT 20;/, '@paige context query missing');

    // Every persona hook must ship a mutation template (UPDATE and/or INSERT)
    const hookSections = md.split(/^### /m).filter(s => PERSONAS.some(p => s.includes(`\`${p}\``)));
    assert.strictEqual(hookSections.length, PERSONAS.length, 'expected one hook section per persona');
    for (const section of hookSections) {
        assert.ok(/UPDATE |INSERT INTO /.test(section), `persona hook missing mutation template:\n${section.slice(0, 120)}`);
    }
});

test('AC2: MYVIBE.md contains mandatory execution rules with explicit SQL UPDATE mutation instructions', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const result = runCli(dir, 'init', '--name', 'Rules Check');
    assert.strictEqual(result.status, 0, result.stderr);
    const md = readMd(dir);

    assert.match(md, /MANDATORY EXECUTION RULES/i, 'mandatory execution rules section missing');
    assert.match(md, /SINGLE SOURCE OF TRUTH/i, 'single-source-of-truth directive missing');
    assert.match(md, /MUST[\s\S]{0,200}?`UPDATE`/, 'explicit UPDATE mutation instruction missing');
    assert.match(md, /persona_logs/, 'persona audit logging directive missing');
    assert.match(md, /architecture_invariants/, 'invariant enforcement directive missing');
});

test('Task 1.4: MYVIBE.md contains a quick SQL reference cheat sheet table', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const result = runCli(dir, 'init', '--name', 'Cheat Sheet Check');
    assert.strictEqual(result.status, 0, result.stderr);
    const md = readMd(dir);

    assert.match(md, /QUICK SQL REFERENCE/i, 'cheat sheet section missing');
    assert.match(md, /\|\s*Goal\s*\|\s*SQL Command\s*\|/i, 'cheat sheet must be a Goal / SQL Command table');
});

test('Task 2.1: requiring server/db.js auto-generates MYVIBE.md during initDb()', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const probe = `require(${JSON.stringify(DB_MODULE)}); console.log('loaded');`;
    const result = spawnSync(process.execPath, ['-e', probe], { cwd: dir, encoding: 'utf8' });
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(fs.existsSync(path.join(dir, 'MYVIBE.md')), 'initDb() must generate MYVIBE.md automatically');
});

test('Task 2.3: generateMyVibeMd is exported for standalone programmatic re-generation', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const probe = `
        const fs = require('node:fs');
        const path = require('node:path');
        const db = require(${JSON.stringify(DB_MODULE)});
        const target = path.join(process.cwd(), 'MYVIBE.md');
        fs.rmSync(target, { force: true });
        if (typeof db.generateMyVibeMd !== 'function') {
            throw new Error('generateMyVibeMd is not exported from server/db.js');
        }
        db.generateMyVibeMd();
        if (!fs.existsSync(target)) throw new Error('exported generateMyVibeMd did not regenerate MYVIBE.md');
        console.log('regenerated');
    `;
    const result = spawnSync(process.execPath, ['-e', probe], { cwd: dir, encoding: 'utf8' });
    assert.strictEqual(result.status, 0, result.stderr);
    assert.match(result.stdout, /regenerated/);
});
