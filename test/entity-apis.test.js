const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SERVER_MODULE = path.join(__dirname, '..', 'server', 'index.js');
// Dedicated port band for this file so it can run alongside the other suites
const PORT = 3600 + (process.pid % 90);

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
async function fastestMs(route, samples = 5) {
    await fetch(`${base}${route}`); // warm-up
    let best = Infinity;
    for (let i = 0; i < samples; i++) {
        const start = process.hrtime.bigint();
        const res = await fetch(`${base}${route}`);
        await res.json();
        const elapsed = Number(process.hrtime.bigint() - start) / 1e6;
        if (elapsed < best) best = elapsed;
    }
    return best;
}

async function personaLogs() {
    const res = await fetch(`${base}/api/persona-logs`);
    const body = await res.json();
    return body.data || body; // tolerate either raw array or envelope
}

// Creates a throwaway project and returns its id
async function makeProject(name) {
    const { status, body } = await api('POST', '/api/projects', { name, vision: `vision for ${name}` });
    assert.strictEqual(status, 201, `project creation failed: ${JSON.stringify(body)}`);
    return body.data.id;
}

// --- lifecycle ---------------------------------------------------------------

before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-entity-'));
    const started = await startServer(dir, PORT);
    child = started.proc;
    base = started.url;
});

after(async () => {
    await stopServer(child);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
});

// --- PROJECTS ----------------------------------------------------------------

describe('Projects entity REST API (AC #1, #2, #3, #4)', () => {
    test('GET /api/projects returns { ok: true, data: [...] } in < 20ms', async () => {
        const { status, body } = await api('GET', '/api/projects');
        assert.strictEqual(status, 200);
        assert.strictEqual(body.ok, true, 'response must carry the ok:true envelope flag');
        assert.ok(Array.isArray(body.data), 'data must be an array of projects');
        assert.ok(body.data.length >= 1, 'seeded default project must be present');

        const best = await fastestMs('/api/projects');
        assert.ok(best < 20, `GET /api/projects took ${best.toFixed(2)}ms (must be < 20ms)`);
    });

    test('POST /api/projects creates a project, returns 201 envelope, and writes a persona_logs audit row', async () => {
        const before = (await personaLogs()).length;

        const { status, body } = await api('POST', '/api/projects', {
            name: 'Envelope Test Project',
            vision: 'Prove the standard response envelope',
        });

        assert.strictEqual(status, 201);
        assert.strictEqual(body.ok, true);
        assert.ok(body.data.id.startsWith('proj_'), `expected a proj_ prefixed id, got ${body.data.id}`);
        assert.strictEqual(body.data.name, 'Envelope Test Project');
        assert.strictEqual(body.data.vision, 'Prove the standard response envelope');

        // AD-6 audit trail
        const logs = await personaLogs();
        assert.ok(logs.length > before, 'creating a project must append a persona_logs record');
        const entry = logs.find(l => l.project_id === body.data.id);
        assert.ok(entry, 'audit record must reference the new project');
        assert.strictEqual(entry.persona_name, 'john', 'project management is attributed to @john');
        assert.ok(entry.action_type, 'audit record must carry an action_type');
        assert.ok(entry.summary.includes('Envelope Test Project'), 'summary must describe the action');
        assert.match(entry.sql_statements_executed, /INSERT INTO projects/i, 'audit must capture the SQL executed');
        assert.ok(entry.timestamp, 'audit record must be timestamped');
    });

    test('POST /api/projects rejects missing/blank/non-string name with HTTP 400 and no partial write', async () => {
        const countBefore = (await api('GET', '/api/projects')).body.data.length;

        for (const payload of [{}, { name: '' }, { name: '   ' }, { name: 42 }, { name: null }]) {
            const { status, body } = await api('POST', '/api/projects', payload);
            assert.strictEqual(status, 400, `payload ${JSON.stringify(payload)} must be rejected`);
            assert.strictEqual(body.ok, false, 'error responses must carry ok:false');
            assert.strictEqual(typeof body.error, 'string', 'error responses must carry a descriptive message');
        }

        const countAfter = (await api('GET', '/api/projects')).body.data.length;
        assert.strictEqual(countAfter, countBefore, 'rejected requests must not insert rows');
    });

    test('GET /api/projects/:id returns 200 with the entity, or 404 when missing', async () => {
        const id = await makeProject('Lookup Project');

        const found = await api('GET', `/api/projects/${id}`);
        assert.strictEqual(found.status, 200);
        assert.strictEqual(found.body.ok, true);
        assert.strictEqual(found.body.data.id, id);
        assert.strictEqual(found.body.data.name, 'Lookup Project');
        assert.ok(!Array.isArray(found.body.data), 'single lookups must return an object, not an array');

        const missing = await api('GET', '/api/projects/proj_does_not_exist');
        assert.strictEqual(missing.status, 404);
        assert.strictEqual(missing.body.ok, false);
        assert.strictEqual(missing.body.error, 'Project not found');
    });

    test('PUT /api/projects/:id updates fields, audits, and 404s on a missing project', async () => {
        const id = await makeProject('Before Rename');

        const updated = await api('PUT', `/api/projects/${id}`, {
            name: 'After Rename',
            vision: 'Updated vision',
            status: 'ARCHIVED',
        });
        assert.strictEqual(updated.status, 200);
        assert.strictEqual(updated.body.ok, true);
        assert.strictEqual(updated.body.data.name, 'After Rename');
        assert.strictEqual(updated.body.data.vision, 'Updated vision');
        assert.strictEqual(updated.body.data.status, 'ARCHIVED');

        // Partial update must preserve untouched columns
        const partial = await api('PUT', `/api/projects/${id}`, { vision: 'Only the vision changed' });
        assert.strictEqual(partial.status, 200);
        assert.strictEqual(partial.body.data.name, 'After Rename', 'omitted fields must be preserved');
        assert.strictEqual(partial.body.data.vision, 'Only the vision changed');

        // AD-6: state mutation is audited
        const logs = await personaLogs();
        assert.ok(
            logs.some(l => l.project_id === id && /update/i.test(l.sql_statements_executed || '')),
            'updating a project must append a persona_logs record'
        );

        const blank = await api('PUT', `/api/projects/${id}`, { name: '  ' });
        assert.strictEqual(blank.status, 400, 'blank name on update must be rejected');
        assert.strictEqual(blank.body.ok, false);

        const missing = await api('PUT', '/api/projects/proj_nope', { name: 'Ghost' });
        assert.strictEqual(missing.status, 404);
        assert.strictEqual(missing.body.ok, false);
        assert.strictEqual(missing.body.error, 'Project not found');
    });
});

// --- SPRINTS -----------------------------------------------------------------

describe('Sprints entity REST API (AC #1, #2, #3, #4, #5)', () => {
    test('GET /api/sprints returns the envelope and supports ?project_id= filtering', async () => {
        const projA = await makeProject('Sprint Filter A');
        const projB = await makeProject('Sprint Filter B');

        await api('POST', '/api/sprints', { project_id: projA, name: 'A-Sprint-1' });
        await api('POST', '/api/sprints', { project_id: projA, name: 'A-Sprint-2' });
        await api('POST', '/api/sprints', { project_id: projB, name: 'B-Sprint-1' });

        const all = await api('GET', '/api/sprints');
        assert.strictEqual(all.status, 200);
        assert.strictEqual(all.body.ok, true);
        assert.ok(Array.isArray(all.body.data));
        assert.ok(all.body.data.length >= 3);

        const filtered = await api('GET', `/api/sprints?project_id=${projA}`);
        assert.strictEqual(filtered.status, 200);
        assert.strictEqual(filtered.body.data.length, 2, 'filter must return only project A sprints');
        assert.ok(filtered.body.data.every(s => s.project_id === projA), 'every row must belong to project A');

        const empty = await api('GET', '/api/sprints?project_id=proj_nonexistent');
        assert.strictEqual(empty.status, 200);
        assert.deepStrictEqual(empty.body.data, [], 'unknown project filter returns an empty list, not an error');

        const best = await fastestMs('/api/sprints');
        assert.ok(best < 20, `GET /api/sprints took ${best.toFixed(2)}ms (must be < 20ms)`);
    });

    test('POST /api/sprints validates project_id + name and rejects unknown project references with 400', async () => {
        const projId = await makeProject('Sprint Validation Project');

        const created = await api('POST', '/api/sprints', {
            project_id: projId,
            name: 'Validated Sprint',
            goal: 'Ship the entity APIs',
            start_date: '2026-08-05',
            end_date: '2026-08-19',
        });
        assert.strictEqual(created.status, 201);
        assert.strictEqual(created.body.ok, true);
        assert.ok(created.body.data.id.startsWith('sprint_'));
        assert.strictEqual(created.body.data.project_id, projId);
        assert.strictEqual(created.body.data.name, 'Validated Sprint');
        assert.strictEqual(created.body.data.goal, 'Ship the entity APIs');

        // AD-6 audit trail
        const logs = await personaLogs();
        const entry = logs.find(l => (l.summary || '').includes('Validated Sprint'));
        assert.ok(entry, 'creating a sprint must append a persona_logs record');
        assert.strictEqual(entry.persona_name, 'john', 'sprint management is attributed to @john');

        const invalid = [
            { name: 'No project id' },
            { project_id: projId },
            { project_id: projId, name: '' },
            { project_id: 'proj_ghost', name: 'Orphan Sprint' },
        ];
        for (const payload of invalid) {
            const { status, body } = await api('POST', '/api/sprints', payload);
            assert.strictEqual(status, 400, `payload ${JSON.stringify(payload)} must be rejected`);
            assert.strictEqual(body.ok, false);
            assert.strictEqual(typeof body.error, 'string');
        }

        const remaining = await api('GET', `/api/sprints?project_id=${projId}`);
        assert.strictEqual(remaining.body.data.length, 1, 'rejected sprint requests must not insert rows');
    });

    test('GET /api/sprints/:id returns 200 or 404', async () => {
        const projId = await makeProject('Sprint Lookup Project');
        const created = await api('POST', '/api/sprints', { project_id: projId, name: 'Lookup Sprint' });
        const sprintId = created.body.data.id;

        const found = await api('GET', `/api/sprints/${sprintId}`);
        assert.strictEqual(found.status, 200);
        assert.strictEqual(found.body.ok, true);
        assert.strictEqual(found.body.data.id, sprintId);
        assert.strictEqual(found.body.data.name, 'Lookup Sprint');

        const missing = await api('GET', '/api/sprints/sprint_missing');
        assert.strictEqual(missing.status, 404);
        assert.strictEqual(missing.body.ok, false);
        assert.strictEqual(missing.body.error, 'Sprint not found');
    });

    test('PUT /api/sprints/:id updates fields and 404s on a missing sprint', async () => {
        const projId = await makeProject('Sprint Update Project');
        const created = await api('POST', '/api/sprints', { project_id: projId, name: 'Original Sprint' });
        const sprintId = created.body.data.id;

        const updated = await api('PUT', `/api/sprints/${sprintId}`, {
            name: 'Renamed Sprint',
            goal: 'New goal',
            start_date: '2026-09-01',
            end_date: '2026-09-15',
            status: 'COMPLETED',
        });
        assert.strictEqual(updated.status, 200);
        assert.strictEqual(updated.body.ok, true);
        assert.strictEqual(updated.body.data.name, 'Renamed Sprint');
        assert.strictEqual(updated.body.data.goal, 'New goal');
        assert.strictEqual(updated.body.data.start_date, '2026-09-01');
        assert.strictEqual(updated.body.data.end_date, '2026-09-15');
        assert.strictEqual(updated.body.data.status, 'COMPLETED');

        const partial = await api('PUT', `/api/sprints/${sprintId}`, { status: 'ACTIVE' });
        assert.strictEqual(partial.body.data.name, 'Renamed Sprint', 'omitted fields must be preserved');
        assert.strictEqual(partial.body.data.status, 'ACTIVE');

        const blank = await api('PUT', `/api/sprints/${sprintId}`, { name: '' });
        assert.strictEqual(blank.status, 400, 'blank name on update must be rejected');
        assert.strictEqual(blank.body.ok, false);

        const missing = await api('PUT', '/api/sprints/sprint_ghost', { name: 'Ghost' });
        assert.strictEqual(missing.status, 404);
        assert.strictEqual(missing.body.ok, false);
        assert.strictEqual(missing.body.error, 'Sprint not found');
    });
});

// --- EPICS -------------------------------------------------------------------

describe('Epics entity REST API (AC #1, #2, #3, #4, #5)', () => {
    test('GET /api/epics returns the envelope and supports ?project_id= filtering', async () => {
        const projA = await makeProject('Epic Filter A');
        const projB = await makeProject('Epic Filter B');

        await api('POST', '/api/epics', { project_id: projA, title: 'A-Epic-1' });
        await api('POST', '/api/epics', { project_id: projA, title: 'A-Epic-2' });
        await api('POST', '/api/epics', { project_id: projB, title: 'B-Epic-1' });

        const all = await api('GET', '/api/epics');
        assert.strictEqual(all.status, 200);
        assert.strictEqual(all.body.ok, true);
        assert.ok(Array.isArray(all.body.data));

        const filtered = await api('GET', `/api/epics?project_id=${projA}`);
        assert.strictEqual(filtered.status, 200);
        assert.strictEqual(filtered.body.data.length, 2, 'filter must return only project A epics');
        assert.ok(filtered.body.data.every(e => e.project_id === projA));

        const best = await fastestMs('/api/epics');
        assert.ok(best < 20, `GET /api/epics took ${best.toFixed(2)}ms (must be < 20ms)`);
    });

    test('POST /api/epics validates title, auto-generates a unique epic_key, and audits as @mary', async () => {
        const projId = await makeProject('Epic Validation Project');

        const created = await api('POST', '/api/epics', {
            project_id: projId,
            title: 'Audited Epic',
            summary: 'Epic created through the REST API',
            priority: 1,
        });
        assert.strictEqual(created.status, 201);
        assert.strictEqual(created.body.ok, true);
        assert.ok(created.body.data.id.startsWith('epic_'));
        assert.match(created.body.data.epic_key, /^EPIC-\d+$/, 'epic_key must be auto-generated');
        assert.strictEqual(created.body.data.title, 'Audited Epic');
        assert.strictEqual(created.body.data.priority, 1);

        // epic_key is globally UNIQUE — consecutive creates must never collide
        const second = await api('POST', '/api/epics', { project_id: projId, title: 'Second Epic' });
        assert.strictEqual(second.status, 201, `second epic failed: ${JSON.stringify(second.body)}`);
        assert.notStrictEqual(second.body.data.epic_key, created.body.data.epic_key);

        // AD-6 audit trail
        const logs = await personaLogs();
        const entry = logs.find(l => (l.summary || '').includes('Audited Epic'));
        assert.ok(entry, 'creating an epic must append a persona_logs record');
        assert.strictEqual(entry.persona_name, 'mary', 'epic/requirements work is attributed to @mary');
        assert.strictEqual(entry.project_id, projId);
        assert.match(entry.sql_statements_executed, /INSERT INTO epics/i);

        for (const payload of [{ project_id: projId }, { project_id: projId, title: '  ' }, { project_id: projId, title: 7 }]) {
            const { status, body } = await api('POST', '/api/epics', payload);
            assert.strictEqual(status, 400, `payload ${JSON.stringify(payload)} must be rejected`);
            assert.strictEqual(body.ok, false);
            assert.strictEqual(typeof body.error, 'string');
        }

        const unknownProject = await api('POST', '/api/epics', { project_id: 'proj_ghost', title: 'Orphan Epic' });
        assert.strictEqual(unknownProject.status, 400, 'unknown project_id must be a 400, not a 500 FK crash');
        assert.strictEqual(unknownProject.body.ok, false);

        const remaining = await api('GET', `/api/epics?project_id=${projId}`);
        assert.strictEqual(remaining.body.data.length, 2, 'rejected epic requests must not insert rows');
    });

    test('GET /api/epics/:id resolves by id or epic_key, and 404s when missing', async () => {
        const projId = await makeProject('Epic Lookup Project');
        const created = await api('POST', '/api/epics', { project_id: projId, title: 'Lookup Epic' });
        const { id, epic_key } = created.body.data;

        const byId = await api('GET', `/api/epics/${id}`);
        assert.strictEqual(byId.status, 200);
        assert.strictEqual(byId.body.ok, true);
        assert.strictEqual(byId.body.data.id, id);

        const byKey = await api('GET', `/api/epics/${epic_key}`);
        assert.strictEqual(byKey.status, 200, 'lookup by epic_key must also resolve');
        assert.strictEqual(byKey.body.data.id, id);

        const missing = await api('GET', '/api/epics/epic_missing');
        assert.strictEqual(missing.status, 404);
        assert.strictEqual(missing.body.ok, false);
        assert.strictEqual(missing.body.error, 'Epic not found');
    });

    test('PUT /api/epics/:id updates fields, audits, and 404s on a missing epic', async () => {
        const projId = await makeProject('Epic Update Project');
        const created = await api('POST', '/api/epics', { project_id: projId, title: 'Original Epic' });
        const epicId = created.body.data.id;

        const updated = await api('PUT', `/api/epics/${epicId}`, {
            title: 'Updated Epic',
            summary: 'Refined scope',
            priority: 3,
            status: 'COMPLETED',
        });
        assert.strictEqual(updated.status, 200);
        assert.strictEqual(updated.body.ok, true);
        assert.strictEqual(updated.body.data.title, 'Updated Epic');
        assert.strictEqual(updated.body.data.summary, 'Refined scope');
        assert.strictEqual(updated.body.data.priority, 3);
        assert.strictEqual(updated.body.data.status, 'COMPLETED');
        assert.strictEqual(updated.body.data.epic_key, created.body.data.epic_key, 'epic_key must be immutable');

        const partial = await api('PUT', `/api/epics/${epicId}`, { status: 'IN_PROGRESS' });
        assert.strictEqual(partial.body.data.title, 'Updated Epic', 'omitted fields must be preserved');
        assert.strictEqual(partial.body.data.status, 'IN_PROGRESS');

        // AD-6: state mutation is audited
        const logs = await personaLogs();
        assert.ok(
            logs.some(l => l.project_id === projId && /update/i.test(l.sql_statements_executed || '')),
            'updating an epic must append a persona_logs record'
        );

        const badPriority = await api('PUT', `/api/epics/${epicId}`, { priority: 'high' });
        assert.strictEqual(badPriority.status, 400, 'non-integer priority must be rejected');
        assert.strictEqual(badPriority.body.ok, false);

        const blank = await api('PUT', `/api/epics/${epicId}`, { title: '' });
        assert.strictEqual(blank.status, 400, 'blank title on update must be rejected');

        const missing = await api('PUT', '/api/epics/epic_ghost', { title: 'Ghost' });
        assert.strictEqual(missing.status, 404);
        assert.strictEqual(missing.body.ok, false);
        assert.strictEqual(missing.body.error, 'Epic not found');
    });
});

// --- LATENCY -----------------------------------------------------------------

describe('Entity API latency (AC #1, NFR-2)', () => {
    test('POST and PUT round-trips complete in < 20ms', async () => {
        const projId = await makeProject('Latency Project');

        // Best-of-N: NFR-2 targets steady-state latency, not JIT/TCP warm-up
        const bestOf = async (fn, samples = 5) => {
            await fn(0); // warm-up
            let best = Infinity;
            for (let i = 1; i <= samples; i++) {
                const start = process.hrtime.bigint();
                await fn(i);
                const elapsed = Number(process.hrtime.bigint() - start) / 1e6;
                if (elapsed < best) best = elapsed;
            }
            return best;
        };

        const postProject = await bestOf(i => api('POST', '/api/projects', { name: `Latency P${i}` }));
        assert.ok(postProject < 20, `POST /api/projects took ${postProject.toFixed(2)}ms (must be < 20ms)`);

        const postSprint = await bestOf(i => api('POST', '/api/sprints', { project_id: projId, name: `Latency S${i}` }));
        assert.ok(postSprint < 20, `POST /api/sprints took ${postSprint.toFixed(2)}ms (must be < 20ms)`);

        const postEpic = await bestOf(i => api('POST', '/api/epics', { project_id: projId, title: `Latency E${i}` }));
        assert.ok(postEpic < 20, `POST /api/epics took ${postEpic.toFixed(2)}ms (must be < 20ms)`);

        const putProject = await bestOf(i => api('PUT', `/api/projects/${projId}`, { vision: `revision ${i}` }));
        assert.ok(putProject < 20, `PUT /api/projects/:id took ${putProject.toFixed(2)}ms (must be < 20ms)`);

        const epic = await api('POST', '/api/epics', { project_id: projId, title: 'Latency Target Epic' });
        const putEpic = await bestOf(i => api('PUT', `/api/epics/${epic.body.data.id}`, { summary: `pass ${i}` }));
        assert.ok(putEpic < 20, `PUT /api/epics/:id took ${putEpic.toFixed(2)}ms (must be < 20ms)`);

        const sprint = await api('POST', '/api/sprints', { project_id: projId, name: 'Latency Target Sprint' });
        const putSprint = await bestOf(i => api('PUT', `/api/sprints/${sprint.body.data.id}`, { goal: `pass ${i}` }));
        assert.ok(putSprint < 20, `PUT /api/sprints/:id took ${putSprint.toFixed(2)}ms (must be < 20ms)`);

        const getById = await fastestMs(`/api/projects/${projId}`);
        assert.ok(getById < 20, `GET /api/projects/:id took ${getById.toFixed(2)}ms (must be < 20ms)`);
    });
});

// --- RESILIENCE --------------------------------------------------------------

describe('Entity API resilience (AC #3)', () => {
    test('invalid input never crashes the server', async () => {
        await api('POST', '/api/projects', {});
        await api('POST', '/api/sprints', { project_id: 'proj_ghost', name: 'x' });
        await api('POST', '/api/epics', {});
        await api('PUT', '/api/epics/epic_ghost', { priority: {} });

        const health = await fetch(`${base}/api/health`);
        assert.strictEqual(health.status, 200, 'server must survive every rejected request');
    });
});
