---
title: 'Kanban runs launch the headless agy CLI instead of the Antigravity IDE'
type: 'bugfix'
created: '2026-08-06'
status: 'done'
review_loop_iteration: 0
baseline_commit: '10adda3'
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Clicking Run in the Kanban opens the Antigravity IDE instead of executing a workflow. `RUNNER_AGENTS.antigravity` (`server/runner.js:68-72`) spawns the command `antigravity`, which on a real install is the IDE launcher (`E:\Programs\Antigravity\bin\antigravity.cmd`); the headless CLI is a different binary, `agy`. Three further defects sit behind it, each verified against the installed CLI: `agy -p` takes its prompt as an **argument** and errors `flag needs an argument: -p` on stdin, so the current `['-p','--model','{model}']` template makes `-p` swallow `--model` and the prompt is silently dropped; every Antigravity model id in `shared/runner-catalog.json` is rejected by `agy` (`gemini-3.6-flash` → `invalid model selection ... requires --effort`); and `agy`'s own `--print-timeout` defaults to 5 minutes, well under the runner's 30-minute budget.

**Approach:** Point the `antigravity` agent at `agy` with an argv template that carries the prompt, the model, a print-timeout derived from the run's own budget, and `--output-format stream-json`. Replace the agent's model list with the ids `agy models` actually reports. Parse the NDJSON stream server-side into readable log lines so the existing log box stays legible and shows progress while the run is alive.

## Boundaries & Constraints

**Always:**
- The agent id stays `antigravity` — it is stored in `stories.assigned_agent`, `workflow_configs.runner_agent`, and `workflow_runs` history. Only its command, argv template, and model list change.
- `shared/runner-catalog.json` remains the sole source of agent ids, model ids, labels, and defaults. No model literal is retyped anywhere else.
- The `--print-timeout` value is derived from the same budget the runner enforces (`timeoutMs` → `MYVIBE_RUNNER_TIMEOUT_MS` → `DEFAULT_TIMEOUT_MS`), never a second hardcoded constant.
- Every command and argv template stays overridable via `MYVIBE_RUNNER_<AGENT>_COMMAND` / `_ARGS`. An operator override that omits `--output-format stream-json` must still produce readable logs.
- A log line that is not parseable JSON is passed through verbatim — a crash banner or usage text must never be swallowed.
- `claude-code` is untouched: `claude -p` genuinely reads stdin and its models are correct.

**Ask First:**
- Adding `agy`'s non-Gemini models (`claude-sonnet-4-6`, `claude-opus-4-6-thinking`, `gpt-oss-120b-medium`) to any agent.
- Any change to `claude-code`'s command, args, or models.
- Any change to `workflow_runs` rows.

**Never:**
- Do not rewrite `workflow_runs` history — it is the audit trail and must keep the exact model string it was spawned with. The startup repair stays limited to `stories` and `workflow_configs`.
- Do not add a browser `EventSource` client or rework the log UI. `KanbanTab.jsx:376` renders `r.logs` as-is and must keep working unchanged.
- Do not put the assembled prompt into `workflow_runs.logs`. The spawn banner logs `spec.args` with `{prompt}` still a placeholder (`server/runner.js:483`); keep it that way.
- No new dependencies. No change to the SSE route — its `JSON.stringify` framing is already NDJSON-safe.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Prompt reaches the CLI | `antigravity` run triggered | argv contains the assembled directive as one entry; nothing is written to the child's stdin | N/A |
| Timeout derived from budget | `timeoutMs: 600000` | argv carries `--print-timeout 570s` — the budget less a child margin, so the CLI reports its own timeout before the kill timer fires | N/A |
| Timeout from env | `MYVIBE_RUNNER_TIMEOUT_MS=90000`, no explicit `timeoutMs` | argv carries `--print-timeout 81s` (same margin rule) | N/A |
| Shell-resolved binary | `agy` resolves to a `.cmd`/`.bat` shim | Run FAILS before spawn; message names the agent's argv template and the `_ARGS` override | `RUNNER_UNSAFE_ARG` |
| stream-json rendered | Child emits the NDJSON events verbatim | Log holds one readable line per event; `text_delta` appears indented under its step | N/A |
| Event split across chunks | One JSON object arrives as two stdout chunks | Rendered once, intact, after the second chunk | N/A |
| Non-JSON output | Child prints `Error: invalid model selection ...` | Line appears verbatim in the log | N/A |
| Trailing partial line | Child exits mid-line | The partial text is flushed to the log before the run is finalized | N/A |
| stderr | Child writes to stderr | Passed through verbatim, never JSON-parsed | N/A |
| Retired model repaired | DB holds `assigned_model: 'gemini-3.6-flash'` | Boot rewrites it to the agent's new default; second boot writes nothing | N/A |
| Retired model rejected | `PUT /api/stories/:id` with `assigned_model: 'gemini-3.5-low'` | HTTP 400, row unchanged, message lists the agent's real models | 400 |

</frozen-after-approval>

## Code Map

- `shared/runner-catalog.json` -- `antigravity` models `:9-15` and `custom` models `:30-36` both hold retired ids; `custom.defaultModel:29` keeps them alive in the union `MODEL_IDS`. Both agents must change or `server/model-catalog.js:86` still accepts them for env-registered runners.
- `server/runner.js` -- `RUNNER_AGENTS:62-73` (the fix); `interpolateArg:171` (needs `{timeout}`); `resolveRunnerCommand:198` (`promptVia:226`, shell guard `:227-232`); the `limit` computation `:512-514` must move **above** the `resolveRunnerCommand` call at `:473`; stdout/stderr wiring `:522-527`; stdin branch `:529-536`; `appendLog:292`; header comments `:9-15`, `:51`, `:57-60` assert prompt-never-in-argv and become wrong.
- `server/model-catalog.js` -- `validateCatalog:57-59` hard-fails boot if `defaultModel` is absent from its own agent's list; `DEFAULT_MODEL:89` **is** antigravity's default, so changing it moves the repo-wide default.
- `server/db.js` -- `repairRunnerSelections:297-334` rewrites only `stories`/`workflow_configs` (`RUNNER_SELECTION_COLUMNS:272-275`), idempotent at `:324`, logs at `:326-330`; seed defaults `:182-183`, `:220`, `:224`, `:361`.
- `src/runner-catalog.js` -- `resolveModelId:49` substitutes the agent's default for any unknown id, so stale rows render as the new default before the boot repair runs.
- `src/components/KanbanTab.jsx:376` -- the only log renderer; a `<pre>` of the raw string. Unchanged by this work.
- `test/runner-model-catalog.test.js` -- `MODELS_IN_USE:41-45` pins all five retired ids; further hardcoded sites `:148-152`, `:197`, `:208`, `:226`, `:235`, `:442`, `:456-459`, `:516`, `:520`, `:610-615`, `:631`, `:694`, `:700`, `:710`, `:717`, `:742`, `:746`, `:766`.
- `test/workflow-runner.test.js` -- fake agents registered via `MYVIBE_RUNNER_*` env only, never PATH (`:78-84`); `.cmd` shim + `{prompt}` guard `:201-213`; blank-model default `:294`. **Correction (found during implementation):** `:579` also hardcodes `gemini-3.6-flash`, and unlike the direct `triggerWorkflowRun` cases it goes through `POST /api/stories/:id/run-workflow`, so the catalogue *does* validate it — the file fails without this site being updated too.
- `test/workflow-configs-api.test.js:282,344` and `test/kanban-model-selection.test.js:89,169` -- hardcoded `gemini-3.6-flash`. **Correction:** `test/workflow-configs-api.test.js:197,221` hold two more, in raw `INSERT` statements that bypass validation. They do not fail, but leaving a retired id in a fixture invites the next reader to treat it as current.

## Tasks & Acceptance

**Execution:**
- [x] `shared/runner-catalog.json` -- replace `antigravity`'s models with the ids `agy models` reports: `gemini-3.6-flash-high|medium|low`, `gemini-3.5-flash-high|medium|low`, `gemini-3.1-pro-high|low`; `defaultModel` becomes `gemini-3.6-flash-high` (agy's own default). Apply the same Gemini ids to `custom`, keeping its two Claude ids, and move its `defaultModel` to `gemini-3.6-flash-high`. Leave `claude-code` alone.
- [x] `server/runner.js` -- point `antigravity` at command `agy` with args `['-p','{prompt}','--model','{model}','--output-format','stream-json','--dangerously-skip-permissions','--print-timeout','{timeout}']` and `promptVia: 'arg'`. Add `timeout` to `interpolateArg`'s value set and thread a resolved `timeoutMs` into `resolveRunnerCommand` as `{timeout}` in Go-duration seconds (e.g. `1800s`); hoist the `limit` computation above the resolve call so one value feeds both the flag and the kill timer. Extend the `RUNNER_UNSAFE_ARG` shell-guard message to name the agent's own template, not just the env override. Correct the header comments that claim the prompt is never passed in argv.
- [x] `server/agent-stream.js` -- create. A stateful NDJSON line formatter: `createStreamJsonFormatter()` returning `{ write(chunk), flush() }` that buffers partial lines, renders `init` / `step_update` / `result` events as readable text, indents `text_delta` under its step, skips `step_type: 'unknown'` events carrying no text, and emits any unparseable line verbatim. No I/O, no db access — a pure text transform so it is unit-testable in isolation.
- [x] `server/runner.js` -- wire the formatter in `triggerWorkflowRun`: apply it to **stdout only** when the resolved argv contains `stream-json` (derived from the args, so an operator override that drops the flag transparently falls back to pass-through), leave stderr raw, and `flush()` any trailing partial line before the run is finalized.
- [x] `test/agent-stream.test.js` -- create. Cover the stream rows of the I/O matrix: full event set rendered, an object split across two `write` calls, a non-JSON line passed through, a trailing partial line released by `flush()`.
- [x] `test/workflow-runner.test.js` -- add coverage for the new spawn shape: `resolveRunnerCommand('antigravity', ...)` yields command `agy`, `promptVia: 'arg'`, a `{prompt}` slot and a `--print-timeout` matching the run's budget; a `.cmd`-resolved `agy` raises `RUNNER_UNSAFE_ARG`; an `_ARGS` override without `{prompt}` does not silently send an empty prompt. Update the blank-model default at `:294` to the new id.
- [x] `test/runner-model-catalog.test.js` -- update every hardcoded id listed in the Code Map to the new catalogue, including `MODELS_IN_USE:41-45` and the rejection-message regexes.
- [x] `test/workflow-configs-api.test.js` / `test/kanban-model-selection.test.js` -- update the four hardcoded `gemini-3.6-flash` sites to the new default.
- [x] `_bmad-output/implementation-artifacts/deferred-work.md` -- mark the entry at `:223` ("the default `antigravity` argument template is unverified against a real installation") resolved by this spec. Do not modify other entries.

**Beyond the planned list (recorded during implementation):**
- [x] `server/runner.js` -- extracted `resolveTimeoutMs()` and `goDurationSeconds()`. Hoisting the `limit` computation was the planned change, but `resolveRunnerCommand` is also called on its own (by the verification command, and by any caller that has no `timeoutMs` to offer), so the resolution rule had to live somewhere both entry points could reach. `goDurationSeconds` clamps to a floor of `1s`: a 400ms budget — which `test/workflow-runner.test.js` uses for the timeout case — would otherwise render as `0s`, and Go reads that as *no* timeout, the opposite of what was asked for.
- [x] `server/runner.js` -- named the argv marker `STREAM_JSON_FORMAT` rather than testing for the literal `'stream-json'` inline, so the flag that selects the formatter and the flag in the agent's template are visibly the same string.
- [x] `shared/runner-catalog.json` -- gave `antigravity` and `custom` their own `$comment` fields. The file's top-level `$comment` invites hand edits, and the two non-obvious rules here (why the effort suffix is part of the id, and why `custom`'s list has to be re-Gemini'd whenever `antigravity`'s is, because `MODEL_IDS` is their union) are exactly what a hand-editor would otherwise undo.
- [x] `test/runner-model-catalog.test.js` -- added a `RETIRED_MODELS` constant and two tests the planned list did not call for: one asserting the effort-less spellings are *gone* (`MODELS_IN_USE` only proves the new ids are present — nothing stopped both spellings coexisting, which would leave a selectable option that fails at spawn), and one pinning `antigravity`'s list to exactly the Gemini ids, which is what enforces the human's exclusion of `agy`'s Claude and GPT models.
- [x] `test/workflow-runner.test.js` -- added a second fake CLI (`FAKE_STREAM_AGENT_SOURCE`) and two end-to-end tests. The planned coverage for the formatter was resolve-time only plus the isolated unit tests; nothing exercised the wiring task, which is where the three failure modes actually live: the prompt reaching argv rather than stdin, `flush()` being called before finalization, and an `_ARGS` override without `--output-format` falling back to pass-through. They also assert the negative the frozen Boundaries name — that the assembled prompt never appears in `workflow_runs.logs`.
- [x] `test/workflow-configs-api.test.js:197,221` -- updated two further hardcoded ids the Code Map missed. They are raw `INSERT`s that bypass validation, so they did not fail; they are fixtures the next reader would take for current ids.

**Review-round fixes (two independent adversarial reviews of the working-tree diff):**

- [x] `server/runner.js` -- an agent whose registry entry declares `promptVia: 'arg'` now fails at resolve time (`RUNNER_PROMPT_SLOT`) when the template in force carries no `{prompt}` slot. Previously `promptVia` was recomputed from the resolved argv and fell back to the registry value, so an `MYVIBE_RUNNER_ANTIGRAVITY_ARGS` override without the slot resolved to `'arg'`, left argv untouched, skipped the stdin branch and closed an empty pipe: the agent ran with no task, exited 0, and the run was recorded COMPLETED. Falling back to stdin is not an option — `agy -p` fails outright on a prompt it finds there — so the only honest answer is to refuse.
- [x] `server/runner.js` -- an argv element that *contains* `{prompt}` without *being* `{prompt}` is refused with the same code. Substitution matches whole elements, so `["--prompt={prompt}"]` handed the CLI the literal placeholder with stdin already closed — the same silent no-op, reached by a template that looks correct.
- [x] `server/runner.js` -- `childTimeoutMs()`: the child's `--print-timeout` is now strictly shorter than the runner's kill timer (10% of the budget held back, capped at 30s, floored so the child always gets ≥ `1s`). Identical deadlines put the child's own timeout and `killChild` in a race, and which one won decided whether the log read `timed out after Nms` or showed a bare non-zero exit. **This diverges from two cells of the frozen I/O matrix**, which were written before the race was noticed: `timeoutMs: 600000` now yields `--print-timeout 570s` (not `600s`) and `MYVIBE_RUNNER_TIMEOUT_MS=90000` yields `81s` (not `90s`). The invariant the matrix was expressing — that the flag is *derived from the same budget the runner enforces, never a second constant* — is intact and is what the tests assert. The frozen block was left untouched; renegotiating those two cells is a human call.
- [x] `server/runner.js` -- `usableTimeoutMs()`: a budget is rejected unless it is finite, positive and inside `setTimeout`'s 32-bit ceiling, falling through to the next source. `Number(env) > 0` admitted `Infinity`, which passed `SAFE_ARG` (letters are allowed) and reached argv as the literal `Infinitys`, and admitted `1e12`, which `setTimeout` clamps into firing on the next tick — killing the run instantly.
- [x] `server/runner.js` -- `wantsStreamJson()` replaces the bare `args.includes('stream-json')` test, matching both `--output-format stream-json` and `--output-format=stream-json`. An operator writing the joined form got raw NDJSON in the drawer with nothing to explain why. Matching the value against its flag also stops an unrelated argument that happens to read `stream-json` from switching the formatter on.
- [x] `server/runner.js` -- `MAX_ARGV_PROMPT_BYTES`: when `promptVia === 'arg'`, the assembled directive is measured before the spawn and the run is finalized FAILED with the actual size and the ceiling in its log. `buildWorkflowPrompt` interpolates `user_story_text` and `acceptance_criteria`, two unbounded user-authored columns, so Windows' 32,767-character command line is reachable by editing a story; over it the spawn fails with an error naming neither the prompt nor its length.
- [x] `server/runner.js` -- header comments: `--dangerously-skip-permissions` now carries the rationale it was the only flag missing (a headless run cannot answer an approval prompt; the human chose it; `claude-code` deliberately carries no equivalent because `claude -p` is already non-interactive), and the file header names the argv exposure tradeoff honestly — the assembled directive is readable in the OS process table for the run's lifetime, which is forced by `agy` having no stdin path, not chosen, and sits oddly against the care taken to keep it out of `workflow_runs.logs`.
- [x] `server/agent-stream.js` -- `extraDetails()`: payload fields a renderer does not model are surfaced rather than dropped. A modelled event type was the one place this module could still swallow output — `{"event":"result","result":{"status":"ERROR","error":"quota exceeded"}}` rendered as `Agent finished: ERROR` and the cause went nowhere, the exact inverse of the pass-through rule the module is built on. Applied to `init`, `step_update` and `result` alike.
- [x] `server/agent-stream.js` -- only a *literal* `step_type: 'unknown'` with no text is dropped. An absent or renamed type was coerced to `'unknown'` and vanished, which is the opposite of how an unrecognised *event* name is treated and would hide a whole class of step after a CLI upgrade.
- [x] `server/agent-stream.js` -- `MAX_PENDING_CHARS` caps the partial-line buffer and releases it with a note. A child emitting a very long line, or none at all, otherwise buffered unbounded in the server's memory.
- [x] `server/agent-stream.js` -- the payload is read as an own property, so `{"event":"constructor"}` no longer resolves to `Object.prototype.constructor`. It fell through to verbatim by luck rather than by design.
- [x] `server/agent-stream.js` -- `plural()`: `1 turns` / `1 tools` read as bugs in a log a human is meant to trust.
- [x] `server/index.js:255,:629` (+ its raw-SQL audit mirror), `server/db.js`, `scripts/seed_deliverables.js`, `scripts/sync_db_stories.js`, `bin/myvibe.js` -- every `INSERT INTO stories` now supplies `assigned_agent`/`assigned_model` from the catalogue. A column DEFAULT is written when the column is created and never revisited, so on any database older than the current catalogue a story created *today* was born holding a retired id that only the next boot's repair undid. The run path survived it (`server/index.js:831` validates the fallback), but until the next boot the row and the drawer disagreed about what Run would spawn — the divergence class the planned work exists to eliminate. No table rebuild was attempted. `bin/myvibe.js` was not on the reviewed list; it is the same INSERT and is fixed here.
- [x] `test/workflow-runner.test.js` -- the "`_ARGS` override without `{prompt}`" case is retargeted at `antigravity`, the only agent where the bug could occur; it previously registered `test-noslot`, which has no `RUNNER_AGENTS` entry and therefore exercised the `|| 'stdin'` branch where the failure is impossible. The stdin-fallback behaviour it was really describing is kept as its own case. Added: the embedded-slot rejection, the timeout margin and the non-finite/over-ceiling budget guards, the joined `--output-format=` spelling, and the argv-size failure.
- [x] `test/workflow-runner.test.js` -- the two I/O-matrix rows that were claimed but unverified are now measured: the stream fake reports its own `stdin-bytes=` count (so "nothing is written to the child's stdin" is a measurement, not an assumption), and a third registration emits a well-formed `result` event on **stderr**, asserted to reach the log byte-for-byte and never to render — while stdout is still rendered in the same run, so the assertion is about the channel and not about the formatter being off.
- [x] `test/workflow-runner.test.js` -- `after()` deletes every `MYVIBE_RUNNER_TEST_*` variable and `MYVIBE_RUNNER_TIMEOUT_MS`. `node --test` shares one process across a file's hooks, so a leaked registration could point another suite's agent at this file's fake CLI.
- [x] `test/agent-stream.test.js` -- the "precondition: unterminated" assertion built two independent formatters and concatenated their empty returns, so it passed for any input and asserted nothing about the formatter under test. It now uses one formatter across write and flush.
- [x] `test/runner-model-catalog.test.js` -- `RETIRED_MODELS` now drives a real repair: one story row per retired spelling is seeded and put through `repairRunnerSelections`, asserted to become `gemini-3.6-flash-high`, with the log naming the value it replaced and the second boot writing nothing. The constant previously only proved those ids would be *rejected*, not that a field database would be *fixed* — and the repair is the entire upgrade path.
- [x] `test/runner-model-catalog.test.js` -- `custom`'s `$comment` claim (its list is the union of the other agents') is now enforced by a test rather than asserted in prose.
- [x] `test/runner-model-catalog.test.js` -- the HTTP block boots against a deliberately *aged* schema: the two runner columns are dropped and re-added with the retired `gemini-3.6-flash` default before the server starts, which is the state every database in the field is in. A new `POST /api/stories` case then proves the insert names the catalogue rather than inheriting that default. Folded into the existing block's fixture rather than given a server of its own — every test there already needs a database whose stored values are catalogue-valid, and this only changes how they came to be that way.

**Observed during verification, not fixed here:** `test/logs-sql-surfaces.test.js:1227` and `:1267` are wall-clock render budgets (one 16ms frame for a 50-entry page; a 150ms regression ceiling for a 500-entry one) measured while `node --test` runs every suite concurrently. On a 24-logical-core machine they fail roughly one run in three — 250-310ms against the 150ms ceiling, where the test's own comment records ~39ms standalone. This is **pre-existing**: it reproduces at the same rate with every test added by this review round skipped (`--test-skip-pattern`), and with the three runner suites excluded entirely it passes every time, so the trigger is suite-wide parallelism rather than any one file. Loosening someone else's deliberate regression ceiling is a judgement call for whoever owns that budget, so it was left alone and is recorded here instead.

**Acceptance Criteria:**
- Given a story assigned to `antigravity`, when Run is clicked, then no IDE window opens and the run log shows `Spawning ...agy.exe -p {prompt} --model ...` followed by rendered agent activity.
- Given a completed `antigravity` run, when its log is read, then it contains readable lines rather than raw NDJSON, and no line contains the assembled prompt text.
- Given the Kanban drawer or the Workflows matrix, when the Antigravity model list is rendered, then it holds exactly the ids `agy models` reports for the families in the catalogue, and both surfaces agree.
- Given the full suite, when `npm test` runs, then every previously passing test still passes.

## Spec Change Log

### 2026-08-06 — review iteration 1 (frozen-block renegotiation, human-authorised)

**Triggering finding.** Both review passes independently found that deriving `agy`'s `--print-timeout` and the runner's `killChild` timer from the same value sets them to the same instant. The child gets no grace to emit a clean timeout result before being killed, so which handler wins — and therefore whether the run reads `timed out after Nms` or a generic non-zero exit — is a race.

**What was amended.** Two cells *inside* `<frozen-after-approval>`, on the human's explicit authorisation: `600000 → 600s` became `570s` and `90000 → 90s` became `81s`. The implementation holds back 10% of the budget, capped at 30s and floored at 1s (`childTimeoutMs`). No other frozen content changed. The frozen Boundaries rule the cells served — that the value is derived from the one budget the runner enforces and never from a second hardcoded constant — is unaffected; the margin is computed from that same budget.

**Known-bad state avoided.** A timed-out run whose recorded status depends on which of two simultaneous timers fires first, with the agent's own diagnostic lost because it was killed mid-report.

**KEEP — must survive any future re-derivation:**
- The child's budget must stay strictly below the runner's kill timer. Never re-derive them to the same value.
- `resolveRunnerCommand` throwing when an agent whose base `promptVia` is `'arg'` resolves to a template with no `{prompt}` slot. Falling back to stdin there is silent prompt loss on a CLI that cannot read stdin — the original defect, re-entering by configuration.
- Story `INSERT`s naming `assigned_agent`/`assigned_model` explicitly. A pre-existing database's column DEFAULT still holds a retired id and cannot be rewritten without a table rebuild.

## Design Notes

`agy` is a real `.exe` (`C:\Users\mcmon\AppData\Local\agy\bin\agy.exe`), so `resolveExecutable` returns `shell: false` and the existing guard at `server/runner.js:227` permits `{prompt}` in argv — there is no shell to interpolate through, and the assembled directive is ~2 KB against Windows' 32,767-char command-line limit. That guard is the reason the shell-shim row is in the matrix: an `agy` installed as a `.cmd` must fail loudly at resolve time, not spawn a broken run.

Observed event shape, for the formatter:

```json
{"event":"init","init":{"model":"...","tools":[...],"permission_mode":"always-proceed"}}
{"event":"step_update","step_update":{"step_index":2,"state":"DONE","step_type":"agent_response","text_delta":"...","duration_seconds":1.9,"usage":{"total_tokens":17003}}}
{"event":"result","result":{"status":"SUCCESS","response":"...","duration_seconds":3.2,"num_turns":1,"usage":{"total_tokens":17105}}}
```

Rendered lines should reuse the existing `stamp()` helper so agent output and the runner's own synthetic lines share one timestamp format. Chunks from `child.stdout` are stream boundaries, not line boundaries, which is why the formatter must carry a partial trailing line forward rather than parsing per chunk.

Deriving "is this stream-json?" from the resolved argv rather than a registry field keeps an operator's `MYVIBE_RUNNER_ANTIGRAVITY_ARGS` override honest: drop the flag and the formatter is bypassed instead of mangling plain text.

## Verification

**Commands:**
- `npm test` -- expected: the full suite passes, including the two new files.
- `agy models` -- expected: every model id under `antigravity` in the catalogue appears in this output.
- `node -e "const{resolveRunnerCommand}=require('./server/runner');console.log(resolveRunnerCommand('antigravity','gemini-3.6-flash-high'))"` -- expected: command ends in `agy.exe`, `shell:false`, `promptVia:'arg'`, args include `{prompt}` and a `--print-timeout` value.
- `node -e "require('./server/db')" && node -e "require('./server/db')"` -- against a copy of `.vibe/project.db` holding a retired id: first run logs a repair, second logs nothing.

**Manual checks:**
- Trigger `/bmad-create-story` from the Kanban on an `antigravity` story: no IDE window appears, and the run's log box fills with rendered `agy` activity while the run is still `RUNNING`.
- Confirm `workflow_runs` rows from before this change still show their original model strings.

## Suggested Review Order

**The fix itself — what actually launches**

- The whole bug in one table: `agy`, not the IDE launcher, and the prompt in argv.
  [`runner.js:131`](../../server/runner.js#L131)

- Every flag justified against the installed CLI, including the risky one.
  [`runner.js:109`](../../server/runner.js#L109)

- The eight ids `agy models` really reports; the effort suffix is part of the id.
  [`runner-catalog.json:6`](../../shared/runner-catalog.json#L6)

**Guards that keep the original defect from re-entering**

- The load-bearing line: no `{prompt}` slot on an arg-only agent is a loud failure, never silent stdin.
  [`runner.js:398`](../../server/runner.js#L398)

- A slot buried in a longer token substitutes nowhere — refuse it rather than pass it through.
  [`runner.js:412`](../../server/runner.js#L412)

- Unbounded story text meets a 32,767-char OS limit; fail with the number, not a spawn error.
  [`runner.js:79`](../../server/runner.js#L79)

**One budget, two deadlines**

- The child's deadline is strictly earlier, so it reports its own timeout before being killed.
  [`runner.js:291`](../../server/runner.js#L291)

- Rejects `Infinity` and anything past `setTimeout`'s 32-bit ceiling before it reaches argv.
  [`runner.js:254`](../../server/runner.js#L254)

**Making NDJSON readable**

- Selected from the resolved argv, so an operator override that drops the flag degrades honestly.
  [`runner.js:316`](../../server/runner.js#L316)

- Stateful because stdout chunks are stream boundaries, not line boundaries.
  [`agent-stream.js:206`](../../server/agent-stream.js#L206)

- Unmodelled fields are surfaced, not dropped — a failing run's cause lives there.
  [`agent-stream.js:78`](../../server/agent-stream.js#L78)

- Unparseable and unknown-event lines pass through verbatim rather than vanishing.
  [`agent-stream.js:169`](../../server/agent-stream.js#L169)

**Stored data**

- A pre-existing DB's column DEFAULT still holds a retired id, so the insert names the catalogue.
  [`index.js:259`](../../server/index.js#L259)

- Same rule on the epic-story route, mirrored into its raw-SQL audit statement.
  [`index.js:640`](../../server/index.js#L640)

**Tests**

- The formatter's edge cases: split events, crash banners, trailing partials, malformed payloads.
  [`agent-stream.test.js:1`](../../test/agent-stream.test.js#L1)

- Spawn shape, the prompt-slot guards, timeout margins, and stdin proven empty.
  [`workflow-runner.test.js:1`](../../test/workflow-runner.test.js#L1)

- Retired ids are gone from the catalogue and rewritten by the boot repair.
  [`runner-model-catalog.test.js:1`](../../test/runner-model-catalog.test.js#L1)
</content>
</invoke>
