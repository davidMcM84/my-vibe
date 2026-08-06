// STORY-302: Background Workflow Execution Engine & Runner
//
// Launches a real external agent CLI — Antigravity or Claude Code — as a
// background child process, streams its output into workflow_runs.logs as it
// arrives, and audits the outcome in persona_logs.
//
// Three design points worth knowing before editing:
//
//   * The assembled directive is delivered on the child's **stdin**, never as a
//     command-line argument. On Windows an agent installed as a `.cmd` shim can
//     only be spawned through a shell (Node refuses `.cmd` with shell:false),
//     and passing a multi-kilobyte prompt through cmd.exe would be both fragile
//     and injectable. Only short, character-validated values ever reach argv.
//   * Every agent's command and argument template can be replaced by
//     environment variable, so a CLI whose flags differ from the defaults below
//     needs no code change — and so the tests can exercise the real spawn path
//     against a fake binary.
//   * triggerWorkflowRun resolves as soon as the run row exists. The process
//     outlives the call; callers observe it through workflow_runs, the
//     runnerEvents bus, or the SSE route in server/index.js.

const { spawn, spawnSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { v4: uuidv4 } = require('uuid');
const db = require('./db');
const { DEFAULT_AGENT, DEFAULT_MODEL, defaultModelFor } = require('./model-catalog');

// Taken from shared/runner-catalog.json rather than retyped: the catalogue is
// the single source of truth for agent and model ids, and a literal here would
// be a second one that drifts the moment the default changes. The names stay —
// other modules and the suite import them.
const DEFAULT_RUNNER_AGENT = DEFAULT_AGENT;
const DEFAULT_RUNNER_MODEL = DEFAULT_MODEL;
const DEFAULT_WORKFLOW = 'bmad-dev-story';

// A run is finished when it reaches one of these; the SSE route closes on them.
const TERMINAL_STATUSES = Object.freeze(['COMPLETED', 'FAILED', 'CANCELLED']);

// A headless agent session can legitimately run for a long time, but never
// forever — an abandoned child would hold a slot and a pipe open indefinitely.
const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000;

// Output is coalesced this long before being written, so a chatty child does not
// turn every stdout chunk into its own UPDATE. Short enough that a reader
// polling the table still sees progress while the process is alive.
const LOG_FLUSH_MS = 60;

// Values interpolated into argv must be inert: a model name, an agent name. The
// prompt goes via stdin precisely so nothing long or user-authored lands here.
const SAFE_ARG = /^[A-Za-z0-9._:@+/\\-]+$/;

/**
 * The agent CLIs the runner knows how to launch out of the box.
 *
 * `claude -p` reads its prompt from stdin when no prompt argument is given.
 * The antigravity template mirrors that shape; it is a best-effort default and
 * is expected to be corrected in the field through MYVIBE_RUNNER_ANTIGRAVITY_ARGS
 * rather than by editing this table.
 */
const RUNNER_AGENTS = Object.freeze({
    'claude-code': Object.freeze({
        command: 'claude',
        args: Object.freeze(['-p', '--model', '{model}']),
        promptVia: 'stdin',
    }),
    'antigravity': Object.freeze({
        command: 'antigravity',
        args: Object.freeze(['-p', '--model', '{model}']),
        promptVia: 'stdin',
    }),
});

// --- shared event bus --------------------------------------------------------
// 'log'    -> { runId, chunk }
// 'status' -> { runId, status, run }
const runnerEvents = new EventEmitter();
runnerEvents.setMaxListeners(0);

// runId -> { child, spec, timeout, cancelled, timedOut, settled }
const activeRuns = new Map();
// runId -> { text, timer } pending log writes
const logBuffers = new Map();

// --- small helpers -----------------------------------------------------------

function stamp() {
    return `[${new Date().toISOString()}]`;
}

function cleanText(value) {
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function normalizeAgent(value) {
    return (cleanText(value) || DEFAULT_RUNNER_AGENT).toLowerCase();
}

/** '0', 'false' and 'no' turn a boolean environment flag off, not on. */
function isEnabledFlag(value) {
    const text = cleanText(value);
    if (!text) return false;
    return !['0', 'false', 'no', 'off'].includes(text.toLowerCase());
}

/** 'claude-code' -> 'CLAUDE_CODE', the infix of its environment overrides. */
function envKey(agent) {
    return agent.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
}

function configError(code, message) {
    const err = new Error(message);
    err.code = code;
    return err;
}

/** MYVIBE_RUNNER_<AGENT>_ARGS is a JSON array; anything else is ignored. */
function parseArgsTemplate(raw) {
    const text = cleanText(raw);
    if (!text) return null;
    try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) return parsed.map((a) => String(a));
    } catch (e) { /* fall through to the shell-style split below */ }
    // Tolerate a plain space-separated / quoted string for hand-edited .env files
    const matches = text.match(/(?:[^\s"]+|"[^"]*")+/g) || [];
    return matches.map((m) => m.replace(/^"|"$/g, '')).filter(Boolean);
}

/**
 * Locates `command` the way a shell would. On Windows an agent is usually a
 * `.cmd` shim next to the `.exe`, and Node refuses to spawn `.cmd`/`.bat`
 * without a shell, so the resolved extension also decides `shell`.
 */
function resolveExecutable(command) {
    const isWin = process.platform === 'win32';
    const exts = isWin
        ? (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').map((e) => e.trim()).filter(Boolean)
        : [''];

    const candidates = [];
    const looksLikePath = path.isAbsolute(command) || command.includes('/') || command.includes('\\');

    if (looksLikePath) {
        if (isWin && !path.extname(command)) {
            for (const ext of exts) candidates.push(command + ext.toLowerCase());
        }
        candidates.push(path.resolve(command));
    } else {
        for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
            if (isWin && !path.extname(command)) {
                for (const ext of exts) candidates.push(path.join(dir, command + ext.toLowerCase()));
            }
            candidates.push(path.join(dir, command));
        }
    }

    for (const file of candidates) {
        try {
            if (fs.statSync(file).isFile()) {
                const ext = path.extname(file).toLowerCase();
                return { file, shell: ext === '.cmd' || ext === '.bat' };
            }
        } catch (e) { /* not this one */ }
    }
    return null;
}

/** Substitutes {model} / {agent} into one argv entry, refusing unsafe values. */
function interpolateArg(template, values) {
    if (!template.includes('{')) return template;
    return template.replace(/\{(\w+)\}/g, (match, name) => {
        if (!(name in values)) return match;
        const value = String(values[name]);
        if (!SAFE_ARG.test(value)) {
            throw configError(
                'RUNNER_UNSAFE_ARG',
                `Refusing to pass '${value}' to the runner as ${name}: only letters, digits and . _ : @ + / \\ - are allowed on the command line.`,
            );
        }
        return value;
    });
}

// --- AC #1: command resolution ------------------------------------------------

/**
 * Resolves the executable and argv for an agent/model pair.
 *
 * @param {string} agentName  e.g. 'claude-code', 'antigravity'
 * @param {string} model      the model the run selected
 * @param {object} [opts]
 * @param {string} [opts.commandOverride]  bypasses registry + env lookup
 * @returns {{agent: string, command: string, args: string[], shell: boolean, promptVia: 'stdin'|'arg'}}
 * @throws  Error with .code RUNNER_UNKNOWN_AGENT | RUNNER_COMMAND_NOT_FOUND | RUNNER_UNSAFE_ARG
 */
function resolveRunnerCommand(agentName, model, { commandOverride } = {}) {
    const agent = normalizeAgent(agentName);
    const key = envKey(agent);
    const base = RUNNER_AGENTS[agent];

    const command = cleanText(commandOverride)
        || cleanText(process.env[`MYVIBE_RUNNER_${key}_COMMAND`])
        || (base && base.command);

    if (!command) {
        throw configError(
            'RUNNER_UNKNOWN_AGENT',
            `Unknown runner agent '${agent}'. Set MYVIBE_RUNNER_${key}_COMMAND (and optionally MYVIBE_RUNNER_${key}_ARGS, a JSON array) to point it at an installed CLI.`,
        );
    }

    const template = parseArgsTemplate(process.env[`MYVIBE_RUNNER_${key}_ARGS`])
        || (base ? [...base.args] : []);
    const args = template.map((arg) => interpolateArg(arg, { model, agent }));

    const resolved = resolveExecutable(command);
    if (!resolved) {
        throw configError(
            'RUNNER_COMMAND_NOT_FOUND',
            `Runner command '${command}' for agent '${agent}' was not found on PATH. Install it, or set MYVIBE_RUNNER_${key}_COMMAND to its full path.`,
        );
    }

    const promptVia = args.includes('{prompt}') ? 'arg' : ((base && base.promptVia) || 'stdin');
    if (promptVia === 'arg' && resolved.shell) {
        throw configError(
            'RUNNER_UNSAFE_ARG',
            `Agent '${agent}' resolves to a shell script (${resolved.file}), so the prompt cannot be passed as an argument. Remove {prompt} from MYVIBE_RUNNER_${key}_ARGS and let it arrive on stdin.`,
        );
    }

    return { agent, command: resolved.file, args, shell: resolved.shell, promptVia };
}

// --- the directive handed to the agent ---------------------------------------

/** The persona each BMAD workflow acts as, for the audit trail. */
function personaForWorkflow(workflowName) {
    const name = String(workflowName || '').toLowerCase();
    if (name.includes('create') || name.includes('prd') || name.includes('brief')) return 'mary';
    if (name.includes('review') || name.includes('qa') || name.includes('test')) return 'paige';
    if (name.includes('arch') || name.includes('invariant')) return 'winston';
    if (name.includes('doc')) return 'john';
    return 'amelia';
}

/**
 * The prompt the child receives on stdin: the slash command it is being asked
 * to run, the story as the database holds it, and enough project context that
 * the agent does not have to rediscover the spine.
 */
function buildWorkflowPrompt({ story, workflowName, projectId }) {
    const count = (sql, ...params) => {
        try { return db.prepare(sql).get(...params).c; } catch (e) { return 0; }
    };
    const epics = count("SELECT COUNT(*) AS c FROM epics WHERE project_id = ? AND status != 'COMPLETED'", projectId);
    const stories = count('SELECT COUNT(*) AS c FROM stories WHERE project_id = ?', projectId);
    const invariants = count('SELECT COUNT(*) AS c FROM architecture_invariants WHERE project_id = ?', projectId);

    return [
        `/${workflowName} ${story.story_key}`,
        '',
        `You are running headless inside the MyVibe BMAD framework. The project state lives in`,
        `the local SQLite database at .vibe/project.db; MYVIBE.md mirrors its live schema.`,
        '',
        `Project: ${projectId}`,
        `Story: ${story.story_key} — ${story.title}`,
        `Assigned persona: @${story.assigned_persona || personaForWorkflow(workflowName)}`,
        '',
        'User story:',
        story.user_story_text || '(none recorded)',
        '',
        'Acceptance criteria:',
        story.acceptance_criteria || '(none recorded)',
        '',
        `Database context: ${epics} active epics, ${stories} stories, ${invariants} architecture invariants.`,
        '',
        `Execute the /${workflowName} workflow for ${story.story_key} and report what you changed.`,
        '',
    ].join('\n');
}

// --- log capture --------------------------------------------------------------

function readRun(runId) {
    return db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(runId);
}

/** Emits immediately for live subscribers; persists on a short coalescing timer. */
function appendLog(runId, text) {
    if (!text) return;
    const state = activeRuns.get(runId);
    if (state && state.finalized) return;
    runnerEvents.emit('log', { runId, chunk: text });

    const buffer = logBuffers.get(runId) || { text: '', timer: null };
    buffer.text += text;
    if (!buffer.timer) buffer.timer = setTimeout(() => flushLog(runId), LOG_FLUSH_MS);
    logBuffers.set(runId, buffer);
}

function flushLog(runId) {
    const buffer = logBuffers.get(runId);
    if (!buffer) return;
    if (buffer.timer) clearTimeout(buffer.timer);
    logBuffers.delete(runId);
    if (!buffer.text) return;
    try {
        db.prepare('UPDATE workflow_runs SET logs = COALESCE(logs, \'\') || ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
            .run(buffer.text, runId);
    } catch (e) {
        // A vanished run (project deleted mid-flight) must not take the server down
        console.error(`Failed to persist logs for ${runId}:`, e.message);
    }
}

function appendLogNow(runId, text) {
    appendLog(runId, text);
    flushLog(runId);
}

// --- terminal state + audit ---------------------------------------------------

/** AC #2: the audit trail records how every run ended, not just the happy path. */
function writeAudit(run) {
    if (!run) return;
    try {
        const story = db.prepare('SELECT story_key FROM stories WHERE id = ?').get(run.story_id);
        const storyKey = story ? story.story_key : run.story_id;
        db.prepare(`
            INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
            VALUES (?, ?, ?, 'WORKFLOW_EXEC', ?, ?)
        `).run(
            'log_' + uuidv4().slice(0, 8),
            run.project_id,
            personaForWorkflow(run.workflow_name),
            `Workflow run ${run.id}: /${run.workflow_name} for ${storyKey} via ${run.runner_agent} (${run.runner_model}) finished ${run.status}`,
            `UPDATE workflow_runs SET status = '${run.status}' WHERE id = '${run.id}'`,
        );
    } catch (e) {
        console.error(`Failed to audit workflow run ${run.id}:`, e.message);
    }
}

/**
 * Drives a run to its terminal state exactly once.
 *
 * A child can emit both 'error' and 'close', so the guard lives on the run's
 * own state object — the one both handlers close over. Runs finalized before a
 * process exists (disabled runner, bad config) have no state and no second
 * caller, so they need none.
 */
function finalizeRun(runId, status, note, state) {
    if (state) {
        if (state.settled) return readRun(runId);
        state.settled = true;
        if (state.timeout) clearTimeout(state.timeout);
    }

    if (note) appendLog(runId, note);
    if (state) state.finalized = true;
    flushLog(runId);

    db.prepare('UPDATE workflow_runs SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
        .run(status, runId);

    activeRuns.delete(runId);

    const run = readRun(runId);
    writeAudit(run);
    runnerEvents.emit('status', { runId, status, run });
    return run;
}

/**
 * Windows has no signals: child.kill() terminates the shim but can orphan the
 * real agent underneath it, so the whole tree is taken down by pid.
 */
function killChild(child, sync = false) {
    if (!child || child.exitCode !== null) return;
    try {
        if (process.platform === 'win32' && child.pid) {
            if (sync) {
                try { spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch (e) {}
            } else {
                spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
                    .on('error', () => { try { child.kill(); } catch (e) { /* already gone */ } });
            }
        } else {
            child.kill(sync ? 'SIGKILL' : 'SIGTERM');
            if (!sync) {
                setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) { /* already gone */ } }, 3000).unref();
            }
        }
    } catch (e) {
        try { child.kill(); } catch (e2) { /* already gone */ }
    }
}

// --- AC #1: the engine --------------------------------------------------------

/**
 * Executes a BMAD workflow against a story in a background agent process.
 *
 * Resolves as soon as the workflow_runs row exists — the child outlives the
 * call. A configuration problem (unknown agent, missing binary, disabled
 * runner) is reported as a FAILED/CANCELLED run with an explanatory log rather
 * than as a rejection; only an unknown story rejects, because there is then
 * nothing to attach a run to.
 *
 * @param {object} params
 * @param {string} params.projectId
 * @param {string} params.storyId
 * @param {string} params.workflowName
 * @param {string} [params.runnerAgent='antigravity']
 * @param {string} [params.runnerModel] omitted or blank resolves to the chosen
 *   agent's own default, not the default agent's
 * @param {number} [params.timeoutMs]
 * @returns {Promise<object>} the workflow_runs record
 */
async function triggerWorkflowRun({
    projectId,
    storyId,
    workflowName,
    runnerAgent = DEFAULT_RUNNER_AGENT,
    // No destructuring default: substituting one here would resolve the model
    // before the agent is known, pairing claude-code with a Gemini id whenever
    // the caller omitted it. The agent-aware default is applied below.
    runnerModel,
    timeoutMs,
} = {}) {
    const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(storyId);
    if (!story) {
        throw new Error(`Story '${storyId}' not found`);
    }

    const workflow = cleanText(workflowName) || DEFAULT_WORKFLOW;
    const agent = normalizeAgent(runnerAgent);
    // Defaulted against the agent that will run it, not against the default
    // agent's model — `DEFAULT_RUNNER_MODEL` would pair claude-code with a Gemini
    // id whenever a caller omitted the model.
    const model = cleanText(runnerModel) || defaultModelFor(agent);
    const targetProject = projectId || story.project_id || 'proj_myvibe';
    const runId = 'run_' + uuidv4().slice(0, 8);

    db.prepare(`
        INSERT INTO workflow_runs (id, project_id, story_id, workflow_name, runner_agent, runner_model, status, logs)
        VALUES (?, ?, ?, ?, ?, ?, 'RUNNING', ?)
    `).run(
        runId,
        targetProject,
        storyId,
        workflow,
        agent,
        model,
        `${stamp()} Queued /${workflow} for ${story.story_key} on ${agent} (${model}).\n`,
    );

    // An escape hatch for CI and for anyone who wants the automation map wired
    // up without a Kanban drag launching a billable agent.
    if (isEnabledFlag(process.env.MYVIBE_RUNNER_DISABLED)) {
        return finalizeRun(
            runId,
            'CANCELLED',
            `${stamp()} MYVIBE_RUNNER_DISABLED is set, so no agent process was spawned. Unset it to execute workflows for real.\n`,
        );
    }

    let spec;
    try {
        spec = resolveRunnerCommand(agent, model);
    } catch (err) {
        return finalizeRun(runId, 'FAILED', `${stamp()} ${err.message}\n`);
    }

    const prompt = buildWorkflowPrompt({ story, workflowName: workflow, projectId: targetProject });
    const argv = spec.promptVia === 'arg'
        ? spec.args.map((a) => (a === '{prompt}' ? prompt : a))
        : spec.args;

    appendLogNow(runId, `${stamp()} Spawning ${spec.command} ${spec.args.join(' ')}\n`);

    let child;
    try {
        child = spawn(spec.command, argv, {
            cwd: cleanText(process.env.MYVIBE_RUNNER_CWD) || process.cwd(),
            env: {
                ...process.env,
                MYVIBE_RUN_ID: runId,
                MYVIBE_PROJECT_ID: targetProject,
                MYVIBE_STORY_ID: storyId,
                MYVIBE_STORY_KEY: story.story_key,
                MYVIBE_WORKFLOW: workflow,
                // A spawned agent driving this same API must not cascade into
                // further agent launches.
                MYVIBE_RUNNER_DISABLED: '1',
            },
            stdio: ['pipe', 'pipe', 'pipe'],
            shell: spec.shell,
            windowsHide: true,
        });
    } catch (err) {
        return finalizeRun(runId, 'FAILED', `${stamp()} Failed to spawn '${spec.command}': ${err.message}\n`);
    }

    const persona = story.assigned_persona || personaForWorkflow(workflow);
    const state = { child, spec, persona, timeout: null, cancelled: false, timedOut: false };
    activeRuns.set(runId, state);

    const limit = Number(timeoutMs) > 0
        ? Number(timeoutMs)
        : (Number(process.env.MYVIBE_RUNNER_TIMEOUT_MS) > 0 ? Number(process.env.MYVIBE_RUNNER_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS);
    state.timeout = setTimeout(() => {
        state.timedOut = true;
        appendLog(runId, `${stamp()} Run exceeded its ${limit}ms budget; terminating the agent process.\n`);
        killChild(child);
    }, limit);
    state.timeout.unref();

    child.stdout.setEncoding('utf8');
    child.stdout.on('error', (err) => appendLog(runId, `${stamp()} stdout error: ${err.message}\n`));
    child.stdout.on('data', (chunk) => appendLog(runId, chunk));
    child.stderr.setEncoding('utf8');
    child.stderr.on('error', (err) => appendLog(runId, `${stamp()} stderr error: ${err.message}\n`));
    child.stderr.on('data', (chunk) => appendLog(runId, chunk));

    if (spec.promptVia === 'stdin') {
        // A child that exits before reading gives us EPIPE; that is its choice,
        // not a runner failure, so the exit code stays the verdict.
        child.stdin.on('error', () => {});
        child.stdin.end(prompt, 'utf8');
    } else {
        child.stdin.end();
    }

    child.on('error', (err) => {
        finalizeRun(runId, 'FAILED', `${stamp()} Agent process error: ${err.message}\n`, state);
    });

    child.on('close', (code, signal) => {
        if (state.cancelled) {
            return finalizeRun(runId, 'CANCELLED', `${stamp()} Run cancelled; agent process terminated (${signal || 'killed'}).\n`, state);
        }
        if (state.timedOut) {
            return finalizeRun(runId, 'FAILED', `${stamp()} Workflow /${workflow} timed out after ${limit}ms.\n`, state);
        }
        if (code === 0) {
            return finalizeRun(runId, 'COMPLETED', `${stamp()} Workflow /${workflow} completed successfully (exit code 0).\n`, state);
        }
        const how = code === null ? `signal ${signal}` : `exit code ${code}`;
        return finalizeRun(runId, 'FAILED', `${stamp()} Workflow /${workflow} failed with ${how}.\n`, state);
    });

    return readRun(runId);
}

/** Terminates a live run. Returns false if it was already finished or unknown. */
function cancelWorkflowRun(runId, { sync = false } = {}) {
    const state = activeRuns.get(runId);
    if (!state || state.cancelled) return false;
    state.cancelled = true;
    appendLog(runId, `${stamp()} Cancellation requested.\n`);
    killChild(state.child, sync);
    if (sync) {
        finalizeRun(runId, 'CANCELLED', `${stamp()} Run cancelled on shutdown; agent process terminated.\n`, state);
    }
    return true;
}

/** Used on server shutdown so no agent process is orphaned. */
function cancelAllRuns({ sync = false } = {}) {
    let cancelled = 0;
    for (const runId of [...activeRuns.keys()]) {
        if (cancelWorkflowRun(runId, { sync })) cancelled += 1;
    }
    return cancelled;
}

function activeRunIds() {
    return [...activeRuns.keys()];
}

module.exports = {
    triggerWorkflowRun,
    cancelWorkflowRun,
    cancelAllRuns,
    activeRunIds,
    runnerEvents,
    resolveRunnerCommand,
    resolveExecutable,
    buildWorkflowPrompt,
    personaForWorkflow,
    RUNNER_AGENTS,
    TERMINAL_STATUSES,
    DEFAULT_RUNNER_AGENT,
    DEFAULT_RUNNER_MODEL,
};
