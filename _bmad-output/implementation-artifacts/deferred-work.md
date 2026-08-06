# Deferred Work Ledger

- source_spec: `_bmad-output/implementation-artifacts/spec-fix-npm-run-dev-error.md`
  summary: Pre-existing adversarial review findings in server/index.js (SQL console endpoint safety, key generation race conditions, missing transactions, error leakage).
  evidence: Adversarial review of server/index.js surfaced pre-existing backend architecture & security findings un-related to syntax fix.

## Deferred from: code review of 1-1-cli-initializer-sqlite-database-scaffolder.md (2026-08-04)
- Short string primary keys in sample data seeder (`server/db.js:190`) — pre-existing sample seed structure.
- Unsanitized user input string formatting in log messages (`bin/myvibe.js:118`) — cosmetic log formatting.
- Global UNIQUE constraint on epic_key (`server/db.js:46`) — pre-existing schema definition.


## Deferred from: code review of 1-2-master-prompt-bridge-generator.md (2026-08-04)
- Pre-existing top-level module import side effect and sample data seeding (`server/db.js:490`) — pre-existing architecture pattern.

## Deferred from: code review of 1-3-dynamic-schema-mutation-and-prompt-regeneration-engine.md (2026-08-04)
- Multi-project `ORDER BY rowid DESC` project selection (`server/prompt-generator.js:48`) — pre-existing multi-project schema design in database substrate.
- 4-char hex key collision risk for `EPIC-XXXX` / `STORY-XXXX` (`server/index.js:49`, `bin/myvibe.js:182`) — pre-existing key generator pattern.
- `myvibe init` duplicate project ID error handling (`bin/myvibe.js:165`) — pre-existing CLI behavior when initializing existing project ID.


## Deferred from: code review of 1-4-local-sqlite-mcp-tool-server.md (2026-08-04)
- Pre-existing unescaped SQL string interpolation in CLI run command (`bin/myvibe.js:142`) — pre-existing CLI runner behavior.
- Pre-existing missing null guard on skill.system_prompt in CLI list-workflows command (`bin/myvibe.js:125`) — pre-existing CLI error handling.
- Pre-existing malformed SQL statement string written to audit log during init (`bin/myvibe.js:212`) — pre-existing audit logging behavior.


## Deferred from: code review of 2-1-express-rest-server-setup-and-port-cleanup-utility.md (2026-08-04)
- Pre-existing unauthenticated `/api/sql` endpoint, open CORS policy (`app.use(cors())`), and inline database statement preparation — pre-existing backend architecture patterns.


## Deferred from: code review of 2-3-story-and-task-mutation-rest-apis.md (2026-08-05)
- `GET /api/stories` ignores `?project_id=` and `?sprint_id=` query parameters (`server/index.js:483-497`) — pre-existing endpoint query behavior.
- Missing payload character length bounds (`server/index.js:509-516`) — pre-existing input validation scope across entity endpoints.
- Response envelope deviation `{ ok: false, error }` vs raw `{ error }` (`server/index.js:18-19`) — documented design convention in story dev notes matching Story 2.2 entity routes.
- Test helper raw SQL string interpolation (`test/story-task-api.test.js:89`) — test helper scope.


## Deferred from: code review of 2-4-architecture-invariants-and-interactive-sql-query-apis.md (2026-08-05)
- Pre-existing unauthenticated `/api/sql/execute` endpoint and open raw SQL execution console — deferred, pre-existing backend architecture.
- Unbounded row fetch in raw SQL console (`statement.all()`) without explicit pagination/limits — deferred, pre-existing console behavior.
- Insecure string interpolation in persona log audit entry query text (`server/index.js:799`) — deferred, pre-existing audit logging pattern.
- Multi-statement SQL execution trailing statement drop (`server/index.js:856`) — deferred, pre-existing better-sqlite3 behavior.


## Deferred from: code review of 2-5-mandatory-persona-audit-trail-logging-service.md (2026-08-05)
- Inconsistent SQL string escaping in pseudo-SQL audit log summary strings (`server/index.js:374`) — deferred, pre-existing audit log formatting pattern.
- Pre-existing SQL index optimization on LOWER(persona_name) in GET /api/persona-logs (`server/index.js:882`) — deferred, pre-existing index design.

