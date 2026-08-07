import React from 'react';
import { Database, LayoutDashboard, Kanban as KanbanIcon, Layers, ShieldCheck, Terminal, FileCode, History, Plus, Cpu, FolderPlus } from 'lucide-react';

/**
 * Id of the single `role="tabpanel"` element rendered by App.jsx. Exported so
 * the `aria-controls` target string lives in exactly one place.
 */
export const SURFACE_PANEL_ID = 'surface-panel';

/**
 * The one and only surface registry. Both the wide `<nav>` and the compact
 * (<1280px) scrolling strip are generated from this array, so the two layouts
 * cannot drift. Epic 4's Kanban board is already the second entry.
 */
export const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'kanban', label: 'Kanban Board', icon: KanbanIcon },
  { id: 'epics', label: 'Epics & Stories', icon: Layers },
  { id: 'workflows', label: 'DB Workflows', icon: Cpu },
  { id: 'invariants', label: 'Invariants', icon: ShieldCheck },
  { id: 'logs', label: 'Persona Audit Logs', icon: History },
  { id: 'prompt', label: 'MYVIBE.md Bridge', icon: FileCode },
  { id: 'sql', label: 'SQL Console', icon: Terminal },
];

export const THEMES = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'dracula', label: 'Dracula' },
  { id: 'high-contrast', label: 'High Contrast' },
];

/** Human label for a surface id; falls back to the id for unknown surfaces. */
export function tabLabel(id) {
  const tab = TABS.find((t) => t.id === id);
  return tab ? tab.label : id;
}

// AC #4: the active pill treatment, applied identically by both layouts.
const ACTIVE_TAB_CLASS = 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 glow-indigo';
const INACTIVE_TAB_CLASS = 'border border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/60';

// The base layer draws a global `outline` on :focus-visible; components that
// want a rounded ring instead opt out with `focus-visible:outline-none` and
// draw their own. Offsets are only safe outside the horizontal scroller.
const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:ring-offset-obsidian';
// Inside `overflow-x-auto` a ring offset is clipped at the scroller edges, so
// the compact strip uses an offset-free ring and the scroller reserves padding.
const FOCUS_RING_NO_OFFSET = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500';

/**
 * ARIA tab-pattern roving focus with automatic activation: Left/Right move
 * between tabs, Home/End jump to the ends, and the newly focused tab is also
 * activated so the surface and the roving tab stop stay in sync.
 *
 * Written without React hooks on purpose: `Header` must stay hook-free so the
 * test suite can invoke it directly and capture the real handlers. Sibling tabs
 * are located from the event target, so no refs are required.
 */
export function handleTabKeyDown(event) {
  if (!event || !event.key) return;
  const key = event.key;
  if (key !== 'ArrowRight' && key !== 'ArrowLeft' && key !== 'Home' && key !== 'End') return;

  // A modified arrow/Home/End chord belongs to the browser or the OS
  // (Alt+ArrowLeft is Back, Shift+Home extends a selection, and so on).
  // Intercepting it here would swallow it, so leave the event untouched.
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

  const current = event.currentTarget;
  if (!current) return;
  const list = (typeof current.closest === 'function' && current.closest('[role="tablist"]')) || current.parentElement;
  if (!list || typeof list.querySelectorAll !== 'function') return;

  const tabs = Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'));
  if (tabs.length === 0) return;

  const index = tabs.indexOf(current);
  if (index === -1) return;
  let next;
  if (key === 'Home') next = 0;
  else if (key === 'End') next = tabs.length - 1;
  else if (key === 'ArrowRight') next = (index + 1) % tabs.length;
  else next = (index - 1 + tabs.length) % tabs.length;

  if (typeof event.preventDefault === 'function') event.preventDefault();
  const target = tabs[next];
  if (target && typeof target.focus === 'function') {
    target.focus();
    if (typeof target.click === 'function') target.click();
  }
}

/**
 * Single tab renderer shared by both layouts.
 *
 * @param {object} tab              entry from TABS
 * @param {'desktop'|'compact'} variant  both layouts sit in the DOM at once
 *                                       (only CSS hides one), so element ids
 *                                       are variant-prefixed to stay unique
 * @param {string} resolvedActiveTab  the surface id resolved by `Header` — a
 *   real entry in TABS, never an unknown id. It drives BOTH `aria-selected`
 *   and the roving tab stop, so a tablist always has exactly one selected tab
 *   and exactly one tab in the document tab order.
 * @param {Function} setActiveTab
 */
function renderTab(tab, variant, resolvedActiveTab, setActiveTab) {
  const Icon = tab.icon;
  const isActive = resolvedActiveTab === tab.id;
  const compact = variant === 'compact';

  return (
    <button
      key={tab.id}
      id={`tab-${variant}-${tab.id}`}
      type="button"
      role="tab"
      aria-selected={isActive}
      aria-current={isActive ? 'true' : undefined}
      aria-controls={SURFACE_PANEL_ID}
      tabIndex={isActive ? 0 : -1}
      onKeyDown={handleTabKeyDown}
      onClick={() => typeof setActiveTab === 'function' && setActiveTab(tab.id)}
      className={`flex items-center ${compact ? 'space-x-1.5 px-2.5 py-1.5 rounded-md whitespace-nowrap' : 'space-x-2 px-3 py-2 rounded-lg transition-all'} text-xs font-medium ${isActive ? ACTIVE_TAB_CLASS : INACTIVE_TAB_CLASS} ${compact ? FOCUS_RING_NO_OFFSET : FOCUS_RING}`}
    >
      {Icon ? <Icon aria-hidden="true" className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} ${isActive ? 'text-indigo-300' : 'text-slate-400'}`} /> : null}
      <span>{tab.label}</span>
    </button>
  );
}

export default function Header({
  activeTab = 'overview',
  setActiveTab,
  projects = [],
  currentProjectId,
  onSelectProject,
  currentTheme = 'dark',
  onSelectTheme,
  onNewProjectClick,
  onNewStoryClick,
}) {
  // The active surface id is resolved exactly once, here. If `activeTab` is
  // unknown the first surface stands in, so each tablist always has exactly one
  // `aria-selected="true"` tab AND exactly one tab in the document tab order —
  // resolving those two independently is what let a tablist render zero
  // selected tabs.
  const activeIndex = TABS.findIndex((t) => t.id === activeTab);
  const resolvedActiveTab = activeIndex >= 0 ? activeTab : TABS[0].id;

  return (
    <header
      aria-label="MyVibe dashboard"
      className="sticky top-0 z-50 glass-panel border-b border-slate-800/80 backdrop-blur-md"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo & Brand */}
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 via-purple-600 to-cyan-400 p-0.5 glow-indigo flex items-center justify-center">
              <div className="w-full h-full bg-obsidian rounded-[10px] flex items-center justify-center">
                <Database aria-hidden="true" className="w-5 h-5 text-indigo-300" />
              </div>
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="font-extrabold text-xl tracking-tight bg-gradient-to-r from-white via-slate-200 to-indigo-300 bg-clip-text text-transparent">
                  MyVibe
                </span>
                <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
                  SQL BMAD v1.0
                </span>
              </div>
              <p className="text-xs text-slate-400 hidden sm:block">Local Context Engine &amp; Dashboard</p>
            </div>
          </div>

          {/* Navigation Tabs — wide viewports. `role="tablist"` goes on an inner
              element so the <nav> landmark's implicit navigation role survives. */}
          <nav aria-label="Primary surface navigation" className="hidden xl:block">
            <div role="tablist" aria-orientation="horizontal" aria-label="Dashboard surfaces" className="flex items-center space-x-1">
              {TABS.map((tab) => renderTab(tab, 'desktop', resolvedActiveTab, setActiveTab))}
            </div>
          </nav>

          {/* Quick Actions & Project Switcher */}
          <div className="flex items-center space-x-3">
            {/* Project Switcher */}
            {Array.isArray(projects) && projects.length > 0 && (
              <select
                id="header-project-select"
                aria-label="Active project"
                value={currentProjectId || projects[0]?.id}
                onChange={(e) => onSelectProject && onSelectProject(e.target.value)}
                className={`bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 px-3 py-1.5 focus:border-indigo-500/50 ${FOCUS_RING}`}
              >
                {projects.map((p, index) => p && (
                  <option key={p.id ?? index} value={p.id ?? ''}>
                    {p.name || 'Unnamed Project'} ({p.status || 'unknown'})
                  </option>
                ))}
              </select>
            )}

            {/* Theme Selector (STORY-710) */}
            <select
              id="header-theme-select"
              aria-label="Theme selection"
              value={currentTheme || 'dark'}
              onChange={(e) => onSelectTheme && onSelectTheme(e.target.value)}
              className={`bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 px-3 py-1.5 focus:border-indigo-500/50 ${FOCUS_RING}`}
            >
              {THEMES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>

            {/* WCAG 2.5.3 (Label in Name): the accessible name must contain the
                visible label verbatim, so `aria-label` and the visible <span>
                are kept identical. The "+" is supplied by the icon alone —
                spelling it out again beside a FolderPlus glyph rendered two. */}
            <button
              type="button"
              aria-label="New Project"
              onClick={() => onNewProjectClick && onNewProjectClick()}
              className={`flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 border border-indigo-500/30 text-indigo-300 hover:bg-indigo-950/40 transition-all cursor-pointer ${FOCUS_RING}`}
            >
              <FolderPlus aria-hidden="true" className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">New Project</span>
            </button>

            <button
              type="button"
              aria-label="New Story"
              onClick={() => onNewStoryClick && onNewStoryClick()}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-lg shadow-indigo-600/20 hover:from-indigo-500 hover:to-purple-500 transition-all cursor-pointer ${FOCUS_RING}`}
            >
              <Plus aria-hidden="true" className="w-4 h-4" />
              <span className="hidden sm:inline">New Story</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs — compact (<1280px) horizontal scroller. `px-1 py-1`
            reserves room so the focus ring is not clipped at the scroller edges. */}
        <nav aria-label="Compact surface navigation" className="xl:hidden border-t border-slate-800/40">
          <div
            role="tablist"
            aria-orientation="horizontal"
            aria-label="Dashboard surfaces, compact"
            className="flex overflow-x-auto scrollbar-none space-x-2 px-1 py-1 mt-2 mb-1"
          >
            {TABS.map((tab) => renderTab(tab, 'compact', resolvedActiveTab, setActiveTab))}
          </div>
        </nav>
      </div>
    </header>
  );
}
