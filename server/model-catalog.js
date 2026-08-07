// Runner agent / model catalogue — server half.
//
// A retired model id such as `claude-3-5-sonnet` used to survive in SQLite
// forever and was handed verbatim to the agent CLI, which exits 1. The
// catalogue in shared/runner-catalog.json is therefore the closed set every
// HTTP mutation is checked against, and the same file feeds the dashboard's
// <option> lists (src/runner-catalog.js) so the two can never drift apart.
//
// This module deliberately holds no policy beyond membership: it does not know
// which route is calling, and it never touches the database. The startup repair
// in server/db.js and the readers used by server/index.js are the only callers.

const CATALOG_FILE = 'shared/runner-catalog.json';
const catalog = require('../shared/runner-catalog.json');

// Ids are interpolated into SQL DDL defaults (server/db.js) and passed straight
// to an agent CLI's argv (server/runner.js, SAFE_ARG), so the charset is closed.
const ID_PATTERN = /^[A-Za-z0-9._:@+/\\-]+$/;

/**
 * The catalogue's `$comment` invites humans to edit the file, so a hand-edit is
 * an expected event rather than a corruption. Without this check a missing key
 * surfaces as `TypeError: Cannot read properties of undefined` at require time,
 * which bricks both the server and `npx myvibe init` with no hint of the cause.
 * Every failure below therefore names the file and the offending entry.
 */
function validateCatalog(source) {
    const fail = (message) => {
        throw new Error(`Invalid runner catalogue (${CATALOG_FILE}): ${message}`);
    };
    const checkId = (kind, value) => {
        if (typeof value !== 'string' || value.trim() === '') fail(`every ${kind} needs a non-empty string id`);
        if (!ID_PATTERN.test(value)) fail(`${kind} id '${value}' contains characters outside ${ID_PATTERN}`);
    };

    if (!source || typeof source !== 'object') fail('the file must contain a JSON object');
    if (!Array.isArray(source.agents) || source.agents.length === 0) {
        fail('"agents" must be a non-empty array');
    }

    const seenAgents = new Set();
    for (const agent of source.agents) {
        if (!agent || typeof agent !== 'object') fail('every entry in "agents" must be an object');
        checkId('agent', agent.id);
        if (seenAgents.has(agent.id)) fail(`agent '${agent.id}' is declared twice`);
        seenAgents.add(agent.id);

        if (!Array.isArray(agent.models) || agent.models.length === 0) {
            fail(`agent '${agent.id}' must offer a non-empty "models" array`);
        }
        const modelIds = [];
        for (const model of agent.models) {
            if (!model || typeof model !== 'object') fail(`agent '${agent.id}' has a non-object model entry`);
            checkId('model', model.id);
            modelIds.push(model.id);
        }
        if (!modelIds.includes(agent.defaultModel)) {
            fail(`agent '${agent.id}' has defaultModel '${agent.defaultModel}', which is not one of its own models (${modelIds.join(', ')})`);
        }
    }

    if (!seenAgents.has(source.defaultAgent)) {
        fail(`"defaultAgent" is '${source.defaultAgent}', which names no catalogued agent (${[...seenAgents].join(', ')})`);
    }
}

validateCatalog(catalog);

const AGENTS = Object.freeze(catalog.agents.map((a) => Object.freeze({
    id: a.id,
    label: a.label,
    defaultModel: a.defaultModel,
    models: Object.freeze(a.models.map((m) => Object.freeze({ id: m.id, label: m.label }))),
})));

const AGENT_BY_ID = new Map(AGENTS.map((a) => [a.id, a]));
const AGENT_IDS = Object.freeze(AGENTS.map((a) => a.id));

// The union of every agent's models. Only used as the fallback list for an
// agent the catalogue does not know: such an agent is registered in the field
// through MYVIBE_RUNNER_<AGENT>_COMMAND, and narrowing there would be a guess
// about the operator's environment. A catalogued agent is always narrowed to
// its own list, exactly as the dashboard's resolveModelId does — accepting a
// cross-family pair stores something the drawer renders as one model and the
// runner spawns as another.
const MODEL_IDS = Object.freeze([...new Set(AGENTS.flatMap((a) => a.models.map((m) => m.id)))]);

const DEFAULT_AGENT = catalog.defaultAgent;
const DEFAULT_MODEL = AGENT_BY_ID.get(DEFAULT_AGENT).defaultModel;

function isKnownAgent(value) {
    return typeof value === 'string' && AGENT_BY_ID.has(value.trim().toLowerCase());
}

/**
 * True when `value` names a catalogued model. Pass `agentId` to narrow the
 * check to that agent's own list; an unknown agent falls back to the union,
 * since there is no list to narrow to.
 */
function isKnownModel(value, agentId) {
    if (typeof value !== 'string') return false;
    const id = value.trim();
    const agent = agentId ? AGENT_BY_ID.get(String(agentId).trim().toLowerCase()) : null;
    return agent ? agent.models.some((m) => m.id === id) : MODEL_IDS.includes(id);
}

/** The models an agent offers, or the default agent's list for an unknown one. */
function modelsFor(agentId) {
    const agent = AGENT_BY_ID.get(String(agentId || '').trim().toLowerCase());
    return (agent || AGENT_BY_ID.get(DEFAULT_AGENT)).models;
}

/** The model an agent runs when nothing else has been chosen for it. */
function defaultModelFor(agentId) {
    const agent = AGENT_BY_ID.get(String(agentId || '').trim().toLowerCase());
    return (agent || AGENT_BY_ID.get(DEFAULT_AGENT)).defaultModel;
}

/**
 * A stored agent id, or the default when the row holds nothing the catalogue
 * knows. The exact counterpart of `resolveAgentId` in src/runner-catalog.js.
 *
 * `isKnownAgent` answers whether a value may be *accepted*; these two answer
 * what a value already sitting in the database *means*. The distinction matters
 * because the two are not always the same code path: an HTTP mutation validates
 * what it is given and rejects the rest, while a row written by /api/sql — which
 * seeded invariant inv_2 actively tells agents to do — reaches a reader
 * unchecked. Every such reader, on both halves of the app, must land on the same
 * pair, or the board renders one agent while the runner spawns another.
 */
function resolveAgentId(value) {
    const agent = AGENT_BY_ID.get(String(value || '').trim().toLowerCase());
    return (agent || AGENT_BY_ID.get(DEFAULT_AGENT)).id;
}

/**
 * A stored model id, or the resolved agent's default when the row holds a
 * retired id or one belonging to a different family. Mirrors `resolveModelId` in
 * src/runner-catalog.js, including its narrowing to the agent's own list — a
 * cross-family pair is what makes a card read `antigravity / gemini-3.6-flash-high`
 * while the CLI is launched with `--model claude-opus-5`.
 */
function resolveModelId(value, agentId) {
    const agent = AGENT_BY_ID.get(resolveAgentId(agentId));
    const id = typeof value === 'string' ? value.trim() : '';
    return agent.models.some((m) => m.id === id) ? id : agent.defaultModel;
}

// Trimmed value, or null when the field is absent, blank, or not a string.
// Duplicated from server/index.js rather than imported: this module is also
// required by server/db.js, and db.js must not pull the whole Express app in.
function cleanText(value) {
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function provided(body, key) {
    return !!body && Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined;
}

/**
 * Reads a runner agent field off a request body, mirroring readStatus in
 * server/index.js:95 — { value } when the field is absent (the caller's
 * fallback is returned untouched, so an omitted field preserves the stored
 * value) or names a catalogued agent, { error } otherwise.
 */
function readRunnerAgent(body, key, fallback) {
    if (!provided(body, key)) return { value: fallback };
    const agent = cleanText(body[key]);
    if (!agent) return { error: `${key} must be a non-empty string` };
    const id = agent.toLowerCase();
    if (!AGENT_BY_ID.has(id)) {
        return { error: `${key} must be one of: ${AGENT_IDS.join(', ')}` };
    }
    return { value: id };
}

/**
 * Reads a runner model field the same way. Model ids are case-sensitive — they
 * are passed straight to the agent CLI — so the stored value is the trimmed
 * input rather than a lowercased one.
 *
 * `agentId` is the agent the model will actually be launched with (the one the
 * same request resolved, not the one already stored). When it names a
 * catalogued agent the check narrows to that agent's own list and the message
 * offers that agent's models; an agent the catalogue does not know falls back
 * to the union, because it can only have been registered through
 * MYVIBE_RUNNER_<AGENT>_COMMAND and nothing here knows what it accepts.
 */
function readRunnerModel(body, key, fallback, agentId) {
    if (!provided(body, key)) return { value: fallback };
    const model = cleanText(body[key]);
    if (!model) return { error: `${key} must be a non-empty string` };
    const agent = agentId ? AGENT_BY_ID.get(String(agentId).trim().toLowerCase()) : null;
    const allowed = agent ? agent.models.map((m) => m.id) : MODEL_IDS;
    if (!allowed.includes(model)) {
        return agent
            ? { error: `${key} must be one of ${agent.id}'s models: ${allowed.join(', ')}` }
            : { error: `${key} must be one of: ${allowed.join(', ')}` };
    }
    return { value: model };
}

module.exports = {
    AGENTS,
    AGENT_IDS,
    MODEL_IDS,
    DEFAULT_AGENT,
    DEFAULT_MODEL,
    isKnownAgent,
    isKnownModel,
    modelsFor,
    defaultModelFor,
    resolveAgentId,
    resolveModelId,
    readRunnerAgent,
    readRunnerModel,
};
