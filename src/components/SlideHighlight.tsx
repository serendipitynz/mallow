import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import type { PresentPlace } from '../lib/present';
import { createHighlightGesture, HIGHLIGHT_FRAME_PX } from '../lib/slide-highlight';

export interface SlideHighlightHandle {
  /** Fade the highlight out; `false` when there is none. */
  dismiss: () => boolean;
}

/** `leaving` fades; `off` is gone at once. */
function show(layer: HTMLElement | null, state: 'shown' | 'leaving' | 'off'): void {
  if (layer) {
    layer.dataset.state = state;
  }
}

/** The part of a presented slide the presenter dragged a rectangle over, kept as
 *  it is inside a frame while the rest is dimmed (TASK-80). Mounted beside the
 *  slide inside the presentation, whose element it listens on. **Drawing it
 *  renders nothing in React and writes nothing into the slide**: the rectangle
 *  goes straight to the frame's own style, as the laser pointer's position does.
 *
 *  `slide` and `place` are what the rectangle was drawn over: once either
 *  changes, it no longer marks what the presenter meant and is dropped at once,
 *  with no fade over the slide that replaced it. */
export function SlideHighlight({
  slide,
  place,
  ref,
}: {
  slide: unknown;
  place: PresentPlace;
  ref: Ref<SlideHighlightHandle>;
}) {
  const layerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef(createHighlightGesture());

  useImperativeHandle(
    ref,
    () => ({
      dismiss: () => {
        const shown = gestureRef.current.clear();
        if (shown) {
          show(layerRef.current, 'leaving');
        }
        return shown;
      },
    }),
    [],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: each is a change of what the rectangle was drawn over.
  useLayoutEffect(() => {
    gestureRef.current.clear();
    show(layerRef.current, 'off');
  }, [slide, place]);

  useEffect(() => {
    const gesture = gestureRef.current;
    const surface = layerRef.current?.parentElement;
    if (!surface) {
      return;
    }
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) {
        return;
      }
      gesture.press({ x: event.clientX, y: event.clientY });
      /* A touch draws nothing, since the engine takes a finger's drag as a pan
         and cancels it partway through. It is still a press: a tap after a mouse
         drag would otherwise be taken for that drag's own click. */
      if (event.pointerType === 'touch') {
        gesture.release();
      }
    };
    const onMove = (event: PointerEvent) => {
      // A release the page never heard of, such as one that opened a system menu.
      if ((event.buttons & 1) === 0) {
        gesture.release();
        return;
      }
      const view = { width: window.innerWidth, height: window.innerHeight };
      const rect = gesture.move({ x: event.clientX, y: event.clientY }, view);
      const frame = frameRef.current;
      if (rect && frame) {
        frame.style.left = `${rect.left}px`;
        frame.style.top = `${rect.top}px`;
        frame.style.width = `${rect.width}px`;
        frame.style.height = `${rect.height}px`;
        show(layerRef.current, 'shown');
      }
    };
    const onUp = () => gesture.release();
    /* Capture, and stopped here, so the slide's own click handler never hears of
       a click that belongs to the highlight. That handler is also what keeps a
       link from navigating, so the default goes too. */
    const onClick = (event: MouseEvent) => {
      // Enter on a focused link: it came from no press, and is at no point.
      if (event.detail === 0) {
        return;
      }
      const onLink = event.target instanceof Element && event.target.closest('a') !== null;
      const outcome = gesture.click({ x: event.clientX, y: event.clientY }, onLink);
      if (outcome === 'pass') {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (outcome === 'clear') {
        show(layerRef.current, 'leaving');
      }
    };
    const onResize = () => {
      gesture.clear();
      show(layerRef.current, 'off');
    };
    const refuse = (event: Event) => event.preventDefault();
    surface.addEventListener('pointerdown', onDown);
    surface.addEventListener('click', onClick, true);
    surface.addEventListener('selectstart', refuse);
    surface.addEventListener('dragstart', refuse);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('resize', onResize);
    return () => {
      surface.removeEventListener('pointerdown', onDown);
      surface.removeEventListener('click', onClick, true);
      surface.removeEventListener('selectstart', refuse);
      surface.removeEventListener('dragstart', refuse);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <div
      ref={layerRef}
      className="slide-highlight"
      data-state="off"
      aria-hidden="true"
      style={{ '--highlight-frame': `${HIGHLIGHT_FRAME_PX}px` } as React.CSSProperties}
    >
      <div ref={frameRef} className="slide-highlight__frame" />
    </div>
  );
}
