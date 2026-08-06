import catalog from '../shared/runner-catalog.json';

/**
 * Runner agent / model catalogue — dashboard half.
 *
 * Reads the very same shared/runner-catalog.json the server validates against
 * (server/model-catalog.js), so a select can never offer a model the API would
 * reject, and the Kanban drawer and the Workflows automation matrix cannot
 * drift apart the way their two hand-maintained <option> lists did.
 *
 * Vite loads JSON natively, so this needs no loader and no build step.
 */

/** `[{ id, label }]` for the agent selects, in catalogue order. */
export const AGENT_OPTIONS = catalog.agents.map((a) => ({ id: a.id, label: a.label }));

/** The agent a story or config falls back to when it names none. */
export const DEFAULT_AGENT_ID = catalog.defaultAgent;

const AGENT_BY_ID = new Map(catalog.agents.map((a) => [a.id, a]));

function agentEntry(agentId) {
    const key = typeof agentId === 'string' ? agentId.trim().toLowerCase() : '';
    return AGENT_BY_ID.get(key) || AGENT_BY_ID.get(DEFAULT_AGENT_ID);
}

/** `[{ id, label }]` for an agent's model select. Unknown agent → the default agent's list. */
export function modelsForAgent(agentId) {
    return agentEntry(agentId).models;
}

/** The model an agent runs when nothing else has been chosen for it. */
export function defaultModelFor(agentId) {
    return agentEntry(agentId).defaultModel;
}

/** A stored agent id, or the default when the row holds nothing the catalogue knows. */
export function resolveAgentId(value) {
    return agentEntry(value).id;
}

/**
 * A stored model id, or the agent's default when the row holds a retired id.
 *
 * A `<select>` whose `value` matches none of its options renders as unselected
 * and would silently post the first option instead, so every read of a stored
 * model goes through here — including the ones the Run buttons send.
 */
export function resolveModelId(value, agentId) {
    const agent = agentEntry(agentId);
    const id = typeof value === 'string' ? value.trim() : '';
    return agent.models.some((m) => m.id === id) ? id : agent.defaultModel;
}
