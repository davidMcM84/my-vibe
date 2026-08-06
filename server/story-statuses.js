// Story lifecycle vocabulary — server half.
//
// `stories.status` used to be four hardcoded literals in server/index.js and
// four more in src/components/KanbanTab.jsx, and the two lists drifted: rows
// spelled `ready-for-dev` and `COMPLETED` were storable but rendered by no
// board column at all, so the cards simply vanished. The vocabulary in
// shared/story-statuses.json is therefore the closed set every HTTP mutation is
// checked against and every boot repair normalizes toward, and the same file
// feeds the dashboard's lanes and <option> lists (src/story-statuses.js) so the
// two can never drift apart again.
//
// This module deliberately holds no policy beyond membership and spelling: it
// does not know which route is calling, and it never touches the database.
// server/db.js (the boot repair), server/index.js (readStatus) and
// server/mcp.js (the read_stories filter) are the only callers.
//
// It applies to `stories.status` ONLY. `workflow_runs.status` has a COMPLETED
// of its own that means "this run finished", not "this story is done", and the
// alias map below would silently rewrite it.

const CATALOG_FILE = 'shared/story-statuses.json';
const catalog = require('../shared/story-statuses.json');

// Ids are compared against stored SQLite values and interpolated into the
// human-readable SQL echoed into persona_logs, so the charset is closed.
const ID_PATTERN = /^[A-Z][A-Z0-9_]*$/;

/**
 * The catalogue's `$comment` invites humans to edit the file, so a hand-edit is
 * an expected event rather than a corruption. Without this check a missing key
 * surfaces as `TypeError: Cannot read properties of undefined` at require time,
 * which bricks both the server and `npx myvibe init` with no hint of the cause.
 * Every failure below therefore names the file and the offending entry.
 */
function validateCatalog(source) {
    const fail = (message) => {
        throw new Error(`Invalid story status catalogue (${CATALOG_FILE}): ${message}`);
    };

    if (!source || typeof source !== 'object') fail('the file must contain a JSON object');
    if (!Array.isArray(source.statuses) || source.statuses.length === 0) {
        fail('"statuses" must be a non-empty array');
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
        if (status.defaultWorkflow !== null && typeof status.defaultWorkflow !== 'string') {
            fail(`status '${status.id}' must give defaultWorkflow as a string or null`);
        }
    }

    const aliases = source.aliases || {};
    if (typeof aliases !== 'object' || Array.isArray(aliases)) fail('"aliases" must be an object');
    for (const [from, to] of Object.entries(aliases)) {
        if (!ID_PATTERN.test(from)) {
            fail(`alias key '${from}' must already be in normalized form (${ID_PATTERN})`);
        }
        if (!seen.has(to)) fail(`alias '${from}' points at '${to}', which names no catalogued status`);
        if (seen.has(from)) fail(`alias '${from}' shadows a catalogued status of the same name`);
    }
}

validateCatalog(catalog);

const STATUSES = Object.freeze(catalog.statuses.map((s) => Object.freeze({
    id: s.id,
    label: s.label,
    defaultWorkflow: s.defaultWorkflow ?? null,
})));

const STATUS_BY_ID = new Map(STATUSES.map((s) => [s.id, s]));

/** The canonical ids, in lane order — this is the order the board renders. */
const STATUS_IDS = Object.freeze(STATUSES.map((s) => s.id));

const ALIASES = Object.freeze({ ...(catalog.aliases || {}) });

/** New stories start here, and it is the lane an unresolvable value falls into. */
const DEFAULT_STATUS = STATUS_IDS[0];

/**
 * The canonical spelling of a stored status, or `null` when nothing in the
 * vocabulary matches.
 *
 * `ready-for-dev`, `Ready For Dev` and `READY_FOR_DEV` name the same lane: the
 * sync scripts, the SQL console and the REST API have each written a different
 * separator at some point. Uppercasing and folding `-`/whitespace to `_` makes
 * those one value; the alias map then absorbs the spellings that are not merely
 * a separator apart (`COMPLETED` → `DONE`).
 *
 * Returns null rather than a fallback so callers can tell "unknown" from
 * "known": readStatus must still answer 400 for a genuinely invalid value, and
 * only the render path may substitute a default.
 */
function normalizeStatus(value) {
    if (typeof value !== 'string') return null;
    const key = value.trim().toUpperCase().replace(/[-\s]+/g, '_');
    if (key === '') return null;
    const aliased = Object.prototype.hasOwnProperty.call(ALIASES, key) ? ALIASES[key] : key;
    return STATUS_BY_ID.has(aliased) ? aliased : null;
}

/** True when `value` normalizes onto a catalogued status. */
function isKnownStatus(value) {
    return normalizeStatus(value) !== null;
}

/** A stored status, or DEFAULT_STATUS when the row holds something unknown. */
function resolveStatus(value) {
    return normalizeStatus(value) || DEFAULT_STATUS;
}

/**
 * The workflow a catalogued status runs by default, or null when it has none.
 *
 * Throws on anything the catalogue does not know, rather than resolving through
 * the Backlog fallback. Callers here are configuration paths, not render paths:
 * server/db.js feeds this the stage ids it seeds `workflow_configs` with, and a
 * silent fallback there writes a *wrong* row instead of failing. Renaming a
 * status in the catalogue is a supported product decision (the file's own
 * `$comment` says so), and this is what makes that rename fail loudly at boot
 * instead of seeding `READY_FOR_DEV` with Backlog's `bmad-create-story` and a
 * lane that no longer renders.
 *
 * The render paths that must never throw use resolveStatus() instead.
 */
function defaultWorkflowFor(value) {
    const id = normalizeStatus(value);
    if (id === null) {
        throw new Error(
            `Unknown story status ${JSON.stringify(value)} — not one of ${STATUS_IDS.join(', ')} ` +
            `(${CATALOG_FILE})`
        );
    }
    return STATUS_BY_ID.get(id).defaultWorkflow;
}

module.exports = {
    STATUSES,
    STATUS_IDS,
    ALIASES,
    DEFAULT_STATUS,
    normalizeStatus,
    isKnownStatus,
    resolveStatus,
    defaultWorkflowFor,
};
