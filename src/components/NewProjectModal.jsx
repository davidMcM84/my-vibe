import React, { useState } from 'react';
import { Database, FolderPlus, Layers, Sparkles } from 'lucide-react';
import Modal, { CONTROL_CLASS, TEXTAREA_CLASS, Field } from './Modal.jsx';

/**
 * The project scaffolding dialog reached from the header's "New Project"
 * action (Story 3.6, AC #1).
 *
 * Built on the shared `Modal` primitive rather than its own overlay, so it
 * inherits one Escape handler, one Tab trap, one backdrop dismissal and one
 * focus-return contract instead of a second hand-rolled copy of each. That
 * conversion is what clears the last two focus-outline overrides and the last
 * two-tone panels recorded against this component in the deferred-work ledger.
 *
 * As in `EpicsTab`, every decision worth testing lives in an exported pure
 * function: the component holds only the form state, and the zero-dependency
 * suite drives `initializeProject` with an injected `fetchImpl` rather than
 * mounting anything.
 */

/** AC #2 contracts this exact endpoint. */
export const INIT_ENDPOINT = '/api/projects/init';

/* ------------------------------------------------------------------ *
 * Pure form helpers
 * ------------------------------------------------------------------ */

/**
 * AC #5: Project Name is the one required field. Vision is optional and may
 * never be the reason a submission is rejected.
 */
export function validateProjectForm(values) {
    const v = values && typeof values === 'object' ? values : {};
    const errors = {};
    const name = typeof v.name === 'string' ? v.name.trim() : '';
    if (!name) errors.name = 'Project name is required';
    return { valid: Object.keys(errors).length === 0, errors };
}

/**
 * The wire body for `POST /api/projects/init` — exactly `{ name, vision }`.
 *
 * An absent vision serialises as `''` rather than `undefined`: `JSON.stringify`
 * drops undefined keys, so the endpoint would receive a body missing the field
 * entirely rather than an explicitly empty one.
 */
export function buildProjectPayload(values) {
    const v = values && typeof values === 'object' ? values : {};
    return {
        name: typeof v.name === 'string' ? v.name.trim() : '',
        vision: typeof v.vision === 'string' ? v.vision.trim() : '',
    };
}

/**
 * The created project row, or `null` when the body carries none.
 *
 * `POST /api/projects/init` answers `{ project, sprintId, … }` today while the
 * entity routes answer the `{ ok, data }` envelope; both shapes are accepted so
 * a later migration of this route cannot silently break AC #4. A row without an
 * `id` is treated as absent — `onProjectCreated` sets `currentProjectId` from
 * it, and an id-less row would blank the project switcher.
 */
export function extractCreatedProject(payload) {
    if (!payload || typeof payload !== 'object') return null;
    const candidates = [payload.project, payload.data && payload.data.project, payload.data];
    for (const candidate of candidates) {
        if (candidate && !Array.isArray(candidate) && typeof candidate === 'object' && typeof candidate.id === 'string' && candidate.id) {
            return candidate;
        }
    }
    return null;
}

/**
 * The message to show for a failed initialization.
 *
 * Reads `error` from both the `{ ok: false, error }` envelope and the bare
 * `{ error }` shape, falling back to the status line so a bodiless 502 from a
 * proxy still reads as something other than silence.
 */
export function readErrorMessage(payload, status) {
    const message = payload && typeof payload === 'object' && typeof payload.error === 'string'
        ? payload.error.trim()
        : '';
    if (message) return message;
    return `Project initialization failed with status ${status}`;
}

const failure = (error, errors = {}) => ({ ok: false, errors, error, project: null });

/**
 * Validate → POST → unwrap → announce.
 *
 * The callbacks fire ONLY on a 2xx whose body actually carries a project row.
 * A 400 from the server's own name guard, an offline backend, an unparseable
 * body and a success envelope with no project are all failures: announcing any
 * of them would select a project that does not exist and close the modal over
 * the error that explains why.
 *
 * `onProjectCreated` runs before `onClose` — closing first unmounts the surface
 * before the new project is selected (AC #4).
 *
 * `fetchImpl` is injected so the zero-dependency suite can drive every branch
 * without spawning a server.
 */
export async function initializeProject(values, options) {
    const { fetchImpl, onProjectCreated, onClose } = options && typeof options === 'object' ? options : {};

    const { valid, errors } = validateProjectForm(values);
    if (!valid) return { ok: false, errors, error: null, project: null };

    const doFetch = typeof fetchImpl === 'function' ? fetchImpl : (typeof fetch === 'function' ? fetch : null);
    if (!doFetch) return failure('No fetch implementation available');

    try {
        const res = await doFetch(INIT_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(buildProjectPayload(values)),
        });

        let payload = null;
        if (res && typeof res.json === 'function') {
            try {
                payload = await res.json();
            } catch (jsonErr) {
                return failure(jsonErr?.message || 'Failed to parse the response body');
            }
        }

        if (!res || !res.ok) return failure(readErrorMessage(payload, res ? res.status : 0));

        const project = extractCreatedProject(payload);
        if (!project) return failure('The server reported success but returned no project row');

        if (typeof onProjectCreated === 'function') onProjectCreated(project);
        if (typeof onClose === 'function') onClose();
        return { ok: true, errors: {}, error: null, project };
    } catch (err) {
        return failure(err?.message || 'Network request failed');
    }
}

/* ------------------------------------------------------------------ *
 * Component
 * ------------------------------------------------------------------ */

const EMPTY_FORM = { name: '', vision: '' };

/**
 * @param {object}   props
 * @param {boolean}  props.isOpen
 * @param {Function} props.onClose
 * @param {Function} props.onProjectCreated  receives the created project row
 * @param {object}   [props.initialValues]   render seams. Effects and events
 * @param {object}   [props.initialErrors]   never run under
 * @param {string}   [props.initialError]    `renderToStaticMarkup`, so without
 * @param {boolean}  [props.initialSubmitting] these the error and loading
 *   states would be unreachable for the accessibility suite. All four default
 *   to the pristine state and `App.jsx` passes none of them, so browser
 *   behaviour is unchanged.
 */
export default function NewProjectModal({
    isOpen = false,
    onClose,
    onProjectCreated,
    initialValues = null,
    initialErrors = null,
    initialError = '',
    initialSubmitting = false,
}) {
    const [values, setValues] = useState(() => ({
        ...EMPTY_FORM,
        ...(initialValues && typeof initialValues === 'object' ? initialValues : {}),
    }));
    const [errors, setErrors] = useState(() =>
        (initialErrors && typeof initialErrors === 'object' ? initialErrors : {})
    );
    const [serverError, setServerError] = useState(typeof initialError === 'string' ? initialError : '');
    const [submitting, setSubmitting] = useState(!!initialSubmitting);

    const setField = (field) => (event) => {
        const next = event?.target?.value ?? '';
        setValues((prev) => ({ ...prev, [field]: next }));
        // Clear the field's error as soon as the user answers it, rather than
        // leaving a stale "required" notice under a filled-in input.
        setErrors((prev) => {
            if (!prev[field]) return prev;
            const next = { ...prev };
            delete next[field];
            return next;
        });
    };

    // Dismissal keeps whatever was typed — an accidental Escape should not cost
    // a paragraph of vision statement — but drops the stale notices.
    const handleClose = () => {
        setErrors({});
        setServerError('');
        if (typeof onClose === 'function') onClose();
    };

    const handleSubmit = async (event) => {
        event?.preventDefault?.();
        if (submitting) return;

        setServerError('');
        setSubmitting(true);
        const result = await initializeProject(values, {
            onProjectCreated,
            // AC #4: reset the inputs, THEN close. The reset runs inside the
            // success path only, so a rejected attempt keeps what was typed.
            onClose: () => {
                setValues({ ...EMPTY_FORM });
                setErrors({});
                setServerError('');
                if (typeof onClose === 'function') onClose();
            },
        });
        setSubmitting(false);

        if (!result.ok) {
            setErrors(result.errors || {});
            setServerError(result.error || '');
        }
    };

    return (
        <Modal
            open={isOpen}
            id="new-project"
            title="Initialize New Project"
            description="Scaffolds an isolated SQLite context, an initial sprint, a starter epic and story, and regenerates MYVIBE.md."
            icon={FolderPlus}
            accent="indigo"
            width="max-w-lg"
            submitLabel={submitting ? 'Initializing...' : 'Initialize Project'}
            submitIcon={Sparkles}
            submitDisabled={submitting}
            onClose={handleClose}
            onSubmit={handleSubmit}
        >
            {serverError && (
                <div
                    data-error="server"
                    role="alert"
                    className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] font-semibold text-red-300"
                >
                    {serverError}
                </div>
            )}

            <Field id="new-project-name" label="Project Name" required error={errors.name}>
                <input
                    type="text"
                    value={values.name}
                    onChange={setField('name')}
                    placeholder="e.g. My Next-Gen Vibe App"
                    className={CONTROL_CLASS}
                />
            </Field>

            <Field
                id="new-project-vision"
                label="Product Vision / Goal"
                hint="Optional. Stored on the project row and echoed into the seeded project context."
            >
                <textarea
                    value={values.vision}
                    onChange={setField('vision')}
                    placeholder="Describe the product vision and high-level deliverables..."
                    className={TEXTAREA_CLASS}
                />
            </Field>

            {/* What the transaction actually writes (AC #2, AD-6) — stated so the
                action is not a black box before it commits. */}
            <div className="space-y-1.5 rounded-xl border border-slate-800 bg-obsidian p-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300">
                    <Database aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>DB-Backed BMAD Auto-Seeding</span>
                </div>
                <p className="flex items-start gap-2 text-[11px] text-slate-300">
                    <Layers aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-300" />
                    <span>
                        One transaction seeds{' '}
                        <code className="font-mono text-indigo-300">system_context</code>,{' '}
                        <code className="font-mono text-indigo-300">Sprint 1</code>, a starter{' '}
                        <code className="font-mono text-indigo-300">EPIC</code> and{' '}
                        <code className="font-mono text-indigo-300">STORY</code>, and a{' '}
                        <code className="font-mono text-indigo-300">@john</code> audit row — then regenerates the
                        MYVIBE.md master prompt.
                    </span>
                </p>
            </div>
        </Modal>
    );
}
