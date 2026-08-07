// Epic lifecycle vocabulary — server half.
//
// `epics.status` is free text: BACKLOG, IN_PROGRESS and DONE are all in use,
// the SQL console can write anything, and no route validates it. Exactly one
// membership question carries behaviour — "is this epic closed?" — and before
// STORY-706 the answer was a bare `status != 'COMPLETED'` literal inlined in
// the master-prompt resolver, with nothing on the dashboard side agreeing with
// it. shared/epic-statuses.json is now that answer, and src/epic-status.js is
// the other half reading the same file, so the board and the prompt cannot
// drift apart about which epics are still active.
//
// This module holds no policy beyond membership and spelling: it never touches
// the database. server/index.js is its only caller.
//
// It applies to `epics.status` ONLY. `stories.status` has its own catalogued
// vocabulary in shared/story-statuses.json, where COMPLETED is an alias for
// DONE — the opposite of the relationship the two spellings have here.

const CATALOG_FILE = 'shared/epic-statuses.json';
const catalog = require('../shared/epic-statuses.json');

// Ids are compared against stored SQLite values and interpolated into the SQL
// the master-prompt resolver builds, so the charset is closed.
const ID_PATTERN = /^[A-Z][A-Z0-9_]*$/;

/**
 * The catalogue's `$comment` invites humans to edit the file, so a hand-edit is
 * an expected event rather than a corruption. Without this check a missing key
 * surfaces as a TypeError at require time, which bricks the server with no hint
 * of the cause. Every failure below therefore names the file and the entry.
 */
function validateCatalog(source) {
    const fail = (message) => {
        throw new Error(`Invalid epic status catalogue (${CATALOG_FILE}): ${message}`);
    };

    if (!source || typeof source !== 'object' || Array.isArray(source)) {
        fail('the file must contain a JSON object');
    }
    if (!Array.isArray(source.closed) || source.closed.length === 0) {
        fail('"closed" must be a non-empty array');
    }

    const seen = new Set();
    for (const status of source.closed) {
        if (typeof status !== 'string' || !ID_PATTERN.test(status)) {
            fail(`closed status ${JSON.stringify(status)} must match ${ID_PATTERN}`);
        }
        if (seen.has(status)) fail(`closed status '${status}' is declared twice`);
        seen.add(status);
    }

    if (typeof source.canonical !== 'string' || !seen.has(source.canonical)) {
        // The Close Epic button writes `canonical`. If it is not itself in the
        // closed set the button would store a status that leaves the epic
        // active — the one failure mode that would look like the feature simply
        // not working.
        fail(`"canonical" must name one of the closed statuses (${[...seen].join(', ')})`);
    }
}

validateCatalog(catalog);

/** The status the Close Epic button writes. */
const CLOSED_EPIC_STATUS = catalog.canonical;

/** Every spelling that means "this epic is closed". */
const CLOSED_EPIC_STATUSES = Object.freeze([...catalog.closed]);

const CLOSED = new Set(CLOSED_EPIC_STATUSES);

/**
 * The comparable spelling of a stored epic status, or `''` when the row holds
 * nothing usable.
 *
 * Folds case and `-`/whitespace to `_` for the same reason the story catalogue
 * does: the REST API, the SQL console and the sync scripts have each written a
 * different separator at some point, and `complete` must not read differently
 * from `COMPLETE`.
 */
function normalizeEpicStatus(value) {
    if (typeof value !== 'string') return '';
    return value.trim().toUpperCase().replace(/[-\s]+/g, '_');
}

/**
 * True only for a status in the closed set.
 *
 * Everything else — null, blank, BACKLOG, DONE, a value the SQL console
 * invented — is active. Defaulting to *active* is deliberate: the cost of
 * misreading an unknown status as closed is a story silently vanishing from the
 * board, which is far worse than an extra card.
 */
function isEpicClosed(value) {
    const key = normalizeEpicStatus(value);
    return key !== '' && CLOSED.has(key);
}

/** The complement of `isEpicClosed` — an epic still worth showing work for. */
function isEpicActive(value) {
    return !isEpicClosed(value);
}

/**
 * A SQL fragment excluding the closed epics, as `{ clause, params }`.
 *
 * Returned rather than interpolated so the spellings travel as bound
 * parameters: better-sqlite3 compiles SQLite with SQLITE_DQS=0, and hand-built
 * quoting around a catalogue a human is invited to edit is exactly how the
 * previous inline literal became a latent syntax error waiting on a rename.
 */
function activeEpicsClause(column = 'status') {
    return {
        clause: `${column} NOT IN (${CLOSED_EPIC_STATUSES.map(() => '?').join(', ')})`,
        params: [...CLOSED_EPIC_STATUSES],
    };
}

module.exports = {
    CLOSED_EPIC_STATUS,
    CLOSED_EPIC_STATUSES,
    normalizeEpicStatus,
    isEpicClosed,
    isEpicActive,
    activeEpicsClause,
};
