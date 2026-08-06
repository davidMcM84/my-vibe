---
baseline_commit: 3aef2796448eb4909a3dacb24cdb3b16a274a721
source_spec: project DB `.vibe/project.db` — `stories.story_key = 'STORY-302'` (`story_02ee24f9`, epic_03 / sprint_01)
---

# STORY-302: Background Workflow Execution Engine & Runner

Status: done

## Story

As a developer,
I want background process execution for `/bmad-create-story`, `/bmad-dev-story`, and `/bmad-code-review`,
so that runs execute asynchronously and log progress.

> This story has no authored markdown spec — it lives in the project database, the same as
> STORY-301. The Story, Acceptance Criteria and persona below are transcribed verbatim from
> `stories` where `story_key = 'STORY-302'`; everything else is the dev record for the
> implementation.

## Acceptance Criteria

1. `triggerWorkflowRun` async function in `server/runner.js`
2. Real-time log capture and `persona_logs` auditing

### Interpretation agreed with the user before implementation

The DB acceptance criteria are two lines, so the two open questions were put to the user and
answered before any code was written:

- **Execution model** — the runner spawns a *real* external agent CLI. Both **Antigravity** and
  **Claude Code** must be launchable, with the model selectable per run. No simulated execution
  path: if the configured binary is absent the run fails and says so.
- **Log transport** — logs are appended to `workflow_runs.logs` as they arrive *and* pushed live
  over a dedicated **SSE** endpoint.

## Tasks / Subtasks

- [x] Task 1: Agent command registry with model choice (`server/runner.js`) (AC: #1)
  - [x] Subtask 1.1: Map `runner_agent` → executable + argument template for `antigravity` and `claude-code`, interpolating the selected `{model}`.
  - [x] Subtask 1.2: Allow every command and argument list to be overridden per agent by environment variable, so an installed CLI whose flags differ needs no code change.
  - [x] Subtask 1.3: Resolve the executable across `PATH` and, on Windows, `PATHEXT`, so a `.cmd` shim is found, and spawn `.cmd`/`.bat` through a shell as Node requires.
  - [x] Subtask 1.4: Deliver the assembled prompt on **stdin**, never as a command-line argument, and validate every interpolated argument against a safe character set.
- [x] Task 2: Background execution engine (`server/runner.js`) (AC: #1, #2)
  - [x] Subtask 2.1: Insert the `RUNNING` row and return it immediately; the child process outlives the call.
  - [x] Subtask 2.2: Assemble the workflow directive (`/bmad-create-story`, `/bmad-dev-story`, `/bmad-code-review`) from live DB context and feed it to the child.
  - [x] Subtask 2.3: Map exit status to `COMPLETED` / `FAILED`, and report a missing binary as an actionable failure naming the override variable.
  - [x] Subtask 2.4: Enforce a wall-clock timeout and support explicit cancellation, including killing every live child on server shutdown.
- [x] Task 3: Real-time log capture and persona auditing (`server/runner.js`) (AC: #2)
  - [x] Subtask 3.1: Append `stdout`/`stderr` to `workflow_runs.logs` incrementally as the process emits them, coalescing writes without withholding data.
  - [x] Subtask 3.2: Emit `log` and `status` events on a shared bus for live subscribers.
  - [x] Subtask 3.3: Write a `persona_logs` row on every terminal state, with the persona derived from the workflow name.
- [x] Task 4: SSE stream endpoint (`server/index.js`) (AC: #2)
  - [x] Subtask 4.1: `GET /api/workflow-runs/:id/stream` emitting `snapshot`, `log` and `status` events, closing on terminal state.
  - [x] Subtask 4.2: Heartbeat, client-disconnect teardown, and a 404 for an unknown run id.
  - [x] Subtask 4.3: Add `GET /api/workflow-runs/:id` so a client can poll or re-sync without a stream.
- [x] Task 5: Tests (`test/workflow-runner.test.js`) (AC: #1, #2)
  - [x] Subtask 5.1: Drive a fake CLI through the environment overrides so real spawning is exercised with no agent installed.
  - [x] Subtask 5.2: Cover lifecycle, incremental capture, exit codes, missing binary, timeout, cancellation, audit rows and the SSE endpoint.
  - [x] Subtask 5.3: Full regression suite green.

### Review Findings

- [x] [Review][Patch] Synchronous process exit prevents child process cleanup and leaves DB runs stuck in RUNNING on server shutdown [`server/index.js:1401-1403`, `server/runner.js:368-381`]
- [x] [Review][Patch] Unhandled SSE stream `res.write` errors and heartbeat interval exception can crash Node server process [`server/index.js:849-884`]
- [x] [Review][Patch] Unhandled stream errors on `child.stdout` and `child.stderr` streams [`server/runner.js:495-498`]
- [x] [Review][Patch] SQLite string concatenation NULL poisoning risk in `flushLog` (`logs = logs || ?`) [`server/runner.js:285-295`]
- [x] [Review][Patch] Prompt delivery via `promptVia: 'arg'` bypasses safe character validation and stdin requirement [`server/runner.js:217`, `server/runner.js:414`]
- [x] [Review][Patch] Divergence between prompt assigned persona and terminal `persona_logs` audit persona [`server/runner.js:458`, `server/runner.js:524`]
- [x] [Review][Patch] Windows executable resolution shadowed by extensionless file in PATH [`server/runner.js:145-147`]
- [x] [Review][Patch] Environment variable args parsing breaks on non-string JSON values or quoted arguments [`server/runner.js:114-123`, `server/runner.js:312-322`]
- [x] [Review][Patch] Late asynchronous log flushes scheduled after terminal state / final SSE status event [`server/runner.js:480-508`]
- [x] [Review][Defer] Unbounded log accumulation on runs list & SSE snapshot [`server/runner.js:480-508`, `server/index.js:802-868`] — deferred, pre-existing (recorded in deferred-work.md)

## Dev Notes

### Architecture & Technical Stack Compliance

- **AD-1**: `.vibe/project.db` is resolved from `process.cwd()`. The runner inherits that root as the
  child process working directory, so a spawned agent operates on the project being served.
- **AD-2**: The new REST routes keep the `{ ok, data }` / `{ ok, error }` envelope. The SSE route is
  necessarily outside it — it is a `text/event-stream`, not a JSON document — but every event body
  is JSON so clients parse one shape.
- **AD-6**: Every terminal run state leaves a `persona_logs` row.

### Existing code this story replaces

`server/runner.js` arrived with the STORY-301 commit as a placeholder: a `setTimeout(…, 150)` that
wrote canned log lines, mutated `tasks` rows directly to fake progress, and flushed the whole log
blob once at the end. No process was spawned and nothing was captured in real time. The exported
signature and the two call sites are preserved; the body is replaced.

### Contract preserved

- `triggerWorkflowRun({ projectId, storyId, workflowName, runnerAgent, runnerModel })` still returns
  a promise for the `workflow_runs` row, still throws on an unknown `storyId`.
- `POST /api/stories/:id/run-workflow` (201) and `GET /api/stories/:id/workflow-runs` unchanged.
- The status-change auto-trigger at `server/index.js` still fires from `workflow_configs`.

### Operational notes

- `MYVIBE_RUNNER_DISABLED=1` records the run as `CANCELLED` with an explanatory log and spawns
  nothing. The test suite sets it wherever a suite mutates story status through the API, so a
  regression run never launches a real agent.
- Because the auto-trigger is live, dragging a Kanban card now launches a real, billable agent
  process whenever the matching `workflow_configs` row has `auto_trigger = 1`.
- The `antigravity` argument template is a best-effort default; its flags are unverified against a
  real installation and are expected to be corrected via `MYVIBE_RUNNER_ANTIGRAVITY_ARGS`.

## Dev Agent Record

### Agent Model Used

- Claude Opus 5 (1M context) — story implementation

### Debug Log References

- STORY-302 has no markdown spec; the story is a row in `.vibe/project.db`. `baseline_commit` was
  captured from a real `git rev-parse HEAD` (`3aef279`) rather than the `NO_VCS` placeholder earlier
  stories carry. The artifact filename deliberately avoids the `N-M-slug.md` convention: the DB epic
  numbering and the markdown epic numbering are different tracks, and `3-2-…` is already taken by
  "Project & Sprint Metrics Overview Surface".
- Red phase measured: 33 failing / 0 passing before implementation, 34 passing / 0 failing after.
- **Windows forced the prompt onto stdin.** An agent installed via npm is a `.cmd` shim, and since
  the 2024 argument-injection fix Node refuses to spawn `.cmd`/`.bat` with `shell:false`. A shell is
  therefore unavoidable on Windows, which makes every argv entry a cmd.exe parsing hazard. Routing
  the multi-kilobyte directive through stdin leaves only short values (`--model <name>`) on the
  command line, and those are validated against `SAFE_ARG` before interpolation. `{prompt}` in an
  argv template is still supported, but only when the resolved binary needs no shell.
- `child.kill()` on Windows terminates the shim and can orphan the agent underneath it, so
  cancellation and timeout go through `taskkill /T /F` by pid, with `child.kill()` as the fallback.
- The SSE route attaches its bus listeners *before* reading the snapshot and buffers what arrives
  until the snapshot has been written. Subscribing after the read would drop any chunk emitted in
  the gap; subscribing before without the buffer would let a `log` event precede the `snapshot` it
  belongs to.
- Double-finalize protection lives on the run's state object, not in a module-level `Set`. A child
  can emit both `error` and `close`, and both handlers close over that state — a `Set` keyed by run
  id would have worked equally well but grown for the life of the process.
- One full-suite run in three reported `520/521`, failing `logs & sql :: the maximum page a caller
  can request stays bounded`. That file passes 82/82 in isolation, and the failure is the
  wall-clock render ceiling already recorded in `deferred-work.md` under STORY-301 as
  CPU-contention-sensitive and pre-existing. Nothing in this story touches that render path.

### Completion Notes List

- **The placeholder runner is gone.** `triggerWorkflowRun` now resolves an installed CLI, spawns it
  as a background child process, and lets the exit status decide the verdict. The previous body
  faked progress by mutating `tasks` rows on a 150ms timer; no such write remains, because what the
  agent does to the database is now the agent's business.
- **Both agents are first-class, with the model chosen per run.** `RUNNER_AGENTS` ships
  `claude-code` → `claude -p --model {model}` and `antigravity` → `antigravity -p --model {model}`.
  Every command and argument template is overridable through `MYVIBE_RUNNER_<AGENT>_COMMAND` /
  `_ARGS`, so an agent whose flags differ — or an agent not in the table at all — is configuration,
  not a code change. An unknown agent's error message names the exact variable to set.
- Executables are resolved the way a shell would, walking `PATH` and, on Windows, `PATHEXT`, so a
  `.cmd` shim is found and marked as needing a shell.
- **Log capture is genuinely incremental.** stdout and stderr are appended to `workflow_runs.logs`
  on a 60ms coalescing timer and emitted on `runnerEvents` immediately. A test asserts the first
  line is readable from the table *while the run is still `RUNNING`*, which the old single-flush
  implementation could not satisfy.
- **`GET /api/workflow-runs/:id/stream`** serves `snapshot` → `log`* → `status` and closes on the
  terminal event. Chunks are JSON-encoded onto a single `data:` line so output containing newlines
  can never forge an event boundary. A client connecting after the run finished gets the same
  sequence from the database, so live and historical runs share one code path.
- Failure modes are all reported as a `FAILED` run carrying an explanation, never as a rejected
  promise — the one exception is an unknown story, where there is nothing to attach a run to, and a
  test asserts no orphan row is left behind.
- Runs are bounded by a 30-minute default budget (`MYVIBE_RUNNER_TIMEOUT_MS`), can be cancelled, and
  are all killed when the server shuts down so no headless agent is left running against the project.
- **Safety valve:** `MYVIBE_RUNNER_DISABLED` records a run as `CANCELLED` without spawning. Every
  spawned child inherits it, so an agent driving this same REST API cannot cascade into further
  agent launches. The nine test suites that boot a server now set it, because a story status change
  auto-triggers a real CLI and `claude` *is* installed on this machine — without the flag a
  regression run would have launched real, billable agent sessions.
- `test/workflow-runner.test.js` grew from 2 tests to **34 across 5 suites**. They drive the
  production spawn path against a fake CLI registered through the same env overrides an operator
  would use, so no agent needs to be installed to exercise real process execution. The file chdir's
  into a temp directory before requiring `server/db.js`, leaving the developer's live database alone.
- Full regression: **521 tests, 521 pass, 0 fail** (2 of 3 consecutive runs; see the debug log for
  the third). `npm run build` succeeds.

### File List

- `_bmad-output/implementation-artifacts/story-302-background-workflow-execution-engine-and-runner.md` (NEW)
- `_bmad-output/implementation-artifacts/deferred-work.md` (UPDATE)
- `server/runner.js` (UPDATE)
- `server/index.js` (UPDATE)
- `test/workflow-runner.test.js` (UPDATE)
- `test/api-regeneration.test.js` (UPDATE)
- `test/entity-apis.test.js` (UPDATE)
- `test/invariants-sql-api.test.js` (UPDATE)
- `test/logs-sql-surfaces.test.js` (UPDATE)
- `test/persona-logs-api.test.js` (UPDATE)
- `test/project-scaffolding-ui.test.js` (UPDATE)
- `test/story-task-api.test.js` (UPDATE)
- `test/workflow-configs-api.test.js` (UPDATE)
- `test/workflows-prompt-surfaces.test.js` (UPDATE)
- `MYVIBE.md` (REGENERATED — not hand-edited; the prompt bridge re-renders from the live schema on
  every `initDb()`, so moving STORY-302 out of the backlog changed its generated date and story
  counts)

## Change Log

| Date | Change |
| --- | --- |
| 2026-08-06 | Story artifact authored from the DB record; execution model and log transport confirmed with the user. |
| 2026-08-06 | Replaced the placeholder runner with real background CLI execution: agent/model command registry with environment overrides, PATH/PATHEXT resolution, stdin-delivered directives, timeout, cancellation and shutdown cleanup. |
| 2026-08-06 | Added incremental log capture into workflow_runs.logs, a runnerEvents bus, persona_logs auditing on every terminal state, GET /api/workflow-runs/:id and the SSE stream endpoint. |
| 2026-08-06 | Expanded test/workflow-runner.test.js from 2 to 34 tests against a fake CLI; disabled the runner in the nine suites that boot a server. Full suite 521/521; build verified. |
</content>
