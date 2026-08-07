---
title: 'Fix Server Startup ReferenceError Crash'
type: 'bugfix'
created: '2026-08-07'
status: 'done'
route: 'one-shot'
---

# Fix Server Startup ReferenceError Crash

## Intent

**Problem:** `npm run server` crashed on startup with `ReferenceError: TERMINAL_RUN_STATUSES is not defined` at `server/runner.js:57`.

**Approach:** Require `TERMINAL_RUN_STATUSES` from `./run-status` at the top of `server/runner.js`.

## Suggested Review Order

1. [`../../server/runner.js`](../../server/runner.js#L44) -- Import `TERMINAL_RUN_STATUSES` from `./run-status` to resolve undefined variable reference.
