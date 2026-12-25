/** The presentation's highlight (TASK-80): what a press, a move and a click on a
 *  presented slide mean once a drag draws a rectangle. Pure, so the gesture is
 *  tested without a DOM. */

export interface HighlightPoint {
  x: number;
  y: number;
}

export interface HighlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How far the pointer travels before a press is a drag. Wider than an engine's
 *  own drag threshold, because a presenter's click that slips a few pixels has to
 *  advance the slide rather than leave a speck of a rectangle on it. */
export const DRAG_THRESHOLD_PX = 8;

/** The frame's width, drawn outside the rectangle — `slides.scss` reads it as
 *  `--highlight-frame`. */
export const HIGHLIGHT_FRAME_PX = 5;

/** What a click does: `pass` leaves it to the slide, `clear` takes the highlight
 *  away and nothing else, `swallow` does nothing at all. */
export type HighlightClick = 'pass' | 'clear' | 'swallow';

export interface HighlightGesture {
  press(at: HighlightPoint): void;
  /** The rectangle to draw, or `null` while the press is still a click. */
  move(to: HighlightPoint, view: { width: number; height: number }): HighlightRect | null;
  release(): void;
  click(at: HighlightPoint, onLink: boolean): HighlightClick;
  /** Drop the highlight and any drag in progress; `false` when none was shown. */
  clear(): boolean;
}

/** The rectangle between two points, kept far enough inside the view for the
 *  frame around it to be seen whole: a drag can end past the window's edge. */
export function highlightRect(
  from: HighlightPoint,
  to: HighlightPoint,
  view: { width: number; height: number },
): HighlightRect {
  const inside = (value: number, size: number) =>
    Math.max(HIGHLIGHT_FRAME_PX, Math.min(value, size - HIGHLIGHT_FRAME_PX));
  const [x1, x2] = [inside(from.x, view.width), inside(to.x, view.width)];
  const [y1, y2] = [inside(from.y, view.height), inside(to.y, view.height)];
  return { left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
}

/** Whether a point is on the highlighted part, its frame included. */
function covers(rect: HighlightRect, at: HighlightPoint): boolean {
  return (
    at.x >= rect.left - HIGHLIGHT_FRAME_PX &&
    at.x <= rect.left + rect.width + HIGHLIGHT_FRAME_PX &&
    at.y >= rect.top - HIGHLIGHT_FRAME_PX &&
    at.y <= rect.top + rect.height + HIGHLIGHT_FRAME_PX
  );
}

export function createHighlightGesture(): HighlightGesture {
  let start: HighlightPoint | null = null;
  let rect: HighlightRect | null = null;
  /* Kept from the drag until the next press rather than until its click: the
     engine sends no click for a drag released outside the window, and one spent
     on the click would then eat the next. */
  let dragged = false;

  return {
    press(at) {
      start = at;
      dragged = false;
    },
    move(to, view) {
      if (!start) {
        return null;
      }
      if (!dragged && Math.hypot(to.x - start.x, to.y - start.y) < DRAG_THRESHOLD_PX) {
        return null;
      }
      dragged = true;
      rect = highlightRect(start, to, view);
      return rect;
    },
    release() {
      start = null;
    },
    click(at, onLink) {
      if (dragged) {
        return 'swallow';
      }
      if (!rect) {
        return 'pass';
      }
      if (covers(rect, at)) {
        return onLink ? 'pass' : 'swallow';
      }
      rect = null;
      return 'clear';
    },
    clear() {
      const shown = rect !== null;
      start = null;
      rect = null;
      return shown;
    },
  };
}
