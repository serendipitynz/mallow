---
id: TASK-81
title: Hide the menu bar while a deck is presented full-screen on Windows and Linux
status: To Do
assignee: []
created_date: '2026-12-24T22:38:32Z'
updated_date: '2026-12-24T22:38:32Z'
labels:
  - bug
dependencies:
  - TASK-51.2
references:
  - src/components/DeckView.tsx
  - src-tauri/src/menu.rs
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
<!-- AC:END -->
