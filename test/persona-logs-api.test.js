const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SERVER_MODULE = path.join(__dirname, '..', 'server', 'index.js');
// Dedicated port band for this file so it can run alongside the other suites
const PORT = 3800 + (process.pid % 90);

let child;
let dir;
let base;

// --- helpers -----------------------------------------------------------------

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

async function api(method, route, body) {
    const opts = { method };
    if (body !== undefined) {
        opts.headers = { 'Content-Type': 'application/json' };
        opts.body = JSON.stringify(body);
    }
    const res = await fetch(`${base}${route}`, opts);
    const json = await res.json();
    return { status: res.status, body: json };
}

// Best-of-N sampling: NFR-2 targets steady-state latency, not JIT/TCP warm-up
async function bestOfMs(fn, samples = 5) {
    await fn(0); // warm-up
    let best = Infinity;
    for (let i = 1; i <= samples; i++) {
        const start = process.hrtime.bigint();
        await fn(i);
        const elapsed = Number(process.hrtime.bigint() - start) / 1e6;
        if (elapsed < best) best = elapsed;
    }
    return best;
}

// Reads persona_logs straight out of SQLite. CURRENT_TIMESTAMP only has 1s
// resolution, so precise per-project assertions cannot rely on the capped,
// timestamp-ordered /api/persona-logs listing.
async function sqlRows(sql) {
    const { status, body } = await api('POST', '/api/sql/execute', { sql });
    assert.strictEqual(status, 200, `query failed: ${JSON.stringify(body)}`);
    return body.data.rows;
}

async function projectLogs(projectId) {
    return sqlRows(`SELECT * FROM persona_logs WHERE project_id = '${projectId}' ORDER BY rowid ASC`);
}

// Creates a throwaway project and returns its id
async function makeProject(label) {
    const proj = await api('POST', '/api/projects', { name: `${label} Project` });
    assert.strictEqual(proj.status, 201, `project creation failed: ${JSON.stringify(proj.body)}`);
    return proj.body.data.id;
}

// Creates a project + sprint + epic + story + task chain and returns their ids
async function makeChain(label) {
    const projectId = await makeProject(label);

    const epic = await api('POST', '/api/epics', { project_id: projectId, title: `${label} Epic` });
    assert.strictEqual(epic.status, 201, `epic creation failed: ${JSON.stringify(epic.body)}`);

    const story = await api('POST', '/api/stories', {
        epic_id: epic.body.data.id,
        title: `${label} Story`,
        user_story_text: `As a tester I want ${label} so that audit trails are verifiable`,
        acceptance_criteria: 'An audit record is written',
    });
    assert.strictEqual(story.status, 201, `story creation failed: ${JSON.stringify(story.body)}`);

    const task = await api('POST', '/api/tasks', {
        story_id: story.body.data.id,
        description: `${label} Task`,
    });
    assert.strictEqual(task.status, 201, `task creation failed: ${JSON.stringify(task.body)}`);

    return {
        projectId,
        epicId: epic.body.data.id,
        storyId: story.body.data.id,
        taskId: task.body.data.id,
    };
}

const REQUIRED_LOG_COLUMNS = [
    'id', 'project_id', 'persona_name', 'action_type',
    'summary', 'sql_statements_executed', 'timestamp',
];

function assertCompleteLogRow(entry, context) {
    for (const column of REQUIRED_LOG_COLUMNS) {
        assert.ok(
            Object.prototype.hasOwnProperty.call(entry, column),
            `AC #1: ${context} audit row is missing the '${column}' column`
        );
    }
    assert.ok(entry.id, `AC #1: ${context} audit row must carry an id`);
    assert.ok(entry.project_id, `AC #1: ${context} audit row must be scoped to a project`);
    assert.ok(entry.persona_name, `AC #1: ${context} audit row must name the acting persona`);
    assert.ok(entry.action_type, `AC #1: ${context} audit row must carry an action_type`);
    assert.ok(entry.summary, `AC #1: ${context} audit row must carry a summary`);
    assert.ok(entry.sql_statements_executed, `AC #1: ${context} audit row must capture the executed SQL`);
    assert.ok(entry.timestamp, `AC #1: ${context} audit row must be timestamped`);
}

// --- lifecycle ---------------------------------------------------------------

before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-persona-logs-'));
    const started = await startServer(dir, PORT);
    child = started.proc;
    base = started.url;
});

after(async () => {
    await stopServer(child);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
});

// --- MANDATORY AUDIT TRAIL COVERAGE (AC #1, #2) ------------------------------

describe('Mandatory persona audit trail across mutation endpoints (AC #1)', () => {
    test('every entity mutation endpoint appends exactly one complete persona_logs row', async () => {
        const { projectId, epicId, storyId, taskId } = await makeChain('Audit Coverage');

        // The chain above already exercised project / epic / story / task creation
        const afterChain = await projectLogs(projectId);
        const kinds = afterChain.map(l => l.summary);
        assert.ok(kinds.some(s => /Created project/i.test(s)), 'AC #1: POST /api/projects must be audited');
        assert.ok(kinds.some(s => /Created Epic/i.test(s)), 'AC #1: POST /api/epics must be audited');
        assert.ok(kinds.some(s => /Created User Story/i.test(s)), 'AC #1: POST /api/stories must be audited');
        assert.ok(kinds.some(s => /Created task/i.test(s)), 'AC #1: POST /api/tasks must be audited');
        for (const entry of afterChain) assertCompleteLogRow(entry, 'entity creation');

        // Remaining mutation endpoints, each expected to add exactly one row
        const mutations = [
            ['PUT', `/api/projects/${projectId}`, { name: 'Audit Coverage Renamed' }, 200],
            ['POST', '/api/sprints', { project_id: projectId, name: 'Audit Sprint' }, 201],
            ['PUT', `/api/epics/${epicId}`, { title: 'Audit Coverage Epic v2' }, 200],
            ['PUT', `/api/stories/${storyId}`, { status: 'IN_PROGRESS' }, 200],
            ['PUT', `/api/tasks/${taskId}`, { status: 'COMPLETED' }, 200],
            ['POST', '/api/invariants', {
                project_id: projectId,
                rule_title: 'Audited Coverage Rule',
                rule_description: 'Every mutation leaves a trail',
            }, 201],
        ];

        for (const [method, route, payload, expected] of mutations) {
            const before = (await projectLogs(projectId)).length;
            const { status, body } = await api(method, route, payload);
            assert.strictEqual(status, expected, `${method} ${route} failed: ${JSON.stringify(body)}`);

            const after = await projectLogs(projectId);
            assert.strictEqual(
                after.length - before, 1,
                `AC #1: ${method} ${route} must append exactly one persona_logs record`
            );
            assertCompleteLogRow(after[after.length - 1], `${method} ${route}`);
        }

        // A sprint update is audited against the sprint's project too
        const sprintId = (await api('GET', `/api/sprints?project_id=${projectId}`)).body.data[0].id;
        const beforeSprintUpdate = (await projectLogs(projectId)).length;
        const updated = await api('PUT', `/api/sprints/${sprintId}`, { status: 'COMPLETED' });
        assert.strictEqual(updated.status, 200, `sprint update failed: ${JSON.stringify(updated.body)}`);
        const afterSprintUpdate = await projectLogs(projectId);
        assert.strictEqual(
            afterSprintUpdate.length - beforeSprintUpdate, 1,
            'AC #1: PUT /api/sprints/:id must append exactly one persona_logs record'
        );
        assertCompleteLogRow(afterSprintUpdate[afterSprintUpdate.length - 1], 'PUT /api/sprints/:id');
    });

    test('POST /api/projects/init appends an atomic persona_logs audit row (AC #1, #2)', async () => {
        const initRes = await api('POST', '/api/projects/init', { name: 'Init Audit Project', vision: 'Audited init' });
        assert.strictEqual(initRes.status, 201, `init failed: ${JSON.stringify(initRes.body)}`);
        const projectId = initRes.body.project.id;

        const logs = await projectLogs(projectId);
        assert.strictEqual(logs.length, 1, 'AC #1: POST /api/projects/init must append exactly one audit record');
        assertCompleteLogRow(logs[0], 'POST /api/projects/init');
        assert.match(logs[0].summary, /Initialized new project/i, 'audit summary must match scaffold initialization');
    });

    test('raw SQL mutations through /api/sql are audited (AC #1)', async () => {
        const projectId = await makeProject('Raw SQL Audit');
        const before = (await sqlRows(
            `SELECT * FROM persona_logs WHERE persona_name = 'sql_console'`
        )).length;

        const mutation = await api('POST', '/api/sql', {
            sql: `INSERT INTO architecture_invariants (id, project_id, category, rule_title, rule_description)
                  VALUES ('inv_audit_raw', '${projectId}', 'AI_PROTOCOL', 'Raw SQL Rule', 'Inserted through /api/sql')`,
        });
        assert.strictEqual(mutation.status, 200, `mutation failed: ${JSON.stringify(mutation.body)}`);

        const after = await sqlRows(
            `SELECT * FROM persona_logs WHERE persona_name = 'sql_console' ORDER BY rowid ASC`
        );
        assert.strictEqual(after.length - before, 1, 'AC #1: a raw SQL mutation must append exactly one audit record');
        const entry = after[after.length - 1];
        assertCompleteLogRow(entry, 'POST /api/sql');
        assert.strictEqual(entry.action_type, 'MUTATION');
        assert.match(entry.sql_statements_executed, /INSERT INTO architecture_invariants/i,
            'AC #1: the executed SQL must be captured verbatim');
    });

    test('audit records carry the deterministic standard persona for each mutation kind (AC #1)', async () => {
        const { projectId, storyId } = await makeChain('Persona Attribution');
        const logs = await projectLogs(projectId);

        const find = (pattern) => logs.find(l => pattern.test(l.summary || ''));
        assert.strictEqual(find(/Created project/i).persona_name, 'john', 'project management is attributed to @john');
        assert.strictEqual(find(/Created Epic/i).persona_name, 'mary', 'epic authoring is attributed to @mary');
        assert.strictEqual(find(/Created User Story/i).persona_name, 'mary', 'story authoring is attributed to @mary');
        assert.strictEqual(find(/Created task/i).persona_name, 'amelia', 'task execution is attributed to @amelia');

        const inv = await api('POST', '/api/invariants', {
            project_id: projectId,
            rule_title: 'Persona Attribution Rule',
            rule_description: 'Invariants belong to the architect',
        });
        assert.strictEqual(inv.status, 201);
        const invEntry = (await projectLogs(projectId)).find(l => /Persona Attribution Rule/.test(l.summary || ''));
        assert.strictEqual(invEntry.persona_name, 'winston', 'invariants are attributed to @winston');

        // The story's assigned persona drives its own update attribution
        const put = await api('PUT', `/api/stories/${storyId}`, { assigned_persona: 'paige' });
        assert.strictEqual(put.status, 200, `story update failed: ${JSON.stringify(put.body)}`);
        const storyEntry = (await projectLogs(projectId)).pop();
        assert.strictEqual(storyEntry.persona_name, 'paige', 'story updates follow the assigned persona');
    });

    test('an explicit persona is honoured and normalised, unknown personas fall back deterministically (AC #1)', async () => {
        const projectId = await makeProject('Persona Override');

        // @-prefixed and mixed-case names normalise to the bare lowercase persona
        const overridden = await api('POST', '/api/invariants', {
            project_id: projectId,
            persona: '@Amelia',
            rule_title: 'Overridden Persona Rule',
            rule_description: 'The requesting persona wins over the endpoint default',
        });
        assert.strictEqual(overridden.status, 201, `creation failed: ${JSON.stringify(overridden.body)}`);
        const overriddenEntry = (await projectLogs(projectId)).find(l => /Overridden Persona Rule/.test(l.summary || ''));
        assert.strictEqual(overriddenEntry.persona_name, 'amelia', 'AC #1: @Amelia must normalise to amelia');

        // Anything outside the standard roster falls back to the endpoint default
        const unknown = await api('POST', '/api/invariants', {
            project_id: projectId,
            persona: 'rogue-agent',
            rule_title: 'Unknown Persona Rule',
            rule_description: 'Unknown personas must not be recorded verbatim',
        });
        assert.strictEqual(unknown.status, 201, `creation failed: ${JSON.stringify(unknown.body)}`);
        const unknownEntry = (await projectLogs(projectId)).find(l => /Unknown Persona Rule/.test(l.summary || ''));
        assert.strictEqual(unknownEntry.persona_name, 'winston',
            'AC #1: an unrecognised persona falls back to the endpoint default');

        // Every standard persona is accepted verbatim
        for (const persona of ['mary', 'winston', 'amelia', 'john', 'paige']) {
            const created = await api('POST', '/api/projects', {
                name: `Persona ${persona} Project`,
                persona: `@${persona.toUpperCase()}`,
            });
            assert.strictEqual(created.status, 201, `creation failed: ${JSON.stringify(created.body)}`);
            const entry = (await projectLogs(created.body.data.id))[0];
            assert.strictEqual(entry.persona_name, persona, `AC #1: @${persona} must be accepted as a standard persona`);
        }
    });
});

describe('Audit writes are atomic with their state mutation (AC #2)', () => {
    test('a rejected mutation leaves neither an entity row nor an audit row', async () => {
        const projectId = await makeProject('Atomic Rejection');
        const before = (await projectLogs(projectId)).length;
        const invariantsBefore = (await api('GET', `/api/invariants?project_id=${projectId}`)).body.data.length;

        const rejected = await api('POST', '/api/invariants', {
            project_id: projectId,
            rule_title: 'Missing Description',
        });
        assert.strictEqual(rejected.status, 400, 'AC #2: an invalid payload must be rejected');

        assert.strictEqual((await projectLogs(projectId)).length, before,
            'AC #2: a rejected mutation must not leave an orphaned audit row');
        assert.strictEqual(
            (await api('GET', `/api/invariants?project_id=${projectId}`)).body.data.length,
            invariantsBefore,
            'AC #2: a rejected mutation must not leave an orphaned entity row'
        );
    });

    test('a failing raw SQL mutation rolls back both the mutation and its audit row', async () => {
        const projectId = await makeProject('Atomic Raw SQL');
        const consoleLogs = () => sqlRows(`SELECT * FROM persona_logs WHERE persona_name = 'sql_console'`);
        const before = (await consoleLogs()).length;

        const failed = await api('POST', '/api/sql/execute', {
            sql: `INSERT INTO architecture_invariants (id, project_id, rule_title)
                  VALUES ('inv_atomic_bad', '${projectId}', 'Violates NOT NULL')`,
        });
        assert.strictEqual(failed.status, 400, 'a constraint violation must answer 400');

        assert.strictEqual((await consoleLogs()).length, before,
            'AC #2: a failed SQL mutation must not be audited');
        const rows = await sqlRows(`SELECT * FROM architecture_invariants WHERE id = 'inv_atomic_bad'`);
        assert.strictEqual(rows.length, 0, 'AC #2: a failed SQL mutation must not persist the entity row');
    });

    test('an audit failure rolls back the state mutation it belongs to', async () => {
        // A trigger that aborts the audit insert proves the two writes share one
        // transaction: the entity UPDATE must be rolled back with it.
        const { projectId, storyId } = await makeChain('Atomic Rollback');
        const guard = await api('POST', '/api/sql/execute', {
            sql: `CREATE TRIGGER block_audit BEFORE INSERT ON persona_logs
                  WHEN NEW.project_id = '${projectId}'
                  BEGIN SELECT RAISE(ABORT, 'audit blocked'); END`,
        });
        assert.strictEqual(guard.status, 200, `trigger creation failed: ${JSON.stringify(guard.body)}`);

        try {
            const before = (await sqlRows(`SELECT status FROM stories WHERE id = '${storyId}'`))[0].status;
            const attempted = await api('PUT', `/api/stories/${storyId}`, { status: 'DONE' });
            assert.strictEqual(attempted.status, 500, 'a blocked audit write must surface as an error');

            const after = (await sqlRows(`SELECT status FROM stories WHERE id = '${storyId}'`))[0].status;
            assert.strictEqual(after, before,
                'AC #2: the state mutation must roll back when its audit insert fails');
        } finally {
            const dropped = await api('POST', '/api/sql/execute', { sql: 'DROP TRIGGER block_audit' });
            assert.strictEqual(dropped.status, 200, `trigger cleanup failed: ${JSON.stringify(dropped.body)}`);
        }

        const health = await fetch(`${base}/api/health`);
        assert.strictEqual(health.status, 200, 'a rolled back mutation must never crash the server');
    });
});

// --- PERSONA LOGS REST API ---------------------------------------------------

describe('GET /api/persona-logs listing (AC #3)', () => {
    test('returns the activity stream in the standard envelope, newest first', async () => {
        await makeChain('Log Stream');

        const { status, body } = await api('GET', '/api/persona-logs');
        assert.strictEqual(status, 200);
        assert.strictEqual(body.ok, true, 'AC #3: the response must carry the ok:true envelope flag');
        assert.ok(Array.isArray(body.data), 'AC #3: data must be an array of log entries');
        assert.ok(body.data.length > 0, 'AC #3: the seeded and generated logs must be listed');

        const stamps = body.data.map(l => l.timestamp);
        const sorted = [...stamps].sort().reverse();
        assert.deepStrictEqual(stamps, sorted, 'AC #3: entries must be ordered by timestamp DESC');

        for (const entry of body.data) assertCompleteLogRow(entry, 'GET /api/persona-logs');
    });

    test('entries written in the same second still come back newest first', async () => {
        // CURRENT_TIMESTAMP has 1s resolution, so a stable insertion-order
        // tiebreak is what actually makes the stream chronological.
        const projectId = await makeProject('Same Second');
        for (let i = 1; i <= 4; i++) {
            const created = await api('POST', '/api/invariants', {
                project_id: projectId,
                rule_title: `Ordered Rule ${i}`,
                rule_description: 'Ordering probe',
            });
            assert.strictEqual(created.status, 201, `creation failed: ${JSON.stringify(created.body)}`);
        }

        const { body } = await api('GET', `/api/persona-logs?project_id=${projectId}&limit=10`);
        const titles = body.data
            .map(l => /Ordered Rule (\d)/.exec(l.summary || ''))
            .filter(Boolean)
            .map(m => Number(m[1]));
        assert.deepStrictEqual(titles, [4, 3, 2, 1],
            'AC #3: entries sharing a timestamp must still be newest-first');
    });

    test('the listing responds in < 20ms (NFR-2)', async () => {
        const best = await bestOfMs(() => api('GET', '/api/persona-logs'));
        assert.ok(best < 20, `GET /api/persona-logs took ${best.toFixed(2)}ms (must be < 20ms)`);

        const filtered = await bestOfMs(() => api('GET', '/api/persona-logs?persona_name=john&limit=25'));
        assert.ok(filtered < 20, `filtered GET /api/persona-logs took ${filtered.toFixed(2)}ms (must be < 20ms)`);
    });
});

describe('GET /api/persona-logs filtering and limiting (AC #4)', () => {
    test('?project_id= returns only that project\'s audit trail', async () => {
        const { projectId } = await makeChain('Project Filter');
        const other = await makeProject('Project Filter Other');

        const { status, body } = await api('GET', `/api/persona-logs?project_id=${projectId}`);
        assert.strictEqual(status, 200);
        assert.strictEqual(body.ok, true);
        assert.ok(body.data.length >= 4, 'AC #4: the chain mutations must all be listed');
        assert.ok(
            body.data.every(l => l.project_id === projectId),
            'AC #4: no cross-project leakage'
        );
        assert.ok(
            body.data.every(l => l.project_id !== other),
            'AC #4: another project\'s trail must be excluded'
        );

        const unknown = await api('GET', '/api/persona-logs?project_id=proj_ghost');
        assert.strictEqual(unknown.status, 200, 'an unknown project lists nothing rather than erroring');
        assert.deepStrictEqual(unknown.body.data, []);
    });

    test('?persona_name= filters by acting persona and tolerates @ prefixes and casing', async () => {
        const { projectId } = await makeChain('Persona Filter');

        const plain = await api('GET', `/api/persona-logs?project_id=${projectId}&persona_name=mary`);
        assert.strictEqual(plain.status, 200);
        assert.ok(plain.body.data.length >= 2, 'AC #4: @mary authored the epic and the story');
        assert.ok(
            plain.body.data.every(l => l.persona_name === 'mary'),
            'AC #4: only the requested persona may be returned'
        );

        for (const variant of ['@mary', 'MARY', '@Mary']) {
            const res = await api('GET', `/api/persona-logs?project_id=${projectId}&persona_name=${encodeURIComponent(variant)}`);
            assert.strictEqual(res.status, 200);
            assert.deepStrictEqual(
                res.body.data.map(l => l.id),
                plain.body.data.map(l => l.id),
                `AC #4: '${variant}' must resolve to the same persona as 'mary'`
            );
        }

        const none = await api('GET', `/api/persona-logs?project_id=${projectId}&persona_name=nobody`);
        assert.strictEqual(none.status, 200);
        assert.deepStrictEqual(none.body.data, [], 'an unknown persona lists nothing rather than erroring');
    });

    test('?action_type= filters by action type', async () => {
        const { projectId } = await makeChain('Action Filter');

        const { status, body } = await api('GET', `/api/persona-logs?project_id=${projectId}&action_type=REQUIREMENTS`);
        assert.strictEqual(status, 200);
        assert.ok(body.data.length >= 2, 'AC #4: epic and story creation are REQUIREMENTS actions');
        assert.ok(
            body.data.every(l => l.action_type === 'REQUIREMENTS'),
            'AC #4: only the requested action type may be returned'
        );

        const lower = await api('GET', `/api/persona-logs?project_id=${projectId}&action_type=requirements`);
        assert.deepStrictEqual(
            lower.body.data.map(l => l.id),
            body.data.map(l => l.id),
            'AC #4: action_type matching must be case-insensitive'
        );
    });

    test('filters combine and ?limit= caps the result set', async () => {
        const { projectId } = await makeChain('Combined Filter');

        const combined = await api(
            'GET',
            `/api/persona-logs?project_id=${projectId}&persona_name=amelia&action_type=CODE_IMPL`
        );
        assert.strictEqual(combined.status, 200);
        assert.ok(combined.body.data.length >= 1, 'AC #4: task creation matches all three filters');
        assert.ok(
            combined.body.data.every(l =>
                l.project_id === projectId && l.persona_name === 'amelia' && l.action_type === 'CODE_IMPL'),
            'AC #4: combined filters must all be applied'
        );

        const limited = await api('GET', `/api/persona-logs?project_id=${projectId}&limit=2`);
        assert.strictEqual(limited.status, 200);
        assert.strictEqual(limited.body.data.length, 2, 'AC #4: limit must cap the number of rows returned');

        const one = await api('GET', `/api/persona-logs?project_id=${projectId}&limit=1`);
        assert.strictEqual(one.body.data.length, 1);
        assert.strictEqual(one.body.data[0].id, limited.body.data[0].id,
            'AC #4: limiting must keep the newest-first ordering');

        // Without an explicit limit the listing stays capped at its default page
        const unlimited = await api('GET', '/api/persona-logs');
        assert.ok(unlimited.body.data.length <= 50, 'AC #4: the default page size stays at 50 rows');
    });
});

describe('GET /api/persona-logs error handling (AC #5)', () => {
    test('an invalid limit answers HTTP 400 in the error envelope', async () => {
        const invalid = ['abc', '-5', '0', '1.5', 'NaN', '1e3', 'null', '%20'];
        for (const value of invalid) {
            const { status, body } = await api('GET', `/api/persona-logs?limit=${value}`);
            assert.strictEqual(status, 400, `limit='${value}' must be rejected`);
            assert.strictEqual(body.ok, false, 'AC #5: error responses must carry ok:false');
            assert.strictEqual(typeof body.error, 'string', 'AC #5: error responses must carry a message');
        }
    });

    test('invalid filter values answer HTTP 400 rather than returning everything', async () => {
        // A repeated parameter arrives as an array — silently using the first
        // value would quietly widen the query, so it is a client error.
        const { status, body } = await api('GET', '/api/persona-logs?limit=10&limit=20');
        assert.strictEqual(status, 400, 'a repeated limit must be rejected');
        assert.strictEqual(body.ok, false);
        assert.strictEqual(typeof body.error, 'string');
    });

    test('unknown query parameters are ignored and never crash the route', async () => {
        const { status, body } = await api('GET', '/api/persona-logs?nonsense=1&limit=5');
        assert.strictEqual(status, 200, 'unknown parameters must not fail the request');
        assert.strictEqual(body.ok, true);
        assert.ok(body.data.length <= 5);
    });

    test('a route failure answers HTTP 500 in the error envelope without crashing the server', async () => {
        // Renaming persona_logs through the console cannot work — that statement's
        // own audit insert targets the table it just renamed — so the schema is
        // moved out from under the running server on a second connection instead,
        // which is also what external drift would look like.
        const Database = require('better-sqlite3');
        const side = new Database(path.join(dir, '.vibe', 'project.db'));
        side.exec('ALTER TABLE persona_logs RENAME TO persona_logs_parked');

        try {
            const { status, body } = await api('GET', '/api/persona-logs');
            assert.strictEqual(status, 500, 'AC #5: an unhandled route error must answer 500');
            assert.strictEqual(body.ok, false, 'AC #5: 500 responses must carry ok:false');
            assert.strictEqual(typeof body.error, 'string', 'AC #5: 500 responses must carry a message');
        } finally {
            side.exec('ALTER TABLE persona_logs_parked RENAME TO persona_logs');
            side.close();
        }

        const health = await fetch(`${base}/api/health`);
        assert.strictEqual(health.status, 200, 'AC #5: a failing route must never crash the server process');

        const recovered = await api('GET', '/api/persona-logs');
        assert.strictEqual(recovered.status, 200, 'the route must recover once the table is back');
        assert.strictEqual(recovered.body.ok, true);
    });
});
