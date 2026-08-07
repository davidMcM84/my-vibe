// server/worker.js
//
// Decoupled Background Agent Worker Process for MyVibe.
// Runs independently from server/index.js so web server restarts
// do not terminate active background agent CLIs.

const fs = require('node:fs');
const path = require('node:path');
const db = require('./db');
const { processPendingRuns, cancelAllRuns } = require('./runner');

const ROOT = path.join(__dirname, '..');
const PID_PATH = path.join(ROOT, '.vibe', 'worker.pid');

function writePidFile() {
    try {
        fs.mkdirSync(path.dirname(PID_PATH), { recursive: true });
        fs.writeFileSync(PID_PATH, String(process.pid), 'utf-8');
    } catch (e) {
        console.error('[worker] Failed to write worker PID lockfile:', e.message);
    }
}

function cleanupPidFile() {
    try {
        if (fs.existsSync(PID_PATH)) {
            const pidStr = fs.readFileSync(PID_PATH, 'utf-8').trim();
            if (pidStr === String(process.pid)) {
                fs.unlinkSync(PID_PATH);
            }
        }
    } catch (e) {}
}

let isRunning = true;
let pollTimer = null;

async function pollLoop() {
    if (!isRunning) return;
    try {
        await processPendingRuns();
    } catch (err) {
        console.error('[worker] Error processing pending runs:', err.message);
    }
    if (isRunning) {
        pollTimer = setTimeout(pollLoop, 300);
    }
}

function shutdown() {
    if (!isRunning) return;
    isRunning = false;
    if (pollTimer) clearTimeout(pollTimer);
    console.log('\n[worker] Shutting down worker process...');
    try {
        cancelAllRuns({ sync: true });
    } catch (e) {}
    cleanupPidFile();
    process.exit(0);
}

process.on('exit', cleanupPidFile);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGUSR2', shutdown);

writePidFile();
console.log(`\n⚙️  MyVibe Agent Worker Process running (PID: ${process.pid})`);
console.log(`🔒 Single-Instance Protection: Lockfile active at .vibe/worker.pid\n`);

pollLoop();
