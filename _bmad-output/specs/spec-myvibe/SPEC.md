---
id: SPEC-myvibe
companions:
  - schema.md
  - stack.md
  - mcp-tools.md
  - "../../planning-artifacts/prds/prd-MyVibe-2026-08-03/prd.md"
  - "../../planning-artifacts/architecture/architecture-MyVibe-2026-08-03/ARCHITECTURE-SPINE.md"
  - "../../planning-artifacts/ux-designs/ux-MyVibe-2026-08-03/DESIGN.md"
sources:
  - "../../planning-artifacts/product-brief-myvibe.md"
  - "../../planning-artifacts/MYVIBE.md"
---

> **Canonical contract.** This SPEC and the files in `companions:` are the complete, preservation-validated contract for what to build, test, and validate. Source documents listed in frontmatter are for traceability only — consult them only if you need narrative rationale or prose color this contract intentionally omits.

# MyVibe — Local SQL-Backed BMAD Vibe-Coding Framework & Dashboard

## Why

Traditional AI-assisted software development using the BMAD framework relies on scattered flat Markdown files across multiple directories (`_bmad-output/planning-artifacts/`, `docs/`, `epics/`, `stories/`), causing context drift, token bloat, and a lack of real-time project visibility during rapid "vibe coding" sessions. MyVibe solves this by centralizing project state into a local SQLite relational database (`.vibe/project.db`), exposed via a single master prompt bridge (`MYVIBE.md`) and a native MCP server (`sqlite-mcp`), and monitored through a real-time React dashboard.

## Capabilities

- **CAP-1**
  - **intent:** Developers can run a single CLI initialization command (`npx myvibe init`) to generate a local SQLite database (`.vibe/project.db`) containing the required 7-table schema with zero background database server dependencies.
  - **success:** Running initialization creates `.vibe/project.db` with tables `projects`, `sprints`, `epics`, `stories`, `tasks`, `architecture_invariants`, and `persona_logs`, with `PRAGMA foreign_keys = ON;` and `PRAGMA journal_mode = WAL;` enabled.

- **CAP-2**
  - **intent:** Developers and AI agents can read a single master prompt bridge file (`MYVIBE.md`) at the project root containing mandatory execution directives, DDL schema references, and persona prompt handles (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`).
  - **success:** `MYVIBE.md` is generated at the project root with explicit SQL templates for each persona handle, and is automatically re-generated without drift whenever database schema migrations occur.

- **CAP-3**
  - **intent:** Tool-capable AI agents can query and mutate project database state through a native Model Context Protocol server (`sqlite-mcp`).
  - **success:** The MCP tool server exposes `vibe_execute_sql`, `vibe_read_stories`, and `vibe_log_persona_action` tools, executing queries synchronously against `.vibe/project.db`.

- **CAP-4**
  - **intent:** Application components and external clients can access project state via a local Node.js Express REST API running on port 3001 using `better-sqlite3`.
  - **success:** REST endpoints for entity CRUD operations execute SQL queries with < 20ms execution latency.

- **CAP-5**
  - **intent:** Developers can monitor project velocity, story progress, and agent audit logs using a single-page React Web Dashboard on port 3000.
  - **success:** The dashboard renders an interactive Kanban board (`BACKLOG`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`), velocity metrics using Recharts, and real-time persona audit log streaming via fast local HTTP polling.

- **CAP-6**
  - **intent:** The system automatically logs every state mutation executed by an AI agent persona to ensure traceable auditability.
  - **success:** Executing story or task state changes via SQL or MCP inserts an audit record into `persona_logs` with persona handle, action type, summary, and executed SQL statement.

## Constraints

- **Monolithic Local-First Engine:** All project state must reside strictly in a single local SQLite file (`.vibe/project.db`) using native synchronous calls via `better-sqlite3`.
- **Fixed Port Allocations:** The Express REST API must bind to port 3001; the Vite React SPA must serve on port 3000.
- **Frontend Stack Standard:** The visual dashboard must be built using React 19, Vite 6, Tailwind CSS v4, Lucide React icons, and Recharts.

## Non-goals

- **Multi-Tenant SaaS / Cloud Hosting:** v1 explicitly excludes cloud database hosting, multi-tenant authorization, and remote user authentication.
- **Support for Non-SQLite Databases:** Support for PostgreSQL, MySQL, or MongoDB is out of scope for v1.
- **Complex ORM Layer / SSR:** Server-side rendering (SSR) and heavy ORM abstractions (e.g. Prisma) are explicitly excluded to maintain maximum simplicity and execution speed.

## Success signal

Developers can initialize a project in < 5 seconds and execute multi-persona vibe coding sessions with 0% context drift between AI agent state mutations and the visual web dashboard.

## Assumptions

- Developers run the MyVibe CLI and dashboard locally on Windows, Linux, or macOS with Node.js installed.
- Local polling (< 500ms intervals) provides sufficient performance for real-time dashboard UI updates without requiring WebSocket server infrastructure.
