---
baseline_commit: NO_VCS
---

# Story 3.6: Project Scaffolding Modal Surface

Status: done

## Story

As a developer,
I want a "+ New Project" scaffolding modal available in the header,
so that I can initialize a new local project database and master prompt directly from the UI.

## Acceptance Criteria

1. **Given** the top navigation header bar (`src/components/Header.jsx`), **When** the user clicks "+ New Project", **Then** a glassmorphism modal opens (`src/components/NewProjectModal.jsx`) with input fields for Project Name (required) and Vision statement (optional) (UX-DR-11).
2. **And** clicking "Initialize Project" triggers a `POST /api/projects/init` request with `{ name, vision }`, which transactionally creates SQLite database records for the project, system context, initial Sprint 1, starter EPIC, starter STORY, and audit log row in `persona_logs` as `@john` (UJ-1, UJ-2, AD-6).
3. **And** `POST /api/projects/init` automatically triggers `db.regeneratePromptBridge(db)` to re-generate `MYVIBE.md` with updated project header metadata and live schema invariants (AD-3).
4. **And** upon successful project initialization, the modal resets its input fields, closes smoothly, invokes the `onProjectCreated(data.project)` callback in `App.jsx`, sets the newly initialized project as `currentProjectId`, and refreshes dashboard project dropdown and metrics in real-time.
5. **And** form validations enforce non-empty required fields (Project Name) with red inline error notices without sending invalid requests to the server, and the modal provides accessible close controls (top-right X button, Cancel button, ESC key handler, overlay click), dark obsidian theme styling (`#090d16`), and WCAG AAA contrast floor.

## Tasks / Subtasks

- [x] Task 1: Refine & Verify Project Scaffolding Modal Component (`src/components/NewProjectModal.jsx`) (AC: #1, #2, #4, #5)
  - [x] Subtask 1.1: Verify `NewProjectModal` renders dark glassmorphism modal overlay (`bg-slate-950/80 backdrop-blur-sm`, `bg-slate-900 border border-slate-800 rounded-2xl`), input fields (Project Name *, Product Vision / Goal), close controls (top-right X button, Cancel button, ESC key listener, backdrop click), and loading state button (`Initializing...`).
  - [x] Subtask 1.2: Validate form validation requiring non-empty Project Name, setting inline error notice without sending HTTP POST request.
  - [x] Subtask 1.3: Validate form submission handler sending `POST /api/projects/init` with payload `{ name, vision }`, handling error response envelopes `{ ok: false, error }`, resetting inputs, and invoking `onProjectCreated(data.project)` callback upon success.
- [x] Task 2: Refine Header & Dashboard State Synchronization (`src/components/Header.jsx`, `src/App.jsx`) (AC: #1, #4)
  - [x] Subtask 2.1: Verify "+ New Project" button (`FolderPlus` icon) in `Header.jsx` opens `NewProjectModal` via `onNewProjectClick`.
  - [x] Subtask 2.2: Verify `App.jsx` handles `handleProjectCreated(newProject)` by setting `currentProjectId`, triggering `refreshData()` to reload projects, sprints, epics, stories, invariants, and audit logs from SQLite, and navigating active tab to `overview`.
- [x] Task 3: Backend Project Scaffolding Endpoint & Master Prompt Integration (`server/index.js`) (AC: #2, #3)
  - [x] Subtask 3.1: Verify `POST /api/projects/init` transactionally creates project, system context (`system_context`), Sprint 1, initial EPIC, starter STORY, and audit log row in `persona_logs`.
  - [x] Subtask 3.2: Verify `POST /api/projects/init` invokes `db.regeneratePromptBridge(db)` to re-generate `MYVIBE.md` with updated project header metadata.
- [x] Task 4: Integration Test Suite (`test/project-scaffolding-ui.test.js`) (AC: #1, #2, #3, #4, #5)
  - [x] Subtask 4.1: Create `test/project-scaffolding-ui.test.js` verifying `POST /api/projects/init` endpoint payload validation, database seeding, audit logging, and `MYVIBE.md` prompt bridge generation.
  - [x] Subtask 4.2: Ensure full test suite (`npm test`) remains 100% green without regressions.

### Review Findings

- [x] [Review][Patch] POST /api/projects/init response envelope missing ok: true [`server/index.js:267`](file:///D:/Code/Projects/my-vibe/server/index.js#L267)
- [x] [Review][Patch] setField leaves key with undefined value when clearing field errors [`src/components/NewProjectModal.jsx:188`](file:///D:/Code/Projects/my-vibe/src/components/NewProjectModal.jsx#L188)
- [x] [Review][Patch] Non-JSON status 200 responses falsely treated as success in postEntity [`src/App.jsx:72`](file:///D:/Code/Projects/my-vibe/src/App.jsx#L72)
- [x] [Review][Patch] Keyboard focus trap includes <input type="hidden"> in dialog focusable elements [`src/components/Modal.jsx:64`](file:///D:/Code/Projects/my-vibe/src/components/Modal.jsx#L64)
- [x] [Review][Patch] Array values pass typeof === 'object' checks in buildMutationBody and extractCreatedProject [`src/App.jsx:26`](file:///D:/Code/Projects/my-vibe/src/App.jsx#L26)
- [x] [Review][Patch] Test suite uses PID-modulo port formula instead of OS dynamic port allocation [`test/project-scaffolding-ui.test.js:955`](file:///D:/Code/Projects/my-vibe/test/project-scaffolding-ui.test.js#L955)
- [x] [Review][Patch] VALID_TABS array re-allocated on every render in App.jsx [`src/App.jsx:245`](file:///D:/Code/Projects/my-vibe/src/App.jsx#L245)

## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-1 (Single Local SQLite DB)**: Multi-tenant isolated project context managed deterministically in `.vibe/project.db` with `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL`.
- **AD-2 (Express REST API Backend - Port 3001)**: Backend REST API endpoint `POST /api/projects/init` running on port 3001 responding with standard envelope `{ ok: true, data }` or `{ ok: false, error }`.
- **AD-3 (Dynamic MYVIBE.md Master Prompt Regeneration)**: Project initialization triggers `db.regeneratePromptBridge(db)` to immediately refresh `MYVIBE.md` header metadata and schema references.
- **AD-5 (React 19 + Vite 6 + Tailwind CSS v4 Dashboard SPA)**: Modal dialog implementation using React 19, Tailwind CSS v4 glassmorphism utilities, and Lucide React icons (`FolderPlus`, `X`, `Sparkles`, `Database`, `Layers`).
- **AD-6 (Mandatory Persona Audit Trail Logging)**: Initializing a project automatically logs an audit record into `persona_logs` as `@john` with action type `INIT`.
- **UX-DR-11**: Project scaffolding modal compliant with dark obsidian theme (`#090d16`), glassmorphism styling (`bg-slate-950/80 backdrop-blur-sm`), and responsive layout.

### Existing Code Analysis & Guardrails

- [`src/components/NewProjectModal.jsx`](file:///D:/Code/Projects/my-vibe/src/components/NewProjectModal.jsx) (UPDATE / REFINEMENT):
  - Current state: Renders modal dialog with inputs for Project Name and Product Vision, submitting to `POST /api/projects/init`.
  - What this story changes: Ensure proper ESC key listener for modal closing, backdrop click dismissal, accessible aria attributes, keyboard navigation focus, and robust error handling for API error envelopes.
  - What must be preserved: Form submission payload structure, glassmorphism styling classes, and prop callbacks (`isOpen`, `onClose`, `onProjectCreated`).
- [`src/components/Header.jsx`](file:///D:/Code/Projects/my-vibe/src/components/Header.jsx) (UPDATE / VERIFY):
  - Current state: Displays top bar with project dropdown selector and "+ Project" button triggering `onNewProjectClick`.
  - What this story changes: Ensure button accessibility (`aria-label`, tooltip / label visibility), responsive layout behavior.
  - What must be preserved: Component prop signature and tab navigation controls.
- [`src/App.jsx`](file:///D:/Code/Projects/my-vibe/src/App.jsx) (UPDATE / VERIFY):
  - Current state: Holds `isNewProjectModalOpen` state and `handleProjectCreated` handler.
  - What this story changes: Ensure `handleProjectCreated` sets `currentProjectId`, calls `refreshData()`, and redirects view to `overview`.
- [`server/index.js`](file:///D:/Code/Projects/my-vibe/server/index.js) (PRESERVE / VERIFY):
  - Contains `/api/projects/init` transactional initialization handler with atomic audit logging and prompt bridge regeneration.

### Previous Story Intelligence & Learnings

- **From Story 2.1 & 2.2 (Projects & REST APIs)**:
  - `POST /api/projects/init` creates project, system_context, sprint, epic, story, and persona_logs atomically inside `db.transaction()`.
- **From Story 1.2 & 1.3 (Master Prompt Bridge & Regeneration)**:
  - `db.regeneratePromptBridge(db)` updates `MYVIBE.md` at root directory without crashing or corrupting SQLite state.
- **From Story 3.1-3.5 (Dashboard Shell & Tabs)**:
  - All modals follow dark obsidian theme (`#090d16`) with glassmorphism backdrop (`bg-slate-950/80 backdrop-blur-sm`), glowing indigo accents (`#6366f1`), and Lucide icons.

### File List

- `_bmad-output/implementation-artifacts/3-6-project-scaffolding-modal-surface.md` (UPDATE — status, tasks, Dev Agent Record, Change Log)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE — `ready-for-dev` → `in-progress` → `review`)
- `_bmad-output/implementation-artifacts/deferred-work.md` (UPDATE — three new entries, two prior findings marked resolved)
- `src/components/NewProjectModal.jsx` (UPDATE — rebuilt on the shared `Modal`; five pure exports added)
- `src/components/Modal.jsx` (UPDATE — `submitIcon` / `submitDisabled` props, `aria-hidden` on decorative glyphs)
- `src/App.jsx` (UPDATE — `resolveSelectedProjectId` export, `refreshData(preferredProjectId)`, `handleProjectCreated`)
- `server/index.js` (UPDATE — `POST /api/projects/init` name guard and `{ ok:false, error }` envelope)
- `test/project-scaffolding-ui.test.js` (NEW — 46 tests: component harness + live Express/SQLite block)
- `src/components/Header.jsx` (VERIFIED — no change required)

## Dev Agent Record

### Implementation Plan

Red-green-refactor, one artifact per task. `test/project-scaffolding-ui.test.js` was authored first and confirmed failing (`NewProjectModal.jsx must export validateProjectForm()`, plus a live 400-envelope failure) before any source file was touched.

**Task 1 — the modal.** `NewProjectModal` was rebuilt on the shared `Modal` primitive introduced by Story 3.3 instead of keeping its own overlay. That is the single decision behind most of AC #5: `role="dialog"`, `aria-modal`, `aria-labelledby`, the Escape handler, the Tab focus trap, backdrop dismissal, focus return to the opener, the `noValidate` form and the `role="alert"` field errors are all inherited rather than re-implemented. `Modal` gained two backward-compatible props — `submitIcon` (the Sparkles glyph) and `submitDisabled` (the `Initializing...` lock) — because a double submit would scaffold two projects, which nothing downstream can undo.

Following the `EpicsTab` pattern, every testable decision was lifted out of the component into pure exports: `validateProjectForm`, `buildProjectPayload`, `extractCreatedProject`, `readErrorMessage` and `initializeProject`. The component keeps only form state.

**Task 2 — dashboard synchronisation.** `Header.jsx` needed no change: the action already carries `aria-label="New Project"`, a matching visible label (WCAG 2.5.3), the `FolderPlus` glyph, `type="button"` and the shared focus ring. Two tests now pin that, one of which invokes the hook-free `Header` directly and fires the real `onClick`.

`App.jsx` did need a fix. AC #4 requires the new project to *become* the selection, but `refreshData` was defined with an empty dependency array and closed over `currentProjectId`, so its `!currentProjectId` guard still saw the pre-update value and re-selected `projects[0]` — clobbering the selection the modal had just made. This was the finding deferred from Story 3.1. The selection rule is now the pure, exported `resolveSelectedProjectId(projects, currentId, preferredId)`, applied through the functional form of `setState` so no stale closure is read, and `refreshData` accepts the id to keep selected.

**Task 3 — the endpoint.** Verified end-to-end against a real server; the transaction, the audit row and the bridge regeneration were already correct. Two defects were fixed: `if (!name)` accepted a whitespace-only name and scaffolded a project whose switcher entry rendered blank (the sibling `POST /api/projects` has always used `cleanText`), and the route answered a bare `{ error }` where Subtask 1.3 and AD-2 contract `{ ok: false, error }`. `req.body` is now defaulted so a malformed body cannot throw on destructuring. The 201 success body is unchanged — AC #4 and `test/persona-logs-api.test.js` both read `body.project`.

**Task 4 — tests.** 46 tests in two halves: the zero-dependency component harness (`vite.runnerImport` + `react-dom/server`) and a live Express + SQLite block that boots the real server in a throwaway directory on its own port band (4100+) and drives the endpoint over HTTP.

### Debug Log

- Baseline before any change: 429/429 green.
- RED confirmed: the new suite failed on the five missing exports and on the endpoint answering `{ error }` instead of `{ ok:false, error }`.
- First green run: 44/46. The two failures were self-inflicted — a JSDoc paragraph in `NewProjectModal.jsx` quoted the literal strings `focus:outline-none` and `bg-slate-950` while describing the debt being cleared, and the token guards are source greps that cannot distinguish prose from a class list. The comment was reworded.
- Final: `npm test` 475/475 green, run twice to rule out the known cross-suite port flakiness. `npm run build` clean (352ms).

### Completion Notes

All five acceptance criteria are satisfied and verified:

- **AC #1** — the header action opens a glassmorphism dialog (`glass-panel`, blurred overlay) carrying a required Project Name input and an optional Vision textarea, both label-wired.
- **AC #2** — `initializeProject` POSTs exactly `{ name, vision }` (trimmed) to `/api/projects/init`. The live block proves the transaction seeds one project, one `system_context` row, Sprint 1, one starter epic and one starter story hung off that epic and sprint, plus exactly one `@john` / `INIT` row in `persona_logs`.
- **AC #3** — the live block reads `MYVIBE.md` off disk after init and asserts it carries the new project name and the live schema.
- **AC #4** — on success the inputs reset, `onProjectCreated(project)` fires *before* `onClose` (closing first would unmount the surface before the selection lands), and `handleProjectCreated` sets `currentProjectId`, calls `refreshData(newId)` and returns the view to `overview`. The stale-closure clobber that previously defeated this is fixed and pinned by `resolveSelectedProjectId`.
- **AC #5** — an invalid form sets an inline `role="alert"` error wired to its control via `aria-describedby` / `aria-invalid` and sends no HTTP request at all. Close controls: top-right X (`aria-label="Close dialog"`), Cancel, Escape, overlay click. Every `text-*` token on the surface clears 7:1 against `#090d16`; no `bg-slate-950` panel, no raw hex, no opacity-dimmed token, no bare `focus:outline-none`, and every interactive element draws the shared indigo focus ring.

Two findings deferred from earlier stories are resolved here rather than carried forward: the `handleProjectCreated` selection clobber (Story 3.1) and the last of this component's focus-outline and two-tone-panel debt (Stories 3.1–3.5). `KanbanTab` is now the only surface still carrying either, and Epic 4 owns it.

Three new items were added to the deferred-work ledger — see `deferred-work.md`.

### Change Log

| Date | Change |
| --- | --- |
| 2026-08-06 | Story 3.6 implemented. `NewProjectModal` rebuilt on the shared accessible `Modal`; `Modal` gained `submitIcon` / `submitDisabled`; `App` gained `resolveSelectedProjectId` and a preferred-project refresh; `POST /api/projects/init` name guard and error envelope hardened; `test/project-scaffolding-ui.test.js` added (46 tests). Full suite 475/475. |
