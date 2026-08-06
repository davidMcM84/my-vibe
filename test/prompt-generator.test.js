const { test } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');

const GENERATOR_MODULE = path.join(__dirname, '..', 'server', 'prompt-generator.js');
const DB_MODULE = path.join(__dirname, '..', 'server', 'db.js');

const { extractLiveDDL, buildHeaderTable, generateMasterPrompt, isDDL } = require(GENERATOR_MODULE);

function freshDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-promptgen-'));
}

// Minimal in-memory database that mirrors the shape generateMasterPrompt queries.
function memoryDb() {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    db.exec(`
        CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            vision TEXT,
            status TEXT DEFAULT 'ACTIVE',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS sprints (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            name TEXT NOT NULL,
            goal TEXT,
            start_date DATE,
            end_date DATE,
            status TEXT DEFAULT 'PLANNED',
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_sprints_project ON sprints(project_id);
    `);
    db.prepare("INSERT INTO projects (id, name, vision) VALUES ('p1', 'Drift Test Project', 'A vision statement')").run();
    db.prepare("INSERT INTO sprints (id, project_id, name, status) VALUES ('s1', 'p1', 'Sprint Alpha', 'ACTIVE')").run();
    return db;
}

test('AC2: extractLiveDDL returns live CREATE TABLE and CREATE INDEX statements from sqlite_schema', (t) => {
    const db = memoryDb();
    t.after(() => db.close());

    const ddl = extractLiveDDL(db);
    assert.strictEqual(typeof ddl, 'string', 'extractLiveDDL must return a SQL string');
    assert.match(ddl, /CREATE TABLE IF NOT EXISTS projects\b/, 'missing live projects DDL');
    assert.match(ddl, /CREATE TABLE IF NOT EXISTS sprints\b/, 'missing live sprints DDL');
    assert.match(ddl, /CREATE INDEX IF NOT EXISTS idx_sprints_project\b/, 'missing live index DDL');
    assert.ok(!/sqlite_(schema|master|sequence)/.test(ddl), 'internal sqlite_* objects must be excluded');
});

test('AC2: extractLiveDDL reflects schema mutations without any template change (no DDL drift)', (t) => {
    const db = memoryDb();
    t.after(() => db.close());

    assert.ok(!/mutation_probe/.test(extractLiveDDL(db)), 'probe table must not pre-exist');
    db.exec('CREATE TABLE mutation_probe (id TEXT PRIMARY KEY, payload TEXT)');
    assert.match(extractLiveDDL(db), /CREATE TABLE IF NOT EXISTS mutation_probe\b/, 'new table missing from live DDL (normalized to idempotent form)');

    db.exec('ALTER TABLE mutation_probe ADD COLUMN extra_col INTEGER');
    assert.match(extractLiveDDL(db), /extra_col/, 'ALTER TABLE column missing from live DDL');

    db.exec('DROP TABLE mutation_probe');
    assert.ok(!/mutation_probe/.test(extractLiveDDL(db)), 'dropped table must disappear from live DDL');
});

test('AC3: buildHeaderTable renders all required metadata rows from live database state', (t) => {
    const db = memoryDb();
    t.after(() => db.close());

    const header = buildHeaderTable(db);
    assert.match(header, /\|\s*\*\*Project Name\*\*\s*\|\s*Drift Test Project\s*\|/, 'Project Name row missing');
    assert.match(header, /\|\s*\*\*Vision\*\*\s*\|\s*A vision statement\s*\|/, 'Vision row missing');
    assert.match(header, /\|\s*\*\*Database Path\*\*\s*\|\s*`\.vibe\/project\.db`\s*\|/, 'Database Path row missing');
    assert.match(header, /\|\s*\*\*Journal Mode\*\*\s*\|/, 'Journal Mode (WAL) row missing');
    assert.match(header, /\|\s*\*\*Foreign Keys\*\*\s*\|\s*ON\s*\|/, 'Foreign Keys row missing');
    assert.match(header, /\|\s*\*\*Active Sprint\*\*\s*\|\s*Sprint Alpha\s*\|/, 'Active Sprint row missing');
    assert.match(header, /\|\s*\*\*Table Count\*\*\s*\|\s*2\s*\|/, 'Table Count row must equal live table count');
    assert.match(header, /\|\s*\*\*Generated Date\*\*\s*\|\s*\d{4}-\d{2}-\d{2}T/, 'Generated Date row missing ISO timestamp');
});

test('AC3/AC5: generateMasterPrompt writes a complete, accurate MYVIBE.md to outputPath', (t) => {
    const db = memoryDb();
    const dir = freshDir();
    t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

    const outPath = path.join(dir, 'MYVIBE.md');
    const returned = generateMasterPrompt(db, outPath);
    assert.strictEqual(returned, outPath, 'generateMasterPrompt must return the output path');
    assert.ok(fs.existsSync(outPath), 'MYVIBE.md not written to outputPath');

    const md = fs.readFileSync(outPath, 'utf-8');
    // Header metadata table at the top
    assert.match(md.split('\n').slice(0, 20).join('\n'), /\|\s*\*\*Project Name\*\*\s*\|/, 'header metadata table must be at the top');
    // Mandatory execution rules
    assert.match(md, /MANDATORY EXECUTION RULES/i, 'mandatory rules section missing');
    assert.match(md, /SINGLE SOURCE OF TRUTH/i, 'single-source-of-truth rule missing');
    assert.match(md, /MUST[\s\S]{0,200}?`UPDATE`/, 'explicit SQL UPDATE mutation directive missing');
    // Dynamic DDL from the live schema (not the canonical 7-table template)
    assert.match(md, /CREATE TABLE IF NOT EXISTS projects\b/, 'live DDL missing');
    // Persona prompt hooks
    for (const persona of ['@mary', '@winston', '@amelia', '@john', '@paige']) {
        assert.match(md, new RegExp(`\`${persona}\``), `missing persona hook: ${persona}`);
    }
    // AC5: stated DDL character count must be accurate
    const countMatch = md.match(/\|\s*\*\*DDL Size\*\*\s*\|\s*(\d+) chars\s*\|/);
    assert.ok(countMatch, 'DDL Size row missing from header metadata table');
    assert.strictEqual(Number(countMatch[1]), extractLiveDDL(db).length, 'stated DDL character count is inaccurate');
});

test('AC1: generateMasterPrompt output reflects a schema mutation on regeneration', (t) => {
    const db = memoryDb();
    const dir = freshDir();
    t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

    const outPath = path.join(dir, 'MYVIBE.md');
    generateMasterPrompt(db, outPath);
    assert.ok(!/drift_check_widgets/.test(fs.readFileSync(outPath, 'utf-8')), 'table must not pre-exist in MYVIBE.md');

    db.exec('CREATE TABLE drift_check_widgets (id TEXT PRIMARY KEY, label TEXT NOT NULL)');
    generateMasterPrompt(db, outPath);
    const md = fs.readFileSync(outPath, 'utf-8');
    assert.match(md, /CREATE TABLE IF NOT EXISTS drift_check_widgets\b/, 'regenerated MYVIBE.md must include the new table DDL');
    assert.match(md, /\|\s*\*\*Table Count\*\*\s*\|\s*3\s*\|/, 'Table Count must update after mutation');
});

test('AC1: isDDL classifies structural statements (CREATE/ALTER/DROP) and nothing else', () => {
    assert.ok(isDDL('CREATE TABLE foo (id TEXT)'), 'CREATE must be DDL');
    assert.ok(isDDL('  create index idx_foo on foo(id)'), 'lowercase/padded CREATE must be DDL');
    assert.ok(isDDL('-- leading comment\nCREATE TABLE foo (id TEXT)'), 'comment-prefixed CREATE must be DDL');
    assert.ok(isDDL('/* multiline\ncomment */ DROP TABLE foo'), 'multiline comment-prefixed DROP must be DDL');
    assert.ok(isDDL('ALTER TABLE foo ADD COLUMN bar TEXT'), 'ALTER must be DDL');
    assert.ok(isDDL('drop table foo'), 'DROP must be DDL');
    assert.ok(!isDDL('SELECT * FROM foo'), 'SELECT is not DDL');
    assert.ok(!isDDL("INSERT INTO foo VALUES ('x')"), 'INSERT is not DDL');
    assert.ok(!isDDL("UPDATE foo SET id = 'y'"), 'UPDATE is not DDL');
    assert.ok(!isDDL('DELETE FROM foo'), 'DELETE is not DDL');
    assert.ok(!isDDL(''), 'empty string is not DDL');
});

test('AC1/AC4: initDb() generates MYVIBE.md dynamically, including tables absent from the old static template', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const probe = `require(${JSON.stringify(DB_MODULE)}); console.log('loaded');`;
    const result = spawnSync(process.execPath, ['-e', probe], { cwd: dir, encoding: 'utf8' });
    assert.strictEqual(result.status, 0, result.stderr);

    const md = fs.readFileSync(path.join(dir, 'MYVIBE.md'), 'utf-8');
    // These framework tables exist in the live schema but were NOT in the static 1.2 template:
    for (const tbl of ['skill_definitions', 'prd_documents', 'system_context', 'headers']) {
        assert.match(md, new RegExp(`CREATE TABLE IF NOT EXISTS ${tbl}\\b`), `dynamic DDL must include live table: ${tbl}`);
    }
});

test('AC4: `myvibe init` confirms MYVIBE.md was dynamically generated from the SQLite DDL', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const CLI = path.join(__dirname, '..', 'bin', 'myvibe.js');
    const result = spawnSync(process.execPath, [CLI, 'init', '--name', 'CLI Regen Check'], { cwd: dir, encoding: 'utf8' });
    assert.strictEqual(result.status, 0, result.stderr);
    assert.match(result.stdout, /MYVIBE\.md/, 'init output must reference MYVIBE.md');
    assert.match(result.stdout, /dynamically generated from .*SQLite DDL/i, 'init must confirm dynamic generation from the SQLite DDL schema');
});

test('AC1/AC4: regeneratePromptBridge is exposed on the db module and picks up live schema mutations', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const probe = `
        const fs = require('node:fs');
        const path = require('node:path');
        const db = require(${JSON.stringify(DB_MODULE)});
        if (typeof db.regeneratePromptBridge !== 'function') {
            throw new Error('regeneratePromptBridge is not exposed on the db module');
        }
        db.exec('CREATE TABLE IF NOT EXISTS regen_probe (id TEXT PRIMARY KEY, note TEXT)');
        db.regeneratePromptBridge();
        const md = fs.readFileSync(path.join(process.cwd(), 'MYVIBE.md'), 'utf-8');
        if (!/CREATE TABLE IF NOT EXISTS regen_probe\\b/.test(md)) {
            throw new Error('regeneratePromptBridge did not refresh MYVIBE.md with new DDL');
        }
        console.log('regenerated-with-mutation');
    `;
    const result = spawnSync(process.execPath, ['-e', probe], { cwd: dir, encoding: 'utf8' });
    assert.strictEqual(result.status, 0, result.stderr);
    assert.match(result.stdout, /regenerated-with-mutation/);
});
