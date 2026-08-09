/**
 * Post-initialization seed verification (STORY-702).
 *
 * `myvibe init` writes a project scaffold into .vibe/project.db; this module
 * answers the separate question of whether that scaffold actually landed. It is
 * read-only and re-runnable, so the CLI, the REST initializer and any later
 * repair tooling can share one definition of "a correctly seeded project".
 *
 * The inventories below mirror the DDL in server/db.js#initDb on purpose: when
 * a table or index is added there and not here, the gap surfaces as a review
 * comment on this file rather than as a silently unverified schema.
 */

const REQUIRED_TABLES = [
    'projects',
    'sprints',
    'epics',
    'stories',
    'tasks',
    'architecture_invariants',
    'persona_logs',
    'skill_definitions',
    'prd_documents',
    'system_context',
    'headers',
    'workflow_configs',
    'workflow_runs',
];

const REQUIRED_INDEXES = [
    'idx_epics_project',
    'idx_stories_project',
    'idx_invariants_project',
    'idx_persona_logs_project',
    'idx_prd_docs_project',
    'idx_skill_defs',
    'idx_headers_project',
    'idx_workflow_runs_story',
    'uq_sys_context',
];

// `projects` is keyed by its own id; every other seeded table hangs off
// project_id. The audit row is additionally pinned to action_type = 'INIT' so a
// project that logged something unrelated cannot pass as initialized (AD-6).
const SEED_ROW_CHECKS = [
    { table: 'projects', column: 'id', min: 1 },
    { table: 'system_context', column: 'project_id', min: 1 },
    { table: 'sprints', column: 'project_id', min: 1 },
    { table: 'epics', column: 'project_id', min: 1 },
    { table: 'stories', column: 'project_id', min: 1 },
    { table: 'architecture_invariants', column: 'project_id', min: 1 },
    { table: 'headers', column: 'project_id', min: 1 },
    { table: 'persona_logs', column: 'project_id', min: 1, and: "action_type = 'INIT'" },
];

function check(category, name, ok, detail) {
    return { category, name, ok, detail };
}

/**
 * Verify that `projectId` is fully seeded in the given database handle.
 *
 * @param {import('better-sqlite3').Database} db open database handle
 * @param {string} projectId the project the init just created
 * @returns {{ok: boolean, checks: Array<{category: string, name: string, ok: boolean, detail: string}>, failures: Array<object>}}
 */
function verifyProjectSeed(db, projectId) {
    const checks = [];

    const presentTables = new Set(
        db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name),
    );
    for (const table of REQUIRED_TABLES) {
        const ok = presentTables.has(table);
        checks.push(check('tables', table, ok, ok ? 'present' : 'missing from sqlite_master'));
    }

    const presentIndexes = new Set(
        db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map(r => r.name),
    );
    for (const index of REQUIRED_INDEXES) {
        const ok = presentIndexes.has(index);
        checks.push(check('indexes', index, ok, ok ? 'present' : 'missing from sqlite_master'));
    }

    for (const spec of SEED_ROW_CHECKS) {
        const name = `seed rows: ${spec.table}`;
        // A missing table would make the count query throw, which would read as a
        // crashed verification rather than a failed one — report it as a failure.
        if (!presentTables.has(spec.table)) {
            checks.push(check('seed', name, false, `table '${spec.table}' does not exist`));
            continue;
        }
        const where = spec.and ? `${spec.column} = ? AND ${spec.and}` : `${spec.column} = ?`;
        const found = db.prepare(`SELECT COUNT(*) AS n FROM ${spec.table} WHERE ${where}`).get(projectId).n;
        checks.push(check('seed', name, found >= spec.min, `expected >= ${spec.min}, found ${found}`));
    }

    // A seed can satisfy every row count and still be broken if a foreign key
    // points at nothing — WAL databases created before `PRAGMA foreign_keys=ON`
    // can carry exactly that damage.
    const violations = db.pragma('foreign_key_check');
    checks.push(check(
        'integrity',
        'referential integrity',
        violations.length === 0,
        violations.length === 0 ? 'foreign_key_check clean' : `${violations.length} foreign key violation(s)`,
    ));

    const failures = checks.filter(c => !c.ok);
    return { ok: failures.length === 0, checks, failures };
}

const CATEGORY_LABELS = {
    tables: 'schema tables',
    indexes: 'indexes',
    seed: 'seed rows',
    integrity: 'referential integrity',
};

/**
 * Render a verification result for the CLI. Passing checks collapse to one line
 * per category (still naming every check, so the output states what was
 * actually asserted); failures are listed individually.
 *
 * @param {{ok: boolean, checks: Array<object>, failures: Array<object>}} result
 * @returns {string}
 */
function formatVerificationReport(result) {
    const lines = [];

    for (const [category, label] of Object.entries(CATEGORY_LABELS)) {
        const group = result.checks.filter(c => c.category === category);
        if (group.length === 0) continue;
        const passed = group.filter(c => c.ok);
        if (passed.length === group.length) {
            lines.push(`   ✔ ${label} (${passed.length}/${group.length}): ${group.map(c => c.name).join(', ')}`);
        } else {
            lines.push(`   ${label} (${passed.length}/${group.length} passed):`);
            for (const c of group) {
                lines.push(`      ${c.ok ? '✔' : '✘'} ${c.name} — ${c.detail}`);
            }
        }
    }

    if (result.ok) {
        lines.push(`✅ Verification passed — ${result.checks.length}/${result.checks.length} checks OK.`);
    } else {
        lines.push(`❌ Verification FAILED — ${result.failures.length} of ${result.checks.length} checks failed:`);
        for (const f of result.failures) {
            lines.push(`   • ${f.name} — ${f.detail}`);
        }
    }

    return lines.join('\n');
}

module.exports = {
    REQUIRED_TABLES,
    REQUIRED_INDEXES,
    SEED_ROW_CHECKS,
    verifyProjectSeed,
    formatVerificationReport,
};
