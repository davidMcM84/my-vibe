// Boot-time repair of drifted `stories.status` spellings.
//
// `stories.status` is written by the REST API, by the sync scripts and by hand
// through the SQL console, and those three did not agree: rows spelled
// `ready-for-dev` and `COMPLETED` were perfectly storable but matched no Kanban
// lane, so the cards were rendered by nothing at all. server/db.js now folds
// those spellings onto their catalogued ids on every boot, the same way
// repairRunnerSelections() folds a retired model id onto its agent default.
//
// Every assertion here runs against a *fresh* scaffolded database in a temp cwd
// (the `scaffold(dir)` + readonly `openDb(dir)` pattern from
// test/workflow-configs-api.test.js), never the developer's live
// .vibe/project.db, so the suite describes the boot contract rather than
// whatever state the working copy drifted to.

const { test, describe } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');

const ROOT = path.join(__dirname, '..');
const DB_MODULE = path.join(ROOT, 'server', 'db.js');
const CATALOG = require(path.join(ROOT, 'shared', 'story-statuses.json'));

const STATUS_IDS = CATALOG.statuses.map((s) => s.id);

// --- helpers -----------------------------------------------------------------

// Runs db.js's module-level initDb() inside `cwd` — the same boot the server and
// the CLI perform — and hands back both streams.
//
// The repair announces each rewrite on **stderr**: server/mcp.js requires db.js
// before its JSON-RPC transport exists and speaks JSON over stdout, so a repair
// line there breaks the handshake. `stdout` is returned too, because keeping it
// clean is the assertion.
function boot(cwd) {
    const result = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(DB_MODULE)})`], {
        cwd,
        encoding: 'utf8',
    });
    assert.strictEqual(result.status, 0, `db boot failed: ${result.stderr}`);
    return { stdout: result.stdout, stderr: result.stderr };
}

/**
 * A disposable project directory.
 *
 * Windows will not unlink a file that still has an open handle, so every
 * database this hands out is tracked and closed before the directory is removed
 * — one cleanup hook in the right order, rather than a `rmSync` racing a
 * `close()` registered later.
 */
function tempProject(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-statusrepair-'));
    const handles = [];

    t.after(() => {
        for (const handle of handles) {
            try { handle.close(); } catch (e) { /* already closed */ }
        }
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    });

    return {
        dir,
        open(opts = { readonly: true }) {
            const db = new Database(path.join(dir, '.vibe', 'project.db'), opts);
            handles.push(db);
            return db;
        },
        boot: () => boot(dir),
    };
}

/** The `🔧 Repaired story status:` lines a boot printed, in order. */
function statusRepairLines(booted) {
    return booted.stderr.split(/\r?\n/).filter((line) => line.includes('Repaired story status:'));
}

function statusOf(db, storyKey) {
    return db.prepare('SELECT status FROM stories WHERE story_key = ?').get(storyKey).status;
}

/**
 * Scaffolds a project, writes `statuses` onto the seeded stories, and boots a
 * second time so the repair sees them.
 *
 * The drift has to be introduced *after* the first boot: the repair runs before
 * seedSampleData(), so a brand new database has no story rows for it to touch.
 */
function driftStatuses(project, statuses) {
    project.boot();

    const rw = project.open({});
    const update = rw.prepare('UPDATE stories SET status = ? WHERE story_key = ?');
    for (const [storyKey, status] of Object.entries(statuses)) update.run(status, storyKey);
    rw.close();

    return project.boot();
}

// --- tests -------------------------------------------------------------------

describe('boot-time story status repair', () => {
    test('separator and alias spellings are folded onto their catalogued ids', (t) => {
        const project = tempProject(t);
        // The two rows that actually fell off the board: STORY-303 was stored as
        // `ready-for-dev` and STORY-302 as `COMPLETED`.
        const booted = driftStatuses(project, {
            'STORY-101': 'COMPLETED',
            'STORY-102': 'ready-for-dev',
            'STORY-103': 'in progress',
        });

        const db = project.open();
        assert.strictEqual(statusOf(db, 'STORY-101'), 'DONE', 'the COMPLETED alias must resolve to DONE');
        assert.strictEqual(statusOf(db, 'STORY-102'), 'READY_FOR_DEV', 'a hyphenated status must resolve to its lane');
        assert.strictEqual(statusOf(db, 'STORY-103'), 'IN_PROGRESS', 'a space-separated status must resolve to its lane');

        assert.strictEqual(statusRepairLines(booted).length, 3, 'every rewrite must be announced, one line each');
    });

    test('a repairing boot leaves stdout untouched, because MCP speaks JSON-RPC over it', (t) => {
        // server/mcp.js requires server/db.js at module load, so this repair runs
        // inside the MCP process before its transport exists — and mcp.js writes
        // JSON-RPC frames to stdout, which test/mcp-server.test.js pins as
        // "stdout must stay pure JSON-RPC". A `🔧 Repaired…` line there is a
        // non-JSON frame that breaks the very first `initialize` handshake.
        //
        // This only ever fires on the first boot after upgrading a real database
        // — exactly the boot the repair exists for — so every fresh-scaffold
        // assertion in this file is blind to it. Hence a case of its own.
        const project = tempProject(t);
        const booted = driftStatuses(project, {
            'STORY-101': 'COMPLETED',
            'STORY-102': 'ready-for-dev',
        });

        assert.strictEqual(statusRepairLines(booted).length, 2, 'the fixture must actually trigger the repair');
        assert.ok(
            !/Repaired story status/.test(booted.stdout),
            'a repair announcement on stdout would corrupt the MCP JSON-RPC stream'
        );
        for (const line of booted.stdout.split(/\r?\n/).filter((l) => l.trim() !== '')) {
            assert.doesNotThrow(
                () => JSON.parse(line),
                `every line db.js writes to stdout must be parseable JSON; got: ${line}`
            );
        }
    });

    test('every story lands in exactly one catalogued lane after the repair', (t) => {
        const project = tempProject(t);
        driftStatuses(project, { 'STORY-101': 'COMPLETED', 'STORY-102': 'ready-for-dev' });

        // This is the whole point of the repair: the board buckets by resolved
        // status, so a row outside the vocabulary is a card in the wrong lane.
        const strays = project
            .open()
            .prepare(`SELECT story_key, status FROM stories WHERE status NOT IN (${STATUS_IDS.map(() => '?').join(', ')})`)
            .all(...STATUS_IDS);
        assert.deepStrictEqual(strays, [], 'no stored status may sit outside the catalogue after a boot');
    });

    test('a second boot on a clean database is a fixed point', (t) => {
        const project = tempProject(t);
        const repairBoot = driftStatuses(project, { 'STORY-101': 'COMPLETED', 'STORY-102': 'ready-for-dev' });
        assert.strictEqual(statusRepairLines(repairBoot).length, 2, 'the repairing boot must report its two rewrites');

        const before = project.open();
        const snapshot = before.prepare('SELECT id, status, updated_at FROM stories ORDER BY id').all();
        before.close();

        const booted = project.boot();
        assert.deepStrictEqual(statusRepairLines(booted), [], 'an already-canonical database must rewrite nothing');

        assert.deepStrictEqual(
            project.open().prepare('SELECT id, status, updated_at FROM stories ORDER BY id').all(),
            snapshot,
            'a no-op boot must not touch a single row — updated_at included'
        );
    });

    test('a status outside the vocabulary is left exactly as the operator wrote it', (t) => {
        // Unlike a retired model id — which gets spawned verbatim and fails — an
        // unresolvable status costs nothing at rest, and the board already
        // renders such a row in Backlog rather than dropping it. Rewriting it
        // would destroy whatever the operator meant by it.
        const project = tempProject(t);
        const booted = driftStatuses(project, { 'STORY-101': 'WEIRD' });

        assert.strictEqual(statusOf(project.open(), 'STORY-101'), 'WEIRD', 'an unknown status must survive the boot untouched');
        assert.deepStrictEqual(statusRepairLines(booted), [], 'nothing was repaired, so nothing may be logged');
    });

    test('a null or blank status is left alone', (t) => {
        const project = tempProject(t);
        const booted = driftStatuses(project, { 'STORY-101': null, 'STORY-102': '   ' });

        const db = project.open();
        assert.strictEqual(statusOf(db, 'STORY-101'), null, 'an unset status stays unset, like the runner repair');
        assert.strictEqual(statusOf(db, 'STORY-102'), '   ', 'a blank status is not a spelling to canonicalise');
        assert.deepStrictEqual(statusRepairLines(booted), []);
    });

    test('workflow_runs.status keeps its own COMPLETED', (t) => {
        // `COMPLETED` on a run means "this run finished", not "this story is
        // done". The alias map applies to stories.status ONLY; applying it here
        // would rewrite a terminal run state into a story lifecycle state.
        const project = tempProject(t);
        project.boot();

        const rw = project.open({});
        const story = rw.prepare("SELECT id, project_id FROM stories WHERE story_key = 'STORY-101'").get();
        rw.prepare(`
            INSERT INTO workflow_runs (id, project_id, story_id, workflow_name, runner_agent, runner_model, status)
            VALUES ('run_repair_probe', ?, ?, 'bmad-dev-story', 'claude-code', 'claude-opus-5', 'COMPLETED')
        `).run(story.project_id, story.id);
        rw.prepare("UPDATE stories SET status = 'COMPLETED' WHERE id = ?").run(story.id);
        rw.close();

        project.boot();

        const db = project.open();
        assert.strictEqual(
            db.prepare("SELECT status FROM workflow_runs WHERE id = 'run_repair_probe'").get().status,
            'COMPLETED',
            'a finished run must keep its COMPLETED status'
        );
        assert.strictEqual(statusOf(db, 'STORY-101'), 'DONE', 'the story alias still resolves, so the two are provably independent');
    });

    test('a legacy drifted stage is renamed, not duplicated, and keeps the user settings', (t) => {
        // The pre-change PUT stored a plain `.toUpperCase()`, so `ready-for-dev`
        // became `READY-FOR-DEV` — a stage that matches no story status and can
        // never auto-trigger. Now that seeding is unconditional, failing to
        // repair it first would insert a canonical row beside it: two Ready for
        // Dev lanes, one dead and carrying the user's settings.
        const project = tempProject(t);
        project.boot();

        const rw = project.open({});
        rw.prepare(`
            UPDATE workflow_configs
               SET stage = 'READY-FOR-DEV', runner_agent = 'claude-code',
                   runner_model = 'claude-opus-5', auto_trigger = 1
             WHERE stage = 'READY_FOR_DEV'
        `).run();
        rw.close();

        const booted = project.boot();

        const db = project.open();
        const lanes = db
            .prepare("SELECT stage, runner_agent, runner_model, auto_trigger FROM workflow_configs WHERE project_id = 'proj_myvibe' AND stage LIKE 'READY%'")
            .all();

        assert.strictEqual(lanes.length, 1, 'the legacy and canonical spellings must be one row, not two');
        assert.strictEqual(lanes[0].stage, 'READY_FOR_DEV', 'the row must be renamed to the spelling the trigger matches');
        assert.strictEqual(lanes[0].runner_agent, 'claude-code', "the user's agent must survive the rename");
        assert.strictEqual(lanes[0].runner_model, 'claude-opus-5', "the user's model must survive the rename");
        assert.strictEqual(lanes[0].auto_trigger, 1, "the user's auto-trigger choice must survive the rename");
        assert.ok(/Repaired workflow config stage/.test(booted.stderr), 'the rename must be announced');
    });

    test('a drifted stage duplicating a live lane is dropped rather than aborting the boot', (t) => {
        // UNIQUE(project_id, stage) — renaming onto an occupied stage would throw
        // and take the whole boot with it. The drifted row is unreachable config,
        // so it goes.
        const project = tempProject(t);
        project.boot();

        const rw = project.open({});
        const live = rw.prepare("SELECT project_id FROM workflow_configs WHERE stage = 'READY_FOR_DEV'").get();
        rw.prepare(`
            INSERT INTO workflow_configs (id, project_id, stage, workflow_name, runner_agent, runner_model, auto_trigger)
            VALUES ('cfg_legacy_dupe', ?, 'READY-FOR-DEV', 'bmad-dev-story', 'claude-code', 'claude-opus-5', 1)
        `).run(live.project_id);
        rw.close();

        const booted = project.boot();

        const db = project.open();
        assert.strictEqual(
            db.prepare("SELECT COUNT(*) c FROM workflow_configs WHERE project_id = ? AND stage LIKE 'READY%'").get(live.project_id).c,
            1,
            'the dead duplicate must be gone and the live lane untouched'
        );
        assert.strictEqual(
            db.prepare("SELECT COUNT(*) c FROM workflow_configs WHERE id = 'cfg_legacy_dupe'").get().c,
            0
        );
        assert.ok(/Dropped dead workflow config/.test(booted.stderr), 'the drop must be announced');
    });

    test('a stage outside the status vocabulary is left alone', (t) => {
        // workflow_configs.stage is deliberately not restricted to lifecycle
        // columns — the PUT accepts any stage name.
        const project = tempProject(t);
        project.boot();

        const rw = project.open({});
        const live = rw.prepare("SELECT project_id FROM workflow_configs WHERE stage = 'BACKLOG'").get();
        rw.prepare(`
            INSERT INTO workflow_configs (id, project_id, stage, workflow_name, runner_agent, runner_model, auto_trigger)
            VALUES ('cfg_custom', ?, 'NIGHTLY-SWEEP', 'bmad-quick-dev', 'claude-code', 'claude-opus-5', 0)
        `).run(live.project_id);
        rw.close();

        project.boot();

        assert.strictEqual(
            project.open().prepare("SELECT stage FROM workflow_configs WHERE id = 'cfg_custom'").get().stage,
            'NIGHTLY-SWEEP',
            'a custom stage name is not a drifted status spelling'
        );
    });

    test('epics.status and sprints.status are not touched — they are unvalidated by design', (t) => {
        const project = tempProject(t);
        project.boot();

        const rw = project.open({});
        rw.prepare("UPDATE epics SET status = 'completed' WHERE epic_key = 'EPIC-1'").run();
        rw.prepare("UPDATE sprints SET status = 'ready-for-dev'").run();
        rw.close();

        project.boot();

        const db = project.open();
        assert.strictEqual(
            db.prepare("SELECT status FROM epics WHERE epic_key = 'EPIC-1'").get().status,
            'completed',
            'epic statuses have their own vocabulary and must survive the story repair'
        );
        assert.strictEqual(
            db.prepare('SELECT status FROM sprints').get().status,
            'ready-for-dev',
            'sprint statuses have their own vocabulary and must survive the story repair'
        );
    });
});
