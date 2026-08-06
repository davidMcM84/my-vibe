import React, { useState, useEffect, useMemo } from 'react';
import { Cpu, Search, Play, CheckCircle, Sparkles, Code, Terminal, UserCheck } from 'lucide-react';
import { FOCUS_RING, CONTROL_CLASS, TEXTAREA_CLASS } from './Modal.jsx';
import { AGENT_OPTIONS, modelsForAgent, defaultModelFor, resolveAgentId, resolveModelId, DEFAULT_AGENT_ID } from '../runner-catalog.js';
import { STATUS_OPTIONS } from '../story-statuses.js';

/* ------------------------------------------------------------------ *
 * Stage automation matrix
 * ------------------------------------------------------------------ */

// What each lane's automation is *for*, in the surface's own voice. Presentation
// only — the lane's id, its name and the workflow it runs all come from the
// catalogue below.
const STAGE_BLURB = {
    BACKLOG: 'Creation',
    READY_FOR_DEV: 'Staging',
    IN_PROGRESS: 'Dev',
    IN_REVIEW: 'Review',
};

// The lanes that do NOT fire their workflow unattended when a story lands in
// them. Mirrors DEFAULT_WORKFLOW_CONFIGS in server/db.js: a story parked in the
// staging lane must not spawn a dev run the moment it arrives — the toggle on
// the card is how that gets turned on. Any lane not named here defaults to on,
// which is what the three original stages have always done.
const STAGE_DEFAULT_AUTO_OFF = new Set(['READY_FOR_DEV']);

// Derived from shared/story-statuses.json rather than retyped. The fallback card
// a project with no saved config renders has to name the same workflow the
// Kanban Run button dispatches and the seeder writes, and both of those read the
// catalogue — so hardcoding 'bmad-dev-story' here meant that editing the
// catalogue silently desynced this card from both, which is the exact class of
// drift the shared vocabulary exists to prevent. A lane with no workflow
// (Completed) gets no card: there is nothing left to automate.
const STAGE_CARDS = STATUS_OPTIONS.filter((s) => s.defaultWorkflow).map((s) => ({
    stage: s.id,
    label: STAGE_BLURB[s.id] ? `${s.label} / ${STAGE_BLURB[s.id]}` : s.label,
    defaultWf: s.defaultWorkflow,
    defaultAuto: STAGE_DEFAULT_AUTO_OFF.has(s.id) ? 0 : 1,
}));

/**
 * The BMAD workflows runner surface (Story 3.4, AC #1, #2, #5).
 *
 * Every workflow, persona and system prompt on this surface comes out of
 * `skill_definitions` in `.vibe/project.db` (AD-1) through `GET /api/skills`
 * and `GET /api/skills/:skillName/prompt` — nothing here is hardcoded, which
 * is why the header badge counts the rows that actually loaded rather than
 * restating the 49 the migration ingests.
 *
 * The component holds hooks (the selected workflow, the persona filter, the
 * generator parameters), so the zero-dependency suite cannot invoke it as a
 * plain function the way it can `OverviewTab`. Every decision a test needs to
 * drive therefore lives in an exported pure function below, and the `initial*`
 * props are render seams: effects never run under `renderToStaticMarkup`, so
 * without them the loaded state would be unreachable.
 */

/** Every entity endpoint falls back to the bootstrap project when none is selected. */
export const DEFAULT_PROJECT_ID = 'proj_myvibe';

/** How long the "directive copied" confirmation stays up. */
export const COPY_TOAST_MS = 2000;

/**
 * The filter bar contracted by AC #1: an All chip plus the five BMAD personas.
 * The role travels with each chip so the selection is never colour-only.
 */
export const PERSONA_FILTERS = [
    { id: 'all', label: 'All', role: 'Every database-backed workflow' },
    { id: 'mary', label: '@mary', role: 'Business Analyst' },
    { id: 'winston', label: '@winston', role: 'System Architect' },
    { id: 'amelia', label: '@amelia', role: 'Senior Developer' },
    { id: 'john', label: '@john', role: 'Product Manager' },
    { id: 'paige', label: '@paige', role: 'Tech Writer' },
];

/** The parameters the directive generator interpolates into the assembled prompt. */
export const TEMPLATE_FIELDS = [
    {
        id: 'objective',
        label: 'Objective',
        token: 'OBJECTIVE',
        placeholder: 'Implement story 3.4 against the SQLite spine',
        hint: 'What this persona should accomplish in the next turn.',
        multiline: true,
    },
    {
        id: 'target',
        label: 'Target Entity',
        token: 'TARGET',
        placeholder: 'EPIC-0001 / STORY-0304',
        hint: 'Optional. The epic, story or invariant key the work hangs off.',
        multiline: false,
    },
    {
        id: 'constraints',
        label: 'Constraints',
        token: 'CONSTRAINTS',
        placeholder: 'Respect AD-1 and AD-3',
        hint: 'Optional. Invariants the directive must not violate.',
        multiline: false,
    },
];

/* ------------------------------------------------------------------ *
 * Pure helpers
 * ------------------------------------------------------------------ */

const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');

/** `@Winston`, `  MARY ` and `winston` all name the same agent. */
export function normalizePersona(value) {
    return cleanText(value).replace(/^@+/, '').trim().toLowerCase();
}

/** Drops the null rows a partially-loaded fetch can leave in the array. */
function rows(value) {
    return Array.isArray(value) ? value.filter((row) => row && typeof row === 'object') : [];
}

/**
 * The catalogue narrowed by persona chip and search box.
 *
 * A workflow with no `persona_name` belongs to All and to no persona chip —
 * matching it against a chip would attribute someone else's workflow to a
 * persona that never claimed it.
 */
export function filterSkills(skills, { persona, search } = {}) {
    const wanted = normalizePersona(persona);
    const needle = cleanText(search).toLowerCase();

    return rows(skills).filter((skill) => {
        if (wanted && wanted !== 'all' && normalizePersona(skill.persona_name) !== wanted) return false;
        if (!needle) return true;
        return [skill.skill_name, skill.persona_name, skill.role]
            .some((field) => typeof field === 'string' && field.toLowerCase().includes(needle));
    });
}

/** The badge count rendered on each filter chip. */
export function countByPersona(skills) {
    const loaded = rows(skills);
    const counts = { all: loaded.length };
    for (const filter of PERSONA_FILTERS) {
        if (filter.id === 'all') continue;
        counts[filter.id] = loaded.filter((s) => normalizePersona(s.persona_name) === filter.id).length;
    }
    return counts;
}

/** A count is a non-negative integer or it is not a count. */
function toCount(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * The four SQLite context counters AC #2 puts on the surface, resolved from
 * whatever `GET /api/skills/:skillName/prompt` returned.
 */
export function resolveContextCounts(promptData) {
    const summary = promptData && typeof promptData === 'object' ? promptData.contextSummary : null;
    const safe = summary && typeof summary === 'object' ? summary : {};
    return {
        epicsCount: toCount(safe.epicsCount),
        storiesCount: toCount(safe.storiesCount),
        invariantsCount: toCount(safe.invariantsCount),
        prdDocsCount: toCount(safe.prdDocsCount),
        sysContextCount: toCount(safe.sysContextCount),
    };
}

/**
 * The persona directive a developer pastes into their LLM session.
 *
 * An unfilled parameter drops its whole line rather than emitting a dangling
 * `TARGET:` — a blank token reads to the model as an empty instruction.
 */
export function buildDirective({ skill, promptData, values } = {}) {
    if (!skill || typeof skill !== 'object') return '';
    const name = cleanText(skill.skill_name);
    if (!name) return '';

    const persona = normalizePersona(skill.persona_name);
    const role = cleanText(skill.role);
    const supplied = values && typeof values === 'object' ? values : {};
    const counts = resolveContextCounts(promptData);

    const header = [`/${name}`, persona ? `@${persona}` : null, role ? `(${role})` : null]
        .filter(Boolean)
        .join(' ');

    const parameters = TEMPLATE_FIELDS
        .map((field) => {
            const value = cleanText(supplied[field.id]);
            return value ? `${field.token}: ${value}` : null;
        })
        .filter(Boolean);

    const context =
        `LIVE SQLITE CONTEXT (.vibe/project.db): ${counts.epicsCount} epics · ` +
        `${counts.storiesCount} stories · ${counts.invariantsCount} invariants · ${counts.prdDocsCount} PRD docs`;

    return [header, '', ...parameters, parameters.length ? '' : null, context]
        .filter((line) => line !== null)
        .join('\n');
}

/** Resolves a fetch implementation, so the suite can drive every branch. */
function resolveFetch(fetchImpl) {
    if (typeof fetchImpl === 'function') return fetchImpl;
    return typeof fetch === 'function' ? fetch : null;
}

async function readJson(res) {
    try {
        return { ok: true, payload: await res.json() };
    } catch (err) {
        return { ok: false, error: err?.message || 'Failed to parse response body' };
    }
}

/**
 * `GET /api/skills` — the database-backed workflow catalogue.
 *
 * The route still answers a bare array while the entity routes answer the
 * `{ ok, data }` envelope, so both shapes are accepted.
 */
export async function loadSkills(projectId, { fetchImpl } = {}) {
    const doFetch = resolveFetch(fetchImpl);
    if (!doFetch) return { ok: false, error: 'No fetch implementation available', skills: [] };

    const id = cleanText(projectId) || DEFAULT_PROJECT_ID;
    try {
        const res = await doFetch(`/api/skills?projectId=${encodeURIComponent(id)}`);
        const parsed = await readJson(res);
        if (!parsed.ok) return { ok: false, error: parsed.error, skills: [] };
        if (!res.ok) {
            return { ok: false, error: parsed.payload?.error || `Request failed with status ${res.status}`, skills: [] };
        }
        const payload = parsed.payload;
        const list = Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : [];
        return { ok: true, error: null, skills: rows(list) };
    } catch (err) {
        return { ok: false, error: err?.message || 'Network request failed', skills: [] };
    }
}

/**
 * `GET /api/skills/:skillName/prompt` — the assembled prompt plus the live
 * SQLite context counters for one workflow.
 */
export async function loadSkillPrompt(skillName, projectId, { fetchImpl } = {}) {
    const name = cleanText(skillName);
    if (!name) return { ok: false, error: 'A workflow name is required', prompt: null };

    const doFetch = resolveFetch(fetchImpl);
    if (!doFetch) return { ok: false, error: 'No fetch implementation available', prompt: null };

    const id = cleanText(projectId) || DEFAULT_PROJECT_ID;
    try {
        // The skill name is a path segment: `bmad dev/story` would otherwise
        // escape its segment and address a different route entirely.
        const res = await doFetch(
            `/api/skills/${encodeURIComponent(name)}/prompt?projectId=${encodeURIComponent(id)}`
        );
        const parsed = await readJson(res);
        if (!parsed.ok) return { ok: false, error: parsed.error, prompt: null };
        if (!res.ok) {
            return { ok: false, error: parsed.payload?.error || `Request failed with status ${res.status}`, prompt: null };
        }
        return { ok: true, error: null, prompt: parsed.payload || null };
    } catch (err) {
        return { ok: false, error: err?.message || 'Network request failed', prompt: null };
    }
}

/* ------------------------------------------------------------------ *
 * Shared class strings
 *
 * Tailwind extracts class names statically, so every utility below is a
 * complete literal. Nothing here may be assembled from a template variable.
 * ------------------------------------------------------------------ */

const PANEL = 'glass-panel rounded-2xl border border-slate-800';
const COUNTER = 'rounded-xl border border-slate-800 bg-obsidian p-3';
const CHIP_ON = 'border-indigo-500 bg-indigo-500/20 text-indigo-200';
const CHIP_OFF = 'border-slate-800 bg-obsidian text-slate-300 hover:border-slate-600 hover:text-ink';
const CARD_ON = 'border-indigo-500 bg-indigo-500/10';
const CARD_OFF = 'border-slate-800 bg-obsidian hover:border-slate-600';

/* ------------------------------------------------------------------ *
 * WorkflowsTab
 * ------------------------------------------------------------------ */

/**
 * @param {object} props
 * @param {string} [props.currentProjectId] The acting project.
 * @param {Array}  [props.initialSkills]    Render seam — the loaded catalogue.
 * @param {object} [props.initialPrompt]    Render seam — the resolved prompt payload.
 * @param {string} [props.initialPersona]   Render seam — the active filter chip.
 * @param {string} [props.initialSearch]    Render seam — the search term.
 * @param {string} [props.initialError]     Render seam — a failed catalogue load.
 */
export default function WorkflowsTab({
    currentProjectId,
    initialSkills = null,
    initialPrompt = null,
    initialPersona = 'all',
    initialSearch = '',
    initialError = '',
    initialValues = null,
}) {
    const [skills, setSkills] = useState(() => rows(initialSkills));
    const [loadError, setLoadError] = useState(initialError || '');
    const [persona, setPersona] = useState(() => normalizePersona(initialPersona) || 'all');
    const [search, setSearch] = useState(typeof initialSearch === 'string' ? initialSearch : '');
    const [selected, setSelected] = useState(() => cleanText(initialPrompt?.skill?.skill_name));
    const [promptData, setPromptData] = useState(
        initialPrompt && typeof initialPrompt === 'object' ? initialPrompt : null
    );
    const [promptError, setPromptError] = useState('');
    const [values, setValues] = useState(() => (initialValues && typeof initialValues === 'object' ? initialValues : {}));
    const [copied, setCopied] = useState(false);
    const [copyToken, setCopyToken] = useState(0);
    const [workflowConfigs, setWorkflowConfigs] = useState([]);

    useEffect(() => {
        const id = currentProjectId || DEFAULT_PROJECT_ID;
        fetch(`/api/workflow-configs?project_id=${encodeURIComponent(id)}`)
            .then((res) => res.json())
            .then((data) => {
                const list = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
                setWorkflowConfigs(list);
            })
            .catch((err) => console.error('Failed to load workflow configs:', err));
    }, [currentProjectId]);

    const handleSaveWorkflowConfig = async (stage, workflow_name, runner_agent, runner_model, auto_trigger) => {
        const id = currentProjectId || DEFAULT_PROJECT_ID;
        try {
            const res = await fetch('/api/workflow-configs', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    project_id: id,
                    stage,
                    workflow_name,
                    runner_agent,
                    runner_model,
                    auto_trigger: auto_trigger ? 1 : 0,
                }),
            });
            const data = await res.json();
            if (data.ok || res.ok) {
                const updated = data.data || data;
                setWorkflowConfigs((prev) => {
                    const idx = prev.findIndex((c) => c.stage === stage);
                    if (idx >= 0) {
                        const next = [...prev];
                        next[idx] = updated;
                        return next;
                    }
                    return [...prev, updated];
                });
            } else {
                // The route now 400s an agent or model the catalogue does not
                // know; without this branch the rejection was swallowed and the
                // matrix went on showing a selection the server never stored.
                console.error('Failed to save workflow config:', data?.error || `HTTP ${res.status}`);
            }
        } catch (err) {
            console.error('Failed to save workflow config:', err);
        }
    };

    const selectSkill = (skillName) => {
        setSelected(skillName);
        setPromptData(null);
        setPromptError('');
        loadSkillPrompt(skillName, currentProjectId).then((result) => {
            setSelected((current) => {
                if (current === skillName) {
                    setPromptData(result.prompt);
                    setPromptError(result.ok ? '' : result.error);
                }
                return current;
            });
        });
    };

    // Effects never run under `renderToStaticMarkup`, so everything below is
    // browser-only behaviour: the render seams above are what the suite drives.
    // The catalogue re-resolves whenever the acting project changes, because
    // `skill_definitions` carries project-scoped overrides alongside the global
    // rows (`project_id IS NULL OR project_id = ?`).
    useEffect(() => {
        let cancelled = false;
        loadSkills(currentProjectId).then((result) => {
            if (cancelled) return;
            setSkills(result.skills);
            setLoadError(result.ok ? '' : result.error);
            const first = result.skills[0]?.skill_name;
            if (first) selectSkill(first);
        });
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentProjectId]);

    useEffect(() => {
        if (!copied) return undefined;
        const timer = setTimeout(() => setCopied(false), COPY_TOAST_MS);
        return () => clearTimeout(timer);
    }, [copied, copyToken]);

    const counts = useMemo(() => countByPersona(skills), [skills]);
    const visible = useMemo(() => filterSkills(skills, { persona, search }), [skills, persona, search]);
    const context = resolveContextCounts(promptData);
    const activeSkill = promptData?.skill || null;
    const directive = buildDirective({ skill: activeSkill, promptData, values });

    const handleCopyDirective = () => {
        const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null;
        if (!directive || !clipboard || typeof clipboard.writeText !== 'function') return;
        Promise.resolve(clipboard.writeText(directive)).then(
            () => {
                setCopied(true);
                setCopyToken((t) => t + 1);
            },
            () => setCopied(false)
        );
    };

    const contextCounters = [
        { key: 'epics', label: 'Active Epics', value: context.epicsCount, tone: 'text-indigo-300' },
        { key: 'stories', label: 'Active Stories', value: context.storiesCount, tone: 'text-emerald-300' },
        { key: 'invariants', label: 'Invariants', value: context.invariantsCount, tone: 'text-amber-300' },
        { key: 'prd', label: 'PRD Docs', value: context.prdDocsCount, tone: 'text-purple-300' },
    ];

    return (
        <div className="space-y-6">
            {/* ---------------------------------------------------------- *
                Header: what this surface is, and how to narrow it
             * ---------------------------------------------------------- */}
            <section aria-labelledby="workflows-heading" className={`${PANEL} relative overflow-hidden p-6`}>
                <div aria-hidden="true" className="absolute -right-10 -top-10 h-48 w-48 rounded-full bg-indigo-500/10 blur-3xl" />
                <div className="relative z-10 space-y-4">
                    <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                        <div>
                            <div className="mb-2 flex flex-wrap items-center gap-3">
                                <span className="rounded-xl border border-indigo-500/20 bg-indigo-500/10 p-2.5 text-indigo-300">
                                    <Cpu aria-hidden="true" className="h-6 w-6" />
                                </span>
                                <h1 id="workflows-heading" className="text-xl font-bold text-ink">
                                    Database-Backed BMAD Workflows
                                </h1>
                                <span className="rounded-full border border-indigo-500/30 bg-indigo-500/20 px-2.5 py-0.5 text-xs font-medium text-indigo-200">
                                    {`${skills.length} DB Workflows`}
                                </span>
                            </div>
                            <p className="max-w-2xl text-sm text-slate-300">
                                Every slash command and agent skill is stored, versioned and context-resolved inside
                                {' '}
                                <code className="font-mono text-indigo-300">.vibe/project.db</code>
                                {' '}
                                — the catalogue below is whatever <code className="font-mono text-indigo-300">skill_definitions</code> currently holds.
                            </p>
                        </div>

                        <div className="w-full md:w-72">
                            <label htmlFor="workflow-search" className="mb-1.5 block text-xs font-semibold text-slate-300">
                                Search workflows
                            </label>
                            <div className="relative">
                                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                                <input
                                    id="workflow-search"
                                    type="search"
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="Name, persona or role"
                                    className={`${CONTROL_CLASS} pl-9`}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Persona filter chips. `aria-pressed` carries the state a
                        tint alone would hide (WCAG 1.4.1). */}
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="mr-1 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                            <UserCheck aria-hidden="true" className="h-4 w-4" />
                            Persona
                        </span>
                        {PERSONA_FILTERS.map((filter) => {
                            const active = persona === filter.id;
                            return (
                                <button
                                    key={filter.id}
                                    type="button"
                                    data-persona-filter={filter.id}
                                    aria-pressed={active}
                                    onClick={() => setPersona(filter.id)}
                                    title={filter.role}
                                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${active ? CHIP_ON : CHIP_OFF} ${FOCUS_RING}`}
                                >
                                    {filter.label}
                                    <span className="ml-1.5 font-mono text-slate-400">{counts[filter.id] ?? 0}</span>
                                    <span className="sr-only">{` — ${filter.role}`}</span>
                                </button>
                            );
                        })}
                    </div>

                    {loadError && (
                        <p role="alert" className="rounded-xl border border-red-300/30 bg-red-300/10 px-4 py-3 text-xs font-semibold text-red-300">
                            {loadError}
                        </p>
                    )}
                </div>
            </section>

            {/* ---------------------------------------------------------- *
                Vibe Kanban Automated Workflow Matrix Section
             * ---------------------------------------------------------- */}
            <section aria-labelledby="automation-matrix-heading" className={`${PANEL} space-y-4 p-6`}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                    <div>
                        <h2 id="automation-matrix-heading" className="text-base font-bold text-ink flex items-center gap-2">
                            <Sparkles className="h-5 w-5 text-indigo-300" />
                            Vibe Kanban Stage Automation Matrix
                        </h2>
                        <p className="text-xs text-slate-300">
                            Automate AI agent execution when stories move into each Kanban status column.
                        </p>
                    </div>
                </div>

                {/* Four stage cards, so the breakpoints step 1 → 2 → 4 rather
                    than leaving a lone orphan on a three-up row. */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    {STAGE_CARDS.map((stg) => {
                        const cfg = workflowConfigs.find((c) => c.stage === stg.stage) || {
                            stage: stg.stage,
                            workflow_name: stg.defaultWf,
                            runner_agent: DEFAULT_AGENT_ID,
                            runner_model: defaultModelFor(DEFAULT_AGENT_ID),
                            auto_trigger: stg.defaultAuto,
                        };

                        // Both selects render straight off shared/runner-catalog.json,
                        // the same file the API validates against — the two lists this
                        // surface used to hardcode had already drifted from the Kanban
                        // drawer's and from the fallback directly above them.
                        //
                        // These resolved values are for *display* and for the two
                        // runner selects. Controls that change something else send
                        // the stored values back untouched: persisting a resolution
                        // as a side effect of ticking Auto Trigger, or of every
                        // keystroke in the workflow name, would silently rewrite a
                        // runner selection the user never touched.
                        const cfgAgent = resolveAgentId(cfg.runner_agent);
                        const cfgModel = resolveModelId(cfg.runner_model, cfgAgent);

                        return (
                            <div key={stg.stage} className="rounded-xl border border-slate-800 bg-obsidian p-4 space-y-3">
                                <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
                                    <span className="font-mono text-xs font-bold text-indigo-300">{stg.label}</span>
                                    <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={Boolean(cfg.auto_trigger)}
                                            onChange={(e) =>
                                                handleSaveWorkflowConfig(stg.stage, cfg.workflow_name, cfg.runner_agent, cfg.runner_model, e.target.checked)
                                            }
                                            className={`rounded border-slate-700 bg-slate-900 text-indigo-300 ${FOCUS_RING}`}
                                        />
                                        Auto Trigger
                                    </label>
                                </div>

                                <div className="space-y-2 text-xs">
                                    <div>
                                        <label className="block text-slate-300 mb-1">Triggered Workflow</label>
                                        <input
                                            type="text"
                                            value={cfg.workflow_name || stg.defaultWf}
                                            onChange={(e) =>
                                                handleSaveWorkflowConfig(stg.stage, e.target.value, cfg.runner_agent, cfg.runner_model, cfg.auto_trigger)
                                            }
                                            className={`${CONTROL_CLASS} text-xs font-mono`}
                                        />
                                    </div>

                                    <div className="grid grid-cols-2 gap-2">
                                        <div>
                                            <label className="block text-slate-300 mb-1">Agent Runner</label>
                                            <select
                                                value={cfgAgent}
                                                onChange={(e) =>
                                                    // The model travels with the agent, so the saved pair
                                                    // is always one that agent can actually run.
                                                    handleSaveWorkflowConfig(stg.stage, cfg.workflow_name, e.target.value, defaultModelFor(e.target.value), cfg.auto_trigger)
                                                }
                                                className={`${CONTROL_CLASS} text-xs`}
                                            >
                                                {AGENT_OPTIONS.map((opt) => (
                                                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                                                ))}
                                            </select>
                                        </div>

                                        <div>
                                            <label className="block text-slate-300 mb-1">Target Model</label>
                                            <select
                                                value={cfgModel}
                                                onChange={(e) =>
                                                    handleSaveWorkflowConfig(stg.stage, cfg.workflow_name, cfgAgent, e.target.value, cfg.auto_trigger)
                                                }
                                                className={`${CONTROL_CLASS} text-xs`}
                                            >
                                                {modelsForAgent(cfgAgent).map((opt) => (
                                                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </section>

            {/* ---------------------------------------------------------- *
                Catalogue + inspector
             * ---------------------------------------------------------- */}
            <div data-grid="workflows" className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <section aria-labelledby="catalogue-heading" className="space-y-3 lg:col-span-5">
                    <h2 id="catalogue-heading" className="text-sm font-semibold text-slate-300">
                        {`Workflow Catalogue (${visible.length})`}
                    </h2>

                    {visible.length === 0 ? (
                        <p className={`${PANEL} p-6 text-sm text-slate-300`}>
                            No workflows match this filter. Run the BMAD migration to populate
                            {' '}
                            <code className="font-mono text-indigo-300">skill_definitions</code>, or widen the search.
                        </p>
                    ) : (
                        <ul className="max-h-[700px] space-y-3 overflow-y-auto pr-1">
                            {visible.map((skill) => {
                                const isSelected = selected === skill.skill_name;
                                const handle = normalizePersona(skill.persona_name);
                                return (
                                    <li key={skill.id || skill.skill_name}>
                                        <button
                                            type="button"
                                            data-skill={skill.skill_name}
                                            aria-current={isSelected ? 'true' : undefined}
                                            onClick={() => selectSkill(skill.skill_name)}
                                            className={`w-full rounded-xl border p-4 text-left transition-colors ${isSelected ? CARD_ON : CARD_OFF} ${FOCUS_RING}`}
                                        >
                                            <span className="flex items-start justify-between gap-3">
                                                <span className="space-y-1">
                                                    <span className="flex flex-wrap items-center gap-2">
                                                        <span className="font-mono text-sm font-semibold text-indigo-300">
                                                            {`/${skill.skill_name}`}
                                                        </span>
                                                        {handle && (
                                                            <span className="rounded border border-purple-500/30 bg-purple-500/20 px-2 py-0.5 text-xs text-purple-300">
                                                                {`@${handle}`}
                                                            </span>
                                                        )}
                                                    </span>
                                                    {skill.role && (
                                                        <span className="block text-xs text-slate-300">{skill.role}</span>
                                                    )}
                                                </span>
                                                <span className="shrink-0 font-mono text-[10px] text-slate-400">SQLite DB</span>
                                            </span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </section>

                <section aria-labelledby="inspector-heading" className={`${PANEL} space-y-6 p-6 lg:col-span-7`}>
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
                        <div>
                            <h2 id="inspector-heading" className="font-mono text-lg font-bold text-ink">
                                {activeSkill ? `/${activeSkill.skill_name}` : 'Directive Inspector'}
                            </h2>
                            <p className="mt-1 text-xs text-slate-300">
                                {activeSkill
                                    ? (activeSkill.role || 'Database-backed BMAD workflow execution unit')
                                    : 'Select a workflow to resolve its live SQLite context.'}
                            </p>
                        </div>
                        {activeSkill && normalizePersona(activeSkill.persona_name) && (
                            <span className="rounded-full border border-purple-500/30 bg-purple-500/20 px-2.5 py-0.5 text-xs font-medium text-purple-300">
                                {`@${normalizePersona(activeSkill.persona_name)}`}
                            </span>
                        )}
                    </div>

                    {promptError && (
                        <p role="alert" className="rounded-xl border border-red-300/30 bg-red-300/10 px-4 py-3 text-xs font-semibold text-red-300">
                            {promptError}
                        </p>
                    )}

                    {/* Live SQLite context counters (AC #2) */}
                    <div className="space-y-2">
                        <h3 className="text-xs font-semibold text-slate-300">Active Database Context</h3>
                        <div data-grid="context-counts" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                            {contextCounters.map((counter) => (
                                <div key={counter.key} data-counter={counter.key} className={COUNTER}>
                                    <span className="font-mono text-[10px] text-slate-400">{counter.label}</span>
                                    <p className={`text-base font-bold ${counter.tone}`}>{counter.value}</p>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Interactive persona directive template generator (AC #1) */}
                    <div className="space-y-3">
                        <h3 className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                            <Sparkles aria-hidden="true" className="h-4 w-4 text-purple-300" />
                            Directive Template Generator
                        </h3>

                        <div className="space-y-3">
                            {TEMPLATE_FIELDS.map((field) => {
                                const id = `directive-${field.id}`;
                                const controlProps = {
                                    id,
                                    value: typeof values[field.id] === 'string' ? values[field.id] : '',
                                    placeholder: field.placeholder,
                                    'aria-describedby': `${id}-hint`,
                                    onChange: (e) => setValues((prev) => ({ ...prev, [field.id]: e.target.value })),
                                };
                                return (
                                    <div key={field.id} className="space-y-1.5">
                                        <label htmlFor={id} className="block text-xs font-semibold text-slate-300">
                                            {field.label}
                                        </label>
                                        {field.multiline
                                            ? <textarea {...controlProps} className={TEXTAREA_CLASS} />
                                            : <input type="text" {...controlProps} className={CONTROL_CLASS} />}
                                        <p id={`${id}-hint`} className="text-[11px] text-slate-400">{field.hint}</p>
                                    </div>
                                );
                            })}
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                            <button
                                type="button"
                                data-action="copy-directive"
                                onClick={handleCopyDirective}
                                disabled={!directive}
                                className={`flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-400 ${FOCUS_RING}`}
                            >
                                <Play aria-hidden="true" className="h-3.5 w-3.5" />
                                Copy Directive
                            </button>
                            {copied && (
                                <span
                                    data-toast="directive-copied"
                                    role="status"
                                    className="flex items-center gap-2 text-xs font-semibold text-emerald-300"
                                >
                                    <CheckCircle aria-hidden="true" className="h-4 w-4" />
                                    Directive copied to clipboard!
                                </span>
                            )}
                        </div>

                        <div className="space-y-2">
                            <h4 className="flex items-center gap-2 font-mono text-xs text-slate-300">
                                <Code aria-hidden="true" className="h-4 w-4 text-indigo-300" />
                                Assembled Directive Preview
                            </h4>
                            <pre
                                data-directive-preview="true"
                                className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-indigo-500/30 bg-obsidian p-4 font-mono text-xs text-slate-300"
                            >
                                {directive || 'Select a workflow to assemble its persona directive.'}
                            </pre>
                        </div>
                    </div>

                    {/* The prompt the server assembled straight out of SQLite (AC #2) */}
                    <div className="space-y-2">
                        <h3 className="flex items-center justify-between gap-2 font-mono text-xs text-slate-300">
                            <span className="flex items-center gap-2">
                                <Terminal aria-hidden="true" className="h-4 w-4 text-indigo-300" />
                                SQLite Dynamic Prompt &amp; Context Payload
                            </span>
                            <span className="text-indigo-300">Source: skill_definitions</span>
                        </h3>
                        <pre
                            data-assembled-prompt="true"
                            className="max-h-96 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-800 bg-obsidian p-4 font-mono text-xs text-slate-300"
                        >
                            {typeof promptData?.assembledPrompt === 'string'
                                ? promptData.assembledPrompt
                                : 'No prompt resolved yet.'}
                        </pre>
                    </div>
                </section>
            </div>
        </div>
    );
}
