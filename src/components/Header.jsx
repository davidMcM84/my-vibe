import React from 'react';
import { Database, LayoutDashboard, Kanban as KanbanIcon, Layers, ShieldCheck, Terminal, FileCode, History, Plus, Cpu, FolderPlus } from 'lucide-react';

export default function Header({ 
  activeTab, 
  setActiveTab, 
  projects = [], 
  currentProjectId, 
  onSelectProject,
  onNewProjectClick,
  onNewStoryClick 
}) {
  const tabs = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'kanban', label: 'Kanban Board', icon: KanbanIcon },
    { id: 'epics', label: 'Epics & Stories', icon: Layers },
    { id: 'workflows', label: 'DB Workflows', icon: Cpu },
    { id: 'invariants', label: 'Invariants', icon: ShieldCheck },
    { id: 'logs', label: 'Persona Audit Logs', icon: History },
    { id: 'prompt', label: 'MYVIBE.md Bridge', icon: FileCode },
    { id: 'sql', label: 'SQL Console', icon: Terminal },
  ];

  return (
    <header className="sticky top-0 z-50 glass-panel border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo & Brand */}
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 via-purple-600 to-cyan-400 p-0.5 glow-indigo flex items-center justify-center">
              <div className="w-full h-full bg-slate-950 rounded-[10px] flex items-center justify-center">
                <Database className="w-5 h-5 text-indigo-400" />
              </div>
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="font-extrabold text-xl tracking-tight bg-gradient-to-r from-white via-slate-200 to-indigo-300 bg-clip-text text-transparent">
                  MyVibe
                </span>
                <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                  SQL BMAD v1.0
                </span>
              </div>
              <p className="text-xs text-slate-400 hidden sm:block">Local Context Engine & Dashboard</p>
            </div>
          </div>

          {/* Navigation Tabs */}
          <nav className="hidden xl:flex items-center space-x-1">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center space-x-2 px-3 py-2 rounded-lg text-xs font-medium transition-all ${
                    isActive
                      ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 glow-indigo'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/60'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? 'text-indigo-400' : 'text-slate-500'}`} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Quick Actions & Project Switcher */}
          <div className="flex items-center space-x-3">
            {/* Project Switcher */}
            {projects.length > 0 && (
              <select
                value={currentProjectId || projects[0]?.id}
                onChange={(e) => onSelectProject && onSelectProject(e.target.value)}
                className="bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 px-3 py-1.5 focus:outline-none focus:border-indigo-500/50"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.status})
                  </option>
                ))}
              </select>
            )}

            <button
              onClick={onNewProjectClick}
              className="flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 border border-indigo-500/30 text-indigo-300 hover:bg-indigo-950/40 transition-all cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">+ Project</span>
            </button>

            <button
              onClick={onNewStoryClick}
              className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-lg shadow-indigo-600/20 hover:from-indigo-500 hover:to-purple-500 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">New Story</span>
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Nav Scrollbar */}
        <div className="flex xl:hidden overflow-x-auto pb-2 space-x-2 scrollbar-none border-t border-slate-800/40 pt-2">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap ${
                  isActive ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30' : 'text-slate-400'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
}
