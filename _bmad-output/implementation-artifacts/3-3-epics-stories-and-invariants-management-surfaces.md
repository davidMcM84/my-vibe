---
baseline_commit: NO_VCS
---

# Story 3.3: Epics, Stories & Invariants Management Surfaces

Status: ready-for-dev

## Story

As a developer,
I want dedicated `epics` and `invariants` tabs with creation modals,
so that I can manage epics, view story breakdowns, and add system architecture invariants directly from the dashboard.

## Acceptance Criteria

1. **Given** the dashboard application on tab `epics` or `invariants`, **When** the user accesses the UI, **Then** the Epics surface (`src/components/EpicsTab.jsx`) displays all epics loaded from `GET /api/epics` with their story breakdown counts, user story text, assigned personas (`@amelia`, `@winston`, `@mary`, `@john`, `@paige`), and status indicators (UX-DR-5, AD-5).
2. **And** the Epics surface provides a "+ Create Epic" modal triggering `POST /api/epics` and a "+ Create Story" modal triggering `POST /api/stories`, automatically updating the SQLite database and refreshing UI state without page reloads.
3. **And** the Invariants surface (`src/components/InvariantsTab.jsx`) lists active architecture safety rules loaded from `GET /api/invariants` categorized by rule domain (`TECH_STACK`, `DATA_MODEL`, `SECURITY`, `API`, `AI_PROTOCOL`) with rule titles, descriptions, and optional rationale (UX-DR-7).
4. **And** the Invariants surface provides an "+ Add Invariant" modal triggering `POST /api/invariants`, inserting the invariant into SQLite `.vibe/project.db` and updating the active list in real-time.
5. **And** form validations enforce non-empty required fields (Title, Summary/Description) with glassmorphism modal overlays, responsive layouts, dark obsidian theme styling (`#090d16`), and keyboard accessibility (WCAG AAA floor).

## Tasks / Subtasks

- [ ] Task 1: Refine & Verify Epics & Stories Management Surface (`src/components/EpicsTab.jsx`) (AC: #1, #2, #5)
  - [ ] Subtask 1.1: Verify `EpicsTab` renders epics list with epic keys (`epic.epic_key`), priority pills (`Priority P{epic.priority}`), story counts, and nested story grid displaying story keys (`story.story_key`), titles, user story quotes, assigned persona handles (`@{story.assigned_persona}`), and status badges.
  - [ ] Subtask 1.2: Validate "+ Create Epic" modal input fields (Title, Summary, Priority), submit handler calling `onCreateEpic({ title, summary, priority })` (`POST /api/epics`), and state reset / modal close upon completion.
  - [ ] Subtask 1.3: Validate "+ Create Story" modal input fields (Parent Epic selector, Title, User Story Text, Acceptance Criteria, Assigned AI Persona handle), submit handler calling `onCreateStory({ epic_id, title, user_story_text, acceptance_criteria, assigned_persona })` (`POST /api/stories`), and state reset / modal close upon completion.
- [ ] Task 2: Refine & Verify Architecture Invariants Surface (`src/components/InvariantsTab.jsx`) (AC: #3, #4, #5)
  - [ ] Subtask 2.1: Verify `InvariantsTab` renders invariants grid displaying category badges (`TECH_STACK`, `DATA_MODEL`, `SECURITY`, `API`, `AI_PROTOCOL`) with appropriate color styles (`categoryColors`), invariant IDs, rule titles, descriptions, and optional rationale alerts.
  - [ ] Subtask 2.2: Validate "+ Add Invariant" modal input fields (Category select, Rule Title, Rule Description, Rationale), submit handler calling `onCreateInvariant({ category, rule_title, rule_description, rationale })` (`POST /api/invariants`), and state reset / modal close upon completion.
- [ ] Task 3: Component Integration & State Synchronization (`src/App.jsx`) (AC: #1, #2, #3, #4)
  - [ ] Subtask 3.1: Verify `App.jsx` handles state creation callbacks (`handleCreateEpic`, `handleCreateStory`, `handleCreateInvariant`), sending HTTP POST requests to `/api/epics`, `/api/stories`, `/api/invariants` with current `project_id`, and triggering `refreshData()` upon success.
  - [ ] Subtask 3.2: Verify responsive design, dark obsidian glassmorphism aesthetic compliance (`#090d16`, `rgba(15, 23, 42, 0.75)`), and WCAG AAA contrast floor (`#f1f5f9` text on `#090d16` background).
- [ ] Task 4: Component & Integration Test Suite (`test/epics-invariants-ui.test.js`) (AC: #1, #2, #3, #4, #5)
  - [ ] Subtask 4.1: Create `test/epics-invariants-ui.test.js` or component integration tests for Epics, Stories, and Invariants state handlers verifying creation payloads, SQLite persistence, and envelope format `{ ok: true, data }`.
  - [ ] Subtask 4.2: Ensure full test suite (`npm test`) remains 100% green without regressions.

## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-1 (Single Local SQLite DB)**: All epics, stories, and invariants are persisted in `.vibe/project.db` with `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL`.
- **AD-2 (Express REST API Backend - Port 3001)**: Backend API endpoints `POST /api/epics`, `POST /api/stories`, `POST /api/invariants` running on port 3001 with execution latency < 20ms (NFR-2).
- **AD-5 (React 19 + Vite 6 + Tailwind CSS v4 Dashboard SPA)**: Component rendering using React 19, Tailwind CSS v4, and Lucide React iconography (`Layers`, `Plus`, `ShieldCheck`, `AlertTriangle`, `Tag`, `User`).
- **AD-6 (Mandatory Persona Audit Trail Logging)**: Creating an epic, story, or invariant triggers mandatory audit log insertions into `persona_logs`.
- **UX-DR-5 & UX-DR-7**: Epics Breakdown surface and Architecture Invariants surface compliant with dark obsidian theme (`#090d16`) and glassmorphism styling.

### Existing Code Analysis & Guardrails

- [`src/components/EpicsTab.jsx`](file:///D:/Code/Projects/my-vibe/src/components/EpicsTab.jsx) (UPDATE / PRESERVE):
  - Current state: Renders epics and nested stories with "+ Create Epic" and "+ Create Story" glassmorphic modals.
  - What this story changes: Ensures proper form validation, keyboard accessibility (Escape to close, aria labels), robust handling of empty epics/stories lists, and exact prop contracts (`epics`, `stories`, `onCreateEpic`, `onCreateStory`).
  - What must be preserved: Form submission logic, styling classes, and persona dropdown options (`@amelia`, `@winston`, `@mary`, `@john`, `@paige`).
- [`src/components/InvariantsTab.jsx`](file:///D:/Code/Projects/my-vibe/src/components/InvariantsTab.jsx) (UPDATE / PRESERVE):
  - Current state: Renders architectural rules grid with category color coding and "+ Add Invariant" modal.
  - What this story changes: Form validation, accessible modal overlay, robust empty state handling.
  - What must be preserved: Category options (`TECH_STACK`, `DATA_MODEL`, `SECURITY`, `API`, `AI_PROTOCOL`) and prop contracts (`invariants`, `onCreateInvariant`).
- [`src/App.jsx`](file:///D:/Code/Projects/my-vibe/src/App.jsx) (PRESERVE / VERIFY):
  - Coordinates state synchronization and REST API communication for `/api/epics`, `/api/stories`, and `/api/invariants`.
- [`server/index.js`](file:///D:/Code/Projects/my-vibe/server/index.js) (PRESERVE):
  - Serves REST APIs for entity CRUD and audit logging.

### Previous Story Intelligence & Learnings

- **From Story 3.2 (Project & Sprint Metrics Overview Surface)**:
  - Metric calculations and component helpers must be hardened against null or empty datasets.
  - Interactive UI controls must enforce WCAG AAA contrast floor (`#f1f5f9` on `#090d16`) and focus rings (`ring-2 ring-indigo-500`).
- **From Story 2.5 (Persona Audit Trail Logging)**:
  - All state mutation endpoints automatically insert audit logs into `persona_logs` within `db.transaction()` for atomic consistency.
  - REST endpoints wrap responses in `{ ok: true, data: [...] }`. Frontend `unwrap` helper in `App.jsx` handles both standard envelopes and legacy array responses.

## Dev Agent Record

### Agent Model Used

- Gemini 3.6 Flash (High) — story context engine

### Completion Notes

- Comprehensive story file created for Story 3.3: Epics, Stories & Invariants Management Surfaces.
- Defined detailed acceptance criteria, subtasks, design tokens, and developer guardrails.
- Prepared story for execution by developer agent (`ready-for-dev`).
