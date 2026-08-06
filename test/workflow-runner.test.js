// STORY-302: Background Workflow Execution Engine & Runner
//
// AC #1: triggerWorkflowRun async function in server/runner.js
// AC #2: Real-time log capture and persona_logs auditing
//
// The runner spawns a *real* external agent CLI (Antigravity / Claude Code) as
// a background child process. To exercise that for real without requiring
// either CLI to be installed — and without ever launching a billable agent from
// a test run — every scenario registers a throwaway agent name whose command is
// pointed at a fake CLI script through the same environment overrides an
// operator would use to correct a real agent's flags. The spawn path under test
// is therefore the production one; only the binary on the other end is fake.
//
// server/db.js resolves .vibe/project.db from process.cwd() at require time, so
// this file chdir's into a temp directory and requires the modules lazily. That
// keeps the developer's live database untouched and lets the suite run
// concurrently with the others.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const REPO_ROOT = path.join(__dirname, '..');
const SERVER_MODULE = path.join(REPO_ROOT, 'server', 'index.js');
// Dedicated port band so this file can run alongside the other suites
const PORT = 4300 + (process.pid % 90);

// The fake CLI. Modes:
//   ok    - three stdout lines spaced out, echoes a marker proving the prompt
//           arrived on stdin, exits 0
//   fail  - writes to stderr and exits 3
//   hang  - prints one line immediately then never exits
const FAKE_AGENT_SOURCE = `
const args = process.argv.slice(2);
const mode = args[args.indexOf('--mode') + 1] || 'ok';
const model = args[args.indexOf('--model') + 1] || 'unset';

let stdin = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { stdin += d; });

function line(s) { process.stdout.write(s + '\\n'); }

if (mode === 'hang') {
    line('FAKE-AGENT hang mode model=' + model);
    setInterval(() => {}, 1000);
} else {
    process.stdin.on('end', () => {
        if (mode === 'fail') {
            process.stderr.write('FAKE-AGENT boom model=' + model + '\\n');
            process.exit(3);
        }
        line('FAKE-AGENT start model=' + model);
        line('FAKE-AGENT stdin-bytes=' + stdin.length);
        line('FAKE-AGENT story=' + (process.env.MYVIBE_STORY_KEY || 'none'));
        line('FAKE-AGENT runid=' + (process.env.MYVIBE_RUN_ID || 'none'));
        line('FAKE-AGENT nested=' + (process.env.MYVIBE_RUNNER_DISABLED || 'none'));
        const marker = stdin.includes('/bmad-dev-story') ? 'PROMPT-OK' : 'PROMPT-MISSING';
        setTimeout(() => {
            line('FAKE-AGENT ' + marker);
            setTimeout(() => { line('FAKE-AGENT done'); process.exit(0); }, 60);
        }, 60);
    });
}
`;

let workdir;
let fakeAgent;
let db;
let runner;
let storyId;
let projectId;

/** Registers agent `name` to run the fake CLI in `mode` via the env override contract. */
function registerFakeAgent(name, mode) {
    const key = name.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
    process.env[`MYVIBE_RUNNER_${key}_COMMAND`] = process.execPath;
    process.env[`MYVIBE_RUNNER_${key}_ARGS`] = JSON.stringify([
        fakeAgent, '--mode', mode, '--model', '{model}',
    ]);
}

/** Polls `fn` until it returns truthy or the deadline passes. */
async function waitFor(fn, { timeout = 8000, interval = 25 } = {}) {
    const deadline = Date.now() + timeout;
    for (;;) {
        const value = await fn();
        if (value) return value;
        if (Date.now() > deadline) return null;
        await new Promise((r) => setTimeout(r, interval));
    }
}

function readRun(runId) {
    return db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(runId);
}

/** Waits for a run to leave RUNNING. */
function waitForTerminal(runId, timeout = 10000) {
    return waitFor(() => {
        const row = readRun(runId);
        return row && row.status !== 'RUNNING' ? row : null;
    }, { timeout });
}

before(() => {
    workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-runner-'));
    fakeAgent = path.join(workdir, 'fake-agent.js');
    fs.writeFileSync(fakeAgent, FAKE_AGENT_SOURCE, 'utf8');

    // db.js binds .vibe/project.db to the cwd it is first required from
    process.chdir(workdir);
    db = require('../server/db');
    runner = require('../server/runner');

    const project = db.prepare('SELECT * FROM projects LIMIT 1').get();
    assert.ok(project, 'scaffolded database should seed a project');
    projectId = project.id;
    const story = db.prepare('SELECT * FROM stories LIMIT 1').get();
    assert.ok(story, 'scaffolded database should seed a story');
    storyId = story.id;

    registerFakeAgent('test-ok', 'ok');
    registerFakeAgent('test-fail', 'fail');
    registerFakeAgent('test-hang', 'hang');
});

after(() => {
    try { if (runner) runner.cancelAllRuns(); } catch (e) { /* nothing live */ }
    process.chdir(REPO_ROOT);
    try { fs.rmSync(workdir, { recursive: true, force: true }); } catch (e) { /* windows lock */ }
});

// --- AC #1: the command registry ---------------------------------------------

describe('AC #1: agent command registry resolves a real CLI with a chosen model', () => {
    test('claude-code resolves to the claude CLI with the requested model interpolated', () => {
        const spec = runner.resolveRunnerCommand('claude-code', 'claude-sonnet-5', {
            // resolveExecutable is bypassed by an explicit command override so the
            // assertion is about argument shape, not about what is installed here
            commandOverride: process.execPath,
        });
        assert.ok(spec.args.includes('claude-sonnet-5'), `model should reach argv: ${spec.args.join(' ')}`);
        assert.equal(spec.promptVia, 'stdin');
    });

    test('antigravity resolves with its own model argument', () => {
        const spec = runner.resolveRunnerCommand('antigravity', 'gemini-3.6-flash', {
            commandOverride: process.execPath,
        });
        assert.ok(spec.args.includes('gemini-3.6-flash'), `model should reach argv: ${spec.args.join(' ')}`);
    });

    test('both first-class agents ship a default command in the registry', () => {
        assert.ok(runner.RUNNER_AGENTS['claude-code'], 'claude-code must be a known agent');
        assert.ok(runner.RUNNER_AGENTS['antigravity'], 'antigravity must be a known agent');
    });

    test('an environment override replaces the command and argument template', () => {
        const spec = runner.resolveRunnerCommand('test-ok', 'some-model');
        assert.equal(spec.command, process.execPath);
        assert.ok(spec.args.includes('some-model'));
        assert.ok(spec.args.includes(fakeAgent));
    });

    test('an unknown agent with no override is rejected and names the override variable', () => {
        assert.throws(
            () => runner.resolveRunnerCommand('not-a-real-agent', 'm'),
            (err) => {
                assert.equal(err.code, 'RUNNER_UNKNOWN_AGENT');
                assert.match(err.message, /MYVIBE_RUNNER_NOT_A_REAL_AGENT_COMMAND/);
                return true;
            },
        );
    });

    test('an interpolated value carrying shell metacharacters is refused', () => {
        assert.throws(
            () => runner.resolveRunnerCommand('test-ok', 'model"; rm -rf / #'),
            (err) => {
                assert.equal(err.code, 'RUNNER_UNSAFE_ARG');
                return true;
            },
        );
    });

    test('a .cmd shim is spawned through a shell, as Node requires on Windows', () => {
        const shim = path.join(workdir, 'shimmed-agent.cmd');
        fs.writeFileSync(shim, '@echo off\r\n', 'utf8');
        const resolved = runner.resolveExecutable(shim);
        assert.ok(resolved, 'an explicit path to a .cmd should resolve');
        assert.equal(resolved.shell, true, '.cmd cannot be spawned with shell:false');

        const exe = runner.resolveExecutable(process.execPath);
        assert.equal(exe.shell, false, 'a real executable needs no shell');
    });

    test('a shell-spawned agent may not take the prompt on the command line', () => {
        const shim = path.join(workdir, 'argprompt-agent.cmd');
        fs.writeFileSync(shim, '@echo off\r\n', 'utf8');
        process.env.MYVIBE_RUNNER_TEST_ARGPROMPT_COMMAND = shim;
        process.env.MYVIBE_RUNNER_TEST_ARGPROMPT_ARGS = JSON.stringify(['{prompt}']);
        assert.throws(
            () => runner.resolveRunnerCommand('test-argprompt', 'm'),
            (err) => {
                assert.equal(err.code, 'RUNNER_UNSAFE_ARG');
                return true;
            },
        );
    });

    test('a command that is not on PATH is reported as not found', () => {
        assert.throws(
            () => runner.resolveRunnerCommand('claude-code', 'm', {
                commandOverride: path.join(workdir, 'definitely-not-installed-xyz'),
            }),
            (err) => {
                assert.equal(err.code, 'RUNNER_COMMAND_NOT_FOUND');
                return true;
            },
        );
    });
});

// --- AC #1: triggerWorkflowRun ------------------------------------------------

describe('AC #1: triggerWorkflowRun starts a background process and returns immediately', () => {
    test('is an async function', () => {
        assert.equal(typeof runner.triggerWorkflowRun, 'function');
        assert.equal(runner.triggerWorkflowRun.constructor.name, 'AsyncFunction');
    });

    test('returns a persisted RUNNING row while the child is still alive', async (t) => {
        const run = await runner.triggerWorkflowRun({
            projectId,
            storyId,
            workflowName: 'bmad-dev-story',
            runnerAgent: 'test-hang',
            runnerModel: 'gemini-3.6-flash',
        });
        t.after(() => runner.cancelWorkflowRun(run.id));

        assert.ok(run.id.startsWith('run_'), 'run id should be generated');
        assert.equal(run.status, 'RUNNING');
        assert.equal(run.story_id, storyId);
        assert.equal(run.workflow_name, 'bmad-dev-story');
        assert.equal(run.runner_agent, 'test-hang');
        assert.equal(run.runner_model, 'gemini-3.6-flash');

        const persisted = readRun(run.id);
        assert.ok(persisted, 'the run must be readable from the database immediately');
        assert.equal(persisted.status, 'RUNNING');
        assert.ok(runner.activeRunIds().includes(run.id), 'the child should be tracked as active');
    });

    test('rejects an unknown story before creating any run row', async () => {
        const before = db.prepare('SELECT COUNT(*) AS c FROM workflow_runs').get().c;
        await assert.rejects(
            runner.triggerWorkflowRun({ projectId, storyId: 'story_does_not_exist', workflowName: 'bmad-dev-story' }),
            /not found/i,
        );
        const after = db.prepare('SELECT COUNT(*) AS c FROM workflow_runs').get().c;
        assert.equal(after, before, 'a rejected trigger must not leave a run row behind');
    });

    test('a blank model defaults to the chosen agent\'s own default, not the default agent\'s', async (t) => {
        // The runner is deliberately agnostic about which models exist, but the
        // one thing it does decide is what to record when the caller supplies
        // nothing. Defaulting to the module-level DEFAULT_RUNNER_MODEL there
        // paired claude-code with a Gemini id, which the claude CLI exits 1 on.
        // MYVIBE_RUNNER_DISABLED keeps this from spawning a real, billable agent
        // on a machine where the claude CLI happens to be installed; the run row
        // is still written before that check, so it records what would have run.
        process.env.MYVIBE_RUNNER_DISABLED = '1';
        t.after(() => { delete process.env.MYVIBE_RUNNER_DISABLED; });

        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'claude-code', runnerModel: '',
        });

        assert.equal(run.runner_agent, 'claude-code');
        assert.equal(run.runner_model, 'claude-opus-5', "the default must be resolved per-agent");
        assert.notEqual(run.runner_model, 'gemini-3.6-flash', 'the default agent\'s model must not leak onto another family');
        assert.equal(readRun(run.id).runner_model, 'claude-opus-5', 'and the persisted row must agree');

        // The same call for the default agent still yields its own default, so
        // this is per-agent resolution rather than a claude-shaped special case.
        const other = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'antigravity', runnerModel: '   ',
        });
        assert.equal(other.runner_model, 'gemini-3.6-flash');
    });

    test('all three BMAD workflows are runnable', async () => {
        for (const workflowName of ['bmad-create-story', 'bmad-dev-story', 'bmad-code-review']) {
            const run = await runner.triggerWorkflowRun({
                projectId, storyId, workflowName, runnerAgent: 'test-ok', runnerModel: 'm1',
            });
            const done = await waitForTerminal(run.id);
            assert.ok(done, `${workflowName} should reach a terminal state`);
            assert.equal(done.status, 'COMPLETED', `${workflowName} logs: ${done.logs}`);
        }
    });
});

// --- AC #2: real-time log capture --------------------------------------------

describe('AC #2: log capture is incremental, not a single flush at exit', () => {
    test('child output lands in workflow_runs.logs while the run is still RUNNING', async (t) => {
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-hang', runnerModel: 'm1',
        });
        t.after(() => runner.cancelWorkflowRun(run.id));

        const withOutput = await waitFor(() => {
            const row = readRun(run.id);
            return row && row.logs.includes('FAKE-AGENT hang mode') ? row : null;
        });
        assert.ok(withOutput, 'the first stdout line should be persisted before the process exits');
        assert.equal(withOutput.status, 'RUNNING', 'the run must still be live when its output is readable');
    });

    test('the assembled prompt is delivered to the child on stdin', async () => {
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-ok', runnerModel: 'm1',
        });
        const done = await waitForTerminal(run.id);
        assert.ok(done.logs.includes('PROMPT-OK'), `child did not receive the directive on stdin: ${done.logs}`);
        assert.ok(!done.logs.includes('stdin-bytes=0'), 'stdin should not be empty');
    });

    test('a clean exit records COMPLETED with every stdout line retained in order', async () => {
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-ok', runnerModel: 'model-x',
        });
        const done = await waitForTerminal(run.id);
        assert.equal(done.status, 'COMPLETED', done.logs);
        assert.ok(done.logs.includes('FAKE-AGENT start model=model-x'), 'the chosen model must reach the CLI');
        assert.ok(
            done.logs.indexOf('FAKE-AGENT start') < done.logs.indexOf('FAKE-AGENT done'),
            'chunks must be appended in emission order',
        );
    });

    test('a non-zero exit records FAILED, keeps stderr, and names the exit code', async () => {
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-fail', runnerModel: 'm1',
        });
        const done = await waitForTerminal(run.id);
        assert.equal(done.status, 'FAILED');
        assert.ok(done.logs.includes('FAKE-AGENT boom'), 'stderr must be captured too');
        assert.match(done.logs, /exit code 3/i);
    });

    test('a missing binary fails the run with an actionable message', async () => {
        process.env.MYVIBE_RUNNER_TEST_MISSING_COMMAND = path.join(workdir, 'no-such-binary-xyz');
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-missing', runnerModel: 'm1',
        });
        const done = await waitForTerminal(run.id);
        assert.equal(done.status, 'FAILED');
        assert.match(done.logs, /MYVIBE_RUNNER_TEST_MISSING_COMMAND/, 'the log should say how to fix it');
    });

    test('an unknown agent fails the run instead of throwing at the call site', async () => {
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'ghost-agent', runnerModel: 'm1',
        });
        const done = await waitForTerminal(run.id);
        assert.equal(done.status, 'FAILED');
        assert.match(done.logs, /ghost-agent/);
    });

    test('a run that outlives its timeout is killed and marked FAILED', async () => {
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-hang', runnerModel: 'm1',
            timeoutMs: 400,
        });
        const done = await waitForTerminal(run.id);
        assert.equal(done.status, 'FAILED');
        assert.match(done.logs, /timed out/i);
        assert.ok(!runner.activeRunIds().includes(run.id), 'a timed-out child must be released');
    });

    test('cancelWorkflowRun kills the child and records CANCELLED', async () => {
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-hang', runnerModel: 'm1',
        });
        assert.equal(runner.cancelWorkflowRun(run.id), true);
        const done = await waitForTerminal(run.id);
        assert.equal(done.status, 'CANCELLED');
        assert.equal(runner.cancelWorkflowRun(run.id), false, 'cancelling twice is a no-op');
    });

    test('MYVIBE_RUNNER_DISABLED records the run without spawning anything', async (t) => {
        process.env.MYVIBE_RUNNER_DISABLED = '1';
        t.after(() => { delete process.env.MYVIBE_RUNNER_DISABLED; });

        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-ok', runnerModel: 'm1',
        });
        assert.equal(run.status, 'CANCELLED');
        assert.match(run.logs, /MYVIBE_RUNNER_DISABLED/);
        assert.ok(!runner.activeRunIds().includes(run.id), 'nothing should be spawned');
    });

    test('MYVIBE_RUNNER_DISABLED=0 is off, not on', async (t) => {
        process.env.MYVIBE_RUNNER_DISABLED = '0';
        t.after(() => { delete process.env.MYVIBE_RUNNER_DISABLED; });

        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-ok', runnerModel: 'm1',
        });
        const done = await waitForTerminal(run.id);
        assert.equal(done.status, 'COMPLETED', 'a falsy flag must not suppress execution');
    });

    test('the child is told which run, story and project it is working on', async () => {
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-ok', runnerModel: 'm1',
        });
        const done = await waitForTerminal(run.id);
        const story = db.prepare('SELECT story_key FROM stories WHERE id = ?').get(storyId);
        assert.ok(done.logs.includes(`FAKE-AGENT story=${story.story_key}`), done.logs);
        assert.ok(done.logs.includes(`FAKE-AGENT runid=${run.id}`), done.logs);
        // A spawned agent driving this same API must not cascade into more runs
        assert.ok(done.logs.includes('FAKE-AGENT nested=1'), 'the child must inherit a disabled runner');
    });

    test('the event bus emits log chunks and a terminal status', async () => {
        const chunks = [];
        const statuses = [];
        const onLog = (e) => { if (e.runId === pending) chunks.push(e.chunk); };
        const onStatus = (e) => { if (e.runId === pending) statuses.push(e.status); };
        runner.runnerEvents.on('log', onLog);
        runner.runnerEvents.on('status', onStatus);

        let pending = null;
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-ok', runnerModel: 'm1',
        });
        pending = run.id;

        const done = await waitFor(() => (statuses.length > 0 ? statuses : null));
        runner.runnerEvents.off('log', onLog);
        runner.runnerEvents.off('status', onStatus);

        assert.ok(done, 'a terminal status event should be emitted');
        assert.equal(done[done.length - 1], 'COMPLETED');
        assert.ok(chunks.length > 0, 'log events should be emitted as output arrives');
    });
});

// --- AC #2: persona_logs auditing --------------------------------------------

describe('AC #2: every terminal run leaves a persona audit record', () => {
    function auditFor(runId) {
        return db.prepare("SELECT * FROM persona_logs WHERE action_type = 'WORKFLOW_EXEC' AND summary LIKE ?")
            .get(`%${runId}%`);
    }

    test('a completed run is audited with workflow, story, agent and model', async () => {
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-ok', runnerModel: 'model-audit',
        });
        await waitForTerminal(run.id);

        const log = await waitFor(() => auditFor(run.id));
        assert.ok(log, 'a WORKFLOW_EXEC persona log must be written');
        assert.equal(log.project_id, projectId);
        assert.match(log.summary, /bmad-dev-story/);
        assert.match(log.summary, /model-audit/);
        assert.match(log.summary, /COMPLETED/);
        assert.ok(log.sql_statements_executed, 'the audit row should record the statement it ran');
    });

    test('a failed run is audited too', async () => {
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-fail', runnerModel: 'm1',
        });
        await waitForTerminal(run.id);
        const log = await waitFor(() => auditFor(run.id));
        assert.ok(log, 'a failed run must still be audited');
        assert.match(log.summary, /FAILED/);
    });

    test('the acting persona is derived from the workflow name', () => {
        assert.equal(runner.personaForWorkflow('bmad-create-story'), 'mary');
        assert.equal(runner.personaForWorkflow('bmad-dev-story'), 'amelia');
        assert.equal(runner.personaForWorkflow('bmad-code-review'), 'paige');
    });

    test('the audited persona is one the rest of the system recognises', async () => {
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-code-review', runnerAgent: 'test-ok', runnerModel: 'm1',
        });
        await waitForTerminal(run.id);
        const log = await waitFor(() => auditFor(run.id));
        assert.equal(log.persona_name, 'paige');
    });
});

// --- AC #2: SSE transport -----------------------------------------------------

describe('AC #2: GET /api/workflow-runs/:id/stream pushes logs live', () => {
    let proc;
    let baseUrl;

    before(async () => {
        const started = await startServer(workdir, PORT);
        proc = started.proc;
        baseUrl = started.url;
    });

    after(() => stopServer(proc));

    function startServer(cwd, port) {
        return new Promise(async (resolve, reject) => {
            const child = spawn(process.execPath, [SERVER_MODULE], {
                cwd,
                env: { ...process.env, PORT: String(port) },
                stdio: ['ignore', 'pipe', 'pipe'],
            });
            let stderr = '';
            child.stderr.on('data', (d) => { stderr += d; });

            const url = `http://127.0.0.1:${port}`;
            const deadline = Date.now() + 15000;
            while (Date.now() < deadline) {
                if (child.exitCode !== null) {
                    return reject(new Error(`server exited early (${child.exitCode}): ${stderr}`));
                }
                try {
                    const res = await fetch(`${url}/api/health`);
                    if (res.ok) return resolve({ proc: child, url });
                } catch (e) { /* not listening yet */ }
                await new Promise((r) => setTimeout(r, 150));
            }
            child.kill();
            reject(new Error(`server never became ready on ${port}: ${stderr}`));
        });
    }

    function stopServer(child) {
        return new Promise((resolve) => {
            if (!child || child.exitCode !== null) return resolve();
            child.once('exit', resolve);
            child.kill();
            setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) {} resolve(); }, 3000).unref();
        });
    }

    /** Parses a fully-drained text/event-stream body into {event, data} records. */
    function parseEvents(body) {
        return body
            .split('\n\n')
            .map((block) => block.trim())
            .filter((block) => block && !block.startsWith(':'))
            .map((block) => {
                const event = (block.match(/^event:\s*(.+)$/m) || [])[1];
                const dataLine = (block.match(/^data:\s*(.+)$/m) || [])[1];
                let data = null;
                try { data = dataLine ? JSON.parse(dataLine) : null; } catch (e) { data = dataLine; }
                return { event, data };
            });
    }

    async function triggerViaApi(agent) {
        const res = await fetch(`${baseUrl}/api/stories/${storyId}/run-workflow`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            // The HTTP boundary validates the model against shared/runner-catalog.json,
            // so this case carries a catalogued id. The direct triggerWorkflowRun
            // cases above keep using arbitrary strings on purpose — the runner
            // itself must stay agnostic about which models exist.
            body: JSON.stringify({ workflow_name: 'bmad-dev-story', runner_agent: agent, runner_model: 'gemini-3.6-flash' }),
        });
        assert.equal(res.status, 201);
        const json = await res.json();
        assert.equal(json.ok, true);
        return json.data;
    }

    test('the stream answers as an event-stream and closes on the terminal status', async () => {
        const run = await triggerViaApi('test-ok');
        const res = await fetch(`${baseUrl}/api/workflow-runs/${run.id}/stream`);
        assert.equal(res.status, 200);
        assert.match(res.headers.get('content-type') || '', /text\/event-stream/);

        // resolves only once the server ends the response
        const events = parseEvents(await res.text());
        const names = events.map((e) => e.event);
        assert.ok(names.includes('snapshot'), `expected a snapshot event, got ${names.join(',')}`);
        assert.ok(names.includes('status'), `expected a terminal status event, got ${names.join(',')}`);
        assert.equal(names[0], 'snapshot', 'the snapshot must come first');

        const status = events.find((e) => e.event === 'status');
        assert.equal(status.data.status, 'COMPLETED');
    });

    test('log events carry the child output', async () => {
        const run = await triggerViaApi('test-ok');
        const res = await fetch(`${baseUrl}/api/workflow-runs/${run.id}/stream`);
        const events = parseEvents(await res.text());
        const streamed = events
            .filter((e) => e.event === 'log')
            .map((e) => e.data.chunk)
            .join('');
        const snapshot = events.find((e) => e.event === 'snapshot');
        const combined = (snapshot.data.logs || '') + streamed;
        assert.ok(combined.includes('FAKE-AGENT done'), `stream never carried the output: ${combined}`);
    });

    test('subscribing to an already-finished run still replays it and closes', async () => {
        const run = await triggerViaApi('test-ok');
        await new Promise((r) => setTimeout(r, 1200));

        const res = await fetch(`${baseUrl}/api/workflow-runs/${run.id}/stream`);
        const events = parseEvents(await res.text());
        const snapshot = events.find((e) => e.event === 'snapshot');
        assert.ok(snapshot, 'a late subscriber must still get the snapshot');
        assert.ok(snapshot.data.logs.includes('FAKE-AGENT done'), 'the snapshot must carry the finished logs');
        assert.ok(events.some((e) => e.event === 'status'), 'and a terminal status before closing');
    });

    test('an unknown run id is a 404 in the standard envelope', async () => {
        const res = await fetch(`${baseUrl}/api/workflow-runs/run_nope/stream`);
        assert.equal(res.status, 404);
        const json = await res.json();
        assert.equal(json.ok, false);
    });

    test('GET /api/workflow-runs/:id returns the run record for pollers', async () => {
        const run = await triggerViaApi('test-ok');
        const res = await fetch(`${baseUrl}/api/workflow-runs/${run.id}`);
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.ok, true);
        assert.equal(json.data.id, run.id);

        const missing = await fetch(`${baseUrl}/api/workflow-runs/run_nope`);
        assert.equal(missing.status, 404);
    });
});
