/**
 * Highlighting a rendered article's code blocks after the article is shown
 * (TASK-78). The render leaves every block as plain text (`PENDING_CODE_BLOCK`);
 * this highlights the blocks on screen before the first paint and the rest in
 * short slices afterwards, the ones near the screen first.
 *
 * **TASK-74 measured why**: on doc-3's ~1 MiB document, Shiki took about 1,070 ms
 * of the time before the article appeared, for 378 blocks of which a screenful
 * shows a few, and its per-token spans made the HTML that React parses and the
 * engine lays out about four times larger.
 *
 * **Each block is a write into the article after its HTML was written**, which
 * TASK-29's invariant allows only as an enhancement: the caller starts this
 * where the article's HTML has just been written, as it does mermaid. Find
 * re-runs on these writes through its observer, and the text a block holds does
 * not change, so the matches and their order do not either.
 */
import { type HighlightCode, PENDING_CODE_BLOCK } from './markdown';

export interface DeferredHighlight {
  /** Highlight every block still pending, now: before the article goes to
   *  paper, which must not carry a plain block. */
  flush: () => void;
  stop: () => void;
}

/** How long one slice may run before the main thread is handed back. A block
 *  is not split, so a large one overruns it. */
const SLICE_MS = 8;

/**
 * Highlight `article`'s pending blocks: the ones `scroller` shows now at once,
 * so call it before the article is painted and with the scroller where the
 * reader will see it; the rest later.
 */
export function highlightDeferred(
  article: HTMLElement,
  scroller: HTMLElement,
  highlight: HighlightCode,
): DeferredHighlight {
  // A Set keeps document order, which is the order the rest are taken in.
  const pending = new Set(article.querySelectorAll<HTMLElement>(`pre.${PENDING_CODE_BLOCK}`));
  if (pending.size === 0) {
    return { flush() {}, stop() {} };
  }
  const range = document.createRange();
  const near = new Set<HTMLElement>();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const pre = entry.target as HTMLElement;
        if (entry.isIntersecting && pending.has(pre)) {
          near.add(pre);
        } else {
          near.delete(pre);
        }
      }
    },
    // A screen above and below, so a block is highlighted before a scroll
    // brings it in rather than as it arrives.
    { root: scroller, rootMargin: '100% 0px' },
  );
  const channel = new MessageChannel();
  let stopped = false;

  const finish = (pre: HTMLElement) => {
    pending.delete(pre);
    near.delete(pre);
    observer.unobserve(pre);
    applyHighlight(pre, highlight, range);
  };

  const stop = () => {
    if (stopped) {
      return;
    }
    stopped = true;
    observer.disconnect();
    channel.port1.close();
  };

  const flush = () => {
    for (const pre of [...pending]) {
      finish(pre);
    }
    stop();
  };

  // Every rect is read before any block is written, so the article is laid out
  // once for all of them.
  for (const pre of onScreen(pending, scroller)) {
    finish(pre);
  }
  if (pending.size === 0) {
    stop();
    return { flush, stop };
  }

  for (const pre of pending) {
    observer.observe(pre);
  }
  channel.port1.onmessage = () => {
    if (stopped) {
      return;
    }
    const start = performance.now();
    do {
      const next = first(near) ?? first(pending);
      if (!next) {
        break;
      }
      finish(next);
    } while (performance.now() - start < SLICE_MS);
    if (pending.size === 0) {
      stop();
    } else {
      channel.port2.postMessage(null);
    }
  };
  // A message rather than a timer: WebKit holds a chain of zero-delay timers to
  // 4 ms apiece, which would add half a slice to every slice.
  channel.port2.postMessage(null);
  return { flush, stop };
}

/** The pending blocks the scroller shows, in document order. */
function onScreen(pending: Set<HTMLElement>, scroller: HTMLElement): HTMLElement[] {
  const view = scroller.getBoundingClientRect();
  const shown: HTMLElement[] = [];
  for (const pre of pending) {
    const rect = pre.getBoundingClientRect();
    if (rect.top >= view.bottom) {
      break;
    }
    if (rect.bottom > view.top) {
      shown.push(pre);
    }
  }
  return shown;
}

function first(set: Set<HTMLElement>): HTMLElement | undefined {
  return set.values().next().value;
}

/**
 * Put Shiki's block in place of `pre`'s plain text. The `<pre>` itself is kept
 * and given the highlighted one's attributes and children: replaced, it would
 * take the focus with it where the reader had tabbed onto the block, and its
 * horizontal scroll.
 *
 * **Parsed by a range in the article's own document, not by a `<template>`**,
 * whose content belongs to a document of its own: moving its nodes into the
 * article kept about 200 MiB more in WebKit's malloc on doc-3's Large document,
 * still there 45 s after the launch, measured with doc-2's procedure.
 */
function applyHighlight(pre: HTMLElement, highlight: HighlightCode, range: Range): void {
  const code = pre.querySelector('code')?.textContent ?? '';
  range.selectNode(pre);
  const html = highlight(code, pre.dataset.lang ?? '', pre.dataset.attrs ?? '');
  const highlighted = range.createContextualFragment(html).firstElementChild;
  if (!highlighted) {
    return;
  }
  for (const name of pre.getAttributeNames()) {
    pre.removeAttribute(name);
  }
  for (const { name, value } of highlighted.attributes) {
    pre.setAttribute(name, value);
  }
  pre.replaceChildren(...highlighted.childNodes);
}
