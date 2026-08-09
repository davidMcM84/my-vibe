// STORY-302: Background Workflow Execution Engine & Runner
//
// Launches a real external agent CLI — Antigravity or Claude Code — as a
// background child process, streams its output into workflow_runs.logs as it
// arrives, and audits the outcome in persona_logs.
//
// Three design points worth knowing before editing:
//
//   * How the assembled directive reaches the child is per-agent, decided by
//     whether the agent's template carries a `{prompt}` slot. `claude -p` reads
//     stdin, so claude-code has no slot and the prompt is written to the pipe.
//     `agy -p` takes the prompt as an argument and fails outright on stdin
//     (`flag needs an argument: -p`), so antigravity has one. The slot is only
//     safe because `agy` is a real .exe: an agent that resolves to a `.cmd`
//     shim can only be spawned through a shell, and pushing a multi-kilobyte
//     prompt through cmd.exe would be both fragile and injectable, which is why
//     resolveRunnerCommand refuses that combination rather than degrading it.
//     Every *other* interpolated value stays short and character-validated.
//   * Passing the directive in argv has a cost worth naming rather than
//     discovering: for as long as the child lives, the assembled prompt — the
//     story text, its acceptance criteria, the project's shape — is readable in
//     the OS process table by anyone who can run `ps` or open Task Manager.
//     This code goes out of its way to keep that text out of
//     workflow_runs.logs (see the spawn banner below), and argv undoes part of
//     that. It is not a choice: `agy` has no stdin path at all, so the
//     alternative is not running. claude-code, which does read stdin, keeps
//     using it precisely so it pays nothing for antigravity's constraint.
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
const { createStreamJsonFormatter } = require('./agent-stream');
const { TERMINAL_RUN_STATUSES } = require('./run-status');

// Taken from shared/runner-catalog.json rather than retyped: the catalogue is
// the single source of truth for agent and model ids, and a literal here would
// be a second one that drifts the moment the default changes. The names stay —
// other modules and the suite import them.
const DEFAULT_RUNNER_AGENT = DEFAULT_AGENT;
const DEFAULT_RUNNER_MODEL = DEFAULT_MODEL;
const DEFAULT_WORKFLOW = 'bmad-dev-story';

// A run is finished when it reaches one of these; the SSE route closes on them.
// Derived from shared/run-statuses.json rather than retyped (STORY-708): a
// status added to the catalogue but not to a literal here would be treated as
// still-live by the stream forever.
const TERMINAL_STATUSES = TERMINAL_RUN_STATUSES;

// A headless agent session can legitimately run for a long time, but never
// forever — an abandoned child would hold a slot and a pipe open indefinitely.
const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000;

// setTimeout stores its delay in a signed 32-bit integer and silently clamps
// anything larger, firing on the next tick instead of in 30 years. A budget past
// this ceiling therefore kills the run *instantly* — the exact opposite of what
// the operator who typed it wanted — so it is treated as a typo, not honoured.
const MAX_TIMEOUT_MS = 2147483647;

// How much of the budget is held back from the child's own --print-timeout, so
// it has room to print a clean result before the kill timer takes the process
// down. Ten percent, capped here: a 30-minute run does not need three minutes of
// grace, and a two-minute one cannot spare it.
const CHILD_TIMEOUT_MARGIN_MS = 30 * 1000;

// The prompt is an argv element for agents that cannot read stdin, and Windows
// caps an entire command line at 32,767 characters. buildWorkflowPrompt
// interpolates user_story_text and acceptance_criteria — two unbounded,
// user-authored columns — so the ceiling is reachable by editing a story, not
// only by a bug. Checked before the spawn because over the limit the failure is
// an opaque spawn error that names neither the prompt nor its size. The headroom
// below the hard cap covers the executable path and the rest of the template.
const MAX_ARGV_PROMPT_BYTES = 30000;

// Output is coalesced this long before being written, so a chatty child does not
// turn every stdout chunk into its own UPDATE. Short enough that a reader
// polling the table still sees progress while the process is alive.
const LOG_FLUSH_MS = 60;

// Values interpolated through {model} / {agent} / {timeout} must be inert: a
// model name, an agent name, a duration. The prompt is exempt — it is
// substituted after this check, into an argv element of its own, and only for a
// shell-free spawn (see resolveRunnerCommand).
const SAFE_ARG = /^[A-Za-z0-9._:@+/\\-]+$/;

/**
 * The agent CLIs the runner knows how to launch out of the box.
 *
 * `claude -p` reads its prompt from stdin when no prompt argument is given, so
 * its template has no `{prompt}` slot.
 *
 * `antigravity` is the headless `agy` CLI, not the `antigravity` command — that
 * one is the IDE launcher, and pointing a Run button at it opened a window
 * instead of executing anything. Each flag below is against the installed CLI:
 *   -p <prompt>        requires the prompt as an *argument*; on stdin it fails
 *                      with `flag needs an argument: -p`, and with the prompt
 *                      absent `-p` silently swallows whatever followed it.
 *   --model <id>       rejects a family name without its effort suffix, which is
 *                      why the catalogue's ids carry one.
 *   --output-format    stream-json is NDJSON; server/agent-stream.js renders it.
 *                      An operator override that drops the flag falls back to
 *                      pass-through rather than mangling plain text.
 *   --dangerously-skip-permissions
 *                      the riskiest flag here, and deliberate: a headless run
 *                      has no terminal to answer an approval prompt on, so
 *                      without it the child blocks on a question nobody can see
 *                      until the kill timer fires. The human who wired a Run
 *                      button to an agent that edits their repository chose
 *                      that; the flag makes the choice explicit instead of
 *                      leaving runs to hang. claude-code's template carries no
 *                      equivalent on purpose — `claude -p` is already
 *                      non-interactive, so granting it the same latitude would
 *                      be widening a blast radius for nothing.
 *   --print-timeout    a Go duration, defaulting to 5 minutes — well under this
 *                      runner's own budget, so the child would give up first.
 *                      `{timeout}` carries that budget in seconds, minus a
 *                      margin (see childTimeoutMs).
 */
const RUNNER_AGENTS = Object.freeze({
    'claude-code': Object.freeze({
        command: 'claude',
        args: Object.freeze(['-p', '--model', '{model}']),
        promptVia: 'stdin',
    }),
    'antigravity': Object.freeze({
        command: 'agy',
        args: Object.freeze([
            '-p', '{prompt}',
            '--add-dir', '.',
            '--model', '{model}',
            '--output-format', 'stream-json',
            '--dangerously-skip-permissions',
            '--print-timeout', '{timeout}',
        ]),
        promptVia: 'arg',
    }),
});

// The marker `--output-format stream-json` leaves in the resolved argv. Whether
// stdout is parsed is derived from the argv rather than from a registry field,
// so an operator's MYVIBE_RUNNER_<AGENT>_ARGS override stays honest in both
// directions: drop the flag and the formatter is bypassed; add it to another
// agent and its output is rendered.
const STREAM_JSON_FORMAT = 'stream-json';
const OUTPUT_FORMAT_FLAG = '--output-format';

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

/** Clean up any workflow runs left in RUNNING status from a previous process. */
function repairOrphanedRuns() {
    try {
        db.prepare(`
            UPDATE workflow_runs
            SET status = 'FAILED',
                logs = COALESCE(logs, '') || ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE status = 'RUNNING'
        `).run(`${stamp()} Run marked as FAILED due to process restart/termination.\n`);
    } catch (e) {}
}
repairOrphanedRuns();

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

/**
 * The wall-clock budget a run is held to, from the one place it is decided.
 *
 * Both the `--print-timeout` the child is told about and the kill timer that
 * enforces it read this, so they can never disagree — a child that gave up at 5
 * minutes inside a 30-minute budget was the original defect.
 */
function resolveTimeoutMs(timeoutMs) {
    return usableTimeoutMs(timeoutMs)
        || usableTimeoutMs(process.env.MYVIBE_RUNNER_TIMEOUT_MS)
        || DEFAULT_TIMEOUT_MS;
}

/**
 * One candidate budget, or null if it is not a duration this runner can honour.
 *
 * `Number(x) > 0` was too generous in two directions that both broke a run
 * without saying so. `Infinity` passes it, and since SAFE_ARG allows letters it
 * reached the child's argv as the literal `Infinitys`. Anything above
 * MAX_TIMEOUT_MS passes it too, and setTimeout clamps it into firing at once,
 * killing the run on the spot. Both are operator typos, so the answer is to fall
 * through to the next source rather than to fail the run over a bad number.
 */
function usableTimeoutMs(value) {
    const ms = Number(value);
    if (!Number.isFinite(ms) || ms <= 0 || ms > MAX_TIMEOUT_MS) return null;
    return ms;
}

/**
 * The deadline the *child* is told about, deliberately shorter than the one the
 * runner enforces.
 *
 * Both come from the same budget — that is the whole point of resolveTimeoutMs —
 * but making them identical put the child's own timeout and killChild in a race,
 * and which one won decided whether the run's log explained itself (`timed out
 * after Nms`, from an agent that had time to say so) or read as a bare non-zero
 * exit. The margin is grace, not a second budget.
 *
 * Floored at one second: a budget too small to give any back still has to leave
 * the child a positive duration, because `0s` means "no timeout" to Go. For such
 * a budget the child's deadline is nominally past the runner's, which is the
 * pre-existing behaviour and harmless — the kill timer is still the backstop.
 */
function childTimeoutMs(limitMs) {
    return Math.max(1000, limitMs - Math.min(CHILD_TIMEOUT_MARGIN_MS, Math.ceil(limitMs / 10)));
}

/**
 * Milliseconds as a Go duration literal, which is what `agy --print-timeout`
 * parses. Seconds rather than milliseconds so the value stays readable in the
 * spawn banner, and rounded up so a sub-second budget never becomes `0s` — Go
 * reads that as "no timeout", the opposite of what was asked for.
 */
function goDurationSeconds(ms) {
    return `${Math.max(1, Math.ceil(ms / 1000))}s`;
}

/**
 * Whether the resolved argv asked for NDJSON on stdout.
 *
 * Both spellings a CLI accepts for a flag with a value have to be recognised: a
 * bare `includes('stream-json')` matched only the separated form, so an operator
 * who wrote `--output-format=stream-json` — the same request, and the shorter
 * thing to type into an env var — got raw NDJSON in the drawer with no hint why.
 * Matching the value against its flag rather than on its own also keeps an
 * unrelated argument that happens to read `stream-json` from switching the
 * formatter on.
 */
function wantsStreamJson(args) {
    return args.some((arg, i) => (
        (arg === STREAM_JSON_FORMAT && args[i - 1] === OUTPUT_FORMAT_FLAG)
        || arg === `${OUTPUT_FORMAT_FLAG}=${STREAM_JSON_FORMAT}`
    ));
}

/** Substitutes {model} / {agent} / {timeout} into one argv entry, refusing unsafe values. */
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
 * @param {number} [opts.timeoutMs]  the run's own budget, rendered into
 *   `{timeout}` as a Go duration less a margin (childTimeoutMs). Omitted
 *   resolves the same way the kill timer does, so a caller with no opinion still
 *   gets a consistent pair.
 * @returns {{agent: string, command: string, args: string[], shell: boolean, promptVia: 'stdin'|'arg'}}
 * @throws  Error with .code RUNNER_UNKNOWN_AGENT | RUNNER_COMMAND_NOT_FOUND |
 *   RUNNER_UNSAFE_ARG | RUNNER_PROMPT_SLOT
 */
function resolveRunnerCommand(agentName, model, { commandOverride, timeoutMs } = {}) {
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
    const timeout = goDurationSeconds(childTimeoutMs(resolveTimeoutMs(timeoutMs)));
    // {prompt} is deliberately absent from the value set: it is substituted
    // after this pass, so the directive is never measured against SAFE_ARG (it
    // is prose, and would always fail) and never merged into a longer argv
    // entry (which is what would make it shell-interpolable).
    const cliModel = (agent === 'claude-code' && model === 'claude-opus-5') ? 'opus' : model;
    const args = template.map((arg) => interpolateArg(arg, { model: cliModel, agent, timeout }));

    const resolved = resolveExecutable(command);
    if (!resolved) {
        throw configError(
            'RUNNER_COMMAND_NOT_FOUND',
            `Runner command '${command}' for agent '${agent}' was not found on PATH. Install it, or set MYVIBE_RUNNER_${key}_COMMAND to its full path.`,
        );
    }

    // The substitution in triggerWorkflowRun replaces a *whole* argv element, so
    // `--prompt={prompt}` would hand the CLI the literal placeholder while the
    // stdin pipe was already closed: an agent launched with no task, exiting 0,
    // recorded as a successful run that did nothing. Rejected here rather than
    // supported, because an argv element of its own is also what keeps the
    // directive from being merged into a longer, shell-interpolable token.
    const malformed = args.find((arg) => arg.includes('{prompt}') && arg !== '{prompt}');
    if (malformed) {
        throw configError(
            'RUNNER_PROMPT_SLOT',
            `The argument template for agent '${agent}' embeds the prompt inside '${malformed}'. {prompt} must be an argv element of its own — write ["--prompt", "{prompt}"], not ["--prompt={prompt}"] — because the runner substitutes whole elements. Fix MYVIBE_RUNNER_${key}_ARGS.`,
        );
    }

    const hasPromptSlot = args.includes('{prompt}');
    const declared = (base && base.promptVia) || 'stdin';
    // An agent whose CLI takes the prompt as an argument cannot be rescued by
    // writing it to stdin — `agy -p` fails outright there — so a template
    // missing the slot is a misconfiguration, not a mode. Left silent it read as
    // a success: argv untouched, the stdin branch skipped, an empty pipe closed,
    // the child exiting 0 with nothing to do.
    if (declared === 'arg' && !hasPromptSlot) {
        throw configError(
            'RUNNER_PROMPT_SLOT',
            `Agent '${agent}' passes its prompt as a command-line argument — its CLI cannot read one from stdin — but the template in force carries no {prompt} slot (${args.join(' ') || '(empty)'}). Add a "{prompt}" element to MYVIBE_RUNNER_${key}_ARGS, e.g. ["-p", "{prompt}", "--model", "{model}"], or unset it to restore the built-in template.`,
        );
    }

    const promptVia = hasPromptSlot ? 'arg' : declared;
    if (promptVia === 'arg' && resolved.shell) {
        // The template may be the shipped one rather than an override — the
        // antigravity default carries {prompt} because `agy` is a real .exe —
        // so the message names the template actually in force and the variable
        // that replaces it, instead of assuming the operator wrote it.
        const source = parseArgsTemplate(process.env[`MYVIBE_RUNNER_${key}_ARGS`])
            ? `MYVIBE_RUNNER_${key}_ARGS`
            : `the built-in template for '${agent}' (${template.join(' ')})`;
        // "Drop the slot and it goes on stdin" is only advice for an agent whose
        // CLI can read stdin. For one that declares promptVia 'arg' it is a
        // dead end — the guard above rejects that template outright — so the
        // only real fix there is to point at the executable rather than a shim.
        const remedy = declared === 'arg'
            ? `Point MYVIBE_RUNNER_${key}_COMMAND at the real executable — no MYVIBE_RUNNER_${key}_ARGS template can avoid this one, because this agent's CLI cannot take the prompt on stdin at all.`
            : `Point MYVIBE_RUNNER_${key}_COMMAND at the real executable, or set MYVIBE_RUNNER_${key}_ARGS to a template without {prompt} so the prompt arrives on stdin.`;
        throw configError(
            'RUNNER_UNSAFE_ARG',
            `Agent '${agent}' resolves to a shell script (${resolved.file}), which can only be spawned through a shell, so the prompt cannot be passed as an argument. It comes from ${source}. ${remedy}`,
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

    return executeWorkflowRun(runId, story, {
        workflow,
        agent,
        model,
        targetProject,
        timeoutMs,
    });
}

/**
 * Spawns and manages the execution process for a workflow run that is set to RUNNING.
 */
async function executeWorkflowRun(runId, story, { workflow, agent, model, targetProject, timeoutMs }) {
    // An escape hatch for CI and for anyone who wants the automation map wired
    // up without a Kanban drag launching a billable agent.
    if (isEnabledFlag(process.env.MYVIBE_RUNNER_DISABLED)) {
        return finalizeRun(
            runId,
            'CANCELLED',
            `${stamp()} MYVIBE_RUNNER_DISABLED is set, so no agent process was spawned. Unset it to execute workflows for real.\n`,
        );
    }

    // Resolved before the command, not after: the agent's argv template carries
    // this budget to the child as `--print-timeout` and the kill timer below
    // enforces it. Computing it twice is how the child came to give up at its own
    // 5-minute default while the runner still considered the run healthy for
    // another twenty-five. The child's copy is deliberately a little shorter
    // (childTimeoutMs) so it can report its own timeout before being killed.
    const limit = resolveTimeoutMs(timeoutMs);

    let spec;
    try {
        spec = resolveRunnerCommand(agent, model, { timeoutMs: limit });
    } catch (err) {
        return finalizeRun(runId, 'FAILED', `${stamp()} ${err.message}\n`);
    }

    const prompt = buildWorkflowPrompt({ story, workflowName: workflow, projectId: targetProject });

    // Only argv is length-capped; a stdin pipe has no such limit, which is one
    // more reason claude-code keeps using it. Failing here — with the size and
    // the ceiling in the log — is the difference between "your story is too long
    // to pass on the command line" and a spawn error naming neither.
    if (spec.promptVia === 'arg') {
        const bytes = Buffer.byteLength(prompt, 'utf8');
        if (bytes > MAX_ARGV_PROMPT_BYTES) {
            return finalizeRun(
                runId,
                'FAILED',
                `${stamp()} The directive for ${story.story_key} is ${bytes} bytes, over the ${MAX_ARGV_PROMPT_BYTES}-byte limit for a command-line argument (Windows caps an entire command line at 32767 characters). Agent '${agent}' takes its prompt in argv, so it cannot be sent. Shorten the story's user story or acceptance criteria, or run it on an agent that reads stdin.\n`,
            );
        }
    }

    const argv = spec.promptVia === 'arg'
        ? spec.args.map((a) => (a === '{prompt}' ? prompt : a))
        : spec.args;

    // spec.args, not argv: the placeholder is what gets logged. The directive
    // embeds the story text and the project's shape, and workflow_runs.logs is
    // rendered verbatim in the drawer and returned by the runs API — the prompt
    // has no business in either.
    appendLogNow(runId, `${stamp()} Spawning ${spec.command} ${spec.args.join(' ')}\n`);

    let runnerCwd = cleanText(process.env.MYVIBE_RUNNER_CWD);
    if (!runnerCwd && targetProject) {
        try {
            const targetProj = db.prepare('SELECT directory FROM projects WHERE id = ?').get(targetProject);
            if (targetProj && targetProj.directory && fs.existsSync(targetProj.directory)) {
                runnerCwd = targetProj.directory;
            }
        } catch (err) {}
    }
    if (!runnerCwd) {
        try {
            const activeProj = db.prepare("SELECT directory FROM projects WHERE status = 'ACTIVE' ORDER BY rowid DESC LIMIT 1").get();
            if (activeProj && activeProj.directory && fs.existsSync(activeProj.directory)) {
                runnerCwd = activeProj.directory;
            }
        } catch (err) {}
    }
    if (!runnerCwd) {
        runnerCwd = process.cwd();
    }

    let child;
    try {
        child = spawn(spec.command, argv, {
            cwd: runnerCwd,
            env: {
                ...process.env,
                MYVIBE_RUN_ID: runId,
                MYVIBE_PROJECT_ID: targetProject,
                MYVIBE_STORY_ID: story.id,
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

    state.timeout = setTimeout(() => {
        state.timedOut = true;
        appendLog(runId, `${stamp()} Run exceeded its ${limit}ms budget; terminating the agent process.\n`);
        killChild(child);
    }, limit);
    state.timeout.unref();

    // Only stdout carries the structured stream, and only when the resolved argv
    // actually asked for it — an operator override that drops the flag gets the
    // old verbatim behaviour rather than a formatter chewing on plain text.
    // stderr is never parsed: a crash banner or usage text is the whole reason
    // to read it, and it is not NDJSON.
    const formatter = wantsStreamJson(spec.args) ? createStreamJsonFormatter({ stamp }) : null;
    // A trailing line the child never terminated is still output; releasing it
    // is idempotent, so both terminal paths below can call this.
    const flushFormatter = () => { if (formatter) appendLog(runId, formatter.flush()); };

    child.stdout.setEncoding('utf8');
    child.stdout.on('error', (err) => appendLog(runId, `${stamp()} stdout error: ${err.message}\n`));
    child.stdout.on('data', (chunk) => appendLog(runId, formatter ? formatter.write(chunk) : chunk));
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
        flushFormatter();
        finalizeRun(runId, 'FAILED', `${stamp()} Agent process error: ${err.message}\n`, state);
    });

    child.on('close', (code, signal) => {
        flushFormatter();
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

/**
 * Scans workflow_runs for records with status 'PENDING', transitions them to
 * 'RUNNING', and executes their agent child processes.
 *
 * @returns {Promise<Array<object>>} Array of executed run records
 */
async function processPendingRuns() {
    const pending = db.prepare("SELECT * FROM workflow_runs WHERE status = 'PENDING' ORDER BY created_at ASC").all();
    const results = [];

    for (const run of pending) {
        if (activeRuns.has(run.id)) continue;

        const updateResult = db.prepare(
            "UPDATE workflow_runs SET status = 'RUNNING', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'PENDING'",
        ).run(run.id);

        if (updateResult.changes === 0) continue;

        const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(run.story_id);
        if (!story) {
            finalizeRun(run.id, 'FAILED', `${stamp()} Story '${run.story_id}' not found.\n`);
            continue;
        }

        const runRecord = await executeWorkflowRun(run.id, story, {
            workflow: run.workflow_name,
            agent: run.runner_agent,
            model: run.runner_model,
            targetProject: run.project_id,
        });

        results.push(runRecord);
    }

    return results;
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

function hasActiveRuns() {
    return activeRuns.size > 0;
}

module.exports = {
    triggerWorkflowRun,
    processPendingRuns,
    cancelWorkflowRun,
    cancelAllRuns,
    activeRunIds,
    hasActiveRuns,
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

