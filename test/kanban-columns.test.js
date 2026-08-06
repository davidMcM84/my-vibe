/**
 * Kanban lanes — every stored status renders in exactly one column.
 *
 * The board used to declare four columns inline and bucket with
 * `s.status === col.id`, so a row whose status was not one of those four
 * literals was rendered by nothing at all: STORY-303 (`ready-for-dev`) and
 * STORY-302 (`COMPLETED`) were simply invisible. The lanes now come from
 * shared/story-statuses.json — the same file server/index.js validates against
 * and server/db.js repairs toward — and bucketing goes through `resolveStatus`,
 * which is what turns "no lane matched" into "the Backlog lane".
 *
 * Harness: the repo has no jsdom / testing-library / vitest and must not gain
 * any, so the real `.jsx` module is loaded through the already-installed Vite
 * runtime (`vite.runnerImport`) and rendered with `react-dom/server`, exactly as
 * test/kanban-model-selection.test.js does.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const ROOT = path.join(__dirname, '..');
const KANBAN_SRC = path.join(ROOT, 'src', 'components', 'KanbanTab.jsx');
const CATALOG = require(path.join(ROOT, 'shared', 'story-statuses.json'));

const STATUS_IDS = CATALOG.statuses.map((s) => s.id);
const STATUS_LABELS = CATALOG.statuses.map((s) => s.label);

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
            const kanban = await vite.runnerImport(moduleId(KANBAN_SRC));
            if (typeof kanban.module.default !== 'function') {
                throw new Error('KanbanTab.jsx must default-export a component');
            }
            return { KanbanTab: kanban.module.default };
        })();
    }
    return runtimePromise;
}

/* ------------------------------------------------------------------ *
 * Fixtures & markup helpers
 * ------------------------------------------------------------------ */

let seq = 0;
function story(overrides = {}) {
    seq += 1;
    return Object.assign(
        {
            id: `story_${600 + seq}`,
            story_key: `STORY-${600 + seq}`,
            title: 'A story that must be visible somewhere',
            user_story_text: 'As a vibe coder I want every row to land in a lane',
            acceptance_criteria: 'The card renders in exactly one column',
            status: 'BACKLOG',
            assigned_persona: 'amelia',
            assigned_agent: 'claude-code',
            assigned_model: 'claude-opus-5',
        },
        overrides
    );
}

function renderKanban(props) {
    return loadRuntime().then(({ KanbanTab }) =>
        renderToStaticMarkup(React.createElement(KanbanTab, Object.assign({
            stories: [],
            onUpdateStoryStatus: () => {},
            onUpdateStoryAgentModel: () => {},
            onNewStoryClick: () => {},
        }, props)))
    );
}

// Each column header carries its label in this span, and the cards for that
// column render between it and the next header — so slicing the markup on the
// headers gives one body per lane, in document order. Only valid with the
// drawer closed, which is how the board mounts.
const HEADER = /<span class="font-semibold text-xs tracking-wide">([^<]*)<\/span>/g;

function lanes(markup) {
    const marks = [...markup.matchAll(HEADER)];
    return marks.map((mark, i) => {
        const body = markup.slice(mark.index, i + 1 < marks.length ? marks[i + 1].index : markup.length);
        const count = (body.match(/rounded-full[^>]*>(\d+)</) || [])[1];
        return { title: mark[1], count: count === undefined ? null : Number(count), body };
    });
}

function lane(markup, title) {
    const found = lanes(markup).find((l) => l.title === title);
    assert.ok(found, `the board must render a '${title}' lane; it rendered: ${lanes(markup).map((l) => l.title).join(', ')}`);
    return found;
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

/** The "Move state" select is the one offering exactly the catalogued statuses. */
function statusSelect(markup) {
    return selects(markup).find((s) => s.values.join() === STATUS_IDS.join()) || null;
}

/* ------------------------------------------------------------------ *
 * Tests
 * ------------------------------------------------------------------ */

describe('KanbanTab renders one lane per catalogued status', () => {
    test('the lanes are the catalogue, in catalogue order', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban();

        assert.deepStrictEqual(
            lanes(markup).map((l) => l.title),
            STATUS_LABELS,
            'the board must render one column per catalogued status, in the order the catalogue lists them'
        );
    });

    test('Ready for Dev sits between Backlog and In Progress', { timeout: RUNTIME_TIMEOUT }, async () => {
        // The lane is a staging step in the lifecycle, not a trailing bucket —
        // reading the board left to right has to describe the flow of work.
        const titles = lanes(await renderKanban()).map((l) => l.title);
        assert.strictEqual(titles.indexOf('Ready for Dev'), titles.indexOf('Backlog') + 1);
        assert.strictEqual(titles.indexOf('In Progress'), titles.indexOf('Ready for Dev') + 1);
    });

    test('a READY_FOR_DEV story renders in the Ready for Dev lane', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({ stories: [story({ status: 'READY_FOR_DEV', story_key: 'STORY-303' })] });

        assert.ok(lane(markup, 'Ready for Dev').body.includes('STORY-303'), 'the card must render in its own lane');
        assert.strictEqual(lane(markup, 'Ready for Dev').count, 1, 'the lane header must count it');
        assert.strictEqual(lane(markup, 'Backlog').count, 0, 'and no other lane may claim it');
    });

    test('drifted spellings land in the lane they name, not nowhere', { timeout: RUNTIME_TIMEOUT }, async () => {
        // The exact two rows that vanished. A client render must not depend on
        // the boot repair having already run — the board resolves for itself.
        const markup = await renderKanban({
            stories: [
                story({ status: 'ready-for-dev', story_key: 'STORY-303' }),
                story({ status: 'COMPLETED', story_key: 'STORY-302' }),
            ],
        });

        assert.ok(lane(markup, 'Ready for Dev').body.includes('STORY-303'), 'a hyphenated status must resolve to its lane');
        assert.ok(lane(markup, 'Completed').body.includes('STORY-302'), 'the COMPLETED alias must resolve to Completed');
    });

    test('a status outside the catalogue renders in Backlog rather than disappearing', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({ stories: [story({ status: 'WEIRD', story_key: 'STORY-999' })] });

        assert.ok(markup.includes('STORY-999'), 'an unresolvable status must never make a card vanish');
        assert.ok(lane(markup, 'Backlog').body.includes('STORY-999'), 'the fallback lane is Backlog');

        // A select whose value matches none of its options renders unselected
        // and would silently post its first option on the next change.
        assert.deepStrictEqual(
            statusSelect(markup).selected,
            ['BACKLOG'],
            "the card's Move state select must show the lane it is actually in"
        );
    });

    test('every story is counted in exactly one lane', { timeout: RUNTIME_TIMEOUT }, async () => {
        const stories = [
            story({ status: 'BACKLOG' }),
            story({ status: 'READY_FOR_DEV' }),
            story({ status: 'ready-for-dev' }),
            story({ status: 'IN_PROGRESS' }),
            story({ status: 'IN_REVIEW' }),
            story({ status: 'DONE' }),
            story({ status: 'COMPLETED' }),
            story({ status: 'WEIRD' }),
            story({ status: null }),
        ];
        const markup = await renderKanban({ stories });

        const counts = lanes(markup).map((l) => l.count);
        assert.strictEqual(
            counts.reduce((a, b) => a + b, 0),
            stories.length,
            'the lane counts must sum to the story count — a row rendered nowhere is the bug this lane exists to prevent'
        );
        for (const s of stories) {
            const holders = lanes(markup).filter((l) => l.body.includes(s.story_key));
            assert.strictEqual(holders.length, 1, `${s.story_key} (${s.status}) must render in exactly one lane`);
        }
    });

    test('the Move state options are the catalogue, labels and all', { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({ stories: [story({ status: 'READY_FOR_DEV' })] });

        assert.deepStrictEqual(
            statusSelect(markup).values,
            STATUS_IDS,
            'the select must offer every lane the board renders, so a card can be moved into any of them'
        );
        assert.deepStrictEqual(statusSelect(markup).selected, ['READY_FOR_DEV']);
        for (const label of STATUS_LABELS) {
            assert.ok(markup.includes(`>${label}</option>`), `the '${label}' option must carry its catalogue label`);
        }
    });

    test("the Ready for Dev lane's Run button dispatches /bmad-dev-story", { timeout: RUNTIME_TIMEOUT }, async () => {
        const markup = await renderKanban({ stories: [story({ status: 'READY_FOR_DEV' })] });

        assert.ok(
            lane(markup, 'Ready for Dev').body.includes('Run /bmad-dev-story'),
            'the lane must offer the workflow its catalogue entry names'
        );
    });

    test('the Completed lane offers no Run button', { timeout: RUNTIME_TIMEOUT }, async () => {
        // Its catalogue entry has no defaultWorkflow — there is nothing left to
        // run on a finished story.
        const markup = await renderKanban({ stories: [story({ status: 'DONE' })] });

        assert.ok(!lane(markup, 'Completed').body.includes('Run /'), 'a lane with no default workflow must render no Run button');
    });
});
