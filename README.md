# Heading & Outline Beautify

A SiYuan plugin that styles **headings in the editor** and **items in the outline panel**, and can add `1 / 1.1 / 1.1.1` section numbers that always stay in sync between the two.

It only changes how things look — it never modifies your notes, block data or Markdown source.

> 🎨 **More color themes · share your own · discussion (Chinese community thread)**
> 👉 https://ld246.com/article/1798129766255
>
> Use **Copy color theme** in the panel to export your heading colors and sizes as a JSON snippet and post it in the thread;
> paste someone else's snippet back into the panel to apply it in one click.

## Features

### 1. Heading style — two exclusive modes

A radio group at the top of the settings panel picks the active mode; the other one is dimmed and locked.

- **Batch mode (global outline color)** — one color and weight for the whole outline, optionally limited to H1/H2. This mode never touches editor headings.
- **Per-level mode (H1–H6)** — one row per level, with **two size fields**:
  - **Editor area** changes only that level's heading size inside the document;
  - **Outline area** changes only that level's entry size in the outline panel.
  - Color and weight are single per level and shared by the editor and the outline, so the color always matches; only the size can differ.
- **Empty means inherit** — any field you leave blank is simply not overridden, so your theme's own styling stays intact.
- Highest priority, keeps working after you switch themes.

### 2. Section numbers (separate switch)

- Numbers follow the real heading nesting: H1 gives 1, 2, 3; the level below gives 1.1, 1.2; then 1.1.1.
- **Every document starts again from 1** instead of continuing from another document (SiYuan keeps the editors of several tabs in the page at once).
- **The editor and the outline share one numbering result**, so long documents never show mismatched numbers between the two.
- Long documents load progressively while scrolling; the plugin reads the whole document outline, so parts you have not scrolled to are numbered correctly too.
- Options: number before or after the heading text, level separator (`.` for 1.1, `-` for 1-1).
- The number color and size are split into "editor area" and "outline area" as well; leave them empty to follow the matching heading.
- Numbers are display-only: nothing is written into your note, and copying or exporting is unaffected.

### 3. Heading level tag (separate switch)

- When on, each heading in the editor is prefixed with `(H1)`–`(H6)`, so you can tell the level without clicking into the heading.
- The tag inherits the heading's own color, font and weight and is one size smaller, so it follows your heading style.
- Works together with section numbers: `(H2) 2.1 Heading text`.
- Editor only — the sidebar outline gets no tag.
- Display-only as well: nothing is written into your note, copying and exporting stay clean.

### 4. Top-bar shortcut

- Adds a button in the top-right corner that **opens this plugin's settings directly**, no need to dig through Settings → Plugins.
- Right-click it for: open settings / temporarily disable styles / reset all settings.
- The icon dims when the master switch is off.
- Not shown on mobile or in SiYuan's standalone settings window.

### 5. Share color themes (JSON copy / paste)

- **Copy color theme** exports the colors and sizes of every heading level — editor size, outline size, outline color, and the section number colors and sizes — as a JSON snippet.
- **Paste / edit config** takes a JSON snippet, validates it, then asks you to confirm before applying.
- A theme package only touches **colors and sizes**. It never changes your weights or switches (section numbers, outline, top-bar), so applying someone's colors cannot silently flip your settings.
- Switches such as `outline.enabled` are untouched: if it is off, the colors are stored but not rendered, and they show up as soon as you turn it on yourself — no need to paste again.
- Bad input never applies: invalid JSON, wrong colors (`#rrggbb`; shorthand like `#f80` is expanded for you), sizes outside 6–120, or booleans written as strings are all rejected as a whole, with a hint, leaving your settings intact.

### 6. Misc

- Master switch restores the theme's original look in one click.
- One-click reset of all settings.
- Changes apply immediately and persist across restarts.

## Usage

1. Install and enable the plugin;
2. Open a document with headings and show the outline panel;
3. Click the top-bar button (or Settings → Plugins → Heading & Outline Beautify → gear);
4. Pick a mode, adjust size / color / weight, then enable "Section numbers" if you want numbering.
5. To switch to a ready-made theme, paste the JSON from the community thread into **Paste / edit config**.

## FAQ

**Q: I picked weight 500 / 600 / 800 but nothing changed.**
Font weight depends on the font you are using. Many fonts only ship 400 regular and 700 bold, so 500 / 600 / 800 are substituted with the nearest available weight and look identical. Try a font with more weights (e.g. Source Han Sans, Inter) to see the difference.

**Q: I enabled numbering and now see two sets of numbers.**
Some themes (e.g. SiYuanSimpleTheme) number headings themselves. Turn the theme's own numbering off first. This plugin never edits theme files or other plugins.

**Q: The top-bar button disappeared.**
Check whether the "Top-bar shortcut" switch is off; it also never appears on mobile or in the standalone settings window.

**Q: Font size changes have no effect.**
Make sure you are in the right mode (batch mode only affects the outline), and check whether that field is left empty — empty means inherit from the theme.

## Compatibility

The plugin relies on SiYuan's UI structure; a future major release may require a plugin update. Developed and tested on SiYuan v3.9.0.

Implementation is deliberately small: the plugin injects a style sheet and tags headings and outline items with their numbers. It does not modify your notes, themes or other plugins.

## License

MIT
