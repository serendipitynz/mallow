import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  assertMarkersAreAbsentFromFixture,
  columnStrips,
  judgeDeckPaper,
  judgePaper,
  markersPresent,
  medianCjkAdvance,
  parseBboxPages,
  parseBboxWords,
  SHELL_MARKERS,
  SLIDE_MARKERS,
  textExtentX,
  WIDE_TABLE_EDGE_MARKERS,
  webView2ChromeFound,
  wordsPastRightEdge,
} from './measure.mjs';

const here = dirname(fileURLToPath(import.meta.url));

function word(page, text, box = {}) {
  return { page, text, x0: 0, y0: 0, x1: 10, y1: 10, ...box };
}

/** A word of CJK characters set at `advance` points per character. */
function cjk(page, text, advance, box = {}) {
  return word(page, text, { x1: [...text].length * advance, ...box });
}

describe('parseBboxWords', () => {
  const xml = `<doc>
<page width="595" height="842">
<word xMin="45.35" yMin="60.00" xMax="90.35" yMax="75.72">hello</word>
<word xMin="95.00" yMin="60.00" xMax="120.00" yMax="78.00">&amp;world</word>
</page>
<page width="595" height="842">
<word xMin="45.35" yMin="60.00" xMax="60.00" yMax="70.00">second</word>
</page>
</doc>`;

  // The page a word sits on is not in the word element, so losing the page
  // boundaries would silently measure page 1 as if it were the whole document.
  it('carries the page each word sits on', () => {
    expect(parseBboxWords(xml).map((w) => [w.page, w.text])).toEqual([
      [1, 'hello'],
      [1, '&world'],
      [2, 'second'],
    ]);
  });

  it('carries the width of the page each word sits on', () => {
    expect(parseBboxWords(xml).map((w) => w.pageWidth)).toEqual([595, 595, 595]);
  });

  it('reads the box back as numbers', () => {
    expect(parseBboxWords(xml)[0]).toMatchObject({ x0: 45.35, y0: 60, x1: 90.35, y1: 75.72 });
  });

  it('answers an empty document with no words rather than throwing', () => {
    expect(parseBboxWords('<doc></doc>')).toEqual([]);
  });
});

describe('medianCjkAdvance', () => {
  it('is the median width per character of the CJK words, over the whole document', () => {
    const words = [
      cjk(1, '表題', 20),
      cjk(2, '本文', 12),
      cjk(3, 'です。', 12.5),
      cjk(4, '最後', 13),
      cjk(4, '節', 11),
    ];
    expect(medianCjkAdvance(words)).toBe(12.5);
  });

  // Latin letters differ in width, so their per-character width moves with
  // whichever words a page carries; a mixed word carries that too.
  it('leaves out Latin and mixed words', () => {
    const words = [cjk(2, '本文', 12), word(2, 'Il', { x1: 4 }), word(2, '13. 最後の節', { x1: 200 })];
    expect(medianCjkAdvance(words)).toBe(12);
  });

  it('counts kana, CJK punctuation, full-width forms and the Kangxi radicals pdftotext returns', () => {
    const words = [cjk(2, 'カタカナー', 12), cjk(2, 'ひらがな、', 12), cjk(2, '（全角）', 12), cjk(2, '本⽂', 12)];
    expect(medianCjkAdvance(words)).toBe(12);
  });

  // TASK-48: WebView2 156 / Skia m156 wrote shorter word boxes into the Windows
  // paper while every word kept its x position and width.
  it('does not move when only the height of the word boxes changes', () => {
    const before = [cjk(2, '本文', 12, { y0: 100, y1: 115.45 })];
    const after = [cjk(2, '本文', 12, { y0: 101.1, y1: 114.33 })];
    expect(medianCjkAdvance(after)).toBe(medianCjkAdvance(before));
  });

  it('is null for a paper with no CJK words, rather than 0', () => {
    expect(medianCjkAdvance([word(2, 'body')])).toBeNull();
  });
});

describe('textExtentX', () => {
  it('spans the leftmost and rightmost word on the page', () => {
    const words = [word(2, 'a', { x0: 45.4, x1: 100 }), word(2, 'b', { x0: 200, x1: 549.9 })];
    expect(textExtentX(words, 2)).toEqual({ min: 45.4, max: 549.9 });
  });
});

describe('the shell markers', () => {
  /* The instrument checking itself. `プレビュー`, `エクスプローラ` and `設定` are
     absent from the list because the fixture's own prose carries them, and this
     is what stops either side drifting back into a marker that proves nothing. */
  it('do not appear in the fixture the paper is made from', () => {
    const fixture = readFileSync(resolve(here, 'print-pagebreaks.md'), 'utf8');
    expect(markersPresent(fixture, SHELL_MARKERS)).toEqual([]);
    expect(() => assertMarkersAreAbsentFromFixture(fixture)).not.toThrow();
  });

  it('refuse to measure against a document that carries one', () => {
    expect(() => assertMarkersAreAbsentFromFixture('… the Outline button …')).toThrow(/cannot prove anything/);
  });
});

describe('webView2ChromeFound', () => {
  it('finds the footer URL and the page number', () => {
    expect(webView2ChromeFound([word(1, 'file:///C:/x.md'), word(1, '1/12')])).toEqual([
      'file:///',
      'page number 1/12',
    ]);
  });

  /* The fixture contains tokens like `m3/3o`, so a substring match for N/M would
     report WebView2's footer on a clean paper. */
  it('does not read a page number out of the middle of a word', () => {
    expect(webView2ChromeFound([word(1, 'm3/3o'), word(1, 'A7/4c')])).toEqual([]);
  });
});

describe('columnStrips', () => {
  it('reads the words sharing a left edge top to bottom', () => {
    const strips = columnStrips([
      word(1, 'b', { x0: 50.2, y0: 20 }),
      word(1, 'x', { x0: 10 }),
      word(1, 'a', { x0: 49.9 }),
    ]);
    expect(strips).toEqual(['ab', 'x']);
  });

  // A row straddling a page break leaves the head of a value on one page and its
  // tail at the top of the next.
  it('carries on across a page break', () => {
    const strips = columnStrips([word(2, 'G', { x0: 50, y0: 40 }), word(1, 'EDGE', { x0: 50, y0: 760 })]);
    expect(strips).toEqual(['EDGEG']);
  });
});

describe('wordsPastRightEdge', () => {
  it('takes a word ending past its page and leaves one ending at the edge', () => {
    const inside = word(1, 'in', { x0: 500, x1: 595.3, pageWidth: 595 });
    const past = word(1, 'out', { x0: 590, x1: 600, pageWidth: 595 });
    expect(wordsPastRightEdge([inside, past])).toEqual([past]);
  });

  it('does not judge a word whose page width is unknown', () => {
    expect(wordsPastRightEdge([word(1, 'x', { x1: 9999 })])).toEqual([]);
  });
});

describe('judgePaper', () => {
  const edge = WIDE_TABLE_EDGE_MARKERS.map((marker) => word(3, marker, { x0: 500, x1: 530, pageWidth: 595 }));
  const words = [word(1, '§1'), cjk(2, '本文', 12.81), ...edge, word(3, `13. 最後の節`)];
  const base = {
    os: 'macos',
    bytes: 290_000,
    maxBytes: 10 * 1024 * 1024,
    pages: 14,
    pageSize: '595 x 842 pts (A4)',
    words,
    key: 'macos',
    baseline: { macos: { cjkAdvance: 12.81 } },
  };

  function check(result, id) {
    return result.checks.find((entry) => entry.id === id);
  }

  it('passes a paper that reaches its end at the right size', () => {
    const result = judgePaper(base);
    expect(result.ok).toBe(true);
    expect(check(result, 'scale').ok).toBe(true);
  });

  // The failure the print route had: the page count looked plausible and the tail
  // was simply not there.
  it('fails a paper whose last section is missing', () => {
    const result = judgePaper({ ...base, words: words.slice(0, 2) });
    expect(result.ok).toBe(false);
    expect(check(result, 'reaches-last-section').ok).toBe(false);
  });

  it('fails a paper carrying the app shell, and names what it found', () => {
    const result = judgePaper({ ...base, words: [...words, word(1, 'Outline')] });
    expect(check(result, 'no-app-shell')).toMatchObject({ ok: false });
    expect(check(result, 'no-app-shell').detail).toContain('Outline');
  });

  // TASK-36: the tail is there and the right-hand columns are not, which
  // `reaches-last-section` alone passes.
  it('fails a paper whose wide table lost its right-hand column, and names the values', () => {
    const lost = words.filter((w) => w.text !== 'EDGEC' && w.text !== 'EDGEH');
    const result = judgePaper({ ...base, words: lost });
    expect(check(result, 'reaches-last-section').ok).toBe(true);
    expect(check(result, 'wide-table-in-full').ok).toBe(false);
    expect(check(result, 'wide-table-in-full').detail).toContain('EDGEC, EDGEH');
  });

  // The other way an engine can lose a column: the text is written, but where
  // the paper is not.
  it('fails a paper with a word past the right edge even when every value is in the text', () => {
    const spilled = [...words, word(3, 'agencies', { x0: 590, x1: 640, pageWidth: 595 })];
    const result = judgePaper({ ...base, words: spilled });
    expect(check(result, 'wide-table-in-full').ok).toBe(false);
    expect(check(result, 'wide-table-in-full').detail).toContain('agencies@640.0/595');
  });

  // A squeezed column may wrap a value mid-word; that is the fix working.
  it('reads a value wrapped across two lines as present', () => {
    const wrapped = words.flatMap((w) =>
      w.text === 'EDGEA'
        ? [
            { ...w, text: 'EDG' },
            { ...w, text: 'EA', y0: 12, y1: 22 },
          ]
        : [w],
    );
    expect(check(judgePaper({ ...base, words: wrapped }), 'wide-table-in-full').ok).toBe(true);
  });

  // What macOS actually wrote: one letter per line, and the text layer putting
  // each line's other cells between them.
  it('reads a value wrapped one letter per line, interleaved with other cells, as present', () => {
    const letters = [...'EDGEA'].map((letter, line) =>
      word(3, letter, { x0: 525.6, x1: 532, y0: 600 + line * 22, y1: 615 + line * 22, pageWidth: 595 }),
    );
    const others = [0, 1, 2, 3, 4].map((line) => word(3, `cell${line}`, { x0: 154, x1: 170, y0: 600 + line * 22 }));
    const interleaved = letters.flatMap((letter, line) => [others[line], letter]);
    const rest = words.filter((w) => w.text !== 'EDGEA');
    expect(check(judgePaper({ ...base, words: [...rest, ...interleaved] }), 'wide-table-in-full').ok).toBe(true);
  });

  // The 0.847 shrink this instrument was written for.
  it('fails a paper whose type is scaled', () => {
    const scaled = [word(1, '§1'), cjk(2, '本文', 12.81 * 0.847), ...edge, word(3, '13. 最後の節')];
    expect(check(judgePaper({ ...base, words: scaled }), 'scale').ok).toBe(false);
  });

  it('accepts drift inside the tolerance, since fonts differ between machines', () => {
    const nudged = [word(1, '§1'), cjk(2, '本文', 12.5), ...edge, word(3, '13. 最後の節')];
    expect(check(judgePaper({ ...base, words: nudged }), 'scale').ok).toBe(true);
  });

  /* A platform's first run is what produces its baseline, and only after a person
     has opened that paper — so no baseline records the number and passes. */
  it('records the size without failing where the platform has no baseline', () => {
    const result = judgePaper({ ...base, os: 'linux', key: 'ci-linux', baseline: {} });
    expect(result.ok).toBe(true);
    expect(check(result, 'scale')).toMatchObject({ skipped: true });
    expect(check(result, 'scale').detail).toContain('no baseline for ci-linux');
  });

  // The 318 MB of blank pages that started this, stopped by a number.
  it('fails a runaway file', () => {
    const result = judgePaper({ ...base, bytes: 333_815_808 });
    expect(check(result, 'file-size').ok).toBe(false);
  });

  it('checks WebView2 chrome on Windows only', () => {
    const withChrome = [...words, word(1, '1/12')];
    expect(
      judgePaper({ ...base, words: withChrome, baseline: {} }).checks.some((c) => c.id === 'no-webview2-chrome'),
    ).toBe(false);
    const windows = judgePaper({ ...base, os: 'windows', key: 'ci-windows', words: withChrome, baseline: {} });
    expect(check(windows, 'no-webview2-chrome').ok).toBe(false);
  });

  it('keeps page count as a record rather than a check, since fonts paginate differently', () => {
    const result = judgePaper({ ...base, pages: 12 });
    expect(result.ok).toBe(true);
    expect(result.records.pages).toBe(12);
  });
});

/* The finding this keying exists for: a baseline taken on a laptop was being
   applied to a CI runner, whose fonts measured the same document's word height at
   21.00. Against 18.56 the 0.847 shrink measured 17.79 — 4.2% off, inside the
   tolerance — so the wrong baseline would have passed the exact defect the check
   is for. Those are word heights; the CJK advance that replaced them (TASK-48)
   still differs between environments, 12.00 on the Windows runner and 12.81 on
   the macOS and Linux runners. */
describe('a baseline belongs to the environment that produced it', () => {
  const words = (advance) => [word(1, '§1'), cjk(2, '本文', advance), word(3, '13. 最後の節')];
  const paper = (advance, key, baseline) =>
    judgePaper({
      os: 'macos',
      key,
      bytes: 1000,
      maxBytes: 10 * 1024 * 1024,
      pages: 14,
      pageSize: 'A4',
      words: words(advance),
      baseline,
    });
  const scaleOf = (result) => result.checks.find((check) => check.id === 'scale');

  it('passes the runner’s own good paper and fails its shrunk one', () => {
    const runner = { 'ci-windows': { cjkAdvance: 12.0 } };
    expect(scaleOf(paper(12.0, 'ci-windows', runner)).ok).toBe(true);
    expect(scaleOf(paper(12.0 * 0.847, 'ci-windows', runner)).ok).toBe(false);
  });

  it('does not reach for another environment’s number', () => {
    const laptopOnly = { macos: { cjkAdvance: 12.81 } };
    expect(scaleOf(paper(12.81, 'ci-macos', laptopOnly))).toMatchObject({ skipped: true });
  });
});

/* Bootstrap has to end. With no `ci-*` entries the scale check skips on every
   runner, which is right for the first paper and wrong forever after: review
   pointed out that a 0.847 regression passes while it lasts. */
describe('a required baseline cannot be skipped', () => {
  const paper = (baseline, key = 'ci-macos') =>
    judgePaper({
      os: 'macos',
      key,
      bytes: 1000,
      maxBytes: 10 * 1024 * 1024,
      pages: 14,
      pageSize: 'A4',
      words: [
        { page: 1, text: '§1', x0: 0, y0: 0, x1: 10, y1: 10 },
        cjk(2, '本文', 12.81),
        ...WIDE_TABLE_EDGE_MARKERS.map((text) => ({ page: 3, text, x0: 0, y0: 0, x1: 10, y1: 10 })),
        { page: 3, text: '13. 最後の節', x0: 0, y0: 0, x1: 10, y1: 10 },
      ],
      baseline,
    });
  const scaleOf = (result) => result.checks.find((check) => check.id === 'scale');

  it('fails when the key is required and absent', () => {
    const result = paper({ _required: ['ci-macos'] });
    expect(result.ok).toBe(false);
    expect(scaleOf(result).detail).toContain('listed as required');
  });

  // Before a person has accepted that environment's first paper there is nothing
  // to compare against, so this skips — but it must say what is not being checked.
  it('skips loudly when the key is not required yet', () => {
    const result = paper({ _required: [] });
    expect(result.ok).toBe(true);
    expect(scaleOf(result)).toMatchObject({ skipped: true });
    expect(scaleOf(result).detail).toContain('NOT CHECKED');
  });

  it('checks normally once the key has both an entry and a requirement', () => {
    const result = paper({ _required: ['ci-macos'], 'ci-macos': { cjkAdvance: 12.81 } });
    expect(scaleOf(result).ok).toBe(true);
    expect(scaleOf(result).skipped).toBeFalsy();
    expect(scaleOf(result).detail).toContain('baseline 12.81');
  });
});

describe('judgeDeckPaper', () => {
  const page = { width: 960, height: 540 };
  const slideWords = SLIDE_MARKERS.map((text, index) => ({ page: index + 1, text, x0: 0, x1: 10, pageWidth: 960 }));
  const judge = (over = {}) =>
    judgeDeckPaper({
      os: 'macos',
      bytes: 1000,
      maxBytes: 10_000,
      pages: SLIDE_MARKERS.map(() => page),
      words: slideWords,
      ...over,
    });
  const failed = (result) => result.checks.filter((check) => !check.ok).map((check) => check.id);

  it('passes one slide-sized page per slide, in order', () => {
    expect(judge().ok).toBe(true);
  });

  it('fails a deck whose slides ran onto more pages', () => {
    const result = judge({ pages: [...SLIDE_MARKERS.map(() => page), page] });
    expect(failed(result)).toEqual(['one-page-per-slide']);
  });

  it('fails slides out of order', () => {
    const words = slideWords.map((word, index) => ({ ...word, page: index === 0 ? 2 : index === 1 ? 1 : word.page }));
    expect(failed(judge({ words }))).toEqual(['slides-in-order']);
  });

  it('fails a page of another size, A4 included', () => {
    const pages = SLIDE_MARKERS.map((_, index) => (index === 2 ? { width: 595, height: 842 } : page));
    expect(failed(judge({ pages }))).toEqual(['slide-sized-pages']);
  });

  it('allows the PDF writer its rounding and no more', () => {
    expect(judge({ pages: SLIDE_MARKERS.map(() => ({ width: 960.3, height: 539.8 })) }).ok).toBe(true);
    expect(judge({ pages: SLIDE_MARKERS.map(() => ({ width: 961, height: 540 })) }).ok).toBe(false);
  });

  it('fails the app shell on the paper', () => {
    const words = [...slideWords, { page: 1, text: 'Explorer', x0: 0, x1: 10, pageWidth: 960 }];
    expect(failed(judge({ words }))).toEqual(['no-app-shell']);
  });

  it("judges WebView2's header and footer on Windows alone", () => {
    const words = [...slideWords, { page: 1, text: 'file:///C:/deck.md', x0: 0, x1: 10, pageWidth: 960 }];
    expect(judge({ words }).ok).toBe(true);
    expect(failed(judge({ os: 'windows', words }))).toEqual(['no-webview2-chrome']);
  });
});

describe('parseBboxPages', () => {
  it('reads every page with its size, a page with no words included', () => {
    const xml =
      '<doc><page width="960.000000" height="540.000000"><word xMin="1" yMin="1" xMax="2" yMax="2">a</word></page><page width="960.000000" height="540.000000"></page></doc>';
    expect(parseBboxPages(xml)).toEqual([
      { width: 960, height: 540 },
      { width: 960, height: 540 },
    ]);
  });
});

describe('the deck fixture', () => {
  it('carries every slide marker once, and no shell marker', () => {
    const fixture = readFileSync(resolve(here, 'print-slides.md'), 'utf8');
    for (const marker of SLIDE_MARKERS) {
      expect(fixture.split(marker).length - 1).toBe(1);
    }
    expect(() => assertMarkersAreAbsentFromFixture(fixture)).not.toThrow();
  });
});
