import React, { useState } from 'react';
import { CheckCircle2, Clock, PlayCircle, AlertCircle, User, ChevronRight, Plus, CheckSquare, Square } from 'lucide-react';

export default function KanbanTab({ stories, onUpdateStoryStatus, onTaskToggle, onNewStoryClick }) {
  const [selectedStory, setSelectedStory] = useState(null);

  const columns = [
    { id: 'BACKLOG', title: 'Backlog', icon: Clock, color: 'border-slate-700 bg-slate-900/30 text-slate-400' },
    { id: 'IN_PROGRESS', title: 'In Progress', icon: PlayCircle, color: 'border-indigo-500/40 bg-indigo-950/20 text-indigo-400' },
    { id: 'IN_REVIEW', title: 'In Review', icon: AlertCircle, color: 'border-amber-500/40 bg-amber-950/20 text-amber-400' },
    { id: 'DONE', title: 'Completed', icon: CheckCircle2, color: 'border-emerald-500/40 bg-emerald-950/20 text-emerald-400' },
  ];

  const personaBadges = {
    mary: { label: '@mary (BA)', color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' },
    winston: { label: '@winston (Arch)', color: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30' },
    amelia: { label: '@amelia (Dev)', color: 'bg-purple-500/10 text-purple-400 border-purple-500/30' },
    john: { label: '@john (PM)', color: 'bg-amber-500/10 text-amber-400 border-amber-500/30' },
    paige: { label: '@paige (Docs)', color: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30' },
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">Interactive Kanban Board</h2>
          <p className="text-xs text-slate-400">All status changes immediately issue SQLite mutations to <code className="text-indigo-300 font-mono">stories</code> table</p>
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

                      {/* Quick Status Shift Controls */}
                      <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs">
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
          <div className="glass-panel w-full max-w-2xl rounded-2xl border border-indigo-500/30 p-6 space-y-5 max-h-[90vh] overflow-y-auto shadow-2xl">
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
