import React from 'react';
import { Layers, CheckCircle2, Clock, PlayCircle, ShieldCheck, History, Database, Sparkles, UserCheck } from 'lucide-react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, BarChart, Bar, XAxis, YAxis } from 'recharts';

export default function OverviewTab({ stories, epics, sprints, invariants, logs, onNavigateTab }) {
  const activeSprint = sprints.find((s) => s.status === 'ACTIVE') || sprints[0];
  const doneStories = stories.filter((s) => s.status === 'DONE').length;
  const inProgressStories = stories.filter((s) => s.status === 'IN_PROGRESS' || s.status === 'IN_REVIEW').length;
  const backlogStories = stories.filter((s) => s.status === 'BACKLOG').length;
  const totalStories = stories.length || 1;
  const completionPercentage = Math.round((doneStories / totalStories) * 100);

  const pieData = [
    { name: 'Completed', value: doneStories, color: '#10b981' },
    { name: 'In Progress', value: inProgressStories, color: '#6366f1' },
    { name: 'Backlog', value: backlogStories, color: '#64748b' },
  ];

  const personaMap = {
    mary: { name: 'Mary', role: 'Business Analyst', color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' },
    winston: { name: 'Winston', role: 'System Architect', color: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20' },
    amelia: { name: 'Amelia', role: 'Senior Developer', color: 'bg-purple-500/10 text-purple-400 border-purple-500/20' },
    john: { name: 'John', role: 'Product Manager', color: 'bg-amber-500/10 text-amber-400 border-amber-500/20' },
    paige: { name: 'Paige', role: 'Tech Writer', color: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20' },
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="glass-panel rounded-2xl p-6 relative overflow-hidden bg-gradient-to-r from-indigo-950/40 via-slate-900/60 to-purple-950/30 border border-indigo-500/20">
        <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
          <Database className="w-64 h-64 text-indigo-400" />
        </div>
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2 text-indigo-400 text-xs font-semibold uppercase tracking-wider mb-1">
              <Sparkles className="w-4 h-4 text-purple-400" />
              <span>Active Sprint • {activeSprint?.name || 'Sprint 1'}</span>
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              {activeSprint?.goal || 'MyVibe Framework Development'}
            </h1>
            <p className="text-sm text-slate-400 mt-1 max-w-2xl">
              Local SQL Database engine actively tracking all BMAD epics, user stories, and AI persona executions in <code className="text-indigo-300 font-mono">.vibe/project.db</code>.
            </p>
          </div>
          <div className="flex items-center space-x-4 bg-slate-950/60 p-4 rounded-xl border border-slate-800">
            <div>
              <div className="text-xs text-slate-400">Sprint Progress</div>
              <div className="text-2xl font-black text-indigo-400">{completionPercentage}%</div>
            </div>
            <div className="w-24 bg-slate-800 h-2.5 rounded-full overflow-hidden">
              <div
                className="bg-gradient-to-r from-indigo-500 to-purple-500 h-full rounded-full transition-all duration-500"
                style={{ width: `${completionPercentage}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Metrics Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Metric 1 */}
        <div className="glass-panel p-5 rounded-xl border border-slate-800 hover:border-indigo-500/30 transition-all">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Total Stories</span>
            <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-400">
              <Layers className="w-5 h-5" />
            </div>
          </div>
          <div className="text-2xl font-bold text-white mt-2">{totalStories}</div>
          <div className="text-xs text-slate-500 mt-1">{epics.length} Epics active</div>
        </div>

        {/* Metric 2 */}
        <div className="glass-panel p-5 rounded-xl border border-slate-800 hover:border-emerald-500/30 transition-all">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Completed Stories</span>
            <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>
          <div className="text-2xl font-bold text-white mt-2">{doneStories}</div>
          <div className="text-xs text-emerald-400/80 mt-1">{completionPercentage}% sprint completed</div>
        </div>

        {/* Metric 3 */}
        <div className="glass-panel p-5 rounded-xl border border-slate-800 hover:border-amber-500/30 transition-all">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">In Progress</span>
            <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
              <PlayCircle className="w-5 h-5" />
            </div>
          </div>
          <div className="text-2xl font-bold text-white mt-2">{inProgressStories}</div>
          <div className="text-xs text-slate-500 mt-1">Assigned to AI personas</div>
        </div>

        {/* Metric 4 */}
        <div className="glass-panel p-5 rounded-xl border border-slate-800 hover:border-purple-500/30 transition-all">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Architecture Invariants</span>
            <div className="p-2 rounded-lg bg-purple-500/10 text-purple-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
          </div>
          <div className="text-2xl font-bold text-white mt-2">{invariants.length}</div>
          <div className="text-xs text-purple-400/80 mt-1">Enforced by @winston</div>
        </div>
      </div>

      {/* Main Content Grid: Charts + Persona Log Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Visual Charts & Story Distribution */}
        <div className="lg:col-span-2 space-y-6">
          {/* Chart Card */}
          <div className="glass-panel p-6 rounded-xl border border-slate-800">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-semibold text-lg text-white">Story Status Distribution</h3>
                <p className="text-xs text-slate-400">Real-time status breakdown from SQLite database</p>
              </div>
              <button
                onClick={() => onNavigateTab('kanban')}
                className="text-xs text-indigo-400 hover:text-indigo-300 font-medium cursor-pointer"
              >
                View Kanban Board &rarr;
              </button>
            </div>
            <div className="h-64 flex items-center justify-center">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={85}
                    paddingAngle={5}
                    dataKey="value"
                  >
                    {pieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '8px', color: '#fff' }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex items-center justify-center space-x-6 pt-2 border-t border-slate-800">
              {pieData.map((d) => (
                <div key={d.name} className="flex items-center space-x-2 text-xs">
                  <div className="w-3 h-3 rounded-full" style={{ backgroundColor: d.color }} />
                  <span className="text-slate-300 font-medium">{d.name}:</span>
                  <span className="text-white font-bold">{d.value}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Epics Progress List */}
          <div className="glass-panel p-6 rounded-xl border border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-lg text-white">Active Epics</h3>
              <button
                onClick={() => onNavigateTab('epics')}
                className="text-xs text-indigo-400 hover:text-indigo-300 font-medium cursor-pointer"
              >
                Manage Epics &rarr;
              </button>
            </div>
            <div className="space-y-3">
              {epics.map((epic) => {
                const epicStories = stories.filter((s) => s.epic_id === epic.id);
                const epicDone = epicStories.filter((s) => s.status === 'DONE').length;
                const epicPct = epicStories.length ? Math.round((epicDone / epicStories.length) * 100) : 0;
                return (
                  <div key={epic.id} className="p-4 rounded-xl bg-slate-900/60 border border-slate-800/80">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center space-x-2">
                        <span className="px-2 py-0.5 text-xs font-mono font-bold bg-indigo-500/10 text-indigo-400 rounded">
                          {epic.epic_key}
                        </span>
                        <span className="font-medium text-slate-200 text-sm">{epic.title}</span>
                      </div>
                      <span className="text-xs text-slate-400 font-medium">{epicDone}/{epicStories.length} Stories ({epicPct}%)</span>
                    </div>
                    <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                      <div className="bg-indigo-500 h-full rounded-full" style={{ width: `${epicPct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: Persona Audit Log Feed */}
        <div className="space-y-6">
          <div className="glass-panel p-6 rounded-xl border border-slate-800">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center space-x-2">
                <History className="w-5 h-5 text-indigo-400" />
                <h3 className="font-semibold text-lg text-white">Persona Activity Feed</h3>
              </div>
              <button
                onClick={() => onNavigateTab('logs')}
                className="text-xs text-indigo-400 hover:text-indigo-300 cursor-pointer"
              >
                All Logs
              </button>
            </div>
            <div className="space-y-3 max-h-[450px] overflow-y-auto pr-1">
              {logs.slice(0, 6).map((log) => {
                const persona = personaMap[log.persona_name] || { name: log.persona_name, role: 'AI Agent', color: 'bg-slate-800 text-slate-300' };
                return (
                  <div key={log.id} className="p-3 rounded-lg bg-slate-900/80 border border-slate-800 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className={`px-2 py-0.5 rounded font-mono font-semibold text-[10px] border ${persona.color}`}>
                        @{log.persona_name}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-slate-300 font-medium">{log.summary}</p>
                    {log.sql_statements_executed && (
                      <code className="block p-1.5 rounded bg-slate-950 text-indigo-300 text-[10px] truncate font-mono">
                        {log.sql_statements_executed}
                      </code>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
