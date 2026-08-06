# MyVibe — High-Level Executive Architecture Vision

## Executive Summary

**MyVibe** reimagines AI-assisted software development ("vibe coding") under the BMAD methodology. By replacing fragmented flat-file Markdown documents with a centralized, high-performance local SQLite database state hub (`.vibe/project.db`), MyVibe completely eliminates AI context drift, reduces LLM token overhead, and equips developers with real-time visual progress tracking.

```
+-----------------------------------------------------------------------+
|                            MYVIBE PARADIGM                            |
+-----------------------------------------------------------------------+
|                                                                       |
|   [ Flat Markdown Files ]  ------->  [ Central SQLite Database Hub ]   |
|   - Context Drift                    - 100% Deterministic Querying   |
|   - Token Bloat                      - < 20ms Query Execution Latency |
|   - Manual Maintenance               - Instant Re-rendering Bridge    |
|                                                                       |
+-----------------------------------------------------------------------+
```

---

## Strategic Value Drivers

### 1. Eliminating AI Context Drift (SM-2: 0% Drift Goal)
Traditional multi-agent LLM systems lose track of story dependencies, sprint state, and architectural constraints as flat Markdown files proliferate. MyVibe establishes SQLite schema constraints (`foreign_keys = ON`, cascade rules) as the enforced source of truth. AI agents query exact states deterministically instead of parsing ambiguous text blocks.

### 2. Single Master Prompt Bridge (`MYVIBE.md`)
Developers initialize any AI assistant session (e.g. Antigravity, Claude Code, Cursor) by linking a single generated file: `MYVIBE.md`. This master prompt contains the complete DDL schema, operational directives, and persona hooks (`@mary`, `@winston`, `@amelia`, `@john`, `@paige`). Schema changes dynamically trigger full regeneration of `MYVIBE.md`, guaranteeing zero prompt drift.

### 3. Native Model Context Protocol (MCP) Integration
Instead of relying on fragile text editing scripts, tool-capable AI agents interact with MyVibe via a native local MCP server (`sqlite-mcp`). Agents execute structured database tools (`vibe_execute_sql`, `vibe_read_stories`, `vibe_log_persona_action`), ensuring audited, transactional state transitions.

### 4. Real-Time Visual Velocity Dashboard
Developers monitor active sprints, drag-and-drop story progression, inspect persona audit logs, and execute raw SQL directly in a modern React single-page application running locally on port 3000.

---

## Architectural Pillar Comparison

| Capability | Legacy BMAD (Flat Files) | MyVibe Framework (Local SQL Hub) |
| --- | --- | --- |
| **State Storage** | Scattered Markdown Files | Centralized Local SQLite (`.vibe/project.db`) |
| **Agent Interface** | Manual file reading & editing | Dynamic Prompt Bridge (`MYVIBE.md`) + MCP Tools |
| **Auditability** | Difficult manual diff inspection | Immutable `persona_logs` audit trail table |
| **Developer Visibility** | Text editors & terminal output | Interactive React Kanban & Recharts Dashboard |
| **Setup Time** | Manual folder creation | Single CLI command (`npx myvibe init` in < 5s) |

---

## Architectural Roadmap & Future Horizon

```mermaid
timeline
    title MyVibe Strategic Development Horizon
    v1.0 (Current MVP) : Local Single-Developer Engine : SQLite State Hub (.vibe/project.db) : Master Prompt Bridge (MYVIBE.md) : React Dashboard & Kanban : Local SQLite MCP Server
    v1.5 (Near Term) : Automated Git Hook DB Snapshots : Enhanced Analytics & Burn-down Charts : Exportable Architecture Artifacts
    v2.0 (Future Horizon) : Optional Remote Multi-Tenant Sync : Real-Time WebSocket Event Stream : Enterprise Audit & Team RBAC
```

---

## Conclusion & Next Steps

The MyVibe architecture establishes a solid, local-first foundation for modern AI-assisted engineering workflows. By combining lightweight local execution (`better-sqlite3`, Express, React 19) with strict auditability and MCP integration, MyVibe enables rapid vibe coding without sacrificing governance or structure.
