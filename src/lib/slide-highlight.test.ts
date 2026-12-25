import { describe, expect, it } from 'vitest';
import { createHighlightGesture, DRAG_THRESHOLD_PX, HIGHLIGHT_FRAME_PX, highlightRect } from './slide-highlight';

const VIEW = { width: 1000, height: 600 };

/** A gesture with a highlight over 100..300 × 100..200, its own click spent. */
function highlighted() {
  const gesture = createHighlightGesture();
  gesture.press({ x: 100, y: 100 });
  gesture.move({ x: 300, y: 200 }, VIEW);
  gesture.release();
  gesture.click({ x: 300, y: 200 }, false);
  return gesture;
}

/** A press and release in one place, as every click after the first begins. */
function clickAt(gesture: ReturnType<typeof createHighlightGesture>, x: number, y: number, onLink = false) {
  gesture.press({ x, y });
  gesture.release();
  return gesture.click({ x, y }, onLink);
}

describe('highlightRect', () => {
  it('is the same rectangle whichever corner the drag starts from', () => {
    const rect = { left: 100, top: 50, width: 200, height: 100 };
    expect(highlightRect({ x: 100, y: 50 }, { x: 300, y: 150 }, VIEW)).toEqual(rect);
    expect(highlightRect({ x: 300, y: 150 }, { x: 100, y: 50 }, VIEW)).toEqual(rect);
    expect(highlightRect({ x: 300, y: 50 }, { x: 100, y: 150 }, VIEW)).toEqual(rect);
  });

  it('leaves room for the frame when the drag ends past the window', () => {
    expect(highlightRect({ x: 500, y: 300 }, { x: 1400, y: 900 }, VIEW)).toEqual({
      left: 500,
      top: 300,
      width: 1000 - HIGHLIGHT_FRAME_PX - 500,
      height: 600 - HIGHLIGHT_FRAME_PX - 300,
    });
    expect(highlightRect({ x: 500, y: 300 }, { x: -50, y: -50 }, VIEW)).toEqual({
      left: HIGHLIGHT_FRAME_PX,
      top: HIGHLIGHT_FRAME_PX,
      width: 500 - HIGHLIGHT_FRAME_PX,
      height: 300 - HIGHLIGHT_FRAME_PX,
    });
  });
});

describe('a press that barely moves', () => {
  it('leaves a click with no press before it to the slide', () => {
    expect(createHighlightGesture().click({ x: 100, y: 100 }, false)).toBe('pass');
  });

  it('draws nothing and stays a click', () => {
    const gesture = createHighlightGesture();
    gesture.press({ x: 100, y: 100 });
    expect(gesture.move({ x: 100 + DRAG_THRESHOLD_PX - 1, y: 100 }, VIEW)).toBeNull();
    gesture.release();
    expect(gesture.click({ x: 100 + DRAG_THRESHOLD_PX - 1, y: 100 }, false)).toBe('pass');
  });

  it('measures the distance on both axes', () => {
    const gesture = createHighlightGesture();
    gesture.press({ x: 100, y: 100 });
    expect(gesture.move({ x: 106, y: 106 }, VIEW)).toEqual({ left: 100, top: 100, width: 6, height: 6 });
  });
});

describe('a drag', () => {
  it('draws from the threshold on, and keeps drawing when it comes back', () => {
    const gesture = createHighlightGesture();
    gesture.press({ x: 100, y: 100 });
    expect(gesture.move({ x: 100 + DRAG_THRESHOLD_PX, y: 100 }, VIEW)).not.toBeNull();
    expect(gesture.move({ x: 101, y: 100 }, VIEW)).toEqual({ left: 100, top: 100, width: 1, height: 0 });
  });

  it('swallows its own click, inside the frame, outside it and on a link', () => {
    for (const [at, onLink] of [
      [{ x: 300, y: 200 }, false],
      [{ x: 900, y: 500 }, false],
      [{ x: 300, y: 200 }, true],
    ] as const) {
      const gesture = createHighlightGesture();
      gesture.press({ x: 100, y: 100 });
      gesture.move({ x: 300, y: 200 }, VIEW);
      gesture.release();
      expect(gesture.click(at, onLink)).toBe('swallow');
    }
  });

  it('draws nothing once released, or before a press', () => {
    const gesture = createHighlightGesture();
    expect(gesture.move({ x: 500, y: 500 }, VIEW)).toBeNull();
    gesture.press({ x: 100, y: 100 });
    gesture.release();
    expect(gesture.move({ x: 500, y: 500 }, VIEW)).toBeNull();
  });

  it('released outside the window, with no click, does not eat the next click', () => {
    const gesture = createHighlightGesture();
    gesture.press({ x: 100, y: 100 });
    gesture.move({ x: 300, y: 200 }, VIEW);
    gesture.release();
    expect(clickAt(gesture, 900, 500)).toBe('clear');
  });

  it('gives way to a tap, which is pressed and released at once and draws nothing', () => {
    const gesture = highlighted();
    gesture.press({ x: 900, y: 500 });
    gesture.release();
    expect(gesture.move({ x: 700, y: 300 }, VIEW)).toBeNull();
    expect(gesture.click({ x: 900, y: 500 }, false)).toBe('clear');
  });

  it('replaces the highlight that is up', () => {
    const gesture = highlighted();
    gesture.press({ x: 500, y: 300 });
    gesture.move({ x: 700, y: 400 }, VIEW);
    gesture.release();
    gesture.click({ x: 700, y: 400 }, false);
    expect(clickAt(gesture, 600, 350)).toBe('swallow');
    expect(clickAt(gesture, 200, 150)).toBe('clear');
  });
});

describe('a click while a highlight is up', () => {
  it('outside the frame clears it, link or not, and the next one reaches the slide', () => {
    for (const onLink of [false, true]) {
      const gesture = highlighted();
      expect(clickAt(gesture, 900, 500, onLink)).toBe('clear');
      expect(clickAt(gesture, 900, 500, onLink)).toBe('pass');
    }
  });

  it('inside the frame opens a link and otherwise does nothing', () => {
    const gesture = highlighted();
    expect(clickAt(gesture, 200, 150)).toBe('swallow');
    expect(clickAt(gesture, 200, 150, true)).toBe('pass');
    expect(gesture.clear()).toBe(true);
  });

  it('counts the frame itself as inside, on every side', () => {
    const f = HIGHLIGHT_FRAME_PX;
    for (const [x, y] of [
      [100 - f, 150],
      [300 + f, 150],
      [200, 100 - f],
      [200, 200 + f],
    ]) {
      expect(clickAt(highlighted(), x, y)).toBe('swallow');
    }
    for (const [x, y] of [
      [99 - f, 150],
      [301 + f, 150],
      [200, 99 - f],
      [200, 201 + f],
    ]) {
      expect(clickAt(highlighted(), x, y)).toBe('clear');
    }
  });
});

describe('clear', () => {
  it('says whether a highlight was up', () => {
    const gesture = highlighted();
    expect(gesture.clear()).toBe(true);
    expect(gesture.clear()).toBe(false);
    expect(clickAt(gesture, 200, 150)).toBe('pass');
  });

  it('mid-drag ends the drag, and its release still does not advance the slide', () => {
    const gesture = createHighlightGesture();
    gesture.press({ x: 100, y: 100 });
    gesture.move({ x: 300, y: 200 }, VIEW);
    expect(gesture.clear()).toBe(true);
    expect(gesture.move({ x: 400, y: 300 }, VIEW)).toBeNull();
    gesture.release();
    expect(gesture.click({ x: 400, y: 300 }, false)).toBe('swallow');
  });
});
