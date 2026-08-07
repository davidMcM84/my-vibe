/**
 * STORY-708 — the Kanban card says whether a background agent is on it.
 *
 * A PM watching the board could not tell a story with a live agent from one
 * that had never been touched: `workflow_runs` was only ever read for the *one*
 * story whose drawer was open (`GET /api/stories/:id/workflow-runs`), so the
 * cards themselves knew nothing. This story puts a dot on every card — glowing
 * while an agent runs, green when its last run completed, red when it failed.
 *
 * Four levels, each asserted where it actually lives:
 *
 *   1. `shared/run-statuses.json` + `server/run-status.js` — the run vocabulary.
 *      `workflow_runs.status` is written in four places in server/runner.js and
 *      was read as three hardcoded literals in KanbanTab; the catalogue is what
 *      stops those drifting the way `stories.status` did before STORY-303.
 *   2. `resolveRunIndicator` — row to dot. This is where "active beats latest"
 *      lives: a story with a RUNNING run must glow even when a *newer* run has
 *      already finished, because run-workflow can be pressed twice and the
 *      worker promotes PENDING rows out of order.
 *   3. The projections the dot reads — `GET /api/stories` (first paint) and
 *      `GET /api/story-run-activity` (the poll). Asserted against a real server
 *      over a real SQLite file.
 *   4. The rendered card — the dot, its state attribute and its label.
 *
 * Harness: identical to test/kanban-board-4-1.test.js. No jsdom, no
 * testing-library, no vitest — the real `.jsx` is loaded through the installed
 * Vite runtime and rendered with `react-dom/server`. Effects never run under
 * `renderToStaticMarkup`, so the polling is fed through the `initialRunActivity`
 * render seam and the *merge* behind it is asserted as a pure function.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const Database = require('better-sqlite3');

const ROOT = path.join(__dirname, '..');
const KANBAN_SRC = path.join(ROOT, 'src', 'components', 'KanbanTab.jsx');
const INDICATOR_SRC = path.join(ROOT, 'src', 'run-indicator.js');
const SERVER_MODULE = path.join(ROOT, 'server', 'index.js');
const CSS_FILE = path.join(ROOT, 'src', 'index.css');

const RUN_CATALOG = require(path.join(ROOT, 'shared', 'run-statuses.json'));
const runStatus = require(path.join(ROOT, 'server', 'run-status.js'));

const RUNTIME_TIMEOUT = 120000;

// Dedicated port band so this file can run alongside the other suites.
const PORT = 3900 + (process.pid % 90);

/* ------------------------------------------------------------------ *
 * Vite runtime loading
 * ------------------------------------------------------------------ */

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
                    'vite.runnerImport is unavailable — this suite cannot render the real Kanban board. ' +
                    'Fix the toolchain; do not downgrade these assertions to source-regex checks.'
                );
            }
            const [kanban, indicator] = await Promise.all([
                vite.runnerImport(moduleId(KANBAN_SRC)),
                vite.runnerImport(moduleId(INDICATOR_SRC)),
            ]);
            if (typeof kanban.module.default !== 'function') {
                throw new Error('KanbanTab.jsx must default-export a component');
            }
            return { KanbanTab: kanban.module.default, indicator: indicator.module };
        })();
    }
    return runtimePromise;
}

/* ------------------------------------------------------------------ *
 * Fixtures & markup helpers
 * ------------------------------------------------------------------ */

let seq = 0;
function story(overrides = {}) {
    seq += 1;
    return Object.assign(
        {
            id: `story_${800 + seq}`,
            story_key: `STORY-${800 + seq}`,
            title: 'A card that reports whether an agent is on it',
            user_story_text: 'As a PM I want to see the agent working without opening the drawer',
            acceptance_criteria: 'A glowing dot while it runs, green when it finishes, red when it fails',
            status: 'IN_PROGRESS',
            assigned_persona: 'amelia',
            assigned_agent: 'claude-code',
            assigned_model: 'claude-opus-5',
            epic_key: 'EPIC-4940',
            epic_title: 'UI and UX Improvements',
            epic_priority: 2,
        },
        overrides
    );
}

function renderKanban(props) {
    return loadRuntime().then(({ KanbanTab }) =>
        renderToStaticMarkup(React.createElement(KanbanTab, Object.assign({
            stories: [],
            onUpdateStoryStatus: () => {},
            onUpdateStoryAgentModel: () => {},
            onNewStoryClick: () => {},
        }, props)))
    );
}

/** Every `<span data-run-state="…">` in a slice of markup, with its label. */
function dots(scope) {
    return [...scope.matchAll(/<span\b([^>]*\bdata-run-state="[^"]*"[^>]*)>/g)].map((m) => ({
        attrs: m[1],
        state: (m[1].match(/data-run-state="([^"]*)"/) || [])[1] || null,
        story: (m[1].match(/data-run-story="([^"]*)"/) || [])[1] || null,
        label: (m[1].match(/aria-label="([^"]*)"/) || [])[1] || null,
        className: (m[1].match(/class="([^"]*)"/) || [])[1] || '',
    }));
}

function dotFor(markup, storyId) {
    return dots(markup).find((d) => d.story === storyId) || null;
}

/* ------------------------------------------------------------------ *
 * 1. The run vocabulary (Task 1)
 * ------------------------------------------------------------------ */

describe('shared/run-statuses.json is the one run vocabulary', () => {
    test('it declares every status server/runner.js can write', () => {
        // RUNNING on insert, PENDING from the queue, and COMPLETED / FAILED /
        // CANCELLED out of finalizeRun. A status the runner writes but the
        // catalogue does not know is a dot the board cannot paint.
        const runnerSource = fs.readFileSync(path.join(ROOT, 'server', 'runner.js'), 'utf8');
        for (const id of ['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED']) {
            assert.ok(
                runStatus.RUN_STATUS_IDS.includes(id),
                `${id} is written by server/runner.js and must be catalogued`
            );
            assert.ok(runnerSource.includes(`'${id}'`), `sanity: runner.js should still write ${id}`);
        }
    });

    test('PENDING and RUNNING are the active set, and nothing else is', () => {
        assert.deepStrictEqual([...runStatus.ACTIVE_RUN_STATUSES].sort(), ['PENDING', 'RUNNING']);
        for (const id of ['COMPLETED', 'FAILED', 'CANCELLED']) {
            assert.strictEqual(runStatus.isActiveRunStatus(id), false, `${id} is not an agent still working`);
        }
    });

    test('an unknown or absent status is not active and is not catalogued', () => {
        for (const value of [null, undefined, '', 'WEIRD', 7, {}]) {
            assert.strictEqual(runStatus.isActiveRunStatus(value), false);
            assert.strictEqual(runStatus.normalizeRunStatus(value), null);
        }
    });

    test('every catalogued status carries an indicator id and a label', () => {
        for (const entry of RUN_CATALOG.statuses) {
            assert.strictEqual(typeof entry.indicator, 'string');
            assert.ok(entry.indicator.length > 0, `${entry.id} needs an indicator`);
            assert.strictEqual(typeof entry.label, 'string');
            assert.ok(entry.label.trim().length > 0, `${entry.id} needs a label`);
        }
    });
});

/* ------------------------------------------------------------------ *
 * 2. Row to dot (Task 2)
 * ------------------------------------------------------------------ */

describe('resolveRunIndicator turns a story row into the dot it wears', () => {
    test('AC #1: a running agent glows', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { indicator } = await loadRuntime();
        const dot = indicator.resolveRunIndicator({ active_run_count: 1, latest_run_status: 'RUNNING' });
        assert.strictEqual(dot.state, 'running');
        assert.strictEqual(dot.active, true);
        assert.ok(dot.glow, 'AC #1: the running dot must glow');
        assert.ok(dot.dotClass.length > 0, 'the dot must be styled');
    });

    test('AC #1: a PENDING run glows too — the agent is queued, not finished', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { indicator } = await loadRuntime();
        const dot = indicator.resolveRunIndicator({ active_run_count: 1, latest_run_status: 'PENDING' });
        assert.strictEqual(dot.active, true);
        assert.ok(dot.glow);
    });

    test('AC #2: a completed run is green and does not glow', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { indicator } = await loadRuntime();
        const dot = indicator.resolveRunIndicator({ active_run_count: 0, latest_run_status: 'COMPLETED' });
        assert.strictEqual(dot.state, 'completed');
        assert.strictEqual(dot.active, false);
        assert.strictEqual(dot.glow, false, 'a finished run must stop pulsing');
        assert.match(dot.dotClass, /emerald|green/, 'AC #2: the completed dot must be green');
    });

    test('AC #3: a failed run is red and does not glow', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { indicator } = await loadRuntime();
        const dot = indicator.resolveRunIndicator({ active_run_count: 0, latest_run_status: 'FAILED' });
        assert.strictEqual(dot.state, 'failed');
        assert.strictEqual(dot.active, false);
        assert.strictEqual(dot.glow, false);
        assert.match(dot.dotClass, /red|rose/, 'AC #3: the failed dot must be red');
    });

    test('a CANCELLED run is neither green nor red', { timeout: RUNTIME_TIMEOUT }, async () => {
        // finalizeRun writes CANCELLED for every run under MYVIBE_RUNNER_DISABLED
        // and for every timeout kill. Green would claim a success that never
        // happened; red would report a failure that never happened.
        const { indicator } = await loadRuntime();
        const dot = indicator.resolveRunIndicator({ active_run_count: 0, latest_run_status: 'CANCELLED' });
        assert.strictEqual(dot.state, 'cancelled');
        assert.strictEqual(dot.glow, false);
        assert.doesNotMatch(dot.dotClass, /emerald|green|red|rose/);
    });

    test('a story that has never run gets no dot at all', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { indicator } = await loadRuntime();
        for (const row of [{}, { active_run_count: 0, latest_run_status: null }, null, undefined]) {
            const dot = indicator.resolveRunIndicator(row);
            assert.strictEqual(dot.state, 'idle');
            assert.strictEqual(dot.visible, false, 'a backlog card must not wear a permanently grey dot');
        }
    });

    test('an active run outranks a newer finished one', { timeout: RUNTIME_TIMEOUT }, async () => {
        // Press Run twice, or let the worker promote a PENDING row out of
        // order, and the newest row by created_at can be the one that already
        // finished while an agent is still working.
        const { indicator } = await loadRuntime();
        const dot = indicator.resolveRunIndicator({ active_run_count: 1, latest_run_status: 'COMPLETED' });
        assert.strictEqual(dot.state, 'running', 'a live agent must win over the latest terminal row');
        assert.strictEqual(dot.active, true);
    });

    test('a status outside the catalogue reads as unknown, not as a crash', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { indicator } = await loadRuntime();
        const dot = indicator.resolveRunIndicator({ active_run_count: 0, latest_run_status: 'WAT' });
        assert.strictEqual(dot.visible, true, 'a row that has run must still say something');
        assert.strictEqual(dot.state, 'unknown');
        assert.strictEqual(dot.glow, false);
    });

    test('counts arriving as strings read the same as the integers they spell', { timeout: RUNTIME_TIMEOUT }, async () => {
        // SQLite hands back integers, but a merged client-side patch can carry
        // whatever the caller had; the dot must not flicker on the difference.
        const { indicator } = await loadRuntime();
        assert.strictEqual(indicator.resolveRunIndicator({ active_run_count: '1', latest_run_status: 'RUNNING' }).active, true);
        assert.strictEqual(indicator.resolveRunIndicator({ active_run_count: '0', latest_run_status: 'FAILED' }).active, false);
    });

    test('the label names the state and the workflow it belongs to', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { indicator } = await loadRuntime();
        const dot = indicator.resolveRunIndicator({
            active_run_count: 1,
            latest_run_status: 'RUNNING',
            latest_run_workflow: 'bmad-dev-story',
        });
        assert.match(dot.label, /bmad-dev-story/);
        assert.match(dot.label, /[Rr]unning/);
    });
});

describe('indexRunActivity / mergeRunActivity carry the poll onto the rows', () => {
    test('the activity list indexes by story id', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { indicator } = await loadRuntime();
        const index = indicator.indexRunActivity([
            { story_id: 'story_a', active_run_count: 1, latest_run_status: 'RUNNING' },
            { story_id: 'story_b', active_run_count: 0, latest_run_status: 'FAILED' },
        ]);
        assert.strictEqual(index.story_a.latest_run_status, 'RUNNING');
        assert.strictEqual(index.story_b.latest_run_status, 'FAILED');
    });

    test('junk in the activity list is dropped rather than indexed under undefined', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { indicator } = await loadRuntime();
        const index = indicator.indexRunActivity([null, 'x', {}, { story_id: '' }, { story_id: 'ok', active_run_count: 0 }]);
        assert.deepStrictEqual(Object.keys(index), ['ok']);
    });

    test('a non-array poll answer indexes to nothing rather than throwing', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { indicator } = await loadRuntime();
        for (const value of [null, undefined, {}, 'nope', 7]) {
            assert.deepStrictEqual(indicator.indexRunActivity(value), {});
        }
    });

    test('the poll wins over the projection the row was loaded with', { timeout: RUNTIME_TIMEOUT }, async () => {
        // GET /api/stories paints the first frame; the poll is the fresher
        // answer, so a row that has since finished must stop glowing.
        const { indicator } = await loadRuntime();
        const row = { id: 'story_a', active_run_count: 1, latest_run_status: 'RUNNING' };
        const merged = indicator.mergeRunActivity(row, { story_a: { active_run_count: 0, latest_run_status: 'COMPLETED' } });
        assert.strictEqual(indicator.resolveRunIndicator(merged).state, 'completed');
    });

    test('a row the poll says nothing about keeps its projected state', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { indicator } = await loadRuntime();
        const row = { id: 'story_a', active_run_count: 0, latest_run_status: 'FAILED' };
        assert.strictEqual(indicator.resolveRunIndicator(indicator.mergeRunActivity(row, {})).state, 'failed');
        assert.strictEqual(indicator.resolveRunIndicator(indicator.mergeRunActivity(row, null)).state, 'failed');
    });

    test('merging never mutates the row it was handed', { timeout: RUNTIME_TIMEOUT }, async () => {
        // `stories` is App-owned state; patching a row in place would leave
        // React holding the same object and skip the repaint.
        const { indicator } = await loadRuntime();
        const row = { id: 'story_a', active_run_count: 0, latest_run_status: 'COMPLETED' };
        indicator.mergeRunActivity(row, { story_a: { active_run_count: 1, latest_run_status: 'RUNNING' } });
        assert.strictEqual(row.latest_run_status, 'COMPLETED', 'the source row must be left alone');
    });
});

/* ------------------------------------------------------------------ *
 * 3. The rendered dot (Tasks 2 & 3)
 * ------------------------------------------------------------------ */

describe('the Kanban card wears the dot', () => {
    test('AC #1: a story with a live agent renders a glowing dot', { timeout: RUNTIME_TIMEOUT }, async () => {
        const row = story({ active_run_count: 1, latest_run_status: 'RUNNING', latest_run_workflow: 'bmad-dev-story' });
        const markup = await renderKanban({ stories: [row] });

        const dot = dotFor(markup, row.id);
        assert.ok(dot, 'AC #1: the running card must carry a dot');
        assert.strictEqual(dot.state, 'running');
        assert.match(dot.className, /run-dot-glow/, 'AC #1: the running dot must wear the glow class');
        assert.match(dot.label, /bmad-dev-story/, 'the dot must say which workflow it reflects');
    });

    test('AC #2: a completed run renders a green dot that does not glow', { timeout: RUNTIME_TIMEOUT }, async () => {
        const row = story({ active_run_count: 0, latest_run_status: 'COMPLETED', latest_run_workflow: 'bmad-dev-story' });
        const markup = await renderKanban({ stories: [row] });

        const dot = dotFor(markup, row.id);
        assert.ok(dot, 'AC #2: the completed card must carry a dot');
        assert.strictEqual(dot.state, 'completed');
        assert.match(dot.className, /emerald/, 'AC #2: the dot must be green');
        assert.doesNotMatch(dot.className, /run-dot-glow/, 'a finished run must stop pulsing');
    });

    test('AC #3: a failed run renders a red dot', { timeout: RUNTIME_TIMEOUT }, async () => {
        const row = story({ active_run_count: 0, latest_run_status: 'FAILED', latest_run_workflow: 'bmad-code-review' });
        const markup = await renderKanban({ stories: [row] });

        const dot = dotFor(markup, row.id);
        assert.ok(dot, 'AC #3: the failed card must carry a dot');
        assert.strictEqual(dot.state, 'failed');
        assert.match(dot.className, /red/, 'AC #3: the dot must be red');
        assert.doesNotMatch(dot.className, /run-dot-glow/);
    });

    test('a story that has never run renders no dot', { timeout: RUNTIME_TIMEOUT }, async () => {
        const row = story();
        const markup = await renderKanban({ stories: [row] });
        assert.strictEqual(dotFor(markup, row.id), null, 'an untouched card must stay clean');
    });

    test('three stories in three states each get their own dot', { timeout: RUNTIME_TIMEOUT }, async () => {
        const running = story({ status: 'IN_PROGRESS', active_run_count: 1, latest_run_status: 'RUNNING' });
        const done = story({ status: 'DONE', active_run_count: 0, latest_run_status: 'COMPLETED' });
        const broken = story({ status: 'IN_REVIEW', active_run_count: 0, latest_run_status: 'FAILED' });
        const markup = await renderKanban({ stories: [running, done, broken] });

        assert.strictEqual(dotFor(markup, running.id).state, 'running');
        assert.strictEqual(dotFor(markup, done.id).state, 'completed');
        assert.strictEqual(dotFor(markup, broken.id).state, 'failed');
    });

    test('the dot is announced, not just drawn', { timeout: RUNTIME_TIMEOUT }, async () => {
        // The dot is the only thing on the card carrying this information, so
        // colour alone would put it out of reach of a screen reader.
        const row = story({ active_run_count: 1, latest_run_status: 'RUNNING' });
        const markup = await renderKanban({ stories: [row] });

        const dot = dotFor(markup, row.id);
        assert.ok(dot.label && dot.label.includes(row.story_key), 'the label must name the story it belongs to');
        assert.match(dot.attrs, /title="/, 'the dot must carry a hover title too');
    });

    test('the poll seam overrides what the row was rendered with', { timeout: RUNTIME_TIMEOUT }, async () => {
        // Effects never run under renderToStaticMarkup, so `initialRunActivity`
        // is how the polled answer is made assertable at all.
        const row = story({ active_run_count: 1, latest_run_status: 'RUNNING' });
        const markup = await renderKanban({
            stories: [row],
            initialRunActivity: { [row.id]: { active_run_count: 0, latest_run_status: 'FAILED' } },
        });

        assert.strictEqual(dotFor(markup, row.id).state, 'failed', 'the fresher poll must win');
    });

    test('the card rework leaves the rest of the card intact', { timeout: RUNTIME_TIMEOUT }, async () => {
        const row = story({ active_run_count: 1, latest_run_status: 'RUNNING' });
        const markup = await renderKanban({ stories: [row] });

        assert.ok(markup.includes(row.story_key), 'the story key badge must survive');
        assert.ok(markup.includes('@amelia (Dev)'), 'the persona badge must survive');
        assert.ok(markup.includes('claude-code'), 'the agent badge must survive');
        assert.ok(markup.includes('EPIC-4940'), 'the epic tag must survive');
        assert.ok(markup.includes('draggable="true"'), 'the card must still be a drag source');
    });
});

describe('the glow is real CSS, and survives reduced motion', () => {
    const css = fs.readFileSync(CSS_FILE, 'utf8');

    test('the glow class and its keyframes exist', () => {
        assert.match(css, /\.run-dot-glow/, 'the running dot references this class');
        assert.match(css, /@keyframes\s+run-dot-pulse/, 'AC #1: "glowing" is an animation, not a static tint');
    });

    test('the dot is still visible when the animation is switched off', () => {
        // src/index.css forces animation-iteration-count: 1 under
        // prefers-reduced-motion, so a glow that only exists inside the
        // keyframes would vanish for those users. The at-rest rule carries a
        // box-shadow of its own.
        const rule = css.slice(css.indexOf('.run-dot-glow'));
        const body = rule.slice(rule.indexOf('{'), rule.indexOf('}'));
        assert.match(body, /box-shadow/, 'the at-rest glow must not live only in the keyframes');
    });
});

/* ------------------------------------------------------------------ *
 * 4. The projections the dot reads (Task 1)
 * ------------------------------------------------------------------ */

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

describe('the API carries each story\'s background-run state', () => {
    let child;
    let dir;
    let base;
    let projectId;
    let stories;

    async function api(method, route, body) {
        const opts = { method };
        if (body !== undefined) {
            opts.headers = { 'Content-Type': 'application/json' };
            opts.body = JSON.stringify(body);
        }
        const res = await fetch(`${base}${route}`, opts);
        return { status: res.status, body: await res.json() };
    }

    /**
     * Writes a run row straight into the temp database.
     *
     * The HTTP route cannot produce these: MYVIBE_RUNNER_DISABLED (which this
     * suite must keep set) finalizes every run as CANCELLED, so RUNNING,
     * COMPLETED and FAILED are unreachable through it.
     */
    function seedRun(storyId, status, { workflow = 'bmad-dev-story', createdAt } = {}) {
        const db = new Database(path.join(dir, '.vibe', 'project.db'));
        const id = `run_seed_${Math.random().toString(16).slice(2, 10)}`;
        db.prepare(`
            INSERT INTO workflow_runs (id, project_id, story_id, workflow_name, runner_agent, runner_model, status, logs, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'claude-code', 'claude-opus-5', ?, '', ?, ?)
        `).run(id, projectId, storyId, workflow, status, createdAt || '2026-08-07 12:00:00', createdAt || '2026-08-07 12:00:00');
        db.close();
        return id;
    }

    before(async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-run708-'));
        const started = await startServer(dir, PORT);
        child = started.proc;
        base = started.url;

        const project = await api('POST', '/api/projects', { name: 'Run dots', vision: 'the board reports its agents' });
        assert.strictEqual(project.status, 201, JSON.stringify(project.body));
        projectId = project.body.data.id;

        const epic = await api('POST', '/api/epics', {
            project_id: projectId,
            title: 'UI and UX Improvements',
            summary: 'The epic the dotted stories hang off',
            priority: 2,
        });
        assert.strictEqual(epic.status, 201, JSON.stringify(epic.body));

        stories = {};
        for (const name of ['running', 'completed', 'failed', 'untouched', 'overlap']) {
            const created = await api('POST', '/api/stories', {
                epic_id: epic.body.data.id,
                title: `Story 8.2 ${name}`,
                user_story_text: `As a PM I want the ${name} card to say so`,
                acceptance_criteria: 'The dot reports the run',
            });
            assert.strictEqual(created.status, 201, JSON.stringify(created.body));
            stories[name] = created.body.data.id;
        }

        seedRun(stories.running, 'RUNNING');
        seedRun(stories.completed, 'COMPLETED');
        seedRun(stories.failed, 'FAILED');
        // An older RUNNING row under a newer COMPLETED one: ordering by
        // created_at alone would hide the live agent.
        seedRun(stories.overlap, 'RUNNING', { createdAt: '2026-08-07 12:00:00' });
        seedRun(stories.overlap, 'COMPLETED', { createdAt: '2026-08-07 12:30:00' });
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

    test('GET /api/stories projects the latest run and the active count', async () => {
        const list = await api('GET', `/api/stories?project_id=${projectId}`);
        assert.strictEqual(list.status, 200);
        const byId = new Map(list.body.data.map((s) => [s.id, s]));

        const running = byId.get(stories.running);
        assert.strictEqual(running.latest_run_status, 'RUNNING');
        assert.strictEqual(running.active_run_count, 1, 'AC #1 has nothing to read without this');
        assert.strictEqual(running.latest_run_workflow, 'bmad-dev-story');
        assert.ok(running.latest_run_id, 'the run the dot reflects must be identifiable');

        assert.strictEqual(byId.get(stories.completed).latest_run_status, 'COMPLETED');
        assert.strictEqual(byId.get(stories.completed).active_run_count, 0);
        assert.strictEqual(byId.get(stories.failed).latest_run_status, 'FAILED');
        assert.strictEqual(byId.get(stories.failed).active_run_count, 0);
    });

    test('a story that never ran projects a null run and a zero count', async () => {
        const list = await api('GET', `/api/stories?project_id=${projectId}`);
        const row = list.body.data.find((s) => s.id === stories.untouched);
        assert.strictEqual(row.latest_run_status, null);
        assert.strictEqual(row.active_run_count, 0);
    });

    test('a live run is counted even when a newer run has already finished', async () => {
        const list = await api('GET', `/api/stories?project_id=${projectId}`);
        const row = list.body.data.find((s) => s.id === stories.overlap);
        assert.strictEqual(row.latest_run_status, 'COMPLETED', 'latest is still latest');
        assert.strictEqual(row.active_run_count, 1, 'but the live agent must still be reported');
    });

    test('the story projection did not lose the columns the board already read', async () => {
        const list = await api('GET', `/api/stories?project_id=${projectId}`);
        const row = list.body.data.find((s) => s.id === stories.running);
        for (const column of ['story_key', 'title', 'status', 'assigned_agent', 'assigned_model', 'epic_key', 'epic_priority', 'epic_status', 'epic_project_id']) {
            assert.ok(column in row, `the added subqueries must not have dropped ${column}`);
        }
    });

    test('GET /api/story-run-activity answers the same state, scoped to a project', async () => {
        const res = await api('GET', `/api/story-run-activity?project_id=${projectId}`);
        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.body.ok, true, 'the standard envelope, like every other read');

        const byId = new Map(res.body.data.map((r) => [r.story_id, r]));
        assert.strictEqual(byId.get(stories.running).latest_run_status, 'RUNNING');
        assert.strictEqual(byId.get(stories.running).active_run_count, 1);
        assert.strictEqual(byId.get(stories.failed).latest_run_status, 'FAILED');
        assert.strictEqual(byId.get(stories.overlap).active_run_count, 1);
    });

    test('the activity read only answers for stories that have actually run', async () => {
        const res = await api('GET', `/api/story-run-activity?project_id=${projectId}`);
        const ids = res.body.data.map((r) => r.story_id);
        assert.ok(!ids.includes(stories.untouched), 'a story with no runs is absent rather than a null row');
    });

    test('an unscoped activity read answers the whole table', async () => {
        const res = await api('GET', '/api/story-run-activity');
        assert.strictEqual(res.status, 200);
        assert.ok(res.body.data.some((r) => r.story_id === stories.running));
    });

    test('a malformed project_id is a 400, not a silent whole-table read', async () => {
        const res = await api('GET', '/api/story-run-activity?project_id[]=x');
        assert.strictEqual(res.status, 400);
    });
});
