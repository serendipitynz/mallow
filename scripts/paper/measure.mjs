// The part of the paper measurement that has no I/O, so `pnpm test` can hold it.
//
// What it measures is procedure.md §3's list minus the half a machine cannot
// judge: whether the type is comfortable to read, and how a table that straddles
// a page break actually looks, stay with the person who opens the PDF. What is
// here is what a number can settle — the document reached its end, the app shell
// is absent, the type is the size it was the last time a human called the paper
// right, and the file is not the runaway that started this.

/** The UI strings that prove the app shell reached the paper.
 *
 *  **Three obvious ones are missing on purpose**: `プレビュー`, `エクスプローラ`
 *  and `設定` all appear in the fixture's own prose, so they would report a shell
 *  that is not there. `assertMarkersAreAbsentFromFixture` is what keeps that from
 *  happening again silently when either side changes — a marker that the document
 *  itself carries is a broken instrument, not a failing paper.
 *
 *  Both languages are listed because the shell follows the reader's locale and a
 *  CI runner's is not this machine's. */
export const SHELL_MARKERS = [
  'テーマを選択',
  'Select theme',
  'ソース',
  'Preview',
  'Source',
  'アウトライン',
  'Outline',
  'Explorer',
  'Settings',
  'フォルダを開く',
  'Open Folder',
];

/** The fixture's own last-page marker. `最後の節` rather than the whole heading
 *  because the glyphs a PDF gives back are not always the ones the source wrote:
 *  pdftotext returns `本⽂` (U+2F02, the Kangxi radical) for this document's
 *  `本文`, so a longer needle would fail on a paper that is perfectly fine. */
export const LAST_SECTION_MARKER = '最後の節';

/** Words as `pdftotext -bbox` reports them, with the page they sit on and that
 *  page's width — the width is what a word past the right edge is judged by.
 *
 *  The XML is read with a scanner rather than a parser because poppler's output
 *  is machine-written and flat — `<page>` elements holding `<word>` elements —
 *  and an XML dependency for that would be the only dependency this script has. */
export function parseBboxWords(xml) {
  const words = [];
  let page = 0;
  let pageWidth;
  const token =
    /<page\b[^>]*>|<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)"[^>]*>([^<]*)<\/word>/g;
  for (const match of xml.matchAll(token)) {
    if (match[0].startsWith('<page')) {
      page += 1;
      const width = match[0].match(/\bwidth="([\d.]+)"/);
      pageWidth = width ? Number(width[1]) : undefined;
      continue;
    }
    words.push({
      page,
      pageWidth,
      text: decodeEntities(match[5]),
      x0: Number(match[1]),
      y0: Number(match[2]),
      x1: Number(match[3]),
      y1: Number(match[4]),
    });
  }
  return words;
}

function decodeEntities(text) {
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}

/** A word made wholly of CJK characters: ideographs (and the Kangxi radicals
 *  pdftotext substitutes for some of them), kana, the prolonged sound mark,
 *  CJK punctuation and the full-width forms. */
const CJK_WORD =
  /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u2f00-\u2fdf\u3000-\u303f\u30fc\uff01-\uff60]+$/u;

/** The type size, read off the paper rather than computed from the CSS: the
 *  median width per character of the words made wholly of CJK characters.
 *
 *  **Horizontal, because the vertical box is not the type** (TASK-48). The height
 *  pdftotext reports for a word comes from the font metrics the PDF writer
 *  embeds, and WebView2 156 / Skia m156 shrank it from 15.45 to 13.22 on the
 *  Windows runner while every one of 1,113 words kept its x position and width.
 *  A real scale change moves both: task-27's scaled macOS paper measured 0.916
 *  of the accepted one by either reading.
 *
 *  **CJK, because a CJK glyph advances by one em in every Japanese font**, so the
 *  number is the font size itself whichever font an environment substitutes, and
 *  it does not depend on which words a page happens to carry — Latin letters
 *  differ in width, so their per-character width moves with the text. That is
 *  also why this reads the whole document rather than page 2: the page sample
 *  was there to keep headings and code from pulling the number, and a median
 *  over some 500 CJK words is not moved by the few headings among them. */
export function medianCjkAdvance(words) {
  const advances = words
    .filter((word) => CJK_WORD.test(word.text))
    .map((word) => (word.x1 - word.x0) / [...word.text].length)
    .sort((a, b) => a - b);
  if (advances.length === 0) {
    return null;
  }
  return advances[Math.floor(advances.length / 2)];
}

/** Where the text block starts and ends across the page, which is what a margin
 *  looks like from the PDF's side. */
export function textExtentX(words, page) {
  const onPage = words.filter((word) => word.page === page);
  if (onPage.length === 0) {
    return null;
  }
  return { min: Math.min(...onPage.map((w) => w.x0)), max: Math.max(...onPage.map((w) => w.x1)) };
}

/** Which of `needles` the paper carries. */
export function markersPresent(text, needles) {
  return needles.filter((needle) => text.includes(needle));
}

/** The values in the right-hand column of the fixture's nine-column table
 *  (§12), one per row. **A table wider than the page loses its right-hand
 *  columns, not its tail** (TASK-36), so `reaches-last-section` passes a paper
 *  that lost them — this is what fails it. Values rather than the header, so a
 *  column dropped from some rows and not others still shows.
 *
 *  **Letters, not digits, and that is measured**: the macOS export's text layer
 *  gives the body font's digits back as other characters (`EDGE1` read as
 *  `EDGE*`, `TASK-36` as `TASK-:=`), so a numbered marker reports a column the
 *  paper carries as missing. The print route's paper of the same page reads its
 *  digits correctly, so this belongs to the export's PDF, not to the font. */
export const WIDE_TABLE_EDGE_MARKERS = ['EDGEA', 'EDGEB', 'EDGEC', 'EDGED', 'EDGEE', 'EDGEF', 'EDGEG', 'EDGEH'];

/** How far past the page's right edge a word may end before it counts as off the
 *  paper: rounding in poppler's coordinates, not a margin. */
const RIGHT_EDGE_SLACK_PT = 0.5;

/** Words that end past their page's right edge.
 *
 *  **Both halves of the wide-table check are needed, because which one a lost
 *  column shows up in depends on the engine**: one that drops what it clips
 *  leaves the marker absent, one that writes it anyway leaves it in the text
 *  layer at an x the paper does not have. A word whose page width is unknown is
 *  not judged. */
export function wordsPastRightEdge(words) {
  return words.filter((word) => word.pageWidth !== undefined && word.x1 > word.pageWidth + RIGHT_EDGE_SLACK_PT);
}

/** WebView2 prints its own header and footer, which the reader can switch off and
 *  CSS cannot — so their absence is a Windows-only judgement rather than a
 *  universal one.
 *
 *  **A date is deliberately not looked for.** The fixture carries dates of its
 *  own, so a date detector would report the header on a clean paper. The URL and
 *  the page number are enough, and the page number is matched as a whole word:
 *  the fixture contains tokens like `m3/3o`, which a substring match would call a
 *  page number. */
export function webView2ChromeFound(words) {
  const found = [];
  const text = words.map((word) => word.text).join(' ');
  for (const url of ['file:///', 'tauri://', 'http://asset.localhost']) {
    if (text.includes(url)) {
      found.push(url);
    }
  }
  const pageNumber = words.find((word) => /^\d{1,3}\/\d{1,3}$/.test(word.text));
  if (pageNumber) {
    found.push(`page number ${pageNumber.text}`);
  }
  return found;
}

/** How far the type may drift from the size a human last called correct **on the
 *  same machine**.
 *
 *  **A baseline belongs to the environment that produced it, and the first
 *  version of this file did not say so.** It carried one number for macOS, taken
 *  from a laptop, and the CI runner's fonts make the same document measure 21.00
 *  against that 18.56. Review did the arithmetic that matters: the 0.847 shrink
 *  this task chased would measure 17.79 on that runner, which is 4.2% from 18.56
 *  — inside this tolerance. **A baseline from the wrong machine does not merely
 *  fail good paper; it passes the exact defect the check exists for.** So the key
 *  names the environment, not the platform.
 *
 *  **Those numbers are word heights, the reading TASK-48 replaced.** Under the
 *  CJK advance the laptop and the macOS and Linux runners all read 12.81, but the
 *  Windows runner reads 12.00 for the same CSS, so environments still write
 *  different sizes and the key stays.
 *
 *  5% is then wide enough that nothing but a real scale change moves it, and
 *  narrow enough that 0.847 cannot hide: against its own environment's baseline
 *  that shrink is 15% off. */
export const SCALE_TOLERANCE = 0.05;

/** The judgement itself: which checks failed, and what to record either way.
 *
 *  **Page count is a record, not a check.** 12 and 14 are this machine's fonts;
 *  a runner with different Japanese fonts paginates differently and a check on it
 *  would go red for a paper that is perfectly good.
 *
 *  A missing baseline is not a failure either — the first run on a platform is
 *  the run that produces one, and a person has to look at that paper before its
 *  number means anything. */
export function judgePaper({ os, key, bytes, maxBytes, pages, pageSize, words, baseline }) {
  const text = words.map((word) => word.text).join('');
  const spaced = words.map((word) => word.text).join(' ');
  const advance = medianCjkAdvance(words);
  const expected = baseline?.[key]?.cjkAdvance ?? null;
  const shell = markersPresent(spaced, SHELL_MARKERS);

  const checks = [
    {
      id: 'reaches-last-section',
      ok: text.includes(LAST_SECTION_MARKER),
      detail: `${LAST_SECTION_MARKER} ${text.includes(LAST_SECTION_MARKER) ? 'present' : 'MISSING — the tail was cut'}`,
    },
    {
      id: 'no-app-shell',
      ok: shell.length === 0,
      detail: shell.length === 0 ? 'no shell strings' : `shell strings on the paper: ${shell.join(', ')}`,
    },
    wideTableCheck(text, words),
    {
      id: 'file-size',
      ok: bytes <= maxBytes,
      detail: `${bytes} bytes (cap ${maxBytes})`,
    },
  ];

  if (expected === null) {
    // **A missing baseline is a hole, and it has to say so.** Skipping is right
    // during bootstrap — the first paper is what a baseline is made from — but a
    // silent skip is a check that never runs again: review pointed out that with
    // no `ci-*` entries a 0.847 regression passes on every runner. So a key the
    // file lists as required fails instead, and one that is not yet required says
    // out loud what is not being checked.
    const required = (baseline?._required ?? []).includes(key);
    checks.push({
      id: 'scale',
      ok: !required,
      skipped: !required,
      detail: required
        ? `${key} is listed as required in baseline.json but has no entry — measured ${fmt(advance)}, and nothing is checking the type size`
        : `NOT CHECKED: no baseline for ${key} yet, so a scaled paper would pass here. Measured ${fmt(advance)}; a person opens this paper and, if the type is right, adds the number and the key to baseline.json`,
    });
  } else {
    const drift = advance === null ? null : Math.abs(advance - expected) / expected;
    checks.push({
      id: 'scale',
      ok: drift !== null && drift <= SCALE_TOLERANCE,
      detail:
        advance === null
          ? 'no CJK words to measure'
          : `median CJK advance ${fmt(advance)} vs baseline ${fmt(expected)} (${(drift * 100).toFixed(1)}% off, tolerance ${SCALE_TOLERANCE * 100}%)`,
    });
  }

  if (os === 'windows') {
    const chrome = webView2ChromeFound(words);
    checks.push({
      id: 'no-webview2-chrome',
      ok: chrome.length === 0,
      detail: chrome.length === 0 ? 'no WebView2 header or footer' : `WebView2 header/footer: ${chrome.join(', ')}`,
    });
  }

  return {
    ok: checks.every((check) => check.ok),
    checks,
    records: {
      pages,
      pageSize,
      cjkAdvance: advance,
      textExtentX: textExtentX(words, 2),
      wordsOnPage2: words.filter((word) => word.page === 2).length,
      bytes,
    },
  };
}

/** The words that share a left edge, read top to bottom and on across pages.
 *
 *  **What a squeezed column needs, because the text layer reads by line, not by
 *  cell**: measured on macOS, a value wrapped one letter per line (`E`, `D`, `G`,
 *  `E`, `A`) comes back interleaved with the other cells of each line, so no
 *  joining of the stream order puts it together again. A wrapped cell's lines
 *  all start at the cell's left edge, which is what this groups on. Across
 *  pages, because a row can straddle a break — measured too, `EDGE` at the foot
 *  of one page and `G` at the head of the next. */
export function columnStrips(words) {
  const strips = new Map();
  for (const word of words) {
    const key = Math.round(word.x0);
    strips.set(key, [...(strips.get(key) ?? []), word]);
  }
  return [...strips.values()].map((strip) =>
    strip
      .sort((a, b) => a.page - b.page || a.y0 - b.y0)
      .map((word) => word.text)
      .join(''),
  );
}

/** A value is present if either reading carries it whole: the stream order, as
 *  `reaches-last-section` reads it, or a column strip. */
function wideTableCheck(text, words) {
  const strips = columnStrips(words);
  const missing = WIDE_TABLE_EDGE_MARKERS.filter(
    (marker) => !text.includes(marker) && !strips.some((strip) => strip.includes(marker)),
  );
  const past = wordsPastRightEdge(words);
  const problems = [];
  if (missing.length > 0) {
    problems.push(`right-hand column MISSING: ${missing.join(', ')}`);
  }
  if (past.length > 0) {
    const sample = past
      .slice(0, 5)
      .map((word) => `${word.text}@${word.x1.toFixed(1)}/${word.pageWidth}`)
      .join(', ');
    problems.push(`${past.length} word(s) end past the page's right edge: ${sample}`);
  }
  return {
    id: 'wide-table-in-full',
    ok: problems.length === 0,
    detail:
      problems.length === 0
        ? `all ${WIDE_TABLE_EDGE_MARKERS.length} right-hand values present, nothing past the right edge`
        : problems.join('; '),
  };
}

function fmt(value) {
  return value === null ? 'n/a' : value.toFixed(2);
}

/** The instrument checking itself before it measures: a marker that appears in
 *  the document under test would report a shell that never reached the paper. */
export function assertMarkersAreAbsentFromFixture(fixtureText) {
  const collisions = markersPresent(fixtureText, SHELL_MARKERS);
  if (collisions.length > 0) {
    throw new Error(
      `these shell markers appear in the fixture itself, so they cannot prove anything: ${collisions.join(', ')}`,
    );
  }
}

/** One marker per slide of `print-slides.md`, in slide order (TASK-77). Letters
 *  rather than digits for `WIDE_TABLE_EDGE_MARKERS`' measured reason. Finding
 *  each on its own page is what says the slides came out one per page and in
 *  order; their count is the deck's slide count. */
export const SLIDE_MARKERS = ['SLIDEA', 'SLIDEB', 'SLIDEC', 'SLIDED', 'SLIDEE'];

/** A 16:9 slide of 1280×720 CSS pixels, at 72/96 of a point to the pixel. */
export const SLIDE_PAGE_PT = { width: 960, height: 540 };

/** How far a page may be from the slide's size: rounding in the PDF writer, not
 *  a margin. */
const PAGE_SIZE_SLACK_PT = 0.5;

/** The pages as `pdftotext -bbox` reports them, each with its size — read
 *  separately from the words, since a page with no text has no word to carry
 *  its size. */
export function parseBboxPages(xml) {
  const pages = [];
  for (const match of xml.matchAll(/<page\b[^>]*>/g)) {
    const width = match[0].match(/\bwidth="([\d.]+)"/);
    const height = match[0].match(/\bheight="([\d.]+)"/);
    pages.push({ width: width ? Number(width[1]) : Number.NaN, height: height ? Number(height[1]) : Number.NaN });
  }
  return pages;
}

/** The judgement for a deck exported from its Slides view: one page per slide,
 *  in order, each the slide's own size, and nothing of the app on any of them.
 *
 *  **No type-size baseline here**: the slide is laid out at its own pixel size
 *  and the page is that size, so a scaled paper shows up as a page of the wrong
 *  size or as a slide marker on the wrong page, both of which are checked. Whether
 *  the slides' colours and grounds came out stays with whoever opens the PDF. */
export function judgeDeckPaper({ os, bytes, maxBytes, pages, words }) {
  const spaced = words.map((word) => word.text).join(' ');
  const shell = markersPresent(spaced, SHELL_MARKERS);
  const misplaced = SLIDE_MARKERS.filter(
    (marker, index) => !words.some((word) => word.page === index + 1 && word.text.includes(marker)),
  );
  const offSize = pages
    .map((page, index) => ({ ...page, number: index + 1 }))
    .filter(
      (page) =>
        !(Math.abs(page.width - SLIDE_PAGE_PT.width) <= PAGE_SIZE_SLACK_PT) ||
        !(Math.abs(page.height - SLIDE_PAGE_PT.height) <= PAGE_SIZE_SLACK_PT),
    );

  const checks = [
    {
      id: 'one-page-per-slide',
      ok: pages.length === SLIDE_MARKERS.length,
      detail: `${pages.length} pages for ${SLIDE_MARKERS.length} slides`,
    },
    {
      id: 'slides-in-order',
      ok: misplaced.length === 0,
      detail:
        misplaced.length === 0
          ? 'each slide on its own page, in order'
          : `not on their own page: ${misplaced.join(', ')}`,
    },
    {
      id: 'slide-sized-pages',
      ok: pages.length > 0 && offSize.length === 0,
      detail:
        offSize.length === 0
          ? `every page ${SLIDE_PAGE_PT.width}×${SLIDE_PAGE_PT.height}pt`
          : `pages not ${SLIDE_PAGE_PT.width}×${SLIDE_PAGE_PT.height}pt: ${offSize
              .map((page) => `${page.number} (${page.width}×${page.height})`)
              .join(', ')}`,
    },
    {
      id: 'no-app-shell',
      ok: shell.length === 0,
      detail: shell.length === 0 ? 'no shell strings' : `shell strings on the paper: ${shell.join(', ')}`,
    },
    {
      id: 'file-size',
      ok: bytes <= maxBytes,
      detail: `${bytes} bytes (cap ${maxBytes})`,
    },
  ];

  if (os === 'windows') {
    const chrome = webView2ChromeFound(words);
    checks.push({
      id: 'no-webview2-chrome',
      ok: chrome.length === 0,
      detail: chrome.length === 0 ? 'no WebView2 header or footer' : `WebView2 header/footer: ${chrome.join(', ')}`,
    });
  }

  return {
    ok: checks.every((check) => check.ok),
    checks,
    records: { pages: pages.length, pageSizes: pages, bytes },
  };
}
