---
source_spec: project DB `.vibe/project.db` — `stories.story_key = 'STORY-708'` (`story_78cdcc33`, epic_d2c5dd85 / sprint_01)
assigned_persona: amelia
assigned_agent: claude-code
assigned_model: claude-opus-5
baseline_commit: cc461de7bac786693dbf01b2a4007435ce3958f6
---

# STORY-708: STORY 8.2 - Kanban Notification Icons

Status: in-progress

## Story

As a PM,
I want the ability to see if a story is currently running in an agent,
so that a dot is glowing for stories that currently have a background agent running.

> This story lives in the project database (`.vibe/project.db`). The `/bmad-create-story` run that produced it (`run_71459201`) persisted the spec and its task breakdown to SQLite only — no artifact file was written — so this file is the workflow's bookkeeping surface and mirrors the DB row rather than replacing it.

## Acceptance Criteria

1. **Glowing dot while an agent is running**: when a background agent is running for a story, that story's Kanban card carries a glowing dot.
2. **Green on completed runs**: the dot is green once the story's most recent run has completed.
3. **Red on failed runs**: the dot is red once the story's most recent run has failed.

## Tasks / Subtasks

- [ ] Task 1: Backend data model — project each story's background-run state onto the rows the board reads (AC: #1, #2, #3)
  - [ ] Subtask 1.1: Add `shared/run-statuses.json` declaring the `workflow_runs.status` vocabulary, which members are *active* (an agent is running) and which indicator each maps to.
  - [ ] Subtask 1.2: Add `server/run-status.js` — the CJS half — with catalogue validation matching `server/story-statuses.js`.
  - [ ] Subtask 1.3: Project `latest_run_id`, `latest_run_status`, `latest_run_workflow`, `latest_run_at` and `active_run_count` from `GET /api/stories`, so the first paint of the board already carries the dot.
  - [ ] Subtask 1.4: Add `GET /api/story-run-activity` — the same five columns, without the story payload — as the cheap endpoint the board polls.
- [ ] Task 2: Indicator vocabulary and the dot on the card (AC: #1, #2, #3)
  - [ ] Subtask 2.1: Add `src/run-indicator.js` — the ESM half — exporting `resolveRunIndicator`, `indexRunActivity` and `mergeRunActivity`.
  - [ ] Subtask 2.2: Render the dot in the `KanbanTab` card header with a `data-run-state`, an `aria-label` and a `title` naming the run it reflects.
  - [ ] Subtask 2.3: Add the `.run-dot` / `@keyframes run-dot-pulse` glow to `src/index.css`, with the at-rest glow visible so the reduced-motion opt-out does not erase it.
- [ ] Task 3: Keep the dot live while an agent is running (AC: #1, #2, #3)
  - [ ] Subtask 3.1: Poll `/api/story-run-activity` from `KanbanTab` and merge the answer over the projected columns.
  - [ ] Subtask 3.2: Add the `initialRunActivity` render seam, matching `initialSelectedStoryId`, so the dot is assertable outside a browser.
  - [ ] Subtask 3.3: Fold the run the drawer just launched, and the SSE status that ends it, into the same activity map so the card repaints without waiting for the next poll.
- [ ] Task 4: Test coverage and the mandatory persona audit trail (AC: #1, #2, #3)
  - [ ] Subtask 4.1: Unit tests for `resolveRunIndicator` / `indexRunActivity` / `mergeRunActivity`.
  - [ ] Subtask 4.2: Integration tests — `GET /api/stories` and `GET /api/story-run-activity` carry the run state for RUNNING / COMPLETED / FAILED rows.
  - [ ] Subtask 4.3: Render tests — the card wears a glowing dot for a running story, green for a completed one, red for a failed one, and no dot for a story that has never run.
  - [ ] Subtask 4.4: Write the `@amelia` `persona_logs` entry and set `stories.status` for STORY-708 in `.vibe/project.db`.

## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-1 / inv_1**: `.vibe/project.db` stays the single source of truth. The dot is derived from `workflow_runs` rows, never from client-held state.
- **AD-2**: every new read answers the standard `{ ok, data }` envelope through the existing `sendOk` / `sendErr` helpers.
- **inv_2**: the story and task state changes this workflow makes are written with SQL `UPDATE`/`INSERT` against `.vibe/project.db`, and summarised into `persona_logs` for `@amelia`.

### Decisions worth flagging

- **The vocabulary is shared, not restated.** `workflow_runs.status` is written in four places in `server/runner.js` (`RUNNING` on insert, `PENDING` from the queue, `COMPLETED`/`FAILED`/`CANCELLED` from `finalizeRun`) and read as three hardcoded literals in `KanbanTab`. `shared/run-statuses.json` is what stops the board's dot and the runner's writes drifting the way `stories.status` did before STORY-303.
- **`CANCELLED` gets its own skin.** The AC names three states, but `finalizeRun` writes a fourth: every run under `MYVIBE_RUNNER_DISABLED=1`, and every timeout kill, lands `CANCELLED`. Painting it green would claim a run succeeded that never started, and red would report a failure that never happened, so it is a distinct slate dot labelled "Cancelled".
- **Active beats latest.** A story shows the glowing dot whenever *any* of its runs is `RUNNING` or `PENDING`, not merely when the newest one is. `POST /api/stories/:id/run-workflow` can be pressed twice, and the worker promotes `PENDING` rows out of order, so ordering by `created_at` alone could hide a live agent behind a run that finished after it started.
- **No dot at all for a story that has never run.** `active_run_count = 0` and `latest_run_status = NULL` resolve to an `idle` indicator that renders nothing. A permanently grey dot on every backlog card would make the three states the AC asks for harder to spot, not easier.
- **Polling, not SSE, for the board.** `/api/workflow-runs/:id/stream` is per-run and the drawer already owns it; the board needs all stories at once. `GET /api/story-run-activity` is a single indexed read of five columns, polled only while the tab is mounted, and the poll interval backs off to idle when nothing is active.

### Project Structure Notes

- `shared/run-statuses.json` joins `shared/story-statuses.json` and `shared/epic-statuses.json` as a catalogue both halves read.
- `server/run-status.js` mirrors `server/epic-status.js`: CJS, validated at require time, no database access.
- `src/run-indicator.js` mirrors `src/story-priority.js`: pure, ESM, presentational mapping only.

### Testing Standards

- `node --test test/*.test.js`; no jsdom / testing-library in the repo and none may be added.
- Components are rendered through `vite.runnerImport` + `react-dom/server`, as `test/kanban-board-4-1.test.js` does.
- Server assertions spawn the real `server/index.js` in a temp cwd with `MYVIBE_RUNNER_DISABLED=1`, so a status write never launches a billable agent.

## Dev Agent Record

### Implementation Plan

Red-green-refactor, one task at a time, driven from `test/kanban-run-indicator-708.test.js`:

1. The vocabulary and the projection first — the dot has nothing to read without them.
2. The resolver and the dot second, because the card is what the AC is written about.
3. The polling last, since it only keeps a working dot current.

### Debug Log

### Completion Notes

### Change Log

| Date | Change |
| --- | --- |

## File List
