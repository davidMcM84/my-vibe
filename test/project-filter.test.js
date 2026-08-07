/**
 * STORY-705 — filter every surface by the active project.
 *
 * Two halves, both behavioural:
 *
 *   1. SERVER — a real `server/index.js` is spawned against a throwaway
 *      `.vibe/project.db`, two projects are populated through the public API,
 *      and `GET /api/stories?project_id=` is driven over HTTP. Nothing is
 *      stubbed: the COALESCE fallback is proven by nulling a story's own
 *      `project_id` through the SQL console, exactly the shape a row written
 *      before that column existed still has on disk.
 *
 *   2. UI — the real `src/App.jsx` is loaded through the already-installed Vite
 *      runtime (`vite.runnerImport`) and server-rendered with `react-dom/server`.
 *      The repo has no jsdom / testing-library / vitest and must not gain any.
 *      Effects never run during server rendering, so the surfaces are seeded
 *      through App's `initialData` render seam — the same trick `initialLoading`,
 *      `initialSelectedStoryId` and `initialModal` already use elsewhere — and
 *      the assertions are made against real markup, not against source text.
 *
 * A small number of assertions are plain source greps, each tagged
 * `SUPPLEMENTARY:` at its site. They are refactor guards (that the scoped
 * collections are what reach the tabs), not behavioural contracts.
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
const SERVER_MODULE = path.join(ROOT, 'server', 'index.js');
const APP_SRC = path.join(ROOT, 'src', 'App.jsx');

// Dedicated port band for this file so it can run alongside the other suites
const PORT = 3900 + (process.pid % 90);

// The first runnerImport spins up a Vite module runner; give tests room.
const RUNTIME_TIMEOUT = 120000;

const read = (p) => fs.readFileSync(p, 'utf-8');

/* ------------------------------------------------------------------ *
 * Server harness
 * ------------------------------------------------------------------ */

let child;
let dir;
let base;

function startServer(cwd, port) {
    return new Promise(async (resolve, reject) => {
        const proc = spawn(process.execPath, [SERVER_MODULE], {
            cwd,
            // STORY-302: a story status change auto-triggers a real agent CLI.
            // A regression run must never launch one.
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
        setTimeout(() => { try { proc.kill('SIGKILL'); } catch (e) { } resolve(); }, 3000).unref();
    });
}

async function api(method, route, body) {
    const opts = { method };
    if (body !== undefined) {
        opts.headers = { 'Content-Type': 'application/json' };
        opts.body = JSON.stringify(body);
    }
    const res = await fetch(`${base}${route}`, opts);
    const text = await res.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch (e) { parsed = text; }
    return { status: res.status, body: parsed };
}

/**
 * Creates project + sprint + epic + invariant + N stories, returns
 * { projectId, epicId, storyIds }. Every project-owned collection is seeded so
 * the sibling-scoping test can prove each route returns *this* project's rows
 * rather than passing vacuously on an empty table.
 */
async function seedProject(name, titles) {
    const project = await api('POST', '/api/projects', { name });
    assert.strictEqual(project.status, 201, `project '${name}' must be created: ${JSON.stringify(project.body)}`);
    const projectId = project.body.data.id;

    const sprint = await api('POST', '/api/sprints', { project_id: projectId, name: `${name} Sprint` });
    assert.strictEqual(sprint.status, 201, `sprint for '${name}' must be created: ${JSON.stringify(sprint.body)}`);

    const invariant = await api('POST', '/api/invariants', {
        project_id: projectId,
        rule_title: `${name} Invariant`,
        rule_description: `${name} rows never leak into another project`,
    });
    assert.strictEqual(invariant.status, 201, `invariant for '${name}' must be created: ${JSON.stringify(invariant.body)}`);

    const epic = await api('POST', '/api/epics', { project_id: projectId, title: `${name} Epic` });
    assert.strictEqual(epic.status, 201, `epic for '${name}' must be created: ${JSON.stringify(epic.body)}`);
    const epicId = epic.body.data.id;

    const storyIds = [];
    for (const title of titles) {
        const story = await api('POST', '/api/stories', {
            epic_id: epicId,
            title,
            user_story_text: `As a tester, I want ${title}, so that filtering is proven.`,
            acceptance_criteria: 'It is scoped to exactly one project.',
        });
        assert.strictEqual(story.status, 201, `story '${title}' must be created: ${JSON.stringify(story.body)}`);
        storyIds.push(story.body.data.id);
    }
    return { projectId, epicId, storyIds };
}

describe('STORY-705 — GET /api/stories ?project_id= scoping (AC #1, #2)', () => {
    let alpha;
    let beta;

    before(async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-project-filter-'));
        const started = await startServer(dir, PORT);
        child = started.proc;
        base = started.url;
        alpha = await seedProject('Alpha Filter', ['Alpha Story One', 'Alpha Story Two']);
        beta = await seedProject('Beta Filter', ['Beta Story One']);
    });

    after(async () => {
        await stopServer(child);
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { }
    });

    test('an unscoped read still answers the whole table', async () => {
        const all = await api('GET', '/api/stories');
        assert.strictEqual(all.status, 200);
        assert.strictEqual(all.body.ok, true, 'AD-2: the standard { ok, data } envelope');
        const titles = all.body.data.map(s => s.title);
        for (const expected of ['Alpha Story One', 'Alpha Story Two', 'Beta Story One']) {
            assert.ok(titles.includes(expected), `unscoped read must still contain '${expected}'`);
        }
    });

    test('?project_id= returns only that project\'s stories', async () => {
        const scoped = await api('GET', `/api/stories?project_id=${alpha.projectId}`);
        assert.strictEqual(scoped.status, 200);
        assert.strictEqual(scoped.body.ok, true);

        const titles = scoped.body.data.map(s => s.title).sort();
        assert.deepStrictEqual(titles, ['Alpha Story One', 'Alpha Story Two']);
        assert.ok(
            scoped.body.data.every(s => (s.project_id || s.epic_project_id) === alpha.projectId),
            'every returned row must belong to the requested project'
        );

        const other = await api('GET', `/api/stories?project_id=${beta.projectId}`);
        assert.deepStrictEqual(other.body.data.map(s => s.title), ['Beta Story One']);
    });

    test('the scoped row still carries its epic join columns', async () => {
        const scoped = await api('GET', `/api/stories?project_id=${alpha.projectId}`);
        const row = scoped.body.data[0];
        assert.strictEqual(row.epic_title, 'Alpha Filter Epic', 'the epic LEFT JOIN must survive the filter');
        assert.strictEqual(row.epic_project_id, alpha.projectId,
            'epic_project_id must be projected so the client can repeat the same COALESCE');
    });

    test('a legacy row with a NULL project_id is scoped by its parent epic (COALESCE)', async () => {
        // stories.project_id arrived in a later migration; rows written before it
        // are still NULL on disk. Reproduce that shape exactly rather than
        // asserting the SQL text says COALESCE.
        const nulled = await api('POST', '/api/sql/execute', {
            sql: `UPDATE stories SET project_id = NULL WHERE id = '${alpha.storyIds[0]}'`,
        });
        assert.strictEqual(nulled.status, 200, `the SQL console must accept the update: ${JSON.stringify(nulled.body)}`);

        const scoped = await api('GET', `/api/stories?project_id=${alpha.projectId}`);
        const titles = scoped.body.data.map(s => s.title).sort();
        assert.deepStrictEqual(titles, ['Alpha Story One', 'Alpha Story Two'],
            'a NULL project_id must fall back to the parent epic, not drop the story');

        const orphaned = scoped.body.data.find(s => s.title === 'Alpha Story One');
        assert.strictEqual(orphaned.project_id, null, 'the row really is the legacy shape');

        const otherProject = await api('GET', `/api/stories?project_id=${beta.projectId}`);
        assert.ok(
            !otherProject.body.data.some(s => s.title === 'Alpha Story One'),
            'the inherited project must not leak the story into a sibling project'
        );

        // restore for any later test
        await api('POST', '/api/sql/execute', {
            sql: `UPDATE stories SET project_id = '${alpha.projectId}' WHERE id = '${alpha.storyIds[0]}'`,
        });
    });

    test('an unknown project answers an empty list, not the whole table', async () => {
        const ghost = await api('GET', '/api/stories?project_id=proj_nonexistent');
        assert.strictEqual(ghost.status, 200);
        assert.strictEqual(ghost.body.ok, true);
        assert.deepStrictEqual(ghost.body.data, []);
    });

    test('a blank ?project_id= means "no filter", a repeated one is a 400', async () => {
        const blank = await api('GET', '/api/stories?project_id=');
        assert.strictEqual(blank.status, 200);
        assert.ok(blank.body.data.length >= 3, 'a blank value must not silently hide every story');

        const repeated = await api('GET', '/api/stories?project_id=a&project_id=b');
        assert.strictEqual(repeated.status, 400, 'answering one of two conflicting values would answer the wrong question');
        assert.strictEqual(repeated.body.ok, false);
    });

    test('the sibling collections scope by the same parameter (AC #3)', async () => {
        for (const route of ['/api/epics', '/api/sprints', '/api/invariants', '/api/persona-logs']) {
            const scoped = await api('GET', `${route}?project_id=${alpha.projectId}`);
            assert.strictEqual(scoped.status, 200, `${route} must accept ?project_id=`);
            assert.strictEqual(scoped.body.ok, true, `${route} must answer the standard envelope`);
            assert.ok(
                scoped.body.data.every(r => r.project_id === alpha.projectId),
                `${route} must return only rows owned by the requested project`
            );
            assert.ok(
                scoped.body.data.length > 0 || route === '/api/sprints',
                `${route} should have seeded rows for the project`
            );
        }
    });

    test('the persona feed is scoped in SQLite, not in a page of another project\'s rows', async () => {
        // /api/persona-logs answers a bounded page (50 rows). Beta was seeded
        // last and its trail is short, so a client-side filter of an unscoped
        // page is exactly what would show it as empty once the feed fills.
        const scoped = await api('GET', `/api/persona-logs?project_id=${beta.projectId}&limit=50`);
        assert.strictEqual(scoped.status, 200);
        assert.ok(scoped.body.data.length > 0, 'the quiet project must still have its own audit trail');
        assert.ok(
            scoped.body.data.every(l => l.project_id === beta.projectId),
            'AD-6: the scoped trail must contain no other project\'s entries'
        );
    });
});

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
                    'vite.runnerImport is unavailable — the project-filter suite cannot render real ' +
                    'components. Fix the toolchain; do not downgrade these assertions to source-regex checks.'
                );
            }
            const app = await vite.runnerImport(moduleId(APP_SRC));
            const required = ['default', 'storyProjectId', 'filterByProject', 'scopeDashboardData',
                'scopedUrl', 'SCOPED_ENDPOINTS'];
            for (const name of required) {
                if (app.module[name] === undefined) throw new Error(`App.jsx must export ${name}`);
            }
            return { App: app.module.default, appModule: app.module };
        })();
    }
    return runtimePromise;
}

/* ------------------------------------------------------------------ *
 * Fixtures — two projects whose rows must never be shown together
 * ------------------------------------------------------------------ */

const PROJECTS = [
    { id: 'proj_myvibe', name: 'MyVibe Framework', status: 'ACTIVE' },
    { id: 'proj_other', name: 'Header Test App', status: 'ACTIVE' },
];

const STORIES = [
    { id: 's1', story_key: 'STORY-100', title: 'Mine Alpha', status: 'BACKLOG', project_id: 'proj_myvibe', epic_id: 'e1', epic_project_id: 'proj_myvibe' },
    { id: 's2', story_key: 'STORY-101', title: 'Mine Beta', status: 'IN_PROGRESS', project_id: 'proj_myvibe', epic_id: 'e1', epic_project_id: 'proj_myvibe' },
    // Legacy shape: no own project_id, inherits the epic's.
    { id: 's3', story_key: 'STORY-102', title: 'Mine Legacy', status: 'DONE', project_id: null, epic_id: 'e1', epic_project_id: 'proj_myvibe' },
    { id: 's4', story_key: 'STORY-900', title: 'Theirs Gamma', status: 'BACKLOG', project_id: 'proj_other', epic_id: 'e2', epic_project_id: 'proj_other' },
    { id: 's5', story_key: 'STORY-901', title: 'Theirs Delta', status: 'DONE', project_id: 'proj_other', epic_id: 'e2', epic_project_id: 'proj_other' },
];

const EPICS = [
    { id: 'e1', epic_key: 'EPIC-1', title: 'Mine Epic', project_id: 'proj_myvibe', status: 'IN_PROGRESS' },
    { id: 'e2', epic_key: 'EPIC-9', title: 'Theirs Epic', project_id: 'proj_other', status: 'IN_PROGRESS' },
];

const SPRINTS = [
    { id: 'sp1', name: 'Mine Sprint', project_id: 'proj_myvibe', status: 'ACTIVE' },
    { id: 'sp2', name: 'Theirs Sprint', project_id: 'proj_other', status: 'ACTIVE' },
];

const INVARIANTS = [
    { id: 'i1', project_id: 'proj_myvibe', category: 'DATA', rule_title: 'Mine Invariant', rule_description: 'Mine only', rationale: '' },
    { id: 'i2', project_id: 'proj_other', category: 'DATA', rule_title: 'Theirs Invariant', rule_description: 'Theirs only', rationale: '' },
];

const LOGS = [
    { id: 'l1', project_id: 'proj_myvibe', persona_name: 'amelia', action_type: 'DEV', summary: 'Mine Log Entry', timestamp: '2026-08-06 10:00:00' },
    { id: 'l2', project_id: 'proj_other', persona_name: 'winston', action_type: 'ARCH_DESIGN', summary: 'Theirs Log Entry', timestamp: '2026-08-06 11:00:00' },
];

function dashboardData(overrides = {}) {
    return Object.assign({
        projects: PROJECTS,
        currentProjectId: 'proj_myvibe',
        sprints: SPRINTS,
        epics: EPICS,
        stories: STORIES,
        invariants: INVARIANTS,
        logs: LOGS,
    }, overrides);
}

function renderApp(initialData) {
    return loadRuntime().then(({ App }) =>
        renderToStaticMarkup(React.createElement(App, { initialLoading: false, initialData }))
    );
}

/* ------------------------------------------------------------------ *
 * Pure scoping helpers
 * ------------------------------------------------------------------ */

describe('STORY-705 — project scoping helpers', () => {
    test('storyProjectId repeats the server\'s COALESCE(s.project_id, e.project_id)', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { storyProjectId } = (await loadRuntime()).appModule;

        assert.strictEqual(storyProjectId({ project_id: 'p1', epic_project_id: 'p2' }), 'p1',
            'the story\'s own project wins');
        assert.strictEqual(storyProjectId({ project_id: null, epic_project_id: 'p2' }), 'p2',
            'a legacy NULL falls back to the parent epic');
        assert.strictEqual(storyProjectId({ project_id: '   ', epic_project_id: 'p2' }), 'p2',
            'blank is not an owner');
        assert.strictEqual(storyProjectId({ project_id: null, epic_project_id: null }), '',
            'a story owned by nobody belongs to no project');
        for (const bad of [null, undefined, 'nope', 7, []]) {
            assert.strictEqual(storyProjectId(bad), '', 'a malformed row must not throw');
        }
    });

    test('filterByProject keeps only the active project\'s rows', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { filterByProject } = (await loadRuntime()).appModule;

        assert.deepStrictEqual(filterByProject(EPICS, 'proj_myvibe').map(e => e.title), ['Mine Epic']);
        assert.deepStrictEqual(filterByProject(INVARIANTS, 'proj_other').map(i => i.rule_title), ['Theirs Invariant']);
        assert.deepStrictEqual(filterByProject(LOGS, 'proj_myvibe').map(l => l.summary), ['Mine Log Entry']);
        assert.deepStrictEqual(filterByProject(EPICS, 'proj_ghost'), [],
            'a project with no rows shows nothing, not everything');
    });

    test('filterByProject with no active project answers everything, like the API does', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { filterByProject } = (await loadRuntime()).appModule;
        for (const blank of ['', '   ', null, undefined, 42]) {
            assert.strictEqual(filterByProject(EPICS, blank).length, EPICS.length,
                'an omitted filter must mirror an omitted ?project_id=');
        }
        for (const bad of [null, undefined, 'nope', {}]) {
            assert.deepStrictEqual(filterByProject(bad, 'proj_myvibe'), [], 'a malformed collection must not throw');
        }
    });

    test('scopeDashboardData scopes every collection at once (AC #1, #3)', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { scopeDashboardData } = (await loadRuntime()).appModule;

        const mine = scopeDashboardData({ sprints: SPRINTS, epics: EPICS, stories: STORIES, invariants: INVARIANTS, logs: LOGS }, 'proj_myvibe');
        assert.deepStrictEqual(mine.stories.map(s => s.title), ['Mine Alpha', 'Mine Beta', 'Mine Legacy'],
            'the legacy NULL-project row belongs to MyVibe and must stay on the board');
        assert.deepStrictEqual(mine.epics.map(e => e.title), ['Mine Epic']);
        assert.deepStrictEqual(mine.sprints.map(s => s.name), ['Mine Sprint']);
        assert.deepStrictEqual(mine.invariants.map(i => i.rule_title), ['Mine Invariant']);
        assert.deepStrictEqual(mine.logs.map(l => l.summary), ['Mine Log Entry']);

        const theirs = scopeDashboardData({ sprints: SPRINTS, epics: EPICS, stories: STORIES, invariants: INVARIANTS, logs: LOGS }, 'proj_other');
        assert.deepStrictEqual(theirs.stories.map(s => s.title), ['Theirs Gamma', 'Theirs Delta']);

        const empty = scopeDashboardData(null, 'proj_myvibe');
        for (const key of ['sprints', 'epics', 'stories', 'invariants', 'logs']) {
            assert.deepStrictEqual(empty[key], [], `${key} must always be an array`);
        }
    });

    test('scopedUrl appends the encoded parameter and omits it when nothing is selected', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { scopedUrl, SCOPED_ENDPOINTS } = (await loadRuntime()).appModule;

        assert.strictEqual(scopedUrl('/api/stories', 'proj_myvibe'), '/api/stories?project_id=proj_myvibe');
        assert.strictEqual(scopedUrl('/api/stories', 'a b&c'), `/api/stories?project_id=${encodeURIComponent('a b&c')}`,
            'an id is encoded, so it cannot smuggle a second parameter');
        for (const blank of ['', '  ', null, undefined, 9]) {
            assert.strictEqual(scopedUrl('/api/stories', blank), '/api/stories',
                'no selection must read exactly like the pre-STORY-705 request');
        }

        assert.deepStrictEqual(SCOPED_ENDPOINTS,
            ['/api/sprints', '/api/epics', '/api/stories', '/api/invariants', '/api/persona-logs'],
            'every project-owned collection is re-read scoped; /api/projects deliberately is not');
    });
});

/* ------------------------------------------------------------------ *
 * Rendered surfaces
 * ------------------------------------------------------------------ */

describe('STORY-705 — every surface renders only the active project (AC #1, #2, #3)', () => {
    test('the Kanban board shows only the active project\'s cards', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderApp(dashboardData({ activeTab: 'kanban' }));

        for (const mine of ['Mine Alpha', 'Mine Beta', 'Mine Legacy']) {
            assert.ok(html.includes(mine), `the board must render '${mine}'`);
        }
        for (const theirs of ['Theirs Gamma', 'Theirs Delta']) {
            assert.ok(!html.includes(theirs), `'${theirs}' belongs to another project and must not be on the board`);
        }
    });

    test('switching the active project switches the board (AC #1)', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderApp(dashboardData({ activeTab: 'kanban', currentProjectId: 'proj_other' }));

        for (const theirs of ['Theirs Gamma', 'Theirs Delta']) {
            assert.ok(html.includes(theirs), `selecting the other project must reveal '${theirs}'`);
        }
        for (const mine of ['Mine Alpha', 'Mine Beta', 'Mine Legacy']) {
            assert.ok(!html.includes(mine), `'${mine}' must disappear once another project is selected`);
        }
    });

    test('the Overview metrics count only the active project', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderApp(dashboardData({ activeTab: 'overview' }));

        assert.ok(html.includes('Mine Epic'), 'the active project\'s epic progress must render');
        assert.ok(!html.includes('Theirs Epic'), 'another project\'s epic must not appear in the progress list');
        assert.ok(html.includes('Mine Sprint'), 'the active sprint must be the active project\'s');
        assert.ok(!html.includes('Theirs Sprint'));
        assert.ok(!html.includes('Theirs Log Entry'), 'the activity feed must be scoped too');
    });

    test('the Epics, Invariants and Persona Log surfaces are scoped (AC #3)', { timeout: RUNTIME_TIMEOUT }, async () => {
        const epicsHtml = await renderApp(dashboardData({ activeTab: 'epics' }));
        assert.ok(epicsHtml.includes('Mine Epic') && epicsHtml.includes('Mine Alpha'));
        assert.ok(!epicsHtml.includes('Theirs Epic'), 'another project\'s epic must not be listed');
        assert.ok(!epicsHtml.includes('Theirs Gamma'), 'another project\'s story must not be listed');

        const invHtml = await renderApp(dashboardData({ activeTab: 'invariants' }));
        assert.ok(invHtml.includes('Mine Invariant'));
        assert.ok(!invHtml.includes('Theirs Invariant'));

        const logsHtml = await renderApp(dashboardData({ activeTab: 'logs' }));
        assert.ok(logsHtml.includes('Mine Log Entry'));
        assert.ok(!logsHtml.includes('Theirs Log Entry'));
    });

    test('the project switcher itself still lists every project', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderApp(dashboardData({ activeTab: 'kanban' }));

        assert.ok(html.includes('MyVibe Framework'), 'the active project must be selectable');
        assert.ok(html.includes('Header Test App'),
            'filtering the surfaces must never filter the switcher — that would strand the user on one project');
        assert.ok(/<select[^>]*id="header-project-select"/.test(html), 'the header switcher must still render');
    });

    test('with no project selected every surface still renders the whole table', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderApp(dashboardData({ activeTab: 'kanban', currentProjectId: '' }));
        for (const title of ['Mine Alpha', 'Theirs Gamma']) {
            assert.ok(html.includes(title), 'an unresolved selection must not blank the dashboard');
        }
    });

    test('the seam is inert in production — App still renders with no initialData', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { App } = await loadRuntime();
        for (const seam of [undefined, null, 'nonsense', 42, []]) {
            const html = renderToStaticMarkup(React.createElement(App, { initialLoading: false, initialData: seam }));
            assert.ok(html.includes('surface-panel'), 'the shell must render regardless of the seam value');
        }
        const busy = renderToStaticMarkup(React.createElement(App, {}));
        assert.ok(/role="status"/.test(busy), 'the default (no props) render is still the loading shell');
    });
});

describe('STORY-705 — App wiring', () => {
    test('every project-scoped collection reaching a tab is the scoped one', () => {
        const src = read(APP_SRC);

        // SUPPLEMENTARY: refactor guard. The rendered assertions above are the
        // contract; this pins that no surface is handed the raw state array
        // again, which renders identically for a single-project database.
        for (const prop of ['stories', 'epics', 'sprints', 'invariants', 'logs']) {
            assert.ok(
                new RegExp(`${prop}=\\{scoped\\.${prop}\\}`).test(src),
                `the tabs must receive scoped.${prop}, not the unscoped state array`
            );
        }
        assert.ok(/projects=\{projects\}/.test(src), 'the switcher keeps the full project list');
    });

    test('the dropdown handler re-reads the scoped collections from SQLite', () => {
        const src = read(APP_SRC);

        // SUPPLEMENTARY: refactor guard for the half of AC #1 that server
        // rendering cannot reach — the onChange closure. `loadScopedData` is
        // what makes the persona feed's bounded page honest after a switch.
        assert.ok(/onSelectProject=\{handleSelectProject\}/.test(src), 'the header must call the scoping handler');
        assert.ok(/const handleSelectProject[\s\S]{0,400}loadScopedData\(/.test(src),
            'selecting a project must re-read the project-scoped collections');
        assert.ok(/scopedUrl\(/.test(src), 'the re-read must go out with ?project_id=');
    });
});
