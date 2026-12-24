---
id: TASK-81
title: Hide the menu bar while a deck is presented full-screen on Windows and Linux
status: To Do
assignee: []
created_date: '2026-12-24T22:38:32Z'
updated_date: '2026-12-24T22:42:37Z'
labels:
  - bug
dependencies:
  - TASK-51.2
references:
  - src/components/DeckView.tsx
  - src-tauri/src/menu.rs
  - src/styles/slides.scss
priority: medium
ordinal: 102000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
On Windows and Linux, a deck presented full-screen keeps the native menu bar (File / Edit / View / Help) along the top edge of the screen. The audience sees the app's menu over the slides, and the slide is drawn in what is left.

**Observed on 2026-12-25, while checking TASK-80 on real builds:**
- Windows 11 on a 1920x1080 screen: the webview is 1920x1060 in a full-screen presentation, and the menu bar takes the rest.
- Ubuntu 24.04 (VMware): a screenshot of the full-screen presentation shows the same bar.
- TASK-80's branch changes neither `src-tauri` nor the full-screen code, so this predates it.

**What the code does today:** `usePresentationWindow` in `DeckView.tsx` calls the window's `setFullscreen` and nothing touches the menu. On these two platforms the menu bar belongs to the window. tauri 2.12.7 has `hide_menu` / `show_menu` / `is_menu_visible` per window in Rust; `@tauri-apps/api`'s window has no counterpart, so this needs a command of mallow's own.

**Scope:** a presentation in full screen. A presentation in the window, and a window made full-screen without presenting, keep the menu bar. macOS stays as it is.

**Also in this task: the focus ring around the slide.** After a click on the slide, the next key press draws the engine's focus ring around `.deck__stage`. The stage takes the focus from a click on purpose (`tabIndex={-1}`, so the slide keys stop going to the view switch), and the engine turns `:focus-visible` on for the focused element at the next key press. No key acts on the stage itself, so the ring tells the reader nothing. This also predates TASK-80.
- Windows 11 (WebView2): seen on a real build on 2026-12-25, while checking TASK-80.
- macOS (WKWebView, 26.7): measured on 2026-12-25 on a page with the same structure, with a click and key events sent to it. The ring is drawn outside the stage's box, so it shows where there is room around the slide, as in the Slides view, and falls outside the window in a presentation, where the stage fills it. Not looked at in mallow itself.
- Linux: not checked.

**To settle at the start:**
- whether the menu's accelerators still work while the bar is hidden, on each platform, and whether any that stops has to be handled by the page during a presentation;
- in which order the bar and the full-screen state change, so neither the start nor the end shows a slide laid out twice.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 On Windows and Linux, a full-screen presentation shows no menu bar and the presentation covers the whole screen
- [ ] #2 The menu bar is back after every way a full-screen presentation ends: Escape, `F` to the window, a modal opening, and the view or the file going away
- [ ] #3 With two windows open, only the presenting window's menu bar is hidden
- [ ] #4 A presentation in the window, a window full-screen without presenting, and macOS behave as before
- [ ] #5 Checked on Windows and Linux in a real build
- [ ] #6 After a click on the slide, pressing a key draws no focus ring around the slide, in the Slides view and in a presentation, and the slide keys still work after that click
- [ ] #7 A link on a slide and the previous / next buttons keep their focus ring when reached with Tab
<!-- AC:END -->
