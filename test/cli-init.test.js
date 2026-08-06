const { test } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');

const CLI = path.join(__dirname, '..', 'bin', 'myvibe.js');
const DB_MODULE = path.join(__dirname, '..', 'server', 'db.js');

const CORE_TABLES = [
    'projects', 'sprints', 'epics', 'stories', 'tasks',
    'architecture_invariants', 'persona_logs',
];
const SUPPORT_TABLES = ['skill_definitions', 'prd_documents', 'system_context', 'headers'];
const INDEXES = [
    'idx_epics_project', 'idx_stories_project', 'idx_invariants_project',
    'idx_persona_logs_project', 'idx_prd_docs_project', 'idx_skill_defs',
    'idx_headers_project', 'uq_sys_context',
];
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function freshDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-test-'));
}

function runCli(cwd, ...cliArgs) {
    return spawnSync(process.execPath, [CLI, ...cliArgs], { cwd, encoding: 'utf8' });
}

function openDb(dir) {
    return new Database(path.join(dir, '.vibe', 'project.db'), { readonly: true });
}

test('AC1: bare `myvibe init` creates .vibe/project.db in cwd within 5s, exit 0', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const start = Date.now();
    const result = runCli(dir, 'init');
    const elapsed = Date.now() - start;

    assert.strictEqual(result.status, 0, `expected exit 0, got ${result.status}: ${result.stderr}`);
    assert.ok(elapsed < 5000, `init took ${elapsed}ms, must be under 5000ms (NFR-1)`);
    assert.ok(fs.existsSync(path.join(dir, '.vibe', 'project.db')), '.vibe/project.db not created in cwd');
    assert.match(result.stdout, /successfully initialized/i, 'output must confirm success');
});

test('AC1/AC5: `myvibe init --name` creates project, header, sprint, epic, story records', (t) => {
    const dir = freshDir();
    let db;
    t.after(() => {
        if (db) db.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const result = runCli(dir, 'init', '--name', 'Test Project', '--vision', 'Testing vision');
    assert.strictEqual(result.status, 0, result.stderr);

    db = openDb(dir);

    const proj = db.prepare("SELECT * FROM projects WHERE name = 'Test Project'").get();
    assert.ok(proj, 'named project record missing');
    assert.strictEqual(proj.status, 'ACTIVE');
    assert.strictEqual(proj.vision, 'Testing vision');

    const header = db.prepare('SELECT * FROM headers WHERE project_id = ?').get(proj.id);
    assert.ok(header, 'header config record missing for initialized project');
    assert.strictEqual(header.header_key, 'main_header');

    assert.ok(db.prepare('SELECT * FROM sprints WHERE project_id = ?').get(proj.id), 'sprint record missing');
    const epic = db.prepare('SELECT * FROM epics WHERE project_id = ?').get(proj.id);
    assert.ok(epic, 'epic record missing');
    assert.ok(db.prepare('SELECT * FROM stories WHERE project_id = ?').get(proj.id), 'story record missing');

    const auditLog = db.prepare("SELECT * FROM persona_logs WHERE project_id = ? AND action_type = 'INIT'").get(proj.id);
    assert.ok(auditLog, 'init must write an audit record to persona_logs');
});

test('AC1: bare init defaults project name to the current directory name', (t) => {
    const dir = freshDir();
    let db;
    t.after(() => {
        if (db) db.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const result = runCli(dir, 'init');
    assert.strictEqual(result.status, 0, result.stderr);

    db = openDb(dir);

    const expectedName = path.basename(dir);
    const proj = db.prepare('SELECT * FROM projects WHERE name = ?').get(expectedName);
    assert.ok(proj, `expected default project named '${expectedName}'`);
});

test('Task 1: generated primary keys are UUID v4 strings; --project-id override respected', (t) => {
    const dir = freshDir();
    let db;
    t.after(() => {
        if (db) db.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    runCli(dir, 'init', '--name', 'UUID Check');

    db = openDb(dir);

    const proj = db.prepare("SELECT * FROM projects WHERE name = 'UUID Check'").get();
    assert.match(proj.id, UUID_V4, `project id '${proj.id}' is not a UUID v4`);
    for (const table of ['sprints', 'epics', 'stories', 'headers']) {
        const row = db.prepare(`SELECT id FROM ${table} WHERE project_id = ?`).get(proj.id);
        assert.match(row.id, UUID_V4, `${table} id '${row.id}' is not a UUID v4`);
    }

    const dir2 = freshDir();
    let db2;
    t.after(() => {
        if (db2) db2.close();
        fs.rmSync(dir2, { recursive: true, force: true });
    });

    const r2 = runCli(dir2, 'init', '--name', 'Pinned Id', '--project-id', 'proj_custom_123');
    assert.strictEqual(r2.status, 0, r2.stderr);
    db2 = openDb(dir2);
    assert.ok(db2.prepare("SELECT * FROM projects WHERE id = 'proj_custom_123'").get(), '--project-id override not honored');
});

test('AC2: foreign_keys ON and WAL mode enabled on the db.js connection', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const probe = `
        const db = require(${JSON.stringify(DB_MODULE)});
        let fkEnforced = false;
        try {
            db.prepare("INSERT INTO stories (id, epic_id, story_key, title, user_story_text, acceptance_criteria) VALUES ('x', 'no_such_epic', 'S', 'T', 'U', 'A')").run();
        } catch (err) {
            fkEnforced = /FOREIGN KEY/i.test(err.message);
        }
        console.log(JSON.stringify({
            fk: db.pragma('foreign_keys', { simple: true }),
            jm: db.pragma('journal_mode', { simple: true }),
            fkEnforced,
        }));
    `;
    const result = spawnSync(process.execPath, ['-e', probe], { cwd: dir, encoding: 'utf8' });
    assert.strictEqual(result.status, 0, result.stderr);
    const pragmas = JSON.parse(result.stdout.trim());
    assert.strictEqual(pragmas.fk, 1, 'PRAGMA foreign_keys must be ON');
    assert.strictEqual(pragmas.jm, 'wal', 'PRAGMA journal_mode must be WAL');
    assert.strictEqual(pragmas.fkEnforced, true, 'foreign key constraints must actually be enforced');
});

test('AC3/AC4: all 7 core tables, 4 support tables, and performance indexes exist', (t) => {
    const dir = freshDir();
    let db;
    t.after(() => {
        if (db) db.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    runCli(dir, 'init', '--name', 'Schema Check');

    db = openDb(dir);

    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name);
    for (const table of [...CORE_TABLES, ...SUPPORT_TABLES]) {
        assert.ok(tables.includes(table), `missing table: ${table}`);
    }

    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map(r => r.name);
    for (const index of INDEXES) {
        assert.ok(indexes.includes(index), `missing index: ${index}`);
    }

    assert.strictEqual(db.pragma('journal_mode', { simple: true }), 'wal', 'WAL mode must persist in the db file');
});

test('AC5: fresh database is seeded with default project and header records', (t) => {
    const dir = freshDir();
    let db;
    t.after(() => {
        if (db) db.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    runCli(dir, 'init');

    db = openDb(dir);

    assert.ok(db.prepare('SELECT COUNT(*) AS n FROM projects').get().n >= 1, 'projects table must have default records');
    assert.ok(db.prepare('SELECT COUNT(*) AS n FROM headers').get().n >= 1, 'headers table must have default records');
});
