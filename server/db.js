const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const { generateMasterPrompt } = require('./prompt-generator');
const { isKnownAgent, isKnownModel, defaultModelFor, DEFAULT_AGENT } = require('./model-catalog');
const { normalizeStatus, defaultWorkflowFor } = require('./story-statuses');

// The catalogue's ids are charset-validated where they are loaded, but the DDL
// below interpolates them rather than binding them, so the escape happens here
// too: a literal's safety must be visible at the point it is written, not rest
// on a validator in another module.
function sqlLiteral(value) {
    return `'${String(value).replace(/'/g, "''")}'`;
}

// Resolve .vibe relative to the invoking directory (AD-1): `npx myvibe init`
// must scaffold the database inside the user's project, not the package install dir.
const vibeDir = path.join(process.cwd(), '.vibe');
if (!fs.existsSync(vibeDir)) {
    fs.mkdirSync(vibeDir, { recursive: true });
}

const dbPath = path.join(vibeDir, 'project.db');
const db = new Database(dbPath, { timeout: 5000 });

// Enable foreign keys & WAL mode for high performance
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

// Initialize DDL Schema
function initDb() {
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
            status TEXT DEFAULT 'PLANNED',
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
            epic_id TEXT NOT NULL,
            sprint_id TEXT,
            story_key TEXT NOT NULL,
            title TEXT NOT NULL,
            user_story_text TEXT NOT NULL,
            acceptance_criteria TEXT NOT NULL,
            status TEXT DEFAULT 'BACKLOG',
            assigned_persona TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
            FOREIGN KEY (epic_id) REFERENCES epics(id) ON DELETE CASCADE,
            FOREIGN KEY (sprint_id) REFERENCES sprints(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            story_id TEXT NOT NULL,
            task_order INTEGER DEFAULT 1,
            description TEXT NOT NULL,
            status TEXT DEFAULT 'PENDING',
            dev_notes TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE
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

        -- Multi-Tenant BMAD Markdown Tables
        CREATE TABLE IF NOT EXISTS skill_definitions (
            id TEXT PRIMARY KEY,
            project_id TEXT, -- NULL for global skills, project_id for custom overrides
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

        CREATE TABLE IF NOT EXISTS prd_documents (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            doc_type TEXT NOT NULL,
            doc_title TEXT NOT NULL,
            section_name TEXT NOT NULL,
            content_markdown TEXT NOT NULL,
            version INTEGER DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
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

        CREATE TABLE IF NOT EXISTS headers (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            header_key TEXT NOT NULL,
            title TEXT NOT NULL,
            subtitle TEXT,
            logo_url TEXT,
            navigation_links TEXT,
            status TEXT DEFAULT 'ACTIVE',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS workflow_configs (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            stage TEXT NOT NULL,
            workflow_name TEXT NOT NULL,
            -- Interpolated from shared/runner-catalog.json so a database created
            -- by this build starts with a default the API would accept. It says
            -- nothing about an existing database: CREATE TABLE IF NOT EXISTS
            -- never rewrites a table that is already there, so an older column
            -- default survives untouched. repairRunnerSelections() below is what
            -- brings the stored *values* back in line on every boot.
            runner_agent TEXT DEFAULT ${sqlLiteral(DEFAULT_AGENT)},
            runner_model TEXT DEFAULT ${sqlLiteral(defaultModelFor(DEFAULT_AGENT))},
            auto_trigger INTEGER DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
            UNIQUE(project_id, stage)
        );

        CREATE TABLE IF NOT EXISTS workflow_runs (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            story_id TEXT NOT NULL,
            workflow_name TEXT NOT NULL,
            runner_agent TEXT NOT NULL,
            runner_model TEXT NOT NULL,
            status TEXT DEFAULT 'PENDING',
            logs TEXT DEFAULT '',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
            FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE
        );
    `);

    // Dynamic Schema Migrations for Existing Databases
    const storiesColumns = db.prepare("PRAGMA table_info(stories)").all();
    const hasProjectId = storiesColumns.some(c => c.name === 'project_id');
    if (!hasProjectId) {
        db.exec("ALTER TABLE stories ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE CASCADE");
        db.exec("UPDATE stories SET project_id = (SELECT project_id FROM epics WHERE epics.id = stories.epic_id)");
    }
    // Both defaults come from the catalogue rather than being retyped here — and,
    // like the ones above, they only apply to a column this build adds: a
    // database that already has the column keeps whatever default it was created
    // with, which is why the repair below works on values rather than defaults.
    const hasAssignedAgent = storiesColumns.some(c => c.name === 'assigned_agent');
    if (!hasAssignedAgent) {
        db.exec(`ALTER TABLE stories ADD COLUMN assigned_agent TEXT DEFAULT ${sqlLiteral(DEFAULT_AGENT)}`);
    }
    const hasAssignedModel = storiesColumns.some(c => c.name === 'assigned_model');
    if (!hasAssignedModel) {
        db.exec(`ALTER TABLE stories ADD COLUMN assigned_model TEXT DEFAULT ${sqlLiteral(defaultModelFor(DEFAULT_AGENT))}`);
    }

    const projectsColumns = db.prepare("PRAGMA table_info(projects)").all();
    const hasDirectory = projectsColumns.some(c => c.name === 'directory');
    if (!hasDirectory) {
        db.exec("ALTER TABLE projects ADD COLUMN directory TEXT");
    }
    // STORY-719: the other half of "what code does this project govern?". Left
    // nullable and with no default for the same reason `directory` is — an
    // unlinked project is a normal, permanent state, not a row awaiting repair,
    // so there is nothing to backfill and no boot-time repair pass for it. The
    // stored form is the `owner/repo` slug alone; server/project-link.js folds
    // every other spelling onto it before the write.
    const hasGithubRepo = projectsColumns.some(c => c.name === 'github_repo');
    if (!hasGithubRepo) {
        db.exec("ALTER TABLE projects ADD COLUMN github_repo TEXT");
    }

    // Runs are only validated at the HTTP boundary, so a database written before
    // that guard existed can still hold a retired id (`claude-3-5-sonnet`) that
    // the agent CLI rejects on every attempt. Repair those rows once the columns
    // are guaranteed to exist, and before anything is seeded or served.
    repairRunnerSelections();

    // Same story for `stories.status`: rows written by the sync scripts and the
    // SQL console spell the same lane `ready-for-dev` or `COMPLETED`, and the
    // board buckets by exact match, so those cards were rendered by no column at
    // all. Fold the drifted spellings onto their catalogued ids on the same pass.
    repairStoryStatuses();

    // And the other side of the same match: a stage is compared to
    // `stories.status` by exact equality when the auto-trigger fires, so a
    // config row spelled `READY-FOR-DEV` can never fire. Must run BEFORE
    // seedWorkflowConfigs() below, so a legacy row is renamed and then counted
    // as present rather than having a canonical duplicate inserted beside it.
    repairWorkflowConfigStages();

    // Ensure all projects carry starter architecture invariants if none exist
    repairMissingProjectInvariants();

    // Compound Multi-Tenant Indexes for Fast, Isolated Querying
    db.exec(`
        CREATE INDEX IF NOT EXISTS idx_epics_project ON epics(project_id, epic_key);
        CREATE INDEX IF NOT EXISTS idx_stories_project ON stories(project_id, story_key);
        CREATE INDEX IF NOT EXISTS idx_invariants_project ON architecture_invariants(project_id, category);
        CREATE INDEX IF NOT EXISTS idx_persona_logs_project ON persona_logs(project_id, timestamp);
        CREATE INDEX IF NOT EXISTS idx_prd_docs_project ON prd_documents(project_id, doc_type);
        CREATE INDEX IF NOT EXISTS idx_skill_defs ON skill_definitions(skill_name, project_id);
        CREATE INDEX IF NOT EXISTS idx_headers_project ON headers(project_id, header_key);
        CREATE INDEX IF NOT EXISTS idx_workflow_runs_story ON workflow_runs(story_id, created_at);
        CREATE UNIQUE INDEX IF NOT EXISTS uq_sys_context ON system_context(project_id, context_key);
    `);

    // Seed default project if empty
    const projectCount = db.prepare('SELECT COUNT(*) as count FROM projects').get().count;
    if (projectCount === 0) {
        seedSampleData();
    }

    // Databases that predate workflow_configs — or that predate a stage added in
    // a later release — get the same defaults a brand new project does.
    // seedSampleData() and this top-up call both read DEFAULT_WORKFLOW_CONFIGS,
    // so the runner never depends on which path ran. The call is unconditional
    // because the old `COUNT(*) = 0` gate meant a database that already held
    // cfg_1..cfg_3 could never receive READY_FOR_DEV; seedWorkflowConfigs()
    // itself skips every stage that is already configured.
    seedWorkflowConfigs();

    // AD-3: regenerate the master prompt bridge whenever the schema is
    // (re)initialized or migrated, so MYVIBE.md always mirrors the live DDL
    regeneratePromptBridge(db);
}

// The columns that name a runner agent and the model it is launched with. Every
// one of these is spawned as-is by server/runner.js, which is why an unknown
// value is worth rewriting rather than tolerating.
//
// `workflow_runs` is deliberately absent: it is the audit trail, and a failed
// run must keep the exact model string it was spawned with or the log stops
// explaining itself.
const RUNNER_SELECTION_COLUMNS = [
    { table: 'stories', agentCol: 'assigned_agent', modelCol: 'assigned_model' },
    { table: 'workflow_configs', agentCol: 'runner_agent', modelCol: 'runner_model' },
];

/**
 * Rewrites stored agent/model values the catalogue does not know to that
 * agent's default.
 *
 * Idempotent by construction: a row is only written when the repaired pair
 * differs from what is already stored, so the second boot after a repair issues
 * no UPDATE at all. `updated_at` is left alone for the same reason — a
 * maintenance rewrite is not a user edit and must not reorder anything sorted
 * by it. Rows whose value is NULL or blank are untouched: an unset column means
 * "use the caller's default", which every read path already handles.
 *
 * The whole sweep runs in one transaction: a boot interrupted midway would
 * otherwise leave some rows repaired and others not, which is the one state
 * nothing downstream is written to expect.
 *
 * Every rewrite is announced on stdout. The repair changes configuration the
 * user chose, and every other mutation in this codebase leaves an audit entry;
 * a console line is the strongest trace available here, because the repair runs
 * before seeding and a persona_logs row needs a project to exist.
 */
function repairRunnerSelections() {
    db.transaction(() => {
        for (const { table, agentCol, modelCol } of RUNNER_SELECTION_COLUMNS) {
            const rows = db.prepare(`SELECT id, ${agentCol} AS agent, ${modelCol} AS model FROM ${table}`).all();
            const update = db.prepare(`UPDATE ${table} SET ${agentCol} = ?, ${modelCol} = ? WHERE id = ?`);

            for (const row of rows) {
                const storedAgent = typeof row.agent === 'string' && row.agent.trim() !== '' ? row.agent : null;
                const storedModel = typeof row.model === 'string' && row.model.trim() !== '' ? row.model : null;

                // A value the catalogue accepts is still rewritten to its
                // canonical form: the API stores agents lowercased and models
                // trimmed, so ' Antigravity ' must not persist in a shape no
                // write path could ever produce. Model ids stay case-sensitive —
                // they are handed to the CLI verbatim.
                const agent = storedAgent === null ? null
                    : isKnownAgent(storedAgent) ? storedAgent.trim().toLowerCase()
                    : DEFAULT_AGENT;
                // An unknown model is replaced with the default of the agent that
                // will actually run it — the repaired agent, not the retired one —
                // and "unknown" is judged against that agent's own list, exactly
                // as the API and the dashboard judge it.
                const forAgent = agent || DEFAULT_AGENT;
                const model = storedModel === null ? null
                    : isKnownModel(storedModel, forAgent) ? storedModel.trim()
                    : defaultModelFor(forAgent);

                if (agent === storedAgent && model === storedModel) continue;
                update.run(agent, model, row.id);
                // stderr for the same reason repairStoryStatuses() uses it: this
                // runs inside server/mcp.js's process before its JSON-RPC
                // transport is up, and a plain-text line on stdout breaks the
                // handshake. Same latent bug, same one-word fix.
                console.error(
                    `🔧 Repaired runner selection: ${table}.${row.id} ` +
                    `${JSON.stringify(storedAgent)}/${JSON.stringify(storedModel)} → ` +
                    `${JSON.stringify(agent)}/${JSON.stringify(model)}`
                );
            }
        }
    })();
}

/**
 * Rewrites drifted `stories.status` spellings onto their catalogued ids.
 *
 * Built exactly like repairRunnerSelections() above: one transaction, no-op rows
 * skipped, `updated_at` untouched (a maintenance rewrite is not a user edit and
 * must not reorder anything sorted by it), every rewrite announced on **stderr**.
 *
 * stderr, not stdout, and this is load-bearing rather than stylistic: server/mcp.js
 * requires this module at line 10, so initDb() — and therefore this repair — runs
 * before the MCP transport exists, and mcp.js speaks JSON-RPC over stdout. A
 * `🔧 Repaired…` line on stdout is a non-JSON frame that breaks the very first
 * `initialize` handshake, which test/mcp-server.test.js pins as "stdout must stay
 * pure JSON-RPC". It only ever fires on the first boot after an upgrade of a real
 * database — precisely the boot this repair exists for — so a fresh-scaffold test
 * can never catch it.
 *
 * Only values that *normalize* onto a catalogued id are rewritten — the
 * separator spellings (`ready-for-dev`) and the alias spellings (`COMPLETED`).
 * A value that resolves to nothing at all is deliberately left where it is:
 * unlike a retired model id, which is spawned verbatim and fails, an unknown
 * status costs nothing at rest, and resolveStatus() already renders such a row
 * in the Backlog lane rather than dropping it. Silently rewriting it would
 * destroy whatever the operator meant by it. A NULL or blank status is left
 * alone for the same reason the runner repair leaves an unset column alone.
 *
 * `workflow_runs.status` is deliberately not touched: its COMPLETED means "this
 * run finished", not "this story is done", and the alias map would corrupt it.
 */
function repairStoryStatuses() {
    db.transaction(() => {
        const rows = db.prepare('SELECT id, status FROM stories').all();
        const update = db.prepare('UPDATE stories SET status = ? WHERE id = ?');

        for (const row of rows) {
            const stored = typeof row.status === 'string' && row.status.trim() !== '' ? row.status : null;
            if (stored === null) continue;

            const repaired = normalizeStatus(stored);
            if (repaired === null || repaired === stored) continue;

            update.run(repaired, row.id);
            console.error(
                `🔧 Repaired story status: stories.${row.id} ` +
                `${JSON.stringify(stored)} → ${JSON.stringify(repaired)}`
            );
        }
    })();
}

// AD-3 (Master Prompt Bridge): MYVIBE.md is generated dynamically from the
// live SQLite schema by server/prompt-generator.js. This wrapper exists for
// explicit trigger calls (REST DDL hooks, CLI) and for back-compat with the
// Story 1.2 generateMyVibeMd export.
function regeneratePromptBridge(targetDb = db, outputPath = undefined) {
    try {
        return generateMasterPrompt(targetDb, outputPath);
    } catch (err) {
        console.error("⚠️ Warning: Failed to write MYVIBE.md master prompt bridge:", err.message);
        return null;
    }
}

/**
 * Folds drifted `workflow_configs.stage` spellings onto their catalogued ids.
 *
 * `/api/workflow-configs` PUT now canonicalises the stage on write, but rows
 * written before that did a plain `.toUpperCase()` — so a user who once sent
 * `{stage:'ready-for-dev'}` holds `READY-FOR-DEV`, which matches no story status
 * and can therefore never auto-trigger. It is invisible on the Workflows tab
 * (that looks up `c.stage === stg.stage`) yet still comes back from GET.
 *
 * This matters more since seeding became unconditional: without this pass, the
 * top-up would see no `READY_FOR_DEV` row, insert a fresh one beside the legacy
 * one, and leave the project with two Ready-for-Dev lanes — one carrying the
 * user's settings and permanently dead, one live with defaults. Renaming first
 * means the top-up finds the stage present and skips it, so the user's own
 * agent, model and auto_trigger survive the upgrade.
 *
 * Only stages that normalize onto a catalogued status are touched.
 * `workflow_configs.stage` is deliberately not restricted to lifecycle columns —
 * the PUT accepts any stage name — so anything outside the vocabulary is left
 * exactly as written.
 */
function repairWorkflowConfigStages() {
    db.transaction(() => {
        const rows = db.prepare('SELECT id, project_id, stage FROM workflow_configs').all();
        const canonicalTaken = db.prepare(
            'SELECT id FROM workflow_configs WHERE project_id = ? AND stage = ? AND id != ?'
        );
        const rename = db.prepare('UPDATE workflow_configs SET stage = ? WHERE id = ?');
        const drop = db.prepare('DELETE FROM workflow_configs WHERE id = ?');

        for (const row of rows) {
            const stored = typeof row.stage === 'string' ? row.stage : null;
            if (stored === null) continue;

            const canonical = normalizeStatus(stored);
            if (canonical === null || canonical === stored) continue;

            // UNIQUE(project_id, stage) — if the canonical spelling is already
            // configured, the drifted row is unreachable duplicate config rather
            // than a row worth preserving, and renaming it would abort the boot.
            if (canonicalTaken.get(row.project_id, canonical, row.id)) {
                drop.run(row.id);
                console.error(
                    `🔧 Dropped dead workflow config: ${row.id} ` +
                    `${JSON.stringify(stored)} duplicates the live ${JSON.stringify(canonical)} lane`
                );
                continue;
            }

            rename.run(canonical, row.id);
            console.error(
                `🔧 Repaired workflow config stage: ${row.id} ` +
                `${JSON.stringify(stored)} → ${JSON.stringify(canonical)}`
            );
        }
    })();
}

/**
 * Backfills starter architecture invariants for any existing projects that have 0 invariants.
 */
function repairMissingProjectInvariants() {
    db.transaction(() => {
        const projects = db.prepare('SELECT id FROM projects').all();
        const check = db.prepare('SELECT COUNT(*) as count FROM architecture_invariants WHERE project_id = ?');
        const insert = db.prepare(`
            INSERT INTO architecture_invariants (id, project_id, category, rule_title, rule_description, rationale)
            VALUES (?, ?, ?, ?, ?, ?)
        `);

        for (const p of projects) {
            if (check.get(p.id).count === 0) {
                const id1 = 'inv_' + Math.random().toString(36).slice(2, 10);
                const id2 = 'inv_' + Math.random().toString(36).slice(2, 10);
                insert.run(
                    id1,
                    p.id,
                    'DATA_MODEL',
                    'Single Local SQLite DB',
                    'All project state must be read and mutated via .vibe/project.db',
                    'Eliminates markdown context drift and token overhead'
                );
                insert.run(
                    id2,
                    p.id,
                    'AI_PROTOCOL',
                    'Mandatory SQL State Mutations',
                    'AI agents MUST run SQL UPDATE statements whenever story or task state changes',
                    'Keeps the visual dashboard in sync with AI coding progress'
                );
                console.error(`🔧 Backfilled starter architecture invariants for project: ${p.id}`);
            }
        }
    })();
}

// STORY-301: the Kanban column → BMAD workflow map a new project starts with.
// Single source of truth for both seeding paths in initDb(); the runner defaults
// match the /api/workflow-configs PUT defaults so a config written through the
// API and one written by the scaffolder describe the same execution.
//
// The workflow each stage maps to is read from shared/story-statuses.json, not
// retyped, so a lane and its automation cannot name different workflows.
// `auto_trigger` is a per-row property rather than the literal `1` the INSERT
// used to carry: READY_FOR_DEV is a staging lane, and a story parked there must
// NOT spawn an unattended dev run the moment it lands. Turning it on is a
// product decision (the toggle is on the Workflows tab).
//
// The stage ids ARE still literals here, and deliberately so: which lanes get
// automation is a product choice, not "all of them" (DONE has no workflow at
// all). The two guards below are what keep these literals honest against a
// catalogue rename — `defaultWorkflowFor` throws on an id the catalogue does not
// know, and the explicit null check catches a lane that has no workflow to seed
// before SQLite reports it as a bare NOT NULL violation mid-boot.
//
// The row ids are fixed per stage rather than derived from catalogue order: a
// database seeded by an older build already holds cfg_1..cfg_3, and renumbering
// them would make the top-up below collide on the primary key instead of adding
// the missing stage.
const DEFAULT_WORKFLOW_CONFIGS = [
    { id: 'cfg_1', stage: 'BACKLOG', auto_trigger: 1 },
    { id: 'cfg_2', stage: 'IN_PROGRESS', auto_trigger: 1 },
    { id: 'cfg_3', stage: 'IN_REVIEW', auto_trigger: 1 },
    { id: 'cfg_4', stage: 'READY_FOR_DEV', auto_trigger: 0 },
].map((cfg) => {
    // Throws with the offending id and the catalogue path if the stage was
    // renamed or dropped in shared/story-statuses.json.
    const workflow_name = defaultWorkflowFor(cfg.stage);
    if (workflow_name === null) {
        throw new Error(
            `Cannot seed workflow_configs for stage '${cfg.stage}': shared/story-statuses.json ` +
            `gives it no defaultWorkflow, but workflow_configs.workflow_name is NOT NULL. ` +
            `Either give the status a workflow or drop it from DEFAULT_WORKFLOW_CONFIGS.`
        );
    }
    return { ...cfg, workflow_name };
});
// Taken from the catalogue rather than retyped, so a seeded config can never
// describe an execution the API would now reject.
const DEFAULT_RUNNER_AGENT = DEFAULT_AGENT;
const DEFAULT_RUNNER_MODEL = defaultModelFor(DEFAULT_AGENT);

/**
 * Inserts every default stage config the project is missing.
 *
 * This used to fire only when `workflow_configs` was completely empty, which
 * meant an existing project.db could never gain a stage added in a later
 * release — the new lane's Run button would work but its automation row would
 * simply not exist. Keying the top-up on `(project_id, stage)` instead makes it
 * idempotent per stage: an already-configured stage is skipped, so a config the
 * user edited is never overwritten and a second boot writes nothing.
 *
 * The insert is skipped entirely for a project id that does not exist —
 * `foreign_keys = ON` would otherwise abort the whole boot on a database whose
 * project is named something other than `proj_myvibe`.
 */
function seedWorkflowConfigs(projectId = 'proj_myvibe') {
    if (!db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId)) return;

    const stageTaken = db.prepare('SELECT 1 FROM workflow_configs WHERE project_id = ? AND stage = ?');
    const idTaken = db.prepare('SELECT 1 FROM workflow_configs WHERE id = ?');
    const insert = db.prepare(`
        INSERT INTO workflow_configs (id, project_id, stage, workflow_name, runner_agent, runner_model, auto_trigger)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    db.transaction(() => {
        for (const cfg of DEFAULT_WORKFLOW_CONFIGS) {
            if (stageTaken.get(projectId, cfg.stage)) continue;
            // `id` is the primary key and these literals are shared across
            // projects, so a second project — or a row an older build wrote
            // under the same id — would collide. Fall back to a stage-derived
            // id, and give up rather than throw if even that is taken.
            const id = idTaken.get(cfg.id) ? `cfg_${projectId}_${cfg.stage.toLowerCase()}` : cfg.id;
            if (idTaken.get(id)) continue;
            insert.run(id, projectId, cfg.stage, cfg.workflow_name, DEFAULT_RUNNER_AGENT, DEFAULT_RUNNER_MODEL, cfg.auto_trigger);
        }
    })();
}

function seedSampleData() {
    const projId = 'proj_myvibe';
    const sprintId = 'sprint_01';
    const epic1Id = 'epic_01';
    const epic2Id = 'epic_02';

    db.prepare(`
        INSERT INTO projects (id, name, vision, status)
        VALUES (?, ?, ?, 'ACTIVE')
    `).run(projId, 'MyVibe Framework', 'Local SQL-Backed BMAD Vibe-Coding Framework & Visual Dashboard');

    db.prepare(`
        INSERT INTO sprints (id, project_id, name, goal, start_date, end_date, status)
        VALUES (?, ?, ?, ?, DATE('now'), DATE('now', '+14 days'), 'ACTIVE')
    `).run(sprintId, projId, 'Sprint 1: Core Dashboard & Engine', 'Bootstrap local SQLite database engine, MYVIBE.md prompt bridge, and web dashboard UI');

    db.prepare(`
        INSERT INTO epics (id, project_id, epic_key, title, summary, priority, status)
        VALUES 
        (?, ?, 'EPIC-1', 'Database Engine & Schema Bridge', 'Implement SQLite schema, migrations, and MYVIBE.md master prompt generator', 1, 'IN_PROGRESS'),
        (?, ?, 'EPIC-2', 'Interactive Visual Dashboard', 'Build React + Tailwind Kanban board, sprint dashboard, and persona audit log viewer', 1, 'IN_PROGRESS')
    `).run(epic1Id, projId, epic2Id, projId);

    // Seed Stories
    const story1Id = 'story_101';
    const story2Id = 'story_102';
    const story3Id = 'story_103';

    // assigned_agent/assigned_model are written explicitly rather than left to
    // the column DEFAULT. On a database created by an older build the stored DDL
    // default is whatever the catalogue said then — CREATE TABLE / ALTER TABLE
    // never rewrite a column that already exists — so an omitted column here
    // silently seeds a retired id that only the next boot's repair cleans up.
    // The catalogue is the source of truth at insert time, not at schema time.
    db.prepare(`
        INSERT INTO stories (id, project_id, epic_id, sprint_id, story_key, title, user_story_text, acceptance_criteria, status, assigned_persona, assigned_agent, assigned_model)
        VALUES
        (?, ?, ?, ?, 'STORY-101', 'SQLite DDL Schema & Seeder', 'As a developer I want a local SQLite database with relational tables so that BMAD context is stored deterministically', 'Given server startup, creates project.db with all 7 tables and seed data', 'DONE', 'winston', ?, ?),
        (?, ?, ?, ?, 'STORY-102', 'Express REST API Server', 'As a frontend UI I want REST endpoints for epics, stories, and tasks so that the dashboard syncs state in real time', 'GET/POST/PUT endpoints for all BMAD resources working', 'IN_PROGRESS', 'amelia', ?, ?),
        (?, ?, ?, ?, 'STORY-103', 'Kanban Board & Persona Log Viewer', 'As a vibe coder I want an interactive visual board to track story statuses and inspect AI persona SQL logs', 'Drag and drop or quick status toggle for stories, real time audit logs', 'IN_PROGRESS', 'mary', ?, ?)
    `).run(
        story1Id, projId, epic1Id, sprintId, DEFAULT_AGENT, defaultModelFor(DEFAULT_AGENT),
        story2Id, projId, epic1Id, sprintId, DEFAULT_AGENT, defaultModelFor(DEFAULT_AGENT),
        story3Id, projId, epic2Id, sprintId, DEFAULT_AGENT, defaultModelFor(DEFAULT_AGENT)
    );

    // Seed Tasks
    db.prepare(`
        INSERT INTO tasks (id, story_id, task_order, description, status, dev_notes)
        VALUES 
        ('task_1', 'story_101', 1, 'Define DDL CREATE TABLE statements for SQLite', 'COMPLETED', 'Created 7 tables with foreign key cascades'),
        ('task_2', 'story_101', 2, 'Write database connection module in server/db.js', 'COMPLETED', 'Configured better-sqlite3 with WAL mode'),
        ('task_3', 'story_102', 1, 'Create Express endpoints for /api/projects, /api/stories', 'COMPLETED', 'Endpoints verified'),
        ('task_4', 'story_102', 2, 'Implement /api/sql direct execution route', 'IN_PROGRESS', 'Executing parameterized queries safely')
    `).run();

    // Seed Invariants
    db.prepare(`
        INSERT INTO architecture_invariants (id, project_id, category, rule_title, rule_description, rationale)
        VALUES 
        ('inv_1', 'proj_myvibe', 'DATA_MODEL', 'Single Local SQLite DB', 'All project state must be read and mutated via .vibe/project.db', 'Eliminates markdown context drift and token overhead'),
        ('inv_2', 'proj_myvibe', 'AI_PROTOCOL', 'Mandatory SQL State Mutations', 'AI agents MUST run SQL UPDATE statements whenever story or task state changes', 'Keeps the visual dashboard in sync with AI coding progress')
    `).run();

    // Seed Persona Logs
    db.prepare(`
        INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
        VALUES 
        ('log_1', 'proj_myvibe', 'mary', 'REQUIREMENTS', 'Elicited core requirements for MyVibe and authored Product Brief', 'INSERT INTO projects...'),
        ('log_2', 'proj_myvibe', 'winston', 'ARCH_DESIGN', 'Designed 7-table SQLite schema and invariant rules', 'INSERT INTO architecture_invariants...'),
        ('log_3', 'proj_myvibe', 'amelia', 'CODE_IMPL', 'Initialized Node.js server and better-sqlite3 driver', 'UPDATE stories SET status = ''IN_PROGRESS''...')
    `).run();

    // Seed Headers
    db.prepare(`
        INSERT INTO headers (id, project_id, header_key, title, subtitle, logo_url, navigation_links)
        VALUES 
        ('header_1', 'proj_myvibe', 'main_header', 'MyVibe Framework', 'Local SQL-Backed BMAD Vibe-Coding Framework & Visual Dashboard', '/logo.svg', '["overview","kanban","epics","workflows","invariants","logs","prompt","sql"]')
    `).run();

    // Seed Default Workflow Configurations (Vibe Kanban + BMAD Loop Integration)
    seedWorkflowConfigs();
}

initDb();

module.exports = db;
// Explicit regeneration trigger for REST DDL hooks and the CLI (Story 1.3, AD-3)
module.exports.regeneratePromptBridge = regeneratePromptBridge;
// Back-compat alias for standalone/programmatic re-generation (Story 1.2, AD-3)
module.exports.generateMyVibeMd = regeneratePromptBridge;
// STORY-720: an imported project needs the same Kanban automation rows a
// scaffolded one gets, and the seeding rule (which stages, which workflow, which
// runner, and the idempotent per-stage top-up) lives here. Exporting it is what
// keeps the import route from growing a second, drifting copy of that policy.
// It is already idempotent per (project_id, stage) and opens its own
// transaction, which better-sqlite3 nests as a SAVEPOINT when the caller is
// already inside one — so an import that fails afterwards rolls these back too.
module.exports.seedWorkflowConfigs = seedWorkflowConfigs;
