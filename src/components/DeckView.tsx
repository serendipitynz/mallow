import { convertFileSrc } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useWindowEvent } from '../hooks/useWindowEvent';
import { markCodeSides } from '../lib/code-side';
import type { DeckFeature, DeckResult } from '../lib/deck';
import { type TFn, useT } from '../lib/i18n';
import { isLaserToggleKey } from '../lib/laser';
import { watchLinks } from '../lib/link-status-dom';
import { getMarkdownConfigVersion, subscribeMarkdownConfig } from '../lib/markdown';
import { renderMermaid } from '../lib/mermaid';
import { dirname } from '../lib/path';
import { setPdfTarget, slidePaper } from '../lib/pdf-target';
import type { PresentPlace } from '../lib/present';
import { readSlideMedia, slideMediaName } from '../lib/slide-media';
import { clampSlide, slideStepForKey, stepSlide } from '../lib/slide-nav';
import { applySvgFixes } from '../lib/slide-svg';
import { getSlideThemes, reloadSlideThemes, subscribeSlideThemes } from '../lib/slide-theme-folder';
import { MALLOW_THEME } from '../lib/slide-themes';
import { setPresentationWindow } from '../lib/tauri';
import { onColorChoiceChange, onThemeChange } from '../lib/theme';
import { DeckPrint } from './DeckPrint';
import { ChevronLeftIcon, ChevronRightIcon } from './icons';
import { LaserPointer, type PointerSpot } from './LaserPointer';
import { isModalOpen, onModalOpening } from './Modal';
import { Notice } from './Notice';
import { SlideHighlight, type SlideHighlightHandle } from './SlideHighlight';
import { type OpenSlideMedia, SlideMediaOverlay } from './SlideMediaOverlay';

interface DeckViewProps {
  source: string;
  path: string;
  index: number;
  onIndex: (index: number) => void;
  /** Where the deck is being presented, or `null` while it is not. */
  presenting: PresentPlace | null;
  onPresentEnd: () => void;
  /** Move a running presentation to the other place (`F`). */
  onPresentPlace: (place: PresentPlace) => void;
  onSlideCount: (count: number) => void;
}

export function DeckView({
  source,
  path,
  index,
  onIndex,
  presenting,
  onPresentEnd,
  onPresentPlace,
  onSlideCount,
}: DeckViewProps) {
  const t = useT();
  const [deck, setDeck] = useState<DeckResult | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const configVersion = useSyncExternalStore(subscribeMarkdownConfig, getMarkdownConfigVersion);
  const { deckThemes } = useSyncExternalStore(subscribeSlideThemes, getSlideThemes);
  const [themesRead, setThemesRead] = useState(false);

  /* The slide theme folder is read again each time a deck's Slides view is
     entered, so an edited theme shows on the next visit (decision-19 §3). The
     first render waits for it, so a deck is not drawn once with the theme as it
     was and again with the theme as it is. */
  // biome-ignore lint/correctness/useExhaustiveDependencies: a different deck is a new visit.
  useEffect(() => {
    let cancelled = false;
    void reloadSlideThemes().finally(() => {
      if (!cancelled) {
        setThemesRead(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [path]);

  /* biome-ignore lint/correctness/useExhaustiveDependencies: configVersion is the re-render trigger
     for a changed custom emoji set, as in MarkdownView; it is not read in the body. */
  useEffect(() => {
    if (!themesRead) {
      return;
    }
    let cancelled = false;
    setRenderError(null);
    /* Loaded on demand: Marpit and postcss are a large share of the bundle, and
       only a deck shown as slides needs them. */
    import('../lib/deck')
      .then(({ renderDeck }) =>
        renderDeck(source, { images: { dir: dirname(path), toAssetUrl: convertFileSrc }, themes: deckThemes }),
      )
      .then((result) => {
        if (!cancelled) {
          setDeck(result);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setRenderError(String(e));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [source, path, configVersion, themesRead, deckThemes]);

  const count = deck?.slides.length ?? 0;
  const current = clampSlide(index, count);

  useEffect(() => {
    if (deck) {
      onSlideCount(deck.slides.length);
    }
  }, [deck, onSlideCount]);

  const indexRef = useRef(current);
  indexRef.current = current;
  const countRef = useRef(count);
  countRef.current = count;
  const go = (next: number) => onIndex(clampSlide(next, countRef.current));

  const { exporting, onExportReady } = useDeckExport(deck, presenting !== null);
  usePresentationWindow(presenting, onPresentEnd);
  const { laser, toggleLaser, lastPointer } = useLaser(presenting !== null);
  const { media, openMedia, closeMedia } = useSlideMedia(deck, current, presenting !== null);
  const highlightRef = useRef<SlideHighlightHandle>(null);

  /* The window's own button on macOS takes it out of full screen without asking
     the presentation (`full_screen.rs`), which goes on in the window as after `F`. */
  useWindowEvent('window:left-full-screen', () => {
    if (presenting === 'fullscreen') {
      onPresentPlace('window');
    }
  });

  /* One listener for both layouts. Outside a presentation a key typed into a
     field, or Space on a button (which presses it), is left where it was going;
     an arrow on a focused button still moves the slide, and the segmented
     control's own arrows arrive here already handled. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isModalOpen()) {
        return;
      }
      if (presenting !== null) {
        if (event.key === 'Escape') {
          event.preventDefault();
          /* A held Escape repeats, and the repeat would end the presentation the
             first press only meant to take the highlight off. */
          if (!event.repeat && !highlightRef.current?.dismiss()) {
            onPresentEnd();
          }
          return;
        }
        if (event.key.toLowerCase() === 'f' && !event.metaKey && !event.ctrlKey && !event.altKey) {
          event.preventDefault();
          onPresentPlace(presenting === 'fullscreen' ? 'window' : 'fullscreen');
          return;
        }
        if (isLaserToggleKey(event)) {
          event.preventDefault();
          if (!event.repeat) {
            toggleLaser();
          }
          return;
        }
      } else if (keyBelongsToTarget(event)) {
        return;
      }
      const step = slideStepForKey(event);
      if (step !== null) {
        event.preventDefault();
        onIndex(stepSlide(indexRef.current, countRef.current, step));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presenting, onPresentEnd, onPresentPlace, onIndex, toggleLaser]);

  // Stable per language, since the stage re-runs its enhancements when it changes.
  const mermaidFailed = useCallback((message: string) => t('mermaidFailed', { message }), [t]);
  const slideHtml = useMemo(() => ({ __html: deck?.slides[current] ?? '' }), [deck, current]);

  const stage = (
    <SlideStage
      html={slideHtml}
      css={deck?.css ?? ''}
      presenting={presenting !== null}
      onAdvance={() => go(indexRef.current + 1)}
      onOpenMedia={openMedia}
      mermaidFailed={mermaidFailed}
    />
  );
  const position = t('slidePosition', { current: count === 0 ? 0 : current + 1, total: count });

  return (
    <div className="deck">
      {renderError && (
        <Notice level="failure" className="notice--doc">
          {t('renderError', { message: renderError })}
        </Notice>
      )}
      {deck && deck.unsupported.length > 0 && (
        <Notice level="degraded" className="notice--doc">
          {t('deckUnsupported', { features: deck.unsupported.map((f) => featureLabel(f, t)).join(t('listSeparator')) })}
        </Notice>
      )}
      {presenting === null
        ? stage
        : createPortal(
            <div className={laser ? 'deck-presentation deck-presentation--laser' : 'deck-presentation'}>
              {stage}
              <SlideHighlight ref={highlightRef} slide={slideHtml} place={presenting} />
            </div>,
            document.body,
          )}
      <div className="deck__nav">
        <button
          type="button"
          className="icon-btn"
          title={t('previousSlide')}
          aria-label={t('previousSlide')}
          disabled={current <= 0}
          onClick={() => go(current - 1)}
        >
          <ChevronLeftIcon />
        </button>
        <span className="deck__position" aria-live="polite">
          {position}
        </span>
        <button
          type="button"
          className="icon-btn"
          title={t('nextSlide')}
          aria-label={t('nextSlide')}
          disabled={current >= count - 1}
          onClick={() => go(current + 1)}
        >
          <ChevronRightIcon />
        </button>
      </div>
      {presenting !== null &&
        createPortal(
          <>
            <div className="deck-presentation__position" aria-live="polite">
              {position}
            </div>
            <PresentHint />
          </>,
          document.body,
        )}
      {media && <SlideMediaOverlay media={media} onClose={closeMedia} />}
      {exporting && deck && (
        <DeckPrint
          slides={deck.slides}
          css={deck.css}
          pixels={deck.pixels}
          mermaidFailed={mermaidFailed}
          onReady={onExportReady}
        />
      )}
      {laser && <LaserPointer lastPointer={lastPointer} />}
    </div>
  );
}

function SlideStage({
  html,
  css,
  presenting,
  onAdvance,
  onOpenMedia,
  mermaidFailed,
}: {
  html: { __html: string };
  css: string;
  presenting: boolean;
  onAdvance: () => void;
  onOpenMedia: (media: OpenSlideMedia) => void;
  mermaidFailed: (message: string) => string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);

  // Rerun on every slide the host shows: each is a fresh `innerHTML`.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || !html.__html) {
      return;
    }
    applySvgFixes(host);
    void renderMermaid(host, mermaidFailed)
      .then(() => applySvgFixes(host))
      .catch((e) => console.error('Failed to render mermaid diagrams', e));
    const observer = new ResizeObserver(() => applySvgFixes(host));
    observer.observe(host);
    return () => observer.disconnect();
  }, [html, mermaidFailed]);

  /* A presentation covers the status bar, so it reports nothing to it (TASK-68).
     `#…` is inert on a slide, which the click handler below decides. */
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !html.__html || presenting) {
      return;
    }
    return watchLinks(host, { fragmentsMove: false, slideMedia: true });
  }, [html, presenting]);

  /* A family change can repaint a ground without changing the drawn side, so the
     choice is listened to as well as the side. `css` is a dependency because a
     deck's own CSS can paint a ground. */
  // biome-ignore lint/correctness/useExhaustiveDependencies: html and css are what put new grounds under the host.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || !html.__html) {
      return;
    }
    const mark = () => markCodeSides(host);
    mark();
    const offTheme = onThemeChange(mark);
    const offChoice = onColorChoiceChange(mark);
    return () => {
      offTheme();
      offChoice();
    };
  }, [html, css]);

  /* Links follow the preview's rule — `http(s)` opens in the OS browser and every
     other destination is inert — except one the renderer marked as an image or a
     video beside the deck, which opens over the slide (TASK-76). A click anywhere
     else in a presentation advances. */
  const onClick = (event: React.MouseEvent) => {
    const anchor = (event.target as HTMLElement).closest('a');
    if (anchor) {
      event.preventDefault();
      const href = anchor.getAttribute('href') ?? '';
      const media = readSlideMedia(anchor);
      if (media) {
        onOpenMedia({ ...media, name: slideMediaName(href), opener: anchor });
      } else if (/^https?:\/\//i.test(href)) {
        void openUrl(href).catch((err) => console.error('openUrl failed', err));
      }
      return;
    }
    if (presenting && event.button === 0) {
      onAdvance();
    }
  };

  return (
    /* Focusable by a click, so that after choosing Slides with the pointer a
       click on the slide takes the focus out of the view switch, whose own arrow
       keys would otherwise keep the slide keys from arriving. */
    /* biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: the click
       advances a presentation, which the window-level slide keys already do from the keyboard. */
    <div className="deck__stage" tabIndex={-1} onClick={onClick}>
      {/* The deck's CSS: scoped by Marpit to `div.marpit`, at-rules and URLs
          walked by lib/deck-css (decision-18 §6). Text content, so nothing in it
          is parsed as markup. */}
      <style>{css}</style>
      <div
        ref={hostRef}
        className="marpit"
        /* biome-ignore lint/security/noDangerouslySetInnerHtml: the slide is markdown-it output under
           html: false, wrapped by Marpit — the same boundary as the preview (AGENTS.md). */
        dangerouslySetInnerHTML={html}
      />
    </div>
  );
}

/** Registers the deck as what `Export as PDF…` writes (TASK-77): one page per
 *  slide at the slide's own size, laid out by `DeckPrint` only while the export
 *  runs. **Not while presenting** — the menu bar is out of reach in a full-screen
 *  presentation, and the export shows a save dialog over it.
 *
 *  A deck that goes away before its slides are laid out — the file changing, the
 *  view switching — rejects the preparation, so the export reports a failure
 *  rather than waiting for a layout that will never come. */
function useDeckExport(deck: DeckResult | null, presenting: boolean) {
  const [exporting, setExporting] = useState(false);
  const pending = useRef<{ resolve: () => void; reject: (error: Error) => void } | null>(null);
  const onExportReady = useCallback(() => {
    pending.current?.resolve();
    pending.current = null;
  }, []);

  useEffect(() => {
    if (!deck || presenting) {
      return;
    }
    const release = setPdfTarget({
      paper: slidePaper(deck.pixels.width, deck.pixels.height),
      prepare: () =>
        new Promise<() => void>((resolve, reject) => {
          pending.current = { resolve: () => resolve(() => setExporting(false)), reject };
          setExporting(true);
        }),
    });
    return () => {
      release();
      pending.current?.reject(new Error('the slides changed before they were laid out for the PDF'));
      pending.current = null;
      setExporting(false);
    };
  }, [deck, presenting]);

  return { exporting, onExportReady };
}

/** Puts the window in the place a presentation asks for, follows it when the
 *  place changes mid-presentation (`F`, or the other present chord), and puts
 *  the window back as it was when the presentation ends — by Escape, by a modal
 *  opening, by the view going away, or by the file changing under it. The menu
 *  bar is hidden for as long as the presentation is full-screen, in a window the
 *  reader had already made full-screen too. The rest of the app is made inert
 *  meanwhile, so the focus cannot wander behind the presentation. */
function usePresentationWindow(presenting: PresentPlace | null, onPresentEnd: () => void): void {
  const placeRef = useRef(presenting);
  placeRef.current = presenting;
  const active = presenting !== null;
  useEffect(() => {
    if (!active) {
      return;
    }
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');
    /* A modal mounts inside the inert root, under the presentation: it could be
       neither seen nor focused, and it would hold every key. So it ends the
       presentation first — synchronously, so the root is no longer inert by
       the time the modal takes the focus. */
    const stopListening = onModalOpening(() => {
      root?.removeAttribute('inert');
      onPresentEnd();
    });
    let ended = false;
    let restoreTo: boolean | null = null;
    void getCurrentWindow()
      .isFullscreen()
      .then((was) => {
        if (ended) {
          return;
        }
        restoreTo = was;
        if (placeRef.current === 'fullscreen') {
          return setPresentationWindow(true, false);
        }
      })
      .catch((e) => console.error('Failed to enter full screen', e));
    return () => {
      ended = true;
      stopListening();
      root?.removeAttribute('inert');
      if (restoreTo !== null) {
        void setPresentationWindow(restoreTo, true).catch((e) => console.error('Failed to restore the window', e));
      }
    };
  }, [active, onPresentEnd]);

  /* Only a change of place while presenting: the start is the effect above's,
     which leaves a window the reader had already made full-screen as it is
     when the presentation asks for the window. */
  const shownPlace = useRef<PresentPlace | null>(null);
  useEffect(() => {
    const previous = shownPlace.current;
    shownPlace.current = presenting;
    if (presenting === null || previous === null || previous === presenting) {
      return;
    }
    const fullscreen = presenting === 'fullscreen';
    void setPresentationWindow(fullscreen, !fullscreen).catch((e) => console.error('Failed to change full screen', e));
  }, [presenting]);
}

/** The slide media overlay's state (TASK-76). It closes when what it was opened
 *  from goes: another slide, a re-rendered deck, a presentation starting or
 *  ending — each replaces the link the focus would go back to, where moving a
 *  presentation between full screen and the window does not — and a modal
 *  opening, which would otherwise sit under it. */
function useSlideMedia(
  deck: DeckResult | null,
  current: number,
  presenting: boolean,
): { media: OpenSlideMedia | null; openMedia: (media: OpenSlideMedia) => void; closeMedia: () => void } {
  const [media, setMedia] = useState<OpenSlideMedia | null>(null);
  const closeMedia = useCallback(() => setMedia(null), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each is a change that replaces the slide's links.
  useEffect(() => setMedia(null), [deck, current, presenting]);
  useEffect(() => onModalOpening(closeMedia), [closeMedia]);
  return { media, openMedia: setMedia, closeMedia };
}

/** The laser pointer's switch (TASK-51.3). Off whenever a presentation is not
 *  running, so each one starts with it off whatever the last one ended with; it
 *  stays as it is across `F`, which moves a presentation rather than ending it.
 *  Where the pointer is goes to a ref, never to state, so that tracking it
 *  re-renders nothing. */
function useLaser(presenting: boolean): {
  laser: boolean;
  toggleLaser: () => void;
  lastPointer: React.RefObject<PointerSpot | null>;
} {
  const [on, setOn] = useState(false);
  const lastPointer = useRef<PointerSpot | null>(null);
  useEffect(() => {
    if (!presenting) {
      setOn(false);
      return;
    }
    lastPointer.current = null;
    const onMove = (event: PointerEvent) => {
      lastPointer.current = { x: event.clientX, y: event.clientY };
    };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, [presenting]);
  const toggleLaser = useCallback(() => setOn((was) => !was), []);
  return { laser: on && presenting, toggleLaser, lastPointer };
}

/** How long the hint stays, its fade included — `deck-hint` in slides.scss. */
const PRESENT_HINT_MS = 5000;

/** The presentation's keys, shown as it starts and faded out a few seconds
 *  later; mounted once per presentation, so `F` does not bring it back. A timer
 *  takes it away as well as the fade's end, because an animation that never
 *  runs — switched off by a stylesheet, or by a reduced-motion rule written
 *  later — fires no `animationend`, and the hint would then stay over the
 *  slides for the whole presentation. */
function PresentHint() {
  const t = useT();
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(false), PRESENT_HINT_MS + 500);
    return () => window.clearTimeout(timer);
  }, []);
  if (!shown) {
    return null;
  }
  const keys: [string, string][] = [
    ['Esc', t('presentHintEnd')],
    ['F', t('presentHintPlace')],
    ['L', t('presentHintLaser')],
    [t('presentHintDrag'), t('presentHintHighlight')],
  ];
  return (
    <div className="deck-presentation__hint" onAnimationEnd={() => setShown(false)}>
      {keys.map(([key, label]) => (
        <span key={key}>
          <kbd>{key}</kbd> {label}
        </span>
      ))}
    </div>
  );
}

function keyBelongsToTarget(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  if (!target?.closest) {
    return false;
  }
  if (target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) {
    return true;
  }
  return event.key === ' ' && target.closest('button, a[href], summary') !== null;
}

function featureLabel(feature: DeckFeature, t: TFn): string {
  switch (feature.kind) {
    case 'rawHtml':
      return t('deckFeature.rawHtml');
    case 'math':
      return t('deckFeature.math');
    case 'theme':
      return feature.drawn === MALLOW_THEME
        ? t('deckFeature.theme', { name: feature.name })
        : t('deckFeature.themeDrawn', { name: feature.name, drawn: feature.drawn });
    case 'size':
      return t('deckFeature.size', { value: feature.value });
    case 'fit':
      return t('deckFeature.fit');
    case 'cssAtRule':
      return t('deckFeature.cssAtRule', { name: feature.name });
    case 'cssAssetUrl':
      return t('deckFeature.cssAssetUrl');
    case 'cssUnparsed':
      return t('deckFeature.cssUnparsed');
  }
}
