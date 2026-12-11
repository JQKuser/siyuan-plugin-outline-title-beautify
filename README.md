# Outline Title Beautify

A SiYuan plugin that makes the heading text in the **outline panel** stand out. It only changes the display style — it never modifies note content, blocks or Markdown.

## Features

- **Master switch**: turn the effect on/off at any time
- **Bold h1/h2 only**: limit the effect to first- and second-level headings
- **Custom font weight**: 400 / 500 / 600 / 700 / 800
- **Custom color**: pick a text color, or inherit the current theme color

All settings apply immediately and are persisted between sessions.

## Usage

1. SiYuan → Settings → Marketplace → Plugins, search "Outline Title Beautify", install and enable;
2. Open a document with headings and show the outline panel;
3. Settings → Plugins → Outline Title Beautify → gear icon to adjust the options.

## Screenshots

Before:

![before](./assets/before.png)

After:

![after](./assets/after.png)

Settings panel:

![settings](./assets/setting.png)

## Compatibility

The plugin works by overriding the CSS of the outline panel and relies on SiYuan internal class names (`.sy__outline`, `.b3-list-item`, `.b3-list-item__text`, `data-subtype`). A future SiYuan release may change this structure; update the plugin in that case.

Developed and tested on SiYuan **v3.9.0**.

## License

MIT
