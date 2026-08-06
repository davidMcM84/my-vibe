# Story 4.2: Real-Time Status Mutation & Velocity Sync

**Epic:** Epic 4 — Interactive Drag-and-Drop Kanban Board & Velocity Tracking  
**Story Key:** `4-2-real-time-status-mutation-and-velocity-sync`  
**Story ID:** `4.2`  
**Status:** `in-progress`  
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
