const { test } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SERVER_MODULE = path.join(__dirname, '..', 'server', 'index.js');

function freshDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-api-'));
}

// Spawn the Express server in an isolated cwd on a per-run port, wait until
// it accepts requests, and hand back the child + base URL.
async function startServer(cwd, port) {
    const child = spawn(process.execPath, [SERVER_MODULE], {
        cwd,
        // STORY-302: a story status change auto-triggers a real agent CLI. A
        // regression run must never launch one, so the runner is disabled here;
        // test/workflow-runner.test.js exercises execution for real.
        env: { ...process.env, PORT: String(port), MYVIBE_RUNNER_DISABLED: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });

    const base = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
        if (child.exitCode !== null) {
            throw new Error(`server exited early (code ${child.exitCode}): ${stderr}`);
        }
        try {
            const res = await fetch(`${base}/api/projects`);
            if (res.ok) return { child, base };
        } catch (e) { /* not listening yet */ }
        await new Promise(r => setTimeout(r, 150));
    }
    child.kill();
    throw new Error(`server did not become ready on port ${port}: ${stderr}`);
}

function stopServer(child) {
    return new Promise((resolve) => {
        if (child.exitCode !== null) return resolve();
        child.once('exit', resolve);
        child.kill();
        setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) {} resolve(); }, 3000).unref();
    });
}

test('AC1/AC4: DDL via /api/sql auto-regenerates MYVIBE.md; /api/myvibe-md serves the fresh content', async (t) => {
    const dir = freshDir();
    const port = 3800 + (process.pid % 150);
    const { child, base } = await startServer(dir, port);
    t.after(async () => {
        await stopServer(child);
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const mdPath = path.join(dir, 'MYVIBE.md');
    assert.ok(fs.existsSync(mdPath), 'server startup (initDb) must generate MYVIBE.md in cwd');
    assert.ok(!/api_ddl_probe/.test(fs.readFileSync(mdPath, 'utf-8')), 'probe table must not pre-exist');

    // Structural mutation through the SQL console endpoint
    const ddlRes = await fetch(`${base}/api/sql`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql: 'CREATE TABLE api_ddl_probe (id TEXT PRIMARY KEY, note TEXT)' }),
    });
    assert.strictEqual(ddlRes.status, 200, `DDL execution failed: ${await ddlRes.text()}`);

    const md = fs.readFileSync(mdPath, 'utf-8');
    assert.match(md, /CREATE TABLE IF NOT EXISTS api_ddl_probe\b/, 'DDL via /api/sql must auto-regenerate MYVIBE.md with the new table');

    // Non-DDL mutations must NOT rewrite the file (compare mtime)
    const mtimeBefore = fs.statSync(mdPath).mtimeMs;
    const dmlRes = await fetch(`${base}/api/sql`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql: "INSERT INTO api_ddl_probe (id, note) VALUES ('x1', 'hello')" }),
    });
    assert.strictEqual(dmlRes.status, 200, `DML execution failed: ${await dmlRes.text()}`);
    assert.strictEqual(fs.statSync(mdPath).mtimeMs, mtimeBefore, 'non-DDL SQL must not trigger regeneration');

    // /api/myvibe-md must serve content reflecting the latest schema state
    const mdRes = await fetch(`${base}/api/myvibe-md`);
    assert.strictEqual(mdRes.status, 200);
    const { content } = await mdRes.json();
    assert.match(content, /CREATE TABLE IF NOT EXISTS api_ddl_probe\b/, '/api/myvibe-md must reflect the latest schema');
});

test('AC1/AC4: /api/projects/init triggers prompt regeneration with updated project metadata', async (t) => {
    const dir = freshDir();
    const port = 3960 + (process.pid % 30);
    const { child, base } = await startServer(dir, port);
    t.after(async () => {
        await stopServer(child);
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const mdPath = path.join(dir, 'MYVIBE.md');
    const initRes = await fetch(`${base}/api/projects/init`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Regen Endpoint Project', vision: 'Prove init regenerates the bridge' }),
    });
    assert.strictEqual(initRes.status, 201, `project init failed: ${await initRes.text()}`);

    const md = fs.readFileSync(mdPath, 'utf-8');
    assert.match(md, /\|\s*\*\*Project Name\*\*\s*\|\s*Regen Endpoint Project\s*\|/, '/api/projects/init must regenerate MYVIBE.md with the new active project');
});
