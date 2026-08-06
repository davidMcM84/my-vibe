# Story 3.1: React 19 Dashboard Shell, Obsidian Dark Theme & Navigation Header

Status: done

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

- [x] Task 1: Design System & Obsidian Dark Theme Styling (`src/index.css`, `index.html`) (AC: #1, #2)
  - [x] Subtask 1.1: Verify Google Fonts (`Outfit`, `Plus Jakarta Sans`, `JetBrains Mono`) are loaded in `index.html` or `@import` rules.
  - [x] Subtask 1.2: Enforce CSS variable design tokens and utility classes for glassmorphic panels (`.glass-panel`, `.glass-panel-hover`), obsidian background (`#090d16`), and luminous neon glows (`.glow-indigo`, `.glow-purple`, `.glow-cyan`).
  - [x] Subtask 1.3: Add visible focus ring styles (`ring-2 ring-indigo-500 focus:outline-none`) and custom dark scrollbars for accessibility and visual polish.
- [x] Task 2: Refine Header Navigation Bar Component (`src/components/Header.jsx`) (AC: #2, #3, #4, #5, #6)
  - [x] Subtask 2.1: Audit glowing logo mark, project selector `<select>` element, and quick action buttons (`+ Project`, `+ Story`).
  - [x] Subtask 2.2: Ensure all 8 surface navigation tabs (`Overview`, `Kanban Board`, `Epics & Stories`, `DB Workflows`, `Invariants`, `Persona Audit Logs`, `MYVIBE.md Bridge`, `SQL Console`) render with Lucide React icons (`LayoutDashboard`, `Kanban`, `Layers`, `Cpu`, `ShieldCheck`, `History`, `FileCode`, `Terminal`).
  - [x] Subtask 2.3: Implement accessible ARIA attributes (`role="navigation"`, `aria-label="Main Navigation"`, `aria-selected`, `aria-current`) across header elements.
  - [x] Subtask 2.4: Validate responsive mobile/tablet horizontal scrollbar navigation container (`xl:hidden overflow-x-auto`).
- [x] Task 3: Root Application Shell & Tab Routing Integrations (`src/App.jsx`) (AC: #1, #3, #4, #6)
  - [x] Subtask 3.1: Connect `App.jsx` state management (`activeTab`, `currentProjectId`, `projects`) to the Header component and surface handlers.
  - [x] Subtask 3.2: Verify smooth surface switching between all 8 tabs without full page reloads or unhandled exceptions.
  - [x] Subtask 3.3: Verify initial application loading state displays the obsidian glass loading spinner with `.vibe/project.db` status text.
- [x] Task 4: Component & Accessibility Verification Tests (`test/dashboard-shell.test.js`) (AC: #1, #2, #3, #4)
  - [x] Subtask 4.1: Add unit/integration tests validating Header tab navigation, project selector options, and modal trigger props.
  - [x] Subtask 4.2: Verify full test suite (`npm test`) passes with 100% green status.

### Review Findings

- [x] [Review][Patch] Create missing component test suite [`test/dashboard-shell.test.js`](file:///D:/Code/Projects/my-vibe/test/dashboard-shell.test.js) [test/dashboard-shell.test.js]
- [x] [Review][Patch] Remove legacy `bg-slate-950/85` utility from Header element to preserve glassmorphic token [`src/components/Header.jsx:129`](file:///D:/Code/Projects/my-vibe/src/components/Header.jsx#L129)
- [x] [Review][Patch] Standardize visible button text from `+ Project` to `+ New Project` [`src/components/Header.jsx:187`](file:///D:/Code/Projects/my-vibe/src/components/Header.jsx#L187)
- [x] [Review][Patch] Synchronize React `setActiveTab` state update during keyboard arrow navigation [`src/components/Header.jsx:72`](file:///D:/Code/Projects/my-vibe/src/components/Header.jsx#L72)
- [x] [Review][Patch] Add defensive guards for `index === -1`, optional `setActiveTab`, and project selector dropdown [`src/components/Header.jsx:62-67`](file:///D:/Code/Projects/my-vibe/src/components/Header.jsx#L62-L67)
- [x] [Review][Patch] Add defensive `projData[0]?.id` guard in project selection [`src/App.jsx:49`](file:///D:/Code/Projects/my-vibe/src/App.jsx#L49)
- [ ] [Review][Patch] Add accessibility screen reader attributes `aria-live="polite"` and `aria-hidden="true"` to initial loading screen [`src/App.jsx:110`](file:///D:/Code/Projects/my-vibe/src/App.jsx#L110)
  - **Partially applied — `aria-hidden="true"` added to the decorative spinner; `aria-live="polite"` deliberately NOT added.** The amended spec (Tasks & Acceptance, `src/App.jsx` loading task) postdates this finding and explicitly requires `role="status"` with *no* `aria-live`, because `status` already implies `aria-live="polite"`; the redundant attribute is asserted against in `test/dashboard-shell.test.js`. Raise a spec amendment if this should change.
- [x] [Review][Defer] Sub-AAA text contrast retained in non-shell surface components (`OverviewTab`, `KanbanTab`, etc.) [`src/components/*`] — deferred, pre-existing out of scope for Story 3.1
- [x] [Review][Defer] Focus ring override by pre-existing surface component utility classes [`src/components/*`] — deferred, pre-existing
- [x] [Review][Patch] Replace hardcoded hex `#1e293b` in Firefox scrollbar rule with token [`src/index.css:32`](file:///D:/Code/Projects/my-vibe/src/index.css#L32)
- [x] [Review][Patch] Add null/array safety checks for `projects` prop in `Header.jsx` [`src/components/Header.jsx:179,187`](file:///D:/Code/Projects/my-vibe/src/components/Header.jsx#L179)
- [x] [Review][Patch] Add null/undefined event guard in `handleTabKeyDown(event)` [`src/components/Header.jsx:54`](file:///D:/Code/Projects/my-vibe/src/components/Header.jsx#L54)
- [x] [Review][Patch] Resolve fallback activeTab consistently in `App.jsx` workspace surface rendering [`src/App.jsx:189-239`](file:///D:/Code/Projects/my-vibe/src/App.jsx#L189)
- [x] [Review][Patch] Add defensive guard for `tab.icon` rendering in `renderTab` [`src/components/Header.jsx:118`](file:///D:/Code/Projects/my-vibe/src/components/Header.jsx#L118)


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
Claude Opus 5 (1M context) — implementation (review-loop iteration 1, re-derived from the amended spec)

### Debug Log References

- `npm test` — 163 tests / 34 suites, 163 pass, 0 fail (104 pre-existing + 59 new in `test/dashboard-shell.test.js`).
- `npm run build` — Vite 8.2.0 production build succeeded; `dist/assets/index-BA7A9Ddi.css` 53.61 kB (gzip 8.99 kB).
- Emitted-CSS verification: `bg-obsidian` / `text-ink` / `font-mono` / `ring-offset-obsidian` utilities generated; `:focus-visible` sits inside `@layer base` with zero unlayered occurrences; the `html` scrollbar fallback is inside `@layer base` and `.scrollbar-none` lands in `@layer utilities`, so the fallback cannot outrank it; the `prefers-reduced-motion` block is unlayered so it beats `animate-spin` / `transition-all`.
- Mutation testing (11 mutations applied one at a time, each reverted): every mutation was caught. `aria-current="true"→"page"`, dropped `<select>` `aria-label`, dropped `glow-indigo`, `tabIndex={0}` on all tabs, dropped `Home`/`End` handling, `:focus-visible` moved out of `@layer base`, the scrollbar fallback unlayered and scoped to `*`, `text-slate-400→text-slate-500`, `text-indigo-300→text-indigo-400`, `role="tabpanel"` removed, `<body>` reverted to `bg-slate-950 text-slate-100`.

### Completion Notes List

- Story file created for Story 3.1: React 19 Dashboard Shell, Obsidian Dark Theme & Navigation Header.
- **Design tokens.** `src/index.css` gained a single `@theme` block owning the obsidian palette (`--color-obsidian`, `--color-glass`, `--color-glass-border`, `--color-primary`, `--color-accent`, `--color-highlight`, `--color-ink`) and the three typefaces (`--font-sans` / `--font-display` / `--font-mono`). Tailwind v4 has no config file here, so this is the only place tokens can live; overriding `--font-sans`/`--font-mono` is what finally makes the `font-sans`/`font-mono` utilities resolve to the loaded Google fonts. `.glass-panel` and the base layer now consume the tokens; no component carries a raw hex literal.
- **Cascade layers.** `:focus-visible` (2px indigo outline, 2px offset) is inside `@layer base`; unlayered it would outrank every Tailwind utility, defeat the `focus-visible:outline-none` opt-out and flatten `rounded-*`. The Firefox `scrollbar-width`/`scrollbar-color` fallback is likewise layered and scoped to `html` rather than `*`, so it no longer outranks the `.scrollbar-none` utility (now a real `@utility`) that the compact tab strip needs. The `prefers-reduced-motion: reduce` block is intentionally unlayered so it can neutralise the spinner animation and the tab transitions.
- **Obsidian actually paints.** `index.html`'s `<body>` moved from `bg-slate-950 text-slate-100` to `bg-obsidian text-ink`, and `App.jsx`'s root and loading screen moved to `bg-obsidian`.
- **One tab registry.** `Header.jsx` exports a module-level `TABS` array and a single `renderTab(tab, variant, ...)` used by both the wide `<nav>` and the compact scroller, so the two layouts cannot drift. Both are in the DOM simultaneously, so element ids are variant-prefixed (`tab-desktop-*` / `tab-compact-*`).
- **Complete ARIA tab widget** (the gap that failed review pass 1). `role="tablist"` sits on an inner `<div>` so each `<nav>` keeps its navigation landmark; tabs carry `role="tab"`, `aria-selected`, `aria-current="true"` (not `"page"` — these are surfaces, not pages), `aria-controls="surface-panel"`, and a roving `tabIndex` (exactly one tab stop per tablist, falling back to the first surface if `activeTab` is unknown). `handleTabKeyDown` implements Left/Right/Home/End with wraparound and automatic activation, written without React hooks — it locates siblings via `currentTarget.closest('[role="tablist"]')` and calls `.focus()`/`.click()`, so `Header` stays hook-free and directly invokable by the test suite.
- **A real tabpanel.** `App.jsx` renders `<div id="surface-panel" role="tabpanel" tabIndex={-1} aria-label="<active label> surface">` *inside* `<main>` (putting `role="tabpanel"` on `<main>` would destroy the landmark), labelled with `aria-label` rather than `aria-labelledby` because the referenced tab may be the `display:none` copy. `SURFACE_PANEL_ID` and `tabLabel()` are exported from `Header.jsx` and imported by `App.jsx`, so the id string exists once. A `sr-only focus:not-sr-only` skip link is the first focusable element and targets the panel.
- **Contrast is now a per-token obligation** (the other gap that failed review pass 1). `text-slate-500` (4.08:1 — fails even AA) and `text-indigo-400` (6.51:1 — below AAA) are gone from the shell; the footer body copy is `text-slate-400` (7.5:1) and the DB path / loading message / version badge / logo glyph are `text-indigo-300` (9.75:1). The test suite enumerates **every** `text-*` token across `index.html`, `src/App.jsx` and `src/components/Header.jsx`, fails hard on any token it does not recognise, and additionally checks the `bg-clip-text` gradient stops.
- **Accessible names.** `<header>` ("MyVibe dashboard"), both `<nav>` landmarks ("Primary/Compact surface navigation"), both tablists, `<main>` ("Dashboard workspace") and `<footer>` ("Framework and database status") are labelled without restating their own roles. The project `<select>` has `aria-label="Active project"`, both quick actions have accessible names that contain their visible text (WCAG 2.5.3), every button is `type="button"`, and all decorative Lucide icons are `aria-hidden="true"`.
- **Focus rings survive the scroller.** Desktop controls use `focus-visible:ring-2 ring-indigo-500 ring-offset-2 ring-offset-obsidian`; the compact tabs use an offset-free ring and the scroller reserves `px-1 py-1`, because a ring offset inside `overflow-x-auto` is clipped exactly at the edges.
- **Test strategy.** `test/dashboard-shell.test.js` is CommonJS `node:test`, adds no dependency and spawns no server. It loads the real `.jsx` modules through the installed Vite runtime (`vite.runnerImport`) and renders them with `react-dom/server`; if `runnerImport` is unavailable the suite fails loudly rather than degrading to source-regex mode. All element counts derive from `TABS.length`. `App.jsx` takes an optional `initialLoading` prop (default `true`, so browser behaviour is unchanged) purely as a render seam — effects never run during server rendering, so the loaded shell would otherwise be untestable.
- **Scope held.** `server/`, the REST API and the seven non-shell surface components were not touched. Every `Header` prop name, `unwrap()`, the six fetches and all mutation handlers in `App.jsx` are preserved.
- **Known deviation:** review finding #7 is only partially applied — see the annotation under Review Findings. `aria-live="polite"` is deliberately omitted because the amended spec forbids it on a `role="status"` region.

### File List

- `_bmad-output/implementation-artifacts/3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md` (UPDATE)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (UPDATE)
- `index.html` (UPDATE) — `<body>` paints `bg-obsidian text-ink` instead of `bg-slate-950 text-slate-100`.
- `src/index.css` (UPDATE) — `@theme` token layer, layered `:focus-visible`, layered `html` scrollbar fallback, `@utility scrollbar-none`, token-consuming `.glass-panel`, unlayered reduced-motion block.
- `src/App.jsx` (UPDATE) — obsidian root and loading screen, `role="status"` loading region, skip link, labelled `<main>`/`<footer>` landmarks, inner `role="tabpanel"` surface panel, AAA foreground colors, `initialLoading` render seam.
- `src/components/Header.jsx` (UPDATE) — single `TABS` registry and shared tab renderer, complete ARIA tab widget with roving `tabIndex` and an Arrow/Home/End handler, exported `SURFACE_PANEL_ID` / `tabLabel`, accessible names, `type="button"`, focus rings, AAA foreground colors.
- `test/dashboard-shell.test.js` (NEW) — 59 zero-dependency component/accessibility tests rendered through the Vite runtime.
