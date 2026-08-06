/**
 * Story 3.2 — project & sprint metrics overview surface.
 *
 * Same zero-dependency harness as `test/dashboard-shell.test.js`: the repo has
 * no jsdom / testing-library / vitest and must not gain any, so the real
 * `OverviewTab.jsx` is loaded through the already-installed Vite runtime
 * (`vite.runnerImport`) and rendered with `react-dom/server`.
 *
 * `OverviewTab` is deliberately hook-free, which lets these tests call it as a
 * plain function and both walk the returned element tree and fire the real
 * `onClick` closures.
 *
 * Two rendering facts shape how the chart assertions are written:
 *
 *   1. `ResponsiveContainer` measures its parent, and there is no layout under
 *      `renderToStaticMarkup`, so it server-renders as a 0x0 container and the
 *      chart internals never appear in the markup. Its own wrapper class
 *      (`recharts-responsive-container`) DOES render, so "the container is
 *      mounted" is asserted from markup while everything inside it is asserted
 *      against the element tree.
 *   2. `ResponsiveContainer`, `PieChart` and `BarChart` are anonymous
 *      `forwardRef` objects — they carry no name or displayName — so they
 *      cannot be identified by type. The charts are therefore anchored by the
 *      `data-chart` attribute on their wrapper and by their NAMED recharts
 *      children (`Pie`, `Cell`, `Bar`, `XAxis`, `YAxis`, `Tooltip`), which is a
 *      stronger assertion anyway: it proves the data actually reached the marks.
 *
 * If the Vite runtime is unavailable this suite FAILS rather than silently
 * degrading. A small number of *supplementary* assertions are plain source
 * greps, each tagged `SUPPLEMENTARY:` at its site; they are refactor guards on
 * things that render identically whether or not they are still there.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const ROOT = path.join(__dirname, '..');
const OVERVIEW_SRC = path.join(ROOT, 'src', 'components', 'OverviewTab.jsx');
const APP_SRC = path.join(ROOT, 'src', 'App.jsx');

// The first runnerImport spins up a Vite module runner; give tests room.
const RUNTIME_TIMEOUT = 120000;

const read = (p) => fs.readFileSync(p, 'utf-8');

function countMatches(haystack, pattern) {
    return (haystack.match(pattern) || []).length;
}

/* ------------------------------------------------------------------ *
 * Vite runtime loading
 * ------------------------------------------------------------------ */

// Vite module ids are absolute POSIX-style paths. On Windows `path.resolve`
// yields `D:\...`, which becomes `/D:/...`; on POSIX it already starts with a
// slash and must not be doubled.
function moduleId(absPath) {
    const posix = path.resolve(absPath).replace(/\\/g, '/');
    return posix.startsWith('/') ? posix : '/' + posix;
}

let runtimePromise = null;

function loadRuntime() {
    if (!runtimePromise) {
        runtimePromise = (async () => {
            const vite = await import('vite');
            if (typeof vite.runnerImport !== 'function') {
                throw new Error(
                    'vite.runnerImport is unavailable — the overview surface suite cannot render real ' +
                    'components. Fix the toolchain; do not downgrade these assertions to source-regex checks.'
                );
            }
            const loaded = await vite.runnerImport(moduleId(OVERVIEW_SRC));
            const mod = loaded.module;
            if (typeof mod.default !== 'function') {
                throw new Error('OverviewTab.jsx did not export a default component.');
            }
            for (const name of ['computeOverviewMetrics', 'resolvePersona', 'formatTimestamp', 'toPercentage']) {
                if (typeof mod[name] !== 'function') {
                    throw new Error(`OverviewTab.jsx must export the pure helper ${name}()`);
                }
            }
            return {
                OverviewTab: mod.default,
                computeOverviewMetrics: mod.computeOverviewMetrics,
                resolvePersona: mod.resolvePersona,
                formatTimestamp: mod.formatTimestamp,
                toPercentage: mod.toPercentage,
                STATUS_COLORS: mod.STATUS_COLORS,
                CHART_HEX: mod.CHART_HEX,
                PERSONAS: mod.PERSONAS,
                MAX_ACTIVITY_ITEMS: mod.MAX_ACTIVITY_ITEMS,
            };
        })();
    }
    return runtimePromise;
}

/* ------------------------------------------------------------------ *
 * Fixtures
 * ------------------------------------------------------------------ */

const EPICS = [
    { id: 'e1', epic_key: 'EPIC-0001', title: 'Context Engine' },
    { id: 'e2', epic_key: 'EPIC-0002', title: 'REST Surface' },
    { id: 'e3', epic_key: 'EPIC-0003', title: 'Empty Epic' },
];

// e1: 2 done / 1 in progress / 1 backlog   e2: 1 done / 1 in review   e3: none
//
// s7 carries no epic on purpose: the READY_FOR_DEV row is here to hold the
// status buckets to account, and hanging it off an epic would move the epic
// ratios too and blur which assertion is measuring what. Every bucket in
// computeOverviewMetrics is an exact-equality allow-list, so a status counted by
// none of them makes the pie slices silently stop summing to Total Stories —
// which is exactly what a fifth status did before it had a bucket of its own.
const STORIES = [
    { id: 's1', epic_id: 'e1', status: 'DONE', title: 'A' },
    { id: 's2', epic_id: 'e1', status: 'DONE', title: 'B' },
    { id: 's3', epic_id: 'e1', status: 'IN_PROGRESS', title: 'C' },
    { id: 's4', epic_id: 'e1', status: 'BACKLOG', title: 'D' },
    { id: 's5', epic_id: 'e2', status: 'DONE', title: 'E' },
    { id: 's6', epic_id: 'e2', status: 'IN_REVIEW', title: 'F' },
    { id: 's7', status: 'READY_FOR_DEV', title: 'G' },
];

const SPRINTS = [
    { id: 'sp0', name: 'Sprint 0', goal: 'Bootstrap', status: 'COMPLETED' },
    { id: 'sp1', name: 'Sprint 1', goal: 'Ship the dashboard', status: 'ACTIVE' },
];

const INVARIANTS = [{ id: 'i1' }, { id: 'i2' }, { id: 'i3' }];

const LOGS = [
    { id: 'l1', persona_name: 'winston', summary: 'Recorded invariant AD-5', sql_statements_executed: 'INSERT INTO invariants VALUES (...)', timestamp: '2026-08-05T10:15:00.000Z' },
    { id: 'l2', persona_name: 'amelia', summary: 'Implemented story 3.2', sql_statements_executed: 'UPDATE stories SET status = ?', timestamp: '2026-08-05T10:20:00.000Z' },
    { id: 'l3', persona_name: 'mary', summary: 'Drafted the brief', sql_statements_executed: null, timestamp: '2026-08-05T10:25:00.000Z' },
    { id: 'l4', persona_name: 'john', summary: 'Sliced the PRD', sql_statements_executed: 'SELECT * FROM epics', timestamp: '2026-08-05T10:30:00.000Z' },
    { id: 'l5', persona_name: 'paige', summary: 'Indexed the docs', sql_statements_executed: 'SELECT 1', timestamp: '2026-08-05T10:35:00.000Z' },
    { id: 'l6', persona_name: 'winston', summary: 'Reviewed the spine', sql_statements_executed: 'SELECT 2', timestamp: '2026-08-05T10:40:00.000Z' },
    { id: 'l7', persona_name: 'amelia', summary: 'Seventh entry — must be trimmed', sql_statements_executed: 'SELECT 3', timestamp: '2026-08-05T10:45:00.000Z' },
    { id: 'l8', persona_name: 'nobody', summary: 'Eighth entry — must be trimmed', sql_statements_executed: 'SELECT 4', timestamp: '2026-08-05T10:50:00.000Z' },
];

function overviewProps(overrides = {}) {
    return Object.assign(
        {
            stories: STORIES,
            epics: EPICS,
            sprints: SPRINTS,
            invariants: INVARIANTS,
            logs: LOGS,
            onNavigateTab: () => { },
        },
        overrides
    );
}

function renderOverview(overrides) {
    return loadRuntime().then(({ OverviewTab }) =>
        renderToStaticMarkup(React.createElement(OverviewTab, overviewProps(overrides)))
    );
}

/** Walk the element tree returned by invoking the hook-free OverviewTab. */
function collectElements(node, out = []) {
    if (node === null || node === undefined || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') {
        return out;
    }
    if (Array.isArray(node)) {
        node.forEach((child) => collectElements(child, out));
        return out;
    }
    if (node.props) {
        out.push(node);
        collectElements(node.props.children, out);
    }
    return out;
}

function overviewTree(overrides) {
    return loadRuntime().then(({ OverviewTab }) => collectElements(OverviewTab(overviewProps(overrides))));
}

/** Recharts leaf components are plain named functions; the chart containers are
 *  anonymous forwardRefs. Only the named ones are addressable this way. */
function typeName(el) {
    const t = el.type;
    if (typeof t === 'string') return t;
    if (typeof t === 'function') return t.displayName || t.name || '';
    return (t && (t.displayName || t.render?.name)) || '';
}

const byName = (elements, name) => elements.filter((el) => typeName(el) === name);

/** The subtree under the wrapper carrying `data-chart="<id>"`. */
function chartSubtree(elements, id) {
    const host = elements.find((el) => el.props && el.props['data-chart'] === id);
    assert.ok(host, `no element carries data-chart="${id}"`);
    return collectElements(host);
}

/* ------------------------------------------------------------------ *
 * Contrast maths (WCAG 2.x relative luminance) — mirrors the shell suite
 * ------------------------------------------------------------------ */

const OBSIDIAN = '#090d16';
const AAA_FLOOR = 7;
const NON_TEXT_FLOOR = 3; // WCAG 1.4.11 for graphical objects such as chart marks

function channel(c) {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function luminance(hex) {
    const h = hex.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(fg, bg) {
    const a = luminance(fg);
    const b = luminance(bg);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// Every colour token that may legitimately appear as a `text-*` utility on this
// surface. An unknown token is a HARD FAILURE, not a skip.
const PALETTE = {
    'white': '#ffffff',
    'ink': '#f1f5f9',
    'obsidian': '#090d16',
    'primary': '#6366f1',
    'accent': '#a855f7',
    'highlight': '#06b6d4',
    'slate-100': '#f1f5f9',
    'slate-200': '#e2e8f0',
    'slate-300': '#cbd5e1',
    'slate-400': '#94a3b8',
    'slate-500': '#64748b',
    'slate-600': '#475569',
    'slate-800': '#1e293b',
    'slate-900': '#0f172a',
    'slate-950': '#020617',
    'indigo-200': '#c7d2fe',
    'indigo-300': '#a5b4fc',
    'indigo-400': '#818cf8',
    'indigo-500': '#6366f1',
    'purple-300': '#d8b4fe',
    'purple-400': '#c084fc',
    'cyan-300': '#67e8f9',
    'cyan-400': '#22d3ee',
    'emerald-300': '#6ee7b7',
    'emerald-400': '#34d399',
    'amber-300': '#fcd34d',
    'amber-400': '#fbbf24',
    'red-300': '#fca5a5',
    'red-400': '#f87171',
};

const NON_COLOR_TEXT_UTILITIES = new Set([
    'xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl',
    'left', 'center', 'right', 'justify', 'start', 'end',
    'wrap', 'nowrap', 'balance', 'pretty', 'ellipsis', 'clip',
    'transparent', 'current', 'inherit',
]);

// `(?<![\w-])` stops `bg-clip-text` and friends from matching.
const TEXT_UTILITY_RE = /(?<![\w-])text-([a-z0-9]+(?:-\d{2,3})?)(?![\w-])/g;

function collectTextUtilities(source) {
    const found = new Set();
    let m;
    TEXT_UTILITY_RE.lastIndex = 0;
    while ((m = TEXT_UTILITY_RE.exec(source)) !== null) found.add(m[1]);
    return found;
}

/* ================================================================== *
 * 1. Runtime availability and module surface
 * ================================================================== */

describe('overview surface :: test runtime', () => {
    test('vite.runnerImport renders the real OverviewTab module', { timeout: RUNTIME_TIMEOUT }, async () => {
        const vite = await import('vite');
        assert.strictEqual(
            typeof vite.runnerImport,
            'function',
            'vite.runnerImport must exist; this suite is not allowed to fall back to source-regex mode'
        );
        const { OverviewTab } = await loadRuntime();
        assert.strictEqual(typeof OverviewTab, 'function');
        const html = await renderOverview();
        assert.ok(html.startsWith('<div'), 'OverviewTab must server-render real markup');
        assert.ok(html.includes('<svg'), 'Lucide icons must actually render (runtime, not regex)');
    });

    // SUPPLEMENTARY: source grep. Guards the precondition that lets this suite
    // invoke OverviewTab as a plain function; hooks cannot be seen in markup.
    test('OverviewTab uses no React hooks (the suite invokes it directly)', () => {
        assert.strictEqual(
            countMatches(read(OVERVIEW_SRC), /\buse(State|Effect|Ref|Memo|Callback|Reducer|Context|Id)\s*\(/g),
            0,
            'OverviewTab must stay hook-free: the metric maths belongs in the exported pure helpers'
        );
    });
});

/* ================================================================== *
 * 2. Metric maths — AC #2, #3, #5
 * ================================================================== */

describe('overview surface :: metric calculations', () => {
    test('toPercentage never yields NaN, Infinity or an out-of-range bar width', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { toPercentage } = await loadRuntime();
        assert.strictEqual(toPercentage(0, 0), 0, '0/0 must be 0%, not NaN');
        assert.strictEqual(toPercentage(3, 0), 0, 'a zero denominator must not produce Infinity');
        assert.strictEqual(toPercentage(1, 3), 33);
        assert.strictEqual(toPercentage(2, 3), 67);
        assert.strictEqual(toPercentage(4, 4), 100);
        assert.strictEqual(toPercentage(5, 4), 100, 'the bar width must stay clamped at 100%');
        assert.strictEqual(toPercentage(-1, 4), 0, 'the bar width must stay clamped at 0%');
        for (const bad of [undefined, null, NaN, 'x', {}]) {
            assert.strictEqual(toPercentage(bad, 4), 0, `toPercentage(${String(bad)}, 4) must be 0`);
            assert.strictEqual(toPercentage(1, bad), 0, `toPercentage(1, ${String(bad)}) must be 0`);
        }
    });

    test('computes every headline metric from the fixture', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { computeOverviewMetrics } = await loadRuntime();
        const m = computeOverviewMetrics(overviewProps());
        assert.strictEqual(m.totalStories, 7);
        assert.strictEqual(m.doneStories, 3);
        assert.strictEqual(m.inProgressStories, 2, 'IN_PROGRESS and IN_REVIEW both count as in progress');
        assert.strictEqual(m.readyForDevStories, 1, 'READY_FOR_DEV needs a bucket of its own, not a silent drop');
        assert.strictEqual(m.backlogStories, 1);
        assert.strictEqual(m.epicCount, 3);
        assert.strictEqual(m.invariantCount, 3);
        assert.strictEqual(m.completionPercentage, 43);
    });

    test('every story is counted by exactly one status bucket', { timeout: RUNTIME_TIMEOUT }, async () => {
        // The buckets are exact-equality allow-lists, so a status nobody added a
        // bucket for is counted nowhere and the pie stops summing to the total.
        // Asserting the identity rather than the four numbers is what makes this
        // fail the day a sixth status is stored without a bucket.
        const { computeOverviewMetrics } = await loadRuntime();
        const m = computeOverviewMetrics(overviewProps());
        assert.strictEqual(
            m.doneStories + m.inProgressStories + m.readyForDevStories + m.backlogStories,
            m.totalStories,
            'the status buckets must account for every story row'
        );
    });

    test('rows the boot repair deliberately leaves alone are still counted', { timeout: RUNTIME_TIMEOUT }, async () => {
        // The identity above is vacuous while every fixture row is canonical.
        // These four are not hypothetical: server/db.js leaves an unrecognised
        // status exactly where the operator wrote it and leaves NULL/blank alone,
        // and /api/sql and vibe_execute_sql can write a drifted spelling between
        // boots. KanbanTab renders all four (unknown and null in Backlog, the
        // drifted pair in their real lanes), so a bucket that skips them is the
        // Overview and the board disagreeing about the same database.
        const { computeOverviewMetrics } = await loadRuntime();
        const stories = [
            { id: 'u1', status: 'WEIRD', title: 'unresolvable' },
            { id: 'u2', status: null, title: 'never set' },
            { id: 'u3', status: 'ready-for-dev', title: 'drifted separator' },
            { id: 'u4', status: 'COMPLETED', title: 'drifted alias' },
        ];
        const m = computeOverviewMetrics({ stories, epics: [], sprints: [], invariants: [] });

        assert.strictEqual(m.totalStories, 4);
        assert.strictEqual(
            m.doneStories + m.inProgressStories + m.readyForDevStories + m.backlogStories,
            4,
            'the pie must sum to Total Stories even when a row holds a status no bucket names'
        );
        assert.strictEqual(m.backlogStories, 2, 'an unresolvable and a null status both render in Backlog');
        assert.strictEqual(m.readyForDevStories, 1, "'ready-for-dev' is the Ready for Dev lane, not a fifth silent bucket");
        assert.strictEqual(m.doneStories, 1, "the 'COMPLETED' alias counts as done");
    });

    test('the active sprint wins over sprint order, and falls back to sprints[0]', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { computeOverviewMetrics } = await loadRuntime();
        assert.strictEqual(computeOverviewMetrics(overviewProps()).activeSprint.id, 'sp1');

        const noActive = computeOverviewMetrics(overviewProps({
            sprints: [{ id: 'sp0', name: 'Sprint 0', status: 'COMPLETED' }, { id: 'spX', name: 'Sprint X' }],
        }));
        assert.strictEqual(noActive.activeSprint.id, 'sp0', 'with no ACTIVE sprint the first one is used');

        const none = computeOverviewMetrics(overviewProps({ sprints: [] }));
        assert.strictEqual(none.activeSprint, null, 'an empty sprint list must yield null, not undefined-dereferencing');
    });

    test('zero stories produce 0%, not NaN and not a phantom story', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { computeOverviewMetrics } = await loadRuntime();
        const m = computeOverviewMetrics(overviewProps({ stories: [] }));
        assert.strictEqual(m.totalStories, 0, 'an empty backlog must report 0 stories, never a `|| 1` placeholder');
        assert.strictEqual(m.doneStories, 0);
        assert.strictEqual(m.completionPercentage, 0);
        assert.ok(Number.isFinite(m.completionPercentage));
    });

    test('missing, null and malformed inputs never throw', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { computeOverviewMetrics } = await loadRuntime();
        for (const input of [undefined, {}, { stories: null, epics: null, sprints: null, invariants: null }, { stories: 'nope', epics: 7, sprints: {}, invariants: false }]) {
            const m = computeOverviewMetrics(input);
            assert.strictEqual(m.totalStories, 0);
            assert.strictEqual(m.epicCount, 0);
            assert.strictEqual(m.invariantCount, 0);
            assert.strictEqual(m.completionPercentage, 0);
            assert.strictEqual(m.activeSprint, null);
            assert.deepStrictEqual(m.epicProgress, []);
        }
        const withHoles = computeOverviewMetrics({ stories: [null, { status: 'DONE' }, undefined], epics: [null, EPICS[0]], sprints: [null], invariants: [null, {}] });
        assert.strictEqual(withHoles.totalStories, 1, 'null rows must be dropped, not counted');
        assert.strictEqual(withHoles.epicCount, 1);
        assert.strictEqual(withHoles.invariantCount, 1);
    });

    test('epic progress is per-epic and safe for epics with no stories', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { computeOverviewMetrics } = await loadRuntime();
        const { epicProgress } = computeOverviewMetrics(overviewProps());
        assert.strictEqual(epicProgress.length, 3);

        assert.deepStrictEqual(
            epicProgress.map((e) => [e.key, e.done, e.total, e.percentage]),
            [
                ['EPIC-0001', 2, 4, 50],
                ['EPIC-0002', 1, 2, 50],
                ['EPIC-0003', 0, 0, 0],
            ]
        );
        epicProgress.forEach((e) => assert.ok(Number.isFinite(e.percentage), `${e.key} produced ${e.percentage}`));
    });

    test('an epic with no id does not absorb every unassigned story', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { computeOverviewMetrics } = await loadRuntime();
        const { epicProgress } = computeOverviewMetrics({
            epics: [{ epic_key: 'EPIC-ORPHAN', title: 'No id' }],
            stories: [{ id: 'x1', status: 'DONE' }, { id: 'x2', epic_id: undefined, status: 'BACKLOG' }],
        });
        assert.strictEqual(epicProgress[0].total, 0, 'undefined === undefined must not be treated as a match');
    });
});

/* ================================================================== *
 * 3. Sprint banner — AC #2
 * ================================================================== */

describe('overview surface :: active sprint banner', () => {
    test('renders the active sprint name, goal and completion percentage', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOverview();
        assert.ok(html.includes('Sprint 1'), 'the active sprint name must be displayed');
        assert.ok(html.includes('Ship the dashboard'), 'the active sprint goal must be displayed');
        assert.ok(html.includes('43%'), 'the calculated completion percentage must be displayed');
        assert.ok(!html.includes('Sprint 0'), 'the completed sprint must not win over the ACTIVE one');
    });

    test('the sprint progress bar is an indigo-to-purple gradient sized by the percentage', { timeout: RUNTIME_TIMEOUT }, async () => {
        const elements = await overviewTree();
        const bar = elements.find((el) => el.props && el.props['data-progress'] === 'sprint');
        assert.ok(bar, 'the sprint progress bar must be addressable as data-progress="sprint"');
        assert.match(bar.props.className, /from-indigo-500/, 'AC #2 requires an indigo-to-purple gradient');
        assert.match(bar.props.className, /to-purple-500/);
        assert.strictEqual(bar.props.style.width, '43%');
    });

    test('the progress bar exposes progressbar semantics to assistive tech', { timeout: RUNTIME_TIMEOUT }, async () => {
        const elements = await overviewTree();
        const bars = elements.filter((el) => el.props && el.props.role === 'progressbar');
        assert.ok(bars.length >= 3, `expected the sprint bar plus one per epic, found ${bars.length}`);
        bars.forEach((b) => {
            assert.strictEqual(b.props['aria-valuemin'], 0);
            assert.strictEqual(b.props['aria-valuemax'], 100);
            assert.ok(Number.isFinite(b.props['aria-valuenow']), 'aria-valuenow must be a real number');
            assert.ok(b.props['aria-valuenow'] >= 0 && b.props['aria-valuenow'] <= 100);
            assert.ok(b.props['aria-label'], 'every progressbar needs an accessible name');
        });
    });

    test('an empty database still renders the banner without NaN or a crash', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOverview({ stories: [], epics: [], sprints: [], invariants: [], logs: [] });
        assert.ok(!/NaN/.test(html), 'no NaN may reach the DOM');
        assert.ok(!/undefined/.test(html), 'no undefined may reach the DOM');
        assert.ok(html.includes('0%'));
    });

    test('rendering never throws for undefined props', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { OverviewTab } = await loadRuntime();
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(OverviewTab, {})));
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(OverviewTab, {
            stories: null, epics: null, sprints: null, invariants: null, logs: null,
        })));
    });
});

/* ================================================================== *
 * 4. Metric card grid — AC #3
 * ================================================================== */

describe('overview surface :: metric card grid', () => {
    test('renders the four contracted cards with their values and captions', { timeout: RUNTIME_TIMEOUT }, async () => {
        const elements = await overviewTree();
        const cards = elements.filter((el) => el.props && el.props['data-metric']);
        assert.deepStrictEqual(
            cards.map((c) => c.props['data-metric']),
            ['total-stories', 'completed-stories', 'in-progress', 'invariants'],
            'AC #3 contracts exactly these four metric cards, in this order'
        );

        const html = await renderOverview();
        for (const label of ['Total Stories', 'Completed Stories', 'In Progress', 'Architecture Invariants']) {
            assert.ok(html.includes(label), `missing metric card "${label}"`);
        }
        assert.ok(/3 Epics active/.test(html), 'Total Stories must caption the active epic count');
        assert.ok(/43% sprint completed/.test(html), 'Completed Stories must caption the completion percentage');
        assert.ok(/Assigned to AI personas/.test(html), 'In Progress must name the persona assignment');
        assert.ok(/Enforced by @winston/.test(html), 'AC #3 requires the @winston enforcement caption');
    });

    test('card values come from the metrics, not from a padded denominator', { timeout: RUNTIME_TIMEOUT }, async () => {
        const valuesFor = async (overrides) => {
            const elements = await overviewTree(overrides);
            return Object.fromEntries(
                elements
                    .filter((el) => el.props && el.props['data-metric-value'])
                    .map((el) => [el.props['data-metric-value'], el.props.children])
            );
        };

        assert.deepStrictEqual(await valuesFor(), {
            'total-stories': 7,
            'completed-stories': 3,
            'in-progress': 2,
            'invariants': 3,
        });

        assert.deepStrictEqual(
            await valuesFor({ stories: [], invariants: [] }),
            { 'total-stories': 0, 'completed-stories': 0, 'in-progress': 0, 'invariants': 0 },
            'an empty backlog must show 0 total stories, not the 1 that `stories.length || 1` produced'
        );
    });

    test('the grid adapts from mobile to desktop', { timeout: RUNTIME_TIMEOUT }, async () => {
        const elements = await overviewTree();
        const grid = elements.find((el) => el.props && el.props['data-grid'] === 'metrics');
        assert.ok(grid, 'the metric grid must be addressable as data-grid="metrics"');
        assert.match(grid.props.className, /\bgrid-cols-1\b/, 'NFR-5: one column on mobile');
        assert.match(grid.props.className, /\bsm:grid-cols-2\b/);
        assert.match(grid.props.className, /\blg:grid-cols-4\b/);
    });
});

/* ================================================================== *
 * 5. Recharts visualisations — AC #1, #4
 * ================================================================== */

describe('overview surface :: recharts visualisations', () => {
    test('both charts mount a real ResponsiveContainer', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOverview();
        assert.strictEqual(
            countMatches(html, /recharts-responsive-container/g),
            2,
            'AC #1 requires the distribution PieChart and the velocity BarChart, each in a ResponsiveContainer'
        );
        assert.ok(html.includes('data-chart="story-status"'));
        assert.ok(html.includes('data-chart="epic-velocity"'));
    });

    test('the status distribution wires one Pie with a Cell per status', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { STATUS_COLORS } = await loadRuntime();
        const elements = await overviewTree();
        const subtree = chartSubtree(elements, 'story-status');

        const pies = byName(subtree, 'Pie');
        assert.strictEqual(pies.length, 1, 'exactly one Pie');
        assert.deepStrictEqual(
            pies[0].props.data.map((d) => [d.name, d.value]),
            [['Completed', 3], ['In Progress', 2], ['Ready for Dev', 1], ['Backlog', 1]],
            'AC #4 contracts the Completed / In Progress / Ready for Dev / Backlog status counts'
        );
        assert.strictEqual(pies[0].props.dataKey, 'value');

        const cells = byName(subtree, 'Cell');
        assert.strictEqual(cells.length, 4, 'one Cell per status slice');
        assert.deepStrictEqual(
            cells.map((c) => c.props.fill),
            [STATUS_COLORS.DONE, STATUS_COLORS.IN_PROGRESS, STATUS_COLORS.READY_FOR_DEV, STATUS_COLORS.BACKLOG]
        );
        assert.strictEqual(
            pies[0].props.data.reduce((sum, d) => sum + d.value, 0),
            STORIES.length,
            'the slices must sum to the story count — a status with no slice is a silently missing wedge'
        );
        cells.forEach((c) => assert.ok(c.key, 'every Cell needs a stable key'));

        assert.strictEqual(byName(subtree, 'Tooltip').length, 1, 'AC #4 requires an interactive tooltip');
    });

    test('the pie tooltip is styled for the dark glass surface', { timeout: RUNTIME_TIMEOUT }, async () => {
        const elements = await overviewTree();
        const tooltip = byName(chartSubtree(elements, 'story-status'), 'Tooltip')[0];
        const style = tooltip.props.contentStyle;
        assert.ok(style, 'the tooltip must carry an explicit contentStyle');
        assert.ok(/rgba\(15, 23, 42/.test(style.backgroundColor), 'the tooltip must use the glass surface token value');
        assert.ok(style.border, 'the tooltip needs a glass border');
        assert.ok(style.borderRadius, 'the tooltip must be rounded like the panels');
        assert.strictEqual(style.color, '#f1f5f9', 'tooltip text must be the ink token');
    });

    test('the custom legend restates every slice as accessible text', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOverview();
        // The chart itself is a 0x0 SVG here and unreadable to a screen reader
        // regardless, so the legend is the real accessible representation.
        for (const [name, value] of [['Completed', 3], ['In Progress', 2], ['Ready for Dev', 1], ['Backlog', 1]]) {
            assert.ok(html.includes(`${name}:`), `legend entry ${name} missing`);
            assert.ok(html.includes(`>${value}<`), `legend value for ${name} missing`);
        }
    });

    test('the chart region carries a text alternative', { timeout: RUNTIME_TIMEOUT }, async () => {
        const elements = await overviewTree();
        for (const id of ['story-status', 'epic-velocity']) {
            const host = elements.find((el) => el.props && el.props['data-chart'] === id);
            assert.strictEqual(host.props.role, 'img', `${id} must expose itself as a single graphic`);
            assert.ok(host.props['aria-label'], `${id} needs a text alternative`);
        }
        const status = elements.find((el) => el.props && el.props['data-chart'] === 'story-status');
        assert.match(status.props['aria-label'], /3 completed/i, 'the alt text must carry the real numbers');
        assert.match(status.props['aria-label'], /1 ready for dev/i, 'every slice must be named in the text alternative');
        assert.match(status.props['aria-label'], /out of 7 stories/i, 'the alt text must state the total the slices add up to');
    });

    test('the velocity BarChart plots completed vs remaining per epic', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { STATUS_COLORS } = await loadRuntime();
        const elements = await overviewTree();
        const subtree = chartSubtree(elements, 'epic-velocity');

        const bars = byName(subtree, 'Bar');
        assert.strictEqual(bars.length, 2, 'AC #1: a stacked completed/remaining velocity bar per epic');
        assert.deepStrictEqual(bars.map((b) => b.props.dataKey), ['done', 'remaining']);
        assert.strictEqual(bars[0].props.fill, STATUS_COLORS.DONE);
        assert.strictEqual(bars[1].props.fill, STATUS_COLORS.BACKLOG);

        const axes = byName(subtree, 'XAxis');
        assert.strictEqual(axes.length, 1);
        assert.strictEqual(axes[0].props.dataKey, 'key', 'the x axis must be labelled by epic key');
        assert.strictEqual(byName(subtree, 'YAxis').length, 1);
        assert.strictEqual(byName(subtree, 'Tooltip').length, 1);
    });

    test('the velocity chart data mirrors the epic progress metrics', { timeout: RUNTIME_TIMEOUT }, async () => {
        const elements = await overviewTree();
        const subtree = chartSubtree(elements, 'epic-velocity');
        // the data lives on the anonymous BarChart, reachable as the parent of Bar
        const withData = subtree.find((el) => el.props && Array.isArray(el.props.data) && el.props.data.length && 'remaining' in el.props.data[0]);
        assert.ok(withData, 'the BarChart must receive the velocity dataset');
        assert.deepStrictEqual(
            withData.props.data.map((d) => [d.key, d.done, d.remaining]),
            [['EPIC-0001', 2, 2], ['EPIC-0002', 1, 1], ['EPIC-0003', 0, 0]]
        );
    });

    test('charts survive an empty database', { timeout: RUNTIME_TIMEOUT }, async () => {
        const elements = await overviewTree({ stories: [], epics: [] });
        const pie = byName(chartSubtree(elements, 'story-status'), 'Pie')[0];
        assert.deepStrictEqual(pie.props.data.map((d) => d.value), [0, 0, 0, 0]);
        const html = await renderOverview({ stories: [], epics: [] });
        assert.strictEqual(countMatches(html, /recharts-responsive-container/g), 2);
    });
});

/* ================================================================== *
 * 6. Active epics list — AC #5
 * ================================================================== */

describe('overview surface :: active epics list', () => {
    test('renders a row per epic with key badge, title and completion ratio', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOverview();
        for (const epic of EPICS) {
            assert.ok(html.includes(epic.epic_key), `missing epic key badge ${epic.epic_key}`);
            assert.ok(html.includes(epic.title), `missing epic title ${epic.title}`);
        }
        assert.ok(html.includes('2/4 Stories'), 'AC #5 requires the done/total story ratio');
        assert.ok(html.includes('1/2 Stories'));
        assert.ok(html.includes('0/0 Stories'), 'an epic with no stories must still render its ratio');
    });

    test('each epic row carries a percentage progress bar', { timeout: RUNTIME_TIMEOUT }, async () => {
        const elements = await overviewTree();
        const bars = elements.filter((el) => el.props && el.props['data-progress'] === 'epic');
        assert.strictEqual(bars.length, 3, 'one bar per epic');
        assert.deepStrictEqual(bars.map((b) => b.props.style.width), ['50%', '50%', '0%']);
    });

    test('an empty epic list renders an empty state instead of a bare panel', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOverview({ epics: [] });
        assert.ok(/no epics/i.test(html), 'an empty epic list needs a human-readable empty state');
    });
});

/* ================================================================== *
 * 7. Persona activity feed — AC #6
 * ================================================================== */

describe('overview surface :: persona activity feed', () => {
    test('resolvePersona knows the five BMAD personas and their roles', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { resolvePersona } = await loadRuntime();
        const expected = {
            mary: 'Business Analyst',
            winston: 'System Architect',
            amelia: 'Senior Developer',
            john: 'Product Manager',
            paige: 'Tech Writer',
        };
        const colors = new Set();
        for (const [handle, role] of Object.entries(expected)) {
            const p = resolvePersona(handle);
            assert.strictEqual(p.handle, `@${handle}`);
            assert.strictEqual(p.role, role, `${handle} must be the ${role}`);
            assert.ok(p.color, `${handle} needs a badge colour`);
            colors.add(p.color);
        }
        assert.strictEqual(colors.size, 5, 'AC #6 requires custom per-role colours, not one shared badge');
    });

    test('resolvePersona normalises @handles, casing and unknown personas', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { resolvePersona } = await loadRuntime();
        assert.strictEqual(resolvePersona('@Winston').role, 'System Architect');
        assert.strictEqual(resolvePersona('  WINSTON ').role, 'System Architect');
        const unknown = resolvePersona('sisyphus');
        assert.strictEqual(unknown.handle, '@sisyphus');
        assert.ok(unknown.color, 'an unknown persona still needs a badge treatment');
        for (const bad of [undefined, null, '', 42, {}]) {
            const p = resolvePersona(bad);
            assert.strictEqual(typeof p.handle, 'string');
            assert.ok(p.handle.startsWith('@'), `resolvePersona(${String(bad)}) produced ${p.handle}`);
        }
    });

    test('formatTimestamp yields a machine-readable ISO value and a human label', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { formatTimestamp } = await loadRuntime();
        const ok = formatTimestamp('2026-08-05T10:15:00.000Z');
        assert.strictEqual(ok.iso, '2026-08-05T10:15:00.000Z');
        assert.ok(ok.label && ok.label !== 'Invalid Date', `unusable label: ${ok.label}`);

        for (const bad of [undefined, null, '', 'not-a-date', {}, NaN]) {
            const r = formatTimestamp(bad);
            assert.strictEqual(r.iso, null, `formatTimestamp(${String(bad)}) must not emit an ISO value`);
            assert.ok(r.label && !/Invalid Date/.test(r.label), `formatTimestamp(${String(bad)}) leaked "${r.label}"`);
        }
    });

    test('renders at most six entries with badge, time, summary and SQL', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { MAX_ACTIVITY_ITEMS } = await loadRuntime();
        assert.strictEqual(MAX_ACTIVITY_ITEMS, 6, 'AC #6 caps the feed at six entries');

        const elements = await overviewTree();
        const entries = elements.filter((el) => el.props && el.props['data-log-entry']);
        assert.strictEqual(entries.length, 6, `expected 6 feed entries, found ${entries.length}`);

        const html = await renderOverview();
        assert.ok(html.includes('@winston') && html.includes('@amelia') && html.includes('@mary') && html.includes('@john') && html.includes('@paige'));
        assert.ok(html.includes('Recorded invariant AD-5'), 'the action summary must be rendered');
        assert.ok(html.includes('UPDATE stories SET status = ?'), 'the executed SQL snippet must be rendered');
        assert.ok(!html.includes('Seventh entry'), 'entries beyond the sixth must be trimmed');
        assert.ok(!html.includes('Eighth entry'));
    });

    test('the persona role is carried as text, not by badge colour alone', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOverview();
        // WCAG 1.4.1: the badge tint is the only visual signal of the role, so
        // the role must also be readable by assistive tech.
        for (const role of ['System Architect', 'Senior Developer', 'Business Analyst', 'Product Manager', 'Tech Writer']) {
            assert.ok(html.includes(role), `the ${role} role is conveyed by colour only`);
        }
        assert.ok(/class="sr-only"/.test(html), 'the role text must not add visual noise to the badge');
    });

    test('timestamps render as semantic <time> elements', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOverview();
        const times = html.match(/<time[^>]*>/g) || [];
        assert.strictEqual(times.length, 6, 'one <time> per feed entry');
        // Case-insensitive on purpose: React 19 serialises the `dateTime` prop
        // verbatim rather than lowercasing it, and HTML attribute names are
        // ASCII case-insensitive, so the browser still parses it as `datetime`.
        times.forEach((t) => assert.match(t, /\sdatetime="/i, `<time> without a machine-readable value: ${t}`));
        assert.match(html, /datetime="2026-08-05T10:15:00\.000Z"/i);
    });

    test('a log row missing its SQL, id or timestamp still renders', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOverview({
            logs: [
                { persona_name: 'mary', summary: 'No id, no sql, no timestamp' },
                { id: 'l2', summary: 'No persona at all', timestamp: 'garbage' },
            ],
        });
        assert.ok(html.includes('No id, no sql, no timestamp'));
        assert.ok(html.includes('No persona at all'));
        assert.ok(!/Invalid Date/.test(html), 'a broken timestamp must never print "Invalid Date"');
        assert.ok(!/undefined/.test(html));
    });

    test('an empty feed renders an empty state', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOverview({ logs: [] });
        assert.ok(/no persona activity/i.test(html), 'an empty feed needs a human-readable empty state');
    });
});

/* ================================================================== *
 * 8. Tab navigation shortcuts — AC #4, #5, #6
 * ================================================================== */

describe('overview surface :: tab navigation shortcuts', () => {
    test('the three shortcuts route to kanban, epics and logs', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { OverviewTab } = await loadRuntime();
        const seen = [];
        const elements = collectElements(OverviewTab(overviewProps({ onNavigateTab: (id) => seen.push(id) })));
        const shortcuts = elements.filter((el) => el.props && el.props['data-navigate']);

        assert.deepStrictEqual(
            shortcuts.map((s) => s.props['data-navigate']),
            ['kanban', 'epics', 'logs'],
            'AC #4/#5/#6 contract exactly these three shortcuts'
        );
        shortcuts.forEach((s) => s.props.onClick());
        assert.deepStrictEqual(seen, ['kanban', 'epics', 'logs'], 'each shortcut must emit its own tab id');
    });

    test('the shortcuts keep their contracted visible labels', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOverview();
        assert.ok(/View Kanban Board\s*(→|&rarr;)/.test(html), 'AC #4 requires the "View Kanban Board →" button');
        assert.ok(/Manage Epics\s*(→|&rarr;)/.test(html), 'AC #5 requires the "Manage Epics →" button');
        assert.ok(html.includes('All Logs'), 'AC #6 requires the "All Logs" button');
    });

    test('a missing onNavigateTab must not throw', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { OverviewTab } = await loadRuntime();
        const elements = collectElements(OverviewTab({ stories: STORIES, epics: EPICS, sprints: SPRINTS, invariants: INVARIANTS, logs: LOGS }));
        const clickable = elements.filter((el) => el.props && typeof el.props.onClick === 'function');
        assert.strictEqual(clickable.length, 3);
        clickable.forEach((el) => assert.doesNotThrow(() => el.props.onClick(), `onClick threw for ${el.props['data-navigate']}`));
    });

    // SUPPLEMENTARY: source grep. App.jsx's props are asserted structurally in
    // the shell suite; this pins that the overview surface keeps its contract.
    test('App still mounts OverviewTab with its six props', () => {
        const src = read(APP_SRC);
        const mount = src.slice(src.indexOf('<OverviewTab'), src.indexOf('<OverviewTab') + 400);
        assert.ok(mount.startsWith('<OverviewTab'), 'App.jsx no longer mounts OverviewTab');
        for (const prop of ['stories=', 'epics=', 'sprints=', 'invariants=', 'logs=', 'onNavigateTab={setActiveTab}']) {
            assert.ok(mount.includes(prop), `OverviewTab lost its ${prop} prop`);
        }
    });
});

/* ================================================================== *
 * 9. Accessibility and design tokens — AC #7
 * ================================================================== */

describe('overview surface :: accessibility and tokens', () => {
    test('every interactive element is a real button with an indigo focus ring', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOverview();
        const buttons = html.match(/<button\b[^>]*>/g) || [];
        assert.strictEqual(buttons.length, 3, 'the three tab shortcuts are the only controls on this surface');
        buttons.forEach((b) => {
            assert.ok(/type="button"/.test(b), `implicit submit button: ${b.slice(0, 120)}`);
            assert.ok(/focus-visible:ring-2/.test(b), `missing focus ring: ${b.slice(0, 120)}`);
            assert.ok(/focus-visible:ring-indigo-500/.test(b), `focus ring must be indigo: ${b.slice(0, 120)}`);
            assert.ok(/focus-visible:outline-none/.test(b), `an element drawing its own ring must opt out of the base outline: ${b.slice(0, 120)}`);
        });
    });

    // SUPPLEMENTARY: source grep. Tailwind class strings render verbatim, so
    // this is a lint rule on the class list rather than a behavioural check.
    test('no element kills focus styling with a bare focus:outline-none', () => {
        assert.strictEqual(
            countMatches(read(OVERVIEW_SRC), /(?<![\w-])focus:outline-none/g),
            0,
            'OverviewTab must use focus-visible:outline-none paired with a ring, never a bare focus:outline-none'
        );
    });

    test('decorative icons are hidden from the accessibility tree', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOverview();
        const svgs = html.match(/<svg[^>]*>/g) || [];
        assert.ok(svgs.length >= 6, `expected the metric-card and section icons, found ${svgs.length}`);
        svgs.forEach((s) => assert.ok(/aria-hidden="true"/.test(s), `decorative icon not hidden: ${s.slice(0, 120)}`));
    });

    test('the surface is built from labelled sections with real headings', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOverview();
        const sections = html.match(/<section[^>]*>/g) || [];
        assert.ok(sections.length >= 4, `expected a section per panel, found ${sections.length}`);
        sections.forEach((s) => assert.ok(/aria-label(?:ledby)?="/.test(s), `unnamed section landmark: ${s.slice(0, 120)}`));
        // exactly one h1 (the sprint goal), the rest are h2
        assert.strictEqual(countMatches(html, /<h1\b/g), 1, 'the sprint goal is the single page heading');
        assert.ok(countMatches(html, /<h2\b/g) >= 3, 'each panel needs a heading below the h1');
        assert.strictEqual(countMatches(html, /<h4\b/g), 0, 'no heading level may be skipped');
    });

    test('the main content grid adapts from mobile to desktop', { timeout: RUNTIME_TIMEOUT }, async () => {
        const elements = await overviewTree();
        const grid = elements.find((el) => el.props && el.props['data-grid'] === 'content');
        assert.ok(grid, 'the content grid must be addressable as data-grid="content"');
        assert.match(grid.props.className, /\bgrid-cols-1\b/);
        assert.match(grid.props.className, /\blg:grid-cols-3\b/);
        const charts = elements.find((el) => el.props && el.props['data-grid'] === 'charts');
        assert.ok(charts, 'the two charts must sit in their own responsive grid');
        assert.match(charts.props.className, /\bgrid-cols-1\b/);
        assert.match(charts.props.className, /\bmd:grid-cols-2\b/);
    });

    test('every text-* token on the surface clears the WCAG AAA floor', () => {
        const offenders = [];
        const checked = [];
        for (const token of collectTextUtilities(read(OVERVIEW_SRC))) {
            if (NON_COLOR_TEXT_UTILITIES.has(token)) continue;
            const hex = PALETTE[token];
            assert.ok(
                hex,
                `unknown foreground token "text-${token}" in OverviewTab.jsx — add it to PALETTE or ` +
                'NON_COLOR_TEXT_UTILITIES; this suite is not allowed to skip tokens it does not recognise'
            );
            const ratio = contrast(hex, OBSIDIAN);
            checked.push(`text-${token}=${ratio.toFixed(2)}`);
            if (ratio < AAA_FLOOR) offenders.push(`text-${token} (${hex}) = ${ratio.toFixed(2)}:1`);
        }
        assert.ok(checked.length >= 6, `expected the enumeration to find real tokens, found ${checked.length}`);
        assert.deepStrictEqual(offenders, [], `foreground below the WCAG AAA floor:\n  ${offenders.join('\n  ')}`);
    });

    test('the two known-bad tokens appear nowhere on the surface', () => {
        const src = read(OVERVIEW_SRC);
        assert.strictEqual(countMatches(src, /(?<![\w-])text-slate-500(?![\w-])/g), 0, 'text-slate-500 is 4.08:1 — fails AA');
        assert.strictEqual(countMatches(src, /(?<![\w-])text-indigo-400(?![\w-])/g), 0, 'text-indigo-400 is 6.51:1 — below AAA');
    });

    test('a colour token is never dimmed below its measured ratio by an opacity modifier', () => {
        const src = read(OVERVIEW_SRC);
        const dimmed = src.match(/(?<![\w-])text-[a-z]+-\d{2,3}\/\d{1,3}/g) || [];
        assert.deepStrictEqual(
            dimmed,
            [],
            `an opacity modifier silently drops the measured contrast: ${dimmed.join(', ')}`
        );
    });

    test('panels paint the obsidian token, not the darker slate-950', () => {
        const src = read(OVERVIEW_SRC);
        assert.strictEqual(
            countMatches(src, /bg-slate-950/g),
            0,
            'bg-slate-950 (#020617) is darker than the #090d16 page background and reintroduces the two-tone surface'
        );
    });

    test('raw hex appears only in the exported chart palette', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { CHART_HEX } = await loadRuntime();
        assert.ok(Array.isArray(CHART_HEX) && CHART_HEX.length > 0, 'OverviewTab must export CHART_HEX listing every literal colour it uses');
        const inSource = new Set((read(OVERVIEW_SRC).match(/#[0-9a-fA-F]{6}\b/g) || []).map((h) => h.toLowerCase()));
        const allowed = new Set(CHART_HEX.map((h) => h.toLowerCase()));
        const strays = [...inSource].filter((h) => !allowed.has(h));
        assert.deepStrictEqual(
            strays,
            [],
            `raw hex outside the chart palette must be a Tailwind token instead: ${strays.join(', ')}`
        );
    });

    test('chart marks clear the 3:1 non-text contrast floor', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { STATUS_COLORS } = await loadRuntime();
        assert.ok(STATUS_COLORS, 'OverviewTab must export STATUS_COLORS');
        for (const [status, hex] of Object.entries(STATUS_COLORS)) {
            const ratio = contrast(hex, OBSIDIAN);
            assert.ok(
                ratio >= NON_TEXT_FLOOR,
                `chart mark for ${status} (${hex}) is ${ratio.toFixed(2)}:1 on obsidian — WCAG 1.4.11 requires 3:1`
            );
        }
        const values = Object.values(STATUS_COLORS);
        assert.strictEqual(new Set(values).size, values.length, 'each status needs a distinguishable colour');
    });
});
