---
name: MyVibe
status: final
sources:
  - {planning_artifacts}/product-brief-myvibe.md
  - {planning_artifacts}/prds/prd-MyVibe-2026-08-03/prd.md
updated: 2026-08-03
---

# MyVibe — Experience Spine

> Single-surface responsive web application for local SQL-backed BMAD vibe-coding. Built with React 19, Tailwind CSS v4, Lucide Icons, and Recharts, connected to a local Express + SQLite engine (`.vibe/project.db`). Paired with `DESIGN.md` (MyVibe Visual Identity).

## Foundation

MyVibe is a single-surface responsive desktop-first web application designed for developer and AI co-creation. It sits directly on top of a local project directory, replacing fragmented Markdown documentation with a centralized SQLite relational database (`.vibe/project.db`) and a single master prompt file (`MYVIBE.md`). `DESIGN.md` governs visual tokens `{colors.primary}`, `{colors.surface}`, `{typography.display}`; this spine governs information architecture, state behavior, microcopy, accessibility, and user journeys.

## Information Architecture

| Surface | Reached from | Purpose |
|---|---|---|
| Header Navigation | Top persistent bar | Project switcher, main tab navigation pills, + New Project button, + New Story button |
| Overview | Nav tab `overview` / Header logo | High-level project metrics: Sprint progress, story velocity, epic status, active invariants, recent agent logs |
| Kanban Board | Nav tab `kanban` | Interactive story status board (`BACKLOG`, `IN_PROGRESS`, `REVIEW`, `DONE`) with one-click status transitions |
| Epics & Stories | Nav tab `epics` | Epics list, epic creation modal, breakdown of stories per epic, story creation modal |
| Workflows | Nav tab `workflows` | BMAD agent workflow runner (@mary, @winston, @amelia, @paige, @sally), prompt template generator |
| Invariants | Nav tab `invariants` | System architecture safety rules & constraints engine with + Add Invariant action |
| Persona Logs | Nav tab `logs` | Real-time audit log stream of agent interactions, SQL mutations, and session histories |
| Master Prompt (`MYVIBE.md`) | Nav tab `prompt` | Live view and copy engine for `MYVIBE.md` containing DDL schema and AI system prompt |
| SQL Console | Nav tab `sql` | Interactive query editor executing raw SQL against `.vibe/project.db` with tabular results |
| New Project Modal | Header "+ New Project" button | Scaffolder modal to initialize a new SQLite database and generate `MYVIBE.md` |

## Voice and Tone

Microcopy guidelines. Direct, concise, technical, and developer-focused.

| Do | Don't |
|---|---|
| "Connected to `.vibe/project.db` (SQLite)" | "Yay! Database connected successfully! 🎉" |
| "Executed SQL: UPDATE stories SET status = 'DONE'..." | "Great job! Task finished!" |
| "3 active invariants enforcing architecture safety" | "You have 3 system rules." |
| "Master prompt copied to clipboard (3,420 chars)" | "Text copied!" |
| "No active sprints found in SQLite database" | "Looks empty here! Add something below." |

## Component Patterns

### 1. Kanban Drag & Status Mutation
- Each story card features interactive status movement controls (`←`, `→` or dropdown selector).
- Changing status sends an immediate `PUT /api/stories/:id` request with `{ status: newStatus }`.
- UI updates optimistically or refreshes SQLite state seamlessly without full page reloads.

### 2. Master Prompt Copy Engine
- Shows live character count and SQL DDL validation status.
- One-click "Copy `MYVIBE.md` to Clipboard" button provides visual confirmation toast ("Copied to Clipboard!").

### 3. SQL Console Query Execution
- Multiline editor with syntax highlights for SQL queries.
- "Run Query" button (`Ctrl + Enter`) executes query via `POST /api/sql/execute`.
- Returns formatted data table with column headers, row counts, and execution time in milliseconds.

### 4. Project Scaffolding Modal
- Modal overlay with backdrop blur.
- Input fields for Project Name and Vision.
- "Initialize Project" button triggers schema creation, inserts initial SQLite records, generates `MYVIBE.md`, and sets current project context.

## State Patterns

- **Loading State**: Dark screen with spinning indigo gradient ring (`.glow-indigo`) and monospace text: `Connecting to .vibe/project.db (SQLite)...`
- **Empty States**: Clean glassmorphism container with muted icon, clear explanation, and primary action button (e.g., "No Epics defined yet. + Create Epic").
- **Error States**: Red border highlight (`{colors.danger}`) on failed SQL execution or API error with full error message displayed in `JetBrains Mono`.

## Interaction Primitives

- **Navigation**: Clickable tab pills with active highlight (`{colors.primary}`) and indigo background glow.
- **Keyboard Shortcuts**:
  - `Ctrl + Enter` / `Cmd + Enter`: Execute query in SQL Console.
  - `Escape`: Close open modal windows (New Project Modal, New Epic Modal).
  - `Tab`: Cycle focus through interactive form controls.

## Accessibility Floor

- **Contrast Floor**: High-contrast white/light text (`#f1f5f9`) on deep slate background (`#090d16`), meeting WCAG AAA standard.
- **Keyboard Navigation**: All interactive elements (tabs, project selector, buttons, form inputs) are fully accessible via keyboard.
- **Focus Indicators**: Visible indigo outline (`ring-2 ring-indigo-500`) on all focused elements.
- **Screen Reader Support**: Semantic HTML tags (`<header>`, `<main>`, `<nav>`, `<footer>`, `<article>`, `<table>`) with descriptive `aria-label` attributes.

## Key User Journeys

### Journey 1: Amelia (Developer) Executes a Story via SQLite State Mutation
1. **Protagonist**: Amelia, Senior Developer implementing Epic 2 (Kanban Feature).
2. **Context**: Amelia opens MyVibe dashboard at `http://localhost:5173`.
3. **Step 1**: Amelia navigates to the **Kanban Board** tab.
4. **Step 2**: She inspects story `STORY-201` ("Implement Drag & Drop Status Update").
5. **Climax Beat**: Amelia clicks "Move to IN_PROGRESS". MyVibe executes an immediate SQLite `UPDATE` statement. The Kanban card shifts into the IN_PROGRESS column, and a log entry is immediately recorded in the **Persona Logs** stream.
6. **Step 3**: Amelia opens the **Master Prompt** tab, copies `MYVIBE.md` into her AI context window, and continues vibe coding with complete relational alignment.

### Journey 2: Mr. McMonigle Scaffolds a New Project
1. **Protagonist**: Mr. McMonigle, Project Lead launching a new local BMAD initiative.
2. **Step 1**: Clicks "+ New Project" in the Header bar.
3. **Step 2**: Fills out Project Name ("VibeAnalytics") and Vision statement in the modal.
4. **Climax Beat**: Clicks "Initialize Project". MyVibe creates `.vibe/project.db`, initializes SQLite DDL schema, generates `MYVIBE.md`, and switches the dashboard view to the new project.
5. **Step 3**: Navigates to **Overview** to see the fresh project dashboard ready for epic definition.
