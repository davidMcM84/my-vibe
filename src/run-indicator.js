// ESM vocabulary & indicator resolver for story run activity (STORY-708).

export function resolveRunIndicator(row) {
    if (!row || typeof row !== 'object') {
        return { state: 'idle', visible: false, active: false, glow: false, dotClass: '', label: '' };
    }

    const activeCount = parseInt(row.active_run_count, 10) || 0;
    const status = row.latest_run_status ? String(row.latest_run_status).toUpperCase() : null;
    const workflow = row.latest_run_workflow || 'workflow';

    if (activeCount > 0) {
        return {
            state: 'running',
            visible: true,
            active: true,
            glow: true,
            dotClass: 'bg-indigo-500 run-dot-glow',
            label: `Agent running: ${workflow} (Running)`,
        };
    }

    if (status === 'COMPLETED') {
        return {
            state: 'completed',
            visible: true,
            active: false,
            glow: false,
            dotClass: 'bg-emerald-500',
            label: `Run completed: ${workflow}`,
        };
    }

    if (status === 'FAILED') {
        return {
            state: 'failed',
            visible: true,
            active: false,
            glow: false,
            dotClass: 'bg-rose-500',
            label: `Run failed: ${workflow}`,
        };
    }

    if (status === 'CANCELLED') {
        return {
            state: 'cancelled',
            visible: true,
            active: false,
            glow: false,
            dotClass: 'bg-slate-400',
            label: `Run cancelled: ${workflow}`,
        };
    }

    if (status) {
        return {
            state: 'unknown',
            visible: true,
            active: false,
            glow: false,
            dotClass: 'bg-slate-500',
            label: `Run status: ${status}`,
        };
    }

    return {
        state: 'idle',
        visible: false,
        active: false,
        glow: false,
        dotClass: '',
        label: '',
    };
}

export function indexRunActivity(list) {
    if (!Array.isArray(list)) return {};
    const result = {};
    for (const item of list) {
        if (item && typeof item === 'object' && typeof item.story_id === 'string' && item.story_id.trim() !== '') {
            result[item.story_id] = item;
        }
    }
    return result;
}

export function mergeRunActivity(row, activityMap) {
    if (!row || typeof row !== 'object') return row;
    if (!activityMap || typeof activityMap !== 'object') return { ...row };
    const activity = activityMap[row.id];
    if (!activity) return { ...row };
    return {
        ...row,
        ...activity,
    };
}
