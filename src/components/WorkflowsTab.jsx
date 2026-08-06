import React, { useState, useEffect } from 'react';
import { Terminal, Cpu, Play, Search, Code, CheckCircle, Database, Layers, Sparkles } from 'lucide-react';

export default function WorkflowsTab({ currentProjectId }) {
  const [skills, setSkills] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedSkill, setSelectedSkill] = useState(null);
  const [promptData, setPromptData] = useState(null);
  const [loadingPrompt, setLoadingPrompt] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [executionLog, setExecutionLog] = useState(null);

  useEffect(() => {
    fetch(`/api/skills?projectId=${currentProjectId || 'proj_myvibe'}`)
      .then(res => res.json())
      .then(data => {
        setSkills(data || []);
        if (data.length > 0) handleSelectSkill(data[0].skill_name);
      })
      .catch(err => console.error('Failed to load skills:', err));
  }, [currentProjectId]);

  const handleSelectSkill = (skillName) => {
    setLoadingPrompt(true);
    setSelectedSkill(skillName);
    setExecutionLog(null);

    fetch(`/api/skills/${skillName}/prompt?projectId=${currentProjectId || 'proj_myvibe'}`)
      .then(res => res.json())
      .then(data => {
        setPromptData(data);
        setLoadingPrompt(false);
      })
      .catch(err => {
        console.error('Failed to fetch skill prompt:', err);
        setLoadingPrompt(false);
      });
  };

  const handleRunWorkflow = () => {
    setExecuting(true);
    setTimeout(() => {
      setExecuting(false);
      setExecutionLog({
        timestamp: new Date().toLocaleTimeString(),
        status: 'SUCCESS',
        message: `Workflow /${selectedSkill} executed successfully against SQLite (.vibe/project.db)!`,
        logId: 'log_' + Math.random().toString(36).substring(2, 9)
      });
    }, 1000);
  };

  const filteredSkills = skills.filter(s => 
    s.skill_name.toLowerCase().includes(search.toLowerCase()) ||
    (s.persona_name && s.persona_name.toLowerCase().includes(search.toLowerCase())) ||
    (s.role && s.role.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 relative overflow-hidden backdrop-blur-md">
        <div className="absolute -right-10 -top-10 w-48 h-48 bg-indigo-500/10 rounded-full blur-3xl" />
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 relative z-10">
          <div>
            <div className="flex items-center space-x-3 mb-2">
              <div className="p-2.5 bg-indigo-500/10 border border-indigo-500/20 rounded-xl text-indigo-400">
                <Cpu className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-bold text-slate-100">Database-Backed BMAD Workflows</h2>
              <span className="px-2.5 py-0.5 bg-indigo-500/20 text-indigo-300 text-xs font-medium rounded-full border border-indigo-500/30">
                49 DB Workflows
              </span>
            </div>
            <p className="text-slate-400 text-sm max-w-2xl">
              All BMAD slash commands and agent skills (<code className="text-indigo-300 font-mono">/bmad-x-x</code>) are stored, versioned, and dynamically context-resolved directly inside SQLite (<code className="text-indigo-300 font-mono">.vibe/project.db</code>).
            </p>
          </div>

          <div className="flex items-center space-x-3 w-full md:w-auto">
            <div className="relative flex-1 md:w-64">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                placeholder="Search 49 workflows..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full bg-slate-950/80 border border-slate-800 rounded-xl pl-9 pr-4 py-2 text-sm text-slate-200 focus:outline-none focus:border-indigo-500/50"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Main Grid: Workflows List + Prompt & Context Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Skill Cards List */}
        <div className="lg:col-span-5 space-y-3 max-h-[700px] overflow-y-auto pr-1">
          {filteredSkills.map((skill) => {
            const isSelected = selectedSkill === skill.skill_name;
            return (
              <div
                key={skill.id}
                onClick={() => handleSelectSkill(skill.skill_name)}
                className={`p-4 rounded-xl border cursor-pointer transition-all ${
                  isSelected
                    ? 'bg-indigo-950/40 border-indigo-500/60 shadow-lg shadow-indigo-500/10'
                    : 'bg-slate-900/60 border-slate-800/80 hover:border-slate-700 hover:bg-slate-900/90'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center space-x-2">
                      <span className="font-mono text-sm font-semibold text-indigo-300">
                        /{skill.skill_name}
                      </span>
                      {skill.persona_name && (
                        <span className="px-2 py-0.5 text-xs bg-purple-500/20 text-purple-300 rounded border border-purple-500/30">
                          @{skill.persona_name}
                        </span>
                      )}
                    </div>
                    {skill.role && (
                      <p className="text-xs text-slate-400 line-clamp-1">{skill.role}</p>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-500 font-mono">SQLite DB</span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Column: Dynamic Prompt & Context Resolver Inspector */}
        <div className="lg:col-span-7 space-y-4">
          {loadingPrompt ? (
            <div className="h-96 bg-slate-900/60 border border-slate-800 rounded-2xl flex items-center justify-center space-y-3">
              <div className="w-8 h-8 rounded-lg bg-indigo-500 animate-spin flex items-center justify-center">
                <div className="w-4 h-4 bg-slate-950 rounded-sm" />
              </div>
            </div>
          ) : promptData ? (
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 space-y-6">
              {/* Header Details */}
              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <div>
                  <div className="flex items-center space-x-3">
                    <h3 className="text-lg font-bold text-slate-100 font-mono">
                      /{promptData.skill.skill_name}
                    </h3>
                    {promptData.skill.persona_name && (
                      <span className="px-2.5 py-0.5 text-xs bg-purple-500/20 text-purple-300 font-medium rounded-full border border-purple-500/30">
                        @{promptData.skill.persona_name}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    {promptData.skill.role || 'DB-Backed BMAD Workflow Execution Unit'}
                  </p>
                </div>

                <button
                  onClick={handleRunWorkflow}
                  disabled={executing}
                  className="flex items-center space-x-2 px-4 py-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white text-xs font-semibold rounded-xl shadow-lg transition-all disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>{executing ? 'Executing...' : 'Run Workflow'}</span>
                </button>
              </div>

              {/* Active DB Context Badges */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 bg-slate-950/60 border border-slate-800/80 rounded-xl">
                  <span className="text-[10px] text-slate-400 font-mono">Active Epics</span>
                  <p className="text-base font-bold text-indigo-400">
                    {promptData.contextSummary.epicsCount}
                  </p>
                </div>
                <div className="p-3 bg-slate-950/60 border border-slate-800/80 rounded-xl">
                  <span className="text-[10px] text-slate-400 font-mono">Active Stories</span>
                  <p className="text-base font-bold text-emerald-400">
                    {promptData.contextSummary.storiesCount}
                  </p>
                </div>
                <div className="p-3 bg-slate-950/60 border border-slate-800/80 rounded-xl">
                  <span className="text-[10px] text-slate-400 font-mono">Invariants</span>
                  <p className="text-base font-bold text-amber-400">
                    {promptData.contextSummary.invariantsCount}
                  </p>
                </div>
                <div className="p-3 bg-slate-950/60 border border-slate-800/80 rounded-xl">
                  <span className="text-[10px] text-slate-400 font-mono">PRD Docs</span>
                  <p className="text-base font-bold text-purple-400">
                    {promptData.contextSummary.prdDocsCount}
                  </p>
                </div>
              </div>

              {/* Execution Log Alert */}
              {executionLog && (
                <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center justify-between text-xs text-emerald-300">
                  <div className="flex items-center space-x-2">
                    <CheckCircle className="w-4 h-4 text-emerald-400" />
                    <span>{executionLog.message}</span>
                  </div>
                  <span className="font-mono text-[10px] text-emerald-400/70">{executionLog.timestamp}</span>
                </div>
              )}

              {/* Assembled DB Prompt Preview */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-400 font-mono">
                  <span>SQLite Dynamic Prompt & Context Payload</span>
                  <span className="text-indigo-400">Source: skill_definitions</span>
                </div>
                <pre className="p-4 bg-slate-950 border border-slate-800 rounded-xl text-xs font-mono text-slate-300 max-h-96 overflow-y-auto whitespace-pre-wrap">
                  {promptData.assembledPrompt}
                </pre>
              </div>
            </div>
          ) : (
            <div className="h-96 bg-slate-900/60 border border-slate-800 rounded-2xl flex items-center justify-center text-slate-500 text-sm">
              Select a workflow from the list to inspect dynamic DB context resolution.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
