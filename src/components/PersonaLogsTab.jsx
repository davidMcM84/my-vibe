import React, { useState } from 'react';
import { History, Filter, Terminal, User, Code, Clock } from 'lucide-react';

export default function PersonaLogsTab({ logs }) {
  const [personaFilter, setPersonaFilter] = useState('ALL');

  const filteredLogs = personaFilter === 'ALL' ? logs : logs.filter((l) => l.persona_name === personaFilter);

  const personaBadges = {
    mary: { label: '@mary', role: 'Business Analyst', color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' },
    winston: { label: '@winston', role: 'System Architect', color: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20' },
    amelia: { label: '@amelia', role: 'Senior Developer', color: 'bg-purple-500/10 text-purple-400 border-purple-500/20' },
    john: { label: '@john', role: 'Product Manager', color: 'bg-amber-500/10 text-amber-400 border-amber-500/20' },
    paige: { label: '@paige', role: 'Tech Writer', color: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20' },
    sql_console: { label: '@sql_console', role: 'Interactive Console', color: 'bg-slate-800 text-slate-300 border-slate-700' },
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">AI Persona Audit Trail</h2>
          <p className="text-xs text-slate-400">Complete historical log of all SQL statements and state changes executed by BMAD personas</p>
        </div>
        {/* Filter Dropdown */}
        <div className="flex items-center space-x-2">
          <Filter className="w-4 h-4 text-slate-400" />
          <select
            value={personaFilter}
            onChange={(e) => setPersonaFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none focus:border-indigo-500"
          >
            <option value="ALL">All Personas</option>
            <option value="mary">@mary (Business Analyst)</option>
            <option value="winston">@winston (System Architect)</option>
            <option value="amelia">@amelia (Senior Developer)</option>
            <option value="john">@john (Product Manager)</option>
            <option value="paige">@paige (Tech Writer)</option>
            <option value="sql_console">@sql_console (Console)</option>
          </select>
        </div>
      </div>

      {/* Logs Table / Timeline */}
      <div className="glass-panel rounded-xl border border-slate-800 overflow-hidden">
        <div className="divide-y divide-slate-800/80">
          {filteredLogs.map((log) => {
            const persona = personaBadges[log.persona_name] || { label: `@${log.persona_name}`, role: 'AI Agent', color: 'bg-slate-800 text-slate-300' };

            return (
              <div key={log.id} className="p-4 hover:bg-slate-900/40 transition-colors space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center space-x-2">
                    <span className={`px-2.5 py-0.5 text-xs font-mono font-bold rounded border ${persona.color}`}>
                      {persona.label}
                    </span>
                    <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider bg-slate-950 px-2 py-0.5 rounded">
                      {log.action_type}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500 flex items-center space-x-1">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{new Date(log.timestamp).toLocaleString()}</span>
                  </span>
                </div>

                <p className="text-sm font-medium text-slate-200">{log.summary}</p>

                {log.sql_statements_executed && (
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800/80">
                    <div className="text-[10px] text-slate-500 font-mono mb-1 flex items-center space-x-1">
                      <Terminal className="w-3 h-3 text-indigo-400" />
                      <span>SQL Executed:</span>
                    </div>
                    <code className="text-xs font-mono text-indigo-300 whitespace-pre-wrap block overflow-x-auto">
                      {log.sql_statements_executed}
                    </code>
                  </div>
                )}
              </div>
            );
          })}

          {filteredLogs.length === 0 && (
            <div className="p-8 text-center text-xs text-slate-500">
              No audit logs found for this filter.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
