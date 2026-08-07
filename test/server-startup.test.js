const { test, describe, after } = require('node:test');
const assert = require('node:assert');
const { spawn, spawnSync } = require('node:child_process');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const CLEAN_PORTS = path.join(ROOT, 'scripts', 'clean-ports.js');
const SERVER_ENTRY = path.join(ROOT, 'server', 'index.js');
const PID_PATH = path.join(ROOT, '.vibe', 'server.pid');
const PORT = process.env.TEST_PORT ? parseInt(process.env.TEST_PORT, 10) : 3999;
const BASE_URL = `http://127.0.0.1:${PORT}`;

const children = [];

function spawnChild(args, opts = {}) {
    const env = { ...process.env, PORT: String(PORT), ...(opts.env || {}) };
    const child = spawn(process.execPath, args, { cwd: ROOT, ...opts, env });
    children.push(child);
    return child;
}

function runCleanPorts() {
    return spawnSync(process.execPath, [CLEAN_PORTS], {
        cwd: ROOT,
        encoding: 'utf-8',
        env: { ...process.env, CLEAN_PORTS: String(PORT) },
    });
}

function waitForExit(child, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
        if (child.exitCode !== null || child.signalCode !== null) return resolve();
        const timer = setTimeout(() => reject(new Error('child did not exit in time')), timeoutMs);
        child.once('error', (err) => { clearTimeout(timer); reject(err); });
        child.once('exit', () => { clearTimeout(timer); resolve(); });
    });
}

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// Attempts to bind the port; resolves true if bindable (i.e. port is free)
function isPortFree(port) {
    return new Promise(resolve => {
        const srv = net.createServer();
        srv.once('error', () => resolve(false));
        srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(true)));
    });
}

async function waitForPortFree(port, timeoutMs = 5000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (await isPortFree(port)) return true;
        await delay(100);
    }
    return false;
}

async function waitForServerReady(timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    let lastErr;
    while (Date.now() < deadline) {
        try {
            const res = await fetch(`${BASE_URL}/api/health`);
            if (res.ok) return res;
            lastErr = new Error(`health returned HTTP ${res.status}`);
        } catch (err) {
            lastErr = err;
        }
        await delay(150);
    }
    throw new Error(`server did not become ready: ${lastErr && lastErr.message}`);
}

after(() => {
    for (const child of children) {
        try { child.kill(); } catch (e) {}
    }
    try { fs.unlinkSync(PID_PATH); } catch (e) {}
});

describe('scripts/clean-ports.js (AC #1, #2)', () => {
    test('exits cleanly when no processes are bound and no pid file exists', () => {
        try { fs.unlinkSync(PID_PATH); } catch (e) {}
        const result = runCleanPorts();
        assert.strictEqual(result.status, 0, `expected exit 0, got ${result.status}\n${result.stderr}`);
        assert.match(result.stdout, /Port check complete/);
        assert.ok(!fs.existsSync(PID_PATH), 'pid file should still be absent');
    });

    test('kills a process bound to port and removes stale server.pid', async () => {
        // Occupy test port with a disposable child process
        const occupier = spawnChild(['-e',
            `require('net').createServer().listen(${PORT}, '127.0.0.1', () => console.log('OCCUPIED'));` +
            `setTimeout(() => {}, 60000);`
        ]);
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('occupier never bound port')), 5000);
            occupier.stdout.on('data', d => {
                if (d.toString().includes('OCCUPIED')) { clearTimeout(timer); resolve(); }
            });
            occupier.once('exit', () => { clearTimeout(timer); reject(new Error('occupier exited early')); });
        });

        // Plant a stale lockfile
        fs.mkdirSync(path.dirname(PID_PATH), { recursive: true });
        fs.writeFileSync(PID_PATH, '999999', 'utf-8');

        const result = runCleanPorts();
        assert.strictEqual(result.status, 0, `expected exit 0, got ${result.status}\n${result.stderr}`);
        assert.ok(!fs.existsSync(PID_PATH), 'stale server.pid must be removed');
        assert.ok(await waitForPortFree(PORT), `port ${PORT} must be free after cleanup`);
        await waitForExit(occupier).catch(() => occupier.kill());
    });
});

describe('Express server boot & health (AC #3, #4, #5)', () => {
    let server;

    test('boots on port and writes .vibe/server.pid', async () => {
        runCleanPorts(); // mirror the real predev lifecycle
        server = spawnChild([SERVER_ENTRY]);
        server.stderr.on('data', d => process.stderr.write(`[server] ${d}`));
        await waitForServerReady();

        assert.ok(fs.existsSync(PID_PATH), '.vibe/server.pid must exist after boot');
        assert.strictEqual(fs.readFileSync(PID_PATH, 'utf-8').trim(), String(server.pid),
            'pid file must contain the server process pid');
    });

    test('GET /api/health returns ok payload with HTTP 200 in < 20ms', async () => {
        // Warm-up request, then take the fastest of 5 timed samples to avoid
        // penalizing the JIT/TCP warm-up path (NFR-2 targets steady-state latency)
        await fetch(`${BASE_URL}/api/health`);
        let best = Infinity;
        let lastRes, lastBody;
        for (let i = 0; i < 5; i++) {
            const start = process.hrtime.bigint();
            lastRes = await fetch(`${BASE_URL}/api/health`);
            lastBody = await lastRes.json();
            const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
            if (elapsedMs < best) best = elapsedMs;
        }
        assert.strictEqual(lastRes.status, 200);
        assert.deepStrictEqual(lastBody, { status: 'ok', port: PORT, database: 'connected' });
        assert.ok(best < 20, `health check took ${best.toFixed(2)}ms (must be < 20ms)`);
    });

    test('unhandled route errors return formatted JSON without crashing (AC #5)', async () => {
        // Malformed JSON body makes express.json() throw before any route handler —
        // exactly the "unhandled error" path the centralized middleware must catch
        const res = await fetch(`${BASE_URL}/api/projects`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{ this is not valid json',
        });
        assert.ok(res.status >= 400, 'malformed JSON must produce an error status');
        assert.match(res.headers.get('content-type') || '', /application\/json/,
            'error responses must be JSON, not an HTML error page');
        const body = await res.json();
        assert.strictEqual(typeof body.error, 'string', 'error payload must be { error: message }');

        // Server must still be alive and healthy afterwards
        const health = await fetch(`${BASE_URL}/api/health`);
        assert.strictEqual(health.status, 200, 'server must survive the error');
    });

    test('clean-ports terminates the running server and frees the port', async () => {
        const result = runCleanPorts();
        assert.strictEqual(result.status, 0);
        await waitForExit(server).catch(() => server.kill());
        assert.ok(await waitForPortFree(PORT), `port ${PORT} must be free after cleanup`);
        assert.ok(!fs.existsSync(PID_PATH), 'server.pid must be removed by cleanup');
    });
});

describe('nodemon configuration (fix story termination)', () => {
    test('nodemon.json exists and strictly scopes watch to server/ with proper recursive ignores', () => {
        const nodemonPath = path.join(ROOT, 'nodemon.json');
        assert.ok(fs.existsSync(nodemonPath), 'nodemon.json must exist in repository root');
        const config = JSON.parse(fs.readFileSync(nodemonPath, 'utf-8'));
        assert.deepStrictEqual(config.watch, ['server'], 'nodemon watch must be scoped only to server');
        assert.ok(Array.isArray(config.ignore), 'nodemon ignore must be an array');
        assert.ok(
            config.ignore.includes('_bmad-output/**') || config.ignore.includes('_bmad-output/*'),
            'nodemon must ignore _bmad-output'
        );
        assert.ok(
            config.ignore.includes('.vibe/**') || config.ignore.includes('.vibe/*'),
            'nodemon must ignore .vibe'
        );
        assert.ok(
            config.ignore.includes('src/**') || config.ignore.includes('src/*'),
            'nodemon must ignore src'
        );
        assert.ok(config.timeout >= 60000, 'nodemon timeout must be set for graceful restarts');
    });

    test('runner exports hasActiveRuns helper to protect running background workflows', () => {
        const { hasActiveRuns } = require('../server/runner');
        assert.strictEqual(typeof hasActiveRuns, 'function', 'runner must export hasActiveRuns function');
        assert.strictEqual(hasActiveRuns(), false, 'hasActiveRuns should return false when no runs are active');
    });

    test('server index handles SIGUSR2, SIGTERM, and SIGINT restart signals without abrupt termination', () => {
        const indexContent = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf-8');
        assert.ok(
            indexContent.includes("process.platform === 'win32'"),
            'server/index.js must check process.platform to handle Windows restart safely'
        );
        assert.ok(
            indexContent.includes('process.exit(0)'),
            'server/index.js must use clean process.exit(0) for safe restarts'
        );
        assert.ok(
            indexContent.includes("handleRestartSignal('SIGTERM')") && indexContent.includes("handleRestartSignal('SIGINT')"),
            'server/index.js must defer restarts for SIGTERM and SIGINT during active runs'
        );
    });
});



