const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SERVER_MODULE = path.join(__dirname, '..', 'server', 'index.js');
// Dedicated port band for this file so it can run alongside the other suites
const PORT = 3500 + (process.pid % 90);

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

// Runs a query through the console endpoint and returns the rows, so audit
// assertions can read persona_logs directly instead of via the capped
// /api/persona-logs listing (50-row limit + 1s timestamp resolution).
async function sqlRows(sql) {
    const { status, body } = await api('POST', '/api/sql/execute', { sql });
    assert.strictEqual(status, 200, `query failed: ${JSON.stringify(body)}`);
    return body.data.rows;
}

async function projectLogs(projectId) {
    return sqlRows(`SELECT * FROM persona_logs WHERE project_id = '${projectId}'`);
}

// The SQL console is not project-scoped — it audits against the default
// project — so its trail is read by persona instead of by project_id.
async function consoleLogs() {
    return sqlRows(`SELECT * FROM persona_logs WHERE persona_name = 'sql_console' ORDER BY id ASC`);
}

// Creates a throwaway project and returns its id
async function makeProject(label) {
    const proj = await api('POST', '/api/projects', { name: `${label} Project` });
    assert.strictEqual(proj.status, 201, `project creation failed: ${JSON.stringify(proj.body)}`);
    return proj.body.data.id;
}

function invariantPayload(overrides = {}) {
    return {
        category: 'DATA_MODEL',
        rule_title: 'An Invariant Rule',
        rule_description: 'All state must live in .vibe/project.db',
        rationale: 'Eliminates context drift',
        ...overrides,
    };
}

const mdPath = () => path.join(dir, 'MYVIBE.md');

// --- lifecycle ---------------------------------------------------------------

before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-inv-sql-'));
    const started = await startServer(dir, PORT);
    child = started.proc;
    base = started.url;
});

after(async () => {
    await stopServer(child);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
});

// --- ARCHITECTURE INVARIANTS -------------------------------------------------

describe('Architecture Invariants REST API (AC #1, #2)', () => {
    test('GET /api/invariants returns every invariant in the standard envelope, newest first', async () => {
        const { status, body } = await api('GET', '/api/invariants');
        assert.strictEqual(status, 200);
        assert.strictEqual(body.ok, true, 'AC #1: response must carry the ok:true envelope flag');
        assert.ok(Array.isArray(body.data), 'AC #1: data must be an array of invariants');
        assert.ok(body.data.length >= 2, 'the seeded invariants must be listed');

        const stamps = body.data.map(i => i.created_at);
        const sorted = [...stamps].sort().reverse();
        assert.deepStrictEqual(stamps, sorted, 'AC #1: invariants must be ordered by created_at DESC');

        const best = await bestOfMs(() => api('GET', '/api/invariants'));
        assert.ok(best < 20, `GET /api/invariants took ${best.toFixed(2)}ms (must be < 20ms)`);
    });

    test('GET /api/invariants?project_id=... returns only that project\'s invariants', async () => {
        const projectId = await makeProject('Invariant Filter');
        const created = await api('POST', '/api/invariants', invariantPayload({
            project_id: projectId,
            rule_title: 'Scoped Rule',
        }));
        assert.strictEqual(created.status, 201, `invariant creation failed: ${JSON.stringify(created.body)}`);

        const { status, body } = await api('GET', `/api/invariants?project_id=${projectId}`);
        assert.strictEqual(status, 200);
        assert.strictEqual(body.ok, true);
        assert.strictEqual(body.data.length, 1, 'AC #1: the filter must exclude other projects');
        assert.strictEqual(body.data[0].id, created.body.data.id);
        assert.ok(
            body.data.every(i => i.project_id === projectId),
            'AC #1: no cross-project leakage'
        );

        const unknown = await api('GET', '/api/invariants?project_id=proj_ghost');
        assert.strictEqual(unknown.status, 200, 'an unknown project lists nothing rather than erroring');
        assert.deepStrictEqual(unknown.body.data, []);
    });

    test('POST /api/invariants inserts the rule, audits as @winston, and returns HTTP 201', async () => {
        const projectId = await makeProject('Invariant Create');

        const created = await api('POST', '/api/invariants', invariantPayload({
            project_id: projectId,
            rule_title: 'Audited Invariant',
        }));
        assert.strictEqual(created.status, 201, 'AC #2: a valid invariant must answer 201 Created');
        assert.strictEqual(created.body.ok, true);
        assert.ok(created.body.data.id.startsWith('inv_'), `expected an inv_ prefixed id, got ${created.body.data.id}`);
        assert.strictEqual(created.body.data.project_id, projectId);
        assert.strictEqual(created.body.data.category, 'DATA_MODEL');
        assert.strictEqual(created.body.data.rule_title, 'Audited Invariant');
        assert.strictEqual(created.body.data.rule_description, 'All state must live in .vibe/project.db');
        assert.strictEqual(created.body.data.rationale, 'Eliminates context drift');
        assert.ok(created.body.data.created_at, 'the stored row must be timestamped');

        // AD-6 audit trail
        const entry = (await projectLogs(projectId)).find(l => (l.summary || '').includes('Audited Invariant'));
        assert.ok(entry, 'AC #2: creating an invariant must append a persona_logs record');
        assert.strictEqual(entry.persona_name, 'winston', 'AD-6: invariants are attributed to @winston');
        assert.strictEqual(entry.action_type, 'ARCH_DESIGN', 'AD-6: the action type must be ARCH_DESIGN');
        assert.strictEqual(entry.project_id, projectId, 'audit must be scoped to the owning project');
        assert.match(
            entry.sql_statements_executed,
            /INSERT INTO architecture_invariants/i,
            'AD-6: the audit must capture the SQL executed'
        );

        const best = await bestOfMs(i => api('POST', '/api/invariants', invariantPayload({
            project_id: projectId,
            rule_title: `Latency Rule ${i}`,
        })));
        assert.ok(best < 20, `POST /api/invariants took ${best.toFixed(2)}ms (must be < 20ms)`);
    });

    test('POST /api/invariants applies defaults for category, rationale and project_id', async () => {
        const created = await api('POST', '/api/invariants', {
            rule_title: 'Defaulted Rule',
            rule_description: 'Defaults must be applied',
        });
        assert.strictEqual(created.status, 201, `creation failed: ${JSON.stringify(created.body)}`);
        assert.strictEqual(created.body.data.category, 'GENERAL', 'category defaults to GENERAL');
        assert.strictEqual(created.body.data.rationale, '', 'rationale defaults to an empty string');
        assert.strictEqual(created.body.data.project_id, 'proj_myvibe', 'project_id defaults to proj_myvibe');
    });

    test('POST /api/invariants rejects missing required fields and unknown projects with HTTP 400', async () => {
        const before = (await api('GET', '/api/invariants')).body.data.length;

        const invalid = [
            {},
            invariantPayload({ rule_title: undefined }),
            invariantPayload({ rule_title: '   ' }),
            invariantPayload({ rule_title: 42 }),
            invariantPayload({ rule_description: undefined }),
            invariantPayload({ rule_description: '' }),
            invariantPayload({ rule_description: { nope: true } }),
            invariantPayload({ project_id: 'proj_ghost' }),
        ];
        for (const payload of invalid) {
            const { status, body } = await api('POST', '/api/invariants', payload);
            assert.strictEqual(status, 400, `payload ${JSON.stringify(payload)} must be rejected`);
            assert.strictEqual(body.ok, false, 'AC #2: error responses must carry ok:false');
            assert.strictEqual(typeof body.error, 'string', 'AC #2: error responses must carry a message');
        }

        const after = (await api('GET', '/api/invariants')).body.data.length;
        assert.strictEqual(after, before, 'rejected requests must not insert rows');

        const health = await fetch(`${base}/api/health`);
        assert.strictEqual(health.status, 200, 'rejected requests must never crash the server');
    });
});

// --- INTERACTIVE SQL CONSOLE -------------------------------------------------

describe('Interactive SQL execution API — reads (AC #3)', () => {
    test('POST /api/sql/execute returns typed SELECT results with columns and timing', async () => {
        const { status, body } = await api('POST', '/api/sql/execute', {
            sql: 'SELECT id, story_key, title FROM stories ORDER BY story_key ASC;',
        });
        assert.strictEqual(status, 200, `query failed: ${JSON.stringify(body)}`);
        assert.strictEqual(body.ok, true, 'AC #3: responses use the standard envelope');
        assert.strictEqual(body.data.type, 'SELECT');
        assert.deepStrictEqual(body.data.columns, ['id', 'story_key', 'title'], 'AC #3: columns must be reported');
        assert.ok(Array.isArray(body.data.rows), 'AC #3: rows must be an array');
        assert.strictEqual(body.data.rowsCount, body.data.rows.length, 'AC #3: rowsCount must match the rows');
        assert.ok(body.data.rowsCount > 0, 'the seeded stories must come back');
        assert.strictEqual(typeof body.data.executionTimeMs, 'number', 'UX-DR-10: executionTimeMs must be reported');
        assert.ok(body.data.executionTimeMs >= 0 && body.data.executionTimeMs < 20,
            `executionTimeMs was ${body.data.executionTimeMs} (must be a sane sub-20ms duration)`);
    });

    test('columns are reported even when a SELECT matches no rows', async () => {
        const { status, body } = await api('POST', '/api/sql/execute', {
            sql: 'SELECT id, category, rule_title FROM architecture_invariants WHERE 1 = 0',
        });
        assert.strictEqual(status, 200, `query failed: ${JSON.stringify(body)}`);
        assert.strictEqual(body.data.type, 'SELECT');
        assert.strictEqual(body.data.rowsCount, 0);
        assert.deepStrictEqual(body.data.rows, []);
        assert.deepStrictEqual(
            body.data.columns,
            ['id', 'category', 'rule_title'],
            'AC #3: columns come from the statement, not from the first row'
        );
    });

    test('PRAGMA, WITH and EXPLAIN statements are treated as reads', async () => {
        const reads = [
            'PRAGMA foreign_keys;',
            'WITH open_stories AS (SELECT * FROM stories WHERE status != \'DONE\') SELECT COUNT(*) AS n FROM open_stories',
            'EXPLAIN SELECT * FROM stories',
        ];
        for (const sql of reads) {
            const { status, body } = await api('POST', '/api/sql/execute', { sql });
            assert.strictEqual(status, 200, `${sql} failed: ${JSON.stringify(body)}`);
            assert.strictEqual(body.data.type, 'SELECT', `AC #3: '${sql}' must be classified as a read`);
            assert.ok(Array.isArray(body.data.columns), 'reads must report columns');
            assert.ok(Array.isArray(body.data.rows), 'reads must report rows');
        }
    });

    test('the legacy /api/sql route stays available and behaves identically', async () => {
        const sql = 'SELECT id, rule_title FROM architecture_invariants ORDER BY id ASC';
        const alias = await api('POST', '/api/sql', { sql });
        const canonical = await api('POST', '/api/sql/execute', { sql });

        assert.strictEqual(alias.status, 200, `alias failed: ${JSON.stringify(alias.body)}`);
        assert.strictEqual(alias.body.ok, true, 'AC #3: the alias uses the same envelope');
        assert.strictEqual(alias.body.data.type, canonical.body.data.type);
        assert.deepStrictEqual(alias.body.data.columns, canonical.body.data.columns);
        assert.deepStrictEqual(alias.body.data.rows, canonical.body.data.rows);
        assert.strictEqual(alias.body.data.rowsCount, canonical.body.data.rowsCount);
    });

    test('SELECT round-trips complete in < 20ms (NFR-2)', async () => {
        const best = await bestOfMs(() => api('POST', '/api/sql/execute', {
            sql: 'SELECT * FROM stories',
        }));
        assert.ok(best < 20, `POST /api/sql/execute (SELECT) took ${best.toFixed(2)}ms (must be < 20ms)`);
    });
});

describe('Interactive SQL execution API — mutations (AC #4)', () => {
    test('a mutation reports changes/lastInsertRowid and writes a sql_console audit record', async () => {
        const projectId = await makeProject('SQL Mutation');
        const before = (await consoleLogs()).length;

        const insert = await api('POST', '/api/sql/execute', {
            sql: `INSERT INTO architecture_invariants (id, project_id, category, rule_title, rule_description)
                  VALUES ('inv_sqlcon', '${projectId}', 'AI_PROTOCOL', 'Console Rule', 'Inserted from the SQL console')`,
        });
        assert.strictEqual(insert.status, 200, `mutation failed: ${JSON.stringify(insert.body)}`);
        assert.strictEqual(insert.body.ok, true, 'AC #4: mutations use the standard envelope');
        assert.strictEqual(insert.body.data.type, 'MUTATION');
        assert.strictEqual(insert.body.data.changes, 1, 'AC #4: changes must report affected rows');
        assert.strictEqual(typeof insert.body.data.lastInsertRowid, 'number', 'AC #4: lastInsertRowid must be reported');
        assert.strictEqual(typeof insert.body.data.executionTimeMs, 'number', 'AC #4: executionTimeMs must be reported');

        const update = await api('POST', '/api/sql/execute', {
            sql: `UPDATE architecture_invariants SET rationale = 'Updated by console' WHERE id = 'inv_sqlcon'`,
        });
        assert.strictEqual(update.body.data.type, 'MUTATION');
        assert.strictEqual(update.body.data.changes, 1);

        const del = await api('POST', '/api/sql/execute', {
            sql: `DELETE FROM architecture_invariants WHERE id = 'inv_sqlcon'`,
        });
        assert.strictEqual(del.body.data.type, 'MUTATION');
        assert.strictEqual(del.body.data.changes, 1);

        // AD-6: INSERT/UPDATE/DELETE each leave exactly one audit record behind
        const logs = await consoleLogs();
        const fresh = logs.slice(before);
        assert.strictEqual(logs.length - before, 3, 'AC #4: each mutation must append exactly one audit record');
        for (const entry of fresh) {
            assert.strictEqual(entry.persona_name, 'sql_console', 'AD-6: console mutations are attributed to sql_console');
            assert.strictEqual(entry.action_type, 'MUTATION', 'AD-6: the action type must be MUTATION');
            assert.ok(entry.summary, 'AD-6: the audit must carry a summary');
            assert.ok(entry.project_id, 'AD-6: the audit must be scoped to a project');
            assert.ok(entry.timestamp, 'AD-6: the audit must be timestamped');
        }
        const auditedSql = fresh.map(l => l.sql_statements_executed).join('\n');
        assert.match(auditedSql, /INSERT INTO architecture_invariants/i,
            'AD-6: the audit must capture the executed SQL verbatim');
        assert.match(auditedSql, /UPDATE architecture_invariants/i);
        assert.match(auditedSql, /DELETE FROM architecture_invariants/i);
    });

    test('a rejected mutation writes no audit record', async () => {
        const projectId = await makeProject('SQL Rejected Mutation');
        const before = (await consoleLogs()).length;

        const bad = await api('POST', '/api/sql/execute', {
            sql: `INSERT INTO architecture_invariants (id, project_id, rule_title) VALUES ('inv_bad', '${projectId}', 'Missing NOT NULL columns')`,
        });
        assert.strictEqual(bad.status, 400, 'a constraint violation must be a 400');

        assert.strictEqual(
            (await consoleLogs()).length,
            before,
            'AD-6: a failed mutation must not be audited'
        );
    });
});

describe('Interactive SQL execution API — DDL regeneration (AC #5)', () => {
    test('DDL through /api/sql/execute regenerates the MYVIBE.md prompt bridge', async () => {
        assert.ok(fs.existsSync(mdPath()), 'server startup must have generated MYVIBE.md');
        assert.ok(!/sql_exec_probe/.test(fs.readFileSync(mdPath(), 'utf-8')), 'probe table must not pre-exist');

        const created = await api('POST', '/api/sql/execute', {
            sql: 'CREATE TABLE sql_exec_probe (id TEXT PRIMARY KEY, note TEXT)',
        });
        assert.strictEqual(created.status, 200, `DDL failed: ${JSON.stringify(created.body)}`);
        assert.strictEqual(created.body.ok, true);
        assert.strictEqual(typeof created.body.data.executionTimeMs, 'number');
        assert.match(
            fs.readFileSync(mdPath(), 'utf-8'),
            /CREATE TABLE IF NOT EXISTS sql_exec_probe\b/,
            'AC #5: CREATE TABLE must re-render MYVIBE.md from the live schema'
        );

        const altered = await api('POST', '/api/sql/execute', {
            sql: 'ALTER TABLE sql_exec_probe ADD COLUMN severity TEXT',
        });
        assert.strictEqual(altered.status, 200, `ALTER failed: ${JSON.stringify(altered.body)}`);
        assert.match(
            fs.readFileSync(mdPath(), 'utf-8'),
            /severity TEXT/,
            'AC #5: ALTER TABLE must re-render MYVIBE.md'
        );

        // Non-DDL statements must leave the bridge untouched
        const mtimeBefore = fs.statSync(mdPath()).mtimeMs;
        await api('POST', '/api/sql/execute', { sql: `INSERT INTO sql_exec_probe (id, note) VALUES ('p1', 'x')` });
        await api('POST', '/api/sql/execute', { sql: 'SELECT * FROM sql_exec_probe' });
        assert.strictEqual(
            fs.statSync(mdPath()).mtimeMs,
            mtimeBefore,
            'AC #5: only structural statements trigger regeneration'
        );

        const dropped = await api('POST', '/api/sql/execute', { sql: 'DROP TABLE sql_exec_probe' });
        assert.strictEqual(dropped.status, 200, `DROP failed: ${JSON.stringify(dropped.body)}`);
        assert.ok(
            !/sql_exec_probe/.test(fs.readFileSync(mdPath(), 'utf-8')),
            'AC #5: DROP TABLE must re-render MYVIBE.md without the table'
        );
    });
});

describe('Interactive SQL execution API — error handling (AC #6)', () => {
    test('malformed SQL answers HTTP 400 with a descriptive SQLite error and never crashes', async () => {
        const broken = [
            'SELCT * FROM stories',
            'SELECT * FROM table_that_does_not_exist',
            'INSERT INTO stories (nope) VALUES (1)',
            'DROP TABLE not_a_real_table',
            ';;;',
        ];
        for (const sql of broken) {
            const { status, body } = await api('POST', '/api/sql/execute', { sql });
            assert.strictEqual(status, 400, `'${sql}' must answer 400`);
            assert.strictEqual(body.ok, false, 'AC #6: error responses must carry ok:false');
            assert.match(body.error, /^SQLite Error: /, 'AC #6: errors must be labelled as SQLite errors');
        }

        const health = await fetch(`${base}/api/health`);
        assert.strictEqual(health.status, 200, 'AC #6: a bad query must never crash the server process');
    });

    test('a missing, blank or non-string sql parameter answers HTTP 400', async () => {
        const invalid = [{}, { sql: '' }, { sql: '   ' }, { sql: 42 }, { sql: null }, { sql: ['SELECT 1'] }];
        for (const payload of invalid) {
            const { status, body } = await api('POST', '/api/sql/execute', payload);
            assert.strictEqual(status, 400, `payload ${JSON.stringify(payload)} must be rejected`);
            assert.strictEqual(body.ok, false);
            assert.strictEqual(typeof body.error, 'string');
        }

        // A malformed body must be answered by the JSON error handler, not a crash
        const malformed = await fetch(`${base}/api/sql/execute`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{ not valid json',
        });
        assert.ok(malformed.status >= 400 && malformed.status < 500, 'malformed JSON must be a 4xx, not a crash');
        assert.strictEqual((await malformed.json()).ok, false, 'malformed JSON must still answer with a JSON error');

        const health = await fetch(`${base}/api/health`);
        assert.strictEqual(health.status, 200, 'server must survive every rejected request');
    });
});
