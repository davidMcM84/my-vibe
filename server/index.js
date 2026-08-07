const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const db = require('./db');
const { isDDL } = require('./prompt-generator');
const { triggerWorkflowRun, runnerEvents, cancelAllRuns, hasActiveRuns, TERMINAL_STATUSES } = require('./runner');
const { DEFAULT_AGENT, defaultModelFor, isKnownModel, resolveAgentId, resolveModelId, readRunnerAgent, readRunnerModel } = require('./model-catalog');
const { STATUS_IDS, DEFAULT_STATUS, normalizeStatus } = require('./story-statuses');
const { RUN_ACTIVITY_SQL } = require('./run-status');

const app = express();
const PORT = process.env.PORT || 3001;
process.env.MYVIBE_SERVER_PID = String(process.pid);

app.use(cors());
app.use(express.json());

// --- RESPONSE ENVELOPE & VALIDATION HELPERS (AD-2) ---
// Every entity route answers with the same shape, so clients never have to
// branch per endpoint: { ok: true, data } on success, { ok: false, error } otherwise.
const sendOk = (res, data, status = 200) => res.status(status).json({ ok: true, data });
const sendErr = (res, status, message) => res.status(status).json({ ok: false, error: message });

// Trimmed value, or null when the field is absent, blank, or not a string
function cleanText(value) {
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

// True when the caller supplied the key at all — lets PUT distinguish
// "leave this column alone" from "set it to something invalid"
function provided(body, key) {
    return !!body && Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined;
}

function projectExists(id) {
    return !!db.prepare('SELECT 1 FROM projects WHERE id = ?').get(id);
}

// Express turns a repeated query key (?limit=1&limit=2) into an array and, under
// the extended parser, a bracketed key (?limit[x]=1) into an object. Silently
// picking one of the values would quietly answer a different question than the
// one asked, so both are reported as client errors.
//
// The installed Express (5) defaults to the plain `querystring` parser, under
// which `?limit[]=1` arrives as a *separate key* — the literal `limit[]` —
// rather than as an array under `limit`. That form would otherwise slip past
// every check below and read as "the caller named no filter at all", turning a
// request that was trying to narrow an answer into the unscoped whole-table one.
// It is therefore matched by name and rejected the same way, which keeps the
// guard true of both parsers instead of only whichever one is installed.
//
// Returns { value } (null when absent or blank) or { error }.
function readQueryParam(query, key) {
    if (!query) return { value: null };
    const bracketed = Object.keys(query).find((name) => name !== key && name.replace(/\[[^\]]*\]$/, '') === key);
    if (bracketed) return { error: `Query parameter '${key}' must be a single string value` };
    if (!Object.prototype.hasOwnProperty.call(query, key)) return { value: null };
    const raw = query[key];
    if (Array.isArray(raw)) return { error: `Query parameter '${key}' may only be supplied once` };
    if (typeof raw !== 'string') return { error: `Query parameter '${key}' must be a single string value` };
    const trimmed = raw.trim();
    return { value: trimmed === '' ? null : trimmed };
}

// --- AD-6 PERSONA AUDIT TRAIL ------------------------------------------------
// The roster is a closed set: an audit trail is only useful if the acting
// persona is one of the names the rest of the system already knows about.
const STANDARD_PERSONAS = ['mary', 'winston', 'amelia', 'john', 'paige'];

// '@Mary', 'MARY' and 'mary' all name the same agent — store the bare lowercase
// form so filtering and grouping never have to care how the caller spelled it.
function normalizePersona(value, fallback = 'system') {
    if (typeof value !== 'string') return fallback;
    const name = value.replace(/^@+/, '').trim().toLowerCase();
    return name === '' ? fallback : name;
}

// A mutation request may name the persona acting on its behalf; anything outside
// the standard roster is not recorded verbatim but falls back to the endpoint's
// own default, so every audit row names an agent the system recognises.
function resolvePersona(body, fallback) {
    const requested = body && (provided(body, 'persona') ? body.persona : body.persona_name);
    const name = normalizePersona(requested, null);
    return name && STANDARD_PERSONAS.includes(name) ? name : normalizePersona(fallback);
}

// AD-6: entity creation and state mutation always leave a persona audit record
// behind. Callers must invoke this inside the same db.transaction() as the
// mutation itself so the two can never be committed independently.
function auditLog(projectId, persona, actionType, summary, sqlExecuted) {
    db.prepare(`
        INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
        VALUES (?, ?, ?, ?, ?, ?)
    `).run(
        'log_' + uuidv4(),
        projectId,
        normalizePersona(persona),
        String(actionType).toUpperCase(),
        String(summary),
        typeof sqlExecuted === 'string' ? sqlExecuted : null
    );
}

// The status vocabularies are part of the contract (AC #1, AC #4) — anything
// outside them is a client mistake, not a new workflow state, so reject it.
//
// The story vocabulary is NOT retyped here: it comes from
// shared/story-statuses.json, the same file the Kanban board builds its columns
// from, so the API can never accept a status no lane renders. The task
// vocabulary is a separate, unrelated set and stays a literal — its COMPLETED
// is a task state, not the story alias of DONE.
const STORY_STATUSES = STATUS_IDS;
const TASK_STATUSES = ['PENDING', 'IN_PROGRESS', 'COMPLETED'];

// Reads a status field off a request body against its allowed vocabulary.
// Returns { value } on success or { error } describing what was wrong.
//
// `normalize` folds the separator and alias spellings a caller may legitimately
// send (`ready-for-dev`, `COMPLETED`) onto the stored id before the membership
// check; a value that survives normalization and still misses the vocabulary is
// a client mistake and keeps answering 400. Vocabularies without a normalizer —
// tasks — fall back to the plain uppercase they have always used.
function readStatus(body, allowed, label, fallback, normalize) {
    if (!provided(body, 'status')) return { value: fallback };
    const status = cleanText(body.status);
    if (!status) return { error: `${label} status must be a non-empty string` };
    const resolved = typeof normalize === 'function' ? normalize(status) : status.toUpperCase();
    if (!resolved || !allowed.includes(resolved)) {
        return { error: `${label} status must be one of: ${allowed.join(', ')}` };
    }
    return { value: resolved };
}

// Single-quote escaping for the human-readable SQL echoed into persona_logs
const sqlSafe = (value) => String(value).replace(/'/g, "''");

// epic_key is globally UNIQUE, so a naive COUNT(*)+1 collides as soon as epics
// are deleted or seeded with non-numeric keys — derive from the highest EPIC-<n>
// actually in use and skip forward past any key already taken.
function nextEpicKey() {
    const rows = db.prepare('SELECT epic_key FROM epics').all();
    let max = 0;
    for (const row of rows) {
        const match = /^EPIC-(\d+)$/.exec(row.epic_key || '');
        if (match) max = Math.max(max, Number(match[1]));
    }
    const taken = db.prepare('SELECT 1 FROM epics WHERE epic_key = ?');
    let n = max + 1;
    while (taken.get(`EPIC-${n}`)) n++;
    return `EPIC-${n}`;
}

// story_key is the human-facing handle. COUNT(*)+1 reuses keys after a delete,
// so derive from the highest STORY-<n> in use (non-numeric keys minted by
// /api/projects/init are ignored) and skip past anything already taken.
function nextStoryKey() {
    const rows = db.prepare('SELECT story_key FROM stories').all();
    let max = 100;
    for (const row of rows) {
        const match = /^STORY-(\d+)$/.exec(row.story_key || '');
        if (match) max = Math.max(max, Number(match[1]));
    }
    const taken = db.prepare('SELECT 1 FROM stories WHERE story_key = ?');
    let n = max + 1;
    while (taken.get(`STORY-${n}`)) n++;
    return `STORY-${n}`;
}

// persona_logs.project_id is NOT NULL with an FK to projects, so audit writes
// must resolve a real owner. stories.project_id was added by a later migration
// and can be NULL on legacy rows — fall back to the parent epic in that case.
function storyProjectId(story) {
    if (story && story.project_id) return story.project_id;
    const epic = story ? db.prepare('SELECT project_id FROM epics WHERE id = ?').get(story.epic_id) : null;
    if (epic && epic.project_id) return epic.project_id;
    const fallback = db.prepare('SELECT id FROM projects ORDER BY created_at ASC LIMIT 1').get();
    return fallback ? fallback.id : 'proj_myvibe';
}

// --- 0. HEALTH CHECK ---
app.get('/api/health', (req, res) => {
    try {
        db.prepare('SELECT 1').get();
        res.json({ status: 'ok', port: Number(PORT), database: 'connected' });
    } catch (err) {
        res.status(500).json({ status: 'error', port: Number(PORT), database: 'disconnected', error: err.message });
    }
});

function formatProject(row) {
    if (!row || typeof row !== 'object') return row;
    return {
        ...row,
        directory: row.directory || process.cwd(),
    };
}

// --- 1. PROJECTS ---
app.get('/api/projects', (req, res) => {
    try {
        const projects = db.prepare('SELECT * FROM projects ORDER BY created_at DESC').all();
        sendOk(res, projects.map(formatProject));
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

app.post('/api/projects', (req, res) => {
    try {
        const body = req.body || {};
        const name = cleanText(body.name);
        if (!name) return sendErr(res, 400, 'Project name is required and must be a non-empty string');

        const vision = typeof body.vision === 'string' ? body.vision : null;
        const status = cleanText(body.status) || 'ACTIVE';
        const id = 'proj_' + uuidv4().slice(0, 8);
        const persona = resolvePersona(body, 'john');

        // Insert + audit as one unit so a failure can never leave a half-written record
        db.transaction(() => {
            db.prepare('INSERT INTO projects (id, name, vision, status) VALUES (?, ?, ?, ?)')
                .run(id, name, vision, status);
            const safeName = name.replace(/'/g, "''");
            auditLog(id, persona, 'PROJECT_MGMT', `Created project '${name}'`,
                `INSERT INTO projects (id, name) VALUES ('${id}', '${safeName}')`);
        })();

        const newProj = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
        sendOk(res, newProj, 201);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

// Full DB-Backed Project Initializer (CLI & UI)
app.post('/api/projects/init', (req, res) => {
    try {
        const body = req.body || {};
        // cleanText, not a bare truthiness check: a whitespace-only name passed
        // the old guard and scaffolded a project whose switcher entry rendered
        // blank. The sibling POST /api/projects has always rejected it.
        const name = cleanText(body.name);
        if (!name) return sendErr(res, 400, 'Project name is required and must be a non-empty string');
        const vision = typeof body.vision === 'string' && body.vision.trim() !== '' ? body.vision.trim() : null;

        const projId = 'proj_' + uuidv4().slice(0, 8);
        const sprintId = 'sprint_' + uuidv4().slice(0, 8);
        const epicId = 'epic_' + uuidv4().slice(0, 8);
        const storyId = 'story_' + uuidv4().slice(0, 8);
        // epic_key is globally UNIQUE — a fixed 'EPIC-1' collides with the seeded
        // default project, so derive a per-project key (same pattern as the CLI)
        const epicKey = 'EPIC-' + uuidv4().slice(0, 4).toUpperCase();
        const storyKey = 'STORY-' + uuidv4().slice(0, 4).toUpperCase();
        const persona = resolvePersona(body, 'john');

        // AD-6: the whole scaffold — project, context, sprint, epic, story and the
        // audit record for all of it — commits or rolls back as one unit, so a
        // failure part-way through can never leave a half-initialized project behind
        db.transaction(() => {
            // 1. Create Project
            db.prepare(`
                INSERT INTO projects (id, name, vision, status)
                VALUES (?, ?, ?, 'ACTIVE')
            `).run(projId, name, vision || `Project initialized for ${name}`);

            // 2. Seed System Context
            db.prepare(`
                INSERT INTO system_context (id, project_id, context_key, title, content_markdown)
                VALUES (?, ?, 'PROJECT_CONTEXT', 'Project Context & Rules', ?)
            `).run(
                'sys_' + uuidv4().slice(0, 8),
                projId,
                `# ${name}\n\nVision: ${vision || 'N/A'}\n\n- All state is managed deterministically via SQLite (.vibe/project.db)\n- Multi-tenant isolated queries by project_id`
            );

            // 3. Seed Sprint 1
            db.prepare(`
                INSERT INTO sprints (id, project_id, name, goal, start_date, end_date, status)
                VALUES (?, ?, 'Sprint 1: Initial Setup', ?, DATE('now'), DATE('now', '+14 days'), 'ACTIVE')
            `).run(sprintId, projId, `Bootstrap ${name} context & features`);

            // 4. Seed Starter Epic & Story in Database
            db.prepare(`
                INSERT INTO epics (id, project_id, epic_key, title, summary, priority, status)
                VALUES (?, ?, ?, 'Project Initialization & Foundation', 'Set up project database context and core architecture', 1, 'IN_PROGRESS')
            `).run(epicId, projId, epicKey);

            // The runner selection is supplied from the catalogue rather than
            // left to the column DEFAULT: a database created by an older build
            // still carries that build's default in its DDL, so an omitted
            // column here seeds a retired id the next boot's repair has to undo.
            db.prepare(`
                INSERT INTO stories (id, project_id, epic_id, sprint_id, story_key, title, user_story_text, acceptance_criteria, status, assigned_persona, assigned_agent, assigned_model)
                VALUES (?, ?, ?, ?, ?, 'Initial Setup & Architecture Validation', 'As a developer, I want the project structure seeded in SQLite so that BMAD agents can operate immediately', 'Database tables seeded and verified', 'IN_PROGRESS', 'john', ?, ?)
            `).run(storyId, projId, epicId, sprintId, storyKey, DEFAULT_AGENT, defaultModelFor(DEFAULT_AGENT));

            // 5. Audit Log
            auditLog(projId, persona, 'INIT',
                `Initialized new project '${name}' with full DB-backed BMAD setup`,
                `INSERT INTO projects (id, name, vision, status) VALUES ('${sqlSafe(projId)}', '${sqlSafe(name)}', '${sqlSafe(vision || `Project initialized for ${name}`)}', 'ACTIVE')`);
        })();

        // AD-3: new active project/sprint changes the bridge's header metadata & metrics
        db.regeneratePromptBridge(db);

        const createdProject = db.prepare('SELECT * FROM projects WHERE id = ?').get(projId);
        res.status(201).json({
            ok: true,
            project: createdProject,
            sprintId,
            epicId,
            storyId,
            message: `Successfully initialized ${name} with DB-backed BMAD setup!`
        });
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

// Registered after /api/projects/init so the literal route always wins over :id
app.get('/api/projects/:id', (req, res) => {
    try {
        const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
        if (!project) return sendErr(res, 404, 'Project not found');
        sendOk(res, project);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

app.put('/api/projects/:id', (req, res) => {
    try {
        const { id } = req.params;
        const body = req.body || {};
        const existing = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
        if (!existing) return sendErr(res, 404, 'Project not found');

        let name = existing.name;
        if (provided(body, 'name')) {
            name = cleanText(body.name);
            if (!name) return sendErr(res, 400, 'Project name must be a non-empty string');
        }
        let status = existing.status;
        if (provided(body, 'status')) {
            status = cleanText(body.status);
            if (!status) return sendErr(res, 400, 'Project status must be a non-empty string');
        }
        const vision = provided(body, 'vision')
            ? (typeof body.vision === 'string' ? body.vision : null)
            : existing.vision;
        const persona = resolvePersona(body, 'john');

        db.transaction(() => {
            db.prepare(`
                UPDATE projects SET name = ?, vision = ?, status = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(name, vision, status, id);
            const safeName = name.replace(/'/g, "''");
            const safeStatus = status.replace(/'/g, "''");
            auditLog(id, persona, 'PROJECT_MGMT', `Updated project '${name}' (status: ${status})`,
                `UPDATE projects SET name = '${safeName}', status = '${safeStatus}' WHERE id = '${id}'`);
        })();

        sendOk(res, db.prepare('SELECT * FROM projects WHERE id = ?').get(id));
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

// --- 2. SPRINTS ---
app.get('/api/sprints', (req, res) => {
    try {
        const rawProj = Array.isArray(req.query.project_id) ? req.query.project_id[0] : req.query.project_id;
        const projectId = cleanText(rawProj);
        const sprints = projectId
            ? db.prepare('SELECT * FROM sprints WHERE project_id = ? ORDER BY created_at DESC').all(projectId)
            : db.prepare('SELECT * FROM sprints ORDER BY created_at DESC').all();
        sendOk(res, sprints);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

app.get('/api/sprints/:id', (req, res) => {
    try {
        const sprint = db.prepare('SELECT * FROM sprints WHERE id = ?').get(req.params.id);
        if (!sprint) return sendErr(res, 404, 'Sprint not found');
        sendOk(res, sprint);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

app.post('/api/sprints', (req, res) => {
    try {
        const body = req.body || {};
        const project_id = cleanText(body.project_id);
        if (!project_id) return sendErr(res, 400, 'Sprint project_id is required and must be a non-empty string');

        const name = cleanText(body.name);
        if (!name) return sendErr(res, 400, 'Sprint name is required and must be a non-empty string');

        // Validate the FK ourselves so a bad reference is a 400, not a 500 constraint crash
        if (!projectExists(project_id)) return sendErr(res, 400, `Project '${project_id}' does not exist`);

        const goal = typeof body.goal === 'string' ? body.goal : null;
        const start_date = typeof body.start_date === 'string' ? body.start_date : null;
        const end_date = typeof body.end_date === 'string' ? body.end_date : null;
        const status = cleanText(body.status) || 'ACTIVE';
        const id = 'sprint_' + uuidv4().slice(0, 8);
        const persona = resolvePersona(body, 'john');

        db.transaction(() => {
            db.prepare(`
                INSERT INTO sprints (id, project_id, name, goal, start_date, end_date, status)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `).run(id, project_id, name, goal, start_date, end_date, status);
            const safeName = name.replace(/'/g, "''");
            auditLog(project_id, persona, 'SPRINT_PLANNING', `Created sprint '${name}'`,
                `INSERT INTO sprints (id, project_id, name) VALUES ('${id}', '${project_id}', '${safeName}')`);
        })();

        const newSprint = db.prepare('SELECT * FROM sprints WHERE id = ?').get(id);
        sendOk(res, newSprint, 201);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

app.put('/api/sprints/:id', (req, res) => {
    try {
        const { id } = req.params;
        const body = req.body || {};
        const existing = db.prepare('SELECT * FROM sprints WHERE id = ?').get(id);
        if (!existing) return sendErr(res, 404, 'Sprint not found');

        let name = existing.name;
        if (provided(body, 'name')) {
            name = cleanText(body.name);
            if (!name) return sendErr(res, 400, 'Sprint name must be a non-empty string');
        }
        let status = existing.status;
        if (provided(body, 'status')) {
            status = cleanText(body.status);
            if (!status) return sendErr(res, 400, 'Sprint status must be a non-empty string');
        }
        const textOrExisting = (key) => provided(body, key)
            ? (typeof body[key] === 'string' ? body[key] : null)
            : existing[key];
        const goal = textOrExisting('goal');
        const start_date = textOrExisting('start_date');
        const end_date = textOrExisting('end_date');
        const persona = resolvePersona(body, 'john');

        db.transaction(() => {
            // NOTE: the sprints table has no updated_at column (see server/db.js)
            db.prepare(`
                UPDATE sprints SET name = ?, goal = ?, start_date = ?, end_date = ?, status = ?
                WHERE id = ?
            `).run(name, goal, start_date, end_date, status, id);
            const safeName = name.replace(/'/g, "''");
            const safeStatus = status.replace(/'/g, "''");
            auditLog(existing.project_id, persona, 'SPRINT_PLANNING', `Updated sprint '${name}' (status: ${status})`,
                `UPDATE sprints SET name = '${safeName}', status = '${safeStatus}' WHERE id = '${id}'`);
        })();

        sendOk(res, db.prepare('SELECT * FROM sprints WHERE id = ?').get(id));
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

// --- 3. EPICS ---
app.get('/api/epics', (req, res) => {
    try {
        const rawProj = Array.isArray(req.query.project_id) ? req.query.project_id[0] : req.query.project_id;
        const projectId = cleanText(rawProj);
        const epics = projectId
            ? db.prepare('SELECT * FROM epics WHERE project_id = ? ORDER BY created_at ASC').all(projectId)
            : db.prepare('SELECT * FROM epics ORDER BY created_at ASC').all();
        sendOk(res, epics);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

// Epics are addressable by surrogate id or by their human-facing epic_key
app.get('/api/epics/:id', (req, res) => {
    try {
        const key = req.params.id;
        const epic = db.prepare('SELECT * FROM epics WHERE id = ? OR epic_key = ?').get(key, key);
        if (!epic) return sendErr(res, 404, 'Epic not found');
        sendOk(res, epic);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

app.post('/api/epics', (req, res) => {
    try {
        const body = req.body || {};
        const title = cleanText(body.title);
        if (!title) return sendErr(res, 400, 'Epic title is required and must be a non-empty string');

        const project_id = cleanText(body.project_id) || 'proj_myvibe';
        if (!projectExists(project_id)) return sendErr(res, 400, `Project '${project_id}' does not exist`);

        let priority = 2;
        if (provided(body, 'priority') && body.priority !== null) {
            if (!Number.isInteger(body.priority)) return sendErr(res, 400, 'Epic priority must be an integer');
            priority = body.priority;
        }
        const summary = typeof body.summary === 'string' ? body.summary : null;
        const status = cleanText(body.status) || 'BACKLOG';
        const id = 'epic_' + uuidv4().slice(0, 8);
        const persona = resolvePersona(body, 'mary');

        // Key allocation, insert and audit share one transaction so concurrent
        // creates can never hand out the same epic_key or orphan an audit row
        const epic_key = db.transaction(() => {
            const key = nextEpicKey();
            db.prepare(`
                INSERT INTO epics (id, project_id, epic_key, title, summary, priority, status)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `).run(id, project_id, key, title, summary, priority, status);
            const safeTitle = title.replace(/'/g, "''");
            auditLog(project_id, persona, 'REQUIREMENTS', `Created Epic ${key}: ${title}`,
                `INSERT INTO epics (id, epic_key, title) VALUES ('${id}', '${key}', '${safeTitle}')`);
            return key;
        })();

        const newEpic = db.prepare('SELECT * FROM epics WHERE id = ?').get(id);
        sendOk(res, newEpic, 201);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

app.put('/api/epics/:id', (req, res) => {
    try {
        const key = req.params.id;
        const body = req.body || {};
        const existing = db.prepare('SELECT * FROM epics WHERE id = ? OR epic_key = ?').get(key, key);
        if (!existing) return sendErr(res, 404, 'Epic not found');

        let title = existing.title;
        if (provided(body, 'title')) {
            title = cleanText(body.title);
            if (!title) return sendErr(res, 400, 'Epic title must be a non-empty string');
        }
        let status = existing.status;
        if (provided(body, 'status')) {
            status = cleanText(body.status);
            if (!status) return sendErr(res, 400, 'Epic status must be a non-empty string');
        }
        let priority = existing.priority;
        if (provided(body, 'priority')) {
            if (!Number.isInteger(body.priority)) return sendErr(res, 400, 'Epic priority must be an integer');
            priority = body.priority;
        }
        const summary = provided(body, 'summary')
            ? (typeof body.summary === 'string' ? body.summary : null)
            : existing.summary;
        const persona = resolvePersona(body, 'mary');

        db.transaction(() => {
            // epic_key is immutable — it is the stable human-facing handle
            db.prepare(`
                UPDATE epics SET title = ?, summary = ?, priority = ?, status = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(title, summary, priority, status, existing.id);
            const safeTitle = title.replace(/'/g, "''");
            const safeStatus = status.replace(/'/g, "''");
            auditLog(existing.project_id, persona, 'REQUIREMENTS',
                `Updated Epic ${existing.epic_key}: ${title} (status: ${status})`,
                `UPDATE epics SET title = '${safeTitle}', status = '${safeStatus}' WHERE id = '${existing.id}'`);
        })();

        sendOk(res, db.prepare('SELECT * FROM epics WHERE id = ?').get(existing.id));
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

// --- 4. STORIES ---
app.get('/api/stories', (req, res) => {
    try {
        // `?project_id=` scopes the board to one project, the same way
        // /api/sprints, /api/epics, /api/invariants and /api/persona-logs
        // already do; omitting it keeps answering the whole table.
        const project = readQueryParam(req.query, 'project_id');
        if (project.error) return sendErr(res, 400, project.error);

        // A story's owning project is its own project_id when set and its
        // parent epic's otherwise — stories.project_id arrived in a later
        // migration and is still NULL on rows written before it (see db.js).
        // COALESCE is the resolution storyProjectId() already uses for audit
        // writes, so the board and the audit trail can never disagree about
        // who owns a story. A story with neither is owned by no project and
        // is therefore excluded from every filtered answer rather than
        // leaking into all of them.
        const where = project.value ? 'WHERE COALESCE(s.project_id, e.project_id) = ?' : '';
        const params = project.value ? [project.value] : [];

        // LEFT JOIN so a story whose epic was removed still lists (with null
        // epic metadata) rather than silently vanishing from the board.
        // `epic_project_id` is projected so a client holding the response can
        // apply the identical COALESCE without re-reading the epics table, and
        // `epic_priority` so the Kanban card's priority pill has a P-level to
        // render without a second round trip per story, and `epic_status` so the
        // board can drop a closed epic's cards (STORY-706 AC #2) from the same
        // response. An orphan's epic columns are all null, and a null
        // `epic_status` reads as active, so orphans keep listing.
        // STORY-708: the board's run dot is projected here rather than fetched
        // per card. `ra` is one windowed pass over workflow_runs (see
        // RUN_ACTIVITY_SQL) carrying the newest run *and* how many of the
        // story's runs are still live, so the first paint of the Kanban board
        // already knows which cards have an agent on them. LEFT JOIN because a
        // story that has never run must still list — it arrives with a null
        // status, and COALESCE turns the absent count into the 0 the dot reads
        // as "no dot at all" rather than a null the client has to defend
        // against.
        const stories = db.prepare(`
            SELECT s.*, e.epic_key, e.title as epic_title, e.project_id as epic_project_id,
                   e.priority as epic_priority, e.status as epic_status,
                   ra.latest_run_id, ra.latest_run_status, ra.latest_run_workflow, ra.latest_run_at,
                   COALESCE(ra.active_run_count, 0) AS active_run_count
            FROM stories s
            LEFT JOIN epics e ON s.epic_id = e.id
            LEFT JOIN (${RUN_ACTIVITY_SQL}) ra ON ra.story_id = s.id
            ${where}
            ORDER BY s.created_at ASC
        `).all(...params);
        sendOk(res, stories);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

app.post('/api/stories', (req, res) => {
    try {
        const body = req.body || {};

        const epic_id = cleanText(body.epic_id);
        if (!epic_id) return sendErr(res, 400, 'Story epic_id is required and must be a non-empty string');

        const title = cleanText(body.title);
        if (!title) return sendErr(res, 400, 'Story title is required and must be a non-empty string');

        const user_story_text = cleanText(body.user_story_text);
        if (!user_story_text) return sendErr(res, 400, 'Story user_story_text is required and must be a non-empty string');

        const acceptance_criteria = cleanText(body.acceptance_criteria);
        if (!acceptance_criteria) return sendErr(res, 400, 'Story acceptance_criteria is required and must be a non-empty string');

        let assigned_persona = 'amelia';
        if (provided(body, 'assigned_persona')) {
            assigned_persona = cleanText(body.assigned_persona);
            if (!assigned_persona) return sendErr(res, 400, 'Story assigned_persona must be a non-empty string');
        }

        const statusResult = readStatus(body, STORY_STATUSES, 'Story', DEFAULT_STATUS, normalizeStatus);
        if (statusResult.error) return sendErr(res, 400, statusResult.error);
        const status = statusResult.value;

        let requested_sprint_id = null;
        let has_explicit_sprint = false;
        if (provided(body, 'sprint_id')) {
            has_explicit_sprint = true;
            if (body.sprint_id !== null) {
                requested_sprint_id = cleanText(body.sprint_id);
                if (!requested_sprint_id) return sendErr(res, 400, 'Story sprint_id must be a non-empty string when provided');
            }
        }

        const id = 'story_' + uuidv4().slice(0, 8);
        // assigned_persona names who owns the story; the acting persona is whoever
        // authored it, which defaults to the requirements analyst
        const persona = resolvePersona(body, 'mary');

        // All checks, ID generation, insert and audit log share one transaction block
        const newStory = db.transaction(() => {
            const epic = db.prepare('SELECT * FROM epics WHERE id = ?').get(epic_id);
            if (!epic) throw { status: 400, message: `Epic '${epic_id}' does not exist` };

            let sprint_id = null;
            if (has_explicit_sprint) {
                if (requested_sprint_id) {
                    const sprint = db.prepare('SELECT * FROM sprints WHERE id = ?').get(requested_sprint_id);
                    if (!sprint || sprint.project_id !== epic.project_id) {
                        throw { status: 400, message: `Sprint '${requested_sprint_id}' does not exist in project '${epic.project_id}'` };
                    }
                    sprint_id = requested_sprint_id;
                }
            } else {
                const active = db.prepare(`
                    SELECT id FROM sprints WHERE project_id = ? AND status = 'ACTIVE'
                    ORDER BY created_at DESC LIMIT 1
                `).get(epic.project_id);
                sprint_id = active ? active.id : null;
            }

            const story_key = nextStoryKey();
            // Both runner columns are written explicitly. Leaving them to the
            // column DEFAULT looked equivalent and is not: the DDL default was
            // frozen when the database was created, so on any project older than
            // the current catalogue a new story is born holding a retired model
            // id — accepted by the row, rejected by the CLI, and reconciled only
            // by the next boot's repairRunnerSelections. In between, the row and
            // the drawer disagree about what would be spawned.
            db.prepare(`
                INSERT INTO stories (id, project_id, epic_id, sprint_id, story_key, title, user_story_text, acceptance_criteria, status, assigned_persona, assigned_agent, assigned_model)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(id, epic.project_id, epic_id, sprint_id, story_key, title, user_story_text, acceptance_criteria, status, assigned_persona, DEFAULT_AGENT, defaultModelFor(DEFAULT_AGENT));

            auditLog(epic.project_id, persona, 'REQUIREMENTS', `Created User Story ${story_key}: ${title}`,
                `INSERT INTO stories (id, project_id, epic_id, sprint_id, story_key, title, user_story_text, acceptance_criteria, status, assigned_persona, assigned_agent, assigned_model) VALUES ('${sqlSafe(id)}', '${sqlSafe(epic.project_id)}', '${sqlSafe(epic_id)}', ${sprint_id ? `'${sqlSafe(sprint_id)}'` : 'NULL'}, '${sqlSafe(story_key)}', '${sqlSafe(title)}', '${sqlSafe(user_story_text)}', '${sqlSafe(acceptance_criteria)}', '${sqlSafe(status)}', '${sqlSafe(assigned_persona)}', '${sqlSafe(DEFAULT_AGENT)}', '${sqlSafe(defaultModelFor(DEFAULT_AGENT))}')`);

            return db.prepare('SELECT * FROM stories WHERE id = ?').get(id);
        })();

        sendOk(res, newStory, 201);
    } catch (err) {
        if (err && err.status) return sendErr(res, err.status, err.message);
        sendErr(res, 500, err.message);
    }
});

app.put('/api/stories/:id', (req, res) => {
    try {
        const { id } = req.params;
        const body = req.body || {};

        let previousStatus = null;
        const updatedStory = db.transaction(() => {
            const existing = db.prepare('SELECT * FROM stories WHERE id = ?').get(id);
            if (!existing) throw { status: 404, message: 'Story not found' };
            previousStatus = existing.status;

            const statusResult = readStatus(body, STORY_STATUSES, 'Story', existing.status, normalizeStatus);
            if (statusResult.error) throw { status: 400, message: statusResult.error };
            const status = statusResult.value;

            // The agent CLI is spawned with whatever sits in these two columns, so
            // a retired model id would be persisted here and faithfully executed
            // until someone read the failing run's log. Both fields are checked
            // against the catalogue at this boundary; an omitted field keeps the
            // stored value, which is why the readers take the existing row as the
            // fallback rather than a literal default.
            //
            // The agent is resolved first because the model is validated against
            // *it*, not against the union of every agent's models: storing a pair
            // no single agent can run is what made the drawer show one model while
            // the auto-trigger spawned another.
            const agentResult = readRunnerAgent(body, 'assigned_agent', existing.assigned_agent || DEFAULT_AGENT);
            if (agentResult.error) throw { status: 400, message: agentResult.error };
            const assignedAgent = agentResult.value;

            // The fallback is validated too, not just the supplied value. A stored
            // model is carried across only when the resolved agent can actually run
            // it — which keeps a deliberate non-default choice intact when the agent
            // is unchanged, and drops the previous agent's model when it is not.
            // Testing `provided(assigned_agent)` instead would reset the model
            // whenever a client re-sent the agent it already had.
            const modelFallback = isKnownModel(existing.assigned_model, assignedAgent)
                ? existing.assigned_model
                : defaultModelFor(assignedAgent);
            const modelResult = readRunnerModel(body, 'assigned_model', modelFallback, assignedAgent);
            if (modelResult.error) throw { status: 400, message: modelResult.error };

            const fields = {
                assigned_persona: existing.assigned_persona,
                title: existing.title,
                user_story_text: existing.user_story_text,
                acceptance_criteria: existing.acceptance_criteria,
                assigned_agent: assignedAgent,
                assigned_model: modelResult.value,
            };
            for (const key of ['assigned_persona', 'title', 'user_story_text', 'acceptance_criteria']) {
                if (!provided(body, key)) continue;
                const value = cleanText(body[key]);
                if (!value) throw { status: 400, message: `Story ${key} must be a non-empty string` };
                fields[key] = value;
            }

            const projectId = storyProjectId(existing);
            const persona = resolvePersona(body, fields.assigned_persona || 'amelia');

            db.prepare(`
                UPDATE stories
                SET status = ?, assigned_persona = ?, title = ?, user_story_text = ?, acceptance_criteria = ?, assigned_agent = ?, assigned_model = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(status, fields.assigned_persona, fields.title, fields.user_story_text, fields.acceptance_criteria, fields.assigned_agent, fields.assigned_model, id);

            const changes = [];
            if (status !== existing.status) changes.push(`status to '${status}'`);
            if (fields.title !== existing.title) changes.push(`title to '${fields.title}'`);
            if (fields.assigned_persona !== existing.assigned_persona) changes.push(`persona to '${fields.assigned_persona}'`);
            const summaryStr = changes.length > 0 ? changes.join(', ') : 'details';

            auditLog(projectId, persona, 'CODE_IMPL',
                `Updated ${existing.story_key} ${summaryStr}`,
                `UPDATE stories SET status = '${sqlSafe(status)}', assigned_persona = '${sqlSafe(fields.assigned_persona)}', title = '${sqlSafe(fields.title)}', user_story_text = '${sqlSafe(fields.user_story_text)}', acceptance_criteria = '${sqlSafe(fields.acceptance_criteria)}', updated_at = CURRENT_TIMESTAMP WHERE id = '${sqlSafe(id)}'`);

            return db.prepare('SELECT * FROM stories WHERE id = ?').get(id);
        })();

        // Check if status changed and if automated workflow trigger is configured.
        //
        // `previousStatus` is the RAW stored column while `updatedStory.status` is
        // normalized, so comparing them directly asks "did the spelling change?"
        // when the question is "did the lane change?". Seeded invariant inv_2
        // tells agents to write status changes with SQL UPDATE, and /api/sql and
        // vibe_execute_sql both honour that — so a row can hold `in progress`
        // between boots. A client then re-saving `{status:'in progress'}` changed
        // nothing, but the raw comparison sees `'in progress' !== 'IN_PROGRESS'`
        // and spawns an unattended bmad-dev-story run.
        //
        // normalizeStatus, not resolveStatus: an unresolvable previous value must
        // still count as a change (null !== 'BACKLOG'), because moving a `WEIRD`
        // row to Backlog genuinely is a lane change.
        if (normalizeStatus(previousStatus) !== updatedStory.status) {
            const projectId = storyProjectId(updatedStory);
            const cfg = db.prepare('SELECT * FROM workflow_configs WHERE project_id = ? AND stage = ? AND auto_trigger = 1').get(projectId, updatedStory.status);
            if (cfg) {
                // The story's own selection wins, but agent and model travel
                // together: taking the agent from the story and the model from the
                // stage config would pair two rows that were never validated
                // against each other.
                //
                // Both are read through the catalogue rather than spawned raw,
                // exactly as the card badge reads them (src/runner-catalog.js).
                // The mutation above only validates fields the request actually
                // carried — a lane move sends `{status}` alone, so `readRunnerAgent`
                // hands back the stored value untouched — and seeded invariant
                // inv_2 tells agents to change state with SQL UPDATE, which /api/sql
                // and vibe_execute_sql both honour without passing through here at
                // all. Until the next boot repair folds it, the column can hold an
                // id the board never offered; spawning it launched a run that could
                // only fail with RUNNER_UNKNOWN_AGENT, under a name the card was
                // simultaneously drawing as `antigravity`.
                const runnerAgent = resolveAgentId(updatedStory.assigned_agent || cfg.runner_agent);
                const storedModel = updatedStory.assigned_agent ? updatedStory.assigned_model : cfg.runner_model;
                const runnerModel = resolveModelId(storedModel, runnerAgent);
                triggerWorkflowRun({
                    projectId,
                    storyId: updatedStory.id,
                    workflowName: cfg.workflow_name,
                    runnerAgent,
                    runnerModel,
                }).catch((e) => console.error('Failed auto-trigger workflow run:', e.message));
            }
        }

        sendOk(res, updatedStory);
    } catch (err) {
        if (err && err.status) return sendErr(res, err.status, err.message);
        sendErr(res, 500, err.message);
    }
});

// --- WORKFLOW CONFIGS & EXECUTION RUNS ENDPOINTS ---
app.get('/api/workflow-configs', (req, res) => {
    try {
        const rawProj = Array.isArray(req.query.project_id) ? req.query.project_id[0] : req.query.project_id;
        const projectId = cleanText(rawProj) || 'proj_myvibe';
        const configs = db.prepare('SELECT * FROM workflow_configs WHERE project_id = ?').all(projectId);
        sendOk(res, configs);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

app.put('/api/workflow-configs', (req, res) => {
    try {
        const body = req.body || {};
        const projectId = cleanText(body.project_id) || 'proj_myvibe';
        const stage = cleanText(body.stage);
        const workflow_name = cleanText(body.workflow_name);
        const auto_trigger = body.auto_trigger === false || body.auto_trigger === 0 ? 0 : 1;

        if (!stage || !workflow_name) {
            return sendErr(res, 400, 'stage and workflow_name are required non-empty strings');
        }

        // A stage is looked up by exact match against `stories.status` when the
        // auto-trigger fires, so it has to be stored in the very same spelling
        // the status vocabulary canonicalises to: `ready-for-dev` and
        // `READY_FOR_DEV` must not become two rows racing for one lane. A stage
        // outside the vocabulary is still allowed — the table is not restricted
        // to lifecycle columns — and keeps the plain uppercase form it has
        // always been stored in.
        const canonicalStage = normalizeStatus(stage) || stage.toUpperCase();

        // A stage config is what the auto-trigger spawns unattended, so an agent
        // or model the catalogue does not know is rejected before the upsert
        // rather than discovered later in a failed run's log. Omitting either
        // field still yields the documented defaults.
        const agentResult = readRunnerAgent(body, 'runner_agent', DEFAULT_AGENT);
        if (agentResult.error) return sendErr(res, 400, agentResult.error);
        const runner_agent = agentResult.value;

        // Narrowed to the agent this same request resolved, so a stage config can
        // never pair an agent with a model belonging to a different family.
        const modelResult = readRunnerModel(body, 'runner_model', defaultModelFor(runner_agent), runner_agent);
        if (modelResult.error) return sendErr(res, 400, modelResult.error);
        const runner_model = modelResult.value;

        const id = 'cfg_' + uuidv4().slice(0, 8);
        db.prepare(`
            INSERT INTO workflow_configs (id, project_id, stage, workflow_name, runner_agent, runner_model, auto_trigger)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(project_id, stage) DO UPDATE SET
                workflow_name = excluded.workflow_name,
                runner_agent = excluded.runner_agent,
                runner_model = excluded.runner_model,
                auto_trigger = excluded.auto_trigger,
                updated_at = CURRENT_TIMESTAMP
        `).run(id, projectId, canonicalStage, workflow_name, runner_agent, runner_model, auto_trigger);

        const updated = db.prepare('SELECT * FROM workflow_configs WHERE project_id = ? AND stage = ?').get(projectId, canonicalStage);
        sendOk(res, updated);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

app.post('/api/stories/:id/run-workflow', async (req, res) => {
    try {
        const { id } = req.params;
        const body = req.body || {};
        const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(id);
        if (!story) return sendErr(res, 404, 'Story not found');

        const workflowName = cleanText(body.workflow_name) || 'bmad-dev-story';

        // The agent is NOT checked against the catalogue here: any agent can be
        // registered in the field through MYVIBE_RUNNER_<AGENT>_COMMAND, and this
        // route is the one place a run is launched explicitly rather than by
        // configuration, so an env-registered runner must stay launchable. The
        // model is checked against that effective agent — a catalogued agent is
        // narrowed to its own list, an env-registered one to the union, since
        // nothing here knows which models its binary accepts.
        // Same rule as the story PUT: the fallback is only usable if the effective
        // agent can run it. Naming an agent in the body without a model would
        // otherwise pair that agent with whatever the story last stored — and this
        // is the route that actually spawns the process.
        const runnerAgent = cleanText(body.runner_agent) || story.assigned_agent || DEFAULT_AGENT;
        const modelFallback = isKnownModel(story.assigned_model, runnerAgent)
            ? story.assigned_model
            : defaultModelFor(runnerAgent);
        const modelResult = readRunnerModel(body, 'runner_model', modelFallback, runnerAgent);
        if (modelResult.error) return sendErr(res, 400, modelResult.error);
        const runnerModel = modelResult.value;
        const projectId = storyProjectId(story);

        const run = await triggerWorkflowRun({
            projectId,
            storyId: id,
            workflowName,
            runnerAgent,
            runnerModel,
        });

        sendOk(res, run, 201);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

app.get('/api/stories/:id/workflow-runs', (req, res) => {
    try {
        const { id } = req.params;
        const runs = db.prepare('SELECT * FROM workflow_runs WHERE story_id = ? ORDER BY created_at DESC LIMIT 20').all(id);
        sendOk(res, runs);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

// STORY-708: every story's background-run state in one read.
//
// The drawer's /api/stories/:id/workflow-runs answers for one story and carries
// whole run rows including their logs; the board needs the opposite — five
// columns for every card, cheap enough to poll while an agent works. The same
// projection GET /api/stories paints the first frame with, without the story
// payload, so the poll costs a fraction of a board refresh.
//
// Rows are only returned for stories that have actually run: a story with no
// runs is absent rather than a null row, which is what lets the client treat
// "not in this answer" as "no dot" without a second list to diff against.
app.get('/api/story-run-activity', (req, res) => {
    try {
        // Scoped the same way /api/stories is, through the same COALESCE, so
        // the poll and the board can never disagree about which project a story
        // belongs to. An unscoped read still answers the whole table.
        const project = readQueryParam(req.query, 'project_id');
        if (project.error) return sendErr(res, 400, project.error);

        const activity = project.value
            ? db.prepare(`
                SELECT ra.* FROM (${RUN_ACTIVITY_SQL}) ra
                JOIN stories s ON s.id = ra.story_id
                LEFT JOIN epics e ON s.epic_id = e.id
                WHERE COALESCE(s.project_id, e.project_id) = ?
            `).all(project.value)
            : db.prepare(`SELECT ra.* FROM (${RUN_ACTIVITY_SQL}) ra`).all();

        sendOk(res, activity);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

// STORY-302: a single run, for clients that poll or need to re-sync after the
// stream drops. Same envelope as every other entity route.
app.get('/api/workflow-runs/:id', (req, res) => {
    try {
        const run = db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(req.params.id);
        if (!run) return sendErr(res, 404, 'Workflow run not found');
        sendOk(res, run);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

// STORY-302 (AC #2): live agent output over Server-Sent Events.
//
// Event sequence: one `snapshot` carrying the run row and everything logged so
// far, then a `log` per chunk the agent emits, then a single `status` when the
// run finishes — at which point the server ends the response. A client that
// connects after the run is already over still gets snapshot + status, so the
// same code path serves live and historical runs.
//
// Subscribing before reading the snapshot would risk delivering a chunk ahead
// of the snapshot it belongs to; subscribing after would risk losing one in the
// gap. Listeners are therefore attached first and buffered until the snapshot
// has gone out.
app.get('/api/workflow-runs/:id/stream', (req, res) => {
    const { id } = req.params;

    let exists;
    try {
        exists = db.prepare('SELECT 1 FROM workflow_runs WHERE id = ?').get(id);
    } catch (err) {
        return sendErr(res, 500, err.message);
    }
    if (!exists) return sendErr(res, 404, 'Workflow run not found');

    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        // Tells any reverse proxy in front of us not to buffer the stream
        'X-Accel-Buffering': 'no',
    });
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    let ready = false;
    let closed = false;
    let statusSent = false;
    const pending = [];

    function write(event, data) {
        if (closed) return;
        if (event === 'status') statusSent = true;
        // JSON on a single data: line, so a chunk containing newlines can never
        // be mistaken for an event boundary
        try {
            res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        } catch (e) {
            teardown();
        }
    }

    function push(event, data) {
        if (ready) write(event, data);
        else pending.push([event, data]);
    }

    const onLog = (e) => {
        if (e.runId === id) push('log', { runId: id, chunk: e.chunk });
    };
    const onStatus = (e) => {
        if (e.runId !== id) return;
        push('status', { runId: id, status: e.status, run: e.run });
        if (ready) teardown();
    };

    function teardown() {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        runnerEvents.off('log', onLog);
        runnerEvents.off('status', onStatus);
        try { res.end(); } catch (e) { /* client stream already closed */ }
    }

    // Keeps intermediaries from reaping an idle connection during a long run
    const heartbeat = setInterval(() => {
        if (!closed) {
            try { res.write(': ping\n\n'); } catch (e) { teardown(); }
        }
    }, 15000);
    heartbeat.unref();

    req.on('close', teardown);
    req.on('error', teardown);

    runnerEvents.on('log', onLog);
    runnerEvents.on('status', onStatus);

    const run = db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(id);
    write('snapshot', run);
    ready = true;
    for (const [event, data] of pending) write(event, data);
    pending.length = 0;

    // Already finished — either before we subscribed, or while we were flushing
    if (!statusSent && run && TERMINAL_STATUSES.includes(run.status)) {
        write('status', { runId: id, status: run.status, run });
    }
    if (statusSent) teardown();
});

// --- 5. TASKS ---
app.get('/api/stories/:storyId/tasks', (req, res) => {
    try {
        const tasks = db.prepare('SELECT * FROM tasks WHERE story_id = ? ORDER BY task_order ASC')
            .all(req.params.storyId);
        sendOk(res, tasks);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

app.post('/api/tasks', (req, res) => {
    try {
        const body = req.body || {};

        const story_id = cleanText(body.story_id);
        if (!story_id) return sendErr(res, 400, 'Task story_id is required and must be a non-empty string');

        const description = cleanText(body.description);
        if (!description) return sendErr(res, 400, 'Task description is required and must be a non-empty string');

        const statusResult = readStatus(body, TASK_STATUSES, 'Task', 'PENDING');
        if (statusResult.error) return sendErr(res, 400, statusResult.error);
        const status = statusResult.value;

        let dev_notes = '';
        if (provided(body, 'dev_notes')) {
            if (body.dev_notes === null) {
                dev_notes = '';
            } else if (typeof body.dev_notes === 'string') {
                dev_notes = body.dev_notes;
            } else {
                return sendErr(res, 400, 'Task dev_notes must be a string when provided');
            }
        }

        const id = 'task_' + uuidv4().slice(0, 8);
        const persona = resolvePersona(body, 'amelia');

        const newTask = db.transaction(() => {
            const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(story_id);
            if (!story) throw { status: 400, message: `Story '${story_id}' does not exist` };

            const projectId = storyProjectId(story);

            const highest = db.prepare('SELECT MAX(task_order) as max FROM tasks WHERE story_id = ?').get(story_id);
            const task_order = (highest && highest.max ? highest.max : 0) + 1;

            db.prepare(`
                INSERT INTO tasks (id, story_id, task_order, description, status, dev_notes)
                VALUES (?, ?, ?, ?, ?, ?)
            `).run(id, story_id, task_order, description, status, dev_notes);

            auditLog(projectId, persona, 'CODE_IMPL',
                `Created task ${id} on ${story.story_key}: ${description}`,
                `INSERT INTO tasks (id, story_id, task_order, description, status, dev_notes) VALUES ('${sqlSafe(id)}', '${sqlSafe(story_id)}', ${task_order}, '${sqlSafe(description)}', '${sqlSafe(status)}', '${sqlSafe(dev_notes)}')`);

            return db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
        })();

        sendOk(res, newTask, 201);
    } catch (err) {
        if (err && err.status) return sendErr(res, err.status, err.message);
        sendErr(res, 500, err.message);
    }
});

app.put('/api/tasks/:id', (req, res) => {
    try {
        const { id } = req.params;
        const body = req.body || {};

        const updatedTask = db.transaction(() => {
            const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
            if (!existing) throw { status: 404, message: 'Task not found' };

            const statusResult = readStatus(body, TASK_STATUSES, 'Task', existing.status);
            if (statusResult.error) throw { status: 400, message: statusResult.error };
            const status = statusResult.value;

            let description = existing.description;
            if (provided(body, 'description')) {
                description = cleanText(body.description);
                if (!description) throw { status: 400, message: 'Task description must be a non-empty string' };
            }

            let dev_notes = existing.dev_notes;
            if (provided(body, 'dev_notes')) {
                if (body.dev_notes === null) {
                    dev_notes = '';
                } else if (typeof body.dev_notes === 'string') {
                    dev_notes = body.dev_notes;
                } else {
                    throw { status: 400, message: 'Task dev_notes must be a string when provided' };
                }
            }

            const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(existing.story_id);
            const projectId = storyProjectId(story);
            const persona = resolvePersona(body, 'amelia');

            db.prepare(`
                UPDATE tasks SET description = ?, status = ?, dev_notes = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(description, status, dev_notes, id);

            const changes = [];
            if (status !== existing.status) changes.push(`status to '${status}'`);
            if (description !== existing.description) changes.push(`description`);
            if (dev_notes !== existing.dev_notes) changes.push(`dev_notes`);
            const summaryStr = changes.length > 0 ? changes.join(', ') : 'details';

            auditLog(projectId, persona, 'CODE_IMPL',
                `Updated task ${id} ${summaryStr}`,
                `UPDATE tasks SET description = '${sqlSafe(description)}', status = '${sqlSafe(status)}', dev_notes = '${sqlSafe(dev_notes)}', updated_at = CURRENT_TIMESTAMP WHERE id = '${sqlSafe(id)}'`);

            return db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
        })();

        sendOk(res, updatedTask);
    } catch (err) {
        if (err && err.status) return sendErr(res, err.status, err.message);
        sendErr(res, 500, err.message);
    }
});

// --- 6. ARCHITECTURE INVARIANTS ---
app.get('/api/invariants', (req, res) => {
    try {
        const rawProj = Array.isArray(req.query.project_id) ? req.query.project_id[0] : req.query.project_id;
        const projectId = cleanText(rawProj);
        const invariants = projectId
            ? db.prepare('SELECT * FROM architecture_invariants WHERE project_id = ? ORDER BY created_at DESC').all(projectId)
            : db.prepare('SELECT * FROM architecture_invariants ORDER BY created_at DESC').all();
        sendOk(res, invariants);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

app.post('/api/invariants', (req, res) => {
    try {
        const body = req.body || {};

        // rule_title and rule_description are NOT NULL in the schema — validate
        // them here so a missing field is a 400, not a 500 constraint crash
        const rule_title = cleanText(body.rule_title);
        if (!rule_title) return sendErr(res, 400, 'Invariant rule_title is required and must be a non-empty string');

        const rule_description = cleanText(body.rule_description);
        if (!rule_description) return sendErr(res, 400, 'Invariant rule_description is required and must be a non-empty string');

        const project_id = cleanText(body.project_id) || 'proj_myvibe';
        if (!projectExists(project_id)) return sendErr(res, 400, `Project '${project_id}' does not exist`);

        const category = cleanText(body.category) || 'GENERAL';
        const rationale = cleanText(body.rationale) || (typeof body.rationale === 'string' ? body.rationale.trim() : '');
        const id = 'inv_' + uuidv4().slice(0, 8);
        const persona = resolvePersona(body, 'winston');

        // Insert + audit as one unit so a failure can never leave a half-written record
        db.transaction(() => {
            db.prepare(`
                INSERT INTO architecture_invariants (id, project_id, category, rule_title, rule_description, rationale)
                VALUES (?, ?, ?, ?, ?, ?)
            `).run(id, project_id, category, rule_title, rule_description, rationale);

            auditLog(project_id, persona, 'ARCH_DESIGN', `Added invariant rule: ${rule_title}`,
                `INSERT INTO architecture_invariants (id, project_id, category, rule_title, rule_description, rationale) VALUES ('${sqlSafe(id)}', '${sqlSafe(project_id)}', '${sqlSafe(category)}', '${sqlSafe(rule_title)}', '${sqlSafe(rule_description)}', '${sqlSafe(rationale)}')`);
        })();

        const newInv = db.prepare('SELECT * FROM architecture_invariants WHERE id = ?').get(id);
        sendOk(res, newInv, 201);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

// --- 7. PERSONA LOGS ---
// The activity stream is a live feed, so it always answers a bounded page.
const PERSONA_LOG_PAGE_SIZE = 50;
// A caller may ask for a bigger page, but not for the whole table — an
// unbounded fetch would blow past the < 20ms budget as the trail grows (NFR-2).
const PERSONA_LOG_MAX_LIMIT = 500;

// Optional filters, each matched case-insensitively against its column. The
// persona filter is normalized the same way audit writes are, so '@Mary',
// 'MARY' and 'mary' all select the same agent's trail.
const PERSONA_LOG_FILTERS = [
    { key: 'project_id', column: 'project_id', normalize: (v) => v },
    { key: 'persona_name', column: 'LOWER(persona_name)', normalize: (v) => normalizePersona(v, v.toLowerCase()) },
    { key: 'action_type', column: 'UPPER(action_type)', normalize: (v) => v.toUpperCase() },
];

app.get('/api/persona-logs', (req, res) => {
    try {
        const conditions = [];
        const params = [];
        for (const filter of PERSONA_LOG_FILTERS) {
            const parsed = readQueryParam(req.query, filter.key);
            if (parsed.error) return sendErr(res, 400, parsed.error);
            if (parsed.value === null) continue;
            conditions.push(`${filter.column} = ?`);
            params.push(filter.normalize(parsed.value));
        }

        // limit carries a value rather than selecting rows, so supplying it
        // blank is a client mistake rather than "no filter"
        let limit = PERSONA_LOG_PAGE_SIZE;
        const rawLimit = readQueryParam(req.query, 'limit');
        if (rawLimit.error) return sendErr(res, 400, rawLimit.error);
        if (Object.prototype.hasOwnProperty.call(req.query, 'limit')) {
            if (rawLimit.value === null || !/^\d+$/.test(rawLimit.value) || Number(rawLimit.value) < 1) {
                return sendErr(res, 400, 'Query parameter \'limit\' must be a positive integer');
            }
            limit = Math.min(Number(rawLimit.value), PERSONA_LOG_MAX_LIMIT);
        }

        const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
        // CURRENT_TIMESTAMP only resolves to the second, so entries written in the
        // same second tie. rowid breaks the tie in insertion order, which is what
        // actually makes the stream read newest-first (AC #3).
        const logs = db.prepare(`
            SELECT * FROM persona_logs${where}
            ORDER BY timestamp DESC, rowid DESC
            LIMIT ?
        `).all(...params, limit);

        sendOk(res, logs);
    } catch (err) {
        sendErr(res, 500, err.message);
    }
});

// --- 8. MYVIBE.MD FILE READER ---
app.get('/api/myvibe-md', (req, res) => {
    try {
        // Resolve from process.cwd() — the same root the generator writes to and
        // where .vibe/project.db lives (AD-1) — and regenerate before serving so
        // the response always reflects the latest live schema (AD-3).
        const filePath = path.join(process.cwd(), 'MYVIBE.md');
        db.regeneratePromptBridge(db, filePath);
        if (fs.existsSync(filePath)) {
            const content = fs.readFileSync(filePath, 'utf-8');
            res.json({ content });
        } else {
            res.status(404).json({ error: 'MYVIBE.md not found' });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- 9. SQL EXECUTION CONSOLE ---
// persona_logs.project_id is NOT NULL with an FK to projects, so a console
// audit write has to resolve a real owner: the default project when it exists,
// otherwise the oldest project on record.
function consoleProjectId() {
    if (projectExists('proj_myvibe')) return 'proj_myvibe';
    const fallback = db.prepare('SELECT id FROM projects ORDER BY created_at ASC LIMIT 1').get();
    if (fallback) return fallback.id;
    db.prepare(`INSERT OR IGNORE INTO projects (id, name, vision, status) VALUES ('proj_myvibe', 'MyVibe Default', 'Auto-created default project', 'ACTIVE')`).run();
    return 'proj_myvibe';
}

// SQLite refuses to run these inside an explicit transaction (VACUUM, ATTACH,
// DETACH) or manages transactions itself (BEGIN/COMMIT/…), so those statements
// are executed bare instead of being wrapped for atomic auditing.
const NON_TRANSACTIONAL_SQL = /^\s*(VACUUM|ATTACH|DETACH|BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b/i;

// UX-DR-10: the console reports what ran, what came back, and how long it took.
function executeSql(req, res) {
    const body = req.body || {};
    const sql = cleanText(body.sql);
    if (!sql) return sendErr(res, 400, 'SQL query parameter is required and must be a non-empty string');

    try {
        const statement = db.prepare(sql);

        // Strip SQL comments to accurately detect mutation & CTE keywords
        const cleanSql = sql.replace(/--.*$|\/\*[\s\S]*?\*\//gm, '').trim();
        // better-sqlite3 flags statements that yield rows (SELECT / PRAGMA /
        // WITH / EXPLAIN) as readers. Checking for mutation keywords keeps
        // `INSERT ... RETURNING` and CTE mutations in the mutation branch
        // so audit logging and DDL regeneration are properly triggered.
        const isMutation = /(?:^|\b)(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(cleanSql);
        const started = performance.now();
        if (statement.reader && !isMutation) {
            const rows = statement.all();
            const executionTimeMs = performance.now() - started;
            // columns() describes the result set even when it matched no rows,
            // so the console can still render its table headers
            const columns = statement.columns().map(c => c.name);
            return sendOk(res, { type: 'SELECT', columns, rows, rowsCount: rows.length, executionTimeMs });
        }

        // AD-6: the statement and its audit record commit together, so a failure
        // in either can never leave an unaudited mutation or an orphaned log row
        const persona = resolvePersona(body, 'sql_console');
        const runWithAudit = () => {
            const projectId = cleanText(body.project_id) || consoleProjectId();
            const result = statement.run();
            if (projectId) {
                auditLog(projectId, persona, 'MUTATION',
                    `Executed SQL Console mutation (${result.changes} rows affected)`, sql);
            }
            return result;
        };
        const info = NON_TRANSACTIONAL_SQL.test(sql) ? runWithAudit() : db.transaction(runWithAudit)();
        const executionTimeMs = performance.now() - started;

        // AD-3: structural changes (CREATE/ALTER/DROP) must immediately
        // re-render MYVIBE.md so the prompt bridge never drifts from the schema
        if (isDDL(sql)) {
            db.regeneratePromptBridge(db);
        }

        sendOk(res, {
            type: 'MUTATION',
            changes: info.changes,
            lastInsertRowid: Number(info.lastInsertRowid),
            executionTimeMs,
        });
    } catch (err) {
        // Syntax errors, unknown tables and constraint violations are all client
        // mistakes — answer 400 and keep the process alive (AC #6)
        const msg = err && err.message ? err.message : String(err);
        const errorText = (msg.startsWith('SQLite Error') || msg.startsWith('SqliteError')) ? msg : `SQLite Error: ${msg}`;
        sendErr(res, 400, errorText);
    }
}

app.post('/api/sql/execute', executeSql);
// Retained for clients still calling the pre-2.4 route
app.post('/api/sql', executeSql);
// --- 10. BMAD SKILLS & WORKFLOW PROMPT RESOLUTION ---
app.get('/api/skills', (req, res) => {
    try {
        const { projectId } = req.query;
        const skills = db.prepare(`
            SELECT id, project_id, skill_name, persona_name, role, identity, communication_style, principles, updated_at
            FROM skill_definitions
            WHERE project_id IS NULL OR project_id = ?
            ORDER BY skill_name ASC
        `).all(projectId || 'proj_myvibe');
        res.json(skills);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/skills/:skillName', (req, res) => {
    try {
        const { skillName } = req.params;
        const { projectId } = req.query;
        const skill = db.prepare(`
            SELECT * FROM skill_definitions
            WHERE skill_name = ? AND (project_id = ? OR project_id IS NULL)
            ORDER BY project_id DESC LIMIT 1
        `).get(skillName, projectId || 'proj_myvibe');

        if (!skill) return res.status(404).json({ error: `Skill '${skillName}' not found in database` });
        res.json(skill);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Dynamic Prompt & Database Context Resolver for Workflow Execution (/bmad-x-x)
app.get('/api/skills/:skillName/prompt', (req, res) => {
    try {
        const { skillName } = req.params;
        const projectId = req.query.projectId || 'proj_myvibe';

        const skill = db.prepare(`
            SELECT * FROM skill_definitions
            WHERE skill_name = ? AND (project_id = ? OR project_id IS NULL)
            ORDER BY project_id DESC LIMIT 1
        `).get(skillName, projectId);

        if (!skill) return res.status(404).json({ error: `Skill '${skillName}' not found in database` });

        // Resolve Active DB Context.
        // Single quotes are load-bearing: better-sqlite3 compiles SQLite with
        // SQLITE_DQS=0, so a double-quoted "COMPLETED" is parsed as an
        // identifier and the whole resolver throws `no such column`.
        const sysContext = db.prepare('SELECT * FROM system_context WHERE project_id = ?').all(projectId);
        const epics = db.prepare("SELECT * FROM epics WHERE project_id = ? AND status != 'COMPLETED'").all(projectId);
        const stories = db.prepare("SELECT * FROM stories WHERE project_id = ? AND status IN ('IN_PROGRESS', 'BACKLOG')").all(projectId);
        const invariants = db.prepare('SELECT * FROM architecture_invariants WHERE project_id = ?').all(projectId);
        const prdDocs = db.prepare('SELECT * FROM prd_documents WHERE project_id = ?').all(projectId);

        // Assemble prompt
        const assembledPrompt = `
================================================================================
MYVIBE DATABASE-BACKED WORKFLOW: /${skill.skill_name}
================================================================================
PERSONA: ${skill.persona_name ? skill.persona_name.toUpperCase() : 'BMAD WORKFLOW'}
ROLE: ${skill.role || 'N/A'}
IDENTITY: ${skill.identity || 'N/A'}
COMMUNICATION STYLE: ${skill.communication_style || 'N/A'}
PRINCIPLES: ${skill.principles || 'N/A'}

--- SYSTEM INSTRUCTIONS (FETCHED FROM DB: skill_definitions) ---
${skill.system_prompt}

--- ACTIVE DATABASE CONTEXT (FETCHED FROM DB FOR project_id: ${projectId}) ---
[System Context Records]: ${sysContext.length} loaded
[PRD Documents]: ${prdDocs.length} loaded
[Active Epics]: ${epics.length} loaded (${epics.map(e => e.epic_key).join(', ')})
[Active Stories]: ${stories.length} loaded (${stories.map(s => s.story_key).join(', ')})
[Architecture Invariants]: ${invariants.length} loaded
================================================================================
`;

        res.json({
            skill,
            projectId,
            contextSummary: {
                sysContextCount: sysContext.length,
                prdDocsCount: prdDocs.length,
                epicsCount: epics.length,
                storiesCount: stories.length,
                invariantsCount: invariants.length
            },
            assembledPrompt
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Centralized JSON error handler — catches anything routes/middleware throw
// (e.g. malformed JSON bodies) so the process never crashes on a bad request
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const message = (err && err.message) ? err.message : String(err);
    // `ok: false` matches the entity-route envelope; `error` is kept for older clients
    res.status(err.status || err.statusCode || 500).json({ ok: false, error: message });
});

// Single-Instance Lockfile Enforcement
//
// Resolved from process.cwd(), the same root `server/db.js` resolves
// `.vibe/project.db` from (AD-1). Resolving it from __dirname instead would tie
// the lock to the installed package rather than to the project being served, so
// a server booted in one project directory would stamp — and clobber — the
// lockfile of an unrelated one that happens to share the installation.
const vibeDir = path.join(process.cwd(), '.vibe');
const pidPath = path.join(vibeDir, 'server.pid');

function cleanupPidFile() {
    try {
        if (fs.existsSync(pidPath)) {
            const storedPid = fs.readFileSync(pidPath, 'utf-8').trim();
            if (storedPid === String(process.pid)) {
                fs.unlinkSync(pidPath);
            }
        }
    } catch (e) {}
}

const server = app.listen(PORT, () => {
    // Write PID lockfile
    try {
        if (!fs.existsSync(vibeDir)) fs.mkdirSync(vibeDir, { recursive: true });
        fs.writeFileSync(pidPath, String(process.pid), 'utf-8');
    } catch (e) {
        console.error('Failed to write PID lockfile:', e.message);
    }

    console.log(`\n🚀 MyVibe Backend Server running on http://localhost:${PORT} (PID: ${process.pid})`);
    console.log(`🔒 Single-Instance Protection: Lockfile active at .vibe/server.pid\n`);
});

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.error(`\n❌ ERROR: Port ${PORT} is already in use by another MyVibe instance or process!`);
        console.error(`👉 Prevented duplicate MyVibe instance from starting on localhost:${PORT}.`);
        console.error(`👉 Run 'npm run clean-ports' to terminate orphaned processes.\n`);
        process.exit(1);
    } else {
        console.error('Server error:', err);
        process.exit(1);
    }
});

// Process Cleanups
//
// STORY-302: agent processes are children of this server. Exiting without
// terminating them would leave a headless CLI running against the project with
// nothing left to record its output.
function shutdown() {
    try { cancelAllRuns({ sync: true }); } catch (e) { /* nothing live */ }
    cleanupPidFile();
}

let pendingRestart = false;

function executeRestart() {
    shutdown();
    if (process.platform === 'win32') {
        process.exit(0);
    } else {
        try {
            process.kill(process.pid, 'SIGUSR2');
        } catch (e) {
            process.exit(0);
        }
    }
}

function checkPendingRestart() {
    if (pendingRestart && typeof hasActiveRuns === 'function' && !hasActiveRuns()) {
        console.log('[server] Active workflow runs finished; executing deferred restart.');
        executeRestart();
    }
}

runnerEvents.on('status', () => {
    checkPendingRestart();
});

process.on('exit', shutdown);

function handleRestartSignal(signal) {
    if (typeof hasActiveRuns === 'function' && hasActiveRuns()) {
        console.log(`[server] Received ${signal} restart signal while workflow run is active. Deferring restart until run completes.`);
        pendingRestart = true;
    } else {
        executeRestart();
    }
}

process.on('SIGINT', () => handleRestartSignal('SIGINT'));
process.on('SIGTERM', () => handleRestartSignal('SIGTERM'));
process.on('SIGUSR2', () => handleRestartSignal('SIGUSR2'));


