import React, { useState } from 'react';
import { Layers, Plus, FileText, CheckCircle, Tag, User } from 'lucide-react';

export default function EpicsTab({ epics, stories, onCreateEpic, onCreateStory }) {
  const [showEpicModal, setShowEpicModal] = useState(false);
  const [showStoryModal, setShowStoryModal] = useState(false);

  // Epic Form state
  const [epicTitle, setEpicTitle] = useState('');
  const [epicSummary, setEpicSummary] = useState('');
  const [epicPriority, setEpicPriority] = useState(2);

  // Story Form state
  const [selectedEpicId, setSelectedEpicId] = useState(epics[0]?.id || '');
  const [storyTitle, setStoryTitle] = useState('');
  const [userStoryText, setUserStoryText] = useState('');
  const [acceptanceCriteria, setAcceptanceCriteria] = useState('');
  const [assignedPersona, setAssignedPersona] = useState('amelia');

  const handleEpicSubmit = (e) => {
    e.preventDefault();
    if (!epicTitle.trim()) return;
    onCreateEpic({ title: epicTitle, summary: epicSummary, priority: parseInt(epicPriority) });
    setEpicTitle('');
    setEpicSummary('');
    setShowEpicModal(false);
  };

  const handleStorySubmit = (e) => {
    e.preventDefault();
    if (!storyTitle.trim()) return;
    onCreateStory({
      epic_id: selectedEpicId || epics[0]?.id,
      title: storyTitle,
      user_story_text: userStoryText,
      acceptance_criteria: acceptanceCriteria,
      assigned_persona: assignedPersona,
    });
    setStoryTitle('');
    setUserStoryText('');
    setAcceptanceCriteria('');
    setShowStoryModal(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">Epics & Requirements Management</h2>
          <p className="text-xs text-slate-400">Structure requirements into Epics and User Stories persisted directly in SQLite database tables</p>
        </div>
        <div className="flex items-center space-x-3">
          <button
            onClick={() => setShowEpicModal(true)}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer transition-all"
          >
            <Plus className="w-4 h-4 text-slate-400" />
            <span>New Epic</span>
          </button>
          <button
            onClick={() => setShowStoryModal(true)}
            className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer shadow-lg shadow-indigo-600/20 transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>New Story</span>
          </button>
        </div>
      </div>

      {/* Epics List */}
      <div className="space-y-6">
        {epics.map((epic) => {
          const epicStories = stories.filter((s) => s.epic_id === epic.id);

          return (
            <div key={epic.id} className="glass-panel p-6 rounded-2xl border border-slate-800 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-800/80 pb-3 gap-2">
                <div className="flex items-center space-x-3">
                  <span className="px-2.5 py-1 font-mono text-xs font-bold bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 rounded-md">
                    {epic.epic_key}
                  </span>
                  <div>
                    <h3 className="font-bold text-lg text-white">{epic.title}</h3>
                    <p className="text-xs text-slate-400">{epic.summary}</p>
                  </div>
                </div>
                <div className="flex items-center space-x-3">
                  <span className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider bg-slate-900 text-slate-400 border border-slate-800 rounded">
                    Priority P{epic.priority}
                  </span>
                  <span className="text-xs text-indigo-400 font-medium">
                    {epicStories.length} Stories
                  </span>
                </div>
              </div>

              {/* Story Grid under Epic */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                {epicStories.map((story) => (
                  <div key={story.id} className="p-4 rounded-xl bg-slate-900/60 border border-slate-800/80 hover:border-slate-700 transition-all space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="px-2 py-0.5 text-[10px] font-mono font-bold bg-slate-800 text-indigo-300 rounded">
                        {story.story_key}
                      </span>
                      <span className="px-2 py-0.5 text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 rounded">
                        {story.status}
                      </span>
                    </div>
                    <h4 className="font-semibold text-sm text-slate-200">{story.title}</h4>
                    <p className="text-xs text-slate-400 italic line-clamp-2">"{story.user_story_text}"</p>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-800/60">
                      <span>Assigned: @{story.assigned_persona}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* New Epic Modal */}
      {showEpicModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <form onSubmit={handleEpicSubmit} className="glass-panel w-full max-w-md rounded-2xl border border-indigo-500/30 p-6 space-y-4">
            <h3 className="text-lg font-bold text-white">Create New Epic</h3>
            <div>
              <label className="text-xs text-slate-400 font-semibold block mb-1">Epic Title</label>
              <input
                type="text"
                required
                value={epicTitle}
                onChange={(e) => setEpicTitle(e.target.value)}
                placeholder="e.g. User Authentication & Authorization"
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 font-semibold block mb-1">Summary</label>
              <textarea
                value={epicSummary}
                onChange={(e) => setEpicSummary(e.target.value)}
                placeholder="High level description of epic objectives..."
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white h-24 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div className="flex justify-end space-x-3 pt-2">
              <button
                type="button"
                onClick={() => setShowEpicModal(false)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-500"
              >
                Save Epic
              </button>
            </div>
          </form>
        </div>
      )}

      {/* New Story Modal */}
      {showStoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <form onSubmit={handleStorySubmit} className="glass-panel w-full max-w-lg rounded-2xl border border-indigo-500/30 p-6 space-y-4">
            <h3 className="text-lg font-bold text-white">Create User Story</h3>
            <div>
              <label className="text-xs text-slate-400 font-semibold block mb-1">Parent Epic</label>
              <select
                value={selectedEpicId}
                onChange={(e) => setSelectedEpicId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none focus:border-indigo-500"
              >
                {epics.map((epic) => (
                  <option key={epic.id} value={epic.id}>
                    {epic.epic_key}: {epic.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-slate-400 font-semibold block mb-1">Story Title</label>
              <input
                type="text"
                required
                value={storyTitle}
                onChange={(e) => setStoryTitle(e.target.value)}
                placeholder="e.g. SQLite DDL Schema & Seeder"
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 font-semibold block mb-1">User Story Text</label>
              <textarea
                required
                value={userStoryText}
                onChange={(e) => setUserStoryText(e.target.value)}
                placeholder="As a [role] I want [feature] So that [benefit]"
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white h-20 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 font-semibold block mb-1">Acceptance Criteria</label>
              <textarea
                required
                value={acceptanceCriteria}
                onChange={(e) => setAcceptanceCriteria(e.target.value)}
                placeholder="Given... When... Then..."
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white h-20 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 font-semibold block mb-1">Assigned AI Persona</label>
              <select
                value={assignedPersona}
                onChange={(e) => setAssignedPersona(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="amelia">@amelia (Senior Developer)</option>
                <option value="winston">@winston (System Architect)</option>
                <option value="mary">@mary (Business Analyst)</option>
                <option value="john">@john (Product Manager)</option>
                <option value="paige">@paige (Tech Writer)</option>
              </select>
            </div>
            <div className="flex justify-end space-x-3 pt-2">
              <button
                type="button"
                onClick={() => setShowStoryModal(false)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-500"
              >
                Save Story to SQLite
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
