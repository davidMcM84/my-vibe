/**
 * Story 3.1 — dashboard shell, obsidian theme and navigation header.
 *
 * Zero-dependency component tests. The repo has no jsdom / testing-library /
 * vitest and must not gain any, so the real `.jsx` modules are loaded through
 * the already-installed Vite runtime (`vite.runnerImport`) and rendered with
 * `react-dom/server`. No HTTP server is spawned.
 *
 * `Header` is deliberately hook-free, which lets these tests call it as a plain
 * function and fire the real `onClick` / `onKeyDown` closures.
 *
 * If the Vite runtime is unavailable this suite FAILS rather than silently
 * degrading: every *contract* assertion — ARIA state, landmarks, roving focus,
 * keyboard behaviour, quick actions, tab routing — is made against real
 * server-rendered markup or a real invoked element tree, not against the text
 * of the source file.
 *
 * A small number of *supplementary* assertions are deliberately plain source
 * greps, each tagged `SUPPLEMENTARY:` at its site. They are refactor guards,
 * not behavioural contracts: they pin things that render identically whether or
 * not they are still there (that `unwrap()` exists, that all six `/api/*`
 * fetches are still wired, that `Header` is still passed its seven props, that
 * no raw hex or bare `focus:outline-none` creeps back in). Treat a failure
 * there as "the shape changed, re-check it", not as a proven regression. The
 * `index.css` and `index.html` assertions are also textual, for the obvious
 * reason that neither file is a JavaScript module this suite can execute.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const ROOT = path.join(__dirname, '..');
const HEADER_SRC = path.join(ROOT, 'src', 'components', 'Header.jsx');
const APP_SRC = path.join(ROOT, 'src', 'App.jsx');
const CSS_SRC = path.join(ROOT, 'src', 'index.css');
const HTML_SRC = path.join(ROOT, 'index.html');

// The four files that make up the shell. Contrast is enumerated across these.
const SHELL_FILES = [HTML_SRC, APP_SRC, HEADER_SRC];

// The first runnerImport spins up a Vite module runner; give tests room.
const RUNTIME_TIMEOUT = 120000;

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
                    'vite.runnerImport is unavailable — the dashboard shell suite cannot render real ' +
                    'components. Fix the toolchain; do not downgrade these assertions to source-regex checks.'
                );
            }
            const header = await vite.runnerImport(moduleId(HEADER_SRC));
            const app = await vite.runnerImport(moduleId(APP_SRC));
            const mod = header.module;
            if (typeof mod.default !== 'function' || !Array.isArray(mod.TABS) || !mod.SURFACE_PANEL_ID) {
                throw new Error('Header.jsx did not export the expected { default, TABS, SURFACE_PANEL_ID } surface.');
            }
            if (typeof app.module.default !== 'function') {
                throw new Error('App.jsx did not export a default component.');
            }
            return {
                Header: mod.default,
                TABS: mod.TABS,
                SURFACE_PANEL_ID: mod.SURFACE_PANEL_ID,
                tabLabel: mod.tabLabel,
                handleTabKeyDown: mod.handleTabKeyDown,
                App: app.module.default,
            };
        })();
    }
    return runtimePromise;
}

const PROJECTS = [
    { id: 'proj-a', name: 'Alpha', status: 'active' },
    { id: 'proj-b', name: 'Beta', status: 'paused' },
];

function headerProps(overrides = {}) {
    return Object.assign(
        {
            activeTab: 'epics',
            setActiveTab: () => { },
            projects: PROJECTS,
            currentProjectId: 'proj-a',
            onSelectProject: () => { },
            onNewProjectClick: () => { },
            onNewStoryClick: () => { },
        },
        overrides
    );
}

function renderHeader(overrides) {
    return loadRuntime().then(({ Header }) =>
        renderToStaticMarkup(React.createElement(Header, headerProps(overrides)))
    );
}

/** Walk the element tree returned by invoking the hook-free Header directly. */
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

function headerTree(overrides) {
    return loadRuntime().then(({ Header }) => collectElements(Header(headerProps(overrides))));
}

function countMatches(haystack, pattern) {
    return (haystack.match(pattern) || []).length;
}

const read = (p) => fs.readFileSync(p, 'utf-8');

/* ------------------------------------------------------------------ *
 * Contrast maths (WCAG 2.x relative luminance)
 * ------------------------------------------------------------------ */

const OBSIDIAN = '#090d16';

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

const AAA_FLOOR = 7;

// Every color token that may legitimately appear as a `text-*` / gradient stop
// in the shell files. An unknown token is a HARD FAILURE, not a skip — that is
// what let the previous attempt ship 4.08:1 body copy.
const PALETTE = {
    'white': '#ffffff',
    'black': '#000000',
    // project tokens from the @theme block in src/index.css
    'ink': '#f1f5f9',
    'obsidian': '#090d16',
    'primary': '#6366f1',
    'accent': '#a855f7',
    'highlight': '#06b6d4',
    // tailwind palette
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
    'indigo-600': '#4f46e5',
    'purple-300': '#d8b4fe',
    'purple-400': '#c084fc',
    'purple-600': '#9333ea',
    'cyan-300': '#67e8f9',
    'cyan-400': '#22d3ee',
    'emerald-300': '#6ee7b7',
    'emerald-400': '#34d399',
    'amber-300': '#fcd34d',
    'amber-400': '#fbbf24',
    'red-300': '#fca5a5',
    'red-400': '#f87171',
};

// `text-*` utilities that are not colors (sizes, alignment, wrapping, overflow)
// plus `text-transparent`, which is covered by its own gradient-stop assertion.
const NON_COLOR_TEXT_UTILITIES = new Set([
    'xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl',
    'left', 'center', 'right', 'justify', 'start', 'end',
    'wrap', 'nowrap', 'balance', 'pretty', 'ellipsis', 'clip',
    'transparent', 'current', 'inherit',
]);

// `(?<![\w-])` stops `bg-clip-text` and friends from matching.
const TEXT_UTILITY_RE = /(?<![\w-])text-([a-z0-9]+(?:-\d{2,3})?)(?![\w-])/g;
const GRADIENT_STOP_RE = /(?<![\w-])(?:from|via|to)-([a-z0-9]+(?:-\d{2,3})?)(?![\w-])/g;

function collectTextUtilities(source) {
    const found = new Set();
    let m;
    TEXT_UTILITY_RE.lastIndex = 0;
    while ((m = TEXT_UTILITY_RE.exec(source)) !== null) found.add(m[1]);
    return found;
}

/* ------------------------------------------------------------------ *
 * CSS structure helpers
 * ------------------------------------------------------------------ */

/** Structural CSS assertions must look at declarations, not prose: comments in
 *  index.css legitimately quote the very patterns these tests forbid. */
function stripComments(css) {
    return css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

const readCss = () => stripComments(read(CSS_SRC));

/** Returns { start, end, body } for the first top-level block whose header
 *  text matches `needle`, using brace matching so nested rules are included. */
function blockAt(css, needle) {
    const start = css.indexOf(needle);
    if (start < 0) return null;
    const open = css.indexOf('{', start);
    if (open < 0) return null;
    let depth = 0;
    for (let i = open; i < css.length; i++) {
        if (css[i] === '{') depth++;
        else if (css[i] === '}') {
            depth--;
            if (depth === 0) return { start, end: i, body: css.slice(open + 1, i) };
        }
    }
    return null;
}

/** `blockAt` returns null for a missing block and every caller immediately
 *  reads `.body` / `.end`, which would surface a real regression as an opaque
 *  `TypeError: Cannot read properties of null`. Always go through this. */
function requireBlock(css, needle, why) {
    const block = blockAt(css, needle);
    assert.ok(block, why || `no \`${needle}\` block found in src/index.css`);
    return block;
}

/* ================================================================== *
 * 1. Runtime availability — this must fail loudly, never degrade
 * ================================================================== */

describe('dashboard shell :: test runtime', () => {
    test('vite.runnerImport is available and renders the real shell modules', { timeout: RUNTIME_TIMEOUT }, async () => {
        const vite = await import('vite');
        assert.strictEqual(
            typeof vite.runnerImport,
            'function',
            'vite.runnerImport must exist; this suite is not allowed to fall back to source-regex mode'
        );
        const rt = await loadRuntime();
        assert.strictEqual(typeof rt.Header, 'function');
        assert.strictEqual(typeof rt.App, 'function');
        const html = renderToStaticMarkup(React.createElement(rt.Header, headerProps()));
        assert.ok(html.startsWith('<header'), 'Header must server-render real markup');
        assert.ok(html.includes('<svg'), 'Lucide icons must actually render (runtime, not regex)');
    });
});

/* ================================================================== *
 * 2. Tab registry
 * ================================================================== */

describe('dashboard shell :: tab registry', () => {
    test('exposes exactly the 8 contracted surface ids in order', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS } = await loadRuntime();
        assert.deepStrictEqual(
            TABS.map((t) => t.id),
            ['overview', 'kanban', 'epics', 'workflows', 'invariants', 'logs', 'prompt', 'sql']
        );
    });

    test('every tab carries a label and a Lucide icon component', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS } = await loadRuntime();
        for (const tab of TABS) {
            assert.ok(typeof tab.label === 'string' && tab.label.length > 0, `${tab.id} needs a label`);
            assert.ok(tab.icon, `${tab.id} needs an icon`);
        }
        assert.deepStrictEqual(
            TABS.map((t) => t.label),
            ['Overview', 'Kanban Board', 'Epics & Stories', 'DB Workflows', 'Invariants', 'Persona Audit Logs', 'MYVIBE.md Bridge', 'SQL Console']
        );
    });

    // SUPPLEMENTARY: source grep, not a runtime contract. Two copies of the
    // registry would render identical markup, so only the text can catch it.
    test('the registry is declared exactly once at module level', () => {
        const src = read(HEADER_SRC);
        assert.strictEqual(
            countMatches(src, /id:\s*'overview'/g),
            1,
            'the tab registry must not be duplicated between the desktop and compact layouts'
        );
        assert.strictEqual(countMatches(src, /export const TABS = \[/g), 1);
    });
});

/* ================================================================== *
 * 3. Header markup — both layouts from one registry
 * ================================================================== */

describe('dashboard shell :: header markup', () => {
    test('renders both layouts from the shared registry', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS } = await loadRuntime();
        const html = await renderHeader();
        assert.strictEqual(countMatches(html, /role="tablist"/g), 2, 'one tablist per layout');
        assert.strictEqual(countMatches(html, /role="tab"/g), 2 * TABS.length);
        for (const tab of TABS) {
            assert.ok(html.includes(`id="tab-desktop-${tab.id}"`), `missing desktop tab ${tab.id}`);
            assert.ok(html.includes(`id="tab-compact-${tab.id}"`), `missing compact tab ${tab.id}`);
            assert.ok(html.includes(`>${tab.label.replace(/&/g, '&amp;')}</span>`), `missing label for ${tab.id}`);
        }
    });

    test('every tab id in the document is unique', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS } = await loadRuntime();
        const html = await renderHeader();
        // `[\w-]+`, not `[a-z]+`: a surface id containing a digit, hyphen or
        // capital would otherwise not be counted at all, and a genuinely
        // duplicated id would sail past both assertions below.
        const ids = (html.match(/id="tab-[\w-]+-[\w-]+"/g) || []);
        assert.strictEqual(ids.length, 2 * TABS.length, 'every rendered tab must carry a variant-prefixed id');
        assert.strictEqual(new Set(ids).size, ids.length, 'variant-prefixed tab ids must stay unique');
    });

    test('every button is type="button"', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS } = await loadRuntime();
        const html = await renderHeader();
        const buttons = html.match(/<button\b[^>]*>/g) || [];
        assert.strictEqual(buttons.length, 2 * TABS.length + 2, 'tabs in both layouts plus the two quick actions');
        buttons.forEach((b) => assert.ok(/type="button"/.test(b), `implicit submit button: ${b.slice(0, 120)}`));
    });

    test('the <nav> landmarks survive and carry distinct labels', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderHeader();
        const navs = html.match(/<nav[^>]*>/g) || [];
        assert.strictEqual(navs.length, 2);
        const labels = navs.map((n) => (n.match(/aria-label="([^"]+)"/) || [])[1]);
        labels.forEach((l) => assert.ok(l, `each <nav> needs an aria-label, got ${navs}`));
        assert.strictEqual(new Set(labels).size, 2, 'the two navigation landmarks need distinct names');
        navs.forEach((n) => assert.ok(!/role="tablist"/.test(n), 'role="tablist" on <nav> would destroy the navigation landmark'));
    });

    test('the <header> landmark carries a descriptive label', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderHeader();
        const tag = (html.match(/<header[^>]*>/) || [])[0];
        assert.ok(tag, 'a <header> element must be rendered');
        const label = (tag.match(/aria-label="([^"]+)"/) || [])[1];
        assert.ok(label, '<header> needs an accessible name');
        assert.ok(!/header|banner/i.test(label), 'the landmark name must not repeat its own role');
    });
});

/* ================================================================== *
 * 4. ARIA tab widget contract
 * ================================================================== */

describe('dashboard shell :: ARIA tab contract', () => {
    test('selection state is expressed once per layout', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS } = await loadRuntime();
        const html = await renderHeader({ activeTab: 'epics' });
        assert.strictEqual(countMatches(html, /aria-selected="true"/g), 2);
        assert.strictEqual(countMatches(html, /aria-selected="false"/g), 2 * (TABS.length - 1));
        assert.strictEqual(countMatches(html, /aria-current="true"/g), 2);
        assert.strictEqual(
            countMatches(html, /aria-current="page"/g),
            0,
            'aria-current="page" is a category error on a tab; these are surfaces, not pages'
        );
    });

    test('the active tab carries the contracted indigo glow treatment', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderHeader({ activeTab: 'epics' });
        const active = (html.match(/<button[^>]*id="tab-desktop-epics"[^>]*>/) || [])[0];
        assert.ok(active, 'active desktop tab not found');
        for (const cls of ['bg-indigo-600/20', 'text-indigo-300', 'border', 'border-indigo-500/30', 'glow-indigo']) {
            assert.ok(active.includes(cls), `active tab must carry "${cls}"`);
        }
        const inactive = (html.match(/<button[^>]*id="tab-desktop-sql"[^>]*>/) || [])[0];
        assert.ok(!inactive.includes('bg-indigo-600/20'), 'inactive tabs must not carry the active treatment');
        assert.ok(!inactive.includes('glow-indigo'), 'inactive tabs must not glow');
    });

    test('both layouts apply the identical active treatment', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderHeader({ activeTab: 'sql' });
        const compact = (html.match(/<button[^>]*id="tab-compact-sql"[^>]*>/) || [])[0];
        for (const cls of ['bg-indigo-600/20', 'text-indigo-300', 'border-indigo-500/30', 'glow-indigo']) {
            assert.ok(compact.includes(cls), `compact active tab must carry "${cls}"`);
        }
    });

    test('aria-controls points at the single shared tabpanel id', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS, SURFACE_PANEL_ID } = await loadRuntime();
        const html = await renderHeader();
        assert.strictEqual(countMatches(html, new RegExp(`aria-controls="${SURFACE_PANEL_ID}"`, 'g')), 2 * TABS.length);
    });

    test('roving tabIndex: exactly one tab per tablist is in the tab order', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS } = await loadRuntime();
        const elements = await headerTree({ activeTab: 'workflows' });
        const tabs = elements.filter((el) => el.props.role === 'tab');
        assert.strictEqual(tabs.length, 2 * TABS.length);

        for (const variant of ['desktop', 'compact']) {
            const group = tabs.filter((el) => el.props.id.startsWith(`tab-${variant}-`));
            assert.strictEqual(group.length, TABS.length);
            const focusable = group.filter((el) => el.props.tabIndex === 0);
            assert.strictEqual(focusable.length, 1, `${variant} tablist must expose exactly one tab stop`);
            assert.strictEqual(focusable[0].props.id, `tab-${variant}-workflows`);
            assert.strictEqual(group.filter((el) => el.props.tabIndex === -1).length, TABS.length - 1);
        }
    });

    test('an unknown activeTab still leaves one reachable, selected tab stop', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS } = await loadRuntime();
        const elements = await headerTree({ activeTab: 'not-a-surface' });
        const tabs = elements.filter((el) => el.props.role === 'tab');
        for (const variant of ['desktop', 'compact']) {
            const group = tabs.filter((el) => el.props.id.startsWith(`tab-${variant}-`));
            assert.strictEqual(group.filter((el) => el.props.tabIndex === 0).length, 1);
            assert.strictEqual(group.filter((el) => el.props.tabIndex === 0)[0].props.id, `tab-${variant}-${TABS[0].id}`);
            // the fallback must apply to selection too: a tablist with zero
            // aria-selected="true" tabs is an invalid widget, and it used to be
            // exactly what an unknown activeTab produced.
            const selected = group.filter((el) => el.props['aria-selected'] === true);
            assert.strictEqual(selected.length, 1, `${variant} tablist must have exactly one selected tab`);
            assert.strictEqual(selected[0].props.id, `tab-${variant}-${TABS[0].id}`);
        }
        const html = await renderHeader({ activeTab: 'not-a-surface' });
        assert.strictEqual(
            countMatches(html, /aria-selected="true"/g),
            2,
            'exactly one selected tab per layout, even when activeTab names no known surface'
        );
        assert.strictEqual(countMatches(html, /aria-selected="false"/g), 2 * (TABS.length - 1));
    });

    test('decorative tab icons are hidden from the accessibility tree', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS } = await loadRuntime();
        const html = await renderHeader();
        // every rendered <svg> is a Lucide glyph and must be aria-hidden
        const svgs = html.match(/<svg[^>]*>/g) || [];
        assert.ok(svgs.length >= 2 * TABS.length, 'expected at least one icon per tab');
        svgs.forEach((s) => assert.ok(/aria-hidden="true"/.test(s), `decorative icon not hidden: ${s}`));
    });
});

/* ================================================================== *
 * 5. Keyboard contract (the promise role="tab" makes)
 * ================================================================== */

function fakeTablist(count, { clickable = false } = {}) {
    const focused = [];
    const clicked = [];
    const tabs = [];
    const list = {
        querySelectorAll: (sel) => (sel === '[role="tab"]' ? tabs : []),
    };
    for (let i = 0; i < count; i++) {
        const tab = {
            parentElement: list,
            closest: (sel) => (sel === '[role="tablist"]' ? list : null),
            focus() { focused.push(i); },
        };
        if (clickable) tab.click = () => clicked.push(i);
        tabs.push(tab);
    }
    return { list, tabs, focused, clicked };
}

/** `modifiers` mirrors the real KeyboardEvent flags (altKey, ctrlKey, ...). */
function fireKey(handler, target, key, modifiers = {}) {
    let prevented = false;
    handler(Object.assign(
        { key, currentTarget: target, preventDefault() { prevented = true; } },
        modifiers
    ));
    return prevented;
}

describe('dashboard shell :: keyboard tab pattern', () => {
    test('every tab wires the arrow-key handler', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS, handleTabKeyDown } = await loadRuntime();
        const elements = await headerTree();
        const tabs = elements.filter((el) => el.props.role === 'tab');
        assert.strictEqual(tabs.length, 2 * TABS.length);
        tabs.forEach((el) => assert.strictEqual(el.props.onKeyDown, handleTabKeyDown, `${el.props.id} has no key handler`));
    });

    test('ArrowRight / ArrowLeft move focus and wrap', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS, handleTabKeyDown } = await loadRuntime();
        const n = TABS.length;
        const { tabs, focused } = fakeTablist(n);

        assert.strictEqual(fireKey(handleTabKeyDown, tabs[0], 'ArrowRight'), true, 'must preventDefault');
        assert.deepStrictEqual(focused, [1]);

        fireKey(handleTabKeyDown, tabs[n - 1], 'ArrowRight');
        assert.deepStrictEqual(focused, [1, 0], 'ArrowRight wraps to the first tab');

        fireKey(handleTabKeyDown, tabs[0], 'ArrowLeft');
        assert.deepStrictEqual(focused, [1, 0, n - 1], 'ArrowLeft wraps to the last tab');

        fireKey(handleTabKeyDown, tabs[3], 'ArrowLeft');
        assert.deepStrictEqual(focused, [1, 0, n - 1, 2]);
    });

    test('modified arrow chords are left to the browser and the OS', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS, handleTabKeyDown } = await loadRuntime();
        const { tabs, focused } = fakeTablist(TABS.length);
        // Alt+ArrowLeft is browser Back; Ctrl/Cmd+Arrow and Shift+Home are OS or
        // browser chords. Swallowing them would break navigation entirely.
        for (const mod of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) {
            for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
                assert.strictEqual(
                    fireKey(handleTabKeyDown, tabs[2], key, { [mod]: true }),
                    false,
                    `${mod}+${key} must not be preventDefault()ed`
                );
            }
        }
        assert.deepStrictEqual(focused, [], 'a modified chord must not move the roving focus');
        // ...and the unmodified chord still works, so the guard is not a blanket off-switch
        assert.strictEqual(fireKey(handleTabKeyDown, tabs[2], 'ArrowRight'), true);
        assert.deepStrictEqual(focused, [3]);
    });

    test('Home / End jump to the ends', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS, handleTabKeyDown } = await loadRuntime();
        const n = TABS.length;
        const { tabs, focused } = fakeTablist(n);
        fireKey(handleTabKeyDown, tabs[4], 'Home');
        fireKey(handleTabKeyDown, tabs[4], 'End');
        assert.deepStrictEqual(focused, [0, n - 1]);
    });

    test('unrelated keys are left alone', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS, handleTabKeyDown } = await loadRuntime();
        const { tabs, focused } = fakeTablist(TABS.length);
        for (const key of ['Tab', 'a', 'Enter', ' ', 'ArrowDown', 'ArrowUp']) {
            assert.strictEqual(fireKey(handleTabKeyDown, tabs[2], key), false, `${key} must not be intercepted`);
        }
        assert.deepStrictEqual(focused, []);
    });

    test('the newly focused tab is also activated (automatic activation)', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS, handleTabKeyDown } = await loadRuntime();
        const { tabs, focused, clicked } = fakeTablist(TABS.length, { clickable: true });
        fireKey(handleTabKeyDown, tabs[0], 'ArrowRight');
        fireKey(handleTabKeyDown, tabs[2], 'End');
        assert.deepStrictEqual(focused, [1, TABS.length - 1]);
        assert.deepStrictEqual(clicked, focused, 'focus and selection must stay in sync');
    });

    test('a target outside its own tablist is ignored', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS, handleTabKeyDown } = await loadRuntime();
        const { list, focused } = fakeTablist(TABS.length);
        const stranger = { parentElement: list, closest: () => list, focus() { focused.push('stranger'); } };
        assert.strictEqual(fireKey(handleTabKeyDown, stranger, 'ArrowRight'), false);
        assert.deepStrictEqual(focused, []);
    });

    test('the handler is hook-free and survives a detached target', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { handleTabKeyDown } = await loadRuntime();
        assert.doesNotThrow(() => fireKey(handleTabKeyDown, { parentElement: null }, 'ArrowRight'));
        assert.doesNotThrow(() => handleTabKeyDown({ key: 'ArrowRight', currentTarget: null, preventDefault() { } }));
    });

    // SUPPLEMENTARY: source grep. Guards the precondition that lets this suite
    // call Header() as a plain function; hooks cannot be detected from markup.
    test('Header uses no React hooks (the suite invokes it directly)', () => {
        const src = read(HEADER_SRC);
        assert.strictEqual(countMatches(src, /\buse(State|Effect|Ref|Memo|Callback|Reducer|Context|Id)\s*\(/g), 0);
    });
});

/* ================================================================== *
 * 6. Focus visibility
 * ================================================================== */

describe('dashboard shell :: focus indicators', () => {
    test('every interactive header element opts into an indigo focus ring', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderHeader();
        const interactive = html.match(/<(?:button|select|a)\b[^>]*>/g) || [];
        assert.ok(interactive.length > 0);
        interactive.forEach((el) => {
            assert.ok(/focus-visible:ring-2/.test(el), `missing focus ring: ${el.slice(0, 120)}`);
            assert.ok(/focus-visible:ring-indigo-500/.test(el), `focus ring must be indigo: ${el.slice(0, 120)}`);
            assert.ok(
                /focus-visible:outline-none/.test(el),
                `an element drawing its own ring must opt out of the base outline: ${el.slice(0, 120)}`
            );
        });
    });

    test('compact tabs use an offset-free ring so the scroller cannot clip it', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS } = await loadRuntime();
        const html = await renderHeader();
        for (const tab of TABS) {
            const el = (html.match(new RegExp(`<button[^>]*id="tab-compact-${tab.id}"[^>]*>`)) || [])[0];
            assert.ok(el, `compact tab ${tab.id} not found`);
            assert.ok(/focus-visible:ring-2/.test(el));
            assert.ok(
                !/ring-offset-2/.test(el),
                'a ring offset inside overflow-x-auto is clipped at the scroller edges'
            );
        }
        // ...and the scroller reserves padding for the ring
        const scroller = (html.match(/<div[^>]*aria-label="Dashboard surfaces, compact"[^>]*>/) || [])[0];
        assert.ok(scroller, 'compact tablist not found');
        assert.ok(/overflow-x-auto/.test(scroller) && /scrollbar-none/.test(scroller));
        assert.ok(/\bpx-1\b/.test(scroller) && /\bpy-1\b/.test(scroller), 'the scroller must reserve room for the focus ring');
    });

    test('desktop tabs use an obsidian-offset ring', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderHeader();
        const el = (html.match(/<button[^>]*id="tab-desktop-overview"[^>]*>/) || [])[0];
        assert.ok(/focus-visible:ring-offset-2/.test(el));
        assert.ok(/focus-visible:ring-offset-obsidian/.test(el));
    });

    // SUPPLEMENTARY: source grep. Tailwind class strings render verbatim, so
    // this is a lint rule on the class list rather than a behavioural check.
    test('no element kills focus styling with a bare focus:outline-none', () => {
        for (const file of [APP_SRC, HEADER_SRC]) {
            const src = read(file);
            assert.strictEqual(
                countMatches(src, /(?<!-visible):focus:outline-none|(?<![\w-])focus:outline-none/g),
                0,
                `${path.basename(file)} must use focus-visible:outline-none paired with a ring, never a bare focus:outline-none`
            );
        }
    });
});

/* ================================================================== *
 * 7. Project switcher & quick actions
 * ================================================================== */

describe('dashboard shell :: project switcher and quick actions', () => {
    test('no projects: the select is omitted but the shell is intact', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TABS } = await loadRuntime();
        const html = await renderHeader({ projects: [], currentProjectId: '' });
        assert.strictEqual(countMatches(html, /id="header-project-select"/g), 0);
        assert.strictEqual(countMatches(html, /role="tab"/g), 2 * TABS.length);
        assert.ok(html.includes('MyVibe'));
        assert.ok(html.includes('New Project') && html.includes('New Story'));
    });

    test('both quick actions keep a visible label, not just an icon', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderHeader();
        // AC #3: the header *displays* a "New Project" and a "New Story" button.
        // The "+" affordance is the FolderPlus / Plus icon, not a literal glyph
        // in the label — printing both rendered two plus signs side by side.
        assert.ok(/<span[^>]*>New Project<\/span>/.test(html), 'New Project button lost its visible label');
        assert.ok(/<span[^>]*>New Story<\/span>/.test(html), 'New Story button lost its visible label');
        assert.ok(!/>\+ New Project</.test(html), 'the icon already supplies the "+"; do not print a second one');
    });

    test('malformed project rows never break the switcher', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderHeader({ projects: [{ id: 'p1' }, { name: 'No id' }], currentProjectId: 'p1' });
        // 2 project options + 4 theme options = 6 total options
        assert.strictEqual(countMatches(html, /<option/g), 6);
        assert.ok(html.includes('Unnamed Project'));
        assert.ok(html.includes('unknown'));
    });

    test('projects present: labelled select with one option each', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderHeader();
        const select = (html.match(/<select[^>]*id="header-project-select"[^>]*>/) || [])[0];
        assert.ok(select, 'select not rendered');
        assert.ok(/aria-label="[^"]+"/.test(select), 'the project switcher needs an accessible name');
        // PROJECTS.length (2) + 4 theme options = 6 total options
        assert.strictEqual(countMatches(html, /<option/g), PROJECTS.length + 4);
        PROJECTS.forEach((p) => assert.ok(html.includes(`${p.name} (${p.status})`)));
    });

    test('falls back to projects[0].id when no current project is set', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { Header } = await loadRuntime();
        const elements = collectElements(Header(headerProps({ currentProjectId: null })));
        const select = elements.find((el) => el.type === 'select' && el.props.id === 'header-project-select');
        assert.ok(select, 'select element not found in the tree');
        assert.strictEqual(select.props.value, PROJECTS[0].id);
    });

    test('quick actions expose accessible names containing their visible text', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderHeader();
        const project = (html.match(/<button[^>]*aria-label="[^"]*[Pp]roject"[^>]*>/) || [])[0];
        const story = (html.match(/<button[^>]*aria-label="[^"]*[Ss]tory"[^>]*>/) || [])[0];
        assert.ok(project, 'New Project button needs an aria-label');
        assert.ok(story, 'New Story button needs an aria-label');
        // WCAG 2.5.3 label-in-name: the accessible name must CONTAIN the visible
        // label string, matching case, so speech input ("click New Project")
        // resolves. Assert the containment, not a hardcoded pair of strings.
        for (const [tag, visible] of [[project, 'New Project'], [story, 'New Story']]) {
            const name = (tag.match(/aria-label="([^"]+)"/) || [])[1];
            assert.ok(name, `missing aria-label: ${tag.slice(0, 120)}`);
            assert.ok(
                name.includes(visible),
                `WCAG 2.5.3: accessible name "${name}" must contain the visible label "${visible}"`
            );
            assert.ok(/<span[^>]*>([^<]+)<\/span>/.test(html), 'the visible label must be rendered');
        }
        assert.ok(/aria-label="New Project"/.test(project));
        assert.ok(/aria-label="New Story"/.test(story));
    });

    test('quick action handlers fire', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { Header } = await loadRuntime();
        const calls = [];
        const elements = collectElements(
            Header(headerProps({
                onNewProjectClick: () => calls.push('project'),
                onNewStoryClick: () => calls.push('story'),
            }))
        );
        const buttons = elements.filter((el) => el.type === 'button' && el.props['aria-label']);
        assert.strictEqual(buttons.length, 2);
        buttons.forEach((b) => b.props.onClick());
        assert.deepStrictEqual(calls.sort(), ['project', 'story']);
    });

    test('missing handler props must not throw', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { Header } = await loadRuntime();
        const elements = collectElements(Header({ activeTab: 'overview', projects: PROJECTS }));
        const clickable = elements.filter((el) => el.props && typeof el.props.onClick === 'function');
        assert.ok(clickable.length > 0);
        clickable.forEach((el) => assert.doesNotThrow(() => el.props.onClick(), `onClick threw for ${el.props.id || el.props['aria-label']}`));
        const select = elements.find((el) => el.type === 'select');
        assert.doesNotThrow(() => select.props.onChange({ target: { value: 'proj-b' } }));
    });
});

/* ================================================================== *
 * 8. Tab click routing
 * ================================================================== */

describe('dashboard shell :: tab routing', () => {
    test('clicking any tab in either layout emits exactly its own id', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { Header, TABS } = await loadRuntime();
        for (const variant of ['desktop', 'compact']) {
            for (const tab of TABS) {
                const seen = [];
                const elements = collectElements(Header(headerProps({ setActiveTab: (id) => seen.push(id) })));
                const el = elements.find((e) => e.props.id === `tab-${variant}-${tab.id}`);
                assert.ok(el, `tab-${variant}-${tab.id} not found`);
                el.props.onClick();
                assert.deepStrictEqual(seen, [tab.id]);
            }
        }
    });
});

/* ================================================================== *
 * 9. App shell: landmarks, tabpanel, skip link, loading state
 * ================================================================== */

describe('dashboard shell :: app shell', () => {
    test('loading state is an obsidian status region with the mono connection message', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { App } = await loadRuntime();
        const html = renderToStaticMarkup(React.createElement(App));
        assert.ok(/role="status"/.test(html), 'the loading region must be a status region');
        // Scoped to the status element's OWN attributes: a blanket check across
        // the whole document would misfire the first time anything else in this
        // view legitimately needs a label.
        const status = (html.match(/<[a-z]+[^>]*role="status"[^>]*>/) || [])[0];
        assert.ok(status, 'the role="status" element itself must be findable');
        assert.ok(!/aria-label=/.test(status), 'an aria-label on the status region would suppress the connection message it names');
        assert.ok(!/aria-live=/.test(status), 'role="status" already implies aria-live="polite"');
        assert.ok(html.includes('Connecting to .vibe/project.db (SQLite)...'));
        assert.ok(/font-mono/.test(html), 'the connection message must be monospace');
        assert.ok(/bg-obsidian/.test(html));
        assert.ok(!/bg-slate-950/.test(html), 'the loading screen must not repaint over the obsidian token');
    });

    test('loaded shell exposes labelled main and footer landmarks', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { App } = await loadRuntime();
        const html = renderToStaticMarkup(React.createElement(App, { initialLoading: false }));
        const main = (html.match(/<main[^>]*>/) || [])[0];
        const footer = (html.match(/<footer[^>]*>/) || [])[0];
        assert.ok(main && footer, 'both landmarks must render');
        const mainLabel = (main.match(/aria-label="([^"]+)"/) || [])[1];
        const footerLabel = (footer.match(/aria-label="([^"]+)"/) || [])[1];
        assert.ok(mainLabel, '<main> needs a descriptive label');
        assert.ok(footerLabel, '<footer> needs a descriptive label');
        assert.ok(!/^\s*main\b|content$/i.test(mainLabel), 'the label must not restate the landmark role');
        assert.ok(!/footer|content information/i.test(footerLabel), 'the label must not restate the landmark role');
        assert.ok(!/role="main"/.test(html), '<main> already has the main role');
    });

    test('aria-controls resolves to a real tabpanel inside main', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { App, SURFACE_PANEL_ID, tabLabel } = await loadRuntime();
        const html = renderToStaticMarkup(React.createElement(App, { initialLoading: false }));
        const panel = (html.match(new RegExp(`<div[^>]*id="${SURFACE_PANEL_ID}"[^>]*>`)) || [])[0];
        assert.ok(panel, `no element with id="${SURFACE_PANEL_ID}" — aria-controls would dangle`);
        assert.ok(/role="tabpanel"/.test(panel), 'the aria-controls target must be a real tabpanel');
        assert.ok(/tabindex="-1"/.test(panel), 'the panel must be programmatically focusable for the skip link');
        // labelled from the active tab, not aria-labelledby (which could point at
        // the display:none copy of the tab)
        assert.ok(panel.includes(`aria-label="${tabLabel('overview')} surface"`), `panel label wrong: ${panel}`);
        assert.ok(!/aria-labelledby/.test(panel));
        const mainIdx = html.indexOf('<main');
        const panelIdx = html.indexOf(`id="${SURFACE_PANEL_ID}"`);
        assert.ok(mainIdx >= 0 && panelIdx > mainIdx, 'the tabpanel must live inside the main landmark');
    });

    test('a skip link targets the surface panel and is the first focusable element', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { App, SURFACE_PANEL_ID } = await loadRuntime();
        const html = renderToStaticMarkup(React.createElement(App, { initialLoading: false }));
        const link = (html.match(/<a[^>]*>/) || [])[0];
        assert.ok(link, 'no skip link rendered');
        assert.ok(link.includes(`href="#${SURFACE_PANEL_ID}"`), `skip link must target the panel: ${link}`);
        assert.ok(/\bsr-only\b/.test(link) && /focus:not-sr-only/.test(link), 'the skip link must reveal itself on focus');
        assert.ok(html.indexOf('<a ') < html.indexOf('<header'), 'the skip link must precede the header');
    });

    test('the app root paints the obsidian token, not bg-slate-950', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { App } = await loadRuntime();
        const html = renderToStaticMarkup(React.createElement(App, { initialLoading: false }));
        const root = (html.match(/<div[^>]*>/) || [])[0];
        assert.ok(/bg-obsidian/.test(root) && /text-ink/.test(root), `root shell classes wrong: ${root}`);
        // SUPPLEMENTARY: source grep, catching bg-slate-950 on branches this
        // render does not reach.
        assert.strictEqual(countMatches(read(APP_SRC), /bg-slate-950/g), 0);
    });

    test('the tabpanel label tracks the active surface', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { tabLabel, TABS } = await loadRuntime();
        assert.strictEqual(tabLabel('sql'), 'SQL Console');
        assert.strictEqual(tabLabel('nope'), 'nope');
        // SUPPLEMENTARY: source grep. The rendered label is already asserted
        // above; this pins that it is *derived*, not a hardcoded string that
        // happens to match on the default surface.
        const src = read(APP_SRC);
        assert.ok(/aria-label={`\${tabLabel\((?:activeTab|resolvedActiveTab)\)} surface`}/.test(src), 'the panel label must derive from the active tab');
        assert.ok(TABS.length === 8);
    });

    // SUPPLEMENTARY: source greps throughout. These are refactor guards on
    // App.jsx's data plumbing, which this suite never executes (no HTTP server,
    // effects do not run under renderToStaticMarkup). A failure here means "the
    // shape changed, re-check it", not "a behaviour regressed".
    test('App still owns the envelope helper and the six fetches', () => {
        const src = read(APP_SRC);
        assert.ok(/const unwrap = \(res\) =>/.test(src), 'unwrap() must be preserved');
        for (const ep of ['/api/projects', '/api/sprints', '/api/epics', '/api/stories', '/api/invariants', '/api/persona-logs']) {
            assert.ok(src.includes(`fetch('${ep}')`) || src.includes(ep), `missing data fetch for ${ep}`);
        }
        for (const h of ['handleUpdateStoryStatus', 'handleCreateEpic', 'handleCreateStory', 'handleCreateInvariant', 'handleProjectCreated']) {
            assert.ok(src.includes(h), `missing mutation handler ${h}`);
        }
        // all seven non-shell surfaces plus the modal remain wired
        for (const c of ['OverviewTab', 'KanbanTab', 'EpicsTab', 'WorkflowsTab', 'InvariantsTab', 'PersonaLogsTab', 'MasterPromptTab', 'SqlConsoleTab', 'NewProjectModal']) {
            assert.ok(src.includes(`<${c}`), `${c} is no longer rendered`);
        }
    });

    // SUPPLEMENTARY: source greps. Note `${p}=` matches anywhere in App.jsx,
    // not specifically on the <Header> element — a coarse guard, kept because
    // it still catches a prop being dropped outright.
    test('Header receives all seven props from App', () => {
        const src = read(APP_SRC);
        for (const p of ['activeTab', 'setActiveTab', 'projects', 'currentProjectId', 'onSelectProject', 'onNewProjectClick', 'onNewStoryClick']) {
            assert.ok(new RegExp(`${p}=`).test(src), `Header prop ${p} is missing`);
        }
        assert.ok(/onNewProjectClick={\(\) => setIsNewProjectModalOpen\(true\)}/.test(src));
        assert.ok(/onNewStoryClick={\(\) => setActiveTab\('epics'\)}/.test(src));
    });
});

/* ================================================================== *
 * 10. Design tokens & cascade layers in src/index.css
 * ================================================================== */

describe('dashboard shell :: theme tokens and cascade layers', () => {
    test('exactly one @theme block defines the palette and the three typefaces', () => {
        const css = readCss();
        assert.strictEqual(countMatches(css, /@theme\b/g), 1, 'tokens must live in exactly one place');
        const theme = requireBlock(css, '@theme', 'the @theme token block is missing from src/index.css');
        const expected = {
            '--color-obsidian': '#090d16',
            '--color-glass': 'rgba(15, 23, 42, 0.75)',
            '--color-glass-border': 'rgba(255, 255, 255, 0.08)',
            '--color-primary': '#6366f1',
            '--color-accent': '#a855f7',
            '--color-highlight': '#06b6d4',
            '--color-ink': '#f1f5f9',
        };
        for (const [token, value] of Object.entries(expected)) {
            const m = theme.body.match(new RegExp(`${token}\\s*:\\s*([^;]+);`));
            assert.ok(m, `missing token ${token}`);
            assert.strictEqual(m[1].trim(), value, `${token} must be ${value}`);
        }
        assert.ok(/--font-sans:\s*'Plus Jakarta Sans'/.test(theme.body));
        assert.ok(/--font-display:\s*'Outfit'/.test(theme.body));
        assert.ok(/--font-mono:\s*'JetBrains Mono'/.test(theme.body));
    });

    test(':focus-visible sits inside @layer base', () => {
        const css = readCss();
        const base = requireBlock(css, '@layer base', 'the @layer base block is missing from src/index.css');
        assert.ok(/:focus-visible\s*\{/.test(base.body), ':focus-visible must be declared inside @layer base');
        assert.ok(/outline:\s*2px solid var\(--color-primary\)/.test(base.body), 'a 2px indigo ring is required');
        assert.ok(/outline-offset:\s*2px/.test(base.body), 'the ring must be offset from the obsidian surface');
        // and nowhere else — unlayered it would outrank every Tailwind utility
        assert.strictEqual(
            countMatches(css, /:focus-visible\s*\{/g),
            countMatches(base.body, /:focus-visible\s*\{/g),
            'an unlayered :focus-visible rule would defeat focus-visible:outline-none and flatten rounded-*'
        );
    });

    test('the scrollbar fallback is layered and scoped to html', () => {
        const css = readCss();
        const base = requireBlock(css, '@layer base');
        assert.ok(/html\s*\{[^}]*scrollbar-width:\s*thin/.test(base.body), 'the fallback must be inside @layer base on html');
        assert.strictEqual(
            countMatches(css, /\*\s*\{\s*[^}]*scrollbar-width/g),
            0,
            'an unlayered `* { scrollbar-width }` outranks .scrollbar-none and disables ::-webkit-scrollbar styling'
        );
        assert.ok(/scrollbar-color:/.test(base.body), 'a scrollbar-color fallback is required for non-WebKit browsers');
        assert.ok(/::-webkit-scrollbar\s*\{/.test(base.body), 'the WebKit scrollbar skin belongs in the same layer');
    });

    test('.scrollbar-none is a real utility that outranks the base fallback', () => {
        const css = readCss();
        const util = requireBlock(css, '@utility scrollbar-none', '.scrollbar-none must be declared with @utility so it lands in the utilities layer');
        assert.ok(/scrollbar-width:\s*none/.test(util.body));
        assert.ok(/::-webkit-scrollbar\s*\{\s*display:\s*none/.test(util.body));
        const base = requireBlock(css, '@layer base');
        assert.ok(util.start > base.end, 'the utility must not be nested inside @layer base');
    });

    test('a prefers-reduced-motion block neutralises the spinner and tab transitions', () => {
        const css = readCss();
        const idx = css.indexOf('@media (prefers-reduced-motion: reduce)');
        assert.ok(idx >= 0, 'a prefers-reduced-motion block is required');
        const base = requireBlock(css, '@layer base');
        assert.ok(idx > base.end, 'layered inside base it would lose to the animate-spin / transition-all utilities');
        const block = requireBlock(css, '@media (prefers-reduced-motion: reduce)');
        assert.ok(/animation-duration:\s*0\.01ms\s*!important/.test(block.body));
        assert.ok(/transition-duration:\s*0\.01ms\s*!important/.test(block.body));
    });

    test('the base layer and .glass-panel consume the tokens', () => {
        const css = readCss();
        const base = requireBlock(css, '@layer base');
        assert.ok(/background-color:\s*var\(--color-obsidian\)/.test(base.body));
        assert.ok(/color:\s*var\(--color-ink\)/.test(base.body));
        assert.ok(/font-family:\s*var\(--font-sans\)/.test(base.body));
        assert.ok(/font-family:\s*var\(--font-display\)/.test(base.body));
        assert.ok(/font-family:\s*var\(--font-mono\)/.test(base.body));
        const glass = requireBlock(css, '.glass-panel {');
        assert.ok(/background:\s*var\(--color-glass\)/.test(glass.body));
        assert.ok(/border:\s*1px solid var\(--color-glass-border\)/.test(glass.body));
    });

    // SUPPLEMENTARY: source grep. A hex literal is invisible in rendered markup
    // once Tailwind has processed it, so only the source can be checked.
    test('components introduce no raw hex colors', () => {
        for (const file of [APP_SRC, HEADER_SRC]) {
            assert.strictEqual(countMatches(read(file), /#[0-9a-fA-F]{6}\b/g), 0, `${path.basename(file)} must use tokens, not hex literals`);
        }
    });
});

/* ================================================================== *
 * 11. index.html
 * ================================================================== */

describe('dashboard shell :: document shell', () => {
    test('<body> paints the obsidian and ink tokens', () => {
        const html = read(HTML_SRC);
        const body = (html.match(/<body[^>]*>/) || [])[0];
        assert.ok(body, '<body> not found');
        assert.ok(/\bbg-obsidian\b/.test(body), 'bg-slate-950 on <body> defeats the #090d16 base rule');
        assert.ok(/\btext-ink\b/.test(body));
        assert.ok(!/bg-slate-950/.test(body));
        assert.ok(!/text-slate-100/.test(body), 'the ink token must have exactly one name');
        assert.ok(/\bfont-sans\b/.test(body));
    });

    test('all three Google typefaces are loaded', () => {
        const html = read(HTML_SRC);
        for (const family of ['Outfit', 'Plus+Jakarta+Sans', 'JetBrains+Mono']) {
            assert.ok(html.includes(family), `missing webfont ${family}`);
        }
    });
});

/* ================================================================== *
 * 12. Contrast — every foreground token, not just the one that passes
 * ================================================================== */

describe('dashboard shell :: WCAG AAA contrast', () => {
    test('the contrast maths reproduces the measured reference values', () => {
        const expectations = [
            ['#f1f5f9', 17.7], // slate-100 / ink
            ['#a5b4fc', 9.7],  // indigo-300
            ['#94a3b8', 7.5],  // slate-400
            ['#818cf8', 6.5],  // indigo-400 — below AAA
            ['#64748b', 4.0],  // slate-500 — fails even AA
        ];
        for (const [hex, expected] of expectations) {
            const actual = contrast(hex, OBSIDIAN);
            assert.ok(Math.abs(actual - expected) < 0.15, `${hex} on ${OBSIDIAN}: expected ~${expected}, got ${actual.toFixed(2)}`);
        }
        assert.ok(contrast('#818cf8', OBSIDIAN) < AAA_FLOOR);
        assert.ok(contrast('#64748b', OBSIDIAN) < 4.5);
    });

    test('every text-* token in the shell files clears 7:1 on the obsidian surface', () => {
        const offenders = [];
        const checked = [];
        for (const file of SHELL_FILES) {
            for (const token of collectTextUtilities(read(file))) {
                if (NON_COLOR_TEXT_UTILITIES.has(token)) continue;
                const hex = PALETTE[token];
                assert.ok(
                    hex,
                    `unknown foreground token "text-${token}" in ${path.basename(file)} — add it to PALETTE or ` +
                    'NON_COLOR_TEXT_UTILITIES; this suite is not allowed to skip tokens it does not recognise'
                );
                const ratio = contrast(hex, OBSIDIAN);
                checked.push(`${path.basename(file)}:text-${token}=${ratio.toFixed(2)}`);
                if (ratio < AAA_FLOOR) offenders.push(`${path.basename(file)}: text-${token} (${hex}) = ${ratio.toFixed(2)}:1`);
            }
        }
        assert.ok(checked.length >= 6, `expected the enumeration to find real tokens, found ${checked.length}`);
        assert.deepStrictEqual(offenders, [], `foreground below the WCAG AAA floor:\n  ${offenders.join('\n  ')}`);
    });

    test('the two known-bad tokens appear nowhere in the shell', () => {
        for (const file of SHELL_FILES) {
            const src = read(file);
            assert.strictEqual(countMatches(src, /(?<![\w-])text-slate-500(?![\w-])/g), 0, `text-slate-500 is 4.08:1 — fails AA (${path.basename(file)})`);
            assert.strictEqual(countMatches(src, /(?<![\w-])text-indigo-400(?![\w-])/g), 0, `text-indigo-400 is 6.51:1 — below AAA (${path.basename(file)})`);
        }
    });

    test('gradient-clipped text stops also clear 7:1', () => {
        const src = read(HEADER_SRC);
        const lines = src.split('\n').filter((l) => l.includes('bg-clip-text'));
        assert.ok(lines.length > 0, 'expected the gradient logotype');
        let stops = 0;
        for (const line of lines) {
            assert.ok(/text-transparent/.test(line), 'bg-clip-text must be paired with text-transparent');
            GRADIENT_STOP_RE.lastIndex = 0;
            let m;
            while ((m = GRADIENT_STOP_RE.exec(line)) !== null) {
                const hex = PALETTE[m[1]];
                assert.ok(hex, `unknown gradient stop "${m[1]}"`);
                const ratio = contrast(hex, OBSIDIAN);
                assert.ok(ratio >= AAA_FLOOR, `gradient text stop ${m[1]} is ${ratio.toFixed(2)}:1 on obsidian`);
                stops++;
            }
        }
        assert.ok(stops >= 3, `expected the three logotype stops, found ${stops}`);
    });

    test('text-transparent is only ever used with bg-clip-text', () => {
        for (const file of SHELL_FILES) {
            const src = read(file);
            const lines = src.split('\n').filter((l) => /(?<![\w-])text-transparent(?![\w-])/.test(l));
            lines.forEach((l) => assert.ok(/bg-clip-text/.test(l), `invisible text in ${path.basename(file)}: ${l.trim()}`));
        }
    });
});
