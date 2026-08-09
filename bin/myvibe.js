#!/usr/bin/env node

const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { DEFAULT_AGENT, defaultModelFor } = require('../server/model-catalog');

let dbInstance = null;
function getDb() {
    if (!dbInstance) {
        const dbPath = path.join(__dirname, '..', 'server', 'db.js');
        if (!fs.existsSync(dbPath)) {
            console.error('❌ Error: Could not find server/db.js');
            process.exit(1);
        }
        dbInstance = require(dbPath);
    }
    return dbInstance;
}

const args = process.argv.slice(2);
const command = args[0];

function printHeader() {
    console.log(`
╔══════════════════════════════════════════════════════════════════╗
║                   ⚡ MYVIBE CLI FRAMEWORK ⚡                      ║
║          Local SQLite-Backed BMAD Context & Workflow Engine       ║
╚══════════════════════════════════════════════════════════════════╝
`);
}

function showHelp() {
    printHeader();
    console.log(`Usage: myvibe <command> [options]

Commands:
  run <workflow>      Run a DB-backed BMAD workflow (e.g. 'myvibe run bmad-prd' or 'myvibe run bmad-agent-pm')
  init                Initialize a new project with DB-backed BMAD context (e.g. 'myvibe init --name "My App"')
  status              Check current active project, sprint, epics, and story state in SQLite
  list-workflows      List all 49 BMAD skill workflows stored in .vibe/project.db
  mcp                 Launch the local sqlite-mcp tool server (stdio JSON-RPC for MCP agents)

Options for 'init':
  --name "Project Name"     Name of the project (defaults to current directory name)
  --vision "Vision statement"   Project vision (optional)
  --project-id <id>         Specify project_id (optional, defaults to a UUID v4)
`);
}

if (!command || command === '--help' || command === '-h') {
    showHelp();
    process.exit(0);
}

switch (command) {
    case 'mcp': {
        // MCP stdio transport: stdout must stay pure JSON-RPC, so no banner here.
        require('../server/mcp.js');
        break;
    }

    case 'stop':
    case 'kill': {
        printHeader();
        require('../scripts/clean-ports.js');
        break;
    }

    case 'list-workflows':
    case 'workflows': {
        printHeader();
        const db = getDb();
        const skills = db.prepare('SELECT skill_name, persona_name, role FROM skill_definitions ORDER BY skill_name ASC').all();
        console.log(`📋 Found ${skills.length} DB-backed BMAD workflows in skill_definitions:\n`);
        skills.forEach((s, idx) => {
            const personaLabel = s.persona_name ? ` [@${s.persona_name}]` : '';
            console.log(`  ${(idx + 1).toString().padStart(2, ' ')}. /${s.skill_name}${personaLabel}`);
        });
        console.log('\nRun any workflow using: myvibe run <workflow-name>');
        break;
    }

    case 'run': {
        let skillName = args[1];
        if (!skillName) {
            console.error('❌ Error: Workflow name is required. Example: myvibe run bmad-prd');
            process.exit(1);
        }
        // Strip leading slash if user typed /bmad-prd
        if (skillName.startsWith('/')) skillName = skillName.slice(1);

        const db = getDb();
        const activeProj = db.prepare("SELECT * FROM projects WHERE status = 'ACTIVE' ORDER BY created_at DESC LIMIT 1").get();
        const projId = activeProj ? activeProj.id : 'proj_myvibe';

        const skill = db.prepare(`
            SELECT * FROM skill_definitions 
            WHERE skill_name = ? AND (project_id = ? OR project_id IS NULL) 
            ORDER BY project_id DESC LIMIT 1
        `).get(skillName, projId);

        if (!skill) {
            console.error(`❌ Skill '${skillName}' not found in .vibe/project.db. Run 'myvibe list-workflows' to see available skills.`);
            process.exit(1);
        }

        printHeader();
        const sysContext = db.prepare('SELECT * FROM system_context WHERE project_id = ?').all(projId);
        const epics = db.prepare("SELECT * FROM epics WHERE project_id = ? AND status != 'COMPLETED'").all(projId);
        const stories = db.prepare("SELECT * FROM stories WHERE project_id = ? AND status IN ('IN_PROGRESS', 'BACKLOG')").all(projId);
        const invariants = db.prepare('SELECT * FROM architecture_invariants WHERE project_id = ?').all(projId);

        console.log(`🚀 EXECUTING DB-BACKED WORKFLOW: /${skill.skill_name}`);
        console.log(`📌 Project ID: ${projId} (${activeProj ? activeProj.name : 'Default'})`);
        if (skill.persona_name) console.log(`🎭 Active Persona: @${skill.persona_name}`);
        if (skill.role) console.log(`🎯 Role: ${skill.role}`);
        console.log('═'.repeat(66));
        console.log('\n--- DYNAMIC SYSTEM PROMPT (Loaded from SQLite) ---\n');
        console.log(skill.system_prompt.slice(0, 1000) + (skill.system_prompt.length > 1000 ? '\n...[Truncated]' : ''));
        console.log('\n--- ACTIVE DATABASE CONTEXT ---');
        console.log(`  • System Context Records: ${sysContext.length}`);
        console.log(`  • Active Epics: ${epics.length} (${epics.map(e => e.epic_key).join(', ')})`);
        console.log(`  • Active Stories: ${stories.length} (${stories.map(s => s.story_key).join(', ')})`);
        console.log(`  • Architecture Invariants: ${invariants.length}`);
        console.log('═'.repeat(66));

        // Log execution in persona_logs
        db.prepare(`
            INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
            VALUES (?, ?, ?, 'WORKFLOW_RUN', ?, ?)
        `).run(
            uuidv4(),
            projId,
            skill.persona_name || 'cli_runner',
            `Ran CLI workflow /${skill.skill_name}`,
            `SELECT * FROM skill_definitions WHERE skill_name = '${skillName}'`
        );
        break;
    }

    case 'init': {
        printHeader();

        const INIT_USAGE = `Usage: myvibe init [--name <name>] [--vision <vision>] [--project-id <id>]

  --name "Project Name"          Name of the project (defaults to current directory name)
  --vision "Vision statement"    Project vision (optional)
  --project-id <id>              Pin the project_id (optional, defaults to a UUID v4)`;

        function initFail(message) {
            console.error(`❌ ${message}\n\n${INIT_USAGE}`);
            process.exit(1);
        }

        // Both `--flag value` and `--flag=value` are accepted (AC #5). A flag
        // whose value is missing — end of argv, or immediately followed by
        // another flag — is an error rather than a silent fall-through to the
        // defaults, which is how `myvibe init --name` used to scaffold a
        // directory-named project the caller never asked for.
        const INIT_FLAGS = { '--name': 'name', '--vision': 'vision', '--project-id': 'projectId' };
        const parsed = { name: null, vision: null, projectId: null };

        for (let i = 1; i < args.length; i++) {
            const arg = args[i];
            const eq = arg.indexOf('=');
            const flag = eq === -1 ? arg : arg.slice(0, eq);
            const key = INIT_FLAGS[flag];

            if (!key) {
                initFail(arg.startsWith('-')
                    ? `Unknown option '${flag}' for 'myvibe init'.`
                    : `Unexpected argument '${arg}' for 'myvibe init'. Options must be passed as flags.`);
            }
            if (parsed[key] !== null) initFail(`Option '${flag}' was supplied more than once.`);

            let value;
            if (eq !== -1) {
                value = arg.slice(eq + 1);
            } else {
                value = args[i + 1];
                if (value === undefined || value.startsWith('--')) {
                    initFail(`Option '${flag}' requires a value.`);
                }
                i++;
            }
            if (value.trim() === '') initFail(`Option '${flag}' requires a non-empty value.`);
            parsed[key] = value.trim();
        }

        // Bare `myvibe init` defaults to directory name or fallback if root (AC #1)
        const name = parsed.name || path.basename(process.cwd()) || 'myvibe-project';
        const vision = parsed.vision;

        const db = getDb();
        const projId = parsed.projectId || uuidv4();

        // Checked up front so the collision reads as a CLI error rather than the
        // raw SqliteError the PRIMARY KEY would otherwise throw (AC #5). The
        // INSERT below is still the real guard against a concurrent init.
        if (parsed.projectId && db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projId)) {
            initFail(`A project with --project-id '${projId}' already exists in .vibe/project.db. Choose a different id.`);
        }

        const sprintId = uuidv4();
        const epicId = uuidv4();
        const storyId = uuidv4();
        const epicKey = 'EPIC-' + uuidv4().slice(0, 4).toUpperCase();
        const storyKey = 'STORY-' + uuidv4().slice(0, 4).toUpperCase();
        const auditId = uuidv4();

        // AD-6 / AC #4: the whole scaffold — project, context, sprint, epic,
        // story, audit record and header — commits or rolls back as one unit, so
        // a failure part-way through can never leave a half-seeded project behind
        // for verification to find. Mirrors POST /api/projects/init.
        try {
            db.transaction(() => {
                db.prepare("UPDATE projects SET status = 'INACTIVE' WHERE status = 'ACTIVE'").run();
                db.prepare("INSERT INTO projects (id, name, vision, status, directory) VALUES (?, ?, ?, 'ACTIVE', ?)").run(projId, name, vision || `Initialized project ${name}`, process.cwd());

                db.prepare(`
                    INSERT INTO system_context (id, project_id, context_key, title, content_markdown)
                    VALUES (?, ?, 'PROJECT_CONTEXT', 'Project Context & Rules', ?)
                `).run(uuidv4(), projId, `# ${name}\n\nVision: ${vision || 'N/A'}\n\nAll state persisted in .vibe/project.db`);

                db.prepare(`
                    INSERT INTO sprints (id, project_id, name, goal, start_date, end_date, status)
                    VALUES (?, ?, 'Sprint 1: Bootstrap', ?, DATE('now'), DATE('now', '+14 days'), 'ACTIVE')
                `).run(sprintId, projId, `Bootstrap ${name}`);

                db.prepare(`
                    INSERT INTO epics (id, project_id, epic_key, title, summary, priority, status)
                    VALUES (?, ?, ?, 'Project Initialization & Foundation', 'Set up project database context and core architecture', 1, 'IN_PROGRESS')
                `).run(epicId, projId, epicKey);

                // The runner selection comes from the catalogue, not from the stories
                // column DEFAULT: `myvibe init` also runs against a .vibe/project.db that
                // already exists, where that default is frozen at whatever the catalogue
                // held when the file was first created.
                db.prepare(`
                    INSERT INTO stories (id, project_id, epic_id, sprint_id, story_key, title, user_story_text, acceptance_criteria, status, assigned_persona, assigned_agent, assigned_model)
                    VALUES (?, ?, ?, ?, ?, 'Initial Setup & Architecture Validation', 'As a developer, I want project structure seeded in SQLite', 'Tables seeded', 'IN_PROGRESS', 'john', ?, ?)
                `).run(storyId, projId, epicId, sprintId, storyKey, DEFAULT_AGENT, defaultModelFor(DEFAULT_AGENT));

                db.prepare(`
                    INSERT INTO architecture_invariants (id, project_id, category, rule_title, rule_description, rationale)
                    VALUES
                    (?, ?, 'DATA_MODEL', 'Single Local SQLite DB', 'All project state must be read and mutated via .vibe/project.db', 'Eliminates markdown context drift and token overhead'),
                    (?, ?, 'AI_PROTOCOL', 'Mandatory SQL State Mutations', 'AI agents MUST run SQL UPDATE statements whenever story or task state changes', 'Keeps the visual dashboard in sync with AI coding progress')
                `).run('inv_' + uuidv4().slice(0, 8), projId, 'inv_' + uuidv4().slice(0, 8), projId);

                const safeName = name.replace(/'/g, "''");
                db.prepare(`
                    INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
                    VALUES (?, ?, 'john', 'INIT', ?, ?)
                `).run(auditId, projId, `Initialized new project '${name}' via CLI`, `INSERT INTO projects (${safeName})`);

                db.prepare(`
                    INSERT INTO headers (id, project_id, header_key, title, subtitle, logo_url, navigation_links)
                    VALUES (?, ?, 'main_header', ?, ?, '/logo.svg', '["overview","kanban","epics","workflows","invariants","logs","prompt","sql"]')
                `).run(uuidv4(), projId, name, vision || `Header for ${name}`);
            })();
        } catch (err) {
            // The pre-check above catches the ordinary duplicate; this covers an
            // id taken between the check and the INSERT, and keeps every other
            // seed failure to one readable line instead of a stack trace.
            if (/UNIQUE constraint failed: projects\.id/.test(err.message)) {
                initFail(`A project with --project-id '${projId}' already exists in .vibe/project.db. Choose a different id.`);
            }
            console.error(`❌ Initialization failed and was rolled back — no partial project was written.`);
            console.error(`   ${err.message}`);
            process.exit(1);
        }

        const myVibePath = db.regeneratePromptBridge(db);

        console.log(`✅ Project '${name}' successfully initialized in .vibe/project.db!`);
        console.log(`📌 Master Prompt Bridge MYVIBE.md dynamically generated from live SQLite DDL schema: ${myVibePath}`);
        console.log(`📌 Project ID: ${projId}`);
        console.log(`📌 Created Header Config: main_header`);
        console.log(`📌 Created Sprint: ${sprintId}`);
        console.log(`📌 Created Epic: ${epicKey} (${epicId})`);
        console.log(`📌 Created Story: ${storyKey} (${storyId})`);

        // AC #2: seeding is not the same claim as seeded. Verification re-reads
        // the committed database and reports per check what it actually found.
        const { verifyProjectSeed, formatVerificationReport } = require('../server/init-verifier.js');
        const verification = verifyProjectSeed(db, projId);

        console.log(`\n🔎 Verifying seeded SQLite state for ${projId}:`);
        console.log(formatVerificationReport(verification));

        // inv_2 / AD-6: the audit trail records what was verified, not just what
        // was written. Appended to the INIT row rather than logged separately so
        // the outcome stays attached to the init it describes.
        const outcome = verification.ok
            ? `verification passed (${verification.checks.length}/${verification.checks.length} checks)`
            : `verification FAILED (${verification.failures.length}/${verification.checks.length} checks failed: ${verification.failures.map(f => f.name).join(', ')})`;
        db.prepare("UPDATE persona_logs SET summary = summary || ' — ' || ? WHERE id = ?").run(outcome, auditId);

        // AC #3: a half-seeded project must not exit 0 and look like a success.
        if (!verification.ok) {
            console.error(`\n❌ 'myvibe init' completed but verification failed for project ${projId}. See the failing checks above.`);
            process.exitCode = 1;
        }
        break;
    }

    case 'status': {
        printHeader();
        const db = getDb();
        const projects = db.prepare('SELECT * FROM projects ORDER BY created_at DESC').all();
        const epics = db.prepare('SELECT * FROM epics').all();
        const stories = db.prepare('SELECT * FROM stories').all();
        const skills = db.prepare('SELECT COUNT(*) as count FROM skill_definitions').get().count;

        console.log(`📊 DB STATUS SUMMARY (.vibe/project.db):\n`);
        console.log(`  • Projects Total: ${projects.length}`);
        projects.forEach(p => console.log(`    - [${p.status}] ${p.name} (ID: ${p.id})`));
        console.log(`  • Total Epics: ${epics.length}`);
        console.log(`  • Total Stories: ${stories.length}`);
        console.log(`  • DB-Backed BMAD Skills: ${skills}`);
        break;
    }

    default:
        showHelp();
        break;
}

