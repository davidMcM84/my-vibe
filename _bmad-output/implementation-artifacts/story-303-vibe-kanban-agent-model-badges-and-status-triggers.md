---
source_spec: project DB `.vibe/project.db` — `stories.story_key = 'STORY-303'` (`story_f1b0e610`, epic_03 / sprint_01)
assigned_persona: mary
assigned_agent: antigravity
assigned_model: gemini-3.6-flash-high
---

# STORY-303: Vibe Kanban Agent/Model Badges & Status Triggers

Status: ready-for-dev

## Story

As a vibe coder,
I want Kanban cards to display agent/model badges and trigger workflows upon status column movement,
so that agent assignments are visually clear and workflow transitions run automatically as stories progress.

> This story lives in the project database (`.vibe/project.db`), with its metadata, user story, acceptance criteria, and task list synchronized across SQLite and the BMAD master prompt bridge (`MYVIBE.md`).

## Acceptance Criteria

1. **Badges rendered on cards**: Each card on the Kanban board visually displays the assigned agent badge and assigned model badge (e.g., `antigravity` / `gemini-3.6-flash-high`, `claude-code` / `claude-opus-5`).
2. **Status Column Movement Triggers**:
   - Moving a story card to `IN_PROGRESS` automatically triggers the `/bmad-dev-story` workflow.
   - Moving a story card to `IN_REVIEW` automatically triggers the `/bmad-code-review` workflow.

## Tasks / Subtasks

- [ ] Task 1: Render agent and model badges on Kanban cards in KanbanTab UI (`src/components/KanbanTab.jsx`) (AC: #1)
  - [ ] Subtask 1.1: Extract `assigned_agent` and `assigned_model` properties on story cards.
  - [ ] Subtask 1.2: Render styled agent and model badges on the card footer alongside the persona badge.
  - [ ] Subtask 1.3: Ensure fallback defaults (`antigravity` / catalog default) if properties are undefined.
- [ ] Task 2: Trigger `/bmad-dev-story` workflow execution on card status movement to `IN_PROGRESS` (`src/components/KanbanTab.jsx`, `server/index.js`) (AC: #2)
  - [ ] Subtask 2.1: Verify `workflow_configs` status trigger mapping for `IN_PROGRESS` → `/bmad-dev-story`.
  - [ ] Subtask 2.2: Ensure drag-and-drop status mutation API call (`PUT /api/stories/:id`) fires status update and triggers background execution via `triggerWorkflowRun`.
- [ ] Task 3: Trigger `/bmad-code-review` workflow execution on card status movement to `IN_REVIEW` (`src/components/KanbanTab.jsx`, `server/index.js`) (AC: #2)
  - [ ] Subtask 3.1: Verify `workflow_configs` status trigger mapping for `IN_REVIEW` → `/bmad-code-review`.
  - [ ] Subtask 3.2: Ensure status mutation handler invokes workflow execution endpoint for `IN_REVIEW` column drops.
- [ ] Task 4: Add unit and integration tests (`test/kanban-model-selection.test.js`, `test/workflow-configs-api.test.js`) (AC: #1, #2)
  - [ ] Subtask 4.1: Test rendering of agent/model badges in `KanbanTab` component test.
  - [ ] Subtask 4.2: Test API status mutation triggers for `IN_PROGRESS` and `IN_REVIEW` column movements.

## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-1**: Single source of truth is `.vibe/project.db`. All story status updates and workflow triggers must persist in SQLite.
- **AD-2**: REST endpoints maintain `{ ok, data }` / `{ ok, error }` envelopes.
- **AD-6**: Persona audit logs must record workflow execution and story status mutation actions.

### Code Map

- `src/components/KanbanTab.jsx` — Render card badges for `assigned_agent` and `assigned_model`; handle card drag/drop status updates.
- `server/index.js` — `PUT /api/stories/:id` status mutation endpoint; checks `workflow_configs` for status triggers (`IN_PROGRESS` → `/bmad-dev-story`, `IN_REVIEW` → `/bmad-code-review`).
- `server/runner.js` — Background runner for launching agent CLI workflows (`triggerWorkflowRun`).
- `shared/runner-catalog.json` / `src/runner-catalog.js` — Agent and model catalog source of truth.

## Dev Agent Record

### Agent Model Assigned

- Antigravity (`gemini-3.6-flash-high`)
- Persona: `@mary`
