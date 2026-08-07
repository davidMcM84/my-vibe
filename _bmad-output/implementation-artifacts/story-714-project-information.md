---
source_spec: project DB `.vibe/project.db` — `stories.story_key = 'STORY-714'` (`story_07b06842`, epic_90d10a5f / sprint_01)
assigned_persona: amelia
assigned_agent: antigravity
assigned_model: gemini-3.6-flash-high
working_branch: feat/story-714-project-information
created_at: 2026-08-07T23:10:21Z
---

# STORY-714: STORY 9.2 - Project Information

Status: ready-for-dev

## Story

As a general user,
I want to see in the overview tab of my project where the project directory is and what the project information is, along with epic status and sprint status,
so that I can understand the project path, metadata, sprint metrics, epic progress, and overall focus of the application.

> This story lives in the project database (`.vibe/project.db`). The `/bmad-create-story` workflow persisted the spec and its task breakdown to SQLite, assigned persona `@amelia`, created git working branch `feat/story-714-project-information`, and generated this artifact file for story tracking and bookkeeping.

## Acceptance Criteria

1. **Project Directory, Name, and Description in Overview Tab**: The Overview tab provides clear, prominent display of the project directory path, project name, and vision/description.
2. **Epic and Sprint Status Breakdown**: Epic status distributions and active sprint progress indicators are clearly visible and updated.
3. **Application Overall Focus**: The overall focus and vision of the application are clearly highlighted for the general user.

## Tasks / Subtasks

- [ ] Task 1: Backend Data Model & API Projection — Ensure GET /api/projects/:id (or Overview endpoints) projects project directory path, project name, description/vision, epic status summary, sprint status, and overall focus (AC: #1, #2, #3)
  - [ ] Subtask 1.1: Verify project entity REST responses include `directory`, `name`, `vision`, `status`, and related sprint/epic summary fields.
  - [ ] Subtask 1.2: Support updating or fetching project directory metadata cleanly from SQLite `.vibe/project.db`.
- [ ] Task 2: Overview Tab UI Component — Enhance `src/components/OverviewTab.jsx` to render Project Directory path, Name, Description/Vision, Epic Status breakdown, Sprint Status, and Overall Focus in a clear obsidian-styled glassmorphic surface (AC: #1, #2, #3)
  - [ ] Subtask 2.1: Add a Project Information panel card displaying project directory path, project name, description/vision, and overall focus badge.
  - [ ] Subtask 2.2: Ensure responsive layout and WCAG AAA compliant text contrast over dark theme background.
- [ ] Task 3: Integration & Render Tests — Add test suite (`test/overview-project-info-714.test.js`) verifying OverviewTab and project endpoints correctly present directory, info, epic/sprint status, and focus without regressions (AC: #1, #2, #3)
  - [ ] Subtask 3.1: Unit & integration test cases for project info props and rendering.
  - [ ] Subtask 3.2: Verify no regressions in existing `OverviewTab` metrics charts or activity feed.
- [ ] Task 4: Persona Audit & Status Synchronization — Record `@amelia` persona log entry and ensure status transitions are persisted in `.vibe/project.db` (AC: #1, #2, #3)

## Dev Notes

### Architecture & Technical Stack Compliance

- **inv_1**: `.vibe/project.db` stays the single source of truth. All project information (name, vision, directory) is persisted in SQLite.
- **inv_2**: Mandatory SQL State Mutations — SQL `UPDATE` / `INSERT` statements are executed against `.vibe/project.db` whenever story or task state changes.
- **inv_4144d77f**: Working branch `feat/story-714-project-information` created from main before story creation.
- **inv_6630a30b**: Story Naming Protocol satisfied (`STORY-714` / `STORY 9.2 - Project Information`).

### Implementation Plan

1. Verify backend project payload projections in `server/index.js` & `server/db.js`.
2. Update UI in `src/components/OverviewTab.jsx` to show Project Directory, Project Information, Epic & Sprint Statuses, and Application Focus.
3. Write automated unit/integration tests in `test/overview-project-info-714.test.js`.
4. Log persona audit entry for `@amelia` upon development completion.
