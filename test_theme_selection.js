const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const app = require('./src/server');

const PORT = 3992;

function request(method, reqPath) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: '127.0.0.1',
      port: PORT,
      path: reqPath,
      method,
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: data
        });
      });
    });

    req.on('error', reject);
    req.end();
  });
}

async function runTests() {
  console.log('Starting STORY-710 Theme Selection Test Suite...');

  const server = app.listen(PORT, async () => {
    console.log(`Test server listening on port ${PORT}`);

    try {
      // 1. Verify index.html ribbon element for theme dropdown
      console.log('\n--- 1. Verifying public/index.html Ribbon Theme Select ---');
      const htmlRes = await request('GET', '/');
      assert.strictEqual(htmlRes.statusCode, 200);
      assert.ok(htmlRes.body.includes('id="theme-switcher"'), 'index.html must contain select element with id="theme-switcher"');
      assert.ok(htmlRes.body.includes('value="light"'), 'theme-switcher must have light option');
      assert.ok(htmlRes.body.includes('value="dracula"'), 'theme-switcher must have dracula option');
      assert.ok(htmlRes.body.includes('value="high-contrast"'), 'theme-switcher must have high-contrast option');
      assert.ok(htmlRes.body.includes('value="dark"'), 'theme-switcher must have dark option');
      console.log('✓ public/index.html theme dropdown ribbon element assertions passed.');

      // 2. Verify public/style.css theme dataset declarations
      console.log('\n--- 2. Verifying public/style.css Theme Palettes ---');
      const cssRes = await request('GET', '/style.css');
      assert.strictEqual(cssRes.statusCode, 200);
      assert.ok(cssRes.body.includes('[data-theme="dark"]'), 'style.css must contain [data-theme="dark"] palette');
      assert.ok(cssRes.body.includes('[data-theme="light"]'), 'style.css must contain [data-theme="light"] palette');
      assert.ok(cssRes.body.includes('[data-theme="dracula"]'), 'style.css must contain [data-theme="dracula"] palette');
      assert.ok(cssRes.body.includes('[data-theme="high-contrast"]'), 'style.css must contain [data-theme="high-contrast"] palette');
      assert.ok(cssRes.body.includes('.header-theme-group'), 'style.css must contain .header-theme-group header ribbon styles');
      console.log('✓ public/style.css theme variable palettes and ribbon styling assertions passed.');

      // 3. Verify public/app.js theme switching and localStorage logic
      console.log('\n--- 3. Verifying public/app.js Theme Switching & Storage ---');
      const jsRes = await request('GET', '/app.js');
      assert.strictEqual(jsRes.statusCode, 200);
      assert.ok(jsRes.body.includes('initThemeSwitcher'), 'app.js must define initThemeSwitcher function');
      assert.ok(jsRes.body.includes('applyTheme'), 'app.js must define applyTheme function');
      assert.ok(jsRes.body.includes('myvibe_theme'), 'app.js must interact with localStorage myvibe_theme key');
      assert.ok(jsRes.body.includes("setAttribute('data-theme'"), 'app.js must set data-theme attribute on document');
      console.log('✓ public/app.js theme switching logic assertions passed.');

      console.log('\n========================================');
      console.log('ALL STORY-710 THEME SELECTION TESTS PASSED SUCCESSFULLY! 🎉');
      console.log('========================================\n');

    } catch (err) {
      console.error('❌ Test failed:', err);
      process.exitCode = 1;
    } finally {
      server.close();
    }
  });
}

runTests();
