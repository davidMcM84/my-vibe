import catalog from '../shared/story-statuses.json';

/**
 * Story lifecycle vocabulary — dashboard half.
 *
 * Reads the very same shared/story-statuses.json the server validates and
 * repairs against, so a board column can never be missing for a status the API
 * would happily store — which is exactly how STORY-303 (`ready-for-dev`) and
 * STORY-302 (`COMPLETED`) fell off the board: `KanbanTab` rendered four
 * hardcoded lanes and bucketed with `s.status === col.id`, so a row outside
 * those four literals was rendered by nothing at all.
 *
 * Vite loads JSON natively, so this needs no loader and no build step.
 */

/** `[{ id, label, defaultWorkflow }]` in lane order — the board's column order. */
export const STATUS_OPTIONS = catalog.statuses.map((s) => ({
    id: s.id,
    label: s.label,
    defaultWorkflow: s.defaultWorkflow ?? null,
}));

/** The lane an unresolvable status falls into, and the status a new story starts in. */
export const DEFAULT_STATUS = STATUS_OPTIONS[0].id;

const STATUS_BY_ID = new Map(STATUS_OPTIONS.map((s) => [s.id, s]));
const ALIASES = catalog.aliases || {};

/**
 * The canonical spelling of a stored status, or `null` when nothing in the
 * vocabulary matches.
 *
 * `ready-for-dev`, `Ready For Dev` and `READY_FOR_DEV` are the same lane: the
 * sync scripts, the SQL console and the REST API have all written a different
 * separator at some point. Uppercasing and folding `-`/whitespace to `_` makes
 * those one value; the alias map then absorbs the spellings that are not merely
 * a separator apart (`COMPLETED` → `DONE`).
 *
 * Returns null rather than a fallback so callers can tell "unknown" from
 * "known" — `readStatus` in server/index.js still has to answer 400 for a
 * genuinely invalid value, and only `resolveStatus` may substitute a default.
 */
export function normalizeStatus(value) {
    if (typeof value !== 'string') return null;
    const key = value.trim().toUpperCase().replace(/[-\s]+/g, '_');
    if (key === '') return null;
    const aliased = Object.prototype.hasOwnProperty.call(ALIASES, key) ? ALIASES[key] : key;
    return STATUS_BY_ID.has(aliased) ? aliased : null;
}

/**
 * A stored status, or `DEFAULT_STATUS` when the row holds something outside the
 * vocabulary.
 *
 * A `<select>` whose `value` matches none of its options renders as unselected
 * and would silently post the first option on the next change, so every read of
 * a stored status goes through here — the card's lane and the select's value
 * alike, which is what keeps a card visible instead of dropping it.
 */
export function resolveStatus(value) {
    return normalizeStatus(value) || DEFAULT_STATUS;
}

/** The workflow a lane's Run button dispatches, or null when it has none. */
export function defaultWorkflowFor(value) {
    return STATUS_BY_ID.get(resolveStatus(value)).defaultWorkflow;
}

/** The human label for a lane. */
export function labelFor(value) {
    return STATUS_BY_ID.get(resolveStatus(value)).label;
}

/**
 * The lane `delta` places to the side of this one, or `null` at the ends.
 *
 * This is what the card's `←` / `→` buttons move a story into, so it is derived
 * from `STATUS_OPTIONS` — the shared catalogue's own ordering — rather than a
 * second hand-written list of transitions. Reordering the lanes in
 * shared/story-statuses.json therefore reorders what the arrows do, and a lane
 * added to the catalogue is automatically reachable by them.
 *
 * Returning `null` rather than clamping is deliberate: the caller renders a
 * *disabled* button at the ends, so nudging a Completed story right cannot
 * silently re-post the status it already has — which would be a no-op PUT that
 * the server's status-change hook could still read as a transition.
 */
export function adjacentStatus(value, delta) {
    if (!Number.isInteger(delta) || delta === 0) return null;
    const index = STATUS_OPTIONS.findIndex((s) => s.id === resolveStatus(value));
    const target = index + delta;
    return target >= 0 && target < STATUS_OPTIONS.length ? STATUS_OPTIONS[target].id : null;
}

/**
 * The status a move should PUT, or `null` when it should post nothing.
 *
 * Every control on a card — the drop, the `←`/`→` arrows and the Move-state
 * `<select>` — asks this same question, so they share one answer rather than
 * three near-identical guards.
 *
 * The null cases are not merely tidiness. `PUT /api/stories/:id` reads a status
 * write as a *transition* and can launch the lane's agent for it, so dropping a
 * card back on the lane it came from — the commonest miss-drag — must not post.
 * The current status is compared after the same drift folding the lanes use, so
 * a row stored as `ready-for-dev` dropped on READY_FOR_DEV is correctly a no-op,
 * and a target outside the vocabulary is declined here instead of becoming a
 * 400 from the API.
 */
export function statusChange(current, target) {
    const next = normalizeStatus(target);
    if (!next) return null;
    return resolveStatus(current) === next ? null : next;
}
