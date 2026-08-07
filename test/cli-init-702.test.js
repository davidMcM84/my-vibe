// STORY-702 — `myvibe init` must not only seed the project, it must verify the
// seed landed and fail loudly when it did not. These tests cover the verification
// report, the non-zero exit on a failed check, transactional atomicity of the
// scaffold, and readable argument errors.

const { test } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'myvibe.js');
const VERIFIER = path.join(ROOT, 'server', 'init-verifier.js');

function freshDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-702-'));
}

function runCli(cwd, cliArgs, env = {}) {
    return spawnSync(process.execPath, [CLI, ...cliArgs], {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, ...env },
    });
}

function openDb(dir) {
    return new Database(path.join(dir, '.vibe', 'project.db'), { readonly: true });
}

// Patch a module in the CLI's own process via --require, so the production code
// keeps no test-only hooks. The preload runs before bin/myvibe.js, and the
// module cache it warms is the one the CLI then resolves.
function preload(dir, source) {
    const file = path.join(dir, 'preload.js');
    fs.writeFileSync(file, source);
    return { NODE_OPTIONS: `--require ${JSON.stringify(file)}` };
}

test('AC2: a clean init prints a verification report and every check passes', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const result = runCli(dir, ['init', '--name', 'Verified Project', '--vision', 'Trust but verify']);

    assert.strictEqual(result.status, 0, `expected exit 0, got ${result.status}: ${result.stderr}`);
    assert.match(result.stdout, /verif/i, 'init must report on verification');
    assert.ok(!/✘/.test(result.stdout), `no check may fail on a clean init:\n${result.stdout}`);

    // Every table, index and seed-row check must be named in the report, so a
    // human reading the output can see what was actually asserted.
    const { REQUIRED_TABLES, REQUIRED_INDEXES, SEED_ROW_CHECKS } = require(VERIFIER);
    for (const table of REQUIRED_TABLES) {
        assert.match(result.stdout, new RegExp(table), `report omits table check: ${table}`);
    }
    for (const index of REQUIRED_INDEXES) {
        assert.match(result.stdout, new RegExp(index), `report omits index check: ${index}`);
    }
    for (const check of SEED_ROW_CHECKS) {
        assert.match(result.stdout, new RegExp(check.table), `report omits seed check: ${check.table}`);
    }
});

test('AC2: verifyProjectSeed reports ok for a freshly initialized project', (t) => {
    const dir = freshDir();
    let db;
    t.after(() => {
        if (db) db.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    assert.strictEqual(runCli(dir, ['init', '--name', 'Unit Check']).status, 0);

    const { verifyProjectSeed } = require(VERIFIER);
    db = openDb(dir);
    const proj = db.prepare("SELECT id FROM projects WHERE name = 'Unit Check'").get();

    const result = verifyProjectSeed(db, proj.id);
    assert.strictEqual(result.ok, true, `expected ok verification, failures: ${JSON.stringify(result.failures)}`);
    assert.strictEqual(result.failures.length, 0);
    assert.ok(result.checks.length > 0, 'verification must actually run checks');
    assert.ok(result.checks.every(c => c.ok), 'all checks must pass');
});

test('AC2: verifyProjectSeed detects a project whose seed rows are missing', (t) => {
    const dir = freshDir();
    let db;
    t.after(() => {
        if (db) db.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    assert.strictEqual(runCli(dir, ['init', '--name', 'Gap Check']).status, 0);

    const { verifyProjectSeed } = require(VERIFIER);
    db = new Database(path.join(dir, '.vibe', 'project.db'));
    const proj = db.prepare("SELECT id FROM projects WHERE name = 'Gap Check'").get();

    db.prepare('DELETE FROM headers WHERE project_id = ?').run(proj.id);

    const result = verifyProjectSeed(db, proj.id);
    assert.strictEqual(result.ok, false, 'a missing header seed row must fail verification');
    assert.ok(result.failures.some(f => /headers/.test(f.name)), `failures must name the headers check: ${JSON.stringify(result.failures)}`);
});

test('AC3: init exits non-zero and reports the failing checks when verification fails', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const env = preload(dir, `
        const verifier = require(${JSON.stringify(VERIFIER)});
        verifier.verifyProjectSeed = () => ({
            ok: false,
            checks: [{ name: 'seed rows: headers', ok: false, detail: 'expected >= 1, found 0' }],
            failures: [{ name: 'seed rows: headers', ok: false, detail: 'expected >= 1, found 0' }],
        });
    `);

    const result = runCli(dir, ['init', '--name', 'Doomed'], env);

    assert.notStrictEqual(result.status, 0, 'a failed verification must not exit 0');
    const output = result.stdout + result.stderr;
    assert.match(output, /seed rows: headers/, 'the failing check must be named in the output');
});

test('AC4: a mid-seed failure leaves no partial project behind', (t) => {
    const dir = freshDir();
    let db;
    t.after(() => {
        if (db) db.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    // Blow up at the headers INSERT — the last statement in the transaction, so
    // projects/system_context/sprints/epics/stories/persona_logs have all already
    // been written when it fires. The preload loads server/db.js itself first so
    // the schema is fully created before the seam is installed; patching an
    // earlier collaborator (e.g. model-catalog) instead kills the process during
    // db.js's own boot, before there is any database to roll back.
    const env = preload(dir, `
        const db = require(${JSON.stringify(path.join(ROOT, 'server', 'db.js'))});
        const realPrepare = db.prepare.bind(db);
        db.prepare = (sql) => {
            if (/INSERT INTO headers/i.test(sql)) throw new Error('injected mid-seed failure');
            return realPrepare(sql);
        };
    `);

    const result = runCli(dir, ['init', '--name', 'Rollback Me', '--project-id', 'proj_rollback'], env);
    assert.notStrictEqual(result.status, 0, 'a mid-seed failure must exit non-zero');

    db = openDb(dir);
    assert.strictEqual(
        db.prepare("SELECT COUNT(*) AS n FROM projects WHERE id = 'proj_rollback'").get().n, 0,
        'project row must be rolled back',
    );
    for (const table of ['system_context', 'sprints', 'epics', 'stories', 'headers', 'persona_logs']) {
        assert.strictEqual(
            db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE project_id = 'proj_rollback'`).get().n, 0,
            `${table} rows must be rolled back`,
        );
    }
});

test('AC5: a flag supplied without a value fails with a readable message', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    // One spawn per flag and no more: test\logs-sql-surfaces.test.js asserts
    // wall-clock render budgets, and extra concurrent child processes here push
    // those over their threshold. The '=' form with an empty right-hand side is
    // rejected by the same `value.trim() === ''` branch these cases exercise.
    for (const flag of ['--name', '--vision', '--project-id']) {
        const result = runCli(dir, ['init', flag]);
        const output = result.stdout + result.stderr;
        assert.notStrictEqual(result.status, 0, `${flag} without a value must exit non-zero`);
        assert.match(output, new RegExp(flag), `error must name the offending flag ${flag}`);
        assert.ok(!/at Object\.<anonymous>/.test(output), `${flag} must not print a raw stack trace`);
    }
});

test('AC5: an unknown flag fails with a readable message', (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const result = runCli(dir, ['init', '--name', 'Fine', '--nope', 'x']);
    const output = result.stdout + result.stderr;

    assert.notStrictEqual(result.status, 0, 'an unknown flag must exit non-zero');
    assert.match(output, /--nope/, 'error must name the unknown flag');
});

test('AC5: a duplicate --project-id fails cleanly without a SQLite stack trace', (t) => {
    const dir = freshDir();
    let db;
    t.after(() => {
        if (db) db.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    // The seeding init doubles as the '--flag=value' coverage AC5 asks for — the
    // other tests all drive the '--flag value' form. Asserting the persisted
    // values, not just exit 0: a parser that dropped the '=' form would fall
    // through to the directory-name default and still exit 0.
    assert.strictEqual(
        runCli(dir, ['init', '--name=First Eq', '--vision=Eq Vision', '--project-id=proj_dupe']).status, 0,
    );
    db = openDb(dir);
    const seeded = db.prepare("SELECT name, vision FROM projects WHERE id = 'proj_dupe'").get();
    assert.ok(seeded, '--project-id=<id> must pin the project id');
    assert.strictEqual(seeded.name, 'First Eq', '--name=<value> must set the project name');
    assert.strictEqual(seeded.vision, 'Eq Vision', '--vision=<value> must set the project vision');

    const result = runCli(dir, ['init', '--name', 'Second', '--project-id', 'proj_dupe']);
    const output = result.stdout + result.stderr;

    assert.notStrictEqual(result.status, 0, 'a duplicate --project-id must exit non-zero');
    assert.match(output, /proj_dupe/, 'error must name the colliding project id');
    assert.ok(!/UNIQUE constraint failed/.test(output), 'must not leak the raw SQLite constraint error');
});
