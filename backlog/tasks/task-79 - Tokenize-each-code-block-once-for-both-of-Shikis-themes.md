---
id: TASK-79
title: Tokenize each code block once for both of Shiki's themes
status: To Do
assignee: []
created_date: '2026-12-06T00:41:51Z'
labels:
  - feature
dependencies: []
priority: low
ordinal: 100000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
mallow highlights code with two themes, github-light inlined and github-dark emitted as `--shiki-dark` (`lib/shiki`), and Shiki produces that output by tokenizing each block once per theme. TASK-74 measured it in Node (V8) on doc-3's Large document, 378 blocks: **1,038 ms with both themes against 532 ms with one**, and 455 ms tokenizing alone. In the built app (WebKit) highlighting took about 1,070 ms of Large's render and 350 ms of Medium's, so the second tokenization is roughly half of that: about 530 ms on Large and 175 ms on Medium.

Find a way to produce both themes' colours from one tokenization, and decide it before building it, because the obvious options are not equal:
- a css-variables theme: one pass, but code is then coloured by that theme's token categories rather than by github-light / github-dark, which is a visible change to every code block;
- tokenizing once and giving each token the second theme's colour from its scopes (Shiki's `includeExplanation`), whose cost is unmeasured;
- something else Shiki offers by then.

The slides depend on both token sets: `lib/code-side` picks which one a slide's code block is drawn with from the ground it sits on (decision-19's amendment), so the light and dark colours both have to stay available per token. The source view and the markdown preview share `lib/shiki`.

The saving overlaps the one in TASK-78 (highlighting the blocks off screen later) rather than adding to it.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The approach is chosen, and any change to how code looks is agreed with the owner before it is made
- [ ] #2 Each code block's light and dark colours come from one tokenization, in the markdown preview, the source view and the slides (lib/code-side still finds both sets)
- [ ] #3 The change is measured with doc-2's procedure, five runs, against TASK-74's after numbers (complete: Medium 1,710 ms, Large 3,752 ms)
<!-- AC:END -->
