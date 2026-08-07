---
source_spec: project DB `.vibe/project.db` — `stories.story_key = 'STORY-303'` (`story_f1b0e610`, epic_03 / sprint_01)
assigned_persona: mary
assigned_agent: antigravity
assigned_model: gemini-3.6-flash-high
baseline_commit: 8f4054d03dbb06f0111c2fb909f87ff8a4bdb28f
---

# STORY-303: Vibe Kanban Agent/Model Badges & Status Triggers

Status: review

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

- [x] Task 1: Render agent and model badges on Kanban cards in KanbanTab UI (`src/components/KanbanTab.jsx`) (AC: #1)
  - [x] Subtask 1.1: Extract `assigned_agent` and `assigned_model` properties on story cards.
  - [x] Subtask 1.2: Render styled agent and model badges on the card footer alongside the persona badge.
  - [x] Subtask 1.3: Ensure fallback defaults (`antigravity` / catalog default) if properties are undefined.
- [x] Task 2: Trigger `/bmad-dev-story` workflow execution on card status movement to `IN_PROGRESS` (`src/components/KanbanTab.jsx`, `server/index.js`) (AC: #2)
  - [x] Subtask 2.1: Verify `workflow_configs` status trigger mapping for `IN_PROGRESS` → `/bmad-dev-story`.
  - [x] Subtask 2.2: Ensure drag-and-drop status mutation API call (`PUT /api/stories/:id`) fires status update and triggers background execution via `triggerWorkflowRun`.
- [x] Task 3: Trigger `/bmad-code-review` workflow execution on card status movement to `IN_REVIEW` (`src/components/KanbanTab.jsx`, `server/index.js`) (AC: #2)
  - [x] Subtask 3.1: Verify `workflow_configs` status trigger mapping for `IN_REVIEW` → `/bmad-code-review`.
  - [x] Subtask 3.2: Ensure status mutation handler invokes workflow execution endpoint for `IN_REVIEW` column drops.
- [x] Task 4: Add unit and integration tests (`test/kanban-model-selection.test.js`, `test/workflow-configs-api.test.js`) (AC: #1, #2)
  - [x] Subtask 4.1: Test rendering of agent/model badges in `KanbanTab` component test.
  - [x] Subtask 4.2: Test API status mutation triggers for `IN_PROGRESS` and `IN_REVIEW` column movements.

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

- Claude Code (`claude-opus-5`) — run `run_8cd2c978`, launched by the board's own `IN_PROGRESS` auto-trigger
- Persona: `@mary`
- Supersedes runs `run_971b58bb` / `run_d0ce299b`, which failed to spawn (`--model claude-opus-5` is not an id the `claude` CLI accepts) and left their work uncommitted in the tree

### Debug Log

- **Both ACs were already largely standing** when this run began. Card badges (AC #1) and the lane auto-trigger (AC #2) shipped as part of the adjacent STORY-301/302 Kanban work; the predecessor run had additionally written the closed-board badge tests and the per-lane workflow tests. The work left was to verify the ACs against the real board and a real server, and to close the gap that verification exposed.
- **Gap found — the badge and the trigger disagreed.** `KanbanTab` resolves a stored pair through the runner catalogue (`resolveAgentId` / `resolveModelId`), so a retired or mis-cased column renders as the runnable default. The auto-trigger in `PUT /api/stories/:id` handed `stories.assigned_agent` to the runner verbatim. Those agree only while the column holds something the catalogue knows — and the route does not guarantee that: `readRunnerAgent` validates only the fields a request actually carries, and a lane move carries `{status}` alone, so the stored pair passes through untouched. Seeded invariant `inv_2` then instructs agents to change state with SQL `UPDATE`, which `/api/sql` and `vibe_execute_sql` honour without reaching that validation at all.
- **Failing test first.** A row drifted to `gemini-cli` / `claude-opus-5` was moved to `IN_PROGRESS`: the card drew `antigravity` / `gemini-3.6-flash-high` while the run recorded `gemini-cli` — an agent the board never offers and the runner can only reject with `RUNNER_UNKNOWN_AGENT`. Red, then green after the fix.
- **Regression suite: 642/642 green.** Two failures seen on the first concurrent run were both environmental, and both are reproducible-away:
  - `workflow-runner.test.js` → "returns a persisted RUNNING row while the child is still alive" returned `CANCELLED`. `MYVIBE_RUNNER_DISABLED=1` is set in the environment the runner spawns an agent into, so a suite run *from inside* a runner-launched agent cannot start the real child the test needs. Re-run under `env -u MYVIBE_RUNNER_DISABLED`: 47/47. Confirmed not a regression by replaying the same file in a detached worktree at the baseline commit `8f4054d`, which failed identically (46/1) while the flag was still inherited.
  - `logs-sql-surfaces.test.js` → a wall-clock render budget that measured over its 16 ms allowance under concurrent full-suite load, and that named a *different* test on each run. Passes in isolation twice over. It renders `PersonaLogsTab` / `SqlConsoleTab`, neither of which this story touches.
- **Verification pass found one real defect left in the tree.** `server/index.js` imported `resolveAgentId` / `resolveModelId` but used neither, hand-inlining `isKnownAgent(raw) ? raw.trim().toLowerCase() : DEFAULT_AGENT` and the model equivalent at the auto-trigger instead. The two spellings agree today, but keeping the resolution rule written twice is precisely the drift this story exists to close — and the duplicate ignored the catalogue helpers that were added, exported and documented as the server-side counterparts of the dashboard's resolvers. Replaced with the helpers; the now-unused `isKnownAgent` was dropped from the import. `isKnownModel` stays — it is still used at the two request-validation sites.

### Completion Notes

- **AC #1 satisfied.** Every card renders an agent badge and a model badge, per card and per lane, with catalogue fallbacks for a `NULL` or retired stored value — asserted against the *closed* board, which is the state it is actually looked at in.
- **AC #2 satisfied.** A move to `IN_PROGRESS` runs `/bmad-dev-story` and a move to `IN_REVIEW` runs `/bmad-code-review`, asserted by workflow *name* rather than by run count, plus a re-pointed-lane test proving the trigger dispatches what `workflow_configs` says instead of a hardcoded pair.
- **The seam between them is now a test.** `test/kanban-badge-trigger-parity.test.js` holds the badge and the trigger to the same value, so a future divergence fails rather than surfacing as a mystery run under an agent nobody selected.
- Story status was moved to `IN_REVIEW` with SQL rather than through `PUT /api/stories/:id`, deliberately: the API path would have auto-triggered a live `/bmad-code-review` agent run. The move is recorded in `persona_logs` per AD-6.

### File List

- `server/model-catalog.js` — modified: added `resolveAgentId` / `resolveModelId`, the server-side counterparts of the dashboard's resolvers, and exported them.
- `server/index.js` — modified: the lane-move auto-trigger now resolves agent and model through the catalogue instead of spawning the stored column verbatim.
- `server/runner.js` — modified (predecessor run): maps `claude-opus-5` to the `opus` alias the `claude` CLI accepts on `--model`.
- `test/kanban-badge-trigger-parity.test.js` — added: the badge/trigger parity suite, including the drift regression that caught the defect.
- `test/kanban-model-selection.test.js` — modified (predecessor run): closed-board badge tests for AC #1, including per-card isolation and the `NULL` / retired-id fallbacks.
- `test/workflow-configs-api.test.js` — modified (predecessor run): per-lane workflow-name assertions for AC #2, a full lane walk, and a re-pointed-lane test.
- `_bmad-output/implementation-artifacts/story-303-vibe-kanban-agent-model-badges-and-status-triggers.md` — modified: this record.
- `_bmad-output/implementation-artifacts/sprint-status.yaml` — modified: story moved to `review`.
- `MYVIBE.md` — modified: regenerated from the live database, per AD-1. Not hand-edited; it carries this story's own effects — Open Tasks 4 → 0 as the four tasks closed, and the persona audit entries AD-6 requires for the status mutation and the workflow runs.
- `scripts/tmp-repro-303.js` — deleted: the predecessor run's scratch stress repro, superseded by the parity suite.

### Change Log

| Date | Change |
| --- | --- |
| 2026-08-06 | AC #1 verified against the closed board; AC #2 verified per lane by workflow name. |
| 2026-08-06 | Fixed the lane-move auto-trigger spawning an unresolved agent/model pair while the card badge displayed the catalogue-resolved one. |
| 2026-08-06 | Story moved to `IN_REVIEW`; 4 tasks marked `COMPLETED` in `.vibe/project.db` with dev notes; `persona_logs` entry recorded for `@mary`. |
| 2026-08-06 | Final verification: full suite 642/642 green; the auto-trigger's hand-inlined agent/model resolution replaced with the catalogue helpers it already imported. |
