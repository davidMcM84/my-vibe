---
baseline_commit: 8b366c9d8f4a4893f8a605dec5a8480c5634c910
---

# Story 3.4: BMAD Workflows Runner & Master Prompt Inspector Surfaces

Status: done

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

- [x] Task 1: Enhance `WorkflowsTab.jsx` Surface Component (`src/components/WorkflowsTab.jsx`) (AC: #1, #2, #5)
  - [x] Subtask 1.1: Verify and expand `WorkflowsTab.jsx` to list all 49 DB-backed BMAD workflows from `GET /api/skills?projectId=...`.
  - [x] Subtask 1.2: Add persona selector/filter tabs (`All`, `@mary`, `@winston`, `@amelia`, `@john`, `@paige`) to quickly filter skills by assigned AI persona.
  - [x] Subtask 1.3: Integrate interactive persona directive template generator component allowing developers to fill custom prompt parameters and preview assembled LLM directives.
  - [x] Subtask 1.4: Display dynamic SQLite context counters (Active Epics, Active Stories, Invariants, PRD Docs) fetched via `GET /api/skills/:skillName/prompt`.
  - [x] Subtask 1.5: Enforce obsidian glassmorphism design styling with Lucide icons (`Cpu`, `Search`, `Play`, `CheckCircle`, `Sparkles`, `Code`, `Terminal`, `UserCheck`).

- [x] Task 2: Refine `MasterPromptTab.jsx` Surface Component (`src/components/MasterPromptTab.jsx`) (AC: #3, #4, #5)
  - [x] Subtask 2.1: Fetch live `MYVIBE.md` content from `GET /api/myvibe-md`.
  - [x] Subtask 2.2: Compute and render live metadata counters: total character count (e.g. `12,450 chars`), line count (e.g. `340 lines`), and dynamic schema status badge (`SQL Schema Synced` with emerald pulsing dot).
  - [x] Subtask 2.3: Implement single-click copy-to-clipboard handler using `navigator.clipboard.writeText()` with 2-second visual toast notification (`Check` emerald icon + "Copied to Clipboard!").
  - [x] Subtask 2.4: Wrap prompt Markdown preview in a glassmorphic terminal code frame (`glass-panel border-indigo-500/30`) with syntax styling and `JetBrains Mono` monospace typography.

- [x] Task 3: Backend REST Endpoints Verification & Prompt Regeneration (`server/index.js`) (AC: #2, #3, #4)
  - [x] Subtask 3.1: Confirm `GET /api/skills` and `GET /api/skills/:skillName/prompt` in `server/index.js` execute with < 20ms response time and correctly query `skill_definitions`, `epics`, `stories`, `architecture_invariants`, and `prd_documents`.
  - [x] Subtask 3.2: Confirm `GET /api/myvibe-md` in `server/index.js` invokes `db.regeneratePromptBridge(db, filePath)` prior to reading `MYVIBE.md` to guarantee 100% schema alignment (AD-3).

- [x] Task 4: Integration Test Suite (`test/workflows-prompt-surfaces.test.js`) (AC: #1, #2, #3, #4, #5)
  - [x] Subtask 4.1: Create `test/workflows-prompt-surfaces.test.js` to test `GET /api/skills`, `GET /api/skills/:skillName/prompt`, and `GET /api/myvibe-md` API responses.
  - [x] Subtask 4.2: Verify `GET /api/myvibe-md` returns valid non-empty markdown containing DDL schema and persona directives.
  - [x] Subtask 4.3: Ensure full automated test suite (`npm test`) passes with 100% green status.

### Review Findings

- [x] [Review][Patch] Async race condition in `selectSkill` can overwrite prompt data with stale response [`src/components/WorkflowsTab.jsx:290-298`](file:///D:/Code/Projects/my-vibe/src/components/WorkflowsTab.jsx#L290-L298)
- [x] [Review][Patch] Re-triggering copy toast does not reset 2-second timer countdown [`src/components/WorkflowsTab.jsx:318-322`](file:///D:/Code/Projects/my-vibe/src/components/WorkflowsTab.jsx#L318-L322)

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
Claude Opus 5 (1M context) — story implementation

### Debug Log References

- **`GET /api/skills/:skillName/prompt` returned HTTP 500 for every real skill.** The resolver used
  double-quoted SQL string literals (`status != "COMPLETED"`, `status IN ("IN_PROGRESS", "BACKLOG")`).
  `better-sqlite3` v11 compiles SQLite with `SQLITE_DQS=0`, so those are parsed as *identifiers* and the
  prepare throws `no such column: "COMPLETED"`. Reproduced in isolation before fixing:
  `node -e "new Database(':memory:').prepare('SELECT * FROM epics WHERE status != \"COMPLETED\"')"`.
  Fixed by switching to single quotes (`server/index.js:1076-1078`). AC #2 was previously unreachable —
  the surface could never display a resolved context or assembled prompt.
- **The assembled prompt header interpolated `${skill.skillName}`**, a property that does not exist on
  the row (`skill_definitions` projects `skill_name`), so every prompt began
  `MYVIBE DATABASE-BACKED WORKFLOW: /undefined`. Fixed at `server/index.js:1084`.
- Both defects are now pinned by `test/workflows-prompt-surfaces.test.js` — the first by the
  status assertion on the prompt route, the second by an explicit `!/undefined/` assertion on
  `assembledPrompt`.

### Completion Notes List

**Task 1 — `src/components/WorkflowsTab.jsx` (rewritten)**
- Catalogue renders whatever `GET /api/skills` returned; the header badge counts the loaded rows
  (`{skills.length} DB Workflows`) instead of a hardcoded 49. The live `.vibe/project.db` holds exactly
  49 rows, so the AC's number is reported truthfully rather than asserted.
- Persona filter chips (`All`, `@mary`, `@winston`, `@amelia`, `@john`, `@paige`) expose `aria-pressed`
  and carry a count badge plus an `sr-only` role, so the active filter is never colour-only (WCAG 1.4.1).
  A workflow with no `persona_name` belongs to `All` and to no persona chip — attributing it to a persona
  that never claimed it would be a fabrication.
- Interactive directive generator (`Objective`, `Target Entity`, `Constraints`) assembles a live,
  copy-to-clipboard LLM directive via the exported pure `buildDirective()`. Blank parameters drop their
  whole line rather than emitting a dangling `TARGET:`.
- The four SQLite counters (Active Epics / Active Stories / Invariants / PRD Docs) come from
  `contextSummary`, coerced through `resolveContextCounts()` so a malformed payload reads as `0`, never
  `NaN` or `undefined`.
- **Removed the simulated workflow runner.** The previous `handleRunWorkflow` used a `setTimeout` to
  fabricate a "Workflow /x executed successfully against SQLite!" log with a random id — nothing was
  executed and nothing was written to `persona_logs`. It has been replaced by the honest
  "Copy Directive" action. No AC contracted execution; the `Play`/`CheckCircle` icons Subtask 1.5 names
  are now carried by the copy action and its confirmation.
- All eight contracted Lucide icons are imported *and* rendered, each `aria-hidden="true"`.

**Task 2 — `src/components/MasterPromptTab.jsx` (rewritten)**
- Live character and line counters via `computePromptStats()`. A single trailing newline terminates the
  last line rather than starting an empty one, and labels pluralise (`1 line`, not `1 lines`).
  `formatCount()` groups thousands manually rather than through `toLocaleString`, which would render
  `12.450` under a German locale and break the contracted `12,450 chars` format.
- The `SQL Schema Synced` badge is **derived from the document** (`detectSchemaSync()` looks for the
  embedded `CREATE TABLE` DDL) with the emerald pulsing dot. A document without DDL renders
  `SQL Schema Not Detected` in amber instead — a badge that always claimed a sync would be most
  reassuring in exactly the case where the AD-3 bridge had drifted.
- Copy uses `navigator.clipboard.writeText()` with a 2-second `role="status"` toast. Three failure paths
  that previously no-opped silently are now surfaced: an absent `navigator.clipboard` (non-secure
  origins), a rejected permission, and an unloaded document (the button is `disabled`).
- The document renders in a `glass-panel border-indigo-500/30` terminal frame, `font-mono`
  (→ `JetBrains Mono` via the `@theme` token).

**Task 3 — `server/index.js`**
- Both defects above fixed. Latency verified over HTTP against a live server: all three endpoints
  measured well under the 20ms NFR-2 budget (best-of-5 sampling, matching the Story 2.x harness).
- `GET /api/myvibe-md` regeneration confirmed empirically, not by reading the code: the test deletes
  `MYVIBE.md` outright and asserts the next request both answers 200 and recreates the file, then creates
  a table through the SQL console and asserts it appears in the very next response (AD-3).

**Task 4 — `test/workflows-prompt-surfaces.test.js` (new, 70 tests)**
- Component half uses the established zero-dependency harness (`vite.runnerImport` +
  `react-dom/server`); REST half spawns the real Express server against a throwaway SQLite database.
- `skill_definitions` is populated by `scripts/migrate-bmad-to-sqlite.js`, not by `initDb()`, so a fresh
  database has no skills at all. The suite seeds its own through the public `/api/sql/execute` endpoint
  rather than reaching into the file the server holds open.
- Token/accessibility enumeration ported from the sibling suites: every `text-*` utility on both surfaces
  is scored against `#090d16` and must clear the WCAG AAA 7:1 floor, an unknown token is a hard failure,
  and `bg-slate-950`, raw hex, opacity-dimmed colour tokens and bare `focus:outline-none` are all barred.

**Verification**
- Full suite: **347 passing, 0 failing** (baseline before this story was 277). `npm run build` compiles
  clean. No linter is configured in this project.

### File List

- `src/components/WorkflowsTab.jsx` (UPDATE)
- `src/components/MasterPromptTab.jsx` (UPDATE)
- `server/index.js` (UPDATE)
- `test/workflows-prompt-surfaces.test.js` (NEW)
- `_bmad-output/implementation-artifacts/3-4-bmad-workflows-runner-and-master-prompt-inspector-surfaces.md` (UPDATE)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE)
- `_bmad-output/implementation-artifacts/deferred-work.md` (UPDATE)

## Change Log

| Date | Change |
| --- | --- |
| 2026-08-05 | Created story file for Story 3.4: BMAD Workflows Runner & Master Prompt Inspector Surfaces with ACs, subtasks, architecture guardrails, and UX design specifications. |
| 2026-08-06 | Implemented Story 3.4: rebuilt the workflows runner and master prompt inspector surfaces, fixed two defects that made `GET /api/skills/:skillName/prompt` return 500 with an `/undefined` prompt header, and added a 70-test suite covering both surfaces and all three REST endpoints. Full suite 347/347 green. |
