import React, { useState } from 'react';
import { Terminal, Play, RotateCcw, Table, CheckCircle2, AlertCircle } from 'lucide-react';

export default function SqlConsoleTab() {
  const [sql, setSql] = useState('SELECT * FROM stories ORDER BY created_at DESC;');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const handleExecute = async () => {
    if (!sql.trim()) return;
    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const res = await fetch('/api/sql/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql }),
      });
      let payload;
      try {
        payload = await res.json();
      } catch (e) {
        payload = { error: `Server returned HTTP ${res.status} ${res.statusText}` };
      }

      if (!res.ok) {
        throw new Error(payload.error || `SQL Execution failed (HTTP ${res.status})`);
      }
      // Results arrive inside the standard envelope { ok: true, data }
      setResult(payload.data || payload);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const presetQueries = [
    { label: 'All Stories', sql: 'SELECT * FROM stories ORDER BY created_at DESC;' },
    { label: 'Active Epics', sql: 'SELECT * FROM epics;' },
    { label: 'Persona Logs', sql: 'SELECT * FROM persona_logs ORDER BY timestamp DESC LIMIT 10;' },
    { label: 'Invariants', sql: 'SELECT * FROM architecture_invariants;' },
    { label: 'Complete STORY-102', sql: "UPDATE stories SET status = 'DONE' WHERE story_key = 'STORY-102';" },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2 text-emerald-400 text-xs font-semibold uppercase tracking-wider mb-1">
            <Terminal className="w-4 h-4" />
            <span>Interactive SQLite Console</span>
          </div>
          <h2 className="text-xl font-bold text-white tracking-tight">Direct SQL Query & Mutation Tool</h2>
          <p className="text-xs text-slate-400">Run read/write SQLite queries directly against <code className="text-indigo-300 font-mono">.vibe/project.db</code></p>
        </div>
      </div>

      {/* Preset Query Shortcuts */}
      <div className="flex flex-wrap gap-2">
        <span className="text-xs text-slate-500 self-center font-medium">Quick Presets:</span>
        {presetQueries.map((preset) => (
          <button
            key={preset.label}
            onClick={() => setSql(preset.sql)}
            className="px-2.5 py-1 rounded-lg text-xs font-mono bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 cursor-pointer transition-all"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Query Input Box */}
      <div className="glass-panel rounded-2xl border border-indigo-500/30 overflow-hidden shadow-xl">
        <div className="bg-slate-950 px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Terminal className="w-4 h-4 text-indigo-400" />
            <span className="text-xs font-mono text-slate-300">SQLite Console Editor</span>
          </div>
          <button
            onClick={handleExecute}
            disabled={loading}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer shadow-lg shadow-emerald-600/20 transition-all disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{loading ? 'Executing...' : 'Run Query'}</span>
          </button>
        </div>

        <textarea
          value={sql}
          onChange={(e) => setSql(e.target.value)}
          rows={5}
          className="w-full p-4 bg-slate-950/90 text-indigo-300 font-mono text-xs focus:outline-none resize-y"
          placeholder="Enter SQL statement here..."
        />
      </div>

      {/* Error Output */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-300 text-xs font-mono flex items-start space-x-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">SQL Error:</span> {error}
          </div>
        </div>
      )}

      {/* Results View */}
      {result && (
        <div className="glass-panel p-6 rounded-2xl border border-slate-800 space-y-4">
          <div className="flex items-center justify-between text-xs border-b border-slate-800 pb-3">
            <span className="font-semibold text-white flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Query Executed Successfully</span>
            </span>
            <span className="font-mono text-slate-400">
              {result.type === 'SELECT' ? `${result.rowsCount} Rows Returned` : `Mutated ${result.changes} Rows`}
            </span>
          </div>

          {result.type === 'SELECT' && (
            result.columns && result.columns.length > 0 ? (
              <div className="overflow-x-auto max-h-96 overflow-y-auto">
                <table className="w-full text-left text-xs font-mono text-slate-300 border-collapse">
                  <thead>
                    <tr className="bg-slate-900 border-b border-slate-800 text-indigo-400">
                      {result.columns.map((col) => (
                        <th key={col} className="p-2.5 font-bold">{col}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {result.rows && result.rows.length > 0 ? (
                      result.rows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-slate-900/40">
                          {result.columns.map((col) => {
                            const val = row[col];
                            const displayVal = val === null || val === undefined
                              ? <span className="text-slate-600 italic">null</span>
                              : (typeof val === 'object' ? JSON.stringify(val) : String(val));
                            return (
                              <td key={col} className="p-2.5 max-w-xs truncate">{displayVal}</td>
                            );
                          })}
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={result.columns.length} className="p-4 text-center text-slate-500 italic">
                          0 rows returned matching query
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-4 text-center text-slate-500 italic text-xs">
                0 rows returned
              </div>
            )
          )}

          {result.type === 'MUTATION' && (
            <div className="p-4 rounded-xl bg-emerald-950/30 border border-emerald-500/20 text-xs text-emerald-300 font-mono">
              <p>✓ Database mutation applied successfully. Affected rows: {result.changes}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
