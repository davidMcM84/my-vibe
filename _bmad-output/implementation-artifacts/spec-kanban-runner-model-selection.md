---
title: 'Kanban runner honours the selected agent and model'
type: 'bugfix'
created: '2026-08-06'
status: 'done'
review_loop_iteration: 2
baseline_commit: '54701ae'
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Running a BMAD workflow from the Kanban drawer spawns whatever model the story held at page load, not the one the user just picked — `KanbanTab` PUTs the change but never tells `App`, so the parent `stories` array stays stale and reopening the drawer resurrects the old value. Nothing validates model IDs, so a retired ID such as `claude-3-5-sonnet` persists in SQLite indefinitely and is faithfully handed to the agent CLI, which exits 1.

**Approach:** Make one JSON catalogue the single source of truth for agents, their selectable models, and each agent's default. Derive the drawer's story from the parent array by id instead of snapshotting it, so a selection can never go stale. Validate model and agent at the HTTP boundary against the catalogue, and rewrite already-stored unknown values to their agent's default on startup.

## Boundaries & Constraints

**Always:**
- The catalogue is the only place agent ids, model ids, labels, and defaults are written. No component, route, or seed re-types a model string literal.
- The catalogue must contain every model already in successful use — notably `gemini-3.6-flash`, the server/DB seed default. Omitting it would invalidate working configs on the next boot.
- Rejections use the house pattern: a `{ value } | { error }` reader, then `sendErr(res, 400, ...)`, matching `readStatus` in `server/index.js:95`.
- The startup repair is idempotent and touches only rows whose value is not in the catalogue.

**Ask First:**
- Adding, removing, or renaming any model id in the catalogue beyond the `claude-fable` → `claude-fable-5` correction.
- Any change to `workflow_runs` rows.

**Never:**
- Do not rewrite `workflow_runs` history — it is the audit trail; a failed run must keep the exact model string it was spawned with.
- Do not validate inside `triggerWorkflowRun`; validation belongs at the API boundary so the runner's unit tests keep exercising arbitrary model strings.
- Do not fix the `custom` agent's missing runner registration (`RUNNER_AGENTS` in `server/runner.js:57` has no `custom` entry, so it needs `MYVIBE_RUNNER_CUSTOM_COMMAND`). Out of scope — catalogue it as a valid agent and leave the env-override behaviour alone.
- No new dependencies, no jsdom/testing-library/vitest.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Selection survives reopen | Drawer open, agent switched to `claude-code`; drawer closed and reopened | Selects show `claude-code` / `claude-opus-5`; Run posts the same | N/A |
| Run uses live value | Story's model changed, then Run clicked without reload | POST body carries the new model | N/A |
| Unknown model rejected | `PUT /api/stories/:id` with `assigned_model: 'claude-3-5-sonnet'` | HTTP 400, `{ok:false,error}`, row unchanged | 400, message names the allowed models |
| Unknown agent rejected | `PUT /api/workflow-configs` with `runner_agent: 'gpt-runner'` | HTTP 400, row unchanged | 400 |
| Agent switch resets model | Agent changed to `claude-code` while model is a Gemini id | Model becomes that agent's default | N/A |
| Omitted field | PUT without `assigned_model` | Existing value preserved | N/A |
| Stored bad value repaired | DB holds `assigned_model: 'claude-3-5-sonnet'`; server starts | Row becomes the agent's default; second boot changes nothing | N/A |
| Audit trail preserved | `workflow_runs` holds a failed `claude-3-5-sonnet` run | Row untouched by the repair | N/A |

</frozen-after-approval>

## Code Map

- `shared/runner-catalog.json` -- NEW. Agents, their models, and per-agent default. `require()`d by CJS server, `import`ed by Vite (native JSON, no loader needed).
- `src/components/KanbanTab.jsx` -- root cause. `agentModelsMap:30`, snapshot `setSelectedStory(story):160`, local-only merge `:102`, run buttons `:343`/`:350`, card fallback `:155`.
- `src/App.jsx` -- owns `stories` + `refreshData:131`; `handleUpdateStoryStatus:161` is the pattern to mirror for a new agent/model handler.
- `src/components/WorkflowsTab.jsx` -- second copy of the model list as raw `<option>`s `:568-580`; fallback `:508-510` uses `gemini-3.6-flash`, which its own list omits.
- `server/index.js` -- `readStatus:95` (shape to mirror); mutation sites `:665-666`, `:737-738`, `:772-773`.
- `server/db.js` -- migrations `:190-206` run before seeding; seed defaults `:262-263`.
- `test/workflow-configs-api.test.js` / `test/entity-apis.test.js` -- 400-rejection loop pattern.
- `test/workflows-prompt-surfaces.test.js` -- `vite.runnerImport` + `renderToStaticMarkup` harness to copy for the first KanbanTab test.

## Tasks & Acceptance

**Execution:**
- [x] `shared/runner-catalog.json` -- create; agents `antigravity` (default `gemini-3.6-flash`), `claude-code` (default `claude-opus-5`), `custom`; each with `{id,label}` model list. Correct `claude-fable` → `claude-fable-5`.
- [x] `server/model-catalog.js` -- create; load the JSON and export `isKnownAgent`, `isKnownModel`, `defaultModelFor`, `readRunnerAgent`, `readRunnerModel` returning `{ value } | { error }`.
- [x] `server/index.js` -- apply the readers to `PUT /api/stories/:id`, `PUT /api/workflow-configs`, `POST /api/stories/:id/run-workflow`; replace inline `'gemini-3.6-flash'` fallbacks with `defaultModelFor(agent)`.
- [x] `server/db.js` -- add a startup repair after the column migrations: rewrite unknown `stories.assigned_agent/assigned_model` and `workflow_configs.runner_agent/runner_model` to catalogue defaults. Leave `workflow_runs` alone.
- [x] `src/App.jsx` -- add `handleUpdateStoryAgentModel` (PUT then `refreshData()`); pass to `KanbanTab`.
- [x] `src/components/KanbanTab.jsx` -- hold `selectedStoryId` and derive `selectedStory` from `stories` by id; drop the local merge; build agent/model options and all fallbacks from the catalogue; route the PUT through the new prop.
- [x] `src/components/WorkflowsTab.jsx` -- render agent and model `<option>`s from the catalogue; drop the hardcoded lists and the `gemini-3.6-flash` fallback literal.
- [x] `test/workflow-runner.test.js` -- the HTTP case at `:547` posts `runner_model: 'm1'`, which now 400s. Change it to a catalogue model. Leave the direct `triggerWorkflowRun` unit cases on `'m1'`/`'model-x'` untouched.
- [x] `test/runner-model-catalog.test.js` -- create; cover every row of the I/O matrix: the two rejection cases, field omission, idempotent repair, and `workflow_runs` immutability.
- [x] `test/kanban-model-selection.test.js` -- create; render `KanbanTab` via the `vite.runnerImport` harness and assert the selected model reaches the markup and survives a reopen.

**Beyond the planned list (recorded during implementation):**
- [x] `src/runner-catalog.js` -- create. Unplanned. The ESM adapter over the same JSON, so `KanbanTab` and `WorkflowsTab` share one derivation instead of one component importing from the other. Exports `AGENT_OPTIONS`, `modelsForAgent`, `defaultModelFor`, `resolveAgentId`, `resolveModelId`.
- [x] `test/workflow-configs-api.test.js:303` -- unplanned edit. The case PUT `runner_agent: 'claude'` (never a real runner id; the agent is `claude-code`) and asserted 200. The frozen matrix requires unknown agents to 400 on that route, so the payload and assertion were corrected to `claude-code`.

**Acceptance Criteria:**
- Given a story whose stored model is stale, when the user changes the model and clicks Run without reloading, then the POST body carries the newly selected model.
- Given any agent, when its option list is rendered in either the Kanban drawer or the Workflows matrix, then both lists come from the catalogue and are identical for that agent.
- Given a database holding an unknown model id, when the server starts twice, then the first boot rewrites it to the agent's default and the second boot writes nothing.
- Given the full suite, when `npm test` runs, then all previously passing tests still pass.
- Given a story assigned to one agent, when a model belonging only to a different agent is submitted, then the API rejects it — the server narrows to the selected agent's list exactly as the dashboard does.

## Spec Change Log

### 2026-08-06 — review iteration 1

**Triggering finding (high).** Both review passes independently found that model validation was implemented against the *union* of all agents' models (`server/model-catalog.js` `MODEL_IDS`), while the dashboard's `resolveModelId` narrows to the selected agent's own list. Verified: `readRunnerModel` accepts `claude-opus-5` for an `antigravity` story, while `isKnownModel('claude-opus-5','antigravity')` is `false`. The row stores `claude-opus-5`, the drawer displays `gemini-3.6-flash`, and the status auto-trigger at `server/index.js:718` spawns antigravity with `--model claude-opus-5` — the reported failure class re-entering by a different path. Related cases folded in: an agent-only PUT left the previous agent's model in place, and `repairRunnerSelections` did not narrow per-agent either.

**What was amended.** Nothing inside `<frozen-after-approval>` — every frozen matrix row still holds, because per-agent validation is strictly stricter than the union. One acceptance criterion was added to pin validation granularity, which the original wording ("validate against the catalogue") left open.

**Known-bad state avoided.** A stored agent/model pair that the UI renders as one thing and the runner spawns as another, with no diagnostic at any layer.

**Workflow deviation (human decision).** The `bad_spec` route prescribes reverting the code and re-deriving it. The human chose to patch in place, because the implementation had already been verified end-to-end against a copy of the live database and a revert would discard that evidence. The twelve `patch`-severity findings are therefore applied on top rather than re-derived.

**KEEP — must survive any future re-derivation:**
- `KanbanTab` holding only `selectedStoryId` and deriving the row from `stories`. This is the root-cause fix; never reintroduce a snapshotted row.
- `shared/runner-catalog.json` as JSON, consumed natively by both the CJS server and Vite.
- `repairRunnerSelections` excluding `workflow_runs` and leaving `updated_at` untouched — both verified against a copy of the live database (19 runs, 2 retired-id rows, all preserved).
- Repairing an unknown model to *the repaired agent's* default rather than a global one: `claude-3-5-sonnet` on a `claude-code` story became `claude-opus-5`, keeping the valid agent.

### 2026-08-06 — review iteration 2

**Triggering findings.** A second adversarial pass over the patched diff found the per-agent fix incomplete on three paths where an agent and a model could still be sourced independently. All three were confirmed by reading the code and then by live request:

1. `POST /api/stories/:id/run-workflow` — naming `runner_agent` in the body without a `runner_model` fell back to the *story's* stored model, so a `claude-code` run inherited `gemini-3.5-low`. This is the route that actually spawns a process.
2. `PUT /api/stories/:id` — the reset condition was `provided(assigned_agent) && !provided(assigned_model)`, which did not check the agent had *changed*. Re-sending the agent a story already had wiped a deliberate non-default model, returning 200 as if nothing happened. This was a regression introduced by iteration 1's own fix.
3. `server/runner.js` — `runnerModel = DEFAULT_RUNNER_MODEL` as a destructuring default resolved the model before the agent was known, so an omitted model paired any agent with the default agent's model.

**What was amended.** One principle replaced three special cases: **the fallback is validated, not just the supplied value.** A stored model is carried across only when the effective agent can actually run it (`isKnownModel(stored, agent)`), otherwise that agent's default is used. The destructuring default was removed so the agent-aware line is the only place a model is resolved.

**Known-bad state avoided.** A run spawning a model from one agent under a different agent's CLI — the original failure, reachable through three routes that iteration 1 left open.

**KEEP (in addition to iteration 1):**
- Fallback validation, not just input validation. Any future reader/route must resolve the agent first and then test the fallback against it.
- No destructuring default for `runnerModel` in `triggerWorkflowRun`.
- Regression coverage for all three: agent-in-body-without-model, same-agent PUT preserving a non-default model, and changed-agent PUT dropping the old one.

## Suggested Review Order

**The contract**

- One JSON file both halves read natively; every id, label and default lives here.
  [`runner-catalog.json:1`](../../shared/runner-catalog.json#L1)

**Server validation — the core of the change**

- Narrows to the selected agent's own list; falls back to the union only for env-registered agents.
  [`model-catalog.js:159`](../../server/model-catalog.js#L159)

- Agent resolved first, because the model is validated against *it*.
  [`index.js:672`](../../server/index.js#L672)

- The load-bearing line: the fallback is validated too, so a stale pair cannot survive a PUT.
  [`index.js:682`](../../server/index.js#L682)

- Same rule on the route that actually spawns the process.
  [`index.js:831`](../../server/index.js#L831)

- Defaults against the agent that will run it, not the default agent's model.
  [`runner.js:444`](../../server/runner.js#L444)

**Stored data**

- Repairs unknown ids to the repaired agent's default; transactional, canonicalising, logged.
  [`db.js:297`](../../server/db.js#L297)

- `workflow_runs` deliberately absent — the audit trail must keep what was actually spawned.
  [`db.js:272`](../../server/db.js#L272)

**The original bug — stale UI state**

- Holds only the id; the row is derived, so a selection can never go stale.
  [`KanbanTab.jsx:21`](../../src/components/KanbanTab.jsx#L21)

- Every read — badge, selects, Run buttons — now sees this one live row.
  [`KanbanTab.jsx:22`](../../src/components/KanbanTab.jsx#L22)

- The owner performs the mutation and re-reads, so the drawer has no copy to fall behind.
  [`App.jsx:181`](../../src/App.jsx#L181)

- Client-side resolution, mirroring the server's per-agent narrowing.
  [`runner-catalog.js:49`](../../src/runner-catalog.js#L49)

**Tests**

- Cross-family rejection, agent-only PUT, per-agent repair, catalogue-shape guard.
  [`runner-model-catalog.test.js:1`](../../test/runner-model-catalog.test.js#L1)

- Renders the real drawer and asserts the selection survives a reopen.
  [`kanban-model-selection.test.js:1`](../../test/kanban-model-selection.test.js#L1)

## Design Notes

`selectedStory` is currently a **snapshot** (`setSelectedStory(story)` at `:160`) that is patched locally at `:102` and never reconciled. Deriving it instead removes the bug class rather than patching one instance:

```js
const [selectedStoryId, setSelectedStoryId] = useState(null);
const selectedStory = stories.find((s) => s.id === selectedStoryId) || null;
```

Every read — badge, selects, Run buttons — then sees the same live row, and `refreshData()` after the PUT is the only sync needed.

JSON rather than a `.js` module is deliberate: `server/` is CJS (`require`) and `src/` is ESM under Vite, and a `.json` file is the one format both consume natively with no build step or dual-export shim.

## Verification

**Commands:**
- `npm test` -- expected: 521 existing tests still pass, plus the new files; 0 failures.
- `node -e "const c=require('./shared/runner-catalog.json');console.log(JSON.stringify(c.agents.map(a=>[a.id,a.defaultModel])))"` -- expected: three agents, each default present in its own model list.
- `node -e "require('./server/db')" && node -e "require('./server/db')"` -- expected: run against a copy of `.vibe/project.db` holding a bad model; first run repairs, second is a no-op.

**Manual checks:**
- The `claude-opus-5` path has never been observed succeeding here — the only prior attempt (`run_4917cb1f`) died at `spawn ... ENOENT` before reaching the model, and that executable-resolution bug was fixed separately. After this change, run `/bmad-dev-story` on a `claude-code` story and confirm the log shows `Spawning ...claude.cmd -p --model claude-opus-5` followed by real agent output rather than a model-rejection line.
- Reopen the Kanban drawer after changing the model and confirm the selects still show the new value.
