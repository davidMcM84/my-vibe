import React, { useState, useEffect } from 'react';
import { CheckCircle2, Clock, PlayCircle, AlertCircle, User, ChevronRight, Plus, CheckSquare, Square, Cpu, Play, Terminal, Sparkles } from 'lucide-react';

export default function KanbanTab({ stories, onUpdateStoryStatus, onTaskToggle, onNewStoryClick }) {
  const [selectedStory, setSelectedStory] = useState(null);
  const [runs, setRuns] = useState([]);
  const [runningWorkflow, setRunningWorkflow] = useState(false);

  const columns = [
    { id: 'BACKLOG', title: 'Backlog', icon: Clock, color: 'border-slate-700 bg-slate-900/30 text-slate-400', defaultWorkflow: 'bmad-create-story' },
    { id: 'IN_PROGRESS', title: 'In Progress', icon: PlayCircle, color: 'border-indigo-500/40 bg-indigo-950/20 text-indigo-400', defaultWorkflow: 'bmad-dev-story' },
    { id: 'IN_REVIEW', title: 'In Review', icon: AlertCircle, color: 'border-amber-500/40 bg-amber-950/20 text-amber-400', defaultWorkflow: 'bmad-code-review' },
    { id: 'DONE', title: 'Completed', icon: CheckCircle2, color: 'border-emerald-500/40 bg-emerald-950/20 text-emerald-400', defaultWorkflow: null },
  ];

  const personaBadges = {
    mary: { label: '@mary (BA)', color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' },
    winston: { label: '@winston (Arch)', color: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30' },
    amelia: { label: '@amelia (Dev)', color: 'bg-purple-500/10 text-purple-400 border-purple-500/30' },
    john: { label: '@john (PM)', color: 'bg-amber-500/10 text-amber-400 border-amber-500/30' },
    paige: { label: '@paige (Docs)', color: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30' },
  };

  const agentOptions = [
    { id: 'antigravity', label: 'Antigravity' },
    { id: 'claude-code', label: 'Claude Code' },
    { id: 'custom', label: 'Custom Runner' },
  ];

  const agentModelsMap = {
    antigravity: [
      { id: 'gemini-3.6-flash-high', label: 'Gemini 3.6 Flash (High)' },
      { id: 'gemini-3.5-high', label: 'Gemini 3.5 (High)' },
      { id: 'gemini-3.5-medium', label: 'Gemini 3.5 (Medium)' },
      { id: 'gemini-3.5-low', label: 'Gemini 3.5 (Low)' },
    ],
    'claude-code': [
      { id: 'claude-opus-5', label: 'Claude Opus 5 (Default)' },
      { id: 'claude-fable', label: 'Claude Fable' },
    ],
    custom: [
      { id: 'gemini-3.6-flash-high', label: 'Gemini 3.6 Flash (High)' },
      { id: 'gemini-3.5-high', label: 'Gemini 3.5 (High)' },
      { id: 'claude-opus-5', label: 'Claude Opus 5' },
      { id: 'claude-fable', label: 'Claude Fable' },
    ]
  };

  const getAvailableModels = (agent) => {
    return agentModelsMap[agent] || agentModelsMap.antigravity;
  };

  // Fetch workflow runs when selected story changes
  useEffect(() => {
    if (!selectedStory) {
      setRuns([]);
      return;
    }
    fetch(`/api/stories/${selectedStory.id}/workflow-runs`)
      .then((res) => res.json())
      .then((data) => setRuns(Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : []))
      .catch((err) => console.error('Failed to load runs:', err));
  }, [selectedStory]);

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

  const handleUpdateStoryAgentModel = async (storyId, agent, model) => {
    try {
      await fetch(`/api/stories/${storyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assigned_agent: agent,
          assigned_model: model,
        }),
      });
      if (selectedStory && selectedStory.id === storyId) {
        setSelectedStory({ ...selectedStory, assigned_agent: agent, assigned_model: model });
      }
    } catch (err) {
      console.error('Failed to update agent/model:', err);
    }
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
            Column status moves auto-trigger BMAD Loop workflows (<code className="text-indigo-300 font-mono">/bmad-create-story</code>, <code className="text-indigo-300 font-mono">/bmad-dev-story</code>, <code className="text-indigo-300 font-mono">/bmad-code-review</code>) with configured Agent & Model.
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
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {columns.map((col) => {
          const Icon = col.icon;
          const colStories = stories.filter((s) => s.status === col.id);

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
                  const agentName = story.assigned_agent || 'antigravity';
                  const modelName = story.assigned_model || (agentName === 'claude-code' ? 'claude-opus-5' : 'gemini-3.6-flash-high');

                  return (
                    <div
                      key={story.id}
                      onClick={() => setSelectedStory(story)}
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
                          <select
                            value={story.status}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => onUpdateStoryStatus(story.id, e.target.value)}
                            className="bg-slate-950 border border-slate-800 rounded text-[11px] text-slate-300 px-2 py-1 focus:outline-none focus:border-indigo-500"
                          >
                            <option value="BACKLOG">Backlog</option>
                            <option value="IN_PROGRESS">In Progress</option>
                            <option value="IN_REVIEW">In Review</option>
                            <option value="DONE">Completed</option>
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

      {/* Story Detail Drawer / Modal */}
      {selectedStory && (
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
                onClick={() => setSelectedStory(null)}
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
                      value={selectedStory.assigned_agent || 'antigravity'}
                      onChange={(e) => {
                        const agent = e.target.value;
                        const models = getAvailableModels(agent);
                        const defaultModel = models[0]?.id || 'gemini-3.6-flash-high';
                        handleUpdateStoryAgentModel(selectedStory.id, agent, defaultModel);
                      }}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-slate-200 focus:border-indigo-500"
                    >
                      {agentOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>{opt.label}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1 font-medium">Target Model</label>
                    <select
                      value={selectedStory.assigned_model || (selectedStory.assigned_agent === 'claude-code' ? 'claude-opus-5' : 'gemini-3.6-flash-high')}
                      onChange={(e) => {
                        const model = e.target.value;
                        const agent = selectedStory.assigned_agent || 'antigravity';
                        handleUpdateStoryAgentModel(selectedStory.id, agent, model);
                      }}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-slate-200 focus:border-indigo-500"
                    >
                      {getAvailableModels(selectedStory.assigned_agent || 'antigravity').map((opt) => (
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
                      onClick={() => handleRunWorkflow(selectedStory.id, 'bmad-dev-story', selectedStory.assigned_agent || 'antigravity', selectedStory.assigned_model || 'gemini-3.6-flash')}
                      disabled={runningWorkflow}
                      className="px-3 py-1 rounded bg-indigo-600 text-white font-semibold text-[11px] hover:bg-indigo-500 cursor-pointer disabled:opacity-50"
                    >
                      Run /bmad-dev-story
                    </button>
                    <button
                      onClick={() => handleRunWorkflow(selectedStory.id, 'bmad-code-review', selectedStory.assigned_agent || 'antigravity', selectedStory.assigned_model || 'gemini-3.6-flash')}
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
                onClick={() => setSelectedStory(null)}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold text-xs hover:bg-indigo-500 cursor-pointer"
              >
                Close Drawer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

