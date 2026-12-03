import { polyfills } from '@marp-team/marpit-svg-polyfill';

/** WebKit paints the HTML inside Marpit's `foreignObject` at the slide's own
 *  size rather than scaled to the SVG — measured on WKWebView, TASK-51.2 — and
 *  the polyfill's fix is what puts it right. Taken from the synchronous array,
 *  which picks by engine: the asynchronous one adds a canvas test that judged the
 *  measured engine sound, and so applied nothing. Called on each change rather
 *  than through `observe()`, which re-applies it on every animation frame for
 *  the life of the page. */
const svgFixes = polyfills();

export function applySvgFixes(target: ParentNode): void {
  for (const fix of svgFixes) {
    fix({ target });
  }
}
