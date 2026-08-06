#!/usr/bin/env node

// sqlite-mcp — Local MCP-compliant tool server over .vibe/project.db (AD-4).
// Transport: line-delimited JSON-RPC 2.0 on stdio. stdout carries ONLY
// JSON-RPC frames; all diagnostics go to stderr so MCP clients can parse
// the stream safely.

const readline = require('node:readline');
const { v4: uuidv4 } = require('uuid');
const db = require('./db');
const { STATUS_IDS, normalizeStatus } = require('./story-statuses');

const SERVER_INFO = { name: 'sqlite-mcp', version: '1.0.0' };
const PROTOCOL_VERSION = '2024-11-05';

const JSONRPC_PARSE_ERROR = -32700;
const JSONRPC_METHOD_NOT_FOUND = -32601;
const JSONRPC_INVALID_PARAMS = -32602;
const JSONRPC_INTERNAL_ERROR = -32603;

// ---------------------------------------------------------------------------
// Tool schemas (tools/list contract)
// ---------------------------------------------------------------------------

const TOOLS = [
    {
        name: 'vibe_execute_sql',
        description: 'Execute a raw SQL query or mutation (SELECT, INSERT, UPDATE, DELETE) against .vibe/project.db.',
        inputSchema: {
            type: 'object',
            properties: {
                sql: { type: 'string', description: 'SQL statement to execute' },
                params: { type: 'array', description: 'Optional SQL bind parameters' },
            },
            required: ['sql'],
        },
    },
    {
        name: 'vibe_read_stories',
        description: 'Read stories and their tasks from .vibe/project.db with optional filtering by status, epic_id, project_id, or story_key.',
        inputSchema: {
            type: 'object',
            properties: {
                status: { type: 'string', description: `Filter by story status (${STATUS_IDS.join(', ')}); hyphen, space and lowercase spellings are accepted` },
                epic_id: { type: 'string', description: 'Filter by parent epic id' },
                project_id: { type: 'string', description: 'Filter by project id' },
                story_key: { type: 'string', description: 'Filter by exact story key (e.g. STORY-101)' },
            },
        },
    },
    {
        name: 'vibe_log_persona_action',
        description: 'Log an AI persona action and the SQL it executed into the persona_logs audit trail (AD-6).',
        inputSchema: {
            type: 'object',
            properties: {
                persona_name: { type: 'string', description: 'Name of the acting persona (e.g. amelia)' },
                action_type: { type: 'string', description: 'Action category (e.g. CODE_IMPL, STATUS_CHANGE)' },
                summary: { type: 'string', description: 'Human-readable summary of the action' },
                sql_statements_executed: { type: 'string', description: 'SQL statements the persona executed' },
                project_id: { type: 'string', description: 'Target project id (defaults to the active project)' },
            },
            required: ['persona_name', 'action_type', 'summary'],
        },
    },
];

// ---------------------------------------------------------------------------
// Tool handlers
// ---------------------------------------------------------------------------

function activeProjectId() {
    const row = db.prepare(
        "SELECT id FROM projects WHERE status = 'ACTIVE' ORDER BY created_at DESC LIMIT 1"
    ).get() || db.prepare('SELECT id FROM projects ORDER BY created_at DESC LIMIT 1').get();
    return row ? row.id : null;
}

// AD-6: every state mutation flowing through vibe_execute_sql leaves an audit
// record. Mutations of persona_logs itself are skipped to avoid recursive noise.
function auditSqlMutation(sql, changes) {
    const cleanSql = sql.replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (/^\s*(insert|update|delete)\s+(into\s+|from\s+)?persona_logs/i.test(cleanSql)) return;
    const projectId = activeProjectId();
    if (!projectId) return;
    db.prepare(`
        INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
        VALUES (?, ?, 'sqlite-mcp', 'SQL_MUTATION', ?, ?)
    `).run(uuidv4(), projectId, `Executed state-mutating SQL via vibe_execute_sql (${changes} row(s) affected)`, sql);
}

function handleExecuteSql(args) {
    args = args || {};
    const sql = args.sql;
    if (typeof sql !== 'string' || sql.trim() === '') {
        throw new Error("Invalid arguments: 'sql' is required and must be a non-empty string");
    }
    const params = Array.isArray(args.params) ? args.params : [];

    const stmt = db.prepare(sql);
    if (stmt.reader) {
        const rows = stmt.all(...params);
        const columns = stmt.columns().map((c) => c.name);
        return { ok: true, columns, rows, changes: 0, lastInsertRowid: null };
    }
    const info = stmt.run(...params);
    if (info.changes > 0) auditSqlMutation(sql, info.changes);
    return {
        ok: true,
        columns: [],
        rows: [],
        changes: info.changes,
        lastInsertRowid: typeof info.lastInsertRowid === 'bigint'
            ? info.lastInsertRowid.toString()
            : info.lastInsertRowid,
    };
}

function handleReadStories(args) {
    args = args || {};
    const filters = [];
    const params = [];
    for (const key of ['status', 'epic_id', 'project_id', 'story_key']) {
        const value = args[key];
        if (value === undefined || value === null || value === '') continue;
        if (typeof value !== 'string') {
            throw new Error(`Invalid arguments: '${key}' must be a string`);
        }
        // `status` is bound into an exact-match comparison, and the stored value
        // is always the catalogued spelling — so an agent asking for
        // 'ready-for-dev' or 'in progress' would get zero rows and conclude the
        // lane was empty. Fold the request onto the canonical id; a status
        // outside the vocabulary is passed through untouched, so a filter on a
        // value someone wrote by hand still finds its rows.
        if (key === 'status') {
            filters.push(`${key} = ?`);
            params.push(normalizeStatus(value) || value);
            continue;
        }
        filters.push(`${key} = ?`);
        params.push(value);
    }

    const where = filters.length ? ` WHERE ${filters.join(' AND ')}` : '';
    const stories = db.prepare(`SELECT * FROM stories${where} ORDER BY story_key ASC`).all(...params);

    const tasksStmt = db.prepare('SELECT * FROM tasks WHERE story_id = ? ORDER BY task_order ASC');
    for (const story of stories) {
        story.tasks = tasksStmt.all(story.id);
    }

    return { ok: true, count: stories.length, stories };
}

function handleLogPersonaAction(args) {
    args = args || {};
    const missing = ['persona_name', 'action_type', 'summary'].filter(
        (key) => typeof args[key] !== 'string' || args[key].trim() === ''
    );
    if (missing.length) {
        throw new Error(`Invalid arguments: required field(s) missing or empty: ${missing.join(', ')}`);
    }
    if (args.sql_statements_executed != null && typeof args.sql_statements_executed !== 'string') {
        throw new Error("Invalid arguments: 'sql_statements_executed' must be a string");
    }

    const projectId = args.project_id || activeProjectId();
    if (!projectId) {
        throw new Error('No project found in .vibe/project.db to attach the persona log to');
    }

    const logId = uuidv4();
    db.prepare(`
        INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
        VALUES (?, ?, ?, ?, ?, ?)
    `).run(logId, projectId, args.persona_name, args.action_type, args.summary, args.sql_statements_executed || null);

    return { ok: true, log_id: logId, message: 'Persona action logged successfully' };
}

const TOOL_HANDLERS = {
    vibe_execute_sql: handleExecuteSql,
    vibe_read_stories: handleReadStories,
    vibe_log_persona_action: handleLogPersonaAction,
};

// ---------------------------------------------------------------------------
// JSON-RPC 2.0 stdio transport
// ---------------------------------------------------------------------------

function send(message) {
    try {
        process.stdout.write(JSON.stringify(message) + '\n');
    } catch (err) {
        if (err.code === 'EPIPE') process.exit(0);
        throw err;
    }
}

process.stdout.on('error', (err) => {
    if (err.code === 'EPIPE') process.exit(0);
});

function sendResult(id, result) {
    send({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
    send({ jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } });
}

function handleToolsCall(id, params) {
    params = params || {};
    const name = params.name;
    const handler = TOOL_HANDLERS[name];
    if (!handler) {
        sendError(id, JSONRPC_INVALID_PARAMS, `Unknown tool: ${name}`);
        return;
    }
    try {
        const payload = handler(params.arguments || {});
        sendResult(id, { content: [{ type: 'text', text: JSON.stringify(payload) }] });
    } catch (err) {
        // Tool-level failures (bad SQL, validation) are reported as MCP tool
        // errors, never as transport crashes (AC #5).
        const payload = { ok: false, error: err.message };
        sendResult(id, { content: [{ type: 'text', text: JSON.stringify(payload) }], isError: true });
    }
}

function handleMessage(message) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
        sendError(null, JSONRPC_PARSE_ERROR, 'Invalid Request: payload must be a JSON object');
        return;
    }
    const { id, method, params } = message;
    const isNotification = id === undefined || id === null;

    switch (method) {
        case 'initialize':
            sendResult(id, {
                protocolVersion: PROTOCOL_VERSION,
                capabilities: { tools: {} },
                serverInfo: SERVER_INFO,
            });
            break;
        case 'notifications/initialized':
        case 'initialized':
            break; // notification — no response
        case 'tools/list':
            sendResult(id, { tools: TOOLS });
            break;
        case 'tools/call':
            handleToolsCall(id, params);
            break;
        case 'ping':
            sendResult(id, {});
            break;
        default:
            if (!isNotification) {
                sendError(id, JSONRPC_METHOD_NOT_FOUND, `Method not found: ${method}`);
            }
            break;
    }
}

function main() {
    console.error(`[sqlite-mcp] MCP tool server ready on stdio (db: .vibe/project.db)`);

    const rl = readline.createInterface({ input: process.stdin, terminal: false });

    rl.on('line', (line) => {
        if (line.trim() === '') return;
        let message;
        try {
            message = JSON.parse(line);
        } catch {
            sendError(null, JSONRPC_PARSE_ERROR, 'Parse error: invalid JSON');
            return;
        }
        try {
            handleMessage(message);
        } catch (err) {
            console.error('[sqlite-mcp] Internal error:', err.message);
            const msgId = (message && typeof message === 'object' && message.id !== undefined) ? message.id : null;
            sendError(msgId, JSONRPC_INTERNAL_ERROR, `Internal error: ${err.message}`);
        }
    });

    rl.on('close', () => {
        process.exit(0);
    });
}

main();

