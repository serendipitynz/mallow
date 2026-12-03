/** A link on a slide whose destination is an image or a video beside the deck
 *  (TASK-76): opened over the slide rather than left inert. Kept apart from
 *  `lib/deck` so the Slides view and the status bar read the mark without
 *  loading the renderer. */
import { kindFromName } from './file';
import { type RefResolver, rewriteRef } from './html-doc';
import { basename } from './path';

export type SlideMediaKind = 'image' | 'video';

export interface SlideMedia {
  kind: SlideMediaKind;
  /** The `asset:` URL mallow built from the link's path. */
  src: string;
}

/** The attributes the renderer puts on a qualifying `<a>`. A deck cannot write
 *  them itself, since a deck renders with `html: false`. */
export const SLIDE_MEDIA_KIND_ATTR = 'data-media-kind';
export const SLIDE_MEDIA_SRC_ATTR = 'data-media-src';

/** What a slide link opens, or `null` for every link that keeps the preview's
 *  rule. Only a path relative to the deck qualifies, resolved by the deck
 *  images' rule (decision-17 §2) — so an `asset:` URL or an `asset.localhost`
 *  host the deck wrote is never one, and mallow stays the only author of the
 *  `asset:` URL a slide loads (§1). */
export function slideMediaLink(href: string, images: RefResolver | undefined): SlideMedia | null {
  if (!images) {
    return null;
  }
  const kind = kindFromName(href.trim().replace(/[?#].*/, ''));
  if (kind !== 'image' && kind !== 'video') {
    return null;
  }
  const src = rewriteRef(href, images);
  return src === null ? null : { kind, src };
}

/** The mark on an element, read back where the Slides view handles a click and
 *  where the status bar describes the link. */
export function readSlideMedia(anchor: Element): SlideMedia | null {
  const kind = anchor.getAttribute(SLIDE_MEDIA_KIND_ATTR);
  const src = anchor.getAttribute(SLIDE_MEDIA_SRC_ATTR);
  if ((kind !== 'image' && kind !== 'video') || !src) {
    return null;
  }
  return { kind, src };
}

/** The file name a link points at, decoded, for naming the overlay. */
export function slideMediaName(href: string): string {
  const path = href.trim().replace(/[?#].*/, '');
  try {
    return basename(decodeURIComponent(path));
  } catch {
    return basename(path);
  }
}
