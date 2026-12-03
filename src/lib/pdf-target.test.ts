import { afterEach, describe, expect, it } from 'vitest';
import {
  getPdfTarget,
  isPdfExportAvailable,
  onPdfTargetChange,
  type PdfPaper,
  type PdfTarget,
  printLayoutWidth,
  setPdfTarget,
  slidePaper,
  writeForTarget,
} from './pdf-target';

describe('the PDF target', () => {
  const releases: (() => void)[] = [];
  afterEach(() => {
    for (const release of releases.splice(0)) {
      release();
    }
  });

  it('is available while a view has registered one', () => {
    expect(isPdfExportAvailable()).toBe(false);
    const release = setPdfTarget({ paper: null });
    expect(isPdfExportAvailable()).toBe(true);
    release();
    expect(isPdfExportAvailable()).toBe(false);
  });

  /* Preview → Slides: the deck registers before the preview's cleanup runs, and
     that cleanup must not take the deck's target away. */
  it('is not cleared by the release of a target that was replaced', () => {
    const preview: PdfTarget = { paper: null };
    const deck: PdfTarget = { paper: slidePaper(1280, 720) };
    const releasePreview = setPdfTarget(preview);
    releases.push(setPdfTarget(deck));
    releasePreview();
    expect(getPdfTarget()).toBe(deck);
  });

  it('notifies on each change and not on a repeated one', () => {
    const seen: (PdfTarget | null)[] = [];
    const unsubscribe = onPdfTargetChange((t) => seen.push(t));
    const one: PdfTarget = { paper: null };
    const release = setPdfTarget(one);
    setPdfTarget(one);
    release();
    unsubscribe();
    expect(seen).toEqual([one, null]);
  });

  it('stops notifying once unsubscribed', () => {
    const seen: (PdfTarget | null)[] = [];
    onPdfTargetChange((t) => seen.push(t))();
    setPdfTarget({ paper: null })();
    expect(seen).toEqual([]);
  });
});

describe('slidePaper', () => {
  it('is the slide at 96 CSS pixels to the inch, with no margin', () => {
    expect(slidePaper(1280, 720)).toEqual({ widthPt: 960, heightPt: 540, marginPt: 0 });
    expect(slidePaper(960, 720)).toEqual({ widthPt: 720, heightPt: 540, marginPt: 0 });
  });
});

describe('writeForTarget', () => {
  it('prepares, writes on the target paper, then puts the screen back', async () => {
    const steps: string[] = [];
    const paper = slidePaper(1280, 720);
    await writeForTarget(
      {
        paper,
        prepare: async () => {
          steps.push('prepare');
          return () => steps.push('restore');
        },
      },
      async (written: PdfPaper | null) => {
        steps.push(`write ${written?.widthPt}`);
      },
    );
    expect(steps).toEqual(['prepare', 'write 960', 'restore']);
  });

  it('puts the screen back when the write fails', async () => {
    const steps: string[] = [];
    const failed = writeForTarget(
      {
        paper: null,
        prepare: async () => () => steps.push('restore'),
      },
      async () => {
        throw new Error('refused');
      },
    );
    await expect(failed).rejects.toThrow('refused');
    expect(steps).toEqual(['restore']);
  });

  it('writes nothing when the preparation fails', async () => {
    let wrote = false;
    const failed = writeForTarget(
      {
        paper: null,
        prepare: async () => {
          throw new Error('no slides');
        },
      },
      async () => {
        wrote = true;
      },
    );
    await expect(failed).rejects.toThrow('no slides');
    expect(wrote).toBe(false);
  });

  it('writes the markdown paper with no preparation', async () => {
    let written: PdfPaper | null | undefined;
    await writeForTarget({ paper: null }, async (paper) => {
      written = paper;
    });
    expect(written).toBeNull();
  });
});

describe('printLayoutWidth', () => {
  it("is WebKit's 1.25 times the paper's width in points, measured as 1200px for a 960pt page", () => {
    expect(printLayoutWidth(slidePaper(1280, 720), true)).toBe(1200);
    expect(printLayoutWidth(slidePaper(960, 720), true)).toBe(900);
  });

  it("is the slide's own width in Chromium", () => {
    expect(printLayoutWidth(slidePaper(1280, 720), false)).toBe(1280);
    expect(printLayoutWidth(slidePaper(960, 720), false)).toBe(960);
  });
});
