/** What `Export as PDF…` writes in this window: the paper the active view asks
 *  for, and what lays the view out for that paper first.
 *
 *  **One per window, set by the view that exports and by nothing else** — the
 *  shape `lib/find-target` has, for its reason: the chord's handler and the Rust
 *  menu read it, and neither is in the React tree. The markdown preview registers
 *  the markdown paper and a deck shown as slides registers its slide size
 *  (TASK-77); a view that registers nothing has no export, and that absence is the
 *  gate.
 *
 *  **Apart from `lib/markdown-preview` since TASK-77**, which still gates
 *  `Print…`: a deck exports and does not print, so the two entries stopped being
 *  one answer (decision-14's amendment). */
export interface PdfPaper {
  widthPt: number;
  heightPt: number;
  marginPt: number;
}

export interface PdfTarget {
  /** `null` is the markdown paper: A4 with `print.scss`'s `@page` margin. */
  paper: PdfPaper | null;
  /** Lays the view out for the paper and answers what puts the screen back.
   *  Called after the reader has chosen a destination and before the write. */
  prepare?: () => Promise<() => void>;
}

let current: PdfTarget | null = null;

type Listener = (target: PdfTarget | null) => void;

const listeners = new Set<Listener>();

function publish(next: PdfTarget | null): void {
  if (current === next) {
    return;
  }
  current = next;
  for (const listener of listeners) {
    listener(next);
  }
}

/** Register `target` and answer the release, which clears only its own target —
 *  `setFindTarget`'s rule, for the same effect ordering. */
export function setPdfTarget(target: PdfTarget): () => void {
  publish(target);
  return () => {
    if (current === target) {
      publish(null);
    }
  };
}

export function getPdfTarget(): PdfTarget | null {
  return current;
}

export function isPdfExportAvailable(): boolean {
  return current !== null;
}

/** Subscribe to the target, and answer the unsubscribe. The current value is not
 *  replayed, for the reason `onMarkdownPreviewChange` gives. */
export function onPdfTargetChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A CSS pixel is 1/96 in and a point 1/72 in. */
const POINTS_PER_CSS_PIXEL = 72 / 96;

/** The paper a slide of `width` × `height` CSS pixels is exported on: the slide's
 *  own size and no margin, which is what Marp's own PDF export writes. */
export function slidePaper(width: number, height: number): PdfPaper {
  return { widthPt: width * POINTS_PER_CSS_PIXEL, heightPt: height * POINTS_PER_CSS_PIXEL, marginPt: 0 };
}

/** WebCore's `printingMinimumShrinkFactor`. */
const WEBKIT_PRINT_SHRINK = 1.25;

/** How wide the print pipeline lays a slide-sized page out, in CSS pixels.
 *
 *  **WebKit does not lay a page out at the paper's width**: WebCore's print
 *  context starts at the paper's width in points ×1.25 and scales the result down
 *  to the paper. Measured 2026-12-04 on macOS, a 960pt page was laid out 1200px
 *  wide and drawn at 0.8. A slide has to be laid out at that width on screen too,
 *  before the write, because WebKit paints the HTML inside a slide's SVG at the
 *  slide's own size and the polyfill that corrects it measures the box it is in
 *  (`lib/slide-svg`): measured on a box of another width, the correction is wrong
 *  on the paper. Chromium (WebView2) lays the page out at its own width, 96 pixels
 *  to the inch, so the slide keeps its size there. */
export function printLayoutWidth(paper: PdfPaper, webkit: boolean): number {
  return webkit ? paper.widthPt * WEBKIT_PRINT_SHRINK : paper.widthPt / POINTS_PER_CSS_PIXEL;
}

/** Runs `write` for `target`: its `prepare` first, the screen put back whatever
 *  the write did. A `prepare` that fails writes nothing. */
export async function writeForTarget(target: PdfTarget, write: (paper: PdfPaper | null) => Promise<void>) {
  const restore = target.prepare ? await target.prepare() : undefined;
  try {
    await write(target.paper);
  } finally {
    restore?.();
  }
}
