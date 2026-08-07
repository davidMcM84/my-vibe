# MyVibe — AI-Powered Vibe Coding & Workflow Platform

[![Repository](https://img.shields.io/badge/GitHub-davidMcM84%2Fmy--vibe-blue?logo=github)](https://github.com/davidMcM84/my-vibe)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen)](https://nodejs.org)
[![License](https://img.shields.io/badge/license-ISC-green)](package.json)

**MyVibe** is an intelligent vibe-coding orchestration platform and developer dashboard built on the BMAD (Behavioral Model-driven Agent Development) framework. It empowers developers to plan, implement, review, and track software projects with seamless AI persona automation and live SQLite persistence.

---

## 🚀 Key Features

* **Interactive Web Dashboard & Ribbon UI**: Complete web interface with Kanban board, Epic status management, Active Epics filtering, and customizable notification indicators.
* **Theme Switching System**: Dynamic UI theme switcher supporting **Light**, **Dracula**, **High Contrast**, and **Dark** themes with persistent `localStorage` user preferences.
* **CLI Engine (`myvibe`)**: Executable CLI binary (`./bin/myvibe.js`) supporting project initialization, status checks, and workflow execution directly from your terminal.
* **BMAD Skill Registry**: Built-in prompt engineering engine for dev stories, code reviews, and project creation workflows.
* **Live SQLite Database (`.vibe/project.db`)**: Atomic persistence for projects, epics, stories, implementation tasks, persona logs, and workflow run history, synchronized with `MYVIBE.md`.

---

## 📋 Requirements

* **Node.js**: `v18.0.0` or higher
* **npm**: `v9.0.0` or higher
* **Git**: `v2.20.0` or higher

---

## 🛠️ Installation & Setup

### 1. Clone the Repository

Clone the project repository from GitHub to your local machine:

```bash
git clone https://github.com/davidMcM84/my-vibe.git
cd my-vibe
```

### 2. Install Dependencies

Install all required NPM packages (Express and dependencies):

```bash
npm install
```

---

## 🏃 Running the Application

### Launch the Web Dashboard & Express REST Server

Start the core server process:

```bash
npm start
# Or launch directly with Node.js
node src/server.js
```

By default, the server listens on **`http://localhost:3000`** (or the port configured via `PORT` environment variable).

Open your browser and navigate to:
```
http://localhost:3000
```

### Using the `myvibe` CLI Tool

To use the `myvibe` CLI executable locally:

```bash
# Run via node
node bin/myvibe.js --help

# Or link globally
npm link
myvibe --help
```

---

## 🧪 Running Integration Tests

MyVibe includes comprehensive integration test suites for all major features:

```bash
# Run default test suite
npm test

# Run individual feature test suites:
node test_cli_engine.js              # CLI Engine & Command Execution
node test_cli_init.js                # CLI Project Initializer
node test_dashboard_workflows.js     # REST APIs & Web Dashboard Workflows
node test_epic_closure_kanban.js     # Epic Closure Validation & Kanban Filtering
node test_kanban_notification_icons.js # Story Card Status Indicators
node test_project_init.js            # Project Initializer Engine
node test_project_switcher_ui.js     # Project Context Switcher & Modal UI
node test_skills_api.js              # Skill Registry REST APIs
node test_theme_selection.js         # Dynamic Theme Selection Engine
node test_github_migration.js        # GitHub Migration & Git Remote Verification
```

---

## 📁 Repository Structure

```
my-vibe/
├── .vibe/
│   └── project.db        # SQLite live database (Epics, Stories, Tasks, Logs)
├── bin/
│   └── myvibe.js         # CLI entry point binary
├── public/
│   ├── index.html        # Web Dashboard UI single-page application
│   ├── style.css         # CSS styles & Theme Palettes (Light, Dracula, High Contrast, Dark)
│   └── app.js            # Dashboard REST API integration & Kanban rendering logic
├── src/
│   ├── server.js         # Express REST API server & static file host
│   ├── cli.js            # CLI logic engine
│   ├── workflowEngine.js # BMAD Workflow runner & SQLite query handlers
│   └── routes/           # REST API routing endpoints
├── MYVIBE.md             # Markdown schema mirror of live SQLite state
├── package.json          # Project metadata, dependencies, & test scripts
└── README.md             # Documentation & getting started guide
```

---

## 🤝 Contribution & Workflow

1. Clone or pull the latest changes from `https://github.com/davidMcM84/my-vibe`.
2. Develop features using `/bmad-dev-story` workflows.
3. Run test suites to ensure zero regressions.
4. Commit and push your changes to GitHub:
   ```bash
   git add .
   git commit -m "feat: implement story changes"
   git push origin main
   ```

---

## 📄 License

This project is open source and available under the [ISC License](package.json).
