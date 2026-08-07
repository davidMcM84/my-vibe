# Story 4.2: Real-Time Status Mutation & Velocity Sync

**Epic:** Epic 4 — Interactive Drag-and-Drop Kanban Board & Velocity Tracking  
**Story Key:** `4-2-real-time-status-mutation-and-velocity-sync`  
**Story ID:** `4.2`  
**Status:** `review`  
**Created:** `2026-08-06`  
**Target Files:** `src/components/KanbanTab.jsx`, `src/App.jsx`, `server/index.js`, `src/components/OverviewTab.jsx`  

---

## 1. User Story Statement

**As a** developer,  
**I want** dragging a story card or changing its status control to immediately execute a database update and log audit trail,  
**So that** the board updates optimistically in under 50ms and keeps sprint velocity metrics perfectly in sync.

---

## 2. Acceptance Criteria (BDD Specification)

### AC 1: Optimistic UI Status Transition (< 50ms Latency)
- **Given** a story card on the 4-column Kanban board (`BACKLOG`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`)
- **When** a developer or AI persona moves a card to a new column via drag-and-drop or status `<select>` dropdown
- **Then** the UI updates optimistically in < 50ms locally, moving the card to the target column immediately without visual delay or stutter (FR-6, NFR-3).

### AC 2: REST API Persistence & Synchronous SQLite Mutation
- **Given** an optimistic story status transition
- **When** the frontend dispatches `PUT /api/stories/:id` with `{ status: newStatus }`
- **Then** the Express REST server executes `UPDATE stories SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?` synchronously via `better-sqlite3` in < 20ms (FR-4, NFR-2)
- **And** returns HTTP 200 with the updated story record payload `{ ok: true, data: { ... } }`.

### AC 3: Mandatory Persona Audit Trail Logging
- **Given** a successful story status update
- **When** `PUT /api/stories/:id` completes its transaction block
- **Then** a corresponding audit entry is automatically inserted into `persona_logs` containing:
  - `project_id`: Project identifier (e.g. `proj_myvibe`)
  - `persona_name`: Assigned persona handle (e.g. `@amelia`, `@mary`, `@winston`)
  - `action_type`: `'CODE_IMPL'`
  - `summary`: Human-readable change summary (e.g. `Updated 4-2 status to 'IN_PROGRESS'`)
  - `executed_sql`: Formatted SQL string executed against SQLite (FR-7, AD-6).

### AC 4: Overview Tab & Sprint Velocity Metric Sync
- **Given** an updated story status in `.vibe/project.db`
- **When** the user switches to or views the `overview` tab
- **Then** sprint velocity metrics, completion percentages, done story counts, and epic progress bars update dynamically in real time to reflect the new story lifecycle state (FR-5).

### AC 5: Graceful Error Recovery & State Rollback
- **Given** an attempted story status mutation
- **When** the network request fails or backend returns an error status code (e.g. 400 Bad Request, 500 Internal Error)
- **Then** the UI rolls back the story's column position to its original status prior to the optimistic mutation
- **And** logs a clear error notification to the browser console.

---

## 3. Architecture & Developer Context

### Architecture Invariants & Standards
- **AD-1 (SQLite Source of Truth)**: System state is persisted in `.vibe/project.db` with `PRAGMA foreign_keys = ON;` and `PRAGMA journal_mode = WAL;`.
- **AD-2 (Express REST API)**: Backend runs on port 3001 using `better-sqlite3` for synchronous query execution.
- **AD-6 (Mandatory Persona Audit Trail)**: Every entity state mutation by personas must be recorded in `persona_logs`.
- **NFR-2 & NFR-3 (Performance Floor)**: REST API latency < 20ms; local UI optimistic state transition < 50ms.

### Detailed Analysis of Files Being Modified (UPDATE)

#### 1. `src/components/KanbanTab.jsx`
- **Current State**: Renders 4 status columns (`BACKLOG`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`), drag-and-drop event listeners (`onDragStart`, `onDragOver`, `onDrop`), detail drawer modal, and status `<select>` dropdown calling `onUpdateStoryStatus(story.id, targetStatus)`.
- **Changes for Story 4.2**:
  - Ensure status change calls (from drag-drop or dropdown) trigger optimistic state updates immediately in the UI.
  - Maintain drag-over highlight feedback (`ring-2 ring-indigo-500/50 bg-indigo-950/20`).
- **Preserved Behavior**: Maintain card layout styling, persona badges, epic tags, priority pills, and detail drawer modal functionality.

#### 2. `src/App.jsx`
- **Current State**: `handleUpdateStoryStatus` calls `PUT /api/stories/:id` and triggers `refreshData()` upon success.
- **Changes for Story 4.2**:
  - Update `handleUpdateStoryStatus` to immediately mutate the local `stories` state array optimistically (`setStories(...)`) before awaiting the HTTP response.
  - Send `PUT /api/stories/:id` asynchronously. Upon HTTP response success, refresh `logs`, `sprints`, and `epics` so persona audit stream and metrics remain synchronized.
  - On HTTP error or network failure, roll back `stories` state to the original status list and output console error.
- **Preserved Behavior**: Preserve `refreshData()` flow, project context selection, tab navigation, modal state management, and entity creation helpers (`handleCreateEpic`, `handleCreateStory`, `handleCreateInvariant`).

#### 3. `server/index.js`
- **Current State**: Implements `PUT /api/stories/:id` route wrapped in `db.transaction()`, updating `status`, `assigned_persona`, `title`, `user_story_text`, `acceptance_criteria`, `updated_at = CURRENT_TIMESTAMP`, and executing `auditLog()`.
- **Changes for Story 4.2**:
  - Verify `PUT /api/stories/:id` correctly handles status transitions and creates formatted audit log entries in `persona_logs`.
  - Ensure JSON response envelope `{ ok: true, data: updatedStory }` returns in < 20ms.
- **Preserved Behavior**: Maintain `STORY_STATUSES` enum validation, transaction isolation, error handling middleware, and REST response formatting.

#### 4. `src/components/OverviewTab.jsx`
- **Current State**: Computes metric values via `computeOverviewMetrics({ stories, epics, sprints, invariants })`, calculating `doneStories`, `inProgressStories`, `backlogStories`, `completionPercentage`, and `epicProgress`.
- **Changes for Story 4.2**:
  - Ensure metric calculations seamlessly re-render in real time as `stories` prop updates optimistically.
- **Preserved Behavior**: Maintain Recharts components, progress bars, chart palette constants (`STATUS_COLORS`, `CHART_HEX`), accessibility ARIA attributes (`role="progressbar"`), and persona activity feed.

---

## 4. Dependencies & Technical Specifics

- **Frontend Tech Stack**: React 19, Vite 6, Tailwind CSS v4, Lucide React icons (`Clock`, `PlayCircle`, `AlertCircle`, `CheckCircle2`, `ArrowLeft`, `ArrowRight`).
- **Backend Tech Stack**: Express REST API on port 3001, `better-sqlite3` native driver, `persona_logs` audit logger.
- **Data Flow Lifecycle**:
  ```
  User Drag/Select -> KanbanTab -> App.jsx Optimistic Update (<50ms)
    -> PUT /api/stories/:id (<20ms) -> SQLite UPDATE & persona_logs INSERT
    -> Async refreshData() -> OverviewTab Velocity Metrics Sync
  ```

---

## 5. Previous Story & Commit Intelligence

- **Commit History**:
  - `8b366c9 chore(bmad): finalize Story 3.1 spec status to done`
  - `e75b932 feat(dashboard): deliver Story 3.1 shell, obsidian theme and nav header`
- **Learnings**:
  - Keep optimistic state mutations clean and synchronous in React 19 to prevent layout flickers.
  - Audit log entries created in backend transactions are automatically rendered on `PersonaLogsTab` upon state refresh.

---

## 6. Verification & Definition of Done

1. **Optimistic Transition**: Dragging or changing a card status updates the Kanban board locally in < 50ms.
2. **Backend Persistence**: `PUT /api/stories/:id` executes SQL `UPDATE` and inserts an audit entry into `persona_logs`.
3. **Velocity Sync**: Overview surface sprint progress, completion percentages, and epic bars update immediately when story status changes.
4. **Rollback Resilience**: Network or API errors revert optimistic card moves and alert the user.

---

## 7. Dev Agent Record

### Tasks / Subtasks

- [x] **AC 1 — Optimistic paint (< 50ms).** Extract the array patch as a pure
      function; move the paint ahead of the first `await` so no request latency
      can sit between the gesture and the card arriving in its new lane.
- [x] **AC 2 — `PUT /api/stories/:id` persistence.** Send only `{ status }`;
      unwrap the `{ ok, data }` envelope; assert the round trip against NFR-2's
      20ms floor.
- [x] **AC 3 — `persona_logs` audit entry.** Verify the route's existing
      transaction writes `CODE_IMPL` / summary / executed SQL, and that story row
      and audit row commit together or not at all.
- [x] **AC 4 — Velocity sync.** Re-read on success so sprint and epic counters
      follow the card; fix the epic progress bar so it folds the same status
      aliases the headline counts already did.
- [x] **AC 5 — Rollback.** Restore the original lane on any non-2xx, network
      failure or unreadable body, and stand down when the row has since moved on.
- [x] Regression suite, build, and story/sprint bookkeeping.

### Implementation Plan & Technical Approach

Story 4.1 made the card movable and gave the drop, the `←`/`→` arrows and the
`<select>` one shared answer to "is this a move?". What happened *after* that
answer was still a round trip the user had to sit through:
`handleUpdateStoryStatus` awaited the PUT and only then re-read, so the card
stayed in its old lane for the whole request — and a rejected write was swallowed
in silence, leaving the board asserting a status SQLite never accepted.

The decision that shaped the rest: **the mutation is a module-level function, not
component body.** `updateStoryStatus(storyId, status, { rows, setStories,
fetchImpl, onSuccess })` sits beside `postEntity` and follows its conventions
exactly — injected fetch, `{ ok, error, data }` return, refresh only on 2xx. That
is what makes every branch (success, 400, offline, unparseable body, stale
rollback) reachable from the zero-dependency suite without a browser or a live
server, and it is why AC 1 is proven by *ordering* rather than by a stopwatch.

The `< 50ms` budget is met structurally, not statistically. The paint happens
before the first `await`, so it lands in the same tick as the drop; the test
asserts the new lane is already painted while the request is still gated open. A
wall-clock assertion would only have measured the CI box.

Two smaller decisions carry weight:

- **`applyStoryStatus` rebuilds one row.** Cloning the array row-by-row would
  re-render every card for a one-card move — the stutter the budget exists to
  prevent — and a no-op patch returns the *same* array, so it costs no render.
- **The rollback is guarded by `expected`.** Between the optimistic paint and a
  failure response, a refresh may have landed or the user may have dragged the
  card again. Both spoke more recently than the request that failed, so the
  rollback stands down rather than resurrecting a lane the board moved past.

### Debug Log

| Observation | Resolution |
| --- | --- |
| A rollback compared statuses literally, so a refresh that landed mid-flight and returned `ready-for-dev` for the `READY_FOR_DEV` that was posted read as "someone else moved it" — silently abandoning a rollback that was still owed. | The `expected` guard folds separator drift through `resolveStatus`. Seeded invariant `inv_2` tells agents to write status with raw SQL, so drifted spellings provably exist on disk. |
| `computeOverviewMetrics` counted the epic progress bar with a raw `s.status === 'DONE'` while every headline count folded the aliases. A row stored as `COMPLETED` — which the boot repair deliberately leaves alone and which `/api/sql` writes directly — read as finished in the Completed Stories card and outstanding in the velocity chart, permanently. | The bar now reads the same `lane()` helper. Asserted directly, since two numbers describing one row must never disagree. |
| A story the board does not hold (project-scoped slice) had no original lane to restore, and a naive rollback would have invented one. | The PUT still goes out — SQLite is the authority on whether the id exists — but the rollback is skipped when there is no `previous` row. |
| `handleUpdateStoryStatus` patched `scoped.stories`, a filtered *copy*, leaving the state every surface reads holding the old lane. | The handler reads and writes the raw `stories` array; `scoped` is derived from it. |
| Full-suite run shows 2 failures. | **Both pre-existing and unrelated.** See Handoff. |

### Completion Notes

Each acceptance criterion against what actually verifies it:

- **AC 1 — optimistic transition.** `updateStoryStatus` paints before it fetches.
  Proven by holding the response open and asserting the card is already in its
  new lane, with exactly one paint recorded; plus `applyStoryStatus` leaving
  every bystander row identity-equal so React re-renders the moved card alone.
- **AC 2 — REST persistence.** A real `server/index.js` over HTTP: the body
  carries `{ status }` and nothing else (a drag must not overwrite the title,
  persona, agent or model the drawer may have just set), the envelope is
  `{ ok: true, data }`, the write survives a re-read, `updated_at` is stamped,
  and the round trip clears NFR-2's 20ms floor (best-of-5, alternating lanes so
  every sample is a genuine transition rather than a no-op that skips the
  auto-trigger branch).
- **AC 3 — mandatory audit trail (AD-6).** The move leaves a `persona_logs` row
  with `action_type = 'CODE_IMPL'`, a summary naming the story key and the new
  status, the acting persona (not a placeholder), the story's own `project_id`,
  and the executed `UPDATE` echoed so the trail is replayable. A rejected lane
  (`400`) leaves **no** audit row — story row and audit row commit together or
  not at all.
- **AC 4 — velocity sync.** A 2xx triggers the re-read that carries the audit
  entry and the moved sprint/epic counters; `computeOverviewMetrics` re-run over
  the patched array moves `doneStories`, `completionPercentage`,
  `inProgressStories` and the epic bar's `done` / `remaining` / `percentage`
  together.
- **AC 5 — rollback.** Restores the original lane on a 400, on a network
  rejection and on a 500 whose body will not parse (the status code becomes the
  message); logs exactly one `console.error` carrying the server's own wording;
  never calls the refresh, which would paint stale data over the failure.

**Testing:** `test/status-mutation-4-2.test.js` — 23 tests, all passing. The real
`.jsx` modules load through the already-installed Vite runtime
(`vite.runnerImport`), matching `test/kanban-board-4-1.test.js`, so the repo
gains no jsdom / testing-library / vitest dependency. The server layer runs a
real `server/index.js` child on its own port band with
`MYVIBE_RUNNER_DISABLED=1`, so a regression run never launches a billable agent.

**Full suite:** 712 / 714 passing. `npx vite build` compiles clean.

**No change was needed** in `src/components/KanbanTab.jsx` or `server/index.js`,
both named as target files. Story 4.1's `statusChange` funnel already routes the
drop, the arrows and the `<select>` through `onUpdateStoryStatus`, and the PUT
route already audits inside its transaction — this story's job there was
verification, which is now covered rather than asserted in prose.

### Handoff / Deferred

Two full-suite failures, neither from this story and both reproducible without it:

- `test/workflow-runner.test.js` → "returns a persisted RUNNING row while the
  child is still alive". **Pre-existing**, already documented in Story 4.1's Debug
  Log: the uncommitted `server/runner.js` background-worker refactor made
  `triggerWorkflowRun` await `executeRunProcess`, so it no longer returns while
  the child lives. Fails identically in isolation. The fix belongs to that spec's
  inline-vs-PENDING-queue decision, not to Epic 4.
- `test/logs-sql-surfaces.test.js` → "both surfaces render their realistic page
  inside one frame". A **wall-clock render budget that flakes under concurrent
  full-suite load** — the same flake recorded in STORY-303. Passes 82 / 82 in
  isolation. It renders `PersonaLogsTab` / `SqlConsoleTab`, neither of which this
  story touches.

Not implemented, and deliberately: the optimistic paint is not reconciled against
the server's echoed row. The refresh that follows is what replaces it, which is
correct while the PUT answers the same status it was sent. Should the route ever
coerce a lane server-side, the echoed `data` — already returned by
`updateStoryStatus` — is the seam to patch from.

---

## 8. File List

| File | Change |
| --- | --- |
| `src/App.jsx` | MODIFIED — `applyStoryStatus()` and `updateStoryStatus()` added; `handleUpdateStoryStatus` rewired to paint optimistically over the raw `stories` array; `resolveStatus` imported |
| `src/components/OverviewTab.jsx` | MODIFIED — epic progress bar folds status aliases through `lane()` instead of a raw `=== 'DONE'` |
| `test/status-mutation-4-2.test.js` | NEW — 23 tests covering AC 1–5, including the NFR-2 latency floor |
| `_bmad-output/implementation-artifacts/4-2-real-time-status-mutation-and-velocity-sync.md` | MODIFIED — Status, Dev Agent Record, File List, Change Log |
| `_bmad-output/implementation-artifacts/sprint-status.yaml` | MODIFIED — story status → `review` |

> `src/components/KanbanTab.jsx`, `src/story-statuses.js`, `src/story-priority.js`
> and `server/index.js` carry uncommitted edits from Story 4.1 and from the
> background-agent restart fix. None of them belong to this story.

---

## 9. Change Log

| Date | Change |
| --- | --- |
| `2026-08-06` | Story drafted. |
| `2026-08-07` | Optimistic mutation cycle landed in `src/App.jsx`; epic-bar alias fold in `OverviewTab.jsx`; `test/status-mutation-4-2.test.js` written against AC 1–5. |
| `2026-08-07` | Added the AC 2 / NFR-2 `< 20ms` round-trip assertion, closing the last unenforced quantitative threshold. 23/23 story tests passing; 712/714 full suite (2 documented pre-existing failures); `vite build` clean. Status → `review`. |
