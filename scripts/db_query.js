const Database = require('better-sqlite3');
const db = new Database('.vibe/project.db');

console.log("--- SCHEMAS ---");
const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table'").all();
tables.forEach(t => console.log(t.name, ':\n', t.sql, '\n'));

console.log("--- STORIES SEARCH ---");
const stories = db.prepare("SELECT * FROM stories WHERE id LIKE '%714%' OR title LIKE '%714%' OR title LIKE '%Project Information%'").all();
console.log(JSON.stringify(stories, null, 2));

console.log("--- PROJECT INFO ---");
try {
  const projects = db.prepare("SELECT * FROM projects").all();
  console.log("Projects:", projects);
} catch(e) {
  console.log("Error querying projects:", e.message);
}
