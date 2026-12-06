---
id: TASK-78
title: Highlight the code blocks off screen after the article is shown
status: To Do
assignee: []
created_date: '2026-12-06T00:41:38Z'
labels:
  - feature
dependencies: []
priority: low
ordinal: 99000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-74 broke the render time of doc-3's documents down by phase (its Implementation Notes). On the ~1 MiB Large document (378 code blocks) Shiki's highlighting took about **1,070 ms** of the time between the text arriving and the article appearing, and Medium's 90 blocks about **350 ms**, all before anything of the article is shown. The highlighted HTML is also what makes the rest slow: 5.4 MB and 97,576 elements on Large, mostly Shiki's per-token spans, so the React commit (parsing that HTML) took about 630 ms and the layout about 290 ms.

Render the article with its code blocks unhighlighted first, then highlight the blocks off screen afterwards, so the first screen waits only for the blocks on it. Expected saving on when the article first appears: up to about 1,000 ms on Large and 300 ms on Medium, plus part of the commit and layout; the complete time moves by as much if the later highlighting changes nothing on screen.

What this has to keep, each of which a later write into the article touches:
- TASK-29's invariant that the article's HTML is written exactly when its enhancements re-run (AGENTS.md, the markdown view) — replacing a block's HTML after the effect is a write it does not cover today.
- Find (TASK-47): its matches are ranges over text nodes a replaced block takes away, and its MutationObserver re-runs on every swap.
- Print… and Export as PDF…, and the unattended export's render-settled signal: no unhighlighted block may reach the paper.
- The remembered scroll position and the outline's scroll spy: a block must keep its height when it is highlighted.

TASK-74 also measured that the two themes tokenize every block twice; that is its own task, and the two savings overlap rather than add.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A markdown document's code blocks outside the first screen are highlighted after the article is first shown, and every block ends highlighted
- [ ] #2 Find, Print…, Export as PDF… and the unattended export behave as before: no unhighlighted block reaches the paper, and find keeps working across a block being highlighted
- [ ] #3 The change is measured with doc-2's procedure, five runs, against TASK-74's after numbers (complete: Medium 1,710 ms, Large 3,752 ms)
<!-- AC:END -->
