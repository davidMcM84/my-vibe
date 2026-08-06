# Epic 3 Context: Interactive Visual Dashboard Shell & Workflow Surfaces

<!-- Generated from planning artifacts. Regenerate with compile-epic-context if planning docs change. -->

## Goal

Epic 3 builds the developer-facing visual layer of MyVibe: a single-page React dashboard that turns the local SQLite project database into an observable, manageable surface. It delivers the application shell (obsidian dark theme, glassmorphic panels, persistent navigation header) plus the non-Kanban working surfaces — project/sprint metrics overview, epics and stories management, architecture invariants, BMAD persona workflow runner, master prompt inspector, persona audit log inspector, interactive SQL console, and the new-project scaffolding modal. This matters because it is the only way a developer gets real-time visibility into what AI agents are doing to project state without reading raw files or terminal logs; it converts the audit trail and entity APIs from Epic 2 into something a human can actually monitor and act on.

## Stories

- Story 3.1: React 19 Dashboard Shell, Obsidian Dark Theme & Navigation Header
- Story 3.2: Project & Sprint Metrics Overview Surface
- Story 3.3: Epics, Stories & Invariants Management Surfaces
- Story 3.4: BMAD Workflows Runner & Master Prompt Inspector Surfaces
- Story 3.5: Real-Time Persona Log Inspector & Interactive SQL Console Surfaces
- Story 3.6: Project Scaffolding Modal Surface

## Requirements & Constraints

- The dashboard is a single-page application served on port 3000; all data comes from the local REST API on port 3001. There is no direct filesystem or database access from the client.
- UI state stays fresh via fast local HTTP polling at sub-500ms intervals. WebSocket/real-time subscriptions are explicitly out of scope for v1 — do not introduce them.
- Metric visualizations (sprint progress, velocity, epic breakdowns) must be rendered with the project's charting library rather than hand-rolled SVG or canvas.
- Accessibility floor is non-negotiable: WCAG AAA text/background contrast, full keyboard operability for every interactive element (tabs, project selector, buttons, form inputs, modals), visible focus rings on all focused elements, and semantic HTML landmarks with descriptive ARIA labels.
- Persona log filtering must narrow the stream strictly to the selected persona's actions, and must surface the exact SQL each agent executed alongside timestamps and summaries.
- The SQL console executes arbitrary user SQL through the backend execute endpoint and must display column headers, row data, row count, and execution duration in milliseconds. SQL errors must render as readable error output, never crash the surface.
- The master prompt surface must show live file content with a character count and schema-validation indicator, and offer one-click clipboard copy with visible confirmation.
- v1 supports a single active project workspace; a multi-project unified dashboard view is out of scope even though a project switcher exists in the header.

## Technical Decisions

- Stack is fixed: React 19 SPA bundled by Vite, styled with Tailwind CSS v4, charts via Recharts, icons via Lucide React. Avoid introducing global state management libraries — component-local state plus polling is the intended pattern.
- One component file per navigation surface, living under the components directory, named in PascalCase matching its tab (overview, kanban, epics, invariants, workflows, prompt, logs, sql). The main app file owns tab routing and shared data fetching; there is no client-side router.
- All API responses arrive in a uniform JSON envelope carrying a success flag plus either a data payload or an error string. Client code should branch on that envelope rather than on HTTP status alone.
- Database identifiers are UUID strings and timestamps are ISO 8601 UTC; render IDs and SQL in the monospace typeface, never in body text styling.
- Entity relationships the surfaces must respect: projects own sprints, epics, invariants, and persona logs; epics break down into stories; sprints are assigned stories; stories consist of tasks. Story status values are the four canonical states used across the app.
- Design tokens (obsidian background, translucent glass surface with backdrop blur, subtle white border, indigo primary, purple accent, cyan highlight, plus success/warning/danger) should be defined once in the base stylesheet and reused — no per-component hardcoded hex values.
- Color semantics are consistent system-wide: indigo for primary/navigation, purple for persona and workflow elements, cyan for SQL and data execution, emerald for done/healthy, amber for in-progress.
- Layout conventions: centered max-width container with responsive horizontal padding, fixed glassmorphic header, responsive grid for stat cards, extra-large radius on cards and large radius on pills/buttons.

## UX & Interaction Patterns

- Header is persistent and holds the logo, project switcher, eight surface tab pills with an active-state highlight, and both quick-action buttons.
- Keyboard shortcuts: Ctrl/Cmd+Enter runs the SQL console query, Escape closes any open modal, Tab cycles focus through form controls.
- Three required state treatments across every surface: a loading state with a spinning accent ring and monospace connection message, empty states in a glass container with a muted icon, explanation, and a primary action, and error states with a danger-colored border and the full error text in monospace.
- Microcopy voice is direct, technical, and developer-facing — state facts and counts (record counts, character counts, executed SQL, latency), never celebratory or exclamatory phrasing, and no emoji.
- Cards lift subtly on hover; glow shadows are reserved for key statuses and persona badges.
- The scaffolding modal is a blurred-backdrop overlay with project name and vision fields; confirming it creates the database and schema, inserts initial records, generates the master prompt file, and switches the dashboard's active project context.

## Cross-Story Dependencies

- Every surface in this epic consumes the REST endpoints delivered in Epic 2 (entities, invariants, persona logs, SQL execution). Epic 2 must be functional before these surfaces can render real data.
- Story 3.1 is a hard prerequisite for 3.2 through 3.6 — it establishes the shell, theme tokens, tab routing, and shared data-fetch pattern that all other surfaces plug into.
- Story 3.4's prompt inspector depends on the master prompt file generation and regeneration engine from Epic 1; Story 3.6's modal depends on the same initialization and schema-scaffolding logic, invoked from the UI instead of the CLI.
- Epic 4's Kanban board is the eighth navigation surface and slots into the shell and header tab set built here; keep the tab registry open for it rather than hardcoding seven surfaces.
- The Overview surface's velocity indicators must recompute from story status data, so they stay coupled to the status transitions performed by Epic 4.
