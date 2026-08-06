import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

/**
 * The accessible dialog shared by the Epic, Story and Invariant creation forms
 * (Story 3.3, AC #5).
 *
 * The keyboard contract lives in the exported pure `handleDialogKeyDown` rather
 * than inside the component, mirroring `Header.handleTabKeyDown`: the zero-
 * dependency test suite has no DOM, so behaviour that must be *driven* has to
 * be reachable without mounting anything.
 */

/* ------------------------------------------------------------------ *
 * Shared class strings
 *
 * Tailwind extracts class names statically, so every utility below is a
 * complete literal. Nothing here may be assembled from a template variable.
 * ------------------------------------------------------------------ */

/** The focus ring contracted by Story 3.1 for every interactive element. */
export const FOCUS_RING =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:ring-offset-obsidian';

/** Text inputs, textareas and selects inside a dialog. */
export const CONTROL_CLASS =
    'w-full rounded-lg border border-slate-700 bg-obsidian px-3 py-2 text-sm text-ink placeholder:text-slate-400 ' +
    'transition-colors hover:border-slate-600 ' + FOCUS_RING;

export const TEXTAREA_CLASS = CONTROL_CLASS + ' h-24 resize-y';

const CANCEL_CLASS =
    'rounded-lg px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-ink ' + FOCUS_RING;

const CLOSE_CLASS =
    'rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-ink ' + FOCUS_RING;

/**
 * The two accent treatments. Epics and stories are indigo (@amelia's surface),
 * invariants are purple (@winston's). The focus ring stays indigo everywhere:
 * Story 3.1 contracted one ring colour for the whole dashboard.
 */
const ACCENTS = {
    indigo: {
        border: 'border-indigo-500/30',
        icon: 'border-indigo-500/20 bg-indigo-500/10 text-indigo-300',
        submit: 'rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 ' + FOCUS_RING,
    },
    purple: {
        border: 'border-purple-500/30',
        icon: 'border-purple-500/20 bg-purple-500/10 text-purple-300',
        submit: 'rounded-lg bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 ' + FOCUS_RING,
    },
};

/* ------------------------------------------------------------------ *
 * Pure keyboard / focus helpers
 * ------------------------------------------------------------------ */

/** Everything a browser would place in the tab order inside a dialog. */
export const FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([type="hidden"]):not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * The focusable descendants of `container`, in document order.
 *
 * Returns `[]` for anything that cannot be queried (null ref during the first
 * render, a detached node, a plain object) so no caller needs its own guard.
 */
export function focusableWithin(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return [];
    const found = container.querySelectorAll(FOCUSABLE_SELECTOR);
    return Array.from(found || []).filter(
        (el) => el && el.getAttribute?.('aria-hidden') !== 'true' && !el.hasAttribute?.('disabled')
    );
}

/**
 * The dialog keyboard contract: Escape closes, Tab is trapped inside.
 *
 * Returns `true` when the key was handled, which keeps the behaviour testable
 * without a DOM. The focused element is read from `event.target` rather than
 * `document.activeElement` — during a keydown they are the same node, and the
 * test harness has no `document`.
 *
 * Modified chords are always left alone: swallowing Ctrl/Cmd/Alt combinations
 * would break browser and OS shortcuts, exactly as in `handleTabKeyDown`.
 */
export function handleDialogKeyDown(event, onClose) {
    if (!event) return false;
    const modified = event.altKey || event.ctrlKey || event.metaKey;

    if (event.key === 'Escape') {
        if (modified || event.shiftKey) return false;
        event.preventDefault?.();
        // The surfaces nest no dialogs, but stopping propagation keeps an
        // Escape from also reaching a parent handler.
        event.stopPropagation?.();
        if (typeof onClose === 'function') onClose();
        return true;
    }

    if (event.key !== 'Tab' || modified) return false;

    const items = focusableWithin(event.currentTarget);
    if (items.length === 0) return false;

    const first = items[0];
    const last = items[items.length - 1];
    const targetEl = event.target?.closest ? event.target.closest(FOCUSABLE_SELECTOR) : event.target;
    const index = items.findIndex((el) => el === targetEl || el === event.target || el.contains?.(event.target));

    // `index === -1` means focus is somewhere outside the dialog (or on the
    // dialog container itself) — pull it back in rather than letting Tab walk
    // out into the page behind the overlay.
    if (event.shiftKey) {
        if (index === 0 || index === -1) {
            event.preventDefault?.();
            (index === -1 ? first : last).focus?.();
            return true;
        }
        return false;
    }

    if (index === items.length - 1 || index === -1) {
        event.preventDefault?.();
        first.focus?.();
        return true;
    }
    return false;
}

/* ------------------------------------------------------------------ *
 * Field
 * ------------------------------------------------------------------ */

/**
 * A labelled form field.
 *
 * The control is cloned so the `id` / `aria-invalid` / `aria-describedby` /
 * `aria-required` wiring is derived from one place — hand-wiring it at each of
 * the twelve call sites is exactly how a `for`/`id` pair drifts apart.
 */
export function Field({ id, label, required = false, hint, error, children }) {
    const hintId = `${id}-hint`;
    const errorId = `${id}-error`;
    const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ');

    const control = React.isValidElement(children)
        ? React.cloneElement(children, {
            id,
            'aria-required': required || undefined,
            'aria-invalid': error ? true : undefined,
            'aria-describedby': describedBy || undefined,
        })
        : children;

    return (
        <div className="space-y-1.5">
            <label htmlFor={id} className="block text-xs font-semibold text-slate-300">
                {label}
                {required && (
                    <>
                        <span aria-hidden="true" className="text-amber-300"> *</span>
                        <span className="sr-only"> (required)</span>
                    </>
                )}
            </label>
            {control}
            {hint && <p id={hintId} className="text-[11px] text-slate-400">{hint}</p>}
            {error && (
                <p id={errorId} role="alert" className="text-[11px] font-semibold text-red-300">
                    {error}
                </p>
            )}
        </div>
    );
}

/* ------------------------------------------------------------------ *
 * Modal
 * ------------------------------------------------------------------ */

/**
 * A glassmorphic modal dialog (UX-DR-1) wrapping a single form.
 *
 * Renders nothing when closed, so mounting is what "opening" means — that is
 * what lets the focus effect below run exactly once per open.
 */
export default function Modal({
    open,
    id,
    title,
    description,
    icon: Icon,
    accent = 'indigo',
    submitLabel = 'Save',
    /** Optional glyph inside the submit button (Story 3.6's Sparkles). */
    submitIcon: SubmitIcon,
    /**
     * Locks the submit button while a request is in flight. A second submit
     * would run the mutation twice — for `POST /api/projects/init` that means
     * two scaffolded projects, which no later step can undo.
     */
    submitDisabled = false,
    width = 'max-w-md',
    onClose,
    onSubmit,
    children,
}) {
    const dialogRef = useRef(null);

    // Effects never run under `renderToStaticMarkup`, so this is browser-only
    // behaviour: move focus into the dialog on open, and hand it back to
    // whatever opened it on close.
    useEffect(() => {
        if (!open) return undefined;
        const opener = typeof document !== 'undefined' ? document.activeElement : null;
        const [firstControl] = focusableWithin(dialogRef.current);
        firstControl?.focus?.();
        return () => opener?.focus?.();
    }, [open]);

    if (!open) return null;

    const styles = ACCENTS[accent] || ACCENTS.indigo;
    const titleId = `${id}-title`;
    const descriptionId = `${id}-description`;

    // `onMouseDown` rather than `onClick`: a click whose press began inside the
    // dialog (a drag across a textarea, say) must not dismiss the form.
    const handleBackdrop = (event) => {
        if (event.target === event.currentTarget && typeof onClose === 'function') onClose();
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-obsidian/80 p-4 backdrop-blur-sm"
            onMouseDown={handleBackdrop}
        >
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={description ? descriptionId : undefined}
                onKeyDown={(event) => handleDialogKeyDown(event, onClose)}
                className={`glass-panel w-full ${width} rounded-2xl border ${styles.border} p-6 shadow-2xl`}
            >
                <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                        {Icon && (
                            <span className={`rounded-xl border p-2.5 ${styles.icon}`}>
                                <Icon aria-hidden="true" className="h-5 w-5" />
                            </span>
                        )}
                        <div>
                            <h2 id={titleId} className="text-lg font-bold text-ink">{title}</h2>
                            {description && (
                                <p id={descriptionId} className="text-xs text-slate-300">{description}</p>
                            )}
                        </div>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Close dialog" className={CLOSE_CLASS}>
                        <X aria-hidden="true" className="h-4 w-4" />
                    </button>
                </div>

                {/* `noValidate`: the browser's own bubbles would fire before
                    `onSubmit` runs, so the field-level messages this form
                    renders would never be reached. */}
                <form noValidate onSubmit={onSubmit} className="mt-5 space-y-4">
                    {children}
                    <div className="flex justify-end gap-3 pt-2">
                        <button type="button" onClick={onClose} className={CANCEL_CLASS}>Cancel</button>
                        <button
                            type="submit"
                            disabled={submitDisabled || undefined}
                            className={`${styles.submit} inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-60`}
                        >
                            {SubmitIcon && <SubmitIcon aria-hidden="true" className="h-3.5 w-3.5" />}
                            <span>{submitLabel}</span>
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
