import React, { useState, useEffect } from 'react';
import Header, { SURFACE_PANEL_ID, tabLabel } from './components/Header.jsx';
import OverviewTab from './components/OverviewTab.jsx';
import KanbanTab from './components/KanbanTab.jsx';
import EpicsTab from './components/EpicsTab.jsx';
import WorkflowsTab from './components/WorkflowsTab.jsx';
import InvariantsTab from './components/InvariantsTab.jsx';
import PersonaLogsTab from './components/PersonaLogsTab.jsx';
import MasterPromptTab from './components/MasterPromptTab.jsx';
import SqlConsoleTab from './components/SqlConsoleTab.jsx';
import NewProjectModal from './components/NewProjectModal.jsx';

/**
 * @param {object}  props
 * @param {boolean} [props.initialLoading=true] Render seam. Effects never run
 *   during server rendering, so without this the loaded shell (landmarks, skip
 *   link, tabpanel) would be unreachable for the accessibility suite. The
 *   default preserves the browser behaviour exactly — `main.jsx` renders
 *   `<App />` with no props.
 */
export default function App({ initialLoading = true }) {
  const [activeTab, setActiveTab] = useState('overview');
  const [projects, setProjects] = useState([]);
  const [currentProjectId, setCurrentProjectId] = useState('');
  const [sprints, setSprints] = useState([]);
  const [epics, setEpics] = useState([]);
  const [stories, setStories] = useState([]);
  const [invariants, setInvariants] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(initialLoading);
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
        if (projData && projData.length > 0 && projData[0]?.id && !currentProjectId) {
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
      // `role="status"` already implies aria-live="polite", and an aria-label
      // here would suppress the connection message it is meant to announce.
      <div
        role="status"
        className="min-h-screen bg-obsidian flex flex-col items-center justify-center space-y-4"
      >
        <div aria-hidden="true" className="w-12 h-12 rounded-xl bg-gradient-to-tr from-indigo-500 to-purple-500 animate-spin flex items-center justify-center p-1 glow-indigo">
          <div className="w-full h-full bg-obsidian rounded-lg" />
        </div>
        <p className="text-xs font-mono text-indigo-300">Connecting to .vibe/project.db (SQLite)...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-obsidian text-ink font-sans selection:bg-indigo-500 selection:text-white">
      {/* Skip link — first focusable element, jumps past the header tab strips
          straight to the active surface panel. `focus:fixed`, not
          `focus:absolute`: no ancestor establishes a containing block, so an
          absolutely positioned link resolves top/left against the document's
          initial containing block and paints off-screen once the page is
          scrolled. Fixed positioning pins it to the viewport instead. */}
      <a
        href={`#${SURFACE_PANEL_ID}`}
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-lg focus:bg-slate-900 focus:px-4 focus:py-2 focus:text-sm focus:text-ink focus:border focus:border-indigo-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:ring-offset-obsidian"
      >
        Skip to the active surface
      </a>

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

      {/* Main Container. The landmark keeps its `main` role; the tabpanel that
          the header's `aria-controls` points at is a separate inner element,
          because `role="tabpanel"` on <main> would destroy the landmark. */}
      <main aria-label="Dashboard workspace" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div
          id={SURFACE_PANEL_ID}
          role="tabpanel"
          tabIndex={-1}
          aria-label={`${tabLabel(activeTab)} surface`}
          className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:ring-offset-obsidian"
        >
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
        </div>
      </main>

      {/* New Project Modal */}
      <NewProjectModal
        isOpen={isNewProjectModalOpen}
        onClose={() => setIsNewProjectModalOpen(false)}
        onProjectCreated={handleProjectCreated}
      />

      {/* Footer */}
      <footer aria-label="Framework and database status" className="border-t border-slate-800/60 py-4 text-center text-xs text-slate-400">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>MyVibe Framework • Local SQLite Context Engine</span>
          <span className="font-mono text-indigo-300">Database: .vibe/project.db</span>
        </div>
      </footer>
    </div>
  );
}
