/**
 * Kanban drawer — the selected agent and model are read from the live story row.
 *
 * The drawer used to snapshot the story into state and patch only its own copy,
 * so the parent's `stories` array stayed stale and reopening the drawer
 * resurrected the model the page had loaded with. `KanbanTab` now holds only the
 * selected *id* and derives the row from `stories` on every render, which is a
 * property the rendered markup can be held to: change the array, and every read
 * — drawer selects and card badge alike — must move with it.
 *
 * Harness: the repo has no jsdom / testing-library / vitest and must not gain
 * any, so the real `.jsx` modules are loaded through the already-installed Vite
 * runtime (`vite.runnerImport`) and rendered with `react-dom/server`, exactly as
 * `test/workflows-prompt-surfaces.test.js` does. Effects never run under
 * `renderToStaticMarkup`, so `initialSelectedStoryId` is the render seam that
 * makes the open drawer reachable; it defaults to null, which is the browser
 * behaviour (the board always mounts with nothing selected).
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const ROOT = path.join(__dirname, '..');
const KANBAN_SRC = path.join(ROOT, 'src', 'components', 'KanbanTab.jsx');
const WORKFLOWS_SRC = path.join(ROOT, 'src', 'components', 'WorkflowsTab.jsx');
const CATALOG = require(path.join(ROOT, 'shared', 'runner-catalog.json'));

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
                    'vite.runnerImport is unavailable — this suite cannot render the real Kanban board. ' +
                    'Fix the toolchain; do not downgrade these assertions to source-regex checks.'
                );
            }
            const [kanban, workflows] = await Promise.all([
                vite.runnerImport(moduleId(KANBAN_SRC)),
                vite.runnerImport(moduleId(WORKFLOWS_SRC)),
            ]);
            if (typeof kanban.module.default !== 'function') {
                throw new Error('KanbanTab.jsx must default-export a component');
            }
            return { KanbanTab: kanban.module.default, WorkflowsTab: workflows.module.default };
        })();
    }
    return runtimePromise;
}

/* ------------------------------------------------------------------ *
 * Fixtures & markup helpers
 * ------------------------------------------------------------------ */

const AGENT_IDS = CATALOG.agents.map((a) => a.id);
const modelIdsFor = (agentId) => CATALOG.agents.find((a) => a.id === agentId).models.map((m) => m.id);

function story(overrides = {}) {
    return Object.assign(
        {
            id: 'story_501',
            story_key: 'STORY-501',
            title: 'Kanban runner honours the selected model',
            user_story_text: 'As a vibe coder I want the model I picked to be the one that runs',
            acceptance_criteria: 'The POST body carries the newly selected model',
            status: 'IN_PROGRESS',
            assigned_persona: 'amelia',
            assigned_agent: 'antigravity',
            assigned_model: 'gemini-3.6-flash-high',
        },
        overrides
    );
}

function renderKanban(props) {
    return loadRuntime().then(({ KanbanTab }) =>
        renderToStaticMarkup(React.createElement(KanbanTab, Object.assign({
            stories: [story()],
            onUpdateStoryStatus: () => {},
            onUpdateStoryAgentModel: () => {},
            onNewStoryClick: () => {},
        }, props)))
    );
}

function renderWorkflows(props) {
    return loadRuntime().then(({ WorkflowsTab }) =>
        renderToStaticMarkup(React.createElement(WorkflowsTab, Object.assign({ currentProjectId: 'proj_myvibe' }, props)))
    );
}

/** Every `<select>…</select>` in the markup, in document order. */
function selects(markup) {
    return (markup.match(/<select\b[\s\S]*?<\/select>/g) || []).map((block) => {
        const options = [...block.matchAll(/<option\b([^>]*)>/g)].map((m) => m[1]);
        return {
            values: options.map((attrs) => (attrs.match(/value="([^"]*)"/) || [])[1]),
            selected: options
                .filter((attrs) => /\bselected\b/.test(attrs))
                .map((attrs) => (attrs.match(/value="([^"]*)"/) || [])[1]),
        };
    });
}

/** The agent select is the one offering exactly the catalogued agent ids. */
function agentSelect(markup) {
    return selects(markup).find((s) => s.values.join() === AGENT_IDS.join()) || null;
}

/** The model select is the one whose options are all catalogued model ids. */
function modelSelect(markup) {
    const known = new Set(CATALOG.agents.flatMap((a) => a.models.map((m) => m.id)));
    return selects(markup).find((s) => s.values.length > 0 && s.values.every((v) => known.has(v))) || null;
}

/**
 * The markup of one story's card, isolated from its neighbours.
 *
 * Board-wide `markup.includes(...)` cannot tell "every card carries its own
 * badges" from "one card carries both cards' values" — with two stories on the
 * board that is exactly the assertion that matters. Cards are the only elements
 * wearing `glass-panel p-4` (the drawer is `glass-panel w-full`), so splitting
 * on that class yields one chunk per card.
 */
function cardFor(markup, storyKey) {
    return markup.split('class="glass-panel p-4').find((chunk) => chunk.includes(`>${storyKey}<`)) || null;
}

/* ------------------------------------------------------------------ *
 * Tests
 * ------------------------------------------------------------------ */

describe('KanbanTab drawer reads the live story row', () => {
    test('the board mounts with the drawer closed', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban();
        assert.ok(
            !markup.includes('Agent &amp; Model Execution Configuration'),
            'the render seam must default to closed, matching the browser'
        );
        assert.strictEqual(agentSelect(markup), null, 'no agent select is rendered while the drawer is shut');
    });

    test('an open drawer shows the story\'s stored agent and model as selected', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({
            stories: [story({ assigned_agent: 'claude-code', assigned_model: 'claude-opus-5' })],
            initialSelectedStoryId: 'story_501',
        });

        assert.ok(markup.includes('Agent &amp; Model Execution Configuration'), 'the drawer must render');
        assert.deepStrictEqual(agentSelect(markup).selected, ['claude-code']);
        assert.deepStrictEqual(modelSelect(markup).selected, ['claude-opus-5']);
    });

    test('the selection survives a reopen because the drawer never snapshots the row', { timeout: RUNTIME_TIMEOUT }, async () => {
        // Open, close, and reopen — the drawer's content comes from `stories`
        // each time, so the second open shows whatever the parent now holds.
        const before = await renderKanban({
            stories: [story()],
            initialSelectedStoryId: 'story_501',
        });
        assert.deepStrictEqual(agentSelect(before).selected, ['antigravity']);
        assert.deepStrictEqual(modelSelect(before).selected, ['gemini-3.6-flash-high']);

        const closed = await renderKanban({
            stories: [story({ assigned_agent: 'claude-code', assigned_model: 'claude-opus-5' })],
            initialSelectedStoryId: null,
        });
        assert.strictEqual(agentSelect(closed), null);

        const reopened = await renderKanban({
            stories: [story({ assigned_agent: 'claude-code', assigned_model: 'claude-opus-5' })],
            initialSelectedStoryId: 'story_501',
        });
        assert.deepStrictEqual(agentSelect(reopened).selected, ['claude-code'], 'the reopened drawer must not resurrect the old agent');
        assert.deepStrictEqual(modelSelect(reopened).selected, ['claude-opus-5'], 'the reopened drawer must not resurrect the old model');
    });

    test('the card badge and the drawer read the same live row', { timeout: RUNTIME_TIMEOUT }, async () => {
        // The Run buttons take their arguments from exactly these two values, so
        // a badge that agrees with the drawer is the rendered proof that a run
        // launched without a reload carries the newly selected model.
        const markup = await renderKanban({
            stories: [story({ assigned_agent: 'claude-code', assigned_model: 'claude-fable-5' })],
            initialSelectedStoryId: 'story_501',
        });

        assert.ok(markup.includes('claude-fable-5'), 'the card badge must show the live model');
        assert.ok(markup.includes('>claude-code<'), 'the card badge must show the live agent');
        assert.deepStrictEqual(modelSelect(markup).selected, ['claude-fable-5']);
    });

    test('a retired stored model resolves to the agent default rather than rendering unselected', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({
            stories: [story({ assigned_agent: 'claude-code', assigned_model: 'claude-3-5-sonnet' })],
            initialSelectedStoryId: 'story_501',
        });

        assert.ok(!markup.includes('claude-3-5-sonnet'), 'a retired id must never be offered or displayed');
        assert.deepStrictEqual(
            modelSelect(markup).selected,
            ['claude-opus-5'],
            'an unselected select would silently post its first option instead'
        );
    });

    test('the drawer renders without an owner-supplied mutation handler', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({
            stories: [story()],
            initialSelectedStoryId: 'story_501',
            onUpdateStoryAgentModel: undefined,
        });
        assert.ok(markup.includes('Agent &amp; Model Execution Configuration'));
    });
});

// --- STORY-303 AC #1: agent and model badges on every card -------------------
//
// The suite above reads the badges only through an *open drawer*, where the
// selects carry the same two values, so a card that rendered no badges at all
// would still satisfy it. AC #1 is a property of the closed board — the state
// it is actually looked at in — and of every card on it, not just a selected
// one.
describe('STORY-303: every card carries its agent and model badge', () => {
    test('a card shows its own agent and model with the drawer shut', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({
            stories: [story({ assigned_agent: 'claude-code', assigned_model: 'claude-fable-5' })],
        });

        assert.strictEqual(agentSelect(markup), null, 'this is the closed board, not the drawer');
        const card = cardFor(markup, 'STORY-501');
        assert.ok(card, 'the card must render');
        assert.ok(card.includes('claude-code'), 'the card must badge the assigned agent');
        assert.ok(card.includes('claude-fable-5'), 'the card must badge the assigned model');
    });

    // The badges are what tell two cards apart at a glance, so they have to be
    // per-card. A single shared read — or a badge that took its value from the
    // first story on the board — would show both cards the same pair.
    test('cards in different lanes badge their own values, not each other\'s', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({
            stories: [
                story({ id: 'a', story_key: 'STORY-A', status: 'IN_PROGRESS', assigned_agent: 'antigravity', assigned_model: 'gemini-3.1-pro-high' }),
                story({ id: 'b', story_key: 'STORY-B', status: 'IN_REVIEW', assigned_agent: 'claude-code', assigned_model: 'claude-opus-5' }),
            ],
        });

        const a = cardFor(markup, 'STORY-A');
        const b = cardFor(markup, 'STORY-B');
        assert.ok(a && b, 'both cards must render');

        assert.ok(a.includes('antigravity') && a.includes('gemini-3.1-pro-high'));
        assert.ok(!a.includes('claude-code') && !a.includes('claude-opus-5'), "STORY-A must not wear STORY-B's badges");

        assert.ok(b.includes('claude-code') && b.includes('claude-opus-5'));
        assert.ok(!b.includes('antigravity') && !b.includes('gemini-3.1-pro-high'), "STORY-B must not wear STORY-A's badges");
    });

    // Subtask 1.3. A row written before the API validated these columns — or by
    // the SQL console, which still bypasses it — can hold null or a retired id.
    // Rendering that raw would put an empty badge, or a model nothing can run,
    // in front of the user; the Run buttons take their arguments from these same
    // two values, so the badge must show what would actually be spawned.
    test('a card with no stored agent or model falls back to the catalogue defaults', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({
            stories: [story({ assigned_agent: undefined, assigned_model: undefined })],
        });

        const card = cardFor(markup, 'STORY-501');
        assert.ok(card.includes(CATALOG.defaultAgent), 'an unset agent must badge the catalogue default');
        assert.ok(
            card.includes(CATALOG.agents.find((a) => a.id === CATALOG.defaultAgent).defaultModel),
            'an unset model must badge that agent\'s default'
        );
    });

    test('a card holding a retired model badges the runnable one instead', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({
            stories: [story({ assigned_agent: 'claude-code', assigned_model: 'claude-3-5-sonnet' })],
        });

        const card = cardFor(markup, 'STORY-501');
        assert.ok(!card.includes('claude-3-5-sonnet'), 'a retired id must never reach the badge');
        assert.ok(card.includes('claude-opus-5'), 'the badge must name the model a run would actually use');
    });
});

describe('both surfaces render the same catalogue', () => {
    test('the drawer offers exactly the catalogued agents and that agent\'s models', { timeout: RUNTIME_TIMEOUT }, async () => {
        for (const agent of CATALOG.agents) {
            const markup = await renderKanban({
                stories: [story({ assigned_agent: agent.id, assigned_model: agent.defaultModel })],
                initialSelectedStoryId: 'story_501',
            });

            assert.deepStrictEqual(agentSelect(markup).values, AGENT_IDS);
            assert.deepStrictEqual(
                modelSelect(markup).values,
                modelIdsFor(agent.id),
                `${agent.id}'s model list must come from the catalogue`
            );
        }
    });

    test('the Workflows automation matrix offers the identical lists', { timeout: RUNTIME_TIMEOUT }, async () => {
        const workflows = await renderWorkflows();
        const kanban = await renderKanban({
            stories: [story()],
            initialSelectedStoryId: 'story_501',
        });

        // With no configs loaded the matrix falls back to the default agent,
        // which is the agent the fixture story carries.
        const defaultAgent = CATALOG.defaultAgent;
        assert.deepStrictEqual(agentSelect(workflows).values, AGENT_IDS, 'the matrix must offer the catalogued agents');
        assert.deepStrictEqual(
            modelSelect(workflows).values,
            modelIdsFor(defaultAgent),
            'the matrix model list must come from the catalogue'
        );
        assert.deepStrictEqual(
            modelSelect(workflows).values,
            modelSelect(kanban).values,
            'the two surfaces must not drift apart the way their hardcoded lists did'
        );
        assert.deepStrictEqual(modelSelect(workflows).selected, [CATALOG.agents.find((a) => a.id === defaultAgent).defaultModel]);
    });
});
