const db = require('../server/db');
const { v4: uuidv4 } = require('uuid');

const projId = 'proj_myvibe';

// Epic 3: CLI Bootstrapper
const epic3Id = 'epic_03';
db.prepare(`
  INSERT OR IGNORE INTO epics (id, project_id, epic_key, title, summary, priority, status)
  VALUES (?, ?, 'EPIC-3', 'MyVibe CLI Bootstrapper', 'Command-line tool (npx myvibe init) to scaffold local SQLite DB and MYVIBE.md in any directory', 1, 'BACKLOG')
`).run(epic3Id, projId);

// Epic 4: MCP Database Server
const epic4Id = 'epic_04';
db.prepare(`
  INSERT OR IGNORE INTO epics (id, project_id, epic_key, title, summary, priority, status)
  VALUES (?, ?, 'EPIC-4', 'MyVibe MCP Database Server', 'Model Context Protocol (MCP) server enabling AI agents to read/mutate SQLite database directly via tools', 1, 'BACKLOG')
`).run(epic4Id, projId);

// Epic 5: Advanced Analytics & Reports
const epic5Id = 'epic_05';
db.prepare(`
  INSERT OR IGNORE INTO epics (id, project_id, epic_key, title, summary, priority, status)
  VALUES (?, ?, 'EPIC-5', 'Analytics & Retrospective Reports', 'Exportable sprint reports, velocity charts, and automated release notes by @paige', 2, 'BACKLOG')
`).run(epic5Id, projId);

// Stories for Epic 3
db.prepare(`
  INSERT OR IGNORE INTO stories (id, epic_id, sprint_id, story_key, title, user_story_text, acceptance_criteria, status, assigned_persona)
  VALUES 
  ('story_104', ?, 'sprint_01', 'STORY-104', 'CLI Command Launcher (bin/myvibe.js)', 'As a developer I want to run npx myvibe init in any folder so that project.db and MYVIBE.md are created automatically', 'Given CLI execution, initializes .vibe/project.db and writes MYVIBE.md', 'BACKLOG', 'amelia'),
  ('story_105', ?, 'sprint_01', 'STORY-105', 'Automated Schema & Prompt Injector', 'As a developer I want the CLI to customize MYVIBE.md with the project name so that prompt context is tailored', 'MYVIBE.md created with project-specific titles and schema', 'BACKLOG', 'winston')
`).run(epic3Id, epic3Id);

// Stories for Epic 4
db.prepare(`
  INSERT OR IGNORE INTO stories (id, epic_id, sprint_id, story_key, title, user_story_text, acceptance_criteria, status, assigned_persona)
  VALUES 
  ('story_106', ?, 'sprint_01', 'STORY-106', 'MyVibe MCP Server Tools Implementation', 'As an AI agent I want MCP tools (list_stories, update_story_status) so that I can mutate database state without raw terminal commands', 'MCP server connects to .vibe/project.db and exposes 5 tools', 'BACKLOG', 'winston'),
  ('story_107', ?, 'sprint_01', 'STORY-107', 'MCP Integration & Auto-Registration', 'As a developer I want MyVibe MCP server registered in antigravity config so that agents load tools automatically', 'Agents automatically load myvibe-mcp server tools on session start', 'BACKLOG', 'amelia')
`).run(epic4Id, epic4Id);

// Stories for Epic 5
db.prepare(`
  INSERT OR IGNORE INTO stories (id, epic_id, sprint_id, story_key, title, user_story_text, acceptance_criteria, status, assigned_persona)
  VALUES 
  ('story_108', ?, 'sprint_01', 'STORY-108', 'Sprint Retrospective & Export Generator', 'As a product manager I want @paige to generate a markdown retrospective report from persona logs so that progress is documented', 'Generates retrospective report artifact from persona_logs table', 'BACKLOG', 'paige')
`).run(epic5Id);

// Log Mary's Requirements Elicitation Action
db.prepare(`
  INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
  VALUES (?, ?, 'mary', 'REQUIREMENTS', 'Elicited Self-Development Roadmap for MyVibe (Epics 3-5, Stories 104-108)', 'INSERT INTO epics / stories...')
`).run('log_' + uuidv4().slice(0, 8), projId);

console.log('Self-development roadmap seeded into SQLite successfully!');
