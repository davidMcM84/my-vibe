import React, { useState } from 'react';
import { Terminal, Play, Table, CheckCircle2, AlertCircle, Timer, Rows3 } from 'lucide-react';
import { FOCUS_RING } from './Modal.jsx';

/**
 * The interactive SQLite console (Story 3.5, AC #4–#7).
 *
 * Everything typed here runs against `.vibe/project.db` through
 * `POST /api/sql/execute` (AD-1, AD-2). A mutation is never silent: the
 * endpoint writes a `@sql_console` audit record in the same transaction (AD-6)
 * and re-renders MYVIBE.md when the statement was DDL (AD-3), so this surface
 * calls `onRefreshData()` afterwards to stop the sibling tabs showing state the
 * database no longer holds.
 *
 * The component holds hooks (the editor buffer, the last result, the in-flight
 * flag), so the zero-dependency suite cannot invoke it as a plain function.
 * Every decision a test needs to drive therefore lives in an exported pure
 * function below, and the `initial*` props are render seams: effects never run
 * under `renderToStaticMarkup`.
 */

/** The quick shortcuts AC #4 contracts, in the order it names them. */
export const PRESET_QUERIES = [
    { label: 'All Stories', sql: 'SELECT * FROM stories ORDER BY created_at DESC;' },
    { label: 'Active Epics', sql: 'SELECT * FROM epics;' },
    { label: 'Persona Logs', sql: 'SELECT * FROM persona_logs ORDER BY timestamp DESC LIMIT 10;' },
    { label: 'Invariants', sql: 'SELECT * FROM architecture_invariants;' },
    { label: 'Complete STORY-102', sql: "UPDATE stories SET status = 'DONE' WHERE story_key = 'STORY-102';" },
];

/** Shown in place of a latency the server did not report. */
export const UNKNOWN_DURATION = 'n/a';

/* ------------------------------------------------------------------ *
 * Pure helpers
 * ------------------------------------------------------------------ */

const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * The execute chord (AC #4).
 *
 * A bare Enter must still insert a newline — this is a multiline editor, and
 * swallowing Enter would turn it into a single-line input. Alt combinations
 * belong to the browser and the OS, so a modified chord is left alone.
 */
export function isExecuteChord(event) {
    if (!event || typeof event !== 'object') return false;
    if (event.key !== 'Enter') return false;
    if (event.altKey || event.shiftKey) return false;
    return Boolean(event.ctrlKey || event.metaKey);
}

/** Resolves a fetch implementation, so the suite can drive every branch. */
function resolveFetch(fetchImpl) {
    if (typeof fetchImpl === 'function') return fetchImpl;
    return typeof fetch === 'function' ? fetch : null;
}

/**
 * `POST /api/sql/execute` — one statement against the live database.
 *
 * A blank editor is rejected here rather than at the endpoint: the API answers
 * 400 for it, and turning that round trip into an error banner would report a
 * server failure for what is really an empty text box.
 */
export async function executeQuery(sql, { fetchImpl, projectId } = {}) {
    const doFetch = resolveFetch(fetchImpl);
    if (!doFetch) return { ok: false, error: 'No fetch implementation available', result: null };

    const statement = cleanText(sql);
    if (!statement) return { ok: false, error: 'SQL statement cannot be empty', result: null };

    try {
        const payloadBody = { sql: statement };
        if (projectId) payloadBody.project_id = projectId;

        const res = await doFetch('/api/sql/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payloadBody),
        });
        let payload;
        try {
            payload = await res.json();
        } catch (err) {
            return { ok: false, error: `Server returned HTTP ${res.status} with an unreadable body`, result: null };
        }
        if (!res.ok) {
            return { ok: false, error: payload?.error || `SQL execution failed (HTTP ${res.status})`, result: null };
        }
        // Results arrive inside the standard envelope { ok: true, data }; the
        // pre-2.4 route answered the bare result, so both shapes are accepted.
        const data = payload && typeof payload === 'object' && 'data' in payload ? payload.data : payload;
        return { ok: true, error: null, result: data && typeof data === 'object' ? data : null };
    } catch (err) {
        return { ok: false, error: err?.message || 'Network request failed', result: null };
    }
}

/**
 * Whether this result invalidates what the other tabs are showing (AC #6).
 *
 * Only a mutation does. Refetching all six dashboard endpoints after every
 * SELECT would spend six round trips to redraw identical state.
 */
export function shouldRefreshSiblings(result) {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return false;
    return cleanText(result.type).toUpperCase() === 'MUTATION';
}

/** `1.43 ms` — the latency badge AC #5 and AC #6 both contract. */
export function formatDuration(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n < 0) return UNKNOWN_DURATION;
    return `${n.toFixed(2)} ms`;
}

/** A count is a non-negative integer or it is not a count. */
function toCount(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

const plural = (n, singular) => `${n} ${singular}${n === 1 ? '' : 's'}`;

/**
 * One cell, classified so the grid can style NULL, text, numbers and JSON
 * differently (AC #5).
 *
 * SQLite has no JSON type — a structured column arrives as TEXT — so a string
 * that parses as an object or array is reported as JSON rather than as prose.
 */
export function formatCell(value) {
    if (value === null || value === undefined) return { text: 'null', kind: 'null' };
    if (typeof value === 'boolean') return { text: String(value), kind: 'boolean' };
    if (typeof value === 'number') return { text: String(value), kind: 'number' };
    if (typeof value === 'object') {
        try {
            return { text: JSON.stringify(value), kind: 'json' };
        } catch (err) {
            return { text: '[Object]', kind: 'string' };
        }
    }

    const text = String(value);
    const trimmed = text.trim();
    if (/^[[{]/.test(trimmed)) {
        try {
            const parsed = JSON.parse(trimmed);
            if (parsed && typeof parsed === 'object') return { text, kind: 'json' };
        } catch (err) {
            // Not a JSON document — fall through and render it as text.
        }
    }
    return { text, kind: 'string' };
}

/** The metrics header: what ran, what came back, and how long it took. */
export function describeResult(result) {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return null;
    const type = cleanText(result.type).toUpperCase();
    const durationLabel = formatDuration(result.executionTimeMs);

    if (type === 'MUTATION') {
        return {
            type: 'MUTATION',
            countLabel: `${plural(toCount(result.changes), 'row')} affected`,
            durationLabel,
        };
    }
    return {
        type: type || 'SELECT',
        countLabel: `${plural(toCount(result.rowsCount), 'row')} returned`,
        durationLabel,
    };
}

/* ------------------------------------------------------------------ *
 * Shared class strings
 *
 * Tailwind extracts class names statically, so every utility below is a
 * complete literal. Nothing here may be assembled from a template variable.
 * ------------------------------------------------------------------ */

const PANEL = 'glass-panel rounded-2xl border border-slate-800';
const METRIC = 'flex items-center gap-1.5 rounded-lg border border-slate-800 bg-obsidian px-2.5 py-1 font-mono text-xs';
const PRESET =
    'rounded-lg border border-slate-800 bg-obsidian px-2.5 py-1 font-mono text-xs text-slate-300 ' +
    'transition-colors hover:border-slate-600 hover:text-ink ' + FOCUS_RING;

/** The four cell treatments AC #5 asks the grid to distinguish. */
const CELL_TONES = {
    null: 'text-slate-400 italic',
    number: 'text-emerald-300',
    boolean: 'text-amber-300',
    json: 'text-purple-300',
    string: 'text-slate-300',
};

/* ------------------------------------------------------------------ *
 * SqlConsoleTab
 * ------------------------------------------------------------------ */

/**
 * @param {object}   props
 * @param {Function} [props.onRefreshData]  Re-reads every surface after a mutation.
 * @param {string}   [props.initialSql]     Render seam — the editor buffer.
 * @param {object}   [props.initialResult]  Render seam — the last result payload.
 * @param {string}   [props.initialError]   Render seam — a failed execution.
 * @param {boolean}  [props.initialLoading] Render seam — a query in flight.
 */
export default function SqlConsoleTab({
    onRefreshData,
    projectId = '',
    initialSql = PRESET_QUERIES[0].sql,
    initialResult = null,
    initialError = '',
    initialLoading = false,
}) {
    const [sql, setSql] = useState(typeof initialSql === 'string' ? initialSql : PRESET_QUERIES[0].sql);
    const [error, setError] = useState(cleanText(initialError));
    // A failed query clears the previous result: a stale success banner above a
    // fresh error is how a developer concludes a mutation applied when it did
    // not (AC #7).
    const [result, setResult] = useState(() =>
        (cleanText(initialError) ? null : (initialResult && typeof initialResult === 'object' ? initialResult : null))
    );
    const [loading, setLoading] = useState(Boolean(initialLoading));

    const handleExecute = () => {
        if (!cleanText(sql) || loading) return;
        setLoading(true);
        setError('');
        setResult(null);

        executeQuery(sql, { projectId })
            .then((outcome) => {
                if (!outcome.ok) {
                    setError(outcome.error);
                    return;
                }
                setResult(outcome.result);
                // AD-6 wrote an audit record and AD-3 may have re-rendered the
                // prompt bridge; the other tabs are now behind the database.
                if (shouldRefreshSiblings(outcome.result) && typeof onRefreshData === 'function') {
                    onRefreshData();
                }
            })
            .finally(() => setLoading(false));
    };

    const handleKeyDown = (event) => {
        if (!isExecuteChord(event)) return;
        event.preventDefault?.();
        handleExecute();
    };

    const described = describeResult(result);
    const columns = Array.isArray(result?.columns) ? result.columns.filter((c) => typeof c === 'string') : [];
    const resultRows = Array.isArray(result?.rows) ? result.rows.filter((r) => r && typeof r === 'object') : [];
    const canRun = Boolean(cleanText(sql)) && !loading;

    return (
        <div className="space-y-6">
            {/* ---------------------------------------------------------- *
                Header and presets
             * ---------------------------------------------------------- */}
            <section aria-labelledby="sql-console-heading" className={`${PANEL} p-6`}>
                <div className="mb-2 flex flex-wrap items-center gap-3">
                    <span className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-2.5 text-emerald-300">
                        <Terminal aria-hidden="true" className="h-6 w-6" />
                    </span>
                    <h1 id="sql-console-heading" className="text-xl font-bold text-ink">
                        Interactive SQLite Console
                    </h1>
                </div>
                <p className="max-w-2xl text-sm text-slate-300">
                    Run read and write statements directly against
                    {' '}
                    <code className="font-mono text-indigo-300">.vibe/project.db</code>
                    {' '}
                    — every mutation is audited to
                    {' '}
                    <code className="font-mono text-indigo-300">persona_logs</code>
                    {' '}
                    as <span className="font-mono text-purple-300">@sql_console</span> and refreshes the other tabs.
                </p>

                <div className="mt-5 flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-300">Quick presets:</span>
                    {PRESET_QUERIES.map((preset) => (
                        <button
                            key={preset.label}
                            type="button"
                            data-preset={preset.label}
                            onClick={() => setSql(preset.sql)}
                            className={PRESET}
                        >
                            {preset.label}
                        </button>
                    ))}
                </div>
            </section>

            {/* ---------------------------------------------------------- *
                Editor
             * ---------------------------------------------------------- */}
            <section aria-labelledby="sql-editor-heading" className={`${PANEL} overflow-hidden border-indigo-500/30`}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
                    <h2 id="sql-editor-heading" className="flex items-center gap-2 font-mono text-xs text-slate-300">
                        <Terminal aria-hidden="true" className="h-4 w-4 text-indigo-300" />
                        SQLite Console Editor
                    </h2>
                    <div className="flex items-center gap-3">
                        <span className="font-mono text-xs text-slate-400">
                            <kbd className="rounded border border-slate-700 px-1.5 py-0.5">Ctrl</kbd>
                            {' + '}
                            <kbd className="rounded border border-slate-700 px-1.5 py-0.5">Enter</kbd>
                            {' to run'}
                        </span>
                        <button
                            type="button"
                            data-action="run-query"
                            onClick={handleExecute}
                            disabled={!canRun}
                            className={`flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-300 ${FOCUS_RING}`}
                        >
                            <Play aria-hidden="true" className="h-3.5 w-3.5" />
                            {loading ? 'Executing…' : 'Run Query'}
                        </button>
                    </div>
                </div>

                <label htmlFor="sql-editor" className="sr-only">SQL statement to execute</label>
                <textarea
                    id="sql-editor"
                    value={sql}
                    onChange={(e) => setSql(e.target.value)}
                    onKeyDown={handleKeyDown}
                    rows={6}
                    spellCheck={false}
                    placeholder="SELECT * FROM stories;"
                    className={`w-full resize-y bg-obsidian p-4 font-mono text-xs text-indigo-300 placeholder:text-slate-400 ${FOCUS_RING}`}
                />
            </section>

            {/* ---------------------------------------------------------- *
                Error banner (AC #7)
             * ---------------------------------------------------------- */}
            {error && (
                <div
                    role="alert"
                    className={`${PANEL} flex items-start gap-2 border-red-300/30 p-4 font-mono text-xs text-red-300`}
                >
                    <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                    <p><span className="font-bold">SQL Error:</span> {error}</p>
                </div>
            )}

            {/* ---------------------------------------------------------- *
                Results (AC #5, #6)
             * ---------------------------------------------------------- */}
            {described && (
                <section aria-labelledby="sql-result-heading" className={`${PANEL} space-y-4 p-6`}>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                        <h2 id="sql-result-heading" className="flex items-center gap-2 text-sm font-semibold text-ink">
                            <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-emerald-300" />
                            Query executed successfully
                        </h2>
                        <div className="flex flex-wrap items-center gap-2">
                            <span data-metric="rows" className={`${METRIC} text-slate-300`}>
                                <Rows3 aria-hidden="true" className="h-3.5 w-3.5 text-indigo-300" />
                                {described.countLabel}
                            </span>
                            <span data-metric="duration" className={`${METRIC} text-slate-300`}>
                                <Timer aria-hidden="true" className="h-3.5 w-3.5 text-emerald-300" />
                                {described.durationLabel}
                            </span>
                        </div>
                    </div>

                    {described.type === 'MUTATION' ? (
                        <div className="space-y-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4 font-mono text-xs text-emerald-300">
                            <p>{`Database mutation applied — ${described.countLabel}.`}</p>
                            <p className="text-slate-300">
                                {`Last insert rowid: ${Number.isFinite(Number(result?.lastInsertRowid)) ? Number(result.lastInsertRowid) : 0}`}
                            </p>
                            <p className="text-slate-300">
                                Audited to persona_logs and every sibling tab has been refreshed.
                            </p>
                        </div>
                    ) : columns.length === 0 ? (
                        <p className="py-6 text-center text-sm text-slate-300">
                            This statement returned no result set.
                        </p>
                    ) : (
                        <div data-result-grid="true" className="max-h-96 overflow-x-auto overflow-y-auto rounded-xl border border-slate-800">
                            <table className="w-full border-collapse text-left font-mono text-xs">
                                <caption className="sr-only">
                                    {`SQL query results — ${described.countLabel} in ${described.durationLabel}`}
                                </caption>
                                <thead>
                                    <tr className="border-b border-slate-800 bg-obsidian text-indigo-300">
                                        {columns.map((col, colIndex) => (
                                            <th key={`${col}-${colIndex}`} scope="col" className="p-2.5 font-bold">{col}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-800">
                                    {resultRows.length === 0 ? (
                                        <tr>
                                            <td colSpan={columns.length} className="p-6 text-center text-slate-300">
                                                0 rows matched this query.
                                            </td>
                                        </tr>
                                    ) : (
                                        resultRows.map((row, index) => (
                                            <tr key={index}>
                                                {columns.map((col, colIndex) => {
                                                    const cell = formatCell(row[col]);
                                                    return (
                                                        <td
                                                            key={`${col}-${colIndex}`}
                                                            data-cell-kind={cell.kind}
                                                            className={`max-w-xs truncate p-2.5 ${CELL_TONES[cell.kind] || CELL_TONES.string}`}
                                                        >
                                                            {cell.text}
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>
            )}

            {!described && !error && (
                <p className={`${PANEL} flex items-center gap-2 p-6 text-sm text-slate-300`}>
                    <Table aria-hidden="true" className="h-4 w-4 text-indigo-300" />
                    Run a statement to see its results, row count and execution latency here.
                </p>
            )}
        </div>
    );
}
