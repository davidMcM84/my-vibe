/**
 * STORY-716 — Adding Stories Directly from Kanban
 *
 * Acceptance criteria:
 * "New Story" button bring up "create user story" form in the Kanban tab without navigating to Epics and Stories
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const ROOT = path.join(__dirname, '..');
const KANBAN_SRC = path.join(ROOT, 'src', 'components', 'KanbanTab.jsx');

const RUNTIME_TIMEOUT = 120000;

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
                throw new Error('vite.runnerImport is unavailable');
            }
            const kanban = await vite.runnerImport(moduleId(KANBAN_SRC));
            return { KanbanTab: kanban.module.default };
        })();
    }
    return runtimePromise;
}

const SAMPLE_EPICS = [
    { id: 'epic_1', epic_key: 'EPIC-101', title: 'Core Framework' },
    { id: 'epic_2', epic_key: 'EPIC-102', title: 'Kanban Features' },
];

describe('STORY-716 :: Adding Stories Directly from Kanban', () => {
    test('renders New Story button on Kanban tab toolbar', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { KanbanTab } = await loadRuntime();
        const html = renderToStaticMarkup(
            React.createElement(KanbanTab, {
                stories: [],
                epics: SAMPLE_EPICS,
                onUpdateStoryStatus: () => {},
                onUpdateStoryAgentModel: () => {},
                onCreateStory: () => {},
            })
        );
        assert.ok(html.includes('New Story'), 'KanbanTab toolbar must contain New Story button text');
        assert.ok(html.includes('aria-label="New Story"'), 'KanbanTab toolbar must have aria-label="New Story" button');
    });

    test('accepts epics prop and renders parent epic options when modal open', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { KanbanTab } = await loadRuntime();
        const html = renderToStaticMarkup(
            React.createElement(KanbanTab, {
                stories: [],
                epics: SAMPLE_EPICS,
                initialCreateStoryModalOpen: true,
                onUpdateStoryStatus: () => {},
                onUpdateStoryAgentModel: () => {},
                onCreateStory: () => {},
            })
        );
        assert.ok(html.includes('id="kanban-story-modal-title"'), 'KanbanTab renders the kanban-story-modal element');
        assert.ok(html.includes('EPIC-101: Core Framework'), 'Renders first epic option in Parent Epic select');
        assert.ok(html.includes('EPIC-102: Kanban Features'), 'Renders second epic option in Parent Epic select');
    });
});
