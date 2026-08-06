# Story 3.4: BMAD Workflows Runner & Master Prompt Inspector Surfaces

Status: ready-for-dev

## Story

As a developer or AI vibe-coder,
I want a `workflows` tab for persona runner directives and a `prompt` tab with live `MYVIBE.md` code inspection and copy toast confirmation,
so that I can guide AI agents and easily copy updated master prompt contexts into my LLM session.

## Acceptance Criteria

1. **Given** the dashboard on tab `workflows` or `prompt`, **When** the user selects tab `workflows`, persona prompt directives for `@mary`, `@winston`, `@amelia`, `@john`, and `@paige` are accessible alongside 49 DB-backed skills with an interactive template generator (UX-DR-6).
2. **And** selecting tab `workflows` fetches dynamic workflow context (`/api/skills` and `/api/skills/:skillName/prompt`) from SQLite (`.vibe/project.db`), displaying active epics count, active stories count, invariants count, and PRD documents count alongside assembled system prompts.
3. **And** **When** the user selects tab `prompt`, the live content of `MYVIBE.md` is rendered in `JetBrains Mono` monospace typography within a glassmorphism terminal window (UX-DR-9).
4. **And** tab `prompt` displays dynamic character count, line count, schema synchronization status badge ("SQL Schema Synced"), and a "Copy `MYVIBE.md` to Clipboard" button triggering an emerald check visual toast confirmation for 2 seconds.
5. **And** both surface tabs maintain the dark obsidian visual identity (`#090d16` background, `rgba(15, 23, 42, 0.75)` glass surfaces, `1px solid rgba(255, 255, 255, 0.08)` border, `#6366f1` indigo primary, `#a855f7` purple accent) with `Outfit`, `Plus Jakarta Sans`, and `JetBrains Mono` fonts (UX-DR-1, NFR-5).

## Tasks / Subtasks

- [ ] Task 1: Enhance `WorkflowsTab.jsx` Surface Component (`src/components/WorkflowsTab.jsx`) (AC: #1, #2, #5)
  - [ ] Subtask 1.1: Verify and expand `WorkflowsTab.jsx` to list all 49 DB-backed BMAD workflows from `GET /api/skills?projectId=...`.
  - [ ] Subtask 1.2: Add persona selector/filter tabs (`All`, `@mary`, `@winston`, `@amelia`, `@john`, `@paige`) to quickly filter skills by assigned AI persona.
  - [ ] Subtask 1.3: Integrate interactive persona directive template generator component allowing developers to fill custom prompt parameters and preview assembled LLM directives.
  - [ ] Subtask 1.4: Display dynamic SQLite context counters (Active Epics, Active Stories, Invariants, PRD Docs) fetched via `GET /api/skills/:skillName/prompt`.
  - [ ] Subtask 1.5: Enforce obsidian glassmorphism design styling with Lucide icons (`Cpu`, `Search`, `Play`, `CheckCircle`, `Sparkles`, `Code`, `Terminal`, `UserCheck`).

- [ ] Task 2: Refine `MasterPromptTab.jsx` Surface Component (`src/components/MasterPromptTab.jsx`) (AC: #3, #4, #5)
  - [ ] Subtask 2.1: Fetch live `MYVIBE.md` content from `GET /api/myvibe-md`.
  - [ ] Subtask 2.2: Compute and render live metadata counters: total character count (e.g. `12,450 chars`), line count (e.g. `340 lines`), and dynamic schema status badge (`SQL Schema Synced` with emerald pulsing dot).
  - [ ] Subtask 2.3: Implement single-click copy-to-clipboard handler using `navigator.clipboard.writeText()` with 2-second visual toast notification (`Check` emerald icon + "Copied to Clipboard!").
  - [ ] Subtask 2.4: Wrap prompt Markdown preview in a glassmorphic terminal code frame (`glass-panel border-indigo-500/30`) with syntax styling and `JetBrains Mono` monospace typography.

- [ ] Task 3: Backend REST Endpoints Verification & Prompt Regeneration (`server/index.js`) (AC: #2, #3, #4)
  - [ ] Subtask 3.1: Confirm `GET /api/skills` and `GET /api/skills/:skillName/prompt` in `server/index.js` execute with < 20ms response time and correctly query `skill_definitions`, `epics`, `stories`, `architecture_invariants`, and `prd_documents`.
  - [ ] Subtask 3.2: Confirm `GET /api/myvibe-md` in `server/index.js` invokes `db.regeneratePromptBridge(db, filePath)` prior to reading `MYVIBE.md` to guarantee 100% schema alignment (AD-3).

- [ ] Task 4: Integration Test Suite (`test/workflows-prompt-surfaces.test.js`) (AC: #1, #2, #3, #4, #5)
  - [ ] Subtask 4.1: Create `test/workflows-prompt-surfaces.test.js` to test `GET /api/skills`, `GET /api/skills/:skillName/prompt`, and `GET /api/myvibe-md` API responses.
  - [ ] Subtask 4.2: Verify `GET /api/myvibe-md` returns valid non-empty markdown containing DDL schema and persona directives.
  - [ ] Subtask 4.3: Ensure full automated test suite (`npm test`) passes with 100% green status.

## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-1 (Single Local SQLite DB)**: Workflow definitions, system context, epics, stories, and invariants are stored in `.vibe/project.db` using `better-sqlite3`.
- **AD-2 (Express REST API Backend - Port 3001)**: Backend API endpoints run on port 3001 with execution latency < 20ms (NFR-2).
- **AD-3 (Dynamic Master Prompt Bridge Regeneration)**: `GET /api/myvibe-md` dynamically triggers `db.regeneratePromptBridge()` to guarantee `MYVIBE.md` at project root contains latest DDL schema definitions and system state.
- **AD-5 (React 19 + Vite 6 + Tailwind CSS v4 SPA)**: Dashboard UI built with React 19 single-page architecture, dark obsidian styling, glassmorphism panels, and Lucide React icons.
- **UX Design Tokens**:
  - Background: `#090d16`
  - Surface: `rgba(15, 23, 42, 0.75)`
  - Surface Border: `rgba(255, 255, 255, 0.08)`
  - Primary Indigo: `#6366f1`
  - Accent Purple: `#a855f7`
  - Cyan Highlight: `#06b6d4`
  - Fonts: `Outfit` (headings), `Plus Jakarta Sans` (body/UI), `JetBrains Mono` (code/markdown/DDL)

### Existing Code Analysis & Guardrails

- [`src/components/WorkflowsTab.jsx`](file:///D:/Code/Projects/my-vibe/src/components/WorkflowsTab.jsx) (UPDATE):
  - Currently renders database-backed workflows from `/api/skills` and dynamic prompt details from `/api/skills/:skillName/prompt`.
  - Enhancement: Add persona filter bar (`All`, `@mary`, `@winston`, `@amelia`, `@john`, `@paige`), interactive template prompt generator with parameter inputs, and polished glassmorphic styling.
- [`src/components/MasterPromptTab.jsx`](file:///D:/Code/Projects/my-vibe/src/components/MasterPromptTab.jsx) (UPDATE):
  - Currently fetches `/api/myvibe-md` and provides copy-to-clipboard functionality.
  - Enhancement: Add character counter, line counter, schema status badge (`SQL Schema Synced`), and polished glassmorphic terminal header with emerald check toast confirmation.
- [`server/index.js`](file:///D:/Code/Projects/my-vibe/server/index.js#L929-L1120) (PRESERVE):
  - `GET /api/myvibe-md`: Regenerates `MYVIBE.md` via `db.regeneratePromptBridge()` and serves content.
  - `GET /api/skills`: Returns array of skills from `skill_definitions`.
  - `GET /api/skills/:skillName/prompt`: Returns assembled prompt with counts for active epics, stories, invariants, and PRD documents.
- [`src/App.jsx`](file:///D:/Code/Projects/my-vibe/src/App.jsx) (PRESERVE):
  - Tab routing renders `<WorkflowsTab currentProjectId={currentProject?.id} />` on `'workflows'` tab and `<MasterPromptTab />` on `'prompt'` tab.

### Project Structure Notes

- `src/components/WorkflowsTab.jsx` -> BMAD Workflows runner & directive inspector surface
- `src/components/MasterPromptTab.jsx` -> MYVIBE.md Master Prompt Inspector surface
- `server/index.js` -> Express HTTP REST API
- `test/workflows-prompt-surfaces.test.js` -> Integration test suite for workflows & prompt REST APIs

### Previous Story Intelligence

- **From Story 2.5**: REST API endpoints use standard JSON envelopes `{ ok: true, data }` or dedicated JSON payloads. Latencies must remain < 20ms for standard queries (NFR-2).
- **From Story 3.1 & 3.3**: Surface tabs inherit container padding (`space-y-6`), obsidian backdrop (`#090d16`), glass panel borders (`border-slate-800` or `border-indigo-500/30`), and Lucide React icons.

### References

- [Architecture Spine](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md#AD-3)
- [UX Design Specifications](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/ux-designs/ux-MyVibe-2026-08-03/DESIGN.md#Components)
- [Epics Breakdown](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/epics.md#Story-3.4)

## Dev Agent Record

### Agent Model Used

Gemini 3.6 Flash (High) — story authoring

### Debug Log References

### Completion Notes List

### File List

- `_bmad-output/implementation-artifacts/3-4-bmad-workflows-runner-and-master-prompt-inspector-surfaces.md` (NEW)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE)

## Change Log

| Date | Change |
| --- | --- |
| 2026-08-05 | Created story file for Story 3.4: BMAD Workflows Runner & Master Prompt Inspector Surfaces with ACs, subtasks, architecture guardrails, and UX design specifications. |
