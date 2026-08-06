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

/** Every entity endpoint falls back to the bootstrap project when none is selected. */
export const DEFAULT_PROJECT_ID = 'proj_myvibe';

/**
 * Attaches the acting project to a creation payload.
 *
 * `POST /api/epics` and `POST /api/invariants` read `project_id` directly.
 * `POST /api/stories` derives the project from its parent epic instead and
 * ignores the field — it is still sent so all three mutations carry the same
 * acting context, but the epic is what actually decides a story's project.
 */
export const VALID_TABS = ['overview', 'kanban', 'epics', 'workflows', 'invariants', 'logs', 'prompt', 'sql'];

export function buildMutationBody(payload, projectId) {
    const id = typeof projectId === 'string' ? projectId.trim() : '';
    const bodyObj = payload && !Array.isArray(payload) && typeof payload === 'object' ? payload : {};
    return { ...bodyObj, project_id: id || DEFAULT_PROJECT_ID };
}

/**
 * Decides which project the switcher should show after a refresh.
 *
 * `preferredId` is the project a mutation just created (AC #4). It outranks
 * both the previous selection and the "first project" fallback, because the
 * refresh that follows `POST /api/projects/init` would otherwise re-select
 * `projects[0]` and clobber the selection the modal just made.
 *
 * A `currentId` that names no project in the list — deleted elsewhere, or
 * filtered out — is repaired rather than left dangling, which is what made the
 * `<select>` render its first option while state still held the missing id.
 */
export function resolveSelectedProjectId(projects, currentId, preferredId) {
    const list = Array.isArray(projects) ? projects.filter((p) => p && typeof p.id === 'string' && p.id) : [];
    const has = (id) => typeof id === 'string' && id !== '' && list.some((p) => p.id === id);

    if (has(preferredId)) return preferredId;
    if (has(currentId)) return currentId;
    if (list.length > 0) return list[0].id;
    return typeof currentId === 'string' ? currentId : '';
}

/**
 * POSTs a creation payload and reports the outcome.
 *
 * `onSuccess` (the state refresh) fires ONLY on a 2xx whose body parses — a
 * 400 from a validation guard, an offline backend and an unparseable body are
 * all failures, and refreshing on any of them would paint over the error with
 * unchanged data and no page reload to reveal it (AC #2, #4).
 *
 * `fetchImpl` is injected so the zero-dependency suite can drive every branch
 * without spawning a server.
 */
export async function postEntity(url, body, { fetchImpl, onSuccess } = {}) {
    const doFetch = typeof fetchImpl === 'function' ? fetchImpl : (typeof fetch === 'function' ? fetch : null);
    if (!doFetch) return { ok: false, error: 'No fetch implementation available', data: null };

    try {
        const res = await doFetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        const contentType = res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-type') : null;
        const isJson = contentType ? contentType.includes('application/json') : typeof res.json === 'function';
        let payload = null;
        if (isJson) {
            try {
                payload = await res.json();
            } catch (jsonErr) {
                return { ok: false, error: jsonErr?.message || 'Failed to parse response body', data: null };
            }
        } else {
            return { ok: false, error: 'Response was not valid JSON', data: null };
        }
        if (!res.ok) {
            return { ok: false, error: (payload && payload.error) || `Request failed with status ${res.status}`, data: null };
        }
        if (typeof onSuccess === 'function') onSuccess();
        // Endpoints answer the standard envelope { ok: true, data }; the created
        // row is `data`, but tolerate a bare row from a not-yet-migrated route.
        const hasData = payload && typeof payload === 'object' && 'data' in payload;
        return { ok: true, error: null, data: hasData ? payload.data : payload };
    } catch (err) {
        return { ok: false, error: err?.message || 'Network request failed', data: null };
    }
}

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

  // Fetch all state from SQLite backend.
  //
  // `preferredProjectId` is threaded through so a caller that just created a
  // project can say which one must stay selected. The selection is applied with
  // the functional form of setState: `refreshData` is defined with an empty
  // dependency array and closes over `currentProjectId`, so reading that
  // variable here would see a pre-update value.
  const refreshData = (preferredProjectId) => {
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
        setCurrentProjectId((prev) => resolveSelectedProjectId(projData, prev, preferredProjectId));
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

  // The Kanban drawer used to PUT the agent/model change and patch its own copy
  // of the story, leaving this array — the one every surface reads — holding the
  // value the page loaded with. Routing the mutation through the owner instead
  // means the refresh that follows is what redraws the drawer, so a selection
  // cannot go stale and reopening the drawer cannot resurrect the old model.
  const handleUpdateStoryAgentModel = async (storyId, agent, model) => {
    try {
      const res = await fetch(`/api/stories/${storyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assigned_agent: agent, assigned_model: model }),
      });
      if (res.ok) {
        refreshData();
      } else {
        // The API rejects any id outside shared/runner-catalog.json, and any
        // model outside the selected agent's own list; refreshing on a 400 would
        // paint the stale row back over the failure in silence. The server's own
        // message is what names the offending field, so it is what gets logged —
        // the same convention createEntity follows below.
        const body = await res.json().catch(() => null);
        console.error('Failed to update story agent/model:', (body && body.error) || `HTTP ${res.status}`);
      }
    } catch (err) {
      console.error('Failed to update story agent/model:', err);
    }
  };

  // All three creation handlers share one plumbing path, so the "refresh only
  // on success" rule is stated once and tested once. A rejected mutation logs
  // the server's own message rather than failing silently.
  const createEntity = async (url, payload, label) => {
    const result = await postEntity(url, buildMutationBody(payload, currentProjectId), { onSuccess: refreshData });
    if (!result.ok) console.error(`Failed to create ${label}:`, result.error);
    return result;
  };

  const handleCreateEpic = (epicData) => createEntity('/api/epics', epicData, 'epic');

  const handleCreateStory = (storyData) => createEntity('/api/stories', storyData, 'story');

  const handleCreateInvariant = (invData) => createEntity('/api/invariants', invData, 'invariant');

  // AC #4: the freshly scaffolded project becomes the acting project, the whole
  // dashboard is re-read from SQLite, and the view returns to the metrics
  // surface so the new (empty) sprint is what the user lands on. The id is
  // handed to `refreshData` as well as set directly — the fetch resolves after
  // this handler returns, and its own fallback would otherwise re-select
  // `projects[0]`.
  const handleProjectCreated = (newProject) => {
    const newId = newProject && typeof newProject.id === 'string' ? newProject.id : '';
    if (newId) setCurrentProjectId(newId);
    refreshData(newId);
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
      {(() => {
        const resolvedActiveTab = VALID_TABS.includes(activeTab) ? activeTab : 'overview';

        return (
          <main aria-label="Dashboard workspace" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
            <div
              id={SURFACE_PANEL_ID}
              role="tabpanel"
              tabIndex={-1}
              aria-label={`${tabLabel(resolvedActiveTab)} surface`}
              className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:ring-offset-obsidian"
            >
            {resolvedActiveTab === 'overview' && (
              <OverviewTab
                stories={stories}
                epics={epics}
                sprints={sprints}
                invariants={invariants}
                logs={logs}
                onNavigateTab={setActiveTab}
              />
            )}

            {resolvedActiveTab === 'kanban' && (
              <KanbanTab
                stories={stories}
                onUpdateStoryStatus={handleUpdateStoryStatus}
                onUpdateStoryAgentModel={handleUpdateStoryAgentModel}
                onNewStoryClick={() => setActiveTab('epics')}
              />
            )}

            {resolvedActiveTab === 'epics' && (
              <EpicsTab
                epics={epics}
                stories={stories}
                onCreateEpic={handleCreateEpic}
                onCreateStory={handleCreateStory}
              />
            )}

            {resolvedActiveTab === 'workflows' && (
              <WorkflowsTab currentProjectId={currentProjectId} />
            )}

            {resolvedActiveTab === 'invariants' && (
              <InvariantsTab
                invariants={invariants}
                onCreateInvariant={handleCreateInvariant}
              />
            )}

            {/* Both surfaces write through to the same `refreshData`: the log
                inspector so a manual refresh reaches every sibling tab, and the
                SQL console because a console mutation is audited (AD-6) and may
                re-render the prompt bridge (AD-3), leaving the rest of the
                dashboard behind the database. */}
            {resolvedActiveTab === 'logs' && (
              <PersonaLogsTab logs={logs} onRefreshLogs={refreshData} />
            )}

            {resolvedActiveTab === 'prompt' && (
              <MasterPromptTab />
            )}

            {resolvedActiveTab === 'sql' && (
              <SqlConsoleTab onRefreshData={refreshData} />
            )}
            </div>
          </main>
        );
      })()}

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
