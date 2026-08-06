# MCP Tool Contracts — MyVibe (`mcp-tools.md`)

The `sqlite-mcp` server exposes the following tools to AI agents:

## 1. `vibe_execute_sql`
- **Description:** Runs a raw SQL query or mutation (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) against `.vibe/project.db`.
- **Arguments:**
  - `query` (string, required): The SQL statement to execute.
  - `params` (array, optional): Parameterized query values.
- **Behavior:** Executes synchronously. Automatically enforces `PRAGMA foreign_keys = ON;`.

## 2. `vibe_read_stories`
- **Description:** Fetches active or backlog stories matching optional filter criteria.
- **Arguments:**
  - `status` (string, optional): Filter by `BACKLOG`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`.
  - `sprint_id` (string, optional): Filter by sprint ID.

## 3. `vibe_log_persona_action`
- **Description:** Inserts an audit record into `persona_logs`.
- **Arguments:**
  - `persona_handle` (string, required): `@mary`, `@winston`, `@amelia`, `@john`, or `@paige`.
  - `action_type` (string, required): `QUERY`, `MUTATION`, `INVARIANT_CHECK`, or `STORY_COMPLETE`.
  - `summary` (string, required): Human-readable summary of the action taken.
  - `executed_sql` (string, optional): SQL query string executed.
  - `target_entity_id` (string, optional): Entity ID affected.
