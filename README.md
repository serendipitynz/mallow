<img src="src-tauri/icons/128x128@2x.png" alt="" width="128">

# mallow

> 日本語: [README.ja.md](README.ja.md)

A lightweight Markdown / config-file viewer. Open a folder, pick a file from the
tree, and view Markdown with GitHub-equivalent rendering or config files
(JSON / YAML / TOML family) as a collapsible hierarchical tree. HTML documents
are rendered too, in a sandboxed frame that runs none of their script. Images,
PDFs, and videos are shown as well, rendered by the OS-native WebView.

![A 20-second tour of mallow (no audio)](docs/assets/tour.webp)

## Install and update

Download a build for your platform from the
[latest release](https://github.com/serendipitynz/mallow/releases/latest). On
Windows, mallow is also in the
[Microsoft Store](https://apps.microsoft.com/detail/9MZ73QHVHCWD).

| Platform | Files | In-app update |
|---|---|---|
| macOS (Apple Silicon + Intel) | `_universal.dmg` | yes |
| Windows (x86_64) | `x64-setup.exe`, `x64_en-US.msi` | yes |
| Windows (x86_64) | Microsoft Store | through the Store |
| Linux (x86_64 / arm64) | `.AppImage`, `.deb`, `.rpm` | yes |

**On Windows, Edge may warn before it saves the file, and the way past the
warning is hidden.** The confirmation reports `Publisher: Unknown` and shows
only two buttons, `Cancel` and `Delete` — continue with **`Keep anyway`, in
the dropdown on the `Delete` button**. Choosing `Keep` in the download list
only brings this confirmation up; it does not save the file by itself. The
Windows bundles are not code-signed, which is what `Publisher: Unknown`
reports.

mallow can check for updates, and Settings turns the automatic check off. The
check exists from 0.7.0 onward, so from a version earlier than that, download
once by hand.

Installing an update may need the system's permission.

### The Microsoft Store version

The Store version is the same app, installed and updated differently:

- **Updates come through the Store.** mallow's own update check is left out, and
  Settings says so where its switch would be.
- **There is no `mallow` command.** The command line needs the `.exe` or `.msi`
  installer.
- **Open with lists mallow** for `.md`, `.markdown`, `.mmd` and `.mermaid` files,
  without changing the default app.

**Install one Windows version, not both.** The two cannot run at the same time:
starting one while the other is open brings the open one to the front instead.
With both installed, searching the Start menu for mallow starts the Store
version, whichever of the two results you choose.

Where the Store version keeps its settings depends on whether the `.exe` or
`.msi` version's settings folders (`%APPDATA%\net.serenebach.mallow` and
`%LOCALAPPDATA%\net.serenebach.mallow`) already exist when it is installed:

- **They exist**: the Store version reads and writes those same folders, so the
  two versions share their settings, and uninstalling the Store version leaves
  them in place. **Windows 10 before version 1903 is the exception**: there the
  Store version starts from those settings but saves its changes to a copy
  inside the package, which the other version does not see and which
  uninstalling the Store version removes.
- **They do not**: the settings are kept inside the package, under
  `%LOCALAPPDATA%\Packages\SerendpityNZ-SimpleBoxes.mallow_amkd9pgwdnzqg`, and
  uninstalling the Store version removes them.

## Features

- **Two-column UI**: file tree on the left (folder hierarchy, lazy-loaded), viewer on the right.
- **Markdown rendering**
  - GitHub-flavored Markdown (tables, `:emoji:`, task lists `- [ ]` / `- [x]`,
    GFM alerts `> [!NOTE]`, …)
  - Code-block syntax highlighting (Shiki / github-light · github-dark) with copy
  - mermaid diagrams (copy as PNG / SVG)
  - Local images by a path relative to the document (`![logo](media/logo.png)`,
    `../x.png`); a path starting with `/` or a drive letter is not resolved
  - Table of contents (outline with scroll-spy)
  - Preview / source toggle (source view has line numbers)
  - Pointing at a link, or reaching it with Tab, shows where it goes at the
    left of the bar along the bottom of the window: the address of a web link,
    the heading an in-page link (`#…`) moves to, and for any other link — a
    relative path, `mailto:`, `file:` — the link as written with **Does not
    open**, since clicking it does nothing
- **Marp slide decks**: a Markdown document whose front matter carries
  `marp: true` gains a Slides view beside preview and source — one slide at a
  time, scaled to the window, moved with the arrow keys, Page Up / Page Down,
  Space and Home / End. Present it full-screen (`Cmd/Ctrl+Enter`) or in the
  window with the app's chrome hidden (`Shift+Cmd/Ctrl+Enter`); `F` switches
  between the two while presenting, a click advances, and `Esc` leaves. `L`
  turns a laser pointer on and off while presenting — a red dot that follows the
  mouse with a short fading trail, longer while Shift is held. Dragging over the
  slide while presenting highlights that part — it stays as it is inside an
  orange frame while the rest is dimmed — until a click outside the frame or
  `Esc`; moving to another slide, resizing the window and `F` take it away too,
  and a link inside the frame still opens. Slides
  are drawn with the theme the deck names — mallow's own theme (`default`), in
  your colour family, [kinari](#slide-themes) (`theme: kinari`), or a theme from
  your [slide theme folder](#slide-themes) — and a deck that names none is drawn with
  the default theme chosen in Settings. A deck that relies on a theme mallow does
  not have, raw HTML, math or CSS at-rules mallow drops says so in a line above
  the slides. A link on a slide shows its destination at the bottom of the
  window as in the preview, except that an in-page link (`#…`) does not open on
  a slide; while presenting, the presentation covers that bar and nothing is
  shown. A link to a video or an image by a path relative to the deck —
  `[![poster](./poster.png)](./clip.mov)` — opens over the slide when clicked,
  in the Slides view and while presenting: a video starts playing with its
  controls, and Space plays and pauses it; an image is enlarged to fit the
  window. `Esc`, a click outside it or the close button takes it away and leaves
  the presentation running. Only a link opens this way — a plain image is still
  part of the slide, and a click on it advances — so link an image to itself to
  make it enlargeable. Which video formats play is the platform WebView's, as
  when a video is opened directly.
- **Custom emoji**: point Settings at a folder of images and each file name
  becomes a `:shortcode:` — Slack-style `:my-team:` renders as the picture
  instead of staying literal text. See [Custom emoji](#custom-emoji).
- **Config files** (json / jsonc / json5 / jsonl / ndjson / yaml / yml / toml)
  - Collapsible tree (expand/collapse all, tree/source toggle)
  - On a syntax error, switches to the source view and highlights the offending
    line where the parser reports one
- **CSV / TSV** (csv / tsv)
  - Shown as a table (table/source toggle); the first record is the header row
  - A large file has only part of it put in the table, with a line above saying
    what was left out — the source toggle still shows the whole document, so
    nothing the file holds is out of reach once it opens
- **XML** (xml / xsd / xsl, and `.plist`)
  - Collapsible tree (expand/collapse all, tree/source toggle)
  - On a syntax error, switches to the source view and highlights the offending
    line where the parser reports one
  - A `.plist` is examined to tell its XML and JSON forms apart, so a plist
    converted with `plutil -convert json` opens as a config tree instead
- **Plain-text files** (txt / text / log, ini / conf / cfg / properties /
  editorconfig, diff / patch, sql): shown as source with line numbers, and with
  syntax highlighting where a grammar applies — plain text has none, and every
  source view drops the highlighting (never the text) once a file passes a size
  threshold, saying so above the document. These sit apart from **Config files**
  above because the split is about which files get a structured view, not about
  which files are configuration.
- **HTML** (html / htm)
  - Rendered by default, with a rendered/source toggle. The document is shown
    with the CSS it carries inline applied, inside a sandboxed frame that runs
    none of its script — so tabs, disclosure widgets and canvas-drawn charts
    stay inert, and a line above the document says what was left out
  - Media the document references from an `<img>`, `<video>`, `<audio>` or
    `<source>` element loads from beside the document, a video poster included.
    Stylesheets and scripts do not, whether they are remote or next to the
    document, and neither does remote video. Remote images do load, as they
    already do in Markdown. Some local references fail quietly — `url()` in the
    document's own CSS above all: it neither loads nor appears in the line above
    the document, where a stylesheet beside the document does get counted
  - Links inside the document do nothing on some platforms — the document's own
    table of contents included. mallow detects that per document rather than
    reading it off the OS name, and says so above the document when it applies;
    the outline beside the document works everywhere
  - Pointing at a link inside the document, or reaching it with Tab, shows it
    at the bottom of the window as in Markdown. Where the document's links do
    nothing, every link is shown with **Does not open**, web links included —
    and an in-page link (`#…`) or a relative path shows nothing at all there,
    since it is taken out of reach of the pointer and of Tab so that clicking it
    cannot blank the view
  - An image map is the exception and its regions do nothing on **every**
    platform. Suppressing a mapped region's click has no effect on it, so the
    mechanism that leaves the document's other links working on some platforms
    cannot be used here; the region is dropped as a link before the document is
    shown instead, which is what keeps it from replacing the view with a blank
    page
  - A video shows its first frame, or its poster if it has one, but pressing its
    controls starts nothing. That was seen on macOS (WKWebView); the Windows and
    Linux WebViews have not been measured. Opening the video file itself in
    mallow plays it
  - A document with more elements or text than the frame builds, or one that
    renders taller than the frame is allowed to grow, falls back to the source
    view with a line saying so
  - **Open in default app** (in the footer, and offered in the notice) hands the
    file to whatever your OS opens `.html` with — the whole document, scripts
    and all
- **Standalone mermaid files** (.mmd / .mermaid)
- **Images, PDFs, and videos** (png / jpg / jpeg / gif / webp / svg, pdf,
  webm / mp4 / mov — plus heic/heif on macOS): rendered by the OS-native WebView
  via the Tauri asset protocol, so support depends on what the platform's WebView
  can decode (e.g. PDF is unavailable on some Linux WebKitGTK builds).
- **Live reload**: edits to the open file are detected and re-rendered automatically
  (scroll position preserved); the tree follows changes too.
- **File information**: the right of the bar along the bottom of the window shows
  the open file's modification date, size, line and character counts, and
  creation date, and follows an edit picked up by live reload. Counts are of the
  file's own text — a Markdown document or a deck is counted as written, not as
  rendered. The line count is the source view's last line number; the character
  count is of characters as you see them (an emoji with a skin tone, or `が`
  written as `か` plus a voiced mark, is one), with line breaks left out and
  spaces and tabs counted. Sizes are in KiB / MiB (1024 bytes to the KiB).
  Images, PDFs, videos and files that cannot be read as text show dates and size
  only, and a filesystem that keeps no creation date shows it as unknown. In a
  narrow window, a link's destination keeps its place on the left and the file
  information is cut from its end.
- **Open in editor**: detects and launches VS Code / Zed / CotEditor / mi (macOS),
  Notepad++ / Sakura (Windows), etc. Can also reveal the file in the OS file manager.
- **Explorer context menu**: right-click a row in the explorer (or press the
  ContextMenu key or `Shift+F10` on a focused row) to open that file in an
  editor or the default app, reveal it, or copy its path — absolute, or relative
  to the open folder. A folder's row offers Reveal and the two copies. The
  toolbar's Open menu carries the same entries for the selected file.
- **Colours**: a palette (Standard · Solarized · Dracula · Nord), chosen in
  Settings, and light / dark / auto (OS), chosen from the toolbar or in Settings.
  Dracula's light side is Alucard; Nord is dark only.
- **Text width**: how long a line of Markdown prose may run — Standard, Wide
  or Full (no limit), chosen in Settings. Tables, code blocks, diagrams and an
  image on its own line widen with the window whichever is chosen.
- **Long lines in source**: every source view wraps a line longer than the
  view, continuing it under the text rather than under the line number; turn
  it off in Settings to scroll sideways instead. A file past the highlighting
  threshold is never wrapped, whichever is chosen, because its line numbers
  would then fall out of step with the text.
- **Self-update**: check for a newer version and install it. See
  [Install and update](#install-and-update).
- **Multiple windows and the File menu**: New Window, Open…, Open Recent, and
  one window per folder so two folders can be read side by side. See
  [Multiple windows and the File menu](#multiple-windows-and-the-file-menu).
- **Open from outside mallow**: drop a file or folder onto a window, open a
  Markdown file with mallow from Finder or the file manager, or pass a path on
  the command line. See
  [Opening files from outside mallow](#opening-files-from-outside-mallow).
- **Printing and PDF export**: print a rendered Markdown document, or write it
  — or a Marp deck shown as slides — to PDF with no print dialog. See
  [Printing and PDF export](#printing-and-pdf-export).
- **Back and forward**: go back to a file the window showed before, in the
  view and at the scroll position you left it in. See
  [Back and forward](#back-and-forward).
- **Find in the open document**: `Cmd/Ctrl+F` finds text in a Markdown
  document (preview or source) and in every source view. See
  [Find in the open document](#find-in-the-open-document).
- **Hide the explorer**: `Cmd/Ctrl+B`, **View → Toggle Explorer** or the panel
  button at the end of the toolbar on the explorer's side gives the document the
  explorer's width, and brings the explorer back at the width it had.
- **Persisted settings / session restore**: theme, text width, source line
  wrapping, explorer width,
  side and whether it is shown, the
  custom emoji folder, the slide theme folder and default theme, and the
  update-check switch are saved and restored on the
  next launch — and so is the set of windows that was open at quit, each with its
  own folder, document, size and position.

## Multiple windows and the File menu

mallow opens as many windows as you want, each on its own folder, so two folders
can be read side by side. Every window has its own file tree, its own live
reload and its own document; preferences such as the theme are app-wide and
change in every open window at once.

The menu bar is labelled in the language chosen under Settings → Language; the
names below are the English ones.

| Action | Shortcut |
|---|---|
| New Window | `Cmd/Ctrl+N` |
| Open… | `Cmd/Ctrl+O` |
| Close Window | `Cmd/Ctrl+W` |
| Settings… | `Cmd/Ctrl+,` |
| Print… | `Cmd/Ctrl+P` |
| Export as PDF… | `Cmd/Ctrl+E` |
| Find… (Edit menu) | `Cmd/Ctrl+F` |
| Find Next (Edit menu) | `Cmd+G` on macOS, `F3` on Windows and Linux |
| Find Previous (Edit menu) | `Cmd+Shift+G` on macOS, `Shift+F3` on Windows and Linux |
| Toggle Explorer (View menu) | `Cmd/Ctrl+B` |
| Back (View menu) | `Cmd+[` on macOS, `Alt+Left` on Windows and Linux |
| Forward (View menu) | `Cmd+]` on macOS, `Alt+Right` on Windows and Linux |

Closing the last window quits mallow — on macOS as well as on Windows and Linux.

**Open Recent** replaces the folder in the window you are in. **Hold Cmd
(macOS) or Ctrl (Windows, Linux) while choosing an entry to open it in another
window instead.** If a window is already showing the folder you chose, that
window is brought to the front.

### Back and forward

Each window remembers the files it has shown, in order. **Back** returns to the
previous one and **Forward** undoes that, the way a browser does:

- **Keyboard**: `Cmd+[` / `Cmd+]` on macOS, `Alt+Left` / `Alt+Right` on
  Windows and Linux.
- **Mouse**: the back and forward side buttons.
- **Menu**: **View → Back** and **View → Forward**, disabled when there is
  nowhere to go.

Opening a file from the tree, or one handed to mallow from outside, adds it to
the list and drops anything you had gone back past. A file shown again — by
Back, Forward or the tree — comes back in the view you left it in (preview or
source, tree or table) and at the same place in the document. Which branches
of a JSON, YAML, TOML or XML tree you had expanded is not remembered, so a place
inside a branch you opened may come back elsewhere. A file deleted since is
skipped. The list belongs to the window's folder: opening another
folder in the window starts it again, and it is not kept across a relaunch.

On Windows and Linux the mouse buttons do nothing over a rendered HTML
document, and on Windows neither do the keys while it has the focus — click
outside it first.

### Find in the open document

`Cmd/Ctrl+F` (or **Edit → Find…**) opens a find bar above the document. Every
match is highlighted, the current one in a stronger colour, and the bar shows
where you are (`3 / 12`). **Enter** and **Shift+Enter**, the Find Next / Find
Previous keys and the bar's arrows move between matches and wrap at the ends;
**Escape** closes the bar and puts the focus back where it was.

- Case is ignored, and full-width and half-width forms are the same (`ＡＢＣ`
  finds `abc`, `ｶﾞｲﾄﾞ` finds `ガイド`). Hiragana and katakana are not.
- A match can run across formatting within a paragraph: `foobar` finds
  `foo**bar**` in the preview.
- The bar stays open when the document reloads, when you switch between
  preview and source, and when you open another file; the same text is found
  again there.
- It finds text in a Markdown document's preview and source, and in every
  source view (JSON, YAML, TOML, XML, CSV and HTML sources, and plain text,
  INI, diff and SQL). The JSON / YAML / TOML / XML trees, the CSV table and
  the rendered HTML view have no find yet. Text inside a rendered Mermaid
  diagram is not searched.
- The count stops at 1,000 (`1000+`), and only the first 1,000 matches are
  highlighted and reachable.

### Opening files from outside mallow

- **Drop** a file or folder onto a window to open it there, replacing what that
  window shows — the same as **Open…**. A file opens its folder with the file
  selected. Of several items dropped at once, only the first is opened.
- **Open With.** mallow is offered for Markdown (`.md`, `.markdown`) and, on
  macOS, Mermaid (`.mmd`, `.mermaid`) files as one of the apps that can open
  them — choose mallow under *Open With* in Finder or your file manager, or make
  it the default there yourself. **mallow does not ask to be the default, but on
  Linux it can become one**: where no default app had been chosen for Markdown,
  installing mallow made it the default on Ubuntu 24.04. To use another app,
  choose it as the default from your file manager's *Open With*. **On Windows
  mallow registers no file type**,
  because the installer could only do that by taking over the default app; use
  *Open with → Choose another app* and browse to `mallow.exe`. The
  [Microsoft Store version](#the-microsoft-store-version) is listed under
  *Open with* without this step.
- **Command line**: `mallow path/to/file.md`, `mallow path/to/folder`, or
  `mallow .` for the current directory. A relative path is read against the
  terminal's current directory, and the command returns at once. `mallow --help`
  and `mallow --version` print to the terminal. Where the `mallow` command comes
  from depends on the platform:
  - **macOS**: choose **mallow → Install 'mallow' Command…** once. It writes a
    small script to `/usr/local/bin/mallow`, asking for an administrator
    password if that folder is not writable. Install it again after moving
    mallow.app; **Uninstall 'mallow' Command…** removes it.
  - **Windows**: both installers put the command on `PATH` (the `.exe`
    installer on your own `PATH`, the `.msi` on the system's). Open a new
    terminal after installing. Removing mallow removes it again. The
    Microsoft Store version has no `mallow` command.
  - **Linux**: the `.deb` and `.rpm` packages install `/usr/bin/mallow`. An
    AppImage is not on `PATH`; link it in yourself, for example
    `ln -s ~/Applications/mallow.AppImage ~/.local/bin/mallow`.

A file or folder handed over this way opens in the window already showing its
folder, if there is one, and otherwise in a window of its own. **mallow runs one
copy at a time**: opening something while it is running reaches the running
mallow rather than starting a second one. A path that does not exist or is a kind
of file mallow does not show is reported in the window instead of being opened.

Quitting and relaunching restores the folders that were open at quit. Each
window reopens the folder and document it had, at the size and position it had.
The restore limit, the known limitations and the rest of the detail are in
[AGENTS.md](AGENTS.md).

## Printing and PDF export

Printing and PDF export are available in a Markdown document's preview mode.
PDF export is also available while a Marp deck is shown as slides (not while it
is being presented); printing is not.

**Export as PDF…** (`Cmd/Ctrl+E`) asks where to save and writes the file with no
print dialog on screen. It works on macOS, Windows and Linux.

**Print…** (`Cmd/Ctrl+P`) prints the document through the platform's own print
function. Linux is not supported at present.

- On macOS, writing a PDF through the print function can cut a long document
  short. Reselecting the printer in the print dialog sometimes resolves it.
- On Windows, a header and footer of the platform's own — date, title, URL, page
  number — are added. Check and adjust them in the print dialog.

Printing and PDF export apply a print stylesheet. Parts of the document keep the
theme that is on screen even so — mermaid diagrams among them.

A deck exported from its Slides view is written one slide per page, each page
the size of the slide (a 16:9 slide is 960×540pt) with no margin, in the colours
on screen — a deck viewed in a dark mode is written dark.

## Tech stack

- [Tauri v2](https://v2.tauri.app/) (Rust backend + OS-native WebView)
- Vite + React + TypeScript
- SCSS (no Tailwind)
- markdown-it + @shikijs/markdown-it + mermaid + markdown-it-emoji / -github-alerts / -anchor
- Config parsing: yaml / smol-toml / jsonc-parser / json5

## Custom emoji

Settings → **Custom emoji** → *Choose folder…* points mallow at a folder of your
own emoji. Every image in it (png / jpg / gif / webp / svg) becomes a shortcode
named after the file: `images/my-team.png` renders `:my-team:` as that picture.
Built-in shortcodes keep working; a name defined in your folder wins.

A `emoji.json` manifest is optional — it adds shortcodes that map to a Unicode
character rather than a file, and lets an entry name a specific image file:

```json
{
  "image_dir": "images",
  "images": [{ "name": "my-team", "file": "my-team.png" }],
  "unicode": [{ "name": "flag-nz", "char": "🇳🇿" }]
}
```

`image_dir` defaults to `images`, and falls back to the folder itself when that
subfolder does not exist. The files on disk are what count: an entry whose
`file` is missing still resolves if some image shares its name, and images not
listed in the manifest are picked up anyway. Only names made of letters,
digits, `_`, `+` and `-` are accepted.

## Slide themes

mallow carries two themes a deck can name without any setup: its own, `default`,
drawn in your colour family, and **kinari** (`theme: kinari`) — unbleached paper
in Light, paper dyed in sumi ink in Dark. kinari is a Marp theme in its own right,
kept and released at
[serendipitynz/marp-theme-kinari](https://github.com/serendipitynz/marp-theme-kinari),
where you can also get it for Marp CLI and the VS Code extension; mallow carries a
copy of one of its releases, and either one can be the default theme.

Settings → **Slide themes** → *Choose folder…* points mallow at a folder of Marp
themes. Each `.css` file directly inside it (not in its subfolders) that carries
an `@theme <name>` comment becomes a theme a deck can ask for with
`theme: <name>`, as in Marp's own tools. Settings lists each theme with its file,
and each file left out with the reason: no `@theme` comment, CSS that cannot be
parsed, or a name that cannot be used — `default` and `kinari` are mallow's, and
when two files claim one name neither is used, so which theme a name means never
depends on the order the files are listed in. The folder is read again each time
a deck is shown as slides, so an edited theme shows on the next visit.

**Default theme** is the theme for a deck that names no theme, or one mallow
does not have; out of the box it is mallow's own. A default theme whose file has
since gone is shown as not found, and decks are drawn with mallow's theme until
it comes back.

A folder theme is CSS from outside the app, so it goes through the same rules as
a deck's own CSS (see [Security](#security)): only its `@media`, `@supports` and
`@container` at-rules are kept — a theme names installed fonts by family rather
than loading them with `@font-face`, and cannot `@import` another theme —
`url()`s are resolved against the theme file's own folder, and an `asset:` URL
the theme writes itself is removed. What was removed is listed in Settings beside
the theme.

A deck's `size` takes the theme's `@size` entry of that name
(`/* @size 4:3 960px 720px */`), as Marp's own tools do; a theme with no entry for
it is drawn at its own size, and the line above the slides says so. mallow's own
theme and kinari both have `16:9` and `4:3`.

A theme follows Light / Dark only if it is written to: mallow gives a slide the
page's `color-scheme`, so a theme whose colours are `light-dark()` pairs follows
the mode, and any other theme is drawn as written in both. Code blocks follow the
mode whatever the theme.

## Security

mallow is meant to open **untrusted** documents safely, so rendering has a clear
boundary. Markdown and HTML are contained by different mechanisms, because a
Markdown document never becomes live DOM and an HTML one does:

- **No raw HTML.** markdown-it runs with `html: false`, so a literal `<script>`
  or `<img onerror=…>` in a document is shown as text, never executed. URL schemes
  markdown-it deems dangerous (`javascript:`, `vbscript:`, `file:`, non-image
  `data:`) are dropped from links. Only `http(s)` links open (in the OS browser);
  in-page `#anchors` scroll, and any other scheme is inert.
- **A Marp deck's own CSS** (`<style>` in the deck, or its `style` directive) is
  applied while the deck is shown as slides — the one case where a Markdown
  document's CSS reaches the page. It is scoped to the slides, keeps only its
  `@media`, `@supports` and `@container` at-rules (fonts, keyframes, `@import`
  and the rest are removed and named above the slides), resolves `url()`s like
  images — relative paths against the document, an `asset:` URL the deck writes
  itself removed — and is held inside the slide area, so nothing in it can draw
  over the rest of the app. Remote `url()`s load, as remote images do. A theme
  from the [slide theme folder](#slide-themes) goes through the same rules, its
  `url()`s resolved against the theme file's folder, and reaches no further.
- **mermaid** runs with `securityLevel: 'strict'` — sanitized SVG, no click
  bindings or embedded script in diagrams.
- **Content Security Policy** (in `tauri.conf.json`) is the second layer: scripts
  are limited to the bundled app code (`'self'` plus `'wasm-unsafe-eval'` for the
  Shiki highlighter). `'unsafe-inline'` is not allowed in `script-src`, so injected
  inline scripts and event handlers cannot run even if they reached the DOM.
- **Local media** (images / PDFs / videos) is served over the Tauri asset
  protocol, whose scope starts empty and is widened only to folders the user
  opens (and to the custom emoji and slide theme folders). The CSP allows
  `asset:` URLs for `img`/`media`/`frame` sources. In a Markdown document, mallow is the only
  thing that writes one: an image path relative to the document is resolved
  against the document's folder and turned into an `asset:` URL, while an
  `asset:` URL the document writes itself is dropped from the image. A relative
  path may climb with `..`, so a document can show an image from any folder
  mallow has opened in this session — never from one it has not.
- **Rendered HTML** is the one file kind whose content really does become DOM,
  so it is contained by the frame around it rather than by escaping. The
  document is loaded into an iframe with `sandbox="allow-same-origin"` and
  **no** `allow-scripts`: nothing in it executes, no form submits, no popup
  opens, and it cannot navigate the app away — while mallow itself can still
  read the document to build the outline and measure its height. The CSP above
  applies to it as well, since a `srcdoc` document inherits it. Those are two
  layers, but not equally broad ones: a relative `<script src="./x.js">` is
  stopped by the sandbox alone, because the frame resolves it against mallow's
  own URL. There is **no element allowlist and no HTML sanitizer** — nested
  `<iframe>` / `<frame>` and `<base>` are removed for rendering and network
  reasons, not as sanitization. What remains reachable from a document is the
  network exposure Markdown already has: remote images load, and so does
  `url(https://…)` in the document's own CSS.

## Development

`pnpm install` covers the frontend only; the Rust toolchain is what
`pnpm tauri dev`, `pnpm tauri build`, `cargo check` and `cargo test` all rest
on. You need:

- A stable Rust toolchain installed via [rustup](https://rustup.rs), with
  `cargo` on `PATH`. This repository pins no Rust version of its own.
- Node.js, and pnpm at the version `package.json` pins.
- Your platform's system dependencies, per
  [Tauri v2's prerequisites](https://v2.tauri.app/start/prerequisites/) — the
  Xcode Command Line Tools on macOS, and the Windows and Linux packages that
  page lists.

Without a toolchain on `PATH`, `pnpm tauri build` stops on the missing `cargo`
or `rustc` rather than on anything wrong with the command. The message seen here
was
`failed to run 'cargo metadata' command to get workspace directory: … No such file or directory (os error 2)`.

A local `pnpm tauri build` also stops when `TAURI_SIGNING_PRIVATE_KEY` is
unset. `pnpm tauri build --no-sign` is the contributor path — it skips code
signing as well, so it is not a release path — and `pnpm tauri dev` needs no
signing at all;
[AGENTS.md](AGENTS.md#signed-self-update-the-update-channel) is the runbook.

```sh
pnpm install
pnpm tauri dev      # run in dev (hot reload)
pnpm tauri build    # release build (produces .app / .dmg, etc.)
pnpm build          # frontend type-check + bundle only
pnpm test           # frontend unit tests (Vitest)
cargo check         # Rust type-check (run inside src-tauri/)
cargo test          # Rust unit tests (run inside src-tauri/)

# Regenerate the app icons from the master image
pnpm tauri icon src-tauri/icons/app-icon.png
```

## Layout

```
src/                Frontend (React + TS)
  components/        Explorer / Viewer / MarkdownView / ConfigView / SourceView / ...
  lib/              markdown, shiki, mermaid, config-parse, frontmatter, watch, settings, theme ...
  hooks/useFileTree  Centralized file-tree state (lazy load, refresh, expansion)
  styles/           SCSS (_vars / global / app / markdown / config / source / table / xml)
src-tauri/          Rust backend
  src/commands.rs   read_dir_tree / read_file / path_exists / allow_media_dir (std::fs)
  src/watch.rs      Recursive file watching via notify (emits the fs:change event)
  src/editors.rs    Editor detection / launch / reveal in OS / open in the default app
  icons/app-icon.png  Icon master (input for regeneration)
```

## Acknowledgements

- Inspired by [Shiba](https://github.com/rhysd/Shiba), a Markdown previewer by rhysd.
- UI icons from [Lucide](https://lucide.dev) (ISC).

## License

mallow is licensed under the [MIT License](LICENSE). The licenses of the bundled
third-party components are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
