# Campaign page editor

A campaign page builder that runs entirely in the browser. It edits a campaign, previews it as a
real page, saves the campaign as a project file, and downloads the finished site as a zip. There is
no build step, no package manager, no server side and no database. Everything is plain HTML, CSS and
JavaScript, and the campaign itself is one JSON object.

The editor is built for one kind of page: a campaign or appeal page with a header, a hero, numbers,
a timeline, sections of copy, videos, sources and a share block. It is not a general website builder.

## Running it

Open `index.html` in a current Chrome, Safari, Firefox or Edge. That is all.

If your browser blocks local storage for pages opened straight from disk (some do), serve the folder
instead:

```
python3 -m http.server 8000
```

then open `http://localhost:8000/`. Any static file server works.

Everything the editor needs to run is in this folder: the icons are files next to `index.html`, and
the campaign it opens with is bundled, so a fresh copy shows a full example rather than an empty
page.

One thing comes from outside while you edit: the preview asks Google Fonts for the chosen typeface.
The pages the editor publishes do not, because the download carries the font files itself. If the
editor has to run with no network at all, the preview's `@font-face` rules are the place to change:
the seven faces are already embedded as data in `fonts.js`.

## The files

| File | What it does |
| --- | --- |
| `index.html` | The editor page. Loads the scripts below in order and holds the panel and preview markup. |
| `app.css` | Styles for the editor interface only, not for the pages it publishes. |
| `app.js` | The editor: the panel, the live preview, undo and redo, the Library, loading and saving, and the download. |
| `site.js` | The page builder. Turns the project into the published page's HTML, CSS and JS, holds the defaults for each block type, and draws the DP picture. |
| `fonts.js` | Seven woff2 typefaces embedded as base64, so nothing is fetched at run time: Fraunces, Source Serif 4, Lora, Newsreader, Inter, Work Sans, IBM Plex Sans. All are Google Fonts under the SIL Open Font License 1.1. |
| `zip.js` | A small ZIP writer, store method only. Used to build the download. |
| `demo-photo.js` | Two example photographs used by the demo campaign. |
| `favicon-defaults.js` | The default browser icons a new campaign starts with, at three sizes. |
| `preview.html` | The empty document the preview frame starts from. |
| `editor-mark.png`, `favicon-32.png`, `apple-touch-icon.png` | The editor's own icons. |

Nothing here is generated. Edit the files directly.

## The project data

The whole campaign is a single object. It is what the editor keeps in local storage, what
`Save project` writes to a file, and what travels inside the exported zip.

```json
{
  "version": 2,
  "campaign": {
    "name": "Save the Forest",
    "accent": "#2e4a79",
    "headingFont": "fraunces",
    "bodyFont": "system",
    "url": "https://example.org/campaign",
    "description": "One line about the campaign.",
    "footerText": "Optional footer line."
  },
  "languages": ["English"],
  "languageDetails": [{ "id": "English", "name": "English", "short": "EN", "folder": "en" }],
  "sections": [ ]
}
```

`campaign.url` is the address the page will live at. It is optional, and it decides the canonical
link and the absolute image URLs on the published page.

`languages` lists the languages a campaign is published in. The first one is the main page, and each
other language becomes its own folder in the download.

### Sections

`sections` is an ordered array. Each entry is one block on the page.

```json
{
  "type": "stake",
  "tone": "ink",
  "radius": "0",
  "space": "large",
  "heading": "What's at stake",
  "intro": "One paragraph of context.",
  "items": [{ "title": "A title", "text": "A sentence." }]
}
```

Every section carries these:

- `type` picks the block. The list lives in `SECTION_ORDER` in `site.js`.
- `tone` is `ink` (plain), `muted`, `paper` (dark) or `accent`.
- `radius` and `space` are the block's corner and vertical rhythm.
- `hidden` is a boolean. Present and `true` means the section is kept in the project and left out of
  the published page. Nothing else about the section changes, so showing it again restores it
  exactly. The editor keeps hidden sections in the panel, marked.
- `typeStyles` holds per field type overrides, keyed by field name: `{ "heading": { "size": 34,
  "bold": true, "italic": false } }`. An absent field means the design's own type.
- `tr` holds translations of the text fields: `{ "heading": { "Hindi": "..." } }`.
- `items` is the block's list, for the blocks that have one.

Photographs are data URIs inside the project, never links. A picture is uploaded, embedded, and
carried in the zip, so a published page never depends on another host.

## Saving and loading

`Save project` writes one file, `<campaign-name>-project.json`: the object above, as it stands,
including hidden sections and every setting.

`Load project` takes any of three things and asks whether to replace the open campaign or add to it:

- that project file,
- the zip from `Download site`,
- a page the editor published, because the page carries the project inside it in a
  `<script type="application/json" id="campaign-project">` block.

Any other HTML file is read into blocks instead, so a page built elsewhere can be brought in and
edited.

The editor also keeps the current campaign in the browser's local storage as you work, and keeps one
previous copy for undo across a reload. Clearing the browser's site data clears that, which is what
the project file is for.

## Downloading the site

`Download site` builds a zip:

```
index.html            the page
style.css             the page's styles
script.js             the page's own script (DP, sliders, share, video)
README.md             short notes for whoever uploads it
campaign-project.json the campaign, so the zip can be loaded back into the editor
images/               the pictures the page uses
fonts/                the typefaces the page uses
```

Upload the unzipped folder to any static host. Nothing needs a server, a database or a build. If a
block carries an uploaded page of its own, for example a mail page for a "send an email" button, that
file rides along at the root of the zip.

## Adding a block type

Five places, in this order:

1. `site.js`, `SECTION_ORDER`: add the type name. This is the order the Library offers.
2. `site.js`, `newSection()`: add a `case` that returns the block's starting fields.
3. `site.js`: write the render function. `dpHtml()` and `sourcesHtml()` are good models: it takes the
   section and returns lines of HTML. Then add a `case` for it in the switch inside `buildSite()`.
4. `site.js`, the page stylesheet: the published page's CSS is a template string in this file. Add
   the block's classes there. Keep them namespaced to the block.
5. `app.js`, `SCHEMA`: list the fields the panel shows. Field types in use are `text`, `textarea`,
   `select`, `image`, `photos`, `font`, `caption`, `toggles`, `check`, `icon`, `code`, `pagefile`,
   `anchor`, `anchorpick` and `langtext`. Add an entry to `LIBRARY` as well, with the one line
   description and the icon path the Library card shows.

Two rules the code depends on:

- The panel is generated from `SCHEMA`, so a field that is not listed there cannot be edited.
- The preview and the export run the same builder, `buildSite()`. A block that renders there renders
  in the download, and there is no second template to keep in step.

## What must not change

Three things have to keep working, whatever else is edited. They are the promise the editor makes to
a campaign that already exists.

1. **A project saved before a change still opens after it.** `fixtures/project-v2-baseline.json` is
   the whole project as `Save project` wrote it on 23 December 2026, before the import work. Load it
   after any change: it must come back with every section, every word and every picture, and
   `Save project` must write the same bytes it did before. `fixtures/project-v2-structure.json` is
   the same file with the pictures replaced by a note, for reading and diffing.
2. **A page this editor published still opens as a project.** The page carries the campaign in its
   `campaign-project` block, and the zip carries `campaign-project.json`; both go through the same
   load path, so a change that breaks one breaks the other.
3. **The JSON path itself does not move.** `Save project`, `Load project` of a `.json` or a `.zip`,
   and the `campaign-project.json` inside every download are frozen: the same project in gives the
   same bytes out. Work on reading someone else's HTML goes in the import functions
   (`impBlocks`, `impPlan`, `importHtml`, `commitImport` and the helpers beside them), never in the
   project reader or writer.

How to check, after any change, before it ships:

- `fixtures/check.sh` loads the saved project, saves it again and compares the two files byte for
  byte. It prints PASS or FAIL and the first byte that differs, and it needs nothing but a browser;
- import an old campaign page, download the site, unzip it, load the zip back, and confirm the same
  sections with the same words and links;
- open a published page's HTML and confirm it still loads as a project rather than being read into
  blocks.

A change that fails any of these is wrong, whatever it fixes elsewhere.

## Notes

- The DP picture is drawn on a canvas at 1080 by 1080 and downloaded in the visitor's browser. The
  campaign photo is embedded, and the ring of text, the shade and the crop are all drawn from the
  block's settings.
- Type sizes are in CSS pixels. A block's own type can override the design per field, and an empty
  override means the design's value.
- The editor never contacts the campaign's live site. Publishing is uploading the zip.
- A published page only reaches outside for what its content asks for: a YouTube or Vimeo thumbnail
  for a video block, and the share links. Nothing else.
