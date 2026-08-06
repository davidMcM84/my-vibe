---
name: MyVibe
description: Visual Identity & Design System for MyVibe — Local SQL-Backed BMAD Vibe-Coding Framework & Visual Dashboard.
status: final
updated: 2026-08-03
colors:
  primary: '#6366f1'
  primary-foreground: '#ffffff'
  accent: '#a855f7'
  accent-foreground: '#ffffff'
  cyan: '#06b6d4'
  cyan-foreground: '#ffffff'
  background: '#090d16'
  surface: 'rgba(15, 23, 42, 0.75)'
  surface-border: 'rgba(255, 255, 255, 0.08)'
  text-main: '#f1f5f9'
  text-muted: '#94a3b8'
  text-subtle: '#64748b'
  success: '#10b981'
  warning: '#f59e0b'
  danger: '#ef4444'
typography:
  display:
    fontFamily: 'Outfit'
    fontSize: 28px
    fontWeight: '700'
    lineHeight: '1.2'
    letterSpacing: '-0.02em'
  h2:
    fontFamily: 'Outfit'
    fontSize: 20px
    fontWeight: '600'
    lineHeight: '1.3'
  body:
    fontFamily: 'Plus Jakarta Sans'
    fontSize: 14px
    fontWeight: '400'
    lineHeight: '1.5'
  code:
    fontFamily: 'JetBrains Mono'
    fontSize: 13px
    fontWeight: '400'
    lineHeight: '1.4'
rounded:
  sm: 4px
  md: 8px
  lg: 12px
  xl: 16px
spacing:
  container-max: 1280px
  gap-sm: 8px
  gap-md: 16px
  gap-lg: 24px
  padding-card: 20px
components:
  glass-panel:
    background: '{colors.surface}'
    backdrop-filter: 'blur(16px)'
    border: '1px solid {colors.surface-border}'
    radius: '{rounded.xl}'
    shadow: '0 8px 32px 0 rgba(0, 0, 0, 0.37)'
  glow-indigo:
    shadow: '0 0 20px -5px rgba(99, 102, 241, 0.5)'
  glow-purple:
    shadow: '0 0 20px -5px rgba(168, 85, 247, 0.5)'
  glow-cyan:
    shadow: '0 0 20px -5px rgba(6, 182, 212, 0.5)'
---

# MyVibe — Visual Identity & Design System

## Brand & Style

MyVibe is a high-performance, developer-first visual dashboard for local SQL-backed vibe coding with the BMAD framework. The design language conveys precision, depth, and intelligence through a sleek obsidian dark environment, glassmorphism surfaces, vibrant neon glows, and crisp monospace details.

- **Aesthetic Posture**: Dark cyber-command center, glassmorphism, luminous gradients, and high contrast typography.
- **Tone**: Cybernetic, technical, empowering, and friction-free.
- **Core Visual Drivers**: Subdued dark slate backdrops contrast against sharp neon indigo, purple, and cyan highlights to guide developer focus.

## Colors

| Token | Hex / Value | Purpose |
|---|---|---|
| Background | `#090d16` | Deep obsidian background for maximum focus and contrast |
| Surface | `rgba(15, 23, 42, 0.75)` | Translucent dark slate panel backdrop |
| Surface Border | `rgba(255, 255, 255, 0.08)` | Ultra-subtle border ring for spatial depth |
| Primary (Indigo) | `#6366f1` | Primary action buttons, active tab indicators, accent glows |
| Accent (Purple) | `#a855f7` | Persona highlights (@mary, @winston), secondary glows |
| Cyan | `#06b6d4` | Live SQL console execution, query highlights |
| Text Main | `#f1f5f9` | High legibility primary body and heading text |
| Text Muted | `#94a3b8` | Secondary labels, descriptions, and metadata |
| Success / Done | `#10b981` | Completed stories, healthy DB connection indicators |
| Warning / In Progress | `#f59e0b` | Active work items, pending approvals |

## Typography

- **Display & Headings**: `Outfit` (Google Font) — Bold, geometric structure for headings and metric titles.
- **Body & Interface**: `Plus Jakarta Sans` (Google Font) — Modern sans-serif for UI components and content readability.
- **Code & SQL Logs**: `JetBrains Mono` (Google Font) — Monospace font for DDL schemas, terminal logs, SQL code, and table keys.

## Layout & Spacing

- **Max Container Width**: `1280px` (`max-w-7xl`), centered horizontally with responsive padding (`px-4 sm:px-6 lg:px-8`).
- **Header**: Fixed top header with glassmorphism backdrop, project dropdown, navigation pills, and quick action buttons.
- **Grid Layouts**: Responsive 12-column grid for overview stat cards (`grid-cols-1 md:grid-cols-2 lg:grid-cols-4`) and 4-column Kanban board (`grid-cols-1 md:grid-cols-4`).

## Elevation & Depth

- **Base Level**: Pure `#090d16` background.
- **Glass Panel**: Translucent slate backdrop with `backdrop-filter: blur(16px)` and `1px solid rgba(255, 255, 255, 0.08)`.
- **Hover Lift**: Micro-animation transform `translateY(-2px)` with subtle indigo shadow expansion `0 12px 40px -10px rgba(99, 102, 241, 0.2)`.
- **Glow Accents**: Neon glow shadows (`0 0 20px -5px`) assigned to key statuses and persona badges.

## Shapes

- **Card Containers**: `rounded-xl` (`16px`) for clean rounded glass containers.
- **Pills & Buttons**: `rounded-lg` (`8px`) for buttons, status tags, and navigation items.
- **Avatars & Dots**: `rounded-full` for online indicators and persona avatars.

## Components

- **Navigation Header**: Top navigation bar featuring the glowing MyVibe logo, project selector, 8 primary surface tab buttons, and action buttons.
- **Stat Cards**: Metric displays with large Outfit numbers, colored trend badges, and subtle icon accents.
- **Kanban Cards**: Story items with priority pills, epic tags, status move buttons, and agent assignment indicators.
- **Code Viewers**: Syntax-highlighted code blocks with copy-to-clipboard actions for `MYVIBE.md` and DDL schemas.
- **SQL Console**: Interactive query input area with execution response table and error output panels.

## Do's and Don'ts

### Do
- Use high-contrast monospace text (`JetBrains Mono`) for all database IDs, DDL schemas, and SQL commands.
- Apply glassmorphic translucent panels with backdrop blur to layer UI elements over the dark background.
- Maintain consistent neon color coding: Indigo for Primary/Navigation, Purple for Persona/Workflows, Cyan for SQL/Data, Emerald for Done/Success.

### Don't
- Don't use stark white solid backgrounds or high-luminance light themes that break the cyber command center aesthetic.
- Don't mix generic fallback fonts (like Times New Roman or Arial); enforce Outfit, Plus Jakarta Sans, and JetBrains Mono.
- Don't overcrowd cards with dense text without clear hierarchy and spacing.
