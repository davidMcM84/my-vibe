---
source_spec: project DB `.vibe/project.db` — `stories.story_key = 'STORY-708'` (`story_78cdcc33`, epic_d2c5dd85 / sprint_01)
assigned_persona: amelia
assigned_agent: claude-code
assigned_model: claude-opus-5
baseline_commit: cc461de7bac786693dbf01b2a4007435ce3958f6
---

# STORY-708: STORY 8.2 - Kanban Notification Icons

Status: review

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

- [x] Task 1: Backend data model — project each story's background-run state onto the rows the board reads (AC: #1, #2, #3)
  - [x] Subtask 1.1: Add `shared/run-statuses.json` declaring the `workflow_runs.status` vocabulary, which members are *active* (an agent is running) and which indicator each maps to.
  - [x] Subtask 1.2: Add `server/run-status.js` — the CJS half — with catalogue validation matching `server/story-statuses.js`.
  - [x] Subtask 1.3: Project `latest_run_id`, `latest_run_status`, `latest_run_workflow`, `latest_run_at` and `active_run_count` from `GET /api/stories`, so the first paint of the board already carries the dot.
  - [x] Subtask 1.4: Add `GET /api/story-run-activity` — the same five columns, without the story payload — as the cheap endpoint the board polls.
- [x] Task 2: Indicator vocabulary and the dot on the card (AC: #1, #2, #3)
  - [x] Subtask 2.1: Add `src/run-indicator.js` — the ESM half — exporting `resolveRunIndicator`, `indexRunActivity` and `mergeRunActivity`.
  - [x] Subtask 2.2: Render the dot in the `KanbanTab` card header with a `data-run-state`, an `aria-label` and a `title` naming the run it reflects.
  - [x] Subtask 2.3: Add the `.run-dot` / `@keyframes run-dot-pulse` glow to `src/index.css`, with the at-rest glow visible so the reduced-motion opt-out does not erase it.
- [x] Task 3: Keep the dot live while an agent is running (AC: #1, #2, #3)
  - [x] Subtask 3.1: Poll `/api/story-run-activity` from `KanbanTab` and merge the answer over the projected columns.
  - [x] Subtask 3.2: Add the `initialRunActivity` render seam, matching `initialSelectedStoryId`, so the dot is assertable outside a browser.
  - [x] Subtask 3.3: Fold the run the drawer just launched, and the SSE status that ends it, into the same activity map so the card repaints without waiting for the next poll.
- [x] Task 4: Test coverage and the mandatory persona audit trail (AC: #1, #2, #3)
  - [x] Subtask 4.1: Unit tests for `resolveRunIndicator` / `indexRunActivity` / `mergeRunActivity`.
  - [x] Subtask 4.2: Integration tests — `GET /api/stories` and `GET /api/story-run-activity` carry the run state for RUNNING / COMPLETED / FAILED rows.
  - [x] Subtask 4.3: Render tests — the card wears a glowing dot for a running story, green for a completed one, red for a failed one, and no dot for a story that has never run.
  - [x] Subtask 4.4: Write the `@amelia` `persona_logs` entry and set `stories.status` for STORY-708 in `.vibe/project.db`.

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

- `test/kanban-run-indicator-708.test.js` — 38 tests, all passing.
- Full suite: `node --test test/*.test.js` — 788/790 across 139 suites. Both failures are environmental, reproduce without this story's changes, and pass in isolation:
  - `logs-sql-surfaces.test.js` "the maximum page a caller can request stays bounded" — a wall-clock render budget (500 rows, 150ms ceiling) that measures 260ms only when 139 suites contend for the CPU. That file passes 82/82 on its own and touches nothing this story changed. Earlier runs missed a different budget in the same file ("both surfaces render their realistic page inside one frame", 16ms); which of the two trips is down to scheduling, so treat any wall-clock assertion in that file as unreliable under a full-suite run rather than as a regression signal.
  - `workflow-runner.test.js` "returns a persisted RUNNING row while the child is still alive" — fails when the suite is run *from inside a background agent*: `server/runner.js` exports `MYVIBE_RUNNER_DISABLED=1` to its children, and that flag makes `finalizeRun` write CANCELLED instead of RUNNING. Verified: `env -u MYVIBE_RUNNER_DISABLED node --test test/workflow-runner.test.js` passes 48/48. Nothing in this story is involved.

### Completion Notes

The dot the story asks for is derived from `workflow_runs`, never from client-held state, so it says what the database says.

- **The run vocabulary is now shared.** `shared/run-statuses.json` declares the five statuses `server/runner.js` writes, which two mean an agent is still working, and the indicator each paints. `server/run-status.js` (CJS) and `src/run-indicator.js` (ESM) are its two readers; `server/runner.js` already derives `TERMINAL_STATUSES` from it, and the drawer's SSE handler now closes on `isTerminalRunStatus` instead of a hardcoded `['COMPLETED', 'FAILED', 'CANCELLED']`.
- **Active beats latest.** `RUN_ACTIVITY_SQL` is one windowed pass over `workflow_runs` returning both the newest run *and* how many of a story's runs are still live. A story with an older RUNNING run under a newer COMPLETED one still glows — asserted directly, because pressing Run twice makes that ordinary rather than exotic.
- **Two reads, one projection.** `GET /api/stories` LEFT JOINs the activity so the first paint already carries the dot; `GET /api/story-run-activity` answers the same five columns without the story payload as the poll. Stories that have never run are absent from the activity read and project `active_run_count = 0`, which resolves to `idle` and draws nothing.
- **The dot itself** sits in the card header with `data-run-state`, an `aria-label` and a `title` naming the story and the workflow, so it is not colour-only. Running is indigo and wears `run-dot-glow`; completed is emerald, failed is red, cancelled is slate, and an uncatalogued status is amber rather than a crash.
- **Kept live** by a poll that runs at 3s while anything is active and backs off to 15s when nothing is, scoped to the board's project through the same COALESCE the API uses. The run the drawer just launched, and the SSE `status` that ends it, are folded into the same activity map so the card repaints on the press rather than on the next tick; the SSE fold decrements the active count rather than zeroing it, so a second agent on the same story does not lose its glow.

One fix outside the story's own files was needed to make an acceptance test honest: `readQueryParam` rejected `?project_id=a&project_id=b` but not `?project_id[]=x`. The installed Express is 5.2.1 (the lockfile has drifted from `package.json`'s `^4.21.2`), and Express 5 parses the bracketed form as a *separate key* — so it slipped past the array guard and a request trying to narrow an answer silently got the unscoped whole-table one. The helper now matches the bracketed name too, which closes the same hole on `/api/stories`, `/api/epics`, `/api/sprints`, `/api/invariants` and `/api/persona-logs`.

`.vibe/project.db` was updated in one transaction: `stories.status` for STORY-708 set to `IN_REVIEW`, plus the `@amelia` `CODE_IMPL` entry in `persona_logs` carrying the SQL it ran. The write was made directly rather than through `PUT /api/stories/:id`, which reads a status change as a transition and would have launched another agent.

### Change Log

| Date | Change |
| --- | --- |
| 2026-08-07 | Run vocabulary (`shared/run-statuses.json`, `server/run-status.js`, `src/run-indicator.js`), run-state projection on `GET /api/stories`, new `GET /api/story-run-activity`, the glowing/green/red dot on the Kanban card, and its poll. 38 tests added. |
| 2026-08-07 | Closed the bracketed-query-parameter hole in `readQueryParam` that Express 5 opened on every project-scoped read. |
| 2026-08-07 | STORY-708 set to `IN_REVIEW` in `.vibe/project.db` with the `@amelia` persona log. |

## File List

- `shared/run-statuses.json` (new) — the run status and indicator catalogue.
- `server/run-status.js` (new) — CJS reader, catalogue validation, `RUN_ACTIVITY_SQL`.
- `server/index.js` (modified) — run-state projection on `GET /api/stories`, new `GET /api/story-run-activity`, bracketed-key guard in `readQueryParam`.
- `server/runner.js` (modified) — `TERMINAL_STATUSES` derived from the catalogue.
- `src/run-indicator.js` (new) — ESM reader; `resolveRunIndicator`, `indexRunActivity`, `mergeRunActivity`, `isTerminalRunStatus`.
- `src/components/KanbanTab.jsx` (modified) — the dot, the activity poll, the `initialRunActivity` seam, and the launch/SSE folds.
- `src/index.css` (modified) — `.run-dot-glow` and `@keyframes run-dot-pulse`, with an at-rest glow that survives reduced motion.
- `test/kanban-run-indicator-708.test.js` (new) — 38 tests across the vocabulary, the resolver, the two API reads and the rendered card.
- `_bmad-output/implementation-artifacts/story-708-kanban-notification-icons.md` (modified) — this file.
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (modified) — STORY-708 moved to `review`.
- `MYVIBE.md` (modified) — regenerated from the live schema as a side effect of the `.vibe/project.db` write; the live-metrics rows move by one story and one persona-log entry. Not hand-edited.
