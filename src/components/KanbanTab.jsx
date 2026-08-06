import React, { useState, useEffect } from 'react';
import { CheckCircle2, Clock, PlayCircle, AlertCircle, User, ChevronRight, Plus, ClipboardCheck, CheckSquare, Square, Cpu, Play, Terminal, Sparkles } from 'lucide-react';
import { AGENT_OPTIONS, modelsForAgent, defaultModelFor, resolveAgentId, resolveModelId } from '../runner-catalog.js';
import { STATUS_OPTIONS, resolveStatus } from '../story-statuses.js';

/**
 * @param {object}   props
 * @param {Function} [props.onUpdateStoryAgentModel] Owner-supplied mutation. The
 *   drawer must not PUT and patch a local copy: `stories` lives in App, and a
 *   local patch left the parent array holding the value the page loaded with.
 * @param {string}   [props.initialSelectedStoryId=null] Render seam. Effects
 *   never run during server rendering, so without this the drawer would be
 *   unreachable for the suite. The default preserves browser behaviour exactly —
 *   the board always mounts with no story selected.
 */
export default function KanbanTab({ stories, onUpdateStoryStatus, onTaskToggle, onNewStoryClick, onUpdateStoryAgentModel, initialSelectedStoryId = null }) {
  // Only the *id* is held. Snapshotting the row itself is what made a selection
  // go stale: the snapshot was patched locally, never reconciled, and reopening
  // the drawer resurrected the old agent/model. Deriving the row from `stories`
  // on every render means every read below — badge, selects, Run buttons — sees
  // the same live row the rest of the dashboard does.
  const [selectedStoryId, setSelectedStoryId] = useState(initialSelectedStoryId);
  const selectedStory = stories.find((s) => s.id === selectedStoryId) || null;
  const [runs, setRuns] = useState([]);
  const [runningWorkflow, setRunningWorkflow] = useState(false);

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

  // Fetch workflow runs when the selected story changes. Keyed on the id, not
  // the derived row: `stories` is replaced wholesale by every refresh, so a
  // dependency on the row object would re-fetch on each unrelated poll.
  useEffect(() => {
    if (!selectedStoryId) {
      setRuns([]);
      return;
    }
    fetch(`/api/stories/${selectedStoryId}/workflow-runs`)
      .then((res) => res.json())
      .then((data) => setRuns(Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : []))
      .catch((err) => console.error('Failed to load runs:', err));
  }, [selectedStoryId]);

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
      if (data.ok || res.ok) {
        // Refresh runs
        const runsRes = await fetch(`/api/stories/${storyId}/workflow-runs`);
        const runsData = await runsRes.json();
        setRuns(Array.isArray(runsData?.data) ? runsData.data : Array.isArray(runsData) ? runsData : []);
      }
    } catch (err) {
      console.error('Failed to run workflow:', err);
    } finally {
      setRunningWorkflow(false);
    }
  };

  // The owner performs the PUT and re-reads `stories`; this component holds no
  // copy of the row to patch, so there is nothing here that can fall behind.
  const applyAgentModel = (storyId, agent, model) => {
    if (typeof onUpdateStoryAgentModel === 'function') {
      onUpdateStoryAgentModel(storyId, agent, model);
      return;
    }
    // The selects still move — they are uncontrolled the moment nothing persists
    // — so an unwired parent looks exactly like a working one until the next
    // refresh reverts the choice. Say so rather than dropping the change.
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
            Column status moves auto-trigger BMAD Loop workflows (<code className="text-indigo-300 font-mono">/bmad-create-story</code>, <code className="text-indigo-300 font-mono">/bmad-dev-story</code>, <code className="text-indigo-300 font-mono">/bmad-code-review</code>) with configured Agent & Model. <span className="text-slate-500">Ready for Dev is a staging lane — its workflow runs only when you press Run.</span>
          </p>
        </div>
        <button
          onClick={onNewStoryClick}
          className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer transition-all"
        >
          <Plus className="w-4 h-4" />
          <span>Add Story</span>
        </button>
      </div>

      {/* Kanban Columns */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
        {columns.map((col) => {
          const Icon = col.icon;
          // Bucketing on `s.status === col.id` is what made STORY-303
          // (`ready-for-dev`) and STORY-302 (`COMPLETED`) invisible: neither
          // literal matched a lane, so nothing rendered them at all. Resolving
          // first means every row lands in exactly one column — an unknown
          // status in Backlog rather than nowhere.
          const colStories = stories.filter((s) => resolveStatus(s.status) === col.id);

          return (
            <div key={col.id} className="flex flex-col rounded-xl bg-slate-900/50 border border-slate-800/80 p-3 min-h-[500px]">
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
                  // A row can still hold a retired id (written before the API
                  // validated it, or by the SQL console). Resolving through the
                  // catalogue means the badge shows, and the Run button spawns,
                  // the model that will actually execute.
                  const agentName = resolveAgentId(story.assigned_agent);
                  const modelName = resolveModelId(story.assigned_model, agentName);

                  return (
                    <div
                      key={story.id}
                      onClick={() => setSelectedStoryId(story.id)}
                      className="glass-panel p-4 rounded-xl border border-slate-800 hover:border-indigo-500/40 cursor-pointer transition-all space-y-3 group"
                    >
                      {/* Story Header */}
                      <div className="flex items-center justify-between">
                        <span className="px-2 py-0.5 text-[11px] font-mono font-bold bg-indigo-500/10 text-indigo-400 rounded">
                          {story.story_key}
                        </span>
                        <span className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded border ${persona.color}`}>
                          {persona.label}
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
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-slate-500">Move state:</span>
                          {/* `value` is resolved, not raw: a select whose value
                              matches none of its options renders unselected and
                              would silently post its first option on the next
                              change — turning a status nobody recognised into
                              Backlog behind the user's back. */}
                          <select
                            value={resolveStatus(story.status)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => onUpdateStoryStatus(story.id, e.target.value)}
                            className="bg-slate-950 border border-slate-800 rounded text-[11px] text-slate-300 px-2 py-1 focus:outline-none focus:border-indigo-500"
                          >
                            {STATUS_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>{opt.label}</option>
                            ))}
                          </select>
                        </div>

                        {col.defaultWorkflow && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRunWorkflow(story.id, col.defaultWorkflow, agentName, modelName);
                            }}
                            disabled={runningWorkflow}
                            className="w-full flex items-center justify-center space-x-1 px-2 py-1 rounded text-[11px] font-semibold bg-indigo-600/80 hover:bg-indigo-500 text-white transition-all cursor-pointer disabled:opacity-50"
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
                  <div className="h-32 border border-dashed border-slate-800 rounded-lg flex items-center justify-center text-xs text-slate-600">
                    No stories in {col.title.toLowerCase()}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Story Detail Drawer / Modal. Everything below reads `selectedStory`,
          which is derived from `stories` on every render — the drawer therefore
          shows whatever the last refresh returned, not what was on screen when
          it was first opened. */}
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
                className="text-slate-400 hover:text-white text-lg font-bold cursor-pointer"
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

              {/* Agent & Model Configuration Panel */}
              <div className="p-4 rounded-xl border border-indigo-500/30 bg-indigo-950/20 space-y-3">
                <h4 className="font-bold text-indigo-300 flex items-center gap-1.5 text-xs">
                  <Sparkles className="w-4 h-4 text-purple-400" />
                  Agent & Model Execution Configuration
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-400 mb-1 font-medium">Assigned Agent</label>
                    <select
                      value={selectedAgent}
                      onChange={(e) => {
                        // Switching agents carries the model with it, so the
                        // pair is always one the new agent can actually run.
                        const agent = e.target.value;
                        applyAgentModel(selectedStory.id, agent, defaultModelFor(agent));
                      }}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-slate-200 focus:border-indigo-500"
                    >
                      {AGENT_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>{opt.label}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1 font-medium">Target Model</label>
                    <select
                      value={selectedModel}
                      onChange={(e) => applyAgentModel(selectedStory.id, selectedAgent, e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-slate-200 focus:border-indigo-500"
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

              {/* Workflow Execution Runs History & Live Output Log */}
              <div className="space-y-3 pt-3 border-t border-slate-800">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-slate-200 flex items-center gap-1.5">
                    <Terminal className="w-4 h-4 text-indigo-400" />
                    BMAD Workflow Runs ({runs.length})
                  </h4>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleRunWorkflow(selectedStory.id, 'bmad-dev-story', selectedAgent, selectedModel)}
                      disabled={runningWorkflow}
                      className="px-3 py-1 rounded bg-indigo-600 text-white font-semibold text-[11px] hover:bg-indigo-500 cursor-pointer disabled:opacity-50"
                    >
                      Run /bmad-dev-story
                    </button>
                    <button
                      onClick={() => handleRunWorkflow(selectedStory.id, 'bmad-code-review', selectedAgent, selectedModel)}
                      disabled={runningWorkflow}
                      className="px-3 py-1 rounded bg-amber-600 text-white font-semibold text-[11px] hover:bg-amber-500 cursor-pointer disabled:opacity-50"
                    >
                      Run /bmad-code-review
                    </button>
                  </div>
                </div>

                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {runs.length === 0 ? (
                    <p className="text-slate-500 italic p-3 bg-slate-900 rounded border border-slate-800">No workflow runs logged yet for this story.</p>
                  ) : (
                    runs.map((r) => (
                      <div key={r.id} className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1 font-mono text-[11px]">
                        <div className="flex items-center justify-between text-slate-300">
                          <span className="text-indigo-300 font-bold">/{r.workflow_name}</span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${r.status === 'COMPLETED' ? 'bg-emerald-500/20 text-emerald-300' : r.status === 'RUNNING' ? 'bg-indigo-500/20 text-indigo-300 animate-pulse' : 'bg-red-500/20 text-red-300'}`}>
                            {r.status}
                          </span>
                        </div>
                        <p className="text-slate-400 text-[10px]">Runner: {r.runner_agent} | Model: {r.runner_model} | Date: {new Date(r.created_at).toLocaleString()}</p>
                        <pre className="text-slate-300 bg-slate-900 p-2 rounded max-h-24 overflow-y-auto whitespace-pre-wrap">{r.logs}</pre>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Action Footer */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-800">
              <span className="text-xs text-slate-500">ID: {selectedStory.id}</span>
              <button
                onClick={() => setSelectedStoryId(null)}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold text-xs hover:bg-indigo-500 cursor-pointer"
              >
                Close Drawer
              </button>
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
}

