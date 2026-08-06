import React, { useState, useEffect } from 'react';
import Header from './components/Header.jsx';
import OverviewTab from './components/OverviewTab.jsx';
import KanbanTab from './components/KanbanTab.jsx';
import EpicsTab from './components/EpicsTab.jsx';
import WorkflowsTab from './components/WorkflowsTab.jsx';
import InvariantsTab from './components/InvariantsTab.jsx';
import PersonaLogsTab from './components/PersonaLogsTab.jsx';
import MasterPromptTab from './components/MasterPromptTab.jsx';
import SqlConsoleTab from './components/SqlConsoleTab.jsx';
import NewProjectModal from './components/NewProjectModal.jsx';

export default function App() {
  const [activeTab, setActiveTab] = useState('overview');
  const [projects, setProjects] = useState([]);
  const [currentProjectId, setCurrentProjectId] = useState('');
  const [sprints, setSprints] = useState([]);
  const [epics, setEpics] = useState([]);
  const [stories, setStories] = useState([]);
  const [invariants, setInvariants] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isNewProjectModalOpen, setIsNewProjectModalOpen] = useState(false);

  // Endpoints answer with the standard envelope { ok: true, data: [...] }; the
  // routes not yet migrated still return a bare array, so accept both shapes.
  const unwrap = (res) => (res && Array.isArray(res.data) ? res.data : Array.isArray(res) ? res : []);

  // Fetch all state from SQLite backend
  const refreshData = () => {
    Promise.all([
      fetch('/api/projects').then((r) => r.json()).then(unwrap),
      fetch('/api/sprints').then((r) => r.json()).then(unwrap),
      fetch('/api/epics').then((r) => r.json()).then(unwrap),
      fetch('/api/stories').then((r) => r.json()).then(unwrap),
      fetch('/api/invariants').then((r) => r.json()).then(unwrap),
      fetch('/api/persona-logs').then((r) => r.json()).then(unwrap),
    ])
      .then(([projData, sprintData, epicData, storyData, invData, logData]) => {
        setProjects(projData || []);
        if (projData && projData.length > 0 && !currentProjectId) {
          setCurrentProjectId(projData[0].id);
        }
        setSprints(sprintData || []);
        setEpics(epicData || []);
        setStories(storyData || []);
        setInvariants(invData || []);
        setLogs(logData || []);
        setLoading(false);
      })
      .catch((err) => {
        console.error('Failed to load MyVibe SQLite data:', err);
        setLoading(false);
      });
  };

  useEffect(() => {
    refreshData();
  }, []);

  // Handlers for Mutations
  const handleUpdateStoryStatus = async (storyId, newStatus) => {
    try {
      const res = await fetch(`/api/stories/${storyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) {
        refreshData();
      }
    } catch (err) {
      console.error('Failed to update story status:', err);
    }
  };

  const handleCreateEpic = async (epicData) => {
    try {
      const res = await fetch('/api/epics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...epicData, project_id: currentProjectId || 'proj_myvibe' }),
      });
      if (res.ok) {
        refreshData();
      }
    } catch (err) {
      console.error('Failed to create epic:', err);
    }
  };

  const handleCreateStory = async (storyData) => {
    try {
      const res = await fetch('/api/stories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(storyData),
      });
      if (res.ok) {
        refreshData();
      }
    } catch (err) {
      console.error('Failed to create story:', err);
    }
  };

  const handleCreateInvariant = async (invData) => {
    try {
      const res = await fetch('/api/invariants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...invData, project_id: currentProjectId || 'proj_myvibe' }),
      });
      if (res.ok) {
        refreshData();
      }
    } catch (err) {
      console.error('Failed to create invariant:', err);
    }
  };

  const handleProjectCreated = (newProject) => {
    setCurrentProjectId(newProject.id);
    refreshData();
    setActiveTab('overview');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-indigo-500 to-purple-500 animate-spin flex items-center justify-center p-1 glow-indigo">
          <div className="w-full h-full bg-slate-950 rounded-lg" />
        </div>
        <p className="text-xs font-mono text-indigo-400">Connecting to .vibe/project.db (SQLite)...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100 font-sans selection:bg-indigo-500 selection:text-white">
      {/* Header */}
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        projects={projects}
        currentProjectId={currentProjectId}
        onSelectProject={setCurrentProjectId}
        onNewProjectClick={() => setIsNewProjectModalOpen(true)}
        onNewStoryClick={() => setActiveTab('epics')}
      />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {activeTab === 'overview' && (
          <OverviewTab
            stories={stories}
            epics={epics}
            sprints={sprints}
            invariants={invariants}
            logs={logs}
            onNavigateTab={setActiveTab}
          />
        )}

        {activeTab === 'kanban' && (
          <KanbanTab
            stories={stories}
            onUpdateStoryStatus={handleUpdateStoryStatus}
            onNewStoryClick={() => setActiveTab('epics')}
          />
        )}

        {activeTab === 'epics' && (
          <EpicsTab
            epics={epics}
            stories={stories}
            onCreateEpic={handleCreateEpic}
            onCreateStory={handleCreateStory}
          />
        )}

        {activeTab === 'workflows' && (
          <WorkflowsTab currentProjectId={currentProjectId} />
        )}

        {activeTab === 'invariants' && (
          <InvariantsTab
            invariants={invariants}
            onCreateInvariant={handleCreateInvariant}
          />
        )}

        {activeTab === 'logs' && (
          <PersonaLogsTab logs={logs} />
        )}

        {activeTab === 'prompt' && (
          <MasterPromptTab />
        )}

        {activeTab === 'sql' && (
          <SqlConsoleTab />
        )}
      </main>

      {/* New Project Modal */}
      <NewProjectModal
        isOpen={isNewProjectModalOpen}
        onClose={() => setIsNewProjectModalOpen(false)}
        onProjectCreated={handleProjectCreated}
      />

      {/* Footer */}
      <footer className="border-t border-slate-800/60 py-4 text-center text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>MyVibe Framework • Local SQLite Context Engine</span>
          <span className="font-mono text-indigo-400">Database: .vibe/project.db</span>
        </div>
      </footer>
    </div>
  );
}
