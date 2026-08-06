import React, { useState, useEffect } from 'react';
import { FileCode, Copy, Check, ShieldCheck, Database, Terminal, AlertTriangle } from 'lucide-react';
import { FOCUS_RING } from './Modal.jsx';

/**
 * The MYVIBE.md master prompt inspector (Story 3.4, AC #3, #4, #5).
 *
 * `GET /api/myvibe-md` runs `db.regeneratePromptBridge()` before it reads the
 * file (AD-3), so what this surface renders is the live DDL and system state
 * rather than a snapshot from the last `myvibe init`.
 *
 * The component holds hooks (the loaded document and the copy toast), so — as
 * in `WorkflowsTab` — every decision the zero-dependency suite needs to drive
 * lives in an exported pure function, and the `initial*` props are render seams
 * for state that effects would otherwise be the only way to reach.
 */

/** How long the copy confirmation stays up (AC #4). */
export const COPY_TOAST_MS = 2000;

/** The badge AC #4 contracts, verbatim. */
export const SCHEMA_SYNCED_LABEL = 'SQL Schema Synced';

/** Shown instead when the document carries no DDL — the badge never guesses. */
export const SCHEMA_UNSYNCED_LABEL = 'SQL Schema Not Detected';

/* ------------------------------------------------------------------ *
 * Pure helpers
 * ------------------------------------------------------------------ */

/**
 * Thousands separators without `toLocaleString`.
 *
 * The counter is part of the contract (`12,450 chars`), and `toLocaleString`
 * would render `12.450` under a German locale and `12 450` under a French one.
 */
export function formatCount(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return '0';
    return String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

const plural = (n, noun) => `${formatCount(n)} ${noun}${n === 1 ? '' : 's'}`;

/**
 * The character and line counters AC #4 puts above the terminal frame.
 *
 * A single trailing newline terminates the last line rather than starting an
 * empty one, so a 340-line document does not report 341.
 */
export function computePromptStats(content) {
    const text = typeof content === 'string' ? content : '';
    const charCount = text.length;
    const lineCount = charCount === 0
        ? 0
        : text.replace(/(\r\n|\r|\n)$/, '').split(/\r\n|\r|\n/).length;

    return {
        charCount,
        lineCount,
        charLabel: plural(charCount, 'char'),
        lineLabel: plural(lineCount, 'line'),
    };
}

/**
 * Whether the served document really carries the live DDL (AD-3).
 *
 * Read from the content rather than assumed: a badge that always claims a sync
 * would be reassuring in exactly the case where the bridge has drifted.
 */
export function detectSchemaSync(content) {
    return typeof content === 'string' && /create\s+table/i.test(content);
}

/**
 * Copies the document, reporting why it failed rather than silently doing
 * nothing.
 *
 * `navigator.clipboard` is absent entirely on non-secure origins in several
 * browsers, and `writeText` rejects when the permission is denied — both must
 * reach the user, because a copy button that quietly no-ops is worse than one
 * that is disabled.
 */
export async function copyPrompt(content, { clipboard } = {}) {
    const text = typeof content === 'string' ? content : '';
    if (!text) return { ok: false, error: 'There is nothing to copy yet' };
    if (!clipboard || typeof clipboard.writeText !== 'function') {
        return { ok: false, error: 'Clipboard access is unavailable in this browser context' };
    }
    try {
        await clipboard.writeText(text);
        return { ok: true, error: null };
    } catch (err) {
        return { ok: false, error: err?.message || 'Failed to write to the clipboard' };
    }
}

/** `GET /api/myvibe-md` — regenerates the bridge, then serves it (AD-3). */
export async function loadMasterPrompt({ fetchImpl } = {}) {
    const doFetch = typeof fetchImpl === 'function' ? fetchImpl : (typeof fetch === 'function' ? fetch : null);
    if (!doFetch) return { ok: false, error: 'No fetch implementation available', content: '' };

    try {
        const res = await doFetch('/api/myvibe-md');
        let payload = null;
        try {
            payload = await res.json();
        } catch (err) {
            return { ok: false, error: err?.message || 'Failed to parse response body', content: '' };
        }
        if (!res.ok) {
            return { ok: false, error: payload?.error || `Request failed with status ${res.status}`, content: '' };
        }
        return { ok: true, error: null, content: typeof payload?.content === 'string' ? payload.content : '' };
    } catch (err) {
        return { ok: false, error: err?.message || 'Network request failed', content: '' };
    }
}

/* ------------------------------------------------------------------ *
 * Shared class strings
 * ------------------------------------------------------------------ */

const META_PILL = 'flex items-center gap-2 rounded-lg border border-slate-800 bg-obsidian px-3 py-1.5 font-mono text-xs text-slate-300';
const ALERT = 'flex items-center gap-2 rounded-xl border border-red-300/30 bg-red-300/10 px-4 py-3 text-xs font-semibold text-red-300';

/* ------------------------------------------------------------------ *
 * MasterPromptTab
 * ------------------------------------------------------------------ */

/**
 * @param {object} props
 * @param {string} [props.initialContent]   Render seam — the loaded document.
 * @param {boolean}[props.initialCopied]    Render seam — the copy toast.
 * @param {string} [props.initialCopyError] Render seam — a rejected clipboard write.
 * @param {string} [props.initialError]     Render seam — a failed document load.
 */
export default function MasterPromptTab({
    initialContent = '',
    initialCopied = false,
    initialCopyError = '',
    initialError = '',
}) {
    const [content, setContent] = useState(typeof initialContent === 'string' ? initialContent : '');
    const [loadError, setLoadError] = useState(initialError || '');
    const [copied, setCopied] = useState(Boolean(initialCopied));
    const [copyToken, setCopyToken] = useState(0);
    const [copyError, setCopyError] = useState(initialCopyError || '');

    // Effects never run under `renderToStaticMarkup`; the seams above are what
    // the suite drives instead.
    useEffect(() => {
        let cancelled = false;
        loadMasterPrompt().then((result) => {
            if (cancelled) return;
            setContent(result.content);
            setLoadError(result.ok ? '' : result.error);
        });
        return () => { cancelled = true; };
    }, []);

    useEffect(() => {
        if (!copied) return undefined;
        const timer = setTimeout(() => setCopied(false), COPY_TOAST_MS);
        return () => clearTimeout(timer);
    }, [copied, copyToken]);

    const stats = computePromptStats(content);
    const synced = detectSchemaSync(content);

    const handleCopy = async () => {
        const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null;
        const result = await copyPrompt(content, { clipboard });
        setCopied(result.ok);
        if (result.ok) setCopyToken((t) => t + 1);
        setCopyError(result.ok ? '' : result.error);
    };

    return (
        <div className="space-y-6">
            {/* ---------------------------------------------------------- *
                Header, live metadata and the copy action
             * ---------------------------------------------------------- */}
            <section aria-labelledby="master-prompt-heading" className="space-y-4">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                        <p className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-300">
                            <FileCode aria-hidden="true" className="h-4 w-4" />
                            Master Prompt Bridge
                        </p>
                        <h1 id="master-prompt-heading" className="text-xl font-bold tracking-tight text-ink">
                            MYVIBE.md Instruction Generator
                        </h1>
                        <p className="text-xs text-slate-300">
                            The single markdown file injected into your AI coding assistant to enforce SQLite state mutations.
                            Regenerated from the live schema on every load.
                        </p>
                    </div>

                    <div className="flex flex-col items-start gap-2 sm:items-end">
                        <button
                            type="button"
                            data-action="copy-myvibe"
                            onClick={handleCopy}
                            disabled={!content}
                            className={`flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-4 py-2 text-xs font-bold text-white shadow-lg hover:from-indigo-500 hover:to-purple-500 disabled:cursor-not-allowed disabled:bg-none disabled:bg-slate-800 disabled:text-slate-400 disabled:shadow-none ${FOCUS_RING}`}
                        >
                            <Copy aria-hidden="true" className="h-4 w-4" />
                            Copy MYVIBE.md to Clipboard
                        </button>

                        {copied && !copyError && (
                            <span
                                data-toast="copied"
                                role="status"
                                className="flex items-center gap-2 rounded-lg border border-emerald-300/30 bg-emerald-300/10 px-3 py-1.5 text-xs font-semibold text-emerald-300"
                            >
                                <Check aria-hidden="true" className="h-4 w-4" />
                                Copied to Clipboard!
                            </span>
                        )}
                    </div>
                </div>

                {copyError && (
                    <p role="alert" className={ALERT}>
                        <AlertTriangle aria-hidden="true" className="h-4 w-4" />
                        {copyError}
                    </p>
                )}

                {loadError && (
                    <p role="alert" className={ALERT}>
                        <AlertTriangle aria-hidden="true" className="h-4 w-4" />
                        {loadError}
                    </p>
                )}

                {/* Live document metadata (AC #4) */}
                <div className="flex flex-wrap items-center gap-3">
                    <span data-stat="chars" className={META_PILL}>
                        <Database aria-hidden="true" className="h-3.5 w-3.5 text-indigo-300" />
                        {stats.charLabel}
                    </span>
                    <span data-stat="lines" className={META_PILL}>
                        <Terminal aria-hidden="true" className="h-3.5 w-3.5 text-indigo-300" />
                        {stats.lineLabel}
                    </span>
                    {synced ? (
                        <span
                            data-stat="schema"
                            className="flex items-center gap-2 rounded-lg border border-emerald-300/30 bg-emerald-300/10 px-3 py-1.5 font-mono text-xs font-semibold text-emerald-300"
                        >
                            {/* The pulse is decorative; the label carries the state. */}
                            <span aria-hidden="true" className="h-2 w-2 animate-pulse rounded-full bg-emerald-300" />
                            <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
                            {SCHEMA_SYNCED_LABEL}
                        </span>
                    ) : (
                        <span
                            data-stat="schema"
                            className="flex items-center gap-2 rounded-lg border border-amber-300/30 bg-amber-300/10 px-3 py-1.5 font-mono text-xs font-semibold text-amber-300"
                        >
                            <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
                            {SCHEMA_UNSYNCED_LABEL}
                        </span>
                    )}
                </div>
            </section>

            {/* ---------------------------------------------------------- *
                The document itself, in a glassmorphic terminal frame (UX-DR-9)
             * ---------------------------------------------------------- */}
            <section aria-labelledby="myvibe-document-heading" className="space-y-2">
                <h2 id="myvibe-document-heading" className="sr-only">MYVIBE.md document contents</h2>
                <div
                    data-terminal="myvibe"
                    className="glass-panel overflow-hidden rounded-2xl border border-indigo-500/30 shadow-2xl"
                >
                    <div className="flex items-center justify-between border-b border-slate-800 bg-obsidian px-4 py-3">
                        <div className="flex items-center gap-2">
                            <span aria-hidden="true" className="h-3 w-3 rounded-full bg-rose-300" />
                            <span aria-hidden="true" className="h-3 w-3 rounded-full bg-amber-300" />
                            <span aria-hidden="true" className="h-3 w-3 rounded-full bg-emerald-300" />
                            <span className="ml-2 font-mono text-xs text-slate-300">MYVIBE.md</span>
                        </div>
                        <span className="font-mono text-xs text-indigo-300">Single Context Entry Point</span>
                    </div>

                    {content ? (
                        <div className="max-h-[600px] overflow-auto bg-obsidian p-6">
                            <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-300">
                                {content}
                            </pre>
                        </div>
                    ) : (
                        <p className="bg-obsidian p-12 text-center font-mono text-xs text-slate-300">
                            {loadError
                                ? 'The master prompt could not be loaded — see the message above.'
                                : 'Loading MYVIBE.md from .vibe/project.db…'}
                        </p>
                    )}
                </div>
            </section>
        </div>
    );
}
