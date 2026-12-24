# ColorCoder Obsidian Tables

A 2D Kanban/Swimlane task board plugin for Obsidian with Task-as-File architecture, virtual grouping, and dynamic color coding.

## Features

- **Task-as-File Architecture**: Every task is a Markdown file with YAML frontmatter
- **2D Kanban Board**: Columns + collapsible swimlanes for multi-dimensional visualization
- **Dynamic Properties**: Any frontmatter key becomes a board property — status, priority, due dates, or your own fields
- **Virtual Grouping**: Group tasks by shared frontmatter values across folders (solves the directory problem)
- **Dynamic Color Coding**: Visual mapping of colors to any property, with condition and gradient rules
- **Segmented Views**: Split/bucket board segments by project type, duration, or custom criteria
- **Dark-mode Native Styling**: Matches Notion's aesthetic with Obsidian CSS variables
- **Notion Import Integration**: Seamless migration from Notion databases

## Installation

### For users (add to a vault)

Copy these 3 built files from the repo into your vault's plugin folder:

```
main.js            → <vault>/.obsidian/plugins/colorcoder-obsidian-tables/main.js
manifest.json      → <vault>/.obsidian/plugins/colorcoder-obsidian-tables/manifest.json
styles.css         → <vault>/.obsidian/plugins/colorcoder-obsidian-tables/styles.css
```

Then enable **ColorCoder Obsidian Tables** in Obsidian → Settings → Community plugins.

### For developers

1. Clone this repository into your Obsidian vault's `.obsidian/plugins/` folder
2. Run `npm install` to install dependencies
3. Run `npm run build` to build the plugin
4. Enable "ColorCoder Obsidian Tables" in Obsidian's Community Plugins settings

## Quick Start

1. **Create a board in the folder you want** — run the command *Create ColorCoder board* (or right-click a folder → *Create ColorCoder board here*). Pick the folder, and a board file is created there named after the configured **database file name** in **Settings → ColorCoder tables → General** (default `ColorCoder-board.md`). Boards show tasks from that folder **and all subfolders**.
2. **Set up color coding** — the first time a board is created (or any time you re-run the wizard from **Settings → ColorCoder tables → Color rules**) a welcome wizard scans your files, suggests default color rules, and lets you save them into the new board.
3. **Add tasks** — open the board, then run *Quick add task*: pick the board and fill in a title plus one field per detected property. Each task is a Markdown file with YAML frontmatter next to the board.
4. **Move cards** — drag a card between columns to change its column value (the file's frontmatter updates), or between swimlanes to change the swimlane property.
5. **Color coding** — configure rules in **Settings → ColorCoder tables → Color rules**: pick a property, an operator, and a value, and matching cards get your background/text colors. Gradient rules color a property across an ordered list of values.
6. **Import from Notion** — export a Notion database as **Markdown & CSV**, then run the command *Import Notion export*. Pick the export folder, then the destination vault folder. Every exported row note with frontmatter becomes a task, database pages are skipped, and a board is created in the destination.

## Development

```bash
# Install dependencies
npm install

# Development mode (watch)
npm run dev

# Production build
npm run build

# Run tests
npm test

# Lint
npm run lint
```

## Project Structure

```
src/
├── main.ts                 # Plugin entry point
├── core/                   # Domain logic
│   ├── ColorCoderManager.ts   # Board files, schemas, task loading
│   ├── task-file-manager.ts   # Frontmatter read/write
│   ├── property-types.ts      # Property type inference + normalization
│   ├── property-adoption.ts   # Adopting detected properties into a schema
│   ├── virtual-grouping.ts    # Group tasks by a frontmatter field
│   ├── color-coding.ts        # Condition + gradient color rules
│   ├── segmented-view.ts      # Board segments
│   └── notion-importer.ts     # Notion export → task conversion
├── components/             # React components mounted into the Obsidian View
│   ├── ColorCoderView.tsx     # Obsidian View ↔ React root
│   ├── BoardView.tsx
│   ├── BoardColumn.tsx
│   ├── BoardSwimlane.tsx
│   ├── BoardCard.tsx
│   ├── SettingsTab.tsx
│   └── shared/property-ui.ts  # Settings/Customize renderers
├── hooks/                  # Custom React hooks
├── modals/                 # Modal dialogs (board picker, quick add, folder picker, Notion import, onboarding)
├── types/                  # TypeScript types
└── utils/                  # Utility functions
```

## Configuration

Each board is a self-contained Markdown file whose frontmatter stores its schema, views, color rules, and per-board settings. Global Settings only seed **new** boards:

```yaml
---
ccBoard: true
schema: []
views: [{"id":"default","type":"board","filters":[],"sorts":[],"groupByColumnId":"Status","swimlaneColumnId":"Priority"}]
colorRules: []
---
```

Task properties are **dynamic**: any frontmatter key on a task file is detected and becomes a typed property (`text`, `number`, `checkbox`, `date`, `selection`, `list`, or `reference`). Values are stored as-is in each task's frontmatter:

```yaml
---
Status: To do
Priority: high
Time: < 15 min
Due date: 2026-01-01
Tags:
  - home
---
```

## License

GPL-3.0
