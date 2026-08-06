import React, { useState } from 'react';
import { X, Sparkles, FolderPlus, Database, Layers } from 'lucide-react';

export default function NewProjectModal({ isOpen, onClose, onProjectCreated }) {
  const [name, setName] = useState('');
  const [vision, setVision] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Project name is required');
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      const res = await fetch('/api/projects/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), vision: vision.trim() }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to initialize project');

      setName('');
      setVision('');
      setSubmitting(false);
      onProjectCreated(data.project);
      onClose();
    } catch (err) {
      console.error('Error initializing project:', err);
      setError(err.message);
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fade-in">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-6 shadow-2xl relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-800"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center space-x-3">
          <div className="p-3 bg-indigo-500/10 border border-indigo-500/20 rounded-xl text-indigo-400">
            <FolderPlus className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-slate-100">Initialize New Project</h3>
            <p className="text-xs text-slate-400">
              Spins up multi-tenant SQLite context, initial sprint, default epics, and DB workflows.
            </p>
          </div>
        </div>

        {error && (
          <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300 font-mono">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Project Name *
            </label>
            <input
              type="text"
              placeholder="e.g. My Next-Gen Vibe App"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500/50"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Product Vision / Goal
            </label>
            <textarea
              rows={3}
              placeholder="Describe the product vision and high-level deliverables..."
              value={vision}
              onChange={(e) => setVision(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500/50"
            />
          </div>

          <div className="p-3 bg-slate-950/60 border border-slate-800/80 rounded-xl space-y-1">
            <div className="flex items-center space-x-2 text-xs font-semibold text-indigo-300">
              <Database className="w-3.5 h-3.5" />
              <span>DB-Backed BMAD Auto-Seeding</span>
            </div>
            <p className="text-[11px] text-slate-400">
              Will automatically seed <code className="text-indigo-300 font-mono">system_context</code>, <code className="text-indigo-300 font-mono">Sprint 1</code>, <code className="text-indigo-300 font-mono">EPIC-1</code>, <code className="text-indigo-300 font-mono">STORY-101</code>, and register audit log in SQLite.
            </p>
          </div>

          <div className="flex items-center justify-end space-x-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white text-xs font-semibold rounded-xl shadow-lg transition-all disabled:opacity-50 flex items-center space-x-2"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{submitting ? 'Initializing...' : 'Initialize Project'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
