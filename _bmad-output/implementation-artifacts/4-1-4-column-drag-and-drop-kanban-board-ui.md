# Story 4.1: 4-Column Drag-and-Drop Kanban Board UI

**Epic:** Epic 4 — Interactive Drag-and-Drop Kanban Board & Velocity Tracking  
**Story Key:** `4-1-4-column-drag-and-drop-kanban-board-ui`  
**Story ID:** `4.1`  
**Status:** `in-progress`  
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
