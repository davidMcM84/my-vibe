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

// A second fake CLI standing in for `agy --output-format stream-json`: it takes
// its prompt as an argument rather than on stdin, emits NDJSON, and exits with a
// line it never terminated — the three behaviours that separate this spawn shape
// from the claude-code one.
const FAKE_STREAM_AGENT_SOURCE = `
const args = process.argv.slice(2);
const prompt = args[args.indexOf('--prompt') + 1] || '';

// A marker rather than the prompt itself: what is being proven is that argv
// carried the directive, and echoing it back would put it in the log this very
// test asserts it stays out of.
const marker = prompt.includes('/bmad-dev-story') ? 'PROMPT-ARG-OK' : 'PROMPT-ARG-MISSING';

// An agent taking its prompt in argv must be given *nothing* on stdin — agy
// fails outright when it finds a prompt there. Counted the same way the
// stdin-fed fake counts it, so the claim is measured rather than assumed. The
// runner closes the pipe, so 'end' fires with a byte count of zero.
let stdinBytes = 0;
process.stdin.on('data', (d) => { stdinBytes += d.length; });
process.stdin.on('end', () => { process.stdout.write('FAKE-STREAM stdin-bytes=' + stdinBytes + '\\n'); });

// Opt-in, because this line is the one thing in this fake that must NOT be
// rendered, and the other cases assert no NDJSON survives into the log at all.
if (args.includes('--emit-stderr-event')) {
    process.stderr.write(JSON.stringify({
        event: 'result',
        result: { status: 'STDERR-MUST-NOT-RENDER', response: 'stderr is not NDJSON' },
    }) + '\\n');
}

process.stdout.write(JSON.stringify({
    event: 'init',
    init: { model: args[args.indexOf('--model') + 1] || 'unset', tools: ['read'], permission_mode: 'always-proceed' },
}) + '\\n');
// Not JSON, and the sort of line a real failure prints.
process.stdout.write('FAKE-STREAM banner line\\n');
process.stdout.write(JSON.stringify({
    event: 'step_update',
    step_update: { step_index: 1, state: 'DONE', step_type: 'agent_response', text_delta: marker, duration_seconds: 0.1 },
}) + '\\n');
// Deliberately unterminated: only flush() releases this.
process.stdout.write('FAKE-STREAM trailing-partial');
setTimeout(() => process.exit(0), 60);
`;

let workdir;
let fakeAgent;
let fakeStreamAgent;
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
    delete process.env.MYVIBE_RUNNER_DISABLED;
    workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-runner-'));
    fakeAgent = path.join(workdir, 'fake-agent.js');
    fs.writeFileSync(fakeAgent, FAKE_AGENT_SOURCE, 'utf8');
    fakeStreamAgent = path.join(workdir, 'fake-stream-agent.js');
    fs.writeFileSync(fakeStreamAgent, FAKE_STREAM_AGENT_SOURCE, 'utf8');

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

    // The agy-shaped agent: prompt in argv, stream-json on stdout. Registered
    // through the same env contract, so the spawn path exercised is production's.
    process.env.MYVIBE_RUNNER_TEST_STREAM_COMMAND = process.execPath;
    process.env.MYVIBE_RUNNER_TEST_STREAM_ARGS = JSON.stringify([
        fakeStreamAgent, '--prompt', '{prompt}', '--model', '{model}', '--output-format', 'stream-json',
    ]);
    // The same CLI without the flag: the formatter must be bypassed, not guessed at.
    process.env.MYVIBE_RUNNER_TEST_RAWSTREAM_COMMAND = process.execPath;
    process.env.MYVIBE_RUNNER_TEST_RAWSTREAM_ARGS = JSON.stringify([
        fakeStreamAgent, '--prompt', '{prompt}', '--model', '{model}',
    ]);
    // And once more with two things at once: the *joined* spelling of the format
    // flag, and a stream-json event written to stderr. They share a registration
    // because they are two readings of the same resolved argv — which channel
    // the formatter is applied to, and which spellings select it — so one run
    // establishes both without either assertion weakening the other.
    process.env.MYVIBE_RUNNER_TEST_STDERRSTREAM_COMMAND = process.execPath;
    process.env.MYVIBE_RUNNER_TEST_STDERRSTREAM_ARGS = JSON.stringify([
        fakeStreamAgent, '--prompt', '{prompt}', '--model', '{model}',
        '--output-format=stream-json', '--emit-stderr-event',
    ]);
});

after(() => {
    try { if (runner) runner.cancelAllRuns(); } catch (e) { /* nothing live */ }
    // The suite mutates the real process environment to register its fakes, and
    // node:test runs every file's `before` hooks in one process for a single
    // `node --test` invocation. A leaked MYVIBE_RUNNER_* variable would make
    // another file's agent resolve to this file's fake CLI, so the registrations
    // are torn down with the same discipline MYVIBE_RUNNER_TIMEOUT_MS gets.
    for (const key of Object.keys(process.env)) {
        if (key.startsWith('MYVIBE_RUNNER_TEST_')) delete process.env[key];
    }
    delete process.env.MYVIBE_RUNNER_TIMEOUT_MS;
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
        const spec = runner.resolveRunnerCommand('antigravity', 'gemini-3.6-flash-high', {
            commandOverride: process.execPath,
        });
        assert.ok(spec.args.includes('gemini-3.6-flash-high'), `model should reach argv: ${spec.args.join(' ')}`);
    });

    test('antigravity launches the headless agy CLI, not the IDE', () => {
        // `antigravity` on PATH is the IDE launcher: pointing a Run button at it
        // opened a window and executed nothing, which is the defect this shape
        // exists to close. The headless binary is `agy`.
        assert.equal(runner.RUNNER_AGENTS.antigravity.command, 'agy');
        assert.notEqual(runner.RUNNER_AGENTS.antigravity.command, 'antigravity');
    });

    test('the antigravity prompt travels in argv, because agy -p refuses it on stdin', () => {
        // `printf ... | agy -p` fails with `flag needs an argument: -p`, and with
        // no prompt argument the flag swallows whatever follows it — which is how
        // `-p --model {model}` silently dropped both the prompt and the model.
        const spec = runner.resolveRunnerCommand('antigravity', 'gemini-3.6-flash-high', {
            commandOverride: process.execPath,
        });

        assert.equal(spec.promptVia, 'arg');
        assert.equal(spec.shell, false, 'a prompt in argv is only safe without a shell to interpolate through');
        assert.equal(spec.args[spec.args.indexOf('-p') + 1], '{prompt}', '-p must be given its argument');
        assert.equal(spec.args[spec.args.indexOf('--add-dir') + 1], '.', '--add-dir must bind current directory as workspace');
        assert.equal(
            spec.args[spec.args.indexOf('--output-format') + 1],
            'stream-json',
            'the log formatter is selected by this flag being present in the resolved argv',
        );
    });

    /** The Go duration `--print-timeout` was given, for a run held to `timeoutMs`. */
    function printTimeoutFor(opts) {
        const spec = runner.resolveRunnerCommand('antigravity', 'gemini-3.6-flash-high', {
            commandOverride: process.execPath,
            ...opts,
        });
        return spec.args[spec.args.indexOf('--print-timeout') + 1];
    }

    test('--print-timeout carries the run\'s own budget, minus a margin to report in', () => {
        // agy's own print-timeout defaults to five minutes, well inside the
        // runner's 30-minute budget, so the child used to give up first while the
        // runner still considered the run healthy.
        //
        // The two values are deliberately *not* equal: identical deadlines put
        // the child's own timeout and killChild in a race, and which one won
        // decided whether the log said `timed out` or showed a bare non-zero
        // exit. Ten percent of the budget is held back, capped at 30s.
        assert.equal(printTimeoutFor({ timeoutMs: 600000 }), '570s');

        // Omitting it resolves the same way the kill timer does, so a caller with
        // no opinion still gets a matched pair rather than a second constant.
        process.env.MYVIBE_RUNNER_TIMEOUT_MS = '90000';
        try {
            assert.equal(printTimeoutFor({}), '81s');
        } finally {
            delete process.env.MYVIBE_RUNNER_TIMEOUT_MS;
        }

        // A sub-second budget must not round to `0s` — Go reads that as "no
        // timeout", the exact opposite of what was asked for — so the margin is
        // given up before the floor is.
        assert.equal(printTimeoutFor({ timeoutMs: 400 }), '1s');
    });

    test('a budget that is not a duration falls back instead of reaching argv', () => {
        // `Number(x) > 0` admitted both of these. Infinity survived SAFE_ARG
        // (letters are allowed) and reached the child as the literal `Infinitys`;
        // anything past setTimeout's 32-bit ceiling was clamped into firing at
        // once, killing the run on the spot. Both are typos, so the answer is the
        // next source of a budget, not a failed run.
        const fallback = printTimeoutFor({ timeoutMs: 30 * 60 * 1000 });

        assert.equal(printTimeoutFor({ timeoutMs: Infinity }), fallback);
        assert.equal(printTimeoutFor({ timeoutMs: NaN }), fallback);
        assert.equal(printTimeoutFor({ timeoutMs: 1e12 }), fallback);
        assert.ok(!/Infinity|NaN/.test(fallback), `no non-number may reach argv: ${fallback}`);

        // The environment override is read through the same gate.
        for (const bad of ['Infinity', '1e12', 'soon']) {
            process.env.MYVIBE_RUNNER_TIMEOUT_MS = bad;
            try {
                assert.equal(printTimeoutFor({}), fallback, `MYVIBE_RUNNER_TIMEOUT_MS='${bad}' must not be honoured`);
            } finally {
                delete process.env.MYVIBE_RUNNER_TIMEOUT_MS;
            }
        }
    });

    test('an agy installed as a .cmd shim fails at resolve time, naming its template', () => {
        // The shipped template carries {prompt}, so this failure is not an
        // operator mistake — the message has to say where the template came from
        // and how to replace it, not assume an override was written.
        const shim = path.join(workdir, 'agy-shim.cmd');
        fs.writeFileSync(shim, '@echo off\r\n', 'utf8');
        assert.throws(
            () => runner.resolveRunnerCommand('antigravity', 'gemini-3.6-flash-high', { commandOverride: shim }),
            (err) => {
                assert.equal(err.code, 'RUNNER_UNSAFE_ARG');
                assert.match(err.message, /built-in template for 'antigravity'/);
                assert.match(err.message, /MYVIBE_RUNNER_ANTIGRAVITY_ARGS/, 'the message must name the override that replaces it');
                assert.match(err.message, /MYVIBE_RUNNER_ANTIGRAVITY_COMMAND/, 'and the one that points at a real executable');
                return true;
            },
        );
    });

    test('an _ARGS override that drops {prompt} from an argv-prompt agent fails loudly', () => {
        // Aimed at antigravity specifically, because that is the only agent where
        // the failure exists: its registry entry declares promptVia 'arg', so a
        // template with no slot leaves argv untouched, skips the stdin branch,
        // and closes an empty pipe. The child ran with no task, exited 0, and the
        // run was recorded COMPLETED. An agent with no registry entry falls back
        // to stdin and is never in danger, which is why testing one proved
        // nothing.
        //
        // Falling back to stdin here is not an option either: `agy -p` fails
        // outright on a prompt it finds there.
        process.env.MYVIBE_RUNNER_ANTIGRAVITY_ARGS = JSON.stringify(['-p', '--model', '{model}']);
        try {
            assert.throws(
                () => runner.resolveRunnerCommand('antigravity', 'gemini-3.6-flash-high', {
                    commandOverride: process.execPath,
                }),
                (err) => {
                    assert.equal(err.code, 'RUNNER_PROMPT_SLOT');
                    assert.match(err.message, /MYVIBE_RUNNER_ANTIGRAVITY_ARGS/, 'the message must name the variable to fix');
                    assert.match(err.message, /\{prompt\}/, 'and show the slot that is missing');
                    return true;
                },
            );
        } finally {
            delete process.env.MYVIBE_RUNNER_ANTIGRAVITY_ARGS;
        }
    });

    test('{prompt} buried inside a longer argument is refused, not passed through', () => {
        // Substitution replaces whole argv elements, so `--prompt={prompt}` used
        // to hand the CLI the literal placeholder while stdin was already closed
        // — the same silent no-op as a missing slot, reached by a template that
        // looks correct.
        process.env.MYVIBE_RUNNER_TEST_JOINED_COMMAND = process.execPath;
        process.env.MYVIBE_RUNNER_TEST_JOINED_ARGS = JSON.stringify([fakeAgent, '--prompt={prompt}']);
        assert.throws(
            () => runner.resolveRunnerCommand('test-joined', 'm'),
            (err) => {
                assert.equal(err.code, 'RUNNER_PROMPT_SLOT');
                assert.match(err.message, /argv element of its own/, 'the message must say what shape is required');
                assert.match(err.message, /--prompt=\{prompt\}/, 'and quote the element it objected to');
                return true;
            },
        );
    });

    test('an agent with no registry entry and no slot still takes the prompt on stdin', () => {
        // The other half of the rule: only an agent whose CLI is known to need
        // argv is held to a slot. An operator-registered runner has no declared
        // promptVia, so a template without one is a legitimate stdin agent.
        process.env.MYVIBE_RUNNER_TEST_NOSLOT_COMMAND = process.execPath;
        process.env.MYVIBE_RUNNER_TEST_NOSLOT_ARGS = JSON.stringify([fakeAgent, '--mode', 'ok', '--model', '{model}']);
        const spec = runner.resolveRunnerCommand('test-noslot', 'm');
        assert.equal(spec.promptVia, 'stdin', 'no slot means the prompt has to reach the child some other way');
        assert.ok(!spec.args.includes('{prompt}'));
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
            runnerModel: 'gemini-3.6-flash-high',
        });
        t.after(() => runner.cancelWorkflowRun(run.id));

        assert.ok(run.id.startsWith('run_'), 'run id should be generated');
        assert.equal(run.status, 'RUNNING');
        assert.equal(run.story_id, storyId);
        assert.equal(run.workflow_name, 'bmad-dev-story');
        assert.equal(run.runner_agent, 'test-hang');
        assert.equal(run.runner_model, 'gemini-3.6-flash-high');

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
        assert.notEqual(run.runner_model, 'gemini-3.6-flash-high', 'the default agent\'s model must not leak onto another family');
        assert.equal(readRun(run.id).runner_model, 'claude-opus-5', 'and the persisted row must agree');

        // The same call for the default agent still yields its own default, so
        // this is per-agent resolution rather than a claude-shaped special case.
        const other = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'antigravity', runnerModel: '   ',
        });
        assert.equal(other.runner_model, 'gemini-3.6-flash-high');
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

    test('a stream-json agent gets its prompt in argv and its NDJSON rendered', async () => {
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-stream', runnerModel: 'model-s',
        });
        const done = await waitForTerminal(run.id);
        assert.equal(done.status, 'COMPLETED', done.logs);

        assert.ok(done.logs.includes('PROMPT-ARG-OK'), `the directive must reach argv: ${done.logs}`);
        // Two separate facts, and only one of them used to be measured: `agy -p`
        // fails with `flag needs an argument: -p` if it *also* finds a prompt on
        // stdin, so the pipe has to be closed empty, not merely closed.
        assert.ok(
            done.logs.includes('FAKE-STREAM stdin-bytes=0'),
            `nothing may be written to an argv-prompt child's stdin: ${done.logs}`,
        );
        assert.match(done.logs, /Agent session started on model-s/, 'init must be rendered, not dumped');
        assert.match(done.logs, /step 1 agent_response — DONE/);
        assert.ok(!done.logs.includes('"event":'), `raw NDJSON must not survive into the log: ${done.logs}`);

        assert.ok(done.logs.includes('FAKE-STREAM banner line'), 'a non-JSON line must pass through verbatim');
        assert.ok(
            done.logs.includes('FAKE-STREAM trailing-partial'),
            'a line the child never terminated must be flushed before the run is finalized',
        );

        // The spawn banner logs the template, not the substituted argv: the
        // directive embeds the story and the project's shape, and this column is
        // rendered verbatim in the drawer.
        assert.match(done.logs, /Spawning .* \{prompt\}/, 'the banner must keep the placeholder');
        assert.ok(!done.logs.includes('You are running headless'), 'the assembled prompt must never land in the log');
    });

    test('a directive too long for a command line fails before the spawn, naming the size', async () => {
        // buildWorkflowPrompt interpolates user_story_text and acceptance_criteria
        // verbatim, and both are unbounded columns a human types into. Over
        // Windows' 32,767-character command line the spawn fails with an error
        // that names neither the prompt nor its length, so the check happens
        // here where the log can say what actually went wrong.
        const epic = db.prepare('SELECT id, project_id FROM epics LIMIT 1').get();
        const oversizedId = 'story_oversized';
        db.prepare(`
            INSERT INTO stories (id, project_id, epic_id, story_key, title, user_story_text, acceptance_criteria, status, assigned_persona)
            VALUES (?, ?, ?, 'STORY-BIG', 'Oversized directive', ?, 'n/a', 'BACKLOG', 'amelia')
        `).run(oversizedId, epic.project_id, epic.id, 'x'.repeat(40000));

        const run = await runner.triggerWorkflowRun({
            projectId, storyId: oversizedId, workflowName: 'bmad-dev-story',
            runnerAgent: 'test-stream', runnerModel: 'model-s',
        });
        assert.equal(run.status, 'FAILED', run.logs);
        assert.match(run.logs, /is \d+ bytes, over the \d+-byte limit/, 'the log must name the actual size and the ceiling');
        assert.ok(!runner.activeRunIds().includes(run.id), 'nothing may be spawned once the argv is known to be too long');

        // The limit belongs to argv, not to the directive: an agent that reads
        // stdin is offered the same prompt and never consulted about its length.
        const viaStdin = runner.resolveRunnerCommand('claude-code', 'claude-opus-5', {
            commandOverride: process.execPath,
        });
        assert.equal(viaStdin.promptVia, 'stdin', 'a pipe has no command-line ceiling to breach');
    });

    test('processPendingRuns picks up PENDING runs and transitions them to execution', async () => {
        const pendingRunId = 'run_pending_test';
        db.prepare(`
            INSERT INTO workflow_runs (id, project_id, story_id, workflow_name, runner_agent, runner_model, status, logs)
            VALUES (?, ?, ?, 'bmad-dev-story', 'test-ok', 'model-a', 'PENDING', 'Pending test run')
        `).run(pendingRunId, projectId, storyId);

        const processed = await runner.processPendingRuns();
        assert.ok(processed.some((r) => r.id === pendingRunId), 'processPendingRuns must return the processed run');

        const done = await waitForTerminal(pendingRunId);
        assert.equal(done.status, 'COMPLETED', done.logs);
        assert.ok(done.logs.includes('FAKE-AGENT done'), 'the pending run must be executed by the worker runner');
    });

    test('--output-format=stream-json is honoured, and stderr is still passed through raw', async () => {
        // Two readings of one resolved argv, so one run proves both.
        //
        // The joined spelling: a bare `includes('stream-json')` matched only the
        // separated form, so an operator who wrote `--output-format=stream-json`
        // — the same request, and the shorter thing to type into an env var —
        // got raw NDJSON in the drawer with nothing to explain why.
        //
        // stderr: it is where a crash banner or a usage message lands, which is
        // the whole reason to capture it, and it is not NDJSON even when stdout
        // is. Running the formatter over it would render a stray event and
        // swallow whatever failed to parse.
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-stderrstream', runnerModel: 'model-e',
        });
        const done = await waitForTerminal(run.id);
        assert.equal(done.status, 'COMPLETED', done.logs);

        assert.match(done.logs, /Agent session started on model-e/, 'the joined flag selects the formatter too');

        assert.ok(
            done.logs.includes('"status":"STDERR-MUST-NOT-RENDER"'),
            `the stderr line must survive byte-for-byte: ${done.logs}`,
        );
        assert.ok(
            !done.logs.includes('Agent finished: STDERR-MUST-NOT-RENDER'),
            'rendering it would mean stderr had been fed through the stdout formatter',
        );
    });

    test('an override that drops --output-format leaves stdout untouched', async () => {
        // Whether stdout is parsed is derived from the resolved argv, so removing
        // the flag has to fall back to pass-through rather than run a formatter
        // over output that was never NDJSON.
        const run = await runner.triggerWorkflowRun({
            projectId, storyId, workflowName: 'bmad-dev-story', runnerAgent: 'test-rawstream', runnerModel: 'model-r',
        });
        const done = await waitForTerminal(run.id);
        assert.equal(done.status, 'COMPLETED', done.logs);
        assert.ok(done.logs.includes('"event":"init"'), `unparsed NDJSON is the expected fallback: ${done.logs}`);
        assert.ok(!done.logs.includes('Agent session started'), 'nothing may be rendered when the flag is absent');
        assert.ok(done.logs.includes('FAKE-STREAM trailing-partial'), 'pass-through still keeps a trailing partial line');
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
            body: JSON.stringify({ workflow_name: 'bmad-dev-story', runner_agent: agent, runner_model: 'gemini-3.6-flash-high' }),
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
