---
baseline_commit: NO_VCS
---

# Story 3.6: Project Scaffolding Modal Surface

Status: ready-for-dev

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

- [ ] Task 1: Refine & Verify Project Scaffolding Modal Component (`src/components/NewProjectModal.jsx`) (AC: #1, #2, #4, #5)
  - [ ] Subtask 1.1: Verify `NewProjectModal` renders dark glassmorphism modal overlay (`bg-slate-950/80 backdrop-blur-sm`, `bg-slate-900 border border-slate-800 rounded-2xl`), input fields (Project Name *, Product Vision / Goal), close controls (top-right X button, Cancel button, ESC key listener, backdrop click), and loading state button (`Initializing...`).
  - [ ] Subtask 1.2: Validate form validation requiring non-empty Project Name, setting inline error notice without sending HTTP POST request.
  - [ ] Subtask 1.3: Validate form submission handler sending `POST /api/projects/init` with payload `{ name, vision }`, handling error response envelopes `{ ok: false, error }`, resetting inputs, and invoking `onProjectCreated(data.project)` callback upon success.
- [ ] Task 2: Refine Header & Dashboard State Synchronization (`src/components/Header.jsx`, `src/App.jsx`) (AC: #1, #4)
  - [ ] Subtask 2.1: Verify "+ New Project" button (`FolderPlus` icon) in `Header.jsx` opens `NewProjectModal` via `onNewProjectClick`.
  - [ ] Subtask 2.2: Verify `App.jsx` handles `handleProjectCreated(newProject)` by setting `currentProjectId`, triggering `refreshData()` to reload projects, sprints, epics, stories, invariants, and audit logs from SQLite, and navigating active tab to `overview`.
- [ ] Task 3: Backend Project Scaffolding Endpoint & Master Prompt Integration (`server/index.js`) (AC: #2, #3)
  - [ ] Subtask 3.1: Verify `POST /api/projects/init` transactionally creates project, system context (`system_context`), Sprint 1, initial EPIC, starter STORY, and audit log row in `persona_logs`.
  - [ ] Subtask 3.2: Verify `POST /api/projects/init` invokes `db.regeneratePromptBridge(db)` to re-generate `MYVIBE.md` with updated project header metadata.
- [ ] Task 4: Integration Test Suite (`test/project-scaffolding-ui.test.js`) (AC: #1, #2, #3, #4, #5)
  - [ ] Subtask 4.1: Create `test/project-scaffolding-ui.test.js` verifying `POST /api/projects/init` endpoint payload validation, database seeding, audit logging, and `MYVIBE.md` prompt bridge generation.
  - [ ] Subtask 4.2: Ensure full test suite (`npm test`) remains 100% green without regressions.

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

- `_bmad-output/implementation-artifacts/3-6-project-scaffolding-modal-surface.md` (NEW)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE)
- `src/components/NewProjectModal.jsx` (UPDATE)
- `src/components/Header.jsx` (VERIFY/UPDATE)
- `src/App.jsx` (VERIFY/UPDATE)
- `server/index.js` (VERIFY)
