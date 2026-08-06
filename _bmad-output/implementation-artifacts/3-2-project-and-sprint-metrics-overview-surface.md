---
baseline_commit: NO_VCS
---

# Story 3.2: Project & Sprint Metrics Overview Surface

Status: ready-for-dev

## Story

As a project owner,
I want an Overview dashboard tab featuring sprint progress bars, velocity charts, epic status breakdowns, active invariants, and recent logs,
so that I can immediately assess real-time project progress and agent velocity.

## Acceptance Criteria

1. **Given** the React dashboard on tab `overview`, **When** project data is loaded via REST API polling or initial render, **Then** sprint progress bars, epic status breakdowns, active invariants count, and story velocity metrics are visually rendered using Recharts components (`PieChart`, `ResponsiveContainer`, `BarChart`) matching the dark obsidian glassmorphism aesthetic (`#090d16` background, `rgba(15, 23, 42, 0.75)` glass panels, `#6366f1` indigo accents) (FR-5, UX-DR-1, UX-DR-3, AD-5).
2. **And** the top active sprint banner displays the active sprint name and goal (`sprints.find(s => s.status === 'ACTIVE') || sprints[0]`), calculated sprint completion percentage `Math.round((doneStories / totalStories) * 100)`, and an indigo-to-purple gradient progress bar.
3. **And** the 4-card metric grid displays Total Stories (with total count and active epic count), Completed Stories (with completion percentage), In Progress (stories assigned to personas), and Architecture Invariants count (enforced by `@winston`).
4. **And** the Story Status Distribution visualizer uses Recharts `PieChart` / `ResponsiveContainer` to render status counts (`Completed`, `In Progress`, `Backlog`) with interactive tooltips, custom legend, and a "View Kanban Board →" button that invokes `onNavigateTab('kanban')`.
5. **And** the Active Epics list renders each epic's key badge, title, story completion ratio (`doneStories/totalStories`), percentage progress bar, and a "Manage Epics →" button invoking `onNavigateTab('epics')`.
6. **And** the Persona Activity Feed renders recent audit logs (up to 6 items) showing persona badge (`@mary`, `@winston`, `@amelia`, `@john`, `@paige` with custom role colors), formatted timestamp, action summary, executed SQL snippet, and an "All Logs" button invoking `onNavigateTab('logs')`.
7. **And** all interactive UI elements maintain visible focus indicators (`ring-2 ring-indigo-500`), WCAG AAA contrast floor (`#f1f5f9` text on `#090d16` background), and dynamic mobile-to-desktop responsive grid layout adaptivity (NFR-5).

## Tasks / Subtasks

- [ ] Task 1: Refine Sprint & Story Velocity Metrics Calculation (`src/components/OverviewTab.jsx`) (AC: #1, #2, #3)
  - [ ] Subtask 1.1: Ensure active sprint fallback logic (`sprints.find(s => s.status === 'ACTIVE') || sprints[0]`) calculates completion percentage accurately and handles 0 stories gracefully without `NaN`.
  - [ ] Subtask 1.2: Audit and refine metric cards (Total Stories, Completed Stories, In Progress, Architecture Invariants) for visual alignment with dark obsidian design tokens.
- [ ] Task 2: Recharts Visualization & Active Epics List Enhancement (`src/components/OverviewTab.jsx`) (AC: #1, #4, #5)
  - [ ] Subtask 2.1: Add Recharts `BarChart` or enhance `PieChart` distribution with smooth hover effects, styled tooltips matching dark glassmorphism, and color-coded status badges.
  - [ ] Subtask 2.2: Verify epic progress bar list handles empty story arrays safely and links to `epics` tab seamlessly via `onNavigateTab('epics')`.
- [ ] Task 3: Persona Activity Feed & Navigation Integration (`src/components/OverviewTab.jsx`) (AC: #6, #7)
  - [ ] Subtask 3.1: Ensure persona activity feed renders persona handles (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`) with distinct badge styling and formats timestamp nicely.
  - [ ] Subtask 3.2: Verify all tab navigation shortcuts ("View Kanban Board →", "Manage Epics →", "All Logs") trigger parent tab switching in `App.jsx`.
- [ ] Task 4: Component Integration & Unit Testing (`test/overview-tab.test.js`) (AC: #1, #7)
  - [ ] Subtask 4.1: Create component integration tests for `OverviewTab.jsx` asserting correct metric calculations, Recharts component mounting, and tab navigation callback triggers.
  - [ ] Subtask 4.2: Verify full test suite passes cleanly with zero errors.

## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-5 (React 19 + Vite 6 + Tailwind CSS v4 Dashboard SPA)**: Built as React SPA component styled with Tailwind CSS v4. Visualizations use Recharts (`PieChart`, `Pie`, `Cell`, `ResponsiveContainer`, `Tooltip`) and iconography uses `lucide-react`.
- **UX-DR-1 (Design Token System)**: Obsidian dark theme (`#090d16` background, `rgba(15, 23, 42, 0.75)` glass surfaces, `#6366f1` indigo primary, `#a855f7` purple accent, `#06b6d4` cyan highlight) and Google Fonts (`Outfit`, `Plus Jakarta Sans`, `JetBrains Mono`).
- **UX-DR-3 (Overview Dashboard Surface)**: High-level metric visualizer featuring sprint progress bars, velocity charts, epic status breakdowns, active invariants list, and recent persona logs.
- **NFR-5 (Accessibility Floor)**: WCAG AAA contrast floor (`#f1f5f9` text on `#090d16` background), full keyboard navigation, visible focus indicators (`ring-2 ring-indigo-500`), and semantic HTML with descriptive ARIA attributes.

### Existing Code Analysis & Guardrails

- [`src/components/OverviewTab.jsx`](file:///D:/Code/Projects/my-vibe/src/components/OverviewTab.jsx) (UPDATE):
  - Current State: Renders top banner with active sprint progress, 4 metric cards, Recharts `PieChart` for story distribution, epic progress list, and 6-item persona activity feed. Receives props `stories`, `epics`, `sprints`, `invariants`, `logs`, `onNavigateTab`.
  - What this story changes: Ensure complete robustness in metric calculations, verify Recharts container responsiveness, refine persona log badges, and add automated component unit/integration test coverage.
  - What must be preserved: Existing prop contract (`stories`, `epics`, `sprints`, `invariants`, `logs`, `onNavigateTab`) and tab switching callbacks (`onNavigateTab('kanban')`, `onNavigateTab('epics')`, `onNavigateTab('logs')`).
- [`src/App.jsx`](file:///D:/Code/Projects/my-vibe/src/App.jsx) (PRESERVE):
  - Mounts `OverviewTab` when `activeTab === 'overview'` passing `stories`, `epics`, `sprints`, `invariants`, `logs`, and `setActiveTab` as `onNavigateTab`.

### Project Structure Notes

- `src/components/OverviewTab.jsx` -> Overview Dashboard Surface Component
- `src/App.jsx` -> Main Dashboard Shell
- `test/overview-tab.test.js` -> Component tests for Overview surface

### References

- [Architecture Spine](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md#AD-5)
- [Epics Breakdown](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/epics.md#Story-3.2)
- [Previous Story 2.5](file:///D:/Code/Projects/my-vibe/_bmad-output/implementation-artifacts/2-5-mandatory-persona-audit-trail-logging-service.md)

## Dev Agent Record

### Agent Model Used

Gemini 3.6 Flash (High) — story authoring

### Debug Log References

- Initial story creation for Story 3.2.

### Completion Notes List

- Comprehensive story file created for Story 3.2: Project & Sprint Metrics Overview Surface.
- Defined detailed acceptance criteria, subtasks, design tokens, and component guardrails.
- Status set to `ready-for-dev`.

### File List

- `_bmad-output/implementation-artifacts/3-2-project-and-sprint-metrics-overview-surface.md` (NEW)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE)

## Change Log

| Date | Change |
| --- | --- |
| 2026-08-05 | Story 3.2 contexted and created for developer implementation. |
