# ColorCoder Tables

A 2D Kanban and swimlane task board plugin for Obsidian. Every task is a Markdown file with YAML frontmatter, organized with typed properties, virtual grouping, and color rules.

![Version](https://img.shields.io/badge/version-1.1.1-blue)
![License](https://img.shields.io/badge/license-GPL--3.0-green)
![Obsidian](https://img.shields.io/badge/Obsidian-1.13.0%2B-purple)

## Screenshots

<img src="assets/ColorCoder_presentation.gif" alt="ColorCoder Tables board demo" width="100%">

*Color-coded board with drag and drop between columns and swimlanes, plus hidden groups.*

<img src="assets/Color_Rules_screen.png" alt="Color Rules settings tab" width="100%">

*Condition and gradient color rules with live preview and priority ordering.*

## Why I built this

I wanted Notion-style databases and Kanban boards inside Obsidian without switching apps or giving up plain Markdown files. I maintain this for my own daily workflow and share it for free with no telemetry and no cloud backend.

## Features

- **Task-as-File:** Each task is a regular Markdown note with YAML frontmatter. You can edit, grep, or version-control tasks like any other note. Reads and writes use Obsidian's `parseYaml`/`stringifyYaml` APIs (including CRLF line endings and special YAML characters).
- **2D board (columns and swimlanes):** Group tasks by one property across columns and optionally by a second property in collapsible swimlanes.
- **First-run setup wizard:** After creating your first board (or anytime from Settings), a wizard scans properties in that folder, infers their types, and suggests editable color rules saved straight to the board.
- **Quick Add modal:** Typed input form for text, number, checkbox, date/datetime, select, multi-select, and reference fields. Detects filename collisions (NFC and case-insensitive) and asks before creating `name (n).md` instead of overwriting existing notes. Empty fields are skipped, and `title` is written only when it differs from the filename.
- **Property adoption:** Automatically detects frontmatter keys and infers types (`text`, `number`, `checkbox`, `date`, `datetime`, `select`, `multiselect`, `reference`), syncing newly seen options across Settings, new boards, and onboarding.
- **Color rules:** Condition rules (`Priority = High`) and gradient rules generated from your schema and select options. Drag rules or values to reorder them, edit gradient endpoints, add custom gradient values, and pick from unused-value suggestions. Renaming or removing properties updates rules automatically.
- **Virtual grouping and segmented views:** Group tasks by frontmatter values across folders, and split boards into segments by project type, duration, or other fields.
- **Per-board settings:** Each board stores its own snapshot of schema, views, color rules, and display options. Global Settings only seed newly created boards. Modals stage changes with diff confirmation, apply summaries, and scroll preservation.
- **Drag and drop (desktop and mobile):** Slot-based drop targets, insertion indicators, and vertical/horizontal auto-scroll. On touch devices, long-press a card to drag with a ghost preview.
- **Notion import:** Import a Markdown & CSV Notion export into a vault folder. Row notes with frontmatter become tasks, database index pages are skipped, and a board file is created automatically.
- **Theme support:** Uses Obsidian CSS variables for light and dark themes.

## Usage

### 1. Create a board

Run **Create ColorCoder board** from the Command Palette, or right-click a folder in the file explorer and pick **Create ColorCoder board here**.

The plugin creates a board file named after the **database file name** setting in **Settings → ColorCoder Tables → General** (default: `ColorCoder-board.md`). It includes tasks from that folder and its subfolders.

### 2. Run the color setup wizard

Creating your first board opens the onboarding wizard. It scans notes in the folder, adopts detected property types, and suggests condition and gradient rules you can edit or reorder before saving them to the board. You can reopen it anytime from **Settings → ColorCoder Tables → Color rules**.

### 3. Add tasks

Open a board or run **Quick add task**, choose the target board, and fill in the form for each detected property. Pressing Create saves a Markdown file next to the board. If a file with the same name already exists, Quick Add asks before creating a numbered `name (n).md` copy.

### 4. Move cards

- Drag between columns to update the column property (for example, `Status`).
- Drag between swimlanes to update the swimlane property (for example, `Priority`).
- Drag within a column to reorder cards.
- On phones and tablets, press and hold a card to start dragging.

### 5. Set up color rules

Open **Settings → ColorCoder Tables → Color rules** (defaults for new boards) or click the paint palette icon on a board and go to **Color rules** (for that board only).

- **Condition rules:** match a property, operator, and value to background and text colors.
- **Gradient rules:** interpolate colors across an ordered list of values, with editable start/end colors, free-text values, and unused-value suggestions.
- **Priority:** drag rules to reorder them. The first matching rule wins.

### 6. Customize a board

Click the paint palette icon on a board (or use the customize board command) to change:

- **General:** cards per column, panel tinting, font size, compact toolbar.
- **View:** column/swimlane order, sorting, visible groups, card fields.
- **Properties:** types, options, hidden/excluded properties, adopting newly found keys.
- **Color rules:** rules stored inside that board file.

### 7. Import from Notion

1. Export the Notion database as **Markdown & CSV**.
2. Run **Import Notion export**.
3. Select the export folder, then the destination folder in your vault.

Row notes containing frontmatter are converted into task files, database pages are skipped, and a new board is created in the destination folder.

## Installation

### Community plugins

1. Open **Settings → Community plugins → Browse**.
2. Search for **ColorCoder Tables**.
3. Click **Install**, then **Enable**.

### Manual

1. Download `main.js`, `manifest.json`, and `styles.css` from the [Releases page](https://github.com/jaho123i/ColorCoder_Tables_System/releases).
2. Copy them into `<your-vault>/.obsidian/plugins/colorcoder-tables/`.
3. Reload Obsidian and enable **ColorCoder Tables** in Community plugins.

## Development

Clone the repository into `.obsidian/plugins/` inside a test vault, then:

```bash
npm install
npm run dev     # watch mode
npm run build   # production build
npm test        # run tests
npm run lint    # ESLint
```

<details>
<summary>Project structure and frontmatter format</summary>

### Project structure

```
src/
├── main.ts                    # Entry point and centralized vault listeners
├── core/
│   ├── ColorCoderManager.ts   # Board files, schemas, task loading
│   ├── task-file-manager.ts   # YAML frontmatter read/write and collision checks
│   ├── property-types.ts      # Type inference and normalization
│   ├── property-adoption.ts   # Adopting detected properties into schemas
│   ├── virtual-grouping.ts    # Grouping across folders by frontmatter
│   ├── color-coding.ts        # Condition and gradient rules
│   ├── segmented-view.ts      # Board segments
│   ├── notion-importer.ts     # Notion export conversion
│   ├── touch-drag.ts          # Long-press touch drag and ghost preview
│   ├── drop-target.ts         # Slot-based drop target calculation
│   ├── drag-autoscroll.ts     # Edge auto-scrolling during drag
│   └── settings-diff.ts       # Diff summaries for modal edits
├── components/
│   ├── ColorCoderView.tsx     # Obsidian View and React root
│   ├── BoardView.tsx
│   ├── BoardColumn.tsx
│   ├── BoardSwimlane.tsx
│   ├── BoardCard.tsx
│   ├── SettingsTab.tsx
│   └── shared/property-ui.ts  # Shared Settings/Customize renderers
├── hooks/
├── modals/
├── types/
└── utils/
```

### Frontmatter format

Boards are Markdown files storing their schema, views, color rules, and per-board options in YAML:

```yaml
---
ccBoard: true
schema: []
views:
  - id: default
    type: board
    filters: []
    sorts: []
    groupByColumnId: Status
    swimlaneColumnId: Priority
colorRules: []
---
```

Task properties are picked up directly from each note's frontmatter:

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

</details>

## Feedback and bugs

- **GitHub Issues:** bug reports, feature requests, and documentation fixes.
- **Obsidian Discord:** quick questions (tag `@jaho123i`). Issues reported only on Discord are easy to lose, so please open a GitHub Issue for bugs.

## Support

ColorCoder Tables is free to use, with no donation links set up.

## License

GPL-3.0. See [LICENSE](LICENSE).

## Credits

Built with React on top of the Obsidian plugin API by [jaho123i](https://github.com/jaho123i).