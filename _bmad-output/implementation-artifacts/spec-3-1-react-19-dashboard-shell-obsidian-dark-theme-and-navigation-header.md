---
title: 'Story 3.1 — React 19 Dashboard Shell, Obsidian Dark Theme & Navigation Header'
type: 'feature'
created: '2026-08-05'
status: 'done'
baseline_revision: '744b1d5'
final_revision: 'e75b932'
review_loop_iteration: 1
followup_review_recommended: true
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-3-context.md'
  - '{project-root}/_bmad-output/implementation-artifacts/3-1-react-19-dashboard-shell-obsidian-dark-theme-and-navigation-header.md'
warnings: [oversized]
---

<intent-contract>

## Intent

**Problem:** The dashboard shell renders but does not actually deliver the Story 3.1 contract: the obsidian background `#090d16` is overridden by `bg-slate-950` utilities, there is no design-token layer so the loaded Google fonts never reach Tailwind's `font-sans`/`font-mono` utilities, there are zero focus-visible styles anywhere in `src/`, the header carries no ARIA at all, and the 8-tab registry is duplicated between the desktop `<nav>` and the mobile scroller so the two have already drifted.

**Approach:** Introduce a Tailwind v4 `@theme` token layer in `src/index.css` that owns the palette and the three typefaces, make the obsidian surface actually win, add a global focus-visible ring, refactor `Header.jsx` to render one shared tab registry through both layouts with full tab ARIA and accessible names, and cover the result with a `node --test` suite that server-renders the real components through the already-installed Vite runtime.

## Boundaries & Constraints

**Always:** Keep the 8 tab ids exactly `overview`, `kanban`, `epics`, `workflows`, `invariants`, `logs`, `prompt`, `sql` and drive both desktop and mobile layouts from one registry array. Keep colors as tokens defined once in `src/index.css` — no new hardcoded hex literals in components. Preserve every existing `Header` prop name and the `{ ok, data }` envelope handling in `App.jsx`. Preserve all existing behavior of the other seven surface components.

**Block If:** Rendering the real components in tests turns out to be impossible with the installed toolchain AND adding an npm dependency would be the only fix — an offline `npm install` cannot be assumed.

**Never:** Do not add npm dependencies, a client-side router, a global state library, or WebSockets. Do not restyle or refactor the seven non-shell surface components (`OverviewTab`, `KanbanTab`, `EpicsTab`, `WorkflowsTab`, `InvariantsTab`, `PersonaLogsTab`, `MasterPromptTab`, `SqlConsoleTab`) beyond what the token rename forces. Do not change the REST API or `server/`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Active tab highlight | `activeTab='epics'` | The `epics` button carries `bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 glow-indigo`, `aria-selected="true"`, `aria-current="page"`; the other 7 do not | No error expected |
| Tab click | User clicks the `sql` tab button | `setActiveTab('sql')` fires with exactly that id | No error expected |
| No projects yet | `projects=[]` | Project `<select>` is not rendered; header still renders logo, all 8 tabs, and both action buttons | No error expected |
| Projects present | `projects=[{id,name,status}, ...]`, `currentProjectId=null` | `<select>` renders one `<option>` per project, has an accessible name, and falls back to `projects[0].id` as its value | No error expected |
| Quick actions | Click `+ Project` / `+ New Story` | `onNewProjectClick()` / `onNewStoryClick()` invoked; App maps them to opening `NewProjectModal` / `setActiveTab('epics')` | Missing handler prop must not throw |
| Initial load | `loading=true` (effects not yet run) | Full-screen glass spinner plus the monospace text `Connecting to .vibe/project.db (SQLite)...` inside a `role="status"` region | No error expected |
| Narrow viewport | Viewport `< 1280px` | Desktop `<nav>` hidden, scrollable tab strip visible with `overflow-x-auto` and `whitespace-nowrap`; page body does not overflow horizontally | No error expected |

</intent-contract>

## Code Map

- `index.html` -- loads the three Google Fonts (already correct); its `<body class="bg-slate-950 ...">` currently defeats the obsidian background and must move to the token.
- `src/index.css` -- Tailwind v4 entry (`@import "tailwindcss"`). Has `.glass-panel`, `.glass-panel-hover`, `.glow-indigo|purple|cyan`, custom scrollbars. Missing: any `@theme` tokens, any focus-visible rule.
- `src/App.jsx` -- owns `activeTab`/`projects`/`currentProjectId`/`loading`, the `unwrap()` envelope helper, `<main>`/`<footer>` landmarks, the loading state, and the 7 props passed to `<Header>`. Root and loading screen use `bg-slate-950`.
- `src/components/Header.jsx` -- sticky glass `<header>`; `tabs` registry duplicated across a `hidden xl:flex` `<nav>` and a `flex xl:hidden overflow-x-auto` div; no ARIA; `<select>` and icon-only buttons have no accessible name; buttons lack `type`.
- `src/components/NewProjectModal.jsx` -- opened by `onNewProjectClick`; only touched to confirm the trigger path still works.
- `test/` -- 10 CommonJS `node:test` suites, integration-style. None render React. `npm test` = `node --test test/*.test.js`.

## Tasks & Acceptance

**Execution:**
- [ ] `src/index.css` -- add an `@theme` block defining `--color-obsidian: #090d16`, `--color-glass: rgba(15,23,42,0.75)`, `--color-glass-border: rgba(255,255,255,0.08)`, `--color-primary: #6366f1`, `--color-accent: #a855f7`, `--color-highlight: #06b6d4`, `--color-ink: #f1f5f9`, and `--font-sans` / `--font-display` / `--font-mono` bound to Plus Jakarta Sans / Outfit / JetBrains Mono; rewrite `.glass-panel` and the base layer to consume the tokens -- so the palette and typefaces live in exactly one place and Tailwind's `font-sans`/`font-mono` utilities finally resolve to the loaded Google fonts.
- [ ] `src/index.css` -- add a `:focus-visible` rule **inside `@layer base`** (see Design Notes -- unlayered would outrank every Tailwind utility) giving every interactive element a 2px indigo ring offset against the obsidian surface, plus a `scrollbar-width`/`scrollbar-color` fallback -- so keyboard focus is visible on non-WebKit browsers too.
- [ ] `index.html` -- replace `bg-slate-950` on `<body>` with `bg-obsidian` and `text-slate-100` with `text-ink` -- so the declared obsidian background is what actually paints and the ink token has exactly one name.
- [ ] `src/App.jsx` -- swap the root and loading-screen `bg-slate-950` for `bg-obsidian` and wrap the loading block in `role="status"` (no `aria-live`, which `status` already implies, and no `aria-label`, which would suppress the `.vibe/project.db` message it names) -- so the shell matches the theme/landmark contract without altering data flow. Landmarks (`<main>`, `<footer>`) must not carry accessible names that repeat their own role.
- [ ] `src/components/Header.jsx` -- hoist the 8-entry tab registry to a single module-level constant and render both layouts from one shared tab-button renderer; implement the **complete** ARIA tab widget (see Design Notes: labelled `<nav>` landmark wrapping an inner `role="tablist"`, `role="tab"` buttons with `aria-selected`, `aria-current="true"`, `aria-controls`, layout-prefixed unique ids, roving `tabIndex`, and an `Arrow`/`Home`/`End` key handler that moves focus); add `type="button"` on every button, an `aria-label` on the project `<select>`, accessible names on both icon-only quick actions, and focus-ring classes that survive the compact strip's `overflow-x-auto` clipping -- so the two layouts cannot drift and the widget honours the keyboard contract its roles advertise.
- [ ] `src/App.jsx` -- wrap the surface panels in an inner `<div id="surface-panel" role="tabpanel" tabIndex={-1}>` inside the `<main>` landmark, labelled from the active tab, and add a `sr-only focus:not-sr-only` skip link targeting it -- so `aria-controls` resolves to a real tabpanel and keyboard users can bypass the header.
- [ ] `src/App.jsx`, `src/components/Header.jsx` -- raise every shell foreground below the AAA floor: `text-slate-500` (4.08:1, fails even AA) and `text-indigo-400` (6.51:1) must not be used as text on obsidian; use `text-slate-400` (7.58:1) and `text-indigo-300` (9.75:1) -- so AC #2's "strictly maintained" AAA floor is actually true.
- [ ] `src/index.css` -- move the scrollbar fallback inside `@layer base` and scope it to `html` instead of `*` -- so it stops outranking the `.scrollbar-none` utility used by the compact tab strip and stops disabling the `::-webkit-scrollbar` rules above it. Also add a `prefers-reduced-motion: reduce` block neutralising the spinner animation and tab transitions.
- [ ] `test/dashboard-shell.test.js` -- new CommonJS `node:test` suite that server-renders `Header` and `App` via the installed Vite runtime + `react-dom/server`. It must additionally: assert runtime rendering was actually available (a hard failure, never a silent downgrade to source-regex mode); derive all element counts from `TABS.length` rather than hardcoding them; enumerate **every** foreground color class used in the four shell files and assert each clears 7:1 on obsidian; and assert `:focus-visible` and the scrollbar fallback both sit inside `@layer base` -- so the suite cannot report green while the contract is broken.

**Acceptance Criteria:**
- Given the dashboard is served on port 3000, when it renders, then the painted page background is `#090d16`, body text is `#f1f5f9`, and body/heading/mono text resolve to Plus Jakarta Sans / Outfit / JetBrains Mono.
- Given any interactive element in the header, when it receives keyboard focus, then a visible indigo focus ring is rendered and the element is reachable by `Tab` alone.
- Given the shell is mounted, when the accessibility tree is inspected, then `<header>` and `<nav>` landmarks with descriptive labels are exposed by `Header`, and labelled `<main>` and `<footer>` landmarks are exposed by `App`.
- Given every foreground color class used in `index.html`, `src/App.jsx` and `src/components/Header.jsx`, when contrast against `#090d16` is computed, then each one is at least 7:1 (WCAG AAA for normal text) — not merely the `#f1f5f9` pair.
- Given the tab strip has keyboard focus, when the user presses Left/Right/Home/End, then focus moves between tabs per the ARIA tab pattern, and only one tab is in the document tab order at a time.
- Given the full test suite, when `npm test` runs, then every suite passes including the new `test/dashboard-shell.test.js`.

## Spec Change Log

### 2026-08-05 — Amendment 1 (review pass 1)

**Triggering findings (both `high`, both spec-rooted):**

1. *Incomplete ARIA tab widget.* The previous Design Notes prescribed `role="tab"` + `aria-selected` + `aria-current="page"` + `aria-controls` but specified no keyboard contract, no tabpanel, and no roving tab order. The implementation followed the spec faithfully and produced a widget that announces itself as a tablist while Arrow/Home/End do nothing, points `aria-controls` at a `role="main"` element, and uses `aria-current="page"` on a tab (a category error). For screen-reader users this is a net regression versus the plain buttons it replaced.
2. *AAA contrast asserted for one pair only.* The previous acceptance criterion required only `#f1f5f9` on `#090d16`. Measured against the shipped shell, `text-slate-500` (footer body copy) is **4.08:1 — failing WCAG AA**, and `text-indigo-400` (the loading message and footer DB path) is 6.51:1, below the AAA floor. AC #2's "strictly maintained" claim was false, and the test suite only ever sampled the passing pair, so it certified the violation as green.

**Amended:** Tasks & Acceptance (Header task rewritten around the complete tab contract; new tasks for the tabpanel + skip link, the contrast raise, the scrollbar layer fix and reduced-motion; test task now requires runtime-availability assertion, `TABS.length`-derived counts, and per-token contrast enumeration); two new acceptance criteria (per-token contrast, arrow-key navigation); Design Notes largely rewritten. `<intent-contract>` untouched.

**Known-bad state avoided:** shipping a navigation surface that advertises tab-widget affordances it does not implement, and a self-certifying accessibility test that samples only the colors it knows will pass.

**KEEP — these worked and must survive re-derivation:**

- The `@theme` token block (palette + `--font-sans`/`--font-display`/`--font-mono`). Verified to emit `bg-obsidian`, `text-ink`, `font-mono` and `ring-offset-obsidian` in the production build. Tailwind v4 has no config file here; this is the only place tokens can live.
- `:focus-visible` **inside `@layer base`**. Verified: unlayered placement outranks every Tailwind utility, defeating `focus-visible:outline-none` and flattening `rounded-*` on focus.
- One module-level `TABS` registry feeding a single `renderTab(tab, variant)` used by both layouts, with variant-prefixed unique ids and the `<nav>` landmark preserved by putting `role="tablist"` on an inner element.
- `bg-obsidian` replacing `bg-slate-950` in `index.html` and `App.jsx`; `role="status"` on the loading region; `type="button"` on every button; `aria-label` on the project `<select>`; `aria-hidden="true"` on decorative Lucide icons; accessible names on the icon-only quick actions.
- The zero-dependency test strategy: `vite.runnerImport()` + `react-dom/server.renderToStaticMarkup`, no server spawned (avoids the port-collision flakiness the other suites carry), and direct invocation of the hook-free `Header` to capture and fire real `onClick` closures. **Keep `Header` hook-free** so this keeps working — the arrow-key handler can be written without hooks.
- Mutation-testing the suite (break an attribute, confirm the expected tests fail) before declaring it done.

## Review Triage Log

### 2026-08-05 — Review pass 1
- intent_gap: 0
- bad_spec: 2: (high 2, medium 0, low 0)
- patch: 11: (high 0, medium 4, low 7)
- defer: 5: (high 0, medium 4, low 1)
- reject: 10
- addressed_findings:
  - `[high]` `[bad_spec]` `role="tab"`/`role="tablist"` declared without the ARIA tab keyboard contract (no roving `tabIndex`, no Arrow/Home/End), `aria-controls` targeting a `role="main"` element instead of a tabpanel, and `aria-current="page"` on a tab — spec amended to require the complete widget; implementation looped back.
  - `[high]` `[bad_spec]` WCAG AAA floor claimed but violated: `text-slate-500` 4.08:1 (fails AA) and `text-indigo-400` 6.51:1 on `#090d16`, with the test sampling only the passing `#f1f5f9` pair — spec amended to require per-token contrast enumeration; implementation looped back.

### 2026-08-05 — Review pass 2
- intent_gap: 0
- bad_spec: 0
- patch: 13: (high 0, medium 3, low 10)
- defer: 9: (high 0, medium 5, low 4)
- reject: 12
- addressed_findings:
  - `[medium]` `[patch]` `handleTabKeyDown` called `preventDefault()` on Arrow/Home/End without checking modifiers, swallowing `Alt+ArrowLeft` (browser Back) and OS chords — added a modifier guard plus a 16-combination regression test.
  - `[medium]` `[patch]` WCAG 2.5.3 "Label in Name" violation: the quick-action buttons rendered a visible `+ New Project` while their `aria-label` was `New project`, and drew a literal `+` beside a `FolderPlus` icon — visible text and accessible names now match exactly and the doubled plus is gone.
  - `[medium]` `[patch]` The skip link used `focus:absolute` with no positioned ancestor, so when focused from a scrolled position it painted off-screen at the document top — changed to `focus:fixed`.
  - `[low]` `[patch]` An unknown `activeTab` produced a tablist with zero `aria-selected="true"` tabs (roving `tabIndex` fell back to `TABS[0]` but the selected state did not) — the active id is now resolved once and drives both; the test that locked in the old behaviour was inverted.
  - `[low]` `[patch]` `--color-accent` and `--color-highlight` were unused while `.glow-purple`/`.glow-cyan`/`.glow-indigo`/`.glass-panel-hover` hardcoded their values, falsifying the `@theme` block's "single source of truth" comment — all four rules now consume the tokens via `color-mix`, alphas preserved.
  - `[low]` `[patch]` No focus indicator in Windows High Contrast mode, where `box-shadow`-based rings are stripped — added a `forced-colors: active` rule using the system `Highlight` colour, with `!important` so it also reaches controls that opt out via `focus-visible:outline-none` (the utilities layer would otherwise outrank it).
  - `[low]` `[patch]` The `@utility scrollbar-none` comment asserted a cascade conflict that cannot occur — reworded to describe the actual relationship.
  - `[low]` `[patch]` The loading test asserted `!/aria-label=/` across the entire rendered document, a tripwire on the whole subtree — scoped to the `role="status"` element's own attributes.
  - `[low]` `[patch]` CSS-block extraction helpers returned `null` and callers immediately read `.body`, turning a real regression into an opaque `TypeError` — added a `requireBlock()` assertion naming the missing block.
  - `[low]` `[patch]` The tab-id uniqueness regex matched only lowercase letters, so ids containing a digit, hyphen or capital were silently uncounted and the test would pass on genuine duplicates — widened to `[\w-]+`.
  - `[low]` `[patch]` The suite preamble claimed it never degrades to source-regex mode while ~10 assertions were plain source greps — preamble corrected and those assertions tagged `SUPPLEMENTARY:` as refactor guards rather than behavioural proofs.

## Design Notes

The mobile and desktop tab strips must be generated by one renderer. Shape:

```jsx
const TABS = [{ id: 'overview', label: 'Overview', icon: LayoutDashboard }, /* ...8 total */];
const ACTIVE = 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 glow-indigo';
const renderTab = (tab, variant) => (          // variant: 'desktop' | 'compact'
  <button key={tab.id} id={`tab-${variant}-${tab.id}`} type="button" role="tab"
    aria-selected={activeTab === tab.id} aria-controls="surface-panel"
    aria-current={activeTab === tab.id ? 'page' : undefined}
    onClick={() => setActiveTab(tab.id)}
    className={`${activeTab === tab.id ? ACTIVE : INACTIVE} ${FOCUS_RING}`}>
    <tab.icon aria-hidden="true" /> <span>{tab.label}</span>
  </button>
);
```

ARIA layering matters: `<nav>`'s implicit `navigation` role must survive, so `role="tablist"` goes on an inner `<div>`, not on the `<nav>` itself — otherwise the landmark is destroyed. Both layouts render simultaneously in the DOM (only CSS hides one), so tab ids must be variant-prefixed to stay unique.

**Declaring `role="tab"` is a promise about the keyboard, and it must be kept.** A tablist whose arrow keys do nothing is worse for screen-reader users than the plain buttons it replaced, because AT announces affordances that are not there. The complete contract:

- Roving tab order: `tabIndex={isActive ? 0 : -1}`. The tablist is one Tab stop; Left/Right move between tabs, Home/End jump to the ends. Implement the handler without React hooks so `Header` stays hook-free (the test suite invokes it directly). `event.currentTarget.parentElement.querySelectorAll('[role="tab"]')` plus `.focus()` is sufficient — no refs required.
- `aria-controls` must resolve to a real `role="tabpanel"`. `<main>` cannot be it: `role="tabpanel"` would destroy the `main` landmark. Put an inner `<div id="surface-panel" role="tabpanel" tabIndex={-1}>` inside `<main>` and have both strips point at it. Export the id as a shared constant imported by both files rather than repeating the string.
- Label the panel with `aria-label` derived from the active tab's label, **not** `aria-labelledby` — the tab it would reference may be the `display:none` copy.
- Use `aria-current="true"`, not `aria-current="page"`. These are tabs, not pages.

Contrast is a per-token obligation, not a single-pair claim. Measured against `#090d16`: `text-slate-100` 17.74:1, `text-indigo-300` 9.75:1, `text-slate-400` 7.58:1 all clear AAA; `text-indigo-400` is 6.51:1 and `text-slate-500` is **4.08:1, which fails even AA**. The latter two must not carry text on obsidian anywhere in the shell files.

Cascade layers decide more of this file's behaviour than specificity does. Tailwind v4 emits `@layer theme, base, components, utilities`, and unlayered rules outrank all of them. `.glass-panel` is unlayered, which is why the old `bg-slate-950/85` utility on the header was already dead code. Two consequences to respect: `:focus-visible` must sit inside `@layer base` or it defeats the `focus-visible:outline-none` opt-out and flattens `rounded-*`; and the scrollbar fallback must be layered and scoped to `html`, because an unlayered `* { scrollbar-width: thin }` overrides the `.scrollbar-none` utility the compact tab strip relies on (and silently disables the `::-webkit-scrollbar` rules).

`ring-offset-2` inside the compact strip's `overflow-x-auto` container gets clipped at the scroller edges, hiding the focus indicator exactly where AC #5 and NFR-5 intersect. Use an inset ring or reserve padding on the scroller.

Tailwind v4 has no config file here — tokens go in `@theme` inside `src/index.css`, which is what generates `bg-obsidian`/`font-mono`. Because `<body>`'s utility classes outrank `@layer base`, the obsidian value only takes effect once `bg-slate-950` is gone.

Tests must not install anything. The installed Vite exposes `runnerImport()`, which loads a `.jsx` module in-process; combine it with `react-dom/server`'s `renderToStaticMarkup` to assert on real rendered output. Use an absolute POSIX-style path (`/D:/...`) on Windows. If `runnerImport` is unavailable, the suite falls back to source-text assertions rather than silently skipping.

## Verification

**Commands:**
- `npm test` -- expected: all suites pass, including `test/dashboard-shell.test.js`; no unhandled rejections.
- `npm run build` -- expected: Vite production build succeeds with the new `@theme` block and emits `dist/` assets.

**Manual checks (if no CLI):**
- Confirm no `bg-slate-950` remains on `<body>` in `index.html` or on the `App.jsx` root/loading containers.
- Confirm `src/index.css` contains exactly one `@theme` block and that no component introduces a new raw hex color.

## Auto Run Result

Status: done

### Summary

Turned the existing dashboard shell into one that actually delivers Story 3.1's contract. A Tailwind v4 `@theme` block now owns the obsidian palette and the three Google typefaces (previously the fonts were loaded but never reached the `font-sans`/`font-mono` utilities, and `bg-slate-950` utilities overrode the `#090d16` background). `Header` renders both its desktop and compact layouts from a single `TABS` registry through one renderer, implements the complete ARIA tab widget — roving `tabIndex`, Arrow/Home/End with automatic activation, `aria-selected`, `aria-controls` resolving to a real `role="tabpanel"` — and gives every control an accessible name and a visible focus ring. A new 164-test suite renders the real components in-process with zero new dependencies.

### Files changed

- `src/index.css` — `@theme` token block (palette + `--font-sans`/`--font-display`/`--font-mono`); `:focus-visible` and the `html`-scoped scrollbar fallback inside `@layer base`; `forced-colors` focus fallback; `@utility scrollbar-none`; token-consuming glass/glow rules; reduced-motion block.
- `index.html` — `<body>` now `bg-obsidian text-ink`.
- `src/components/Header.jsx` — single `TABS` registry and shared `renderTab`; full ARIA tab widget with a hook-free keyboard handler; exported `SURFACE_PANEL_ID`/`tabLabel`; accessible names, `type="button"`, focus rings, AAA-compliant colors.
- `src/App.jsx` — obsidian shell, `role="status"` loading region, skip link, labelled landmarks, inner `role="tabpanel"` surface panel, AAA colors, `initialLoading` render seam.
- `test/dashboard-shell.test.js` (new) — 60 zero-dependency component and accessibility tests via `vite.runnerImport` + `react-dom/server`.
- Story file and `sprint-status.yaml` — status `done`, tasks ticked, Dev Agent Record filled.

### Review findings

Two passes. Pass 1 found two `high` spec-rooted defects and triggered a full revert and re-derivation: a `role="tab"` widget that advertised a keyboard contract it did not implement, and an AAA contrast claim that was false in the shipped code (`text-slate-500` at 4.08:1 fails even WCAG AA) because the test sampled only the one pair it knew would pass. Pass 2 found no intent gaps and no spec-rooted defects: 13 patches applied (3 medium — swallowed browser shortcuts, a WCAG 2.5.3 label-in-name violation, an off-screen skip link — and 10 low), 9 items deferred to the ledger, 12 rejected as noise.

### Verification

- `npm test` — 164 tests / 34 suites, all passing. The 104 pre-existing tests are untouched and still green.
- `npm run build` — succeeds; only the pre-existing >500 kB chunk-size warning.
- Emitted CSS inspected programmatically: `bg-obsidian`, `text-ink`, `font-mono`, `ring-offset-obsidian` all generate; `:focus-visible` and the scrollbar fallback sit inside `@layer base` (unlayered would outrank every utility); no `*{scrollbar-width}` rule survives, so `.scrollbar-none` still wins on the compact strip; `forced-colors` outline emitted with `!important`.
- Contrast recomputed independently: every foreground in the shell files clears 7:1 on `#090d16`.
- The new suite was mutation-tested — breaking ARIA attributes, active-state classes, the `:focus-visible` layer placement, the contrast tokens, the modifier guard and the active-tab fallback each produced the expected failures.

### Residual risks

- **The frozen `<intent-contract>` contradicts the amended Design Notes in two places.** Its I/O matrix still specifies `aria-current="page"` and calls the button `+ Project`. The implementation deliberately uses `aria-current="true"` (`page` is a category error on a tab) and `New Project`. This was a knowing deviation, not an oversight; the contract is read-only so it could not be corrected in place.
- **AAA is enforced only across the three shell files.** Nine surface components still carry sub-AAA text and `#020617` panels, leaving a two-tone background until Stories 3.2–3.6 restyle them. Deferred.
- **The global focus ring is header-deep.** Seventeen `focus:outline-none` utilities in out-of-scope components still nullify it. Deferred.
- **`initialLoading` is test-shaped API on a production component.** Behaviour is unchanged (defaults to `true`, `main.jsx` passes nothing), but a named shell export would be cleaner. Deferred.
- **The installed dependency tree does not satisfy `package.json`** (`vite@8.2.0` vs `^6.1.0`), and the new suite's rendering path depends on `vite.runnerImport`. A clean `npm ci` could behave differently. Deferred.
- Responsive layout at the 1280px breakpoint itself was not visually verified — no test can see it.
