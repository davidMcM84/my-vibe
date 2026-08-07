const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const crypto = require('crypto');

function getDbPath(customPath) {
  return customPath || process.env.VIBE_DB_PATH || path.join(__dirname, '../.vibe/project.db');
}

/**
 * Fetches skill definition row by skill_name.
 */
function fetchSkillDefinition(skillName, dbPath) {
  const db = new DatabaseSync(getDbPath(dbPath));
  try {
    const stmt = db.prepare(`
      SELECT * FROM skill_definitions WHERE skill_name = ?
    `);
    const skill = stmt.get(skillName);
    return skill || null;
  } finally {
    db.close();
  }
}

/**
 * Fetches active database context for project_id.
 */
function fetchDbContext(projectId = 'proj_myvibe', dbPath) {
  const db = new DatabaseSync(getDbPath(dbPath));
  try {
    // Fetch active epics
    const epicsStmt = db.prepare(`
      SELECT epic_key, title, status FROM epics WHERE project_id = ? ORDER BY epic_key ASC
    `);
    const epics = epicsStmt.all(projectId);
    const activeEpics = epics.filter(e => e.status !== 'DEPRECATED' && e.status !== 'CANCELLED' && e.status !== 'COMPLETE');

    // Fetch stories count & breakdown
    const storiesCountStmt = db.prepare(`
      SELECT COUNT(*) as total FROM stories WHERE project_id = ?
    `);
    const totalStoriesResult = storiesCountStmt.get(projectId);
    const totalStories = totalStoriesResult ? totalStoriesResult.total : 0;

    const storiesByStatusStmt = db.prepare(`
      SELECT status, COUNT(*) as count FROM stories WHERE project_id = ? GROUP BY status
    `);
    const storiesBreakdown = storiesByStatusStmt.all(projectId);

    // Fetch architecture invariants
    const invariantsStmt = db.prepare(`
      SELECT category, rule_title, rule_description, rationale FROM architecture_invariants ORDER BY category, rule_title
    `);
    const invariants = invariantsStmt.all();

    return {
      projectId,
      activeEpics,
      totalStories,
      storiesBreakdown,
      invariants
    };
  } finally {
    db.close();
  }
}

/**
 * Assembles system prompt with live SQLite DB context.
 */
function assemblePrompt(skill, dbContext) {
  const { projectId, activeEpics, totalStories, storiesBreakdown, invariants } = dbContext;

  const epicSummary = activeEpics.map(e => `- [${e.epic_key}] ${e.title} (${e.status})`).join('\n');
  const storySummary = storiesBreakdown.map(s => `${s.status}: ${s.count}`).join(', ');
  const invariantSummary = invariants.map((inv, idx) => 
    `${idx + 1}. [${inv.category}] ${inv.rule_title}: ${inv.rule_description}${inv.rationale ? ' (Rationale: ' + inv.rationale + ')' : ''}`
  ).join('\n');

  const dbContextSection = `
## Live Database Context (${projectId})
- **Active Epics (${activeEpics.length})**:
${epicSummary}
- **Stories Breakdown (${totalStories} Total)**: ${storySummary}
- **Architecture Invariants (${invariants.length})**:
${invariantSummary}
`;

  const basePrompt = skill.system_prompt || '';
  const personaHeader = skill.persona_name ? `Assigned Persona: @${skill.persona_name}\nRole: ${skill.role || ''}\n` : '';
  const identitySection = skill.identity ? `\n### Identity\n${skill.identity}\n` : '';
  const principlesSection = skill.principles ? `\n### Principles\n${skill.principles}\n` : '';
  const commSection = skill.communication_style ? `\n### Communication Style\n${skill.communication_style}\n` : '';

  return `${personaHeader}${basePrompt}${identitySection}${principlesSection}${commSection}\n${dbContextSection}`.trim();
}

/**
 * Executes CLI Workflow Run engine:
 * 1. Fetches skill definition & project context
 * 2. Assembles prompt
 * 3. Writes logs to workflow_runs & persona_logs tables
 */
function runWorkflow(skillName, options = {}) {
  const dbPath = getDbPath(options.dbPath);
  const db = new DatabaseSync(dbPath);

  try {
    const skill = fetchSkillDefinition(skillName, dbPath);
    if (!skill) {
      return {
        success: false,
        error: `Skill workflow '${skillName}' not found in skill_definitions table`
      };
    }

    const projectId = skill.project_id || options.projectId || 'proj_myvibe';
    const dbContext = fetchDbContext(projectId, dbPath);
    const assembledPrompt = assemblePrompt(skill, dbContext);

    if (options.dryRun) {
      return {
        success: true,
        dryRun: true,
        skill,
        projectId,
        dbContext,
        assembledPrompt
      };
    }

    const runId = `run_${crypto.randomBytes(4).toString('hex')}`;
    const logId = `log_${crypto.randomBytes(4).toString('hex')}`;
    const nowIso = new Date().toISOString();
    
    // Resolve story_id to satisfy NOT NULL constraint
    let storyId = options.storyId || options.story || null;
    if (storyId) {
      const storyStmt = db.prepare(`SELECT id FROM stories WHERE story_key = ? OR id = ?`);
      const foundStory = storyStmt.get(storyId, storyId);
      if (foundStory) {
        storyId = foundStory.id;
      }
    }

    if (!storyId) {
      const activeStoryStmt = db.prepare(`SELECT id FROM stories WHERE project_id = ? AND status = 'IN_PROGRESS' LIMIT 1`);
      const activeStory = activeStoryStmt.get(projectId);
      if (activeStory) {
        storyId = activeStory.id;
      } else {
        const anyStoryStmt = db.prepare(`SELECT id FROM stories WHERE project_id = ? LIMIT 1`);
        const anyStory = anyStoryStmt.get(projectId);
        storyId = anyStory ? anyStory.id : 'global';
      }
    }

    const logText = `[${nowIso}] CLI Workflow Engine execution started for skill '${skillName}'
[${nowIso}] Active Project ID: ${projectId}
[${nowIso}] Resolved Persona: @${skill.persona_name || 'system'} (Role: ${skill.role || 'N/A'})
[${nowIso}] Live DB Context: ${dbContext.activeEpics.length} active epics, ${dbContext.totalStories} stories, ${dbContext.invariants.length} architecture invariants.
[${nowIso}] Dynamic prompt generated successfully (${assembledPrompt.length} chars).
[${nowIso}] Workflow execution completed successfully.`;

    // 1. Record workflow run
    const runStmt = db.prepare(`
      INSERT INTO workflow_runs (id, project_id, story_id, workflow_name, runner_agent, runner_model, status, logs, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `);
    runStmt.run(
      runId,
      projectId,
      storyId,
      skillName,
      options.agent || 'antigravity',
      options.model || 'gemini-3.6-flash-high',
      'COMPLETED',
      logText
    );

    // 2. Record persona audit log
    const personaName = skill.persona_name || 'john';
    const logSummary = `Executed workflow '${skillName}' via CLI for project ${projectId}. Assembled dynamic prompt with ${dbContext.activeEpics.length} epics, ${dbContext.totalStories} stories, ${dbContext.invariants.length} invariants.`;
    const sqlExecuted = `INSERT INTO workflow_runs (id, workflow_name, status) VALUES ('${runId}', '${skillName}', 'COMPLETED');`;

    const personaStmt = db.prepare(`
      INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed, timestamp)
      VALUES (?, ?, ?, 'CLI_WORKFLOW_RUN', ?, ?, CURRENT_TIMESTAMP)
    `);
    personaStmt.run(logId, projectId, personaName, logSummary, sqlExecuted);

    return {
      success: true,
      runId,
      logId,
      skill,
      projectId,
      dbContext,
      assembledPrompt,
      logs: logText
    };
  } finally {
    db.close();
  }
}

/**
 * Initializes DB-Backed BMAD Project state:
 * Creates project row, seeds default sprint & epics, system_context, skill_definitions overrides,
 * architecture invariants, and persona audit log entry in SQLite.
 */
function initProject(options = {}) {
  const dbPath = getDbPath(options.dbPath);
  const db = new DatabaseSync(dbPath);

  try {
    // 1. Ensure required database schemas exist
    db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        vision TEXT,
        status TEXT DEFAULT 'ACTIVE',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS sprints (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        name TEXT NOT NULL,
        goal TEXT,
        start_date DATE,
        end_date DATE,
        status TEXT DEFAULT 'ACTIVE',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS epics (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        epic_key TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        summary TEXT,
        priority INTEGER DEFAULT 2,
        status TEXT DEFAULT 'BACKLOG',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS stories (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        epic_id TEXT,
        sprint_id TEXT,
        story_key TEXT UNIQUE,
        title TEXT,
        user_story_text TEXT,
        acceptance_criteria TEXT,
        status TEXT DEFAULT 'TODO',
        assigned_persona TEXT,
        assigned_agent TEXT,
        assigned_model TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        story_id TEXT,
        task_order INTEGER,
        description TEXT,
        status TEXT DEFAULT 'PENDING',
        dev_notes TEXT,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS system_context (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        context_key TEXT NOT NULL,
        title TEXT,
        content_markdown TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS skill_definitions (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        skill_name TEXT NOT NULL,
        persona_name TEXT,
        role TEXT,
        identity TEXT,
        communication_style TEXT,
        principles TEXT,
        system_prompt TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS architecture_invariants (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        category TEXT NOT NULL,
        rule_title TEXT NOT NULL,
        rule_description TEXT NOT NULL,
        rationale TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS persona_logs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        persona_name TEXT NOT NULL,
        action_type TEXT NOT NULL,
        summary TEXT NOT NULL,
        sql_statements_executed TEXT,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS workflow_runs (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        story_id TEXT,
        workflow_name TEXT,
        runner_agent TEXT,
        runner_model TEXT,
        status TEXT,
        logs TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
    `);

    const projectId = options.projectId || options.project_id || `proj_${crypto.randomBytes(4).toString('hex')}`;
    const name = options.name || options.projectName || 'New Vibe Project';
    const vision = options.vision || `Initialized project ${name} with SQLite DB-backed BMAD engine.`;

    // 2. Insert or update Project record
    const checkProjectStmt = db.prepare(`SELECT id FROM projects WHERE id = ?`);
    const existingProj = checkProjectStmt.get(projectId);
    if (!existingProj) {
      const projStmt = db.prepare(`
        INSERT INTO projects (id, name, vision, status, created_at, updated_at)
        VALUES (?, ?, ?, 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `);
      projStmt.run(projectId, name, vision);
    } else {
      const updateProjStmt = db.prepare(`
        UPDATE projects SET name = ?, vision = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `);
      updateProjStmt.run(name, vision, projectId);
    }

    // 3. Create Default Sprint if none exists for project
    const checkSprintStmt = db.prepare(`SELECT id, name, goal FROM sprints WHERE project_id = ?`);
    let sprintRow = checkSprintStmt.get(projectId);
    if (!sprintRow) {
      const sprintId = options.sprintId || `sprint_${crypto.randomBytes(4).toString('hex')}`;
      const sprintName = options.sprintName || 'Sprint 1: Core Scaffolding';
      const sprintGoal = options.sprintGoal || `Bootstrap initial environment and architecture for ${name}`;
      const startDate = new Date().toISOString().split('T')[0];
      const endDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

      const sprintStmt = db.prepare(`
        INSERT INTO sprints (id, project_id, name, goal, start_date, end_date, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', CURRENT_TIMESTAMP)
      `);
      sprintStmt.run(sprintId, projectId, sprintName, sprintGoal, startDate, endDate);
      sprintRow = { id: sprintId, name: sprintName, goal: sprintGoal };
    }

    // 4. Seed Default System Context entries
    const defaultContexts = options.systemContext || options.system_context || [
      {
        context_key: 'PROJECT_VISION',
        title: 'Project Vision & Scope',
        content_markdown: `# ${name} Vision\n${vision}\n\nEngineered with DB-backed BMAD workflow resolution engine and local SQLite persistence.`
      },
      {
        context_key: 'TECH_STACK',
        title: 'Technology Stack & Standards',
        content_markdown: `# Technology Stack\n- Backend: Express REST API & Node.js built-in SQLite (node:sqlite)\n- Frontend: Vanilla JS SPA with Obsidian Dark visual design system\n- Engine: BMAD dynamic prompt resolution & persona audit logging`
      },
      {
        context_key: 'BMAD_ENGINE',
        title: 'BMAD Vibe Engine Context',
        content_markdown: `# BMAD Workflow System\nProject state lives in local SQLite database (.vibe/project.db). Workflows dynamically fetch system context, active epics, story metrics, and architecture invariants.`
      }
    ];

    let seededContextsCount = 0;
    const checkContextStmt = db.prepare(`SELECT id FROM system_context WHERE project_id = ? AND context_key = ?`);
    const insertContextStmt = db.prepare(`
      INSERT INTO system_context (id, project_id, context_key, title, content_markdown, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `);

    for (const ctx of defaultContexts) {
      const existingCtx = checkContextStmt.get(projectId, ctx.context_key);
      if (!existingCtx) {
        const ctxId = `ctx_${crypto.randomBytes(4).toString('hex')}`;
        insertContextStmt.run(ctxId, projectId, ctx.context_key, ctx.title || ctx.context_key, ctx.content_markdown || '# Context');
        seededContextsCount++;
      }
    }

    // 5. Seed Default Epics Suite
    const defaultEpics = options.epics || [
      { title: 'Project Scaffolding & Master Prompt Bridge Engine', summary: 'Bootstrap local SQLite database, project tables, and dynamic prompt engine.', priority: 1 },
      { title: 'Core Entity REST API & Persona Audit Infrastructure', summary: 'Express REST API for projects, sprints, epics, stories, and persona audit logging.', priority: 1 },
      { title: 'Interactive Visual Dashboard Shell & Workflow Surfaces', summary: 'Obsidian dark web visual dashboard with live skill runner & context inspector.', priority: 2 },
      { title: 'Interactive Drag-and-Drop Kanban Board & Velocity Tracking', summary: 'Kanban board UI with status mutations and velocity analytics.', priority: 2 }
    ];

    let seededEpicsCount = 0;
    const checkEpicKeyStmt = db.prepare(`SELECT id FROM epics WHERE epic_key = ?`);
    const insertEpicStmt = db.prepare(`
      INSERT INTO epics (id, project_id, epic_key, title, summary, priority, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'TODO', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `);

    for (let idx = 0; idx < defaultEpics.length; idx++) {
      const epic = defaultEpics[idx];
      let epicKey = epic.epic_key;
      if (!epicKey || checkEpicKeyStmt.get(epicKey)) {
        const projSuffix = projectId.replace(/^proj_/, '').slice(0, 4).toUpperCase();
        epicKey = `EPIC-${projSuffix}-${idx + 1}`;
        if (checkEpicKeyStmt.get(epicKey)) {
          epicKey = `EPIC-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        }
      }

      const epicId = `epic_${crypto.randomBytes(4).toString('hex')}`;
      const priorityVal = typeof epic.priority === 'number' ? epic.priority : 2;
      insertEpicStmt.run(epicId, projectId, epicKey, epic.title, epic.summary || '', priorityVal);
      seededEpicsCount++;
    }

    // 6. Seed Default Architecture Invariants
    const defaultInvariants = options.invariants || [
      { category: 'DATABASE', rule_title: 'SQLITE_SINGLE_SOURCE_OF_TRUTH', rule_description: 'All project state, story status, and workflow execution history must be persisted in local SQLite database (.vibe/project.db).', rationale: 'Guarantees 100% offline consistency and deterministic workflow prompt generation.' },
      { category: 'AUDIT', rule_title: 'PERSONA_AUDIT_TRAIL', rule_description: 'Every story creation, status update, or workflow execution must record an audit entry in persona_logs table.', rationale: 'Enforces accountability across AI personas (@john, @winston, @amelia, @sally, @mary).' },
      { category: 'API', rule_title: 'REST_API_FIRST', rule_description: 'All engine state, project initialization, and workflow execution options must be exposed via clean Express REST endpoints.', rationale: 'Enables seamless integration between CLI engine and Web UI dashboard.' },
      { category: 'ENGINE', rule_title: 'BMAD_DYNAMIC_PROMPT_RESOLUTION', rule_description: 'System prompts for AI personas must be dynamically resolved from SQLite database tables at execution time.', rationale: 'Eliminates hardcoded prompts and allows live prompt mutations via web dashboard.' }
    ];

    let seededInvariantsCount = 0;
    const checkInvStmt = db.prepare(`SELECT id FROM architecture_invariants WHERE project_id = ? AND rule_title = ?`);
    const insertInvStmt = db.prepare(`
      INSERT INTO architecture_invariants (id, project_id, category, rule_title, rule_description, rationale, created_at)
      VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `);

    for (const inv of defaultInvariants) {
      const existingInv = checkInvStmt.get(projectId, inv.rule_title);
      if (!existingInv) {
        const invId = `inv_${crypto.randomBytes(4).toString('hex')}`;
        insertInvStmt.run(invId, projectId, inv.category || 'GENERAL', inv.rule_title, inv.rule_description, inv.rationale || '');
        seededInvariantsCount++;
      }
    }

    // 7. Seed Skill Definitions / Persona Overrides if provided or seed default core persona skills
    const defaultSkillOverrides = options.skillOverrides || options.skill_definitions || [
      {
        skill_name: 'bmad-project-init',
        persona_name: 'john',
        role: 'Lead System Architect & Product Manager',
        identity: 'System initialization engineer responsible for bootstrapping SQLite database project structures.',
        communication_style: 'Structured, analytical, precise, and documentation-focused.',
        principles: 'Ensure 100% database persistence, seamless scaffolding, and consistent multi-epic project bootstrapping.',
        system_prompt: 'You are @john executing project initialization workflows for BMAD framework applications. Bootstraps project schema, default epics, system context, and persona definitions in SQLite.'
      }
    ];

    let seededSkillsCount = 0;
    const insertSkillStmt = db.prepare(`
      INSERT INTO skill_definitions (id, project_id, skill_name, persona_name, role, identity, communication_style, principles, system_prompt, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `);

    for (const sk of defaultSkillOverrides) {
      const skId = `skill_${crypto.randomBytes(4).toString('hex')}`;
      insertSkillStmt.run(
        skId,
        projectId,
        sk.skill_name,
        sk.persona_name || 'john',
        sk.role || 'System Persona',
        sk.identity || '',
        sk.communication_style || '',
        sk.principles || '',
        sk.system_prompt || 'Default system prompt for initialization skill'
      );
      seededSkillsCount++;
    }

    // 8. Record Persona Audit Log Entry
    const logId = `log_${crypto.randomBytes(4).toString('hex')}`;
    const persona = options.persona || 'john';
    const logSummary = `Initialized project '${projectId}' (${name}) in SQLite DB: seeded ${seededContextsCount} system contexts, ${seededEpicsCount} epics, ${seededInvariantsCount} architecture invariants, and ${seededSkillsCount} skill definitions.`;
    const sqlExecuted = `INSERT INTO projects (id, name) VALUES ('${projectId}', '${name}'); INSERT INTO sprints (project_id) VALUES ('${projectId}');`;

    const personaLogStmt = db.prepare(`
      INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed, timestamp)
      VALUES (?, ?, ?, 'PROJECT_INIT', ?, ?, CURRENT_TIMESTAMP)
    `);
    personaLogStmt.run(logId, projectId, persona, logSummary, sqlExecuted);

    return {
      success: true,
      project: {
        id: projectId,
        name,
        vision,
        status: 'ACTIVE'
      },
      sprint: sprintRow,
      seeded: {
        system_context_count: seededContextsCount,
        epics_count: seededEpicsCount,
        invariants_count: seededInvariantsCount,
        skill_definitions_count: seededSkillsCount
      },
      logId
    };
  } finally {
    db.close();
  }
}

/**
 * Generates/updates MYVIBE.md master prompt bridge file reflecting live project state.
 */
function generateMyvibeMd(projectId = 'proj_myvibe', dbPath) {
  const resolvedDbPath = getDbPath(dbPath);
  const db = new DatabaseSync(resolvedDbPath);
  try {
    const project = db.prepare(`SELECT * FROM projects WHERE id = ?`).get(projectId) || { id: projectId, name: 'MyVibe Framework Project' };
    const activeEpics = db.prepare(`SELECT COUNT(*) as count FROM epics WHERE project_id = ? AND status != 'DEPRECATED' AND status != 'CANCELLED'`).get(projectId)?.count || 0;
    const totalStories = db.prepare(`SELECT COUNT(*) as count FROM stories WHERE project_id = ?`).get(projectId)?.count || 0;
    const totalInvariants = db.prepare(`SELECT COUNT(*) as count FROM architecture_invariants WHERE project_id = ?`).get(projectId)?.count || 0;
    const nowUtc = new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');

    const fs = require('fs');
    const targetPath = path.join(path.dirname(resolvedDbPath), '../MYVIBE.md');
    
    let content = `# MYVIBE Framework Project State & Schema Mirror
*Last Synchronized: ${nowUtc}*

## 1. Executive Summary
- **Project ID**: \`${project.id}\`
- **Project Name**: ${project.name}
- **Active Epics**: ${activeEpics}
- **Total Stories**: ${totalStories}
- **Architecture Invariants**: ${totalInvariants}
- **Status**: Live DB-Backed BMAD State

## 2. Database Schema Definition (\`.vibe/project.db\`)

\`\`\`sql
-- Projects Table
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    vision TEXT,
    status TEXT DEFAULT 'ACTIVE',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Stories Table
CREATE TABLE IF NOT EXISTS stories (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    epic_id TEXT,
    sprint_id TEXT,
    story_key TEXT UNIQUE,
    title TEXT,
    user_story_text TEXT,
    acceptance_criteria TEXT,
    status TEXT DEFAULT 'TODO',
    assigned_persona TEXT,
    assigned_agent TEXT,
    assigned_model TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Tasks Table
CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    story_id TEXT,
    task_order INTEGER,
    description TEXT,
    status TEXT DEFAULT 'PENDING',
    dev_notes TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(story_id) REFERENCES stories(id)
);

-- Skill Definitions Table
CREATE TABLE IF NOT EXISTS skill_definitions (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    skill_name TEXT UNIQUE,
    persona_name TEXT,
    role TEXT,
    identity TEXT,
    communication_style TEXT,
    principles TEXT,
    system_prompt TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Persona Logs Table
CREATE TABLE IF NOT EXISTS persona_logs (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    persona_name TEXT,
    action_type TEXT,
    summary TEXT,
    sql_statements_executed TEXT,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Workflow Runs Table
CREATE TABLE IF NOT EXISTS workflow_runs (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    story_id TEXT,
    workflow_name TEXT,
    runner_agent TEXT,
    runner_model TEXT,
    status TEXT,
    logs TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Sprints Table
CREATE TABLE IF NOT EXISTS sprints (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    name TEXT,
    goal TEXT,
    start_date DATE,
    end_date DATE,
    status TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
\`\`\`
`;

    fs.writeFileSync(targetPath, content, 'utf8');
    return targetPath;
  } catch (err) {
    console.error('Error generating MYVIBE.md:', err);
    return null;
  } finally {
    db.close();
  }
}

module.exports = {
  fetchSkillDefinition,
  fetchDbContext,
  assemblePrompt,
  runWorkflow,
  initProject,
  generateMyvibeMd,
  getDbPath
};


