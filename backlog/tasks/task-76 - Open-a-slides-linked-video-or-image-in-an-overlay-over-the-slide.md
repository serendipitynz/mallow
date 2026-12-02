---
id: TASK-76
title: Open a slide's linked video or image in an overlay over the slide
status: To Do
assignee: []
created_date: '2026-12-02T22:51:51Z'
labels:
  - feature
dependencies:
  - TASK-51.2
references:
  - src/components/DeckView.tsx
  - src/lib/deck.ts
  - src/lib/link-status.ts
  - src/lib/markdown.ts
priority: medium
ordinal: 97000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A deck that links a thumbnail to a video or an image beside it — `[![PlayStation h:150](./logo.png)](./opening.mov)` — cannot show that file from a slide today. `DeckView`'s click handler opens `http(s)` in the OS browser and leaves every other destination inert, since a slide had nowhere in the app to go (decision-18). The owner wants to present such a deck and asked (2026-12-03) for the linked media to open where it is shown.

**Settled with the owner (2026-12-03):**
- **A video link plays in an overlay over the whole slide**, not in place of its thumbnail: a thumbnail can be small (`h:150`), and a video drawn at that size cannot be watched. The overlay starts the video playing and carries its controls.
- **An image link opens the same overlay with the image enlarged**, lightbox style.
- **Only a link whose destination is an image or a video file does this.** An image that is not a link keeps today's behaviour: a click on it advances the presentation. To enlarge one, the deck links the image to itself.

**What decides which links qualify:** the link's `href`, resolved against the deck's directory by the rule the deck's images already use (`localImageSrc`, decision-17 — a document-written `asset:` URL or `asset.localhost` host is refused, so mallow stays the only author of an `asset:` URL), and the file kind from `kindFromName` (`image` or `video`). `http(s)` keeps opening in the OS browser, and every other destination stays inert.

**Constraints:**
- The overlay belongs to the deck view, in the Slides layout and in a presentation alike. While it is open, Escape and a click outside the media close it and leave the presentation running; the slide keys do not move the slide; Space is the video's.
- The media loads through the asset protocol under the folder grant the deck's folder already has; `media-src` and `img-src` carry `asset:`. No iframe is involved, so the sandbox that stops a video in the rendered HTML view does not apply here.
- The status bar (TASK-68) describes these links by what a click now does, outside a presentation; a presentation still reports nothing to it.
- Which video formats play is the platform WebView's, as in `MediaView`.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A link on a slide whose href resolves, by the deck images' rule, to an image or video file in the deck's folder opens an overlay over the slide on click, in the Slides view and in a presentation
- [ ] #2 A video opens playing with its controls; an image is shown enlarged to fit the overlay
- [ ] #3 Escape and a click outside the media close the overlay without ending the presentation; while it is open the slide keys do not move the slide and Space is left to the video
- [ ] #4 An image that is not a link still advances the presentation on click; http(s) links still open in the OS browser and every other destination stays inert
- [ ] #5 A document-written asset: URL or asset.localhost host in a link is refused as it is for an image (decision-17)
- [ ] #6 Outside a presentation the status bar describes these links by what a click does; the qualifying rule and the new description are unit-tested
- [ ] #7 README, AGENTS.md, AGENTS.ja.md and decision-18 say what a slide's media link does
- [ ] #8 Checked on macOS, Windows and Linux
<!-- AC:END -->
