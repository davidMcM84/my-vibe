import React, { useState, useEffect, useRef } from 'react';
import { CheckCircle2, Clock, PlayCircle, AlertCircle, User, ChevronRight, Plus, ClipboardCheck, CheckSquare, Square, Cpu, Play, Terminal, Sparkles, ArrowLeft, ArrowRight, GripVertical, Tag } from 'lucide-react';
import Modal, { Field, CONTROL_CLASS, TEXTAREA_CLASS } from './Modal.jsx';
import { PERSONA_OPTIONS, validateStoryForm, submitStoryForm } from './EpicsTab.jsx';
import { AGENT_OPTIONS, modelsForAgent, defaultModelFor, resolveAgentId, resolveModelId } from '../runner-catalog.js';
import { STATUS_OPTIONS, resolveStatus, labelFor, adjacentStatus, statusChange } from '../story-statuses.js';
import { resolveStoryPriority } from '../story-priority.js';
import { resolveRunIndicator, indexRunActivity, mergeRunActivity, isTerminalRunStatus } from '../run-indicator.js';

// STORY-708: how often the board asks which stories still have an agent on
// them. The read is five columns per story that has ever run, so polling it
// while something is live is cheap; once nothing is active there is nothing to
// animate and the interval backs off rather than keeping a tab busy forever.
const ACTIVE_POLL_MS = 3000;
const IDLE_POLL_MS = 15000;

/**
 * @param {object}   props
 * @param {Function} [props.onUpdateStoryAgentModel] Owner-supplied mutation. The
 *   drawer must not PUT and patch a local copy: `stories` lives in App, and a
 *   local patch left the parent array holding the value the page loaded with.
 * @param {string}   [props.initialSelectedStoryId=null] Render seam. Effects
 *   never run during server rendering, so without this the drawer would be
 *   unreachable for the suite. The default preserves browser behaviour exactly —
 *   the board always mounts with no story selected.
 * @param {object}   [props.initialRunActivity=null] Render seam, matching
 *   `initialSelectedStoryId`. The run dots are kept current by a poll, and a
 *   poll is an effect, so without this the polled state would be unassertable
 *   outside a browser. The default preserves browser behaviour exactly — the
 *   board mounts knowing only what GET /api/stories projected onto the rows.
 */
export default function KanbanTab({ stories, epics = [], onUpdateStoryStatus, onTaskToggle, onNewStoryClick, onUpdateStoryAgentModel, onCreateStory, initialSelectedStoryId = null, initialRunActivity = null, initialCreateStoryModalOpen = false }) {
  // Story Creation Modal state
  const [isCreateStoryModalOpen, setIsCreateStoryModalOpen] = useState(initialCreateStoryModalOpen);
  const [storyForm, setStoryForm] = useState({
    epic_id: '',
    title: '',
    user_story_text: '',
    acceptance_criteria: '',
    assigned_persona: 'amelia',
  });
  const [storyErrors, setStoryErrors] = useState({});

  const openStoryModal = () => {
    setStoryErrors({});
    const epicRows = Array.isArray(epics) ? epics.filter((e) => e && typeof e === 'object') : [];
    setStoryForm({
      epic_id: epicRows.length > 0 ? (epicRows[0].id ?? '') : '',
      title: '',
      user_story_text: '',
      acceptance_criteria: '',
      assigned_persona: 'amelia',
    });
    setIsCreateStoryModalOpen(true);
  };

  const handleStoryField = (field) => (e) => {
    const value = e.target.value;
    setStoryForm((prev) => ({ ...prev, [field]: value }));
    if (storyErrors[field]) {
      setStoryErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleStorySubmit = (e) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    const result = submitStoryForm(storyForm, epics, onCreateStory);
    if (result.ok) {
      setIsCreateStoryModalOpen(false);
    } else {
      setStoryErrors(result.errors || {});
    }
  };

  // Only the *id* is held. Snapshotting the row itself is what made a selection
  // go stale: the snapshot was patched locally, never reconciled, and reopening
  // the drawer resurrected the old agent/model. Deriving the row from `stories`
  // on every render means every read below — badge, selects, Run buttons — sees
  // the same live row the rest of the dashboard does.
  const [selectedStoryId, setSelectedStoryId] = useState(initialSelectedStoryId);
  const selectedStory = stories.find((s) => s.id === selectedStoryId) || null;
  const [runs, setRuns] = useState([]);
  const [selectedRunId, setSelectedRunId] = useState(null);
  const [runningWorkflow, setRunningWorkflow] = useState(false);
  const logContainerRef = useRef(null);

  // STORY-708: the freshest answer to "which stories have an agent on them",
  // keyed by story id. GET /api/stories already projects that state onto every
  // row, so this holds only what has changed *since* the board was loaded —
  // which is why an unmentioned story keeps its projected state rather than
  // being blanked (see mergeRunActivity).
  const [runActivity, setRunActivity] = useState(initialRunActivity || {});

  // Which card is in the air, and which lane it is currently over. `draggingId`
  // is not merely cosmetic: Firefox exposes nothing readable from `dataTransfer`
  // during dragover, and some browsers hand back an empty string on drop, so it
  // is the fallback the drop reads when the payload does not survive the trip.
  const [draggingId, setDraggingId] = useState(null);
  const [dragOverLane, setDragOverLane] = useState(null);

  // Purely presentational: which icon and tint each lane wears. The lanes
  // themselves — their ids, their labels, their order and the workflow each one
  // runs — come from shared/story-statuses.json, the same file the API
  // validates against, so a status the server will happily store can never be
  // missing a column again. A lane with no entry here still renders, in the
  // neutral Backlog skin, rather than throwing.
  const COLUMN_SKINS = {
    BACKLOG: { icon: Clock, color: 'border-slate-700 bg-slate-900/30 text-slate-400' },
    READY_FOR_DEV: { icon: ClipboardCheck, color: 'border-sky-500/40 bg-sky-950/20 text-sky-400' },
    IN_PROGRESS: { icon: PlayCircle, color: 'border-indigo-500/40 bg-indigo-950/20 text-indigo-400' },
    IN_REVIEW: { icon: AlertCircle, color: 'border-amber-500/40 bg-amber-950/20 text-amber-400' },
    DONE: { icon: CheckCircle2, color: 'border-emerald-500/40 bg-emerald-950/20 text-emerald-400' },
  };
  const DEFAULT_SKIN = COLUMN_SKINS.BACKLOG;

  const columns = STATUS_OPTIONS.map((status) => ({
    id: status.id,
    title: status.label,
    defaultWorkflow: status.defaultWorkflow,
    ...(COLUMN_SKINS[status.id] || DEFAULT_SKIN),
  }));

  const personaBadges = {
    mary: { label: '@mary (BA)', color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' },
    winston: { label: '@winston (Arch)', color: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30' },
    amelia: { label: '@amelia (Dev)', color: 'bg-purple-500/10 text-purple-400 border-purple-500/30' },
    john: { label: '@john (PM)', color: 'bg-amber-500/10 text-amber-400 border-amber-500/30' },
    paige: { label: '@paige (Docs)', color: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30' },
  };

  // A selected row can vanish from under the drawer — the project was switched,
  // or the story was deleted. `selectedStory` is null from that render on, so the
  // drawer closes on its own, but the *id* would linger and keep `runs` showing
  // a departed story's history. Dropping it puts the two back in step.
  useEffect(() => {
    if (selectedStoryId && !stories.some((s) => s.id === selectedStoryId)) {
      setSelectedStoryId(null);
    }
  }, [stories, selectedStoryId]);

  // Which project the board is showing, resolved exactly the way the API does
  // (`stories.project_id` when set, the parent epic's otherwise). Scoping the
  // poll keeps it from carrying every other project's runs across the wire; a
  // board with nothing on it has no project to name and asks unscoped.
  const boardProjectId = stories.reduce(
    (found, s) => found || s.project_id || s.epic_project_id || null,
    null
  );

  // STORY-708 (AC #1): keep the dots current while an agent works.
  //
  // The drawer's SSE stream is per-run and only exists while a run is selected;
  // the board needs every card at once, including the cards of stories nobody
  // has opened. A single indexed read, polled fast while something is live and
  // slowly when nothing is, covers that without a second stream.
  const anyRunActive = stories.some((s) => resolveRunIndicator(mergeRunActivity(s, runActivity)).active);
  useEffect(() => {
    if (typeof window === 'undefined') return;

    let cancelled = false;
    const route = boardProjectId
      ? `/api/story-run-activity?project_id=${encodeURIComponent(boardProjectId)}`
      : '/api/story-run-activity';

    const poll = () => {
      fetch(route)
        .then((res) => res.json())
        .then((data) => {
          if (cancelled) return;
          // Merged rather than replaced: the answer omits stories that have
          // never run, and a run this board has just launched can reach the
          // client (through handleRunWorkflow) before it reaches the table.
          setRunActivity((current) => ({ ...current, ...indexRunActivity(data?.data ?? data) }));
        })
        .catch((err) => console.error('Failed to poll run activity:', err));
    };

    poll();
    const timer = setInterval(poll, anyRunActive ? ACTIVE_POLL_MS : IDLE_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [boardProjectId, anyRunActive]);

  // Fetch workflow runs when the selected story changes. Keyed on the id, not
  // the derived row: `stories` is replaced wholesale by every refresh, so a
  // dependency on the row object would re-fetch on each unrelated poll.
  useEffect(() => {
    if (!selectedStoryId) {
      setRuns([]);
      setSelectedRunId(null);
      return;
    }
    fetch(`/api/stories/${selectedStoryId}/workflow-runs`)
      .then((res) => res.json())
      .then((data) => {
        const runList = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
        setRuns(runList);
        if (runList.length > 0) {
          setSelectedRunId(runList[0].id);
        } else {
          setSelectedRunId(null);
        }
      })
      .catch((err) => console.error('Failed to load runs:', err));
  }, [selectedStoryId]);

  // Live SSE streaming for the selected workflow run logs
  useEffect(() => {
    if (!selectedRunId) return;
    const activeRun = runs.find((r) => r.id === selectedRunId);
    if (!activeRun) return;

    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;

    const es = new EventSource(`/api/workflow-runs/${selectedRunId}/stream`);

    es.addEventListener('log', (e) => {
      try {
        const payload = JSON.parse(e.data);
        if (payload?.chunk) {
          setRuns((prevRuns) =>
            prevRuns.map((r) =>
              r.id === selectedRunId ? { ...r, logs: (r.logs || '') + payload.chunk } : r
            )
          );
        }
      } catch (err) {
        console.error('Failed to parse SSE log payload:', err);
      }
    });

    es.addEventListener('status', (e) => {
      try {
        const payload = JSON.parse(e.data);
        if (payload?.status) {
          setRuns((prevRuns) =>
            prevRuns.map((r) =>
              r.id === selectedRunId
                ? { ...r, status: payload.status, logs: payload.run?.logs ?? r.logs }
                : r
            )
          );
          // STORY-708: the drawer already knows this run ended, so the card
          // behind it repaints now instead of waiting out the poll interval.
          // Only the *latest* run may rewrite the card's headline state — an
          // older run of the same story finishing must not relabel a newer one.
          // The count is decremented rather than zeroed because a story can
          // have a second agent still working (run-workflow can be pressed
          // twice); the next poll is what reconciles either way.
          const terminal = isTerminalRunStatus(payload.status);
          setRunActivity((current) => {
            const known = current[activeRun.story_id] || {};
            const isLatest = !known.latest_run_id || known.latest_run_id === selectedRunId;
            const previous = Number.isFinite(parseInt(known.active_run_count, 10))
              ? parseInt(known.active_run_count, 10)
              : 1;
            return {
              ...current,
              [activeRun.story_id]: {
                ...known,
                story_id: activeRun.story_id,
                ...(isLatest
                  ? {
                      latest_run_id: selectedRunId,
                      latest_run_status: payload.status,
                      latest_run_workflow: activeRun.workflow_name,
                    }
                  : {}),
                active_run_count: terminal ? Math.max(previous - 1, 0) : Math.max(previous, 1),
              },
            };
          });

          // The catalogue, not a hand-kept literal list, decides when there is
          // nothing left to stream.
          if (terminal) {
            es.close();
          }
        }
      } catch (err) {
        console.error('Failed to parse SSE status payload:', err);
      }
    });

    es.onerror = () => {
      es.close();
    };

    return () => {
      es.close();
    };
  }, [selectedRunId]);

  // Derive active run (or default to newest) and auto-scroll terminal container
  const activeRun = runs.find((r) => r.id === selectedRunId) || runs[0] || null;
  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [activeRun?.logs, activeRun?.status, selectedRunId]);

  const handleRunWorkflow = async (storyId, workflowName, agent, model) => {
    setRunningWorkflow(true);
    try {
      const res = await fetch(`/api/stories/${storyId}/run-workflow`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workflow_name: workflowName,
          runner_agent: agent,
          runner_model: model,
        }),
      });
      const data = await res.json();
      const newRun = data?.data || data;
      if (newRun && newRun.id) {
        // STORY-708 (AC #1): the card starts glowing on the press, not on the
        // next poll. This is the one moment the client legitimately knows
        // something the projection does not yet.
        setRunActivity((current) => ({
          ...current,
          [storyId]: {
            ...(current[storyId] || {}),
            story_id: storyId,
            latest_run_id: newRun.id,
            latest_run_status: newRun.status || 'RUNNING',
            latest_run_workflow: newRun.workflow_name || workflowName,
            latest_run_at: newRun.created_at || null,
            active_run_count: (parseInt((current[storyId] || {}).active_run_count, 10) || 0) + 1,
          },
        }));

        // Refresh runs list and select the newly created run
        const runsRes = await fetch(`/api/stories/${storyId}/workflow-runs`);
        const runsData = await runsRes.json();
        const updatedList = Array.isArray(runsData?.data) ? runsData.data : Array.isArray(runsData) ? runsData : [];
        setRuns(updatedList);
        setSelectedRunId(newRun.id);
      }
    } catch (err) {
      console.error('Failed to run workflow:', err);
    } finally {
      setRunningWorkflow(false);
    }
  };

  /**
   * The one place a card changes lane.
   *
   * The drop, the `←`/`→` arrows and the Move-state `<select>` all land here, so
   * they cannot drift apart on the question `statusChange` answers: is this
   * actually a move? A null answer is dropped silently rather than posted —
   * `PUT /api/stories/:id` reads a status write as a transition and can launch
   * the lane's agent for it, so a card dropped back where it started must not
   * reach the API at all.
   */
  const moveStory = (story, targetStatus) => {
    const next = statusChange(story.status, targetStatus);
    if (!next) return;
    onUpdateStoryStatus(story.id, next);
  };

  const handleDragStart = (e, story) => {
    setDraggingId(story.id);
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', story.id);
    }
  };

  const handleDragEnd = () => {
    setDraggingId(null);
    setDragOverLane(null);
  };

  // Without preventDefault the browser refuses the drop outright — this is what
  // makes a column a drop target at all, not just decoration.
  const handleDragOver = (e, laneId) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    if (dragOverLane !== laneId) setDragOverLane(laneId);
  };

  // Dragging over a child fires dragleave on the parent, so the highlight is
  // only dropped when the pointer has actually left the column subtree.
  const handleDragLeave = (e, laneId) => {
    if (e.currentTarget.contains(e.relatedTarget)) return;
    setDragOverLane((current) => (current === laneId ? null : current));
  };

  const handleDrop = (e, laneId) => {
    e.preventDefault();
    const transferred = e.dataTransfer ? e.dataTransfer.getData('text/plain') : '';
    const storyId = transferred || draggingId;
    setDraggingId(null);
    setDragOverLane(null);
    if (!storyId) return;
    const story = stories.find((s) => s.id === storyId);
    if (story) moveStory(story, laneId);
  };

  // The owner performs the PUT and re-reads `stories`; this component holds no
  // copy of the row to patch, so there is nothing here that can fall behind.
  const applyAgentModel = (storyId, agent, model) => {
    if (typeof onUpdateStoryAgentModel === 'function') {
      onUpdateStoryAgentModel(storyId, agent, model);
      return;
    }
    console.warn(
      `KanbanTab: no onUpdateStoryAgentModel prop, so ${agent}/${model} was not persisted for story ${storyId}`
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <Cpu className="w-5 h-5 text-indigo-400" />
            Interactive Vibe Kanban Board
          </h2>
          <p className="text-xs text-slate-400">
            Column status moves auto-trigger BMAD Loop workflows (<code className="text-indigo-300 font-mono">/bmad-create-story</code>, <code className="text-indigo-300 font-mono">/bmad-dev-story</code>, <code className="text-indigo-300 font-mono">/bmad-code-review</code>) with configured Agent & Model. <span className="text-slate-400">Ready for Dev is a staging lane — its workflow runs only when you press Run.</span>
          </p>
        </div>
        <button
          type="button"
          aria-label="New Story"
          onClick={openStoryModal}
          className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <Plus className="w-4 h-4" />
          <span>New Story</span>
        </button>
      </div>

      {/* Kanban Columns */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
        {columns.map((col) => {
          const Icon = col.icon;
          const colStories = stories.filter((s) => resolveStatus(s.status) === col.id);

          const isDropTarget = dragOverLane === col.id;

          return (
            <div
              key={col.id}
              // The lane advertises the id its drop posts. The handlers below do
              // not survive server rendering, so this attribute is also what
              // makes the target inspectable from outside the browser.
              data-drop-lane={col.id}
              onDragOver={(e) => handleDragOver(e, col.id)}
              onDragLeave={(e) => handleDragLeave(e, col.id)}
              onDrop={(e) => handleDrop(e, col.id)}
              className={`flex flex-col rounded-xl bg-slate-900/50 border p-3 min-h-[500px] transition-all ${
                isDropTarget
                  ? 'border-indigo-500/60 bg-indigo-950/30 ring-2 ring-indigo-500/50'
                  : 'border-slate-800/80'
              }`}
            >
              {/* Column Header */}
              <div className={`flex items-center justify-between p-2.5 rounded-lg border mb-3 ${col.color}`}>
                <div className="flex items-center space-x-2">
                  <Icon className="w-4 h-4" />
                  <span className="font-semibold text-xs tracking-wide">{col.title}</span>
                </div>
                <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-slate-950/80 text-white">
                  {colStories.length}
                </span>
              </div>

              {/* Cards Container */}
              <div className="space-y-3 flex-1 overflow-y-auto">
                {colStories.map((story) => {
                  const persona = personaBadges[story.assigned_persona] || { label: `@${story.assigned_persona || 'agent'}`, color: 'bg-slate-800 text-slate-300' };
                  const agentName = resolveAgentId(story.assigned_agent);
                  const modelName = resolveModelId(story.assigned_model, agentName);

                  // GET /api/stories LEFT JOINs epics, so an orphaned story
                  // arrives with every epic field null and must still render a
                  // whole card — hence a literal tag rather than a blank badge.
                  const epicTag = story.epic_key || story.epic_title || 'No epic';
                  const priority = resolveStoryPriority(story);

                  // Derived from the shared catalogue's own ordering, so the
                  // arrows follow a lane reorder instead of a second hand-kept
                  // list. Null at the ends disables the button rather than
                  // clamping — a clamp would re-post the current status, which
                  // the server can read as a transition and act on.
                  const prevStatus = adjacentStatus(story.status, -1);
                  const nextStatus = adjacentStatus(story.status, 1);
                  const cardKey = story.story_key || story.id;
                  const isDragging = draggingId === story.id;

                  // STORY-708: what the card says about the agent on it. The
                  // poll is merged over the projection GET /api/stories painted
                  // the row with, so the dot is the fresher of the two answers;
                  // a story that has never run resolves to `idle` and draws
                  // nothing at all.
                  const runDot = resolveRunIndicator(mergeRunActivity(story, runActivity));

                  return (
                    <div
                      key={story.id}
                      draggable
                      onDragStart={(e) => handleDragStart(e, story)}
                      onDragEnd={handleDragEnd}
                      onClick={() => setSelectedStoryId(story.id)}
                      className={`glass-panel p-4 rounded-xl border border-slate-800 hover:border-indigo-500/40 cursor-pointer transition-all space-y-3 group ${
                        isDragging ? 'opacity-50 scale-95' : ''
                      }`}
                    >
                      {/* Story Header */}
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <GripVertical aria-hidden="true" className="w-3 h-3 text-slate-600 group-hover:text-slate-400" />
                          <span className="px-2 py-0.5 text-[11px] font-mono font-bold bg-indigo-500/10 text-indigo-400 rounded">
                            {story.story_key}
                          </span>
                          {/* The run dot. Colour alone would put this out of
                              reach of a screen reader, so the state is also
                              spelled out in the label; `data-run-state` is what
                              makes it inspectable outside a browser. */}
                          {runDot.visible && (
                            <span
                              data-run-state={runDot.state}
                              data-run-story={story.id}
                              aria-label={`${cardKey}: ${runDot.label}`}
                              title={`${cardKey}: ${runDot.label}`}
                              className={`inline-block w-2.5 h-2.5 rounded-full border ${runDot.dotClass}`}
                            />
                          )}
                        </span>
                        <span className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded border ${persona.color}`}>
                          {persona.label}
                        </span>
                      </div>

                      {/* Epic Tag & Priority Pill */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="px-2 py-0.5 rounded border border-slate-700/60 bg-slate-800/50 text-slate-300 font-mono">
                          {epicTag}
                        </span>
                        <span className={`px-2 py-0.5 rounded border font-semibold ${priority.tone}`}>
                          {priority.pill}
                        </span>
                      </div>

                      {/* Title */}
                      <h4 className="font-medium text-sm text-slate-100 group-hover:text-indigo-300 transition-colors line-clamp-2">
                        {story.title}
                      </h4>

                      {/* User Story Brief */}
                      <p className="text-xs text-slate-400 line-clamp-2 italic font-serif">
                        "{story.user_story_text}"
                      </p>

                      {/* Agent & Model Badge */}
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                        <span className="px-2 py-0.5 rounded bg-purple-950/60 border border-purple-500/30 text-purple-300 font-mono flex items-center gap-1">
                          <Cpu className="w-3 h-3" />
                          {agentName}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-indigo-950/60 border border-indigo-500/30 text-indigo-300 font-mono">
                          {modelName}
                        </span>
                      </div>

                      {/* Quick Status Shift & Run Workflow Controls */}
                      <div className="flex flex-col space-y-2 pt-2 border-t border-slate-800/80 text-xs">
                        <span className="text-[11px] text-slate-400">Move state:</span>

                        {/* The arrows are the keyboard-reachable equivalent of
                            dragging the card one column over; the select is the
                            jump-anywhere control. All three post through
                            `moveStory`, so they cannot disagree about what
                            counts as a move. */}
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            aria-label={prevStatus
                              ? `Move ${cardKey} to ${labelFor(prevStatus)}`
                              : `${cardKey} is already in the first lane`}
                            disabled={!prevStatus}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (prevStatus) moveStory(story, prevStatus);
                            }}
                            className={`flex items-center justify-center w-7 h-7 rounded border transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-indigo-500 ${
                              prevStatus
                                ? 'border-slate-700 bg-slate-900 text-slate-300 hover:border-indigo-500/60 hover:text-indigo-300 cursor-pointer'
                                : 'border-slate-800/60 bg-slate-900/40 text-slate-700 cursor-not-allowed'
                            }`}
                          >
                            <ArrowLeft aria-hidden="true" className="w-3.5 h-3.5" />
                          </button>

                          <select
                            aria-label={`Status of ${cardKey}`}
                            value={resolveStatus(story.status)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => moveStory(story, e.target.value)}
                            className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded text-[11px] text-slate-300 px-2 py-1 focus:border-indigo-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-indigo-500"
                          >
                            {STATUS_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>{opt.label}</option>
                            ))}
                          </select>

                          <button
                            type="button"
                            aria-label={nextStatus
                              ? `Move ${cardKey} to ${labelFor(nextStatus)}`
                              : `${cardKey} is already in the last lane`}
                            disabled={!nextStatus}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (nextStatus) moveStory(story, nextStatus);
                            }}
                            className={`flex items-center justify-center w-7 h-7 rounded border transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-indigo-500 ${
                              nextStatus
                                ? 'border-slate-700 bg-slate-900 text-slate-300 hover:border-indigo-500/60 hover:text-indigo-300 cursor-pointer'
                                : 'border-slate-800/60 bg-slate-900/40 text-slate-700 cursor-not-allowed'
                            }`}
                          >
                            <ArrowRight aria-hidden="true" className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {col.defaultWorkflow && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRunWorkflow(story.id, col.defaultWorkflow, agentName, modelName);
                            }}
                            disabled={runningWorkflow}
                            className="w-full flex items-center justify-center space-x-1 px-2 py-1 rounded text-[11px] font-semibold bg-indigo-600/80 hover:bg-indigo-500 text-white transition-all cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                          >
                            <Play className="w-3 h-3" />
                            <span>Run /{col.defaultWorkflow}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {colStories.length === 0 && (
                  <div className="h-32 border border-dashed border-slate-800 rounded-lg flex items-center justify-center text-xs text-slate-500">
                    No stories in {col.title.toLowerCase()}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Story Detail Drawer / Modal */}
      {selectedStory && (() => {
        const selectedAgent = resolveAgentId(selectedStory.assigned_agent);
        const selectedModel = resolveModelId(selectedStory.assigned_model, selectedAgent);

        return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="glass-panel w-full max-w-3xl rounded-2xl border border-indigo-500/30 p-6 space-y-5 max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div className="flex items-center space-x-3">
                <span className="px-2.5 py-1 text-xs font-mono font-bold bg-indigo-500/20 text-indigo-300 rounded-md">
                  {selectedStory.story_key}
                </span>
                <h3 className="text-lg font-bold text-white">{selectedStory.title}</h3>
              </div>
              <button
                onClick={() => setSelectedStoryId(null)}
                className="text-slate-400 hover:text-white text-lg font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded"
              >
                ✕
              </button>
            </div>

            {/* Story Details */}
            <div className="space-y-4 text-xs">
              <div>
                <label className="font-semibold text-indigo-400 uppercase tracking-wider block mb-1">User Story Text</label>
                <div className="p-3 rounded-lg bg-slate-900 text-slate-200 border border-slate-800 italic">
                  {selectedStory.user_story_text}
                </div>
              </div>

              <div>
                <label className="font-semibold text-indigo-400 uppercase tracking-wider block mb-1">Acceptance Criteria</label>
                <div className="p-3 rounded-lg bg-slate-900 text-slate-200 border border-slate-800 whitespace-pre-wrap">
                  {selectedStory.acceptance_criteria}
                </div>
              </div>

              {/* AC #1: Agent & Model Configuration Panel */}
              <div className="p-4 rounded-xl border border-indigo-500/30 bg-indigo-950/20 space-y-3">
                <h4 className="font-bold text-indigo-300 flex items-center gap-1.5 text-xs">
                  <Sparkles className="w-4 h-4 text-purple-400" />
                  Agent & Model Execution Configuration
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-300 mb-1 font-medium">Assigned Agent</label>
                    <select
                      value={selectedAgent}
                      onChange={(e) => {
                        const agent = e.target.value;
                        applyAgentModel(selectedStory.id, agent, defaultModelFor(agent));
                      }}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-slate-200 focus:border-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      {AGENT_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>{opt.label}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-300 mb-1 font-medium">Target Model</label>
                    <select
                      value={selectedModel}
                      onChange={(e) => applyAgentModel(selectedStory.id, selectedAgent, e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-slate-200 focus:border-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      {modelsForAgent(selectedAgent).map((opt) => (
                        <option key={opt.id} value={opt.id}>{opt.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="font-semibold text-slate-400 block mb-1">Assigned Persona</label>
                  <span className="px-2.5 py-1 rounded text-xs font-mono bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 inline-block">
                    @{selectedStory.assigned_persona || 'amelia'}
                  </span>
                </div>
                <div>
                  <label className="font-semibold text-slate-400 block mb-1">Current Database Status</label>
                  <span className="px-2.5 py-1 rounded text-xs font-bold bg-slate-800 text-emerald-400 inline-block">
                    {selectedStory.status}
                  </span>
                </div>
              </div>

              {/* AC #2: Live BMAD Workflow Runs Terminal Panel */}
              <div className="space-y-3 pt-3 border-t border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-bold text-slate-100 flex items-center gap-1.5 text-xs">
                    <Terminal className="w-4 h-4 text-indigo-400" />
                    Live BMAD Workflow Runs ({runs.length})
                  </h4>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleRunWorkflow(selectedStory.id, 'bmad-dev-story', selectedAgent, selectedModel)}
                      disabled={runningWorkflow}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-[11px] transition-all cursor-pointer disabled:opacity-50 flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      <Play className="w-3 h-3" />
                      <span>Run /bmad-dev-story</span>
                    </button>
                    <button
                      onClick={() => handleRunWorkflow(selectedStory.id, 'bmad-code-review', selectedAgent, selectedModel)}
                      disabled={runningWorkflow}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-[11px] transition-all cursor-pointer disabled:opacity-50 flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      <Play className="w-3 h-3" />
                      <span>Run /bmad-code-review</span>
                    </button>
                  </div>
                </div>

                {/* Workflow Runs Selection Pills */}
                {runs.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-[11px]">
                    <span className="text-slate-400 font-medium text-[10px] uppercase tracking-wider mr-1">Select Run:</span>
                    {runs.map((r) => {
                      const isSelected = r.id === (activeRun ? activeRun.id : null);
                      const statusColor = r.status === 'COMPLETED' ? 'text-emerald-400 border-emerald-500/30' : r.status === 'RUNNING' ? 'text-indigo-300 border-indigo-500/50 animate-pulse' : r.status === 'FAILED' ? 'text-red-400 border-red-500/30' : 'text-slate-400 border-slate-700';
                      return (
                        <button
                          key={r.id}
                          onClick={() => setSelectedRunId(r.id)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-mono border transition-all cursor-pointer flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-indigo-500 ${
                            isSelected
                              ? 'bg-indigo-950/80 border-indigo-500 text-white font-bold ring-1 ring-indigo-500/50'
                              : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <span>/{r.workflow_name}</span>
                          <span className={`text-[9px] px-1 py-0.2 rounded font-semibold border ${statusColor}`}>
                            {r.status}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Live Terminal Log Viewer Container */}
                <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden shadow-inner">
                  {/* Terminal Top Window Bar */}
                  <div className="px-4 py-2 bg-slate-900/90 border-b border-slate-800/80 flex items-center justify-between text-xs">
                    <div className="flex items-center space-x-2">
                      <div className="w-2.5 h-2.5 rounded-full bg-red-500/80"></div>
                      <div className="w-2.5 h-2.5 rounded-full bg-amber-500/80"></div>
                      <div className="w-2.5 h-2.5 rounded-full bg-emerald-500/80"></div>
                      <span className="font-mono text-[11px] text-slate-300 ml-2">
                        {activeRun ? `/${activeRun.workflow_name} (${activeRun.id})` : 'Terminal Output'}
                      </span>
                    </div>

                    {activeRun && (
                      <div className="flex items-center gap-2 font-mono text-[10px]">
                        <span className="text-slate-400 hidden sm:inline">
                          Agent: <span className="text-purple-300">{activeRun.runner_agent}</span> | Model: <span className="text-indigo-300">{activeRun.runner_model}</span>
                        </span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          activeRun.status === 'COMPLETED'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : activeRun.status === 'RUNNING'
                            ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 animate-pulse flex items-center gap-1'
                            : activeRun.status === 'FAILED'
                            ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                            : 'bg-slate-800 text-slate-300 border border-slate-700'
                        }`}>
                          {activeRun.status === 'RUNNING' && <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-ping inline-block" />}
                          {activeRun.status}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Terminal Body */}
                  <div
                    ref={logContainerRef}
                    className="p-4 font-mono text-[11px] leading-relaxed text-slate-200 max-h-64 overflow-y-auto whitespace-pre-wrap selection:bg-indigo-500 selection:text-white"
                  >
                    {!activeRun ? (
                      <div className="text-slate-400 italic py-4 text-center">
                        No workflow runs logged yet for this story. Click "Run /bmad-dev-story" above to launch an execution.
                      </div>
                    ) : activeRun.logs ? (
                      activeRun.logs
                    ) : (
                      <div className="text-slate-400 italic">Waiting for log output stream...</div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Action Footer */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-800">
              <span className="text-xs text-slate-400 font-mono">ID: {selectedStory.id}</span>
              <button
                onClick={() => setSelectedStoryId(null)}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold text-xs hover:bg-indigo-500 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                Close Drawer
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Create User Story Modal */}
      <Modal
        open={isCreateStoryModalOpen}
        id="kanban-story-modal"
        title="Create User Story"
        description="Inserted into the stories table and audited to persona_logs."
        icon={Tag}
        accent="indigo"
        submitLabel="Save Story to SQLite"
        width="max-w-lg"
        onClose={() => setIsCreateStoryModalOpen(false)}
        onSubmit={handleStorySubmit}
      >
        <Field id="kanban-story-epic" label="Parent Epic" required error={storyErrors.epic_id}>
          <select value={storyForm.epic_id} onChange={handleStoryField('epic_id')} className={CONTROL_CLASS}>
            <option value="">Select an epic…</option>
            {(Array.isArray(epics) ? epics.filter((e) => e && typeof e === 'object') : []).map((epic, index) => (
              <option key={epic.id ?? index} value={epic.id ?? ''}>
                {epic.epic_key || 'EPIC-?'}: {epic.title || 'Untitled Epic'}
              </option>
            ))}
          </select>
        </Field>
        <Field id="kanban-story-title" label="Story Title" required error={storyErrors.title}>
          <input
            type="text"
            value={storyForm.title}
            onChange={handleStoryField('title')}
            placeholder="e.g. SQLite DDL Schema &amp; Seeder"
            className={CONTROL_CLASS}
          />
        </Field>
        <Field id="kanban-story-user-story" label="User Story Text" required error={storyErrors.user_story_text}>
          <textarea
            value={storyForm.user_story_text}
            onChange={handleStoryField('user_story_text')}
            placeholder="As a [role] I want [feature] So that [benefit]"
            className={TEXTAREA_CLASS}
          />
        </Field>
        <Field id="kanban-story-acceptance" label="Acceptance Criteria" required error={storyErrors.acceptance_criteria}>
          <textarea
            value={storyForm.acceptance_criteria}
            onChange={handleStoryField('acceptance_criteria')}
            placeholder="Given... When... Then..."
            className={TEXTAREA_CLASS}
          />
        </Field>
        <Field id="kanban-story-persona" label="Assigned AI Persona">
          <select
            value={storyForm.assigned_persona}
            onChange={handleStoryField('assigned_persona')}
            className={CONTROL_CLASS}
          >
            {(PERSONA_OPTIONS || []).map((p) => (
              <option key={p.handle} value={p.handle}>@{p.handle} ({p.role})</option>
            ))}
          </select>
        </Field>
      </Modal>
    </div>
  );
}


