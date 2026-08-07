/**
 * STORY-706 (Story 8.1) — an epic can be closed, and a closed epic's stories
 * leave the board.
 *
 * Two acceptance criteria, asserted at the level each one actually lives at:
 *
 *   1. Pressing "Close Epic" on an epic card sets `epics.status` to `COMPLETE`.
 *      The button and its guard are `EpicsTab`'s; the write is `App.closeEpic`'s
 *      `PUT /api/epics/:id`; the storage is the server's. All three are covered.
 *   2. The Kanban renders only stories whose parent epic is active. The board is
 *      handed a pre-filtered array by `App`, exactly as it is already handed a
 *      project-scoped one, so this is asserted by rendering the real `App` on
 *      the kanban tab through its `initialData` seam.
 *
 * Plus the projection AC #2 depends on: `GET /api/stories` must carry the parent
 * epic's status, or the filter has nothing to read.
 *
 * `COMPLETE` vs `DONE` is deliberate and is pinned below. `epics.status` has no
 * catalogued vocabulary the way `stories.status` does, and `DONE` is already in
 * use on live epics whose stories are still in flight — treating it as closed
 * would silently empty lanes. The closed set is exactly {COMPLETE, COMPLETED};
 * `COMPLETED` only because /api/skills/:skillName/prompt already excluded it.
 *
 * Harness: the repo has no jsdom / testing-library / vitest and must not gain
 * any, so the real `.jsx` modules are loaded through the already-installed Vite
 * runtime (`vite.runnerImport`) and rendered with `react-dom/server`, exactly as
 * test/kanban-board-4-1.test.js and test/project-filter.test.js do.
 * `renderToStaticMarkup` drops event handlers, so the *behaviour* behind
 * onClick is asserted through the exported pure functions and the *wiring*
 * through the attributes that do render.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const ROOT = path.join(__dirname, '..');
const EPIC_STATUS_SRC = path.join(ROOT, 'src', 'epic-status.js');
const EPICS_TAB_SRC = path.join(ROOT, 'src', 'components', 'EpicsTab.jsx');
const APP_SRC = path.join(ROOT, 'src', 'App.jsx');
const SERVER_MODULE = path.join(ROOT, 'server', 'index.js');

// The first runnerImport spins up a Vite module runner; give tests room.
const RUNTIME_TIMEOUT = 120000;

// Dedicated port band for this file so it can run alongside the other suites.
const PORT = 3900 + (process.pid % 90);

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
                    'vite.runnerImport is unavailable — this suite cannot render the real surfaces. ' +
                    'Fix the toolchain; do not downgrade these assertions to source-regex checks.'
                );
            }
            const [epicStatus, epicsTab, app] = await Promise.all([
                vite.runnerImport(moduleId(EPIC_STATUS_SRC)),
                vite.runnerImport(moduleId(EPICS_TAB_SRC)),
                vite.runnerImport(moduleId(APP_SRC)),
            ]);
            if (typeof epicsTab.module.default !== 'function') {
                throw new Error('EpicsTab.jsx must default-export a component');
            }
            if (typeof app.module.default !== 'function') {
                throw new Error('App.jsx must default-export a component');
            }
            return {
                epicStatus: epicStatus.module,
                EpicsTab: epicsTab.module.default,
                App: app.module.default,
                appModule: app.module,
            };
        })();
    }
    return runtimePromise;
}

/* ------------------------------------------------------------------ *
 * Markup helpers
 * ------------------------------------------------------------------ */

/** Every `<button …>` in a slice of markup, as `{ attrs, label, disabled, action, title }`. */
function buttons(scope) {
    return [...scope.matchAll(/<button\b([^>]*)>/g)].map((m) => ({
        attrs: m[1],
        label: (m[1].match(/aria-label="([^"]*)"/) || [])[1] || null,
        title: (m[1].match(/title="([^"]*)"/) || [])[1] || null,
        action: (m[1].match(/data-action="([^"]*)"/) || [])[1] || null,
        disabled: /\bdisabled\b/.test(m[1]),
    }));
}

const closeButtons = (scope) => buttons(scope).filter((b) => b.action === 'close-epic');

function closeButtonFor(scope, epicKey) {
    const found = closeButtons(scope).find((b) => (b.label || '').includes(epicKey));
    assert.ok(
        found,
        `expected a close-epic button naming '${epicKey}'; found: ${closeButtons(scope).map((b) => b.label).join(' | ')}`
    );
    return found;
}

/* ------------------------------------------------------------------ *
 * Fixtures
 * ------------------------------------------------------------------ */

const epic = (overrides = {}) => Object.assign({
    id: 'epic_open',
    project_id: 'proj_myvibe',
    epic_key: 'EPIC-OPEN',
    title: 'An epic still being worked',
    summary: 'Its stories are not all finished',
    priority: 2,
    status: 'IN_PROGRESS',
}, overrides);

let seq = 0;
const story = (overrides = {}) => {
    seq += 1;
    return Object.assign({
        id: `story_${800 + seq}`,
        project_id: 'proj_myvibe',
        story_key: `STORY-${800 + seq}`,
        epic_id: 'epic_open',
        title: 'A story under an epic',
        user_story_text: 'As a project manager I want closed epics to leave the board',
        acceptance_criteria: 'The card is gone once the epic is COMPLETE',
        status: 'DONE',
        assigned_persona: 'amelia',
        assigned_agent: 'claude-code',
        assigned_model: 'claude-opus-5',
        epic_key: 'EPIC-OPEN',
        epic_title: 'An epic still being worked',
        epic_project_id: 'proj_myvibe',
        epic_priority: 2,
        epic_status: 'IN_PROGRESS',
    }, overrides);
};

function renderEpicsTab(props) {
    return loadRuntime().then(({ EpicsTab }) =>
        renderToStaticMarkup(React.createElement(EpicsTab, Object.assign({
            epics: [],
            stories: [],
            onCreateEpic: () => { },
            onCreateStory: () => { },
            onCloseEpic: () => { },
        }, props)))
    );
}

function renderApp(initialData) {
    return loadRuntime().then(({ App }) =>
        renderToStaticMarkup(React.createElement(App, { initialLoading: false, initialData }))
    );
}

/* ------------------------------------------------------------------ *
 * 1. The closed-status vocabulary (AC #1, #2)
 * ------------------------------------------------------------------ */

describe('the epic closed-status vocabulary is written once', () => {
    test('the canonical closed status is the literal COMPLETE the AC names', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { CLOSED_EPIC_STATUS } = (await loadRuntime()).epicStatus;
        assert.strictEqual(CLOSED_EPIC_STATUS, 'COMPLETE',
            'AC #1 names COMPLETE literally — the button must post exactly that');
    });

    test('COMPLETE and the legacy COMPLETED both read as closed', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { isEpicClosed } = (await loadRuntime()).epicStatus;
        for (const closed of ['COMPLETE', 'COMPLETED', 'complete', '  Complete  ', 'complete']) {
            assert.strictEqual(isEpicClosed(closed), true, `${JSON.stringify(closed)} must read as closed`);
        }
    });

    test('DONE is NOT closed — live epics carry it while their stories are in flight', { timeout: RUNTIME_TIMEOUT }, async () => {
        // epic_03 in .vibe/project.db is DONE and still owns a ready-for-dev
        // story. Folding DONE into the closed set would empty that lane without
        // anyone pressing anything, which AC #2 does not ask for.
        const { isEpicClosed } = (await loadRuntime()).epicStatus;
        assert.strictEqual(isEpicClosed('DONE'), false);
    });

    test('an unknown, blank or absent status is active, never closed', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { isEpicClosed, isEpicActive } = (await loadRuntime()).epicStatus;
        for (const value of [null, undefined, '', '   ', 'BACKLOG', 'WEIRD', 7, {}, []]) {
            assert.strictEqual(isEpicClosed(value), false, `${JSON.stringify(value)} must not read as closed`);
            assert.strictEqual(isEpicActive(value), true, `${JSON.stringify(value)} must read as active`);
        }
    });

    test('the CJS half agrees with the ESM half', { timeout: RUNTIME_TIMEOUT }, async () => {
        // Two readers of one shared/epic-statuses.json. The server filters SQL
        // with its half and the dashboard filters the board with the other; a
        // drift between them is exactly the bug the shared file exists to stop.
        const server = require(path.join(ROOT, 'server', 'epic-status.js'));
        const { CLOSED_EPIC_STATUS, isEpicClosed } = (await loadRuntime()).epicStatus;

        assert.strictEqual(server.CLOSED_EPIC_STATUS, CLOSED_EPIC_STATUS);
        assert.deepStrictEqual([...server.CLOSED_EPIC_STATUSES].sort(), ['COMPLETE', 'COMPLETED']);
        for (const value of ['COMPLETE', 'COMPLETED', 'DONE', 'BACKLOG', null, '']) {
            assert.strictEqual(server.isEpicClosed(value), isEpicClosed(value),
                `the two halves disagree about ${JSON.stringify(value)}`);
        }
    });
});

/* ------------------------------------------------------------------ *
 * 2. The board filter (AC #2)
 * ------------------------------------------------------------------ */

describe('activeEpicStories drops the closed epics\' cards and nothing else', () => {
    test('a story under a COMPLETE epic is dropped; its siblings are kept', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { activeEpicStories } = (await loadRuntime()).epicStatus;
        const rows = [
            story({ id: 's-open', epic_status: 'IN_PROGRESS' }),
            story({ id: 's-closed', epic_status: 'COMPLETE' }),
            story({ id: 's-legacy-closed', epic_status: 'COMPLETED' }),
            story({ id: 's-backlog', epic_status: 'BACKLOG' }),
        ];
        assert.deepStrictEqual(activeEpicStories(rows).map((s) => s.id), ['s-open', 's-backlog']);
    });

    test('an orphaned story keeps rendering', { timeout: RUNTIME_TIMEOUT }, async () => {
        // GET /api/stories LEFT JOINs epics, so a story whose epic was deleted
        // arrives with every epic field null. The board has always surfaced
        // those rather than dropping them; closing epics must not change that.
        const { activeEpicStories } = (await loadRuntime()).epicStatus;
        const rows = [story({ id: 's-orphan', epic_id: null, epic_key: null, epic_status: null })];
        assert.deepStrictEqual(activeEpicStories(rows).map((s) => s.id), ['s-orphan']);
    });

    test('a malformed array or row does not throw', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { activeEpicStories } = (await loadRuntime()).epicStatus;
        assert.deepStrictEqual(activeEpicStories(null), []);
        assert.deepStrictEqual(activeEpicStories('nope'), []);
        assert.deepStrictEqual(activeEpicStories([null, undefined, 7]), []);
    });
});

/* ------------------------------------------------------------------ *
 * 3. The close guard (AC #1)
 * ------------------------------------------------------------------ */

describe('epicClosure decides whether the button is live', () => {
    test('an epic whose stories are all DONE can be closed', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { epicClosure } = (await loadRuntime()).epicStatus;
        const state = epicClosure('IN_PROGRESS', [story({ status: 'DONE' }), story({ status: 'COMPLETED' })]);
        assert.strictEqual(state.closed, false);
        assert.strictEqual(state.remaining, 0);
        assert.strictEqual(state.closable, true);
    });

    test('an epic with unfinished stories cannot, and says how many are left', { timeout: RUNTIME_TIMEOUT }, async () => {
        // The user story is explicit: the PM closes an epic *after all stories
        // have been completed*. The guard is client-side only — PUT /api/epics
        // stays permissive for the SQL console and the workflow engine.
        const { epicClosure } = (await loadRuntime()).epicStatus;
        const state = epicClosure('IN_PROGRESS', [
            story({ status: 'DONE' }),
            story({ status: 'IN_REVIEW' }),
            story({ status: 'ready-for-dev' }),
        ]);
        assert.strictEqual(state.closable, false);
        assert.strictEqual(state.remaining, 2, 'separator drift must not miscount (`ready-for-dev`)');
        assert.match(state.reason, /2/, 'the reason must name the outstanding count');
    });

    test('an epic with no stories at all can be closed', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { epicClosure } = (await loadRuntime()).epicStatus;
        const state = epicClosure('BACKLOG', []);
        assert.strictEqual(state.closable, true);
        assert.strictEqual(state.remaining, 0);
    });

    test('an already-closed epic offers no second close', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { epicClosure } = (await loadRuntime()).epicStatus;
        const state = epicClosure('COMPLETE', [story({ status: 'DONE' })]);
        assert.strictEqual(state.closed, true);
        assert.strictEqual(state.closable, false, 'closing a closed epic would be a no-op write');
        assert.ok(state.reason, 'the disabled button must still explain itself');
    });
});

/* ------------------------------------------------------------------ *
 * 4. The button on the epic card (AC #1)
 * ------------------------------------------------------------------ */

describe('EpicsTab renders the Close Epic control', () => {
    test('every epic card carries a close-epic button naming its epic', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderEpicsTab({
            epics: [epic(), epic({ id: 'epic_two', epic_key: 'EPIC-TWO', title: 'Another' })],
            stories: [],
        });
        assert.strictEqual(closeButtons(html).length, 2, 'one control per epic card');
        assert.ok(/Close Epic/.test(html), 'the control must be labelled for a human reader');
        closeButtonFor(html, 'EPIC-OPEN');
        closeButtonFor(html, 'EPIC-TWO');
    });

    test('the button is live when every story in the epic is done', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderEpicsTab({
            epics: [epic()],
            stories: [story({ status: 'DONE' }), story({ status: 'DONE' })],
        });
        assert.strictEqual(closeButtonFor(html, 'EPIC-OPEN').disabled, false);
    });

    test('the button is disabled, with a reason, while stories are outstanding', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderEpicsTab({
            epics: [epic()],
            stories: [story({ status: 'DONE' }), story({ status: 'IN_PROGRESS' })],
        });
        const btn = closeButtonFor(html, 'EPIC-OPEN');
        assert.strictEqual(btn.disabled, true);
        assert.ok(btn.title && /1/.test(btn.title), `the disabled button must explain itself; got ${btn.title}`);
    });

    test('an already-closed epic shows a disabled control and a COMPLETE badge', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderEpicsTab({
            epics: [epic({ status: 'COMPLETE' })],
            stories: [story({ status: 'DONE', epic_status: 'COMPLETE' })],
        });
        assert.strictEqual(closeButtonFor(html, 'EPIC-OPEN').disabled, true);
        assert.ok(/COMPLETE/.test(html), 'the surface that caused the transition must show it');
    });

    test('a closed epic still lists on the Epics surface', { timeout: RUNTIME_TIMEOUT }, async () => {
        // AC #2 filters the *Kanban*. Hiding the epic here too would make the
        // button's own effect invisible and the epic unreachable.
        const html = await renderEpicsTab({
            epics: [epic({ status: 'COMPLETE' })],
            stories: [story({ status: 'DONE', epic_status: 'COMPLETE' })],
        });
        assert.ok(html.includes('An epic still being worked'), 'the closed epic must remain listed');
    });
});

/* ------------------------------------------------------------------ *
 * 5. The mutation (AC #1)
 * ------------------------------------------------------------------ */

describe('App.closeEpic posts the close and refreshes only on success', () => {
    test('it PUTs status COMPLETE to the epic\'s own route', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { closeEpic } = (await loadRuntime()).appModule;
        const calls = [];
        let refreshed = 0;

        const result = await closeEpic('epic_open', {
            fetchImpl: async (url, opts) => {
                calls.push({ url, opts });
                return {
                    ok: true,
                    status: 200,
                    headers: { get: () => 'application/json' },
                    json: async () => ({ ok: true, data: { id: 'epic_open', status: 'COMPLETE' } }),
                };
            },
            onSuccess: () => { refreshed += 1; },
        });

        assert.strictEqual(result.ok, true, result.error);
        assert.strictEqual(calls.length, 1);
        assert.strictEqual(calls[0].url, '/api/epics/epic_open');
        assert.strictEqual(calls[0].opts.method, 'PUT');
        assert.deepStrictEqual(JSON.parse(calls[0].opts.body), { status: 'COMPLETE' },
            'only the status travels — a close must not overwrite the title, summary or priority');
        assert.strictEqual(refreshed, 1);
        assert.strictEqual(result.data.status, 'COMPLETE');
    });

    test('the id is encoded, so it cannot smuggle a second path segment', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { closeEpic } = (await loadRuntime()).appModule;
        let seen = null;
        await closeEpic('a/b?x=1', {
            fetchImpl: async (url) => {
                seen = url;
                return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ ok: true, data: {} }) };
            },
        });
        assert.strictEqual(seen, '/api/epics/a%2Fb%3Fx%3D1');
    });

    test('a rejected close does not refresh', { timeout: RUNTIME_TIMEOUT }, async () => {
        // Refreshing on a failure would paint the unchanged row back over the
        // error in silence, with no page reload to reveal it.
        const { closeEpic } = (await loadRuntime()).appModule;
        let refreshed = 0;
        const result = await closeEpic('epic_open', {
            fetchImpl: async () => ({
                ok: false,
                status: 404,
                headers: { get: () => 'application/json' },
                json: async () => ({ ok: false, error: 'Epic not found' }),
            }),
            onSuccess: () => { refreshed += 1; },
        });
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.error, 'Epic not found');
        assert.strictEqual(refreshed, 0);
    });

    test('an offline backend is reported, not thrown', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { closeEpic } = (await loadRuntime()).appModule;
        const result = await closeEpic('epic_open', {
            fetchImpl: async () => { throw new Error('Failed to fetch'); },
        });
        assert.strictEqual(result.ok, false);
        assert.match(result.error, /Failed to fetch/);
    });
});

/* ------------------------------------------------------------------ *
 * 6. The board, end to end through the real App (AC #2)
 * ------------------------------------------------------------------ */

describe('the Kanban renders only active epics\' stories', () => {
    const CLOSED_CARD = 'STORY-CLOSED-EPIC';
    const OPEN_CARD = 'STORY-OPEN-EPIC';

    const boardData = () => ({
        activeTab: 'kanban',
        projects: [{ id: 'proj_myvibe', name: 'MyVibe', status: 'active' }],
        currentProjectId: 'proj_myvibe',
        sprints: [],
        invariants: [],
        logs: [],
        epics: [
            epic({ id: 'epic_open', epic_key: 'EPIC-OPEN', status: 'IN_PROGRESS' }),
            epic({ id: 'epic_done', epic_key: 'EPIC-DONE', title: 'A finished epic', status: 'COMPLETE' }),
        ],
        stories: [
            story({
                id: 'story_open', story_key: OPEN_CARD, epic_id: 'epic_open',
                epic_key: 'EPIC-OPEN', epic_status: 'IN_PROGRESS', status: 'BACKLOG',
            }),
            story({
                id: 'story_closed', story_key: CLOSED_CARD, epic_id: 'epic_done',
                epic_key: 'EPIC-DONE', epic_status: 'COMPLETE', status: 'BACKLOG',
            }),
        ],
    });

    test('a closed epic\'s story is absent from the board', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderApp(boardData());
        assert.ok(html.includes(OPEN_CARD), 'the active epic\'s card must still render');
        assert.ok(!html.includes(CLOSED_CARD), 'AC #2: the closed epic\'s card must not render');
        assert.ok(!html.includes('EPIC-DONE'), 'nor its epic tag');
    });

    test('the lane counter agrees with the cards it shows', { timeout: RUNTIME_TIMEOUT }, async () => {
        // A count computed before the filter would say 2 over a lane holding 1.
        const html = await renderApp(boardData());
        const backlog = html.slice(html.indexOf('>Backlog<'));
        const counter = backlog.match(/rounded-full text-xs font-bold bg-slate-950\/80 text-white">(\d+)</);
        assert.ok(counter, 'the Backlog lane must render its counter');
        assert.strictEqual(counter[1], '1');
    });

    test('the Epics surface still shows both epics', { timeout: RUNTIME_TIMEOUT }, async () => {
        // The filter is the board's alone — AC #2 says Kanban, not everywhere.
        const html = await renderApp(Object.assign(boardData(), { activeTab: 'epics' }));
        assert.ok(html.includes('EPIC-OPEN'));
        assert.ok(html.includes('EPIC-DONE'), 'a closed epic must stay reachable on its own surface');
    });
});

/* ------------------------------------------------------------------ *
 * 7. The server: storage and the projection the filter reads (AC #1, #2)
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

describe('the server stores the close and projects the status the board filters on', () => {
    let child;
    let dir;
    let base;

    before(async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-epic706-'));
        const started = await startServer(dir, PORT);
        child = started.proc;
        base = started.url;
    });

    after(async () => {
        if (child && child.exitCode === null) {
            await new Promise((resolve) => {
                child.once('exit', resolve);
                child.kill();
                setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) { } resolve(); }, 3000).unref();
            });
        }
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { }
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

    async function seed(label) {
        const project = await api('POST', '/api/projects', { name: label, vision: 'closing epics' });
        assert.strictEqual(project.status, 201, JSON.stringify(project.body));
        const projectId = project.body.data.id;

        const created = await api('POST', '/api/epics', {
            project_id: projectId,
            title: `${label} epic`,
            summary: 'to be closed',
            priority: 2,
        });
        assert.strictEqual(created.status, 201, JSON.stringify(created.body));

        const st = await api('POST', '/api/stories', {
            epic_id: created.body.data.id,
            title: `${label} story`,
            user_story_text: 'As a PM I want the board to forget closed epics',
            acceptance_criteria: 'epic_status is projected',
        });
        assert.strictEqual(st.status, 201, JSON.stringify(st.body));

        return { projectId, epicId: created.body.data.id, storyId: st.body.data.id };
    }

    test('GET /api/stories projects the parent epic\'s status', async () => {
        const { projectId, storyId } = await seed('Projection');
        const list = await api('GET', `/api/stories?project_id=${projectId}`);
        assert.strictEqual(list.status, 200);
        const row = list.body.data.find((s) => s.id === storyId);
        assert.ok(row, 'the created story must list');
        assert.strictEqual(row.epic_status, 'BACKLOG',
            'AC #2 has nothing to filter on without this projection');
    });

    test('PUT /api/epics/:id stores COMPLETE, and the projection follows', async () => {
        const { projectId, epicId, storyId } = await seed('Closing');

        const closed = await api('PUT', `/api/epics/${epicId}`, { status: 'COMPLETE' });
        assert.strictEqual(closed.status, 200, JSON.stringify(closed.body));
        assert.strictEqual(closed.body.data.status, 'COMPLETE', 'AC #1: the stored status is COMPLETE');

        const reread = await api('GET', `/api/epics/${epicId}`);
        assert.strictEqual(reread.body.data.status, 'COMPLETE', 'the close is on disk, not just in the response');

        const list = await api('GET', `/api/stories?project_id=${projectId}`);
        const row = list.body.data.find((s) => s.id === storyId);
        assert.strictEqual(row.epic_status, 'COMPLETE',
            'the board reads the close through this column');
    });

    test('closing an epic leaves the title, summary and priority alone', async () => {
        const { epicId } = await seed('Preserving');
        const before = await api('GET', `/api/epics/${epicId}`);
        const closed = await api('PUT', `/api/epics/${epicId}`, { status: 'COMPLETE' });
        assert.strictEqual(closed.body.data.title, before.body.data.title);
        assert.strictEqual(closed.body.data.summary, before.body.data.summary);
        assert.strictEqual(closed.body.data.priority, before.body.data.priority);
        assert.strictEqual(closed.body.data.epic_key, before.body.data.epic_key, 'epic_key is immutable');
    });

    test('closing an epic is audited (AD-6 / inv_2)', async () => {
        const { projectId, epicId } = await seed('Auditing');
        await api('PUT', `/api/epics/${epicId}`, { status: 'COMPLETE' });
        const logs = await api('GET', `/api/persona-logs?project_id=${projectId}`);
        assert.strictEqual(logs.status, 200);
        const entry = logs.body.data.find((l) => /status: COMPLETE/.test(l.summary || ''));
        assert.ok(entry, 'the status change must leave a persona_logs row');
    });

    test('a closed epic is no longer counted among [Active Epics]', async () => {
        // /api/skills/:skillName/prompt excluded only the legacy 'COMPLETED'.
        // Leaving it that way would let a COMPLETE epic keep claiming to be
        // active in the master prompt the agents actually read.
        const { projectId, epicId } = await seed('Prompting');
        const before = await fetch(`${base}/api/skills/bmad-dev-story/prompt?projectId=${projectId}`);
        if (before.status === 404) return; // no seeded skill_definitions in this scaffold
        const beforeBody = await before.json();
        const beforeCount = beforeBody.contextSummary.epicsCount;

        await api('PUT', `/api/epics/${epicId}`, { status: 'COMPLETE' });

        const after = await fetch(`${base}/api/skills/bmad-dev-story/prompt?projectId=${projectId}`);
        const afterBody = await after.json();
        assert.strictEqual(afterBody.contextSummary.epicsCount, beforeCount - 1,
            'a COMPLETE epic must drop out of the active-epic context');
    });
});
