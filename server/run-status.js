// Background workflow-run vocabulary — server half (STORY-708).
//
// `workflow_runs.status` is written from four places in server/runner.js
// (RUNNING on insert, PENDING from the worker queue, and COMPLETED / FAILED /
// CANCELLED out of finalizeRun) and was read back as three hardcoded literals
// in src/components/KanbanTab.jsx plus a fourth hand-kept list
// (TERMINAL_STATUSES). That is exactly the shape `stories.status` had before
// STORY-303, when rows the API would happily store were rendered by no column
// at all. shared/run-statuses.json is therefore the single vocabulary: this
// module is its CJS reader, src/run-indicator.js its ESM one.
//
// It holds no policy beyond membership, spelling and which members mean "an
// agent is still working"; it never touches the database. server/runner.js
// (TERMINAL_STATUSES) and server/index.js (the run-activity projections) are
// the only callers.
//
// It applies to `workflow_runs.status` ONLY. `stories.status` has a COMPLETED
// of its own meaning "this story is done", which is a different claim —
// server/story-statuses.js owns that one.

const CATALOG_FILE = 'shared/run-statuses.json';
const catalog = require('../shared/run-statuses.json');

// Ids are compared against stored SQLite values and interpolated into the
// run-activity SQL below, so the charset is closed.
const ID_PATTERN = /^[A-Z][A-Z0-9_]*$/;

/**
 * The catalogue's `$comment` invites humans to edit the file, so a hand-edit is
 * an expected event rather than a corruption. Without this check a missing key
 * surfaces as `TypeError: Cannot read properties of undefined` at require time,
 * which bricks the server with no hint of the cause.
 */
function validateCatalog(source) {
    const fail = (message) => {
        throw new Error(`Invalid run status catalogue (${CATALOG_FILE}): ${message}`);
    };

    if (!source || typeof source !== 'object') fail('the file must contain a JSON object');
    if (!Array.isArray(source.statuses) || source.statuses.length === 0) {
        fail('"statuses" must be a non-empty array');
    }

    const indicators = source.indicators;
    if (!indicators || typeof indicators !== 'object' || Array.isArray(indicators)) {
        fail('"indicators" must be an object');
    }
    // The two states no run row can carry, but every render path must be able
    // to fall back to: a story that has never run, and a status this catalogue
    // does not know. Their absence would surface as an undefined dot skin.
    for (const required of ['idle', 'unknown']) {
        if (!Object.prototype.hasOwnProperty.call(indicators, required)) {
            fail(`"indicators" must declare the '${required}' fallback`);
        }
    }
    for (const [name, skin] of Object.entries(indicators)) {
        if (!skin || typeof skin !== 'object') fail(`indicator '${name}' must be an object`);
        if (typeof skin.label !== 'string' || skin.label.trim() === '') {
            fail(`indicator '${name}' needs a non-empty label`);
        }
        if (typeof skin.glow !== 'boolean') fail(`indicator '${name}' must give glow as a boolean`);
        if (typeof skin.dotClass !== 'string') fail(`indicator '${name}' must give dotClass as a string`);
    }

    const seen = new Set();
    for (const status of source.statuses) {
        if (!status || typeof status !== 'object') fail('every entry in "statuses" must be an object');
        if (typeof status.id !== 'string' || !ID_PATTERN.test(status.id)) {
            fail(`status id ${JSON.stringify(status.id)} must match ${ID_PATTERN}`);
        }
        if (seen.has(status.id)) fail(`status '${status.id}' is declared twice`);
        seen.add(status.id);
        if (typeof status.label !== 'string' || status.label.trim() === '') {
            fail(`status '${status.id}' needs a non-empty label`);
        }
        if (typeof status.active !== 'boolean') {
            fail(`status '${status.id}' must say whether it is active as a boolean`);
        }
        if (!Object.prototype.hasOwnProperty.call(indicators, status.indicator)) {
            fail(`status '${status.id}' points at indicator '${status.indicator}', which is not declared`);
        }
    }
}

validateCatalog(catalog);

const RUN_STATUSES = Object.freeze(catalog.statuses.map((s) => Object.freeze({
    id: s.id,
    label: s.label,
    active: s.active,
    indicator: s.indicator,
})));

const RUN_STATUS_BY_ID = new Map(RUN_STATUSES.map((s) => [s.id, s]));

/** Every catalogued id, in declaration order. */
const RUN_STATUS_IDS = Object.freeze(RUN_STATUSES.map((s) => s.id));

/** The states that mean an agent is still working — what makes a card glow. */
const ACTIVE_RUN_STATUSES = Object.freeze(RUN_STATUSES.filter((s) => s.active).map((s) => s.id));

/**
 * The states a run can no longer leave.
 *
 * server/runner.js exports this as TERMINAL_STATUSES and the SSE route reads it
 * to decide whether a late subscriber still needs a `status` event. Deriving it
 * here rather than restating it is what keeps a status added to the catalogue
 * from being silently treated as still-live by the stream.
 */
const TERMINAL_RUN_STATUSES = Object.freeze(RUN_STATUSES.filter((s) => !s.active).map((s) => s.id));

/** The canonical spelling of a stored run status, or null when unrecognised. */
function normalizeRunStatus(value) {
    if (typeof value !== 'string') return null;
    const key = value.trim().toUpperCase().replace(/[-\s]+/g, '_');
    return RUN_STATUS_BY_ID.has(key) ? key : null;
}

/** True when the value names a state in which an agent is still working. */
function isActiveRunStatus(value) {
    const id = normalizeRunStatus(value);
    return id !== null && RUN_STATUS_BY_ID.get(id).active;
}

/**
 * One row per story that has ever been run, carrying both halves of the dot:
 * the most recent run, and whether *any* run is still live.
 *
 * Both halves are needed because they can disagree. `POST /api/stories/:id/
 * run-workflow` can be pressed twice and the worker promotes PENDING rows in
 * insertion order, so the newest row by `created_at` may be one that already
 * finished while an earlier agent is still working. Ordering alone would hide
 * that agent; counting alone would lose the outcome to report once it stops.
 *
 * `ROW_NUMBER()` and the windowed `SUM` mean one pass over `workflow_runs`
 * rather than five correlated subqueries per story. `rowid` breaks the ordering
 * tie because `created_at` has one-second resolution and two runs launched in
 * the same second are common.
 *
 * The active ids are interpolated rather than bound: this fragment is embedded
 * in larger statements whose own parameters would otherwise have to be ordered
 * around it, and every id has already been validated against ID_PATTERN above,
 * so nothing here can carry a quote.
 */
const RUN_ACTIVITY_SQL = `
    SELECT story_id, latest_run_id, latest_run_status, latest_run_workflow, latest_run_at, active_run_count
    FROM (
        SELECT story_id,
               id AS latest_run_id,
               status AS latest_run_status,
               workflow_name AS latest_run_workflow,
               created_at AS latest_run_at,
               ROW_NUMBER() OVER (PARTITION BY story_id ORDER BY created_at DESC, rowid DESC) AS rn,
               SUM(CASE WHEN status IN (${ACTIVE_RUN_STATUSES.map((id) => `'${id}'`).join(', ')}) THEN 1 ELSE 0 END)
                   OVER (PARTITION BY story_id) AS active_run_count
        FROM workflow_runs
    )
    WHERE rn = 1
`;

module.exports = {
    RUN_STATUSES,
    RUN_STATUS_IDS,
    ACTIVE_RUN_STATUSES,
    TERMINAL_RUN_STATUSES,
    RUN_ACTIVITY_SQL,
    normalizeRunStatus,
    isActiveRunStatus,
};
