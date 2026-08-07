import catalog from '../shared/epic-statuses.json';
import { resolveStatus } from './story-statuses.js';

/**
 * Epic lifecycle vocabulary — dashboard half.
 *
 * Reads the very same shared/epic-statuses.json that server/epic-status.js
 * validates, so the board's idea of "this epic is closed" and the master
 * prompt's idea of "[Active Epics]" cannot drift apart. Vite loads JSON
 * natively, so this needs no loader and no build step — the same arrangement
 * src/story-statuses.js already has with shared/story-statuses.json.
 *
 * Note what this is NOT: `epics.status` is free text (BACKLOG, IN_PROGRESS,
 * DONE and whatever the SQL console writes are all storable and all
 * legitimate), so unlike the story vocabulary there is no catalogue of valid
 * values here and nothing to resolve an unknown status *to*. Exactly one
 * membership question carries behaviour — is this epic closed? — and only that
 * question is answered below.
 */

/** The status the Close Epic button writes (STORY-706 AC #1). */
export const CLOSED_EPIC_STATUS = catalog.canonical;

/** Every spelling that means "this epic is closed". */
export const CLOSED_EPIC_STATUSES = Object.freeze([...catalog.closed]);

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
export function normalizeEpicStatus(value) {
    if (typeof value !== 'string') return '';
    return value.trim().toUpperCase().replace(/[-\s]+/g, '_');
}

/**
 * True only for a status in the closed set.
 *
 * Everything else — null, blank, BACKLOG, DONE, a value the SQL console
 * invented — is active. Defaulting to *active* is deliberate: misreading an
 * unknown status as closed makes stories silently vanish from the board, which
 * is far worse than one extra card.
 */
export function isEpicClosed(value) {
    const key = normalizeEpicStatus(value);
    return key !== '' && CLOSED.has(key);
}

/** The complement of `isEpicClosed` — an epic still worth showing work for. */
export function isEpicActive(value) {
    return !isEpicClosed(value);
}

/**
 * The board's rows, minus every story whose parent epic is closed (AC #2).
 *
 * Reads `epic_status`, the column `GET /api/stories` projects off the LEFT
 * JOIN, so this needs no second round trip and no epics array to cross-check
 * against.
 *
 * A story whose epic was deleted arrives with `epic_status` null, and
 * `isEpicActive(null)` is true, so orphans keep rendering — the board has
 * always deliberately surfaced those rather than dropping them, and closing
 * epics must not quietly change that.
 */
export function activeEpicStories(rows) {
    if (!Array.isArray(rows)) return [];
    return rows.filter((row) => row && typeof row === 'object' && isEpicActive(row.epic_status));
}

/** A story is outstanding until it lands in the DONE lane. */
const isStoryFinished = (story) => resolveStatus(story && story.status) === 'DONE';

/**
 * Whether an epic's Close button should be live, and what to say when it is not
 * — `{ closed, remaining, closable, reason }`.
 *
 * The user story is explicit that the PM closes an epic *after all stories have
 * been completed*, so the guard counts the outstanding ones and names the count
 * in `reason`, which the disabled button renders as its `title`. Story statuses
 * are compared through `resolveStatus`, so a row stored as `ready-for-dev`
 * counts as the one outstanding story it is rather than as an unrecognised
 * value.
 *
 * This guard is the *client's* alone. `PUT /api/epics/:id` stays permissive,
 * because the SQL console and the workflow engine legitimately set any status
 * at any time; enforcing the rule server-side would break them for a
 * presentation concern.
 */
export function epicClosure(status, stories) {
    const closed = isEpicClosed(status);
    const rows = Array.isArray(stories) ? stories.filter((s) => s && typeof s === 'object') : [];
    const remaining = rows.filter((s) => !isStoryFinished(s)).length;

    if (closed) {
        // Closing a closed epic is a no-op write that would still cost a PUT and
        // still leave a persona_logs row claiming a transition happened.
        return { closed: true, remaining, closable: false, reason: `This epic is already ${normalizeEpicStatus(status)}.` };
    }
    if (remaining > 0) {
        return {
            closed: false,
            remaining,
            closable: false,
            reason: `${remaining} ${remaining === 1 ? 'story is' : 'stories are'} not done yet.`,
        };
    }
    return { closed: false, remaining: 0, closable: true, reason: '' };
}
