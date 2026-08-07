import catalog from '../shared/run-statuses.json';

/**
 * Background-run indicators — dashboard half (STORY-708).
 *
 * Reads the very same shared/run-statuses.json that server/run-status.js
 * validates, so the dot the board paints and the states server/runner.js
 * actually writes cannot drift apart. Vite loads JSON natively, so this needs
 * no loader and no build step — the arrangement src/story-statuses.js and
 * src/epic-status.js already have with their catalogues.
 *
 * Presentational only: it maps a projected story row onto a dot, and never
 * fetches, stores or decides anything. The row it reads is what GET
 * /api/stories projects and GET /api/story-run-activity refreshes —
 * `active_run_count` and the `latest_run_*` columns.
 */

const INDICATORS = catalog.indicators;
const INDICATOR_BY_STATUS = new Map(catalog.statuses.map((s) => [s.id, s.indicator]));
const ACTIVE_BY_STATUS = new Map(catalog.statuses.map((s) => [s.id, s.active]));
const ACTIVE_INDICATOR = catalog.statuses.find((s) => s.active).indicator;

/** The class that animates the dot. Paired with `@keyframes run-dot-pulse`. */
const GLOW_CLASS = 'run-dot-glow';

/** The same folding server/run-status.js does — 'running', 'Running' and 'RUNNING' are one status. */
function normalize(value) {
    if (typeof value !== 'string') return null;
    const key = value.trim().toUpperCase().replace(/[-\s]+/g, '_');
    return key === '' ? null : key;
}

function dot(state, { label, active = false } = {}) {
    const skin = INDICATORS[state] || INDICATORS.unknown;
    const glow = skin.glow === true;
    return {
        state,
        // `idle` is the one indicator that renders nothing: a permanently grey
        // dot on every backlog card would make the three states the story is
        // about harder to spot, not easier.
        visible: state !== 'idle',
        active,
        glow,
        // The glow class travels with the skin so a caller cannot render a
        // running dot that forgot to pulse.
        dotClass: glow ? `${skin.dotClass} ${GLOW_CLASS}`.trim() : skin.dotClass,
        label: state === 'idle' ? '' : label || skin.label,
    };
}

/**
 * The dot a projected story row wears.
 *
 * Active beats latest. A story glows whenever *any* of its runs is still live,
 * even when a newer run has already finished: run-workflow can be pressed
 * twice and the worker promotes PENDING rows in insertion order, so ordering by
 * created_at alone would hide a working agent behind a run that finished after
 * it started. Only once nothing is live does the newest run's outcome — green,
 * red, or the slate of a cancellation — get to speak.
 */
export function resolveRunIndicator(row) {
    if (!row || typeof row !== 'object') return dot('idle');

    // SQLite hands back an integer, but a client-side patch merged over the row
    // can carry whatever the caller had, so the count is read leniently.
    const activeCount = parseInt(row.active_run_count, 10) || 0;
    const status = normalize(row.latest_run_status);
    const workflow = typeof row.latest_run_workflow === 'string' && row.latest_run_workflow.trim() !== ''
        ? row.latest_run_workflow.trim()
        : null;

    // The label names the workflow so a PM with several runs on one story can
    // tell which one the dot is reporting.
    const describe = (skinLabel) => (workflow ? `${skinLabel}: ${workflow}` : skinLabel);

    if (activeCount > 0) {
        const skin = INDICATORS[ACTIVE_INDICATOR];
        return dot(ACTIVE_INDICATOR, { label: describe(skin.label), active: true });
    }

    if (status === null) return dot('idle');

    const indicator = INDICATOR_BY_STATUS.get(status);
    if (!indicator) {
        // A status the catalogue does not know still ran, so the card must say
        // something rather than silently claiming the story was never touched.
        return dot('unknown', { label: `${INDICATORS.unknown.label}: ${status}` });
    }

    return dot(indicator, { label: describe(INDICATORS[indicator].label) });
}

/**
 * True when a run in this state can no longer change.
 *
 * The SSE handler used to close the stream on a hardcoded
 * ['COMPLETED', 'FAILED', 'CANCELLED']; reading the catalogue instead means a
 * state added to it is not silently treated as still-live by the drawer while
 * the board's dot has already stopped glowing.
 */
export function isTerminalRunStatus(value) {
    return ACTIVE_BY_STATUS.get(normalize(value)) === false;
}

/**
 * The poll answer, keyed by story id.
 *
 * GET /api/story-run-activity answers a list; the board looks up one story at a
 * time. Junk is dropped rather than indexed, so a malformed row cannot become a
 * key of `undefined` that every unmatched story then merges.
 */
export function indexRunActivity(list) {
    if (!Array.isArray(list)) return {};
    const index = {};
    for (const entry of list) {
        if (entry && typeof entry === 'object' && typeof entry.story_id === 'string' && entry.story_id.trim() !== '') {
            index[entry.story_id] = entry;
        }
    }
    return index;
}

/**
 * A story row with the freshest run state the board knows about.
 *
 * The poll is newer than the projection the row was loaded with, so it wins.
 * A row the poll says nothing about keeps what it was rendered with rather than
 * being blanked — the activity read omits stories that have never run, and
 * treating that omission as "cleared" would drop the dot off every card between
 * polls.
 *
 * Never mutates: `stories` is App-owned state, and patching a row in place
 * would leave React holding the same object and skip the repaint.
 */
export function mergeRunActivity(row, activityMap) {
    if (!row || typeof row !== 'object') return row;
    if (!activityMap || typeof activityMap !== 'object') return { ...row };
    const activity = activityMap[row.id];
    return activity ? { ...row, ...activity } : { ...row };
}
