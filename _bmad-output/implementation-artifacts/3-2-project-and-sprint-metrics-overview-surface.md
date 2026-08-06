---
baseline_commit: NO_VCS
---

# Story 3.2: Project & Sprint Metrics Overview Surface

Status: done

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

- [x] Task 1: Refine Sprint & Story Velocity Metrics Calculation (`src/components/OverviewTab.jsx`) (AC: #1, #2, #3)
  - [x] Subtask 1.1: Ensure active sprint fallback logic (`sprints.find(s => s.status === 'ACTIVE') || sprints[0]`) calculates completion percentage accurately and handles 0 stories gracefully without `NaN`.
  - [x] Subtask 1.2: Audit and refine metric cards (Total Stories, Completed Stories, In Progress, Architecture Invariants) for visual alignment with dark obsidian design tokens.
- [x] Task 2: Recharts Visualization & Active Epics List Enhancement (`src/components/OverviewTab.jsx`) (AC: #1, #4, #5)
  - [x] Subtask 2.1: Add Recharts `BarChart` or enhance `PieChart` distribution with smooth hover effects, styled tooltips matching dark glassmorphism, and color-coded status badges.
  - [x] Subtask 2.2: Verify epic progress bar list handles empty story arrays safely and links to `epics` tab seamlessly via `onNavigateTab('epics')`.
- [x] Task 3: Persona Activity Feed & Navigation Integration (`src/components/OverviewTab.jsx`) (AC: #6, #7)
  - [x] Subtask 3.1: Ensure persona activity feed renders persona handles (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`) with distinct badge styling and formats timestamp nicely.
  - [x] Subtask 3.2: Verify all tab navigation shortcuts ("View Kanban Board →", "Manage Epics →", "All Logs") trigger parent tab switching in `App.jsx`.
- [x] Task 4: Component Integration & Unit Testing (`test/overview-tab.test.js`) (AC: #1, #7)
  - [x] Subtask 4.1: Create component integration tests for `OverviewTab.jsx` asserting correct metric calculations, Recharts component mounting, and tab navigation callback triggers.
  - [x] Subtask 4.2: Verify full test suite passes cleanly with zero errors.

### Review Findings

- [x] [Review][Patch] Use nullish coalescing for project option key and value fallbacks [`src/components/Header.jsx:188`]
- [x] [Review][Patch] Stringify epic and story IDs for robust cross-type epic attribution [`src/components/OverviewTab.jsx:106`]
- [x] [Review][Patch] Harden `formatTimestamp` against boolean and array inputs [`src/components/OverviewTab.jsx:153`]
- [x] [Review][Patch] Add fallback default accent tone to `renderMetricCard` [`src/components/OverviewTab.jsx:199`]
- [x] [Review][Defer] Sort persona logs array before slicing top 6 activity feed items [`src/components/OverviewTab.jsx:486`] — deferred, pre-existing
- [x] [Review][Defer] Deduplicate `VALID_TABS` array between `App.jsx` and `Header.jsx` [`src/App.jsx:15`] — deferred, pre-existing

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

- Gemini 3.6 Flash (High) — story authoring
- Claude Opus 5 (1M context) — story implementation

### Debug Log References

- Initial story creation for Story 3.2.
- `baseline_commit` in the YAML frontmatter reads `NO_VCS`, which is inaccurate — this repo is a git working tree and `HEAD` was `8b366c9` when implementation began. The dev-story workflow forbids overwriting an existing `baseline_commit`, so the stale value was preserved and recorded here instead.
- Sprint status for this story was `backlog` in `sprint-status.yaml` while the story file itself read `ready-for-dev`. Implementation was explicitly requested for 3.2, so the sprint file was moved `backlog → in-progress → review`.
- Test harness probe: `ResponsiveContainer` measures its parent, and `renderToStaticMarkup` performs no layout, so charts server-render as an empty `0x0` container. `ResponsiveContainer`, `PieChart` and `BarChart` are also anonymous `forwardRef` objects carrying no name or `displayName`, so they cannot be identified by type. Chart assertions are therefore anchored on the `data-chart` wrapper plus the *named* recharts children (`Pie`, `Cell`, `Bar`, `XAxis`, `YAxis`, `Tooltip`), which additionally proves the data reached the marks.
- `renderProgressBar` / `renderMetricCard` / `renderNavigateButton` are element-returning helpers invoked directly rather than JSX sub-components, matching `renderTab` in `Header.jsx`. As JSX components they formed a boundary the zero-dependency element-tree walker could not cross, hiding every `onClick` and ARIA attribute from the tests.
- React 19 serialises the `dateTime` prop verbatim instead of lowercasing it. HTML attribute names are ASCII case-insensitive so browsers still parse it as `datetime`; the test assertion was made case-insensitive rather than the markup changed.
- One full-suite run reported `pass 196 / fail 0 / cancelled 19`; six subsequent runs were clean at 215/215. Root cause is pre-existing harness design — the REST suites derive their listen port from `process.pid % N` over overlapping ranges and `node --test` runs files concurrently, so two files can collide on a port. Logged in `deferred-work.md`; the two component suites in this story spawn no server.

### Completion Notes List

- Comprehensive story file created for Story 3.2: Project & Sprint Metrics Overview Surface.
- Defined detailed acceptance criteria, subtasks, design tokens, and component guardrails.
- **Metric maths extracted into pure, exported helpers** (`computeOverviewMetrics`, `toPercentage`, `resolvePersona`, `formatTimestamp`). `OverviewTab` stays hook-free, and every calculation — including the degenerate inputs — is directly testable.
- **Fixed a real display defect:** `const totalStories = stories.length || 1` avoided a `NaN` in the percentage but reported a phantom story in the Total Stories card whenever the backlog was empty. The divisor guard now lives in `toPercentage`, which clamps to 0-100 and returns 0 for a zero, negative, non-finite or non-numeric denominator, so the card shows a true 0.
- **Fixed a real epic-attribution defect:** an epic with no `id` matched every story whose `epic_id` was also `undefined`, absorbing the entire unassigned backlog into one epic's progress bar. Attribution now short-circuits on `epic.id == null`.
- Hardened the whole surface against `undefined` / `null` / malformed REST payloads: null rows are dropped rather than counted, an empty sprint list yields `null` instead of an undefined dereference, and rendering with no props at all does not throw. No `NaN` or `undefined` can reach the DOM.
- **Added the Epic Velocity `BarChart`** (AC #1) — stacked completed vs remaining stories per epic, with a `CartesianGrid`, axis ticks and the shared glass tooltip skin.
- Enhanced the `PieChart` distribution: glassmorphic `TOOLTIP_STYLE` (glass surface, glass border, ink text, panel shadow), one `Cell` per status with stable keys, and the custom legend restated as a real `<ul>`.
- Persona feed: handles normalise `@Winston` / whitespace / casing, unknown personas get a slate fallback badge, timestamps render as semantic `<time datetime="…">` (plain text with an em-dash when unparseable, never `Invalid Date`), and rows survive a missing `id`, `summary` or SQL statement.
- Accessibility (AC #7, NFR-5): six labelled `<section>` landmarks, a single `<h1>` with `<h2>` panel headings and no skipped levels, `role="progressbar"` with `aria-valuenow/min/max` on the sprint and every epic bar, `role="img"` + numeric alt text on both charts, `type="button"` and `focus-visible:ring-2 ring-indigo-500` with an obsidian offset on all three shortcuts, and the persona role stated as `sr-only` text so the badge tint is not the only carrier of it (WCAG 1.4.1).
- Token migration for this surface: every `text-*` utility now clears 7:1 on `#090d16` (`text-indigo-400` → `text-indigo-300`, `text-slate-500` → `text-slate-400`, persona badges to `-300`), opacity-dimmed colour tokens removed, and both `bg-slate-950` panels migrated to `bg-obsidian`. Raw hex is confined to the exported `CHART_HEX` palette, which Recharts requires because it cannot consume Tailwind tokens.
- Added `test/overview-tab.test.js` — 51 zero-dependency tests across 9 suites, using the same `vite.runnerImport` + `react-dom/server` harness as `test/dashboard-shell.test.js`.
- Full regression suite: **215 tests, 215 pass, 0 fail**. `npm run build` succeeds and the new responsive utilities (`md:grid-cols-2`, `bg-obsidian/60`, `ring-offset-obsidian`) were confirmed present in the compiled CSS.
- Partially resolves two `deferred-work.md` entries that named `OverviewTab` explicitly (sub-AAA contrast, focus-ring overrides); the ledger now records which components remain.

### File List

- `_bmad-output/implementation-artifacts/3-2-project-and-sprint-metrics-overview-surface.md` (UPDATE)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE)
- `_bmad-output/implementation-artifacts/deferred-work.md` (UPDATE)
- `src/components/OverviewTab.jsx` (UPDATE)
- `test/overview-tab.test.js` (NEW)

## Change Log

| Date | Change |
| --- | --- |
| 2026-08-05 | Story 3.2 contexted and created for developer implementation. |
| 2026-08-05 | Implemented the Overview surface: pure metric helpers with zero-story and malformed-payload guards, Epic Velocity BarChart, glassmorphic chart tooltips, hardened persona activity feed, obsidian/AAA token migration and full ARIA semantics. |
| 2026-08-05 | Added `test/overview-tab.test.js` (51 tests). Full suite green at 215 tests; production build verified. |
