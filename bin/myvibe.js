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
        let name = null;
        let vision = null;
        let customProjectId = null;

        for (let i = 1; i < args.length; i++) {
            const arg = args[i];
            const next = args[i + 1];
            if (arg.startsWith('--name=')) {
                name = arg.slice(7);
            } else if (arg === '--name' && next && !next.startsWith('--')) {
                name = next;
                i++;
            } else if (arg.startsWith('--vision=')) {
                vision = arg.slice(9);
            } else if (arg === '--vision' && next && !next.startsWith('--')) {
                vision = next;
                i++;
            } else if (arg.startsWith('--project-id=')) {
                customProjectId = arg.slice(13);
            } else if (arg === '--project-id' && next && !next.startsWith('--')) {
                customProjectId = next;
                i++;
            }
        }

        // Bare `myvibe init` defaults to directory name or fallback if root (AC #1)
        if (!name || name.trim() === '') name = path.basename(process.cwd()) || 'myvibe-project';

        const db = getDb();
        const projId = customProjectId || uuidv4();
        const sprintId = uuidv4();
        const epicId = uuidv4();
        const storyId = uuidv4();

        db.prepare("INSERT INTO projects (id, name, vision, status) VALUES (?, ?, ?, 'ACTIVE')").run(projId, name, vision || `Initialized project ${name}`);
        
        db.prepare(`
            INSERT INTO system_context (id, project_id, context_key, title, content_markdown)
            VALUES (?, ?, 'PROJECT_CONTEXT', 'Project Context & Rules', ?)
        `).run(uuidv4(), projId, `# ${name}\n\nVision: ${vision || 'N/A'}\n\nAll state persisted in .vibe/project.db`);

        db.prepare(`
            INSERT INTO sprints (id, project_id, name, goal, start_date, end_date, status)
            VALUES (?, ?, 'Sprint 1: Bootstrap', ?, DATE('now'), DATE('now', '+14 days'), 'ACTIVE')
        `).run(sprintId, projId, `Bootstrap ${name}`);

        const epicKey = 'EPIC-' + uuidv4().slice(0, 4).toUpperCase();
        const storyKey = 'STORY-' + uuidv4().slice(0, 4).toUpperCase();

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

        const safeName = name.replace(/'/g, "''");
        db.prepare(`
            INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
            VALUES (?, ?, 'john', 'INIT', ?, ?)
        `).run(uuidv4(), projId, `Initialized new project '${name}' via CLI`, `INSERT INTO projects (${safeName})`);

        db.prepare(`
            INSERT INTO headers (id, project_id, header_key, title, subtitle, logo_url, navigation_links)
            VALUES (?, ?, 'main_header', ?, ?, '/logo.svg', '["overview","kanban","epics","workflows","invariants","logs","prompt","sql"]')
        `).run(uuidv4(), projId, name, vision || `Header for ${name}`);

        const myVibePath = db.regeneratePromptBridge(db);

        console.log(`✅ Project '${name}' successfully initialized in .vibe/project.db!`);
        console.log(`📌 Master Prompt Bridge MYVIBE.md dynamically generated from live SQLite DDL schema: ${myVibePath}`);
        console.log(`📌 Project ID: ${projId}`);
        console.log(`📌 Created Header Config: main_header`);
        console.log(`📌 Created Sprint: ${sprintId}`);
        console.log(`📌 Created Epic: ${epicKey} (${epicId})`);
        console.log(`📌 Created Story: ${storyKey} (${storyId})`);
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

