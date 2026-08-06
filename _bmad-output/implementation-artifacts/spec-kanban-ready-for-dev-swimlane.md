---
title: 'Kanban Ready-for-Dev Swimlane'
type: 'feature'
created: '2026-08-06'
status: 'done'
review_loop_iteration: 1
baseline_commit: '64070e05a655a488bc83f4dd98b03a6765d2c741'
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The Kanban board renders exactly four columns and buckets cards with `s.status === col.id` (`KanbanTab.jsx:132`), so any story whose status is not one of those four literals vanishes from the board entirely. Two real stories are invisible today: STORY-303 (`ready-for-dev`) and STORY-302 (`COMPLETED`). There is no lane for work that is specified and ready to pick up.

**Approach:** Introduce `READY_FOR_DEV` as a fifth canonical story status with its own board column between Backlog and In Progress, and back every status consumer with one shared catalog + resolver so a stored value can never again fall outside every lane. Normalize the drifted rows on boot.

## Boundaries & Constraints

**Always:**
- `shared/story-statuses.json` is the single source of truth for the status vocabulary, read by both the dashboard (`src/story-statuses.js`) and the server — mirroring the existing `shared/runner-catalog.json` + `src/runner-catalog.js` + `server/model-catalog.js` pattern.
- Every read of a stored status passes through a resolver that returns a known-good value for unknown input (the contract documented at `src/runner-catalog.js:42-48`).
- Normalization is uppercase + `-`/space → `_` + trim, plus an explicit alias map (`COMPLETED` → `DONE`). Preserve `readStatus`'s existing 400-on-unknown behavior for genuinely invalid values.
- Boot-time repair follows `repairRunnerSelections()` (`server/db.js:297-334`): one `db.transaction()`, skip no-op rows, log each repair, idempotent on a second run.
- REST keeps the `{ ok, data }` / `{ ok, error }` envelope (`server/index.js:20-21`).

**Ask First:**
- Changing the default status for new stories away from `BACKLOG`.
- Enabling `auto_trigger` for `READY_FOR_DEV`.
- Any schema change beyond adding rows (no new columns or tables are required).

**Never:**
- Do not touch `workflow_runs.status` — its `COMPLETED` is a run state, not a story state (`server/runner.js:54`). The alias map applies to `stories.status` only.
- Do not repair `epics.status` or `sprints.status`; they are unvalidated by design.
- Do not broaden the master-prompt SQL in `server/prompt-generator.js:84,178` to include the new status. Out of scope, and `test/myvibe-md.test.js:87` pins those query strings.
- Do not add jsdom, testing-library, or vitest. The suite renders via `vite.runnerImport` + `renderToStaticMarkup`.
- Do not backfill historical seed scripts (`scripts/seed_*.js`, `scripts/sync_db_stories.js`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Legacy hyphen row | `stories.status = 'ready-for-dev'` at boot | Repaired to `READY_FOR_DEV`; card appears in the Ready for Dev lane | Logged like a runner repair; never throws |
| Legacy alias row | `stories.status = 'COMPLETED'` at boot | Repaired to `DONE` via alias map | Logged; never throws |
| Repair rerun | Boot a second time on an already-clean DB | Zero UPDATEs, zero logs — fixed point | N/A |
| Tolerant PUT | `PUT /api/stories/:id` `{status:'ready-for-dev'}` | 200, persisted as `READY_FOR_DEV` | N/A |
| Invalid PUT | `PUT /api/stories/:id` `{status:'NOT_A_STATUS'}` | 400 `{ok:false,error:'Story status must be one of: …'}` | Unchanged from today |
| Lane drop | Card moved to Ready for Dev in the UI | Status PUT succeeds; **no** workflow auto-runs | N/A |
| Unresolvable status | Story holds `'WEIRD'` | Card renders in Backlog, `<select>` shows Backlog selected | No silent post of the first option |
| Config top-up | Existing DB already holding `cfg_1..cfg_3` | `READY_FOR_DEV` config inserted with `auto_trigger = 0`; existing rows untouched | Insert is idempotent |

</frozen-after-approval>

## Code Map

- `shared/story-statuses.json` -- NEW. Ordered status entries (`id`, `label`, `defaultWorkflow`) + `aliases` map. Vite loads JSON natively; server `require`s it.
- `src/story-statuses.js` -- NEW. Named exports `STATUS_OPTIONS`, `DEFAULT_STATUS`, `normalizeStatus`, `resolveStatus`. Mirrors `src/runner-catalog.js` export style.
- `server/index.js` -- `STORY_STATUSES` (`:92`) sourced from the catalog; `readStatus` (`:97-106`) normalizes separators; auto-trigger lookup (`:737-755`) is generic and needs no change.
- `server/db.js` -- `DEFAULT_WORKFLOW_CONFIGS` (`:353-357`) gains `cfg_4`; `seedWorkflowConfigs` (`:363-371`) hardcodes `auto_trigger = 1` at `:366` and is gated on `COUNT(*) = 0` at `:255`, so an existing DB never receives new stages.
- `src/components/KanbanTab.jsx` -- `columns` (`:26-31`), grid (`:129`), `<option>` list (`:205-208`), `value={story.status}` (`:200`), header prose (`:116`).
- `src/components/WorkflowsTab.jsx` -- stage matrix (`:507-509`), grid `md:grid-cols-3` (`:505`).
- `src/components/OverviewTab.jsx` -- `STATUS_COLORS` (`:16-20`), `CHART_HEX` (`:26-33`), buckets (`:98-101`), pie data (`:250-254`), alt text (`:256-258`).
- `src/components/EpicsTab.jsx` -- `STORY_STATUS_STYLES` (`:39-44`); already degrades safely via `:46,190`.
- `server/mcp.js` -- `handleReadStories` status filter (`:122-130`) is raw exact-match, unvalidated.

## Tasks & Acceptance

**Execution:**
- [x] `shared/story-statuses.json` -- Create the ordered vocabulary — `BACKLOG`, `READY_FOR_DEV`, `IN_PROGRESS`, `IN_REVIEW`, `DONE` — with labels (`Ready for Dev`), per-stage default workflows (`READY_FOR_DEV` → `bmad-dev-story`, `DONE` → null) and `aliases: { COMPLETED: 'DONE' }` -- one vocabulary both halves read, so drift cannot recur.
- [x] `src/story-statuses.js` -- Add the resolver module over that JSON -- `resolveStatus` is what stops an unknown value from rendering an unselected `<select>` that posts the first option.
- [x] `server/index.js` -- Derive `STORY_STATUSES` from the shared JSON and make `readStatus` normalize separators and aliases before the membership check -- the API must accept what the board and the sync scripts already write.
- [x] `server/db.js` -- Add `repairStoryStatuses()` alongside `repairRunnerSelections()` and call it in the same boot sequence; add the `READY_FOR_DEV` default config with `auto_trigger = 0`, and make config seeding top up missing stages idempotently instead of only firing on an empty table -- otherwise the existing `project.db` never gains the new stage.
- [x] `src/components/KanbanTab.jsx` -- Build `columns` from `STATUS_OPTIONS`, widen the grid to `md:grid-cols-2 lg:grid-cols-5`, render the `<option>` list from the catalog, and bind the select to `resolveStatus(story.status)` -- five lanes that provably hold every row.
- [x] `src/components/WorkflowsTab.jsx` -- Add the `READY_FOR_DEV` stage card and change `md:grid-cols-3` to `md:grid-cols-2 lg:grid-cols-4` -- three-up leaves a lone orphan card at four.
- [x] `src/components/OverviewTab.jsx` -- Add a `READY_FOR_DEV` bucket, colour, `CHART_HEX` entry, pie slice and alt-text clause -- today's buckets are exact-equality allow-lists, so a fifth status is counted nowhere and the slices silently stop summing to the total.
- [x] `src/components/EpicsTab.jsx` -- Add a `READY_FOR_DEV` tint to `STORY_STATUS_STYLES` -- one line; without it the badge falls to the neutral unknown style.
- [x] `server/mcp.js` -- Normalize the incoming `status` filter argument before the `status = ?` bind -- agents querying `ready-for-dev` should not silently get zero rows.
- [x] `test/kanban-columns.test.js` -- NEW suite mirroring the `loadRuntime()`/`renderKanban()` harness in `test/kanban-model-selection.test.js`: five columns in order, a `READY_FOR_DEV` story lands in its lane, a `'WEIRD'` story still renders with Backlog selected.
- [x] `test/workflow-configs-api.test.js` -- Extend `SEEDED_STAGES` (`:25-29`) and the set-equality assertion (`:141-146`) to four stages; assert `READY_FOR_DEV` seeds with `auto_trigger = 0`; add a lowercase/hyphen `ready-for-dev` stage-collapse case mirroring `:330-333`.
- [x] `test/overview-tab.test.js` -- Add a `READY_FOR_DEV` fixture row and update the pinned counts (`:327-334`), pie/cell assertions (`:536-551`), legend (`:568-575`) and aria-label (`:586`).
- [x] `test/story-task-api.test.js` -- Add `READY_FOR_DEV` to the round-trip array (`:225`) and cover the tolerant `ready-for-dev` PUT plus the still-400 invalid case.
- [x] `test/db-status-repair.test.js` -- NEW suite using the `scaffold(cwd)` + readonly `openDb()` pattern from `test/workflow-configs-api.test.js:38-49`: seed drifted rows, boot, assert repair and second-boot idempotence.

**Acceptance Criteria:**
- Given a `project.db` holding STORY-303 as `ready-for-dev` and STORY-302 as `COMPLETED`, when the server boots, then both rows are canonical and every story in the DB appears in exactly one Kanban column.
- Given the board is open, when a card is dragged or its "Move state" select is set to Ready for Dev, then the PUT succeeds and no workflow run is created for that story.
- Given the Ready for Dev lane, when its Run button is pressed, then `/bmad-dev-story` is dispatched with the card's resolved agent and model.
- Given a story holding a status outside the catalog, when the board renders, then it appears in Backlog with Backlog selected rather than disappearing.
- Given the full suite, when `npm test` runs, then all tests pass with no reduction in count from the 596-test baseline.

## Spec Change Log

- **Added `server/story-statuses.js`** (not in the original Code Map). The plan had the server `require` the JSON directly, but three callers (`server/db.js`, `server/index.js`, `server/mcp.js`) each need `normalizeStatus`, so the resolver is a CJS module mirroring `server/model-catalog.js` rather than three copies of the same fold. It also validates the catalogue at require time, so a hand-edit of the JSON fails with a message naming the offending entry instead of a `TypeError` that bricks both the server and `npx myvibe init`.
- **Added a lane-drop end-to-end block** to `test/workflow-configs-api.test.js`. The task list only asked for the seeded `auto_trigger = 0` to be asserted, which is a property of a row; AC #2 claims a *behaviour*. The new block drives the real `PUT` and counts `workflow_runs`, with an `IN_PROGRESS` contrast case so "no run" cannot pass by way of a globally broken trigger. It runs on its own server (`PORT_LANE_DROP`) because the AC #2 block rewrites several stage configs.
- **`seedWorkflowConfigs` gained a project-existence guard and an id-collision fallback** beyond the planned "top up missing stages". Making the call unconditional means it now runs against databases the original `COUNT(*) = 0` gate never reached, where `proj_myvibe` may not exist (`foreign_keys = ON` would abort the whole boot) or where an older build already owns the `cfg_N` literals.

### Review round 1 — patches applied (no loopback; no intent_gap or bad_spec finding)

- **Boot repairs moved from stdout to stderr** (`server/db.js`, both `repairStoryStatuses` and the pre-existing `repairRunnerSelections`). `server/mcp.js` requires `db.js` at load, so a repair runs inside the MCP process *before* its transport exists, and it speaks JSON-RPC over stdout — a `🔧 Repaired…` line breaks the first `initialize` handshake, which `test/mcp-server.test.js` pins as "stdout must stay pure JSON-RPC". Only fires on the first boot after upgrading a real database, i.e. exactly the boot this feature exists for, so every fresh-scaffold assertion was blind to it. New case in `test/db-status-repair.test.js` asserts stdout stays parseable JSON on a *repairing* boot; verified to fail when the bug is reintroduced. Three assertions in `test/runner-model-catalog.test.js` that read the repair log were repointed to stderr.
- **`repairWorkflowConfigStages()` added** (`server/db.js`). Making seeding unconditional introduced a regression: a legacy row spelled `READY-FOR-DEV` (written by the old PUT's plain `.toUpperCase()`) no longer blocks the top-up, so a canonical row was inserted beside it — two Ready-for-Dev lanes, the user's settings on the dead one. The repair runs *before* seeding so the legacy row is renamed and then counted as present, preserving the user's agent, model and auto-trigger. A drifted row duplicating a live lane is dropped rather than aborting the boot on `UNIQUE(project_id, stage)`.
- **Auto-trigger now compares normalized statuses** (`server/index.js`). `previousStatus` was the raw column and `updatedStory.status` normalized, so the guard asked "did the spelling change?" rather than "did the lane change?". Seeded invariant `inv_2` instructs agents to write status changes via SQL `UPDATE`, so a row can hold `in progress` between boots; a client re-saving `{status:'in progress'}` then spawned an unattended `bmad-dev-story` run for a request that changed nothing. Uses `normalizeStatus`, not `resolveStatus`, so moving a genuinely unresolvable row to Backlog still counts as a change.
- **`defaultWorkflowFor` now throws on an unknown status** instead of resolving through the Backlog fallback (`server/story-statuses.js`), and `DEFAULT_WORKFLOW_CONFIGS` rejects a stage whose catalogue entry has no workflow. It previously answered `bmad-create-story` for `zzz`; renaming a status in the catalogue — which that file's `$comment` frames as a supported product decision — would have silently seeded a config row for a lane that no longer renders, wired to the wrong workflow, with `SEEDED_STAGES` retyping the same literals so the suite stayed green.
- **`OverviewTab` buckets now read the resolved status.** They were exact-equality allow-lists, and rows outside them provably exist — the boot repair deliberately leaves an unrecognised status where the operator wrote it, and leaves NULL alone. The board renders both in Backlog, so the pie summed to N−1 while "Total Stories" said N, breaking this spec's own manual check. The existing bucket-sum test was vacuous (every fixture row was canonical); a case with `WEIRD`/`null`/`ready-for-dev`/`COMPLETED` rows now makes it bite.
- **`WorkflowsTab` stage cards derived from the catalogue** rather than a retyped `{stage, label, defaultWf}` array. Changing a `defaultWorkflow` in the JSON previously desynced this card's fallback from both the Kanban Run button and the seeded row — the exact drift the shared vocabulary exists to prevent. The prose suffix ("/ Staging") and the seeded auto-trigger stay local: those are presentation and product choices, not vocabulary.
- **`test/story-statuses-parity.test.js` added.** The JSON was shared but `normalizeStatus` was implemented twice with nothing asserting the two agree — teaching one copy a spelling the other rejects reintroduces the original bug in a new costume. Runs ~50 inputs (separator drift, aliases, whitespace, prototype-shaped keys, non-strings) through both halves and asserts identical answers, plus identical ids, order, labels and workflows.
- **`PORT_LANE_DROP` moved 4300 → 4200.** 4300 was already `test/workflow-runner.test.js`'s band; `npm test` runs files concurrently, so congruent pids would have produced an `EADDRINUSE` flake blamed on the runner.

**Reverted during review:** routing `EpicsTab`'s badge through `resolveStatus`. It broke "an unknown story status still renders with a readable badge" — a deliberate, tested contract. Showing `WEIRD` verbatim on a read-only diagnostic surface is better than relabelling it `BACKLOG`; the frozen resolver constraint targets the vanishing-card and wrong-`<select>`-post failures, and this badge has neither. The prototype-key hardening (`hasOwnProperty`, so a status named `constructor` cannot return a function into `className`) was kept.

## Design Notes

`shared/story-statuses.json` shape — the `aliases` map is what absorbs historical drift without a schema change:

```json
{
  "statuses": [
    { "id": "BACKLOG", "label": "Backlog", "defaultWorkflow": "bmad-create-story" },
    { "id": "READY_FOR_DEV", "label": "Ready for Dev", "defaultWorkflow": "bmad-dev-story" }
  ],
  "aliases": { "COMPLETED": "DONE" }
}
```

`normalizeStatus` is the whole trick: `String(v).trim().toUpperCase().replace(/[-\s]+/g, '_')`, then alias lookup. `resolveStatus` wraps it and falls back to `DEFAULT_STATUS`. `readStatus` keeps rejecting values that survive normalization but miss the vocabulary, so `test/story-task-api.test.js:205` still passes.

Seeding must change from "insert three rows if the table is empty" to "insert any default stage that is absent", keyed on the existing `UNIQUE(project_id, stage)` (`server/db.js:188`). `auto_trigger` currently comes from a literal `1` in the INSERT (`:366`) — read it per-row from `DEFAULT_WORKFLOW_CONFIGS` instead so `READY_FOR_DEV` can seed at `0` while the other three keep firing.

Column icons: `KanbanTab.jsx:2` already imports from `lucide-react`; `ClipboardCheck` or the already-imported `CheckSquare` suits Ready for Dev. Suggested tint, consistent with the existing palette: `border-sky-500/40 bg-sky-950/20 text-sky-400`.

## Verification

**Commands:**
- `npm test` -- expected: exit 0, pass count >= 596 plus the new cases, zero failures.
- `node -e "const D=require('better-sqlite3');const db=new D('.vibe/project.db',{readonly:true});console.log(db.prepare('SELECT status,COUNT(*) c FROM stories GROUP BY status').all())"` -- expected: only catalog ids; no `ready-for-dev`, no `COMPLETED`.
- `npm run build` -- expected: Vite build succeeds (confirms the JSON import resolves in the client bundle).

**Manual checks (if no CLI):**
- Board shows five columns; STORY-303 sits in Ready for Dev with its agent/model badges; STORY-302 sits in Completed.
- Workflows tab shows four stage cards with Ready for Dev's auto-trigger toggle off.
- Overview pie slices sum to the total story count.

## Suggested Review Order

**The vocabulary itself — start here**

- The whole design in one file: five ordered lanes, plus the alias map that absorbs historical drift.
  [`story-statuses.json:5`](../../shared/story-statuses.json#L5)

- The fold every stored value passes through; returns `null`, never a fallback, so callers can tell unknown from known.
  [`story-statuses.js:104`](../../server/story-statuses.js#L104)

- Validates the catalogue at require time, so a hand-edit names its own mistake instead of throwing a `TypeError`.
  [`story-statuses.js:35`](../../server/story-statuses.js#L35)

- Throws on an unknown status rather than resolving to Backlog's workflow — a config path, not a render path.
  [`story-statuses.js:136`](../../server/story-statuses.js#L136)

- The dashboard half; same JSON, separate implementation, which is why the parity suite exists.
  [`story-statuses.js:43`](../../src/story-statuses.js#L43)

**Boot repair — the upgrade path**

- Folds drifted `stories.status` onto catalogued ids; leaves genuinely unknown and NULL values alone on purpose.
  [`db.js:383`](../../server/db.js#L383)

- Renames legacy stage spellings *before* seeding, so the top-up finds them present instead of inserting a duplicate lane.
  [`db.js:438`](../../server/db.js#L438)

- Ordering is load-bearing: this call must precede `seedWorkflowConfigs()` below it.
  [`db.js:245`](../../server/db.js#L245)

- Per-stage top-up replacing the old `COUNT(*) = 0` gate, so an existing database can gain a stage.
  [`db.js:535`](../../server/db.js#L535)

- Stage ids stay literal — which lanes get automation is a product choice — but two guards keep them honest.
  [`db.js:498`](../../server/db.js#L498)

**API boundary**

- Tolerant on input, unchanged on rejection: normalizes separators and aliases before the membership check.
  [`index.js:110`](../../server/index.js#L110)

- The vocabulary is sourced, not retyped, so the API cannot accept a status no lane renders.
  [`index.js:99`](../../server/index.js#L99)

- Asks "did the lane change?" rather than "did the spelling change?" — stops a no-op PUT spawning a run.
  [`index.js:763`](../../server/index.js#L763)

- Canonicalises the stage on write so a hyphenated spelling cannot become a second, dead lane.
  [`index.js:821`](../../server/index.js#L821)

- Agents querying `ready-for-dev` get their rows instead of a silent zero-row answer.
  [`mcp.js:135`](../../server/mcp.js#L135)

**The surfaces**

- Lanes, labels, order and per-lane workflow all come from the catalogue; only icon and tint stay local.
  [`KanbanTab.jsx:42`](../../src/components/KanbanTab.jsx#L42)

- The actual bug fix: bucketing on the resolved status is what stops a card rendering nowhere.
  [`KanbanTab.jsx:153`](../../src/components/KanbanTab.jsx#L153)

- A select whose value matches no option renders unselected and posts the first option on next change.
  [`KanbanTab.jsx:226`](../../src/components/KanbanTab.jsx#L226)

- Exact-equality buckets now read the resolved status, so the pie sums to Total Stories.
  [`OverviewTab.jsx:108`](../../src/components/OverviewTab.jsx#L108)

- Stage cards derived from the catalogue, so a workflow change in the JSON cannot desync this fallback.
  [`WorkflowsTab.jsx:35`](../../src/components/WorkflowsTab.jsx#L35)

**Tests**

- Five lanes, drifted spellings, and an unknown status that renders in Backlog with Backlog selected.
  [`kanban-columns.test.js:145`](../../test/kanban-columns.test.js#L145)

- Repair, idempotence, the deliberately-untouched cases, and the stage rename that preserves user settings.
  [`db-status-repair.test.js:107`](../../test/db-status-repair.test.js#L107)

- Would have caught the MCP bug: a repairing boot must leave stdout parseable as JSON.
  [`db-status-repair.test.js:126`](../../test/db-status-repair.test.js#L126)

- The two `normalizeStatus` implementations must answer identically, or the original bug returns.
  [`story-statuses-parity.test.js:85`](../../test/story-statuses-parity.test.js#L85)

- Behaviour, not just a seeded row: the PUT succeeds and records no run, with an auto-firing contrast case.
  [`workflow-configs-api.test.js:479`](../../test/workflow-configs-api.test.js#L479)

- Makes the previously-vacuous bucket-sum identity actually bite.
  [`overview-tab.test.js:364`](../../test/overview-tab.test.js#L364)
