const fs = require('fs');
const path = require('path');

function searchDir(dir, pattern) {
  const files = fs.readdirSync(dir, { withFileTypes: true });
  for (const f of files) {
    const full = path.join(dir, f.name);
    if (f.isDirectory() && !f.name.includes('node_modules') && !f.name.includes('.git')) {
      searchDir(full, pattern);
    } else if (f.isFile()) {
      if (f.name.includes('review') || f.name.includes('bmad')) {
        console.log("File:", full);
      }
    }
  }
}

searchDir('.', 'review');
