# Technology Stack & Port Allocations — MyVibe (`stack.md`)

## System Components & Ports

| Component | Framework / Library | Port / Location | Purpose |
|---|---|---|---|
| State Hub | SQLite 3 (`better-sqlite3`) | `.vibe/project.db` | Single queryable state storage |
| REST API Backend | Node.js / Express | Port `3001` | Entity CRUD, metrics & persona logs |
| MCP Tool Server | Node.js (`@modelcontextprotocol/sdk`) | Stdio / `sqlite-mcp` | Direct tool interface for AI agents |
| Web Dashboard | React 19 + Vite 6 + Tailwind CSS v4 | Port `3000` | Real-time visual monitoring |
| Icons | Lucide React | Frontend SPA | UI iconography |
| Visualizations | Recharts | Frontend SPA | Velocity charts & progress bars |

## Invariants
1. Database access in backend Express routes must be synchronous using `better-sqlite3`.
2. REST API execution latency must remain < 20ms for entity queries.
3. Dashboard updates via polling loop (< 500ms).
