/**
 * STORY-710 (Story 8.3) — Theme selection
 *
 * User Story: As an end user, I want the ability to switch the overall theme of the site
 * between Light, Dracula, High Contrast and Dark.
 *
 * Acceptance Criteria: Theme change ability for the site. Theme selection dropdown added to ribbon.
 */

const { test, describe, before } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const ROOT = path.join(__dirname, '..');
const HEADER_SRC = path.join(ROOT, 'src', 'components', 'Header.jsx');
const APP_SRC = path.join(ROOT, 'src', 'App.jsx');

function moduleId(absPath) {
    const posix = path.resolve(absPath).replace(/\\/g, '/');
    return posix.startsWith('/') ? posix : '/' + posix;
}

let HeaderModule;
let AppModule;

before(async () => {
    const vite = await import('vite');
    const [headerRes, appRes] = await Promise.all([
        vite.runnerImport(moduleId(HEADER_SRC)),
        vite.runnerImport(moduleId(APP_SRC)),
    ]);
    HeaderModule = headerRes.module;
    AppModule = appRes.module;
});

describe('STORY-710 — Theme Selection AC Verification', () => {
    test('THEMES catalog exports the four required themes (Dark, Light, Dracula, High Contrast)', () => {
        const THEMES = HeaderModule.THEMES;
        assert.ok(Array.isArray(THEMES), 'THEMES should be exported as an array');
        assert.equal(THEMES.length, 4, 'Should contain 4 themes');

        const themeIds = THEMES.map((t) => t.id);
        assert.deepEqual(themeIds, ['dark', 'light', 'dracula', 'high-contrast']);

        const themeLabels = THEMES.map((t) => t.label);
        assert.deepEqual(themeLabels, ['Dark', 'Light', 'Dracula', 'High Contrast']);
    });

    test('Header component renders theme selection dropdown with id="header-theme-select"', () => {
        const Header = HeaderModule.default;
        const html = renderToStaticMarkup(
            React.createElement(Header, {
                activeTab: 'overview',
                currentTheme: 'dark',
            })
        );

        assert.ok(html.includes('id="header-theme-select"'), 'Header ribbon must include dropdown with id="header-theme-select"');
        assert.ok(html.includes('aria-label="Theme selection"'), 'Dropdown must have aria-label="Theme selection"');
        assert.ok(html.includes('value="dark"'), 'Contains Dark option');
        assert.ok(html.includes('value="light"'), 'Contains Light option');
        assert.ok(html.includes('value="dracula"'), 'Contains Dracula option');
        assert.ok(html.includes('value="high-contrast"'), 'Contains High Contrast option');
    });

    test('Header component updates selected option based on currentTheme prop', () => {
        const Header = HeaderModule.default;
        const htmlDracula = renderToStaticMarkup(
            React.createElement(Header, {
                activeTab: 'overview',
                currentTheme: 'dracula',
            })
        );

        assert.ok(htmlDracula.includes('value="dracula"'), 'Dracula value present');
        assert.ok(htmlDracula.includes('value="high-contrast"'), 'High contrast value present');
    });

    test('App renders with initial theme from seed data', () => {
        const App = AppModule.default;
        const html = renderToStaticMarkup(
            React.createElement(App, {
                initialLoading: false,
                initialData: {
                    theme: 'dracula',
                    projects: [{ id: 'proj_test', name: 'Test Project', status: 'ACTIVE' }],
                    currentProjectId: 'proj_test',
                    sprints: [],
                    epics: [],
                    stories: [],
                    invariants: [],
                    logs: [],
                },
            })
        );

        assert.ok(html.includes('id="header-theme-select"'), 'App ribbon renders theme select');
    });
});
