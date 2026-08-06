# Story 3.1: React 19 Dashboard Shell, Obsidian Dark Theme & Navigation Header

Status: ready-for-dev

## Story

As a developer,
I want a responsive dark obsidian dashboard shell (`#090d16`) with glassmorphism panels, Google fonts, and a top navigation header,
so that I have a single-surface visual application for monitoring and navigating my project.

## Acceptance Criteria

1. **Given** a React 19 + Vite 6 + Tailwind CSS v4 setup (`src/App.jsx`, `src/index.css`, `src/components/Header.jsx`), **When** the user accesses the dashboard at `http://localhost:3000`, **Then** the interface renders in the obsidian dark aesthetic (`#090d16` background, `rgba(15, 23, 42, 0.75)` glass surfaces, `#6366f1` indigo primary, `#a855f7` purple accent, `#06b6d4` cyan highlight) using Google Fonts `Outfit`, `Plus Jakarta Sans`, and `JetBrains Mono` (UX-DR-1, NFR-5).
2. **And** WCAG AAA contrast floor is strictly maintained (`#f1f5f9` text on `#090d16` background), with visible focus indicators (`ring-2 ring-indigo-500`) and semantic HTML tags (`<header>`, `<main>`, `<nav>`, `<footer>`) with descriptive ARIA attributes for keyboard accessibility (NFR-5).
3. **And** the sticky top Header navigation bar displays the glowing MyVibe logo, project selector dropdown connected to REST API (`/api/projects`), 8 surface navigation tab buttons (`overview`, `kanban`, `epics`, `workflows`, `invariants`, `logs`, `prompt`, `sql`), "+ New Project" button, and "+ New Story" button (UX-DR-2, AD-5).
4. **And** clicking any of the 8 navigation tab buttons updates `activeTab` state in `src/App.jsx` instantly and visually highlights the active button with an indigo glow background (`bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 glow-indigo`).
5. **And** on smaller screens (< 1280px / mobile / tablet), the navigation tabs transition into a touch-friendly horizontally scrollable tab list without breaking layout or overflowing the viewport header.
6. **And** clicking "+ New Project" triggers `onNewProjectClick` to open the `NewProjectModal`, and clicking "+ New Story" triggers `onNewStoryClick` navigating directly to the `epics` management surface.

## Tasks / Subtasks

- [ ] Task 1: Design System & Obsidian Dark Theme Styling (`src/index.css`, `index.html`) (AC: #1, #2)
  - [ ] Subtask 1.1: Verify Google Fonts (`Outfit`, `Plus Jakarta Sans`, `JetBrains Mono`) are loaded in `index.html` or `@import` rules.
  - [ ] Subtask 1.2: Enforce CSS variable design tokens and utility classes for glassmorphic panels (`.glass-panel`, `.glass-panel-hover`), obsidian background (`#090d16`), and luminous neon glows (`.glow-indigo`, `.glow-purple`, `.glow-cyan`).
  - [ ] Subtask 1.3: Add visible focus ring styles (`ring-2 ring-indigo-500 focus:outline-none`) and custom dark scrollbars for accessibility and visual polish.
- [ ] Task 2: Refine Header Navigation Bar Component (`src/components/Header.jsx`) (AC: #2, #3, #4, #5, #6)
  - [ ] Subtask 2.1: Audit glowing logo mark, project selector `<select>` element, and quick action buttons (`+ Project`, `+ Story`).
  - [ ] Subtask 2.2: Ensure all 8 surface navigation tabs (`Overview`, `Kanban Board`, `Epics & Stories`, `DB Workflows`, `Invariants`, `Persona Audit Logs`, `MYVIBE.md Bridge`, `SQL Console`) render with Lucide React icons (`LayoutDashboard`, `Kanban`, `Layers`, `Cpu`, `ShieldCheck`, `History`, `FileCode`, `Terminal`).
  - [ ] Subtask 2.3: Implement accessible ARIA attributes (`role="navigation"`, `aria-label="Main Navigation"`, `aria-selected`, `aria-current`) across header elements.
  - [ ] Subtask 2.4: Validate responsive mobile/tablet horizontal scrollbar navigation container (`xl:hidden overflow-x-auto`).
- [ ] Task 3: Root Application Shell & Tab Routing Integrations (`src/App.jsx`) (AC: #1, #3, #4, #6)
  - [ ] Subtask 3.1: Connect `App.jsx` state management (`activeTab`, `currentProjectId`, `projects`) to the Header component and surface handlers.
  - [ ] Subtask 3.2: Verify smooth surface switching between all 8 tabs without full page reloads or unhandled exceptions.
  - [ ] Subtask 3.3: Verify initial application loading state displays the obsidian glass loading spinner with `.vibe/project.db` status text.
- [ ] Task 4: Component & Accessibility Verification Tests (`test/dashboard-shell.test.js`) (AC: #1, #2, #3, #4)
  - [ ] Subtask 4.1: Add unit/integration tests validating Header tab navigation, project selector options, and modal trigger props.
  - [ ] Subtask 4.2: Verify full test suite (`npm test`) passes with 100% green status.

## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-5 (React 19 + Vite 6 + Tailwind CSS v4 Dashboard SPA)**: Single-page application architecture built with React 19, Vite 6, and Tailwind CSS v4 styling rules.
- **NFR-5 (Accessibility Floor)**: WCAG AAA contrast floor (`#f1f5f9` text on `#090d16` background), visible focus indicators (`ring-2 ring-indigo-500`), keyboard navigation, semantic HTML structural markup (`<header>`, `<main>`, `<nav>`, `<footer>`).
- **UX-DR-1 (Design Token System)**: Obsidian dark palette (`#090d16`), glass surfaces (`rgba(15, 23, 42, 0.75)`), borders (`rgba(255, 255, 255, 0.08)`), indigo primary (`#6366f1`), purple accent (`#a855f7`), cyan accent (`#06b6d4`), and typography (`Outfit`, `Plus Jakarta Sans`, `JetBrains Mono`).
- **UX-DR-2 (Top Navigation Header)**: Fixed glassmorphic header bar featuring logo, project selector, 8 surface buttons, and action triggers.

### Existing Code Analysis & Guardrails

- [`src/index.css`](file:///D:/Code/Projects/my-vibe/src/index.css) (UPDATE/PRESERVE):
  - Base layer defines font families (`Plus Jakarta Sans` for body, `Outfit` for headings, `JetBrains Mono` for code/pre).
  - `.glass-panel`, `.glass-panel-hover`, `.glow-indigo`, `.glow-purple`, `.glow-cyan` utilities configured.
  - Enforce focus ring styling for focus accessibility (`focus-visible:ring-2 focus-visible:ring-indigo-500`).
- [`src/App.jsx`](file:///D:/Code/Projects/my-vibe/src/App.jsx) (UPDATE):
  - Root container manages `activeTab` ('overview', 'kanban', 'epics', 'workflows', 'invariants', 'logs', 'prompt', 'sql').
  - Fetches backend data using `unwrap()` to handle `{ ok: true, data: [...] }` envelopes from Express API (`/api/projects`, `/api/sprints`, etc.).
  - Renders `<Header>` with `activeTab`, `setActiveTab`, `projects`, `currentProjectId`, `onSelectProject`, `onNewProjectClick`, `onNewStoryClick`.
- [`src/components/Header.jsx`](file:///D:/Code/Projects/my-vibe/src/components/Header.jsx) (UPDATE):
  - Sticky glass header (`sticky top-0 z-50 glass-panel`).
  - Contains logo, version badge (`SQL BMAD v1.0`), project `<select>` dropdown, 8 navigation tabs with Lucide icons, "+ Project" button, and "+ New Story" button.
  - Horizontally scrollable tab bar for mobile/tablet screen sizes.

### Previous Story Intelligence

- **API Envelope Standardization (Story 2.5)**: All REST API endpoints return the standard envelope `{ ok: true, data: [...] }`. The `unwrap()` function in `App.jsx` handles both standard envelopes and legacy array responses safely.
- **Port Cleanup & Server Lifecycle (Story 2.1)**: Dual-process development runs via `concurrently` on ports 3000 (Vite frontend) and 3001 (Express REST API).

### Project Structure Notes

- `src/App.jsx` -> Main Dashboard Shell & State Hub
- `src/index.css` -> Tailwind CSS & Glassmorphism Utility Tokens
- `src/components/Header.jsx` -> Top Navigation Header & Quick Actions
- `test/dashboard-shell.test.js` -> Dashboard Shell Unit & Integration Tests

### References

- [Architecture Spine](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md#AD-5)
- [UX Design System](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/ux-designs/ux-MyVibe-2026-08-03/DESIGN.md)
- [Epics Breakdown](file:///D:/Code/Projects/my-vibe/_bmad-output/planning-artifacts/epics.md#Story-3.1)
- [Previous Story 2.5](file:///D:/Code/Projects/my-vibe/_bmad-output/implementation-artifacts/2-5-mandatory-persona-audit-trail-logging-service.md)

## Dev Agent Record

### Agent Model Used

Gemini 3.6 Flash (High) — story authoring

### Debug Log References

### Completion Notes List

- Story file created for Story 3.1: React 19 Dashboard Shell, Obsidian Dark Theme & Navigation Header.
- Status set to `ready-for-dev`.

### File List

- `_bmad-output/implementation-artifacts/3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md` (NEW)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE)
