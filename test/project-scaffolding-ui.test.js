/**
 * Story 3.6 — project scaffolding modal surface.
 *
 * Two halves, following the pattern Stories 3.4 and 3.5 settled on:
 *
 *   1. A zero-dependency component harness. The repo has no jsdom /
 *      testing-library / vitest and must not gain any, so the real `.jsx`
 *      modules are loaded through the already-installed Vite runtime
 *      (`vite.runnerImport`) and rendered with `react-dom/server`.
 *   2. A live Express + SQLite block that boots the real server in a throwaway
 *      directory and drives `POST /api/projects/init` over HTTP, so the
 *      transactional scaffold, the audit row and the MYVIBE.md regeneration are
 *      asserted against a real database rather than a fetch double.
 *
 * `NewProjectModal` holds hooks (its form state is genuinely local), so it
 * cannot be invoked as a plain function. Every decision a test needs to drive
 * therefore lives in an exported pure function, exactly as `EpicsTab` does:
 *
 *   - `validateProjectForm` owns the "Project Name is required" rule.
 *   - `buildProjectPayload` owns the exact `{ name, vision }` wire body.
 *   - `initializeProject` owns validate → POST → unwrap → callbacks, driven
 *     here by a fake `fetchImpl`.
 *   - `handleDialogKeyDown` / `focusableWithin` (from `Modal.jsx`) own Escape
 *     and the Tab trap, and are re-driven here because this modal now depends
 *     on them.
 *
 * If the Vite runtime is unavailable this suite FAILS rather than silently
 * degrading. A small number of *supplementary* assertions are plain source
 * greps, each tagged `SUPPLEMENTARY:` at its site.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const ROOT = path.join(__dirname, '..');
const MODAL_SRC = path.join(ROOT, 'src', 'components', 'Modal.jsx');
const NEW_PROJECT_SRC = path.join(ROOT, 'src', 'components', 'NewProjectModal.jsx');
const HEADER_SRC = path.join(ROOT, 'src', 'components', 'Header.jsx');
const APP_SRC = path.join(ROOT, 'src', 'App.jsx');
const SERVER_MODULE = path.join(ROOT, 'server', 'index.js');

// The surface this story owns. Contrast, focus and token rules are enumerated
// across it; `Modal.jsx` is already enumerated by test/epics-invariants-ui.js.
const SURFACE_FILES = [NEW_PROJECT_SRC];

// The first runnerImport spins up a Vite module runner; give tests room.
const RUNTIME_TIMEOUT = 120000;

function getFreePort() {
    return new Promise((resolve) => {
        const srv = net.createServer();
        srv.listen(0, '127.0.0.1', () => {
            const port = srv.address().port;
            srv.close(() => resolve(port));
        });
    });
}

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
                    'vite.runnerImport is unavailable — the project scaffolding suite cannot render real ' +
                    'components. Fix the toolchain; do not downgrade these assertions to source-regex checks.'
                );
            }
            const [modal, newProject, header, app] = await Promise.all([
                vite.runnerImport(moduleId(MODAL_SRC)),
                vite.runnerImport(moduleId(NEW_PROJECT_SRC)),
                vite.runnerImport(moduleId(HEADER_SRC)),
                vite.runnerImport(moduleId(APP_SRC)),
            ]);

            const required = {
                'Modal.jsx': [modal.module, ['default', 'Field', 'handleDialogKeyDown', 'focusableWithin']],
                'NewProjectModal.jsx': [newProject.module, ['default', 'validateProjectForm', 'buildProjectPayload',
                    'extractCreatedProject', 'readErrorMessage', 'initializeProject']],
                'Header.jsx': [header.module, ['default', 'TABS']],
                'App.jsx': [app.module, ['default', 'resolveSelectedProjectId']],
            };
            for (const [file, [mod, names]] of Object.entries(required)) {
                for (const name of names) {
                    if (typeof mod[name] !== 'function' && typeof mod[name] !== 'object') {
                        throw new Error(`${file} must export ${name}()`);
                    }
                }
            }

            return {
                Modal: modal.module.default,
                NewProjectModal: newProject.module.default,
                Header: header.module.default,
                modalModule: modal.module,
                newProjectModule: newProject.module,
                headerModule: header.module,
                appModule: app.module,
            };
        })();
    }
    return runtimePromise;
}

/* ------------------------------------------------------------------ *
 * Render helpers
 * ------------------------------------------------------------------ */

function modalProps(overrides = {}) {
    return Object.assign(
        { isOpen: true, onClose: () => { }, onProjectCreated: () => { } },
        overrides
    );
}

function renderModal(overrides) {
    return loadRuntime().then(({ NewProjectModal }) =>
        renderToStaticMarkup(React.createElement(NewProjectModal, modalProps(overrides)))
    );
}

/* ------------------------------------------------------------------ *
 * DOM doubles for the focus-trap contract
 * ------------------------------------------------------------------ */

function fakeFocusable(name, focused, extra = {}) {
    return Object.assign(
        { name, focus() { focused.push(name); }, hasAttribute: () => false, getAttribute: () => null },
        extra
    );
}

function fakeDialog(items) {
    return { querySelectorAll: () => items };
}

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
 * fetch doubles
 * ------------------------------------------------------------------ */

/** A fetch double that records its calls and answers a fixed response. */
function fakeFetch(response, calls = []) {
    return Object.assign(
        (url, init) => {
            calls.push({ url, init });
            return Promise.resolve(response);
        },
        { calls }
    );
}

/** The real 201 body shape of POST /api/projects/init. */
function initResponse(project, status = 201) {
    return {
        ok: status >= 200 && status < 300,
        status,
        headers: { get: () => 'application/json' },
        json: () => Promise.resolve({
            project,
            sprintId: 'sprint_1',
            epicId: 'epic_1',
            storyId: 'story_1',
            message: 'Successfully initialized',
        }),
    };
}

function errorResponse(status, body) {
    return {
        ok: false,
        status,
        headers: { get: () => 'application/json' },
        json: () => Promise.resolve(body),
    };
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
    return 0.2126 * channel(parseInt(h.slice(0, 2), 16))
        + 0.7152 * channel(parseInt(h.slice(2, 4), 16))
        + 0.0722 * channel(parseInt(h.slice(4, 6), 16));
}

function contrast(fg, bg) {
    const a = luminance(fg);
    const b = luminance(bg);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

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

describe('project scaffolding :: test runtime', () => {
    test('vite.runnerImport renders the real modal module', { timeout: RUNTIME_TIMEOUT }, async () => {
        const vite = await import('vite');
        assert.strictEqual(
            typeof vite.runnerImport,
            'function',
            'vite.runnerImport must exist; this suite is not allowed to fall back to source-regex mode'
        );
        const { NewProjectModal } = await loadRuntime();
        assert.strictEqual(typeof NewProjectModal, 'function');

        const html = await renderModal();
        assert.ok(html.startsWith('<div'), 'the open modal must server-render real markup');
        assert.ok(html.includes('<svg'), 'Lucide icons must actually render (runtime, not regex)');
    });
});

/* ================================================================== *
 * 2. Form validation — AC #5, Subtask 1.2
 * ================================================================== */

describe('project scaffolding :: form validation', () => {
    test('validateProjectForm requires a non-empty project name', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { validateProjectForm } = (await loadRuntime()).newProjectModule;

        assert.deepStrictEqual(validateProjectForm({ name: 'Atlas', vision: '' }), { valid: true, errors: {} });

        for (const blank of ['', '   ', '\t\n', undefined, null, 42, {}]) {
            const r = validateProjectForm({ name: blank });
            assert.strictEqual(r.valid, false, `name ${JSON.stringify(blank)} must be rejected`);
            assert.ok(r.errors.name, 'a rejected name needs a human-readable message');
            assert.match(r.errors.name, /name/i, 'the message must name the offending field');
        }

        assert.strictEqual(validateProjectForm().valid, false, 'a missing values object must not throw');
        assert.strictEqual(validateProjectForm(null).valid, false);

        // AC #1 marks Vision optional — it may never be the reason a form fails
        assert.strictEqual(validateProjectForm({ name: 'Atlas' }).valid, true, 'vision is optional');
        assert.strictEqual(validateProjectForm({ name: 'Atlas', vision: null }).valid, true);
    });

    test('buildProjectPayload trims and carries exactly the wire fields', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { buildProjectPayload } = (await loadRuntime()).newProjectModule;

        const payload = buildProjectPayload({ name: '  Atlas  ', vision: '  Ship it  ' });
        assert.deepStrictEqual(payload, { name: 'Atlas', vision: 'Ship it' });
        assert.deepStrictEqual(
            Object.keys(payload).sort(),
            ['name', 'vision'],
            'AC #2 contracts a { name, vision } body — nothing more may reach the wire'
        );

        assert.strictEqual(
            buildProjectPayload({ name: 'Atlas' }).vision,
            '',
            'an omitted vision must serialise as an empty string, never undefined'
        );
        assert.strictEqual(buildProjectPayload({ name: 'Atlas', vision: null }).vision, '');
        assert.doesNotThrow(() => buildProjectPayload());
        assert.doesNotThrow(() => buildProjectPayload(null));
    });
});

/* ================================================================== *
 * 3. Response handling — AC #2, #4, Subtask 1.3
 * ================================================================== */

describe('project scaffolding :: response handling', () => {
    test('extractCreatedProject reads the endpoint shape and tolerates the envelope', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { extractCreatedProject } = (await loadRuntime()).newProjectModule;
        const project = { id: 'proj_1', name: 'Atlas' };

        // the shape POST /api/projects/init answers today
        assert.deepStrictEqual(extractCreatedProject({ project, sprintId: 's' }), project);
        // and the { ok, data } envelope the entity routes use, in case it migrates
        assert.deepStrictEqual(extractCreatedProject({ ok: true, data: { project } }), project);
        assert.deepStrictEqual(extractCreatedProject({ ok: true, data: project }), project);

        // AC #4 sets currentProjectId from this row — a row with no id is unusable
        for (const bad of [null, undefined, {}, { project: null }, { project: {} }, { data: {} }, 'nope', 42]) {
            assert.strictEqual(
                extractCreatedProject(bad),
                null,
                `${JSON.stringify(bad)} carries no usable project row`
            );
        }
    });

    test('readErrorMessage prefers the server message over the status line', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { readErrorMessage } = (await loadRuntime()).newProjectModule;

        assert.strictEqual(readErrorMessage({ error: 'Project name is required' }, 400), 'Project name is required');
        // Subtask 1.3 names the { ok:false, error } envelope explicitly
        assert.strictEqual(readErrorMessage({ ok: false, error: 'Name taken' }, 400), 'Name taken');

        for (const empty of [null, undefined, {}, { error: '' }, { error: 42 }, 'nope']) {
            const msg = readErrorMessage(empty, 500);
            assert.ok(msg && typeof msg === 'string', 'a bodiless failure still needs a readable message');
            assert.match(msg, /500/, 'the fallback must name the status the server answered');
        }
    });
});

/* ================================================================== *
 * 4. Submission contract — AC #2, #4, #5, Subtask 1.3
 * ================================================================== */

describe('project scaffolding :: initializeProject', () => {
    test('an invalid form never reaches the network', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { initializeProject } = (await loadRuntime()).newProjectModule;
        const calls = [];
        const created = [];
        const closed = [];

        const result = await initializeProject({ name: '   ', vision: 'v' }, {
            fetchImpl: fakeFetch(initResponse({ id: 'proj_1' }), calls),
            onProjectCreated: (p) => created.push(p),
            onClose: () => closed.push('closed'),
        });

        assert.strictEqual(result.ok, false);
        assert.ok(result.errors.name, 'AC #5: the inline field error must be reported');
        assert.deepStrictEqual(calls, [], 'AC #5: an invalid form must send no HTTP request');
        assert.deepStrictEqual(created, [], 'no project may be announced');
        assert.deepStrictEqual(closed, [], 'the modal must stay open so the error is readable');
    });

    test('a valid form POSTs { name, vision } to /api/projects/init', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { initializeProject } = (await loadRuntime()).newProjectModule;
        const calls = [];
        const created = [];
        const closed = [];
        const project = { id: 'proj_abc', name: 'Atlas', status: 'ACTIVE' };

        const result = await initializeProject({ name: '  Atlas  ', vision: '  Ship it  ' }, {
            fetchImpl: fakeFetch(initResponse(project), calls),
            onProjectCreated: (p) => created.push(p),
            onClose: () => closed.push('closed'),
        });

        assert.strictEqual(result.ok, true);
        assert.strictEqual(calls.length, 1);
        assert.strictEqual(calls[0].url, '/api/projects/init', 'AC #2 contracts this exact endpoint');
        assert.strictEqual(calls[0].init.method, 'POST');
        assert.strictEqual(calls[0].init.headers['Content-Type'], 'application/json');
        assert.deepStrictEqual(
            JSON.parse(calls[0].init.body),
            { name: 'Atlas', vision: 'Ship it' },
            'AC #2 contracts the { name, vision } body, trimmed'
        );

        // AC #4: the callback carries the created row, and the modal then closes
        assert.deepStrictEqual(created, [project], 'AC #4: onProjectCreated must receive data.project');
        assert.deepStrictEqual(closed, ['closed'], 'AC #4: a successful init must close the modal');
        assert.deepStrictEqual(result.project, project);
    });

    test('the created row is announced BEFORE the modal closes', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { initializeProject } = (await loadRuntime()).newProjectModule;
        const order = [];
        await initializeProject({ name: 'Atlas' }, {
            fetchImpl: fakeFetch(initResponse({ id: 'proj_abc' })),
            onProjectCreated: () => order.push('created'),
            onClose: () => order.push('closed'),
        });
        assert.deepStrictEqual(
            order, ['created', 'closed'],
            'AC #4: closing first would unmount the surface before the new project is selected'
        );
    });

    test('a 400 surfaces the server message and keeps the modal open', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { initializeProject } = (await loadRuntime()).newProjectModule;
        const created = [];
        const closed = [];

        const result = await initializeProject({ name: 'Atlas' }, {
            fetchImpl: fakeFetch(errorResponse(400, { ok: false, error: 'Project name is required' })),
            onProjectCreated: () => created.push('x'),
            onClose: () => closed.push('x'),
        });

        assert.strictEqual(result.ok, false);
        assert.match(result.error, /name is required/i, 'the server message must be surfaced, not swallowed');
        assert.deepStrictEqual(created, [], 'a rejected init must not announce a project');
        assert.deepStrictEqual(closed, [], 'a rejected init must not close the modal');
    });

    test('a 500, a network failure and an unparseable body are all handled', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { initializeProject } = (await loadRuntime()).newProjectModule;
        const created = [];

        const crashed = await initializeProject({ name: 'Atlas' }, {
            fetchImpl: fakeFetch(errorResponse(500, { error: 'SQLITE_CONSTRAINT' })),
            onProjectCreated: () => created.push('x'),
        });
        assert.strictEqual(crashed.ok, false);
        assert.match(crashed.error, /SQLITE_CONSTRAINT/);

        const offline = await initializeProject({ name: 'Atlas' }, {
            fetchImpl: () => Promise.reject(new Error('ECONNREFUSED')),
            onProjectCreated: () => created.push('x'),
        });
        assert.strictEqual(offline.ok, false);
        assert.ok(offline.error, 'an offline backend must produce a readable error');

        const garbage = await initializeProject({ name: 'Atlas' }, {
            fetchImpl: fakeFetch({
                ok: true, status: 201, headers: { get: () => 'application/json' },
                json: () => Promise.reject(new Error('not json')),
            }),
            onProjectCreated: () => created.push('x'),
        });
        assert.strictEqual(garbage.ok, false, 'a body that will not parse is a failed initialization');

        assert.deepStrictEqual(created, [], 'no failure path may announce a project');
    });

    test('a 2xx carrying no project row is a failure, not a silent success', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { initializeProject } = (await loadRuntime()).newProjectModule;
        const created = [];
        const closed = [];

        const result = await initializeProject({ name: 'Atlas' }, {
            fetchImpl: fakeFetch({
                ok: true, status: 201, headers: { get: () => 'application/json' },
                json: () => Promise.resolve({ message: 'done' }),
            }),
            onProjectCreated: (p) => created.push(p),
            onClose: () => closed.push('x'),
        });

        assert.strictEqual(result.ok, false, 'AC #4 sets currentProjectId from the row; without one there is nothing to select');
        assert.deepStrictEqual(created, [], 'onProjectCreated(undefined) would blank the project switcher');
        assert.deepStrictEqual(closed, []);
    });

    test('missing callbacks and a missing fetch never throw', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { initializeProject } = (await loadRuntime()).newProjectModule;
        await assert.doesNotReject(() => initializeProject({ name: 'Atlas' }, {
            fetchImpl: fakeFetch(initResponse({ id: 'p' })),
        }));
        await assert.doesNotReject(() => initializeProject({ name: 'Atlas' }, {}));
        await assert.doesNotReject(() => initializeProject({ name: '' }));
    });
});

/* ================================================================== *
 * 5. Dialog markup and accessibility — AC #1, #5
 * ================================================================== */

describe('project scaffolding :: dialog markup', () => {
    test('nothing renders while the modal is closed', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderModal({ isOpen: false });
        assert.strictEqual(html, '', 'a closed modal must render no markup at all');
    });

    test('the open modal is a labelled, modal dialog', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderModal();
        const dialog = (html.match(/<div[^>]*role="dialog"[^>]*>/) || [])[0];
        assert.ok(dialog, 'AC #1 requires a real dialog, not a bare overlay div');
        assert.ok(/aria-modal="true"/.test(dialog), 'the dialog must be modal');

        const labelledBy = (dialog.match(/aria-labelledby="([^"]+)"/) || [])[1];
        assert.ok(labelledBy, 'the dialog needs an accessible name');
        assert.ok(new RegExp(`id="${labelledBy}"`).test(html), `aria-labelledby="${labelledBy}" dangles`);

        assert.ok(/glass-panel/.test(dialog), 'AC #1/UX-DR-11 require the glassmorphism panel treatment');
        assert.ok(/backdrop-blur-sm/.test(html), 'UX-DR-11 requires the blurred overlay');
    });

    test('both fields are labelled, and only Project Name is required', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderModal();

        const controls = html.match(/<(?:input|textarea|select)\b[^>]*>/g) || [];
        assert.ok(controls.length >= 2, 'AC #1 contracts a Project Name input and a Vision textarea');
        for (const control of controls) {
            const id = (control.match(/\sid="([^"]+)"/) || [])[1];
            assert.ok(id, `a control has no id: ${control.slice(0, 120)}`);
            assert.ok(new RegExp(`<label[^>]*for="${id}"`).test(html), `no <label for="${id}">`);
        }

        assert.ok(/id="new-project-name"/.test(html), 'the Project Name control must be addressable');
        assert.ok(/id="new-project-vision"/.test(html), 'the Vision control must be addressable');
        assert.ok(/<label[^>]*>Project Name/.test(html), 'AC #1 names the Project Name field');
        assert.ok(/Vision/.test(html), 'AC #1 names the Vision field');

        assert.strictEqual(
            countMatches(html, /aria-required="true"/g), 1,
            'exactly one field is required — Vision is optional (AC #1)'
        );
        const nameControl = (html.match(/<input[^>]*id="new-project-name"[^>]*>/) || [])[0];
        assert.ok(/aria-required="true"/.test(nameControl), 'Project Name is the required field');

        // native validation would pre-empt the inline messages AC #5 contracts
        assert.ok(/novalidate/i.test(html), "the form must own its validation");
    });

    test('an inline field error is announced and wired to its control', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderModal({ initialErrors: { name: 'Project name is required' } });

        const alert = (html.match(/<p[^>]*role="alert"[^>]*>[^<]*<\/p>/) || [])[0];
        assert.ok(alert, 'AC #5: the inline error must be announced');
        assert.ok(/Project name is required/.test(alert));
        assert.ok(/text-red-300/.test(alert), 'AC #5 contracts a red inline error notice');

        const errorId = (alert.match(/id="([^"]+)"/) || [])[1];
        assert.ok(errorId, 'the error needs an id to be referenced by');
        const nameControl = (html.match(/<input[^>]*id="new-project-name"[^>]*>/) || [])[0];
        assert.ok(
            new RegExp(`aria-describedby="[^"]*${errorId}`).test(nameControl),
            'the invalid control must point at its message'
        );
        assert.ok(/aria-invalid="true"/.test(nameControl), 'the invalid control must be marked invalid');
    });

    test('a server-side failure is surfaced in its own live region', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderModal({ initialError: 'SQLITE_CONSTRAINT: UNIQUE failed' });
        const region = (html.match(/<[^>]*data-error="server"[^>]*>/) || [])[0];
        assert.ok(region, 'the server-error region must be addressable as data-error="server"');
        assert.ok(/role="alert"/.test(region), 'a server failure must be announced, not silently painted');
        assert.ok(html.includes('SQLITE_CONSTRAINT: UNIQUE failed'), 'the server message must be readable');

        const clean = await renderModal();
        assert.strictEqual(
            countMatches(clean, /data-error="server"/g), 0,
            'no error region may render before anything has failed'
        );
    });

    test('the dialog offers every close affordance AC #5 contracts', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderModal();
        assert.ok(/<button[^>]*aria-label="Close dialog"[^>]*>/.test(html), 'the top-right X button');
        assert.ok(/>Cancel</.test(html), 'the Cancel button');

        // SUPPLEMENTARY: Escape and the overlay click are behaviour, not markup.
        // They are driven directly in the keyboard block below; this pins the wiring.
        const modalSrc = read(MODAL_SRC);
        assert.ok(/onKeyDown=\{\(event\) => handleDialogKeyDown\(event, onClose\)\}/.test(modalSrc), 'ESC handler wiring');
        assert.ok(/onMouseDown=\{handleBackdrop\}/.test(modalSrc), 'overlay dismissal wiring');
    });

    test('the submit button reports the initializing state and locks out re-entry', { timeout: RUNTIME_TIMEOUT }, async () => {
        const idle = await renderModal();
        assert.ok(/Initialize Project/.test(idle), 'AC #2 names the Initialize Project action');
        const idleSubmit = (idle.match(/<button[^>]*type="submit"[^>]*>/) || [])[0];
        assert.ok(idleSubmit, 'the form needs a submit button');
        assert.ok(!/\sdisabled=""/.test(idleSubmit), 'the idle action must be live');

        const busy = await renderModal({ initialSubmitting: true });
        assert.ok(/Initializing\.\.\./.test(busy), 'Subtask 1.1 contracts the "Initializing..." loading state');
        const busySubmit = (busy.match(/<button[^>]*type="submit"[^>]*>/) || [])[0];
        assert.ok(/\sdisabled=""/.test(busySubmit), 'a double submit would scaffold two projects');
    });

    test('the seeding disclosure names what the transaction actually creates', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderModal();
        // AC #2 lists the rows the transaction writes; the modal promises them
        for (const seeded of ['system_context', 'Sprint 1', 'EPIC', 'STORY']) {
            assert.ok(html.includes(seeded), `the disclosure lost ${seeded}`);
        }
        assert.ok(/audit/i.test(html), 'AD-6: the audit row is part of what init promises');
    });

    test('rendering never throws for missing or malformed props', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { NewProjectModal } = await loadRuntime();
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(NewProjectModal, {})));
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(NewProjectModal, { isOpen: true })));
        assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(NewProjectModal, {
            isOpen: true, initialValues: null, initialErrors: null,
        })));
    });

    test('no implicit submit buttons escape the form', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderModal();
        const buttons = html.match(/<button\b[^>]*>/g) || [];
        assert.ok(buttons.length >= 3, 'close, cancel and submit');
        buttons.forEach((b) => assert.ok(/type="(?:button|submit)"/.test(b), `implicit button type: ${b.slice(0, 120)}`));
    });
});

/* ================================================================== *
 * 6. Keyboard contract — AC #5
 * ================================================================== */

describe('project scaffolding :: keyboard contract', () => {
    test('Escape closes the dialog and swallows the key', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { handleDialogKeyDown } = (await loadRuntime()).modalModule;
        const closed = [];
        const { prevented } = fireKey(handleDialogKeyDown, {
            key: 'Escape', currentTarget: fakeDialog([]), target: null, onClose: () => closed.push('closed'),
        });
        assert.strictEqual(prevented, true, 'AC #5 contracts an ESC key handler');
        assert.deepStrictEqual(closed, ['closed']);
    });

    test('Tab is trapped inside the scaffolding dialog', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { handleDialogKeyDown } = (await loadRuntime()).modalModule;
        const focused = [];
        const items = ['first', 'middle', 'last'].map((n) => fakeFocusable(n, focused));
        const dialog = fakeDialog(items);

        assert.strictEqual(fireKey(handleDialogKeyDown, { key: 'Tab', currentTarget: dialog, target: items[2] }).prevented, true);
        assert.deepStrictEqual(focused, ['first'], 'forward from the last control wraps to the first');

        assert.strictEqual(
            fireKey(handleDialogKeyDown, { key: 'Tab', currentTarget: dialog, target: items[0], shiftKey: true }).prevented,
            true
        );
        assert.deepStrictEqual(focused, ['first', 'last'], 'backward from the first control wraps to the last');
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
});

/* ================================================================== *
 * 7. Header wiring — AC #1, Subtask 2.1
 * ================================================================== */

describe('project scaffolding :: header action', () => {
    test('the "New Project" action is present, labelled and wired', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { Header } = await loadRuntime();
        const opened = [];
        const html = renderToStaticMarkup(React.createElement(Header, {
            activeTab: 'overview',
            setActiveTab: () => { },
            projects: [{ id: 'p1', name: 'Atlas', status: 'ACTIVE' }],
            currentProjectId: 'p1',
            onSelectProject: () => { },
            onNewProjectClick: () => opened.push('open'),
            onNewStoryClick: () => { },
        }));

        const button = (html.match(/<button[^>]*aria-label="New Project"[^>]*>/) || [])[0];
        assert.ok(button, 'AC #1 requires a "+ New Project" action in the header');
        assert.ok(/type="button"/.test(button), 'the action must not submit anything');
        assert.ok(/focus-visible:ring-2/.test(button), 'NFR-5: the action needs a visible focus ring');

        // WCAG 2.5.3 — the visible label must be contained in the accessible name
        assert.ok(/>New Project</.test(html), 'the visible label must match the accessible name');
    });

    test('clicking the action invokes onNewProjectClick exactly once', { timeout: RUNTIME_TIMEOUT }, async () => {
        // Header is hook-free by contract, so it can be invoked directly and its
        // real handlers captured — the same technique test/dashboard-shell uses.
        const { Header } = await loadRuntime();
        const opened = [];
        const tree = Header({
            activeTab: 'overview', setActiveTab: () => { }, projects: [],
            onNewProjectClick: () => opened.push('open'), onNewStoryClick: () => { },
        });

        const found = [];
        (function walk(node) {
            if (!node || typeof node !== 'object') return;
            if (Array.isArray(node)) return node.forEach(walk);
            if (node.props) {
                if (node.props['aria-label'] === 'New Project') found.push(node);
                walk(node.props.children);
            }
        })(tree);

        assert.strictEqual(found.length, 1, 'exactly one New Project control');
        found[0].props.onClick();
        assert.deepStrictEqual(opened, ['open'], 'Subtask 2.1: the button must open the modal');

        // and it must not explode when App has not supplied the handler
        const bare = Header({ activeTab: 'overview', setActiveTab: () => { }, projects: [] });
        assert.doesNotThrow(() => {
            (function walk(node) {
                if (!node || typeof node !== 'object') return;
                if (Array.isArray(node)) return node.forEach(walk);
                if (node.props) {
                    if (node.props['aria-label'] === 'New Project') node.props.onClick();
                    walk(node.props.children);
                }
            })(bare);
        });
    });
});

/* ================================================================== *
 * 8. App state synchronisation — AC #4, Subtask 2.2
 * ================================================================== */

describe('project scaffolding :: dashboard synchronisation', () => {
    test('resolveSelectedProjectId honours the freshly created project', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { resolveSelectedProjectId } = (await loadRuntime()).appModule;
        const projects = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }];

        // AC #4: the new project wins over both the previous selection and projects[0].
        // This is the whole point — a refresh that re-selected projects[0] would
        // clobber the selection the modal just made.
        assert.strictEqual(resolveSelectedProjectId(projects, 'p1', 'p3'), 'p3');
        assert.strictEqual(resolveSelectedProjectId(projects, '', 'p2'), 'p2');

        // an existing selection survives an ordinary refresh
        assert.strictEqual(resolveSelectedProjectId(projects, 'p2', null), 'p2');
        // a first load with no selection falls back to the newest project
        assert.strictEqual(resolveSelectedProjectId(projects, '', null), 'p1');
        // a dangling selection (project deleted) is repaired rather than desynced
        assert.strictEqual(resolveSelectedProjectId(projects, 'ghost', null), 'p1');
        // a preferred id that is not in the list yet does not blank the selector
        assert.strictEqual(resolveSelectedProjectId(projects, 'p2', 'ghost'), 'p2');
    });

    test('resolveSelectedProjectId never throws and never yields undefined', { timeout: RUNTIME_TIMEOUT }, async () => {
        const { resolveSelectedProjectId } = (await loadRuntime()).appModule;
        for (const bad of [undefined, null, 'nope', 7, {}, [], [null, undefined], [{}, { id: '' }]]) {
            const result = resolveSelectedProjectId(bad, 'p1', 'p2');
            assert.strictEqual(typeof result, 'string', `${JSON.stringify(bad)} must still yield a string`);
        }
        assert.strictEqual(resolveSelectedProjectId([], '', ''), '', 'no projects means no selection');
        assert.strictEqual(resolveSelectedProjectId([{ id: 'p1' }], undefined, undefined), 'p1');
    });

    // SUPPLEMENTARY: source greps. `handleProjectCreated` runs inside a component
    // this suite never mounts with effects, so only the text can pin that it
    // still performs all three AC #4 steps.
    test('handleProjectCreated selects, refreshes and navigates', () => {
        const src = read(APP_SRC);
        const start = src.indexOf('const handleProjectCreated');
        assert.ok(start > -1, 'AC #4 requires the handleProjectCreated handler');
        const body = src.slice(start, src.indexOf('};', start));

        assert.ok(/setCurrentProjectId\(/.test(body), 'AC #4: the new project becomes the active project');
        assert.ok(/refreshData\(/.test(body), 'AC #4: the dropdown and metrics must be refetched');
        assert.ok(/setActiveTab\('overview'\)/.test(body), 'AC #4: the view returns to the metrics surface');
        assert.ok(
            /refreshData\([^)]+\)/.test(body),
            'AC #4: the refresh must be told which project to keep selected, or its own ' +
            'fallback will re-select projects[0] and clobber the new selection'
        );
    });

    test('the modal keeps its three-prop contract in App', () => {
        const src = read(APP_SRC);
        const mount = src.slice(src.indexOf('<NewProjectModal'), src.indexOf('<NewProjectModal') + 300);
        for (const prop of ['isOpen={isNewProjectModalOpen}', 'onClose=', 'onProjectCreated={handleProjectCreated}']) {
            assert.ok(mount.includes(prop), `NewProjectModal lost its ${prop} prop`);
        }
    });
});

/* ================================================================== *
 * 9. Theme, focus and contrast — AC #5
 * ================================================================== */

describe('project scaffolding :: accessibility and tokens', () => {
    test('every text-* token on this surface clears the WCAG AAA floor', () => {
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
                checked.push(`text-${token}=${ratio.toFixed(2)}`);
                if (ratio < AAA_FLOOR) offenders.push(`${path.basename(file)}: text-${token} (${hex}) = ${ratio.toFixed(2)}:1`);
            }
        }
        assert.ok(checked.length >= 3, `expected the enumeration to find real tokens, found ${checked.length}`);
        assert.deepStrictEqual(offenders, [], `foreground below the WCAG AAA floor:\n  ${offenders.join('\n  ')}`);
    });

    test('the two known-bad tokens appear nowhere on this surface', () => {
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

    test('this surface introduces no raw hex colors', () => {
        for (const file of SURFACE_FILES) {
            assert.strictEqual(countMatches(read(file), /#[0-9a-fA-F]{6}\b/g), 0, `${path.basename(file)} must use tokens, not hex literals`);
        }
    });

    // The last two `focus:outline-none` overrides recorded in deferred-work.md
    // for this component. Story 3.6 owns them; only KanbanTab (Epic 4) remains.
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
            await renderModal(),
            await renderModal({ initialErrors: { name: 'required' }, initialError: 'boom' }),
            await renderModal({ initialSubmitting: true }),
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
        const html = await renderModal();
        const svgs = html.match(/<svg[^>]*>/g) || [];
        assert.ok(svgs.length > 0, 'expected the modal iconography');
        svgs.forEach((s) => assert.ok(/aria-hidden="true"/.test(s), `decorative icon not hidden: ${s.slice(0, 120)}`));
    });

    test('the dialog adapts from mobile to desktop', { timeout: RUNTIME_TIMEOUT }, async () => {
        const html = await renderModal();
        const overlay = (html.match(/<div[^>]*fixed inset-0[^>]*>/) || [])[0];
        assert.ok(overlay, 'the overlay must be a full-viewport fixed layer');
        assert.ok(/\bp-4\b/.test(overlay), 'the overlay needs padding so the dialog never touches a narrow edge');
        const dialog = (html.match(/<div[^>]*role="dialog"[^>]*>/) || [])[0];
        assert.ok(/\bw-full\b/.test(dialog) && /max-w-/.test(dialog), 'NFR-5: full width on mobile, capped on desktop');
    });
});

/* ================================================================== *
 * 10. Live Express + SQLite: POST /api/projects/init — AC #2, #3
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

describe('project scaffolding REST endpoint (AC #2, #3)', () => {
    let child;
    let dir;
    let base;

    async function api(method, route, body) {
        const opts = { method };
        if (body !== undefined) {
            opts.headers = { 'Content-Type': 'application/json' };
            opts.body = typeof body === 'string' ? body : JSON.stringify(body);
        }
        const res = await fetch(`${base}${route}`, opts);
        let json = null;
        try { json = await res.json(); } catch (e) { /* non-JSON body */ }
        return { status: res.status, body: json };
    }

    async function sqlRows(sql) {
        const { status, body } = await api('POST', '/api/sql/execute', { sql });
        assert.strictEqual(status, 200, `query failed: ${JSON.stringify(body)}`);
        return body.data.rows;
    }

    before(async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-scaffold-'));
        const port = await getFreePort();
        const started = await startServer(dir, port);
        child = started.proc;
        base = started.url;
    });

    after(async () => {
        await stopServer(child);
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { }
    });

    test('POST /api/projects/init seeds the whole BMAD scaffold in one transaction', async () => {
        const { status, body } = await api('POST', '/api/projects/init', {
            name: 'Scaffold Suite Project',
            vision: 'Prove the transactional scaffold',
        });
        assert.strictEqual(status, 201, `init failed: ${JSON.stringify(body)}`);

        // AC #4 reads data.project — the key the dashboard depends on
        assert.ok(body.project && body.project.id, 'the response must carry the created project row');
        assert.strictEqual(body.project.name, 'Scaffold Suite Project');
        assert.strictEqual(body.project.status, 'ACTIVE');
        assert.strictEqual(body.project.vision, 'Prove the transactional scaffold');
        for (const key of ['sprintId', 'epicId', 'storyId']) {
            assert.ok(body[key], `the response must report the seeded ${key}`);
        }

        const projectId = body.project.id;

        // AC #2: project, system context, sprint, epic and story all exist
        const context = await sqlRows(`SELECT * FROM system_context WHERE project_id = '${projectId}'`);
        assert.strictEqual(context.length, 1, 'AC #2: exactly one system_context row must be seeded');
        assert.match(context[0].content_markdown, /Scaffold Suite Project/, 'the context must carry the project name');

        const sprints = await sqlRows(`SELECT * FROM sprints WHERE project_id = '${projectId}'`);
        assert.strictEqual(sprints.length, 1, 'AC #2: exactly one initial sprint');
        assert.match(sprints[0].name, /Sprint 1/i);
        assert.strictEqual(sprints[0].status, 'ACTIVE');

        const epics = await sqlRows(`SELECT * FROM epics WHERE project_id = '${projectId}'`);
        assert.strictEqual(epics.length, 1, 'AC #2: exactly one starter epic');
        assert.strictEqual(epics[0].id, body.epicId);

        const stories = await sqlRows(`SELECT * FROM stories WHERE project_id = '${projectId}'`);
        assert.strictEqual(stories.length, 1, 'AC #2: exactly one starter story');
        assert.strictEqual(stories[0].epic_id, body.epicId, 'the starter story must hang off the starter epic');
        assert.strictEqual(stories[0].sprint_id, body.sprintId, 'the starter story must land in Sprint 1');
    });

    test('the scaffold writes exactly one @john INIT audit row (AD-6)', async () => {
        const { status, body } = await api('POST', '/api/projects/init', { name: 'Scaffold Audit Project' });
        assert.strictEqual(status, 201, `init failed: ${JSON.stringify(body)}`);

        const logs = await sqlRows(`SELECT * FROM persona_logs WHERE project_id = '${body.project.id}' ORDER BY rowid ASC`);
        assert.strictEqual(logs.length, 1, 'AD-6: exactly one audit record per initialization');
        assert.strictEqual(logs[0].persona_name, 'john', 'AC #2 contracts @john as the acting persona');
        assert.strictEqual(logs[0].action_type, 'INIT', 'AD-6 contracts the INIT action type');
        assert.match(logs[0].summary, /Initialized new project/i);
        assert.ok(logs[0].sql_statements_executed, 'the audit row must capture the executed SQL');
        assert.ok(logs[0].timestamp, 'the audit row must be timestamped');
    });

    test('init regenerates MYVIBE.md with the new project metadata (AD-3)', async () => {
        const name = `Bridge Regen ${process.pid}`;
        const { status, body } = await api('POST', '/api/projects/init', { name, vision: 'Refresh the bridge' });
        assert.strictEqual(status, 201, `init failed: ${JSON.stringify(body)}`);

        const md = fs.readFileSync(path.join(dir, 'MYVIBE.md'), 'utf-8');
        assert.ok(
            md.includes(name),
            'AC #3: db.regeneratePromptBridge must rewrite MYVIBE.md with the newly initialized project'
        );
        assert.match(md, /CREATE TABLE/i, 'AD-3: the bridge must still carry the live schema');
    });

    test('a blank project name is rejected without writing anything', async () => {
        const before = (await sqlRows('SELECT COUNT(*) AS n FROM projects'))[0].n;

        for (const name of [undefined, null, '', '   ', '\t\n', 42, {}]) {
            const { status, body } = await api('POST', '/api/projects/init', { name, vision: 'v' });
            assert.strictEqual(status, 400, `name ${JSON.stringify(name)} must be a client error, not a scaffold`);
            assert.strictEqual(body.ok, false, 'AD-2: a rejection answers the { ok:false, error } envelope');
            assert.match(body.error, /name/i, 'the rejection must name the offending field');
        }

        const after = (await sqlRows('SELECT COUNT(*) AS n FROM projects'))[0].n;
        assert.strictEqual(after, before, 'a rejected init must leave the database untouched');
    });

    test('the endpoint never crashes the process on a malformed body', async () => {
        for (const body of ['', 'not json', '[]', '"string"', 'null']) {
            const res = await fetch(`${base}/api/projects/init`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body,
            });
            assert.ok(res.status >= 400 && res.status < 600, `malformed body ${JSON.stringify(body)} produced ${res.status}`);
        }
        const health = await api('GET', '/api/health');
        assert.strictEqual(health.status, 200, 'the server must still be serving');
        assert.strictEqual(health.body.database, 'connected');
    });

    test('the created project is immediately visible to GET /api/projects', async () => {
        const created = await api('POST', '/api/projects/init', { name: 'Dropdown Refresh Project' });
        assert.strictEqual(created.status, 201);

        // AC #4 refreshes the dashboard from this endpoint straight after init
        const { status, body } = await api('GET', '/api/projects');
        assert.strictEqual(status, 200);
        assert.strictEqual(body.ok, true, 'the listing answers the standard envelope');
        assert.ok(
            body.data.some((p) => p.id === created.body.project.id),
            'AC #4: the newly initialized project must appear in the project dropdown feed'
        );
    });
});
