const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ports = process.env.CLEAN_PORTS
  ? process.env.CLEAN_PORTS.split(',').map(p => parseInt(p.trim(), 10)).filter(Boolean)
  : [3000, 3001];

console.log(`🔍 Checking for existing MyVibe instances on ports ${ports.join(' and ')}...`);

const excludePids = new Set([String(process.pid)]);
if (process.ppid) excludePids.add(String(process.ppid));
if (process.env.MYVIBE_SERVER_PID) excludePids.add(String(process.env.MYVIBE_SERVER_PID));

function killPortWindows(port) {
  try {
    const output = execSync(`netstat -ano | findstr :${port}`).toString();
    const lines = output.trim().split('\n');
    const pids = new Set();
    
    for (const line of lines) {
      if (line.includes('LISTENING')) {
        const parts = line.trim().split(/\s+/);
        // findstr matches ":3001" as a substring, which also hits ports like
        // :30011 — only kill rows whose local address ends in the exact port
        const localAddress = parts[1] || '';
        if (!localAddress.endsWith(`:${port}`)) continue;
        const pid = (parts[parts.length - 1] || '').trim();
        if (pid && pid !== '0' && !excludePids.has(pid)) {
          pids.add(pid);
        }
      }
    }

    for (const pid of pids) {
      console.log(`🧹 Killing existing process (PID ${pid}) on port ${port}...`);
      try {
        execSync(`taskkill /F /PID ${pid}`);
      } catch (err) {
        // Ignored if process already exited
      }
    }
  } catch (err) {
    // netstat returned no matches
  }
}

function killPortUnix(port) {
  try {
    if (process.platform === 'darwin') {
      execSync(`lsof -ti:${port} | xargs kill -9`);
    } else {
      execSync(`fuser -k ${port}/tcp`);
    }
    console.log(`🧹 Freed port ${port}`);
  } catch (err) {
    // No process on port
  }
}

const isWindows = process.platform === 'win32';

ports.forEach(port => {
  if (isWindows) {
    killPortWindows(port);
  } else {
    killPortUnix(port);
  }
});

// Remove PID lockfile if present. Resolved from process.cwd() to match where
// server/index.js writes it and where server/db.js keeps .vibe/project.db (AD-1).
const pidPath = path.join(process.cwd(), '.vibe', 'server.pid');
if (fs.existsSync(pidPath)) {
  try {
    const activePid = fs.readFileSync(pidPath, 'utf-8').trim();
    if (!excludePids.has(activePid)) {
      fs.unlinkSync(pidPath);
    }
  } catch (e) {}
}

console.log(`✅ Port check complete. Ports ${ports.join(' & ')} are clear.\n`);

