// Renders an agent CLI's `--output-format stream-json` NDJSON into log lines a
// human can read.
//
// The Kanban drawer shows `workflow_runs.logs` as a raw <pre> (KanbanTab.jsx:376),
// so whatever reaches that column is what the user reads. `agy` in stream-json
// mode emits one JSON object per line — init, a step_update per tool call or
// model turn, and a final result — which is precise, machine-shaped, and
// unreadable in a log box. This module is the translation layer.
//
// Two properties matter more than the formatting itself:
//
//   * It is stateful because chunks from child.stdout are *stream* boundaries,
//     not line boundaries: a single event can arrive as two chunks, and two
//     events can arrive as one. A partial trailing line is carried forward until
//     the newline that completes it, and flush() releases whatever is left when
//     the child exits mid-line.
//   * A line that does not parse as JSON is emitted verbatim. A crash banner,
//     a usage message, or `Error: invalid model selection ...` is exactly the
//     output a failing run is diagnosed from, so it must never be swallowed on
//     the grounds that it was not the shape we expected.
//
// Deliberately pure: no I/O, no database, no timestamps of its own beyond the
// `stamp` the caller injects. server/runner.js owns where the text goes.

/** The runner's own log timestamp format; injectable so tests can pin it. */
function defaultStamp() {
    return `[${new Date().toISOString()}]`;
}

// A single unterminated line is carried forward until its newline arrives, which
// means a child that writes a megabyte without one — or dies mid-write after a
// very long line — buffers all of it in the server's memory. Past this point the
// fragment is released as-is with a note saying so: nothing is swallowed (the
// rule this module is built on), but one misbehaving process cannot grow without
// bound either.
const MAX_PENDING_CHARS = 1024 * 1024;

function isText(value) {
    return typeof value === 'string' && value.trim() !== '';
}

/** `1 turn` / `2 turns`. The log is read by people, and `1 turns` reads as a bug. */
function plural(count, noun) {
    return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** `17003` -> `17003 tokens`, and anything unusable -> null. */
function usageSummary(usage) {
    if (!usage || typeof usage !== 'object') return null;
    const total = usage.total_tokens;
    return Number.isFinite(total) ? plural(total, 'token') : null;
}

/** One payload value as a short piece of text; an object is shown as JSON. */
function fieldText(value) {
    if (typeof value === 'string') return value.trim();
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    try {
        return JSON.stringify(value);
    } catch (e) {
        return String(value);
    }
}

/**
 * The payload fields a renderer did not account for, as `name: value` parts.
 *
 * Modelling an event type was the one place this module could still swallow
 * output: a result carrying `{"status":"ERROR","error":"quota exceeded"}`
 * rendered as `Agent finished: ERROR` and the cause — the only part worth
 * reading — went nowhere, because `error` was not one of the five fields the
 * renderer knew about. An unmodelled *event* is passed through verbatim for
 * exactly this reason; an unmodelled field deserves the same treatment.
 *
 * `response`/`text_delta` are excluded by their renderers instead, because they
 * are rendered as indented blocks rather than as inline details.
 */
function extraDetails(payload, known) {
    const parts = [];
    for (const key of Object.keys(payload)) {
        if (known.includes(key)) continue;
        const value = payload[key];
        if (value === null || value === undefined) continue;
        const text = fieldText(value);
        if (text === '') continue;
        parts.push(`${key}: ${text}`);
    }
    return parts;
}

/** `1.9` -> `1.9s`. Durations arrive as fractional seconds. */
function durationSummary(seconds) {
    return Number.isFinite(seconds) ? `${seconds}s` : null;
}

function joinDetails(parts) {
    const kept = parts.filter(isText);
    return kept.length ? ` (${kept.join(', ')})` : '';
}

/**
 * A step's free text, indented one level so it reads as belonging to the step
 * header above it rather than as another event. Every line is indented, not
 * just the first, or a multi-line model response breaks the visual nesting.
 */
function indentText(text) {
    return String(text)
        .replace(/\s+$/, '')
        .split('\n')
        .map((line) => `    ${line}`)
        .join('\n');
}

/**
 * Creates a stateful NDJSON -> text formatter.
 *
 * @param {object} [opts]
 * @param {() => string} [opts.stamp] prefix applied to every rendered line, so
 *   agent output and the runner's own synthetic lines share one timestamp shape.
 * @returns {{ write(chunk: string): string, flush(): string }} each method
 *   returns the text to append to the log — '' when there is nothing yet.
 */
function createStreamJsonFormatter({ stamp = defaultStamp } = {}) {
    let pending = '';

    function renderInit(init) {
        const model = isText(init.model) ? init.model : 'unknown model';
        const tools = Array.isArray(init.tools) ? plural(init.tools.length, 'tool') : null;
        const mode = isText(init.permission_mode) ? `permissions: ${init.permission_mode}` : null;
        const extra = extraDetails(init, ['model', 'tools', 'permission_mode']);
        return `${stamp()} Agent session started on ${model}${joinDetails([tools, mode, ...extra])}\n`;
    }

    function renderStepUpdate(step) {
        const text = isText(step.text_delta) ? step.text_delta : null;

        // `unknown` is the CLI's own bookkeeping — a state transition with
        // nothing to say. Rendering those turns the log into a wall of
        // `step 4 unknown DONE`, so one carrying no text is dropped entirely.
        // The test is against the literal type and nothing else: an absent or
        // renamed step_type used to fall into the same bucket and vanish, which
        // is the opposite of how an unrecognised *event* name is treated, and
        // would hide a whole class of step the day the CLI renames one.
        if (step.step_type === 'unknown' && !text) return '';

        const index = Number.isFinite(step.step_index) ? `step ${step.step_index}` : 'step';
        const type = isText(step.step_type) ? ` ${step.step_type}` : '';
        const state = isText(step.state) ? step.state : null;
        const extra = extraDetails(step, ['step_index', 'state', 'step_type', 'text_delta', 'duration_seconds', 'usage']);
        const details = joinDetails([durationSummary(step.duration_seconds), usageSummary(step.usage), ...extra]);

        let out = `${stamp()} ${index}${type}${state ? ` — ${state}` : ''}${details}\n`;
        if (text) out += `${indentText(text)}\n`;
        return out;
    }

    function renderResult(result) {
        const status = isText(result.status) ? result.status : 'UNKNOWN';
        const turns = Number.isFinite(result.num_turns) ? plural(result.num_turns, 'turn') : null;
        const extra = extraDetails(result, ['status', 'response', 'duration_seconds', 'num_turns', 'usage']);
        const details = joinDetails([durationSummary(result.duration_seconds), turns, usageSummary(result.usage), ...extra]);

        let out = `${stamp()} Agent finished: ${status}${details}\n`;
        if (isText(result.response)) out += `${indentText(result.response)}\n`;
        return out;
    }

    /** One complete line -> the text it renders to. */
    function renderLine(line) {
        // A blank line between events is framing, not content.
        if (line.trim() === '') return '';

        let event;
        try {
            event = JSON.parse(line);
        } catch (e) {
            // Not our shape. It is still the run's output — pass it through.
            return `${line}\n`;
        }
        if (!event || typeof event !== 'object') return `${line}\n`;

        // The payload is nested under a key named by `event`, so the name and
        // the body are read from the same place rather than guessed at. Read as
        // an own property: the name comes off the wire, and a plain lookup finds
        // Object.prototype for `{"event":"constructor"}`. Harmless today — it
        // falls through to verbatim — but only by accident.
        const body = Object.prototype.hasOwnProperty.call(event, event.event)
            ? event[event.event]
            : null;
        const payload = body && typeof body === 'object' ? body : {};

        switch (event.event) {
            case 'init': return renderInit(payload);
            case 'step_update': return renderStepUpdate(payload);
            case 'result': return renderResult(payload);
            default:
                // Valid JSON in an event shape this build does not know: keep it
                // verbatim rather than inventing a rendering for it, so a CLI
                // upgrade that adds an event type stays diagnosable.
                return `${line}\n`;
        }
    }

    return {
        /** Feeds one stdout chunk in; returns the log text it completed. */
        write(chunk) {
            pending += String(chunk);
            // \r\n is split on \n and the \r trimmed per line below, so a CRLF
            // stream needs no separate branch.
            const lines = pending.split('\n');
            pending = lines.pop();
            let out = '';
            for (const line of lines) out += renderLine(line.replace(/\r$/, ''));
            if (pending.length > MAX_PENDING_CHARS) {
                // Released verbatim rather than through renderLine: this is a
                // fragment of a line, not a line, so parsing it as an event would
                // only ever fall through to pass-through anyway. The note is what
                // tells a reader the break is the runner's doing, not the child's.
                out += `${pending}\n${stamp()} (the line above passed ${MAX_PENDING_CHARS} characters without a newline and was released unterminated)\n`;
                pending = '';
            }
            return out;
        },

        /**
         * Releases a trailing line the child never terminated — a crash mid-write
         * is precisely when that text matters most. Idempotent: a second call
         * after the buffer is drained returns ''.
         */
        flush() {
            if (pending === '') return '';
            const line = pending.replace(/\r$/, '');
            pending = '';
            return renderLine(line);
        },
    };
}

module.exports = { createStreamJsonFormatter };
