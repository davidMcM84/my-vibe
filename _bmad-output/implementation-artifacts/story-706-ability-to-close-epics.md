---
source_spec: project DB `.vibe/project.db` — `stories.story_key = 'STORY-706'` (`story_8e885efb`, epic_d2c5dd85 / sprint_01)
assigned_persona: amelia
assigned_agent: claude-code
assigned_model: claude-opus-5
baseline_commit: cc461de7bac786693dbf01b2a4007435ce3958f6
---

# STORY-706: STORY 8.1 - Ability to Close Epics

Status: review

## Story

As a project manager,
I want the ability to close out epics after all stories have been completed in that epic,
so that when the Epic is closed out, I no longer see any stories relating to the Epic on the Kanban.

> This story lives in the project database (`.vibe/project.db`), with its metadata, user story, acceptance criteria, and task list synchronized across SQLite and the BMAD master prompt bridge (`MYVIBE.md`).

## Acceptance Criteria

1. **Close Epic control**: Pressing the "Close Epic" button on an epic card in the "Epics & Requirements Management" surface sets that epic's `status` to `COMPLETE` in `.vibe/project.db`.
2. **Kanban filters active epics only**: The Kanban board renders only stories whose parent epic is active; stories belonging to a closed (`COMPLETE`) epic are not rendered in any column.

## Tasks / Subtasks

- [x] Task 1: Introduce a shared epic-status vocabulary so the closed literal is written once (AC: #1, #2)
  - [x] Subtask 1.1: Add `shared/epic-statuses.json` declaring the canonical closed status (`COMPLETE`) and the legacy spelling (`COMPLETED`) that already existed in the master-prompt resolver.
  - [x] Subtask 1.2: Add `server/epic-status.js` — the CJS half — with catalogue validation matching `server/story-statuses.js`.
  - [x] Subtask 1.3: Add `src/epic-status.js` — the ESM half — exporting `isEpicClosed`, `isEpicActive`, `activeEpicStories` and `epicClosure`.
- [x] Task 2: Server projects the parent epic's status and stops calling a closed epic active (AC: #1, #2)
  - [x] Subtask 2.1: Project `e.status as epic_status` from `GET /api/stories` so the board can filter without a second round trip.
  - [x] Subtask 2.2: Replace the hardcoded `status != 'COMPLETED'` in the `/api/skills/:skillName/prompt` active-epics query with the shared closed set, so a `COMPLETE` epic is excluded there too.
- [x] Task 3: "Close Epic" button on the epic card in `EpicsTab` (AC: #1)
  - [x] Subtask 3.1: Add the `epicClosure` guard — an epic with unfinished stories, or one already closed, offers no live button.
  - [x] Subtask 3.2: Render the button with `data-action="close-epic"`, an `aria-label` naming the epic, and a `title` explaining any disabled state.
  - [x] Subtask 3.3: Render the epic's own status badge so the `COMPLETE` transition is visible on the surface that caused it.
- [x] Task 4: Wire the mutation and the board filter in `App.jsx` (AC: #1, #2)
  - [x] Subtask 4.1: Export `closeEpic()` — `PUT /api/epics/:id` with `{ status: 'COMPLETE' }`, refreshing only on a 2xx.
  - [x] Subtask 4.2: Pass `onCloseEpic` to `EpicsTab`.
  - [x] Subtask 4.3: Hand `KanbanTab` `activeEpicStories(scoped.stories)` instead of the raw scoped array.
- [x] Task 5: Test coverage for the vocabulary, the projection, the guard, the mutation and the board (AC: #1, #2)
  - [x] Subtask 5.1: Unit tests for `isEpicClosed` / `activeEpicStories` / `epicClosure`.
  - [x] Subtask 5.2: Integration test — `PUT /api/epics/:id` stores `COMPLETE` and `GET /api/stories` projects `epic_status`.
  - [x] Subtask 5.3: Render tests — the button on `EpicsTab`, and `App` on the kanban tab dropping a closed epic's stories.

## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-1 / inv_1**: `.vibe/project.db` is the single source of truth. Closing an epic is a SQL `UPDATE` through the existing REST route, never a client-only flag.
- **AD-2**: `PUT /api/epics/:id` already answers the `{ ok, data }` envelope and already accepts `status`; no new route was required.
- **AD-6 / inv_2**: the existing `PUT /api/epics/:id` transaction writes the `persona_logs` audit row for the status change, so closing an epic is audited for free.

### Decisions worth flagging

- **`COMPLETE`, not `DONE`.** The acceptance criterion names `COMPLETE` literally. `epics.status` has no catalogued vocabulary (unlike `stories.status`), and `DONE` is already in use on `epic_03`. Treating `DONE` as closed would have silently removed that epic's in-flight stories (including `3-3-...`, still `ready-for-dev`) from the board — a behaviour change the AC did not ask for. The closed set is therefore exactly `{COMPLETE, COMPLETED}`; `COMPLETED` is included only because `/api/skills/:skillName/prompt` already treated it as closed.
- **Guard on the button, not on the API.** The user story says the PM closes an epic *after all stories have been completed*, so the button is disabled (with an explanatory `title`) while the epic still holds unfinished stories. The guard is client-side only: `PUT /api/epics/:id` stays permissive, because the SQL console and the workflow engine legitimately set any status.
- **Orphans stay visible.** `GET /api/stories` LEFT JOINs epics, so a story whose epic was deleted arrives with `epic_status` null. `isEpicActive(null)` is true, so those cards keep rendering — the board has always deliberately surfaced them rather than dropping them.

### Code Map

- `shared/epic-statuses.json` — the closed-status vocabulary, read natively by both halves.
- `server/epic-status.js` — CJS reader + catalogue validation.
- `src/epic-status.js` — ESM reader + the board/surface helpers.
- `server/index.js` — `GET /api/stories` projection; `/api/skills/:skillName/prompt` active-epic filter.
- `src/components/EpicsTab.jsx` — the epic card, its status badge and the Close Epic button.
- `src/App.jsx` — `closeEpic()`, `handleCloseEpic`, and the `activeEpicStories` filter feeding `KanbanTab`.

## Dev Agent Record

### Agent Model Assigned

- Claude Code (`claude-opus-5`)
- Persona: `@amelia`

### Implementation Plan

Red-green-refactor, one task at a time, driven from `test/epic-close-706.test.js`:

1. The vocabulary first, because both the server projection and the board filter read it.
2. The server projection second — without `epic_status` on the row the board has nothing to filter on.
3. The surface third (button + guard), then the owner (mutation + filter), because `EpicsTab` is prop-driven and `App` supplies the props.

### Debug Log

- The first red run failed on `ERR_MODULE_NOT_FOUND` for `src/epic-status.js`, `server/epic-status.js` and the missing `epic_status` projection — the intended failures for tasks 1 and 2.
- `test/epic-close-706.test.js` spawns the real server in a temp cwd with `MYVIBE_RUNNER_DISABLED=1`, matching `test/kanban-board-4-1.test.js`; a status write otherwise launches a real agent CLI.
- **Tasks 3 and 4 were found checked `[x]` but never implemented.** A re-run of this workflow against the repo showed `src/components/EpicsTab.jsx` unmodified in git and neither `closeEpic` nor `activeEpicStories` present in `src/App.jsx`; the suite was red on 13 assertions (`closeEpic is not a function`, `AC #2: the closed epic's card must not render`, lane counter `2 !== 1`). Tasks 1, 2 and 5 were genuine — the vocabulary, the server projection and the whole test file existed and passed. The two surface tasks were then implemented for real against the already-red tests, which is what turned the file green.
- The first green attempt tripped `test/epics-invariants-ui.test.js`: the disabled button's `text-slate-500` is 4.08:1 on obsidian and these surfaces hold a WCAG AAA floor. Dropped to `text-slate-400`.
- The close button's className deliberately avoids Tailwind's `disabled:` variants. `disabled:cursor-not-allowed` inside a class list is indistinguishable from the real `disabled` attribute to anything reading the rendered tag — including this story's own `buttons()` markup helper, which would then report every button as disabled.

### Completion Notes

- **AC #1 satisfied.** `EpicsTab` renders a `data-action="close-epic"` button per epic card. It calls `onCloseEpic(epicId)`, which `App.closeEpic` turns into `PUT /api/epics/:id` with `{ status: 'COMPLETE' }`; the existing route writes the row and its `persona_logs` audit entry in one transaction, and the dashboard re-reads only on a 2xx. Verified end to end against a live server: the stored `status` is `COMPLETE`.
- **AC #2 satisfied.** `GET /api/stories` now projects `e.status as epic_status`, and `App` hands `KanbanTab` `activeEpicStories(scoped.stories)`. Verified by rendering the real `App` on the kanban tab with two stories: the one under a `COMPLETE` epic is absent from the markup, the one under a `BACKLOG` epic is present, and the lane counters agree.
- The button is disabled while the epic still holds unfinished stories, and again once the epic is closed; both states carry a `title` naming the reason.
- `/api/skills/:skillName/prompt` no longer counts a `COMPLETE` epic among `[Active Epics]`.
- **No live data changes behaviour today.** None of the 13 epics in `.vibe/project.db` is `COMPLETE` (they are `IN_PROGRESS`, `BACKLOG`, and `EPIC-3` is `DONE`, which is deliberately *not* closed). So the board renders exactly what it rendered before this story; the filter only starts removing cards once a PM presses the button.
- 29 assertions in `test/epic-close-706.test.js`, all passing.
- Full suite: 752 tests, 751 pass / 1 fail. The one failure is unrelated to this story:
  - `workflow-runner.test.js` → "returns a persisted RUNNING row while the child is still alive". Verified pre-existing: it fails identically with `src/App.jsx` and `src/components/EpicsTab.jsx` stashed. It belongs to the in-flight `server/runner.js` work, which this story does not touch.
  - Intermittently, `logs-sql-surfaces.test.js` → "both surfaces render their realistic page inside one frame" also trips. It is a wall-clock render budget over `PersonaLogsTab` / `SqlConsoleTab`, neither of which this story touches, and it passes standalone (whole file 82/82 in 129ms) and on a repeat full run — it only trips under the CPU contention of 31 test files running concurrently.
- Every suite that renders `App.jsx` or `EpicsTab.jsx` — epic-close-706, epics-invariants-ui, status-mutation-4-2, kanban-board-4-1, project-filter, dashboard-shell, overview-tab, logs-sql-surfaces — passes together: 352 / 352.

### Change Log

| Date | Change |
| --- | --- |
| 2026-08-07 | Implemented STORY-706 (Ability to Close Epics): added the `shared/epic-statuses.json` vocabulary with its CJS/ESM readers, projected `epic_status` from `GET /api/stories`, aligned the master-prompt active-epic query, and added `test/epic-close-706.test.js`. Story status set to `IN_REVIEW` in SQLite and `review` in `sprint-status.yaml`. |
| 2026-08-07 | Completed tasks 3 and 4, which the entry above had marked done without implementing. Added the Close Epic button, its `epicClosure` guard and the epic status badge to `src/components/EpicsTab.jsx`; exported `closeEpic()` and added `handleCloseEpic` in `src/App.jsx`; handed `KanbanTab` `activeEpicStories(scoped.stories)`. This took `test/epic-close-706.test.js` from 13 failures to 29 / 29. |

## File List

- `shared/epic-statuses.json` (new)
- `server/epic-status.js` (new)
- `src/epic-status.js` (new)
- `server/index.js` (modified)
- `src/App.jsx` (modified)
- `src/components/EpicsTab.jsx` (modified)
- `test/epic-close-706.test.js` (new)
- `_bmad-output/implementation-artifacts/story-706-ability-to-close-epics.md` (new)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (modified — `epic-4940` and `story-706-ability-to-close-epics: review` added; neither the story nor its parent epic had been tracked there before, unlike its peers `story-702` and `story-705`)
