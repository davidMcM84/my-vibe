/**
 * STORY-304 — Story Drawer Runner Selector & Live Log Viewer
 *
 * Acceptance Criteria:
 * 1. Agent & Model dropdowns in drawer
 * 2. Live BMAD Workflow Runs terminal panel
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const ROOT = path.join(__dirname, '..');
const KANBAN_SRC = path.join(ROOT, 'src', 'components', 'KanbanTab.jsx');
const CATALOG = require(path.join(ROOT, 'shared', 'runner-catalog.json'));

const RUNTIME_TIMEOUT = 120000;

function moduleId(absPath) {
    const posix = path.resolve(absPath).replace(/\\/g, '/');
    return posix.startsWith('/') ? posix : '/' + posix;
}

let runtimePromise = null;
function loadKanban() {
    if (!runtimePromise) {
        runtimePromise = (async () => {
            const vite = await import('vite');
            const kanban = await vite.runnerImport(moduleId(KANBAN_SRC));
            return kanban.module.default;
        })();
    }
    return runtimePromise;
}

function mockStory(overrides = {}) {
    return Object.assign(
        {
            id: 'story_304_test',
            story_key: 'STORY-304',
            title: 'Story Drawer Runner Selector & Live Log Viewer',
            user_story_text: 'As a developer I want to configure agent/model per story and view execution run logs directly inside the story drawer',
            acceptance_criteria: '1. Agent & Model dropdowns in drawer\n2. Live BMAD Workflow Runs terminal panel',
            status: 'READY_FOR_DEV',
            assigned_persona: 'paige',
            assigned_agent: 'antigravity',
            assigned_model: 'gemini-3.6-flash-high',
        },
        overrides
    );
}

async function renderKanban(props = {}) {
    const KanbanTab = await loadKanban();
    return renderToStaticMarkup(
        React.createElement(
            KanbanTab,
            Object.assign(
                {
                    stories: [mockStory()],
                    onUpdateStoryStatus: () => {},
                    onUpdateStoryAgentModel: () => {},
                    onNewStoryClick: () => {},
                },
                props
            )
        )
    );
}

describe('STORY-304: Story Drawer Runner Selector & Live Log Viewer', () => {
    test('AC #1: Drawer renders Agent & Model dropdown controls for selected story', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({ initialSelectedStoryId: 'story_304_test' });

        assert.ok(markup.includes('Agent &amp; Model Execution Configuration'), 'Drawer must render execution configuration header');
        assert.ok(markup.includes('Assigned Agent'), 'Drawer must render Assigned Agent label');
        assert.ok(markup.includes('Target Model'), 'Drawer must render Target Model label');
        assert.ok(markup.includes('antigravity'), 'Drawer options must include antigravity agent');
        assert.ok(markup.includes('gemini-3.6-flash-high'), 'Drawer options must include selected model');
    });

    test('AC #2: Drawer renders Live BMAD Workflow Runs terminal panel', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({ initialSelectedStoryId: 'story_304_test' });

        assert.ok(markup.includes('Live BMAD Workflow Runs'), 'Terminal panel must carry Live BMAD Workflow Runs title');
        assert.ok(markup.includes('Run /bmad-dev-story'), 'Terminal panel must feature Run /bmad-dev-story button');
        assert.ok(markup.includes('Run /bmad-code-review'), 'Terminal panel must feature Run /bmad-code-review button');
        assert.ok(markup.includes('Terminal Output'), 'Terminal window header must render Terminal Output banner');
    });

    test('AC #2: Terminal viewer shows empty log prompt when no runs exist', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({ initialSelectedStoryId: 'story_304_test' });

        assert.ok(
            markup.includes('No workflow runs logged yet for this story'),
            'Empty state notice must instruct user how to launch a run'
        );
    });
});
