const { runWorkflow, initProject, generateMyvibeMd } = require('./workflowEngine');

function parseArgs(args) {
  const parsed = {
    command: null,
    workflow: null,
    story: null,
    name: null,
    vision: null,
    projectId: null,
    dbPath: null,
    dryRun: false,
    json: false,
    help: false
  };

  let i = 0;
  while (i < args.length) {
    const arg = args[i];

    if (arg === 'run') {
      parsed.command = 'run';
      if (i + 1 < args.length && !args[i + 1].startsWith('-')) {
        parsed.workflow = args[i + 1];
        i++;
      }
    } else if (arg === 'init') {
      parsed.command = 'init';
    } else if (arg === '--name' || arg === '-n') {
      if (i + 1 < args.length) {
        parsed.name = args[i + 1];
        i++;
      }
    } else if (arg === '--vision' || arg === '-v') {
      if (i + 1 < args.length) {
        parsed.vision = args[i + 1];
        i++;
      }
    } else if (arg === '--project-id' || arg === '-p') {
      if (i + 1 < args.length) {
        parsed.projectId = args[i + 1];
        i++;
      }
    } else if (arg === '--db-path' || arg === '-d') {
      if (i + 1 < args.length) {
        parsed.dbPath = args[i + 1];
        i++;
      }
    } else if (arg === '--story' || arg === '-s') {
      if (i + 1 < args.length) {
        parsed.story = args[i + 1];
        i++;
      }
    } else if (arg === '--dry-run') {
      parsed.dryRun = true;
    } else if (arg === '--json') {
      parsed.json = true;
    } else if (arg === '--help' || arg === '-h') {
      parsed.help = true;
    } else if (!parsed.command && !arg.startsWith('-')) {
      // Direct command like `myvibe run bmad-prd` or positional workflow
      parsed.command = 'run';
      parsed.workflow = arg;
    } else if (parsed.command === 'run' && !parsed.workflow && !arg.startsWith('-')) {
      parsed.workflow = arg;
    } else if (parsed.command === 'run' && parsed.workflow && !parsed.story && !arg.startsWith('-')) {
      parsed.story = arg;
    }
    i++;
  }

  return parsed;
}

function printHelp() {
  console.log(`
MyVibe CLI Workflow Execution Engine

Usage:
  myvibe init [options]
  myvibe run <workflow-name> [story-key] [options]

Commands:
  init                   Initialize new BMAD project, seed SQLite database tables, and mirror MYVIBE.md state.
  run <workflow-name>    Fetch skill definition and live DB context, assemble dynamic prompt, and execute workflow.

Options:
  --name, -n <name>      Project name for initialization (e.g. "My Vibe App")
  --vision, -v <text>    Project vision statement
  --project-id, -p <id>  Custom project ID (e.g. proj_myvibe)
  --db-path, -d <path>   Target SQLite database file path (.vibe/project.db)
  --story, -s <key>      Target story key (e.g. STORY-702)
  --dry-run              Assemble dynamic prompt and preview context without writing DB logs
  --json                 Output result in JSON format
  --help, -h             Show this help message

Examples:
  myvibe init --name "My Next App" --vision "AI-powered web engine"
  myvibe run bmad-prd
  myvibe run bmad-dev-story STORY-702
  myvibe run bmad-architecture --dry-run
`);
}

function main(cliArgs = process.argv.slice(2)) {
  const opts = parseArgs(cliArgs);

  if (opts.help || (!opts.command && cliArgs.length === 0)) {
    printHelp();
    return 0;
  }

  if (opts.command === 'init') {
    try {
      const result = initProject({
        name: opts.name,
        vision: opts.vision,
        projectId: opts.projectId,
        dbPath: opts.dbPath
      });

      generateMyvibeMd(result.project.id, opts.dbPath);

      if (opts.json) {
        console.log(JSON.stringify(result, null, 2));
        return 0;
      }

      console.log(`\x1b[32m[MyVibe CLI Success]\x1b[0m Project initialization completed cleanly.`);
      console.log(`Project ID: ${result.project.id} | Name: "${result.project.name}"`);
      console.log(`Vision: ${result.project.vision}`);
      console.log(`Default Sprint: ${result.sprint.name} (${result.sprint.id})`);
      console.log(`Seeded SQLite Context: ${result.seeded.system_context_count} System Contexts, ${result.seeded.epics_count} Epics, ${result.seeded.invariants_count} Invariants, ${result.seeded.skill_definitions_count} Skill Definitions`);
      console.log(`Persona Audit Log ID: ${result.logId}`);
      return 0;
    } catch (err) {
      if (opts.json) {
        console.log(JSON.stringify({ success: false, error: err.message }, null, 2));
      } else {
        console.error(`\x1b[31m[MyVibe CLI Error]\x1b[0m Project initialization failed: ${err.message}`);
      }
      return 1;
    }
  }

  if (opts.command === 'run') {
    if (!opts.workflow) {
      console.error('Error: Missing workflow/skill name. Usage: myvibe run <workflow-name>');
      return 1;
    }

    const result = runWorkflow(opts.workflow, {
      story: opts.story,
      dryRun: opts.dryRun,
      dbPath: opts.dbPath
    });

    if (!result.success) {
      if (opts.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.error(`\x1b[31m[MyVibe CLI Error]\x1b[0m ${result.error}`);
      }
      return 1;
    }

    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
      return 0;
    }

    if (result.dryRun) {
      console.log(`\x1b[36m[MyVibe CLI Dry-Run]\x1b[0m Workflow '${result.skill.skill_name}' prompt assembled cleanly.`);
      console.log(`Assigned Persona: @${result.skill.persona_name || 'system'} | Role: ${result.skill.role || 'N/A'}`);
      console.log(`Live DB Context: ${result.dbContext.activeEpics.length} Active Epics, ${result.dbContext.totalStories} Stories, ${result.dbContext.invariants.length} Invariants`);
      console.log('\n--- Assembled Dynamic Prompt Preview (First 500 chars) ---');
      console.log(result.assembledPrompt.substring(0, 500) + '...\n');
      return 0;
    }

    console.log(`\x1b[32m[MyVibe CLI Success]\x1b[0m Workflow execution completed for '${result.skill.skill_name}'`);
    console.log(`Run ID: ${result.runId} | Persona Audit Log ID: ${result.logId}`);
    console.log(`Assigned Persona: @${result.skill.persona_name || 'system'} (${result.skill.role || 'N/A'})`);
    console.log(`Database Context: ${result.dbContext.activeEpics.length} Active Epics, ${result.dbContext.totalStories} Total Stories, ${result.dbContext.invariants.length} Architecture Invariants`);
    if (opts.story) {
      console.log(`Target Story: ${opts.story}`);
    }
    console.log('\nExecution Logs:');
    console.log(result.logs);
    return 0;
  }

  console.error(`Error: Unknown command. Run 'myvibe --help' for available commands.`);
  return 1;
}

if (require.main === module) {
  const exitCode = main();
  process.exitCode = exitCode;
}

module.exports = {
  main,
  parseArgs
};

