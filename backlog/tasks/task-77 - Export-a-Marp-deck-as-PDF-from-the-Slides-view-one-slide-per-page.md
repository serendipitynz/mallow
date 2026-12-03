---
id: TASK-77
title: Export a Marp deck as PDF from the Slides view, one slide per page
status: To Do
assignee: []
created_date: '2026-12-03T04:54:13Z'
labels:
  - feature
dependencies:
  - TASK-51.2
  - TASK-30
references:
  - src/components/DeckView.tsx
  - src/lib/markdown-preview.ts
  - src/lib/pdf-export.ts
  - src/styles/print.scss
  - src-tauri/src/pdf.rs
  - src-tauri/src/menu.rs
priority: medium
ordinal: 98000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
`Export as PDF…` is off while a Marp deck is shown as Slides (TASK-51.2 AC #4): `DeckView` never sets the markdown-preview gate, and `print.scss` — the stylesheet the export depends on — is written for markdown prose (decision-14). TASK-51 left deck export out of scope until asked for. The owner asked for it on 2026-12-03: from the Slides view, write the deck as a PDF the way it looks as slides.

**What the paper should be (proposed, to confirm at the start):** one slide per page, the page the slide's own size (the deck's `size` — 16:9 or 4:3, or a theme's `@size`), no margin, the slide's theme colours and backgrounds kept. This is what Marp's own PDF export produces, so a deck exported here reads the same as one exported there.

**Why this is more than lifting the gate:**
- **The gate is shared.** `lib/markdown-preview` is one flag behind both `Print…` and `Export as PDF…`, and `report_markdown_preview` enables both menu items together on purpose (decision-14). Slides needs `Export as PDF…` without `Print…`, so the gate splits, and decision-14 gets an amendment saying why.
- **The paper is fixed in Rust.** `pdf.rs` sets A4 with 16mm margins on macOS (`NSPrintInfo`) and Linux (GTK page setup), copying `@page`'s value, because WebKit on macOS reads `@page` only after it has computed the page box and WebKitGTK does not read it on this route at all (TASK-31). A slide-sized page with no margin therefore has to be passed into `write_window_pdf` per export — on all three arms, Windows' `PrintToPdf` settings included — rather than written in CSS.
- **The print stylesheet does not apply.** `print.scss` releases the app's height chain and forces Standard Light for prose. Slides need their own print rules: the app shell hidden, each slide one page with a break after it, backgrounds printed (`print-color-adjust: exact`), the deck CSS and the slide theme left as they are. Marpit runs with `printable: false` (decision-18); whether its `printable` `@page` output helps or the page box comes from Rust alone is part of this task.
- **Which colour side a deck prints in** — the side drawn on screen, or always light as markdown paper is — needs a decision when a theme carries both (kinari's `light-dark()`).

**Out of scope:** `Print…` from Slides (it stays off; Linux refuses printing at all), presenter notes on paper, and exporting other views.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 While a deck is shown as Slides, Export as PDF… is enabled in the menu and by its chord, and Print… stays disabled
- [ ] #2 The exported PDF has one page per slide, in slide order, each page the slide's own size with no margin and nothing of the app shell on it
- [ ] #3 The slide theme's colours, backgrounds and the deck's own CSS appear on the paper as on screen; which colour side a two-sided theme prints in is decided and written down
- [ ] #4 The page size and margins reach write_window_pdf from the export rather than from print.scss's @page, and the markdown preview's paper is unchanged
- [ ] #5 decision-14 is amended for the split gate and the per-export paper; AGENTS.md, AGENTS.ja.md and README say what a deck's PDF export does
- [ ] #6 The paper job exports a sample deck and measure-paper checks the page count and page size
- [ ] #7 Checked on macOS, Windows and Linux
<!-- AC:END -->
