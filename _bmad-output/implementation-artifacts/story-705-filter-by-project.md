---
source_spec: project DB `.vibe/project.db` — `stories.story_key = 'STORY-705'` (`story_cf64ce4a`, epic_03 / sprint_01)
assigned_persona: amelia
assigned_agent: antigravity
assigned_model: gemini-3.6-flash-high
baseline_commit: 8f4054d03dbb06f0111c2fb909f87ff8a4bdb28f
---

# STORY-705: STORY 3.7 - Filter by Project

Status: done

## Story

As a project manager,
I want to be able to filter my project in all screens,
so that I can only see the stories that belong to the project that I am working on.

> This story lives in the project database (`.vibe/project.db`), with its metadata, user story, acceptance criteria, and task list synchronized across SQLite and the BMAD master prompt bridge (`MYVIBE.md`).

## Acceptance Criteria

1. **Global Project Filter**: When I select a project in the drop-down header selector, all screens filter by the project that I have selected.
2. **Kanban Filtering**: In the Kanban board (`KanbanTab`), only stories that pertain to the active project (e.g. MyVibe Framework) are rendered in the columns.
3. **Overview & Management Surfaces Filtering**: All metrics, charts, epic lists, invariants, and persona audit logs on Overview, Epics, Invariants, and Persona Logs tabs display data scoped to the selected active project.

## Tasks / Subtasks

- [x] Task 1: Add `?project_id=` query parameter support to `GET /api/stories` endpoint in `server/index.js` (AC: #1, #2)
  - [x] Subtask 1.1: Parse `project_id` query parameter using `readQueryParam`.
  - [x] Subtask 1.2: If `project_id` is supplied, query stories where `s.project_id = ?` or parent `e.project_id = ?`.
  - [x] Subtask 1.3: Maintain backward compatibility when `project_id` parameter is omitted.
- [x] Task 2: Filter stories, epics, sprints, invariants, and logs by `currentProjectId` in `App.jsx` and dashboard surfaces (AC: #1, #3)
  - [x] Subtask 2.1: Update `refreshData` in `App.jsx` to pass `?project_id=${currentProjectId}` or filter returned entity collections by `currentProjectId`.
  - [x] Subtask 2.2: Ensure project selection state changes immediately trigger data re-filtering across all active tabs.
- [x] Task 3: Integrate active project state with Header project selector and ensure instant reactive filtering in `KanbanTab` (AC: #2)
  - [x] Subtask 3.1: Pass `currentProjectId` or filtered story collection to `KanbanTab`.
  - [x] Subtask 3.2: Verify card counts, column swimlanes, and drag-and-drop actions operate strictly on filtered project stories.
- [x] Task 4: Add unit and integration tests for server `?project_id=` query parameter and UI project filtering (`test/project-filter.test.js`) (AC: #1, #2, #3)
  - [x] Subtask 4.1: Test `GET /api/stories?project_id=proj_myvibe` returns only matching stories.
  - [x] Subtask 4.2: Test dashboard surface rendering with multiple projects in `projects` state.

## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-1**: Single source of truth is `.vibe/project.db`. All project filtering operations must query or scope SQLite data deterministically.
- **AD-2**: REST endpoints maintain standard envelope `{ ok: true, data }` / `{ ok: false, error }`.
- **AD-6**: Mandatory persona audit trail logging into `persona_logs` for all state mutations.

### Code Map

- `server/index.js` — Modify `GET /api/stories` to accept `?project_id=` query parameter and filter queries by project ID.
- `src/App.jsx` — Manage `currentProjectId` state and filter or fetch project-scoped entity collections (`stories`, `epics`, `sprints`, `invariants`, `logs`).
- `src/components/Header.jsx` — Renders `<select id="header-project-select">` project switcher dropdown.
- `src/components/KanbanTab.jsx` — Interactive 4-column board rendering project-filtered stories.
- `src/components/OverviewTab.jsx` — Key project metrics, status charts, epic progress bars, and persona activity feed.
- `src/components/EpicsTab.jsx` — Epics and stories management surface.
- `src/components/InvariantsTab.jsx` — Architecture invariants surface.

## Dev Agent Record

### Agent Model Assigned

- Antigravity (`gemini-3.6-flash-high`)
- Persona: `@amelia`

### Change Log

| Date | Change |
| --- | --- |
| 2026-08-06 | Executed `/bmad-create-story` for `STORY-705` (Filter by Project). Created task breakdown in SQLite, updated story status to `READY_FOR_DEV`, logged audit entry for `@amelia`, updated `sprint-status.yaml`, and regenerated `MYVIBE.md`. |
| 2026-08-06 | Implemented Story 3.7 / STORY-705 (Global Project Filter): updated server endpoints, App.jsx scoping, tests in test/project-filter.test.js, verified all 669 test assertions pass, updated SQLite database status to DONE and sprint-status.yaml to done. |
