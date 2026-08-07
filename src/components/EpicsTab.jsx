import React, { useState } from 'react';
import { Layers, Plus, FileText, Tag, User, AlertTriangle, CheckCircle2 } from 'lucide-react';
import Modal, { Field, CONTROL_CLASS, TEXTAREA_CLASS, FOCUS_RING } from './Modal.jsx';
import { epicClosure, isEpicClosed } from '../epic-status.js';

/**
 * Story 3.3 — the Epics & Stories management surface (AC #1, #2, #5).
 *
 * The modal open/closed flags are genuinely local UI state, so unlike `Header`
 * and `OverviewTab` this component cannot be hook-free. Every *decision* it
 * makes therefore lives in one of the exported pure helpers below, which is
 * what makes the validation rules, the exact POST payloads and the epic/story
 * grouping testable without a DOM.
 */

/* ------------------------------------------------------------------ *
 * Contracted vocabularies
 * ------------------------------------------------------------------ */

/** The five BMAD personas a story may be assigned to (AC #1). */
export const PERSONA_OPTIONS = [
    { handle: 'amelia', role: 'Senior Developer' },
    { handle: 'winston', role: 'System Architect' },
    { handle: 'mary', role: 'Business Analyst' },
    { handle: 'john', role: 'Product Manager' },
    { handle: 'paige', role: 'Tech Writer' },
];

export const DEFAULT_PERSONA = 'amelia';

export const EPIC_PRIORITIES = [
    { value: 1, label: 'P1 — Critical path' },
    { value: 2, label: 'P2 — Standard' },
    { value: 3, label: 'P3 — Opportunistic' },
];

export const DEFAULT_EPIC_PRIORITY = 2;

/** Story status badges. Every foreground is a `-300` token, clearing AAA. */
export const STORY_STATUS_STYLES = {
    DONE: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300',
    IN_PROGRESS: 'border-indigo-500/20 bg-indigo-500/10 text-indigo-300',
    IN_REVIEW: 'border-amber-500/20 bg-amber-500/10 text-amber-300',
    READY_FOR_DEV: 'border-sky-500/20 bg-sky-500/10 text-sky-300',
    BACKLOG: 'border-slate-700 bg-slate-800 text-slate-300',
};

const UNKNOWN_STATUS_STYLE = 'border-slate-700 bg-slate-800 text-slate-300';

/**
 * The epic's own status badge (STORY-706 AC #1) — the transition the Close Epic
 * button causes has to be visible on the surface that caused it.
 *
 * Unlike the story vocabulary this is not a catalogue: `epics.status` is free
 * text, so only the closed spellings get their own token and everything else
 * (BACKLOG, IN_PROGRESS, DONE, whatever the SQL console wrote) renders in the
 * neutral one, verbatim.
 */
const epicStatusStyle = (status) =>
    (isEpicClosed(status) ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300' : UNKNOWN_STATUS_STYLE);

/* ------------------------------------------------------------------ *
 * Pure helpers
 * ------------------------------------------------------------------ */

const asRows = (value) => (Array.isArray(value) ? value.filter((row) => row && typeof row === 'object') : []);

/** Trims anything to a string; `null` / `undefined` collapse to `''`. */
const text = (value) => {
    if (typeof value === 'string') return value.trim();
    if (value === null || value === undefined) return '';
    if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
    return '';
};

/**
 * `POST /api/epics` rejects any priority that is not `Number.isInteger`, and a
 * `<select>` hands back its value as a string — so `"2"` must never reach the
 * wire. Out-of-range and unparseable values fall back to the default rather
 * than producing a 400 the user cannot act on.
 */
export function toPriority(value) {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed >= 1 && parsed <= 5 ? parsed : DEFAULT_EPIC_PRIORITY;
}

/** Normalises `@Winston` / `  MARY ` to a handle the dropdown actually offers. */
export function normalizePersonaHandle(value) {
    const handle = text(value).replace(/^@+/, '').toLowerCase();
    return PERSONA_OPTIONS.some((p) => p.handle === handle) ? handle : DEFAULT_PERSONA;
}

/**
 * AC #5 enforces a non-empty Title and Summary. Title is also a server-side
 * requirement; Summary is a deliberate client-side floor — an epic with no
 * summary is accepted by the API but is useless as requirements context.
 */
export function validateEpicForm(values) {
    const v = values && typeof values === 'object' ? values : {};
    const errors = {};
    if (!text(v.title)) errors.title = 'Epic title is required.';
    if (!text(v.summary)) errors.summary = 'Epic summary is required.';
    return { valid: Object.keys(errors).length === 0, errors };
}

/** Exactly the fields `POST /api/epics` reads — `project_id` is App's to add. */
export function buildEpicPayload(values) {
    const v = values && typeof values === 'object' ? values : {};
    return { title: text(v.title), summary: text(v.summary), priority: toPriority(v.priority) };
}

/**
 * Validate, then build, then hand the payload to the caller. Returns the
 * outcome instead of throwing so the component can render field errors.
 */
export function submitEpicForm(values, onCreateEpic) {
    const { valid, errors } = validateEpicForm(values);
    if (!valid) return { ok: false, errors, payload: null };
    const payload = buildEpicPayload(values);
    if (typeof onCreateEpic === 'function') onCreateEpic(payload);
    return { ok: true, errors: {}, payload };
}

/**
 * `POST /api/stories` requires epic_id, title, user_story_text and
 * acceptance_criteria to be non-empty, and 400s if the epic does not exist.
 * All four are checked here so the user gets a field-anchored message instead
 * of a silent failure.
 */
export function validateStoryForm(values, epics) {
    const v = values && typeof values === 'object' ? values : {};
    const epicRows = asRows(epics);
    const errors = {};

    const epicId = text(v.epic_id);
    if (epicRows.length === 0) {
        errors.epic_id = 'Create an epic before adding a story.';
    } else if (!epicId) {
        errors.epic_id = 'Select the parent epic.';
    } else if (!epicRows.some((e) => e.id != null && String(e.id) === epicId)) {
        // guarding on `e.id != null` first: without it an epic row with no id
        // would match a story whose epic_id is also absent
        errors.epic_id = 'Select an epic that still exists.';
    }

    if (!text(v.title)) errors.title = 'Story title is required.';
    if (!text(v.user_story_text)) errors.user_story_text = 'User story text is required.';
    if (!text(v.acceptance_criteria)) errors.acceptance_criteria = 'Acceptance criteria are required.';

    return { valid: Object.keys(errors).length === 0, errors };
}

/** Exactly the fields `POST /api/stories` reads. */
export function buildStoryPayload(values) {
    const v = values && typeof values === 'object' ? values : {};
    return {
        epic_id: text(v.epic_id),
        title: text(v.title),
        user_story_text: text(v.user_story_text),
        acceptance_criteria: text(v.acceptance_criteria),
        assigned_persona: normalizePersonaHandle(v.assigned_persona),
    };
}

export function submitStoryForm(values, epics, onCreateStory) {
    const { valid, errors } = validateStoryForm(values, epics);
    if (!valid) return { ok: false, errors, payload: null };
    const payload = buildStoryPayload(values);
    if (typeof onCreateStory === 'function') onCreateStory(payload);
    return { ok: true, errors: {}, payload };
}

/**
 * The epic → stories breakdown behind AC #1.
 *
 * Returns `orphanStories` alongside the groups: `GET /api/stories` LEFT JOINs
 * its epic, so a story whose epic was deleted still arrives and would
 * otherwise disappear from this surface entirely.
 */
export function groupStoriesByEpic(epics, stories) {
    const epicRows = asRows(epics);
    const storyRows = asRows(stories);
    const claimed = new Set();

    const groups = epicRows.map((epic, index) => {
        const owned = epic.id == null
            ? []
            : storyRows.filter((s) => s.epic_id != null && String(s.epic_id) === String(epic.id));
        owned.forEach((s) => claimed.add(s));
        return {
            id: epic.id ?? epic.epic_key ?? `epic-${index}`,
            key: epic.epic_key || 'EPIC-?',
            title: epic.title || 'Untitled Epic',
            summary: text(epic.summary),
            status: text(epic.status),
            priority: toPriority(epic.priority),
            stories: owned,
        };
    });

    return { groups, orphanStories: storyRows.filter((s) => !claimed.has(s)) };
}

// `status` reaches here already resolved, so the lookup always hits a catalogued
// id. hasOwnProperty rather than a bare index anyway: a raw column value of
// `constructor` or `toString` would otherwise return a *function* off the
// prototype, which is truthy, skips the `||` fallback and lands in className.
const statusStyle = (status) =>
    (Object.prototype.hasOwnProperty.call(STORY_STATUS_STYLES, status) && STORY_STATUS_STYLES[status]) || UNKNOWN_STATUS_STYLE;

/* ------------------------------------------------------------------ *
 * Story card — shared by the epic groups and the unassigned panel
 * ------------------------------------------------------------------ */

function StoryCard({ story }) {
    // Deliberately the RAW value, not resolveStatus(). Unlike the board — where
    // an unrecognised status would drop the card out of every lane and leave the
    // "Move state" select posting the wrong option — this badge is a read-only
    // diagnostic. Showing `WEIRD` verbatim tells the reader the row is odd;
    // relabelling it `BACKLOG` would hide exactly what they came here to see.
    // Pinned by "an unknown story status still renders with a readable badge".
    const status = text(story.status) || 'BACKLOG';
    const persona = normalizePersonaHandle(story.assigned_persona) || DEFAULT_PERSONA;
    const quote = text(story.user_story_text);

    return (
        <li className="space-y-2 rounded-xl border border-slate-800 bg-obsidian p-4 transition-colors hover:border-slate-700">
            <div className="flex items-center justify-between gap-2">
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-300">
                    {text(story.story_key) || 'STORY-?'}
                </span>
                <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${statusStyle(status)}`}>
                    {status}
                </span>
            </div>
            {/* h3, not h4: the epic panel above is an h2 and no level may be skipped. */}
            <h3 className="text-sm font-semibold text-ink">{text(story.title) || 'Untitled Story'}</h3>
            {quote && <p className="line-clamp-2 text-xs text-slate-300 italic">&ldquo;{quote}&rdquo;</p>}
            <p className="flex items-center gap-1.5 border-t border-slate-800 pt-2 text-[11px] text-slate-400">
                <User aria-hidden="true" className="h-3 w-3" />
                <span>Assigned: @{persona}</span>
            </p>
        </li>
    );
}

/* ------------------------------------------------------------------ *
 * Surface
 * ------------------------------------------------------------------ */

const EMPTY_EPIC_FORM = { title: '', summary: '', priority: String(DEFAULT_EPIC_PRIORITY) };

/**
 * @param {object} props
 * @param {Function} [props.onCloseEpic] STORY-706 AC #1 — called with the
 *   epic's id when its Close Epic button is pressed. The owner turns that into
 *   the `PUT /api/epics/:id` that writes `COMPLETE`; this surface only decides
 *   whether the control is live.
 * @param {'epic'|'story'|null} [props.initialModal=null] Render seam. Effects
 *   and events never run during server rendering, so without this the dialog
 *   markup would be unreachable for the accessibility suite. `App.jsx` renders
 *   `<EpicsTab>` with no such prop, so browser behaviour is unchanged.
 */
export default function EpicsTab({ epics, stories, onCreateEpic, onCreateStory, onCloseEpic, initialModal = null }) {
    const epicRows = asRows(epics);
    const { groups, orphanStories } = groupStoriesByEpic(epics, stories);

    const [openModal, setOpenModal] = useState(initialModal);
    const [epicForm, setEpicForm] = useState(EMPTY_EPIC_FORM);
    const [epicErrors, setEpicErrors] = useState({});
    const [storyForm, setStoryForm] = useState(() => ({
        epic_id: asRows(epics)[0]?.id ?? '',
        title: '',
        user_story_text: '',
        acceptance_criteria: '',
        assigned_persona: DEFAULT_PERSONA,
    }));
    const [storyErrors, setStoryErrors] = useState({});

    const closeModal = () => setOpenModal(null);

    const openEpicModal = () => {
        setEpicErrors({});
        setOpenModal('epic');
    };

    const openStoryModal = () => {
        setStoryErrors({});
        // Re-seed the parent epic each time: epics loaded (or created) after
        // mount would otherwise never become selectable.
        setStoryForm((prev) => {
            const isValidEpic = epicRows.some((e) => String(e.id) === String(prev.epic_id));
            return { ...prev, epic_id: isValidEpic ? prev.epic_id : (epicRows[0]?.id ?? '') };
        });
        setOpenModal('story');
    };

    const handleEpicSubmit = async (event) => {
        event.preventDefault();
        const result = submitEpicForm(epicForm, onCreateEpic);
        if (!result.ok) {
            setEpicErrors(result.errors);
            return;
        }
        const res = typeof onCreateEpic === 'function' ? await onCreateEpic(result.payload) : null;
        if (res && res.ok === false) {
            setEpicErrors({ title: res.error || 'Failed to create epic.' });
            return;
        }
        setEpicForm(EMPTY_EPIC_FORM);
        setEpicErrors({});
        closeModal();
    };

    const handleStorySubmit = async (event) => {
        event.preventDefault();
        const result = submitStoryForm(storyForm, epicRows, onCreateStory);
        if (!result.ok) {
            setStoryErrors(result.errors);
            return;
        }
        const res = typeof onCreateStory === 'function' ? await onCreateStory(result.payload) : null;
        if (res && res.ok === false) {
            setStoryErrors({ title: res.error || 'Failed to create story.' });
            return;
        }
        // The parent epic is intentionally kept: adding several stories to the
        // same epic in a row is the common case.
        setStoryForm((prev) => ({ ...prev, title: '', user_story_text: '', acceptance_criteria: '' }));
        setStoryErrors({});
        closeModal();
    };

    const epicField = (key) => (event) => setEpicForm((prev) => ({ ...prev, [key]: event.target.value }));
    const storyField = (key) => (event) => setStoryForm((prev) => ({ ...prev, [key]: event.target.value }));

    const hasEpics = epicRows.length > 0;

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                    <p className="mb-1 flex items-center gap-2 text-xs font-semibold tracking-wider text-indigo-300 uppercase">
                        <Layers aria-hidden="true" className="h-4 w-4" />
                        <span>@mary Requirements Backlog</span>
                    </p>
                    <h1 className="text-xl font-bold tracking-tight text-ink">Epics &amp; Requirements Management</h1>
                    <p className="text-xs text-slate-400">
                        Structure requirements into Epics and User Stories persisted directly in SQLite database tables
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        data-action="new-epic"
                        onClick={openEpicModal}
                        className={'flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 ' + FOCUS_RING}
                    >
                        <Plus aria-hidden="true" className="h-4 w-4" />
                        <span>New Epic</span>
                    </button>
                    <button
                        type="button"
                        data-action="new-story"
                        onClick={openStoryModal}
                        disabled={!hasEpics}
                        // POST /api/stories requires an existing epic_id, so with
                        // no epics the action cannot succeed and is not offered.
                        title={hasEpics ? undefined : 'Create an epic first'}
                        className={'flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg shadow-indigo-600/20 transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-400 disabled:shadow-none ' + FOCUS_RING}
                    >
                        <Plus aria-hidden="true" className="h-4 w-4" />
                        <span>New Story</span>
                    </button>
                </div>
            </div>

            {/* Epics list */}
            {!hasEpics ? (
                <section aria-label="Epics" className="glass-panel rounded-2xl border border-slate-800 p-10 text-center">
                    <Layers aria-hidden="true" className="mx-auto mb-3 h-8 w-8 text-slate-400" />
                    <h2 className="text-sm font-semibold text-ink">No epics yet</h2>
                    <p className="mt-1 text-xs text-slate-400">
                        Create the first epic to start structuring requirements in <code className="font-mono text-indigo-300">.vibe/project.db</code>.
                    </p>
                </section>
            ) : (
                <div className="space-y-6">
                    {groups.map((group) => (
                        <section
                            key={group.id}
                            aria-label={`Epic ${group.key}: ${group.title}`}
                            className="glass-panel space-y-4 rounded-2xl border border-slate-800 p-6"
                        >
                            <div className="flex flex-col justify-between gap-2 border-b border-slate-800 pb-3 sm:flex-row sm:items-center">
                                <div className="flex items-center gap-3">
                                    <span className="rounded-md border border-indigo-500/20 bg-indigo-500/10 px-2.5 py-1 font-mono text-xs font-bold text-indigo-300">
                                        {group.key}
                                    </span>
                                    <div>
                                        <h2 className="text-lg font-bold text-ink">{group.title}</h2>
                                        {group.summary && <p className="text-xs text-slate-400">{group.summary}</p>}
                                    </div>
                                </div>
                                <div className="flex items-center gap-3">
                                    <span className="rounded border border-slate-800 bg-obsidian px-2 py-0.5 text-[10px] font-semibold tracking-wider text-slate-300 uppercase">
                                        Priority P{group.priority}
                                    </span>
                                    {group.status && (
                                        <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase ${epicStatusStyle(group.status)}`}>
                                            {group.status}
                                        </span>
                                    )}
                                    <span className="text-xs font-medium text-indigo-300">
                                        {group.stories.length} {group.stories.length === 1 ? 'Story' : 'Stories'}
                                    </span>
                                    {(() => {
                                        // STORY-706 AC #1. The guard is the client's alone —
                                        // `PUT /api/epics/:id` stays permissive, because the SQL
                                        // console and the workflow engine legitimately set any
                                        // status at any time.
                                        const closure = epicClosure(group.status, group.stories);
                                        return (
                                            <button
                                                type="button"
                                                data-action="close-epic"
                                                // The key, not just the title: several epics can
                                                // share a title, and the accessible name is what
                                                // tells a screen-reader user *which* card's
                                                // control they have landed on.
                                                aria-label={`Close Epic ${group.key}: ${group.title}`}
                                                title={closure.reason || undefined}
                                                disabled={!closure.closable}
                                                onClick={() => {
                                                    if (typeof onCloseEpic === 'function') onCloseEpic(group.id);
                                                }}
                                                // Written as a conditional rather than with
                                                // Tailwind's `disabled:` variants on purpose: the
                                                // literal `disabled:` in a class list is
                                                // indistinguishable from the real attribute to
                                                // anything reading the rendered tag.
                                                className={
                                                    'flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors '
                                                    + (closure.closable
                                                        ? 'cursor-pointer border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 '
                                                        // text-slate-400, not the -500 a disabled
                                                        // control would normally take: -500 is
                                                        // 4.08:1 on obsidian and the surface holds
                                                        // an AAA floor.
                                                        : 'cursor-not-allowed border-slate-800 bg-slate-800/50 text-slate-400 ')
                                                    + FOCUS_RING
                                                }
                                            >
                                                <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                                                <span>Close Epic</span>
                                            </button>
                                        );
                                    })()}
                                </div>
                            </div>

                            {group.stories.length === 0 ? (
                                <p className="flex items-center gap-2 rounded-xl border border-dashed border-slate-800 p-4 text-xs text-slate-400">
                                    <FileText aria-hidden="true" className="h-4 w-4" />
                                    <span>No stories in this epic yet.</span>
                                </p>
                            ) : (
                                <ul data-grid="stories" className="grid grid-cols-1 gap-3 pt-2 md:grid-cols-2">
                                    {group.stories.map((story, index) => (
                                        <StoryCard key={story.id ?? story.story_key ?? index} story={story} />
                                    ))}
                                </ul>
                            )}
                        </section>
                    ))}
                </div>
            )}

            {/* Stories whose epic no longer exists — surfaced, never dropped */}
            {orphanStories.length > 0 && (
                <section aria-label="Unassigned stories" className="glass-panel space-y-4 rounded-2xl border border-amber-500/20 p-6">
                    <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
                        <AlertTriangle aria-hidden="true" className="h-4 w-4 text-amber-300" />
                        <h2 className="text-sm font-bold text-ink">Unassigned Stories</h2>
                        <span className="text-xs text-slate-400">
                            {orphanStories.length} not reachable from any epic
                        </span>
                    </div>
                    <ul data-grid="stories" className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        {orphanStories.map((story, index) => (
                            <StoryCard key={story.id ?? story.story_key ?? index} story={story} />
                        ))}
                    </ul>
                </section>
            )}

            {/* New Epic dialog */}
            <Modal
                open={openModal === 'epic'}
                id="epic-modal"
                title="Create New Epic"
                description="Inserted into the epics table with an auto-allocated EPIC key."
                icon={Layers}
                accent="indigo"
                submitLabel="Save Epic"
                onClose={closeModal}
                onSubmit={handleEpicSubmit}
            >
                <Field id="epic-title" label="Epic Title" required error={epicErrors.title}>
                    <input
                        type="text"
                        value={epicForm.title}
                        onChange={epicField('title')}
                        placeholder="e.g. User Authentication &amp; Authorization"
                        className={CONTROL_CLASS}
                    />
                </Field>
                <Field id="epic-summary" label="Summary" required error={epicErrors.summary}>
                    <textarea
                        value={epicForm.summary}
                        onChange={epicField('summary')}
                        placeholder="High level description of epic objectives..."
                        className={TEXTAREA_CLASS}
                    />
                </Field>
                <Field id="epic-priority" label="Priority" hint="P1 is worked first.">
                    <select value={epicForm.priority} onChange={epicField('priority')} className={CONTROL_CLASS}>
                        {EPIC_PRIORITIES.map((p) => (
                            <option key={p.value} value={p.value}>{p.label}</option>
                        ))}
                    </select>
                </Field>
            </Modal>

            {/* New Story dialog */}
            <Modal
                open={openModal === 'story'}
                id="story-modal"
                title="Create User Story"
                description="Inserted into the stories table and audited to persona_logs."
                icon={Tag}
                accent="indigo"
                submitLabel="Save Story to SQLite"
                width="max-w-lg"
                onClose={closeModal}
                onSubmit={handleStorySubmit}
            >
                <Field id="story-epic" label="Parent Epic" required error={storyErrors.epic_id}>
                    <select value={storyForm.epic_id} onChange={storyField('epic_id')} className={CONTROL_CLASS}>
                        <option value="">Select an epic…</option>
                        {epicRows.map((epic, index) => (
                            <option key={epic.id ?? index} value={epic.id ?? ''}>
                                {epic.epic_key || 'EPIC-?'}: {epic.title || 'Untitled Epic'}
                            </option>
                        ))}
                    </select>
                </Field>
                <Field id="story-title" label="Story Title" required error={storyErrors.title}>
                    <input
                        type="text"
                        value={storyForm.title}
                        onChange={storyField('title')}
                        placeholder="e.g. SQLite DDL Schema &amp; Seeder"
                        className={CONTROL_CLASS}
                    />
                </Field>
                <Field id="story-user-story" label="User Story Text" required error={storyErrors.user_story_text}>
                    <textarea
                        value={storyForm.user_story_text}
                        onChange={storyField('user_story_text')}
                        placeholder="As a [role] I want [feature] So that [benefit]"
                        className={TEXTAREA_CLASS}
                    />
                </Field>
                <Field id="story-acceptance" label="Acceptance Criteria" required error={storyErrors.acceptance_criteria}>
                    <textarea
                        value={storyForm.acceptance_criteria}
                        onChange={storyField('acceptance_criteria')}
                        placeholder="Given... When... Then..."
                        className={TEXTAREA_CLASS}
                    />
                </Field>
                <Field id="story-persona" label="Assigned AI Persona">
                    <select
                        value={storyForm.assigned_persona}
                        onChange={storyField('assigned_persona')}
                        className={CONTROL_CLASS}
                    >
                        {PERSONA_OPTIONS.map((p) => (
                            <option key={p.handle} value={p.handle}>@{p.handle} ({p.role})</option>
                        ))}
                    </select>
                </Field>
            </Modal>
        </div>
    );
}
