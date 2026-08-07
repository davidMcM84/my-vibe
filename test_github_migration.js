const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

console.log("Starting STORY-712 GitHub Migration & Git Remote Test Suite...");

// 1. Verify README.md exists and contains installation & run instructions
console.log("\n--- 1. Verifying README.md Content & Instructions ---");
const readmePath = path.join(__dirname, 'README.md');
assert.strictEqual(fs.existsSync(readmePath), true, "README.md should exist in project root");

const readmeContent = fs.readFileSync(readmePath, 'utf8');
assert.ok(readmeContent.includes("https://github.com/davidMcM84/my-vibe"), "README should include GitHub repository URL");
assert.ok(readmeContent.includes("Installation & Setup"), "README should include Installation & Setup section");
assert.ok(readmeContent.includes("npm install"), "README should include npm install instructions");
assert.ok(readmeContent.includes("npm start"), "README should include npm start running instructions");
assert.ok(readmeContent.includes("test_github_migration.js"), "README should reference integration test suite");
console.log("✓ README.md assertions passed cleanly.");

// 2. Verify local Git repository initialization
console.log("\n--- 2. Verifying Git Repository Status ---");
const gitDir = path.join(__dirname, '.git');
assert.strictEqual(fs.existsSync(gitDir), true, ".git repository directory should exist");
console.log("✓ Git repository folder verified.");

// 3. Verify Git Remote Origin configuration
console.log("\n--- 3. Verifying Git Remote Origin Configuration ---");
try {
    const remotes = execSync('git remote -v', { encoding: 'utf8' });
    assert.ok(remotes.includes('https://github.com/davidMcM84/my-vibe'), "Git remote origin should match https://github.com/davidMcM84/my-vibe");
    console.log("✓ Git remote origin URL verified: https://github.com/davidMcM84/my-vibe");
} catch (err) {
    assert.fail(`Failed to execute git remote -v: ${err.message}`);
}

// 4. Verify Git Branch is main
console.log("\n--- 4. Verifying Active Git Branch ---");
try {
    const branch = execSync('git branch --show-current', { encoding: 'utf8' }).trim();
    assert.strictEqual(branch, 'main', "Active git branch should be 'main'");
    console.log("✓ Active git branch verified as 'main'.");
} catch (err) {
    assert.fail(`Failed to execute git branch: ${err.message}`);
}

console.log("\n========================================");
console.log("ALL STORY-712 GITHUB MIGRATION TESTS PASSED SUCCESSFULLY! 🎉");
console.log("========================================\n");
