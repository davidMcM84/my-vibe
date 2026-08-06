// server/agent-stream.js — the stream-json NDJSON -> readable log transform.
//
// `agy --output-format stream-json` emits one JSON object per line. The Kanban
// drawer renders workflow_runs.logs as a raw <pre>, so without this transform a
// completed run reads as a wall of machine JSON. The formatter is deliberately
// pure — no spawn, no database — so every case below is a direct call.
//
// The two properties that are easy to break and expensive to notice are chunk
// reassembly (stdout hands out stream boundaries, not line boundaries) and
// pass-through of anything unparseable (a crash banner is exactly what a failed
// run is diagnosed from).

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { createStreamJsonFormatter } = require('../server/agent-stream');

// A fixed stamp so assertions describe the rendering, not the clock.
const STAMP = '[T]';
const make = () => createStreamJsonFormatter({ stamp: () => STAMP });

const INIT = { event: 'init', init: { model: 'gemini-3.6-flash-high', tools: ['a', 'b', 'c'], permission_mode: 'always-proceed' } };
const STEP = {
    event: 'step_update',
    step_update: {
        step_index: 2,
        state: 'DONE',
        step_type: 'agent_response',
        text_delta: 'Reading server/runner.js',
        duration_seconds: 1.9,
        usage: { total_tokens: 17003 },
    },
};
const RESULT = {
    event: 'result',
    result: { status: 'SUCCESS', response: 'Done.', duration_seconds: 3.2, num_turns: 1, usage: { total_tokens: 17105 } },
};

const ndjson = (...events) => events.map((e) => JSON.stringify(e)).join('\n') + '\n';

describe('createStreamJsonFormatter renders the documented event set', () => {
    test('a full session becomes one readable line per event', () => {
        const out = make().write(ndjson(INIT, STEP, RESULT));

        assert.match(out, /Agent session started on gemini-3\.6-flash-high/);
        assert.match(out, /3 tools/, 'the tool count is more useful than the tool names');
        assert.match(out, /always-proceed/);

        assert.match(out, /step 2 agent_response — DONE/);
        assert.match(out, /1\.9s/);
        assert.match(out, /17003 tokens/);

        assert.match(out, /Agent finished: SUCCESS/);
        assert.match(out, /\b1 turn\b/, 'the log is read by people, and `1 turns` reads as a bug');

        assert.ok(!out.includes('"event":'), 'no raw JSON may survive into the log');
        assert.ok(out.endsWith('\n'), 'every rendered line is newline-terminated for appending');

        for (const line of out.split('\n').filter(Boolean)) {
            assert.ok(
                line.startsWith(STAMP) || line.startsWith('    '),
                `every line is either stamped or indented agent text: ${JSON.stringify(line)}`
            );
        }
    });

    test('text_delta is indented under its step, on every line of it', () => {
        const out = make().write(ndjson({
            event: 'step_update',
            step_update: { step_index: 1, state: 'DONE', step_type: 'agent_response', text_delta: 'first\nsecond' },
        }));

        const lines = out.split('\n');
        assert.ok(lines[0].startsWith(STAMP), 'the step header comes first');
        assert.equal(lines[1], '    first');
        assert.equal(lines[2], '    second', 'a continuation line must not escape the indent');
    });

    test("a bookkeeping 'unknown' step with nothing to say is dropped", () => {
        const formatter = make();
        assert.equal(
            formatter.write(ndjson({ event: 'step_update', step_update: { step_index: 4, state: 'RUNNING', step_type: 'unknown' } })),
            '',
            'rendering these turns the log into a wall of state transitions'
        );
        // ...but one that carries text is still worth showing.
        assert.match(
            formatter.write(ndjson({ event: 'step_update', step_update: { step_type: 'unknown', text_delta: 'still here' } })),
            /still here/,
        );
    });

    test('a step whose type is absent or renamed still renders', () => {
        // Only the CLI's literal `unknown` type is bookkeeping. An absent or
        // renamed step_type used to be coerced to 'unknown' and dropped, which
        // is the opposite of how an unrecognised *event* name is treated and
        // would silently hide a whole class of step after a CLI upgrade.
        const out = make().write(ndjson(
            { event: 'step_update', step_update: { step_index: 7, state: 'RUNNING' } },
            { event: 'step_update', step_update: { step_index: 8, state: 'DONE', step_type: 'tool_call_v2' } },
        ));
        assert.match(out, /step 7 — RUNNING/, 'a step with no type is still a step that happened');
        assert.match(out, /step 8 tool_call_v2 — DONE/);
    });

    test('a field the renderer does not model is surfaced, not dropped', () => {
        // The inverse of this module's own rule: an event type it *does* know
        // was the one place output could still be swallowed. `Agent finished:
        // ERROR` without the cause is precisely the line a failed run is
        // diagnosed from, minus the diagnosis.
        const out = make().write(ndjson(
            { event: 'result', result: { status: 'ERROR', error: 'quota exceeded' } },
            { event: 'step_update', step_update: { step_index: 3, step_type: 'tool_call', message: 'permission denied' } },
        ));
        assert.match(out, /Agent finished: ERROR/);
        assert.match(out, /quota exceeded/, 'the cause is the only part of an ERROR worth reading');
        assert.match(out, /permission denied/, 'a step update carries unmodelled fields too');
    });

    test('an event type this build does not know survives verbatim', () => {
        const line = JSON.stringify({ event: 'tool_call_v2', tool_call_v2: { name: 'grep' } });
        assert.equal(make().write(line + '\n'), line + '\n', 'a CLI upgrade must stay diagnosable');
    });

    test('an event named after an Object.prototype member is not mistaken for a payload', () => {
        // `event[event.event]` reached Object.prototype.constructor for this
        // line. It fell through to verbatim by luck, not by design; the payload
        // is read as an own property so the luck is not load-bearing.
        const line = JSON.stringify({ event: 'constructor' });
        assert.equal(make().write(line + '\n'), line + '\n');
    });
});

describe('createStreamJsonFormatter buffers on stream boundaries, not line boundaries', () => {
    test('one object split across two writes renders once, after the second', () => {
        const formatter = make();
        const line = JSON.stringify(STEP);
        const cut = Math.floor(line.length / 2);

        assert.equal(formatter.write(line.slice(0, cut)), '', 'a half-read object must not be rendered or dropped');
        const out = formatter.write(line.slice(cut) + '\n');

        assert.match(out, /step 2 agent_response — DONE/);
        assert.equal(out.split('\n').filter(Boolean).length, 2, 'the header and its text_delta, once each');
    });

    test('several events arriving in one chunk are all rendered, in order', () => {
        const out = make().write(ndjson(INIT, STEP, RESULT));
        assert.ok(out.indexOf('session started') < out.indexOf('step 2'), 'order must follow the stream');
        assert.ok(out.indexOf('step 2') < out.indexOf('Agent finished'));
    });

    test('a CRLF stream is rendered like an LF one', () => {
        assert.match(make().write(JSON.stringify(INIT) + '\r\n'), /Agent session started/);
    });
});

describe('createStreamJsonFormatter never swallows output', () => {
    test('a non-JSON line is passed through exactly as written', () => {
        const banner = 'Error: invalid model selection "gemini-3.6-flash" requires --effort';
        assert.equal(make().write(banner + '\n'), banner + '\n');
    });

    test('a crash banner interleaved with events keeps its place', () => {
        const out = make().write(JSON.stringify(INIT) + '\npanic: runtime error\n' + JSON.stringify(RESULT) + '\n');
        assert.match(out, /panic: runtime error/);
        assert.ok(out.indexOf('session started') < out.indexOf('panic:'));
        assert.ok(out.indexOf('panic:') < out.indexOf('Agent finished'));
    });

    test('flush() releases a line the child exited mid-way through', () => {
        const formatter = make();
        assert.equal(formatter.write('Fatal: could not reach the model API'), '', 'no newline yet, so nothing is complete');

        assert.equal(formatter.flush(), 'Fatal: could not reach the model API\n', 'the partial text is what explains the crash');
        assert.equal(formatter.flush(), '', 'flushing a drained buffer is a no-op, so both terminal paths may call it');
    });

    test('flush() renders a trailing partial line that happens to be a complete event', () => {
        // The child wrote the whole object and died before the newline. One
        // formatter throughout: asserting on two of them proved only that two
        // fresh instances each return '', which is true of any input.
        const formatter = make();
        assert.equal(formatter.write(JSON.stringify(RESULT)), '', 'precondition: unterminated, so write() holds it');
        assert.match(formatter.flush(), /Agent finished: SUCCESS/);
        assert.equal(formatter.flush(), '', 'and the buffer is drained by that release');
    });

    test('a line that never ends is released rather than buffered without limit', () => {
        // A child emitting a very long line — or no newline at all — would
        // otherwise accumulate in the server's memory for as long as it lives.
        const formatter = make();
        const huge = 'x'.repeat(1024 * 1024 + 10);

        const out = formatter.write(huge);
        assert.ok(out.includes(huge), 'the text is still output — nothing here may be swallowed');
        assert.match(out, /without a newline and was released unterminated/, 'and the log says the break was ours');
        assert.equal(formatter.flush(), '', 'the buffer was emptied, not merely copied');
    });

    test('blank framing lines add nothing to the log', () => {
        assert.equal(make().write('\n\n\n'), '', 'the CLI padding events apart must not pad the log too');
    });

    test('a malformed event body does not throw', () => {
        // Valid JSON, but the payload the `event` name points at is missing or
        // the wrong type. The formatter must degrade, not crash the runner.
        const out = make().write(ndjson(
            { event: 'init' },
            { event: 'result', result: 'not an object' },
            { event: 'step_update', step_update: null },
        ));
        assert.match(out, /Agent session started on unknown model/);
        assert.match(out, /Agent finished: UNKNOWN/);
        assert.ok(typeof out === 'string');
    });

    test('a JSON scalar on its own line is not mistaken for an event', () => {
        assert.equal(make().write('42\n"text"\nnull\n'), '42\n"text"\nnull\n');
    });
});
