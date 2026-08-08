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
import { resolveStatus } from './story-statuses.js';
import { activeEpicStories, CLOSED_EPIC_STATUS } from './epic-status.js';

/** Every entity endpoint falls back to the bootstrap project when none is selected. */
export const DEFAULT_PROJECT_ID = 'proj_myvibe';

/**
 * The collections a project owns, re-read from SQLite whenever the acting
 * project changes (AC #1).
 *
 * `/api/projects` is deliberately absent. Scoping the switcher by the current
 * selection would leave it listing exactly one project and strand the user on
 * whatever they last picked.
 */
export const SCOPED_ENDPOINTS = ['/api/sprints', '/api/epics', '/api/stories', '/api/invariants', '/api/persona-logs'];

/**
 * Adds `?project_id=` to a collection URL, or leaves it exactly as it was when
 * nothing is selected — an omitted parameter is what the API reads as "no
 * filter", so a blank selection keeps answering the whole table rather than
 * blanking the dashboard.
 *
 * The id is encoded so it cannot smuggle a second parameter into the query.
 */
export function scopedUrl(url, projectId) {
    const id = typeof projectId === 'string' ? projectId.trim() : '';
    return id ? `${url}?project_id=${encodeURIComponent(id)}` : url;
}

/**
 * Which project a row belongs to — the client-side twin of the server's
 * `COALESCE(s.project_id, e.project_id)`.
 *
 * `stories.project_id` arrived in a later migration, so rows written before it
 * are still NULL on disk and inherit their parent epic's project (which
 * `GET /api/stories` projects as `epic_project_id` for exactly this purpose).
 * Epics, sprints, invariants and logs only ever carry their own `project_id`,
 * so the same function serves every collection. A row owned by nobody resolves
 * to '' and is therefore filtered out rather than shown under every project.
 */
export function storyProjectId(row) {
    if (!row || typeof row !== 'object') return '';
    const own = typeof row.project_id === 'string' ? row.project_id.trim() : '';
    if (own) return own;
    return typeof row.epic_project_id === 'string' ? row.epic_project_id.trim() : '';
}

/** Keeps only the rows the active project owns; no selection means no filter. */
export function filterByProject(rows, projectId) {
    if (!Array.isArray(rows)) return [];
    const id = typeof projectId === 'string' ? projectId.trim() : '';
    if (!id) return rows;
    return rows.filter((row) => storyProjectId(row) === id);
}

/**
 * AC #1, #2, #3: one scoping decision applied to every surface at once, so the
 * Kanban board, the Overview metrics, the epic list, the invariants and the
 * persona feed can never disagree about which project is being shown.
 *
 * The server already answers scoped collections; repeating the filter here is
 * what makes a switch instant — the surfaces re-render from the new selection
 * without waiting for the re-read to land.
 */
export function scopeDashboardData(data, projectId) {
    const source = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    return {
        sprints: filterByProject(source.sprints, projectId),
        epics: filterByProject(source.epics, projectId),
        stories: filterByProject(source.stories, projectId),
        invariants: filterByProject(source.invariants, projectId),
        logs: filterByProject(source.logs, projectId),
    };
}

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
 * `stories` with one row's status replaced — the array both the optimistic move
 * and its rollback paint (AC #1, AC #5).
 *
 * Only the moved row is rebuilt. Cloning the whole array row-by-row would
 * re-render every card on the board for a one-card move, which is the stutter
 * the < 50ms budget exists to prevent; and when nothing actually changes the
 * *same* array comes back, so a no-op patch costs no render at all.
 *
 * `expected` is the guard the rollback needs and the forward move does not.
 * Between the optimistic paint and a failure response, a refresh may have landed
 * or the user may have dragged the card again — both spoke more recently than
 * the request that failed, so the rollback stands down rather than resurrecting
 * a lane the board has already moved past. The comparison folds separator drift
 * (`resolveStatus`), because a re-read can hand back `ready-for-dev` for the
 * `READY_FOR_DEV` that was posted and that is the same lane, not someone else's
 * edit.
 */
export function applyStoryStatus(rows, storyId, status, expected) {
    if (!Array.isArray(rows)) return [];
    let changed = false;
    const next = rows.map((row) => {
        if (!row || typeof row !== 'object' || row.id !== storyId) return row;
        if (expected !== undefined && resolveStatus(row.status) !== resolveStatus(expected)) return row;
        if (row.status === status) return row;
        changed = true;
        return { ...row, status };
    });
    return changed ? next : rows;
}

/**
 * The whole status mutation: paint the move, PUT it, then reconcile or roll back
 * (AC #1 → #5).
 *
 * Extracted from the component for the same reason `postEntity` is — every
 * branch (success, 400, offline, unparseable body, stale rollback) is reachable
 * from the zero-dependency suite without a browser or a live server.
 *
 * The paint happens before the first `await`, so it lands in the same tick as
 * the drop. That is what makes the < 50ms budget a property of the code rather
 * than of the network: no request latency can sit between the gesture and the
 * card arriving in its new lane.
 *
 * `onSuccess` fires ONLY on a 2xx. The row is on disk by then, but the
 * `persona_logs` entry the write left behind (AD-6) and the sprint and epic
 * counters it moved are not — only a re-read carries those, which is what keeps
 * the Overview velocity figures in step (AC #4). Refreshing on a failure would
 * paint unchanged data over the error and leave nothing to reveal it.
 *
 * @param {object}   deps
 * @param {object[]} deps.rows       The stories array as the user saw it; the
 *   original status is read from here, since the updater below cannot report it.
 * @param {Function} deps.setStories React state setter, called with an updater.
 * @param {Function} [deps.fetchImpl]
 * @param {Function} [deps.onSuccess]
 */
export async function updateStoryStatus(storyId, status, { rows, setStories, fetchImpl, onSuccess } = {}) {
    const doFetch = typeof fetchImpl === 'function' ? fetchImpl : (typeof fetch === 'function' ? fetch : null);
    const patch = typeof setStories === 'function' ? setStories : () => {};
    const previous = (Array.isArray(rows) ? rows : []).find((row) => row && typeof row === 'object' && row.id === storyId) || null;

    // AC #1: the card lands here, before the request is even constructed.
    patch((current) => applyStoryStatus(current, storyId, status));

    // AC #5: the board must never keep claiming a status the database refused.
    // A story the board does not hold has no original lane to restore — the PUT
    // still goes out, because the database is the authority on whether the id
    // exists, but a rollback would be inventing a status rather than undoing one.
    const rollback = (message) => {
        if (previous) patch((current) => applyStoryStatus(current, storyId, previous.status, status));
        console.error('Failed to update story status:', message);
        return { ok: false, error: message, data: null };
    };

    if (!doFetch) return rollback('No fetch implementation available');

    // A body that is missing, empty or not JSON is not itself the failure — the
    // status code already told us that — so it degrades to `null` and the code
    // becomes the message.
    const readJson = async (res) => {
        if (!res || typeof res.json !== 'function') return null;
        try {
            return await res.json();
        } catch (err) {
            return null;
        }
    };

    try {
        const res = await doFetch(`/api/stories/${encodeURIComponent(storyId)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            // Only the status travels. A lane move must not overwrite the title,
            // persona, agent or model the drawer may have just changed.
            body: JSON.stringify({ status }),
        });
        const payload = await readJson(res);
        if (!res.ok) return rollback((payload && payload.error) || `HTTP ${res.status}`);

        if (typeof onSuccess === 'function') onSuccess();
        // Endpoints answer the standard envelope { ok: true, data }; tolerate a
        // bare row from a not-yet-migrated route, as `postEntity` does.
        const hasData = payload && typeof payload === 'object' && 'data' in payload;
        return { ok: true, error: null, data: hasData ? payload.data : payload };
    } catch (err) {
        return rollback(err?.message || 'Network request failed');
    }
}

/**
 * Closes an epic — STORY-706 AC #1.
 *
 * Only `status` travels. `PUT /api/epics/:id` patches whichever columns it is
 * given, so sending the whole row back would let a close silently overwrite a
 * title, summary or priority edited elsewhere since the page loaded. The value
 * itself comes from `CLOSED_EPIC_STATUS` rather than a literal, so the status
 * the button writes and the status the board filters on cannot drift apart.
 *
 * There is no optimistic paint here, unlike `updateStoryStatus`. A close
 * *removes* every one of that epic's cards from the board, so painting it before
 * the database has agreed would empty lanes that a rejected write then has to
 * refill — far more jarring than the one refresh this costs. `onSuccess` fires
 * only on a 2xx for the usual reason: refreshing after a failure would paint the
 * unchanged row back over the error with nothing left to reveal it.
 *
 * `fetchImpl` is injected so the zero-dependency suite can drive every branch,
 * matching `postEntity` and `updateStoryStatus`.
 */
export async function closeEpic(epicId, { fetchImpl, onSuccess } = {}) {
    const doFetch = typeof fetchImpl === 'function' ? fetchImpl : (typeof fetch === 'function' ? fetch : null);
    if (!doFetch) return { ok: false, error: 'No fetch implementation available', data: null };

    // A body that is missing, empty or not JSON is not itself the failure — the
    // status code already said so — and degrades to `null`, as above.
    const readJson = async (res) => {
        if (!res || typeof res.json !== 'function') return null;
        try {
            return await res.json();
        } catch (err) {
            return null;
        }
    };

    try {
        // Encoded: an id carrying `/` would otherwise open a second path segment
        // and address a route nobody asked for.
        const res = await doFetch(`/api/epics/${encodeURIComponent(epicId)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: CLOSED_EPIC_STATUS }),
        });
        const payload = await readJson(res);
        if (!res.ok) {
            return { ok: false, error: (payload && payload.error) || `Request failed with status ${res.status}`, data: null };
        }
        if (typeof onSuccess === 'function') onSuccess();
        // The standard { ok: true, data } envelope; tolerate a bare row from a
        // not-yet-migrated route, as `postEntity` does.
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
 * @param {object} [props.initialData=null] Render seam, matching
 *   `initialLoading`. Effects never run during server rendering, so the only
 *   way to render a populated surface is to seed the state the fetches would
 *   otherwise fill: `{ activeTab, projects, currentProjectId, sprints, epics,
 *   stories, invariants, logs }`. Every field is optional and anything
 *   unrecognised is ignored, so the browser path — no prop at all — is
 *   byte-for-byte the behaviour it had before.
 */
export default function App({ initialLoading = true, initialData = null }) {
  const seed = initialData && typeof initialData === 'object' && !Array.isArray(initialData) ? initialData : {};
  const seedRows = (value) => (Array.isArray(value) ? value : []);

  const [activeTab, setActiveTab] = useState(VALID_TABS.includes(seed.activeTab) ? seed.activeTab : 'overview');
  const [projects, setProjects] = useState(seedRows(seed.projects));
  const [currentProjectId, setCurrentProjectId] = useState(typeof seed.currentProjectId === 'string' ? seed.currentProjectId : '');
  const [sprints, setSprints] = useState(seedRows(seed.sprints));
  const [epics, setEpics] = useState(seedRows(seed.epics));
  const [stories, setStories] = useState(seedRows(seed.stories));
  const [invariants, setInvariants] = useState(seedRows(seed.invariants));
  const [logs, setLogs] = useState(seedRows(seed.logs));
  const [loading, setLoading] = useState(initialLoading);
  const [isNewProjectModalOpen, setIsNewProjectModalOpen] = useState(false);
  const [currentTheme, setCurrentTheme] = useState(() => {
    if (typeof seed.theme === 'string' && seed.theme) return seed.theme;
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem('myvibe_theme') || 'dark';
    }
    return 'dark';
  });

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', currentTheme);
    }
    if (typeof localStorage !== 'undefined') {
      try { localStorage.setItem('myvibe_theme', currentTheme); } catch (e) {}
    }
  }, [currentTheme]);

  const handleSelectTheme = (newTheme) => {
    if (typeof newTheme === 'string' && newTheme) {
      setCurrentTheme(newTheme);
    }
  };

  // Endpoints answer with the standard envelope { ok: true, data: [...] }; the
  // routes not yet migrated still return a bare array, so accept both shapes.
  const unwrap = (res) => (res && Array.isArray(res.data) ? res.data : Array.isArray(res) ? res : []);

  // Re-reads every project-owned collection, scoped in SQLite rather than in
  // the browser (AC #1).
  //
  // Filtering the responses client-side would not be enough on its own:
  // /api/persona-logs answers a bounded page, so an unscoped read can come back
  // holding 50 rows that all belong to other projects and leave the active
  // project's audit trail looking empty (AD-6). Asking the database for the
  // project's own rows is what keeps the feed honest.
  const loadScopedData = (projectId) =>
    Promise.all(SCOPED_ENDPOINTS.map((endpoint) => fetch(scopedUrl(endpoint, projectId)).then((r) => r.json()).then(unwrap)))
      .then(([sprintData, epicData, storyData, invData, logData]) => {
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

  // Fetch all state from SQLite backend.
  //
  // The project list is read first and the collections second, rather than all
  // six in one batch: which project is active is decided by the list, and the
  // scoped reads cannot be issued before that answer exists.
  //
  // `preferredProjectId` is threaded through so a caller that just created a
  // project can say which one must stay selected — `handleProjectCreated` calls
  // `setCurrentProjectId` and `refreshData` in the same tick, so the value read
  // from this closure is still the pre-update one and only the argument can
  // name the new project.
  const refreshData = (preferredProjectId) =>
    fetch('/api/projects')
      .then((r) => r.json())
      .then(unwrap)
      .then((projData) => {
        const list = projData || [];
        setProjects(list);
        const nextProjectId = resolveSelectedProjectId(list, currentProjectId, preferredProjectId);
        setCurrentProjectId(nextProjectId);
        return loadScopedData(nextProjectId);
      })
      .catch((err) => {
        console.error('Failed to load MyVibe SQLite data:', err);
        setLoading(false);
      });

  useEffect(() => {
    refreshData();
  }, []);

  // Handlers for Mutations
  //
  // AC #1–#5: the drop repaints the board in this tick, the PUT follows, and the
  // refresh that lands afterwards is what carries the audit entry the write left
  // behind and the sprint/epic counters it moved. A rejected write puts the card
  // back where it came from.
  //
  // `stories` — the raw array, not `scoped.stories` — is what is read and
  // written: the scoped view is a filter of it, so patching the filtered copy
  // would leave the state the whole dashboard reads holding the old lane.
  const handleUpdateStoryStatus = (storyId, newStatus) =>
    updateStoryStatus(storyId, newStatus, { rows: stories, setStories, onSuccess: refreshData });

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

  // STORY-706 AC #1. The refresh that follows is what carries the epic's new
  // status onto every story row (`GET /api/stories` projects `epic_status`),
  // which is what empties the epic's lanes on the board — so the close and the
  // board filter are the same single re-read, not two states that can disagree.
  const handleCloseEpic = async (epicId) => {
    const result = await closeEpic(epicId, { onSuccess: refreshData });
    if (!result.ok) console.error('Failed to close epic:', result.error);
    return result;
  };

  // AC #4: the freshly scaffolded project becomes the acting project, the whole
  // dashboard is re-read from SQLite, and the view returns to the metrics
  // surface so the new (empty) sprint is what the user lands on. The id is
  // handed to `refreshData` as well as set directly — the fetch resolves after
  // this handler returns, and its own fallback would otherwise re-select
  // `projects[0]`.
  // AC #1: picking a project in the header switcher does two things. The state
  // change re-derives `scoped` below, so every surface repaints on the spot;
  // the re-read then replaces the collections with the database's own scoped
  // answer, which is what makes the bounded persona-log page correct for the
  // newly selected project rather than a filtered page of the old one.
  const handleSelectProject = (projectId) => {
    const nextProjectId = typeof projectId === 'string' ? projectId : '';
    setCurrentProjectId(nextProjectId);
    loadScopedData(nextProjectId);
  };

  const handleProjectCreated = (newProject) => {
    const newId = newProject && typeof newProject.id === 'string' ? newProject.id : '';
    if (newId) setCurrentProjectId(newId);
    refreshData(newId);
    setActiveTab('overview');
  };

  // AC #1, #2, #3: every surface below reads from here, never from the raw
  // state arrays, so no tab can be left showing another project's rows.
  const scoped = scopeDashboardData({ sprints, epics, stories, invariants, logs }, currentProjectId);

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
        onSelectProject={handleSelectProject}
        currentTheme={currentTheme}
        onSelectTheme={handleSelectTheme}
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
                stories={scoped.stories}
                epics={scoped.epics}
                sprints={scoped.sprints}
                invariants={scoped.invariants}
                logs={scoped.logs}
                onNavigateTab={setActiveTab}
              />
            )}

            {resolvedActiveTab === 'kanban' && (
              <KanbanTab
                // STORY-706 AC #2 — and only here. The filter is the board's
                // alone: Overview still counts a closed epic's stories toward
                // velocity (the work was done), and the Epics surface must keep
                // listing them or the epic becomes unreachable. Filtering at the
                // prop rather than inside KanbanTab keeps the lane counters
                // honest for free, since they count the array they are handed.
                stories={activeEpicStories(scoped.stories)}
                epics={scoped.epics}
                onUpdateStoryStatus={handleUpdateStoryStatus}
                onUpdateStoryAgentModel={handleUpdateStoryAgentModel}
                onCreateStory={handleCreateStory}
                onNewStoryClick={() => setActiveTab('epics')}
              />
            )}

            {resolvedActiveTab === 'epics' && (
              <EpicsTab
                epics={scoped.epics}
                stories={scoped.stories}
                onCreateEpic={handleCreateEpic}
                onCreateStory={handleCreateStory}
                onCloseEpic={handleCloseEpic}
              />
            )}

            {resolvedActiveTab === 'workflows' && (
              <WorkflowsTab currentProjectId={currentProjectId} />
            )}

            {resolvedActiveTab === 'invariants' && (
              <InvariantsTab
                invariants={scoped.invariants}
                onCreateInvariant={handleCreateInvariant}
              />
            )}

            {/* Both surfaces write through to the same `refreshData`: the log
                inspector so a manual refresh reaches every sibling tab, and the
                SQL console because a console mutation is audited (AD-6) and may
                re-render the prompt bridge (AD-3), leaving the rest of the
                dashboard behind the database. */}
            {resolvedActiveTab === 'logs' && (
              <PersonaLogsTab logs={scoped.logs} onRefreshLogs={refreshData} />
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
