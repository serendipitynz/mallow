import { useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { markCodeSides } from '../lib/code-side';
import { renderMermaid } from '../lib/mermaid';
import { printLayoutWidth, slidePaper } from '../lib/pdf-target';
import { applySvgFixes } from '../lib/slide-svg';

/** The class on `<html>` while a deck is being written as PDF, which
 *  `slides.scss` and `print.scss` key their print rules on (TASK-77). */
export const DECK_EXPORTING = 'deck-exporting';

/** How long the export waits for the slides' images before writing anyway. A
 *  missing image costs one blank picture; a wait with no end costs the export. */
const IMAGE_WAIT_MS = 10_000;

/** Every slide of a deck, laid out for the PDF export: one page per slide at the
 *  slide's own size. Mounted only for the length of an export, so a deck shown
 *  as slides keeps one slide in the DOM the rest of the time.
 *
 *  **Laid out on screen, out of sight, before the write** rather than only under
 *  `@media print`: mermaid and the WebKit SVG fix both measure, and neither can
 *  measure a box that is not laid out. Drawn from `<body>` so the print rules can
 *  hide everything else by being a sibling of it. */
export function DeckPrint({
  slides,
  css,
  pixels,
  mermaidFailed,
  onReady,
}: {
  slides: string[];
  css: string;
  pixels: { width: number; height: number };
  mermaidFailed: (message: string) => string;
  onReady: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const html = useMemo(() => ({ __html: slides.join('') }), [slides]);

  /* `@page` cannot be scoped by a class, so the slide's page box is a rule added
     for the length of the export, after `print.scss`'s in the document so it
     wins the margin. The PDF arms take the size from Rust as well (two of the
     three engines do not read `@page` on this route), so this is for the engine
     that does — keeping its page box and the paper the same. */
  useLayoutEffect(() => {
    const root = document.documentElement;
    const page = document.createElement('style');
    page.textContent = `@page { size: ${pixels.width}px ${pixels.height}px; margin: 0; }`;
    document.head.append(page);
    root.classList.add(DECK_EXPORTING);
    const webkit = navigator.vendor === 'Apple Computer, Inc.';
    root.style.setProperty(
      '--deck-print-width',
      `${printLayoutWidth(slidePaper(pixels.width, pixels.height), webkit)}px`,
    );
    root.style.setProperty('--deck-print-aspect', `${pixels.width} / ${pixels.height}`);
    return () => {
      page.remove();
      root.classList.remove(DECK_EXPORTING);
      root.style.removeProperty('--deck-print-width');
      root.style.removeProperty('--deck-print-aspect');
    };
  }, [pixels]);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }
    let cancelled = false;
    applySvgFixes(host);
    markCodeSides(host);
    void renderMermaid(host, mermaidFailed)
      .catch((e) => console.error('Failed to render mermaid diagrams', e))
      .then(() => {
        applySvgFixes(host);
        return imagesSettled(host);
      })
      .then(() => {
        if (!cancelled) {
          onReady();
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mermaidFailed, onReady]);

  return createPortal(
    <div className="deck-print" aria-hidden="true">
      {/* The deck's CSS, scoped by Marpit to `div.marpit` as on screen. */}
      <style>{css}</style>
      <div
        ref={hostRef}
        className="marpit"
        /* biome-ignore lint/security/noDangerouslySetInnerHtml: the slides are markdown-it output under
           html: false, wrapped by Marpit — the same boundary as the Slides view (AGENTS.md). */
        dangerouslySetInnerHTML={html}
      />
    </div>,
    document.body,
  );
}

/** Resolves once every image the slides draw has loaded or failed, or after
 *  `IMAGE_WAIT_MS`: a print pipeline paints an image that has not arrived as
 *  nothing. A slide's background (`![bg]`) and a deck's CSS draw theirs as
 *  `background-image`, which has no load event, so each is loaded once through an
 *  `Image` — from the cache the screen already filled, where it did. */
function imagesSettled(host: HTMLElement): Promise<void> {
  const urls = new Set<string>();
  for (const img of host.querySelectorAll('img')) {
    if (img.currentSrc || img.src) {
      urls.add(img.currentSrc || img.src);
    }
  }
  for (const element of host.querySelectorAll<HTMLElement>('section, figure, [style*="url("]')) {
    for (const match of getComputedStyle(element).backgroundImage.matchAll(/url\("?([^")]+)"?\)/g)) {
      urls.add(match[1]);
    }
  }
  const loads = [...urls].map(
    (url) =>
      new Promise<void>((resolve) => {
        const image = new Image();
        image.onload = () => resolve();
        image.onerror = () => resolve();
        image.src = url;
      }),
  );
  return Promise.race([
    Promise.all(loads).then(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, IMAGE_WAIT_MS)),
  ]);
}
