import React, { useState, useEffect } from 'react';
import { FileCode, Copy, Check, ExternalLink, ShieldCheck, Database, Terminal } from 'lucide-react';

export default function MasterPromptTab() {
  const [content, setContent] = useState('');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/myvibe-md')
      .then((res) => res.json())
      .then((data) => {
        if (data.content) {
          setContent(data.content);
        }
        setLoading(false);
      })
      .catch((err) => {
        console.error('Error fetching MYVIBE.md:', err);
        setLoading(false);
      });
  }, []);

  const handleCopy = () => {
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2 text-indigo-400 text-xs font-semibold uppercase tracking-wider mb-1">
            <FileCode className="w-4 h-4" />
            <span>Master Prompt Bridge</span>
          </div>
          <h2 className="text-xl font-bold text-white tracking-tight">MYVIBE.md Instruction Generator</h2>
          <p className="text-xs text-slate-400">Single markdown file injected into your AI coding assistant to enforce SQLite state mutations</p>
        </div>
        <button
          onClick={handleCopy}
          className="flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-lg shadow-indigo-600/25 hover:from-indigo-500 hover:to-purple-500 cursor-pointer transition-all"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
          <span>{copied ? 'Copied to Clipboard!' : 'Copy MYVIBE.md Prompt'}</span>
        </button>
      </div>

      {/* Code Display Window */}
      <div className="glass-panel rounded-2xl border border-indigo-500/30 overflow-hidden shadow-2xl">
        <div className="bg-slate-950 px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className="w-3 h-3 rounded-full bg-rose-500/80" />
            <div className="w-3 h-3 rounded-full bg-amber-500/80" />
            <div className="w-3 h-3 rounded-full bg-emerald-500/80" />
            <span className="text-xs font-mono text-slate-400 ml-2">MYVIBE.md</span>
          </div>
          <span className="text-xs font-mono text-indigo-400">Single Context Entry Point</span>
        </div>

        {loading ? (
          <div className="p-12 text-center text-xs text-slate-500">Loading MYVIBE.md contents...</div>
        ) : (
          <div className="p-6 bg-slate-950/90 overflow-x-auto max-h-[600px] overflow-y-auto font-mono text-xs text-slate-300 leading-relaxed space-y-4">
            <pre className="whitespace-pre-wrap">{content}</pre>
          </div>
        )}
      </div>
    </div>
  );
}
