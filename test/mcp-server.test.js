const { test } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');

const MCP_SERVER = path.join(__dirname, '..', 'server', 'mcp.js');
const CLI = path.join(__dirname, '..', 'bin', 'myvibe.js');

function freshDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-mcp-test-'));
}

function openDb(dir) {
    return new Database(path.join(dir, '.vibe', 'project.db'), { readonly: true });
}

// Spawns the given entry script in `cwd`, writes each message as a
// line-delimited JSON-RPC frame to stdin, closes stdin, and resolves with
// the parsed stdout responses plus exit metadata once the process exits.
function mcpSession(cwd, messages, entry = MCP_SERVER, extraArgs = []) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [entry, ...extraArgs], { cwd });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk) => { stdout += chunk; });
        child.stderr.on('data', (chunk) => { stderr += chunk; });
        child.on('error', reject);

        const timer = setTimeout(() => {
            child.kill();
            reject(new Error(`MCP server timed out. stdout: ${stdout}\nstderr: ${stderr}`));
        }, 15000);

        child.on('exit', (code) => {
            clearTimeout(timer);
            const responses = stdout
                .split(/\r?\n/)
                .filter((line) => line.trim() !== '')
                .map((line) => {
                    try {
                        return JSON.parse(line);
                    } catch {
                        return { __unparseable: line };
                    }
                });
            resolve({ code, responses, stdout, stderr });
        });

        for (const msg of messages) {
            child.stdin.write(JSON.stringify(msg) + '\n');
        }
        child.stdin.end();
    });
}

const INIT_MSG = {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'test-client', version: '1.0.0' },
    },
};
const INITIALIZED_NOTIFICATION = { jsonrpc: '2.0', method: 'notifications/initialized' };

function findById(responses, id) {
    return responses.find((r) => r.id === id);
}

// tools/call results wrap the payload as MCP text content — parse it back out
function toolPayload(response) {
    assert.ok(response.result, `expected result on response: ${JSON.stringify(response)}`);
    assert.ok(Array.isArray(response.result.content), 'tools/call result must have content array');
    assert.strictEqual(response.result.content[0].type, 'text');
    return JSON.parse(response.result.content[0].text);
}

test('AC1/AC5: initialize handshake returns serverInfo and tools capability', async (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const { code, responses } = await mcpSession(dir, [INIT_MSG, INITIALIZED_NOTIFICATION]);
    assert.strictEqual(code, 0, 'server must exit cleanly when stdin closes');

    const init = findById(responses, 1);
    assert.ok(init, 'no response to initialize request');
    assert.strictEqual(init.jsonrpc, '2.0');
    assert.ok(init.result.protocolVersion, 'initialize result must include protocolVersion');
    assert.strictEqual(init.result.serverInfo.name, 'sqlite-mcp');
    assert.ok(init.result.capabilities.tools, 'server must advertise tools capability');
});

test('AC1: tools/list exposes vibe_execute_sql, vibe_read_stories, vibe_log_persona_action', async (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const { responses } = await mcpSession(dir, [
        INIT_MSG,
        INITIALIZED_NOTIFICATION,
        { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    ]);

    const list = findById(responses, 2);
    assert.ok(list, 'no response to tools/list');
    const tools = list.result.tools;
    const names = tools.map((tool) => tool.name);
    assert.deepStrictEqual(
        names.sort(),
        ['vibe_execute_sql', 'vibe_log_persona_action', 'vibe_read_stories'],
        'exactly the three vibe tools must be registered'
    );
    for (const tool of tools) {
        assert.ok(tool.description, `${tool.name} must have a description`);
        assert.strictEqual(tool.inputSchema.type, 'object', `${tool.name} must define an object inputSchema`);
        assert.ok(tool.inputSchema.properties, `${tool.name} must define inputSchema properties`);
    }
});

test('AC2: vibe_execute_sql runs SELECT returning columns and rows', async (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const { responses } = await mcpSession(dir, [
        INIT_MSG,
        INITIALIZED_NOTIFICATION,
        {
            jsonrpc: '2.0', id: 3, method: 'tools/call',
            params: { name: 'vibe_execute_sql', arguments: { sql: 'SELECT id, name, status FROM projects' } },
        },
    ]);

    const payload = toolPayload(findById(responses, 3));
    assert.strictEqual(payload.ok, true);
    assert.deepStrictEqual(payload.columns, ['id', 'name', 'status']);
    assert.ok(Array.isArray(payload.rows) && payload.rows.length >= 1, 'seeded project row expected');
    assert.strictEqual(payload.rows[0].id, 'proj_myvibe');
});

test('AC2/AD-6: vibe_execute_sql runs UPDATE, reports changes, and audit-logs the mutation', async (t) => {
    const dir = freshDir();
    let db;
    t.after(() => {
        if (db) db.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const { responses } = await mcpSession(dir, [
        INIT_MSG,
        INITIALIZED_NOTIFICATION,
        {
            jsonrpc: '2.0', id: 4, method: 'tools/call',
            params: {
                name: 'vibe_execute_sql',
                arguments: { sql: "UPDATE stories SET status = 'DONE' WHERE story_key = ?", params: ['STORY-102'] },
            },
        },
    ]);

    const payload = toolPayload(findById(responses, 4));
    assert.strictEqual(payload.ok, true);
    assert.strictEqual(payload.changes, 1, 'exactly one story row must be updated');

    db = openDb(dir);
    const story = db.prepare("SELECT status FROM stories WHERE story_key = 'STORY-102'").get();
    assert.strictEqual(story.status, 'DONE', 'mutation must be persisted to .vibe/project.db');

    const audit = db.prepare(
        "SELECT * FROM persona_logs WHERE sql_statements_executed LIKE '%UPDATE stories%'"
    ).get();
    assert.ok(audit, 'AD-6: state-mutating SQL via vibe_execute_sql must insert a persona_logs record');
});

test('AC2/AC5: vibe_execute_sql returns formatted SQL error without crashing the stream', async (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const { code, responses } = await mcpSession(dir, [
        INIT_MSG,
        INITIALIZED_NOTIFICATION,
        {
            jsonrpc: '2.0', id: 5, method: 'tools/call',
            params: { name: 'vibe_execute_sql', arguments: { sql: 'SELECT * FROM no_such_table' } },
        },
        { jsonrpc: '2.0', id: 6, method: 'ping', params: {} },
    ]);

    const errResponse = findById(responses, 5);
    assert.strictEqual(errResponse.result.isError, true, 'SQL failure must be flagged isError');
    const payload = toolPayload(errResponse);
    assert.strictEqual(payload.ok, false);
    assert.match(payload.error, /no_such_table/i, 'error message must describe the SQL failure');

    // The stream must survive the error: ping still answered, clean exit
    assert.ok(findById(responses, 6), 'server must keep serving requests after a SQL error');
    assert.strictEqual(code, 0);
});

test('AC3: vibe_read_stories filters by status and returns tasks as subtask breakdowns', async (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const { responses } = await mcpSession(dir, [
        INIT_MSG,
        INITIALIZED_NOTIFICATION,
        {
            jsonrpc: '2.0', id: 7, method: 'tools/call',
            params: { name: 'vibe_read_stories', arguments: { status: 'IN_PROGRESS' } },
        },
        {
            jsonrpc: '2.0', id: 8, method: 'tools/call',
            params: { name: 'vibe_read_stories', arguments: { story_key: 'STORY-102' } },
        },
    ]);

    const byStatus = toolPayload(findById(responses, 7));
    assert.strictEqual(byStatus.ok, true);
    assert.ok(byStatus.count >= 2, 'seed data has at least two IN_PROGRESS stories');
    assert.strictEqual(byStatus.count, byStatus.stories.length);
    for (const story of byStatus.stories) {
        assert.strictEqual(story.status, 'IN_PROGRESS', 'status filter must be applied');
        assert.ok(Array.isArray(story.tasks), 'each story must include its tasks array');
    }

    const byKey = toolPayload(findById(responses, 8));
    assert.strictEqual(byKey.count, 1);
    assert.strictEqual(byKey.stories[0].story_key, 'STORY-102');
    assert.ok(byKey.stories[0].tasks.length >= 2, 'STORY-102 seed tasks must be attached');
});

test('AC4: vibe_log_persona_action inserts a persona_logs record and returns its id', async (t) => {
    const dir = freshDir();
    let db;
    t.after(() => {
        if (db) db.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const { responses } = await mcpSession(dir, [
        INIT_MSG,
        INITIALIZED_NOTIFICATION,
        {
            jsonrpc: '2.0', id: 9, method: 'tools/call',
            params: {
                name: 'vibe_log_persona_action',
                arguments: {
                    persona_name: 'amelia',
                    action_type: 'CODE_IMPL',
                    summary: 'Implemented MCP tool server',
                    sql_statements_executed: "UPDATE stories SET status = 'DONE'",
                },
            },
        },
    ]);

    const payload = toolPayload(findById(responses, 9));
    assert.strictEqual(payload.ok, true);
    assert.ok(payload.log_id, 'log_id must be returned');
    assert.match(payload.message, /logged/i);

    db = openDb(dir);
    const row = db.prepare('SELECT * FROM persona_logs WHERE id = ?').get(payload.log_id);
    assert.ok(row, 'persona_logs record must exist for returned log_id');
    assert.strictEqual(row.persona_name, 'amelia');
    assert.strictEqual(row.action_type, 'CODE_IMPL');
    assert.strictEqual(row.summary, 'Implemented MCP tool server');
    assert.strictEqual(row.sql_statements_executed, "UPDATE stories SET status = 'DONE'");
});

test('AC4: vibe_log_persona_action rejects missing required fields as tool error', async (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const { responses } = await mcpSession(dir, [
        INIT_MSG,
        INITIALIZED_NOTIFICATION,
        {
            jsonrpc: '2.0', id: 10, method: 'tools/call',
            params: { name: 'vibe_log_persona_action', arguments: { persona_name: 'amelia' } },
        },
    ]);

    const response = findById(responses, 10);
    assert.strictEqual(response.result.isError, true);
    const payload = toolPayload(response);
    assert.strictEqual(payload.ok, false);
    assert.match(payload.error, /action_type|summary|required/i);
});

test('AC5: malformed JSON line gets -32700, unknown method gets -32601, unknown tool errors — all without crashing', async (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const child = spawn(process.execPath, [MCP_SERVER], { cwd: dir });
    let stdout = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    const exited = new Promise((resolve) => child.on('exit', resolve));

    child.stdin.write('this is { not json\n');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'no/such/method', params: {} }) + '\n');
    child.stdin.write(JSON.stringify({
        jsonrpc: '2.0', id: 12, method: 'tools/call',
        params: { name: 'no_such_tool', arguments: {} },
    }) + '\n');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 13, method: 'ping', params: {} }) + '\n');
    child.stdin.end();

    const code = await exited;
    const responses = stdout.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));

    const parseErr = responses.find((r) => r.error && r.error.code === -32700);
    assert.ok(parseErr, 'malformed JSON must yield a -32700 parse error response');

    const methodErr = findById(responses, 11);
    assert.strictEqual(methodErr.error.code, -32601, 'unknown method must yield -32601');

    const toolErr = findById(responses, 12);
    assert.ok(
        toolErr.error || toolErr.result.isError,
        'unknown tool must yield an error response'
    );

    assert.ok(findById(responses, 13), 'server must still answer ping after all the errors');
    assert.strictEqual(code, 0, 'process must exit cleanly, never crash');
});

test('AC6: `myvibe mcp` CLI command launches the stdio JSON-RPC loop', async (t) => {
    const dir = freshDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const { code, responses, stdout } = await mcpSession(dir, [
        INIT_MSG,
        INITIALIZED_NOTIFICATION,
        { jsonrpc: '2.0', id: 14, method: 'tools/list', params: {} },
    ], CLI, ['mcp']);

    assert.strictEqual(code, 0, 'myvibe mcp must exit cleanly on stdin close');
    const unparseable = responses.filter((r) => r.__unparseable);
    assert.deepStrictEqual(unparseable, [], `stdout must stay pure JSON-RPC, got: ${stdout}`);

    const list = findById(responses, 14);
    assert.ok(list, 'tools/list must be answered through the CLI entry point');
    assert.strictEqual(list.result.tools.length, 3);
});

test('AC6: package.json wires the mcp npm script and sqlite-mcp bin entry', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    assert.strictEqual(pkg.scripts.mcp, 'node server/mcp.js', 'npm run mcp must launch server/mcp.js');
    assert.ok(pkg.bin['sqlite-mcp'], 'sqlite-mcp bin entry must exist');
    assert.match(pkg.bin['sqlite-mcp'], /server\/mcp\.js$/, 'sqlite-mcp bin must point at server/mcp.js');
});
