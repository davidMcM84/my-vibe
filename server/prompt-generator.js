const fs = require('fs');
const path = require('path');

// AD-3 (Master Prompt Bridge): dynamically generate MYVIBE.md from the live
// SQLite schema so the prompt bridge can never drift from the actual DDL.
// Every section that describes database structure is queried from
// sqlite_schema / PRAGMA at generation time — there is no static DDL template.

// Extract every user-defined CREATE TABLE / CREATE INDEX statement from the
// live database, tables first (in creation order), then indexes.
// SQLite strips `IF NOT EXISTS` from the SQL it stores in sqlite_schema, so
// it is re-inserted to keep the published DDL reference idempotent-runnable.
function extractLiveDDL(db) {
    const rows = db.prepare(`
        SELECT type, name, sql FROM sqlite_schema
        WHERE sql IS NOT NULL
          AND name NOT LIKE 'sqlite_%'
          AND type IN ('table', 'index', 'view', 'trigger')
        ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 ELSE 2 END, rowid
    `).all();
    return rows
        .map(r => {
            let sql = r.sql.trim();
            if (!/\bIF NOT EXISTS\b/i.test(sql)) {
                sql = sql.replace(/\bCREATE (TABLE|(?:UNIQUE )?INDEX|VIEW|TRIGGER)\b/i, 'CREATE $1 IF NOT EXISTS');
            }
            return sql.endsWith(';') ? sql : `${sql};`;
        })
        .join('\n\n');
}

// Structural statements that change the schema and therefore require the
// prompt bridge to be regenerated (AC #1). Supports SQL comments and multiline DDL.
function isDDL(sql) {
    if (!sql || typeof sql !== 'string') return false;
    const cleanSql = sql.replace(/^(\s*(--[^\n]*\n|\/\*[\s\S]*?\*\/))*/g, '').trim();
    return /^(CREATE|ALTER|DROP)\b/i.test(cleanSql);
}

function countTables(db) {
    const res = db.prepare(`
        SELECT COUNT(*) AS count FROM sqlite_schema
        WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
    `).get();
    return res ? res.count : 0;
}

// Render the top-level Header Metadata Table (AC #3) from live database state.
// Lookups are schema-tolerant (ordered by rowid, individually guarded): the
// schema is mutable by design, so a dropped/altered table must degrade a
// metadata row to N/A rather than abort regeneration.
function buildHeaderTable(db, generatedAt = new Date().toISOString()) {
    const guarded = (sql) => {
        try { return db.prepare(sql).get() || {}; } catch (err) { return {}; }
    };
    const project = guarded("SELECT name, vision FROM projects WHERE status = 'ACTIVE' ORDER BY rowid DESC LIMIT 1");
    const sprint = guarded("SELECT name FROM sprints WHERE status = 'ACTIVE' ORDER BY rowid DESC LIMIT 1");

    const journalMode = String(db.pragma('journal_mode', { simple: true })).toUpperCase();
    const foreignKeys = db.pragma('foreign_keys', { simple: true }) ? 'ON' : 'OFF';
    const ddlSize = extractLiveDDL(db).length;

    return `| Attribute | Value |
| --- | --- |
| **Framework** | MyVibe — Local SQL-Backed BMAD Vibe-Coding Framework |
| **Project Name** | ${project.name || 'N/A'} |
| **Vision** | ${project.vision || 'N/A'} |
| **Database Path** | \`.vibe/project.db\` |
| **Journal Mode** | ${journalMode} |
| **Foreign Keys** | ${foreignKeys} |
| **Active Sprint** | ${sprint.name || 'None'} |
| **Table Count** | ${countTables(db)} |
| **DDL Size** | ${ddlSize} chars |
| **Generated Date** | ${generatedAt} |
| **Status** | ACTIVE |`;
}

// Live workload counters surfaced to AI agents as "Active Project Metrics".
function buildActiveMetrics(db) {
    const scalar = (sql) => {
        try { return db.prepare(sql).get().count; } catch (err) { return 'N/A'; }
    };
    const epics = scalar("SELECT COUNT(*) AS count FROM epics WHERE status != 'COMPLETED'");
    const stories = scalar("SELECT COUNT(*) AS count FROM stories WHERE status IN ('IN_PROGRESS', 'BACKLOG')");
    const tasks = scalar("SELECT COUNT(*) AS count FROM tasks WHERE status != 'COMPLETED'");
    const invariants = scalar('SELECT COUNT(*) AS count FROM architecture_invariants');
    const logs = scalar('SELECT COUNT(*) AS count FROM persona_logs');

    return `| Metric | Live Value |
| :--- | :--- |
| **Open Epics** | ${epics} |
| **Active/Backlog Stories** | ${stories} |
| **Open Tasks** | ${tasks} |
| **Architecture Invariants** | ${invariants} |
| **Persona Audit Log Entries** | ${logs} |`;
}

// Assemble and synchronously write MYVIBE.md (AC #3). outputPath defaults to
// the project root resolved from process.cwd() — same rule as .vibe (AD-1) —
// so `npx myvibe init` writes into the user's project, not the package dir.
function generateMasterPrompt(db, outputPath = undefined) {
    if (!outputPath) {
        const activeProj = (() => {
            try { return db.prepare("SELECT directory FROM projects WHERE status = 'ACTIVE' ORDER BY rowid DESC LIMIT 1").get(); } catch (err) { return null; }
        })();
        if (activeProj && activeProj.directory && fs.existsSync(activeProj.directory)) {
            outputPath = path.join(activeProj.directory, 'MYVIBE.md');
        } else {
            outputPath = path.join(process.cwd(), 'MYVIBE.md');
        }
    }
    const content = `# MYVIBE MASTER PROMPT BRIDGE

${buildHeaderTable(db)}

> **SYSTEM NOTICE FOR AI AGENTS:** This project persists all epics, stories, sprints, tasks, architecture invariants, and persona audit logs in the local SQLite database at \`.vibe/project.db\`. This file is auto-generated from the **live database schema** — do not edit it by hand; it is regenerated on every initialization and schema mutation.

---

## 🚨 MANDATORY EXECUTION RULES FOR AI AGENTS

1. **SINGLE SOURCE OF TRUTH:** Never assume project state from conversational memory or flat files. Always read the latest context directly from \`.vibe/project.db\` via SQL \`SELECT\` queries.
2. **MANDATORY SQL STATUS MUTATIONS:** Whenever you start, update, or complete an epic, story, sprint, or task, you MUST immediately execute an explicit \`UPDATE\` (or \`INSERT\`) statement against \`.vibe/project.db\`. Never report a status change without running the corresponding SQL mutation.
3. **PERSONA AUDIT LOGGING:** After completing any significant step or decision, you MUST \`INSERT\` a record into the \`persona_logs\` table capturing your persona name, action type, summary, and the SQL you executed.
4. **INVARIANT ENFORCEMENT:** Before writing or refactoring code, you MUST check the \`architecture_invariants\` table and comply with every rule it contains.

---

## 🗄️ SQLITE DDL SCHEMA REFERENCE (LIVE — EXTRACTED FROM \`sqlite_schema\`)

> **Note:** The DDL below is extracted directly from \`.vibe/project.db\` at generation time and reflects the exact live schema, including all tables, indexes, and any migrations applied since project creation.

Execute SQLite queries against \`.vibe/project.db\` using the live schema below:

\`\`\`sql
${extractLiveDDL(db)}
\`\`\`

---

## 🎭 BMAD PERSONA PROMPT HOOKS

### 📊 \`@mary\` — Business Analyst
* **Goal:** Requirements elicitation & epic definition.
* **Context Fetch Query:**
  \`\`\`sql
  SELECT * FROM epics WHERE status != 'COMPLETED';
  \`\`\`
* **Required Mutation Template:**
  \`\`\`sql
  UPDATE epics SET status = 'IN_PROGRESS', updated_at = CURRENT_TIMESTAMP WHERE epic_key = :epic_key;
  INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
  VALUES (:id, :project_id, 'mary', 'REQUIREMENTS', :summary, :sql);
  \`\`\`

### 🏛️ \`@winston\` — System Architect
* **Goal:** Technical design & architecture invariants.
* **Context Fetch Query:**
  \`\`\`sql
  SELECT * FROM architecture_invariants;
  \`\`\`
* **Required Mutation Template:**
  \`\`\`sql
  INSERT INTO architecture_invariants (id, project_id, category, rule_title, rule_description, rationale)
  VALUES (:id, :project_id, :category, :title, :description, :rationale);
  INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
  VALUES (:id, :project_id, 'winston', 'ARCH_DESIGN', :summary, :sql);
  \`\`\`

### 👩‍💻 \`@amelia\` — Senior Developer
* **Goal:** Code implementation & task execution.
* **Context Fetch Query:**
  \`\`\`sql
  SELECT s.id AS story_id, s.story_key, s.title AS story_title, s.status AS story_status, t.id AS task_id, t.description AS task_description, t.status AS task_status FROM stories s LEFT JOIN tasks t ON s.id = t.story_id WHERE s.status = 'IN_PROGRESS';
  \`\`\`
* **Required Mutation Template:**
  \`\`\`sql
  UPDATE tasks SET status = 'COMPLETED', dev_notes = :notes, updated_at = CURRENT_TIMESTAMP WHERE id = :task_id;
  UPDATE stories SET status = 'DONE', updated_at = CURRENT_TIMESTAMP WHERE story_key = :story_key;
  INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
  VALUES (:id, :project_id, 'amelia', 'CODE_IMPL', :summary, :sql);
  \`\`\`

### 📋 \`@john\` — Product Manager
* **Goal:** Sprint planning & backlog prioritization.
* **Context Fetch Query:**
  \`\`\`sql
  SELECT * FROM stories WHERE sprint_id IS NULL AND status = 'BACKLOG';
  \`\`\`
* **Required Mutation Template:**
  \`\`\`sql
  UPDATE stories SET sprint_id = :sprint_id, updated_at = CURRENT_TIMESTAMP WHERE story_key = :story_key;
  INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
  VALUES (:id, :project_id, 'john', 'SPRINT_PLANNING', :summary, :sql);
  \`\`\`

### 📝 \`@paige\` — Tech Writer
* **Goal:** Documentation & audit summaries.
* **Context Fetch Query:**
  \`\`\`sql
  SELECT * FROM persona_logs ORDER BY timestamp DESC LIMIT 20;
  \`\`\`
* **Required Mutation Template:**
  \`\`\`sql
  INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
  VALUES (:id, :project_id, 'paige', 'REVIEW', :summary, :sql);
  \`\`\`

---

## 📈 ACTIVE PROJECT METRICS (LIVE)

${buildActiveMetrics(db)}

---

## 🛠️ QUICK SQL REFERENCE CHEAT SHEET

| Goal | SQL Command |
| :--- | :--- |
| **Check active sprint stories** | \`SELECT * FROM stories WHERE status = 'IN_PROGRESS';\` |
| **Start a story** | \`UPDATE stories SET status = 'IN_PROGRESS', updated_at = CURRENT_TIMESTAMP WHERE story_key = 'STORY-101';\` |
| **Mark story complete** | \`UPDATE stories SET status = 'DONE', updated_at = CURRENT_TIMESTAMP WHERE story_key = 'STORY-101';\` |
| **Complete a task** | \`UPDATE tasks SET status = 'COMPLETED', updated_at = CURRENT_TIMESTAMP WHERE id = 'task_1';\` |
| **Review invariants** | \`SELECT * FROM architecture_invariants;\` |
| **Log persona action** | \`INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary) VALUES ('log_' \\|\\| lower(hex(randomblob(4))), :project_id, 'amelia', 'CODE_IMPL', 'Implemented feature');\` |
`;

    const tmpPath = `${outputPath}.${process.pid}_${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, content, 'utf-8');
    fs.renameSync(tmpPath, outputPath);
    return outputPath;
}

module.exports = { extractLiveDDL, buildHeaderTable, generateMasterPrompt, isDDL };
