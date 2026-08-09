---
title: 'Fix App Reset on Clicking MYVIBE.md Bridge Tab'
type: 'bugfix'
created: '2026-08-08'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'cc95b4013d8c0795b37d6714004475bc991a4ac0'
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Clicking the "MYVIBE.md Bridge" navigation tab triggers a `GET /api/myvibe-md` request that regenerates `MYVIBE.md` in the project root directory. Vite's file watcher detects the modification of `MYVIBE.md` and forces a full page reload in the browser, resetting React state and returning the user to the default Overview tab.

**Approach:** Update `vite.config.mjs` to add `server.watch.ignored` patterns covering `**/MYVIBE.md` and runtime state directories (`**/.vibe/**`, `**/_bmad-output/**`) so Vite's dev server does not trigger HMR or full page reloads when `MYVIBE.md` is regenerated.

## Boundaries & Constraints

**Always:** Ensure Vite dev server ignores changes to `MYVIBE.md` and database/generated files so tab state and navigation persist smoothly.

**Ask First:** Modifying server routes or API response contracts outside `vite.config.mjs`.

**Never:** Break Vite dev server proxying to `/api` or existing HMR behavior for React UI components in `src/`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Click MYVIBE.md Bridge Tab | User clicks MYVIBE.md Bridge in Header | MasterPromptTab displays MYVIBE.md content without triggering Vite page reload or resetting tab to Overview | Render error state in tab if backend fetch fails |

</frozen-after-approval>

## Code Map

- `vite.config.mjs` -- Configures Vite dev server settings, including proxying and watcher ignore patterns.
- `src/components/Header.jsx` -- Renders navigation tabs including the MYVIBE.md Bridge tab.
- `src/components/MasterPromptTab.jsx` -- Fetches `/api/myvibe-md` upon mounting, triggering prompt regeneration on the server.

## Tasks & Acceptance

**Execution:**
- [x] `vite.config.mjs` -- Add `server.watch.ignored` array including `**/MYVIBE.md`, `**/.vibe/**`, `**/_bmad-output/**` -- Prevents Vite dev server from triggering full page reloads when `MYVIBE.md` or runtime database files are modified.

**Acceptance Criteria:**
- Given the user is on any tab in the dashboard, when they click the "MYVIBE.md Bridge" tab, then the MasterPromptTab renders and remains active without resetting the application or reloading the page back to Overview.

## Design Notes

Configuring `server.watch.ignored` in `vite.config.mjs`:
```javascript
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 3000,
    strictPort: true,
    watch: {
      ignored: ['**/MYVIBE.md', '**/.vibe/**', '**/_bmad-output/**'],
    },
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});
```

## Verification

**Commands:**
- `npm test` -- expected: all tests pass.

## Suggested Review Order

**Vite Watcher Configuration**

- Added watcher ignore patterns to prevent full-page reload on MYVIBE.md regeneration
  [`vite.config.mjs:10`](../../vite.config.mjs#L10)

