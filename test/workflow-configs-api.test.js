// STORY-301: Workflow Automation Config Schema & API
//
// AC #1: workflow_configs and workflow_runs tables seeded in SQLite
// AC #2: GET/PUT /api/workflow-configs endpoints working
//
// AC #1 is exercised against a *fresh* database (temp cwd + a bare
// `require('server/db.js')`, which is what actually runs initDb) rather than
// the developer's live .vibe/project.db, so the assertions describe the
// scaffolding contract instead of whatever state the working copy drifted to.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const { spawnSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');

const DB_MODULE = path.join(__dirname, '..', 'server', 'db.js');
const SERVER_MODULE = path.join(__dirname, '..', 'server', 'index.js');
// Dedicated port band so this file can run alongside the other suites
const PORT = 4100 + (process.pid % 90);
// The lane-drop suite needs a server whose configs are still exactly as seeded,
// and the block above rewrites several of them, so it gets a server of its own.
// 4200 is the free band: 3500-4100 and 4300 (workflow-runner) and 4400
// (runner-model-catalog) are taken, and `npm test` runs every file concurrently,
// so a shared band would EADDRINUSE whenever two pids are congruent mod 90.
const PORT_LANE_DROP = 4200 + (process.pid % 90);

// The lifecycle stages the scaffolder must map to BMAD workflows (AC #1)
const SEEDED_STAGES = {
    BACKLOG: 'bmad-create-story',
    READY_FOR_DEV: 'bmad-dev-story',
    IN_PROGRESS: 'bmad-dev-story',
    IN_REVIEW: 'bmad-code-review',
};

// Whether each seeded stage fires its workflow unattended when a story lands in
// it. READY_FOR_DEV is a staging lane — dropping a card there means "this is
// specified and ready to pick up", not "start coding it now" — so it seeds off
// while the three lanes that always auto-ran keep doing so.
const SEEDED_AUTO_TRIGGER = {
    BACKLOG: 1,
    READY_FOR_DEV: 0,
    IN_PROGRESS: 1,
    IN_REVIEW: 1,
};

// --- helpers -----------------------------------------------------------------

function freshDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-wfcfg-'));
}

// Runs db.js's module-level initDb() inside `cwd`, scaffolding .vibe/project.db
// exactly the way the server and CLI do.
function scaffold(cwd) {
    const result = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(DB_MODULE)})`], {
        cwd,
        encoding: 'utf8',
    });
    assert.strictEqual(result.status, 0, `db scaffold failed: ${result.stderr}`);
    return result;
}

function openDb(dir, opts = { readonly: true }) {
    return new Database(path.join(dir, '.vibe', 'project.db'), opts);
}

function configRows(db, projectId = 'proj_myvibe') {
    return db
        .prepare('SELECT stage, workflow_name, runner_agent, runner_model, auto_trigger FROM workflow_configs WHERE project_id = ? ORDER BY stage')
        .all(projectId);
}

function startServer(cwd, port) {
    return new Promise(async (resolve, reject) => {
        const proc = spawn(process.execPath, [SERVER_MODULE], {
            cwd,
            // STORY-302: a story status change auto-triggers a real agent CLI. A
            // regression run must never launch one, so the runner is disabled here;
            // test/workflow-runner.test.js exercises execution for real.
            env: { ...process.env, PORT: String(port), MYVIBE_RUNNER_DISABLED: '1' },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stderr = '';
        proc.stderr.on('data', (d) => { stderr += d; });

        const url = `http://127.0.0.1:${port}`;
        const deadline = Date.now() + 15000;
        while (Date.now() < deadline) {
            if (proc.exitCode !== null) {
                return reject(new Error(`server exited early (code ${proc.exitCode}): ${stderr}`));
            }
            try {
                const res = await fetch(`${url}/api/health`);
                if (res.ok) return resolve({ proc, url });
            } catch (e) { /* not listening yet */ }
            await new Promise(r => setTimeout(r, 150));
        }
        proc.kill();
        reject(new Error(`server did not become ready on port ${port}: ${stderr}`));
    });
}

function stopServer(proc) {
    return new Promise((resolve) => {
        if (!proc || proc.exitCode !== null) return resolve();
        proc.once('exit', resolve);
        proc.kill();
        setTimeout(() => { try { proc.kill('SIGKILL'); } catch (e) {} resolve(); }, 3000).unref();
    });
}

// --- AC #1: schema + seed ----------------------------------------------------

describe('AC #1: workflow_configs and workflow_runs seeded in SQLite', () => {
    test('a fresh database creates both workflow tables with their documented columns', (t) => {
        const dir = freshDir();
        let db;
        t.after(() => {
            if (db) db.close();
            fs.rmSync(dir, { recursive: true, force: true });
        });

        scaffold(dir);
        db = openDb(dir);

        for (const table of ['workflow_configs', 'workflow_runs']) {
            const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
            assert.ok(row, `${table} table must exist after scaffolding`);
        }

        const cfgCols = db.prepare('PRAGMA table_info(workflow_configs)').all().map(c => c.name);
        for (const col of ['id', 'project_id', 'stage', 'workflow_name', 'runner_agent', 'runner_model', 'auto_trigger']) {
            assert.ok(cfgCols.includes(col), `workflow_configs must carry a '${col}' column`);
        }

        const runCols = db.prepare('PRAGMA table_info(workflow_runs)').all().map(c => c.name);
        for (const col of ['id', 'project_id', 'story_id', 'workflow_name', 'runner_agent', 'runner_model', 'status', 'logs']) {
            assert.ok(runCols.includes(col), `workflow_runs must carry a '${col}' column`);
        }

        const idx = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_workflow_runs_story'").get();
        assert.ok(idx, 'idx_workflow_runs_story index must exist for per-story run lookups');
    });

    test('a fresh database seeds one config per lifecycle stage with its documented auto-trigger', (t) => {
        const dir = freshDir();
        let db;
        t.after(() => {
            if (db) db.close();
            fs.rmSync(dir, { recursive: true, force: true });
        });

        scaffold(dir);
        db = openDb(dir);

        const rows = configRows(db);
        assert.deepStrictEqual(
            rows.map(r => r.stage),
            Object.keys(SEEDED_STAGES).sort(),
            'seeded stages must cover the mapped lifecycle columns'
        );
        for (const row of rows) {
            assert.strictEqual(row.workflow_name, SEEDED_STAGES[row.stage], `${row.stage} must map to ${SEEDED_STAGES[row.stage]}`);
            assert.strictEqual(
                row.auto_trigger,
                SEEDED_AUTO_TRIGGER[row.stage],
                `${row.stage} must be seeded with auto_trigger = ${SEEDED_AUTO_TRIGGER[row.stage]}`
            );
            assert.ok(row.runner_agent, `${row.stage} must be seeded with a runner agent`);
            assert.ok(row.runner_model, `${row.stage} must be seeded with a runner model`);
        }
    });

    // Dropping a card into the staging lane must not spawn an unattended agent
    // run. The seeded 0 is the whole mechanism — server/index.js only looks up
    // configs with `auto_trigger = 1` — so it is asserted on its own rather than
    // left to the table-driven loop above, where a wrong map entry would read as
    // a pass.
    test('READY_FOR_DEV seeds with auto-trigger OFF', (t) => {
        const dir = freshDir();
        let db;
        t.after(() => {
            if (db) db.close();
            fs.rmSync(dir, { recursive: true, force: true });
        });

        scaffold(dir);
        db = openDb(dir);

        const ready = configRows(db).find((r) => r.stage === 'READY_FOR_DEV');
        assert.ok(ready, 'the staging lane must have a config row of its own');
        assert.strictEqual(ready.workflow_name, 'bmad-dev-story', 'its Run button dispatches /bmad-dev-story');
        assert.strictEqual(ready.auto_trigger, 0, 'a story parked in Ready for Dev must not auto-run a dev workflow');
    });

    // The top-up used to fire only on an empty table, so a database seeded by an
    // older build could never gain a stage added later: the new lane rendered,
    // its automation row simply did not exist. This is that upgrade path.
    test('an existing database gains a stage it predates, without disturbing the others', (t) => {
        const dir = freshDir();
        let db;
        t.after(() => {
            if (db) db.close();
            fs.rmSync(dir, { recursive: true, force: true });
        });

        scaffold(dir);
        db = openDb(dir, {});

        // Rewind to what an older build left behind: the three original stages,
        // one of them carrying an edit the user made.
        db.prepare("DELETE FROM workflow_configs WHERE stage = 'READY_FOR_DEV'").run();
        db.prepare("UPDATE workflow_configs SET workflow_name = 'bmad-quick-dev', auto_trigger = 0 WHERE stage = 'IN_PROGRESS'").run();
        const before = configRows(db);
        assert.strictEqual(before.length, 3, 'the fixture must start from the three pre-existing stages');
        db.close();

        scaffold(dir);
        db = openDb(dir);
        const after = configRows(db);

        assert.deepStrictEqual(
            after.map((r) => r.stage),
            Object.keys(SEEDED_STAGES).sort(),
            'the missing stage must be topped up on the next boot'
        );
        const inProgress = after.find((r) => r.stage === 'IN_PROGRESS');
        assert.strictEqual(inProgress.workflow_name, 'bmad-quick-dev', 'an already-configured stage must not be overwritten');
        assert.strictEqual(inProgress.auto_trigger, 0, "the user's auto-trigger choice must survive the top-up");

        // Fixed point: a third boot must add nothing and change nothing.
        db.close();
        scaffold(dir);
        db = openDb(dir);
        assert.deepStrictEqual(configRows(db), after, 'the top-up must be idempotent');
    });

    // db.js seeds workflow_configs from two places: seedSampleData() for a brand
    // new project, and a top-up branch for databases that predate the table.
    // A project lead reading the board must not get different runner defaults
    // depending on which path scaffolded their database.
    test('both seeding paths produce identical defaults', (t) => {
        const dir = freshDir();
        let db;
        t.after(() => {
            if (db) db.close();
            fs.rmSync(dir, { recursive: true, force: true });
        });

        scaffold(dir);
        db = openDb(dir, {});
        const fromSampleData = configRows(db);

        // Emulate a pre-existing database that has a project but no configs,
        // which is what the top-up branch is there to repair.
        db.prepare('DELETE FROM workflow_configs').run();
        db.close();

        scaffold(dir);
        db = openDb(dir);
        const fromTopUp = configRows(db);

        assert.deepStrictEqual(fromTopUp, fromSampleData, 'both seed paths must agree on stage, workflow, agent, model and auto_trigger');
    });

    test('a stage can only be configured once per project', (t) => {
        const dir = freshDir();
        let db;
        t.after(() => {
            if (db) db.close();
            fs.rmSync(dir, { recursive: true, force: true });
        });

        scaffold(dir);
        db = openDb(dir, {});

        assert.throws(
            () => db.prepare(`
                INSERT INTO workflow_configs (id, project_id, stage, workflow_name, runner_agent, runner_model, auto_trigger)
                VALUES ('cfg_dupe', 'proj_myvibe', 'IN_PROGRESS', 'bmad-dev-story', 'antigravity', 'gemini-3.6-flash-high', 1)
            `).run(),
            /UNIQUE/i,
            'UNIQUE(project_id, stage) must reject a second config for the same stage'
        );
    });

    test('workflow_runs rows are cascaded away with their story', (t) => {
        const dir = freshDir();
        let db;
        t.after(() => {
            if (db) db.close();
            fs.rmSync(dir, { recursive: true, force: true });
        });

        scaffold(dir);
        db = openDb(dir, {});
        db.pragma('foreign_keys = ON');

        const story = db.prepare('SELECT * FROM stories LIMIT 1').get();
        assert.ok(story, 'scaffolded database must seed at least one story');

        db.prepare(`
            INSERT INTO workflow_runs (id, project_id, story_id, workflow_name, runner_agent, runner_model, status)
            VALUES ('run_cascade', ?, ?, 'bmad-dev-story', 'antigravity', 'gemini-3.6-flash-high', 'PENDING')
        `).run(story.project_id, story.id);

        db.prepare('DELETE FROM stories WHERE id = ?').run(story.id);

        const orphan = db.prepare("SELECT 1 FROM workflow_runs WHERE id = 'run_cascade'").get();
        assert.strictEqual(orphan, undefined, 'deleting a story must cascade to its workflow runs');
    });
});

// --- AC #2: REST endpoints ---------------------------------------------------

describe('AC #2: GET/PUT /api/workflow-configs', () => {
    let child;
    let dir;
    let base;

    async function api(method, route, body) {
        const opts = { method };
        if (body !== undefined) {
            opts.headers = { 'Content-Type': 'application/json' };
            opts.body = JSON.stringify(body);
        }
        const res = await fetch(`${base}${route}`, opts);
        return { status: res.status, body: await res.json() };
    }

    before(async () => {
        dir = freshDir();
        const started = await startServer(dir, PORT);
        child = started.proc;
        base = started.url;
    });

    after(async () => {
        await stopServer(child);
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
    });

    test('GET returns the seeded configs in the standard envelope', async () => {
        const { status, body } = await api('GET', '/api/workflow-configs');
        assert.strictEqual(status, 200);
        assert.strictEqual(body.ok, true, 'response must carry the ok:true envelope flag');
        assert.ok(Array.isArray(body.data), 'data must be an array of configs');

        const stages = body.data.map(c => c.stage).sort();
        assert.deepStrictEqual(stages, Object.keys(SEEDED_STAGES).sort());
    });

    test('GET scopes configs to the requested project', async () => {
        const { status, body } = await api('GET', '/api/workflow-configs?project_id=proj_does_not_exist');
        assert.strictEqual(status, 200);
        assert.strictEqual(body.ok, true);
        assert.deepStrictEqual(body.data, [], 'an unknown project must not leak another project\'s configs');
    });

    test('PUT adds a config for a previously unmapped stage', async () => {
        const { status, body } = await api('PUT', '/api/workflow-configs', {
            stage: 'DONE',
            workflow_name: 'bmad-retrospective',
            runner_agent: 'antigravity',
            runner_model: 'gemini-3.6-flash-high',
            auto_trigger: false,
        });

        assert.strictEqual(status, 200);
        assert.strictEqual(body.ok, true);
        assert.strictEqual(body.data.stage, 'DONE');
        assert.strictEqual(body.data.workflow_name, 'bmad-retrospective');
        assert.strictEqual(body.data.auto_trigger, 0, 'auto_trigger:false must persist as 0');

        const { body: after } = await api('GET', '/api/workflow-configs');
        assert.ok(after.data.some(c => c.stage === 'DONE'), 'the new stage must be readable back through GET');
    });

    test('PUT upserts an existing stage instead of duplicating it', async () => {
        const { body: before } = await api('GET', '/api/workflow-configs');
        const countBefore = before.data.length;

        const { status, body } = await api('PUT', '/api/workflow-configs', {
            stage: 'IN_REVIEW',
            workflow_name: 'bmad-review-edge-case-hunter',
            // 'claude' was never a runner id — the agent is registered as
            // 'claude-code'. PUT now validates against shared/runner-catalog.json,
            // so the typo is a 400 rather than an unrunnable stored config.
            runner_agent: 'claude-code',
            runner_model: 'claude-opus-5',
        });

        assert.strictEqual(status, 200);
        assert.strictEqual(body.data.workflow_name, 'bmad-review-edge-case-hunter');
        assert.strictEqual(body.data.runner_agent, 'claude-code');
        assert.strictEqual(body.data.runner_model, 'claude-opus-5');

        const { body: after } = await api('GET', '/api/workflow-configs');
        assert.strictEqual(after.data.length, countBefore, 'upsert must not add a second row for the same stage');

        const inReview = after.data.filter(c => c.stage === 'IN_REVIEW');
        assert.strictEqual(inReview.length, 1);
        assert.strictEqual(inReview[0].workflow_name, 'bmad-review-edge-case-hunter');
    });

    test('PUT normalizes the stage to the canonical uppercase form', async () => {
        const { status, body } = await api('PUT', '/api/workflow-configs', {
            stage: 'backlog',
            workflow_name: 'bmad-create-story',
        });

        assert.strictEqual(status, 200);
        assert.strictEqual(body.data.stage, 'BACKLOG', 'a lowercase stage must not create a parallel row');

        const { body: after } = await api('GET', '/api/workflow-configs');
        assert.strictEqual(after.data.filter(c => c.stage.toUpperCase() === 'BACKLOG').length, 1);
    });

    // A stage is matched against `stories.status` by exact string equality when
    // the auto-trigger fires, so a hyphenated spelling that survives into the
    // table is a config that can never fire: it would sit next to the real row
    // as a second, dead lane.
    test('PUT collapses a hyphenated stage onto the canonical status id', async () => {
        const { status, body } = await api('PUT', '/api/workflow-configs', {
            stage: 'ready-for-dev',
            workflow_name: 'bmad-dev-story',
        });

        assert.strictEqual(status, 200);
        assert.strictEqual(body.data.stage, 'READY_FOR_DEV', 'a hyphenated stage must not create a parallel row');

        const { body: after } = await api('GET', '/api/workflow-configs');
        const lanes = after.data.filter(c => c.stage.replace(/-/g, '_').toUpperCase() === 'READY_FOR_DEV');
        assert.strictEqual(lanes.length, 1, 'the hyphenated and canonical spellings must be one row, not two');
        assert.strictEqual(lanes[0].stage, 'READY_FOR_DEV');
    });

    test('PUT applies the documented runner defaults when they are omitted', async () => {
        const { status, body } = await api('PUT', '/api/workflow-configs', {
            stage: 'DEFAULTS_CHECK',
            workflow_name: 'bmad-dev-story',
        });

        assert.strictEqual(status, 200);
        assert.strictEqual(body.data.runner_agent, 'antigravity');
        assert.strictEqual(body.data.runner_model, 'gemini-3.6-flash-high');
        assert.strictEqual(body.data.auto_trigger, 1, 'auto_trigger must default to enabled');
    });

    test('PUT rejects a request missing stage or workflow_name', async () => {
        for (const payload of [
            { workflow_name: 'bmad-dev-story' },
            { stage: 'IN_PROGRESS' },
            { stage: '   ', workflow_name: 'bmad-dev-story' },
            {},
        ]) {
            const { status, body } = await api('PUT', '/api/workflow-configs', payload);
            assert.strictEqual(status, 400, `expected 400 for ${JSON.stringify(payload)}`);
            assert.strictEqual(body.ok, false);
            assert.match(body.error, /stage and workflow_name are required/i);
        }
    });
});

// --- Lane drop: moving a card must not launch an unattended run --------------
//
// The seeded `auto_trigger = 0` on READY_FOR_DEV is asserted above, but that is
// a property of a row; what the board promises is a behaviour. This block drives
// the real PUT and then counts workflow_runs, and it does so against a server
// whose configs are untouched — the AC #2 block rewrites several stages, so
// asserting seeded behaviour there would depend on test order.
//
// The runner is disabled, which stops a process from being spawned but still
// records the run row, so "no row" is a genuine assertion that the trigger never
// fired rather than an artefact of the escape hatch.
describe('a story dropped into Ready for Dev does not auto-run a workflow', () => {
    let dir, child, base, storyId;

    async function api(method, route, body) {
        const opts = { method };
        if (body !== undefined) {
            opts.headers = { 'Content-Type': 'application/json' };
            opts.body = JSON.stringify(body);
        }
        const res = await fetch(`${base}${route}`, opts);
        return { status: res.status, body: await res.json() };
    }

    const runCount = async () => (await api('GET', `/api/stories/${storyId}/workflow-runs`)).body.data.length;

    before(async () => {
        dir = freshDir();
        const started = await startServer(dir, PORT_LANE_DROP);
        child = started.proc;
        base = started.url;

        const { body } = await api('GET', '/api/stories');
        storyId = body.data.find((s) => s.story_key === 'STORY-101').id;
    });

    after(async () => {
        await stopServer(child);
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
    });

    test('the PUT succeeds and records no run', async () => {
        const before = await runCount();

        const { status, body } = await api('PUT', `/api/stories/${storyId}`, { status: 'READY_FOR_DEV' });
        assert.strictEqual(status, 200, 'moving a card into the staging lane must be allowed');
        assert.strictEqual(body.data.status, 'READY_FOR_DEV', 'and it must actually land there');

        assert.strictEqual(
            await runCount(),
            before,
            'Ready for Dev means "specified and ready to pick up", not "start coding it now"'
        );
    });

    test('the hyphenated spelling the board and the sync scripts write behaves identically', async () => {
        await api('PUT', `/api/stories/${storyId}`, { status: 'BACKLOG' });
        const before = await runCount();

        const { status, body } = await api('PUT', `/api/stories/${storyId}`, { status: 'ready-for-dev' });
        assert.strictEqual(status, 200);
        assert.strictEqual(body.data.status, 'READY_FOR_DEV', 'the tolerant spelling must persist as the canonical id');
        assert.strictEqual(await runCount(), before, 'and must not slip past the auto_trigger gate either');
    });

    test('a lane that IS configured to auto-run still does', async () => {
        // The contrast is the point: without it, "no run" could just as well mean
        // the trigger is broken for every lane.
        const before = await runCount();

        const { status } = await api('PUT', `/api/stories/${storyId}`, { status: 'IN_PROGRESS' });
        assert.strictEqual(status, 200);

        assert.strictEqual(await runCount(), before + 1, 'In Progress keeps auto-triggering, so the gate is per-stage');
    });
});
