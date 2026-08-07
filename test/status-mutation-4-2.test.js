/**
 * STORY-4.2 — a lane move is optimistic, persisted, audited and reversible.
 *
 * Story 4.1 made the card draggable and gave every control one shared answer to
 * "is this a move?" (`statusChange`). What happened *after* that answer was
 * still a round trip the user had to wait out: `handleUpdateStoryStatus` awaited
 * `PUT /api/stories/:id` and only then re-read, so the card sat in its old lane
 * for the whole request — and a rejected write was swallowed in silence, leaving
 * the board showing a status the database never accepted.
 *
 * Four layers, each asserted where it actually lives:
 *
 *   1. `applyStoryStatus` — the pure array patch both the optimistic paint and
 *      its rollback go through. One row changes; every other row keeps its
 *      identity, so React re-renders the card that moved and nothing else.
 *   2. `updateStoryStatus` — the whole cycle (paint → PUT → reconcile / roll
 *      back), driven with an injected fetch. This is where AC 1 is proven:
 *      not by a stopwatch, which would be flaky on a loaded CI box, but by
 *      showing the new lane is already painted while the request is still in
 *      flight — the paint happens before the first `await`, so no amount of
 *      network latency can delay it.
 *   3. A real `server/index.js` over HTTP — the SQL actually runs, the envelope
 *      is `{ ok: true, data }`, and a `persona_logs` row lands in the same
 *      transaction carrying the executed statement (AD-6).
 *   4. `computeOverviewMetrics` — the velocity figures the Overview surface
 *      derives, re-run against the patched array, because "syncs sprint
 *      velocity" means those numbers move with the card and not with a reload.
 *
 * Harness: the repo has no jsdom / testing-library / vitest and must not gain
 * any. The real `.jsx` modules are loaded through the already-installed Vite
 * runtime (`vite.runnerImport`), exactly as test/project-filter.test.js and
 * test/kanban-board-4-1.test.js do.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const APP_SRC = path.join(ROOT, 'src', 'App.jsx');
const OVERVIEW_SRC = path.join(ROOT, 'src', 'components', 'OverviewTab.jsx');
const SERVER_MODULE = path.join(ROOT, 'server', 'index.js');

// The first runnerImport spins up a Vite module runner; give tests room.
const RUNTIME_TIMEOUT = 120000;

// Dedicated port band for this file so it can run alongside the other suites.
const PORT = 3700 + (process.pid % 90);

/* ------------------------------------------------------------------ *
 * Vite runtime loading
 * ------------------------------------------------------------------ */

// Vite module ids are absolute POSIX-style paths. On Windows `path.resolve`
// yields `D:\...`, which becomes `/D:/...`; on POSIX it already starts with a
// slash and must not be doubled.
function moduleId(absPath) {
    const posix = path.resolve(absPath).replace(/\\/g, '/');
    return posix.startsWith('/') ? posix : '/' + posix;
}

let runtimePromise = null;

function loadRuntime() {
    if (!runtimePromise) {
        runtimePromise = (async () => {
            const vite = await import('vite');
            if (typeof vite.runnerImport !== 'function') {
                throw new Error(
                    'vite.runnerImport is unavailable — this suite cannot exercise the real mutation path. ' +
                    'Fix the toolchain; do not downgrade these assertions to source-regex checks.'
                );
            }
            const [app, overview] = await Promise.all([
                vite.runnerImport(moduleId(APP_SRC)),
                vite.runnerImport(moduleId(OVERVIEW_SRC)),
            ]);
            return { app: app.module, overview: overview.module };
        })();
    }
    return runtimePromise;
}

/* ------------------------------------------------------------------ *
 * Fixtures & fakes
 * ------------------------------------------------------------------ */

const ROWS = [
    { id: 's1', story_key: 'STORY-701', epic_id: 'e1', status: 'BACKLOG', title: 'The card that moves' },
    { id: 's2', story_key: 'STORY-702', epic_id: 'e1', status: 'IN_PROGRESS', title: 'A bystander' },
    { id: 's3', story_key: 'STORY-703', epic_id: 'e2', status: 'DONE', title: 'Already finished' },
];

/** Stands in for React's `[stories, setStories]` pair: an updater in, the new
 *  array retained, and a record of how many paints the mutation caused. */
function store(initial = ROWS) {
    let rows = initial;
    const paints = [];
    return {
        rows: () => rows,
        statusOf: (id) => (rows.find((r) => r.id === id) || {}).status,
        paints: () => paints,
        set: (updater) => {
            rows = typeof updater === 'function' ? updater(rows) : updater;
            paints.push(rows);
        },
    };
}

function response(status, body, { json = true } = {}) {
    return {
        ok: status >= 200 && status < 300,
        status,
        headers: { get: () => (json ? 'application/json' : 'text/html') },
        json: async () => {
            if (!json) throw new Error('Unexpected token < in JSON');
            return body;
        },
    };
}

/** A fetch whose response the test releases by hand, so the in-flight window
 *  between the optimistic paint and the reconcile is observable. */
function gatedFetch() {
    const calls = [];
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const impl = (url, opts) => {
        calls.push({ url, opts });
        return gate;
    };
    return { impl, calls, release };
}

/** Captures console.error for the duration of `fn` (AC 5 asks for the notice). */
async function captureErrors(fn) {
    const original = console.error;
    const lines = [];
    console.error = (...args) => lines.push(args.map(String).join(' '));
    try {
        await fn();
    } finally {
        console.error = original;
    }
    return lines;
}

/* ================================================================== *
 * 1. The pure patch — AC 1, AC 5
 * ================================================================== */

describe('applyStoryStatus patches exactly one row', () => {
    test('the target row takes the new status', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { applyStoryStatus } = (await loadRuntime()).app;
        const next = applyStoryStatus(ROWS, 's1', 'IN_PROGRESS');

        assert.strictEqual(next.find((r) => r.id === 's1').status, 'IN_PROGRESS');
        assert.notStrictEqual(next, ROWS, 'a changed array must be a new array or React will not re-render');
    });

    test('every other row keeps its identity', { timeout: RUNTIME_TIMEOUT }, async () => {
        // Cloning the whole array row-by-row would re-render every card on the
        // board for a one-card move — the stutter AC 1 exists to prevent.
        const { applyStoryStatus } = (await loadRuntime()).app;
        const next = applyStoryStatus(ROWS, 's1', 'IN_PROGRESS');

        assert.strictEqual(next[1], ROWS[1], 'the bystander row must not be cloned');
        assert.strictEqual(next[2], ROWS[2]);
        assert.notStrictEqual(next[0], ROWS[0], 'the moved row is replaced, never mutated in place');
        assert.strictEqual(ROWS[0].status, 'BACKLOG', 'the caller\'s array must be left untouched');
    });

    test('a patch that changes nothing returns the very same array', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { applyStoryStatus } = (await loadRuntime()).app;

        assert.strictEqual(applyStoryStatus(ROWS, 's1', 'BACKLOG'), ROWS, 'the row already holds that status');
        assert.strictEqual(applyStoryStatus(ROWS, 'nope', 'DONE'), ROWS, 'no such row');
    });

    test('a non-array is answered with an empty array rather than a throw', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { applyStoryStatus } = (await loadRuntime()).app;
        for (const value of [null, undefined, 'rows', 7, {}]) {
            assert.deepStrictEqual(applyStoryStatus(value, 's1', 'DONE'), []);
        }
    });

    test('null rows in the array are stepped over', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { applyStoryStatus } = (await loadRuntime()).app;
        const holed = [null, ROWS[0], undefined];
        const next = applyStoryStatus(holed, 's1', 'DONE');
        assert.strictEqual(next[1].status, 'DONE');
        assert.strictEqual(next.length, 3, 'holes are preserved, not compacted');
    });

    test('the `expected` guard only writes when the row still holds what was posted', { timeout: RUNTIME_TIMEOUT }, async () => {
        // This is the whole of the rollback's safety. Between the optimistic
        // paint and the failure response, a refresh may have landed or the card
        // may have been moved again — both spoke more recently than the request
        // that failed, so the rollback must stand down.
        const { applyStoryStatus } = (await loadRuntime()).app;
        const moved = applyStoryStatus(ROWS, 's1', 'IN_PROGRESS');

        const rolled = applyStoryStatus(moved, 's1', 'BACKLOG', 'IN_PROGRESS');
        assert.strictEqual(rolled.find((r) => r.id === 's1').status, 'BACKLOG', 'the row still held the posted value');

        const movedOnAgain = applyStoryStatus(moved, 's1', 'DONE');
        const declined = applyStoryStatus(movedOnAgain, 's1', 'BACKLOG', 'IN_PROGRESS');
        assert.strictEqual(declined, movedOnAgain, 'a newer move outranks a stale rollback');
    });

    test('the guard folds separator drift, so a refreshed row still matches', { timeout: RUNTIME_TIMEOUT }, async () => {
        // Seeded invariant inv_2 tells agents to write status with raw SQL, so a
        // re-read can hand back `ready-for-dev` for the READY_FOR_DEV that was
        // posted. A literal comparison would read that as "someone else moved
        // it" and silently abandon a rollback that was still owed.
        const { applyStoryStatus } = (await loadRuntime()).app;
        const drifted = [{ id: 's1', status: 'ready-for-dev' }];
        const rolled = applyStoryStatus(drifted, 's1', 'BACKLOG', 'READY_FOR_DEV');
        assert.strictEqual(rolled[0].status, 'BACKLOG');
    });
});

/* ================================================================== *
 * 2. The mutation cycle — AC 1, AC 2, AC 4, AC 5
 * ================================================================== */

describe('updateStoryStatus paints first, then persists', () => {
    test('AC 1: the card is in its new lane while the request is still in flight', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { updateStoryStatus } = (await loadRuntime()).app;
        const s = store();
        const net = gatedFetch();

        // Deliberately NOT awaited yet: the paint must already have happened by
        // the time control returns here, which is what "< 50ms regardless of the
        // network" actually means. A stopwatch would only measure this box.
        const pending = updateStoryStatus('s1', 'IN_PROGRESS', {
            rows: s.rows(),
            setStories: s.set,
            fetchImpl: net.impl,
        });

        assert.strictEqual(s.statusOf('s1'), 'IN_PROGRESS', 'the lane change must not wait on the round trip');
        assert.strictEqual(s.paints().length, 1, 'exactly one paint before the response');

        net.release(response(200, { ok: true, data: { id: 's1', status: 'IN_PROGRESS' } }));
        await pending;
    });

    test('AC 2: it sends PUT /api/stories/:id carrying just the status', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { updateStoryStatus } = (await loadRuntime()).app;
        const s = store();
        const calls = [];
        const fetchImpl = (url, opts) => {
            calls.push({ url, opts });
            return Promise.resolve(response(200, { ok: true, data: { id: 's1', status: 'DONE' } }));
        };

        const result = await updateStoryStatus('s1', 'DONE', { rows: s.rows(), setStories: s.set, fetchImpl });

        assert.strictEqual(calls.length, 1);
        assert.strictEqual(calls[0].url, '/api/stories/s1');
        assert.strictEqual(calls[0].opts.method, 'PUT');
        assert.strictEqual(calls[0].opts.headers['Content-Type'], 'application/json');
        assert.deepStrictEqual(JSON.parse(calls[0].opts.body), { status: 'DONE' },
            'a lane move must not overwrite title, persona, agent or model');
        assert.strictEqual(result.ok, true);
        assert.deepStrictEqual(result.data, { id: 's1', status: 'DONE' }, 'the envelope is unwrapped');
    });

    test('AC 4: a successful write triggers the re-read the velocity figures need', { timeout: RUNTIME_TIMEOUT }, async () => {
        // The row is on disk, but the persona_logs entry it wrote and the sprint
        // and epic counters it moved are not — only a re-read carries those.
        const { updateStoryStatus } = (await loadRuntime()).app;
        const s = store();
        let refreshes = 0;

        await updateStoryStatus('s1', 'DONE', {
            rows: s.rows(),
            setStories: s.set,
            fetchImpl: () => Promise.resolve(response(200, { ok: true, data: { id: 's1', status: 'DONE' } })),
            onSuccess: () => { refreshes += 1; },
        });

        assert.strictEqual(refreshes, 1, 'the audit stream and the metrics both hang off this refresh');
    });

    test('AC 5: a rejected write puts the card back and says why', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { updateStoryStatus } = (await loadRuntime()).app;
        const s = store();
        let refreshes = 0;
        let result;

        const lines = await captureErrors(async () => {
            result = await updateStoryStatus('s1', 'IN_PROGRESS', {
                rows: s.rows(),
                setStories: s.set,
                fetchImpl: () => Promise.resolve(response(400, { ok: false, error: 'Story status must be one of: ...' })),
                onSuccess: () => { refreshes += 1; },
            });
        });

        assert.strictEqual(s.statusOf('s1'), 'BACKLOG', 'the optimistic move must be undone');
        assert.strictEqual(refreshes, 0, 'refreshing on a failure would paint stale data over the error');
        assert.strictEqual(result.ok, false);
        assert.match(result.error, /must be one of/);
        assert.strictEqual(lines.length, 1, 'exactly one console notice');
        assert.match(lines[0], /Story status must be one of/, 'the server\'s own message names the fault');
    });

    test('AC 5: a network failure rolls back too', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { updateStoryStatus } = (await loadRuntime()).app;
        const s = store();
        let result;

        const lines = await captureErrors(async () => {
            result = await updateStoryStatus('s2', 'DONE', {
                rows: s.rows(),
                setStories: s.set,
                fetchImpl: () => Promise.reject(new Error('Failed to fetch')),
            });
        });

        assert.strictEqual(s.statusOf('s2'), 'IN_PROGRESS', 'the backend was never reached — the board must not claim otherwise');
        assert.strictEqual(result.ok, false);
        assert.match(lines[0], /Failed to fetch/);
    });

    test('AC 5: a 500 with an unreadable body still rolls back, under the status code', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { updateStoryStatus } = (await loadRuntime()).app;
        const s = store();
        let result;

        const lines = await captureErrors(async () => {
            result = await updateStoryStatus('s1', 'DONE', {
                rows: s.rows(),
                setStories: s.set,
                fetchImpl: () => Promise.resolve(response(500, '<html>proxy error</html>', { json: false })),
            });
        });

        assert.strictEqual(s.statusOf('s1'), 'BACKLOG');
        assert.match(result.error, /500/, 'with no parseable message the status code is what is reported');
        assert.match(lines[0], /500/);
    });

    test('AC 5: a rollback stands down when the row has already moved on', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { updateStoryStatus } = (await loadRuntime()).app;
        const s = store();
        const net = gatedFetch();

        const pending = updateStoryStatus('s1', 'IN_PROGRESS', {
            rows: s.rows(),
            setStories: s.set,
            fetchImpl: net.impl,
        });

        // While the doomed request is in flight the user drags the card again.
        s.set((rows) => rows.map((r) => (r.id === 's1' ? { ...r, status: 'DONE' } : r)));

        await captureErrors(async () => {
            net.release(response(500, { ok: false, error: 'boom' }));
            await pending;
        });

        assert.strictEqual(s.statusOf('s1'), 'DONE', 'the later move outranks the failed one; BACKLOG would resurrect a stale lane');
    });

    test('a story that is not in the array is still posted, and nothing is rolled back', { timeout: RUNTIME_TIMEOUT }, async () => {
        // The board renders the project-scoped slice; the database is the
        // authority on whether the id exists, so the PUT still goes out. What
        // must not happen is a rollback inventing a status out of nothing.
        const { updateStoryStatus } = (await loadRuntime()).app;
        const s = store();
        let result;

        await captureErrors(async () => {
            result = await updateStoryStatus('ghost', 'DONE', {
                rows: s.rows(),
                setStories: s.set,
                fetchImpl: () => Promise.resolve(response(404, { ok: false, error: 'Story not found' })),
            });
        });

        assert.strictEqual(result.ok, false);
        assert.deepStrictEqual(s.rows(), ROWS, 'no row may be invented or clobbered');
    });
});

/* ================================================================== *
 * 3. Velocity sync — AC 4
 * ================================================================== */

describe('the Overview velocity figures move with the patched array', () => {
    const EPICS = [
        { id: 'e1', epic_key: 'EPIC-0004', title: 'Kanban & Velocity' },
        { id: 'e2', epic_key: 'EPIC-0005', title: 'Reports' },
    ];
    const SPRINTS = [{ id: 'sp1', name: 'Sprint 4', status: 'ACTIVE' }];

    test('completing a card lifts completion percentage and the epic bar in the same pass', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { applyStoryStatus } = (await loadRuntime()).app;
        const { computeOverviewMetrics } = (await loadRuntime()).overview;

        const before = computeOverviewMetrics({ stories: ROWS, epics: EPICS, sprints: SPRINTS });
        assert.strictEqual(before.doneStories, 1);
        assert.strictEqual(before.completionPercentage, 33);
        assert.strictEqual(before.epicProgress.find((e) => e.key === 'EPIC-0004').done, 0);

        const after = computeOverviewMetrics({
            stories: applyStoryStatus(ROWS, 's2', 'DONE'),
            epics: EPICS,
            sprints: SPRINTS,
        });
        assert.strictEqual(after.doneStories, 2, 'AC 4: the done count follows the card');
        assert.strictEqual(after.completionPercentage, 67);
        assert.strictEqual(after.inProgressStories, 0);

        const epic = after.epicProgress.find((e) => e.key === 'EPIC-0004');
        assert.strictEqual(epic.done, 1, 'AC 4: the epic progress bar follows the card');
        assert.strictEqual(epic.remaining, 1);
        assert.strictEqual(epic.percentage, 50);
    });

    test('the epic bar reads the same folded lane the headline counts do', { timeout: RUNTIME_TIMEOUT }, async () => {
        // `doneStories` resolves aliases; the epic bar used a raw
        // `status === 'DONE'` comparison, so a row stored as `COMPLETED` — which
        // the boot repair deliberately leaves alone, and which /api/sql writes
        // directly — counted as done in the headline and as outstanding in the
        // velocity chart. Two numbers, one row, permanently disagreeing.
        const { computeOverviewMetrics } = (await loadRuntime()).overview;
        const drifted = [
            { id: 'd1', epic_id: 'e1', status: 'COMPLETED' },
            { id: 'd2', epic_id: 'e1', status: 'done' },
        ];
        const m = computeOverviewMetrics({ stories: drifted, epics: EPICS });

        assert.strictEqual(m.doneStories, 2);
        assert.strictEqual(m.epicProgress.find((e) => e.key === 'EPIC-0004').done, 2,
            'the velocity chart must not disagree with the Completed Stories card');
    });
});

/* ================================================================== *
 * 4. The write itself — AC 2, AC 3
 * ================================================================== */

function startServer(cwd, port) {
    return new Promise(async (resolve, reject) => {
        const proc = spawn(process.execPath, [SERVER_MODULE], {
            cwd,
            // A status change auto-triggers a real agent CLI; a regression run
            // must never launch one.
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
            await new Promise((r) => setTimeout(r, 150));
        }
        proc.kill();
        reject(new Error(`server did not become ready on port ${port}: ${stderr}`));
    });
}

describe('PUT /api/stories/:id persists the lane and audits it', () => {
    let child;
    let dir;
    let base;
    let projectId;
    let storyId;
    let storyKey;

    before(async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-status42-'));
        const started = await startServer(dir, PORT);
        child = started.proc;
        base = started.url;

        const project = await api('POST', '/api/projects', { name: 'Story 4.2', vision: 'moves are audited' });
        assert.strictEqual(project.status, 201, JSON.stringify(project.body));
        projectId = project.body.data.id;

        const epic = await api('POST', '/api/epics', {
            project_id: projectId,
            title: 'Velocity',
            summary: 'The epic the moved story belongs to',
            priority: 1,
        });
        assert.strictEqual(epic.status, 201, JSON.stringify(epic.body));

        const created = await api('POST', '/api/stories', {
            epic_id: epic.body.data.id,
            title: 'A story that will be dragged',
            user_story_text: 'As a developer I want the drop to reach SQLite',
            acceptance_criteria: 'The UPDATE runs and the audit row lands',
            assigned_persona: 'amelia',
        });
        assert.strictEqual(created.status, 201, JSON.stringify(created.body));
        storyId = created.body.data.id;
        storyKey = created.body.data.story_key;
    });

    after(async () => {
        if (child && child.exitCode === null) {
            await new Promise((resolve) => {
                child.once('exit', resolve);
                child.kill();
                setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) {} resolve(); }, 3000).unref();
            });
        }
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
    });

    async function api(method, route, body) {
        const opts = { method };
        if (body !== undefined) {
            opts.headers = { 'Content-Type': 'application/json' };
            opts.body = JSON.stringify(body);
        }
        const res = await fetch(`${base}${route}`, opts);
        return { status: res.status, body: await res.json() };
    }

    test('AC 2: the status is written and echoed back in the standard envelope', async () => {
        const res = await api('PUT', `/api/stories/${storyId}`, { status: 'IN_PROGRESS' });

        assert.strictEqual(res.status, 200, JSON.stringify(res.body));
        assert.strictEqual(res.body.ok, true, 'the client unwraps `data`, so the envelope is part of the contract');
        assert.strictEqual(res.body.data.status, 'IN_PROGRESS');
        assert.strictEqual(res.body.data.id, storyId);

        const reread = await api('GET', `/api/stories?project_id=${projectId}`);
        const row = reread.body.data.find((s) => s.id === storyId);
        assert.strictEqual(row.status, 'IN_PROGRESS', 'the write must survive the request that made it');
        assert.ok(row.updated_at, 'updated_at is stamped by the UPDATE');
    });

    test('AC 2: a lane move leaves every other column exactly as it was', async () => {
        const before = await api('GET', `/api/stories?project_id=${projectId}`);
        const prior = before.body.data.find((s) => s.id === storyId);

        const res = await api('PUT', `/api/stories/${storyId}`, { status: 'IN_REVIEW' });
        assert.strictEqual(res.status, 200);

        for (const key of ['title', 'user_story_text', 'acceptance_criteria', 'assigned_persona', 'assigned_agent', 'assigned_model']) {
            assert.strictEqual(res.body.data[key], prior[key], `${key} must not be collateral damage of a drag`);
        }
    });

    test('AC 3: the move leaves a persona_logs entry naming the change and its SQL', async () => {
        await api('PUT', `/api/stories/${storyId}`, { status: 'DONE' });

        const logs = await api('GET', `/api/persona-logs?project_id=${projectId}`);
        assert.strictEqual(logs.status, 200);

        const entry = logs.body.data.find(
            (l) => l.action_type === 'CODE_IMPL' && typeof l.summary === 'string' && l.summary.includes("status to 'DONE'")
        );
        assert.ok(entry, `AD-6: no audit row for the move. Saw: ${logs.body.data.map((l) => l.summary).join(' | ')}`);
        assert.strictEqual(entry.project_id, projectId, 'the entry must be filed under the story\'s project');
        assert.strictEqual(entry.persona_name, 'amelia', 'the acting persona is recorded, not a placeholder');
        assert.ok(entry.summary.includes(storyKey), 'the summary must name the story it moved');
        assert.match(entry.sql_statements_executed, /^UPDATE stories SET status = 'DONE'/,
            'the executed statement is echoed so the trail is replayable');
        assert.ok(entry.sql_statements_executed.includes(storyId), 'the statement must name the row it touched');
    });

    test('AC 3: the audit row and the story row commit together or not at all', async () => {
        const before = await api('GET', `/api/persona-logs?project_id=${projectId}`);
        const countBefore = before.body.data.length;

        const rejected = await api('PUT', `/api/stories/${storyId}`, { status: 'NOT_A_LANE' });
        assert.strictEqual(rejected.status, 400, 'an unknown lane is a client mistake');

        const after = await api('GET', `/api/persona-logs?project_id=${projectId}`);
        assert.strictEqual(after.body.data.length, countBefore, 'a rejected mutation must not leave an audit row behind');

        const reread = await api('GET', `/api/stories?project_id=${projectId}`);
        assert.strictEqual(
            reread.body.data.find((s) => s.id === storyId).status,
            'DONE',
            'the story keeps the last status that was actually accepted'
        );
    });

    test('AC 2: an unknown story is a 404, which is what the client rolls back on', async () => {
        const res = await api('PUT', '/api/stories/story_does_not_exist', { status: 'DONE' });
        assert.strictEqual(res.status, 404, JSON.stringify(res.body));
        assert.strictEqual(res.body.ok, false);
    });

    test('AC 2 / NFR-2: the write round-trips in under 20ms', async () => {
        // Best-of-N, matching workflows-prompt-surfaces.test.js: NFR-2 states a
        // steady-state floor, and the first call through a route pays JIT and
        // TCP warm-up that the budget was never meant to cover.
        //
        // The lane ALTERNATES rather than re-posting what the row already holds.
        // A no-op PUT skips the transition branch — the status comparison, the
        // workflow_configs lookup and the auto-trigger decision — so measuring
        // one would report a cost no real drag ever pays.
        const LANES = ['IN_PROGRESS', 'IN_REVIEW'];
        let best = Infinity;

        await api('PUT', `/api/stories/${storyId}`, { status: LANES[0] });
        for (let i = 0; i < 5; i++) {
            const start = process.hrtime.bigint();
            const res = await api('PUT', `/api/stories/${storyId}`, { status: LANES[i % 2] });
            const elapsed = Number(process.hrtime.bigint() - start) / 1e6;
            assert.strictEqual(res.status, 200, JSON.stringify(res.body));
            if (elapsed < best) best = elapsed;
        }

        // The UPDATE, the persona_logs INSERT and the re-read all sit inside the
        // measured window — the whole transaction AC 2 describes, not just the SQL.
        assert.ok(best < 20, `PUT /api/stories/:id took ${best.toFixed(2)}ms, NFR-2 allows < 20ms`);
    });
});
