import React from 'react';
import { Layers, CheckCircle2, PlayCircle, ShieldCheck, History, Database, Sparkles, TrendingUp } from 'lucide-react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts';
import { resolveStatus } from '../story-statuses.js';

/* ------------------------------------------------------------------ *
 * Chart palette
 *
 * Recharts paints SVG `fill` / `stroke` from literal colour values, so it
 * cannot consume the Tailwind tokens the rest of this surface uses. These
 * constants are therefore the ONLY place in this file where a raw hex may
 * appear, and each one restates a token from the `@theme` block in
 * `src/index.css`. `CHART_HEX` exists so the test suite can prove no stray
 * hex has crept back into the markup.
 * ------------------------------------------------------------------ */

export const STATUS_COLORS = {
    DONE: '#10b981',          // emerald-500 — 7.4:1 on obsidian
    IN_PROGRESS: '#6366f1',   // --color-primary
    READY_FOR_DEV: '#0ea5e9', // sky-500 — 7.0:1, matching the Kanban lane tint
    BACKLOG: '#64748b',       // slate-500 — 4.1:1, fine for a graphical mark
};

const CHART_INK = '#f1f5f9';  // --color-ink
const CHART_GRID = '#1e293b'; // slate-800, matching the panel borders
const CHART_AXIS = '#94a3b8'; // slate-400 — 7.5:1 axis labels

export const CHART_HEX = [
    STATUS_COLORS.DONE,
    STATUS_COLORS.IN_PROGRESS,
    STATUS_COLORS.READY_FOR_DEV,
    STATUS_COLORS.BACKLOG,
    CHART_INK,
    CHART_GRID,
    CHART_AXIS,
];

/** Tooltip skin matching the glassmorphic panels (UX-DR-1). */
export const TOOLTIP_STYLE = {
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
    border: '1px solid rgba(255, 255, 255, 0.08)',
    borderRadius: '0.75rem',
    color: CHART_INK,
    fontSize: '12px',
    boxShadow: '0 8px 32px 0 rgba(0, 0, 0, 0.37)',
};

/** AC #6 caps the activity feed at six entries. */
export const MAX_ACTIVITY_ITEMS = 6;

/** The five BMAD personas, each with its own badge treatment (AC #6). Every
 *  foreground here is a `-300` token so it clears the WCAG AAA floor. */
export const PERSONAS = {
    mary: { name: 'Mary', role: 'Business Analyst', color: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20' },
    winston: { name: 'Winston', role: 'System Architect', color: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/20' },
    amelia: { name: 'Amelia', role: 'Senior Developer', color: 'bg-purple-500/10 text-purple-300 border-purple-500/20' },
    john: { name: 'John', role: 'Product Manager', color: 'bg-amber-500/10 text-amber-300 border-amber-500/20' },
    paige: { name: 'Paige', role: 'Tech Writer', color: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/20' },
};

const UNKNOWN_PERSONA = { role: 'AI Agent', color: 'bg-slate-800 text-slate-300 border-slate-700' };

/* ------------------------------------------------------------------ *
 * Pure helpers
 *
 * All metric maths lives here rather than in the component body: it keeps
 * `OverviewTab` hook-free and renders every calculation directly testable,
 * including the degenerate inputs (empty sprint, zero stories, malformed
 * rows) that used to reach the DOM as `NaN`.
 * ------------------------------------------------------------------ */

const asRows = (value) => (Array.isArray(value) ? value.filter((row) => row && typeof row === 'object') : []);

/**
 * Whole-percent share of `part` in `total`, clamped to 0-100.
 *
 * A zero denominator yields 0, never `NaN` (`0/0`) or `Infinity` (`n/0`) — the
 * old `stories.length || 1` guard avoided the NaN but reported a phantom story
 * in the Total Stories card whenever the backlog was empty.
 */
export function toPercentage(part, total) {
    const numerator = Number(part);
    const denominator = Number(total);
    if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return 0;
    return Math.min(100, Math.max(0, Math.round((numerator / denominator) * 100)));
}

/**
 * Every headline number the Overview surface displays, derived in one pass.
 * Accepts the raw REST payloads, which may be `undefined` before the first
 * fetch resolves and may contain null rows.
 */
export function computeOverviewMetrics({ stories, epics, sprints, invariants } = {}) {
    const storyRows = asRows(stories);
    const epicRows = asRows(epics);
    const sprintRows = asRows(sprints);
    const invariantRows = asRows(invariants);

    const activeSprint = sprintRows.find((s) => s.status === 'ACTIVE') || sprintRows[0] || null;

    // Every bucket reads the *resolved* status, never the raw column. These are
    // exact-equality allow-lists, so anything outside them is counted nowhere and
    // the slices silently stop summing to Total Stories — and rows outside them
    // provably exist: the boot repair deliberately leaves an unrecognised status
    // where the operator wrote it, and a NULL status alone. The board renders
    // both in Backlog (KanbanTab.jsx:153), so counting them anywhere else — or
    // nowhere — is the two surfaces disagreeing about the same row.
    const lane = (s) => resolveStatus(s.status);

    const doneStories = storyRows.filter((s) => lane(s) === 'DONE').length;
    const inProgressStories = storyRows.filter((s) => lane(s) === 'IN_PROGRESS' || lane(s) === 'IN_REVIEW').length;
    // Ready for Dev is counted on its own rather than folded into the backlog.
    const readyForDevStories = storyRows.filter((s) => lane(s) === 'READY_FOR_DEV').length;
    const backlogStories = storyRows.filter((s) => lane(s) === 'BACKLOG').length;
    const totalStories = storyRows.length;

    const epicProgress = epicRows.map((epic, index) => {
        // `epic.id == null` short-circuits before the comparison: without it an
        // epic with no id matches every story whose `epic_id` is also undefined.
        const owned = epic.id == null ? [] : storyRows.filter((s) => String(s.epic_id) === String(epic.id));
        // `lane`, not a raw `s.status === 'DONE'`. The headline counts above
        // fold the aliases (`COMPLETED`, `done`) and this bar did not, so a row
        // the boot repair deliberately left drifted — or one /api/sql wrote
        // directly — showed as finished in the Completed Stories card and as
        // outstanding in the velocity chart, forever.
        const done = owned.filter((s) => lane(s) === 'DONE').length;
        return {
            id: epic.id ?? epic.epic_key ?? `epic-${index}`,
            key: epic.epic_key || 'EPIC-?',
            title: epic.title || 'Untitled Epic',
            done,
            total: owned.length,
            remaining: owned.length - done,
            percentage: toPercentage(done, owned.length),
        };
    });

    return {
        activeSprint,
        totalStories,
        doneStories,
        inProgressStories,
        readyForDevStories,
        backlogStories,
        epicCount: epicRows.length,
        invariantCount: invariantRows.length,
        completionPercentage: toPercentage(doneStories, totalStories),
        epicProgress,
    };
}

/** Badge metadata for a persona handle, tolerating `@Winston`, casing and junk. */
export function resolvePersona(name) {
    const raw = typeof name === 'string' ? name.trim().replace(/^@+/, '') : '';
    const key = raw.toLowerCase();
    const known = PERSONAS[key];
    if (known) return { handle: `@${key}`, name: known.name, role: known.role, color: known.color };
    return {
        handle: `@${raw || 'unknown'}`,
        name: raw || 'Unknown',
        role: UNKNOWN_PERSONA.role,
        color: UNKNOWN_PERSONA.color,
    };
}

/**
 * `{ iso, label }` for a log timestamp. `iso` is null when the value cannot be
 * parsed, which is the signal to render plain text instead of a `<time>` with
 * a meaningless `datetime`; `label` is never the raw `Invalid Date` string.
 */
export function formatTimestamp(value) {
    if (typeof value === 'boolean' || Array.isArray(value) || value === null || value === undefined || value === '') {
        return { iso: null, label: '—' };
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return { iso: null, label: '—' };
    }
    return {
        iso: date.toISOString(),
        label: date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
}

/* ------------------------------------------------------------------ *
 * Presentational pieces
 *
 * These are element-returning helpers invoked directly, NOT JSX components —
 * the same shape as `renderTab` in Header.jsx. Keeping them out of the
 * component namespace means the whole surface is one element tree, so a test
 * that invokes `OverviewTab()` can reach the real `onClick` closures and ARIA
 * attributes without a renderer.
 * ------------------------------------------------------------------ */

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:ring-offset-obsidian';

/** A labelled track + fill pair. The track owns the ARIA state so assistive
 *  tech reads a percentage instead of two anonymous divs. */
function renderProgressBar({ kind, label, percentage, track, fill }) {
    return (
        <div
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percentage}
            className={track}
        >
            <div data-progress={kind} className={fill} style={{ width: `${percentage}%` }} />
        </div>
    );
}

const METRIC_ACCENTS = {
    indigo: { hover: 'hover:border-indigo-500/30', chip: 'bg-indigo-500/10 text-indigo-300', caption: 'text-slate-400' },
    emerald: { hover: 'hover:border-emerald-500/30', chip: 'bg-emerald-500/10 text-emerald-300', caption: 'text-emerald-300' },
    amber: { hover: 'hover:border-amber-500/30', chip: 'bg-amber-500/10 text-amber-300', caption: 'text-slate-400' },
    purple: { hover: 'hover:border-purple-500/30', chip: 'bg-purple-500/10 text-purple-300', caption: 'text-purple-300' },
};

function renderMetricCard({ id, label, value, caption, icon: Icon, accent }) {
    const tone = METRIC_ACCENTS[accent] || METRIC_ACCENTS.indigo;
    return (
        <div key={id} data-metric={id} className={`glass-panel p-5 rounded-xl border border-slate-800 transition-all ${tone.hover}`}>
            <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">{label}</span>
                <div className={`p-2 rounded-lg ${tone.chip}`}>
                    <Icon className="w-5 h-5" />
                </div>
            </div>
            <div data-metric-value={id} className="text-2xl font-bold text-white mt-2">{value}</div>
            <div className={`text-xs mt-1 ${tone.caption}`}>{caption}</div>
        </div>
    );
}

/** Shortcut to another surface. Every one of them is a real `<button>` with an
 *  indigo focus ring, since the base `:focus-visible` outline is opted out of. */
function renderNavigateButton({ tab, onNavigateTab, label, children }) {
    return (
        <button
            type="button"
            data-navigate={tab}
            aria-label={label}
            onClick={() => onNavigateTab && onNavigateTab(tab)}
            className={`text-xs text-indigo-300 hover:text-indigo-200 font-medium cursor-pointer rounded-md px-1.5 py-1 ${FOCUS_RING}`}
        >
            {children}
        </button>
    );
}

/* ------------------------------------------------------------------ *
 * Surface
 * ------------------------------------------------------------------ */

export default function OverviewTab({ stories, epics, sprints, invariants, logs, onNavigateTab }) {
    const {
        activeSprint,
        totalStories,
        doneStories,
        inProgressStories,
        readyForDevStories,
        backlogStories,
        epicCount,
        invariantCount,
        completionPercentage,
        epicProgress,
    } = computeOverviewMetrics({ stories, epics, sprints, invariants });

    const statusData = [
        { name: 'Completed', value: doneStories, color: STATUS_COLORS.DONE },
        { name: 'In Progress', value: inProgressStories, color: STATUS_COLORS.IN_PROGRESS },
        { name: 'Ready for Dev', value: readyForDevStories, color: STATUS_COLORS.READY_FOR_DEV },
        { name: 'Backlog', value: backlogStories, color: STATUS_COLORS.BACKLOG },
    ];

    const statusAlt =
        `Story status distribution: ${doneStories} completed, ${inProgressStories} in progress, ` +
        `${readyForDevStories} ready for dev, ${backlogStories} in backlog, out of ${totalStories} stories.`;
    const velocityAlt =
        `Epic velocity: completed versus remaining stories across ${epicCount} ` +
        `${epicCount === 1 ? 'epic' : 'epics'}.`;

    const recentLogs = (Array.isArray(logs) ? logs.filter(Boolean) : []).slice(0, MAX_ACTIVITY_ITEMS);

    return (
        <div className="space-y-6">
            {/* Active sprint banner (AC #2) */}
            <section
                aria-labelledby="overview-sprint-heading"
                className="glass-panel rounded-2xl p-6 relative overflow-hidden bg-gradient-to-r from-indigo-950/40 via-slate-900/60 to-purple-950/30 border border-indigo-500/20"
            >
                <div aria-hidden="true" className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
                    <Database className="w-64 h-64 text-indigo-300" />
                </div>
                <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <div className="flex items-center space-x-2 text-indigo-300 text-xs font-semibold uppercase tracking-wider mb-1">
                            <Sparkles className="w-4 h-4 text-purple-300" />
                            <span>Active Sprint • {activeSprint?.name || 'No active sprint'}</span>
                        </div>
                        <h1 id="overview-sprint-heading" className="text-2xl font-bold text-white tracking-tight">
                            {activeSprint?.goal || 'MyVibe Framework Development'}
                        </h1>
                        <p className="text-sm text-slate-400 mt-1 max-w-2xl">
                            Local SQL Database engine actively tracking all BMAD epics, user stories, and AI persona executions in <code className="text-indigo-300 font-mono">.vibe/project.db</code>.
                        </p>
                    </div>
                    <div className="flex items-center space-x-4 bg-obsidian/60 p-4 rounded-xl border border-slate-800">
                        <div>
                            <div className="text-xs text-slate-400">Sprint Progress</div>
                            <div className="text-2xl font-black text-indigo-300">{completionPercentage}%</div>
                        </div>
                        {renderProgressBar({
                            kind: 'sprint',
                            label: `Sprint completion: ${completionPercentage} percent`,
                            percentage: completionPercentage,
                            track: 'w-24 bg-slate-800 h-2.5 rounded-full overflow-hidden',
                            fill: 'bg-gradient-to-r from-indigo-500 to-purple-500 h-full rounded-full transition-all duration-500',
                        })}
                    </div>
                </div>
            </section>

            {/* Metric card grid (AC #3) */}
            <section aria-label="Key project metrics">
                <div data-grid="metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {renderMetricCard({
                        id: 'total-stories',
                        label: 'Total Stories',
                        value: totalStories,
                        caption: `${epicCount} Epics active`,
                        icon: Layers,
                        accent: 'indigo',
                    })}
                    {renderMetricCard({
                        id: 'completed-stories',
                        label: 'Completed Stories',
                        value: doneStories,
                        caption: `${completionPercentage}% sprint completed`,
                        icon: CheckCircle2,
                        accent: 'emerald',
                    })}
                    {renderMetricCard({
                        id: 'in-progress',
                        label: 'In Progress',
                        value: inProgressStories,
                        caption: 'Assigned to AI personas',
                        icon: PlayCircle,
                        accent: 'amber',
                    })}
                    {renderMetricCard({
                        id: 'invariants',
                        label: 'Architecture Invariants',
                        value: invariantCount,
                        caption: 'Enforced by @winston',
                        icon: ShieldCheck,
                        accent: 'purple',
                    })}
                </div>
            </section>

            {/* Charts + epics + persona feed */}
            <div data-grid="content" className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 space-y-6">
                    <div data-grid="charts" className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Story status distribution (AC #4) */}
                        <section aria-labelledby="overview-status-heading" className="glass-panel p-6 rounded-xl border border-slate-800">
                            <div className="flex items-start justify-between gap-2 mb-4">
                                <div>
                                    <h2 id="overview-status-heading" className="font-semibold text-lg text-white">Story Status Distribution</h2>
                                    <p className="text-xs text-slate-400">Real-time status breakdown from SQLite database</p>
                                </div>
                                {renderNavigateButton({
                                    tab: 'kanban',
                                    onNavigateTab,
                                    label: 'View Kanban Board',
                                    children: <>View Kanban Board &rarr;</>,
                                })}
                            </div>
                            {/* `role="img"` + the alt text: ResponsiveContainer emits an SVG with
                                no accessible content of its own, and the legend below repeats the
                                same numbers as text. */}
                            <div data-chart="story-status" role="img" aria-label={statusAlt} className="h-56">
                                <ResponsiveContainer width="100%" height="100%">
                                    <PieChart>
                                        <Pie
                                            data={statusData}
                                            cx="50%"
                                            cy="50%"
                                            innerRadius={52}
                                            outerRadius={76}
                                            paddingAngle={5}
                                            dataKey="value"
                                            nameKey="name"
                                            stroke="none"
                                        >
                                            {statusData.map((entry) => (
                                                <Cell key={entry.name} fill={entry.color} />
                                            ))}
                                        </Pie>
                                        <Tooltip contentStyle={TOOLTIP_STYLE} itemStyle={{ color: CHART_INK }} cursor={{ fill: 'transparent' }} />
                                    </PieChart>
                                </ResponsiveContainer>
                            </div>
                            <ul className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 pt-3 border-t border-slate-800">
                                {statusData.map((d) => (
                                    <li key={d.name} className="flex items-center space-x-2 text-xs">
                                        <span aria-hidden="true" className="w-3 h-3 rounded-full" style={{ backgroundColor: d.color }} />
                                        <span className="text-slate-300 font-medium">{d.name}:</span>
                                        <span className="text-white font-bold">{d.value}</span>
                                    </li>
                                ))}
                            </ul>
                        </section>

                        {/* Epic velocity (AC #1) */}
                        <section aria-labelledby="overview-velocity-heading" className="glass-panel p-6 rounded-xl border border-slate-800">
                            <div className="flex items-start justify-between gap-2 mb-4">
                                <div>
                                    <h2 id="overview-velocity-heading" className="font-semibold text-lg text-white">Epic Velocity</h2>
                                    <p className="text-xs text-slate-400">Completed vs remaining stories per epic</p>
                                </div>
                                <TrendingUp className="w-5 h-5 text-indigo-300 shrink-0" />
                            </div>
                            <div data-chart="epic-velocity" role="img" aria-label={velocityAlt} className="h-56">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={epicProgress} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
                                        <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} vertical={false} />
                                        <XAxis dataKey="key" tick={{ fill: CHART_AXIS, fontSize: 10 }} tickLine={false} axisLine={{ stroke: CHART_GRID }} />
                                        <YAxis allowDecimals={false} tick={{ fill: CHART_AXIS, fontSize: 10 }} tickLine={false} axisLine={{ stroke: CHART_GRID }} />
                                        <Tooltip contentStyle={TOOLTIP_STYLE} itemStyle={{ color: CHART_INK }} cursor={{ fill: 'rgba(99, 102, 241, 0.08)' }} />
                                        <Bar dataKey="done" name="Completed" stackId="epic" fill={STATUS_COLORS.DONE} radius={[0, 0, 0, 0]} />
                                        <Bar dataKey="remaining" name="Remaining" stackId="epic" fill={STATUS_COLORS.BACKLOG} radius={[4, 4, 0, 0]} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                            <div className="flex items-center justify-center gap-5 pt-3 border-t border-slate-800 text-xs">
                                <span className="flex items-center space-x-2">
                                    <span aria-hidden="true" className="w-3 h-3 rounded-full" style={{ backgroundColor: STATUS_COLORS.DONE }} />
                                    <span className="text-slate-300 font-medium">Completed</span>
                                </span>
                                <span className="flex items-center space-x-2">
                                    <span aria-hidden="true" className="w-3 h-3 rounded-full" style={{ backgroundColor: STATUS_COLORS.BACKLOG }} />
                                    <span className="text-slate-300 font-medium">Remaining</span>
                                </span>
                            </div>
                        </section>
                    </div>

                    {/* Active epics (AC #5) */}
                    <section aria-labelledby="overview-epics-heading" className="glass-panel p-6 rounded-xl border border-slate-800 space-y-4">
                        <div className="flex items-center justify-between">
                            <h2 id="overview-epics-heading" className="font-semibold text-lg text-white">Active Epics</h2>
                            {renderNavigateButton({
                                tab: 'epics',
                                onNavigateTab,
                                label: 'Manage Epics',
                                children: <>Manage Epics &rarr;</>,
                            })}
                        </div>
                        {epicProgress.length === 0 ? (
                            <p className="text-sm text-slate-400">No epics yet — create one from the Epics &amp; Stories surface.</p>
                        ) : (
                            <ul className="space-y-3">
                                {epicProgress.map((epic) => (
                                    <li key={epic.id} className="p-4 rounded-xl bg-slate-900/60 border border-slate-800/80">
                                        <div className="flex items-center justify-between gap-2 mb-2">
                                            <div className="flex items-center space-x-2 min-w-0">
                                                <span className="px-2 py-0.5 text-xs font-mono font-bold bg-indigo-500/10 text-indigo-300 rounded shrink-0">
                                                    {epic.key}
                                                </span>
                                                <span className="font-medium text-slate-200 text-sm truncate">{epic.title}</span>
                                            </div>
                                            <span className="text-xs text-slate-400 font-medium shrink-0">
                                                {epic.done}/{epic.total} Stories ({epic.percentage}%)
                                            </span>
                                        </div>
                                        {renderProgressBar({
                                            kind: 'epic',
                                            label: `${epic.key} completion: ${epic.percentage} percent`,
                                            percentage: epic.percentage,
                                            track: 'w-full bg-slate-800 h-1.5 rounded-full overflow-hidden',
                                            fill: 'bg-indigo-500 h-full rounded-full transition-all duration-500',
                                        })}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                </div>

                {/* Persona activity feed (AC #6) */}
                <section aria-labelledby="overview-activity-heading" className="glass-panel p-6 rounded-xl border border-slate-800 h-fit">
                    <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center space-x-2">
                            <History className="w-5 h-5 text-indigo-300" />
                            <h2 id="overview-activity-heading" className="font-semibold text-lg text-white">Persona Activity Feed</h2>
                        </div>
                        {renderNavigateButton({
                            tab: 'logs',
                            onNavigateTab,
                            label: 'All Logs',
                            children: 'All Logs',
                        })}
                    </div>
                    {recentLogs.length === 0 ? (
                        <p className="text-sm text-slate-400">No persona activity recorded yet.</p>
                    ) : (
                        <ul className="space-y-3 max-h-[450px] overflow-y-auto pr-1">
                            {recentLogs.map((log, index) => {
                                const persona = resolvePersona(log.persona_name);
                                const time = formatTimestamp(log.timestamp);
                                return (
                                    <li
                                        key={log.id || `${persona.handle}-${index}`}
                                        data-log-entry={persona.handle}
                                        className="p-3 rounded-lg bg-slate-900/80 border border-slate-800 text-xs space-y-1"
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            {/* The badge colour is the only *visual* carrier of the
                                                persona's role, so the role is also stated as text for
                                                assistive tech (WCAG 1.4.1, use of colour). */}
                                            <span
                                                title={persona.role}
                                                className={`px-2 py-0.5 rounded font-mono font-semibold text-[10px] border ${persona.color}`}
                                            >
                                                {persona.handle}
                                                <span className="sr-only"> — {persona.role}</span>
                                            </span>
                                            {time.iso ? (
                                                <time dateTime={time.iso} className="text-[10px] text-slate-400 shrink-0">{time.label}</time>
                                            ) : (
                                                <span className="text-[10px] text-slate-400 shrink-0">{time.label}</span>
                                            )}
                                        </div>
                                        <p className="text-slate-300 font-medium">{log.summary || 'No summary recorded'}</p>
                                        {log.sql_statements_executed && (
                                            <code className="block p-1.5 rounded bg-obsidian text-indigo-300 text-[10px] truncate font-mono">
                                                {log.sql_statements_executed}
                                            </code>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </section>
            </div>
        </div>
    );
}
