/**
 * Story 3.3 — epics, stories and invariants management surfaces.
 *
 * Same zero-dependency harness as `test/dashboard-shell.test.js` and
 * `test/overview-tab.test.js`: the repo has no jsdom / testing-library /
 * vitest and must not gain any, so the real `.jsx` modules are loaded through
 * the already-installed Vite runtime (`vite.runnerImport`) and rendered with
 * `react-dom/server`. No HTTP server is spawned.
 *
 * `EpicsTab` and `InvariantsTab` DO hold hooks — the open/closed state of their
 * modals is genuinely local UI state. So, unlike `Header` and `OverviewTab`,
 * they cannot be invoked as plain functions. Every decision that a test needs
 * to drive therefore lives in an exported pure function instead:
 *
 *   - `submitEpicForm` / `submitStoryForm` / `submitInvariantForm` own the
 *     validate → build-payload → invoke-callback sequence, so the exact POST
 *     body and the "reject without calling the API" path are directly testable.
 *   - `handleDialogKeyDown` owns Escape-to-close and the Tab focus trap, exactly
 *     as `Header.handleTabKeyDown` owns the arrow-key tab pattern.
 *   - `postEntity` (exported from `App.jsx`) owns the fetch + refresh contract,
 *     driven here by a fake `fetchImpl` rather than a live server.
 *
 * The components themselves are asserted from real server-rendered markup: the
 * closed-modal baseline, the epic/story/invariant lists, the empty states, and
 * the dialog markup rendered via the `initialModal` render seam.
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
const EPICS_SRC = path.join(ROOT, 'src', 'components', 'EpicsTab.jsx');
const INVARIANTS_SRC = path.join(ROOT, 'src', 'components', 'InvariantsTab.jsx');
const MODAL_SRC = path.join(ROOT, 'src', 'components', 'Modal.jsx');
const APP_SRC = path.join(ROOT, 'src', 'App.jsx');

// Every file this story owns. Contrast and focus rules are enumerated across all.
const SURFACE_FILES = [EPICS_SRC, INVARIANTS_SRC, MODAL_SRC];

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
                    'vite.runnerImport is unavailable — the epics/invariants suite cannot render real ' +
                    'components. Fix the toolchain; do not downgrade these assertions to source-regex checks.'
                );
            }
            const [epics, invariants, modal, app] = await Promise.all([
                vite.runnerImport(moduleId(EPICS_SRC)),
                vite.runnerImport(moduleId(INVARIANTS_SRC)),
                vite.runnerImport(moduleId(MODAL_SRC)),
                vite.runnerImport(moduleId(APP_SRC)),
            ]);

            const required = {
                'EpicsTab.jsx': [epics.module, ['default', 'validateEpicForm', 'buildEpicPayload', 'submitEpicForm',
                    'validateStoryForm', 'buildStoryPayload', 'submitStoryForm', 'groupStoriesByEpic',
                    'normalizePersonaHandle', 'toPriority']],
                'InvariantsTab.jsx': [invariants.module, ['default', 'validateInvariantForm', 'buildInvariantPayload',
                    'submitInvariantForm', 'groupInvariantsByCategory', 'normalizeCategory']],
                'Modal.jsx': [modal.module, ['default', 'Field', 'handleDialogKeyDown', 'focusableWithin']],
                'App.jsx': [app.module, ['default', 'postEntity', 'buildMutationBody']],
            };
            for (const [file, [mod, names]] of Object.entries(required)) {
                for (const name of names) {
                    if (typeof mod[name] !== 'function' && typeof mod[name] !== 'object') {
                        throw new Error(`${file} must export ${name}()`);
                    }
                }
            }

            return {
                EpicsTab: epics.module.default,
                InvariantsTab: invariants.module.default,
                Modal: modal.module.default,
                epicsModule: epics.module,
                invariantsModule: invariants.module,
                modalModule: modal.module,
                appModule: app.module,
            };
        })();
    }
    return runtimePromise;
}

/* ------------------------------------------------------------------ *
 * Fixtures
 * ------------------------------------------------------------------ */

const EPICS = [
    { id: 'e1', epic_key: 'EPIC-0001', title: 'Context Engine', summary: 'SQLite spine', priority: 1, status: 'IN_PROGRESS' },
    { id: 'e2', epic_key: 'EPIC-0002', title: 'REST Surface', summary: 'Express API', priority: 2, status: 'BACKLOG' },
    { id: 'e3', epic_key: 'EPIC-0003', title: 'Empty Epic', summary: '', priority: 3, status: 'BACKLOG' },
];

const STORIES = [
    { id: 's1', epic_id: 'e1', story_key: 'STORY-101', title: 'DDL scaffolder', user_story_text: 'As a dev I want DDL', status: 'DONE', assigned_persona: 'amelia' },
    { id: 's2', epic_id: 'e1', story_key: 'STORY-102', title: 'Prompt bridge', user_story_text: 'As a dev I want a bridge', status: 'IN_PROGRESS', assigned_persona: 'winston' },
    { id: 's3', epic_id: 'e2', story_key: 'STORY-201', title: 'Entity APIs', user_story_text: 'As a dev I want CRUD', status: 'IN_REVIEW', assigned_persona: 'mary' },
    { id: 's4', epic_id: 'e2', story_key: 'STORY-202', title: 'Task APIs', user_story_text: 'As a dev I want tasks', status: 'BACKLOG', assigned_persona: 'john' },
];

const INVARIANTS = [
    { id: 'inv_1', category: 'TECH_STACK', rule_title: 'Mandatory SQLite WAL Mode', rule_description: 'PRAGMA journal_mode = WAL', rationale: 'Concurrent reads' },
    { id: 'inv_2', category: 'DATA_MODEL', rule_title: 'Foreign keys enforced', rule_description: 'PRAGMA foreign_keys = ON', rationale: '' },
    { id: 'inv_3', category: 'SECURITY', rule_title: 'Localhost binding only', rule_description: 'Never bind 0.0.0.0', rationale: 'No remote exposure' },
    { id: 'inv_4', category: 'API', rule_title: 'Envelope responses', rule_description: 'Always { ok, data }', rationale: null },
    { id: 'inv_5', category: 'AI_PROTOCOL', rule_title: 'Audit every mutation', rule_description: 'Insert into persona_logs', rationale: 'Traceability' },
];

function epicsProps(overrides = {}) {
    return Object.assign(
        { epics: EPICS, stories: STORIES, onCreateEpic: () => { }, onCreateStory: () => { } },
        overrides
    );
}

function invariantsProps(overrides = {}) {
    return Object.assign({ invariants: INVARIANTS, onCreateInvariant: () => { } }, overrides);
}

function renderEpics(overrides) {
    return loadRuntime().then(({ EpicsTab }) =>
        renderToStaticMarkup(React.createElement(EpicsTab, epicsProps(overrides)))
    );
}

function renderInvariants(overrides) {
    return loadRuntime().then(({ InvariantsTab }) =>
        renderToStaticMarkup(React.createElement(InvariantsTab, invariantsProps(overrides)))
    );
}

/* ------------------------------------------------------------------ *
 * DOM doubles for the focus-trap contract
 * ------------------------------------------------------------------ */

/** A minimal element stand-in: `focus()` records itself on the shared log. */
function fakeFocusable(name, focused, extra = {}) {
    return Object.assign(
        {
            name,
            focus() { focused.push(name); },
            hasAttribute: () => false,
            getAttribute: () => null,
        },
        extra
    );
}

/** A dialog whose `querySelectorAll` answers the given focusable list. */
function fakeDialog(items) {
    return { querySelectorAll: () => items };
}

/** `modifiers` mirrors the real KeyboardEvent flags (altKey, ctrlKey, ...). */
function fireKey(handler, { key, target, currentTarget, onClose, ...modifiers }) {
    let prevented = false;
    const result = handler(
        Object.assign(
            { key, target, currentTarget, preventDefault() { prevented = true; }, stopPropagation() { } },
            modifiers
        ),
        onClose
    );
    return { prevented, result };
}

/* ------------------------------------------------------------------ *
 * Contrast maths (WCAG 2.x relative luminance) — mirrors the sibling suites
 * ------------------------------------------------------------------ */

const OBSIDIAN = '#090d16';
const AAA_FLOOR = 7;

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

// Every colour token that may legitimately appear as a `text-*` utility on
// these surfaces. An unknown token is a HARD FAILURE, not a skip.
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
    'rose-300': '#fda4af',
    // The Ready for Dev status badge, matching the Kanban lane tint.
    'sky-300': '#7dd3fc',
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

describe('epics & invariants :: test runtime', () => {
    test('vite.runnerImport renders the real surface modules', { timeout: RUNTIME_TIMEOUT }, async () => {
        const vite = await import('vite');
        assert.strictEqual(
            typeof vite.runnerImport,
            'function',
            'vite.runnerImport must exist; this suite is not allowed to fall back to source-regex mode'
        );
        const { EpicsTab, InvariantsTab, Modal } = await loadRuntime();
        assert.strictEqual(typeof EpicsTab, 'function');
        assert.strictEqual(typeof InvariantsTab, 'function');
        assert.strictEqual(typeof Modal, 'function');

        const epicsHtml = await renderEpics();
        assert.ok(epicsHtml.startsWith('<div'), 'EpicsTab must server-render real markup');
        assert.ok(epicsHtml.includes('<svg'), 'Lucide icons must actually render (runtime, not regex)');

        const invHtml = await renderInvariants();
        assert.ok(invHtml.startsWith('<div'), 'InvariantsTab must server-render real markup');
        assert.ok(invHtml.includes('<svg'));
    });
});

/* ================================================================== *
 * 2. Epic form contract — AC #2, #5
 * ================================================================== */

describe('epics surface :: epic form', () => {
    test('validateEpicForm requires a non-empty title and summary', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { validateEpicForm } = (await loadRuntime()).epicsModule;

        assert.deepStrictEqual(validateEpicForm({ title: 'Auth', summary: 'Login and roles' }), { valid: true, errors: {} });

        for (const blank of ['', '   ', '\t\n', undefined, null]) {
            const r = validateEpicForm({ title: blank, summary: 'ok' });
            assert.strictEqual(r.valid, false, `title ${JSON.stringify(blank)} must be rejected`);
            assert.ok(r.errors.title, 'a rejected title needs a human-readable message');
        }
        // AC #5 names Title and Summary/Description as the enforced non-empty fields
        const noSummary = validateEpicForm({ title: 'Auth', summary: '   ' });
        assert.strictEqual(noSummary.valid, false, 'AC #5 requires a non-empty summary');
        assert.ok(noSummary.errors.summary);

        assert.strictEqual(validateEpicForm().valid, false, 'a missing values object must not throw');
        assert.strictEqual(validateEpicForm(null).valid, false);
    });

    test('toPriority always yields the integer the REST layer demands', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { toPriority } = (await loadRuntime()).epicsModule;
        // POST /api/epics 400s unless Number.isInteger(priority) — a select whose
        // value arrives as the string "1" must never reach the wire as "1".
        assert.strictEqual(toPriority('1'), 1);
        assert.strictEqual(toPriority(3), 3);
        for (const bad of [undefined, null, '', 'abc', NaN, Infinity, {}, 2.5, 0, -1, 99]) {
            const p = toPriority(bad);
            assert.ok(Number.isInteger(p), `toPriority(${String(bad)}) produced ${p}, which is not an integer`);
            assert.ok(p >= 1 && p <= 5, `toPriority(${String(bad)}) produced out-of-range ${p}`);
        }
    });

    test('buildEpicPayload trims and matches the POST /api/epics contract', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { buildEpicPayload } = (await loadRuntime()).epicsModule;
        const payload = buildEpicPayload({ title: '  Auth  ', summary: '  Login  ', priority: '1' });
        assert.deepStrictEqual(payload, { title: 'Auth', summary: 'Login', priority: 1 });
        assert.deepStrictEqual(
            Object.keys(payload).sort(),
            ['priority', 'summary', 'title'],
            'the epic payload must carry exactly the fields the endpoint reads'
        );
    });

    test('submitEpicForm calls back only when valid, and never throws without one', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { submitEpicForm } = (await loadRuntime()).epicsModule;

        const seen = [];
        const ok = submitEpicForm({ title: ' Auth ', summary: 'Login', priority: '2' }, (p) => seen.push(p));
        assert.strictEqual(ok.ok, true);
        assert.deepStrictEqual(seen, [{ title: 'Auth', summary: 'Login', priority: 2 }]);

        const rejected = submitEpicForm({ title: '  ', summary: '' }, (p) => seen.push(p));
        assert.strictEqual(rejected.ok, false);
        assert.ok(rejected.errors.title && rejected.errors.summary);
        assert.strictEqual(seen.length, 1, 'an invalid form must not reach the API');

        assert.doesNotThrow(() => submitEpicForm({ title: 'A', summary: 'B' }));
        assert.doesNotThrow(() => submitEpicForm({ title: 'A', summary: 'B' }, null));
    });
});

/* ================================================================== *
 * 3. Story form contract — AC #2, #5
 * ================================================================== */

describe('epics surface :: story form', () => {
    test('validateStoryForm enforces all four fields the endpoint requires', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { validateStoryForm } = (await loadRuntime()).epicsModule;
        const good = { epic_id: 'e1', title: 'T', user_story_text: 'As a dev...', acceptance_criteria: 'Given...' };
        assert.deepStrictEqual(validateStoryForm(good, EPICS), { valid: true, errors: {} });

        // POST /api/stories 400s on each of these independently
        for (const field of ['title', 'user_story_text', 'acceptance_criteria']) {
            const r = validateStoryForm({ ...good, [field]: '   ' }, EPICS);
            assert.strictEqual(r.valid, false, `${field} must be required`);
            assert.ok(r.errors[field], `${field} needs a human-readable message`);
        }
    });

    test('the parent epic must exist, and an empty epic list is its own message', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { validateStoryForm } = (await loadRuntime()).epicsModule;
        const base = { title: 'T', user_story_text: 'U', acceptance_criteria: 'A' };

        assert.ok(validateStoryForm({ ...base, epic_id: '' }, EPICS).errors.epic_id, 'a blank epic must be rejected');
        assert.ok(
            validateStoryForm({ ...base, epic_id: 'ghost' }, EPICS).errors.epic_id,
            'an epic id that names no epic must be rejected before the POST 400s'
        );

        const noEpics = validateStoryForm({ ...base, epic_id: '' }, []);
        assert.strictEqual(noEpics.valid, false);
        assert.match(noEpics.errors.epic_id, /epic/i, 'the empty-epic-list case needs its own guidance');

        // an epic row with no id must never be matched by a blank/absent epic_id
        assert.ok(validateStoryForm({ ...base, epic_id: '' }, [{ epic_key: 'EPIC-X' }]).errors.epic_id);
    });

    test('normalizePersonaHandle accepts the five BMAD handles and nothing else', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { normalizePersonaHandle, PERSONA_OPTIONS } = (await loadRuntime()).epicsModule;
        assert.deepStrictEqual(
            PERSONA_OPTIONS.map((p) => p.handle),
            ['amelia', 'winston', 'mary', 'john', 'paige'],
            'the persona dropdown options must be preserved exactly'
        );
        assert.strictEqual(normalizePersonaHandle('@Winston'), 'winston');
        assert.strictEqual(normalizePersonaHandle('  MARY '), 'mary');
        assert.strictEqual(normalizePersonaHandle('paige'), 'paige');
        for (const bad of [undefined, null, '', 'sisyphus', 42, {}]) {
            assert.strictEqual(normalizePersonaHandle(bad), 'amelia', `${String(bad)} must fall back to the default persona`);
        }
    });

    test('buildStoryPayload matches the POST /api/stories contract exactly', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { buildStoryPayload } = (await loadRuntime()).epicsModule;
        const payload = buildStoryPayload({
            epic_id: ' e1 ', title: ' T ', user_story_text: ' U ', acceptance_criteria: ' A ', assigned_persona: '@Winston',
        });
        assert.deepStrictEqual(payload, {
            epic_id: 'e1', title: 'T', user_story_text: 'U', acceptance_criteria: 'A', assigned_persona: 'winston',
        });
    });

    test('submitStoryForm calls back only when valid', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { submitStoryForm } = (await loadRuntime()).epicsModule;
        const seen = [];
        const good = { epic_id: 'e2', title: 'T', user_story_text: 'U', acceptance_criteria: 'A', assigned_persona: 'john' };

        assert.strictEqual(submitStoryForm(good, EPICS, (p) => seen.push(p)).ok, true);
        assert.deepStrictEqual(seen, [{ ...good }]);

        assert.strictEqual(submitStoryForm({ ...good, title: '' }, EPICS, (p) => seen.push(p)).ok, false);
        assert.strictEqual(seen.length, 1, 'an invalid form must not reach the API');
        assert.strictEqual(submitStoryForm(good, [], (p) => seen.push(p)).ok, false, 'no epics means no story');
        assert.strictEqual(seen.length, 1);

        assert.doesNotThrow(() => submitStoryForm(good, EPICS));
    });
});

/* ================================================================== *
 * 4. Epic/story grouping — AC #1
 * ================================================================== */

describe('epics surface :: story breakdown', () => {
    test('groups every story under its epic and reports the counts', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { groupStoriesByEpic } = (await loadRuntime()).epicsModule;
        const { groups, orphanStories } = groupStoriesByEpic(EPICS, STORIES);
        assert.deepStrictEqual(
            groups.map((g) => [g.key, g.stories.length]),
            [['EPIC-0001', 2], ['EPIC-0002', 2], ['EPIC-0003', 0]]
        );
        assert.deepStrictEqual(orphanStories, [], 'every fixture story belongs to an epic');
        assert.strictEqual(groups[0].title, 'Context Engine');
        assert.strictEqual(groups[0].priority, 1);
    });

    test('an epic with no id does not absorb every unassigned story', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { groupStoriesByEpic } = (await loadRuntime()).epicsModule;
        const { groups, orphanStories } = groupStoriesByEpic(
            [{ epic_key: 'EPIC-ORPHAN', title: 'No id' }],
            [{ id: 'x1', title: 'A' }, { id: 'x2', epic_id: undefined, title: 'B' }]
        );
        assert.strictEqual(groups[0].stories.length, 0, 'undefined === undefined must not be treated as a match');
        assert.strictEqual(orphanStories.length, 2, 'stories with no reachable epic must still be surfaced');
    });

    test('a story whose epic was deleted is surfaced, never silently dropped', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { groupStoriesByEpic } = (await loadRuntime()).epicsModule;
        const { groups, orphanStories } = groupStoriesByEpic(EPICS, [
            ...STORIES,
            { id: 's9', epic_id: 'deleted-epic', story_key: 'STORY-999', title: 'Orphan' },
        ]);
        assert.strictEqual(groups.reduce((n, g) => n + g.stories.length, 0), 4);
        assert.deepStrictEqual(orphanStories.map((s) => s.id), ['s9']);
    });

    test('null, malformed and missing inputs never throw', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { groupStoriesByEpic } = (await loadRuntime()).epicsModule;
        for (const input of [[undefined, undefined], [null, null], ['nope', 7], [{}, false]]) {
            const r = groupStoriesByEpic(input[0], input[1]);
            assert.deepStrictEqual(r.groups, []);
            assert.deepStrictEqual(r.orphanStories, []);
        }
        const withHoles = groupStoriesByEpic([null, EPICS[0], undefined], [null, STORIES[0]]);
        assert.strictEqual(withHoles.groups.length, 1, 'null rows must be dropped, not counted');
        assert.strictEqual(withHoles.groups[0].stories.length, 1);
    });
});

/* ================================================================== *
 * 5. Epics surface rendering — AC #1, #5
 * ================================================================== */

describe('epics surface :: rendering', () => {
    test('renders every epic with key, priority pill and story count', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderEpics();
        for (const epic of EPICS) {
            assert.ok(html.includes(epic.epic_key), `missing epic key ${epic.epic_key}`);
            assert.ok(html.includes(epic.title), `missing epic title ${epic.title}`);
        }
        assert.ok(/Priority P1/.test(html), 'AC #1 requires the priority pill');
        assert.ok(/2 Stories/.test(html), 'AC #1 requires the story breakdown count');
        assert.ok(/0 Stories/.test(html), 'an epic with no stories must still report its count');
    });

    test('renders every story with key, quote, persona handle and status badge', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderEpics();
        for (const story of STORIES) {
            assert.ok(html.includes(story.story_key), `missing story key ${story.story_key}`);
            assert.ok(html.includes(story.title), `missing story title ${story.title}`);
            assert.ok(html.includes(`@${story.assigned_persona}`), `missing persona @${story.assigned_persona}`);
        }
        assert.ok(html.includes('As a dev I want DDL'), 'the user story text must be rendered');
        for (const status of ['DONE', 'IN_PROGRESS', 'IN_REVIEW', 'BACKLOG']) {
            assert.ok(html.includes(status), `missing status badge ${status}`);
        }
    });

    test('story status is never conveyed by badge colour alone', { timeout: RUNTIME_TIMEOUT }, async () => {
        // WCAG 1.4.1 — the four badges differ only in tint, so the label itself
        // must be the status text (it is), and the epic status must read the same.
        const html = await renderEpics({ stories: [{ id: 'x', epic_id: 'e1', story_key: 'S', title: 'T', status: 'IN_REVIEW', assigned_persona: 'mary' }] });
        assert.ok(html.includes('IN_REVIEW'));
        assert.ok(!/undefined/.test(html), 'no undefined may reach the DOM');
    });

    test('an unknown story status still renders with a readable badge', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderEpics({ stories: [{ id: 'x', epic_id: 'e1', story_key: 'S', title: 'T', status: 'WEIRD' }] });
        assert.ok(html.includes('WEIRD'), 'an unrecognised status must not vanish');
        assert.ok(!/undefined/.test(html));
    });

    test('an empty epic list renders a human-readable empty state', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderEpics({ epics: [], stories: [] });
        assert.ok(/no epics/i.test(html), 'an empty epic list needs an empty state, not a bare panel');
        assert.ok(!/undefined/.test(html));
    });

    test('an epic with no stories renders its own empty state', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderEpics();
        assert.ok(/no stories/i.test(html), 'EPIC-0003 has no stories and needs an inline empty state');
    });

    test('orphaned stories are surfaced in their own panel', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderEpics({
            stories: [{ id: 's9', epic_id: 'deleted', story_key: 'STORY-999', title: 'Orphan story', status: 'BACKLOG' }],
        });
        assert.ok(html.includes('STORY-999'), 'a story whose epic is gone must not vanish from the surface');
        assert.ok(/unassigned/i.test(html), 'the orphan panel needs a heading');
    });

    test('rendering never throws for missing or malformed props', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { EpicsTab } = await loadRuntime();
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(EpicsTab, {})));
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(EpicsTab, { epics: null, stories: null })));
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(EpicsTab, { epics: 'nope', stories: 7 })));
    });

    test('the "New Story" action is disabled while there are no epics', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderEpics({ epics: [], stories: [] });
        const story = (html.match(/<button[^>]*data-action="new-story"[^>]*>/) || [])[0];
        assert.ok(story, 'the New Story button must be addressable as data-action="new-story"');
        // `\sdisabled=""` and not just /disabled/: the class list legitimately
        // carries `disabled:bg-slate-800` and friends in BOTH states.
        assert.ok(/\sdisabled=""/.test(story), 'POST /api/stories requires an epic_id; the action must not be offerable');
        const withEpics = (await renderEpics()).match(/<button[^>]*data-action="new-story"[^>]*>/)[0];
        assert.ok(!/\sdisabled=""/.test(withEpics), 'the action must be live once an epic exists');
    });
});

/* ================================================================== *
 * 6. Invariant form contract — AC #4, #5
 * ================================================================== */

describe('invariants surface :: form', () => {
    test('validateInvariantForm requires a rule title and description', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { validateInvariantForm } = (await loadRuntime()).invariantsModule;
        assert.deepStrictEqual(
            validateInvariantForm({ category: 'API', rule_title: 'T', rule_description: 'D' }),
            { valid: true, errors: {} }
        );
        // POST /api/invariants 400s on each of these — both columns are NOT NULL
        for (const field of ['rule_title', 'rule_description']) {
            const r = validateInvariantForm({ rule_title: 'T', rule_description: 'D', [field]: '   ' });
            assert.strictEqual(r.valid, false, `${field} must be required`);
            assert.ok(r.errors[field]);
        }
        assert.strictEqual(validateInvariantForm().valid, false, 'a missing values object must not throw');
        // rationale stays optional, exactly as the endpoint treats it
        assert.strictEqual(validateInvariantForm({ rule_title: 'T', rule_description: 'D' }).valid, true);
    });

    test('normalizeCategory keeps the five contracted domains', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { normalizeCategory, INVARIANT_CATEGORIES } = (await loadRuntime()).invariantsModule;
        assert.deepStrictEqual(
            INVARIANT_CATEGORIES,
            ['TECH_STACK', 'DATA_MODEL', 'SECURITY', 'API', 'AI_PROTOCOL'],
            'AC #3 contracts exactly these five rule domains'
        );
        assert.strictEqual(normalizeCategory('security'), 'SECURITY');
        assert.strictEqual(normalizeCategory('  api '), 'API');
        for (const bad of [undefined, null, '', 'NOPE', 42, {}]) {
            assert.strictEqual(normalizeCategory(bad), 'TECH_STACK', `${String(bad)} must fall back to the default domain`);
        }
    });

    test('buildInvariantPayload matches the POST /api/invariants contract', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { buildInvariantPayload } = (await loadRuntime()).invariantsModule;
        assert.deepStrictEqual(
            buildInvariantPayload({ category: 'security', rule_title: ' T ', rule_description: ' D ', rationale: ' R ' }),
            { category: 'SECURITY', rule_title: 'T', rule_description: 'D', rationale: 'R' }
        );
        assert.strictEqual(
            buildInvariantPayload({ rule_title: 'T', rule_description: 'D' }).rationale,
            '',
            'an omitted rationale must serialise as an empty string, never undefined'
        );
    });

    test('submitInvariantForm calls back only when valid', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { submitInvariantForm } = (await loadRuntime()).invariantsModule;
        const seen = [];
        assert.strictEqual(
            submitInvariantForm({ category: 'API', rule_title: 'T', rule_description: 'D', rationale: '' }, (p) => seen.push(p)).ok,
            true
        );
        assert.deepStrictEqual(seen, [{ category: 'API', rule_title: 'T', rule_description: 'D', rationale: '' }]);
        assert.strictEqual(submitInvariantForm({ rule_title: '', rule_description: 'D' }, (p) => seen.push(p)).ok, false);
        assert.strictEqual(seen.length, 1, 'an invalid form must not reach the API');
        assert.doesNotThrow(() => submitInvariantForm({ rule_title: 'T', rule_description: 'D' }));
    });
});

/* ================================================================== *
 * 7. Invariants surface rendering — AC #3
 * ================================================================== */

describe('invariants surface :: rendering', () => {
    test('groupInvariantsByCategory orders the five domains and drops nothing', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { groupInvariantsByCategory } = (await loadRuntime()).invariantsModule;
        const groups = groupInvariantsByCategory(INVARIANTS);
        assert.deepStrictEqual(
            groups.map((g) => [g.category, g.invariants.length]),
            [['TECH_STACK', 1], ['DATA_MODEL', 1], ['SECURITY', 1], ['API', 1], ['AI_PROTOCOL', 1]],
            'AC #3 requires the list categorised by rule domain'
        );

        // an unknown category must get its own bucket rather than disappearing
        const withStray = groupInvariantsByCategory([...INVARIANTS, { id: 'x', category: 'GENERAL', rule_title: 'Stray', rule_description: 'D' }]);
        const total = withStray.reduce((n, g) => n + g.invariants.length, 0);
        assert.strictEqual(total, 6, 'no invariant may be dropped by the grouping');
        assert.ok(withStray.some((g) => g.category === 'GENERAL'), 'an unrecognised domain needs its own group');

        // empty domains are not rendered as empty groups
        const single = groupInvariantsByCategory([INVARIANTS[0]]);
        assert.deepStrictEqual(single.map((g) => g.category), ['TECH_STACK']);

        for (const bad of [undefined, null, 'nope', 7, {}]) {
            assert.deepStrictEqual(groupInvariantsByCategory(bad), [], `${String(bad)} must yield no groups`);
        }
        assert.deepStrictEqual(groupInvariantsByCategory([null, undefined]), []);
    });

    test('renders every invariant with category badge, title, description and rationale', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderInvariants();
        for (const inv of INVARIANTS) {
            assert.ok(html.includes(inv.category), `missing category badge ${inv.category}`);
            assert.ok(html.includes(inv.rule_title), `missing rule title ${inv.rule_title}`);
            assert.ok(html.includes(inv.rule_description), `missing rule description ${inv.rule_description}`);
        }
        assert.ok(html.includes('Concurrent reads'), 'AC #3 requires the optional rationale to be rendered');
        assert.ok(!/Rationale:\s*<\/span>/.test(html), 'an empty rationale must not render an empty label');
        assert.ok(!/undefined/.test(html), 'a null rationale must not print "undefined"');
    });

    test('every category gets a distinguishable badge treatment', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { CATEGORY_STYLES, INVARIANT_CATEGORIES } = (await loadRuntime()).invariantsModule;
        const used = INVARIANT_CATEGORIES.map((c) => CATEGORY_STYLES[c]);
        used.forEach((style, i) => assert.ok(style, `${INVARIANT_CATEGORIES[i]} has no badge style`));
        assert.strictEqual(new Set(used).size, used.length, 'each rule domain needs its own colour');
    });

    test('an empty invariant list renders a human-readable empty state', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderInvariants({ invariants: [] });
        assert.ok(/no .*invariant/i.test(html), 'an empty list needs an empty state, not a bare grid');
    });

    test('rendering never throws for missing or malformed props', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { InvariantsTab } = await loadRuntime();
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(InvariantsTab, {})));
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(InvariantsTab, { invariants: null })));
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(InvariantsTab, { invariants: 'nope' })));
    });
});

/* ================================================================== *
 * 8. Modal accessibility — AC #5
 * ================================================================== */

describe('modal :: keyboard contract', () => {
    test('Escape closes the dialog and swallows the key', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { handleDialogKeyDown } = (await loadRuntime()).modalModule;
        const closed = [];
        const { prevented } = fireKey(handleDialogKeyDown, {
            key: 'Escape', currentTarget: fakeDialog([]), target: null, onClose: () => closed.push('closed'),
        });
        assert.strictEqual(prevented, true, 'Escape must be preventDefault()ed inside a modal');
        assert.deepStrictEqual(closed, ['closed']);
    });

    test('a modified Escape chord is left to the browser', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { handleDialogKeyDown } = (await loadRuntime()).modalModule;
        for (const mod of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) {
            const closed = [];
            const { prevented } = fireKey(handleDialogKeyDown, {
                key: 'Escape', currentTarget: fakeDialog([]), onClose: () => closed.push('x'), [mod]: true,
            });
            assert.strictEqual(prevented, false, `${mod}+Escape must not be intercepted`);
            assert.deepStrictEqual(closed, [], `${mod}+Escape must not close the dialog`);
        }
    });

    test('Tab wraps at the last control and Shift+Tab at the first', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { handleDialogKeyDown } = (await loadRuntime()).modalModule;
        const focused = [];
        const items = ['first', 'middle', 'last'].map((n) => fakeFocusable(n, focused));
        const dialog = fakeDialog(items);

        // forward from the last control wraps to the first
        assert.strictEqual(fireKey(handleDialogKeyDown, { key: 'Tab', currentTarget: dialog, target: items[2] }).prevented, true);
        assert.deepStrictEqual(focused, ['first']);

        // backward from the first control wraps to the last
        assert.strictEqual(
            fireKey(handleDialogKeyDown, { key: 'Tab', currentTarget: dialog, target: items[0], shiftKey: true }).prevented,
            true
        );
        assert.deepStrictEqual(focused, ['first', 'last']);

        // an interior move is left to the browser
        assert.strictEqual(fireKey(handleDialogKeyDown, { key: 'Tab', currentTarget: dialog, target: items[1] }).prevented, false);
        assert.deepStrictEqual(focused, ['first', 'last'], 'the handler must not move interior focus itself');
    });

    test('focus escaping the dialog is pulled back in', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { handleDialogKeyDown } = (await loadRuntime()).modalModule;
        const focused = [];
        const items = ['first', 'last'].map((n) => fakeFocusable(n, focused));
        const stranger = fakeFocusable('stranger', focused);
        const dialog = fakeDialog(items);
        assert.strictEqual(fireKey(handleDialogKeyDown, { key: 'Tab', currentTarget: dialog, target: stranger }).prevented, true);
        assert.deepStrictEqual(focused, ['first'], 'a target outside the dialog must be re-trapped');
    });

    test('a dialog with no focusable content, and unrelated keys, are left alone', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { handleDialogKeyDown } = (await loadRuntime()).modalModule;
        const focused = [];
        assert.strictEqual(fireKey(handleDialogKeyDown, { key: 'Tab', currentTarget: fakeDialog([]) }).prevented, false);
        const items = [fakeFocusable('a', focused)];
        for (const key of ['a', 'Enter', ' ', 'ArrowRight', 'Home']) {
            assert.strictEqual(
                fireKey(handleDialogKeyDown, { key, currentTarget: fakeDialog(items), target: items[0] }).prevented,
                false,
                `${key} must not be intercepted`
            );
        }
        assert.deepStrictEqual(focused, []);
    });

    test('the handler survives a detached or absent event target', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { handleDialogKeyDown, focusableWithin } = (await loadRuntime()).modalModule;
        assert.doesNotThrow(() => handleDialogKeyDown(undefined, () => { }));
        assert.doesNotThrow(() => fireKey(handleDialogKeyDown, { key: 'Tab', currentTarget: null }));
        assert.doesNotThrow(() => fireKey(handleDialogKeyDown, { key: 'Escape', currentTarget: null }));
        assert.deepStrictEqual(focusableWithin(null), []);
        assert.deepStrictEqual(focusableWithin({}), []);
    });
});

describe('modal :: dialog markup', () => {
    /** Renders a surface with one of its modals forced open via the render seam. */
    async function renderOpen(which) {
        const { EpicsTab, InvariantsTab } = await loadRuntime();
        return which === 'invariant'
            ? renderToStaticMarkup(React.createElement(InvariantsTab, invariantsProps({ initialModal: 'invariant' })))
            : renderToStaticMarkup(React.createElement(EpicsTab, epicsProps({ initialModal: which })));
    }

    test('no dialog is rendered until its action is used', { timeout: RUNTIME_TIMEOUT }, async () => {
        for (const html of [await renderEpics(), await renderInvariants()]) {
            assert.strictEqual(countMatches(html, /role="dialog"/g), 0, 'modals must start closed');
        }
    });

    test('each dialog is a labelled, modal dialog', { timeout: RUNTIME_TIMEOUT }, async () => {
        for (const which of ['epic', 'story', 'invariant']) {
            const html = await renderOpen(which);
            const dialog = (html.match(/<div[^>]*role="dialog"[^>]*>/) || [])[0];
            assert.ok(dialog, `${which} modal did not render a role="dialog" element`);
            assert.ok(/aria-modal="true"/.test(dialog), `${which} dialog must be modal`);
            const labelledBy = (dialog.match(/aria-labelledby="([^"]+)"/) || [])[1];
            assert.ok(labelledBy, `${which} dialog needs an accessible name`);
            assert.ok(
                new RegExp(`id="${labelledBy}"`).test(html),
                `${which} dialog's aria-labelledby="${labelledBy}" dangles`
            );
            assert.ok(/glass-panel/.test(dialog), 'AC #5 requires the glassmorphism panel treatment');
        }
    });

    test('every dialog control is labelled and every required field is marked', { timeout: RUNTIME_TIMEOUT }, async () => {
        for (const which of ['epic', 'story', 'invariant']) {
            const html = await renderOpen(which);
            const controls = html.match(/<(?:input|textarea|select)\b[^>]*>/g) || [];
            assert.ok(controls.length > 0, `${which} modal rendered no form controls`);
            for (const control of controls) {
                const id = (control.match(/\sid="([^"]+)"/) || [])[1];
                assert.ok(id, `a control in the ${which} modal has no id: ${control.slice(0, 120)}`);
                assert.ok(
                    new RegExp(`<label[^>]*for="${id}"`).test(html),
                    `no <label for="${id}"> in the ${which} modal`
                );
            }
            assert.ok(/aria-required="true"/.test(html), `${which} modal must mark its required fields`);
            // native validation would pre-empt the custom messages these forms render
            assert.ok(/novalidate/i.test(html), `${which} modal's form must own its validation`);
        }
    });

    test('the epic modal exposes title, summary and priority', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOpen('epic');
        assert.ok(/<label[^>]*>Epic Title/.test(html));
        assert.ok(/Summary/.test(html));
        // Subtask 1.2 contracts a Priority control; the old modal held the state
        // but never rendered an input for it.
        const select = (html.match(/<select[^>]*id="epic-priority"[^>]*>/) || [])[0];
        assert.ok(select, 'the epic modal must render a Priority selector');
        assert.strictEqual(countMatches(html, /<option[^>]*value="[123]"/g), 3, 'P1-P3 priority options');
    });

    test('the story modal exposes all five contracted fields and every persona', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOpen('story');
        for (const id of ['story-epic', 'story-title', 'story-user-story', 'story-acceptance', 'story-persona']) {
            assert.ok(new RegExp(`id="${id}"`).test(html), `the story modal is missing the ${id} control`);
        }
        for (const handle of ['amelia', 'winston', 'mary', 'john', 'paige']) {
            assert.ok(html.includes(`@${handle}`), `the persona dropdown lost @${handle}`);
        }
        EPICS.forEach((e) => assert.ok(html.includes(e.epic_key), `the parent epic selector lost ${e.epic_key}`));
    });

    test('the invariant modal exposes all four contracted fields and every category', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderOpen('invariant');
        for (const id of ['invariant-category', 'invariant-title', 'invariant-description', 'invariant-rationale']) {
            assert.ok(new RegExp(`id="${id}"`).test(html), `the invariant modal is missing the ${id} control`);
        }
        for (const category of ['TECH_STACK', 'DATA_MODEL', 'SECURITY', 'API', 'AI_PROTOCOL']) {
            assert.ok(new RegExp(`<option value="${category}"`).test(html), `the category select lost ${category}`);
        }
    });

    test('every dialog offers a labelled close affordance and a cancel button', { timeout: RUNTIME_TIMEOUT }, async () => {
        for (const which of ['epic', 'story', 'invariant']) {
            const html = await renderOpen(which);
            assert.ok(/<button[^>]*aria-label="Close dialog"[^>]*>/.test(html), `${which} dialog needs a close button`);
            assert.ok(/>Cancel</.test(html), `${which} dialog needs a cancel button`);
        }
    });

    test('the surfaces render no implicit submit buttons outside their forms', { timeout: RUNTIME_TIMEOUT }, async () => {
        for (const html of [await renderEpics(), await renderInvariants(), await renderOpen('epic')]) {
            const buttons = html.match(/<button\b[^>]*>/g) || [];
            assert.ok(buttons.length > 0);
            buttons.forEach((b) => assert.ok(/type="(?:button|submit)"/.test(b), `implicit button type: ${b.slice(0, 120)}`));
        }
    });
});

/* ================================================================== *
 * 9. App integration — AC #2, #4
 * ================================================================== */

describe('app integration :: mutation plumbing', () => {
    test('buildMutationBody attaches the current project, falling back to the default', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { buildMutationBody, DEFAULT_PROJECT_ID } = (await loadRuntime()).appModule;
        assert.strictEqual(DEFAULT_PROJECT_ID, 'proj_myvibe');
        assert.deepStrictEqual(buildMutationBody({ title: 'T' }, 'proj_x'), { title: 'T', project_id: 'proj_x' });
        for (const blank of [undefined, null, '', '   ', 42, {}]) {
            assert.strictEqual(
                buildMutationBody({ title: 'T' }, blank).project_id,
                'proj_myvibe',
                `a ${String(blank)} project id must fall back to the default`
            );
        }
        assert.deepStrictEqual(buildMutationBody(undefined, 'p').project_id, 'p', 'a missing payload must not throw');
    });

    test('postEntity POSTs JSON and refreshes only on success', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { postEntity } = (await loadRuntime()).appModule;
        const calls = [];
        const refreshed = [];
        const fetchImpl = (url, init) => {
            calls.push({ url, init });
            return Promise.resolve({ ok: true, status: 201, json: () => Promise.resolve({ ok: true, data: { id: 'e9' } }) });
        };

        const result = await postEntity('/api/epics', { title: 'T', project_id: 'p1' }, { fetchImpl, onSuccess: () => refreshed.push('refresh') });
        assert.strictEqual(result.ok, true);
        assert.deepStrictEqual(result.data, { id: 'e9' }, 'the created row must be unwrapped from the envelope');
        assert.strictEqual(calls.length, 1);
        assert.strictEqual(calls[0].url, '/api/epics');
        assert.strictEqual(calls[0].init.method, 'POST');
        assert.strictEqual(calls[0].init.headers['Content-Type'], 'application/json');
        assert.deepStrictEqual(JSON.parse(calls[0].init.body), { title: 'T', project_id: 'p1' });
        assert.deepStrictEqual(refreshed, ['refresh'], 'AC #2/#4 require a state refresh without a page reload');
    });

    test('a 400 from the API is reported and does NOT refresh state', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { postEntity } = (await loadRuntime()).appModule;
        const refreshed = [];
        const fetchImpl = () => Promise.resolve({
            ok: false, status: 400, json: () => Promise.resolve({ ok: false, error: 'Epic title is required' }),
        });
        const result = await postEntity('/api/epics', { title: '' }, { fetchImpl, onSuccess: () => refreshed.push('x') });
        assert.strictEqual(result.ok, false);
        assert.match(result.error, /title is required/i, 'the server message must be surfaced, not swallowed');
        assert.deepStrictEqual(refreshed, [], 'a rejected mutation must not trigger a refresh');
    });

    test('a network failure and an unparseable body are both handled', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { postEntity } = (await loadRuntime()).appModule;
        const refreshed = [];

        const offline = await postEntity('/api/epics', {}, {
            fetchImpl: () => Promise.reject(new Error('ECONNREFUSED')),
            onSuccess: () => refreshed.push('x'),
        });
        assert.strictEqual(offline.ok, false);
        assert.ok(offline.error, 'an offline backend must produce a readable error');

        const garbage = await postEntity('/api/epics', {}, {
            fetchImpl: () => Promise.resolve({ ok: true, status: 201, json: () => Promise.reject(new Error('not json')) }),
            onSuccess: () => refreshed.push('x'),
        });
        assert.strictEqual(garbage.ok, false, 'a body that will not parse is a failed mutation');
        assert.deepStrictEqual(refreshed, [], 'neither failure may refresh state');
    });

    // SUPPLEMENTARY: source greps. App.jsx's handlers are wired inside a
    // component this suite never mounts with effects, so only the text can pin
    // that each one still routes through postEntity to the right endpoint.
    test('the three creation handlers stay wired to their endpoints', () => {
        const src = read(APP_SRC);
        for (const [handler, endpoint] of [
            ['handleCreateEpic', '/api/epics'],
            ['handleCreateStory', '/api/stories'],
            ['handleCreateInvariant', '/api/invariants'],
        ]) {
            assert.ok(src.includes(handler), `missing mutation handler ${handler}`);
            assert.ok(src.includes(`'${endpoint}'`), `missing endpoint ${endpoint}`);
        }
        assert.ok(/postEntity\(/.test(src), 'the handlers must route through the tested postEntity helper');
        assert.ok(/onSuccess:\s*refreshData/.test(src), 'a successful creation must refresh the SQLite-backed state');
    });

    test('EpicsTab and InvariantsTab keep their prop contracts', () => {
        const src = read(APP_SRC);
        const epicsMount = src.slice(src.indexOf('<EpicsTab'), src.indexOf('<EpicsTab') + 300);
        for (const prop of ['epics=', 'stories=', 'onCreateEpic={handleCreateEpic}', 'onCreateStory={handleCreateStory}']) {
            assert.ok(epicsMount.includes(prop), `EpicsTab lost its ${prop} prop`);
        }
        const invMount = src.slice(src.indexOf('<InvariantsTab'), src.indexOf('<InvariantsTab') + 300);
        for (const prop of ['invariants=', 'onCreateInvariant={handleCreateInvariant}']) {
            assert.ok(invMount.includes(prop), `InvariantsTab lost its ${prop} prop`);
        }
    });
});

/* ================================================================== *
 * 10. Theme, focus and contrast — AC #5
 * ================================================================== */

describe('epics & invariants :: accessibility and tokens', () => {
    test('every text-* token on these surfaces clears the WCAG AAA floor', () => {
        const offenders = [];
        const checked = [];
        for (const file of SURFACE_FILES) {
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

    test('the two known-bad tokens appear nowhere on these surfaces', () => {
        for (const file of SURFACE_FILES) {
            const src = read(file);
            assert.strictEqual(countMatches(src, /(?<![\w-])text-slate-500(?![\w-])/g), 0, `text-slate-500 is 4.08:1 — fails AA (${path.basename(file)})`);
            assert.strictEqual(countMatches(src, /(?<![\w-])text-indigo-400(?![\w-])/g), 0, `text-indigo-400 is 6.51:1 — below AAA (${path.basename(file)})`);
        }
    });

    test('a colour token is never dimmed below its measured ratio by an opacity modifier', () => {
        for (const file of SURFACE_FILES) {
            const dimmed = read(file).match(/(?<![\w-])text-[a-z]+-\d{2,3}\/\d{1,3}/g) || [];
            assert.deepStrictEqual(dimmed, [], `${path.basename(file)}: an opacity modifier silently drops the measured contrast: ${dimmed.join(', ')}`);
        }
    });

    test('panels paint the obsidian token, not the darker slate-950', () => {
        for (const file of SURFACE_FILES) {
            assert.strictEqual(
                countMatches(read(file), /bg-slate-950/g),
                0,
                `${path.basename(file)}: bg-slate-950 (#020617) is darker than the #090d16 page background and reintroduces the two-tone surface`
            );
        }
    });

    test('these surfaces introduce no raw hex colors', () => {
        for (const file of SURFACE_FILES) {
            assert.strictEqual(countMatches(read(file), /#[0-9a-fA-F]{6}\b/g), 0, `${path.basename(file)} must use tokens, not hex literals`);
        }
    });

    // The seventeen `focus:outline-none` overrides recorded in deferred-work.md
    // include EpicsTab (7x) and InvariantsTab (4x); this story owns those two.
    test('no element kills focus styling with a bare focus:outline-none', () => {
        for (const file of SURFACE_FILES) {
            assert.strictEqual(
                countMatches(read(file), /(?<![\w-])focus:outline-none/g),
                0,
                `${path.basename(file)} must use focus-visible:outline-none paired with a ring, never a bare focus:outline-none`
            );
        }
    });

    test('every interactive element opts into the indigo focus ring', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { EpicsTab, InvariantsTab } = await loadRuntime();
        const documents = [
            await renderEpics(),
            await renderInvariants(),
            renderToStaticMarkup(React.createElement(EpicsTab, epicsProps({ initialModal: 'epic' }))),
            renderToStaticMarkup(React.createElement(EpicsTab, epicsProps({ initialModal: 'story' }))),
            renderToStaticMarkup(React.createElement(InvariantsTab, invariantsProps({ initialModal: 'invariant' }))),
        ];
        for (const html of documents) {
            const interactive = html.match(/<(?:button|select|input|textarea|a)\b[^>]*>/g) || [];
            assert.ok(interactive.length > 0);
            interactive.forEach((el) => {
                assert.ok(/focus-visible:ring-2/.test(el), `missing focus ring: ${el.slice(0, 140)}`);
                assert.ok(/focus-visible:ring-indigo-500/.test(el), `focus ring must be indigo: ${el.slice(0, 140)}`);
                assert.ok(
                    /focus-visible:outline-none/.test(el),
                    `an element drawing its own ring must opt out of the base outline: ${el.slice(0, 140)}`
                );
            });
        }
    });

    test('decorative icons are hidden from the accessibility tree', { timeout: RUNTIME_TIMEOUT }, async () => {
        for (const html of [await renderEpics(), await renderInvariants()]) {
            const svgs = html.match(/<svg[^>]*>/g) || [];
            assert.ok(svgs.length > 0, 'expected the surface iconography');
            svgs.forEach((s) => assert.ok(/aria-hidden="true"/.test(s), `decorative icon not hidden: ${s.slice(0, 120)}`));
        }
    });

    test('both surfaces are built from labelled sections with real headings', { timeout: RUNTIME_TIMEOUT }, async () => {
        for (const html of [await renderEpics(), await renderInvariants()]) {
            const sections = html.match(/<section[^>]*>/g) || [];
            assert.ok(sections.length >= 1, `expected a section per panel, found ${sections.length}`);
            sections.forEach((s) => assert.ok(/aria-label(?:ledby)?="/.test(s), `unnamed section landmark: ${s.slice(0, 120)}`));
            assert.strictEqual(countMatches(html, /<h1\b/g), 1, 'each surface has a single page heading');
            assert.ok(countMatches(html, /<h2\b/g) >= 1, 'each panel needs a heading below the h1');
            // no level may be skipped: an h4 is only legal once an h3 exists
            if (countMatches(html, /<h4\b/g) > 0) {
                assert.ok(countMatches(html, /<h3\b/g) > 0, 'an h4 without an h3 skips a heading level');
            }
            assert.strictEqual(countMatches(html, /<h5\b|<h6\b/g), 0, 'these surfaces need no heading below h4');
        }
    });

    test('the layouts adapt from mobile to desktop', { timeout: RUNTIME_TIMEOUT }, async () => {
        const epics = await renderEpics();
        const invariants = await renderInvariants();
        const epicGrid = (epics.match(/<\w+[^>]*data-grid="stories"[^>]*>/) || [])[0];
        assert.ok(epicGrid, 'the story grid must be addressable as data-grid="stories"');
        assert.ok(/grid-cols-1/.test(epicGrid) && /md:grid-cols-2/.test(epicGrid), 'NFR-5: one column on mobile');
        const invGrid = (invariants.match(/<\w+[^>]*data-grid="invariants"[^>]*>/) || [])[0];
        assert.ok(invGrid, 'the invariant grid must be addressable as data-grid="invariants"');
        assert.ok(/grid-cols-1/.test(invGrid) && /md:grid-cols-2/.test(invGrid));
    });
});
