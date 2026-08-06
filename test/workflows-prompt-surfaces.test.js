/**
 * Story 3.4 — BMAD workflows runner & master prompt inspector surfaces.
 *
 * Two harnesses live in this file, because the story spans both a UI surface
 * pair and the three REST endpoints that feed them:
 *
 *   1. The component half uses the same zero-dependency harness as
 *      `test/overview-tab.test.js` and `test/epics-invariants-ui.test.js`: the
 *      repo has no jsdom / testing-library / vitest and must not gain any, so
 *      the real `.jsx` modules are loaded through the already-installed Vite
 *      runtime (`vite.runnerImport`) and rendered with `react-dom/server`.
 *
 *      `WorkflowsTab` and `MasterPromptTab` both hold hooks — the selected
 *      workflow, the persona filter, the generator parameters and the copy
 *      toast are all genuinely local UI state — so they cannot be invoked as
 *      plain functions the way `OverviewTab` can. Every decision a test needs
 *      to drive therefore lives in an exported pure function instead
 *      (`filterSkills`, `buildDirective`, `computePromptStats`, `copyPrompt`,
 *      `loadSkills`, …), and the components expose `initial*` render seams so
 *      the loaded state can be reached without ever running an effect.
 *
 *   2. The REST half spawns the real Express server against a throwaway
 *      SQLite database (the `test/entity-apis.test.js` pattern) and drives
 *      `GET /api/skills`, `GET /api/skills/:skillName/prompt` and
 *      `GET /api/myvibe-md` over HTTP. `skill_definitions` is populated by
 *      `scripts/migrate-bmad-to-sqlite.js` rather than by `initDb()`, so a
 *      fresh database has no skills at all — this suite seeds its own through
 *      the public SQL console endpoint rather than reaching into the file.
 *
 * If the Vite runtime is unavailable the component half FAILS rather than
 * silently degrading. A small number of *supplementary* assertions are plain
 * source greps, each tagged `SUPPLEMENTARY:` at its site; they are refactor
 * guards on things that render identically whether or not they are still there.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const ROOT = path.join(__dirname, '..');
const WORKFLOWS_SRC = path.join(ROOT, 'src', 'components', 'WorkflowsTab.jsx');
const PROMPT_SRC = path.join(ROOT, 'src', 'components', 'MasterPromptTab.jsx');
const SERVER_MODULE = path.join(ROOT, 'server', 'index.js');

// Every file this story owns. Contrast and focus rules are enumerated across all.
const SURFACE_FILES = [WORKFLOWS_SRC, PROMPT_SRC];

// The first runnerImport spins up a Vite module runner; give tests room.
const RUNTIME_TIMEOUT = 120000;

// Dedicated port band for this file so it can run alongside the other suites
const PORT = 3900 + (process.pid % 90);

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
                    'vite.runnerImport is unavailable — the workflows/prompt suite cannot render real ' +
                    'components. Fix the toolchain; do not downgrade these assertions to source-regex checks.'
                );
            }
            const [workflows, prompt] = await Promise.all([
                vite.runnerImport(moduleId(WORKFLOWS_SRC)),
                vite.runnerImport(moduleId(PROMPT_SRC)),
            ]);

            const required = {
                'WorkflowsTab.jsx': [workflows.module, [
                    'default', 'normalizePersona', 'filterSkills', 'countByPersona',
                    'resolveContextCounts', 'buildDirective', 'loadSkills', 'loadSkillPrompt',
                ]],
                'MasterPromptTab.jsx': [prompt.module, [
                    'default', 'formatCount', 'computePromptStats', 'detectSchemaSync',
                    'copyPrompt', 'loadMasterPrompt',
                ]],
            };
            for (const [file, [mod, names]] of Object.entries(required)) {
                for (const name of names) {
                    if (typeof mod[name] !== 'function' && typeof mod[name] !== 'object') {
                        throw new Error(`${file} must export ${name}()`);
                    }
                }
            }

            return {
                WorkflowsTab: workflows.module.default,
                MasterPromptTab: prompt.module.default,
                workflowsModule: workflows.module,
                promptModule: prompt.module,
            };
        })();
    }
    return runtimePromise;
}

/* ------------------------------------------------------------------ *
 * Fixtures
 * ------------------------------------------------------------------ */

const SKILLS = [
    { id: 'sk1', skill_name: 'bmad-agent-analyst', persona_name: 'mary', role: 'Business Analyst', project_id: null },
    { id: 'sk2', skill_name: 'bmad-architecture', persona_name: 'winston', role: 'System Architect', project_id: null },
    { id: 'sk3', skill_name: 'bmad-dev-story', persona_name: 'amelia', role: 'Senior Developer', project_id: null },
    { id: 'sk4', skill_name: 'bmad-create-prd', persona_name: 'john', role: 'Product Manager', project_id: null },
    { id: 'sk5', skill_name: 'bmad-index-docs', persona_name: 'paige', role: 'Tech Writer', project_id: null },
    { id: 'sk6', skill_name: 'bmad-shard-doc', persona_name: null, role: null, project_id: null },
];

const PROMPT_DATA = {
    skill: {
        id: 'sk3',
        skill_name: 'bmad-dev-story',
        persona_name: 'amelia',
        role: 'Senior Developer',
        identity: 'Executes story specs against SQLite',
        communication_style: 'Concise and technical',
        principles: 'Red-green-refactor',
        system_prompt: 'You implement stories from the SQLite spine.',
    },
    projectId: 'proj_myvibe',
    contextSummary: {
        sysContextCount: 2,
        prdDocsCount: 7,
        epicsCount: 4,
        storiesCount: 11,
        invariantsCount: 6,
    },
    assembledPrompt: 'ASSEMBLED-PROMPT-PAYLOAD\nPERSONA: AMELIA\n[Active Epics]: 4 loaded',
};

const MD_CONTENT = [
    '# MYVIBE.md',
    '',
    '| **Framework** | MyVibe |',
    '',
    '```sql',
    'CREATE TABLE IF NOT EXISTS epics (id TEXT PRIMARY KEY);',
    '```',
    '',
    '### `@amelia`',
].join('\n');

function workflowsProps(overrides = {}) {
    return Object.assign(
        {
            currentProjectId: 'proj_myvibe',
            initialSkills: SKILLS,
            initialPrompt: PROMPT_DATA,
        },
        overrides
    );
}

function promptProps(overrides = {}) {
    return Object.assign({ initialContent: MD_CONTENT }, overrides);
}

function renderWorkflows(overrides) {
    return loadRuntime().then(({ WorkflowsTab }) =>
        renderToStaticMarkup(React.createElement(WorkflowsTab, workflowsProps(overrides)))
    );
}

function renderPrompt(overrides) {
    return loadRuntime().then(({ MasterPromptTab }) =>
        renderToStaticMarkup(React.createElement(MasterPromptTab, promptProps(overrides)))
    );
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

describe('workflows & prompt :: test runtime', () => {
    test('vite.runnerImport renders the real surface modules', { timeout: RUNTIME_TIMEOUT }, async () => {
        const vite = await import('vite');
        assert.strictEqual(
            typeof vite.runnerImport,
            'function',
            'vite.runnerImport must exist; this suite is not allowed to fall back to source-regex mode'
        );
        const { WorkflowsTab, MasterPromptTab } = await loadRuntime();
        assert.strictEqual(typeof WorkflowsTab, 'function');
        assert.strictEqual(typeof MasterPromptTab, 'function');

        const wfHtml = await renderWorkflows();
        assert.ok(wfHtml.startsWith('<div'), 'WorkflowsTab must server-render real markup');
        assert.ok(wfHtml.includes('<svg'), 'Lucide icons must actually render (runtime, not regex)');

        const mdHtml = await renderPrompt();
        assert.ok(mdHtml.startsWith('<div'), 'MasterPromptTab must server-render real markup');
        assert.ok(mdHtml.includes('<svg'));
    });
});

/* ================================================================== *
 * 2. Workflow catalogue filtering — AC #1
 * ================================================================== */

describe('workflows surface :: persona filtering', () => {
    test('the filter bar contracts All plus the five BMAD personas, in order', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { PERSONA_FILTERS } = (await loadRuntime()).workflowsModule;
        assert.deepStrictEqual(
            PERSONA_FILTERS.map((p) => p.id),
            ['all', 'mary', 'winston', 'amelia', 'john', 'paige'],
            'AC #1 contracts @mary, @winston, @amelia, @john and @paige behind an All filter'
        );
        PERSONA_FILTERS.slice(1).forEach((p) => {
            assert.strictEqual(p.label, `@${p.id}`, 'each persona chip must be labelled with its handle');
            assert.ok(p.role, `@${p.id} needs a role so the chip is not colour-only`);
        });
    });

    test('normalizePersona strips the handle, casing and padding', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { normalizePersona } = (await loadRuntime()).workflowsModule;
        assert.strictEqual(normalizePersona('@Winston'), 'winston');
        assert.strictEqual(normalizePersona('  MARY '), 'mary');
        assert.strictEqual(normalizePersona('paige'), 'paige');
        for (const bad of [undefined, null, '', '   ', 42, {}, []]) {
            assert.strictEqual(normalizePersona(bad), '', `${String(bad)} must normalise to the empty handle`);
        }
    });

    test('filterSkills narrows by persona without dropping unassigned rows from All', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { filterSkills } = (await loadRuntime()).workflowsModule;

        assert.strictEqual(filterSkills(SKILLS, { persona: 'all' }).length, 6, 'All must show every workflow');
        assert.deepStrictEqual(
            filterSkills(SKILLS, { persona: 'amelia' }).map((s) => s.skill_name),
            ['bmad-dev-story']
        );
        assert.deepStrictEqual(filterSkills(SKILLS, { persona: 'winston' }).map((s) => s.id), ['sk2']);
        assert.deepStrictEqual(
            filterSkills(SKILLS, { persona: 'sisyphus' }),
            [],
            'a persona nobody owns must yield nothing rather than everything'
        );
        // sk6 has no persona: it belongs to All and to no persona chip
        assert.ok(filterSkills(SKILLS, { persona: 'all' }).some((s) => s.id === 'sk6'));
        assert.ok(!filterSkills(SKILLS, { persona: 'mary' }).some((s) => s.id === 'sk6'));
    });

    test('filterSkills searches name, persona and role case-insensitively', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { filterSkills } = (await loadRuntime()).workflowsModule;
        assert.deepStrictEqual(filterSkills(SKILLS, { search: 'DEV-STORY' }).map((s) => s.id), ['sk3']);
        assert.deepStrictEqual(filterSkills(SKILLS, { search: '  winston ' }).map((s) => s.id), ['sk2']);
        assert.deepStrictEqual(filterSkills(SKILLS, { search: 'Tech Writer' }).map((s) => s.id), ['sk5']);
        assert.strictEqual(filterSkills(SKILLS, { search: 'bmad' }).length, 6);
        assert.deepStrictEqual(filterSkills(SKILLS, { search: 'no-such-workflow' }), []);
        // the two filters compose
        assert.deepStrictEqual(filterSkills(SKILLS, { persona: 'mary', search: 'analyst' }).map((s) => s.id), ['sk1']);
        assert.deepStrictEqual(filterSkills(SKILLS, { persona: 'mary', search: 'architecture' }), []);
    });

    test('filterSkills never throws on missing, null or malformed input', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { filterSkills } = (await loadRuntime()).workflowsModule;
        for (const bad of [undefined, null, 'nope', 7, {}, false]) {
            assert.deepStrictEqual(filterSkills(bad), [], `${String(bad)} must yield no skills`);
            assert.deepStrictEqual(filterSkills(bad, { persona: 'mary', search: 'x' }), []);
        }
        assert.deepStrictEqual(filterSkills([null, SKILLS[0], undefined]).map((s) => s.id), ['sk1'], 'null rows must be dropped');
        assert.strictEqual(filterSkills(SKILLS, undefined).length, 6, 'a missing options object means no filtering');
        assert.strictEqual(filterSkills(SKILLS, { persona: null, search: null }).length, 6);
    });

    test('countByPersona reports a badge count for every chip', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { countByPersona } = (await loadRuntime()).workflowsModule;
        const counts = countByPersona(SKILLS);
        assert.strictEqual(counts.all, 6, 'the All chip counts every workflow, assigned or not');
        assert.strictEqual(counts.mary, 1);
        assert.strictEqual(counts.amelia, 1);
        assert.strictEqual(counts.paige, 1);
        for (const bad of [undefined, null, 'nope', 7]) {
            const empty = countByPersona(bad);
            assert.strictEqual(empty.all, 0, `${String(bad)} must count zero, not throw`);
            assert.ok(Number.isFinite(empty.winston));
        }
    });
});

/* ================================================================== *
 * 3. SQLite context resolution — AC #2
 * ================================================================== */

describe('workflows surface :: SQLite context counters', () => {
    test('resolveContextCounts surfaces the four contracted counters', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { resolveContextCounts } = (await loadRuntime()).workflowsModule;
        const counts = resolveContextCounts(PROMPT_DATA);
        assert.strictEqual(counts.epicsCount, 4);
        assert.strictEqual(counts.storiesCount, 11);
        assert.strictEqual(counts.invariantsCount, 6);
        assert.strictEqual(counts.prdDocsCount, 7);
    });

    test('a missing or malformed contextSummary reads as zero, never NaN', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { resolveContextCounts } = (await loadRuntime()).workflowsModule;
        for (const bad of [undefined, null, {}, { contextSummary: null }, { contextSummary: 'nope' }, 42]) {
            const counts = resolveContextCounts(bad);
            for (const key of ['epicsCount', 'storiesCount', 'invariantsCount', 'prdDocsCount']) {
                assert.strictEqual(counts[key], 0, `${key} must be 0 for ${JSON.stringify(bad)}`);
            }
        }
        const partial = resolveContextCounts({ contextSummary: { epicsCount: '3', storiesCount: -2, invariantsCount: 1.5 } });
        assert.strictEqual(partial.epicsCount, 3, 'a numeric string from JSON must still count');
        assert.strictEqual(partial.storiesCount, 0, 'a negative count is not a real count');
        assert.strictEqual(partial.invariantsCount, 1, 'counts are integers');
        assert.strictEqual(partial.prdDocsCount, 0);
    });

    test('the four counters and the assembled prompt are rendered', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderWorkflows();
        for (const label of ['Active Epics', 'Active Stories', 'Invariants', 'PRD Docs']) {
            assert.ok(html.includes(label), `AC #2 requires the "${label}" counter`);
        }
        assert.ok(/>4</.test(html), 'the epic count must reach the DOM');
        assert.ok(/>11</.test(html), 'the story count must reach the DOM');
        assert.ok(html.includes('ASSEMBLED-PROMPT-PAYLOAD'), 'AC #2 requires the assembled system prompt');
        assert.ok(!/undefined/.test(html), 'no undefined may reach the DOM');
        assert.ok(!/NaN/.test(html), 'no NaN may reach the DOM');
    });

    test('the surface renders the live workflow count, not a hardcoded 49', { timeout: RUNTIME_TIMEOUT }, async () => {
        // AC #1 names 49 skills because that is what the migration ingests; the
        // badge must report what the database actually returned.
        const html = await renderWorkflows();
        assert.ok(/6 DB Workflows/.test(html), 'the badge must count the skills actually loaded');
        const empty = await renderWorkflows({ initialSkills: [], initialPrompt: null });
        assert.ok(/0 DB Workflows/.test(empty));
        assert.ok(!/49 DB Workflows/.test(empty), 'a hardcoded 49 would misreport an empty database');
    });
});

/* ================================================================== *
 * 4. Directive template generator — AC #1
 * ================================================================== */

describe('workflows surface :: directive generator', () => {
    test('TEMPLATE_FIELDS contracts labelled, addressable parameters', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TEMPLATE_FIELDS } = (await loadRuntime()).workflowsModule;
        assert.ok(Array.isArray(TEMPLATE_FIELDS) && TEMPLATE_FIELDS.length >= 2, 'the generator needs real parameters');
        const ids = TEMPLATE_FIELDS.map((f) => f.id);
        assert.strictEqual(new Set(ids).size, ids.length, 'every parameter needs a unique id');
        TEMPLATE_FIELDS.forEach((f) => {
            assert.ok(f.label, `${f.id} needs a visible label`);
            assert.ok(f.token, `${f.id} needs the directive token it fills`);
        });
    });

    test('buildDirective assembles the persona directive from the parameters', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { buildDirective } = (await loadRuntime()).workflowsModule;
        const directive = buildDirective({
            skill: PROMPT_DATA.skill,
            promptData: PROMPT_DATA,
            values: { objective: 'Implement story 3.4', target: 'STORY-304', constraints: 'Respect AD-3' },
        });
        assert.ok(directive.includes('/bmad-dev-story'), 'the slash command must lead the directive');
        assert.ok(directive.includes('@amelia'), 'the assigned persona must be addressed');
        assert.ok(directive.includes('Implement story 3.4'), 'the objective must be interpolated');
        assert.ok(directive.includes('STORY-304'));
        assert.ok(directive.includes('Respect AD-3'));
        assert.ok(/4 epic/i.test(directive), 'the live SQLite context must travel with the directive');
        assert.ok(!/undefined/.test(directive), 'an unfilled field must never serialise as undefined');
    });

    test('buildDirective omits empty parameters rather than emitting blank tokens', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { buildDirective, TEMPLATE_FIELDS } = (await loadRuntime()).workflowsModule;
        const directive = buildDirective({ skill: PROMPT_DATA.skill, promptData: PROMPT_DATA, values: { objective: 'Only this' } });
        assert.ok(directive.includes('Only this'));
        const optional = TEMPLATE_FIELDS.filter((f) => f.id !== 'objective');
        optional.forEach((f) => {
            assert.ok(!directive.includes(`${f.token}:`), `${f.token} must be omitted when its parameter is blank`);
        });
        assert.ok(!/undefined|null/.test(directive));
    });

    test('buildDirective survives a missing skill, prompt payload or values', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { buildDirective } = (await loadRuntime()).workflowsModule;
        assert.strictEqual(buildDirective(), '', 'no skill means no directive, not a crash');
        assert.strictEqual(buildDirective({}), '');
        assert.strictEqual(buildDirective({ skill: null, values: null }), '');
        const bare = buildDirective({ skill: { skill_name: 'bmad-help' } });
        assert.ok(bare.includes('/bmad-help'));
        assert.ok(!/undefined|NaN/.test(bare), 'a skill with no persona or context must still serialise cleanly');
    });

    test('the generator renders labelled controls and a live preview', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { TEMPLATE_FIELDS } = (await loadRuntime()).workflowsModule;
        const html = await renderWorkflows();
        for (const field of TEMPLATE_FIELDS) {
            assert.ok(new RegExp(`id="directive-${field.id}"`).test(html), `the generator is missing the ${field.id} control`);
            assert.ok(
                new RegExp(`<label[^>]*for="directive-${field.id}"`).test(html),
                `no <label for="directive-${field.id}"> in the generator`
            );
        }
        assert.ok(/data-directive-preview/.test(html), 'the assembled directive preview must be addressable');
        assert.ok(html.includes('/bmad-dev-story'), 'the preview must show the directive for the selected workflow');
    });
});

/* ================================================================== *
 * 5. Workflow surface fetching — AC #2
 * ================================================================== */

describe('workflows surface :: REST plumbing', () => {
    test('loadSkills requests the catalogue for the acting project', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { loadSkills } = (await loadRuntime()).workflowsModule;
        const calls = [];
        const fetchImpl = (url) => {
            calls.push(url);
            return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(SKILLS) });
        };
        const result = await loadSkills('proj_x', { fetchImpl });
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.skills.length, 6);
        assert.strictEqual(calls.length, 1);
        assert.ok(calls[0].startsWith('/api/skills?'), `unexpected url ${calls[0]}`);
        assert.ok(calls[0].includes('projectId=proj_x'));

        // a blank project id falls back to the bootstrap project
        await loadSkills('', { fetchImpl });
        assert.ok(calls[1].includes('projectId=proj_myvibe'));
        await loadSkills(undefined, { fetchImpl });
        assert.ok(calls[2].includes('projectId=proj_myvibe'));
    });

    test('loadSkills tolerates both the bare array and the standard envelope', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { loadSkills } = (await loadRuntime()).workflowsModule;
        const enveloped = await loadSkills('p', {
            fetchImpl: () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, data: SKILLS }) }),
        });
        assert.strictEqual(enveloped.skills.length, 6, 'an enveloped response must be unwrapped');

        const garbage = await loadSkills('p', {
            fetchImpl: () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ nope: true }) }),
        });
        assert.deepStrictEqual(garbage.skills, [], 'an unrecognised body must yield no skills, not undefined');
    });

    test('a failed or offline catalogue request reports an error and no skills', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { loadSkills } = (await loadRuntime()).workflowsModule;
        const failed = await loadSkills('p', {
            fetchImpl: () => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: 'boom' }) }),
        });
        assert.strictEqual(failed.ok, false);
        assert.match(failed.error, /boom/, 'the server message must be surfaced, not swallowed');
        assert.deepStrictEqual(failed.skills, []);

        const offline = await loadSkills('p', { fetchImpl: () => Promise.reject(new Error('ECONNREFUSED')) });
        assert.strictEqual(offline.ok, false);
        assert.ok(offline.error);
        assert.deepStrictEqual(offline.skills, []);

        const unparseable = await loadSkills('p', {
            fetchImpl: () => Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new Error('not json')) }),
        });
        assert.strictEqual(unparseable.ok, false);
    });

    test('loadSkillPrompt resolves the dynamic prompt for one workflow', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { loadSkillPrompt } = (await loadRuntime()).workflowsModule;
        const calls = [];
        const fetchImpl = (url) => {
            calls.push(url);
            return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(PROMPT_DATA) });
        };
        const result = await loadSkillPrompt('bmad-dev-story', 'proj_x', { fetchImpl });
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.prompt.skill.skill_name, 'bmad-dev-story');
        assert.ok(calls[0].startsWith('/api/skills/bmad-dev-story/prompt?'), `unexpected url ${calls[0]}`);
        assert.ok(calls[0].includes('projectId=proj_x'));

        // a skill name is a path segment: it must be encoded, never concatenated raw
        await loadSkillPrompt('bmad dev/story', 'p', { fetchImpl });
        assert.ok(!/bmad dev\/story/.test(calls[1]), `an unencoded skill name escapes its path segment: ${calls[1]}`);
        assert.ok(calls[1].includes(encodeURIComponent('bmad dev/story')));

        const missing = await loadSkillPrompt('', 'p', { fetchImpl });
        assert.strictEqual(missing.ok, false, 'no skill name means no request');
        assert.strictEqual(calls.length, 2, 'a blank skill name must not reach the API');
    });

    test('a 404 from the prompt resolver is reported, not rendered as data', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { loadSkillPrompt } = (await loadRuntime()).workflowsModule;
        const notFound = await loadSkillPrompt('ghost', 'p', {
            fetchImpl: () => Promise.resolve({
                ok: false, status: 404, json: () => Promise.resolve({ error: "Skill 'ghost' not found in database" }),
            }),
        });
        assert.strictEqual(notFound.ok, false);
        assert.match(notFound.error, /not found/i);
        assert.strictEqual(notFound.prompt, null);
    });
});

/* ================================================================== *
 * 6. Workflow surface rendering — AC #1, #5
 * ================================================================== */

describe('workflows surface :: rendering', () => {
    test('renders every workflow with its slash command and persona handle', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderWorkflows();
        for (const skill of SKILLS) {
            assert.ok(html.includes(`/${skill.skill_name}`), `missing workflow /${skill.skill_name}`);
            if (skill.persona_name) {
                assert.ok(html.includes(`@${skill.persona_name}`), `missing persona @${skill.persona_name}`);
            }
        }
        assert.ok(html.includes('Business Analyst'), 'the role must be rendered, not conveyed by chip colour alone');
        assert.ok(!/undefined/.test(html), 'a workflow with no persona or role must not print "undefined"');
    });

    test('every workflow card and persona chip is a real button', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderWorkflows();
        const cards = html.match(/<button[^>]*data-skill="[^"]*"[^>]*>/g) || [];
        assert.strictEqual(cards.length, 6, 'each workflow must be selectable by keyboard, not a clickable div');
        const chips = html.match(/<button[^>]*data-persona-filter="[^"]*"[^>]*>/g) || [];
        assert.strictEqual(chips.length, 6, 'All plus the five persona chips');
        chips.forEach((c) => assert.ok(/aria-pressed="(true|false)"/.test(c), `a filter chip must expose its pressed state: ${c.slice(0, 120)}`));
        assert.strictEqual(countMatches(html, /aria-pressed="true"/g), 1, 'exactly one filter is active at a time');
    });

    test('the selected workflow is announced, not just tinted', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderWorkflows();
        const selected = (html.match(/<button[^>]*data-skill="bmad-dev-story"[^>]*>/) || [])[0];
        assert.ok(selected, 'the selected workflow card must be addressable');
        assert.ok(/aria-current="true"/.test(selected), 'WCAG 1.4.1: selection must not be colour-only');
    });

    test('the search field is labelled', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderWorkflows();
        const input = (html.match(/<input[^>]*id="workflow-search"[^>]*>/) || [])[0];
        assert.ok(input, 'the search box must carry a stable id');
        assert.ok(
            /<label[^>]*for="workflow-search"/.test(html),
            'a placeholder is not a label'
        );
    });

    test('an empty catalogue renders a human-readable empty state', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderWorkflows({ initialSkills: [], initialPrompt: null });
        assert.ok(/no workflows/i.test(html), 'an empty catalogue needs an empty state, not a bare column');
        assert.ok(!/undefined/.test(html));
    });

    test('a filter that matches nothing says so', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderWorkflows({ initialPersona: 'paige', initialSearch: 'no-such-workflow' });
        assert.ok(/no workflows/i.test(html), 'a search with no hits needs its own message');
    });

    test('a failed catalogue load is surfaced, never silently empty', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderWorkflows({ initialSkills: [], initialPrompt: null, initialError: 'Failed to reach .vibe/project.db' });
        assert.ok(/Failed to reach/.test(html), 'the load error must be visible on the surface');
        assert.ok(/role="alert"/.test(html), 'an error must be announced to assistive tech');
    });

    test('rendering never throws for missing or malformed props', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { WorkflowsTab } = await loadRuntime();
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(WorkflowsTab, {})));
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(WorkflowsTab, { initialSkills: null, initialPrompt: null })));
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(WorkflowsTab, { initialSkills: 'nope', initialPrompt: 7 })));
    });

    test('the surface uses the contracted iconography', { timeout: RUNTIME_TIMEOUT }, async () => {
        // SUPPLEMENTARY: source grep. Lucide renders every icon as a bare <svg>,
        // so which icons were imported is only visible in the import statement.
        const src = read(WORKFLOWS_SRC);
        const imported = (src.match(/from 'lucide-react'/) && src.slice(0, src.indexOf("from 'lucide-react'"))) || '';
        for (const icon of ['Cpu', 'Search', 'Play', 'CheckCircle', 'Sparkles', 'Code', 'Terminal', 'UserCheck']) {
            assert.ok(new RegExp(`\\b${icon}\\b`).test(imported), `Subtask 1.5 contracts the ${icon} icon`);
            assert.ok(new RegExp(`<${icon}\\b`).test(src), `${icon} is imported but never rendered`);
        }
    });
});

/* ================================================================== *
 * 7. Master prompt statistics — AC #4
 * ================================================================== */

describe('prompt surface :: metadata counters', () => {
    test('formatCount groups thousands independently of the host locale', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { formatCount } = (await loadRuntime()).promptModule;
        assert.strictEqual(formatCount(0), '0');
        assert.strictEqual(formatCount(340), '340');
        assert.strictEqual(formatCount(12450), '12,450');
        assert.strictEqual(formatCount(1234567), '1,234,567');
        for (const bad of [undefined, null, NaN, Infinity, -5, 'x', {}]) {
            assert.strictEqual(formatCount(bad), '0', `formatCount(${String(bad)}) must degrade to 0`);
        }
    });

    test('computePromptStats counts characters and lines', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { computePromptStats } = (await loadRuntime()).promptModule;
        const stats = computePromptStats('alpha\nbeta\ngamma');
        assert.strictEqual(stats.charCount, 16);
        assert.strictEqual(stats.lineCount, 3);
        assert.strictEqual(stats.charLabel, '16 chars');
        assert.strictEqual(stats.lineLabel, '3 lines');

        // a single trailing newline terminates the last line, it does not add one
        assert.strictEqual(computePromptStats('alpha\n').lineCount, 1);
        assert.strictEqual(computePromptStats('alpha\n\n').lineCount, 2);
        assert.strictEqual(computePromptStats('a\r\nb').lineCount, 2, 'CRLF must not be double-counted');
        assert.strictEqual(computePromptStats('one').lineCount, 1);
    });

    test('an empty or unloaded document reports zero, never NaN', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { computePromptStats } = (await loadRuntime()).promptModule;
        for (const bad of ['', undefined, null, 42, {}, []]) {
            const stats = computePromptStats(bad);
            assert.strictEqual(stats.charCount, 0, `charCount for ${String(bad)}`);
            assert.strictEqual(stats.lineCount, 0, `lineCount for ${String(bad)}`);
            assert.strictEqual(stats.charLabel, '0 chars');
            assert.strictEqual(stats.lineLabel, '0 lines');
        }
    });

    test('the label pluralises so a one-line document does not read "1 lines"', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { computePromptStats } = (await loadRuntime()).promptModule;
        assert.strictEqual(computePromptStats('a').lineLabel, '1 line');
        assert.strictEqual(computePromptStats('a').charLabel, '1 char');
    });

    test('detectSchemaSync reads the embedded DDL rather than assuming it', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { detectSchemaSync } = (await loadRuntime()).promptModule;
        assert.strictEqual(detectSchemaSync(MD_CONTENT), true, 'AD-3: DDL in the document means the bridge is synced');
        assert.strictEqual(detectSchemaSync('create table if not exists epics (id TEXT);'), true, 'the check is case-insensitive');
        assert.strictEqual(detectSchemaSync('# MYVIBE.md\n\nNo schema here.'), false, 'the badge must not claim a sync it cannot see');
        for (const bad of [undefined, null, '', 42, {}]) {
            assert.strictEqual(detectSchemaSync(bad), false, `${String(bad)} must not read as synced`);
        }
    });

    test('the surface renders both counters and the synchronisation badge', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { computePromptStats, SCHEMA_SYNCED_LABEL } = (await loadRuntime()).promptModule;
        const stats = computePromptStats(MD_CONTENT);
        const html = await renderPrompt();
        assert.strictEqual(SCHEMA_SYNCED_LABEL, 'SQL Schema Synced', 'AC #4 contracts this exact badge text');
        assert.ok(html.includes(stats.charLabel), `AC #4 requires the character count (${stats.charLabel})`);
        assert.ok(html.includes(stats.lineLabel), `AC #4 requires the line count (${stats.lineLabel})`);
        assert.ok(html.includes('SQL Schema Synced'));
        assert.ok(/animate-pulse/.test(html), 'AC #4 contracts the pulsing emerald status dot');
        assert.ok(!/undefined|NaN/.test(html));
    });

    test('a document with no DDL does not claim to be synced', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderPrompt({ initialContent: '# MYVIBE.md\n\nNo schema here.' });
        assert.ok(!/SQL Schema Synced/.test(html), 'the badge must never assert a sync the document contradicts');
        assert.ok(/schema/i.test(html), 'the unsynced state still needs to say what it is reporting');
    });
});

/* ================================================================== *
 * 8. Copy to clipboard — AC #4
 * ================================================================== */

describe('prompt surface :: copy to clipboard', () => {
    test('copyPrompt writes the document through the injected clipboard', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { copyPrompt } = (await loadRuntime()).promptModule;
        const written = [];
        const clipboard = { writeText: (t) => { written.push(t); return Promise.resolve(); } };
        const result = await copyPrompt(MD_CONTENT, { clipboard });
        assert.strictEqual(result.ok, true);
        assert.deepStrictEqual(written, [MD_CONTENT], 'the whole document must reach the clipboard');
    });

    test('a rejected or absent clipboard is reported, not swallowed', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { copyPrompt } = (await loadRuntime()).promptModule;

        const denied = await copyPrompt('x', { clipboard: { writeText: () => Promise.reject(new Error('Permission denied')) } });
        assert.strictEqual(denied.ok, false);
        assert.match(denied.error, /Permission denied/, 'a denied clipboard permission must surface its reason');

        // Safari/Firefox over plain http expose no navigator.clipboard at all
        for (const absent of [undefined, null, {}, { writeText: 'nope' }]) {
            const missing = await copyPrompt('x', { clipboard: absent });
            assert.strictEqual(missing.ok, false, `clipboard ${JSON.stringify(absent)} must report failure`);
            assert.ok(missing.error, 'an unavailable clipboard needs a readable message');
        }

        const throwsSync = await copyPrompt('x', { clipboard: { writeText: () => { throw new Error('boom'); } } });
        assert.strictEqual(throwsSync.ok, false, 'a synchronous throw must not escape the promise');
    });

    test('an empty document is never copied', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { copyPrompt } = (await loadRuntime()).promptModule;
        const written = [];
        const clipboard = { writeText: (t) => { written.push(t); return Promise.resolve(); } };
        for (const empty of ['', undefined, null, 42]) {
            const result = await copyPrompt(empty, { clipboard });
            assert.strictEqual(result.ok, false, `${String(empty)} must not be copied`);
        }
        assert.deepStrictEqual(written, [], 'nothing may reach the clipboard while the document is unloaded');
    });

    test('the copy button is disabled until the document loads', { timeout: RUNTIME_TIMEOUT }, async () => {
        const loaded = await renderPrompt();
        const liveBtn = (loaded.match(/<button[^>]*data-action="copy-myvibe"[^>]*>/) || [])[0];
        assert.ok(liveBtn, 'the copy action must be addressable as data-action="copy-myvibe"');
        // `\sdisabled=""` and not just /disabled/: the class list legitimately
        // carries `disabled:*` utilities in BOTH states.
        assert.ok(!/\sdisabled=""/.test(liveBtn), 'a loaded document must be copyable');

        const empty = await renderPrompt({ initialContent: '' });
        const deadBtn = (empty.match(/<button[^>]*data-action="copy-myvibe"[^>]*>/) || [])[0];
        assert.ok(/\sdisabled=""/.test(deadBtn), 'copying an unloaded document would silently copy nothing');
    });

    test('the copy confirmation is a 2-second announced toast', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { COPY_TOAST_MS } = (await loadRuntime()).promptModule;
        assert.strictEqual(COPY_TOAST_MS, 2000, 'AC #4 contracts a 2-second confirmation');

        const idle = await renderPrompt();
        assert.ok(!/Copied to Clipboard!/.test(idle), 'the confirmation must not be present before a copy');

        const copied = await renderPrompt({ initialCopied: true });
        assert.ok(/Copied to Clipboard!/.test(copied), 'AC #4 contracts this confirmation text');
        const toast = (copied.match(/<[^>]*data-toast="copied"[^>]*>/) || [])[0];
        assert.ok(toast, 'the toast must be addressable as data-toast="copied"');
        assert.ok(/role="status"/.test(toast), 'a visual-only toast is invisible to a screen reader');
        assert.ok(/text-emerald-300/.test(copied), 'AC #4 contracts the emerald check treatment');
    });

    test('a failed copy shows the reason instead of a false confirmation', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderPrompt({ initialCopyError: 'Clipboard unavailable over http' });
        assert.ok(/Clipboard unavailable over http/.test(html));
        assert.ok(!/Copied to Clipboard!/.test(html), 'a failure must never render as a success');
        assert.ok(/role="alert"/.test(html));
    });
});

/* ================================================================== *
 * 9. Master prompt loading and terminal frame — AC #3
 * ================================================================== */

describe('prompt surface :: document loading and terminal frame', () => {
    test('loadMasterPrompt reads the regenerated document', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { loadMasterPrompt } = (await loadRuntime()).promptModule;
        const calls = [];
        const result = await loadMasterPrompt({
            fetchImpl: (url) => {
                calls.push(url);
                return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ content: MD_CONTENT }) });
            },
        });
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.content, MD_CONTENT);
        assert.deepStrictEqual(calls, ['/api/myvibe-md'], 'AD-3: the regenerating endpoint is the only source');
    });

    test('a 404, a 500 and an offline backend are all reported', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { loadMasterPrompt } = (await loadRuntime()).promptModule;

        const missing = await loadMasterPrompt({
            fetchImpl: () => Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'MYVIBE.md not found' }) }),
        });
        assert.strictEqual(missing.ok, false);
        assert.match(missing.error, /not found/i);
        assert.strictEqual(missing.content, '');

        const offline = await loadMasterPrompt({ fetchImpl: () => Promise.reject(new Error('ECONNREFUSED')) });
        assert.strictEqual(offline.ok, false);
        assert.ok(offline.error);

        const empty = await loadMasterPrompt({
            fetchImpl: () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) }),
        });
        assert.strictEqual(empty.content, '', 'a body with no content must not yield undefined');
    });

    test('the document renders inside a glassmorphic monospace terminal frame', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderPrompt();
        const frame = (html.match(/<[^>]*data-terminal="myvibe"[^>]*>/) || [])[0];
        assert.ok(frame, 'the terminal window must be addressable as data-terminal="myvibe"');
        assert.ok(/glass-panel/.test(frame), 'UX-DR-9 contracts the glassmorphism panel');
        assert.ok(/border-indigo-500\/30/.test(frame), 'UX-DR-9 contracts the indigo frame border');

        const pre = (html.match(/<pre[^>]*>/) || [])[0];
        assert.ok(pre, 'the document must render in a <pre>, not a collapsed <div>');
        assert.ok(/font-mono/.test(pre) || /font-mono/.test(html), 'AC #3 contracts JetBrains Mono for the document body');
        assert.ok(html.includes('CREATE TABLE IF NOT EXISTS epics'), 'the live document content must be rendered');
        assert.ok(html.includes('MYVIBE.md'), 'the frame must name the file it is showing');
    });

    test('a failed load renders an alert rather than an empty terminal', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderPrompt({ initialContent: '', initialError: 'MYVIBE.md not found' });
        assert.ok(/MYVIBE.md not found/.test(html));
        assert.ok(/role="alert"/.test(html));
        assert.ok(!/undefined/.test(html));
    });

    test('rendering never throws for missing or malformed props', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { MasterPromptTab } = await loadRuntime();
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(MasterPromptTab, {})));
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(MasterPromptTab, { initialContent: null })));
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(MasterPromptTab, { initialContent: 42 })));
    });
});

/* ================================================================== *
 * 10. Theme, focus and contrast — AC #5
 * ================================================================== */

describe('workflows & prompt :: accessibility and tokens', () => {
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

    // Two of the seventeen `focus:outline-none` overrides recorded in
    // deferred-work.md live in WorkflowsTab and MasterPromptTab; this story owns
    // those two files.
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
        const documents = [
            await renderWorkflows(),
            await renderWorkflows({ initialSkills: [], initialPrompt: null }),
            await renderPrompt(),
            await renderPrompt({ initialContent: '' }),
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
        for (const html of [await renderWorkflows(), await renderPrompt()]) {
            const svgs = html.match(/<svg[^>]*>/g) || [];
            assert.ok(svgs.length > 0, 'expected the surface iconography');
            svgs.forEach((s) => assert.ok(/aria-hidden="true"/.test(s), `decorative icon not hidden: ${s.slice(0, 120)}`));
        }
    });

    test('both surfaces are built from labelled sections with real headings', { timeout: RUNTIME_TIMEOUT }, async () => {
        for (const html of [await renderWorkflows(), await renderPrompt()]) {
            const sections = html.match(/<section[^>]*>/g) || [];
            assert.ok(sections.length >= 1, `expected a section per panel, found ${sections.length}`);
            sections.forEach((s) => assert.ok(/aria-label(?:ledby)?="/.test(s), `unnamed section landmark: ${s.slice(0, 120)}`));
            assert.strictEqual(countMatches(html, /<h1\b/g), 1, 'each surface has a single page heading');
            assert.ok(countMatches(html, /<h2\b/g) >= 1, 'each panel needs a heading below the h1');
            if (countMatches(html, /<h4\b/g) > 0) {
                assert.ok(countMatches(html, /<h3\b/g) > 0, 'an h4 without an h3 skips a heading level');
            }
            assert.strictEqual(countMatches(html, /<h5\b|<h6\b/g), 0, 'these surfaces need no heading below h4');
        }
    });

    test('no implicit submit buttons escape their forms', { timeout: RUNTIME_TIMEOUT }, async () => {
        for (const html of [await renderWorkflows(), await renderPrompt()]) {
            const buttons = html.match(/<button\b[^>]*>/g) || [];
            assert.ok(buttons.length > 0);
            buttons.forEach((b) => assert.ok(/type="(?:button|submit)"/.test(b), `implicit button type: ${b.slice(0, 120)}`));
        }
    });

    test('the layouts adapt from mobile to desktop', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderWorkflows();
        const grid = (html.match(/<\w+[^>]*data-grid="workflows"[^>]*>/) || [])[0];
        assert.ok(grid, 'the workflow layout must be addressable as data-grid="workflows"');
        assert.ok(/grid-cols-1/.test(grid), 'NFR-5: one column on mobile');
        assert.ok(/lg:grid-cols-12/.test(grid), 'the catalogue and inspector split on desktop');

        const counters = (html.match(/<\w+[^>]*data-grid="context-counts"[^>]*>/) || [])[0];
        assert.ok(counters, 'the SQLite counters must be addressable as data-grid="context-counts"');
        assert.ok(/grid-cols-2/.test(counters) && /sm:grid-cols-4/.test(counters));
    });
});

/* ================================================================== *
 * 11. REST integration — AC #2, #3, #4 (Tasks 3 and 4)
 * ================================================================== */

function startServer(cwd, port) {
    return new Promise(async (resolve, reject) => {
        const proc = spawn(process.execPath, [SERVER_MODULE], {
            cwd,
            // STORY-302: a story status change auto-triggers a real agent CLI. A
            // regression run must never launch one, so the runner is disabled here;
            // test/workflow-runner.test.js exercises execution for real.
            env: { ...process.env, PORT: String(port), MYVIBE_RUNNER_DISABLED: '1' },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stderr = '';
        proc.stderr.on('data', (d) => { stderr += d; });

        const url = `http://127.0.0.1:${port}`;
        const deadline = Date.now() + 15000;
        while (Date.now() < deadline) {
            if (proc.exitCode !== null) {
                return reject(new Error(`server exited early (code ${proc.exitCode}): ${stderr}`));
            }
            try {
                const res = await fetch(`${url}/api/health`);
                if (res.ok) return resolve({ proc, url });
            } catch (e) { /* not listening yet */ }
            await new Promise(r => setTimeout(r, 150));
        }
        proc.kill();
        reject(new Error(`server did not become ready on port ${port}: ${stderr}`));
    });
}

function stopServer(proc) {
    return new Promise((resolve) => {
        if (!proc || proc.exitCode !== null) return resolve();
        proc.once('exit', resolve);
        proc.kill();
        setTimeout(() => { try { proc.kill('SIGKILL'); } catch (e) { } resolve(); }, 3000).unref();
    });
}

describe('workflows & prompt REST endpoints (AC #2, #3, #4)', () => {
    let child;
    let dir;
    let base;

    const get = async (route) => {
        const res = await fetch(`${base}${route}`);
        let body = null;
        try { body = await res.json(); } catch (e) { body = null; }
        return { status: res.status, body };
    };

    // Best-of-N sampling: NFR-2 targets steady-state latency, not JIT/TCP warm-up
    const fastestMs = async (route, samples = 5) => {
        await fetch(`${base}${route}`);
        let best = Infinity;
        for (let i = 0; i < samples; i++) {
            const start = process.hrtime.bigint();
            const res = await fetch(`${base}${route}`);
            await res.json();
            const elapsed = Number(process.hrtime.bigint() - start) / 1e6;
            if (elapsed < best) best = elapsed;
        }
        return best;
    };

    const sql = async (statement) => {
        const res = await fetch(`${base}/api/sql/execute`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sql: statement }),
        });
        const body = await res.json();
        assert.strictEqual(res.status, 200, `seed failed for ${statement.slice(0, 60)}: ${JSON.stringify(body)}`);
        return body;
    };

    before(async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-wf-'));
        const started = await startServer(dir, PORT);
        child = started.proc;
        base = started.url;

        // `skill_definitions` is filled by scripts/migrate-bmad-to-sqlite.js, not
        // by initDb(), so a fresh database has none. Seed through the public SQL
        // console rather than reaching into the file the server has open.
        const project = await get('/api/projects');
        const projectId = (project.body?.data || project.body)?.[0]?.id || 'proj_myvibe';

        await sql(
            "INSERT INTO skill_definitions (id, project_id, skill_name, persona_name, role, identity, communication_style, principles, system_prompt) " +
            "VALUES ('sk_test_dev', NULL, 'bmad-dev-story', 'amelia', 'Senior Developer', 'Story executor', 'Concise', 'Red-green-refactor', 'You implement stories from the SQLite spine.')"
        );
        await sql(
            "INSERT INTO skill_definitions (id, project_id, skill_name, persona_name, role, system_prompt) " +
            "VALUES ('sk_test_arch', NULL, 'bmad-architecture', 'winston', 'System Architect', 'You own the architecture spine.')"
        );
        await sql(
            `INSERT INTO prd_documents (id, project_id, doc_type, doc_title, section_name, content_markdown) ` +
            `VALUES ('prd_test_1', '${projectId}', 'PRD', 'MyVibe PRD', 'Goals', '# Goals')`
        );
    });

    after(async () => {
        await stopServer(child);
        if (dir) fs.rmSync(dir, { recursive: true, force: true });
    });

    test('GET /api/skills returns the seeded catalogue with its persona columns', async () => {
        const { status, body } = await get('/api/skills?projectId=proj_myvibe');
        assert.strictEqual(status, 200);
        const skills = Array.isArray(body) ? body : body.data;
        assert.ok(Array.isArray(skills), `expected an array of skills, got ${JSON.stringify(body).slice(0, 120)}`);
        assert.strictEqual(skills.length, 2);
        assert.deepStrictEqual(skills.map((s) => s.skill_name), ['bmad-architecture', 'bmad-dev-story'], 'ordered by skill_name');
        const dev = skills.find((s) => s.skill_name === 'bmad-dev-story');
        for (const column of ['id', 'skill_name', 'persona_name', 'role', 'identity', 'communication_style', 'principles', 'updated_at']) {
            assert.ok(column in dev, `GET /api/skills must project ${column} for the catalogue cards`);
        }
        assert.strictEqual(dev.persona_name, 'amelia');
    });

    test('GET /api/skills responds in under 20ms (NFR-2)', async () => {
        const ms = await fastestMs('/api/skills?projectId=proj_myvibe');
        assert.ok(ms < 20, `GET /api/skills took ${ms.toFixed(2)}ms, NFR-2 allows < 20ms`);
    });

    test('GET /api/skills/:skillName/prompt resolves the live SQLite context', async () => {
        const { status, body } = await get('/api/skills/bmad-dev-story/prompt?projectId=proj_myvibe');
        assert.strictEqual(status, 200);
        assert.strictEqual(body.skill.skill_name, 'bmad-dev-story');
        assert.strictEqual(body.projectId, 'proj_myvibe');

        for (const key of ['sysContextCount', 'prdDocsCount', 'epicsCount', 'storiesCount', 'invariantsCount']) {
            assert.ok(Number.isInteger(body.contextSummary[key]), `contextSummary.${key} must be an integer, got ${body.contextSummary[key]}`);
        }
        assert.strictEqual(body.contextSummary.prdDocsCount, 1, 'the seeded PRD document must be counted');
        assert.ok(body.contextSummary.epicsCount > 0, 'the sample seed creates epics; they must be resolved');
    });

    test('the assembled prompt names the workflow it was assembled for', async () => {
        const { body } = await get('/api/skills/bmad-dev-story/prompt?projectId=proj_myvibe');
        assert.ok(typeof body.assembledPrompt === 'string' && body.assembledPrompt.length > 0);
        assert.ok(
            body.assembledPrompt.includes('/bmad-dev-story'),
            'AC #2 requires the assembled prompt; the header must carry the real skill_name column, not undefined'
        );
        assert.ok(!/undefined/.test(body.assembledPrompt), `the assembled prompt leaked "undefined":\n${body.assembledPrompt}`);
        assert.ok(body.assembledPrompt.includes('AMELIA'), 'the persona must be resolved into the directive header');
        assert.ok(
            body.assembledPrompt.includes('You implement stories from the SQLite spine.'),
            'the system_prompt column must be embedded'
        );
    });

    test('GET /api/skills/:skillName/prompt responds in under 20ms (NFR-2)', async () => {
        const ms = await fastestMs('/api/skills/bmad-dev-story/prompt?projectId=proj_myvibe');
        assert.ok(ms < 20, `the prompt resolver took ${ms.toFixed(2)}ms, NFR-2 allows < 20ms`);
    });

    test('an unknown workflow answers 404 rather than an empty prompt', async () => {
        const { status, body } = await get('/api/skills/no-such-workflow/prompt');
        assert.strictEqual(status, 404);
        assert.match(body.error, /not found/i);
    });

    test('GET /api/myvibe-md returns non-empty markdown with the DDL and persona directives', async () => {
        const { status, body } = await get('/api/myvibe-md');
        assert.strictEqual(status, 200);
        assert.ok(typeof body.content === 'string', 'the endpoint must answer { content }');
        assert.ok(body.content.length > 0, 'MYVIBE.md must not be served empty');
        assert.match(body.content, /CREATE TABLE IF NOT EXISTS epics\b/, 'AD-3: the live DDL must be embedded');
        assert.match(body.content, /CREATE TABLE IF NOT EXISTS architecture_invariants\b/);
        for (const persona of ['@mary', '@winston', '@amelia', '@john', '@paige']) {
            assert.ok(body.content.includes(persona), `MYVIBE.md must carry the ${persona} directive`);
        }
        assert.ok(body.content.split('\n').length > 20, 'the master prompt is a document, not a stub');
    });

    test('GET /api/myvibe-md regenerates the bridge before serving it (AD-3)', async () => {
        const target = path.join(dir, 'MYVIBE.md');
        // Wipe the file entirely: only a regeneration inside the request can
        // bring it back, so this proves the call is not a bare file read.
        fs.rmSync(target, { force: true });
        assert.ok(!fs.existsSync(target), 'precondition: MYVIBE.md removed');

        const { status, body } = await get('/api/myvibe-md');
        assert.strictEqual(status, 200, 'the endpoint must regenerate rather than 404 on a missing file');
        assert.ok(fs.existsSync(target), 'db.regeneratePromptBridge() must rewrite MYVIBE.md at the project root');
        assert.ok(body.content.includes('CREATE TABLE'));
    });

    test('a schema mutation is reflected in the very next GET /api/myvibe-md (AD-3)', async () => {
        await sql('CREATE TABLE IF NOT EXISTS story_34_probe (id TEXT PRIMARY KEY)');
        const { body } = await get('/api/myvibe-md');
        assert.match(
            body.content,
            /story_34_probe/,
            'AD-3 requires 100% schema alignment: a table created through the console must appear immediately'
        );
        await sql('DROP TABLE story_34_probe');
    });

    test('GET /api/myvibe-md responds in under 20ms (NFR-2)', async () => {
        // The regeneration writes the file on every call, so this measures the
        // AD-3 round trip rather than a cached read.
        const ms = await fastestMs('/api/myvibe-md');
        assert.ok(ms < 20, `GET /api/myvibe-md took ${ms.toFixed(2)}ms, NFR-2 allows < 20ms`);
    });

    test('the endpoints never crash the process on malformed input', async () => {
        await get('/api/skills?projectId=');
        await get('/api/skills/%20/prompt');
        await get("/api/skills/' OR 1=1 --/prompt");
        const health = await get('/api/health');
        assert.strictEqual(health.status, 200, 'the server must still be alive after hostile input');
    });
});
