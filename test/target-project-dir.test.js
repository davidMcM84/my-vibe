const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const db = require('../server/db');
const { generateMasterPrompt } = require('../server/prompt-generator');

test.describe('Target Project Directory Resolution', () => {
    let tmpDir;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvibe-target-test-'));
    });

    afterEach(() => {
        if (tmpDir && fs.existsSync(tmpDir)) {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    test('generateMasterPrompt writes MYVIBE.md into active project directory when set', () => {
        const projId = 'proj_test_' + Date.now();
        db.prepare(`
            INSERT INTO projects (id, name, vision, status, directory)
            VALUES (?, 'Target Dir Project', 'Testing target dir', 'ACTIVE', ?)
        `).run(projId, tmpDir);

        const generatedPath = generateMasterPrompt(db);
        assert.strictEqual(generatedPath, path.join(tmpDir, 'MYVIBE.md'));
        assert.ok(fs.existsSync(path.join(tmpDir, 'MYVIBE.md')), 'MYVIBE.md must exist in target project directory');

        const content = fs.readFileSync(path.join(tmpDir, 'MYVIBE.md'), 'utf-8');
        assert.match(content, /Target Dir Project/);

        // Clean up project row
        db.prepare('DELETE FROM projects WHERE id = ?').run(projId);
    });

    test('regeneratePromptBridge respects active project directory', () => {
        const projId = 'proj_test_bridge_' + Date.now();
        db.prepare(`
            INSERT INTO projects (id, name, vision, status, directory)
            VALUES (?, 'Bridge Target Project', 'Testing bridge target', 'ACTIVE', ?)
        `).run(projId, tmpDir);

        const bridgePath = db.regeneratePromptBridge(db);
        assert.strictEqual(bridgePath, path.join(tmpDir, 'MYVIBE.md'));
        assert.ok(fs.existsSync(path.join(tmpDir, 'MYVIBE.md')));

        // Clean up project row
        db.prepare('DELETE FROM projects WHERE id = ?').run(projId);
    });
});
