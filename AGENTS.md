# AGENTS.md

> 日本語: [AGENTS.ja.md](AGENTS.ja.md)

Guidance for agents and contributors working in this repository. **mallow** is a
standalone, lightweight desktop Markdown / config-file viewer. See
[README.md](README.md) for the user-facing overview.

## Commands

```sh
pnpm install
pnpm tauri dev      # run the app with hot reload
pnpm build          # frontend type-check (tsc) + bundle (vite) — validate FE changes
pnpm test           # frontend unit tests (Vitest, run once); pnpm test:watch to watch
pnpm mutation --since main   # mutation testing of src/lib on the branch's diff (Node 24+; a bare run is the full one)
pnpm lint           # Biome lint + format + import-order check (no writes)
pnpm lint:fix       # apply Biome's safe fixes, sort imports, format
pnpm format         # format only
pnpm lint:ci        # what CI runs (biome ci) — non-writing, fails on errors
pnpm tauri build    # release build + bundle
./scripts/macos-sign-build.sh   # signed + notarized macOS build (needs .env.signing)
pwsh scripts/msix-build.ps1   # Microsoft Store MSIX from a release tag, on Windows (TASK-64; -AllowUntagged -Thumbprint <cert> for a local install)
pnpm tauri icon src-tauri/icons/app-icon.png   # regenerate all app icons
pnpm notices        # regenerate THIRD-PARTY-NOTICES.md (bundled dep licenses)
node scripts/kinari.mjs verify   # check mallow's copy of kinari against its release (needs ../marp-theme-kinari)
pnpm release 0.4.0  # bump the version everywhere, commit, tag (--push to push)
cargo check         # run inside src-tauri/ to validate Rust
cargo test          # run inside src-tauri/ to run the Rust unit tests
cargo fmt           # run inside src-tauri/ to format Rust (--check to verify only)
```

## Stack

Tauri v2 (Rust) + Vite + React + TypeScript + SCSS. **No Tailwind.**

## Architecture

**Frontend (`src/`)**
- `App.tsx` — top-level state: open folder, selection, file-watch wiring, explorer
  width/side, the mount-time open, settings-modal open state (footer button, the
  `menu:settings` event, and the Cmd/Ctrl+, shortcut all open it), and the
  launch update check (deferred behind that open; the `autoCheckUpdates`
  preference turns it off). `openLocation` is the one sequence the picker, a
  created or restored window's initial location and a location the OS handed over
  (TASK-38) all take; the mount effect asks
  `take_window_init` for that location, and nothing consults a stored folder any
  more. One effect keyed on the displayed folder and selection is what reports
  this window's content to the restored session — a predicate, not a call site.
- `hooks/useFileTree.ts` — centralized lazy file-tree state (expanded set, children
  map, `refresh`, `expandPaths`). The tree components are controlled by this.
  The order `expandPaths` opens folders in and the folders `refresh` reads
  again are `lib/tree-nav`'s.
- `hooks/useUpdater.ts` — the update check, the install consent and the relaunch
  (tauri-plugin-updater + tauri-plugin-process). Holds the `Update` handle
  between the check and the confirmation; what a check request, its outcome and
  an install consent do is `lib/update-flow`'s (TASK-67).
- `hooks/useWindowEvent.ts` — listening for an event **on this window alone**,
  which is the frontend half of every per-window emit (the menu's, and the
  pairing `lib/watch` already establishes for `fs:change`).
- `hooks/useMenu.ts` — the open / close and keyboard behaviour every menu
  shares: focus onto an item on open, arrows that wrap, Escape back to where it
  was opened from, Tab closing without pulling the focus back (snz-design
  doc-9 §6.11). `useMenuBody` is that shared half; `useMenu` adds the toolbar
  menus' trigger button. Which item takes the focus on open is `lib/menu-nav`'s.
- `hooks/useContextMenu.ts` — the explorer's row menu (TASK-50) on
  `useMenuBody`: opened at the pointer or under the row, placed by
  `lib/context-menu`, closed by a scroll or a resize behind it, and the row it
  was opened on is where the focus goes back.
- `hooks/useEditors.ts` — `detect_editors` asked once per window and shared, so
  the toolbar's Open menu and the context menu list one answer.
- `hooks/useOutlineFocusReturn.ts` — where the focus goes when the outline
  disappears while holding it: the toggle, or the chosen view option when the
  toggle went too (snz-design doc-9 §6.3.1).
- `hooks/useExitFade.ts` — keeping a notice on screen, inert, until its fade-out
  ends, so it leaves the way it came in (snz-design doc-9 §6.4). Only the notice
  bar uses it: the banners inside a viewer go when the document under them is
  replaced, and holding one for the fade would show the previous file's banner
  over the new file.
- `hooks/useViewMemory.ts` — a view's file view state (TASK-44): reporting how
  it is left at unmount, through the `leave` it was mounted with, and putting a
  remembered scroll anchor back while the content is still filling.
- `components/` — Explorer/FileTree, Viewer (routes by file kind), MarkdownView,
  DeckView (a Marp deck's Slides view and its presentation, TASK-51.2 — **find,
  the outline and `Print…` are off while Slides is shown**: it registers no find
  target and never sets the markdown-preview gate, so the menu gates follow
  without a gate of their own; **`Export as PDF…` is on outside a
  presentation** (TASK-77), because it registers its slide size as the window's
  `lib/pdf-target`),
  DeckPrint (every slide of a deck laid out for the PDF export, from `<body>`,
  for the length of an export only — see the gotcha on a deck's paper below),
  LaserPointer (the presentation's laser pointer, TASK-51.3 — drawn from
  `<body>` as a dot moved by `transform` and a canvas trail, so **moving it
  re-renders nothing and never touches the slide's DOM**; its trail logic is
  `lib/laser`),
  SlideHighlight (the part of a presented slide the presenter dragged a rectangle
  over, TASK-80 — a frame and a dimming in one element, drawn inside
  `.deck-presentation` beside the slide, so **a drag re-renders nothing and never
  touches the slide's DOM**. It takes the presentation's clicks in the capture
  phase and stops the ones that belong to the highlight, since the engine sends a
  click after a drag too and that click would advance the slide; `selectstart` and
  `dragstart` are refused for the length of the presentation. `DeckView` asks it
  first on Escape. What a press, a move and a click mean is
  `lib/slide-highlight`),
  SlideMediaOverlay (a slide's linked image or video over the slide, TASK-76 —
  drawn from `<body>` under the laser pointer; its window keydown listener runs
  in the capture phase and prevents what it takes, which is what keeps
  `DeckView`'s slide keys off while it is open, since that listener leaves a
  prevented key alone),
  ConfigView/ConfigTree, SourceView (shared, line-numbered), TableView (csv/tsv),
  XmlView/XmlTree (xml/plist/xsd/xsl), HtmlView (sandboxed srcdoc frame + source
  toggle), ErrorBanner (shared syntax-error banner), MermaidView,
  MediaView (image/pdf/video via the asset protocol), RecentFolders (the in-app
  Open Recent list, shown in the explorer's empty state), Outline, Toolbar, OpenWith,
  FileActions (the open / reveal / copy-path items both OpenWith and the
  explorer's context menu render — a folder gets Reveal and the copies only),
  ModeMenu (the light / dark value menu), `color` (choosing a colour axis and
  telling every window), Modal (the surface both dialogs share: focus in, held
  and returned, a fixed heading and action area around a body that alone scrolls),
  SettingsModal, UpdateDialog (target version, consent,
  progress), ExplorerResizer (the split handle: drag, grab-and-place, and its
  keys), Segmented (a segmented control — each viewer's view switch and the settings'
  choices; a host of worded options declares `container: segmented / inline-size`,
  which is what its 22rem stacking asks for by name, and a figure-only group's
  host declares none), Select (a native select with the chevron drawn over it,
  since a data-URL chevron cannot follow the palette), ViewPanel
  (what that switch shows, a Tab stop of its own), Notice (a level notice — the failure level only, until TASK-40.5), Busy
  (the turning figure beside its words), LinkStatus (the footer's line saying
  where the link under the pointer or the focus goes, or that it does not open —
  TASK-68; not a live region, and a presentation reports nothing to it),
  FileStatus (the footer's facts about the open file at its right end — TASK-69;
  it takes only what the link destination leaves, and is cut from its end), FindBar (find in the open document —
  the bar, the count and the steps; see the gotcha below), icons (inlined Lucide
  SVGs, no runtime dependency).
- `lib/` — `markdown` (markdown-it pipeline), `is-deck` (whether a document is a
  Marp deck — kept apart so the renderer loads on demand), `deck` (Marpit on a
  second markdown-it instance, mallow's slide theme and kinari beside the folder
  themes, the `@size` variants and the notice's features), `kinari` (mallow's copy
  of a kinari release as `deck` registers it — the file read as text, its sizes
  from its own `@size` comments; see "mallow's copy of kinari" below), `deck-css` (the walk over a deck's
  own CSS, decision-18 §6), `slide-themes` (the theme names, the reserved ones and
  the default-theme fallback — pure and light), `slide-theme-css` (which folder
  files are themes, read with postcss and walked as deck CSS — pure, loaded on
  demand), `slide-theme-folder` (the slide theme folder and the default-theme
  preference as a store the settings modal and the Slides view both read — the
  Tauri half, decision-19), `slide-media` (which slide link opens an image or a
  video over the slide, the mark the renderer writes for it and reads back —
  pure, apart from `deck` so the view and the status bar read it unloaded;
  TASK-76), `slide-nav`
  (where a key moves a slide), `laser` (the laser pointer's key and the life of
  its trail — pure), `slide-highlight` (when a press on a presented slide is a
  drag, the rectangle it draws, and whether a click is the slide's or the
  highlight's — pure), `present` (the present chords and the window's
  presenter), `code-side` (which of Shiki's token sets a slide's code block is
  drawn with: the side of the ground it sits on, read from computed colours —
  decision-19's amendment), `shiki` (highlighter singleton, the grammars
  loaded per document + `stripPreBackground`), `shiki-one-pass` (both themes'
  colours from one tokenization — the singleton's `codeToHtml`, TASK-79), `mermaid` + `mermaid-copy` + `codeblock` (the code-copy button's press) + `deferred-highlight` (the code blocks
  highlighted after the article is shown, TASK-78; imperative DOM
  enhancements), `frontmatter`, `config-parse`, `source-cap` (source-view size
  caps), `delimited` (CSV/TSV parser + table caps), `xml-tree` (XML DOM → bounded
  tree model + parse-error text), `html-doc` (HTML markup transform + render
  caps), `html-headings` (heading ids inside the frame), `html-notice` (which
  notice-bar lines a rendered document carries), `clip` (shared value clip),
  `custom-emoji` (user
  emoji folder →
  shortcode table), `heading` (the `Heading` type, the injected lookup root and the
  pure coordinate conversion), `scroll` (anchor preservation), `watch`, `settings`
  (plugin-store), `settings-sync` (one changed preference reaching every window),
  `outline-pref` (whether the outline is open — one preference across the views
  that have one, and across windows), `prose-measure` (how long a line of
  markdown prose may run — `standard`, `wide` or `full`, the widths themselves
  being `markdown.scss`'s), `source-wrap` (whether the highlighted source view
  wraps — one preference across every source view, and across windows),
  `color-choice` (the two colour axes, the
  pre-split value read onto them, and the scheme they draw — pure), `theme`
  (that choice on `<html>` and in localStorage), `menu-nav` (where a key moves
  a menu's focus, and where it lands when the menu opens), `context-menu` (where a context menu is placed, and which keys
  open one — pure), `segmented-nav` (where a key moves a segmented control's focus),
  `explorer-toggle` (the `CmdOrCtrl+B` chord that shows and
  hides the explorer — no gate), `visit-history` (a window's visit history and
  file view state, their bounds, and the skip over a deleted file — pure),
  `history-nav` (the back / forward chords per platform and the mouse's side
  buttons, always consumed), `tree-nav` (the tree's shown rows, what a key does on one,
  which row holds the tab stop, and which folders opening, expanding and
  refreshing read, in what order), `tree-arrange` (the explorer's order and its
  name filter — directories first in every order, an absent time after the dated
  entries, and a folder never read kept under a filter — pure; TASK-61),
  `explorer-width` (the explorer's width limits,
  the handle's key steps and where a placing press puts it), `i18n` (ja/en dictionary + provider/hooks; language
  persisted in localStorage), `update-flow` (the check and install states, the
  download accumulator, and what a check request, its outcome per trigger and an
  install consent do — the updater's rules, with `useUpdater` keeping only the
  plugin calls), `chord` (accelerator matching plus the app-wide chord
  handler and its three outcomes), `markdown-preview` (`Print…`'s gate, and the
  subscription that pushes it to its menu item), `pdf-target` (what `Export as
  PDF…` writes in this window: the paper the active view asks for and what lays
  the view out for it, registered by the view as `find-target` is; a slide's
  paper and the width WebKit lays a page out at — TASK-77), `slide-svg` (the
  Marpit polyfill's WebKit fix, shared by the Slides view and the export),
  `link-status` (what a link's href is shown as — read off the same test
  the click handlers use — and the window's pointer-over-focus state — pure) with
  `link-status-dom` (the delegated listeners a view hands its article to, and
  the poll the rendered HTML view reads its frame with where the frame runs no
  listener — see the gotcha below),
  `file-status` (the open file's facts as `Viewer` reports them, and the size
  and date formats) with `char-count` (the character count — grapheme clusters,
  line breaks left out — as a generator run in slices, since 10 MiB took 1.8 s
  in one go under V8; the line count is `source-cap`'s `shownLineCount`, the
  source view's own rule),
  `find` (the folding, the matching and the step — pure), `find-dom` (the
  text find reads, the highlights it paints and how a match is brought into
  view), `find-target` (what find searches in this window, and the gate the
  chords and the menu read), `find-chord` (find's three chords per platform),
  `close-window` (`CmdOrCtrl+W`, which on Windows is the *only* thing
  that closes a window — see the gotcha below), `print` / `pdf-export` / `new-window` / `close-window` (each entry's key,
  gate and reason — the last two have no gate), `window-init` (what a
  window opens at mount, given what it was told at creation), `handover` (what
  a window does with a location the OS handed over — opened or reported — and
  which of several dropped items it opens), `path-command` (what the macOS
  Install / Uninstall 'mallow' Command items tell the reader, and when they ask
  first), `build-flags` (the two switches Vite substitutes: the unattended export
  and the Microsoft Store build, `MALLOW_STORE`, which carries no updater —
  `build.rs` reads the same variables for the Rust half), `render-signal`
  (when the rendered article stops changing), `file`, `path`, `tauri` (invoke
  wrappers), `types`.
- `unattended/` — the unattended export's driver (TASK-30), reached only from
  `if (__MALLOW_UNATTENDED__)` in `App` and absent from an ordinary bundle —
  which `vite.config.ts` checks, failing the build if any of it gets in.
- `styles/` — SCSS: `_vars` (palettes + `on-dark` mixin + the control-state
  mixins), `global`, `app`, `markdown`, `config`, `source`, `html`, `table`,
  `xml`, `slides`, `print`; plus the two vendored token copies `snz-tokens.css` and
  `_snz-tokens.scss` (see "Shared design" below).

**Backend (`src-tauri/src/`)**
- `commands.rs` — `read_dir_tree`, `read_file`, `path_exists`, `allow_media_dir`
  via plain `std::fs` (NOT the fs plugin), so any user-picked folder works without
  scope config. `allow_media_dir` widens the asset-protocol scope to an opened
  folder so its image/pdf/video files can be rendered via `convertFileSrc`.
  `list_slide_theme_files` lists the `.css` files directly inside the slide theme
  folder; `.css` is deliberately not a `file_kind`, which would put every
  stylesheet in the tree with no view for it. `read_dir_tree` returns each
  entry's modification and creation times (`null` where the filesystem keeps
  none — `Metadata::created` errors on some Linux filesystems) **in the
  filesystem's order**: the explorer's chosen order is `lib/tree-arrange`'s, and
  a second order here would be one to keep in step. `file_info` reads one file's
  size and times for the status bar (TASK-69) — apart from `read_file` because a
  media file is never read as text, and apart from `read_dir_tree` because a
  restored session has no tree entry for the file it selects.
- `watch.rs` — `notify` recursive watcher, one per window. The watcher registry
  (`WatcherRegistry`, keyed by window label) holds the handles; `start_watch`
  replaces and `stop_watch` removes only the calling window's entry, and the
  app-level `WindowEvent::Destroyed` hook in `lib.rs` drops a closed window's
  (alongside its undelivered initial location), so
  the configured window and the ones created at runtime go through one path. The
  `fs:change` event goes out with `emit_to` — see the gotcha below, since that
  alone isolates nothing.
- `modifier.rs` — `new_window_modifier_held`, the one place the new-window
  modifier is read, per platform behind its own `cfg`: AppKit's class-level
  `NSEvent.modifierFlags` on macOS, `GetKeyState(VK_CONTROL)` on Windows, GDK's
  keymap on Linux. **`None` is a build that cannot ask**, which the caller takes
  as "not held" rather than as a failure. See the gotcha below for what it can
  and cannot see, which is the whole of TASK-12.5's spike.
- `side_buttons.rs` — the mouse's back / forward side buttons on macOS
  (TASK-44): a local `NSEvent` monitor sends `history:go` to the window clicked
  in. **It exists because the page did not get them** — measured 2026-10-30, the
  frontend's `mouseup` handler never moved the history on macOS while Chrome went
  back — **and what it takes is a swipe as well as a button**: a Logitech MX
  Anywhere 3S under Logi Options+ sent each press as a pair of `NSEventTypeSwipe`
  events (`deltaX` 0, then +1 for Back and -1 for Forward) and no mouse-button
  event at all. `otherMouseUp` with `buttonNumber` 3 / 4 is kept for a mouse
  with no remapping driver, which was not measured. A no-op elsewhere, where the
  frontend handler is all there is. Costs `block2` as a direct dependency, which
  was already in the graph.
- `full_screen.rs` — giving the keys back to the page when a macOS window leaves
  full screen (TASK-82). **tao takes them**: on `windowDidExitFullScreen:` it
  restores the style mask and hands the first responder to its own view, which
  wry has replaced, so the window itself is left holding it and every key stops
  there until a click. Measured 2026-12-25 on all of `F`, Escape, a modal and
  the green button. A `NSWindowDidExitFullScreenNotification` observer focuses
  the webview again, **two main-queue turns later**, since tao's restore is queued
  from the same notification and the order of the two is not specified; and
  through `Webview::set_focus`, not `WebviewWindow::set_focus`, which would bring
  the window to the front. It also sends `window:left-full-screen`, because the
  green button leaves without asking a presentation that still thinks it is
  full-screen, and its next `F` did nothing. **It goes once the tao in
  `Cargo.lock` carries tauri-apps/tao#1463**, except for that event. A no-op
  elsewhere.
- `open_recent.rs` — `recent_choice`, the pure function that says what choosing a
  recent folder does, and `act_on_recent` / `choose_recent`, which read the facts
  it takes and carry the answer out. **One decision behind two entries** — the
  Open Recent submenu and the in-app list ask the same question and differ only in
  where the modifier comes from. Four answers: the entry is no longer listed
  (pruned and reported, carrying *which* of the two reasons applies), replace the
  asking window's folder, focus a window already showing it, open a window.
  `Replace` is the only one that goes back to the frontend, because the tree, the
  media grant and the watch all live there.
- `window.rs` — `open_window` / `take_window_init`, and the `WindowInitRegistry`
  the pair hands a location through. `open_window(location, label)` builds one
  window by cloning the configured window's own `WindowConfig` and overwriting its
  label, so a created window carries the configured size, minimums and title
  without any field being copied by hand. `label` is absent for every caller but
  TASK-12.7's restore path, which supplies one; `create_window` is the plain
  function that path calls, since it has no spawning window. See the gotcha below
  for the slot reuse, the take-once handover and the cascade rule.
  `set_presentation_window` changes the calling window's full screen and its menu
  bar for a deck's presentation (TASK-81): on Windows and Linux the bar belongs to
  the window and stays along the top of a full-screen one unless it is hidden,
  and on macOS hiding it does nothing. **Both change in one command** so that they
  land a frame apart; measured on Windows, the page still sees one 17ms frame with
  only the bar changed. **`restore_menu_bar` shows the bar again whenever a page
  starts loading**, because F5 reloads the page on WebView2 and a reload runs none
  of the presentation's cleanup — without it the window was left full-screen with
  no menu. While the bar is hidden `Ctrl+O` is the one accelerator the page has no
  handler for, and it is left that way: a presentation opens no folder.
- `recent.rs` — `record_recent` / `list_recent` / `clear_recent`, which own
  `recentFolders` in settings.json (newest first, capped at 10, folder paths
  only) through tauri-plugin-store's Rust API. **Rust owns the list because
  recording is a read-modify-write**: from JS the read, the splice and the write
  are three steps with no lock between them, so two windows recording at once
  lose an entry — and the submenu that reads it is built in Rust anyway
  (TASK-12.4). `RecentLock` is that lock, since the store locks around `get` and
  around `set` but not around the decision in between. `with_recorded` is the
  pure ordering / dedupe / cap function, and `folders_from` the pure read of a
  stored value; both are unit-tested with no app handle. **Two spellings of one
  folder are two entries** — comparison is on the string the dialog returned,
  because case-insensitivity is a property of the volume rather than of the OS.
  **Pruning entries whose folder is gone happens at submenu build time and
  nowhere else**: the check touches the filesystem, so it runs when the list is
  about to be shown. `pruned_folders` is that one site and `existing_folders` its
  pure rule; `list_recent` does not prune. **`record_recent` releases `RecentLock`
  before it refreshes the submenu**, which is not tidiness — every menu mutation
  waits on the main thread, and the main thread is where `Clear Recent` takes
  that same lock.
- `menu.rs` — the native menu, **composed per platform rather than gated**, and
  the routing of its events. `menu_action` is the pure id → action map,
  `recent_label` the pure display text for a recent folder, `menu_window` the
  window every menu event resolves its target to (the `webview_windows()` scan
  `focused_window` — the foreground window on Windows — with Linux's fallback;
  see the gotcha below), and
  `MenuState` what has to change after the menu is built: the Open Recent
  submenu, `Clear Recent`, the two entries gated on the active view, Back /
  Forward, gated on the visit history, and the Edit menu's three find entries,
  gated on whether the view has find. Each gate is per window
  (`report_markdown_preview`, `report_pdf_export_available`,
  `report_history_moves`, `report_find_available`)
  because the menu is not. See
  the gotcha below for what differs between the three platforms and why.
  **The labels follow the UI language** (TASK-75): every window reports the
  language its UI resolved (`report_ui_language`, from an effect on `lang` in
  `App`), and the menu sets each item's text — predefined items included, since
  muda's own text for them is English on every platform — without rebuilding
  anything, so ids, accelerators, enabled state and Open Recent are untouched.
  **Linux is the exception for the submenu titles**: GTK draws one from a label
  packed inside a box, which `set_text` does not reach (measured on Ubuntu 24.04:
  the bar followed a change only on a relaunch), so there each top-level submenu
  is taken out of the bar and put back, which builds GTK's widgets again from
  the items muda keeps (`rebuild_submenu_titles`).
  The language lives in localStorage, which Rust cannot read, and the menu is
  built before any window exists, so what a window reported last is kept as
  `menuLanguage` in settings.json (a key Rust owns, a record rather than a
  preference) and the next launch builds in it; with no record the menu starts
  in English and the first window's report relabels it. The items AppKit adds
  on its own (Close All, AutoFill, Enter Full Screen, the Window menu's entries)
  are the system's and follow the system language.
- `menu_text.rs` — the text of every menu label per UI language, with macOS's
  wording apart from Windows' and Linux's. Labels are mnemonic-encoded, muda's
  format everywhere: the English ones keep muda's markers so an English menu
  reads as before, and a Japanese one carries `(&X)` on Windows and Linux exactly
  where its English one marks a mnemonic, and none on macOS.
- `session.rs` — the restored session: the `windows` key in settings.json, one
  entry per window open at quit (`{ label, folder, files, active }`), ordered
  least-recently-focused first. `report_window_content` is the command a window
  calls whenever its displayed folder or selection changes; `note_window_created`
  / `note_window_focused` / `note_window_destroyed` are the app-level hooks, and
  `flush_at_exit` is what `RunEvent::Exit` runs. **Rust owns it for the reason it
  owns `recentFolders`** — several windows read-modify-writing one array from JS
  lose entries — and here one mutex covers the live set *and* the store write.
  `open_restored_windows` creates one window per entry in saved order; `init()`
  is a plugin whose position between store and window-state is load-bearing (see
  the gotcha below). The pure functions are unit-tested with no app handle.
- `settings.rs` — `commit_setting`, which gives one window's changed preference
  its place in the app-wide order, writes it to settings.json when the store is
  what holds it, and relays it to every window; plus `settings_read_stamp`, the
  place a window's own settings read is compared against. **It owns no setting
  value** — `recent.rs`, `session.rs` and `menu.rs` are what own keys in settings.json — but
  it does own their **order**: `SettingsOrder` is one high-water mark for the
  whole process, and `effective_at` raises a stamp arriving at or below it past
  it rather than refusing it. **One mark rather than one per key**, because a
  settings read returns the whole file and the only stamp that says the right
  thing about it is one above every key — per-key marks and a read stamped from
  the highest of them are not the same number, and a later change to a key whose
  own mark was lower would be refused by the window that read. Ordering per key
  survives the sharing: `supersedes` never compares across keys. It reads a change's key and value
  and nothing else, so the list of preferences is still not written a second time
  here — **which of them the store holds arrives as `persist`**. See the gotcha
  below for why a broadcast is right in this one place, why the origin label
  rather than the emit is what keeps a window off its own update, and why the
  store write moved here (TASK-33).
- `editors.rs` — `detect_editors` / `open_in_editor` / `reveal_in_os` /
  `open_in_default_app` via `std::process`, gated per-OS with `cfg`. The last one
  hands a file to the OS handler registered for it, and is here rather than on
  tauri-plugin-opener because that plugin's path scope cannot be satisfied without
  a second runtime-scope mechanism beside `allow_media_dir` (decision-3). **On
  Windows it is `rundll32 url.dll,FileProtocolHandler`, and the two obvious
  spellings are both wrong about paths**: `explorer <file>` splits on a comma
  (measured — `a,b.html` opened an Explorer window, not the handler) and
  `cmd /C start` re-parses by `cmd`'s rules rather than the ones `Command` quotes
  for.
- `print.rs` — `print_window`, which hands the calling webview window to
  `WebviewWindow::print()` (decision-13) **everywhere but Linux, where it refuses
  without calling it**: measured 2026-09-07, the GTK dialog opens and never
  returns — the compositor reports mallow as not responding, Wait does nothing,
  the dialog's own Cancel cannot be pressed, and Force Quit is the only way out,
  with a real printer configured and under a `--debug --no-bundle` build. The
  guard is a `cfg` rather than a runtime platform test **because it must not be
  able to fail open**; the Linux arm is not compiled on macOS or Windows, so
  `cargo check` there says nothing about it. Named for the window because the engine
  paginates the whole `<body>`, so a name promising a document would be false at
  the boundary that matters, and a print stylesheet would not make it true. Not
  `cfg(desktop)`-gated though `print()` is, so a mobile build fails to compile
  rather than reporting a missing command at runtime.
- `pdf.rs` — `write_window_pdf`, which writes the calling window's PDF through
  each platform's print *pipeline* with **no print UI on screen** (decision-14):
  an `NSPrintOperation` with `NSPrintSaveJob` on macOS, WebView2's `PrintToPdf` on
  Windows, WebKitGTK's `print()` (never `run_dialog()`) on Linux. It exists because
  printing is clean on one platform out of three, and it is a second entry rather
  than a replacement — **on Linux it is the only way a page leaves mallow.** Named
  for the window for the reason `print_window` is. The three arms carry the one
  thing to check first on each: whether `@media print` applies (see the gotcha
  below), which is why macOS does not use `WKWebView.createPDF`. It takes an
  optional paper — size and margin in points — which a deck passes and the
  markdown preview does not (TASK-77): absent, the paper is A4 with `print.scss`'s
  margin as before.
- `handover.rs` — locations the OS hands to mallow (TASK-38, decision-16):
  `classify` and `resolve`, the pure halves that say what a handed path opens and
  how an argument becomes one; `relaunched`, the single-instance callback;
  `opened`, macOS's `RunEvent::Opened`; `open_handed_at_launch`, this process's
  own argv; and `take_handover` / `inspect_dropped`, the two commands a window
  calls. **A live window takes what it was handed rather than being sent it**,
  so a restored window that has not mounted loses nothing. See the gotcha below.
- `cli.rs` — what a launch from a terminal gets before anything of Tauri runs
  (TASK-62): `--help` / `--version` printed and the process ended, **ahead of the
  single-instance plugin** so neither is forwarded to a running mallow; and, in a
  release build started with stdout on a terminal, the binary starting itself
  again in a new process group and exiting, so the command returns at once. See
  the gotcha below.
- `path_command.rs` — the macOS `mallow` command (TASK-62):
  `install_path_command` / `uninstall_path_command`, which write and remove a
  script at `/usr/local/bin/mallow` that `exec`s the bundle's binary, through the
  administrator prompt where that folder is not writable. Neither touches a file
  that does not carry the script's marker line unless the reader agreed to
  replace it.
- `lib.rs` — plugin registration (**single-instance, first**, then opener,
  dialog, store, **the session**, window-state, updater (not in a Store build,
  `cfg(store)`), process — none
  `cfg(desktop)`-gated, per decision-11; both positions in that list are
  load-bearing, see the gotchas below), the
  `invoke_handler`, the per-window `Destroyed` / `Focused(true)` hooks, the
  `RunEvent::Exit` callback that flushes the session, the `on_menu_event` that is
  one line handing the id to `menu.rs`, and the `setup` that builds the menu and
  then creates **every** window (the configured one carries `"create": false`).
  **The menu is built before any window**, because a window takes the app-wide
  menu at creation and on Windows and Linux the menu bar belongs to the window;
  **an unattended build builds none**, for the reason it registers no session.

## Conventions

- SCSS only — never introduce Tailwind.
- Do not commit `src-tauri/target` (build output; already git-ignored).
- Treat mallow as an independent project — do not add references to any external
  project as its origin in code/comments/docs. The shared design specification
  snz-design (`serendipitynz/snz-design`) and the Marp theme kinari
  (`serendipitynz/marp-theme-kinari`), both in the same GitHub organization, are
  not such projects: code, comments and docs may name them, cite snz-design's
  documents, and say which kinari release mallow's copy came from.
- Ask before adding new production dependencies.
- Third-party license notices (`THIRD-PARTY-NOTICES.md`) are generated by
  `pnpm notices` (`scripts/gen-third-party-notices.mjs`) and bundled into the app
  via `bundle.resources`. Regenerate after changing dependencies.

### Shared design (snz-design)

mallow's colours, control states and component behaviour follow **snz-design**,
the shared design specification for the serendipitynz apps. Check it out beside
this repository as `../snz-design`; every command below assumes that layout.

- **Before building or changing a screen, read snz-design doc-16** (the adoption
  guide for the four Web apps; §7.2 is mallow's) **and snz-design's adoption
  record for mallow** ("mallowの共通デザイン適用記録"). The record says which
  screen and component already follow the specification, which are intentional
  exceptions, and which are still unapplied. The specifications themselves are
  doc-8 (basic controls) and doc-9 (composite components); doc-16 says the order
  to read them in and does not restate them.
- **The vendored copies are never edited by hand**: `src/styles/snz-tokens.css`
  (the `--snz-*` custom properties, imported first in `main.tsx`) and
  `src/styles/_snz-tokens.scss` (the same colours as Sass values, which the print
  palette needs because a `var()` would follow the scheme on screen). Their first
  line is the version stamp `vendor.mjs verify` reads, so even a comment added
  above it fails the check. Update both from a released version, in a commit of
  their own:
  `node ../snz-design/tokens/vendor.mjs copy <version> <name> src/styles/<name>`,
  then `node ../snz-design/tokens/vendor.mjs verify src/styles/snz-tokens.css
  src/styles/_snz-tokens.scss`. Read `../snz-design/tokens/CHANGELOG.md` for the
  consumer-side work between the two versions first. Neither file is in Biome's
  scope, so no formatter rewrites them. **mallow's copy of kinari is the third
  copy under this rule** (below).
- **Values mallow owns stay in mallow's own files**: the Dracula (with Alucard)
  and Nord
  palettes, and the mapping from each `--color-*` variable to a shared role
  (`$shared-roles` in `_vars.scss`).
- **Comments cite the specification as `snz-design doc-N §X`**, and give the
  reason in one line rather than restating the specification.
- Work on the shared design is tracked in mallow's own ledger (TASK-40 and its
  subtasks) and, on the snz-design side, in the adoption record — a mallow task
  being Done does not by itself update the record.

### mallow's copy of kinari

`src/slide-themes/kinari.css` is one release of **kinari**, the Marp theme kept in
the kinari repository (`serendipitynz/marp-theme-kinari`), registered under the
reserved theme name `kinari` (decision-19 §7). Check that repository out beside
this one as `../marp-theme-kinari`.

- **The copy is never edited by hand**, as the snz-design copies are not. kinari
  is changed in the kinari repository and arrives with its next release. Update it
  from a release tag, in a commit of its own: `node scripts/kinari.mjs copy
  <version>`, then `node scripts/kinari.mjs verify`, which compares the copy with
  the tag its first line names. Read the kinari repository's `CHANGELOG.md` for
  the versions in between first. Not in Biome's scope, so no formatter rewrites
  it.
- **The same commit moves the notice**: the copy's entry in
  `scripts/gen-third-party-notices.mjs` names the version by hand (kinari is MIT,
  whose notice has to accompany the copy), then `pnpm notices`.
  `src/lib/kinari.test.ts` fails while the two disagree.
- **What a release has to carry is checked by the unit test, not patched here**:
  the version line, `@theme kinari`, `@size` entries for `16:9` and `4:3`,
  nothing `walkDeckCss` would remove, and every colour a `light-dark()` pair with
  an `@supports not (color: light-dark(#000, #fff))` block giving the light side.
  A release failing one goes back to the kinari repository.
- **It is read as text** (`?raw`) by `lib/kinari`, which only `lib/deck` imports,
  so it lands in the deck chunk and never reaches the page as a stylesheet — its
  rules are written for Marpit to scope to the slides. Vitest hands a `.css`
  import an empty string, `?raw` included, unless `css.include` in
  `vitest.config.ts` names it, which is why `src/slide-themes/` is listed there.

### Lint and formatting

**Biome is the only lint/format dependency, and stays that way.** One
devDependency (`biome.json` at the root) covers linting, formatting and import
order for TypeScript, TSX and JSON. Do not add Prettier or ESLint alongside it.
`cargo fmt` handles Rust from `rustfmt.toml`, and costs no dependency because
rustfmt ships with the toolchain.

The settings are chosen against the code that is already here rather than taken
from Biome's defaults, which assume tabs and double quotes: `indentStyle: space`,
`indentWidth: 2`, `lineWidth: 120`, `quoteStyle: single`, `semicolons: always`.
At those values the tracked JSON needs no reformatting at all. `rustfmt.toml`
holds `max_width` at 120 with `use_small_heuristics = "Max"` but pins
`chain_width` to 72 — the only combination that keeps the compact struct literals
*and* leaves the method chains that were broken by hand alone.

**Scope is an explicit include list plus an explicit exclude list** in
`biome.json`, so there is nothing to infer. In: `src/**/*.ts(x)` (unit tests
included), `scripts/*.mjs`, `vite.config.ts`, `vitest.config.ts`, `mutator.config.ts`,
`package.json`, `tsconfig*.json`, `.vscode/extensions.json`. Out: `src-tauri/**` (rustfmt's, and
Biome's JSON formatter would collapse the one-per-line `icon` and `permissions`
arrays there onto single lines), plus `.scss` and `.md`. Generated output is
covered by `vcs.useIgnoreFile` reading `.gitignore`, so `dist/` and
`src-tauri/target` need no second list. `src-tauri/gen/schemas` is ignored by
`src-tauri/.gitignore` and also sits outside the include list.

**SCSS and Markdown are deliberately unformatted — this is not a
misconfiguration.** Biome lists SCSS as in progress for parsing and formatting
and not started for linting. Handing it a `.scss` file is a silent skip; renaming
one so the CSS parser takes it produces 199 parse errors on `_vars.scss` and 40 on
`global.scss`, because 1,688 lines of SCSS here use 116 `//` comments, 5 `@use`,
7 `@mixin`, 10 `@include`, 24 `$variables` and 6 `#{}` interpolations. Nothing
formatted the stylesheets before either, so this is not a regression, and Biome's
roadmap has SCSS as its most-wanted feature with work started. **Do not add
Prettier just for SCSS** — that reinstates the two-tool setup Biome was chosen to
avoid, for files nothing was formatting anyway. Markdown is in the same state and
matters less: most tracked `.md` files are backlog tasks a formatter would churn.

**stylelint was measured and rejected; do not reopen it without new evidence.**
It is a linter, not a formatter (stylistic rules were deprecated in v15 and
removed in v16), so it would not have closed the formatting gap. As a checker it
found nothing: `stylelint-config-recommended-scss` reports 1 finding across all
six files and it is a false positive (`scss/comment-no-empty` on a bare `//` line
inside an ordinary comment block). `stylelint-config-standard-scss` reports 85,
none of them defects — 62 demand kebab-case, rejecting the BEM `__element` /
`--modifier` naming used deliberately throughout; 14 want blank lines before `//`
comments; 6 want CSS keywords lowercased (font names, `optimizeLegibility`,
`currentColor`); and its `property-no-vendor-prefix` advice about
`-webkit-backdrop-filter` is actively wrong here, since this app's macOS WebView
is WKWebView. The real safety net already runs: `sass` fails `pnpm build` on an
undefined variable, a bad `@use`, or a syntax error. Revisit only if the
stylesheets grow well beyond their current size or gain a second author.

**Suppressions.** When a rule is wrong about a specific line, suppress it there
with `biome-ignore` and a stated reason rather than turning the rule off — a rule
switched off globally lets the next, unjustified case land silently. Two
mechanics are worth knowing because both cost a round to discover: a `//`
suppression only counts when the `biome-ignore` line is the one *immediately*
above the code, so multi-line reasons must use `/* … */`; and a diagnostic
reported against a JSX attribute needs the comment above that attribute, not
above the element, or the formatter re-wrapping the element will detach it.

### Coding style

**These rules bind new and changed code, not the existing tree.** Do not reshape
comments or restructure code you are not otherwise touching in order to satisfy
them — if something pre-dating the rules reads badly, say so rather than
rewriting it as a drive-by. Concretely, the doc comments that restate a
signature, the `// ---- Section ----` banners in `src/`, `scripts/` and the SCSS,
and the stale plan citations in `src/hooks/useFileTree.ts:5-7` all stay until
their surrounding code is edited for another reason.

Nothing checks the Comments or Functions rules mechanically; no linter can judge
whether a comment restates its code or whether an extraction improved anything.
They are held in review, so they are written to what a reviewer can reasonably
hold rather than as an exhaustive style guide.

**Comments** — reviewer-enforced.

- Don't write comments by default. Prefer clear naming and structure.
- Write comments in English (this applies to every language in the repo:
  TypeScript, Rust, SCSS, and the `scripts/*.mjs`).
- When a comment is warranted, prefer one that explains **why**, and where
  relevant **why not** — the reasoning behind the approach taken, including why
  an obvious alternative was rejected. `src/lib/markdown.ts:40-47` (prototype
  pollution) and `src/lib/mermaid.ts:27-32` (why not `securityLevel: 'sandbox'`)
  are the shape to copy.
- Use comments only for what the code cannot say itself: intent, constraints,
  invariants, external requirements, non-obvious trade-offs.
- Never use a comment merely to restate what the code does.
- API doc comments follow the same rule — don't document what the name, types
  and signature already convey. Document only caller-relevant contracts that
  code cannot express: behavioural guarantees, preconditions, side effects,
  error semantics, compatibility constraints.

**Control flow** — machine-enforced by Biome's `style/useBlockStatements`, at
`error`.

- Always use explicit block syntax for control-flow bodies, including where the
  language lets the braces be omitted.

**Functions** — reviewer-enforced.

- Extract a function when a block is a coherent, nameable responsibility.
- Extraction should improve abstraction, readability or testability, not merely
  reduce line count.
- Call count decides nothing in either direction: two call sites do not by
  themselves justify an extraction, and a single call site does not rule one out.
- Keep tightly coupled, trivial operations local when extracting them would cost
  locality or add indirection for nothing.

## Implementation notes / gotchas

- **The extension→kind mapping is written twice and both copies have to move.**
  `file_kind` in `commands.rs` decides which files appear in the tree at all;
  `kindFromName` in `lib/file.ts` mirrors it so a restored session can synthesize
  a `FileEntry` from a bare path. Adding a kind to one alone is not a partial
  feature but a broken state: only in Rust and the file lists but will not open,
  only in TypeScript and session restore selects a file the tree cannot show. The
  TS side mirrors Rust's `None` as `null` for that reason, which is why a new
  entry is always a `case` and never a change to the `default` branch. doc-1
  lists the seven places a kind touches; these are the first two.
- **Reading a file cannot fail with a bare string.** `read_file` returns
  `Result<String, ReadError>`, a serde-tagged enum whose `kind` is `invalidUtf8`,
  `binary`, `tooLarge` or `io` (decision-5). `readFile` in `lib/tauri.ts`
  **resolves** `{ ok: true, text } | { ok: false, error }` rather than rejecting —
  TypeScript cannot type a rejection value, so resolving a discriminated union is
  what makes `tsc` force a caller through the failure branch. The mirrored type,
  the decoder and the message selector live in `lib/read-error.ts`, which imports
  no Tauri API so it stays testable under Node. `tooLarge` and `io` print the
  backend's message verbatim; `invalidUtf8` and `binary` are worded in
  `lib/i18n`. A new binary format is one entry in `BINARY_MAGICS`. **The UTF-8
  BOM is stripped in `read_file`** — no parser downstream should strip it again.
- Markdown is rendered **at runtime in the WebView** (not at build time).
  `renderMarkdown` returns `{ html, headings, highlightCode }`; leading front-matter (YAML `---`
  / TOML `+++`) is extracted and shown as a key/value table.
- The markdown HTML is injected via `dangerouslySetInnerHTML`. Imperative
  enhancements (mermaid render, external-link interception, the code-copy
  buttons' click) run in a `useEffect` keyed on `[result, mode, t]`. **A code
  block's frame and copy button are in the rendered HTML, not added by that
  effect** (`frameCodeBlock` in `lib/markdown`, TASK-74): added afterwards, the
  pass rewrote every block of an article already laid out and painted, and the
  whole article was laid out and painted again — about 400 ms after it first
  appeared on a 1 MiB document. Anything else added to the DOM there pays the
  same; the click is one listener on the article. **A code block's highlighting
  comes after the article is shown** (TASK-78): with `deferHighlight`,
  `renderMarkdown` leaves each fence as its plain text in a
  `pre.shiki.shiki-pending`, and `lib/deferred-highlight`, started from a layout
  effect once the HTML is written, highlights the blocks on screen before the
  first paint and the rest in short slices after it, nearest the screen first.
  It is one more enhancement, so one more write the invariant below allows only
  where the HTML was just written. **A pending block is as tall as its
  highlighted self** — its text is what Shiki's block shows, one ending newline
  dropped as `@shikijs/markdown-it` drops it — which the remembered position and
  the scroll spy rest on: all 378 blocks of doc-3's Large measured equal in
  WKWebView and in Chromium. **Nothing may put a pending block on paper**:
  `Print…` runs what the preview registered with `setPreviewPaperPreparation`
  (no print event can be relied on), `Export as PDF…` the target's `prepare`,
  and the unattended export flushes before it reports, each finishing the rest
  synchronously. A deck's code is highlighted as it renders, as before.
  Toggling preview↔source remounts the
  article, so those enhancements must re-run — **keep `mode` in the deps.** **The
  `{ __html }` object is memoised on `result`, and a literal there is TASK-29's
  bug**: React 19 compares that prop by identity and rewrites `innerHTML` whenever
  the object differs, so any re-render above the view put the source of every
  diagram back (and took the copy buttons) without the effect running again. The
  invariant is that the article's HTML is written exactly when the enhancements
  re-run, which is why the memo is keyed on `result` and not on the HTML string.
  `SourceView` memoises its own on the highlighted HTML (TASK-47): nothing
  enhances its DOM, so a rewrite there cost a re-parse and the reader's text
  selection rather than content, but it also replaces every text node a find
  match is a range over.
  A diagram that fails to render keeps its source with a `.mermaid-error` note
  above it, and `suppressErrorRendering` keeps mermaid's own error diagram out of
  `<body>`, where it would otherwise stay and reach the paper.
- **Untrusted-Markdown boundary** (so `dangerouslySetInnerHTML` stays safe — see
  README "Security"): markdown-it runs with `html: false`, so raw HTML in a
  document is escaped to text, never live DOM. markdown-it's default `validateLink`
  drops dangerous link schemes (`javascript:`, `vbscript:`, `file:`, non-image
  `data:`). The `MarkdownView` click handler only forwards `http(s)` to the OS
  browser, lets `#anchors` scroll, and makes every other scheme inert. mermaid uses
  `securityLevel: 'strict'` (NOT `sandbox`, which would iframe the diagram and break
  the SVG re-render / copy controls). A CSP in `tauri.conf.json` is the second layer:
  no `'unsafe-inline'`/`'unsafe-eval'` in `script-src` (only `'self'` +
  `'wasm-unsafe-eval'` for Shiki's WASM regex engine); `style-src` keeps
  `'unsafe-inline'` because Shiki/mermaid emit inline `style` attributes. If you add
  a dep that needs `eval`/`new Function` or fetches remote assets, the CSP must be
  revisited.
  **A Marp deck's CSS is the one thing a Markdown document puts into the app
  document as CSS** (decision-18 §6, TASK-51.2): its `<style>` blocks and `style`
  directive reach the page while the deck is shown as slides, scoped by Marpit to
  `div.marpit`, with only `@media`, `@supports` and `@container` kept among its
  at-rules, with every `url()` under decision-17 (relative paths resolved, an
  `asset:` URL the deck wrote removed with its declaration), inside a slide host
  that establishes `contain: paint`. `lib/deck-css` walks it with postcss, never
  the text and never the engine's CSSOM — `replaceSync` drops an `@import` without
  a trace in WKWebView and Chromium alike (measured), so the notice could not name
  one. Remote `url()`s load, the exposure a remote image already has. **A theme
  from the slide theme folder is a second source of the same CSS and no new reach**
  (decision-19 §4): `lib/slide-theme-css` walks it with the same `walkDeckCss`
  before Marpit registers it, its `url()`s resolved against the theme file's own
  directory, and Marpit scopes it into the same paint-contained host; what the walk
  removed is listed in Settings beside the theme rather than in a deck's notice.
  mallow's own slide theme and mallow's copy of kinari are the app's CSS and are
  not walked.
  **A slide's link to an image or a video opens it over the slide** (TASK-76,
  decision-18's amendment), which is the one non-`http(s)` link a document
  makes do anything. What qualifies is decided at render time by
  `lib/slide-media`: an href that `rewriteRef` resolves relative to the deck, as
  the deck's images are, with an image or video extension. The renderer writes
  the kind and the `asset:` URL it built onto the `<a>` as `data-media-kind` /
  `data-media-src`, and **the deck cannot write those itself** because it renders
  with `html: false`; an `asset:` URL or an `asset.localhost` host the deck wrote
  is never classified local, so it never qualifies and stays inert. The view
  reads the mark; it never resolves an href of its own. `watchLinks` reads the
  mark only where it is told to (`slideMedia`), because the rendered HTML view's
  frame goes through it too and a document there can write the same attributes.
- **Untrusted-HTML boundary** (the rendered view — decision-3, amended by
  decision-9 and decision-10; see README "Security"): the document is fed to an
  iframe through `srcdoc` with `sandbox="allow-same-origin"` and deliberately
  **no** `allow-scripts`, so nothing in it executes while the parent can still
  read and drive `contentDocument` — which is what the outline, the height
  measurement and the link handling rest on. The two flags are a pair, not two
  independent choices: together they would let a document remove its own
  sandbox, and with same-origin in place a script in the frame would be a script
  in the app origin, where `read_file` is plain `std::fs` with no scope and no
  capability gating. `allow-forms`, `allow-popups` and `allow-top-navigation`
  stay off for the same kind of reason. The `srcdoc` document also inherits the
  parent CSP, and that is the second layer — **but the two are not equally
  broad, so do not write "two independent layers"**: an inline `<script>`, an
  `on*` attribute, a `javascript:` URL and a remote `<script src>` are each
  stopped by the sandbox *and* the CSP, while a relative `<script src="./x.js">`
  is stopped by **the sandbox alone**, because a `srcdoc` document resolves it
  against the app's own URL where `script-src 'self'` permits it (decision-3's
  table). **There is no element allowlist and no sanitizer.** What the transform
  removes is `<iframe>` / `<frame>` — a nested frame pointed at `asset:` would
  load a document carrying no CSP of its own, so its subresource loads would sit
  outside both the CSP and the notice-bar count — and `<base>`, which would
  redirect every reference the rewriting resolves. It also drops one attribute,
  the app-origin `href` on an `<area>` (TASK-25), which is a navigation fix and
  not a containment one — a mapped region that follows it lands on the app shell
  inside a sandboxed frame, which is a blank page rather than an escape. All
  three removals are for rendering, navigation and network reasons, not
  sanitization; `<object>` / `<embed>` need none, since `object-src 'none'`
  already covers them. **Network exposure
  remains and is accepted**: remote images load because `img-src` carries
  `https:`, and so does `url(https://…)` inside a `<style>` block or a `style`
  attribute. CSS is a side channel sandboxing does not close and DOMPurify would
  not have closed either; it is the exposure Markdown already has, so this adds
  no new class of outbound request. **Adding `allow-scripts` later is not a
  one-line change** — with `allow-same-origin` in place the failure mode is
  arbitrary local file read, not a broken widget — and needs its own decision.
- **There is no CSP at all under `pnpm tauri dev` on desktop, so that second layer
  is absent for the whole of development.** `set_csp` runs only where Tauri serves
  the assets; the dev webview loads the Vite `devUrl` directly, `index.html`
  carries no CSP `<meta>`, and `devCsp` is unset. Nothing about it is broken —
  it simply is not there, which is worse than a visible failure: a boundary that
  leans on the CSP looks fine in dev and gives way in a built app. **Anything whose
  containment depends on the CSP has to be checked against `pnpm tauri build`** —
  `--debug --no-bundle` is enough and is not a dev build. **Setting `devCsp` does
  not give dev a CSP** (TASK-7 established this): `AppManager::csp` is its only
  reader and is reached only from `get_asset`, which a desktop dev run never
  enters for the main document. A second trap sits next to it:
  `style-src`'s `'unsafe-inline'` stops applying the moment that directive gains a
  nonce or hash, and tauri-codegen adds a hash for any inline `<style>` it finds in
  `index.html` — so putting one there would break Shiki, mermaid and every inline
  `style` attribute at once. Treat that as a standing constraint on `index.html`.
- **Media (image/pdf/video)** is rendered by `MediaView` straight from disk via
  the Tauri asset protocol (`convertFileSrc` → `asset:` URL); no bytes pass through
  JS, so the 10 MiB `read_file` text cap does not apply and `Viewer` skips the text
  read for media kinds. The asset protocol needs the `protocol-asset` cargo feature
  + `assetProtocol.enable` in `tauri.conf.json`; its scope starts empty and is
  widened per opened folder by `allow_media_dir` (called from `App.tsx` on open and
  on session restore). The CSP allows `asset:` / `http://asset.localhost` for
  `img-src` / `media-src` / `frame-src` (frame for the WebView's native PDF viewer).
  **In Markdown, mallow is the only author of an `asset:` URL** (decision-17):
  `lib/markdown`'s image rule resolves a path relative to the document through the
  HTML view's own `rewriteRef` and refuses — drops the `src` of — an image the
  document gave an `asset:` URL or an `asset.localhost` host itself. **The claim
  this replaced was false**: `validateLink` refuses `javascript:`, `vbscript:`,
  `file:` and non-image `data:` only, so `![x](asset://…)` was a live image. **What
  a document can reach is every granted folder, not only its own**, because `..`
  climbs freely and the scope decides readability — the refusal buys a boundary
  stated as "only what the app wrote" and keeps a per-platform URL spelling out of
  documents, not a smaller reach. A path starting with `/`, a drive path and a
  UNC path are left as written. Media support is bounded
  by the platform WebView (heic/heif are gated to macOS in `file_kind`; PDF is absent
  on some Linux WebKitGTK builds). `<img>`/`<video>` fall back to a message on decode
  error; `<iframe>` (PDF) has no reliable error signal, so it can show blank.
- **A leading dot is not covered by the recursive grant on its own, which is why
  `assetProtocol.scope` is an object rather than `[]`.** `allow_media_dir` calls
  `Scope::allow_directory`, which pushes a `<dir>/**` glob, and the scope matches
  with `glob::MatchOptions`, whose `require_literal_leading_dot` defaults to `true`
  on unix and `false` on Windows (tauri 2.12.5, `src/scope/fs.rs`). Under that
  default `*` and `**` refuse every path component starting with a dot, so an image
  in `.assets/` — and a `.hidden.png` beside the document — is refused with a 403 the
  WebView shows as a broken image, in `MediaView` and in the rendered view's
  rewritten references alike. `requireLiteralLeadingDot: false` in `tauri.conf.json`
  turns that off for the whole asset-protocol scope. **It widens nothing past the
  folders `allow_media_dir` has granted**: the patterns are unchanged, the static
  `allow`/`deny` lists stay empty, and `is_allowed` canonicalizes before matching, so
  a `..` component never reaches the glob. **A second grant cannot replace it** — no
  finite set of globs covers dot directories at every depth or the dot-prefixed files
  themselves, and one created after the grant would be missed anyway. It also puts
  unix where Windows and `read_dir_tree` already were: that command never filtered
  dot directories, so the tree has always listed those files. Measured on macOS
  against tauri 2.11.3's own `Scope` (TASK-21), and `commands.rs`'s
  `asset_scope_reaches_media_behind_a_leading_dot` reads the key back out of
  `tauri.conf.json` rather than restating it, so removing it fails the suite —
  and since it runs the pinned tauri's own `Scope`, it re-checks the default on
  every upgrade (it passed against 2.12.5 in TASK-55).
- **Printing is one call that takes three structurally different routes, and
  `window.print()` is only the Windows one.** `print_window` hands the webview
  window to `WebviewWindow::print()`; wry 0.57.2 builds an `NSPrintOperation` on
  macOS, evaluates `window.print()` on Windows and runs GTK's
  `PrintOperation::run_dialog(None)` on Linux. **So a JS print event cannot be
  assumed to fire** — the shape decision-9 established for parent-registered
  listeners — and anything needing the DOM rearranged before printing must do it
  synchronously in the frontend before invoking. **Tauri's own doc comment says
  macOS-only while the pinned wry implements all three**; the pinned source is
  what this rests on, the same disagreement TASK-11.1 hit. **A returned `Ok(())`
  is not evidence a print UI appeared**: macOS's route is guarded by
  `respondsToSelector(printOperationWithPrintInfo:)` and returns success having
  done nothing where that guard fails, Windows returns before the evaluated JS
  has run, and Linux's dialog has a `None` parent so it need not be in front of
  mallow. **The entry is gated on the active view, never on `file.kind`**
  (decision-13): `Print…` is disabled unless the active view is markdown in
  preview — `file.kind === 'markdown'` is true of the source half of the toggle,
  which must not print. **The `keydown` handler is registered once for the life of
  the app and always consumes the chord, even where printing is refused**, and
  that is a correction rather than a preference: it used to live inside
  `MarkdownView` so that an unprintable view registered nothing, and on Windows
  that is exactly what let a `.csv` be printed — **WebView2 carries its own
  `Ctrl+P`**, so registering nothing concedes the chord to the platform instead of
  making it inert (measured 2026-09-07). `MarkdownView` now reports the condition,
  `lib/markdown-preview` holds the flag, and `lib/chord` holds the three-way
  decision — whose `suppress` case is the one the first design had no name for —
  and the handler itself as a factory, **so that what it does with the event is
  covered and not only how it classifies one**: a classifier can be right while
  the handler forgets `preventDefault`, and that is precisely the bug. `lib/print`
  is what is left once those move out: the key, the gate it reads, and the reason
  it gates. **The mechanism is shared with PDF export's chord, and since TASK-77
  the gate is not**: `Export as PDF…` reads `lib/pdf-target`, because a deck
  shown as slides exports and does not print (decision-14's amendment).
  **The `addEventListener` call in `App` is the one line
  no test reaches** — the suite runs under Node with no DOM by design. It is also what closes the chord on
  Linux, where `print_window` refusing in Rust would not stop a native binding —
  that never goes through `print_window`. **What the engine paginates is the whole `<body>`**, explorer and
  toolbar and footer and settings modal included, so the paper carries the app
  shell until a print stylesheet lands — **and on macOS the shell is nearly all of
  it** (measured 2026-09-06; Windows and Linux unmeasured). The paper came out as
  **one A4 page**, the print sheet's own preview saying `Page 1 of 1` before any
  user setting. **The cause is the app's height chain, not the print call**:
  `html, body, #root { height: 100% }` → `.app { height: 100% }` →
  `.app__body { flex: 1 1 auto; min-height: 0 }` →
  `.doc-scroll { flex: 1 1 auto; min-height: 0; overflow: auto }` makes the
  `<body>` exactly one viewport tall by construction, so pagination yields one
  page whatever the document's length — **so a print stylesheet has to release
  that whole chain, not just `.doc-scroll`**, and release the width too, since the
  same run cropped the page horizontally rather than scaling it to the paper.
  **`src/styles/print.scss` is that stylesheet** — imported last, so its palette
  overrides beat the theme selectors on source order at equal specificity. It
  hides the toolbar outright rather than neutralising `will-change: transform`,
  which reaches the same paper without touching the screen's paint order; it
  carries **no pagination constraint at all** — no `break-inside`, `break-after`,
  `orphans` or `widows`; they were removed while the macOS truncation was being
  chased and the cause proved to be elsewhere, so their absence is a state nothing
  has printed against rather than a finding (**if you reintroduce one, note that
  `.mermaid` is the `<pre>` holding a diagram's source and `.mermaid-rendered` is
  what replaces it, and that `table` cost a part-blank page**); **it wraps code in
  print** (`pre-wrap` +
  `overflow-wrap: anywhere`), because `overflow: visible` does not wrap
  `white-space: pre` and one over-wide line otherwise makes the engine shrink the
  whole document to fit the page; **it lays a table out as a table again**
  (`display: table; width: auto`, and `overflow-wrap: anywhere` in its cells),
  because neither half of the code fix reaches one — a table's width comes from
  its columns, not from a line of text, and measured on macOS (TASK-36) a
  nine-column table both lost its right-hand columns *and* shrank the whole paper
  to 0.45 of its size. `anywhere` is what lets a column narrow past its longest
  word, so the price is that a short word in a squeezed column can split mid-word,
  which decision-15 prefers to a lost column; and **printing from a dark palette gives monochrome code**,
  because Shiki's dark tokens are inline `--shiki-dark` values applied with
  `!important` over the inline light colour and CSS cannot un-apply a
  declaration. **Two traps it was written around, both found by printing rather
  than by reading**: `@include on-dark` used at the *top level* compiles to
  `:scope` (`:root[…] :scope .markdown-body …`), which matches nothing and ships
  silently, so include it inside a rule; and the harness that found it
  (`_sandbox/handoff/task-27/harness/run.sh`, headless Chrome) **cannot stand in
  for the platform measurement** — its control run paginates the unstyled page
  into 16, so Chrome never had the one-page failure at all. Two
  more things that run settled: **a dark palette prints as faint text on white**
  (WebKit's default `print-color-adjust` drops the background, so the palette's
  light ink lands on an unprinted ground — the light-only rule is legibility, not
  ink), and **the settings modal erases the document rather than overlaying it**,
  its viewport-covering backdrop printing as opaque white, so the removal has to
  take the backdrop and not only the panel. That stylesheet must go in a `.scss` and
  **never as an inline `<style>` in `index.html`**, which would add a hash to
  `style-src` and retire its `'unsafe-inline'`, and it must neutralise
  `.toolbar`'s `will-change: transform` only inside `@media print`. **`@page` is
  not written before the margins are measured** — macOS's route zeroes all four
  print margins and writes them into the application-wide
  `NSPrintInfo::sharedPrintInfo()` while the other two leave the paper to their
  print UI, so both setting margins and leaving them are wrong until observed.
  **No automated check sees any of this**: Biome and Vitest do not read SCSS, no
  harness opens a platform print dialog, and `src/probe/` measures with counters
  where the evidence here is a screenshot and a PDF.
  **What the three platforms actually do differs more than the stylesheet does**
  (measured 2026-09-07). Windows prints the whole document correctly and adds
  WebView2's own header and footer — date, title, URL, page numbers — which the
  reader can switch off and CSS cannot. macOS loses the end of a long document:
  the print sheet computes a page count, the PDF written by its own destination
  honours it, and a layout
  needing more pages simply stops — **switching printers in the sheet forces the
  recalculation and the export then matches**. That is why **no CSS value should
  be tuned against a truncation**: removing `@page`'s margin, shrinking the type
  and the engine's own shrink-to-fit all "fixed" it by bringing the required count
  back under the stale one, and `_sandbox/handoff/task-27/mac/paper-mac-light-7a.pdf`
  is the same stylesheet as `-7.pdf` printed complete once the count was refreshed.
  Linux hangs, which is why `print_window` refuses there at all.
- **PDF export is a second route to paper, not a fix to the first one, and the
  two entries are side by side** (decision-14). `write_window_pdf` writes the file
  through each platform's print pipeline with **no print UI at any point**, which
  is what sidesteps all three of printing's defects at once — and on Linux it is
  the only way a page leaves mallow at all. **The bare phrase "PDF output" names
  neither thing usefully**: `PDF export` is what mallow writes, `the print UI's
  PDF destination` is an entry inside the platform's own dialog, and both exist as
  of v0.8.0. **Whether `@media print` applies is the criterion each platform's
  implementation is judged by, and it is a property of the API rather than of the
  platform** — a PDF carrying the explorer and the toolbar is the failure to look
  for, because `styles/print.scss` would then be inert. That is why macOS builds
  an `NSPrintOperation` with `NSPrintSaveJob` instead of calling
  `WKWebView.createPDF`, which renders the view as it stands: the print pipeline
  applies the stylesheet by construction. **`runOperation()` is the one call that
  arm must not use, and that is measured**: 2026-09-07 it pegged a core, stopped
  answering, and wrote a 318 MB PDF of 4,022,381 objects with no trailer — millions
  of pages whose content streams were 11 compressed bytes each, which is to say
  empty. It is a known WebKit behaviour and not a fault in the document:
  `printOperationWithPrintInfo:` draws blank under `runOperation`, and the
  operation has to go through `runOperationModalForWindow:` instead — **which
  shows no modal with both panels off and the disposition set to save**. So the
  outcome arrives at a delegate, which is why that arm defines a class
  (`MallowPdfExportObserver`) and keeps it alive itself: **AppKit does not retain
  a `didRunSelector` delegate**, and it is swept on the next export rather than in
  the callback, where dropping the last reference would free the receiver
  mid-message. **A fresh `NSPrintInfo` is not degenerate** — measured the same day,
  it and the shared one both report A4 595×842 with imageable bounds 559×783 — so
  the paper needs no setting and the runaway was never about the page rect. **The print view's frame is deliberately
  not seeded**, which reverses what every dialog-free recipe does: seeding it from
  the webview's bounds produced a page laid out at the paper's own size and then
  scaled by 0.847 into the `@page` margin box — measured 2026-09-07 from the clip
  rects, `504×713` against the print route's `504×750` at scale 1, which is
  `@page { margin: 16mm }` acting as a shrink rather than as a margin. That frame
  was the only geometric difference from wry's route, whose paper was measured
  correct, so **this arm now differs from that route in the disposition and the
  panels alone**. What the recipes are about is a webview with no frame of its
  own; mallow's is on screen. **The print info is not where any of this came
  from** — measured the same day, a fresh one and the shared one are identical
  down to the dictionary: A4 595×842, all four margins 0, `NSScalingFactor` 1,
  pagination Clip/Automatic, and no header-and-footer key at all. All three routes
  report asynchronously now, so **a platform that never reports leaves the command
  pending** — a silence, not a hang, since none of them blocks the main thread. **The print info is built fresh rather
  than taken from `sharedPrintInfo()`** — wry mutates that application-wide
  singleton on every print, and a stale page count is the kind of state it would
  hold — but **that is a hypothesis about the truncation and not a fix**: the cause
  was never isolated, so a complete export is not evidence for it and a truncated
  one is not a regression against it. **The four `NSPrintInfo` margins are set to
  `@page`'s 16mm, and so are GTK's page setup margins on Linux, for two different
  reasons**: WebKit on macOS reads `@page` only after it has computed the page box,
  and WebKitGTK does not read it on this route at all. That second half is
  measured (TASK-31, 2026-11-13, in an arm64 ubuntu 24.04 container built like
  the paper job — Skia/PDF m145, reproducing run 41727437237's paper exactly —
  with one layer changed per print): with no page setup given the body started at
  GTK's own default margin of 18pt, it followed the setup's margins to 0 and to
  45.4, and `@page` at 0, 16mm and 30mm left the PDF byte-identical. `pdf.rs`
  therefore holds a copy of the value, and a test reads it back out of
  `print.scss`. **The gate is whether the active view registered a target**
  (`lib/pdf-target`): the markdown preview, and a deck shown as slides outside a
  presentation (TASK-77). **A view exports only where a print stylesheet has been
  written for it**, so a later request to export other views is a request to
  write their print rules, not to widen the entry (decision-6 makes the source
  view where that starts). **The chord is
  consumed even where the export is refused**, on printing's measured rule — and
  whether any engine binds `Ctrl+E` is unmeasured, which consuming it makes moot.
  **The Linux arm asks GTK what its print-to-file printer is called, and the
  English literal is only a fallback.** WebKit resolves the printer by matching
  `gtk_printer_get_name` and GTK's file backend names its printer through gettext,
  so `"Print to File"` is printer-not-found on a Japanese desktop — which on Linux
  means no page leaves mallow at all, since printing is refused there. **gtk-rs
  binds none of this**: gtk-sys 0.18 carries `GtkPrintSettings` and nothing of
  `GtkPrinter`, so `pdf.rs`'s `gtk_printers` declares the four symbols itself
  against libgtk-3, which the `gtk` crate already links — a dependency-free
  `extern` block rather than a dependency. **What picks the file backend out is
  virtual *and* PDF-capable**, not the name being looked for: a CUPS queue that
  writes PDF is a real printer to GTK and reports `is_virtual` false.
  **The destination is made absolute before any of the three arms sees it**, and
  that is measured rather than defensive: handed `paper/x.pdf`, Linux said
  `The pathname … is not an absolute path` and stopped, while **macOS logged
  `CFURLGetFSRef was passed a URL which has no scheme` and reported success having
  written nothing** — `fileURLWithPath:` makes a relative NSURL out of a relative
  path. The save dialog always answers absolute, so this is about every other
  caller. **The Windows arm's first compile was a CI runner**, and it took
  two rounds there: webview2-com's macro converts the completion handler's
  arguments before the closure sees them (`HRESULT` becomes
  `windows::core::Result<()>`, `BOOL` becomes `bool`), so the obvious `hr.ok()`
  and `written.as_bool()` are both wrong; and the sender has to be cloned for the
  handler, because the synchronous failure path reports through it too. **Neither
  is visible from macOS or from CI's ubuntu Rust job**, which is the whole reason
  the paper job compiles this file on three platforms.
  **Two more things this arm and the export share.** Exports are serialized, in
  Rust by a lock the command tries and in the frontend by a flag the chord reads,
  because on macOS a second `NSPrintOperation` while one is running raises
  `NSPrintOperationExistsException` — an Objective-C exception crossing back into
  Rust ends the process rather than returning an error, and the export shows no UI
  of its own, so the window takes keystrokes throughout. And **whatever the save
  dialog answered is what gets written**: appending `.pdf` afterwards would name a
  file the dialog never confirmed, and its overwrite prompt is per-name — rfd's
  GTK dialog turns overwrite confirmation on but does not add the filter's
  extension, so a reader who types `report` is asked about `report` and would
  silently lose a `report.pdf` beside it.
  **Nothing automated sees the paper here either**, and one gap is worse than
  printing's: the Windows arm compiles under neither `cargo check` in CI (the Rust
  job is ubuntu) nor locally on macOS, so its first compile is the platform
  measurement round.
- **A deck's PDF is laid out at the width the print pipeline lays a page out
  at, and on WebKit that is not the paper's width** (TASK-77, decision-14's
  amendment). The paper is the slide's own size with no margin, passed to
  `write_window_pdf` from `lib/pdf-target` because two engines do not read
  `@page` on this route. **WebKit lays a page out at the paper's width in points
  ×1.25 and draws it scaled down** — measured 2026-12-04 on macOS, a 960pt page
  laid out 1200px wide and drawn at 0.8 — so a 1280px slide sized in pixels lost
  its right edge and ran 36pt onto a second page. AppKit's `Fit` horizontal
  pagination changed nothing (the file came out byte-identical). So
  `DeckPrint` sizes each slide to the container's width with the slide's aspect
  ratio, **and lays that container out on screen at the same width before the
  write** (`printLayoutWidth`): WebKit paints the HTML inside a slide's SVG at the
  slide's own size, and the Marpit polyfill that corrects it bakes in a scale
  measured on screen, so a slide measured at 1280px and printed at 1200px came
  out with its content 1280px wide and its foot on the next page. Chromium lays
  the page out at its own width, so a slide keeps its size there. **The 1.25 is
  WebCore's `printingMinimumShrinkFactor`, measured on macOS only**; WebKitGTK is
  assumed to share it, and the paper job's `--deck` run on Linux is what would
  show otherwise (a slide's foot on the next page). The deck keeps **the colours
  on screen**, so `print.scss`'s light palette skips `html.deck-exporting`, and
  the slides are laid out only for the length of an export so the Slides view
  keeps one slide in the DOM.
- **Emoji.** Unicode emoji are wrapped in `<span class="emoji">` so CSS can put a
  colour-emoji stack (`$font-emoji`) in front for them alone. Without the wrapper
  the JP body font wins the fallback race for the few emoji it covers — `:ok:` is
  U+1F197, a Japanese carrier symbol Hiragino / Noto Sans JP ship as a monochrome
  glyph — so those render flat next to colour ones. Do NOT fix this by leading the
  body stack with the emoji font: Apple Color Emoji also covers the ASCII digits
  it needs for keycap sequences.
- **Custom emoji.** `lib/custom-emoji` turns a user-picked folder (Settings →
  Custom emoji, persisted as `customEmojiDir`) into a shortcode table and hands it
  to `setCustomEmoji` in `lib/markdown`. Images on disk are the source of truth;
  `emoji.json` is optional and only adds unicode entries plus a preferred file per
  name. Splitting it this way keeps `lib/markdown` free of Tauri APIs so it stays
  unit-testable under a Node environment. Applying a set discards the cached
  MarkdownIt instance (the shortcode table compiles into a regexp at `md.use`
  time) and bumps a version that `MarkdownView` reads via `useSyncExternalStore`,
  so an open document re-renders. Emitting `<img>` for a shortcode does not widen
  the untrusted-Markdown boundary: the document only supplies the *name*, and a
  name only matches when it is a key of the app-built table — the URL never comes
  from the document. The folder needs its own `allow_media_dir` grant.
- **The colour is two choices, a family and a light / dark mode**
  (snz-design doc-7 §4): Standard, Solarized, Dracula and Nord, and Light, Dark
  or Auto (OS). The family is chosen in the settings modal and the mode in both
  the settings modal and the toolbar's `ModeMenu`. What reaches `<html>` is the
  scheme drawn — `data-color-family` and a `data-color-mode` that is light or
  dark, never auto — and every palette keys on those two attributes; nothing
  writes `data-theme` any more. **Each axis is stored under its own
  localStorage key (`colorFamily`, `colorMode`), and the pre-split `theme` key is
  read and never written**: an axis with no key of its own is read from `theme`
  by `readChoice` in `lib/color-choice`, so choosing one axis writes only that
  axis's key — the other falls back to exactly what was being drawn. **A mode the
  family cannot draw is kept, not rewritten** (Nord is dark only; Dracula draws
  Alucard as its light side):
  it is drawn as the side the family carries, shown selected but disabled with
  its reason, and comes back when the reader returns to a two-sided family.
  `index.html` carries a copy of `readChoice` and `drawnMode` because it runs
  before any module is loaded, and the two copies have to move together; a
  family's sides are one table in each. `on-dark` keys on
  `data-color-mode='dark'`, so a new palette needs its sides in both copies and
  its block in `global.scss`. **A block selected on both attributes outranks
  `print.scss`'s `:root[data-color-family]`** (Alucard's is why that list also
  names both), and paper has to stay Standard Light.
- i18n is a hand-rolled dictionary in `lib/i18n.tsx` (no library). UI strings go
  through `useT()` / `t(key, params)`; add the key to **both** the `ja` and `en`
  dictionaries. Language follows localStorage → OS locale → Japanese.
- Icons are inlined Lucide (https://lucide.dev) SVGs in `components/icons.tsx`
  (24×24, `stroke="currentColor"`). To add one, copy its path data verbatim rather
  than adding the `lucide-react` package.
- The native window title tracks the open document (`lib/title.ts`: markdown
  front-matter `title` when present, else the file name; `mallow` when none). It is
  set from `Viewer` via `setWindowTitle` — note `document.title` does NOT change a
  Tauri window title, so this needs the `core:window:allow-set-title` capability.
- Shiki dual theme: light is inlined, dark emitted as `--shiki-dark` and swapped
  under `on-dark`. Code token colors stay github-light/dark regardless of palette.
- **A dual-theme block is tokenized once, not once per theme** (TASK-79). Shiki
  runs the grammar per theme because the engine resolves colours against the
  theme set while it runs; `lib/shiki-one-pass` runs `tokenizeLine` once for the
  scopes and resolves each theme's colour from them with vscode-textmate's own
  `Theme.match`, applied as the engine applies it (an unset font style and a
  foreground of 0 inherit), then builds the HTML with Shiki's exported
  `flatTokenVariants` / `tokensToHast` / `hastToHtml`. `getHighlighter` hands out
  a highlighter whose `codeToHtml` takes this path, so the preview, every source
  view and the slides share it with no change at their call sites. **It copies
  two of Shiki's behaviours, and a Shiki upgrade has to keep them true**: an empty
  line is not tokenized and leaves the state as it was (which is why `para`, a
  blank line and `---` read as a setext heading), and a whitespace-only token is
  given to the token after it. `shiki-one-pass.test.ts` compares the result with
  Shiki's own per character, so a change there fails it. **The colours are
  Shiki's per character, the spans are not**: Shiki splits a span wherever the
  engine's metadata changes, token type included, and this joins neighbours
  styled alike in both themes — so a space can sit on the other side of a span
  boundary and take the other span's colour, which no glyph shows (57 of about
  4 million characters across the bench documents and this repository's own
  files, none underlined, struck or given a background). Options it does not
  handle (a single theme, `defaultColor`, an `enforce`d transformer, plain text)
  go to Shiki unchanged. Measured in Node on doc-3's Large: 1,005 ms → 602 ms.
- **A grammar is loaded when a document first asks for its language, never up
  front** (TASK-73). The highlighter is created with the two themes and no
  grammar; `highlighterFor` loads the languages a caller names — a document's
  fence languages (`fenceLanguages`), a source view's own, and for a markdown
  source both — restricted to `LANGS`. Loading all of `LANGS` at the first render
  held about 120 MiB in WebContent whatever the document used (Small 296 → 176
  MiB with doc-2's procedure). **Every highlighting entry has to go through
  `highlighterFor` first**: `getHighlighter` alone hands back whatever happens to
  be loaded, so a new caller would show its code as plain text until another view
  loaded the grammar. **The plain-text fallback is `loadedLanguageOr` at each
  block, not the markdown-it plugin's `fallbackLanguage`**, which tests against
  the grammars loaded when the plugin was installed — that is before any
  document, so every block would fall back. `LANGS` also lists `glsl`, `regexp`
  and `haml`: the curated grammars embed them, so they were highlightable while
  everything was loaded, and keeping them keeps those fences coloured.
- **`SourceView` is capped, and that cap is what makes it a safe fallback.**
  Above `HIGHLIGHT_MAX_BYTES` (256 KiB of UTF-8) or `HIGHLIGHT_MAX_LINES`
  (10,000) — both in `lib/source-cap` — Shiki is not called at all, because its
  cost is linear in the input and it emits roughly 14× the input in HTML, all on
  the main thread. Dropping the grammar to `text` is NOT a substitute: it still
  emits a span per line. **What is given up is the highlighting, never the
  content**, so a caller needs no size check of its own before rendering
  `SourceView` (decision-6). A notice (`highlightSkipped`) says the highlighting
  was skipped, so a monochrome document does not read as a rendering fault.
- `SourceView` line numbers: in the highlighted path Shiki emits
  `<span class="line">` and CSS uses `code { display: grid }` +
  `.line::before { counter }`. Above the caps there are no per-line elements, so
  the numbers are one more text node beside the text — which is why that path
  does not wrap (a wrapped line would slip out of step with the number column)
  and why its parse-error flag is one positioned band rather than a class on a
  line. **That band is placed from the line height measured on the rendered
  text, never computed from the declared `--src-line-height`** — WebKit lays
  each line box out at an integer height, so the declared 20.8px is used as 20px
  and a computed position drifts a line every 25.
  **Wrapping is the highlighted path's alone** (TASK-65, the `sourceWrap`
  preference, on unless the reader turns it off): `.src-view[data-wrap='on']`
  makes `pre.shiki` `pre-wrap` with `overflow-wrap: anywhere`, so a run with no
  break opportunity wraps too, and gives `.line` a hanging indent — padded to the
  text column, its first row pulled back by as much — so continuation rows start
  under the text and the number opens the first row. **The number stays in the
  flow** because it is what gives a blank line its height (Shiki's `text` grammar
  emits a blank line as an empty token span, so `:empty` cannot find one), and the
  separator rule moves to a `::after` of the line's full height, since a border on
  the number stops at the first row. Unwrapped, the layout is the one above.
- **The toolbar has to keep its own compositing layer, and the z-index numbers
  alone do not hold the dropdowns above `.doc__bar`.** The bar's
  `backdrop-filter` puts it on a layer of its own; open a toolbar menu while
  `.doc-scroll` overflows and then enlarge the window until it does not, and
  the rebuild that follows re-sorts the bar's layer above the already-open
  popup — which is why this reads as intermittent, since anything that moves
  the same overflow state does it too. **Which things do is inference, not
  measurement**: the four steps above are what was measured, and highlighting
  arriving, mermaid, and `HtmlView` converging on its height are named as
  candidates rather than as observed triggers. `.toolbar` therefore carries
  `position: relative; z-index: 10; will-change: transform`
  (`src/styles/app.scss`), and **the `will-change` is load-bearing rather than
  decoration** — dropping that line alone, with the other two in place, brings
  the failure back. **Do not raise `.doc__bar` instead**: it has to stay above
  the document it pins over. `.menu__popup`'s 50 now sorts only inside the
  toolbar's stacking context. Measured on macOS / WKWebView only, and **nothing
  automated can catch a regression here** — no check in the suite sees paint
  order.
- **What caps a rendered document's width is the prose measure alone**
  (decision-15; TASK-35 on screen, TASK-36 on paper). **There used to be two
  caps that swapped with the outline** — `.doc`'s 1180px with it open and
  `.markdown-body`'s 53rem with it closed — and **both are gone**, along with the
  config and XML trees' 960px; reintroducing a cap on `.doc` or on the article
  would stop a wide table at it again. **The contract**: the measure exists so a
  reader's eye can get from the end of one line of prose back to the start of the
  next, and a change to its number is judged against that. It is a preference,
  `proseMeasure` (`standard` 53rem, `wide` 72rem, `full` none), held in
  localStorage and propagated the way `outlineOpen` is; `MarkdownView` puts it on
  the article as `data-prose-measure` and `markdown.scss` turns that into
  `--prose-measure`. **It is applied to each top-level child of the article,
  never to the article**, which takes its whole grid column — a measure on the
  article is what held a table to the length of a line. **A wide element** — a
  table (not the front-matter one), a code block, a rendered diagram or an image
  alone in its paragraph, at the top level only — takes **the article column**
  and past it keeps its own horizontal scroll or scales down. Every child is
  centred in the column, so the prose sits mid-column in both outline states
  rather than leaving the whole spare width between it and the outline; a narrow
  wide element keeps the measure as its minimum width so its content still starts
  where the prose does. **"An image alone in its paragraph" is a class
  `lib/markdown` sets** (`lone-image`), because `p:has(> img:only-child)` ignores
  text nodes and would also take an image inside a sentence. The HTML frame, a
  `.mmd` diagram, the config and XML trees and every source view take the article
  column and ignore the preference; the CSV / TSV view has no cap. **On paper the
  page's text block is the column**, narrower than every measure, and
  `print.scss` sets the measure to the column so a wide paper does not bring the
  screen preference back: a table or code block fits it by wrapping (a table by
  narrowing its columns and wrapping inside its cells), an image or
  diagram by scaling down in proportion as on screen, and no text is scaled down —
  neither the whole document nor one element. **The scroll invariant decision-3,
  decision-9 and TASK-8 rest on is vertical** — one vertical scroller,
  `.doc-scroll`. An element's own horizontal scroll is fine; `.doc-scroll` itself
  scrolling sideways is allowed in the CSV / TSV view alone, where there is no
  prose or outline to slide away with it.
- **The heading jump and the outline's scroll spy are one number crossing from
  TypeScript into CSS and back, and all three files have to hold.** `.doc__bar` is
  pinned over the top of the scroll container, so a heading must clear it to be
  visible at all — and so must a link the keyboard moves the focus back up to,
  which Shift+Tab used to leave wholly under the bar (focus not obscured, 2.4.11;
  TASK-40.4). `MarkdownView` measures the rendered bar and publishes it as
  `--doc-bar-height` **on the same element `Outline` is given as its scroller** —
  measured, not taken from `$doc-bar-height`, whose 42px its own comment calls an
  approximation of the toggle row (the same rule as the `SourceView` band above).
  `markdown.scss` turns it into that scroller's `scroll-padding-top`
  (`.doc-scroll:has(.doc__bar)`), and a heading carries only the gap below the bar
  as its `scroll-margin-top`. `scrollIntoView`, a document's own `#` links and the
  engine's focus scrolling all honour the sum, and `Outline` reads both back — the
  padding off the scroller, the margin off the heading — rather than recomputing
  them, so there is one value, and the SCSS fallback covers the spy too. **The bar
  height is on the scroller rather than on each heading because only the scroller
  also reaches the focus**: a margin on a heading does nothing for a link. The
  comparison carries `LANDING_SLACK_PX`: the scroller's offset is an integer while
  heading positions are fractional, so an exact test highlights the entry above
  the one clicked about half the time. **A viewer that does not publish the
  property takes the 62px fallback silently** (`MermaidView`, and the
  Config/Table/Xml bars), which is harmless only for as long as their bar stays
  that tall. **`HtmlView` is the other case, not that one**: its headings sit in
  the frame's own document, which `markdown.scss` cannot reach, so the gap is
  declared as `scroll-margin-top` on `.html-frame` in `html.scss` and copied onto
  each heading as an inline style at load, while the bar's height comes from the
  parent scroller's padding as it does for markdown. A jump from inside the frame
  landed where it did before the move (Blink; WKWebView is the owner's check).
- **Find paints with the CSS Custom Highlight API and writes nothing into the
  view** (TASK-47). Wrapping matches in `<mark>` is what TASK-29's invariant
  rules out — the article's HTML is written only when its enhancements re-run —
  so `lib/find-dom` registers ranges in `CSS.highlights` (`mallow-find`, and
  `mallow-find-current` at priority 1 for the current match), which TASK-46
  measured painting on all three WebViews with no `MutationObserver` record,
  including a range across inline elements. **Both are registered once and only
  their ranges change**: replacing a registered highlight with a new one under
  the same name left the old one's paint behind on WebKit — the owner saw a
  keystroke's current match stay painted while typing, on macOS and Linux and
  not on Windows, and Safari reproduced it 3/3 with the app's scroller and
  sticky bar against 0/3 when updated in place (2026-11-05). **What is searched is one target per
  window, registered by the view that has find** (`lib/find-target`): the markdown
  preview registers its article, and `SourceView` registers itself, which is how
  every source view has find with no code of its own. A view that registers
  nothing has no find, and that absence is the whole gate — for the chord and
  for the Edit menu's three entries, which `report_find_available` gates per
  window as `report_markdown_preview` does. **The chords are consumed in every
  view** on `lib/chord`'s rule: TASK-46 measured WebView2 opening its own find bar
  on an unconsumed `Ctrl+F`, and `F3` is that bar's Find Next. **Matching runs on
  a folded copy** (`lib/find`: NFKC, then lower case), and every folded code unit
  carries the original stretch it came from, because NFKC changes lengths.
  **Characters are folded in the smallest stretches NFKC cannot see across** — a
  character joins the one before it when normalizing the pair differs from
  normalizing them apart — rather than as a character plus its marks: U+FF9E /
  U+FF9F and Hangul jamo are letters, so a mark class left `ｶﾞ` apart from `ガ`
  and jamo apart from their syllable (PR #86's review). A combining mark stays in
  the stretch even where the pair test passes, because NFKC reorders marks before
  composing (`a` + U+0315 + U+0300 composes `à`). Two folded matches that
  map back to one original stretch (`ﬀ` is `ff`) count once. Folding a 10 MiB
  source is cheap only because runs of characters that fold to themselves are
  taken whole. Text is joined per block — a new run
  starts wherever the nearest block element changes — so a match crosses
  `foo**bar**` but never a paragraph boundary. **The bar sits in the viewer's flow
  above the view**, so it hides nothing and the `.doc__bar` clearance needs no
  second term; a match is brought into view by reading the scroller's
  `scroll-padding-top` back, the way `Outline` does, because a `Range` has no
  `scrollIntoView`. **The bar is kept mounted in `Viewer` across file changes**,
  which is what lets the query outlive the document, and it re-runs on a
  `MutationObserver` over the target's root: the observer only reads. Past
  `FIND_MATCH_LIMIT` (1,000) matches are neither painted nor reachable, which
  README says. Excluded as not document text: buttons, SVG (so a rendered
  mermaid diagram, which TASK-46 did not measure), `aria-hidden` subtrees (the
  source view's line-number gutter) and the app's own `.notice` notes.
- **The rendered HTML frame's height is read at the height currently applied,
  and that is what makes the converged value a fixed point.** The frame's height
  *is* its document's viewport, so a height measured anywhere else is a height
  the document is not laid out at: apply it and `90vh` inside resolves against a
  viewport the document never gets, the content ends up taller than the box
  holding it, and **the frame becomes the second scroll region decision-3,
  decision-9 and TASK-8 all forbid** — `scrollIntoView` then scrolls inside the
  frame and the parent does not move. TASK-5.2 shipped a reference-height variant
  first, on the reasoning that it removed the feedback loop; it removed the
  convergence instead, and only the visual round caught it. decision-3 specifies
  this loop, divergence included; `MAX_MEASUREMENT_PASSES` and
  `MAX_FRAME_HEIGHT_PX` are what bound it, and the `ResizeObserver` is what
  drives it — applying a height changes the viewport, which the observer reports,
  which measures again.
  **Converging writes nothing**, which is not an optimisation: per CSSOM-View an
  instant scroll aborts a smooth one, so a measurement landing during an outline
  jump would stop it a few percent in, and the observers and polls fire during
  exactly those. **A shrink is invisible from a tall frame** — `scrollHeight` is
  floored by the frame's own height — so a cause that can shorten the document (a
  mutation, a width change) asks for a *restart*, which re-seeds the frame at the
  reader's viewport and carries the reader across on the heading anchor rather
  than on a `scrollTop` belonging to the height being recomputed. The polls do
  not restart, so a shrink they alone would catch is not caught; that trade is
  written beside them.
  **Every parent-side write into the frame belongs to the load pass, never to a
  handler** — the landing offset and `tabindex` both — because each is an
  attribute mutation the `MutationObserver` reports, and a mutation now asks for
  a restart: a write made while preparing a jump would re-seed the frame and
  throw the reader to the top as well as killing the jump.
- **The status bar reads the frame two ways, chosen by the same probe as the
  click handler** (TASK-72). Where parent listeners run (WebView2), `watchLinks`
  goes on the frame's document in the load pass beside `onClick`, and describes
  each href by what `onClick` does with it — a fragment by what `fragmentTarget`
  finds. Where none run (both WebKits), `watchFrameLinks` reads `:hover` and
  `activeElement` off the document once a frame, and **only while the pointer is
  over the frame or the focus is inside it**: `pointerenter` / `pointerleave` on
  the iframe element and the parent window's `blur` / `focus` (the parent's
  `activeElement` being the iframe) start and stop it. Measured with the probe's
  TASK-72 section on all three in built apps (2026-11-20): both readings move in
  a frame that runs no script, the iframe element hears no `focus` / `blur` and
  no `pointermove` from inside, and moving between links inside the frame sends
  the parent nothing — which is why it is a poll. **Every link there is
  described as not opening**, `http(s)` included, because none does; **and a
  neutralized link is never named at all** — `pointer-events: none` keeps it out
  of `:hover` and `tabindex="-1"` out of the focus, measured on both. Both routes
  only read, so neither touches the `MutationObserver` above.
- **A `srcdoc` document's base URL is the *parent's*, so `#section` inside the
  frame is not a same-document link — and `frame-src 'self'` lets it load.** The
  frame navigates to the app's own URL, the shell renders blank because its
  scripts are refused, and the reader has no way back inside the view. So does a
  relative or root-absolute path. `http(s)` links are the ones `frame-src` really
  does stop, which is why they were inert and these were not; **"the CSP holds the
  frame in place" is only true of destinations `frame-src` does not carry, and any
  argument leaning on it has to name the destination first.** Where the frame runs
  no parent-registered listener nothing can `preventDefault` this, so `HtmlView`
  neutralizes those links at load with `pointer-events: none` — the click never
  reaches the anchor while `:link` still matches, so the document keeps its own
  styling (decision-10). `lib/html-doc` holds both halves: `navigatesAppOrigin`
  is the predicate and `neutralizeAppOriginLinks` is the pass. **The pass is a
  named function rather than a loop inside `HtmlView` because the probe applies
  the same one** — `src/probe/link-checks.ts` measures decision-10's open cases
  by arming the fixture twice, once raw and once with this pass applied, and a
  copy of the mechanism there would measure the copy rather than what ships.
  **What that measured (TASK-23, all three WebViews): the `<a>` click and the
  keyboard path are both closed, and an `<area>` was not.** `pointer-events: none`
  on the area does not stop its click — measured, and **do not explain it by the
  area not owning the region**, since the click event does reach the area on
  WebView2 (below) — so an image map still navigated the frame — and on WebView2, where listeners do run and the pass is never
  applied, `HtmlView`'s handler matches `closest('a[href]')`, which an `<area>` is
  not. Two routes to the same failure, neither covered by decision-10's halves.
  **TASK-25 closed both with one pass placed before the branch, and that
  placement is the point rather than an implementation detail.**
  `neutralizeAppOriginAreas` runs inside the transform, so the `href` is gone
  before the frame ever loads and neither route has anything left to travel: no
  hyperlink for a region's click to activate, and no `area[href]` for a handler's
  selector to skip. **Not "no click"** — the click is still delivered (below);
  what is gone is the link it used to carry. **What goes is the
  activation, not the click, and that is measured** — on WebView2 the neutralized
  region still hit-tests and the counter recorded it as `area-link (not a link)`
  against no navigation, so do not write that the click falls through to the
  image. Re-measured on all three WebViews after the fix (2026-08-24,
  `_sandbox/handoff/task-25/task-25-{mac,win,linux}.md`): armed raw the region
  navigated the frame on each, armed with the pass the frame stayed on
  `about:srcdoc` with no `area[href]` left. It removes the `href`
  rather than suppressing hit-testing because **decision-10's reason for keeping
  one does not carry over** — an `<a>` keeps its `href` so `:link` still matches
  and the document keeps its styling, while an `<area>` has no box at all, so
  nothing about it is styled and nothing is lost. `tabindex="-1"` is still
  written: it is what closed the keyboard path where that was measured, and this
  replaces one mechanism, not both. **`neutralizeAppOriginLinks` therefore
  selects `a[href]` only**, and `HtmlView`'s handler still matches `a[href]`
  only — widening either would be a branch nothing reaches, or, on WebView2
  alone, would newly hand an image map's `http(s)` region to the OS browser,
  which is a capability and not this fix. The probe applies **both** passes in
  its neutralized arm for the same reason it applies the app's own function at
  all: applying one would arm a document the app never shows.
- **Everything the parent puts inside the frame is lost on every `srcdoc` swap,
  and the click handler is a capability rather than a given.** `contentDocument`
  is `about:blank` until the iframe **element**'s `load` (which does fire on all
  three WebViews), and each swap builds a fresh document, so `HtmlView` re-runs
  heading ids → parent-side wiring → scroll anchor → height on every load, in that
  order. Whether a listener the parent registers on that document is ever invoked
  is settled by one synchronous dispatch per document — it runs on WebView2 and on
  neither WebKit engine (decision-9) — and never by branching on a platform name.
  Late layout is **observed**, never listened for: a `load` listener on an image
  inside the frame fired on none of the three, while a `ResizeObserver` on the
  frame's `documentElement` and a `MutationObserver` on its document reported on
  all three; polling is the backstop. The scroll anchor is captured on every
  parent scroll rather than just before a reload, because a `srcdoc` swap replaces
  the document asynchronously and there is no moment the parent can rely on where
  the new markup is committed and the old document is still readable.
- **The subresource rewriting needed a base to resolve against, which is why
  `lib/path` carries `dirname` and `resolvePath`.** A `srcdoc` document's base
  URL is the parent's, so a reference written beside the document
  (`img/logo.png`) does not reach the opened folder on its own; the transform's
  `RefResolver` resolves it against the document's own directory and hands the
  result to `convertFileSrc`. The two arrived together and neither is useful
  alone — `dirname` supplies the point to resolve against, `resolvePath` folds
  `.` and `..` — so a change to one is a change to the pair. Node's `path` is
  absent in the WebView and neither function is worth a dependency, so both are
  string ops that read `/` and `\` as separators — in the directory being
  resolved against. The reference the document itself wrote is split on `/`
  alone, because that is what an HTML document writes. **`..` is applied by trimming
  the directory's own string rather than by rebuilding it from components**, so
  a drive letter or a UNC prefix survives; climbing past the root stops there,
  and climbing above the opened folder is deliberately not special-cased,
  because the asset-protocol grant is what decides whether the result can be
  read. A document-absolute `/x.png` is not rewritten at all, and that call sits
  in `lib/html-doc` rather than here — the question is what to do with a URL,
  not how to join a path. **A reference no `RefSite` tallies is invisible twice
  over** — not rewritten, and not counted either. `<link rel=stylesheet>` and
  `<script src>` are the counted exceptions: `REWRITTEN` does not reach them
  either, but both tally at `unrewritten`, so a stylesheet beside the document
  does get a notice-bar line. What falls through entirely is `url()` inside the
  document's own CSS, `<track src>`, `<input type=image src>` and inline SVG
  `<image>` / `<use>` — decision-3 requires that be stated rather than left to
  be discovered, which is why README names the CSS case to the reader.
- **Whether a reference arrives is decided by the CSP directive that fetches the
  attribute it sits on, not by its scheme — so `lib/html-doc`'s `refTally` takes
  a `RefSite`, and every count runs through it.** `img-src` carries
  `https: http: data:`, `media-src` is `'self' asset:` and nothing else, and
  `style-src` / `script-src` carry neither a host nor a scheme. So the same
  `https://…` arrives on `img src`, `img srcset`, `source srcset` and `video
  poster`, and is refused on `video src`, `audio src` and `<script src>`; and a
  `//host/x.css` or `data:text/css` on `<link rel=stylesheet>` is refused too,
  which a rule keyed on `http(s)` misses entirely. **`source src` has no answer of
  its own** — inside `<picture>` it is `img-src` and inside `<video>`/`<audio>` it
  is `media-src`, so the parent decides. `blockedRefs` counts what does not
  arrive and `unresolvedLocalRefs` what is not rewritten; a remote image is in
  neither, because it loads. **One number over both outcomes leaves the notice bar
  unable to be right about either.**
- **`counts.links` carries the two classes whose fate is settled and nothing
  else**, because the notice bar's number has to be one it can account for: an
  app-origin href, which reaches no destination — neutralized on an `<a>` where no
  parent listener runs (decision-10 — a bare fragment is one, so the document's
  own table of contents is in the count) and removed outright on an `<area>`
  (TASK-25) — and an `http(s)` one, refused by `frame-src` (decision-9).
  **`mailto:` / `tel:` stay excluded, and that exclusion is now a policy question
  rather than a gap**: TASK-23 measured that an external-protocol scheme is handed
  to no OS application on any of the three, so what keeps it out is whether to
  count a link that does nothing, and the policy is decision-10's to take.
  **`area[href]` is in the count as of TASK-25, and it is the same two classes
  rather than a third** — its app-origin half is settled ahead of the listener
  branch, so unlike the earlier reading it is not a navigating link inside a
  number that says links do nothing, and its `http(s)` half rides the `<a>`
  argument, since `frame-src` answers for the destination and not for the element
  that asked — **and that half is now measured rather than carried**: an
  `<area href="https://…">` clicked in a built app moved the frame on none of the
  three platforms (2026-08-24, `_sandbox/samples/rendered-imagemap.html`).
  **What names the CSP as the cause is the macOS leg alone**, where the same
  region did move the frame under `pnpm tauri dev`, which has no CSP at all; the
  other two are the outcome without that contrast. **The same
  silence is deliberate at `imgSrc`** for a
  protocol-relative reference, which the parent's base URL makes `tauri://host/x`
  on WebKit and `http://host/x` on WebView2 — one refused, one carried, measured
  as such on all three in TASK-23 — so a count would have to be wrong on a
  platform.
- **A video inside a rendered document draws but does not play, and that is not
  the rewriting failing.** TASK-5.1's second visual round (2026-08-19, macOS /
  WKWebView, built app) watched a `<video src>` with no poster and a nested
  `<source src>` each draw the file's first frame — so those references were
  rewritten and fetched, which is what closed that task's AC #6 — and then
  watched the controls do nothing when pressed. The same file plays when opened
  directly in mallow, where `MediaView` uses the same asset protocol with no
  frame around it. **Only macOS was measured**; WebView2 and WebKitGTK are
  unmeasured. The suspected mechanism is decision-9's family rather than a fault
  in `RefResolver` — WebKit implements its media controls in script and the
  frame runs none — but that is inference, so do not record it as established
  and do not "fix" the rewriting on the strength of it. README says the same to
  the reader, because a player that draws a frame and ignores its buttons reads
  as a bug rather than as something the sandbox declined to do.
- **The native window title has exactly one writer, `Viewer`, and a view that
  knows a better label reports it upward.** `HtmlView` passes the `<title>` the
  transform already read through `onDocumentTitle`; it never calls
  `setWindowTitle`, and nothing parses the document again to find it
  (`frontMatterTitle` in `lib/title` answers `null` for every non-markdown kind,
  so `documentTitle` alone would always yield the file name here). The label is
  dropped on a **path** change and deliberately not on the watcher's reload token:
  a re-read whose text is unchanged produces no new transform, so nothing would
  report the label back and the title would fall to the file name.
- **`TableView` is capped by four constants, and unlike `SourceView` it does
  withhold content.** `TABLE_MAX_ROWS` (5,000), `TABLE_MAX_COLUMNS` (100),
  `TABLE_MAX_CELLS` (20,000) and `TABLE_MAX_CELL_CHARS` (500) live in
  `lib/delimited`; four are needed because the first two multiply — 5,000 records
  of 100 fields satisfies both and is half a million DOM cells — and because
  capping how many cells exist says nothing about how much text one holds: an
  unterminated quote is one field running to the end of the file, so a 10 MiB
  document can satisfy the first three caps as a single wrapping cell
  (decision-7). `tableExtent` applies the first three together, so the row count
  falls as the table widens; the fourth clips a kept value and leaves an ellipsis
  on it. There is deliberately **no "show more"**:
  the source half of the toggle already reaches the whole document at any size,
  which is also what the notice above the table says. `parseDelimited` counts
  every record and field but builds only what can be rendered, so the reported
  row and column counts do not depend on the caps and a pathological file costs
  no allocation per unrendered field. `clippedCells` is the exception and counts
  what the parser kept, so it can name more clipped cells than are on screen
  (decision-7 says why neither alternative is better).
- **`XmlView` parses with the WebView's own `DOMParser` and is the only place
  that touches it.** Everything below takes `DomNodeLike`, the structural subset
  of a DOM node `lib/xml-tree` reads, which a real `Document` satisfies and a unit
  test writes as an object literal — that split is what keeps the transform and
  its caps testable under Node. The tree is bounded by `XML_MAX_NODES` (20,000),
  `XML_MAX_ATTRIBUTES` (64) and `XML_MAX_VALUE_CHARS` (500). **An attribute spends
  from the node budget *and* is capped per element**, because the two bound
  different things: the budget stops a million attributes spread over many
  elements, the per-element cap stops them all landing on one row (attributes
  render inline, so that row does not wrap). 64 is measured — no element in
  826,427 scanned carried more than 14 (decision-8). Nodes past the budget are
  counted, never built; the walk is
  iterative because nesting depth is the document's to choose. Whitespace-only
  text is dropped, CDATA is kept whatever it holds. The row shell (`cfg-*`) and
  the reveal constants in `lib/config-tree` are shared with the config tree on
  purpose.
- **A `.plist` picks its view from its text, and it is the only kind that does.**
  A property list is XML, binary or OpenStep, and `plutil -convert json` writes a
  fourth form under the same extension. Binary is answered by `read_file`'s magic
  check; between the two text forms `isJsonPlist` (in `lib/file`) sends a document
  whose first non-whitespace character is `{` or `[` to `ConfigView` and every
  other one to `XmlView`. **Only `.plist` is sniffed** — a `.xml` starting with
  `{` is a broken XML document and gets the error banner (decision-8). So
  `file.kind` alone no longer tells you which view is on screen.
- **A JSON syntax error's position comes from two sources, and only one of them
  decides what is valid.** `JSON.parse` is the gate: `parseJson` calls it, and a
  `.json` file is valid exactly when it says so, so comments and trailing commas
  stay errors. Where it throws, `jsonErrorPosition` answers *where* — the engine's
  own message first, and where the message names no position, a **strict jsonc
  scan** (`jsonc-parser` with `allowTrailingComma: false, disallowComments: true`)
  whose first reported offset becomes a line. **The scan cannot
  widen the format, because the only path that reaches it begins with `JSON.parse`
  having already thrown** — which is what makes "what counts as valid JSON is
  unchanged" hold by construction rather than by a table of measured agreement
  (measured anyway: 30 shapes, identical verdicts, and the identical position on
  the 4 that both locate). **The engine's position wins where the message names
  one**, because the banner shows that message and an arrow pointing somewhere
  else is a mismatch the reader can see; there is nothing to disagree with once
  the message says nothing about position. **The message patterns are anchored on
  what the engine writes, and that is load-bearing rather than tidiness**: V8's
  positionless shapes quote an excerpt of the document
  (`Unexpected token 'p', "{"a": position 3}" is not valid JSON`), so a bare
  `/position (\d+)/` read the document's own text — pointing at column 4 instead of
  the fault at column 7, *and* suppressing the scan that had it right. So a
  coordinate is recognized only as `at position N` / `at line N column M` ending
  the message, and the excerpt family is refused whole by the `is not valid JSON`
  it always ends with (that family never carries a coordinate, so nothing is
  lost). **The scan goes through `visit`, not the `parse` two functions below
  it** — `parse` assembles the recovered value, which for a malformed 10 MiB array
  faulting at its start is 130 MiB of heap and 406 ms to build something discarded
  on the next line; `visit` reports the same offset and allocates nothing.
  `parseJsoncText` keeps `parse` because it wants the value. **Both sources may decline and the
  banner then shows no position** — rarer than before this existed, so it is
  covered by a unit test rather than left to a real file to produce. **The
  wordings are per-engine and a test under Node sees V8's alone**, which is why
  `jsonErrorPosition` is exported: JavaScriptCore's `JSON Parse error: …` cannot
  be produced here. `parseJsonl` takes its column from the same helper and hands
  `JSON.parse` the **raw line rather than a trimmed copy**, so an offset needs no
  shifting by the indent; its old hard-coded `column: 1` was an inferred position
  and is gone (decision-12).
- **An XML parse failure may legitimately carry no line number.** The DOM reports
  a failure as a `<parsererror>` element and offers no API for its position; the
  position exists only inside the message text, so `xmlErrorInfo` reads it back
  out and is allowed to fail, and the banner then appears without a location and
  flags nothing. The error document is recognized by namespace, not by element
  name — a valid document may contain a `parsererror` element of its own. All
  three WebViews use libxml2 today and so share one wording; that is not a
  contract, and TASK-7's cross-WebView pass is where it gets checked. Do not add
  an XML parser dependency to obtain a position (decision-8). **This is not a
  different policy from JSON's but the same rule reaching a different answer** —
  report a position wherever one can be obtained without adding a dependency and
  without inferring it (decision-12). JSON has a second strict parser in the tree
  already; XML has none, so if one ever arrives for another reason, XML is obliged
  to start reporting a position too.
- **Per-window event delivery is a pair, and the Rust half alone looks done
  while still being broken.** `watch.rs` emits `fs:change` with
  `emit_to(label, …)` and `lib/watch.ts` listens through
  `getCurrentWebviewWindow().listen`. A listener registered with
  `EventTarget::Any` matches whatever the emitter filtered on —
  `match_any_or_filter` short-circuits on `Any` before consulting the filter
  (tauri 2.12.5 `src/event/listener.rs:345-351`) — and the plain `listen()` in
  `@tauri-apps/api` registers exactly that target, so a window would keep
  receiving every other window's changes however narrowly Rust emits. **It is not
  a blanket rule**: an event meant to reach every window relies on that same
  behaviour of `Any`, so the listener's target is a per-event decision. The
  registry is **generic over the handle type** so insert / replace / remove are
  testable without a GUI — a probe handle reports its own drop, which is what a
  stopped watch looks like from the registry's side, and a `RecommendedWatcher`
  cannot report that it was dropped.
- **The menu is one object, three compositions and one routing rule, and each of
  the three has a way of looking right while being wrong.** `AppHandle::set_menu`
  is app-wide and assigns the menu to any window not given one explicitly
  (tauri-2.12.5 `src/app.rs:976-981`), so **dropping the old macOS `cfg` would
  have produced a Windows and Linux menu bar carrying About / Services / Hide /
  Show All** — macOS concepts that compile everywhere and mean nothing there. The
  compositions are: macOS keeps its app submenu and gains File, Edit, View and a Window
  submenu registered with `set_as_windows_menu_for_nsapp`, **which is what makes
  AppKit append the open windows to it and which is a silent no-op until the menu
  is the application's main menu** — muda resolves the NSMenu through
  `NSApplication.mainMenu()` and its delegate (muda-0.20.0
  `src/platform_impl/macos/mod.rs:600-605`) and returns having done nothing when
  there is none, so it is registered after `set_menu` rather than while the menu
  is being composed; Windows
  and Linux have no app submenu, carry Settings… and Exit inside File and About
  under Help. **View is the one submenu with the same items on all three** —
  Toggle Explorer (`CmdOrCtrl+B`), Back and Forward, ordinary items, so no
  backend has a predefined kind it does not carry. Back and Forward differ only in their
  accelerators, `Cmd+[` / `Cmd+]` on macOS and `Alt+Left` / `Alt+Right`
  elsewhere, each platform's browser chord (TASK-44). Toggle Explorer is a
  plain item rather than a check item, since a check would
  have to follow a preference `settings.rs` relays without reading. **On Linux the difference is a rule rather than a list**: muda's GTK
  backend supports only Separator, Copy, Cut, Paste, SelectAll and About as
  predefined kinds (muda-0.20.0 `src/platform_impl/gtk/mod.rs:1180-1190`) and
  **draws every other one as a disabled entry rather than failing** (`:912-918`;
  muda 0.19 skipped them on append instead, which is what the 2026-09-12 look
  below saw), so Quit is an ordinary item calling `AppHandle::exit` there, and
  **Undo and Redo are simply absent rather than broken** — listing them would open
  the Edit menu on two entries that cannot be chosen, and replacing them with
  ordinary items would mean driving the WebView's undo stack from Rust for an app
  with one editable field. The failure mode throughout is an entry that does
  nothing, which only a look at a Linux build reveals.
  **`CmdOrCtrl+W` is predefined on macOS and an ordinary item elsewhere**, because
  muda derives a predefined item's accelerator from its type and offers no setter
  (`src/items/predefined.rs:661-667`): that is `CmdOrCtrl+W` on macOS and
  `Alt+F4` everywhere else. **But the ordinary item's accelerator does not arrive on
  Windows** (measured 2026-09-12): `Ctrl+W` closed nothing while the menu item
  itself worked, and the three chords that did work are exactly the ones `App`
  also registers a `keydown` handler for — so muda's accelerator does not reach a
  WebView2-focused window, and `lib/close-window` is what actually closes it
  there. **On Linux the accelerator does arrive** — `Ctrl+W` closed a window
  before that module existed — so this is WebView2's gap rather than muda's, the
  same shape as `Ctrl+P`. **A two-window Linux round saw each press produce one
  action and no duplicate** (2026-09-12): one `Ctrl+N` opened one window, one
  `Ctrl+W` closed one. **That is what was observed, not a count of handlers**, and
  the two halves are not equally strong — a second window would have been
  unmistakable and nothing dedupes a creation, while `close()` is asynchronous IPC,
  so both routes could ask, resolve the same window and still show one close.
  **Which layer or layers act is unmeasured.** Two windows is what made it a test
  at all, and that reason survives the benign answer: **a duplicate need not land
  on one window**, because **the menu route resolves its target late** —
  `menu_window` runs when the queued menu event is delivered
  (`src/app.rs:2520-2521`, delivered at `:2755`), so it could resolve this window
  twice, or take this one and then whichever one focus moved to. **Neither
  ordering was instrumented**, and a single-window round cannot show the second
  outcome at all. Whether WebView2 eats `Ctrl+W` itself or the accelerator table is never
  consulted is **not measured**, and consuming the chord makes it moot. It is the
  third time this rule has been paid for: **registering no handler does not make a
  chord inert, it concedes the chord to the platform.** The chord costs
  `core:window:allow-close` in the capability, since the core window default set
  carries the readers and none of the mutators. **Undo and Redo are absent on Linux
  alone**, and that is GTK's doing rather than a choice: muda's backend carries
  neither kind and draws both disabled, so listing them would put two entries
  that cannot be chosen at the top of the submenu. They were nearly removed everywhere on the
  reasoning that mallow has nothing to undo — **and that reasoning was wrong in a
  way worth recording**: mallow's *own* UI has no editable field, but a document
  the rendered HTML view is showing can carry an `<input>` or a `contenteditable`,
  and **the frame's sandbox does not make those read-only — `allow-forms` gates
  form *submission*, not typing.** Whether the menu entries reach that content has
  been measured on no platform, so they stay as they were: dropping them would
  have been acting on an assumption nobody has looked at. **Routing goes through `webview_windows()`**, never
  `Manager::get_focused_window`, which is behind the `unstable` cargo feature this
  project does not enable and which tauri documents as free to break in a minor
  release (`src/lib.rs:568-587`); its implementation is that same scan. **On Linux
  a menu chosen with the pointer reaches Rust while no window reports focus**
  (TASK-49): tao answers `is_focused` with `gtk::Window::is_active`, and the open
  menu holds the focus rather than the window it belongs to — measured on Ubuntu
  24.04 under Wayland, where every such click arrived with no window focused and
  the entries routed per window did nothing, while their accelerators, which open
  no menu, worked. `menu_window` therefore falls back to the most recently
  focused live window **on Linux alone**: on macOS and Windows no window focused
  means every window is minimised or behind another app, and acting on one the
  reader cannot see is the wrong answer there. **On Windows "focused" is the
  foreground window, not `is_focused`** (TASK-63): tao keeps its own record of the
  top-level HWND's keyboard focus, and at launch that window is activated and
  focused before its webview exists, so WebView2's child taking the focus leaves
  the record false until the reader switches windows — measured 2026-11-17 with a
  message hook, every per-window entry doing nothing and Print… staying disabled
  on a markdown preview. A menu bar on Windows belongs to its window, so the
  window a menu was chosen in is the foreground one, and the constraint above
  holds by construction. `focused_window` itself answers this way rather than
  `menu_window` alone, so `handover.rs`'s two calls mean the same thing by it. The
  gated entries read the same
  answer, so an entry is enabled for the window it would act on. **The Rust
  half of per-window delivery is only half**: a listener registered with the plain
  `listen()` carries `EventTarget::Any` and matches whatever the emitter filtered
  on, so `useWindowEvent` is what actually keeps a menu event out of the other
  windows — the same pairing `fs:change` needs. **Nothing in the handler builds a
  window inline**: `WebviewWindowBuilder::from_config` deadlocks when reached from
  a synchronous command *or from an event handler* (`src/webview/webview_window.rs:114-116`,
  wry#583), and this handler is the other half of what that doc names, so New
  Window hands off to `tauri::async_runtime::spawn`. **A menu mutation waits on
  the main thread** (`src/menu/mod.rs:26-40` marshals and blocks on the reply,
  running inline when the caller is already there), which is why `record_recent`
  releases `RecentLock` before refreshing the submenu — held across it, that
  thread and a `Clear Recent` on the main thread would each wait for the other.
  **A recent entry's id is the folder path**, not an index: an index needs an
  id → path mapping kept in step with every rebuild, and a stale mapping opens
  the wrong folder. The two id spaces cannot meet, because a path from the dialog
  is absolute while every fixed id begins with a letter and carries no separator —
  and the fallback arm checks the id against the list it built from anyway.
  **What `Print…` and `Export as PDF…` show is per window while the menu is not**,
  so `report_markdown_preview` and `report_pdf_export_available` each file one
  boolean per window label and the focused window's is what the items display; a single boolean would show whichever window
  last reported. **The platform veto is printing's alone** — `Print…` can never be
  enabled on Linux (`print.rs` refuses there, so an enabled entry would be a press
  with no outcome), while `Export as PDF…` is the *only* way a page leaves mallow
  there. **Which CI job compiles which arm is what decided the one
  `cfg` that is not about behaviour**: `init`, `compose` and
  `register_windows_menu` are compiled into an unattended build even though
  nothing there calls them, because the `paper` job is the only CI running a
  Windows or macOS Rust toolchain and it builds with `MALLOW_UNATTENDED=1` —
  gated out, the Windows arm would be type-checked by no job at all. **How each
  platform actually draws it was looked at on 2026-09-12**, which is where the
  `Ctrl+W` finding above came from, and which also confirmed Exit present on Linux
  and the two gated entries disabled off a markdown preview. **a menu accelerator and the app's own
  `keydown` handler have not been seen to both fire for one keystroke** — one
  `Cmd/Ctrl+N` opened exactly one window, and Windows' `Ctrl+W` says why the
  question may not arise there: the accelerator does not arrive at all. The
  handlers are kept regardless, because removing them would re-concede `Ctrl+P` to
  WebView2, which is the measured bug that already shipped once (`lib/print`).
- **The new-window modifier cannot be read where it was pressed, and the one
  platform that fails on the delay is the primary one.** Choosing an Open Recent
  entry with Cmd/Ctrl held opens the folder in a window instead of replacing the
  focused window's folder. The modifier cannot come from the event —
  `muda::MenuEvent` carries only the id — and **the click-time state is
  unreachable rather than unmeasured**: muda's handler slot is a `OnceCell`
  (muda-0.20.0 `src/menu_event.rs:22-23`) that tauri fills during `build()`
  (tauri-2.12.5 `src/app.rs:2519-2522`), so nothing in this process can wrap it or
  replace it to take a snapshot beside the id. What `modifier.rs` reads is the
  state **one event-loop turn later**, when the handler runs
  (`src/app.rs:2520-2521` posts, `:2753-2767` delivers).
  **Whether that still agrees with the reader is a property of the delay, and it
  was measured** (2026-09-14, `pnpm tauri dev`, releasing the key at the instant
  of the click, five trials each): **macOS 0/5, Windows 5/5, Linux 5/5.** Holding
  the key until the window appears works on all three. **The gesture is kept on
  all three anyway, which is a departure from what TASK-12.5 prescribed and is
  deliberate**: removing it from the macOS menu would make the *natural* gesture —
  hold, choose, see the window, let go — replace the folder 100% of the time,
  which is worse than a failure confined to one way of letting go. So on macOS a
  reader who releases as they click gets a replace, and Open Recent is how they
  get back. **The macOS menu flashing the chosen item before it dismisses is a
  candidate for the delay and not a measured cause**; do not write it as one.
  **Windows reads `GetKeyState` and not `GetAsyncKeyState`, and 5/5 is the outcome
  rather than the mechanism** — the asynchronous call answers for the hardware
  now, while `GetKeyState` answers for what the thread's input queue has reached
  and the `WM_KEYUP` sits behind the message tauri posted. That reading has not
  been separated from luck by any measurement, so **a Windows failure later is
  answered by not offering the gesture, not by swapping the call.**
  **The in-app list is not a fallback that the spike could have made
  unnecessary.** A DOM click event carries the modifier outright, so
  `RecentFolders` has the gesture correctly on every platform by construction, and
  it is also the only route for a reader who never opens the menu bar. It reads
  the modifier through `newWindowModifierHeld`, which resolves per platform for
  the reason `matchesCmdOrCtrl` does — `metaKey || ctrlKey` is a superset, and on
  macOS Ctrl+click is the secondary click, so taking it would open a window on the
  press that opens a context menu.
  **The spike cost one crate, no compilation and no notices entry**, against the
  three direct dependencies TASK-12 approved: PDF export had already made
  `objc2-app-kit` and `gtk` direct, so macOS needed one more feature and Linux
  needed nothing; `windows-sys` is the only addition, it was already in the graph,
  and `Cargo.lock` gains one line while `pnpm notices` reports no diff at all.
- **Choosing a recent folder already open somewhere focuses that window, in both
  entries, so the hint cannot promise a new one.** The rule applies wherever the
  modifier branch is taken — including when the window in front of the reader is
  the one showing it, since a second window on the folder you are looking at is
  the duplicate the rule exists to prevent. The in-app list's hint therefore says
  **another** window rather than a new one; it said "new" until the hand round
  found it false on all three platforms (2026-09-14). What decides "already
  showing it" is the restored session's own `folder` string compared exactly
  (`session.rs`'s `showing_folder`), which is the rule `recentFolders` records
  under — two spellings of one folder are two folders, because case-insensitivity
  belongs to the volume rather than to the OS. Entries are ordered
  least-recently-focused first, so the last match is what comes forward.
  **The entry that is no longer listed is reported with which of two reasons
  applies**, and that is not fussiness: a folder deleted under the reader and a
  list emptied in another window reach the same branch, so one wording would be a
  false sentence half the time. The submenu's build-time prune
  (`recent::pruned_folders`) is a different thing again and says nothing to
  anyone — those entries never reach the screen, so there is nothing to report.
- **A preference is app-wide, and the broadcast that makes it so is the one
  `emit` in this app that is deliberately unfiltered.** `settings.rs`'s
  `commit_setting` re-emits `settings:change` to every window, which is the
  opposite decision from `fs:change`'s and for the opposite reason: two windows
  must not share a watch, and every window must share a theme (TASK-12 puts a
  per-window theme and language out of scope). **The originating window is kept
  out by the stamp each change carries, not by narrowing the emit** — the
  frontend listens on the default `Any`, which matches a filtered emit as
  readily as an unfiltered one, so `emit_to` per window would isolate nothing;
  a window records its own stamp before applying its own change, so
  `changeToApply` in `lib/settings-sync` meets that broadcast again as not newer
  — unless Rust raised the stamp, in which case the window applies its own value
  a second time, which is how it learns the place the change actually took.
  **Not the `storage` event**: each window is
  its own WebView, and cross-WebView storage notification is not something to
  rely on across all three engines.
  **Every propagated preference has two halves, and the receiving window takes
  the persist-free one**: `applyColorChoice` beside `chooseColor`, `applyLang` beside
  `setLang`, `applyEmojiDir` beside the persisting path. Every window shares one
  WebView data store and one settings.json, so the value is already written by
  the time the event arrives — which is also why a window created afterwards
  comes up correct with no propagation at all. Going through the persisting
  setter instead would write a second time **and** send an echo back out.
  **`saveSetting` is one call that persists and propagates**, so the store-backed preferences
  (explorer width, side and sort, the custom emoji folder, the slide theme folder and
  default theme, the launch update check) need nothing at their call sites; the colour, language, prose measure, source
  wrapping and the outline toggle are sent from `components/color`, `SettingsModal` and the two views
  instead, which is what keeps `lib/theme`, `lib/i18n`, `lib/prose-measure`, `lib/source-wrap` and
  `lib/outline-pref` free of the Tauri layer. **The store half of `SettingChange` is derived from `Settings`** rather
  than listed a second time, so a preference added there makes the switch in
  `App` non-exhaustive until it is handled — a setting that broadcasts to
  windows that ignore it is worse than one that does not broadcast. A change can
  carry `null`, which is a preference deleted from the store, and the receiver
  lands on the value a window with nothing stored would show.
  **`lib/outline-pref` is a store rather than two `useState`s** for the reason
  `ModeMenu` subscribes: `MarkdownView` and `HtmlView` each held their own
  copy, and one preference across the views has to mean one across the windows
  too. Its value is cached because `useSyncExternalStore` calls the getter on
  every render, and an unreachable localStorage would otherwise throw per render
  **and** answer the stored default rather than what was just applied.
  **Changes are ordered by a stamp, and that is what makes the windows
  converge.** Each window records what it last applied per key and ignores
  anything not newer (`supersedes` in `lib/settings-sync`); without it, two
  windows changing one preference close together each apply their own change and
  then the other's in arrival order, so the window that changed it last can
  finish on the older value. **That does not need human precision**, which is
  where the first reading of it was wrong: a broadcast is not sent when the
  reader clicks — the custom emoji folder is sent when its **load** finishes,
  a directory scan away from the click — so two changes can be stamped far apart
  and land together.
  **The ordering has one authority and it is Rust** (TASK-33, replacing the
  per-window high-water mark TASK-12.8 shipped). What a window mints from
  `Date.now()` is a *request*: the stamp has to exist before that window applies
  the value to itself, so it cannot come from a round trip. `commit_setting`
  holds one high-water mark for the process and answers with `effective_at` —
  the requested time where it is above the mark, the first number past the mark
  where it is not. **The mark is not per key**, which the first round of TASK-33
  had wrong: a settings read is stamped from the order and has to be comparable
  with a change to any key, so per-key marks would let a read carry one key's
  mark and refuse a later change to a key whose own mark was lower. **A stamp below the mark is raised rather
  than refused**, because the window that minted it has already applied the
  value and a refusal would leave that window the only one holding it. It learns
  the place its change took by meeting its own broadcast, which then supersedes
  its provisional stamp, so it re-applies a value already on screen and nothing
  shows. **`origin` is still Rust's**, so no window can claim another's label.
  **Why a window cannot do this alone**: it can only order what it has seen. A
  window opened after the wall clock stepped backwards has an empty map, mints
  from the low clock, and is refused by every window that lived through the step
  while applying the change to itself — divergent for the length of the step, not
  for one change. Taking the maximum of the clock and one past what *that window*
  knows was TASK-12.8's answer, and it cannot reach a window that was not there.
  `mintAt` stays all the same, for a narrower job: keeping this window's own
  provisional stamps ordered among themselves, so that a second change made
  inside the same millisecond as the first is not recorded as nothing and the
  first change taken back.
  **The label breaks a same-millisecond tie**, arbitrarily but identically in
  every window, which is the property convergence rests on. Two *committed*
  changes no longer tie at all — the mark strictly increases — so what it
  orders is a stamp Rust did not assign: a window's own provisional one, and a
  settings read. **A snapshot loses every such tie**, carrying the empty origin
  rather than the window's label: a read and a write stamped alike cannot be
  ordered by time, and the write is the one carrying an intention.
  **The store write is in Rust, under the same lock that assigns the place**, and
  that is TASK-33's choice with one alternative rejected. Left in `saveSetting`
  and gated on the stamp still being the newest, a write can only be checked
  before it is handed to the plugin, and a write already handed over cannot be
  recalled — the gate narrows the hole without closing it, two windows' writes
  still complete in whatever order the plugin reaches them, and settings.json can
  hold a value no open window is showing. Under the lock there is nothing to
  refuse: **a write that lands late is given the newest stamp**, so the last value
  to reach settings.json is by construction the one every window ends up showing.
  **The same ordering covers the mount-time read**, which is why the listener is
  registered *before* `loadSettings` is issued rather than in an effect beside
  it: a change broadcast in between would reach a window listening for nothing,
  and one applied while the read was in flight would be overwritten by the answer
  it beat. `settings_read_stamp` is what the snapshot is stamped with — the
  highest place assigned at the moment the read was *issued*, so everything
  already written is in the answer and everything committed afterwards outranks
  it. **Not the wall clock**: a window whose clock had run ahead would stamp its
  read above changes every other window accepts, and refuse them. **`ModeMenu` and the settings
  modal subscribe to the choice**, because `onThemeChange` cannot stand in for
  it: Solarized Light to Standard Light repaints without changing the drawn
  side, so `onColorChoiceChange` is a second subscription rather than a widening
  of the first. **The colour travels as two keys, `colorFamily` and
  `colorMode`**, because the reader chooses each on its own: ordered as one
  value, a family chosen in one window and a mode chosen in another close
  together would have one of the two undone.
- **The capability window list is the glob `w*`, and nothing is labelled `main`
  any more.** `capabilities/default.json` gates plugin APIs by window label, so a
  window labelled outside that list loses `store:default` (settings do not
  persist), `dialog:default` (Open… does nothing), `opener:default` (external
  links dead) and `core:window:allow-set-title` (the title stops tracking the
  document) — **only in that window**, which is why a single-window smoke test
  cannot catch it. `main` left the list in TASK-12.7, at the same time as
  `"create": false` made every window a created one. **The asset-protocol scope
  needs no per-window entry**: `allow_media_dir`
  widens one app-global scope additively, so a folder granted by any window is
  readable by all of them, and a grant outlives the window that asked for it —
  the scope has no removal API. Neither is a defect for a viewer that only
  renders files the user picked in a tree.
- **A created window's label is a slot, and the geometry that comes with it is
  the price.** `open_window` takes the lowest `w<n>` no live window holds and no
  creation in flight has claimed — the builder rejects only a label currently in
  use (tauri-2.12.5 `src/manager/window.rs:70-72`), so reusing a closed window's
  slot is legal. A monotonic counter would be simpler and is wrong here for two
  reasons that both come from TASK-12.7: the window-state file and the restored
  session are keyed by label, so a counter climbing forever leaves both growing
  with every window ever opened, and a restored window could not be handed back
  the geometry it had. **The consequence to accept is that a new window inherits
  the remembered geometry of whichever window last held its slot.**
  **The label is reserved before its window exists**, because `webview_windows()`
  does not list a window until it is built — two creations in flight would
  otherwise be handed the same `w<n>`. The reservation *is* the entry in
  `WindowInitRegistry`, whose value is `None` for a window opened empty, and it is
  released by `take_window_init`, by a failed build, and by the `Destroyed` hook
  for a window that never reached its mount. **The live windows are read inside
  that reservation's lock and not before it**, which matters only because
  `open_window` is `async` and two creations genuinely overlap: read beforehand,
  the set can be stale by exactly the amount that defeats it — the other creation
  finishing *and* its window taking its pending entry, leaving its label in
  neither half of the check, so the second `Cmd/Ctrl+N` is handed a label already
  in use and opens nothing. Under one lock the halves cover each other, because
  **a label leaves `pending` only once it is observable in `live`** (`build`
  inserts into the manager's map before any frontend can call `take_window_init`)
  **or once it can never be** (the failed-build path).
- **Creating a window from a synchronous command deadlocks on Windows, and the
  symptom is a white window that cannot even be closed.** tauri-2.12.5 says it on
  the function itself (`src/webview/webview_window.rs:114-116`, wry#583): WebView2
  creation pumps the message loop, so reached from inside a WebView2 handler —
  which is where a synchronous command body runs, since tauri v2's desktop IPC is
  a `fetch` to `ipc:` — that loop is already on the stack. Measured 2026-09-10:
  `Ctrl+N` opened a blank unresponsive window on Windows while macOS and Linux
  were unaffected, **so a two-platform round says nothing about this**.
  `open_window` is `async` for that reason and no other, and **the doc names event
  handlers in the same breath as synchronous commands** — the `on_menu_event`
  handler TASK-12.4 adds is the next place it can be reintroduced, so a menu item
  has to hand off rather than build inline. The cascade rule survived the change
  untouched because it was written against queue order rather than against the
  command being synchronous.
- **A window created empty is not a window nothing created**, and while both open
  nothing today, the two answers are not one answer. `take_window_init` answers
  `{ location }` for a window `open_window` built and `null` for one it did not,
  so the created-empty case is `{ location: null }`. Flattening them cost New
  Window its whole specification for as long as a window nothing created fell
  through to a stored folder: it opened a duplicate of the last one, which is the
  thing New Window exists not to do. **TASK-12.7 removed that fallback** — every
  window is created now, so `null` means only that this window's entry has
  already been taken, which is a WebView reload. `lib/window-init` still holds
  what each answer opens, outside `App`'s mount effect, because that is where it
  was got wrong and nothing inside an effect can reach it.
- **The restored session is one key, one rule and one ordering constraint, and
  each of the three has a way of looking fine while being wrong.** The key is
  `windows` in settings.json (`session.rs`), which **replaced `lastFolder` /
  `lastFile` rather than joining them** — two sources of truth for "where was I"
  is how they drift. Its file half is a **list** with an `active` naming one
  entry, though a window opens one file: the shape was settled while tabs were
  planned (decision-4, since superseded) and is kept rather than narrowed, since
  narrowing a stored shape is a second migration that gains the reader nothing. **A row whose label this app cannot
  open is dropped at launch** — settings.json is a file a reader can edit, and a
  duplicate `w1` fails the second build outright while a label outside the `w*`
  glob builds a window with no store, no dialogs and no title. A build that fails
  anyway does not take the launch with it, since all of this runs inside `setup`
  and a `?` there means the app never opens at all.
  **The rule is a predicate, not a call site**: a window reports whenever its
  displayed folder or selection changes, which the frontend satisfies with an
  effect on those two values rather than a call beside the picker, the mount-time
  open and TASK-12.5's Open Recent replace. Written as three calls the third is
  the one nobody remembers, and the symptom is quiet — replace a folder, quit,
  and the window comes back on the folder it had before.
  **The last-window rule decides what leaves**: on `WindowEvent::Destroyed` an
  entry is dropped only if the window map is still non-empty, so the final
  window's entry survives into the next launch. The flag-on-`ExitRequested`
  design it replaced — drop an entry only while no exit has been requested — is
  contradicted by **all four quit paths, and a destroy handler cannot tell why it
  is being destroyed**: closing the last window emits `ExitRequested` *inside*
  the handling of `TaoWindowEvent::Destroyed`, once the window map has gone empty
  (tauri-runtime-wry-2.12.3 `src/lib.rs:4256-4262`), while the per-window
  listeners run *before* that match (`:4216-4235`), so the last window's handler
  always reads the flag false; macOS ⌘Q reaches `applicationWillTerminate` →
  `Event::LoopDestroyed` and becomes `RunEvent::Exit` alone (`:4131-4132`), with
  no `ExitRequested` and no per-window destroy; Windows File > Exit calls
  `PostQuitMessage(0)` and ends in tao's `loop_destroyed()`, again
  `RunEvent::Exit` alone; and `AppHandle::exit()`, which Linux's Exit item needs,
  emits `ExitRequested` but tears the windows down without calling their destroy
  handlers at all. **Only the first path emits a per-window destroy**, which is
  why the criterion is the window count and there is no flag — and
  **the count is "not empty", not "more than one"** — tauri has
  already removed the dying window from its map by the time the handler runs, so
  the naive test never drops anything. `RunEvent::Exit` then flushes the live set
  and calls `Store::save()` **synchronously**, because the store plugin ran its
  own exit save before this code gets the event and `autoSave` is a debounce the
  process exits ahead of. Between those, every change is **written through** at
  once, so a crash loses no more than `lastFolder` did.
  **The ordering constraint is where the session plugin is registered** — after
  the store, whose state it reads, and **before window-state**, whose
  `.window-state.json` its one-time migration rewrites: that plugin loads the
  whole file in its own setup and writes the cache back at exit, so a rewrite
  made later is silently overwritten, and plugin setups run in registration order
  and all of them before the app's own `setup`. That migration renames the `main`
  entry onto the first restored label — **which is how an install predating
  `"create": false` keeps the size and position it had**, the geometry being
  filed under a label no window can carry again — and **drops `main` even when it
  cannot move it**, since nothing can claim that label again and the plugin would otherwise
  write it back forever. The settings half of the same migration seeds a
  single-entry session from `lastFolder` / `lastFile` and then deletes them;
  `lastFiles` / `lastActive` are deliberately not read, because that pair was
  planned for tabs, which were never built, so no install carries them.
  **The restore is capped at 8 windows**, dropped from the least-recently-focused
  end, because a restored window is a WebView carrying its own Shiki WASM
  highlighter and its own mermaid instance. A window that was showing **no
  folder** is restored rather than dropped (the window count stays honest, and an
  empty window is what a first launch shows anyway); a window whose folder has
  since gone comes back empty rather than being dropped, so the reader can see
  which one lost it. **An unattended build registers no session at all** and every
  entry point is a no-op there, so a measurement run leaves the reader's settings
  where it found them.
- **The initial location is taken exactly once, and a WebView reload is not a new
  window.** `open_window` deposits `{ folder, file }` under the label and the
  created window removes it at mount, so **after a devtools reload the window
  comes back empty rather than reopening its location.** That is the price of
  keeping paths out of the URL: the rejected alternative
  (`index.html?folder=<encoded>`) survives a reload but puts arbitrary filesystem
  paths through URL encoding and leaves them in the address the WebView loaded.
  The mechanism is settled — TASK-12's vocabulary is written in terms of it.
- **A new window is offset off its spawner by comparing positions, not by asking
  whether the slot has remembered geometry — that question cannot be asked and
  stops being true almost immediately.** tauri-plugin-window-state keeps
  `WindowState` and `WindowStateCache` private (`src/lib.rs:91`, `:124`), inserts a
  default state for every label it sees at window-ready (`:463-471`) and writes the
  whole cache at `RunEvent::Exit` (`:527-530`) — so a slot used once has an entry
  forever after, and a check on it would offset only on a slot's first ever use.
  `offset_when_stacked_on` therefore compares the created window's outer position
  with the spawner's and moves it only when the two are equal. **What makes that
  read a restored position is ordering, not thread affinity**: the plugin restores
  from `on_window_ready`, which tauri dispatches through `Window::run_on_main_thread`
  (tauri-2.12.5 `src/manager/window.rs:120-125`), the same queue the comparison is
  posted to and posted to first — inline for both when the caller is already on the
  main thread, FIFO through the event proxy when it is not
  (tauri-runtime-wry-2.12.3 `src/lib.rs:264-273`). **It applies only where no label
  was supplied**, that is to the interactive paths: the restore path has no spawner,
  and windows the user deliberately stacked must come back stacked. **Do not
  collapse labels with the plugin's `map_label`** (`src/lib.rs:397`) — it gives
  every window one shared geometry, which is exactly what a restored set must not
  have.
- **A location the OS hands over arrives by three routes, and none of them is
  the picker** (TASK-38, decision-16): a command-line argument (a CLI invocation
  everywhere, and the route a Windows or Linux association takes),
  `RunEvent::Opened` (macOS only — Finder, Open With, `open -a`), and a drop onto
  a window. **Each one ends in `openLocation`**, as a created window's initial
  location or as an item a live window takes from its queue, so the media grant
  and the watch come with it — a fourth path would open a window that renders no
  images and notices no edits. **A second launch is forwarded, not run**:
  tauri-plugin-single-instance hands its argv to the running process and exits,
  and it is registered **first** because every plugin set up before it would
  have run in the doomed process — the session plugin's setup writes
  settings.json and the window-state file. It exits through
  `cleanup_before_exit` and `process::exit`, which run no plugin's exit hook.
  This also closes what two launches from the Start menu used to do: two
  processes each calling their first window `w1`, colliding in the restored
  session and the window-state file. **Linux without a DBus session bus still
  gets the old behaviour**, since the plugin finds nothing to forward to.
  **Arrivals are held until the restored windows exist** — the forwarded
  callback runs in the plugin's setup, before `setup`, and a cold launch's
  `Opened` is not ordered against `applicationDidFinishLaunching` by anything
  this code controls; routed early, an item creates a window under the lowest
  free label and the restore then fails to build that label. **Routing is
  spawned, never inline**: on Windows the callback runs inside `WM_COPYDATA`, a
  window procedure, which is the deadlock `create_window` warns about. **The
  window chosen is claimed as it is chosen** (`claim_window_for_handover`), not
  when its frontend reports: until then an empty window still reads as empty, so
  a second arrival would take it too, and a second file in the same folder would
  open a duplicate window. **The claim sits beside the session's rows, not in
  them**, because the window reports "no folder" when its restore settles,
  before it takes the item, and that report would erase a claim written into its
  row; a report of no folder leaves a claim alone and any folder settles it. **A drop is
  held until the window's own restore has settled**, for the reason the queue
  is taken only then.
  **Arguments are folded lexically, not canonicalized**, so "a window already
  shows this folder" stays the exact string match `session.rs` uses. **What is
  registered with the OS differs per platform on purpose**: macOS claims
  markdown and mermaid at `LSHandlerRank` Alternate (`tauri.macos.conf.json`),
  Linux claims `text/markdown` through a `.desktop` template carrying `%F`
  (`tauri.linux.conf.json`, `linux/mallow.desktop` — tauri's stock template has
  no field code), and **Windows registers nothing**, because tauri's NSIS and MSI
  registrations both write the extension's default ProgID — taking the default
  is the only kind it has. **"Candidate, never the default" describes what is
  written, not what every desktop does with it**: on Ubuntu 24.04 with no default
  chosen for `.md`, installing the deb made mallow the default (measured
  2026-10-02), and `.desktop` has no candidate-only rank to ask for — decision-16's
  addendum keeps the registration and README warns the reader. The macOS
  equivalent, a Mac where nothing else claims the type, is unmeasured.
  **`tauri-plugin-single-instance` moves with tauri's minor**, pinned `~2.5`
  beside tauri `~2.12` like every other tauri crate (see the Dependabot paragraph
  under "Verifying changes"). None of the routes is reachable under `pnpm tauri
  dev` except a drop and the forwarded argv; `Opened` and the registrations need
  a bundled app.
- **The `mallow` command is a different thing on each platform, and each shape
  answers one constraint** (TASK-62). **macOS**: the app menu's Install 'mallow'
  Command… writes a script to `/usr/local/bin/mallow` that `exec`s
  `…/mallow.app/Contents/MacOS/mallow` by its absolute path. **Not a symlink**:
  tauri-utils' `StartingBinary` makes `current_exe()` an error on macOS when the
  executable path has a symlink anywhere in it (tauri-utils 2.10
  `src/platform/starting_binary.rs`), and the resource directory and the updater
  hang off that. **Not `open -a mallow --args`**: the app LaunchServices starts
  runs in `/`, so `mallow .` would open the root, and `--args` reaches a mallow
  already running not at all. `/usr/local/bin` because `/etc/paths` lists it on
  every Mac. The script names where mallow.app was at install, so moving the app
  breaks it until it is installed again, and an install from a disk image or a
  translocated copy is refused for that reason. **Windows**: `bin\mallow.cmd`,
  one level below `mallow.exe` and alone in its folder, is what goes on `PATH` —
  the install folder itself would put `uninstall.exe` there too, which is the
  shape VS Code takes for the same reason. The NSIS installer installs per user
  and adds it to the user's `PATH` through `windows/hooks.nsh` and
  `windows/cli-path.ps1` (PowerShell because NSIS strings stop at a fixed length
  and a long `PATH` would be written back truncated; the edit keeps the value
  unexpanded and its registry kind); the MSI installs per machine and adds it to
  the system `PATH` through `windows/cli-path.wxs`. An update reruns the install,
  so adding is idempotent and the uninstaller an update runs leaves the entry.
  **The entry is removed after the uninstall, not before it**: tauri runs
  `NSIS_HOOK_PREUNINSTALL` ahead of its check for a running mallow, whose Cancel
  aborts the uninstall, so removing it there would leave mallow installed without
  its command. The pre-uninstall hook only keeps the script aside in
  `$PLUGINSDIR`, since the resources are gone by the post-uninstall hook.
  `mallow.cmd` starts the binary with `start` so the prompt returns, except for
  `--help` / `--version`, which it runs in place so the batch waits and the text
  lands before the prompt; the binary attaches to the parent console to print
  them, since a GUI-subsystem process starts with none. The batch file is kept
  CRLF by `.gitattributes`. **Linux**: tauri-bundler installs the deb and rpm
  binary at `/usr/bin/mallow`, so nothing is added; an AppImage is left to the
  reader, and `cli.rs` restarts the AppImage rather than the binary mounted
  inside it, which the AppImage runtime unmounts when its child exits.
  **Returning at once is a restart, not a fork**: in a release build with stdout
  on a terminal, `cli.rs` starts the same binary again in a new process group
  with stdio on `/dev/null` and exits. The child keeps the working directory,
  which is the whole of what makes a relative path and `.` the terminal's; a
  forwarded launch carries the caller's directory too (tauri-plugin-single-instance
  2.5 sends `current_dir()` on all three platforms). **A debug build never
  detaches**, because `pnpm tauri dev` would lose the app it watches — so
  checking the return needs a release build. **Measured 2026-11-14** (TASK-62's
  notes): macOS on a locally built bundle, through a script with the text the
  menu writes; Windows with the NSIS installer from PowerShell 7.6, where the
  user `PATH` gained the entry and kept its `REG_EXPAND_SZ` kind and an
  unexpanded `%USERPROFILE%` entry; Linux with the deb on Ubuntu 24.04.
  **Unmeasured**: the MSI, `cmd.exe`, a cancelled and a completed uninstall, a
  reinstall over itself, the AppImage restart, the rpm, and the macOS menu item
  itself.
- **Closing the last window exits the app, on every platform including macOS.**
  The platform convention there is to stay alive with only the menu bar, and that
  is declined rather than overlooked: a menu-bar-only state needs New Window to
  work with no window focused, which complicates TASK-12.4's menu-event routing.
- Custom Rust commands and core events are NOT gated by capabilities; only
  plugin/core APIs are (see `src-tauri/capabilities/default.json`).

## Verifying changes

- Frontend: `pnpm lint` (Biome), `pnpm build` (tsc + vite) and `pnpm test`
  (Vitest). Unit tests live next to the code as `src/**/*.test.ts` and cover the
  pure-logic modules (`markdown` — incl. the untrusted-input security boundary —
  `config-parse`, `frontmatter`, `title`, `path`, `delimited`, `xml-tree`,
  `heading` (the coordinate conversion only — `findHeading` needs DOM globals),
  `chord` (accelerator matching, the app-wide handler, and the click modifier the
  in-app Open Recent list reads — all three take the platform
  as an argument so none needs `navigator`), `window-init` (what a
  window opens in each of the three creation states), `handover` (what each
  handed answer becomes, and which dropped item is opened),
  `markdown-preview` (the gate, and that it notifies only on a change — one
  invocation reaches Rust per notification), `pdf-target` (a replaced target's
  release, a slide's paper, WebKit's print layout width, and that the screen is
  put back whatever the write did), `link-status` (each kind of href,
  the inert `#…` on a slide, a web link inert where nothing opens it, a slide's
  media link, and the pointer winning over the focus), `slide-media` (which
  links open over the slide, an `asset:` URL the deck wrote never among them,
  and the mark read back),
  `file-status` (the size and date formats, the line count matching the source
  view, and that a late answer for a file no longer shown is dropped),
  `char-count` (what counts as one character, line breaks left out, and the
  slices yielding and stopping),
  `find` (the folding — full and
  half width, case, a voiced mark, kana kept apart — the offsets mapped back,
  matching across nodes and not across blocks, the limit and the wrap),
  `find-target` (that a replaced target's release does not clear the new one),
  `find-chord` (the three chords per platform, consumed where there is no find),
  `print`,
  `pdf-export`, `new-window`, `close-window` and `explorer-toggle` (each chord's key, gate and what the handler does
  with the event — including that a deck shown as slides opens `Export as PDF…`
  and not `Print…`, and that New Window has no gate to close), `settings-sync` (the
  ordering, what a commit sends Rust, and that a window applies its own change
  again when Rust raised the stamp — the listener and the emit are Tauri's),
  `outline-pref`, `prose-measure` and `source-wrap`
  (each one's cache and notification, and the stored value read back),
  `color-choice` (each pre-split value read
  onto the two axes, and the side a one-sided family draws), `update-flow` (the
  update check's rules per trigger, a manual press promoting a launch check, and
  a failed relaunch reported as installed), `menu-nav`, `context-menu`, `segmented-nav`, `tree-nav`,
  `tree-arrange` (each order, the absent creation time's place, and what the
  filter keeps of read, unread and open folders),
  `explorer-width`, `visit-history`, `history-nav`, `slide-highlight` (a drag told
  from a click, its own click never reaching the slide, and each side of the
  frame), `slide-themes` (the
  default-theme fallback), `slide-theme-css` (`@theme` and `@size`, the reserved
  and conflicting names, the walk with `url()` against the theme's directory),
  `kinari` (what decision-19 §7 takes from the release, and the notice naming its
  version), `code-side` (the ground composited from translucent layers and the side
  its luminance gives), `shiki` (the languages a document's fences name, and the
  curated names resolved to grammar ids), `shiki-one-pass` (each character
  coloured as Shiki colours it, in both themes, across languages and an empty
  line; the transformer hooks; what is left to Shiki), and
  `custom-emoji` with the Tauri layer mocked). Run a Node environment, so no jsdom/GUI is needed. The
  markdown suite raises its timeout with one `vi.setConfig` at the top of the
  file — not a third argument per `it` (the formatter expands a three-argument
  call across lines) and not `vitest.config.ts` (a hung test in any other suite
  should still fail in 5s).
- **Mutation testing** (TASK-66): `pnpm mutation` runs `@mizchi/mutator` over
  the pure modules in `src/lib`, and asks whether a test fails when the code under
  it changes — which line coverage cannot say. `mutator.config.ts` lists the
  modules it leaves out (the ones bound to the DOM or Tauri, which no test can
  reach), and `scripts/` is out because measure-paper runs its code in a child
  process mutator cannot see. **While on a branch, run `pnpm mutation --since
  main`**: it runs only the mutants inside the diff and reuses the cache in
  `.mutator/` (git-ignored), so it takes seconds where a cold run over `src/lib`
  took 9.5 minutes. A diff that touches only tests has no mutant in it, so after
  adding a test, re-run its module with `--include src/lib/<module>.ts` instead.
  A full run now and then shows where the tests stop short. **It needs Node 24 or
  later**, which is one reason it is **not in `check.yml`**: every CI workflow
  pins Node 22. The others are that a cold run is minutes long and grows with
  `src/lib`, and that a mutation score says where a test is missing rather than
  whether the code is right, so it is a signal for the next test and not a gate.
  A survivor no input can observe (an *equivalent* mutant) is recorded with
  `pnpm mutation accept <key> --reason "…"` in `mutator.accepted.json`, which is
  tracked; the keys are in `.mutator/report/mutation.json`. **A run narrowed with
  `--include` lists every accepted entry outside it as one whose mutant no longer
  exists, and asks for it to be removed** — those mutants were simply not in the
  run, so only a full run can say an entry is stale. **No module is marked
  `critical`**, the untrusted-input boundary included: a critical module fails
  the run on every undetected mutant, and those four modules (`markdown`,
  `html-doc`, `deck-css`, `slide-theme-css`) carried 339 at the first full run,
  so the gate would fail on every run that touches them until they are triaged —
  what holds that boundary is its named tests and the CSP.
- Backend: `cargo fmt --check`, `cargo check` and `cargo test` inside
  `src-tauri/`. The `commands` module has unit tests (a small self-cleaning
  temp-dir helper, no `tempfile` dep); `watch`'s registry, `window`'s label
  allocation and initial-location handover, `menu`'s id → action map, its
  recent-entry label (home abbreviation and the `&` Win32 would swallow) and the
  language a stored `menuLanguage` starts the menu in, `menu_text`'s label table
  (every label in each language on both wordings, and the mnemonic rule),
  `recent`'s prune rule, `open_recent`'s four answers (including that a window
  already showing the folder does not divert the replace branch, and that a list
  emptied under the reader is told apart from a folder deleted under them), and
  `session`'s live-set functions
  (reporting, focus order, the last-window rule, the cap, both halves of the
  migration, which window is showing a folder, which live window was focused
  last, and where a handed folder opens — including that the claim survives the
  window's empty report and is settled by a folder), `handover`'s argument resolution and classification (a file opening its
  folder, the three refusals, and the wire shape the frontend switches on),
  `cli`'s argv reading (help and version by each spelling, and an AppImage
  restarted rather than its mounted binary), `path_command`'s script, marker and
  refusal of an unsettled location, and
  `settings`'s raise rule
  (that a stamp at or below the mark is put past it, and that a change made after
  a settings read outranks it whichever key either touched) are covered without a GUI — the
  last three because they take what
  they need as arguments rather than asking the app for it. **`unattended.rs`'s tests are
  `cfg(unattended)`**, so a plain `cargo test` never compiles them — the paper job
  runs `MALLOW_UNATTENDED=1 cargo test`, and that is the only place they run.
- **The paper** (TASK-30): `MALLOW_UNATTENDED=1 pnpm tauri build --debug
  --no-bundle --no-sign` produces a binary that opens one document and writes its
  PDF with nobody at the keyboard —
  `./src-tauri/target/debug/mallow --document scripts/paper/print-pagebreaks.md
  --out paper.pdf --theme light` — and
  `node scripts/paper/measure-paper.mjs paper.pdf --os macos --theme light` says
  whether that paper is right. **A deck has a paper of its own** (TASK-77):
  `--document scripts/paper/print-slides.md --view slides` writes it from its
  Slides view, and `measure-paper.mjs <pdf> --deck` checks one page per slide, in
  order, each 960×540pt, with no app shell. **It answers only what a number can settle**: the
  last section is there, the right-hand column of its nine-column table is there
  and no word ends past the page's edge (TASK-36), no shell string reached the
  page, the type is within 5%
  of **its own environment's** baseline in `scripts/paper/baseline.json`, the file
  is not a runaway, and on Windows WebView2 added no header or footer. **The type
  size is read horizontally, as the median width per character of the words made
  wholly of CJK characters** (TASK-48): a CJK glyph advances by one em in every
  Japanese font, so the number is the font size itself. **It used to be the median
  word-box height on page 2, and that read the PDF writer rather than the type** —
  WebView2 156 / Skia m156 shrank the Windows boxes from 15.45 to 13.22 while all
  1,113 words kept their x positions and widths, and the check went red for a
  paper that had not changed. A real scale change moves both readings alike:
  task-27's scaled macOS paper measured 0.916 of the accepted one by either.
  **The baseline is keyed by environment rather than by platform, and that is
  measured rather than tidy**: under the word height this machine's macOS paper
  measured 18.56 where the CI runner's measured 21.00, and against the wrong one
  of those the 0.847 shrink this task chased came out 4.2% off — inside the
  tolerance. The CJK advance narrows that gap (this machine and the macOS and
  Linux runners all read 12.81) without closing it — the Windows runner reads
  12.00 for the same CSS — so the key stays. A key with no entry
  is recorded and never failed, because the first paper is what a baseline is made
  from and a person has to call it right first — **and it says so loudly**, since a
  permanent skip is a check that never runs. `baseline.json`'s `_required` list is
  what ends that state: a key on it with no entry fails instead of skipping, and a
  key goes on it at the same time as its number. **All three runners are on it**,
  retaken under the CJK advance from run 41727437237, and the Linux runner's
  again from run 43305943952, once TASK-31 had moved its text from GTK's default
  18pt to the 16mm every other paper starts at.
  **Windows builds the unattended tests without running them**: the test
  executable exits with `0xc0000139` (STATUS_ENTRYPOINT_NOT_FOUND) from
  `target/debug/deps`, where the WebView2 loader beside the app is not. The
  compile is what matters most there — both defects this job has caught in that
  arm were compile errors — and the tests are platform-independent, so the other
  two runners execute them. Page count and paper
  size are recorded, not judged — a runner's Japanese fonts paginate differently.
  Whether the type reads comfortably, and how a table that straddles a break
  actually looks, stay with whoever opens the PDF. **Requires poppler's**
  `pdfinfo` and `pdftotext`, and it checks: the Windows runner carries Xpdf's
  `pdftotext`, which has no `-bbox`, so the first run there ended in a usage
  screen rather than a measurement. An instrument that cannot tell whose
  implementation it has reports the wrong thing confidently.
- End-to-end: `pnpm tauri dev` (GUI) or `pnpm tauri build`.
- CI (`.github/workflows/check.yml`) runs exactly this list on pull requests and
  on pushes to `main` — `biome ci`, `pnpm build`, `pnpm test`, `cargo fmt
  --check`, `cargo check`, `cargo test` — so what is documented here and what is
  enforced cannot drift apart. Add a check here and in that workflow together.
  Its third job, `paper`, runs the two paper commands above on macOS, Windows and
  Linux in both themes and keeps the PDFs as artifacts. **It is not on every pull
  request** — three OS Rust builds cost several times the other two jobs, so a
  `paper-paths` job diffs against the base and the matrix runs only when the
  paper's own inputs changed, or on `workflow_dispatch`. It is also **the only
  place `pdf.rs`'s Windows and macOS arms are compiled by CI at all**, the other
  Rust job being ubuntu.
- **Published advisories are checked by a second workflow, not by this list**
  (TASK-54). `.github/workflows/audit.yml` runs `pnpm audit --prod` and
  `cargo audit` (in `src-tauri/`) weekly, on `workflow_dispatch`, and on pull
  requests and pushes to `main` that change a lockfile, a manifest or one of the
  two accept lists. **It is kept out of `check.yml` on purpose**: an advisory is
  published independently of the code, so a gate there would turn every
  unrelated pull request red the day one appears. npm fails on any production
  advisory, whatever its severity; devDependencies are left out because none
  ship. Rust fails on vulnerabilities only — unmaintained and unsound advisories
  print as warnings. **An accepted advisory is an entry with its reason**, in
  `pnpm-workspace.yaml`'s `auditConfig.ignoreGhsas` (pnpm 11 reads no `pnpm`
  field in `package.json`) and in `src-tauri/.cargo/audit.toml`; nothing else is
  ignored, and an entry goes when its reason does. **Dependabot** is the other
  half: alerts and security updates are on in the repository settings, and
  `.github/dependabot.yml` asks for weekly version updates of npm, cargo and the
  Actions, minor and patch grouped per ecosystem. **An npm version reaches the
  lockfile only once it has been public for 7 days**: `minimumReleaseAge` in
  `pnpm-workspace.yaml` makes pnpm refuse a younger one, and CI's
  `--frozen-lockfile` install checks the lockfile against it, so a pull request
  carrying one fails rather than merging. It is set in the repository because a
  hold kept only in a local pnpm config let PR#167 pass CI and merge with 20
  younger entries, after which a local `pnpm install` — and every `pnpm` script,
  since pnpm 11 installs before running one — failed until they came of age.
  Dependabot's npm `cooldown` waits the same 7 days before proposing a version.
  Whether its own lockfile resolution keeps the hold for transitive dependencies
  is unmeasured; where it does not, its pull request fails CI instead. **Security
  updates skip the cooldown but not the hold**: one younger than 7 days needs an
  entry in `minimumReleaseAgeExclude` with its reason, removed once the version
  is older than the hold. cargo has no such hold. **A tauri minor is moved by a
  task, never by Dependabot** (TASK-55). tauri-cli refuses to build when `tauri`
  and `@tauri-apps/api`, or a `tauri-plugin-*` crate and its
  `@tauri-apps/plugin-*` package, differ in major or minor (`info/plugins.rs` in
  tauri-cli 2.12.4), and Dependabot cannot change npm and cargo in one pull
  request, so every tauri minor arrives as two halves that each fail the paper
  build on all three platforms — PR#104 and PR#107 did exactly that at 2.12. The
  hold therefore has two halves of its own. **The manifests pin with `~`**:
  `tauri`, `tauri-build` and every `tauri-plugin-*` in `Cargo.toml`, and
  `@tauri-apps/api`, `@tauri-apps/cli` and every `@tauri-apps/plugin-*` in
  `package.json`, each to the minor it is on, so neither lockfile can resolve a
  different minor on its own — a transitive `tauri-plugin-fs` declaring tauri
  `^2.12` is what moved tauri past the per-crate ignore list this replaced.
  **`dependabot.yml` ignores minor and major updates of `tauri*` and
  `@tauri-apps/*`**, because left alone Dependabot rewrites a `~` requirement to
  take the new minor. Patch releases still arrive. **The platform crates
  mallow's own arms call into are held the same way, at their major**:
  `webview2-com`, `windows-core`, `windows-sys`, the `objc2*` crates, `block2`,
  `gtk` and `webkit2gtk` hand mallow wry's own objects or types, so one moved
  alone makes them a different type and that arm stops compiling — PR#115 offered
  windows-core 0.100 against wry's 0.62. They move with a tauri upgrade, to the
  line the new wry uses. A plugin's npm package may sit
  a patch behind its crate — a release-age gate such as pnpm's
  `minimumReleaseAge` can hold the npm half back where cargo has none — which
  costs nothing, since tauri-cli compares the minor only.
  Moving to the next minor is a task that edits both manifests, both lockfiles,
  these two rules and the tauri source citations in this file, which name the
  releases they were read against. `tauri-apps/tauri-action` is
  ignored for the reason it is pinned (see "Signed self-update"). **cargo audit
  sees only RustSec, so the two halves do not overlap exactly**: a Rust advisory
  that exists only in GitHub's database reaches the owner as a Dependabot alert
  and never fails this workflow — two zip advisories, one critical, arrived that
  way the day alerts were switched on. An alert for something accepted here is
  dismissed as tolerable risk with the same reason, so the two records agree.
  **Two ways the
  weekly run can go quiet**: GitHub mails a scheduled run's failure only to whoever
  last edited its `cron`, and disables scheduled workflows in a public repository
  after 60 days without activity.

## Releasing (macOS signing)

To ship a macOS build that launches without a Gatekeeper warning it must be
signed with a **Developer ID Application** certificate and **notarized** by
Apple (for distribution outside the App Store). Tauri does both automatically
when the right environment variables are present:

1. **Prerequisites** — Xcode Command Line Tools (`xcode-select --install`) and a
   "Developer ID Application" cert + private key in your login keychain (check
   with `security find-identity -v -p codesigning`). An "Apple Development" or
   "Apple Distribution" cert will *not* notarize. Notarization also needs an
   app-specific password (appleid.apple.com → Sign-In and Security).
2. **Configure** — copy `.env.signing.example` to `.env.signing` (git-ignored)
   and fill in `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`,
   `APPLE_TEAM_ID`. Credentials stay local; nothing account-specific is
   committed. The same file carries the two updater-signing variables as well
   (see "Signed self-update" below) — not because they are macOS credentials but
   because `macos-sign-build.sh` is the one script that exports this file, so a
   contributor bundling on Windows or Linux exports them by hand.
3. **Build** — `./scripts/macos-sign-build.sh` (wraps `pnpm tauri build`). Tauri
   signs with hardened runtime (`bundle.macOS.hardenedRuntime` defaults to
   `true`), notarizes, and staples the ticket. First notarization can take a few
   minutes. **Tauri notarizes the `.app` but not the `.dmg` that wraps it** (an
   un-notarized DMG is rejected by Gatekeeper on open), so the script notarizes +
   staples each produced `.dmg` afterwards.
4. **Verify** — the built `.app` / `.dmg` under
   `src-tauri/target/release/bundle/`:
   - `codesign -dv --verbose=4 <app>` → `Authority=Developer ID Application`,
     `flags=…(runtime)`.
   - `spctl -a -vvv -t install <app>` → `source=Notarized Developer ID`.
   - `spctl -a -t open --context context:primary-signature -vvv <dmg>` →
     `accepted / source=Notarized Developer ID` (this is what checks the DMG).
   - `xcrun stapler validate <app-or-dmg>` → `The validate action worked!`.

No custom entitlements file is needed for the default build; if a notarized
build ever fails to launch under hardened runtime, add one via
`bundle.macOS.entitlements`.

### Cross-platform release via GitHub Actions

`.github/workflows/release.yml` builds macOS (one universal `.dmg` covering
Apple Silicon and Intel), Windows (x86_64 only), and Linux on **both x86_64 and
arm64** (deb, rpm and AppImage for each), and attaches them to a **draft**
GitHub release (review, then publish by hand). It triggers on a pushed `v*` tag,
or manually from the Actions tab with a tag input. It uses
`tauri-apps/tauri-action`; the macOS `.dmg` is notarized + stapled in a
follow-up step (same gap the local script closes) and the asset is replaced via
`gh release upload --clobber`. Each bundle is accompanied by an updater
artifact and its `.sig`, plus one `latest.json` for the whole release — see
"Signed self-update" below, since how that file is produced is where this
workflow is easiest to break. Both Linux jobs run on `ubuntu-24.04` images, so
the Linux bundles need glibc 2.39 — the matrix comment in the workflow is the
source of truth for why that floor was taken over Ubuntu 22's 2.35. The
`ubuntu-24.04-arm` label only resolves on public repositories.

One-time setup — the macOS runner signs/notarizes only when these repo secrets
exist. `scripts/setup-ci-signing-secrets.sh path/to/DeveloperID.p12` registers
the six Apple ones from `.env.signing` + an exported `.p12` (no value is
printed). The two updater secrets below it are **not** registered by that
script and are set by hand: it takes a `.p12` as a required argument, so
rotating only the updater key would demand the whole certificate.

- `APPLE_CERTIFICATE` — base64 of a Developer ID Application `.p12` (Keychain
  Access → My Certificates → Export…).
- `APPLE_CERTIFICATE_PASSWORD` — that `.p12`'s export password.
- `APPLE_SIGNING_IDENTITY` — the certificate's common name, derived from the
  `.p12` (not copied from `.env.signing`: CI string-matches the imported cert's
  common name, so a SHA-1 hash — valid for local signing — would fail there).
- `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` — the same values as
  `.env.signing`.
- `TAURI_SIGNING_PRIVATE_KEY` — the minisign private key that signs updater
  artifacts (`gh secret set TAURI_SIGNING_PRIVATE_KEY < path/to/key`).
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` — its password. **Not optional**:
  tauri-cli substitutes an empty password when this is unset, so an unset value
  produces signatures no client accepts rather than an error.

Cutting a release: `pnpm release <patch|minor|major|X.Y.Z>`
(`scripts/release-version.mjs`). It bumps the version in **all four** places it
is declared — `package.json`, `src-tauri/tauri.conf.json`,
`src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` — then commits and creates the
`vX.Y.Z` tag; add `--push` to push both, or push by hand as it prints. It
refuses to run off the default branch, on a dirty tree, or when the tag already
exists. `--dry-run` shows what it would do. Bumping all four together is what
matters: **Tauri names the bundles after `tauri.conf.json`, not after the tag**,
so a tag pushed without the bump ships assets carrying the old version's name.
The `create-release` job re-checks tag ↔ manifest agreement and fails the
workflow before anything is built. Windows/Linux bundles are not code-signed (a separate matter from the updater signature on their artifacts).
The draft's notes are generated from the pull requests merged since the previous
tag, grouped by label per `.github/release.yml` (label PRs `feature` / `bug` /
`documentation` to sort them; everything else falls under "Other Changes").
A release that changes how updates reach users needs a sentence those generated
notes cannot produce, added by hand: v0.7.0 is the first release carrying an
updater, so anyone on an earlier version has a binary that cannot ask for one and
has to download once by hand before the channel reaches them at all.

**An unsigned Windows bundle costs a sentence in README, and the three
SmartScreen events it touches are not one event.** A browser receiving a release
asset is the *download-time* warning; launching the received installer is the
*run-time* warning; an in-app update running the installer is the *update-path*
warning. **Only the first is measured** (Edge, v0.7.0, 2026-08-25):
`Publisher: Unknown`, `Cancel` and `Delete` as the only visible buttons, and
`Keep anyway` inside the dropdown on `Delete` — which is why README names that
dropdown rather than saying a warning appears and can be dismissed. A reader who
only sees `Cancel` and `Delete` concludes the file cannot be had, and one did.
The other two events are unmeasured, as are the `.msi`, browsers other than
Edge, and whether code signing removes any of them — SmartScreen judges on
reputation, so **do not write that signing fixes this**; `Publisher: Unknown` is
the display of an unsigned bundle, which is not the same as being the warning's
sufficient condition.

### Signed self-update (the update channel)

`bundle.createUpdaterArtifacts` is on and `plugins.updater.pubkey` in
`tauri.conf.json` holds the minisign **public** key, so a release build produces
an updater artifact (`mallow.app.tar.gz` on macOS) and signs it. The endpoint is
`https://github.com/serendipitynz/mallow/releases/latest/download/latest.json`,
and GitHub resolves `latest` against **published, non-prerelease** releases only
— publishing the draft is what starts a rollout, and nothing about the update
path can be checked while it is still a draft.

**The private key has no recovery path.** A client trusts only the public key
compiled into it, so losing *or rotating* the private key strands every
installed copy; recovery is a manual reinstall by each user. It is not the
Developer ID certificate and must not be handled like one.

**Where the key is kept — two places and only two.** The repository secrets,
which is what CI signs with, and a copy off this machine held by the maintainer,
which is the only backup. It is not in the repository, not in
`.env.signing.example` (whose two updater values are empty on purpose), and must
never be pasted into a transcript, an issue or a PR. Since there is nothing to
reissue it from, this is a backup problem rather than an incident-response one:
the recovery from a lost key is asking every user to reinstall by hand.

Committing the public key changes what a build *without* the private key does,
and the three failure modes do not fail alike:

- **No `TAURI_SIGNING_PRIVATE_KEY`** — the build stops.
- **Key set, password unset, outside CI** — tauri-cli blocks on an interactive
  prompt, which would hang the non-interactive `scripts/macos-sign-build.sh`.
- **A private key that does not match the committed public key** — one warning
  line and the build *succeeds*, shipping signatures every client rejects at
  runtime. This is why `.env.signing.example` leaves both values **empty**: a
  copied file then fails on the first mode instead of quietly on the third.

`tauri build --no-sign` keeps a contributor without the key from being locked out
of local bundling — it logs `Updater signing is skipped due to --no-sign flag`
and produces the `.app.tar.gz` with no `.sig`. It skips **code signing at the
same time**, so it is a contributor's escape hatch and not a release path.

**Committing the public key made `.env.signing` part of local bundling**, not
only of signed releases: a plain build with no private key in the environment
stops. `scripts/macos-sign-build.sh` is the only thing that exports that file, so
invoking `tauri build` directly needs it sourced by hand — `set -a; . ./.env.signing;
set +a`, then `unset` the `APPLE_*` values to skip notarization — and a contributor
bundling on Windows or Linux exports the two updater variables themselves. Missing
this reads as "no private key" rather than as an unexported file.

**decision-11 is the contract for `latest.json`**, and all three things it
settles fail without failing the build. The build matrix carries
`max-parallel: 1`, because every job read-modify-writes that one asset with no
lock — run in parallel, a lost update ships a release missing a platform while
the release page looks complete. `tagName` is passed alongside `releaseId` so
the download urls are pinned to their own tag; without it they resolve to
whatever is newest at download time, and the first later release without updater
bundles turns every older client's url into a 404. And a `finalize-updater-json`
job strips the bare `linux-x86_64` / `linux-aarch64` keys, which are the
fallback a Linux install with no entry of its own would follow — that fallback
is the AppImage, so a deb install would overwrite itself with AppImage bytes.
That job also fails when one of the expected platforms or any signature is
missing, so a lost update is a red job rather than a silently incomplete
release. **Both Linux architectures are in that expected set**, because the
arm64 job is a fourth writer and the bare key just deleted was its only
fallback. **So is rpm, as of v0.7.0** — decision-11 held it out until a real
release showed whether it appears, that release carried
`linux-x86_64-rpm` and `linux-aarch64-rpm`, and README now tells rpm users an
update reaches them, so an upstream change that stops signing `.rpm` has to turn
a release red rather than strand them. `tauri-action` is pinned to `action-v0.6.2` rather than floating on
`@v0` because the shape of `latest.json` comes from it; `action-v1.0.0` renames
inputs and Actions only *warns* about inputs it does not know, so a
half-migrated config would restore the lost update silently.

**The bundle-type marker is a binary patch that fails quietly.** tauri-bundler
rewrites a token in the main binary per bundle type before packaging, and that
token is the only reason a client resolves `os-arch-installer` rather than the
bare `os-arch` key. A failed patch is logged as a warning and the build
continues, and the resulting binary reports no bundle type at all — so **the
build log is the only place it shows**. macOS is the exception at both ends:
native bundles skip the patch by design, so the Developer ID signature is never
at risk, and an unpatched macOS binary still reports the app bundle type.

**`latest.json`'s `notes` is empty on an ordinary release, and it is filled only
for a release the reader has to act on** — one where deciding whether to take the
update needs the release explained, which is a security fix or a version after
which a platform restriction applies (2026-09-16). Every other release leaves it
empty and the update dialog shows no changelog; it is built to read without one,
and `UpdateDialog` omits the section entirely rather than rendering an empty one.

**Three different things are called notes here, and conflating them is what makes
the obvious fix wrong.** The draft's *generated release notes* are the PR list
`.github/release.yml` groups by label — over twenty lines of markdown as of
v0.8.0. `latest.json`'s `notes` is one string the updater plugin hands to the
frontend. The dialog prints that string in a `<pre>` as plain text, deliberately
not through the markdown pipeline. **So passing `releaseBody` unconditionally is
not the way to satisfy the policy above**: it would put those twenty-odd lines,
markup and all, into every update dialog, which is the opposite of filling the
field only where it says something the reader has to act on.

**What the policy needs is a way to fill the field for one release while every
other release leaves it empty, and `release.yml` has nothing of the kind** —
there is no `releaseBody` line in it at all, so the field is empty by
construction rather than by a switch that is currently off. Two shapes can carry
it, neither yet built: an optional `workflow_dispatch` input, which reaches only
the manually started runs and not the ordinary tag push; or editing `latest.json`
by hand before publishing the draft, which adds no mechanism but lives only in
whatever the release runbook says. **Either one is first exercised on the release
that needs it**, and that release is by definition one being cut in a hurry, so
the shape is worth choosing before then rather than during.

Whichever is taken also leans on the reading that `tauri-action` creates or edits
a release only when `tagName` is set and `releaseId` is not — the same reading
that keeps the hand-published draft's generated notes intact.

## Known follow-ups

- Config-tree expansion state is not preserved across a live reload, nor across
  a return by back / forward or the tree (TASK-44), and the XML tree's is in the
  same state. A return lands on a scroll ratio of a tree laid out at its default
  expansion, so a place inside a branch the reader opened is not recovered.
- Math (KaTeX) is intentionally not implemented.
- **The in-app Recent Folders list does not follow another window, and it is the
  one thing a window shows that does not.** `recentFolders` is outside
  `WritableKey`, so `settings:change` never carries it — this is a key the
  propagation was never given rather than an exception inside it. `App` re-reads
  the list when this window has no folder and again when its folder goes away, so
  a window sitting in the empty state keeps the list it built until then. The
  native Open Recent submenu is not affected: `record_recent` refreshes it, and
  that submenu is app-wide. Every preference a window *writes* does propagate
  (TASK-12.8, TASK-33), so this is the only per-setting limitation to state.
