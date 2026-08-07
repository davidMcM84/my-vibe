# Story 4.1: 4-Column Drag-and-Drop Kanban Board UI

**Epic:** Epic 4 — Interactive Drag-and-Drop Kanban Board & Velocity Tracking  
**Story Key:** `4-1-4-column-drag-and-drop-kanban-board-ui`  
**Story ID:** `4.1`  
**Status:** `done`  
**Created:** `2026-08-06`  
**Target File:** `src/components/KanbanTab.jsx`, `src/App.jsx`  

---

## 1. User Story Statement

**As a** developer or AI agent,  
**I want** an interactive 4-column Kanban board categorized into `BACKLOG`, `IN_PROGRESS`, `IN_REVIEW`, and `DONE` status columns with drag-and-drop and explicit status shift controls,  
**So that** active stories and work items across the sprint can be visually inspected, organized, and moved across lifecycle states effortlessly.

---

## 2. Acceptance Criteria (BDD Specification)

### AC 1: 4-Column Grid & Column Header Anatomy
- **Given** active stories stored in `.vibe/project.db`
- **When** the developer selects the `kanban` tab in the React SPA dashboard
- **Then** the UI renders a 4-column responsive grid corresponding to the four primary lifecycle statuses: `BACKLOG`, `IN_PROGRESS`, `IN_REVIEW`, and `DONE` (FR-6, UX-DR-4).
- **And** each column header displays:
  - An icon corresponding to the column status (`Clock` for BACKLOG, `PlayCircle` for IN_PROGRESS, `AlertCircle` for IN_REVIEW, `CheckCircle2` for DONE).
  - The column title (`Backlog`, `In Progress`, `In Review`, `Completed`).
  - A pill badge displaying the count of stories currently in that column.

### AC 2: Obsidian Glassmorphic Story Card Components
- **Given** stories belonging to the selected project or epic
- **When** rendered within their designated status column
- **Then** each story card is styled as an obsidian glassmorphic panel (`glass-panel p-4 rounded-xl border border-slate-800 hover:border-indigo-500/40`) containing:
  1. **Story Key Badge**: Styled pill with monospace font displaying `story_key` (e.g. `4-1`, `1-2`).
  2. **Epic Tag**: Badge indicating the parent epic title or epic key (e.g., `Epic 4` or `epic_title`).
  3. **Priority Pill**: Color-coded indicator for story priority (e.g., `High`, `Medium`, `Low`).
  4. **Assigned Persona Badge**: Colored persona tag matching the roster (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`).
  5. **Story Title**: Prominent heading text (`text-slate-100 font-medium group-hover:text-indigo-300`).
  6. **User Story Brief**: Italicized muted text snippet quoting `user_story_text`.
  7. **Status Shift Controls**: Both quick movement buttons (`←` left arrow button, `→` right arrow button) and a status `<select>` dropdown.

### AC 3: Native HTML5 Drag-and-Drop Interactivity
- **Given** story cards on the Kanban board
- **When** a user clicks and drags a story card (`draggable={true}`) over a target column container and drops it
- **Then** HTML5 drag events (`onDragStart`, `onDragOver`, `onDrop`) trigger status transition handler `onUpdateStoryStatus(story.id, targetColumnId)`
- **And** visual drop indicators highlight the target column container during drag-over states (`border-indigo-500/60 bg-indigo-950/30`).

### AC 4: Card Click & Full Detail Modal Drawer
- **Given** a story card on the Kanban board
- **When** the user clicks on the card body (excluding controls)
- **Then** a modal drawer opens displaying full story metadata including:
  - Story Key, Title, User Story Text, Acceptance Criteria, Assigned Persona, and current Database Status.
  - A button to close the modal drawer.

---

## 3. Architecture & Developer Context

### Architecture Invariants & Rules
- **AD-1 (SQLite Source of Truth)**: Stories are stored in `.vibe/project.db`.
- **AD-2 (Express REST API)**: API endpoints on port 3001 supply data via `GET /api/stories` with JOINed epic attributes (`epic_key`, `epic_title`, `priority`).
- **AD-5 (React 19 + Tailwind CSS v4)**: SPA components built with React 19, Lucide React icons, and utility classes in `src/index.css`.
- **UX-DR-4 (Obsidian Dark Command Center)**: Dark slate backdrop (`#090d16`), glassmorphic panels, and glowing neon status indicators.

### Files Being Modified (UPDATE)

#### 1. `src/components/KanbanTab.jsx`
- **Current State**: Renders 4 columns with story cards containing title, story key, user story text, assigned persona, dropdown status selector, and detail drawer.
- **Changes for Story 4.1**:
  - Add HTML5 drag-and-drop support (`draggable`, `onDragStart`, `onDragOver`, `onDrop`, `onDragLeave`).
  - Add Epic Tag rendering (`story.epic_title` or `story.epic_key`).
  - Add Priority Pill rendering (`story.priority` or `story.epic_priority`).
  - Add directional status movement buttons (`←` ArrowLeft to move to previous column, `→` ArrowRight to move to next column).
  - Add visual drag-over drop target highlights for column containers.
- **Preserved Behavior**: Maintain existing detail drawer modal, persona badge formatting, and `onUpdateStoryStatus` callback invocation.

#### 2. `src/App.jsx`
- **Current State**: Fetches stories via `/api/stories` and passes them to `KanbanTab`.
- **Changes for Story 4.1**: Ensure stories passed to `KanbanTab` include epic metadata (`epic_key`, `epic_title`, `priority`).
- **Preserved Behavior**: Maintain existing tab navigation and state management.

---

## 4. Dependencies & Technical Specifics

- **Icons (`lucide-react`)**:
  - Column Icons: `Clock`, `PlayCircle`, `AlertCircle`, `CheckCircle2`
  - Movement & Drag Controls: `ArrowLeft`, `ArrowRight`, `GripVertical`, `Plus`
- **CSS / Styling**:
  - Glass panel backdrop: `glass-panel`
  - Dragging state: `opacity-50 scale-95`
  - Column drag hover: `ring-2 ring-indigo-500/50 bg-indigo-950/20`

---

## 5. Previous Story & Commit Intelligence

- **Commit History**:
  - `8b366c9 chore(bmad): finalize Story 3.1 spec status to done`
  - `e75b932 feat(dashboard): deliver Story 3.1 shell, obsidian theme and nav header`
- **Learnings**: Ensure components follow the obsidian theme design tokens defined in `DESIGN.md` and keep state updates fast and responsive without unnecessary re-renders.

---

## 6. Verification & Definition of Done

1. `src/components/KanbanTab.jsx` updated with drag-and-drop, directional shift buttons (`←` / `→`), epic tags, priority pills, and column story counts.
2. `src/App.jsx` verified for seamless story state propagation.
3. Both manual interaction (dragging cards, clicking arrows, changing dropdowns) and detail modal viewing operate flawlessly.

---

## 7. Dev Agent Record

**Persona:** `@sally` (UX Designer) · **Completed:** `2026-08-07`

### Implementation Plan & Technical Approach

The board already rendered one lane per catalogued status and already read the
live agent/model off each row. What was missing was everything that lets a card
be *moved* by something other than the Move-state `<select>`, plus the two facts
the card never stated: which epic it belongs to and how urgent it is.

The decision that shaped the rest: **every control funnels through one pure
function.** The drop, the `←`/`→` arrows and the `<select>` all ask the same
question — "what should this PUT, if anything?" — so `statusChange(current,
target)` answers it once instead of three near-identical guards drifting apart.

That null answer is load-bearing, not tidiness. `PUT /api/stories/:id` reads a
status write as a *transition* and can launch the lane's agent for it, so
dropping a card back on the lane it came from — the commonest miss-drag — must
never reach the API. The same reasoning disables the arrows at the ends of the
lane order rather than clamping them: a clamp would re-post the status the story
already has, which the server could act on.

Lane order is derived from `shared/story-statuses.json` (the same catalogue the
API validates against) rather than a second hand-kept transition table, so
reordering the lanes reorders what the arrows do and a newly catalogued lane is
automatically reachable by them.

### Debug Log

| Observation | Resolution |
| --- | --- |
| The board renders 5 lanes, not the 4 named in the story title — `READY_FOR_DEV` was added to the shared catalogue by STORY-303. | Left as-is. The catalogue is the source of truth (AD-1); hardcoding 4 lanes is the exact bug STORY-303 fixed. AC 1's four statuses are all present. |
| A Tailwind `disabled:` variant on the arrow buttons made an *enabled* button read as disabled to the markup assertions. | Used explicit conditional class strings on the arrows instead of the `disabled:` variant. |
| `dragleave` fires on the column when the pointer crosses onto a child card, flickering the drop highlight. | `handleDragLeave` ignores the event when `currentTarget.contains(relatedTarget)`. |
| Firefox exposes nothing readable from `dataTransfer` during `dragover`, and some browsers hand back `''` on drop. | `draggingId` state is kept as the fallback the drop reads when the payload does not survive the trip. |
| `test/workflow-runner.test.js` → "returns a persisted RUNNING row while the child is still alive" fails. | **Pre-existing, not from this story.** Verified by re-running the suite with this story's `KanbanTab.jsx` change stashed — identical failure. Caused by the uncommitted `server/runner.js` background-worker refactor, in which `triggerWorkflowRun` now `await`s `executeRunProcess` and therefore no longer returns immediately. Out of scope for Epic 4; see Handoff below. |

### Completion Notes

Acceptance criteria, each against what actually verifies it:

- **AC 1 — 4-column grid & header anatomy.** Already satisfied before this story
  and preserved: one lane per catalogued status, each with its icon, title and a
  live count pill. Covered by `test/kanban-columns.test.js` (unchanged, still
  green) and by this story's lane-slicing helper, which locates a lane by header.
- **AC 2 — glassmorphic card anatomy.** Story-key badge, persona badge, title and
  brief were already present; **epic tag** and **priority pill** are new, and the
  status controls are now arrows *and* the dropdown. An orphaned story (the
  `LEFT JOIN` in `GET /api/stories` yields null epic fields) renders `No epic` /
  `Unset` rather than empty badges. A story's own `priority` outranks the
  `epic_priority` it would otherwise inherit.
- **AC 3 — native HTML5 drag-and-drop.** Every card is `draggable`; every column
  declares `data-drop-lane="<id>"` and carries `onDragOver` / `onDragLeave` /
  `onDrop`; the target column highlights with `border-indigo-500/60
  bg-indigo-950/30 ring-2 ring-indigo-500/50` while dragged over, and the lifted
  card dims to `opacity-50 scale-95`.
- **AC 4 — card click & detail drawer.** Pre-existing and deliberately preserved;
  the arrows and the `<select>` call `stopPropagation()` so operating a control
  does not also open the drawer. Covered by `test/story-drawer-304.test.js`
  (unchanged, still green).

Testing: `test/kanban-board-4-1.test.js` — 21 tests, all passing. It renders the
real `.jsx` through the already-installed Vite runtime (`vite.runnerImport`) plus
`react-dom/server`, matching the harness `test/kanban-columns.test.js` uses, so
the repo gains no jsdom / testing-library / vitest dependency. Because
`renderToStaticMarkup` drops event handlers, *behaviour* is asserted through the
pure functions (`statusChange`, `adjacentStatus`, `resolvePriority`) and *wiring*
through the attributes that do render (`draggable`, `data-drop-lane`,
`aria-label`, `disabled`).

Full suite: **690 / 691 passing**. The single failure is the pre-existing
`workflow-runner.js` one documented in the Debug Log — unrelated to this story
and reproducible without it. `npx vite build` compiles clean.

`src/App.jsx` needed **no change**: it passes whole story rows through
`scopeDashboardData`, which filters by project without projecting columns away,
so `epic_key` / `epic_title` / `epic_priority` already reach the board.

### Handoff / Deferred

- **Not fixed here (out of scope):** the `server/runner.js` regression above. The
  fix touches the in-flight background-worker design — whether runs execute
  inline or via the new `processPendingRuns` PENDING queue — which is a decision
  belonging to that spec, not to Epic 4. Flagged rather than patched so the
  other change's intent is not silently overwritten.
- Keyboard-initiated *drag* (as opposed to the arrow buttons) is not implemented.
  The arrows are the accessible equivalent and are individually labelled, so the
  board is fully operable without a pointer.

---

## 8. File List

| File | Change |
| --- | --- |
| `src/components/KanbanTab.jsx` | MODIFIED — drag source + drop targets, epic tag, priority pill, `←`/`→` move buttons, shared `moveStory` guard |
| `src/story-statuses.js` | MODIFIED — added `adjacentStatus()` and `statusChange()` |
| `src/story-priority.js` | NEW — `resolvePriority()` / `resolveStoryPriority()` P-level → pill vocabulary |
| `server/index.js` | MODIFIED — `GET /api/stories` now projects `e.priority AS epic_priority` |
| `test/kanban-board-4-1.test.js` | NEW — 21 tests covering AC 1–3 and the API projection |
| `_bmad-output/implementation-artifacts/4-1-4-column-drag-and-drop-kanban-board-ui.md` | MODIFIED — Status, Dev Agent Record, File List, Change Log |
| `_bmad-output/implementation-artifacts/sprint-status.yaml` | MODIFIED — story status → `review` |

> `server/index.js` also carries unrelated uncommitted edits from the
> background-agent restart fix. Only the `epic_priority` projection in
> `GET /api/stories` belongs to this story.

---

## 9. Change Log

| Date | Change |
| --- | --- |
| `2026-08-06` | Story drafted; RED phase — `test/kanban-board-4-1.test.js`, `src/story-priority.js`, `statusChange`/`adjacentStatus`, and the `epic_priority` projection landed. 8 card-rendering tests failing by design. |
| `2026-08-07` | GREEN phase — `KanbanTab.jsx` reworked into a drag-and-drop board with epic tags, priority pills and directional move controls. 21/21 story tests passing; 690/691 full suite; build clean. Status → `review`. |
