// State Store
const state = {
  skills: [],
  filteredSkills: [],
  activeTab: 'workflows-tab',
  activeModalTab: 'modal-assembled',
  currentSkill: null,
  currentPromptData: null,
  dbContext: null,
  runs: [],
  selectedRun: null,
  projects: [],
  activeProjectId: 'proj_myvibe',
  theme: localStorage.getItem('myvibe_theme') || 'dark',
  filters: {
    search: '',
    persona: 'ALL',
    role: 'ALL'
  },
  viewMode: 'grid'
};

// DOM Elements Cache
const elements = {
  navBtns: document.querySelectorAll('.nav-btn'),
  tabContents: document.querySelectorAll('.tab-content'),
  skillsGrid: document.getElementById('skills-grid'),
  skillSearch: document.getElementById('skill-search'),
  clearSearch: document.getElementById('clear-search'),
  personaFilter: document.getElementById('persona-filter'),
  roleFilter: document.getElementById('role-filter'),
  gridViewBtn: document.getElementById('grid-view-btn'),
  listViewBtn: document.getElementById('list-view-btn'),
  resultsCount: document.getElementById('results-count'),

  // Theme Switcher
  themeSwitcher: document.getElementById('theme-switcher'),

  // Project Switcher & New Project Modal
  projectSwitcher: document.getElementById('project-switcher'),
  openNewProjectModalBtn: document.getElementById('open-new-project-modal-btn'),
  newProjectModal: document.getElementById('new-project-modal'),
  newProjectModalCloseBtn: document.getElementById('new-project-modal-close-btn'),
  newProjectCancelBtn: document.getElementById('new-project-cancel-btn'),
  newProjectForm: document.getElementById('new-project-form'),
  newProjectId: document.getElementById('new-project-id'),
  newProjectName: document.getElementById('new-project-name'),
  newProjectVision: document.getElementById('new-project-vision'),
  newProjectPersona: document.getElementById('new-project-persona'),
  newProjectStatus: document.getElementById('new-project-status'),
  
  // Stats
  skillsCountBadge: document.getElementById('skills-count-badge'),
  totalSkillsNum: document.getElementById('total-skills-num'),
  activeEpicsNum: document.getElementById('active-epics-num'),
  invariantsNum: document.getElementById('invariants-num'),

  // Modal
  previewModal: document.getElementById('preview-modal'),
  modalSkillName: document.getElementById('modal-skill-name'),
  modalCloseBtn: document.getElementById('modal-close-btn'),
  modalTabBtns: document.querySelectorAll('.modal-tab-btn'),
  modalTabContents: document.querySelectorAll('.modal-tab-content'),
  modalPersona: document.getElementById('modal-persona'),
  modalRole: document.getElementById('modal-role'),
  modalPromptSize: document.getElementById('modal-prompt-size'),
  modalPromptText: document.getElementById('modal-prompt-text'),
  modalContextDetails: document.getElementById('modal-context-details'),
  modalRawDetails: document.getElementById('modal-raw-details'),
  modalCliCmd: document.getElementById('modal-cli-cmd'),
  copyCliBtn: document.getElementById('copy-cli-btn'),
  dryRunBtn: document.getElementById('dry-run-btn'),
  executeWorkflowBtn: document.getElementById('execute-workflow-btn'),
  modalStoryKey: document.getElementById('modal-story-key'),
  executionRunnerBox: document.getElementById('execution-runner-box'),
  runnerLogText: document.getElementById('runner-log-text'),
  runnerStatusChip: document.getElementById('runner-status-chip'),

  // DB Context Inspector
  refreshContextBtn: document.getElementById('refresh-context-btn'),
  ctxEpicsCount: document.getElementById('ctx-epics-count'),
  ctxStoriesCount: document.getElementById('ctx-stories-count'),
  ctxInvariantsCount: document.getElementById('ctx-invariants-count'),
  ctxStoriesBreakdown: document.getElementById('ctx-stories-breakdown'),
  ctxEpicsList: document.getElementById('ctx-epics-list'),
  ctxInvariantsList: document.getElementById('ctx-invariants-list'),

  // Epics & Kanban
  refreshEpicsBtn: document.getElementById('refresh-epics-btn'),

  // Runs
  refreshRunsBtn: document.getElementById('refresh-runs-btn'),
  runsList: document.getElementById('runs-list'),
  runDetailTitle: document.getElementById('run-detail-title'),
  runDetailStatus: document.getElementById('run-detail-status'),
  runLogOutput: document.getElementById('run-log-output')
};

// Initialize Application
document.addEventListener('DOMContentLoaded', () => {
  initThemeSwitcher();
  initNavigation();
  initFilters();
  initModal();
  initProjectSwitcher();
  initProjectModal();
  loadProjectsList();
  loadSkills();
  loadEpicsAndKanban();
  loadDbContext();
  loadRunsHistory();
});

// Theme Switching & Persistence
function initThemeSwitcher() {
  const savedTheme = localStorage.getItem('myvibe_theme') || 'dark';
  applyTheme(savedTheme);

  if (elements.themeSwitcher) {
    elements.themeSwitcher.value = savedTheme;
    elements.themeSwitcher.addEventListener('change', (e) => {
      const selectedTheme = e.target.value;
      applyTheme(selectedTheme);
      localStorage.setItem('myvibe_theme', selectedTheme);
    });
  }
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  document.body.setAttribute('data-theme', theme);
}

// Navigation Handling
function initNavigation() {
  elements.navBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const targetTab = btn.getAttribute('data-tab');
      
      elements.navBtns.forEach(b => b.classList.remove('active'));
      elements.tabContents.forEach(c => c.classList.remove('active'));

      btn.classList.add('active');
      document.getElementById(targetTab).classList.add('active');
      state.activeTab = targetTab;

      if (targetTab === 'epics-kanban-tab') {
        loadEpicsAndKanban();
      } else if (targetTab === 'context-tab' && !state.dbContext) {
        loadDbContext();
      } else if (targetTab === 'runs-tab') {
        loadRunsHistory();
      }
    });
  });

  if (elements.refreshEpicsBtn) {
    elements.refreshEpicsBtn.addEventListener('click', loadEpicsAndKanban);
  }
  if (elements.refreshContextBtn) {
    elements.refreshContextBtn.addEventListener('click', loadDbContext);
  }
  if (elements.refreshRunsBtn) {
    elements.refreshRunsBtn.addEventListener('click', loadRunsHistory);
  }
}

// Filter and Search Event Listeners
function initFilters() {
  elements.skillSearch.addEventListener('input', (e) => {
    state.filters.search = e.target.value.trim().toLowerCase();
    elements.clearSearch.style.display = state.filters.search ? 'inline-block' : 'none';
    applyFilters();
  });

  elements.clearSearch.addEventListener('click', () => {
    elements.skillSearch.value = '';
    state.filters.search = '';
    elements.clearSearch.style.display = 'none';
    applyFilters();
  });

  elements.personaFilter.addEventListener('change', (e) => {
    state.filters.persona = e.target.value;
    applyFilters();
  });

  elements.roleFilter.addEventListener('change', (e) => {
    state.filters.role = e.target.value;
    applyFilters();
  });

  elements.gridViewBtn.addEventListener('click', () => {
    state.viewMode = 'grid';
    elements.gridViewBtn.classList.add('active');
    elements.listViewBtn.classList.remove('active');
    elements.skillsGrid.classList.remove('list-view');
  });

  elements.listViewBtn.addEventListener('click', () => {
    state.viewMode = 'list';
    elements.listViewBtn.classList.add('active');
    elements.gridViewBtn.classList.remove('active');
    elements.skillsGrid.classList.add('list-view');
  });
}

// Fetch Skills from API
async function loadSkills() {
  try {
    const res = await fetch(`/api/skills?project_id=${encodeURIComponent(state.activeProjectId)}`);
    const data = await res.json();

    if (data.success) {
      state.skills = data.skills;
      state.filteredSkills = data.skills;

      // Update counters
      elements.skillsCountBadge.textContent = data.count;
      elements.totalSkillsNum.textContent = data.count;

      applyFilters();
    } else {
      showErrorState('Failed to load skills from database: ' + data.error);
    }
  } catch (err) {
    showErrorState('Error connecting to backend REST API: ' + err.message);
  }
}

// Filter Skills Logic
function applyFilters() {
  const { search, persona, role } = state.filters;

  state.filteredSkills = state.skills.filter(skill => {
    // Search query matching
    const matchesSearch = !search || 
      skill.skill_name.toLowerCase().includes(search) ||
      (skill.persona_name && skill.persona_name.toLowerCase().includes(search)) ||
      (skill.role && skill.role.toLowerCase().includes(search)) ||
      (skill.identity && skill.identity.toLowerCase().includes(search)) ||
      (skill.principles && skill.principles.toLowerCase().includes(search));

    // Persona filter matching
    const matchesPersona = persona === 'ALL' || 
      (skill.persona_name && skill.persona_name.toLowerCase() === persona.toLowerCase());

    // Role filter matching
    const matchesRole = role === 'ALL' || 
      (skill.role && skill.role.toLowerCase().includes(role.toLowerCase()));

    return matchesSearch && matchesPersona && matchesRole;
  });

  renderSkillsGrid();
}

// Render Skills Grid Cards
function renderSkillsGrid() {
  elements.resultsCount.textContent = `Showing ${state.filteredSkills.length} of ${state.skills.length} skills`;

  if (state.filteredSkills.length === 0) {
    elements.skillsGrid.innerHTML = `
      <div class="loading-state">
        <p>🔍 No skill definitions match your search filters.</p>
        <button class="btn btn-secondary btn-sm" onclick="resetAllFilters()" style="margin-top:0.75rem;">Reset Filters</button>
      </div>
    `;
    return;
  }

  elements.skillsGrid.innerHTML = state.filteredSkills.map(skill => {
    const persona = skill.persona_name ? `@${skill.persona_name}` : '@system';
    const role = skill.role || 'BMAD Skill Definition';
    const preview = skill.identity || skill.system_prompt || 'No description provided.';

    return `
      <div class="skill-card">
        <div>
          <div class="skill-header">
            <div class="skill-name">${escapeHtml(skill.skill_name)}</div>
            <span class="persona-tag">${escapeHtml(persona)}</span>
          </div>
          <div class="role-badge">${escapeHtml(role)}</div>
          <div class="skill-preview-text">${escapeHtml(preview)}</div>
        </div>
        <div class="skill-footer">
          <button class="btn btn-secondary btn-sm btn-flex-1" onclick="openSkillPreview('${escapeHtml(skill.skill_name)}')">
            🔍 Inspect Prompt
          </button>
          <button class="btn btn-primary btn-sm" onclick="quickRunSkill('${escapeHtml(skill.skill_name)}')">
            🚀 Run
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function resetAllFilters() {
  elements.skillSearch.value = '';
  elements.personaFilter.value = 'ALL';
  elements.roleFilter.value = 'ALL';
  state.filters = { search: '', persona: 'ALL', role: 'ALL' };
  applyFilters();
}

// Modal Handling & Prompt Inspection
function initModal() {
  elements.modalCloseBtn.addEventListener('click', closeModal);
  elements.previewModal.addEventListener('click', (e) => {
    if (e.target === elements.previewModal) closeModal();
  });

  elements.modalTabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const targetTab = btn.getAttribute('data-modaltab');
      elements.modalTabBtns.forEach(b => b.classList.remove('active'));
      elements.modalTabContents.forEach(c => c.classList.remove('active'));

      btn.classList.add('active');
      document.getElementById(targetTab).classList.add('active');
      state.activeModalTab = targetTab;
    });
  });

  if (elements.copyCliBtn) {
    elements.copyCliBtn.addEventListener('click', () => {
      const cmdText = elements.modalCliCmd.textContent;
      navigator.clipboard.writeText(cmdText).then(() => {
        elements.copyCliBtn.textContent = '✅ Copied!';
        setTimeout(() => elements.copyCliBtn.textContent = '📋 Copy', 2000);
      });
    });
  }

  elements.dryRunBtn.addEventListener('click', () => triggerWorkflowRun(true));
  elements.executeWorkflowBtn.addEventListener('click', () => triggerWorkflowRun(false));
}

async function openSkillPreview(skillName) {
  state.currentSkill = state.skills.find(s => s.skill_name === skillName);
  elements.modalSkillName.textContent = skillName;
  elements.previewModal.classList.add('active');
  elements.executionRunnerBox.style.display = 'none';

  const storyKey = elements.modalStoryKey.value || 'STORY-603';
  elements.modalCliCmd.textContent = `myvibe run ${skillName} --story ${storyKey}`;

  elements.modalPromptText.textContent = 'Assembling dynamic prompt from SQLite...';

  try {
    const res = await fetch(`/api/skills/${skillName}/prompt`);
    const data = await res.json();

    if (data.success) {
      state.currentPromptData = data;

      elements.modalPersona.textContent = data.persona_name ? `@${data.persona_name}` : '@john';
      elements.modalRole.textContent = data.role || 'BMAD Skill Definition';
      elements.modalPromptSize.textContent = `${data.assembled_prompt.length} chars`;
      elements.modalPromptText.textContent = data.assembled_prompt;

      // Render Injected Context Tab
      elements.modalContextDetails.innerHTML = `
        <div class="metrics-list" style="margin-bottom:1rem;">
          <div class="metric-item"><span class="label">Active Epics</span><span class="val highlight">${data.db_context.active_epics_count}</span></div>
          <div class="metric-item"><span class="label">Total Stories</span><span class="val highlight">${data.db_context.total_stories_count}</span></div>
          <div class="metric-item"><span class="label">Invariants</span><span class="val highlight">${data.db_context.invariants_count}</span></div>
        </div>
        <h4 style="font-size:0.85rem; text-transform:uppercase; color:var(--text-dim); margin-bottom:0.5rem;">Active Epics Summary</h4>
        <pre class="terminal-box sm">${data.db_context.epics.map(e => `[${e.epic_key}] ${e.title} (${e.status})`).join('\n')}</pre>
        <h4 style="font-size:0.85rem; text-transform:uppercase; color:var(--text-dim); margin-top:1rem; margin-bottom:0.5rem;">Architecture Invariants Summary</h4>
        <pre class="terminal-box sm">${data.db_context.invariants.map((inv, i) => `${i+1}. [${inv.category}] ${inv.rule_title}: ${inv.rule_description}`).join('\n')}</pre>
      `;

      // Render Raw Skill Tab
      const rawSkill = state.currentSkill || {};
      elements.modalRawDetails.innerHTML = `
        <p><strong>Persona:</strong> @${rawSkill.persona_name || 'N/A'}</p>
        <p><strong>Role:</strong> ${rawSkill.role || 'N/A'}</p>
        <p><strong>Identity:</strong> ${rawSkill.identity || 'N/A'}</p>
        <p><strong>Principles:</strong> ${rawSkill.principles || 'N/A'}</p>
        <p><strong>Communication Style:</strong> ${rawSkill.communication_style || 'N/A'}</p>
        <p style="margin-top:0.75rem;"><strong>Raw System Prompt:</strong></p>
        <pre class="terminal-box sm">${escapeHtml(rawSkill.system_prompt || '')}</pre>
      `;
    } else {
      elements.modalPromptText.textContent = 'Error: ' + data.error;
    }
  } catch (err) {
    elements.modalPromptText.textContent = 'Failed to load prompt: ' + err.message;
  }
}

function closeModal() {
  elements.previewModal.classList.remove('active');
}

// Trigger Workflow Run from API
async function triggerWorkflowRun(dryRun = false) {
  if (!state.currentSkill) return;
  const skillName = state.currentSkill.skill_name;
  const storyKey = elements.modalStoryKey.value || 'STORY-603';

  elements.executionRunnerBox.style.display = 'block';
  elements.runnerStatusChip.textContent = dryRun ? 'DRY-RUN' : 'RUNNING';
  elements.runnerStatusChip.className = 'status-chip running';
  elements.runnerLogText.textContent = `[${new Date().toISOString()}] Initiating workflow ${skillName} (${dryRun ? 'Dry Run' : 'Live Execution'})...`;

  try {
    const res = await fetch(`/api/skills/${skillName}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        story: storyKey,
        dryRun: dryRun
      })
    });

    const data = await res.json();

    if (data.success) {
      elements.runnerStatusChip.textContent = dryRun ? 'DRY-RUN DONE' : 'COMPLETED';
      elements.runnerStatusChip.className = 'status-chip';
      
      if (dryRun) {
        elements.runnerLogText.textContent = `[DRY RUN SUCCESS]\nSkill: ${skillName}\nPersona: @${data.skill.persona_name}\nPrompt Size: ${data.assembledPrompt.length} chars\nDB Context: ${data.dbContext.activeEpics.length} Active Epics, ${data.dbContext.totalStories} Stories, ${data.dbContext.invariants.length} Invariants.`;
      } else {
        elements.runnerLogText.textContent = data.logs;
        loadRunsHistory(); // Reload runs in background
      }
    } else {
      elements.runnerStatusChip.textContent = 'FAILED';
      elements.runnerStatusChip.className = 'status-chip';
      elements.runnerLogText.textContent = `[ERROR] ${data.error}`;
    }
  } catch (err) {
    elements.runnerStatusChip.textContent = 'ERROR';
    elements.runnerLogText.textContent = `[NETWORK ERROR] ${err.message}`;
  }
}

function quickRunSkill(skillName) {
  openSkillPreview(skillName);
  setTimeout(() => {
    triggerWorkflowRun(false);
  }, 400);
}

// DB Context Inspector Loader
async function loadDbContext() {
  try {
    const res = await fetch(`/api/skills/context/live?project_id=${encodeURIComponent(state.activeProjectId)}`);
    const data = await res.json();

    if (data.success) {
      state.dbContext = data.context;
      const ctx = data.context;

      elements.ctxEpicsCount.textContent = `${ctx.activeEpics.length} Active Epics`;
      elements.activeEpicsNum.textContent = ctx.activeEpics.length;
      elements.ctxStoriesCount.textContent = `${ctx.totalStories} Stories`;
      elements.ctxInvariantsCount.textContent = `${ctx.invariants.length} Rules`;
      elements.invariantsNum.textContent = ctx.invariants.length;

      // Update project ID label if present
      const projIdEl = document.getElementById('ctx-project-id');
      if (projIdEl) projIdEl.textContent = state.activeProjectId;

      // Stories Breakdown
      elements.ctxStoriesBreakdown.innerHTML = ctx.storiesBreakdown.map(s => 
        `<span class="chip">${escapeHtml(s.status)}: ${s.count}</span>`
      ).join('');

      // Epics List
      elements.ctxEpicsList.innerHTML = ctx.activeEpics.map(e => `
        <div class="epic-item">
          <div class="item-header">
            <span class="item-key">${escapeHtml(e.epic_key)}</span>
            <span class="item-status">${escapeHtml(e.status)}</span>
          </div>
          <div class="item-title">${escapeHtml(e.title)}</div>
        </div>
      `).join('');

      // Invariants List
      elements.ctxInvariantsList.innerHTML = ctx.invariants.map((inv, idx) => `
        <div class="invariant-item">
          <div class="item-header">
            <span class="item-key font-mono">[${escapeHtml(inv.category)}] Rule #${idx + 1}</span>
          </div>
          <div class="item-title">${escapeHtml(inv.rule_title)}</div>
          <div class="item-desc">${escapeHtml(inv.rule_description)}</div>
          ${inv.rationale ? `<div class="item-desc" style="color:var(--accent-amber);">Rationale: ${escapeHtml(inv.rationale)}</div>` : ''}
        </div>
      `).join('');

    }
  } catch (err) {
    console.error('Failed to load DB context:', err);
  }
}

// Epics & Active Kanban Board Loader & Status Mutation Handlers
async function loadEpicsAndKanban() {
  const epicsGridEl = document.getElementById('epics-grid');
  const epicsBadgeEl = document.getElementById('epics-count-badge');

  try {
    // 1. Fetch Epics
    const epicsRes = await fetch(`/api/epics?project_id=${encodeURIComponent(state.activeProjectId)}`);
    const epicsData = await epicsRes.json();

    if (epicsData.success) {
      const epics = epicsData.epics;
      if (epicsBadgeEl) epicsBadgeEl.textContent = `${epics.length} Epics Total`;

      if (epicsGridEl) {
        if (epics.length === 0) {
          epicsGridEl.innerHTML = `<p style="grid-column: 1/-1; color: var(--text-dim);">No epics found for this project.</p>`;
        } else {
          epicsGridEl.innerHTML = epics.map(epic => {
            const isCompleted = epic.status === 'COMPLETE';
            const total = epic.total_stories || 0;
            const completed = epic.completed_stories || 0;
            const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
            const canClose = epic.can_close;

            return `
              <div class="epic-card-box ${isCompleted ? 'completed-epic' : ''}">
                <div>
                  <div class="epic-card-top">
                    <span class="epic-card-key">${escapeHtml(epic.epic_key)}</span>
                    <span class="epic-status-badge ${escapeHtml(epic.status.toLowerCase())}">${escapeHtml(epic.status)}</span>
                  </div>
                  <div class="epic-card-title">${escapeHtml(epic.title)}</div>
                  <div class="epic-card-summary">${escapeHtml(epic.summary || '')}</div>
                </div>

                <div>
                  <div class="epic-progress-bar-container">
                    <div class="epic-progress-text">
                      <span>Stories Progress</span>
                      <span>${completed} / ${total} (${pct}%)</span>
                    </div>
                    <div class="epic-progress-track">
                      <div class="epic-progress-fill" style="width: ${pct}%;"></div>
                    </div>
                  </div>

                  ${isCompleted 
                    ? `<button class="btn btn-sm btn-secondary" style="width:100%; opacity:0.7;" disabled>✓ Epic Closed (COMPLETE)</button>`
                    : `<button class="btn-close-epic" onclick="closeEpic('${escapeHtml(epic.id)}')" ${canClose ? '' : 'disabled title="All stories must be DONE before closing this epic"'}>
                        ${canClose ? '🔒 Close Epic' : '⏳ Waiting for Story Completion (' + completed + '/' + total + ')'}
                       </button>`
                  }
                </div>
              </div>
            `;
          }).join('');
        }
      }
    }

    // 2. Fetch Active Kanban Stories
    const kanbanRes = await fetch(`/api/epics/kanban?project_id=${encodeURIComponent(state.activeProjectId)}`);
    const kanbanData = await kanbanRes.json();

    if (kanbanData.success) {
      const cols = kanbanData.columns;

      ['backlog', 'todo', 'in-progress', 'done'].forEach(colKey => {
        const keyUpper = colKey.toUpperCase().replace('-', '_');
        const stories = cols[keyUpper] || [];
        
        const countEl = document.getElementById(`count-${colKey}`);
        const cardsEl = document.getElementById(`cards-${colKey}`);

        if (countEl) countEl.textContent = stories.length;
        if (cardsEl) {
          if (stories.length === 0) {
            cardsEl.innerHTML = `<div style="font-size:0.75rem; color:var(--text-dim); text-align:center; padding:1.5rem 0;">No active stories</div>`;
          } else {
            cardsEl.innerHTML = stories.map(s => {
              let agentDot = '';
              const runStatus = (s.agent_run_status || '').toUpperCase();
              if (runStatus === 'RUNNING' || runStatus === 'IN_PROGRESS') {
                agentDot = `<span class="agent-status-dot running" title="Background agent running..."></span>`;
              } else if (runStatus === 'COMPLETED' || runStatus === 'PASSED' || runStatus === 'SUCCESS' || runStatus === 'DONE') {
                agentDot = `<span class="agent-status-dot completed" title="Agent run completed"></span>`;
              } else if (runStatus === 'FAILED' || runStatus === 'ERRORED') {
                agentDot = `<span class="agent-status-dot failed" title="Agent run failed"></span>`;
              }

              return `
                <div class="kanban-story-card">
                  <div class="story-card-top">
                    <div>
                      <span class="story-key">${escapeHtml(s.story_key)}</span>
                      ${agentDot}
                    </div>
                    <span class="story-epic-tag">${escapeHtml(s.epic_key || s.epic_id)}</span>
                  </div>
                  <div class="story-title">${escapeHtml(s.title)}</div>
                  <div class="story-persona">Assigned: @${escapeHtml(s.assigned_persona || 'amelia')}</div>
                </div>
              `;
            }).join('');
          }
        }
      });
    }

  } catch (err) {
    console.error('Failed to load epics and kanban board:', err);
  }
}

async function closeEpic(epicId) {
  if (!confirm('Are you sure you want to close this Epic? Closed epics will be marked as COMPLETE and its stories filtered off the Kanban board.')) {
    return;
  }

  try {
    const res = await fetch(`/api/epics/${encodeURIComponent(epicId)}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'COMPLETE',
        persona: 'amelia'
      })
    });

    const data = await res.json();

    if (data.success) {
      loadEpicsAndKanban();
      loadDbContext();
    } else {
      alert(`Error closing epic: ${data.error}`);
    }
  } catch (err) {
    alert(`Network error closing epic: ${err.message}`);
  }
}

// Project Switcher & Initialization Handlers
function initProjectSwitcher() {
  if (elements.projectSwitcher) {
    elements.projectSwitcher.addEventListener('change', (e) => {
      state.activeProjectId = e.target.value;
      loadSkills();
      loadEpicsAndKanban();
      loadDbContext();
    });
  }
}

async function loadProjectsList() {
  try {
    const res = await fetch('/api/projects');
    const data = await res.json();

    if (data.success) {
      state.projects = data.projects;
      renderProjectSwitcherOptions();
    }
  } catch (err) {
    console.error('Failed to load projects list:', err);
  }
}

function renderProjectSwitcherOptions() {
  if (!elements.projectSwitcher) return;

  if (state.projects.length === 0) {
    elements.projectSwitcher.innerHTML = `<option value="proj_myvibe">proj_myvibe (MyVibe Framework)</option>`;
    return;
  }

  elements.projectSwitcher.innerHTML = state.projects.map(p => 
    `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${escapeHtml(p.id)})</option>`
  ).join('');

  if (state.projects.some(p => p.id === state.activeProjectId)) {
    elements.projectSwitcher.value = state.activeProjectId;
  } else if (state.projects.length > 0) {
    state.activeProjectId = state.projects[0].id;
    elements.projectSwitcher.value = state.activeProjectId;
  }
}

function initProjectModal() {
  if (!elements.openNewProjectModalBtn) return;

  elements.openNewProjectModalBtn.addEventListener('click', () => {
    openNewProjectModal();
  });

  if (elements.newProjectModalCloseBtn) {
    elements.newProjectModalCloseBtn.addEventListener('click', closeNewProjectModal);
  }

  if (elements.newProjectCancelBtn) {
    elements.newProjectCancelBtn.addEventListener('click', closeNewProjectModal);
  }

  if (elements.newProjectModal) {
    elements.newProjectModal.addEventListener('click', (e) => {
      if (e.target === elements.newProjectModal) closeNewProjectModal();
    });
  }

  if (elements.newProjectForm) {
    elements.newProjectForm.addEventListener('submit', handleNewProjectSubmit);
  }
}

function openNewProjectModal() {
  if (!elements.newProjectModal) return;

  const autoId = `proj_vibe_${Date.now().toString(36)}`;
  elements.newProjectId.value = autoId;
  elements.newProjectName.value = '';
  elements.newProjectVision.value = '';
  elements.newProjectPersona.value = 'john';
  elements.newProjectStatus.style.display = 'none';

  elements.newProjectModal.classList.add('active');
}

function closeNewProjectModal() {
  if (elements.newProjectModal) {
    elements.newProjectModal.classList.remove('active');
  }
}

async function handleNewProjectSubmit(e) {
  e.preventDefault();
  const projectId = elements.newProjectId.value.trim();
  const name = elements.newProjectName.value.trim();
  const vision = elements.newProjectVision.value.trim();
  const persona = elements.newProjectPersona.value;

  if (!projectId || !name) {
    showProjectStatus('Project ID and Project Name are required.', 'error');
    return;
  }

  showProjectStatus('Initializing project in SQLite database...', 'info');

  try {
    const res = await fetch('/api/projects/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId,
        name,
        vision,
        persona
      })
    });

    const data = await res.json();

    if (data.success) {
      showProjectStatus(`✓ Project '${name}' initialized successfully!`, 'success');
      setTimeout(() => {
        closeNewProjectModal();
        loadProjectsList().then(() => {
          state.activeProjectId = projectId;
          if (elements.projectSwitcher) {
            elements.projectSwitcher.value = projectId;
          }
          loadSkills();
          loadDbContext();
        });
      }, 750);
    } else {
      showProjectStatus(`Failed: ${data.error || data.details}`, 'error');
    }
  } catch (err) {
    showProjectStatus(`Network error: ${err.message}`, 'error');
  }
}

function showProjectStatus(msg, type) {
  if (!elements.newProjectStatus) return;
  elements.newProjectStatus.textContent = msg;
  elements.newProjectStatus.className = `form-status-msg ${type}`;
  elements.newProjectStatus.style.display = 'block';
}

// Workflow Execution History Loader
async function loadRunsHistory() {
  try {
    const res = await fetch('/api/skills/runs/history');
    const data = await res.json();

    if (data.success) {
      state.runs = data.runs;
      renderRunsList();
    }
  } catch (err) {
    console.error('Failed to load runs history:', err);
  }
}

function renderRunsList() {
  if (state.runs.length === 0) {
    elements.runsList.innerHTML = `<p style="font-size:0.85rem; color:var(--text-dim);">No workflow executions recorded yet.</p>`;
    return;
  }

  elements.runsList.innerHTML = state.runs.map((run, idx) => `
    <div class="run-item ${idx === 0 ? 'active' : ''}" onclick="selectRun('${run.id}')">
      <div class="run-item-top">
        <span class="run-name">${escapeHtml(run.workflow_name)}</span>
        <span class="status-chip">${escapeHtml(run.status)}</span>
      </div>
      <div class="run-item-time">Run ID: ${escapeHtml(run.id)} | ${new Date(run.created_at).toLocaleString()}</div>
    </div>
  `).join('');

  if (state.runs.length > 0) {
    selectRun(state.runs[0].id);
  }
}

function selectRun(runId) {
  const run = state.runs.find(r => r.id === runId);
  if (!run) return;

  state.selectedRun = run;

  // Highlight active
  document.querySelectorAll('.run-item').forEach(el => el.classList.remove('active'));
  
  elements.runDetailTitle.textContent = `Logs for workflow '${run.workflow_name}' (${run.id})`;
  elements.runDetailStatus.textContent = run.status;
  elements.runLogOutput.textContent = run.logs || 'No log details available.';
}

// Utility Helpers
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function showErrorState(msg) {
  elements.skillsGrid.innerHTML = `
    <div class="loading-state" style="color:var(--accent-rose);">
      <p>⚠️ ${escapeHtml(msg)}</p>
    </div>
  `;
}

