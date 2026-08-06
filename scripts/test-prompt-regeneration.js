#!/usr/bin/env node
// Story 1.3 verification script (AC #1, #2, #5): proves that schema mutations
// on .vibe/project.db automatically flow into a regenerated MYVIBE.md.
//
// Runs the whole scenario inside a throwaway temp directory (a child process
// is used because server/db.js resolves .vibe from process.cwd()), so it never
// touches the real project database. Exits 0 on success, 1 on any failure.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DB_MODULE = path.join(__dirname, '..', 'server', 'db.js');

const scenario = `
    const fs = require('node:fs');
    const path = require('node:path');
    const assert = require('node:assert');

    const mdPath = path.join(process.cwd(), 'MYVIBE.md');
    const readMd = () => fs.readFileSync(mdPath, 'utf-8');

    // 1. initDb() on require must generate MYVIBE.md from the live schema
    const db = require(${JSON.stringify(DB_MODULE)});
    assert.ok(fs.existsSync(mdPath), 'initDb() did not generate MYVIBE.md');
    let md = readMd();
    assert.match(md, /CREATE TABLE IF NOT EXISTS projects\\b/, 'live DDL missing from initial MYVIBE.md');
    assert.match(md, /\\|\\s*\\*\\*Project Name\\*\\*\\s*\\|/, 'header metadata table missing');
    assert.match(md, /\\|\\s*\\*\\*Generated Date\\*\\*\\s*\\|/, 'generation timestamp missing');
    console.log('  ✅ initDb() generated MYVIBE.md with live DDL + header metadata table');

    // 2. Adding a table + regeneration must publish the new DDL
    assert.ok(!/regen_script_probe/.test(md), 'probe table unexpectedly pre-exists');
    db.exec('CREATE TABLE regen_script_probe (id TEXT PRIMARY KEY, payload TEXT)');
    db.regeneratePromptBridge(db);
    md = readMd();
    assert.match(md, /CREATE TABLE IF NOT EXISTS regen_script_probe\\b/, 'new table DDL missing after regeneration');
    console.log('  ✅ CREATE TABLE mutation appears in regenerated MYVIBE.md');

    // 3. Modifying the table (ALTER) must also flow through
    db.exec('ALTER TABLE regen_script_probe ADD COLUMN mutated_col INTEGER');
    db.regeneratePromptBridge(db);
    md = readMd();
    assert.match(md, /mutated_col/, 'ALTER TABLE column missing after regeneration');
    console.log('  ✅ ALTER TABLE mutation appears in regenerated MYVIBE.md');

    // 4. Header metadata (table count + DDL char count) must stay accurate
    const { extractLiveDDL } = require(${JSON.stringify(path.join(__dirname, '..', 'server', 'prompt-generator.js'))});
    const tableCount = db.prepare(
        "SELECT COUNT(*) AS count FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
    ).get().count;
    assert.match(md, new RegExp('\\\\|\\\\s*\\\\*\\\\*Table Count\\\\*\\\\*\\\\s*\\\\|\\\\s*' + tableCount + '\\\\s*\\\\|'), 'Table Count row is stale');
    const stated = md.match(/\\|\\s*\\*\\*DDL Size\\*\\*\\s*\\|\\s*(\\d+) chars\\s*\\|/);
    assert.ok(stated, 'DDL Size row missing');
    assert.strictEqual(Number(stated[1]), extractLiveDDL(db).length, 'DDL Size character count is inaccurate');
    console.log('  ✅ Header metadata (Table Count, DDL Size) is accurate after mutations');
`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-regen-verify-'));
console.log('🧪 Verifying prompt regeneration engine in isolated dir:', dir, '\n');

const result = spawnSync(process.execPath, ['-e', scenario], { cwd: dir, encoding: 'utf8' });
if (result.stdout) process.stdout.write(result.stdout);
fs.rmSync(dir, { recursive: true, force: true });

if (result.status !== 0) {
    console.error('\n❌ Prompt regeneration verification FAILED:\n' + result.stderr);
    process.exit(1);
}
console.log('\n✅ All prompt regeneration checks passed — MYVIBE.md tracks live schema mutations.');
