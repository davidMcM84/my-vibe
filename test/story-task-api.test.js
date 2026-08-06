const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SERVER_MODULE = path.join(__dirname, '..', 'server', 'index.js');
// Dedicated port band for this file so it can run alongside the other suites
const PORT = 3700 + (process.pid % 90);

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

async function personaLogs() {
    const res = await fetch(`${base}/api/persona-logs`);
    const body = await res.json();
    return body.data || body; // tolerate either raw array or envelope
}

// /api/persona-logs is capped at 50 rows and CURRENT_TIMESTAMP has 1s
// resolution, so ordering ties make it unreliable for precise assertions.
// Read the audit trail for one project straight out of SQLite instead.
async function projectLogs(projectId) {
    const { status, body } = await api('POST', '/api/sql', {
        sql: `SELECT * FROM persona_logs WHERE project_id = '${projectId}'`,
    });
    assert.strictEqual(status, 200, `audit query failed: ${JSON.stringify(body)}`);
    return body.data.rows;
}

// Creates a throwaway project + epic and returns both ids
async function makeEpic(label) {
    const proj = await api('POST', '/api/projects', { name: `${label} Project` });
    assert.strictEqual(proj.status, 201, `project creation failed: ${JSON.stringify(proj.body)}`);
    const projectId = proj.body.data.id;

    const epic = await api('POST', '/api/epics', { project_id: projectId, title: `${label} Epic` });
    assert.strictEqual(epic.status, 201, `epic creation failed: ${JSON.stringify(epic.body)}`);
    return { projectId, epicId: epic.body.data.id };
}

// Minimal valid story payload for the given epic
function storyPayload(epicId, overrides = {}) {
    return {
        epic_id: epicId,
        title: 'A Story',
        user_story_text: 'As a user I want something so that I get value',
        acceptance_criteria: 'Given X When Y Then Z',
        ...overrides,
    };
}

async function makeStory(label) {
    const { projectId, epicId } = await makeEpic(label);
    const created = await api('POST', '/api/stories', storyPayload(epicId, { title: `${label} Story` }));
    assert.strictEqual(created.status, 201, `story creation failed: ${JSON.stringify(created.body)}`);
    return { projectId, epicId, storyId: created.body.data.id, story: created.body.data };
}

// --- lifecycle ---------------------------------------------------------------

before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-story-task-'));
    const started = await startServer(dir, PORT);
    child = started.proc;
    base = started.url;
});

after(async () => {
    await stopServer(child);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
});

// --- STORIES -----------------------------------------------------------------

describe('Stories REST API (AC #1, #2, #3, #5, #6)', () => {
    test('GET /api/stories returns every story joined with its epic metadata', async () => {
        const { epicId } = await makeEpic('Story Join');
        const epic = (await api('GET', `/api/epics/${epicId}`)).body.data;
        const created = await api('POST', '/api/stories', storyPayload(epicId, { title: 'Joined Story' }));
        assert.strictEqual(created.status, 201, `story creation failed: ${JSON.stringify(created.body)}`);

        const { status, body } = await api('GET', '/api/stories');
        assert.strictEqual(status, 200);
        assert.strictEqual(body.ok, true, 'response must carry the ok:true envelope flag');
        assert.ok(Array.isArray(body.data), 'data must be an array of stories');

        const row = body.data.find(s => s.id === created.body.data.id);
        assert.ok(row, 'the created story must appear in the listing');
        assert.strictEqual(row.epic_key, epic.epic_key, 'AC #5: rows must carry the joined epic_key');
        assert.strictEqual(row.epic_title, epic.title, 'AC #5: rows must carry the joined epic_title');

        const best = await bestOfMs(() => api('GET', '/api/stories'));
        assert.ok(best < 20, `GET /api/stories took ${best.toFixed(2)}ms (must be < 20ms)`);
    });

    test('POST /api/stories creates a story with a unique story_key and audits as @mary', async () => {
        const { projectId, epicId } = await makeEpic('Story Create');
        const before = (await personaLogs()).length;

        const created = await api('POST', '/api/stories', storyPayload(epicId, { title: 'Audited Story' }));
        assert.strictEqual(created.status, 201);
        assert.strictEqual(created.body.ok, true);
        assert.ok(created.body.data.id.startsWith('story_'), `expected a story_ prefixed id, got ${created.body.data.id}`);
        assert.match(created.body.data.story_key, /^STORY-\d+$/, 'story_key must be auto-generated');
        assert.strictEqual(created.body.data.title, 'Audited Story');
        assert.strictEqual(created.body.data.status, 'BACKLOG', 'new stories start in BACKLOG');
        assert.strictEqual(created.body.data.assigned_persona, 'amelia', 'default persona is @amelia');
        assert.strictEqual(created.body.data.project_id, projectId, 'project_id must be inherited from the epic');

        // story_key is the human-facing handle — consecutive creates must never collide
        const second = await api('POST', '/api/stories', storyPayload(epicId, { title: 'Second Story' }));
        assert.strictEqual(second.status, 201, `second story failed: ${JSON.stringify(second.body)}`);
        assert.notStrictEqual(second.body.data.story_key, created.body.data.story_key);

        // AD-6 audit trail
        assert.ok((await personaLogs()).length > before, 'creating a story must append a persona_logs record');
        const entry = (await projectLogs(projectId)).find(l => (l.summary || '').includes('Audited Story'));
        assert.ok(entry, 'audit record must describe the created story');
        assert.strictEqual(entry.persona_name, 'mary', 'story authoring is attributed to @mary');
        assert.strictEqual(entry.project_id, projectId, 'audit must be scoped to the owning project');
        assert.ok(entry.action_type, 'audit record must carry an action_type');
        assert.match(entry.sql_statements_executed, /INSERT INTO stories/i, 'audit must capture the SQL executed');
    });

    test('POST /api/stories rejects missing/blank required fields and unknown references with HTTP 400', async () => {
        const { epicId } = await makeEpic('Story Validation');

        const invalid = [
            {},
            storyPayload(epicId, { epic_id: undefined }),
            storyPayload(epicId, { title: '   ' }),
            storyPayload(epicId, { title: 42 }),
            storyPayload(epicId, { user_story_text: '' }),
            storyPayload(epicId, { acceptance_criteria: '' }),
            storyPayload(epicId, { epic_id: 'epic_ghost' }),
            storyPayload(epicId, { sprint_id: 'sprint_ghost' }),
            storyPayload(epicId, { status: 'NOT_A_STATUS' }),
        ];
        for (const payload of invalid) {
            const { status, body } = await api('POST', '/api/stories', payload);
            assert.strictEqual(status, 400, `payload ${JSON.stringify(payload)} must be rejected`);
            assert.strictEqual(body.ok, false, 'error responses must carry ok:false');
            assert.strictEqual(typeof body.error, 'string', 'error responses must carry a descriptive message');
        }

        const stories = (await api('GET', '/api/stories')).body.data;
        assert.strictEqual(
            stories.filter(s => s.epic_id === epicId).length,
            0,
            'rejected requests must not insert rows'
        );
    });

    test('PUT /api/stories/:id transitions status, audits the mutation, and preserves omitted fields', async () => {
        const { projectId, storyId, story } = await makeStory('Story Update');

        for (const status of ['READY_FOR_DEV', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'BACKLOG']) {
            const res = await api('PUT', `/api/stories/${storyId}`, { status });
            assert.strictEqual(res.status, 200, `transition to ${status} failed: ${JSON.stringify(res.body)}`);
            assert.strictEqual(res.body.ok, true);
            assert.strictEqual(res.body.data.status, status, `AC #1: status must become ${status}`);
            assert.strictEqual(res.body.data.title, story.title, 'omitted fields must be preserved');
        }

        const full = await api('PUT', `/api/stories/${storyId}`, {
            status: 'IN_REVIEW',
            assigned_persona: 'winston',
            title: 'Renamed Story',
            user_story_text: 'As an architect I want review gates',
            acceptance_criteria: 'Given a review When approved Then merge',
        });
        assert.strictEqual(full.status, 200);
        assert.strictEqual(full.body.data.status, 'IN_REVIEW');
        assert.strictEqual(full.body.data.assigned_persona, 'winston');
        assert.strictEqual(full.body.data.title, 'Renamed Story');
        assert.strictEqual(full.body.data.user_story_text, 'As an architect I want review gates');
        assert.strictEqual(full.body.data.acceptance_criteria, 'Given a review When approved Then merge');
        assert.strictEqual(full.body.data.story_key, story.story_key, 'story_key must be immutable');
        assert.notStrictEqual(full.body.data.updated_at, null, 'updated_at must be maintained');

        // AD-6: every state mutation leaves an audit record behind — 5 status
        // transitions above plus this full update means 6 audit rows
        const updates = (await projectLogs(projectId)).filter(l =>
            /UPDATE stories/i.test(l.sql_statements_executed || '') &&
            (l.summary || '').includes(story.story_key)
        );
        assert.strictEqual(updates.length, 6, 'AC #6: every story update must append exactly one persona_logs record');
        assert.ok(updates.every(l => l.action_type), 'audit records must carry an action_type');
        assert.ok(
            updates.some(l => l.persona_name === 'winston'),
            'the audit is attributed to the assigned persona'
        );
        assert.ok(
            updates.some(l => (l.summary || '').includes("'IN_REVIEW'")),
            'the audit summary must record the status the story moved to'
        );
    });

    test('PUT /api/stories/:id returns 404 for an unknown id and 400 for invalid payload data', async () => {
        const { storyId } = await makeStory('Story Errors');

        const missing = await api('PUT', '/api/stories/story_does_not_exist', { status: 'DONE' });
        assert.strictEqual(missing.status, 404, 'AC #2: unknown story id must be a 404');
        assert.strictEqual(missing.body.ok, false);
        assert.strictEqual(missing.body.error, 'Story not found');

        const invalid = [
            { status: 'SHIPPED' },
            { status: 'NOT_A_STATUS' },
            { status: 'not-a-status' },
            { status: '' },
            { title: '   ' },
            { user_story_text: '' },
            { acceptance_criteria: 7 },
            { assigned_persona: '' },
        ];
        for (const payload of invalid) {
            const { status, body } = await api('PUT', `/api/stories/${storyId}`, payload);
            assert.strictEqual(status, 400, `payload ${JSON.stringify(payload)} must be rejected`);
            assert.strictEqual(body.ok, false);
            assert.strictEqual(typeof body.error, 'string');
        }

        // Normalizing separators must not turn the vocabulary into a suggestion:
        // a value that survives normalization and still names no status is a
        // client mistake and keeps answering 400 with the list of real ones.
        const { body: rejected } = await api('PUT', `/api/stories/${storyId}`, { status: 'NOT_A_STATUS' });
        assert.match(rejected.error, /Story status must be one of:/);
        assert.match(rejected.error, /READY_FOR_DEV/, 'the message must name the statuses that ARE accepted');

        const untouched = await api('GET', `/api/stories`);
        const row = untouched.body.data.find(s => s.id === storyId);
        assert.strictEqual(row.status, 'BACKLOG', 'a rejected status must not be persisted');
    });

    // The board, the sync scripts and the SQL console have each written a
    // different separator for the same lane at some point. The API accepts every
    // spelling that resolves onto a catalogued status and stores the canonical
    // one, so the board can keep bucketing by exact match.
    test('PUT /api/stories/:id accepts drifted status spellings and persists the canonical id', async () => {
        const { storyId } = await makeStory('Story Status Spelling');

        for (const [sent, stored] of [
            ['ready-for-dev', 'READY_FOR_DEV'],
            ['Ready For Dev', 'READY_FOR_DEV'],
            ['  in progress  ', 'IN_PROGRESS'],
            ['COMPLETED', 'DONE'],
            ['done', 'DONE'],
        ]) {
            const { status, body } = await api('PUT', `/api/stories/${storyId}`, { status: sent });
            assert.strictEqual(status, 200, `'${sent}' must be accepted: ${JSON.stringify(body)}`);
            assert.strictEqual(body.data.status, stored, `'${sent}' must persist as ${stored}`);

            const { body: reread } = await api('GET', '/api/stories');
            assert.strictEqual(
                reread.data.find(s => s.id === storyId).status,
                stored,
                `'${sent}' must be readable back as ${stored}, not as itself`
            );
        }
    });
});

// --- TASKS -------------------------------------------------------------------

describe('Tasks REST API (AC #2, #3, #4, #5, #6)', () => {
    test('GET /api/stories/:storyId/tasks returns that story\'s tasks ordered by task_order ASC', async () => {
        const { storyId } = await makeStory('Task Listing');
        const other = await makeStory('Task Listing Other');

        for (const description of ['First task', 'Second task', 'Third task']) {
            const created = await api('POST', '/api/tasks', { story_id: storyId, description });
            assert.strictEqual(created.status, 201, `task creation failed: ${JSON.stringify(created.body)}`);
        }
        await api('POST', '/api/tasks', { story_id: other.storyId, description: 'Other story task' });

        const { status, body } = await api('GET', `/api/stories/${storyId}/tasks`);
        assert.strictEqual(status, 200);
        assert.strictEqual(body.ok, true, 'response must carry the ok:true envelope flag');
        assert.ok(Array.isArray(body.data));
        assert.strictEqual(body.data.length, 3, 'only tasks belonging to the story are listed');
        assert.ok(body.data.every(t => t.story_id === storyId), 'no cross-story leakage');
        assert.deepStrictEqual(
            body.data.map(t => t.task_order),
            [1, 2, 3],
            'AC #5: tasks must come back ordered by task_order ASC'
        );
        assert.deepStrictEqual(
            body.data.map(t => t.description),
            ['First task', 'Second task', 'Third task']
        );

        const unknown = await api('GET', '/api/stories/story_ghost/tasks');
        assert.strictEqual(unknown.status, 200, 'an unknown story lists nothing rather than erroring');
        assert.deepStrictEqual(unknown.body.data, []);

        const best = await bestOfMs(() => api('GET', `/api/stories/${storyId}/tasks`));
        assert.ok(best < 20, `GET /api/stories/:storyId/tasks took ${best.toFixed(2)}ms (must be < 20ms)`);
    });

    test('POST /api/tasks creates a task, assigns task_order, and audits as @amelia', async () => {
        const { projectId, storyId } = await makeStory('Task Create');

        const created = await api('POST', '/api/tasks', {
            story_id: storyId,
            description: 'Audited Task',
            dev_notes: 'Notes captured on creation',
        });
        assert.strictEqual(created.status, 201);
        assert.strictEqual(created.body.ok, true);
        assert.ok(created.body.data.id.startsWith('task_'), `expected a task_ prefixed id, got ${created.body.data.id}`);
        assert.strictEqual(created.body.data.story_id, storyId);
        assert.strictEqual(created.body.data.description, 'Audited Task');
        assert.strictEqual(created.body.data.status, 'PENDING', 'new tasks start in PENDING');
        assert.strictEqual(created.body.data.dev_notes, 'Notes captured on creation');
        assert.strictEqual(created.body.data.task_order, 1, 'the first task of a story is order 1');

        const second = await api('POST', '/api/tasks', { story_id: storyId, description: 'Next Task' });
        assert.strictEqual(second.status, 201);
        assert.strictEqual(second.body.data.task_order, 2, 'task_order increments per story');

        // AD-6 audit trail
        const entry = (await projectLogs(projectId)).find(l => (l.summary || '').includes('Audited Task'));
        assert.ok(entry, 'AC #6: creating a task must append a persona_logs record');
        assert.strictEqual(entry.persona_name, 'amelia', 'task execution is attributed to @amelia');
        assert.strictEqual(entry.project_id, projectId, 'audit must be scoped to the owning project');
        assert.ok(entry.action_type, 'audit record must carry an action_type');
        assert.match(entry.sql_statements_executed, /INSERT INTO tasks/i, 'audit must capture the SQL executed');
    });

    test('POST /api/tasks rejects missing fields and unknown story references with HTTP 400', async () => {
        const { storyId } = await makeStory('Task Validation');

        const invalid = [
            {},
            { description: 'No story id' },
            { story_id: storyId },
            { story_id: storyId, description: '   ' },
            { story_id: storyId, description: 99 },
            { story_id: 'story_ghost', description: 'Orphan task' },
            { story_id: storyId, description: 'Bad status', status: 'DONE' },
        ];
        for (const payload of invalid) {
            const { status, body } = await api('POST', '/api/tasks', payload);
            assert.strictEqual(status, 400, `payload ${JSON.stringify(payload)} must be rejected`);
            assert.strictEqual(body.ok, false);
            assert.strictEqual(typeof body.error, 'string');
        }

        const remaining = await api('GET', `/api/stories/${storyId}/tasks`);
        assert.deepStrictEqual(remaining.body.data, [], 'rejected requests must not insert rows');
    });

    test('PUT /api/tasks/:id transitions status, updates dev_notes and updated_at, and audits', async () => {
        const { projectId, storyId } = await makeStory('Task Update');
        const created = await api('POST', '/api/tasks', { story_id: storyId, description: 'Mutable Task' });
        const taskId = created.body.data.id;

        for (const status of ['IN_PROGRESS', 'COMPLETED', 'PENDING']) {
            const res = await api('PUT', `/api/tasks/${taskId}`, { status });
            assert.strictEqual(res.status, 200, `transition to ${status} failed: ${JSON.stringify(res.body)}`);
            assert.strictEqual(res.body.ok, true);
            assert.strictEqual(res.body.data.status, status, `AC #4: status must become ${status}`);
            assert.strictEqual(res.body.data.description, 'Mutable Task', 'omitted fields must be preserved');
        }

        const notes = await api('PUT', `/api/tasks/${taskId}`, { status: 'COMPLETED', dev_notes: 'Implemented and verified' });
        assert.strictEqual(notes.status, 200);
        assert.strictEqual(notes.body.data.status, 'COMPLETED');
        assert.strictEqual(notes.body.data.dev_notes, 'Implemented and verified');
        assert.ok(notes.body.data.updated_at, 'AC #4: updated_at must be maintained');
        assert.strictEqual(notes.body.data.task_order, created.body.data.task_order, 'task_order must be stable');

        // A status-only update must not wipe the notes that were already recorded
        const statusOnly = await api('PUT', `/api/tasks/${taskId}`, { status: 'IN_PROGRESS' });
        assert.strictEqual(statusOnly.body.data.dev_notes, 'Implemented and verified', 'dev_notes must survive a status-only update');

        // AD-6: 3 transitions + the notes update + the status-only update = 5 audit rows
        const updates = (await projectLogs(projectId)).filter(l =>
            /UPDATE tasks/i.test(l.sql_statements_executed || '') && (l.summary || '').includes(taskId)
        );
        assert.strictEqual(updates.length, 5, 'AC #6: every task update must append exactly one persona_logs record');
        assert.ok(updates.every(l => l.persona_name === 'amelia'), 'task mutations are attributed to @amelia');
        assert.ok(updates.every(l => l.action_type), 'audit records must carry an action_type');
    });

    test('PUT /api/tasks/:id returns 404 for an unknown id and 400 for invalid payload data', async () => {
        const { storyId } = await makeStory('Task Errors');
        const created = await api('POST', '/api/tasks', { story_id: storyId, description: 'Error Task' });
        const taskId = created.body.data.id;

        const missing = await api('PUT', '/api/tasks/task_does_not_exist', { status: 'COMPLETED' });
        assert.strictEqual(missing.status, 404, 'AC #2: unknown task id must be a 404');
        assert.strictEqual(missing.body.ok, false);
        assert.strictEqual(missing.body.error, 'Task not found');

        const invalid = [
            { status: 'DONE' },
            { status: '' },
            { status: 42 },
            { description: '  ' },
        ];
        for (const payload of invalid) {
            const { status, body } = await api('PUT', `/api/tasks/${taskId}`, payload);
            assert.strictEqual(status, 400, `payload ${JSON.stringify(payload)} must be rejected`);
            assert.strictEqual(body.ok, false);
            assert.strictEqual(typeof body.error, 'string');
        }

        const unchanged = (await api('GET', `/api/stories/${storyId}/tasks`)).body.data[0];
        assert.strictEqual(unchanged.status, 'PENDING', 'rejected updates must not mutate the row');
        assert.strictEqual(unchanged.description, 'Error Task');
    });
});

// --- AUDIT TRAIL -------------------------------------------------------------

describe('Persona audit trail for story & task mutations (AC #6, AD-6)', () => {
    test('every mutating endpoint writes exactly one complete persona_logs row', async () => {
        const { projectId, epicId } = await makeEpic('Audit Coverage');

        const baseline = (await projectLogs(projectId)).length;

        const story = await api('POST', '/api/stories', storyPayload(epicId, { title: 'Fully Audited Story' }));
        const storyId = story.body.data.id;
        await api('PUT', `/api/stories/${storyId}`, { status: 'IN_PROGRESS' });
        const task = await api('POST', '/api/tasks', { story_id: storyId, description: 'Fully Audited Task' });
        await api('PUT', `/api/tasks/${task.body.data.id}`, { status: 'COMPLETED' });

        const logs = await projectLogs(projectId);
        assert.strictEqual(logs.length - baseline, 4, 'four mutations must produce exactly four audit rows');

        // AC #6: each row must carry persona_name, action_type, summary, executed SQL and project_id
        for (const entry of logs.slice(baseline)) {
            assert.strictEqual(entry.project_id, projectId, 'audit rows must be scoped to the project');
            assert.ok(entry.persona_name, 'audit row must name the acting persona');
            assert.ok(entry.action_type, 'audit row must carry an action_type');
            assert.ok(entry.summary, 'audit row must carry a human-readable summary');
            assert.ok(entry.sql_statements_executed, 'audit row must capture the SQL executed');
            assert.ok(entry.timestamp, 'audit row must be timestamped');
        }

        const sql = logs.slice(baseline).map(l => l.sql_statements_executed).join('\n');
        assert.match(sql, /INSERT INTO stories/i);
        assert.match(sql, /UPDATE stories/i);
        assert.match(sql, /INSERT INTO tasks/i);
        assert.match(sql, /UPDATE tasks/i);

        // Rejected requests must never leave an audit record behind
        const beforeRejects = (await projectLogs(projectId)).length;
        await api('POST', '/api/stories', storyPayload(epicId, { title: '' }));
        await api('PUT', `/api/stories/${storyId}`, { status: 'NOPE' });
        await api('POST', '/api/tasks', { story_id: storyId });
        await api('PUT', `/api/tasks/${task.body.data.id}`, { status: 'NOPE' });
        assert.strictEqual(
            (await projectLogs(projectId)).length,
            beforeRejects,
            'rejected mutations must not be audited'
        );
    });
});

// --- LATENCY -----------------------------------------------------------------

describe('Story & task mutation latency (AC #1, #4, NFR-2)', () => {
    test('every story and task mutation round-trip completes in < 20ms', async () => {
        const { epicId } = await makeEpic('Latency');

        const postStory = await bestOfMs(i =>
            api('POST', '/api/stories', storyPayload(epicId, { title: `Latency Story ${i}` })));
        assert.ok(postStory < 20, `POST /api/stories took ${postStory.toFixed(2)}ms (must be < 20ms)`);

        const target = await api('POST', '/api/stories', storyPayload(epicId, { title: 'Latency Target Story' }));
        const storyId = target.body.data.id;

        const putStory = await bestOfMs(i => api('PUT', `/api/stories/${storyId}`, {
            status: i % 2 === 0 ? 'IN_PROGRESS' : 'IN_REVIEW',
        }));
        assert.ok(putStory < 20, `PUT /api/stories/:id took ${putStory.toFixed(2)}ms (must be < 20ms)`);

        const postTask = await bestOfMs(i =>
            api('POST', '/api/tasks', { story_id: storyId, description: `Latency Task ${i}` }));
        assert.ok(postTask < 20, `POST /api/tasks took ${postTask.toFixed(2)}ms (must be < 20ms)`);

        const taskId = (await api('POST', '/api/tasks', { story_id: storyId, description: 'Latency Target Task' })).body.data.id;
        const putTask = await bestOfMs(i => api('PUT', `/api/tasks/${taskId}`, {
            status: i % 2 === 0 ? 'IN_PROGRESS' : 'COMPLETED',
            dev_notes: `pass ${i}`,
        }));
        assert.ok(putTask < 20, `PUT /api/tasks/:id took ${putTask.toFixed(2)}ms (must be < 20ms)`);
    });
});

// --- RESILIENCE --------------------------------------------------------------

describe('Story & task API resilience (AC #3)', () => {
    test('invalid input never crashes the server process', async () => {
        await api('POST', '/api/stories', {});
        await api('POST', '/api/stories', { epic_id: 'epic_ghost', title: {} });
        await api('PUT', '/api/stories/story_ghost', { status: [] });
        await api('POST', '/api/tasks', { story_id: null });
        await api('PUT', '/api/tasks/task_ghost', { dev_notes: {} });

        // A malformed body must be answered by the JSON error handler, not a crash
        const malformed = await fetch(`${base}/api/tasks`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{ not valid json',
        });
        assert.ok(malformed.status >= 400 && malformed.status < 500, 'malformed JSON must be a 4xx, not a crash');
        assert.ok((await malformed.json()).error, 'malformed JSON must still answer with a JSON error');

        const health = await fetch(`${base}/api/health`);
        assert.strictEqual(health.status, 200, 'server must survive every rejected request');
    });
});
