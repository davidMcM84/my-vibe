import React, { useState } from 'react';
import { ShieldCheck, Plus, AlertTriangle } from 'lucide-react';
import Modal, { Field, CONTROL_CLASS, TEXTAREA_CLASS, FOCUS_RING } from './Modal.jsx';

/**
 * Story 3.3 — the Architecture Invariants surface (AC #3, #4, #5).
 *
 * Same shape as `EpicsTab`: the modal flag is local UI state, so every decision
 * the component makes lives in an exported pure helper instead, keeping the
 * validation rules, the POST payload and the category grouping testable with no
 * DOM in play.
 */

/* ------------------------------------------------------------------ *
 * Contracted vocabulary
 * ------------------------------------------------------------------ */

/** The five rule domains AC #3 contracts, in display order. */
export const INVARIANT_CATEGORIES = ['TECH_STACK', 'DATA_MODEL', 'SECURITY', 'API', 'AI_PROTOCOL'];

export const DEFAULT_CATEGORY = 'TECH_STACK';

/** Badge treatments. Every foreground is a `-300` token, clearing WCAG AAA. */
export const CATEGORY_STYLES = {
    TECH_STACK: 'border-indigo-500/20 bg-indigo-500/10 text-indigo-300',
    DATA_MODEL: 'border-purple-500/20 bg-purple-500/10 text-purple-300',
    SECURITY: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300',
    API: 'border-cyan-500/20 bg-cyan-500/10 text-cyan-300',
    AI_PROTOCOL: 'border-amber-500/20 bg-amber-500/10 text-amber-300',
};

const UNKNOWN_CATEGORY_STYLE = 'border-slate-700 bg-slate-800 text-slate-300';

/** Short descriptions so a domain heading is more than an enum name. */
const CATEGORY_BLURBS = {
    TECH_STACK: 'Frameworks, runtimes and versions that must not drift',
    DATA_MODEL: 'Schema, key and persistence rules',
    SECURITY: 'Exposure, authentication and secret-handling rules',
    API: 'Transport, contract and response-shape rules',
    AI_PROTOCOL: 'Rules AI coding agents must follow before mutating code',
};

/* ------------------------------------------------------------------ *
 * Pure helpers
 * ------------------------------------------------------------------ */

const asRows = (value) => (Array.isArray(value) ? value.filter((row) => row && typeof row === 'object') : []);

const text = (value) => {
    if (typeof value === 'string') return value.trim();
    if (value === null || value === undefined) return '';
    if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
    return '';
};

/** Maps free-form input onto one of the contracted domains. */
export function normalizeCategory(value) {
    const category = text(value).toUpperCase();
    return INVARIANT_CATEGORIES.includes(category) ? category : DEFAULT_CATEGORY;
}

/**
 * `rule_title` and `rule_description` are NOT NULL in
 * `architecture_invariants`, so both are required here — `rationale` stays
 * optional exactly as the endpoint treats it (AC #3, #5).
 */
export function validateInvariantForm(values) {
    const v = values && typeof values === 'object' ? values : {};
    const errors = {};
    if (!text(v.rule_title)) errors.rule_title = 'Rule title is required.';
    if (!text(v.rule_description)) errors.rule_description = 'Rule description is required.';
    return { valid: Object.keys(errors).length === 0, errors };
}

/** Exactly the fields `POST /api/invariants` reads — `project_id` is App's. */
export function buildInvariantPayload(values) {
    const v = values && typeof values === 'object' ? values : {};
    return {
        category: normalizeCategory(v.category),
        rule_title: text(v.rule_title),
        rule_description: text(v.rule_description),
        rationale: text(v.rationale),
    };
}

export function submitInvariantForm(values, onCreateInvariant) {
    const { valid, errors } = validateInvariantForm(values);
    if (!valid) return { ok: false, errors, payload: null };
    const payload = buildInvariantPayload(values);
    if (typeof onCreateInvariant === 'function') onCreateInvariant(payload);
    return { ok: true, errors: {}, payload };
}

/**
 * Groups the active rules by domain (AC #3), contracted order first.
 *
 * Rows created before this vocabulary existed carry other categories (the API
 * defaults to `GENERAL`), so any unrecognised domain gets its own trailing
 * group rather than being dropped from the surface.
 */
export function groupInvariantsByCategory(invariants) {
    const rows = asRows(invariants);
    const buckets = new Map();
    for (const row of rows) {
        const category = text(row.category).toUpperCase() || 'UNCATEGORIZED';
        if (!buckets.has(category)) buckets.set(category, []);
        buckets.get(category).push(row);
    }

    const ordered = INVARIANT_CATEGORIES.filter((c) => buckets.has(c));
    const extras = [...buckets.keys()].filter((c) => !INVARIANT_CATEGORIES.includes(c)).sort();

    return [...ordered, ...extras].map((category) => ({
        category,
        blurb: CATEGORY_BLURBS[category] || 'Uncategorised rules recorded before the current domain vocabulary',
        invariants: buckets.get(category),
    }));
}

const categoryStyle = (category) => CATEGORY_STYLES[category] || UNKNOWN_CATEGORY_STYLE;

/* ------------------------------------------------------------------ *
 * Surface
 * ------------------------------------------------------------------ */

const EMPTY_FORM = { category: DEFAULT_CATEGORY, rule_title: '', rule_description: '', rationale: '' };

/**
 * @param {object} props
 * @param {'invariant'|null} [props.initialModal=null] Render seam, matching
 *   `EpicsTab`: events never fire during server rendering, so without it the
 *   dialog markup is unreachable for the accessibility suite. `App.jsx` passes
 *   nothing, so browser behaviour is unchanged.
 */
export default function InvariantsTab({ invariants, onCreateInvariant, initialModal = null }) {
    const groups = groupInvariantsByCategory(invariants);
    const total = groups.reduce((n, g) => n + g.invariants.length, 0);

    const [isOpen, setIsOpen] = useState(initialModal === 'invariant');
    const [form, setForm] = useState(EMPTY_FORM);
    const [errors, setErrors] = useState({});

    const closeModal = () => setIsOpen(false);

    const openModal = () => {
        setErrors({});
        setIsOpen(true);
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        const result = submitInvariantForm(form, onCreateInvariant);
        if (!result.ok) {
            setErrors(result.errors);
            return;
        }
        const res = typeof onCreateInvariant === 'function' ? await onCreateInvariant(result.payload) : null;
        if (res && res.ok === false) {
            setErrors({ rule_title: res.error || 'Failed to create invariant.' });
            return;
        }
        setForm(EMPTY_FORM);
        setErrors({});
        closeModal();
    };

    const field = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                    <p className="mb-1 flex items-center gap-2 text-xs font-semibold tracking-wider text-purple-300 uppercase">
                        <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                        <span>@winston Architectural Rules</span>
                    </p>
                    <h1 className="text-xl font-bold tracking-tight text-ink">Architecture Invariants</h1>
                    <p className="text-xs text-slate-400">
                        System invariants that AI coding agents MUST inspect and follow before modifying code
                    </p>
                </div>
                <button
                    type="button"
                    data-action="new-invariant"
                    onClick={openModal}
                    className={'flex items-center gap-1.5 rounded-lg bg-purple-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg shadow-purple-600/20 transition-colors hover:bg-purple-500 ' + FOCUS_RING}
                >
                    <Plus aria-hidden="true" className="h-4 w-4" />
                    <span>Add Invariant</span>
                </button>
            </div>

            {/* Rules, grouped by domain */}
            {total === 0 ? (
                <section aria-label="Architecture invariants" className="glass-panel rounded-2xl border border-slate-800 p-10 text-center">
                    <ShieldCheck aria-hidden="true" className="mx-auto mb-3 h-8 w-8 text-slate-400" />
                    <h2 className="text-sm font-semibold text-ink">No architecture invariants recorded</h2>
                    <p className="mt-1 text-xs text-slate-400">
                        Add the first rule to give AI agents a safety contract to read before mutating code.
                    </p>
                </section>
            ) : (
                <div className="space-y-6">
                    {groups.map((group) => (
                        <section
                            key={group.category}
                            aria-label={`${group.category} invariants`}
                            className="space-y-3"
                        >
                            <div className="flex flex-wrap items-center gap-3 border-b border-slate-800 pb-2">
                                <h2 className={`rounded border px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase ${categoryStyle(group.category)}`}>
                                    {group.category}
                                </h2>
                                <p className="text-xs text-slate-400">{group.blurb}</p>
                                <span className="ml-auto text-xs font-medium text-slate-300">
                                    {group.invariants.length} {group.invariants.length === 1 ? 'rule' : 'rules'}
                                </span>
                            </div>

                            <ul data-grid="invariants" className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                {group.invariants.map((inv, index) => {
                                    const rationale = text(inv.rationale);
                                    return (
                                        <li
                                            key={inv.id ?? `${group.category}-${index}`}
                                            className="glass-panel space-y-3 rounded-xl border border-slate-800 p-5"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <span className={`rounded border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${categoryStyle(group.category)}`}>
                                                    {group.category}
                                                </span>
                                                <span className="font-mono text-[10px] text-slate-400">{text(inv.id) || '—'}</span>
                                            </div>
                                            <h3 className="text-base font-bold text-ink">{text(inv.rule_title) || 'Untitled rule'}</h3>
                                            <p className="rounded-lg border border-slate-800 bg-obsidian p-3 text-xs text-slate-300">
                                                {text(inv.rule_description) || 'No description recorded.'}
                                            </p>
                                            {rationale && (
                                                <p className="flex items-start gap-1.5 pt-1 text-xs text-slate-400 italic">
                                                    <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                                                    <span>Rationale: {rationale}</span>
                                                </p>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>
                    ))}
                </div>
            )}

            {/* Add Invariant dialog */}
            <Modal
                open={isOpen}
                id="invariant-modal"
                title="Add Architecture Invariant"
                description="Inserted into architecture_invariants and audited to persona_logs."
                icon={ShieldCheck}
                accent="purple"
                submitLabel="Save Invariant"
                onClose={closeModal}
                onSubmit={handleSubmit}
            >
                <Field id="invariant-category" label="Category">
                    <select value={form.category} onChange={field('category')} className={CONTROL_CLASS}>
                        {INVARIANT_CATEGORIES.map((category) => (
                            <option key={category} value={category}>{category}</option>
                        ))}
                    </select>
                </Field>
                <Field id="invariant-title" label="Rule Title" required error={errors.rule_title}>
                    <input
                        type="text"
                        value={form.rule_title}
                        onChange={field('rule_title')}
                        placeholder="e.g. Mandatory SQLite WAL Mode"
                        className={CONTROL_CLASS}
                    />
                </Field>
                <Field id="invariant-description" label="Rule Description" required error={errors.rule_description}>
                    <textarea
                        value={form.rule_description}
                        onChange={field('rule_description')}
                        placeholder="Detailed invariant rule statement..."
                        className={TEXTAREA_CLASS}
                    />
                </Field>
                <Field id="invariant-rationale" label="Rationale" hint="Optional — why this rule must hold.">
                    <input
                        type="text"
                        value={form.rationale}
                        onChange={field('rationale')}
                        placeholder="Why is this invariant essential?"
                        className={CONTROL_CLASS}
                    />
                </Field>
            </Modal>
        </div>
    );
}
