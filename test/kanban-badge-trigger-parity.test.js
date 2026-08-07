// STORY-303: the card badge and the lane trigger must name the same pair.
//
// AC #1 (badges on cards) is asserted in test/kanban-model-selection.test.js and
// AC #2 (In Progress runs /bmad-dev-story, In Review runs /bmad-code-review) in
// test/workflow-configs-api.test.js. Both hold, independently. This file asserts
// the seam between them, which neither can see on its own: the pair the badge
// draws must be the pair the lane move actually launches.
//
// It is a seam worth its own file because the two sides resolve a stored id
// through different code. The card reads it through the catalogue
// (src/runner-catalog.js `resolveAgentId` / `resolveModelId`), so a retired or
// mis-cased column renders as the runnable default. The auto-trigger used to
// hand `stories.assigned_agent` to the runner verbatim. Those agree only while
// the column holds something the catalogue knows — and the story PUT does not
// guarantee that: it validates the fields a request *carries*, and a lane move
// carries `{status}` alone, so the stored pair is passed through untouched.
// Seeded invariant inv_2 then tells agents to change state with SQL UPDATE, and
// /api/sql and vibe_execute_sql both honour that without passing through the
// route's validation at all.
//
// The runner is disabled here, which stops a process from being spawned but
// still records the workflow_runs row — so `runner_agent` and `runner_model` on
// that row are exactly what would have been executed.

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
const SERVER_MODULE = path.join(ROOT, 'server', 'index.js');
const CATALOG = require(path.join(ROOT, 'shared', 'runner-catalog.json'));

// 3500-4500 are taken by the other server suites and `npm test` runs every file
// concurrently, so a shared band would EADDRINUSE whenever two pids are
// congruent mod 90.
const PORT = 4600 + (process.pid % 90);

// The first runnerImport spins up a Vite module runner; give it room.
const RUNTIME_TIMEOUT = 120000;

// The catalogue's own answer to "what does a row naming nothing runnable mean?"
// — re-typing these as literals is what the shared JSON exists to prevent.
const DEFAULT_AGENT = CATALOG.defaultAgent;
const DEFAULT_MODEL = CATALOG.agents.find((a) => a.id === DEFAULT_AGENT).defaultModel;

/* ------------------------------------------------------------------ *
 * The badge side: render the real board
 * ------------------------------------------------------------------ */

// Vite module ids are absolute POSIX-style paths. On Windows `path.resolve`
// yields `D:\...`, which becomes `/D:/...`; on POSIX it already starts with a
// slash and must not be doubled.
function moduleId(absPath) {
    const posix = path.resolve(absPath).replace(/\\/g, '/');
    return posix.startsWith('/') ? posix : '/' + posix;
}

let runtimePromise = null;

function loadKanban() {
    if (!runtimePromise) {
        runtimePromise = (async () => {
            const vite = await import('vite');
            if (typeof vite.runnerImport !== 'function') {
                throw new Error(
                    'vite.runnerImport is unavailable — this suite cannot render the real Kanban board. ' +
                    'Fix the toolchain; do not downgrade these assertions to source-regex checks.'
                );
            }
            const kanban = await vite.runnerImport(moduleId(KANBAN_SRC));
            if (typeof kanban.module.default !== 'function') {
                throw new Error('KanbanTab.jsx must default-export a component');
            }
            return kanban.module.default;
        })();
    }
    return runtimePromise;
}

/**
 * The agent and model the closed board badges for `row`.
 *
 * The two card badges are told apart by their tint — purple for the agent,
 * indigo for the model — because that is what distinguishes them on screen. The
 * icon is stripped: it is decoration, and matching around it would tie the
 * assertion to whichever glyph the card happens to wear.
 */
async function badgedPair(row) {
    const KanbanTab = await loadKanban();
    const markup = renderToStaticMarkup(React.createElement(KanbanTab, {
        stories: [row],
        onUpdateStoryStatus: () => {},
        onUpdateStoryAgentModel: () => {},
        onNewStoryClick: () => {},
    }));

    const text = (tint) => {
        const m = markup.match(new RegExp(`<span[^>]*${tint}[^>]*>([\\s\\S]*?)</span>`));
        return m ? m[1].replace(/<svg[\s\S]*?<\/svg>/g, '').trim() : null;
    };
    return { agent: text('bg-purple-950/60'), model: text('bg-indigo-950/60') };
}

/* ------------------------------------------------------------------ *
 * The trigger side: drive a real server
 * ------------------------------------------------------------------ */

function startServer(cwd, port) {
    return new Promise(async (resolve, reject) => {
        const proc = spawn(process.execPath, [SERVER_MODULE], {
            cwd,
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

/* ------------------------------------------------------------------ *
 * Tests
 * ------------------------------------------------------------------ */

describe('STORY-303: a lane move launches the pair the card badges', () => {
    let dir, child, base, storyId, dbPath;

    async function api(method, route, body) {
        const opts = { method };
        if (body !== undefined) {
            opts.headers = { 'Content-Type': 'application/json' };
            opts.body = JSON.stringify(body);
        }
        const res = await fetch(`${base}${route}`, opts);
        return { status: res.status, body: await res.json() };
    }

    const runs = async () => (await api('GET', `/api/stories/${storyId}/workflow-runs`)).body.data;
    const storyRow = async () => (await api('GET', '/api/stories')).body.data.find((s) => s.id === storyId);

    /**
     * Moves the card into `lane` and returns the runs that appeared.
     *
     * `created_at` has second granularity, so two runs a moment apart can tie
     * and "the newest row" becomes whichever the ORDER BY happened to pick.
     * Diffing ids is exact.
     */
    async function runsFromMoveTo(lane) {
        const before = new Set((await runs()).map((r) => r.id));
        const { status } = await api('PUT', `/api/stories/${storyId}`, { status: lane });
        assert.strictEqual(status, 200, `moving the card to ${lane} must succeed`);
        return (await runs()).filter((r) => !before.has(r.id));
    }

    /** Parks the card so the next move is a genuine lane change. */
    const park = () => api('PUT', `/api/stories/${storyId}`, { status: 'BACKLOG' });

    /** Writes a pair straight into SQLite, the way /api/sql and inv_2 do. */
    function driftTo(agent, model) {
        const db = new Database(dbPath);
        try {
            db.prepare('UPDATE stories SET assigned_agent = ?, assigned_model = ? WHERE id = ?').run(agent, model, storyId);
        } finally {
            db.close();
        }
    }

    before(async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-parity-'));
        const started = await startServer(dir, PORT);
        child = started.proc;
        base = started.url;
        dbPath = path.join(dir, '.vibe', 'project.db');

        const { body } = await api('GET', '/api/stories');
        storyId = body.data.find((s) => s.story_key === 'STORY-101').id;
    });

    after(async () => {
        await stopServer(child);
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
    });

    test('a chosen pair reaches the run unchanged', { timeout: RUNTIME_TIMEOUT }, async () => {
        // The baseline: with a pair the catalogue knows, badge and run agree
        // trivially. Without it, the drift assertions below could pass simply
        // because everything collapses to the default.
        await park();
        const { status } = await api('PUT', `/api/stories/${storyId}`, {
            assigned_agent: 'claude-code',
            assigned_model: 'claude-fable-5',
        });
        assert.strictEqual(status, 200);

        const badged = await badgedPair(await storyRow());
        const spawned = await runsFromMoveTo('IN_PROGRESS');

        assert.deepStrictEqual(badged, { agent: 'claude-code', model: 'claude-fable-5' });
        assert.strictEqual(spawned.length, 1, 'exactly one run per lane move');
        assert.strictEqual(spawned[0].runner_agent, badged.agent, 'the run must use the badged agent');
        assert.strictEqual(spawned[0].runner_model, badged.model, 'and the badged model');
    });

    test('an agent id the catalogue has retired runs as the agent the badge shows', { timeout: RUNTIME_TIMEOUT }, async () => {
        // `gemini-cli` is an agent the board never offers. Spawned verbatim it
        // can only fail with RUNNER_UNKNOWN_AGENT — a run recorded under a name
        // the card was simultaneously drawing as `antigravity`.
        await park();
        driftTo('gemini-cli', 'claude-opus-5');

        const badged = await badgedPair(await storyRow());
        const spawned = await runsFromMoveTo('IN_PROGRESS');

        assert.deepStrictEqual(badged, { agent: DEFAULT_AGENT, model: DEFAULT_MODEL }, 'the card resolves through the catalogue');
        assert.strictEqual(spawned.length, 1);
        assert.strictEqual(spawned[0].runner_agent, badged.agent, 'the trigger must resolve it the same way the card does');
        assert.strictEqual(spawned[0].runner_model, badged.model, 'and must not carry the other family\'s model across');
    });

    test('a mis-cased agent runs as its catalogued self, on its own family\'s model', { timeout: RUNTIME_TIMEOUT }, async () => {
        // Agent ids are matched case-insensitively but model ids are passed to
        // the CLI verbatim, so `ANTIGRAVITY` + a Claude model is a pair no single
        // agent can run — the exact cross-family combination the badge refuses to
        // display.
        await park();
        driftTo('ANTIGRAVITY', 'claude-opus-5');

        const badged = await badgedPair(await storyRow());
        const spawned = await runsFromMoveTo('IN_REVIEW');

        assert.deepStrictEqual(badged, { agent: 'antigravity', model: DEFAULT_MODEL });
        assert.strictEqual(spawned.length, 1);
        assert.strictEqual(spawned[0].runner_agent, badged.agent);
        assert.strictEqual(spawned[0].runner_model, badged.model);
    });

    test('a row naming no agent at all still runs the badged default', { timeout: RUNTIME_TIMEOUT }, async () => {
        await park();
        driftTo(null, null);

        const badged = await badgedPair(await storyRow());
        const spawned = await runsFromMoveTo('IN_PROGRESS');

        assert.deepStrictEqual(badged, { agent: DEFAULT_AGENT, model: DEFAULT_MODEL });
        assert.strictEqual(spawned.length, 1);
        assert.strictEqual(spawned[0].runner_agent, badged.agent);
        assert.strictEqual(spawned[0].runner_model, badged.model);
    });
});
