import { describe, expect, it } from 'vitest';
import {
  readSlideMedia,
  SLIDE_MEDIA_KIND_ATTR,
  SLIDE_MEDIA_SRC_ATTR,
  slideMediaLink,
  slideMediaName,
} from './slide-media';

const images = { dir: '/talks/deck', toAssetUrl: (path: string) => `asset://localhost/${encodeURIComponent(path)}` };
const asset = (path: string) => `asset://localhost/${encodeURIComponent(path)}`;

describe('slideMediaLink', () => {
  it('opens a video or an image beside the deck, resolved by the images rule', () => {
    expect(slideMediaLink('./cm.mov', images)).toEqual({ kind: 'video', src: asset('/talks/deck/cm.mov') });
    expect(slideMediaLink('media/clip.MP4', images)).toEqual({
      kind: 'video',
      src: asset('/talks/deck/media/clip.MP4'),
    });
    expect(slideMediaLink('../shots/a.jpg', images)).toEqual({ kind: 'image', src: asset('/talks/shots/a.jpg') });
  });

  it('reads the extension past the whitespace around the href', () => {
    expect(slideMediaLink(' cm.mov ', images)).toEqual({ kind: 'video', src: asset('/talks/deck/cm.mov') });
  });

  it('decodes the path and leaves a query or a fragment off it', () => {
    expect(slideMediaLink('%E5%8B%95%E7%94%BB.webm?t=3#x', images)).toEqual({
      kind: 'video',
      src: asset('/talks/deck/動画.webm'),
    });
  });

  it('leaves every other link to the preview rule', () => {
    expect(slideMediaLink('notes.md', images)).toBeNull();
    expect(slideMediaLink('paper.pdf', images)).toBeNull();
    expect(slideMediaLink('https://example.com/a.mp4', images)).toBeNull();
    expect(slideMediaLink('//example.com/a.png', images)).toBeNull();
    expect(slideMediaLink('/abs/a.png', images)).toBeNull();
    expect(slideMediaLink('#cm.mov', images)).toBeNull();
    expect(slideMediaLink('./cm.mov', undefined)).toBeNull();
  });

  it('never opens an asset: URL or an asset.localhost host the deck wrote (decision-17)', () => {
    expect(slideMediaLink('asset://localhost/%2Ftmp%2Fx.mov', images)).toBeNull();
    expect(slideMediaLink('http://asset.localhost/x.png', images)).toBeNull();
  });
});

describe('readSlideMedia', () => {
  const anchor = (attrs: Record<string, string>) =>
    ({ getAttribute: (name: string) => attrs[name] ?? null }) as Element;

  it('reads the mark the renderer wrote, and nothing short of it', () => {
    expect(readSlideMedia(anchor({ [SLIDE_MEDIA_KIND_ATTR]: 'video', [SLIDE_MEDIA_SRC_ATTR]: 'asset://x' }))).toEqual({
      kind: 'video',
      src: 'asset://x',
    });
    expect(readSlideMedia(anchor({ [SLIDE_MEDIA_KIND_ATTR]: 'image', [SLIDE_MEDIA_SRC_ATTR]: 'asset://y' }))).toEqual({
      kind: 'image',
      src: 'asset://y',
    });
    expect(readSlideMedia(anchor({ [SLIDE_MEDIA_KIND_ATTR]: 'pdf', [SLIDE_MEDIA_SRC_ATTR]: 'asset://x' }))).toBeNull();
    expect(readSlideMedia(anchor({ [SLIDE_MEDIA_KIND_ATTR]: 'image' }))).toBeNull();
    expect(readSlideMedia(anchor({}))).toBeNull();
  });
});

describe('slideMediaName', () => {
  it('names the file, decoded, without its query', () => {
    expect(slideMediaName('./media/%E5%8B%95%E7%94%BB.mov?t=1')).toBe('動画.mov');
    expect(slideMediaName(' cm.mov ')).toBe('cm.mov');
    expect(slideMediaName('bad%E0.png')).toBe('bad%E0.png');
  });
});
