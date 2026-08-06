import React, { useState, useEffect, useMemo } from 'react';
import { History, Filter, Terminal, Search, Clock, RefreshCw, Copy, Check } from 'lucide-react';
import { FOCUS_RING, CONTROL_CLASS } from './Modal.jsx';

/**
 * The AI persona audit trail inspector (Story 3.5, AC #1, #2, #3).
 *
 * Every row on this surface is a `persona_logs` record written by AD-6: no
 * persona action and no SQL console mutation reaches `.vibe/project.db` without
 * leaving one. The surface therefore reads as evidence, which is why the
 * timestamp is rendered in UTC exactly as SQLite stored it rather than shifted
 * into the viewer's zone, and why the executed statement is shown verbatim.
 *
 * The component holds hooks (the three filters, the refresh state, the copy
 * confirmation), so the zero-dependency suite cannot invoke it as a plain
 * function. Every decision a test needs to drive therefore lives in an exported
 * pure function below, and the `initial*` props are render seams: effects never
 * run under `renderToStaticMarkup`, so without them the filtered, failed and
 * in-flight states would be unreachable.
 */

/** How long the "SQL copied" confirmation stays up. */
export const COPY_TOAST_MS = 2000;

/**
 * The six personas AC #1 contracts, each with the role label that keeps the
 * badge from being colour-only (WCAG 1.4.1) and its own distinct chip.
 */
export const PERSONA_BADGES = {
    mary: { label: '@mary', role: 'Business Analyst', chip: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
    winston: { label: '@winston', role: 'System Architect', chip: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300' },
    amelia: { label: '@amelia', role: 'Senior Developer', chip: 'border-purple-500/30 bg-purple-500/10 text-purple-300' },
    john: { label: '@john', role: 'Product Manager', chip: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
    paige: { label: '@paige', role: 'Tech Writer', chip: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300' },
    sql_console: { label: '@sql_console', role: 'Interactive Console', chip: 'border-slate-700 bg-slate-900 text-slate-300' },
};

/** The persona dropdown contracted by AC #2: All Personas plus the six handles. */
export const PERSONA_OPTIONS = [
    { id: 'ALL', label: 'All Personas', role: '' },
    ...Object.entries(PERSONA_BADGES).map(([id, badge]) => ({ id, label: badge.label, role: badge.role })),
];

/** The action types AD-6 writes today. Anything new still gets a badge. */
const ACTION_CHIPS = {
    MUTATION: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    ARCH_DESIGN: 'border-purple-500/30 bg-purple-500/10 text-purple-300',
    CREATE: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    UPDATE: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300',
    DELETE: 'border-red-300/30 bg-red-300/10 text-red-300',
};

const DEFAULT_ACTION_CHIP = 'border-slate-700 bg-slate-900 text-slate-300';

/** Shown in place of a timestamp SQLite never wrote or that will not parse. */
export const UNKNOWN_TIMESTAMP = 'Unknown time';

/* ------------------------------------------------------------------ *
 * Pure helpers
 * ------------------------------------------------------------------ */

const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');

/** `@Winston`, `  MARY ` and `winston` all name the same agent. */
export function normalizePersona(value) {
    return cleanText(value).replace(/^@+/, '').trim().toLowerCase();
}

/** Drops the null rows a partially-loaded fetch can leave in the array. */
function rows(value) {
    return Array.isArray(value) ? value.filter((row) => row && typeof row === 'object') : [];
}

/**
 * The badge for one log row.
 *
 * An agent the map does not know is still addressed by its handle rather than
 * rendered as `@undefined` — new personas reach `persona_logs` through the MCP
 * tool server long before this map hears about them.
 */
export function resolvePersona(personaName) {
    const handle = normalizePersona(personaName);
    if (handle && PERSONA_BADGES[handle]) return PERSONA_BADGES[handle];
    return {
        label: handle ? `@${handle}` : '@unknown',
        role: 'AI Agent',
        chip: DEFAULT_ACTION_CHIP,
    };
}

/** The action type badge. Types are stored upper-case; display follows. */
export function resolveActionBadge(actionType) {
    const label = cleanText(actionType).toUpperCase() || 'UNKNOWN';
    return { label, chip: ACTION_CHIPS[label] || DEFAULT_ACTION_CHIP };
}

/**
 * Milliseconds for a `persona_logs.timestamp`.
 *
 * `CURRENT_TIMESTAMP` writes `YYYY-MM-DD HH:MM:SS` with no zone marker and
 * stores UTC. `new Date('2026-08-06 11:42:07')` parses that as LOCAL time, so
 * every entry would be shifted by the host offset — an audit trail that
 * misreports when something happened is worse than no trail at all.
 */
function timestampMs(value) {
    const raw = cleanText(value);
    if (!raw) return NaN;
    const bare = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?(\.\d+)?$/.test(raw);
    const normalized = bare ? `${raw.replace(' ', 'T')}Z` : raw;
    return new Date(normalized).getTime();
}

const pad = (n) => String(n).padStart(2, '0');

/** `2026-08-06 11:42:07 UTC` — the zone is named because it is not the viewer's. */
export function formatTimestamp(value) {
    const ms = timestampMs(value);
    if (!Number.isFinite(ms)) return UNKNOWN_TIMESTAMP;
    const d = new Date(ms);
    return (
        `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
        `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`
    );
}

/**
 * The trail newest-first (AC #1).
 *
 * The server already answers `ORDER BY timestamp DESC`, but the surface states
 * the order it renders rather than inheriting it — a row appended by a local
 * refresh must not land in the middle of the timeline. A timestamp that will
 * not parse sorts last instead of poisoning the comparator.
 */
export function sortLogs(logs) {
    return rows(logs)
        .map((log, index) => ({ log, index, ms: timestampMs(log.timestamp) }))
        .sort((a, b) => {
            const aMs = Number.isFinite(a.ms) ? a.ms : -Infinity;
            const bMs = Number.isFinite(b.ms) ? b.ms : -Infinity;
            if (aMs !== bMs) return bMs - aMs;
            return a.index - b.index;
        })
        .map((entry) => entry.log);
}

/**
 * The trail narrowed by the three controls AC #2 contracts, still newest-first.
 *
 * The search reaches the summary, the executed SQL and the action type: a
 * developer looking for `STORY-102` is looking for the statement that touched
 * it, which only ever appears in `sql_statements_executed`.
 */
export function filterLogs(logs, { persona, search, actionType } = {}) {
    const wantedPersona = normalizePersona(persona);
    const wantedAction = cleanText(actionType).toUpperCase();
    const needle = cleanText(search).toLowerCase();

    return sortLogs(logs).filter((log) => {
        if (wantedPersona && wantedPersona !== 'all' && normalizePersona(log.persona_name) !== wantedPersona) return false;
        if (wantedAction && wantedAction !== 'ALL' && cleanText(log.action_type).toUpperCase() !== wantedAction) return false;
        if (!needle) return true;
        return [log.summary, log.sql_statements_executed, log.action_type, log.persona_name]
            .some((field) => typeof field === 'string' && field.toLowerCase().includes(needle));
    });
}

/** The action filter is enumerated from the trail, not from a hardcoded list. */
export function actionTypesIn(logs) {
    const found = new Set();
    for (const log of rows(logs)) {
        const type = cleanText(log.action_type).toUpperCase();
        if (type) found.add(type);
    }
    return Array.from(found).sort();
}

/** Resolves a fetch implementation, so the suite can drive every branch. */
function resolveFetch(fetchImpl) {
    if (typeof fetchImpl === 'function') return fetchImpl;
    return typeof fetch === 'function' ? fetch : null;
}

/**
 * `GET /api/persona-logs` — the audit trail, optionally narrowed server-side.
 *
 * The persona and action filters are forwarded so a narrowed view pages through
 * the whole trail rather than through the last 50 rows of every persona; `ALL`
 * is the absence of a filter and is never sent as a value.
 */
export async function loadLogs({ fetchImpl, persona, actionType, limit } = {}) {
    const doFetch = resolveFetch(fetchImpl);
    if (!doFetch) return { ok: false, error: 'No fetch implementation available', logs: [] };

    const params = new URLSearchParams();
    const wantedPersona = normalizePersona(persona);
    if (wantedPersona && wantedPersona !== 'all') params.set('persona_name', wantedPersona);
    const wantedAction = cleanText(actionType).toUpperCase();
    if (wantedAction && wantedAction !== 'ALL') params.set('action_type', wantedAction);
    const wantedLimit = Number(limit);
    if (Number.isFinite(wantedLimit) && wantedLimit > 0) params.set('limit', String(Math.floor(wantedLimit)));

    const query = params.toString();
    try {
        const res = await doFetch(`/api/persona-logs${query ? `?${query}` : ''}`);
        let payload;
        try {
            payload = await res.json();
        } catch (err) {
            return { ok: false, error: err?.message || 'Failed to parse response body', logs: [] };
        }
        if (!res.ok) {
            return { ok: false, error: payload?.error || `Request failed with status ${res.status}`, logs: [] };
        }
        const list = Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : [];
        return { ok: true, error: null, logs: rows(list) };
    } catch (err) {
        return { ok: false, error: err?.message || 'Network request failed', logs: [] };
    }
}

/**
 * Copies one executed statement.
 *
 * The clipboard is injected so the suite can drive the denied, absent and
 * synchronously-throwing branches — Safari and Firefox expose no
 * `navigator.clipboard` at all over plain http, which is how the dashboard is
 * served locally.
 */
export async function copyText(text, { clipboard } = {}) {
    const value = typeof text === 'string' ? text : '';
    if (!value) return { ok: false, error: 'Nothing to copy' };
    if (!clipboard || typeof clipboard.writeText !== 'function') {
        return { ok: false, error: 'Clipboard is unavailable in this browser context' };
    }
    try {
        await clipboard.writeText(value);
        return { ok: true, error: null };
    } catch (err) {
        return { ok: false, error: err?.message || 'Failed to copy to clipboard' };
    }
}

/* ------------------------------------------------------------------ *
 * Shared class strings
 *
 * Tailwind extracts class names statically, so every utility below is a
 * complete literal. Nothing here may be assembled from a template variable.
 * ------------------------------------------------------------------ */

const PANEL = 'glass-panel rounded-2xl border border-slate-800';
const BADGE = 'rounded border px-2.5 py-0.5 font-mono text-xs font-bold';
const ACTION_BADGE = 'rounded border px-2 py-0.5 text-xs font-semibold uppercase tracking-wider';

/* ------------------------------------------------------------------ *
 * PersonaLogsTab
 * ------------------------------------------------------------------ */

/**
 * @param {object}   props
 * @param {Array}    [props.logs]              The audit trail held by `App`.
 * @param {Function} [props.onRefreshLogs]     Re-reads every surface's state.
 * @param {string}   [props.initialPersona]    Render seam — the active persona filter.
 * @param {string}   [props.initialSearch]     Render seam — the search term.
 * @param {string}   [props.initialActionType] Render seam — the action filter.
 * @param {string}   [props.initialError]      Render seam — a failed refresh.
 * @param {boolean}  [props.initialRefreshing] Render seam — a refresh in flight.
 * @param {string}   [props.initialCopiedId]   Render seam — the copy confirmation.
 */
export default function PersonaLogsTab({
    logs,
    onRefreshLogs,
    initialPersona = 'ALL',
    initialSearch = '',
    initialActionType = 'ALL',
    initialError = '',
    initialRefreshing = false,
    initialCopiedId = '',
}) {
    const [persona, setPersona] = useState(() => (cleanText(initialPersona) || 'ALL'));
    const [search, setSearch] = useState(typeof initialSearch === 'string' ? initialSearch : '');
    const [actionType, setActionType] = useState(() => (cleanText(initialActionType) || 'ALL'));
    const [error, setError] = useState(cleanText(initialError));
    const [refreshing, setRefreshing] = useState(Boolean(initialRefreshing));
    const [copiedId, setCopiedId] = useState(cleanText(initialCopiedId));
    // A self-refresh reads `/api/persona-logs` straight into this override so
    // new mutations appear without a page reload (AC #3). `null` means "show
    // whatever App last handed down", which is what a prop change restores.
    const [fetched, setFetched] = useState(null);

    // Effects never run under `renderToStaticMarkup`, so everything below is
    // browser-only behaviour: the render seams above are what the suite drives.
    useEffect(() => {
        setFetched(null);
    }, [logs]);

    useEffect(() => {
        if (!copiedId) return undefined;
        const timer = setTimeout(() => setCopiedId(''), COPY_TOAST_MS);
        return () => clearTimeout(timer);
    }, [copiedId]);

    const allLogs = fetched !== null ? fetched : rows(logs);
    const visible = useMemo(
        () => filterLogs(allLogs, { persona, search, actionType }),
        [allLogs, persona, search, actionType]
    );
    const actionOptions = useMemo(() => actionTypesIn(allLogs), [allLogs]);

    /**
     * AC #3: re-read the trail directly so the timeline is fresh immediately,
     * and hand `App` the same trigger so the sibling tabs do not drift behind
     * the entries this surface has already shown.
     */
    const handleRefresh = () => {
        setRefreshing(true);
        setError('');
        const targetPersona = persona;
        const targetAction = actionType;
        loadLogs({ persona: targetPersona, actionType: targetAction })
            .then((result) => {
                if (result.ok) setFetched(result.logs);
                else setError(result.error);
            })
            .finally(() => {
                setRefreshing(false);
                if (typeof onRefreshLogs === 'function') onRefreshLogs();
            });
    };

    const handleCopy = (log) => {
        const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null;
        copyText(log.sql_statements_executed, { clipboard }).then((result) => {
            if (result.ok) setCopiedId(log.id);
            else {
                setError(result.error);
                setTimeout(() => setError(''), COPY_TOAST_MS);
            }
        });
    };

    return (
        <div className="space-y-6">
            {/* ---------------------------------------------------------- *
                Header: what this surface is, and how to narrow it
             * ---------------------------------------------------------- */}
            <section aria-labelledby="persona-logs-heading" className={`${PANEL} p-6`}>
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                        <div className="mb-2 flex flex-wrap items-center gap-3">
                            <span className="rounded-xl border border-indigo-500/20 bg-indigo-500/10 p-2.5 text-indigo-300">
                                <History aria-hidden="true" className="h-6 w-6" />
                            </span>
                            <h1 id="persona-logs-heading" className="text-xl font-bold text-ink">
                                AI Persona Audit Trail
                            </h1>
                        </div>
                        <p className="max-w-2xl text-sm text-slate-300">
                            Every SQL statement and state change any BMAD persona executed against
                            {' '}
                            <code className="font-mono text-indigo-300">.vibe/project.db</code>
                            {' '}
                            — written on every mutation by AD-6 and shown newest-first.
                        </p>
                    </div>

                    <button
                        type="button"
                        data-action="refresh-logs"
                        onClick={handleRefresh}
                        disabled={refreshing}
                        className={`flex shrink-0 items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-300 ${FOCUS_RING}`}
                    >
                        <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                        {refreshing ? 'Refreshing…' : 'Refresh Logs'}
                    </button>
                </div>

                {/* The three filter controls (AC #2) */}
                <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div>
                        <label htmlFor="persona-log-filter" className="mb-1.5 block text-xs font-semibold text-slate-300">
                            Filter by Persona
                        </label>
                        <select
                            id="persona-log-filter"
                            value={persona}
                            onChange={(e) => setPersona(e.target.value)}
                            className={CONTROL_CLASS}
                        >
                            {PERSONA_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value} className="bg-obsidian text-slate-100">
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label htmlFor="persona-log-action" className="mb-1.5 block text-xs font-semibold text-slate-300">
                            Filter by Action
                        </label>
                        <select
                            id="persona-log-action"
                            value={actionType}
                            onChange={(e) => setActionType(e.target.value)}
                            className={CONTROL_CLASS}
                        >
                            <option value="ALL" className="bg-obsidian text-slate-100">All Actions</option>
                            {actionOptions.map((act) => (
                                <option key={act} value={act} className="bg-obsidian text-slate-100">
                                    {act}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label htmlFor="persona-log-search" className="mb-1.5 block text-xs font-semibold text-slate-300">
                            Search Timeline
                        </label>
                        <input
                            id="persona-log-search"
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Summary, SQL or action"
                            className={CONTROL_CLASS}
                        />
                    </div>
                </div>

                {error && (
                    <p role="alert" className="mt-4 rounded-xl border border-red-300/30 bg-red-300/10 px-4 py-3 text-xs font-semibold text-red-300">
                        {error}
                    </p>
                )}
            </section>

            {/* ---------------------------------------------------------- *
                The timeline
             * ---------------------------------------------------------- */}
            <section aria-labelledby="persona-timeline-heading" className={`${PANEL} overflow-hidden`}>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3">
                    <h2 id="persona-timeline-heading" className="text-sm font-semibold text-slate-300">
                        Audit Timeline
                    </h2>
                    <span data-log-count="true" aria-live="polite" aria-atomic="true" className="font-mono text-xs text-slate-400">
                        {`Showing ${visible.length} of ${allLogs.length} entries`}
                    </span>
                </div>

                {visible.length === 0 ? (
                    <p className="px-5 py-10 text-center text-sm text-slate-300">
                        {allLogs.length === 0
                            ? 'No audit entries recorded yet — every persona mutation will appear here as soon as it runs.'
                            : 'No audit entries match these filters. Widen the persona, action or search term.'}
                    </p>
                ) : (
                    <ul className="divide-y divide-slate-800">
                        {visible.map((log) => {
                            const badge = resolvePersona(log.persona_name);
                            const action = resolveActionBadge(log.action_type);
                            const statement = cleanText(log.sql_statements_executed);
                            const copied = copiedId && copiedId === log.id;

                            return (
                                <li key={log.id} className="space-y-2 px-5 py-4">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className={`${BADGE} ${badge.chip}`}>{badge.label}</span>
                                            <span className="text-xs text-slate-300">{badge.role}</span>
                                            <span className={`${ACTION_BADGE} ${action.chip}`}>{action.label}</span>
                                        </div>
                                        <span className="flex items-center gap-1.5 font-mono text-xs text-slate-400">
                                            <Clock aria-hidden="true" className="h-3.5 w-3.5" />
                                            {formatTimestamp(log.timestamp)}
                                        </span>
                                    </div>

                                    <p className="text-sm font-medium text-ink">{cleanText(log.summary)}</p>

                                    {statement && (
                                        <div
                                            data-sql-block={log.id}
                                            className="rounded-xl border border-slate-800 bg-obsidian p-3 font-mono"
                                        >
                                            <div className="mb-1.5 flex items-center justify-between gap-2">
                                                <span className="flex items-center gap-1.5 text-[10px] text-slate-400">
                                                    <Terminal aria-hidden="true" className="h-3 w-3 text-indigo-300" />
                                                    SQL Executed
                                                </span>
                                                <button
                                                    type="button"
                                                    data-copy-sql={log.id}
                                                    onClick={() => handleCopy(log)}
                                                    aria-label={`Copy SQL for entry ${log.id} executed at ${formatTimestamp(log.timestamp)}`}
                                                    className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-[10px] font-semibold text-slate-300 hover:bg-slate-800 hover:text-ink ${FOCUS_RING}`}
                                                >
                                                    {copied
                                                        ? <Check aria-hidden="true" className="h-3 w-3 text-emerald-300" />
                                                        : <Copy aria-hidden="true" className="h-3 w-3" />}
                                                    {copied ? 'Copied' : 'Copy'}
                                                </button>
                                            </div>
                                            <code className="block overflow-x-auto whitespace-pre-wrap text-xs text-indigo-300">
                                                {statement}
                                            </code>
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </section>
        </div>
    );
}
