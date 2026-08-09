---
title: 'Target Project Directory Resolution for MYVIBE.md and Code Runner'
type: 'bugfix'
created: '2026-08-08'
status: 'done'
baseline_commit: 'cc95b4013d8c0795b37d6714004475bc991a4ac0'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** When a new project is created or initialized, `MYVIBE.md` is generated in `process.cwd()` (overwriting the `MYVIBE.md` file in the MyVibe source repository). Additionally, agent runner workflow executions run in `process.cwd()` instead of operating inside the target project directory.

**Approach:** Dynamically resolve the target project's directory for prompt bridge generation (`MYVIBE.md`), prompt reader endpoint (`/api/myvibe-md`), agent workflow runner execution (`cwd`), and CLI initialization, ensuring all files and code changes target the project directory rather than the MyVibe source directory.

## Boundaries & Constraints

**Always:** 
- `MYVIBE.md` must be written to `<project_directory>/MYVIBE.md` whenever the target/active project has a valid `directory` set.
- Agent runner processes must execute with `cwd` set to the target project directory.
- `GET /api/myvibe-md` must read from the active project's directory when set.
- Fall back gracefully to `process.cwd()` when `directory` is unlinked or invalid.

**Ask First:**
- None.

**Never:**
- Never overwrite `MYVIBE.md` in the MyVibe source repository when an active project has its own target directory.
- Never crash if a project's `directory` path does not exist on disk (fall back safely).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Active Project with Directory | Project `directory` = `/path/to/target` | `MYVIBE.md` generated at `/path/to/target/MYVIBE.md`; runner `cwd` = `/path/to/target` | N/A |
| Unlinked Active Project | Project `directory` = null | `MYVIBE.md` generated at `process.cwd()/MYVIBE.md`; runner `cwd` = `process.cwd()` | N/A |
| Missing/Invalid Directory | Project `directory` = `/nonexistent/path` | Falls back safely to `process.cwd()` | Degrades gracefully without crash |

</frozen-after-approval>

## Code Map

- `server/prompt-generator.js` -- Resolves default `outputPath` for `generateMasterPrompt` to active project's `directory` if set.
- `server/index.js` -- Updates `GET /api/myvibe-md` to resolve `MYVIBE.md` path from active project's directory.
- `server/runner.js` -- Sets spawned process `cwd` to target project's `directory`.
- `bin/myvibe.js` -- Sets `directory` column to `process.cwd()` on CLI project initialization.
- `test/target-project-dir.test.js` -- Integration tests for project directory resolution and `MYVIBE.md` targeting.

## Tasks & Acceptance

**Execution:**
- [x] `server/prompt-generator.js` -- Update `generateMasterPrompt` default `outputPath` resolution to check active project `directory`.
- [x] `server/index.js` -- Update `GET /api/myvibe-md` to resolve `filePath` from active project `directory`.
- [x] `server/runner.js` -- Update process spawn `cwd` to check `targetProject` directory before fallback.
- [x] `bin/myvibe.js` -- Include `directory` in CLI project insertion.
- [x] `test/target-project-dir.test.js` -- Add tests verifying `MYVIBE.md` creation and runner `cwd` resolution.

**Acceptance Criteria:**
- Given an active project with a linked directory `D:/TargetProject`, when `regeneratePromptBridge` or `/api/projects/init` is called, then `MYVIBE.md` is created at `D:/TargetProject/MYVIBE.md`.
- Given an active project with a linked directory `D:/TargetProject`, when `GET /api/myvibe-md` is requested, then the content of `D:/TargetProject/MYVIBE.md` is returned.
- Given a workflow run triggered for a project with directory `D:/TargetProject`, when the runner spawns the agent process, then `cwd` is set to `D:/TargetProject`.

## Design Notes

When `outputPath` is not passed to `generateMasterPrompt(db, outputPath)`, query:
`SELECT directory FROM projects WHERE status = 'ACTIVE' ORDER BY rowid DESC LIMIT 1`
If `project.directory` exists on disk, `outputPath = path.join(project.directory, 'MYVIBE.md')`.

In `server/runner.js`, `cwd` is determined by:
1. `process.env.MYVIBE_RUNNER_CWD`
2. `targetProject`'s `directory` from `projects` table
3. Active project's `directory` from `projects` table
4. `process.cwd()`

## Verification

**Commands:**
- `node --test test/target-project-dir.test.js` -- expected: all target project directory tests pass.
- `npm test` -- expected: full test suite passes.

## Suggested Review Order

**MYVIBE.md Generator & Reader Path Resolution**

- Resolves default `outputPath` to active project's directory when set and valid on disk
  [`prompt-generator.js:101`](../../server/prompt-generator.js#L101)

- Resolves `filePath` for prompt inspection from active project's directory
  [`index.js:1826`](../../server/index.js#L1826)

**Code Runner CWD Resolution**

- Spawns agent processes with `cwd` set to target project's directory
  [`runner.js:751`](../../server/runner.js#L751)

- Saves `process.cwd()` into `directory` column on CLI initialization
  [`myvibe.js:218`](../../bin/myvibe.js#L218)

**Tests**

- Integration test suite for target project directory resolution
  [`target-project-dir.test.js:1`](../../test/target-project-dir.test.js#L1)

