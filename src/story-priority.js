/**
 * Story urgency vocabulary — the P-level a card's priority pill renders.
 *
 * `epics.priority` is a plain INTEGER in SQLite and `POST /api/epics` accepts
 * any integer, so the board cannot assume it will only ever see 1, 2 or 3. Nor
 * can it assume it will see anything at all: `GET /api/stories` LEFT JOINs
 * epics, so a story whose epic was deleted arrives with a null priority and
 * still has to render a whole card.
 *
 * Both of those fall out of one rule — resolve to a level that always exists.
 * A level past the end of the ladder is the least urgent one rather than a
 * blank pill, and anything that is not a P-level at all is `Unset` rather than
 * an empty badge or a throw.
 */

/** In ascending P-order: index 0 is P1. `tone` is the pill's Tailwind skin. */
const LEVELS = [
    { level: 1, pill: 'High', tone: 'bg-red-500/10 text-red-400 border-red-500/30' },
    { level: 2, pill: 'Medium', tone: 'bg-amber-500/10 text-amber-400 border-amber-500/30' },
    { level: 3, pill: 'Low', tone: 'bg-slate-700/40 text-slate-400 border-slate-600/40' },
];

/** What a row with no usable priority renders as — never null, never blank. */
const UNSET = { level: null, pill: 'Unset', tone: 'bg-slate-800/60 text-slate-500 border-slate-700/60' };

/**
 * A stored P-level as `{ level, pill, tone }`.
 *
 * Strings resolve the same as the integers they spell, because a `<select>`
 * posts `"1"` where the column holds `1` and the card must not read the two
 * differently. Everything else — null, NaN, `'high'`, 0, negatives, objects —
 * is not a P-level and resolves to `Unset`.
 */
export function resolvePriority(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return UNSET;
    const level = Number(value);
    if (!Number.isInteger(level) || level < 1) return UNSET;
    // Past the end of the ladder is the least urgent rung, not a hole.
    return LEVELS[Math.min(level, LEVELS.length) - 1];
}

/**
 * The pill a story card wears: its own priority when it has one, and the
 * priority it inherits from its parent epic otherwise.
 *
 * Falling through on the *resolved* level rather than on `??` is deliberate —
 * a row carrying a junk `priority` (0, '', a leftover string) should still show
 * the epic's real urgency instead of an Unset pill.
 */
export function resolveStoryPriority(story) {
    const own = resolvePriority(story ? story.priority : null);
    if (own.level !== null) return own;
    return resolvePriority(story ? story.epic_priority : null);
}
