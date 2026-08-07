/**
 * STORY-4.1 — the Kanban card is a draggable, self-describing work item.
 *
 * The board already rendered one lane per catalogued status
 * (test/kanban-columns.test.js) and already read the live agent/model off the
 * row (test/kanban-model-selection.test.js). What it did NOT do was let a card
 * be *moved* by anything except the Move-state `<select>`, and it said nothing
 * about which epic a story belongs to or how urgent it is.
 *
 * Three things are asserted here, at the level each one actually lives at:
 *
 *   1. `statusChange` — the single decision every control funnels through.
 *      Drop, `←`, `→` and the select all ask the same question ("what should
 *      this PUT, if anything?"), so it is one pure function and is tested as
 *      one. The no-op answer matters: `PUT /api/stories/:id` fires the runner
 *      on a status change, so re-posting the status a story already has would
 *      launch an agent for a drag that went nowhere.
 *   2. `resolvePriority` — P-level to pill. Epic priority is an INTEGER in
 *      SQLite; the card has to say "High"/"Medium"/"Low", and a story whose
 *      epic was deleted (the LEFT JOIN in GET /api/stories) has no priority at
 *      all and must still render a stable card.
 *   3. The rendered markup — `draggable`, the epic tag, the pill and the
 *      directional buttons, including that they are DISABLED at the ends of the
 *      lane order rather than silently clamping.
 *
 * Plus the projection that feeds 2: `GET /api/stories` must carry the parent
 * epic's priority, or the pill has nothing to read.
 *
 * Harness: the repo has no jsdom / testing-library / vitest and must not gain
 * any, so the real `.jsx` module is loaded through the already-installed Vite
 * runtime (`vite.runnerImport`) and rendered with `react-dom/server`, exactly as
 * test/kanban-columns.test.js does. `renderToStaticMarkup` drops event handlers,
 * so the *behaviour* behind onDrop/onClick is asserted through the pure
 * functions above and the *wiring* through the attributes that do render.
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
const KANBAN_SRC = path.join(ROOT, 'src', 'components', 'KanbanTab.jsx');
const STATUSES_SRC = path.join(ROOT, 'src', 'story-statuses.js');
const PRIORITY_SRC = path.join(ROOT, 'src', 'story-priority.js');
const SERVER_MODULE = path.join(ROOT, 'server', 'index.js');
const CATALOG = require(path.join(ROOT, 'shared', 'story-statuses.json'));

const STATUS_IDS = CATALOG.statuses.map((s) => s.id);
const FIRST_LANE = STATUS_IDS[0];
const LAST_LANE = STATUS_IDS[STATUS_IDS.length - 1];
const LABEL_OF = new Map(CATALOG.statuses.map((s) => [s.id, s.label]));

// The first runnerImport spins up a Vite module runner; give tests room.
const RUNTIME_TIMEOUT = 120000;

// Dedicated port band for this file so it can run alongside the other suites.
const PORT = 3800 + (process.pid % 90);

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
                    'vite.runnerImport is unavailable — this suite cannot render the real Kanban board. ' +
                    'Fix the toolchain; do not downgrade these assertions to source-regex checks.'
                );
            }
            const [kanban, statuses, priority] = await Promise.all([
                vite.runnerImport(moduleId(KANBAN_SRC)),
                vite.runnerImport(moduleId(STATUSES_SRC)),
                vite.runnerImport(moduleId(PRIORITY_SRC)),
            ]);
            if (typeof kanban.module.default !== 'function') {
                throw new Error('KanbanTab.jsx must default-export a component');
            }
            return {
                KanbanTab: kanban.module.default,
                statuses: statuses.module,
                priority: priority.module,
            };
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
            id: `story_${700 + seq}`,
            story_key: `STORY-${700 + seq}`,
            title: 'A card that can be dragged into another lane',
            user_story_text: 'As a vibe coder I want to move work without opening a dropdown',
            acceptance_criteria: 'The card drags, and the arrows move it one lane at a time',
            status: 'BACKLOG',
            assigned_persona: 'sally',
            assigned_agent: 'claude-code',
            assigned_model: 'claude-opus-5',
            epic_key: 'EPIC-4',
            epic_title: 'Interactive Drag-and-Drop Kanban Board & Velocity Tracking',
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

// Each column header carries its label in this span, and the cards for that
// column render between it and the next header — so slicing the markup on the
// headers gives one body per lane, in document order.
const HEADER = /<span class="font-semibold text-xs tracking-wide">([^<]*)<\/span>/g;

function lanes(markup) {
    const marks = [...markup.matchAll(HEADER)];
    return marks.map((mark, i) => ({
        title: mark[1],
        body: markup.slice(mark.index, i + 1 < marks.length ? marks[i + 1].index : markup.length),
    }));
}

function lane(markup, statusId) {
    const title = LABEL_OF.get(statusId);
    const found = lanes(markup).find((l) => l.title === title);
    assert.ok(found, `the board must render a '${title}' lane`);
    return found.body;
}

/**
 * Every `<button …>` in a slice of markup, as `{ label, disabled }`.
 * `renderToStaticMarkup` keeps attributes but drops handlers, so the label is
 * how a control is identified and `disabled` is the assertable half of "this
 * move is not available".
 */
function buttons(scope) {
    return [...scope.matchAll(/<button\b([^>]*)>/g)].map((m) => ({
        label: (m[1].match(/aria-label="([^"]*)"/) || [])[1] || null,
        disabled: /\bdisabled\b/.test(m[1]),
    }));
}

function button(scope, label) {
    const found = buttons(scope).find((b) => b.label === label);
    assert.ok(found, `expected a button labelled '${label}'; found: ${buttons(scope).map((b) => b.label).join(' | ')}`);
    return found;
}

/* ------------------------------------------------------------------ *
 * 1. The transition decision (AC 3 — and the runner it must not trip)
 * ------------------------------------------------------------------ */

describe('statusChange decides what a move should post', () => {
    test('a move into a different lane posts that lane', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { statuses } = await loadRuntime();
        assert.strictEqual(statuses.statusChange('BACKLOG', 'IN_PROGRESS'), 'IN_PROGRESS');
        assert.strictEqual(statuses.statusChange('IN_REVIEW', 'DONE'), 'DONE');
    });

    test('a move into the lane the story is already in posts nothing', { timeout: RUNTIME_TIMEOUT }, async () => {
        // Dropping a card back where it started is the common miss-drag. A PUT
        // here is not merely wasted: server/index.js treats a status write as a
        // transition and can launch the lane's agent for it.
        const { statuses } = await loadRuntime();
        for (const id of STATUS_IDS) {
            assert.strictEqual(statuses.statusChange(id, id), null, `${id} → ${id} must be a no-op`);
        }
    });

    test('the current status is read through the same drift folding as the lanes', { timeout: RUNTIME_TIMEOUT }, async () => {
        // The row may hold `ready-for-dev`; the lane it renders in is
        // READY_FOR_DEV. Dropping it on its own lane must still be a no-op.
        const { statuses } = await loadRuntime();
        assert.strictEqual(statuses.statusChange('ready-for-dev', 'READY_FOR_DEV'), null);
        assert.strictEqual(statuses.statusChange('COMPLETED', 'DONE'), null);
        assert.strictEqual(statuses.statusChange('ready-for-dev', 'IN_PROGRESS'), 'IN_PROGRESS');
    });

    test('a target outside the catalogue posts nothing rather than a 400', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { statuses } = await loadRuntime();
        for (const target of ['WEIRD', '', null, undefined, 7]) {
            assert.strictEqual(statuses.statusChange('BACKLOG', target), null, `${String(target)} is not a lane`);
        }
    });

    test('a row with an unresolvable status still moves, out of the Backlog lane it renders in', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { statuses } = await loadRuntime();
        assert.strictEqual(statuses.statusChange('WEIRD', 'IN_PROGRESS'), 'IN_PROGRESS');
        assert.strictEqual(statuses.statusChange('WEIRD', FIRST_LANE), null, 'it already renders in the first lane');
    });

    test('the arrows and the drop target agree — adjacentStatus feeds statusChange', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { statuses } = await loadRuntime();
        assert.strictEqual(statuses.adjacentStatus(FIRST_LANE, -1), null, 'there is nothing left of the first lane');
        assert.strictEqual(statuses.adjacentStatus(LAST_LANE, 1), null, 'there is nothing right of the last lane');
        for (let i = 0; i < STATUS_IDS.length - 1; i += 1) {
            const here = STATUS_IDS[i];
            const right = statuses.adjacentStatus(here, 1);
            assert.strictEqual(right, STATUS_IDS[i + 1]);
            assert.strictEqual(statuses.statusChange(here, right), right, 'every arrow move must be a real change');
        }
    });
});

/* ------------------------------------------------------------------ *
 * 2. The priority pill (AC 2.3)
 * ------------------------------------------------------------------ */

describe('resolvePriority turns a stored P-level into a card pill', () => {
    test('P1/P2/P3 read as High/Medium/Low', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { priority } = await loadRuntime();
        assert.strictEqual(priority.resolvePriority(1).pill, 'High');
        assert.strictEqual(priority.resolvePriority(2).pill, 'Medium');
        assert.strictEqual(priority.resolvePriority(3).pill, 'Low');
    });

    test('a `<select>` string reads the same as the integer it spells', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { priority } = await loadRuntime();
        assert.strictEqual(priority.resolvePriority('1').pill, 'High');
        assert.strictEqual(priority.resolvePriority('2').pill, 'Medium');
    });

    test('a level past the catalogue is the least urgent one, not a blank pill', { timeout: RUNTIME_TIMEOUT }, async () => {
        // POST /api/epics accepts any integer; the board must still say something.
        const { priority } = await loadRuntime();
        assert.strictEqual(priority.resolvePriority(4).pill, 'Low');
        assert.strictEqual(priority.resolvePriority(99).pill, 'Low');
    });

    test('no priority at all resolves to Unset rather than throwing or vanishing', { timeout: RUNTIME_TIMEOUT }, async () => {
        // GET /api/stories LEFT JOINs epics, so a story whose epic was deleted
        // arrives with epic_priority: null and must still render a whole card.
        const { priority } = await loadRuntime();
        for (const value of [null, undefined, '', 'high', NaN, 0, -1, {}]) {
            assert.strictEqual(priority.resolvePriority(value).pill, 'Unset', `${String(value)} is not a P-level`);
        }
    });

    test('every level carries a tint, so the pill is never unstyled', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { priority } = await loadRuntime();
        for (const value of [1, 2, 3, 99, null]) {
            assert.strictEqual(typeof priority.resolvePriority(value).tone, 'string');
            assert.ok(priority.resolvePriority(value).tone.length > 0);
        }
    });
});

/* ------------------------------------------------------------------ *
 * 3. The rendered card (AC 1, AC 2, AC 3)
 * ------------------------------------------------------------------ */

describe('the Kanban card is draggable and self-describing', () => {
    test('every card is a drag source', { timeout: RUNTIME_TIMEOUT }, async () => {
        const rows = [story({ status: 'BACKLOG' }), story({ status: 'IN_PROGRESS' }), story({ status: 'DONE' })];
        const markup = await renderKanban({ stories: rows });

        const draggables = (markup.match(/draggable="true"/g) || []).length;
        assert.strictEqual(draggables, rows.length, 'AC 3: each rendered card must carry draggable={true}');
    });

    test('each lane is a drop target', { timeout: RUNTIME_TIMEOUT }, async () => {
        // The handlers themselves do not survive renderToStaticMarkup, so the
        // lane advertises its own id — which is both what the drop reads and
        // what makes the target inspectable from the outside.
        const markup = await renderKanban({ stories: [story()] });

        for (const id of STATUS_IDS) {
            assert.ok(
                markup.includes(`data-drop-lane="${id}"`),
                `AC 3: the ${id} column must declare itself a drop target`
            );
        }
    });

    test('the card names its epic', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({ stories: [story({ epic_key: 'EPIC-4' })] });
        const body = lane(markup, 'BACKLOG');

        assert.ok(body.includes('EPIC-4'), 'AC 2.2: the card must carry an epic tag');
    });

    test('a story whose epic is gone still renders a card', { timeout: RUNTIME_TIMEOUT }, async () => {
        // LEFT JOIN: epic_key, epic_title and epic_priority all arrive null.
        const markup = await renderKanban({
            stories: [story({ story_key: 'STORY-ORPHAN', epic_key: null, epic_title: null, epic_priority: null })],
        });
        const body = lane(markup, 'BACKLOG');

        assert.ok(body.includes('STORY-ORPHAN'), 'an epic-less story must not vanish');
        assert.ok(body.includes('No epic'), 'the epic tag must say so rather than render empty');
        assert.ok(body.includes('Unset'), 'the priority pill must say so rather than render empty');
    });

    test('the card shows the priority its epic carries', { timeout: RUNTIME_TIMEOUT }, async () => {
        const high = await renderKanban({ stories: [story({ epic_priority: 1 })] });
        assert.ok(lane(high, 'BACKLOG').includes('High'), 'AC 2.3: a P1 epic makes a High pill');

        const low = await renderKanban({ stories: [story({ epic_priority: 3 })] });
        assert.ok(lane(low, 'BACKLOG').includes('Low'), 'AC 2.3: a P3 epic makes a Low pill');
    });

    test('a story-level priority wins over the epic it inherits from', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({ stories: [story({ priority: 1, epic_priority: 3 })] });
        assert.ok(lane(markup, 'BACKLOG').includes('High'), 'the row\'s own priority is the more specific answer');
    });

    test('the card carries both directional move buttons', { timeout: RUNTIME_TIMEOUT }, async () => {
        const key = 'STORY-ARROWS';
        const markup = await renderKanban({ stories: [story({ story_key: key, status: 'IN_PROGRESS' })] });
        const body = lane(markup, 'IN_PROGRESS');

        const left = button(body, `Move ${key} to ${LABEL_OF.get('READY_FOR_DEV')}`);
        const right = button(body, `Move ${key} to ${LABEL_OF.get('IN_REVIEW')}`);
        assert.strictEqual(left.disabled, false, 'a lane with a neighbour to its left must offer ←');
        assert.strictEqual(right.disabled, false, 'a lane with a neighbour to its right must offer →');
    });

    test('the arrows are disabled at the ends rather than re-posting the current lane', { timeout: RUNTIME_TIMEOUT }, async () => {
        // A no-op PUT is not free: the server reads a status write as a
        // transition, so an enabled-but-pointless arrow could launch an agent.
        const first = await renderKanban({ stories: [story({ story_key: 'STORY-FIRST', status: FIRST_LANE })] });
        assert.strictEqual(
            button(lane(first, FIRST_LANE), 'STORY-FIRST is already in the first lane').disabled,
            true
        );

        const last = await renderKanban({ stories: [story({ story_key: 'STORY-LAST', status: LAST_LANE })] });
        assert.strictEqual(
            button(lane(last, LAST_LANE), 'STORY-LAST is already in the last lane').disabled,
            true
        );
    });

    test('the Move state select still offers every lane', { timeout: RUNTIME_TIMEOUT }, async () => {
        // AC 2.7 asks for arrows *and* the dropdown — the arrows must not have
        // replaced it, and the drawer and agent/model badges must survive too.
        const markup = await renderKanban({ stories: [story({ status: 'IN_PROGRESS' })] });
        const body = lane(markup, 'IN_PROGRESS');

        assert.ok(/<select\b/.test(body), 'the status dropdown must remain');
        for (const id of STATUS_IDS) {
            assert.ok(body.includes(`value="${id}"`), `the dropdown must still offer ${id}`);
        }
        assert.ok(body.includes('claude-code'), 'the agent badge must survive the card rework');
        assert.ok(body.includes('claude-opus-5'), 'the model badge must survive the card rework');
        assert.ok(body.includes('@sally'), 'AC 2.4: the persona badge must survive the card rework');
    });
});

/* ------------------------------------------------------------------ *
 * 4. The projection the pill reads (AC 2.3)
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

describe('GET /api/stories carries the epic priority the pill renders', () => {
    let child;
    let dir;
    let base;

    before(async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-kanban41-'));
        const started = await startServer(dir, PORT);
        child = started.proc;
        base = started.url;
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

    test('the story row projects epic_key, epic_title and epic_priority', async () => {
        const project = await api('POST', '/api/projects', { name: 'Kanban 4.1', vision: 'pills need data' });
        assert.strictEqual(project.status, 201, JSON.stringify(project.body));

        const epic = await api('POST', '/api/epics', {
            project_id: project.body.data.id,
            title: 'Priority carrier',
            summary: 'The epic whose P-level the card renders',
            priority: 1,
        });
        assert.strictEqual(epic.status, 201, JSON.stringify(epic.body));

        const created = await api('POST', '/api/stories', {
            epic_id: epic.body.data.id,
            title: 'Story 4.1 pill source',
            user_story_text: 'As a board I want the priority the epic holds',
            acceptance_criteria: 'epic_priority is projected',
        });
        assert.strictEqual(created.status, 201, JSON.stringify(created.body));

        const list = await api('GET', `/api/stories?project_id=${project.body.data.id}`);
        assert.strictEqual(list.status, 200);
        const row = list.body.data.find((s) => s.id === created.body.data.id);
        assert.ok(row, 'the created story must list');
        assert.strictEqual(row.epic_key, epic.body.data.epic_key, 'the epic tag reads epic_key');
        assert.strictEqual(row.epic_title, 'Priority carrier', 'the epic tag falls back to epic_title');
        assert.strictEqual(row.epic_priority, 1, 'the priority pill has nothing to read without this');
    });
});
