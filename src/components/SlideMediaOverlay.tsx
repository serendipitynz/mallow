import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../lib/i18n';
import type { SlideMedia } from '../lib/slide-media';
import { slideStepForKey } from '../lib/slide-nav';
import { CloseIcon } from './icons';
import { onModalOpening } from './Modal';
import { Notice } from './Notice';

export interface OpenSlideMedia extends SlideMedia {
  /** The linked file's name, which names the overlay. */
  name: string;
  /** Where the focus goes back to when the overlay closes. */
  opener: HTMLElement | null;
}

/** A slide's linked image or video over the slide (TASK-76). Drawn from
 *  `<body>`, so it covers a presentation as well as the Slides view, under the
 *  laser pointer. */
export function SlideMediaOverlay({ media, onClose }: { media: OpenSlideMedia; onClose: () => void }) {
  const t = useT();
  const dialogRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.focus();
    /* The rest of the app stays live behind the overlay — a presentation has
       already made `#root` inert and taking that over here would hand it back
       wrongly on close — so the focus is held in place instead. */
    const onFocusIn = (event: FocusEvent) => {
      if (dialog && !dialog.contains(event.target as Node)) {
        dialog.focus();
      }
    };
    document.addEventListener('focusin', onFocusIn);
    let returnFocus = true;
    /* A modal opening closes the overlay, but only on the next render, after the
       modal has taken the focus. Let go now, synchronously, or the hold pulls
       the focus back out of the modal and the close hands it to the link behind
       it. */
    const stopListening = onModalOpening(() => {
      document.removeEventListener('focusin', onFocusIn);
      returnFocus = false;
    });
    const opener = media.opener;
    return () => {
      stopListening();
      document.removeEventListener('focusin', onFocusIn);
      if (returnFocus && opener?.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [media.opener]);

  /* Capture on the window, ahead of the Slides view's own listener, which leaves
     a key alone once it is prevented. Space is the video's however the focus
     sits: a focused video would otherwise toggle natively as well, and the Slides
     view would take Space as the next slide. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === ' ' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        const video = videoRef.current;
        if (video && !event.repeat) {
          if (video.paused) {
            void video.play().catch(() => {});
          } else {
            video.pause();
          }
        }
        return;
      }
      if (slideStepForKey(event) !== null) {
        event.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  /* `autoPlay` alone is not relied on: whether an engine counts the click that
     opened the overlay as permission to play with sound is its own policy. A
     refused start leaves the controls to press. */
  useEffect(() => {
    void videoRef.current?.play().catch(() => {});
  }, []);

  const onClick = (event: React.MouseEvent) => {
    event.stopPropagation();
    if (media.kind === 'image' || event.target === event.currentTarget) {
      onClose();
    }
  };

  return createPortal(
    /* biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes it from the keyboard, handled on the
       window so it arrives wherever the focus sits inside. */
    <div
      ref={dialogRef}
      className="slide-media"
      role="dialog"
      aria-modal="true"
      aria-label={media.name}
      tabIndex={-1}
      onClick={onClick}
    >
      {failed ? (
        <div className="slide-media__failed">
          <code>{media.name}</code>
          <Notice level="failure">{t('mediaUnsupported')}</Notice>
        </div>
      ) : media.kind === 'video' ? (
        /* biome-ignore lint/a11y/useMediaCaption: the deck links a file and nothing else; a viewer has
           no caption track to offer and cannot author one. */
        <video
          ref={videoRef}
          className="slide-media__item"
          src={media.src}
          controls
          autoPlay
          playsInline
          onError={() => setFailed(true)}
        />
      ) : (
        <img className="slide-media__item" src={media.src} alt={media.name} onError={() => setFailed(true)} />
      )}
      <button
        type="button"
        className="slide-media__close"
        title={t('slideMediaClose')}
        aria-label={t('slideMediaClose')}
        onClick={(event) => {
          event.stopPropagation();
          onClose();
        }}
      >
        <CloseIcon size={20} />
      </button>
    </div>,
    document.body,
  );
}
