// Runner agent & model catalogue — validation at the HTTP boundary and repair
// of already-stored values.
//
// A retired model id used to survive in SQLite indefinitely and was handed
// verbatim to the agent CLI, which exits 1. Three things are covered here, one
// per layer:
//
//   1. shared/runner-catalog.json itself: the closed set both halves read. Every
//      model already in successful use must stay in it — dropping one would
//      invalidate working configs on the next boot, which is exactly the failure
//      this suite exists to prevent.
//   2. server/model-catalog.js: the { value } | { error } readers, mirroring
//      readStatus in server/index.js:95.
//   3. The two write paths, driven over HTTP against the real server, plus the
//      startup repair driven by scaffolding a throwaway database twice.
//
// workflow_runs is asserted *unchanged* by the repair: it is the audit trail, and
// a failed run must keep the exact model string it was spawned with.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');

const ROOT = path.join(__dirname, '..');
const DB_MODULE = path.join(ROOT, 'server', 'db.js');
const SERVER_MODULE = path.join(ROOT, 'server', 'index.js');
const CATALOG = require(path.join(ROOT, 'shared', 'runner-catalog.json'));
const catalog = require(path.join(ROOT, 'server', 'model-catalog.js'));

// Dedicated port band so this file can run alongside the other suites
const PORT = 4400 + (process.pid % 90);

// The ids the installed CLIs actually accept, pinned rather than derived from
// the catalogue so that dropping one is a test failure rather than a silent
// change of what the dashboard offers.
//
// The Gemini ids are `agy models` verbatim, effort suffix included: the headless
// CLI rejects a bare family name (`gemini-3.6-flash` → `invalid model selection
// ... requires --effort`), which is why the earlier, suffix-less spellings were
// retired outright rather than kept alongside these. `agy` also reports
// claude-sonnet-4-6, claude-opus-4-6-thinking and gpt-oss-120b-medium; those are
// deliberately not catalogued, so they are deliberately not pinned here.
const MODELS_IN_USE = [
    'gemini-3.6-flash-high',
    'gemini-3.6-flash-medium',
    'gemini-3.6-flash-low',
    'gemini-3.5-flash-high',
    'gemini-3.5-flash-medium',
    'gemini-3.5-flash-low',
    'gemini-3.1-pro-high',
    'gemini-3.1-pro-low',
    'claude-opus-5',
];

// The spellings `agy` rejects. They were selectable before the CLI was verified
// against, so a database in the field still holds them and the startup repair
// still has to recognise them as gone.
const RETIRED_MODELS = ['gemini-3.6-flash', 'gemini-3.5-high', 'gemini-3.5-medium', 'gemini-3.5-low'];

// --- helpers -----------------------------------------------------------------

/** The model ids one agent offers, read from the catalogue rather than retyped. */
function modelIdsFor(agentId) {
    return CATALOG.agents.find((a) => a.id === agentId).models.map((m) => m.id);
}

function freshDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-catalog-'));
}

// Runs db.js's module-level initDb() inside `cwd` — one simulated server boot.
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

function startServer(cwd, port) {
    return new Promise(async (resolve, reject) => {
        const proc = spawn(process.execPath, [SERVER_MODULE], {
            cwd,
            // A story status change auto-triggers a real agent CLI; a regression
            // run must never launch one.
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

function stopServer(proc) {
    return new Promise((resolve) => {
        if (!proc || proc.exitCode !== null) return resolve();
        proc.once('exit', resolve);
        proc.kill();
        setTimeout(() => { try { proc.kill('SIGKILL'); } catch (e) {} resolve(); }, 3000).unref();
    });
}

// --- the catalogue file itself -----------------------------------------------

describe('shared/runner-catalog.json is the single source of truth', () => {
    test('declares three agents, each with a default drawn from its own model list', () => {
        assert.ok(Array.isArray(CATALOG.agents), 'agents must be an array');
        assert.deepStrictEqual(
            CATALOG.agents.map((a) => a.id),
            ['antigravity', 'claude-code', 'custom'],
            'the three runner agents, in the order the selects render them'
        );

        for (const agent of CATALOG.agents) {
            assert.ok(agent.label, `${agent.id} must carry a human label`);
            assert.ok(Array.isArray(agent.models) && agent.models.length > 0, `${agent.id} must offer models`);
            const ids = agent.models.map((m) => m.id);
            assert.strictEqual(new Set(ids).size, ids.length, `${agent.id} must not list a model twice`);
            for (const model of agent.models) {
                assert.ok(model.label, `${agent.id}/${model.id} must carry a human label`);
            }
            assert.ok(
                ids.includes(agent.defaultModel),
                `${agent.id}'s default '${agent.defaultModel}' must be one of its own models`
            );
        }

        assert.ok(
            CATALOG.agents.some((a) => a.id === CATALOG.defaultAgent),
            'defaultAgent must name a catalogued agent'
        );
    });

    test('keeps every model already in successful use', () => {
        const known = new Set(CATALOG.agents.flatMap((a) => a.models.map((m) => m.id)));
        for (const id of MODELS_IN_USE) {
            assert.ok(known.has(id), `'${id}' is in use today — dropping it invalidates a working config`);
        }
        assert.strictEqual(
            catalog.defaultModelFor('antigravity'),
            'gemini-3.6-flash-high',
            "the server and DB seed default must stay antigravity's default"
        );
    });

    test('corrects the claude-fable id rather than carrying both spellings', () => {
        const known = new Set(CATALOG.agents.flatMap((a) => a.models.map((m) => m.id)));
        assert.ok(known.has('claude-fable-5'), 'the corrected id must be offered');
        assert.ok(!known.has('claude-fable'), 'the retired spelling must not remain selectable');
    });

    test('drops the effort-less Gemini spellings the agy CLI rejects', () => {
        // Keeping them alongside the suffixed ids would leave a selectable
        // option that fails at spawn time with `requires --effort` — the exact
        // shape of failure the catalogue exists to make impossible.
        const known = new Set(CATALOG.agents.flatMap((a) => a.models.map((m) => m.id)));
        for (const id of RETIRED_MODELS) {
            assert.ok(!known.has(id), `'${id}' is not a model agy accepts and must not be offered`);
        }
    });

    test("custom offers the union of the other agents' models, as its $comment claims", () => {
        // Not decoration: server/model-catalog.js builds MODEL_IDS from every
        // agent's list, and that union is what an agent registered through
        // MYVIBE_RUNNER_<AGENT>_COMMAND is validated against — nothing here can
        // know which models an operator's own binary accepts. So `custom` holding
        // the union is what keeps an env-registered runner able to name any model
        // the product knows, and holding *only* the union is what stops a retired
        // id surviving there for those agents alone. The $comment asserts this;
        // this test is what makes the assertion true tomorrow as well as today.
        const others = CATALOG.agents
            .filter((a) => a.id !== 'custom')
            .flatMap((a) => a.models.map((m) => m.id));

        assert.deepStrictEqual(
            [...modelIdsFor('custom')].sort(),
            [...new Set(others)].sort(),
            "custom's list must be exactly the union of the other agents'"
        );
    });

    test("antigravity's list is exactly the Gemini ids agy reports, and no more", () => {
        // `custom` may hold Claude ids because an operator's own runner might
        // take them; antigravity is launched as `agy`, so its list is a closed
        // transcription of that CLI's Gemini families.
        assert.deepStrictEqual(
            modelIdsFor('antigravity'),
            MODELS_IN_USE.filter((id) => id.startsWith('gemini-')),
            'the drawer, the workflows matrix and the CLI must agree on this list'
        );
        assert.ok(
            !modelIdsFor('antigravity').some((id) => id.startsWith('claude-') || id.startsWith('gpt-')),
            "agy's non-Gemini models are deliberately out of the catalogue"
        );
    });
});

// --- server/model-catalog.js -------------------------------------------------

describe('server/model-catalog.js membership and readers', () => {
    test('isKnownAgent / isKnownModel describe the catalogue, not a guess', () => {
        assert.strictEqual(catalog.isKnownAgent('antigravity'), true);
        assert.strictEqual(catalog.isKnownAgent('claude-code'), true);
        assert.strictEqual(catalog.isKnownAgent('Antigravity'), true, 'agent ids are matched case-insensitively');
        assert.strictEqual(catalog.isKnownAgent('gpt-runner'), false);
        assert.strictEqual(catalog.isKnownAgent('claude'), false, "'claude' was never a runner id");
        assert.strictEqual(catalog.isKnownAgent(null), false);

        assert.strictEqual(catalog.isKnownModel('claude-opus-5'), true);
        assert.strictEqual(catalog.isKnownModel('claude-3-5-sonnet'), false);
        assert.strictEqual(catalog.isKnownModel(42), false);
        assert.strictEqual(
            catalog.isKnownModel('claude-opus-5', 'antigravity'),
            false,
            'passing an agent narrows the check to that agent\'s own list'
        );
        assert.strictEqual(catalog.isKnownModel('claude-opus-5', 'claude-code'), true);
    });

    test('defaultModelFor falls back to the default agent for an unknown one', () => {
        assert.strictEqual(catalog.defaultModelFor('claude-code'), 'claude-opus-5');
        assert.strictEqual(catalog.defaultModelFor('gpt-runner'), catalog.DEFAULT_MODEL);
        assert.strictEqual(catalog.defaultModelFor(undefined), catalog.DEFAULT_MODEL);
    });

    test('the readers return { value } for an omitted field and { error } for an unknown one', () => {
        assert.deepStrictEqual(
            catalog.readRunnerAgent({}, 'assigned_agent', 'claude-code'),
            { value: 'claude-code' },
            'an omitted field preserves the caller\'s fallback verbatim'
        );
        assert.deepStrictEqual(
            catalog.readRunnerModel({ status: 'DONE' }, 'assigned_model', 'gemini-3.5-flash-low'),
            { value: 'gemini-3.5-flash-low' }
        );

        const badAgent = catalog.readRunnerAgent({ runner_agent: 'gpt-runner' }, 'runner_agent');
        assert.strictEqual(badAgent.value, undefined);
        assert.strictEqual(typeof badAgent.error, 'string');
        assert.match(badAgent.error, /antigravity/, 'the message must name the allowed agents');

        const badModel = catalog.readRunnerModel({ assigned_model: 'claude-3-5-sonnet' }, 'assigned_model');
        assert.strictEqual(typeof badModel.error, 'string');
        assert.match(badModel.error, /gemini-3\.6-flash-high/, 'the message must name the allowed models');

        for (const blank of ['', '   ', 42, null]) {
            assert.strictEqual(
                typeof catalog.readRunnerModel({ assigned_model: blank }, 'assigned_model').error,
                'string',
                `a supplied-but-unusable value (${JSON.stringify(blank)}) is a client error, not a silent default`
            );
        }
    });

    test('readRunnerModel narrows to the effective agent, exactly as the dashboard does', () => {
        // The union used to be the whole check, so an antigravity story could
        // store claude-opus-5: the drawer resolved it back to gemini-3.6-flash
        // while the auto-trigger spawned antigravity with --model claude-opus-5.
        const cross = catalog.readRunnerModel({ assigned_model: 'claude-opus-5' }, 'assigned_model', null, 'antigravity');
        assert.strictEqual(cross.value, undefined, 'a model no agent-selected CLI can run must not be stored');
        assert.match(cross.error, /antigravity/, 'the message must name the agent it narrowed to');
        assert.match(cross.error, /gemini-3\.6-flash-high/, "the message must offer that agent's own models");
        assert.ok(!cross.error.includes('claude-fable-5'), "another agent's models must not be offered");

        assert.deepStrictEqual(
            catalog.readRunnerModel({ assigned_model: 'claude-opus-5' }, 'assigned_model', null, 'claude-code'),
            { value: 'claude-opus-5' },
            'the same id is valid for the agent that actually offers it'
        );
        assert.deepStrictEqual(
            catalog.readRunnerModel({ assigned_model: 'gemini-3.5-flash-low' }, 'assigned_model', null, 'antigravity'),
            { value: 'gemini-3.5-flash-low' }
        );

        // An agent registered through MYVIBE_RUNNER_<AGENT>_COMMAND has no
        // catalogued model list, so narrowing there would be a guess about the
        // operator's environment: the union stands in.
        assert.deepStrictEqual(
            catalog.readRunnerModel({ runner_model: 'claude-opus-5' }, 'runner_model', null, 'test-ok'),
            { value: 'claude-opus-5' },
            'an operator-registered runner falls back to the union'
        );
        assert.strictEqual(
            typeof catalog.readRunnerModel({ runner_model: 'claude-3-5-sonnet' }, 'runner_model', null, 'test-ok').error,
            'string',
            'an id in no agent\'s list is still a client mistake'
        );

        // An omitted field never consults the agent at all — the caller's
        // fallback is the stored value and must survive verbatim.
        assert.deepStrictEqual(
            catalog.readRunnerModel({}, 'assigned_model', 'claude-opus-5', 'antigravity'),
            { value: 'claude-opus-5' }
        );
    });
});

// --- catalogue shape guard ---------------------------------------------------

describe('server/model-catalog.js refuses to load a malformed catalogue', () => {
    // The catalogue's own $comment invites humans to edit it, so a hand-edit is
    // an expected event. Before this guard a missing key surfaced as
    // `TypeError: Cannot read properties of undefined` at require() time and
    // bricked both the server and `npx myvibe init` with no hint of the cause.
    // The module is loaded from a throwaway copy of the two files so the real
    // catalogue is never touched.
    function loadWith(catalogJson) {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-badcat-'));
        try {
            fs.mkdirSync(path.join(dir, 'shared'));
            fs.mkdirSync(path.join(dir, 'server'));
            fs.writeFileSync(path.join(dir, 'shared', 'runner-catalog.json'), JSON.stringify(catalogJson));
            fs.copyFileSync(
                path.join(ROOT, 'server', 'model-catalog.js'),
                path.join(dir, 'server', 'model-catalog.js')
            );
            const entry = path.join(dir, 'server', 'model-catalog.js');
            // spawnSync returns only once the child has exited, so the copy can
            // go away immediately afterwards.
            return spawnSync(process.execPath, ['-e', `require(${JSON.stringify(entry)})`], { encoding: 'utf8' });
        } finally {
            try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* best effort */ }
        }
    }

    const good = () => JSON.parse(JSON.stringify(CATALOG));

    test('an unedited copy of the real catalogue still loads', () => {
        const result = loadWith(good());
        assert.strictEqual(result.status, 0, `the real catalogue must load cleanly: ${result.stderr}`);
    });

    for (const [label, mutate] of [
        ['agents is missing', (c) => { delete c.agents; }],
        ['agents is empty', (c) => { c.agents = []; }],
        ['defaultAgent names no agent', (c) => { c.defaultAgent = 'gpt-runner'; }],
        ['an agent offers no models', (c) => { c.agents[0].models = []; }],
        ['a defaultModel is absent from its own list', (c) => { c.agents[0].defaultModel = 'claude-opus-5'; }],
        ['an agent id carries characters argv cannot take', (c) => { c.agents[0].id = 'anti gravity'; }],
        ['a model id carries characters argv cannot take', (c) => { c.agents[0].models[0].id = "gemini'; DROP"; }],
    ]) {
        test(`throws an actionable error when ${label}`, () => {
            const broken = good();
            mutate(broken);
            const result = loadWith(broken);

            assert.notStrictEqual(result.status, 0, 'a malformed catalogue must not load silently');
            assert.match(
                result.stderr,
                /Invalid runner catalogue \(shared\/runner-catalog\.json\)/,
                'the error must name the file a human has to open'
            );
            assert.ok(
                !/Cannot read properties of undefined/.test(result.stderr),
                'the raw TypeError is what this guard exists to replace'
            );
        });
    }
});

// --- HTTP boundary -----------------------------------------------------------

describe('the API rejects agents and models the catalogue does not know', () => {
    let child;
    let dir;
    let base;
    let storyId;

    async function api(method, route, body) {
        const opts = { method };
        if (body !== undefined) {
            opts.headers = { 'Content-Type': 'application/json' };
            opts.body = JSON.stringify(body);
        }
        const res = await fetch(`${base}${route}`, opts);
        return { status: res.status, body: await res.json() };
    }

    async function story() {
        const { body } = await api('GET', '/api/stories');
        return body.data.find((s) => s.id === storyId);
    }

    before(async () => {
        dir = freshDir();

        // Boot once to lay down the schema, then put the *retired* default back
        // on the two runner columns before the server that serves these tests
        // starts. Folded into this block's existing fixture rather than given a
        // server of its own, because every test here already needs a database
        // whose stored values are catalogue-valid, and this only changes how
        // they got that way. That is the state every database in the field is
        // actually in:
        // a column DEFAULT is written when the column is created and never
        // revisited, so a project made before the agy CLI was verified against
        // still has `gemini-3.6-flash` compiled into its DDL. The rows that
        // inherit it are repaired on the next boot; what a write path does with
        // it is the last test in this block.
        scaffold(dir);
        const aged = openDb(dir, {});
        aged.exec('ALTER TABLE stories DROP COLUMN assigned_agent');
        aged.exec('ALTER TABLE stories DROP COLUMN assigned_model');
        aged.exec("ALTER TABLE stories ADD COLUMN assigned_agent TEXT DEFAULT 'antigravity'");
        aged.exec("ALTER TABLE stories ADD COLUMN assigned_model TEXT DEFAULT 'gemini-3.6-flash'");
        aged.close();

        const started = await startServer(dir, PORT);
        child = started.proc;
        base = started.url;

        const { body } = await api('GET', '/api/stories');
        assert.ok(body.data.length > 0, 'the scaffolded database must seed stories');
        storyId = body.data[0].id;
    });

    after(async () => {
        await stopServer(child);
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
    });

    test('PUT /api/stories/:id rejects an unknown model or agent and leaves the row alone', async () => {
        const before = await story();

        for (const payload of [
            { assigned_model: 'claude-3-5-sonnet' },
            { assigned_model: 'gpt-5-codex' },
            { assigned_model: 'claude-fable' },
            { assigned_model: '' },
            { assigned_model: 42 },
            { assigned_agent: 'gpt-runner' },
            { assigned_agent: 'claude' },
            { assigned_agent: 'claude-code', assigned_model: 'claude-3-5-sonnet' },
        ]) {
            const { status, body } = await api('PUT', `/api/stories/${storyId}`, payload);
            assert.strictEqual(status, 400, `payload ${JSON.stringify(payload)} must be rejected`);
            assert.strictEqual(body.ok, false, 'error responses must carry ok:false');
            assert.strictEqual(typeof body.error, 'string', 'error responses must carry a descriptive message');
        }

        const after = await story();
        assert.strictEqual(after.assigned_agent, before.assigned_agent, 'a rejected request must not write the agent');
        assert.strictEqual(after.assigned_model, before.assigned_model, 'a rejected request must not write the model');
    });

    test('the rejection message names the models the caller may choose from', async () => {
        // The story is on antigravity here (the seeded default), so the message
        // offers antigravity's list — the same list the drawer would render for
        // it — rather than every model in the catalogue.
        const { body } = await api('PUT', `/api/stories/${storyId}`, {
            assigned_agent: 'antigravity',
            assigned_model: 'claude-3-5-sonnet',
        });
        for (const id of modelIdsFor('antigravity')) {
            assert.ok(body.error.includes(id), `the message must offer '${id}' as an alternative`);
        }
        assert.ok(!body.error.includes('claude-fable-5'), 'a model antigravity cannot run must not be suggested');
    });

    test('a model belonging to another agent is rejected on every write path', async () => {
        // The union used to be the whole check: an antigravity story accepted
        // claude-opus-5, the drawer then displayed gemini-3.6-flash, and the
        // status auto-trigger spawned antigravity with --model claude-opus-5.
        const before = await story();

        const put = await api('PUT', `/api/stories/${storyId}`, {
            assigned_agent: 'antigravity',
            assigned_model: 'claude-opus-5',
        });
        assert.strictEqual(put.status, 400, 'a cross-family pair must not be storable on a story');
        assert.strictEqual(put.body.ok, false);
        assert.match(put.body.error, /antigravity/, 'the message must name the agent the model was rejected for');

        const cfg = await api('PUT', '/api/workflow-configs', {
            stage: 'IN_PROGRESS',
            workflow_name: 'bmad-dev-story',
            runner_agent: 'antigravity',
            runner_model: 'claude-opus-5',
        });
        assert.strictEqual(cfg.status, 400, 'a cross-family pair must not be storable on a stage config');
        assert.strictEqual(cfg.body.ok, false);

        const run = await api('POST', `/api/stories/${storyId}/run-workflow`, {
            workflow_name: 'bmad-dev-story',
            runner_agent: 'antigravity',
            runner_model: 'claude-opus-5',
        });
        assert.strictEqual(run.status, 400, 'a cross-family pair must never be spawned');
        assert.strictEqual(run.body.ok, false);

        const after = await story();
        assert.strictEqual(after.assigned_agent, before.assigned_agent, 'a rejected request must not write the agent');
        assert.strictEqual(after.assigned_model, before.assigned_model);
    });

    test('the run route narrows to the story\'s own agent when the body names none', async () => {
        // The route deliberately does not validate the agent — an operator can
        // register one through MYVIBE_RUNNER_<AGENT>_COMMAND — but the model is
        // still judged against whichever agent will actually be spawned.
        await api('PUT', `/api/stories/${storyId}`, { assigned_agent: 'antigravity', assigned_model: 'gemini-3.5-flash-low' });

        const { status, body } = await api('POST', `/api/stories/${storyId}/run-workflow`, {
            workflow_name: 'bmad-dev-story',
            runner_model: 'claude-opus-5',
        });
        assert.strictEqual(status, 400, "the story's stored agent is the one the model is checked against");
        assert.strictEqual(body.ok, false);
    });

    test('naming an agent without a model resets the model to that agent\'s default', async () => {
        // Retaining the previous agent's model is the other way a cross-family
        // pair used to form — no invalid id is ever submitted, yet the row ends
        // up holding one the new agent cannot run.
        await api('PUT', `/api/stories/${storyId}`, {
            assigned_agent: 'antigravity',
            assigned_model: 'gemini-3.5-flash-low',
        });

        const { status, body } = await api('PUT', `/api/stories/${storyId}`, { assigned_agent: 'claude-code' });
        assert.strictEqual(status, 200);
        assert.strictEqual(body.data.assigned_agent, 'claude-code');
        assert.strictEqual(
            body.data.assigned_model,
            'claude-opus-5',
            "the model must follow the agent rather than stay behind on the previous one's list"
        );
        assert.strictEqual((await story()).assigned_model, 'claude-opus-5', 'the reset must be readable back');
    });

    test('re-sending the agent a story already has preserves a deliberate non-default model', async () => {
        // The narrower fix — "reset the model whenever assigned_agent is present"
        // — silently wiped a choice the user had made: the drawer submits both
        // selects together, so re-sending the unchanged agent was the normal case
        // and claude-fable-5 kept snapping back to claude-opus-5. What decides it
        // is whether the *resolved* agent can run the stored model, not whether
        // the agent field appeared in the body.
        const seed = await api('PUT', `/api/stories/${storyId}`, {
            assigned_agent: 'claude-code',
            assigned_model: 'claude-fable-5',
        });
        assert.strictEqual(seed.status, 200, 'precondition: the story holds a non-default model for claude-code');
        assert.strictEqual(seed.body.data.assigned_model, 'claude-fable-5');

        const { status, body } = await api('PUT', `/api/stories/${storyId}`, { assigned_agent: 'claude-code' });

        assert.strictEqual(status, 200);
        assert.strictEqual(body.data.assigned_agent, 'claude-code');
        assert.strictEqual(
            body.data.assigned_model,
            'claude-fable-5',
            'an unchanged agent can still run the stored model, so the stored model stands'
        );
        assert.notStrictEqual(body.data.assigned_model, 'claude-opus-5', "the agent's default must not overwrite a deliberate choice");
        assert.strictEqual((await story()).assigned_model, 'claude-fable-5', 'the preserved value must be readable back');
    });

    test('changing the agent drops a model only the previous agent could run', async () => {
        // The mirror of the case above, and the reason the fallback cannot simply
        // be trusted: claude-fable-5 is perfectly catalogued, so a union check
        // would carry it straight across onto antigravity.
        const seed = await api('PUT', `/api/stories/${storyId}`, {
            assigned_agent: 'claude-code',
            assigned_model: 'claude-fable-5',
        });
        assert.strictEqual(seed.status, 200, 'precondition: the story holds a claude-only model');
        assert.strictEqual(seed.body.data.assigned_model, 'claude-fable-5');

        const { status, body } = await api('PUT', `/api/stories/${storyId}`, { assigned_agent: 'antigravity' });

        assert.strictEqual(status, 200);
        assert.strictEqual(body.data.assigned_agent, 'antigravity');
        assert.strictEqual(
            body.data.assigned_model,
            'gemini-3.6-flash-high',
            "the new agent's own default takes over when it cannot run what was stored"
        );
        assert.notStrictEqual(body.data.assigned_model, 'claude-fable-5', 'a claude model must not survive the switch to antigravity');
        assert.strictEqual((await story()).assigned_model, 'gemini-3.6-flash-high', 'the switch must be readable back');
    });

    test('PUT /api/stories/:id accepts a catalogued pair and stores it', async () => {
        const { status, body } = await api('PUT', `/api/stories/${storyId}`, {
            assigned_agent: 'claude-code',
            assigned_model: 'claude-opus-5',
        });

        assert.strictEqual(status, 200);
        assert.strictEqual(body.data.assigned_agent, 'claude-code');
        assert.strictEqual(body.data.assigned_model, 'claude-opus-5');
        assert.strictEqual((await story()).assigned_model, 'claude-opus-5', 'the change must be readable back');
    });

    test('a PUT that omits the runner fields preserves the stored selection', async () => {
        // Established here rather than inherited from the preceding test, so this
        // case still means something under `.only` or a reordered run.
        const seed = await api('PUT', `/api/stories/${storyId}`, {
            assigned_agent: 'claude-code',
            assigned_model: 'claude-fable-5',
        });
        assert.strictEqual(seed.status, 200, 'precondition: the story holds a non-default catalogued pair');
        assert.strictEqual(seed.body.data.assigned_model, 'claude-fable-5');

        const { status, body } = await api('PUT', `/api/stories/${storyId}`, { status: 'IN_PROGRESS' });

        assert.strictEqual(status, 200);
        assert.strictEqual(body.data.status, 'IN_PROGRESS');
        assert.strictEqual(body.data.assigned_agent, 'claude-code', 'an omitted agent must not reset to a default');
        assert.strictEqual(body.data.assigned_model, 'claude-fable-5', 'an omitted model must not reset to a default');
    });

    test('PUT /api/workflow-configs rejects an unknown agent or model and leaves the row alone', async () => {
        const { body: before } = await api('GET', '/api/workflow-configs');
        const beforeRow = before.data.find((c) => c.stage === 'IN_PROGRESS');

        for (const payload of [
            { stage: 'IN_PROGRESS', workflow_name: 'bmad-dev-story', runner_agent: 'gpt-runner' },
            { stage: 'IN_PROGRESS', workflow_name: 'bmad-dev-story', runner_agent: 'claude' },
            { stage: 'IN_PROGRESS', workflow_name: 'bmad-dev-story', runner_model: 'claude-3-5-sonnet' },
            { stage: 'IN_PROGRESS', workflow_name: 'bmad-dev-story', runner_model: '   ' },
        ]) {
            const { status, body } = await api('PUT', '/api/workflow-configs', payload);
            assert.strictEqual(status, 400, `payload ${JSON.stringify(payload)} must be rejected`);
            assert.strictEqual(body.ok, false);
            assert.strictEqual(typeof body.error, 'string');
        }

        const { body: after } = await api('GET', '/api/workflow-configs');
        const afterRow = after.data.find((c) => c.stage === 'IN_PROGRESS');
        assert.strictEqual(afterRow.runner_agent, beforeRow.runner_agent, 'a rejected upsert must not touch the row');
        assert.strictEqual(afterRow.runner_model, beforeRow.runner_model);
        assert.strictEqual(afterRow.workflow_name, beforeRow.workflow_name);
    });

    test('POST /api/stories/:id/run-workflow rejects an unknown model without recording a run', async () => {
        const { body: before } = await api('GET', `/api/stories/${storyId}/workflow-runs`);

        const { status, body } = await api('POST', `/api/stories/${storyId}/run-workflow`, {
            workflow_name: 'bmad-dev-story',
            runner_agent: 'claude-code',
            runner_model: 'claude-3-5-sonnet',
        });
        assert.strictEqual(status, 400, 'a retired model must never reach the agent CLI');
        assert.strictEqual(body.ok, false);
        assert.strictEqual(typeof body.error, 'string');

        const { body: after } = await api('GET', `/api/stories/${storyId}/workflow-runs`);
        assert.strictEqual(after.data.length, before.data.length, 'a rejected run must not leave a workflow_runs row');
    });

    test('POST /api/stories/:id/run-workflow still launches a catalogued model', async () => {
        const { status, body } = await api('POST', `/api/stories/${storyId}/run-workflow`, {
            workflow_name: 'bmad-dev-story',
            runner_agent: 'claude-code',
            runner_model: 'claude-opus-5',
        });

        assert.strictEqual(status, 201);
        assert.strictEqual(body.data.runner_model, 'claude-opus-5', 'the run must carry the model that was asked for');
    });

    test('POST /api/stories supplies the runner columns instead of inheriting a stale DDL default', async () => {
        // Every INSERT INTO stories used to omit these two columns. On the aged
        // schema this block boots against — see the before hook — that meant a
        // story created *today* was born holding `gemini-3.6-flash`, an id the
        // CLI rejects, which only the next boot's repair cleaned up. In between,
        // the row and the drawer disagreed about what Run would spawn: exactly
        // the divergence the catalogue exists to make impossible. The insert has
        // to name the catalogue, because the DDL cannot be made to.
        const { body: epics } = await api('GET', '/api/epics');
        assert.ok(epics.data.length > 0, 'the scaffolded database must seed epics');

        const { status, body } = await api('POST', '/api/stories', {
            epic_id: epics.data[0].id,
            title: 'Born after the catalogue changed',
            user_story_text: 'As a reader I want the stored row and the drawer to agree',
            acceptance_criteria: 'assigned_model names a model agy accepts',
        });

        assert.strictEqual(status, 201);
        assert.strictEqual(body.data.assigned_agent, 'antigravity');
        assert.strictEqual(
            body.data.assigned_model,
            'gemini-3.6-flash-high',
            'the catalogue decides this at insert time, not the DDL written when the file was created'
        );
        assert.notStrictEqual(body.data.assigned_model, 'gemini-3.6-flash', 'the stale column default must not win');
    });

    test('naming an agent in the run body without a model spawns that agent\'s default, not the story\'s model', async () => {
        // This is the route that actually launches a process, so a cross-family
        // pair formed here reaches the CLI verbatim. Overriding the agent for a
        // single run — the drawer's "run with…" — used to pair the chosen agent
        // with whatever model the story had stored, i.e. claude-code --model
        // gemini-3.5-flash-low. The spawn itself is suppressed by MYVIBE_RUNNER_DISABLED,
        // but the workflow_runs row records exactly what would have been spawned.
        const seed = await api('PUT', `/api/stories/${storyId}`, {
            assigned_agent: 'antigravity',
            assigned_model: 'gemini-3.5-flash-low',
        });
        assert.strictEqual(seed.status, 200, 'precondition: the story holds an antigravity-only model');
        assert.strictEqual(seed.body.data.assigned_model, 'gemini-3.5-flash-low');

        const { status, body } = await api('POST', `/api/stories/${storyId}/run-workflow`, {
            workflow_name: 'bmad-dev-story',
            runner_agent: 'claude-code',
        });

        assert.strictEqual(status, 201, 'the body-supplied agent is a legitimate one-off override');
        assert.strictEqual(body.data.runner_agent, 'claude-code', 'the body wins over the story for the agent');
        assert.strictEqual(
            body.data.runner_model,
            'claude-opus-5',
            "an omitted model falls back to the effective agent's default, since it is that agent that gets spawned"
        );
        assert.notStrictEqual(
            body.data.runner_model,
            'gemini-3.5-flash-low',
            'the story\'s model belongs to another agent and must not be carried onto this run'
        );

        // And the audit trail agrees with the response — this is the row the run
        // is reconstructed from.
        const { body: runs } = await api('GET', `/api/stories/${storyId}/workflow-runs`);
        const recorded = runs.data.find((r) => r.id === body.data.id);
        assert.ok(recorded, 'the run must be persisted');
        assert.strictEqual(recorded.runner_agent, 'claude-code');
        assert.strictEqual(recorded.runner_model, 'claude-opus-5', 'the persisted pair must be runnable');
    });
});

// --- startup repair ----------------------------------------------------------

describe('startup repairs stored values the catalogue no longer knows', () => {
    // Snapshot of everything the repair may (and may not) touch.
    function snapshot(dir) {
        const db = openDb(dir);
        try {
            return {
                stories: db.prepare('SELECT id, assigned_agent, assigned_model, updated_at FROM stories ORDER BY id').all(),
                configs: db.prepare('SELECT id, stage, runner_agent, runner_model, updated_at FROM workflow_configs ORDER BY id').all(),
                runs: db.prepare('SELECT id, runner_agent, runner_model, status, updated_at FROM workflow_runs ORDER BY id').all(),
            };
        } finally {
            db.close();
        }
    }

    test('a retired model becomes its agent\'s default, and the second boot writes nothing', (t) => {
        const dir = freshDir();
        t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

        scaffold(dir);

        // Seed the exact damage the bug left behind: a retired model on a valid
        // agent, an agent that no longer exists, a config carrying the 'claude'
        // typo, an unset row, and a failed run in the audit trail.
        const seed = openDb(dir, {});
        const stories = seed.prepare('SELECT id FROM stories ORDER BY id').all().map((r) => r.id);
        assert.ok(stories.length >= 3, 'the scaffolded database must seed several stories');
        seed.prepare('UPDATE stories SET assigned_agent = ?, assigned_model = ? WHERE id = ?')
            .run('antigravity', 'claude-3-5-sonnet', stories[0]);
        seed.prepare('UPDATE stories SET assigned_agent = ?, assigned_model = ? WHERE id = ?')
            .run('gpt-runner', 'claude-opus-5', stories[1]);
        seed.prepare('UPDATE stories SET assigned_agent = NULL, assigned_model = NULL WHERE id = ?')
            .run(stories[2]);
        seed.prepare('UPDATE workflow_configs SET runner_agent = ?, runner_model = ? WHERE stage = ?')
            .run('claude', 'claude-3-5-sonnet', 'IN_REVIEW');
        seed.prepare(`
            INSERT INTO workflow_runs (id, project_id, story_id, workflow_name, runner_agent, runner_model, status, logs)
            VALUES ('run_audit', 'proj_myvibe', ?, 'bmad-dev-story', 'claude-code', 'claude-3-5-sonnet', 'FAILED', 'model not found')
        `).run(stories[0]);
        seed.close();

        // Boot 1 — the repair runs.
        const boot1 = scaffold(dir);
        const first = snapshot(dir);

        const repaired = first.stories.find((s) => s.id === stories[0]);
        assert.strictEqual(repaired.assigned_agent, 'antigravity', 'a valid agent is left alone');
        assert.strictEqual(repaired.assigned_model, 'gemini-3.6-flash-high', "a retired model becomes its agent's default");

        const reagented = first.stories.find((s) => s.id === stories[1]);
        assert.strictEqual(reagented.assigned_agent, 'antigravity', 'an unknown agent becomes the default agent');
        assert.strictEqual(
            reagented.assigned_model,
            'gemini-3.6-flash-high',
            "a model the repaired agent cannot run is repaired too — the pair has to be runnable, not merely catalogued"
        );

        const untouched = first.stories.find((s) => s.id === stories[2]);
        assert.strictEqual(untouched.assigned_agent, null, 'an unset column means "use the default" and stays unset');
        assert.strictEqual(untouched.assigned_model, null);

        const cfg = first.configs.find((c) => c.stage === 'IN_REVIEW');
        assert.strictEqual(cfg.runner_agent, 'antigravity');
        assert.strictEqual(cfg.runner_model, 'gemini-3.6-flash-high');

        // The repair rewrites configuration the user chose, so it must not do so
        // silently: every other mutation in this codebase leaves an audit entry,
        // and this one runs before seeding, so the console is the trace.
        //
        // stderr, not stdout: server/mcp.js requires server/db.js — running this
        // repair — before its JSON-RPC transport exists, and it speaks JSON over
        // stdout, so a plain-text repair line there breaks the handshake that
        // test/mcp-server.test.js pins as "stdout must stay pure JSON-RPC".
        assert.match(boot1.stderr, /stories\./, 'the log must name the table and row it rewrote');
        assert.match(boot1.stderr, /claude-3-5-sonnet/, 'the log must show the value that was replaced');
        assert.match(boot1.stderr, /gemini-3\.6-flash-high/, 'the log must show what replaced it');
        assert.ok(boot1.stderr.includes(stories[0]), 'the log must identify the repaired row');
        assert.ok(
            !/Repaired runner selection/.test(boot1.stdout),
            'a repair announcement on stdout would corrupt the MCP JSON-RPC stream'
        );

        // Boot 2 — idempotent: nothing at all changes, updated_at included.
        const boot2 = scaffold(dir);
        assert.deepStrictEqual(snapshot(dir), first, 'a second boot after a repair must write nothing');
        assert.ok(!/Repaired runner selection/.test(boot2.stdout), 'a no-op boot must not announce repairs');
    });

    test('every retired spelling is repaired to its agent\'s current default', (t) => {
        // RETIRED_MODELS otherwise only drives absence-from-catalogue checks,
        // which prove a field database's rows will be *rejected*, not that they
        // will be *fixed*. These ids are what an installed dashboard is holding
        // right now — gemini-3.6-flash was the seeded default until the agy CLI
        // was verified against — so the boot repair is the whole upgrade path,
        // and it is exercised here end to end rather than assumed.
        const dir = freshDir();
        t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

        scaffold(dir);

        // One dedicated row per retired id rather than reusing the seeded
        // stories, so the case does not quietly stop covering a spelling the day
        // the seed data changes size.
        const seed = openDb(dir, {});
        const projId = seed.prepare('SELECT id FROM projects LIMIT 1').get().id;
        const epicId = seed.prepare('SELECT id FROM epics LIMIT 1').get().id;
        const fixtures = RETIRED_MODELS.map((model, i) => {
            const id = `story_retired_${i}`;
            seed.prepare(`
                INSERT INTO stories (id, project_id, epic_id, story_key, title, user_story_text, acceptance_criteria, status, assigned_persona, assigned_agent, assigned_model)
                VALUES (?, ?, ?, ?, ?, 'n/a', 'n/a', 'BACKLOG', 'amelia', 'antigravity', ?)
            `).run(id, projId, epicId, `STORY-R${i}`, `Row still holding ${model}`, model);
            return { id, model };
        });
        seed.prepare('UPDATE workflow_configs SET runner_agent = ?, runner_model = ? WHERE stage = ?')
            .run('antigravity', 'gemini-3.5-low', 'IN_PROGRESS');
        seed.close();

        const boot = scaffold(dir);
        const first = snapshot(dir);

        for (const { id, model } of fixtures) {
            const row = first.stories.find((s) => s.id === id);
            assert.strictEqual(row.assigned_agent, 'antigravity', `${model} sat on a valid agent, which must survive`);
            assert.strictEqual(
                row.assigned_model,
                'gemini-3.6-flash-high',
                `'${model}' must become antigravity's current default, not stay selectable`
            );
            // stderr, so the repair cannot corrupt server/mcp.js's JSON-RPC stdout.
            assert.ok(boot.stderr.includes(model), `the repair must name the value it replaced ('${model}')`);
        }

        const cfg = first.configs.find((c) => c.stage === 'IN_PROGRESS');
        assert.strictEqual(cfg.runner_model, 'gemini-3.6-flash-high', 'a stage config is repaired on the same pass');

        // "Second boot writes nothing" is the other half of the matrix row, and
        // it is what makes this an upgrade rather than a rewrite on every start.
        const boot2 = scaffold(dir);
        assert.deepStrictEqual(snapshot(dir), first, 'a second boot after a repair must write nothing');
        assert.ok(!/Repaired runner selection/.test(boot2.stdout), 'a no-op boot must not announce repairs');
    });

    test('a model is judged against the repaired row\'s own agent, not the whole catalogue', (t) => {
        const dir = freshDir();
        t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

        scaffold(dir);

        const seed = openDb(dir, {});
        const stories = seed.prepare('SELECT id FROM stories ORDER BY id').all().map((r) => r.id);
        // A retired id on a valid agent: the agent survives, and the replacement
        // is *its* default — not the default agent's, and not the union's.
        seed.prepare('UPDATE stories SET assigned_agent = ?, assigned_model = ? WHERE id = ?')
            .run('claude-code', 'claude-3-5-sonnet', stories[0]);
        // A perfectly catalogued model that belongs to a different agent. The
        // union check waved this through, leaving a pair the drawer rendered as
        // one thing and the runner spawned as another.
        seed.prepare('UPDATE stories SET assigned_agent = ?, assigned_model = ? WHERE id = ?')
            .run('claude-code', 'gemini-3.5-flash-low', stories[1]);
        // Values the catalogue accepts but in a shape no write path produces:
        // the API lowercases agents and trims models.
        seed.prepare('UPDATE workflow_configs SET runner_agent = ?, runner_model = ? WHERE stage = ?')
            .run('  Antigravity ', '  gemini-3.5-flash-low  ', 'BACKLOG');
        seed.close();

        scaffold(dir);
        const first = snapshot(dir);

        const kept = first.stories.find((s) => s.id === stories[0]);
        assert.strictEqual(kept.assigned_agent, 'claude-code', 'a valid agent is never traded for the default one');
        assert.strictEqual(kept.assigned_model, 'claude-opus-5', "the replacement is that agent's own default");

        const narrowed = first.stories.find((s) => s.id === stories[1]);
        assert.strictEqual(narrowed.assigned_agent, 'claude-code');
        assert.strictEqual(
            narrowed.assigned_model,
            'claude-opus-5',
            "a model claude-code does not offer is repaired even though the catalogue knows it"
        );

        const canonical = first.configs.find((c) => c.stage === 'BACKLOG');
        assert.strictEqual(canonical.runner_agent, 'antigravity', 'agent ids are stored lowercased, as the API stores them');
        assert.strictEqual(canonical.runner_model, 'gemini-3.5-flash-low', 'model ids are trimmed but never recased — the CLI takes them verbatim');

        scaffold(dir);
        assert.deepStrictEqual(snapshot(dir), first, 'the canonical form is itself a fixed point');
    });

    test('the workflow_runs audit trail keeps the exact model each run was spawned with', (t) => {
        const dir = freshDir();
        t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

        scaffold(dir);

        const seed = openDb(dir, {});
        const storyId = seed.prepare('SELECT id FROM stories LIMIT 1').get().id;
        seed.prepare(`
            INSERT INTO workflow_runs (id, project_id, story_id, workflow_name, runner_agent, runner_model, status, logs)
            VALUES ('run_failed', 'proj_myvibe', ?, 'bmad-dev-story', 'claude', 'claude-3-5-sonnet', 'FAILED', 'exit 1')
        `).run(storyId);
        seed.close();

        scaffold(dir);
        scaffold(dir);

        const db = openDb(dir);
        const run = db.prepare("SELECT * FROM workflow_runs WHERE id = 'run_failed'").get();
        db.close();

        assert.strictEqual(run.runner_agent, 'claude', 'history records what was spawned, not what is currently valid');
        assert.strictEqual(run.runner_model, 'claude-3-5-sonnet');
        assert.strictEqual(run.status, 'FAILED');
        assert.strictEqual(run.logs, 'exit 1');
    });
});
