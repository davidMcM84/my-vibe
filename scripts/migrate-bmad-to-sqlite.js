const db = require('../server/db');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const projId = 'proj_myvibe';

console.log('🚀 Starting BMAD Markdown Ingestion Pipeline into .vibe/project.db...\n');

const projectRoot = path.join(__dirname, '..');

// 1. Ingest System Context (MYVIBE.md, project-context.md)
const myvibePath = path.join(projectRoot, 'MYVIBE.md');
if (fs.existsSync(myvibePath)) {
    const content = fs.readFileSync(myvibePath, 'utf8');
    db.prepare(`
        INSERT INTO system_context (id, project_id, context_key, title, content_markdown, updated_at)
        VALUES (?, ?, 'MYVIBE_MASTER_PROMPT', 'MyVibe Master Project Bridge & System Prompt', ?, CURRENT_TIMESTAMP)
        ON CONFLICT(project_id, context_key) DO UPDATE SET content_markdown = excluded.content_markdown, updated_at = CURRENT_TIMESTAMP
    `).run('sys_' + uuidv4().slice(0, 8), projId, content);
    console.log('  ✅ Ingested MYVIBE.md into system_context');
}

// 2. Ingest Planning Artifacts (product-brief-myvibe.md, etc.)
const planningDir = path.join(projectRoot, '_bmad-output', 'planning-artifacts');
if (fs.existsSync(planningDir)) {
    const files = fs.readdirSync(planningDir);
    for (const file of files) {
        if (file.endsWith('.md')) {
            const filePath = path.join(planningDir, file);
            const content = fs.readFileSync(filePath, 'utf8');
            const docType = file.includes('product-brief') ? 'PRODUCT_BRIEF' : (file.includes('prd') ? 'PRD' : 'PLANNING');
            
            // Clear prior records for this document file to avoid duplicate sections on re-run
            db.prepare('DELETE FROM prd_documents WHERE project_id = ? AND doc_title = ?').run(projId, file);

            // Chunk by Level 2 headers (## Section) or save as single document
            const sections = content.split(/\n(?=##\s+)/);
            let sectionIdx = 0;
            for (const section of sections) {
                sectionIdx++;
                const firstLine = section.trim().split('\n')[0].replace(/^#+\s*/, '');
                const sectionName = firstLine || `Section ${sectionIdx}`;
                
                db.prepare(`
                    INSERT INTO prd_documents (id, project_id, doc_type, doc_title, section_name, content_markdown, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                `).run('doc_' + uuidv4().slice(0, 8), projId, docType, file, sectionName, section);
            }
            console.log(`  ✅ Ingested ${file} (${sections.length} sections) into prd_documents`);
        }
    }
}

// 3. Ingest Skill Definitions (.agent/skills/*)
const skillsDir = path.join(projectRoot, '.agent', 'skills');
if (fs.existsSync(skillsDir)) {
    const skillFolders = fs.readdirSync(skillsDir);
    let skillCount = 0;
    
    // Mapping skill folders to persona names
    const personaMap = {
        'bmad-agent-analyst': 'mary',
        'bmad-agent-architect': 'winston',
        'bmad-agent-dev': 'amelia',
        'bmad-agent-pm': 'john',
        'bmad-agent-tech-writer': 'paige',
        'bmad-agent-ux-designer': 'sally'
    };

    for (const folder of skillFolders) {
        const folderPath = path.join(skillsDir, folder);
        if (fs.statSync(folderPath).isDirectory()) {
            const skillMdPath = path.join(folderPath, 'SKILL.md');
            if (fs.existsSync(skillMdPath)) {
                const systemPrompt = fs.readFileSync(skillMdPath, 'utf8');
                const personaName = personaMap[folder] || null;
                
                // Read optional customize.toml metadata if present
                let role = null, identity = null, communicationStyle = null;
                const customizePath = path.join(folderPath, 'customize.toml');
                if (fs.existsSync(customizePath)) {
                    const customizeContent = fs.readFileSync(customizePath, 'utf8');
                    const roleMatch = customizeContent.match(/role\s*=\s*"([^"]+)"/);
                    if (roleMatch) role = roleMatch[1];
                    const identityMatch = customizeContent.match(/identity\s*=\s*"([^"]+)"/);
                    if (identityMatch) identity = identityMatch[1];
                    const styleMatch = customizeContent.match(/communication_style\s*=\s*"([^"]+)"/);
                    if (styleMatch) communicationStyle = styleMatch[1];
                }

                // Insert into skill_definitions (Global Skill: project_id = NULL)
                const existingGlobal = db.prepare('SELECT id FROM skill_definitions WHERE skill_name = ? AND project_id IS NULL').get(folder);
                if (existingGlobal) {
                    db.prepare(`
                        UPDATE skill_definitions
                        SET system_prompt = ?, persona_name = ?, role = ?, identity = ?, communication_style = ?, updated_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    `).run(systemPrompt, personaName, role, identity, communicationStyle, existingGlobal.id);
                } else {
                    db.prepare(`
                        INSERT INTO skill_definitions (id, project_id, skill_name, persona_name, role, identity, communication_style, system_prompt)
                        VALUES (?, NULL, ?, ?, ?, ?, ?, ?)
                    `).run('skill_' + uuidv4().slice(0, 8), folder, personaName, role, identity, communicationStyle, systemPrompt);
                }
                skillCount++;
            }
        }
    }
    console.log(`  ✅ Ingested ${skillCount} BMAD skill definitions into skill_definitions`);
}

// 4. Log Migration Action into persona_logs
db.prepare(`
    INSERT INTO persona_logs (id, project_id, persona_name, action_type, summary, sql_statements_executed)
    VALUES (?, ?, 'mary', 'MIGRATION', 'Executed BMAD Markdown Ingestion Pipeline into SQLite database tables', 'INSERT INTO system_context, prd_documents, skill_definitions...')
`).run('log_' + uuidv4().slice(0, 8), projId);

console.log('\n🎉 BMAD Markdown Ingestion Pipeline Completed Successfully!');
