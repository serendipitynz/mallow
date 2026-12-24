---
id: TASK-80
title: Highlight a dragged rectangle of the slide while presenting
status: To Do
assignee: []
created_date: '2026-12-24T21:14:18Z'
labels:
  - feature
dependencies:
  - TASK-51.2
references:
  - src/components/DeckView.tsx
  - src/components/LaserPointer.tsx
  - src/styles/slides.scss
priority: medium
ordinal: 101000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
While presenting a deck, full-screen or in the window, the presenter can press the mouse button and drag a rectangle over the slide to draw the audience's attention to that part. The rectangle keeps the slide as it is inside an orange frame with rounded corners, and everything outside it is dimmed. A click outside the frame fades the dimming and the frame out, and the slide is back as it was.

The owner asked for this on 2026-12-25 with a mock-up: a deck presented in the window, its title slide dimmed to a grey, and the word "kinari" at full brightness inside a thick orange frame.

**Scope:** a presentation in either place (`PresentPlace`). The Slides view outside a presentation keeps today's behaviour, where a drag selects text.

**What it has to fit with, read from the code (2026-12-25):**
- A click on the slide advances the presentation (`SlideStage`'s `onClick` in `DeckView`), and a browser fires `click` after a drag too, when the press and the release share an ancestor. So neither the release that ends a drag nor the click that clears the highlight may advance the slide, and a press that barely moves has to stay an ordinary click.
- A drag over a slide starts the engine's text selection, or a native drag on a link or an image. Neither may start while a rectangle is being dragged.
- The laser pointer (TASK-51.3) is drawn over the window with `pointer-events: none`, so a drag reaches the slide with the laser on, and the red dot and its trail have to stay above the dimming. The slide media overlay (TASK-76) takes its own clicks, and a drag on it draws nothing.
- As with the laser pointer, the highlight is drawn by the app from `<body>` and writes nothing into the slide's DOM.

**To settle at the start:**
- how far the pointer has to move before a press counts as a drag;
- what a click inside the frame does, and whether a new drag while a highlight is up replaces it;
- whether Escape clears a highlight before it ends the presentation;
- the dimming's strength and the frame's colour and width against light and dark slides, and how long the fade takes (and what it does under `prefers-reduced-motion`);
- whether the rectangle follows the slide when the window is resized or `F` moves the presentation, or is cleared.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 During a presentation, full-screen and in the window, dragging with the primary button draws a rectangle over the slide; what is inside keeps its look within a frame and what is outside is dimmed
- [ ] #2 A click outside the frame fades the highlight out and does not advance the slide
- [ ] #3 The release that ends a drag does not advance the slide, and a click without a drag still advances it or opens the link under it as before
- [ ] #4 Dragging selects no text and starts no native drag of a link or an image
- [ ] #5 Moving to another slide and ending the presentation both remove the highlight
- [ ] #6 Drawing and clearing the highlight neither re-renders nor mutates the slide's DOM, and the laser pointer stays visible above it
- [ ] #7 The frame and the dimming can be told apart from the slide on both light and dark slides
- [ ] #8 The presentation's opening hint names the gesture in ja and en, and README, README.ja, AGENTS.md and AGENTS.ja.md describe it
- [ ] #9 Checked on macOS, Windows and Linux
<!-- AC:END -->
