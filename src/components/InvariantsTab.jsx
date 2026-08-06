import React, { useState } from 'react';
import { ShieldCheck, Plus, AlertTriangle, BookOpen, Cpu } from 'lucide-react';

export default function InvariantsTab({ invariants, onCreateInvariant }) {
  const [showModal, setShowModal] = useState(false);
  const [category, setCategory] = useState('TECH_STACK');
  const [ruleTitle, setRuleTitle] = useState('');
  const [ruleDescription, setRuleDescription] = useState('');
  const [rationale, setRationale] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!ruleTitle.trim()) return;
    onCreateInvariant({
      category,
      rule_title: ruleTitle,
      rule_description: ruleDescription,
      rationale,
    });
    setRuleTitle('');
    setRuleDescription('');
    setRationale('');
    setShowModal(false);
  };

  const categoryColors = {
    TECH_STACK: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20',
    DATA_MODEL: 'bg-purple-500/10 text-purple-400 border-purple-500/20',
    SECURITY: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    API: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20',
    AI_PROTOCOL: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2 text-purple-400 text-xs font-semibold uppercase tracking-wider mb-1">
            <ShieldCheck className="w-4 h-4" />
            <span>@winston Architectural Rules</span>
          </div>
          <h2 className="text-xl font-bold text-white tracking-tight">Architecture Invariants</h2>
          <p className="text-xs text-slate-400">System invariants that AI coding agents MUST inspect and follow before modifying code</p>
        </div>
        <button
          onClick={() => setShowModal(true)}
          className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-purple-600 hover:bg-purple-500 text-white cursor-pointer shadow-lg shadow-purple-600/20 transition-all"
        >
          <Plus className="w-4 h-4" />
          <span>Add Invariant</span>
        </button>
      </div>

      {/* Invariants Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {invariants.map((inv) => {
          const colorClass = categoryColors[inv.category] || 'bg-slate-800 text-slate-300 border-slate-700';

          return (
            <div key={inv.id} className="glass-panel p-5 rounded-xl border border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className={`px-2.5 py-0.5 text-[10px] font-mono font-bold uppercase rounded border ${colorClass}`}>
                  {inv.category}
                </span>
                <span className="text-[10px] text-slate-500 font-mono">{inv.id}</span>
              </div>
              <h3 className="font-bold text-slate-100 text-base">{inv.rule_title}</h3>
              <p className="text-xs text-slate-300 bg-slate-900/80 p-3 rounded-lg border border-slate-800/60">
                {inv.rule_description}
              </p>
              {inv.rationale && (
                <div className="text-xs text-slate-400 italic flex items-start space-x-1.5 pt-1">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span>Rationale: {inv.rationale}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* New Invariant Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <form onSubmit={handleSubmit} className="glass-panel w-full max-w-md rounded-2xl border border-purple-500/30 p-6 space-y-4">
            <h3 className="text-lg font-bold text-white">Add Architecture Invariant</h3>
            <div>
              <label className="text-xs text-slate-400 font-semibold block mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none focus:border-purple-500"
              >
                <option value="TECH_STACK">TECH_STACK</option>
                <option value="DATA_MODEL">DATA_MODEL</option>
                <option value="AI_PROTOCOL">AI_PROTOCOL</option>
                <option value="SECURITY">SECURITY</option>
                <option value="API">API</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-slate-400 font-semibold block mb-1">Rule Title</label>
              <input
                type="text"
                required
                value={ruleTitle}
                onChange={(e) => setRuleTitle(e.target.value)}
                placeholder="e.g. Mandatory SQLite WAL Mode"
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none focus:border-purple-500"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 font-semibold block mb-1">Rule Description</label>
              <textarea
                required
                value={ruleDescription}
                onChange={(e) => setRuleDescription(e.target.value)}
                placeholder="Detailed invariant rule statement..."
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white h-20 focus:outline-none focus:border-purple-500"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 font-semibold block mb-1">Rationale</label>
              <input
                type="text"
                value={rationale}
                onChange={(e) => setRationale(e.target.value)}
                placeholder="Why is this invariant essential?"
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none focus:border-purple-500"
              />
            </div>
            <div className="flex justify-end space-x-3 pt-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-purple-600 text-white text-xs font-semibold hover:bg-purple-500"
              >
                Save Invariant
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
