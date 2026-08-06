/**
 * The two halves of the status vocabulary must answer identically.
 *
 * `shared/story-statuses.json` is shared; the *resolution logic* is not.
 * `server/story-statuses.js` (CJS, used by the API, the boot repair and the MCP
 * filter) and `src/story-statuses.js` (ESM, used by the board) are independent
 * reimplementations of the same fold: trim → uppercase → `[-\s]+` → `_` → alias
 * → membership. Sharing the data but forking the behaviour is enough to bring
 * back the original bug in a new costume — teach one copy to accept a spelling
 * the other still rejects, and the API happily stores a value the board resolves
 * to Backlog, putting a READY_FOR_DEV row back in the wrong lane.
 *
 * So this suite runs one table of inputs through both copies and asserts they
 * agree, rather than asserting either one's answers in isolation. The other
 * suites cover behaviour: test/db-status-repair.test.js and
 * test/story-task-api.test.js exercise the CJS copy, test/kanban-columns.test.js
 * the ESM one.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const CJS = require(path.join(ROOT, 'server', 'story-statuses.js'));
const ESM_SRC = path.join(ROOT, 'src', 'story-statuses.js');

const RUNTIME_TIMEOUT = 120000;

// Vite module ids are absolute POSIX-style paths. On Windows `path.resolve`
// yields `D:\...`, which becomes `/D:/...`; on POSIX it already starts with a
// slash and must not be doubled.
function moduleId(absPath) {
    const posix = path.resolve(absPath).replace(/\\/g, '/');
    return posix.startsWith('/') ? posix : '/' + posix;
}

let runtimePromise = null;
function loadEsm() {
    if (!runtimePromise) {
        runtimePromise = (async () => {
            const vite = await import('vite');
            if (typeof vite.runnerImport !== 'function') {
                throw new Error('vite.runnerImport is unavailable — cannot load the ESM half of the catalogue');
            }
            return (await vite.runnerImport(moduleId(ESM_SRC))).module;
        })();
    }
    return runtimePromise;
}

// Everything a stored status has plausibly been, plus the shapes that have to
// come back "unknown" rather than throwing or silently resolving.
const INPUTS = [
    // canonical
    'BACKLOG', 'READY_FOR_DEV', 'IN_PROGRESS', 'IN_REVIEW', 'DONE',
    // separator drift
    'ready-for-dev', 'Ready For Dev', 'ready for dev', 'READY-FOR-DEV',
    'in progress', 'in-progress', 'In Review', 'in_review',
    // whitespace
    '  DONE  ', '\tBACKLOG\n', 'READY_FOR_DEV ',
    // alias drift
    'COMPLETED', 'completed', 'Completed', 'complete',
    // repeated / mixed separators — currently unknown to BOTH copies, and the
    // point of listing them is that they must stay that way in lockstep
    'READY__FOR__DEV', 'ready--for--dev', 'ready-_for dev', '_BACKLOG', 'BACKLOG_',
    // genuinely unknown
    'WEIRD', 'BLOCKED', 'READY', 'READY_FOR_DEVELOPMENT', 'DONE_DONE', 'null',
    // empty-ish
    '', '   ', '\n', '-', '_', '---',
    // prototype-shaped keys: a bare object index would return a function here
    '__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf',
    // non-strings
    null, undefined, 0, 1, NaN, true, false, {}, [], ['DONE'], () => {},
];

const show = (v) => {
    if (typeof v === 'function') return 'function';
    if (typeof v === 'string') return JSON.stringify(v);
    if (Array.isArray(v)) return `[${v}]`;
    if (v !== null && typeof v === 'object') return '{}';
    return String(v);
};

describe('the CJS and ESM status vocabularies agree', () => {
    test('normalizeStatus answers identically for every input', { timeout: RUNTIME_TIMEOUT }, async () => {
        const esm = await loadEsm();
        for (const input of INPUTS) {
            assert.strictEqual(
                CJS.normalizeStatus(input),
                esm.normalizeStatus(input),
                `normalizeStatus(${show(input)}) differs between server/story-statuses.js and src/story-statuses.js`
            );
        }
    });

    test('resolveStatus answers identically for every input', { timeout: RUNTIME_TIMEOUT }, async () => {
        const esm = await loadEsm();
        for (const input of INPUTS) {
            assert.strictEqual(
                CJS.resolveStatus(input),
                esm.resolveStatus(input),
                `resolveStatus(${show(input)}) differs between the two halves`
            );
        }
    });

    test('resolveStatus always lands on a catalogued id, on both sides', { timeout: RUNTIME_TIMEOUT }, async () => {
        const esm = await loadEsm();
        for (const input of INPUTS) {
            assert.ok(
                CJS.STATUS_IDS.includes(CJS.resolveStatus(input)),
                `CJS resolveStatus(${show(input)}) escaped the vocabulary`
            );
            assert.ok(
                CJS.STATUS_IDS.includes(esm.resolveStatus(input)),
                `ESM resolveStatus(${show(input)}) escaped the vocabulary`
            );
        }
    });

    test('a prototype-shaped status is unknown, not a function off Object.prototype', { timeout: RUNTIME_TIMEOUT }, async () => {
        const esm = await loadEsm();
        for (const key of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
            assert.strictEqual(CJS.normalizeStatus(key), null, `CJS must not resolve '${key}'`);
            assert.strictEqual(esm.normalizeStatus(key), null, `ESM must not resolve '${key}'`);
            assert.strictEqual(typeof esm.resolveStatus(key), 'string');
        }
    });

    test('both halves expose the same ids, order and default', { timeout: RUNTIME_TIMEOUT }, async () => {
        const esm = await loadEsm();
        assert.deepStrictEqual(
            esm.STATUS_OPTIONS.map((s) => s.id),
            CJS.STATUS_IDS,
            'lane order is the board’s column order and the API’s vocabulary — they must be one list'
        );
        assert.strictEqual(esm.DEFAULT_STATUS, CJS.DEFAULT_STATUS);
        for (const option of esm.STATUS_OPTIONS) {
            const server = CJS.STATUSES.find((s) => s.id === option.id);
            assert.strictEqual(option.label, server.label, `label for ${option.id} differs`);
            assert.strictEqual(
                option.defaultWorkflow,
                server.defaultWorkflow,
                `defaultWorkflow for ${option.id} differs — the Run button and the seeded config would disagree`
            );
        }
    });
});
