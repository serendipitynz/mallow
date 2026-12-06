import { afterEach, describe, expect, it, vi } from 'vitest';
import { frameCodeBlock, PENDING_CODE_BLOCK, type RenderResult, renderMarkdown, setCustomEmoji } from './markdown';

// Headroom for the first render, which boots the Shiki highlighter (WASM +
// grammars) and can exceed the 5s default on a cold or slow machine. Set for
// this file rather than in vitest.config.ts so a hung test in any other suite
// still fails in 5s, and not as a third argument on each `it`: the formatter
// expands a three-argument call across lines, doubling every test below.
vi.setConfig({ testTimeout: 20_000 });

describe('renderMarkdown — untrusted-input security boundary', () => {
  it('escapes a raw <script> block instead of emitting live DOM', async () => {
    const { html } = await renderMarkdown('# t\n\n<script>alert(1)</script>\n');
    expect(html).not.toMatch(/<script\b/i);
    expect(html).toContain('&lt;script&gt;');
  });

  it('escapes an inline <img onerror=...> instead of emitting a live element', async () => {
    const { html } = await renderMarkdown('before <img src=x onerror=alert(1)> after\n');
    expect(html).not.toMatch(/<img\b/i);
    expect(html).toContain('&lt;img');
  });

  it('does not turn a javascript: link into a clickable href', async () => {
    const { html } = await renderMarkdown('[x](javascript:alert(1))\n');
    expect(html).not.toMatch(/href=["']?javascript:/i);
    // validateLink rejects the scheme, so markdown-it leaves it as plain text.
    expect(html).not.toMatch(/<a\b/i);
  });

  it('drops a data:text/html link href', async () => {
    const { html } = await renderMarkdown('[x](data:text/html,<script>alert(1)</script>)\n');
    expect(html).not.toMatch(/href=["']?data:text\/html/i);
  });

  it('drops a vbscript: link href', async () => {
    const { html } = await renderMarkdown('[x](vbscript:msgbox(1))\n');
    expect(html).not.toMatch(/href=["']?vbscript:/i);
  });
});

describe('renderMarkdown — normal rendering still works', () => {
  it('renders headings, bold, and lists', async () => {
    const { html } = await renderMarkdown('# Title\n\n**bold** text\n\n- a\n- b\n');
    expect(html).toMatch(/<h1[^>]*>Title<\/h1>/);
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<li>a</li>');
  });

  it('renders GFM alerts', async () => {
    const { html } = await renderMarkdown('> [!NOTE]\n> hello\n');
    expect(html).toMatch(/markdown-alert/);
  });

  it('loads the grammar of a fence when a document first asks for it', async () => {
    await renderMarkdown('```json\n{}\n```\n');
    const { html } = await renderMarkdown('```rust\nfn main() {}\n```\n');
    expect(html).toContain('language-rust');
  });

  it('highlights a fence continuing a list item before any document loaded its grammar', async () => {
    const { html } = await renderMarkdown('1. Build it\n\n    ```swift\n    let a = 1\n    ```\n');
    expect(html).toContain('language-swift');
  });

  it('highlights a fence named by an alias of a curated language', async () => {
    const { html } = await renderMarkdown('```sh\nls -la\n```\n');
    expect(html).toContain('language-sh');
  });

  it('shows a language outside the curated set as plain text', async () => {
    const { html } = await renderMarkdown('```haskell\nmain = pure ()\n```\n');
    expect(html).toContain('language-text');
  });

  it('highlights fenced code blocks with Shiki', async () => {
    const { html } = await renderMarkdown('```js\nconst a = 1;\n```\n');
    expect(html).toMatch(/<pre class="shiki/);
  });

  it('rewrites a mermaid fence to <pre class="mermaid"> with escaped content', async () => {
    const { html } = await renderMarkdown('```mermaid\ngraph TD;A--><B>;\n```\n');
    expect(html).toContain('<pre class="mermaid">');
    expect(html).not.toMatch(/<pre class="shiki/);
    expect(html).toContain('&lt;B&gt;');
  });

  it('renders front-matter as a table above the body', async () => {
    const { html } = await renderMarkdown('---\ntitle: Hello\ncount: 3\n---\n# Body\n');
    expect(html).toMatch(/doc-frontmatter/);
    expect(html).toContain('Hello');
    expect(html).toMatch(/<h1[^>]*>Body<\/h1>/);
  });

  it('keeps normal markdown images', async () => {
    const { html } = await renderMarkdown('![alt](https://example.com/x.png)\n');
    expect(html).toMatch(/<img[^>]+src="https:\/\/example\.com\/x\.png"/);
  });

  it('keeps allowed data:image links', async () => {
    const { html } = await renderMarkdown('[x](data:image/png;base64,AAAA)\n');
    expect(html).toContain('href="data:image/png;base64,AAAA"');
  });

  it('autolinks bare http(s) URLs (linkify)', async () => {
    const { html } = await renderMarkdown('see https://example.com here\n');
    expect(html).toMatch(/<a[^>]+href="https:\/\/example\.com"/);
  });

  it('still autolinks a schemeless domain, which linkify-it 6 stopped doing by default', async () => {
    const { html } = await renderMarkdown('see example.com and www.example.com\n');
    expect(html).toContain('<a href="http://example.com">example.com</a>');
    expect(html).toContain('<a href="http://www.example.com">www.example.com</a>');
  });

  it('does not autolink a bare file name whose extension is a country code', async () => {
    const names = [
      'README.md',
      'AGENTS.ja.md',
      'main.rs',
      'build.sh',
      'setup.py',
      'configure.ac',
      'logo.ai',
      'Makefile.am',
      'util.cc',
      'config.h.in',
      'rules.mk',
      'parser.ml',
      'view.mm',
      'tool.pl',
      'Tool.pm',
      'figure.ps',
      'libfoo.so',
      'main.tf',
      'NOTES.MD',
    ];
    const { html } = await renderMarkdown(`${names.join(' ')} README.md#usage README.md:12\n`);
    expect(html).not.toContain('<a ');
  });

  it('still autolinks a domain, www. under an excluded TLD, and anything with a scheme', async () => {
    const { html } = await renderMarkdown(
      'example.com www.example.com example.jp www.example.jp www.example.md http://README.md https://example.md/x\n',
    );
    expect(html).toContain('<a href="http://example.com">example.com</a>');
    expect(html).toContain('<a href="http://www.example.com">www.example.com</a>');
    expect(html).toContain('<a href="http://example.jp">example.jp</a>');
    expect(html).toContain('<a href="http://www.example.jp">www.example.jp</a>');
    expect(html).toContain('<a href="http://www.example.md">www.example.md</a>');
    expect(html).toContain('<a href="http://README.md">http://README.md</a>');
    expect(html).toContain('<a href="https://example.md/x">https://example.md/x</a>');
  });

  it('still autolinks a bare email address under an excluded TLD', async () => {
    const { html } = await renderMarkdown('mail user@example.md\n');
    expect(html).toContain('<a href="mailto:user@example.md">user@example.md</a>');
  });

  it('keeps a link written after a bare file name in the same text', async () => {
    const { html } = await renderMarkdown('see README.md or example.com\n');
    expect(html).toContain('see README.md or <a href="http://example.com">example.com</a>');
  });

  it('ends an autolinked URL at CJK punctuation', async () => {
    const { html } = await renderMarkdown('（https://example.com/a）。\n');
    expect(html).toContain('<a href="https://example.com/a">https://example.com/a</a>）。');
  });

  it('does not autolink the host behind a user-info part', async () => {
    const { html } = await renderMarkdown('https://trusted.example@evil.example/x\n');
    expect(html).not.toMatch(/href="[^"]*evil\.example/);
  });

  it('renders GFM task lists as disabled checkboxes', async () => {
    const { html } = await renderMarkdown('- [ ] ToDo\n- [x] Done\n');
    expect(html).toContain('<ul class="contains-task-list">');
    expect(html).toMatch(
      /<li class="task-list-item"><input class="task-list-item-checkbox" type="checkbox" disabled aria-label="ToDo">ToDo/,
    );
    expect(html).toMatch(/type="checkbox" disabled checked aria-label="Done">Done/);
    // The class is added once per list, not once per item.
    expect(html.match(/contains-task-list/g)).toHaveLength(1);
  });

  it('names each checkbox with its own task text', async () => {
    const { html } = await renderMarkdown('- [ ] write **docs**\n');
    // The name is the task itself, not a generic "incomplete task".
    expect(html).toContain('aria-label="write docs"');
  });

  it('names a linked task without wrapping the link in a label', async () => {
    const { html } = await renderMarkdown('- [ ] review [PR #12](https://example.com)\n');
    // A <label> must not contain interactive content, so the link stays outside
    // any labelling element; the name uses the link text, not the URL.
    expect(html).not.toMatch(/<label\b/);
    expect(html).toContain('aria-label="review PR #12"');
    expect(html).toMatch(/<a[^>]+href="https:\/\/example\.com"/);
  });

  it('escapes quotes in the generated accessible name', async () => {
    const { html } = await renderMarkdown('- [ ] say "hi" & <bye>\n');
    expect(html).toContain('aria-label="say &quot;hi&quot; &amp; &lt;bye&gt;"');
  });

  it('accepts a tab inside the task marker', async () => {
    const { html } = await renderMarkdown('- [\t] tab-inside\n');
    expect(html).toMatch(/type="checkbox" disabled aria-label="tab-inside">tab-inside/);
    expect(html).not.toContain('[');
  });

  it('renders task items in an ordered list too', async () => {
    const { html } = await renderMarkdown('1. [x] first\n');
    expect(html).toContain('<ol class="contains-task-list">');
    expect(html).toMatch(/type="checkbox" disabled checked aria-label="first">first/);
  });

  it('leaves a non-task list item untouched', async () => {
    const { html } = await renderMarkdown('- [link](https://example.com)\n- [not a task]x\n');
    expect(html).not.toContain('task-list-item');
    expect(html).not.toMatch(/<input\b/);
  });

  it('collects a heading outline', async () => {
    const { headings } = await renderMarkdown('# A\n\n## B\n\n### C\n');
    expect(headings.map((h) => [h.depth, h.text])).toEqual([
      [1, 'A'],
      [2, 'B'],
      [3, 'C'],
    ]);
  });
});

describe('renderMarkdown — the frame and copy button of a code block (TASK-74)', () => {
  it('puts a highlighted block in its frame, with the copy button after the <pre>', async () => {
    const { html } = await renderMarkdown('```js\nconst a = 1;\n```\n');
    expect(html).toMatch(
      /^<div class="code-block"><pre class="shiki[\s\S]*<\/pre><button type="button" class="code-block__copy" aria-label="コードをコピー" title="コピー"><svg[\s\S]*<\/svg><\/button><\/div>\n$/,
    );
  });

  it('frames a block inside a list item too', async () => {
    const { html } = await renderMarkdown('- item\n\n  ```js\n  x\n  ```\n');
    expect(html).toMatch(/<li>[\s\S]*<div class="code-block"><pre class="shiki/);
  });

  it('frames a block shown as plain text', async () => {
    const { html } = await renderMarkdown('```haskell\nmain = pure ()\n```\n');
    expect(html).toMatch(/<div class="code-block"><pre class="shiki[^"]*"[^>]*><code[^>]*language-text/);
  });

  it('leaves a mermaid diagram without a frame', async () => {
    const { html } = await renderMarkdown('```mermaid\ngraph TD;A-->B;\n```\n');
    expect(html).not.toContain('code-block');
  });

  it('returns any fence output that is not a Shiki block as it came', () => {
    expect(frameCodeBlock('<pre class="mermaid">x</pre>\n')).toBe('<pre class="mermaid">x</pre>\n');
    expect(frameCodeBlock('<pre><code>x</code></pre>\n')).toBe('<pre><code>x</code></pre>\n');
    expect(frameCodeBlock('')).toBe('');
  });
});

const PENDING_BLOCK =
  /<pre class="shiki shiki-pending" tabindex="0"(?: data-lang="([^"]*)")?(?: data-attrs="([^"]*)")?><code>([\s\S]*?)<\/code><\/pre>/g;

const ENTITIES: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&amp;': '&' };

function unescapeHtml(s: string): string {
  return s.replace(/&(?:lt|gt|quot|amp);/g, (entity) => ENTITIES[entity]);
}

/** What `lib/deferred-highlight` does to every pending block, done on the HTML:
 *  the block's text, language and info string handed to `highlightCode`. */
function highlightPending({ html, highlightCode }: RenderResult): string {
  return html.replace(PENDING_BLOCK, (_, lang = '', attrs = '', code) =>
    highlightCode(unescapeHtml(code), unescapeHtml(lang), unescapeHtml(attrs)),
  );
}

describe('renderMarkdown — code blocks left for highlighting after the article is shown (TASK-78)', () => {
  it('leaves a block as its plain text, in its frame with its copy button', async () => {
    const { html } = await renderMarkdown('```js\nconst a = 1 < 2;\n```\n', { deferHighlight: true });
    expect(html).toMatch(
      /^<div class="code-block"><pre class="shiki shiki-pending" tabindex="0" data-lang="js"><code>const a = 1 &lt; 2;<\/code><\/pre><button type="button" class="code-block__copy"/,
    );
  });

  it('keeps the rest of the info string, and leaves a block without a language unnamed', async () => {
    const { html } = await renderMarkdown('```ts title="a&b"\nx\n```\n\n```\ny\n```\n', { deferHighlight: true });
    expect(html).toContain('data-lang="ts" data-attrs="title=&quot;a&amp;b&quot;"><code>x</code>');
    expect(html).toContain('tabindex="0"><code>y</code>');
  });

  it('still rewrites a mermaid fence for the diagram renderer', async () => {
    const { html } = await renderMarkdown('```mermaid\ngraph TD;A-->B;\n```\n', { deferHighlight: true });
    expect(html).toContain('<pre class="mermaid">');
    expect(html).not.toContain(PENDING_CODE_BLOCK);
  });

  // The equivalence the deferral rests on: a block highlighted after the article
  // is shown is the block the render would have written, so nothing about it —
  // its height included — depends on when it was highlighted.
  it('highlights a pending block into what the render writes without deferring', async () => {
    const source = [
      '```js\nconst a = "<b>" && 1;\n```',
      '```rust\nfn main() {}\n\n\n```',
      '```haskell\nmain = pure ()\n```',
      '```\nno language\n```',
      '```ts {1,3} title="x"\nlet x = 1;\n```',
      '```js\n```',
      '- item\n\n  ```sh\n  ls -la\n  ```',
      '> ```json\n> {"a": 1}\n> ```',
      // Unclosed at the end of the file, so its text has no ending newline to drop.
      '```js\nlast()',
    ].join('\n\n');
    const eager = await renderMarkdown(source);
    const deferred = await renderMarkdown(source, { deferHighlight: true });
    expect(deferred.html).not.toBe(eager.html);
    expect(highlightPending(deferred)).toBe(eager.html);
  });

  it('highlights without deferring unless asked to', async () => {
    const { html } = await renderMarkdown('```js\nx\n```\n');
    expect(html).not.toContain(PENDING_CODE_BLOCK);
  });
});

// The class is what lets an image alone in its paragraph take the article
// column while one inside a sentence stays in the prose (decision-15 §2).
describe('renderMarkdown — an image alone in its paragraph', () => {
  it('marks a top-level paragraph holding only an image', async () => {
    const { html } = await renderMarkdown('![wide](x.png)\n');
    expect(html).toMatch(/<p class="lone-image"><img/);
  });

  it('marks one whose image is a link', async () => {
    const { html } = await renderMarkdown('[![wide](x.png)](https://example.com)\n');
    expect(html).toMatch(/<p class="lone-image"><a /);
  });

  it('leaves an image inside a sentence as prose', async () => {
    const { html } = await renderMarkdown('See ![inline](x.png) here.\n');
    expect(html).not.toContain('lone-image');
  });

  it('leaves two images on one line as prose', async () => {
    const { html } = await renderMarkdown('![a](a.png) ![b](b.png)\n');
    expect(html).not.toContain('lone-image');
  });

  it('leaves an image inside a list item or a quote in that block', async () => {
    const { html } = await renderMarkdown('- ![a](a.png)\n\n  more\n\n> ![b](b.png)\n');
    expect(html).not.toContain('lone-image');
  });
});

// A stand-in for `convertFileSrc` that shows which path it was handed, so a
// test reads the resolved path rather than one platform's URL encoding of it.
const images = { dir: '/notes/docs', toAssetUrl: (path: string) => `asset-test:${path}` };

describe('renderMarkdown — images relative to the document (decision-17)', () => {
  it.each([
    ['media/logo@2x.png', '/notes/docs/media/logo@2x.png'],
    ['./x.png', '/notes/docs/x.png'],
    ['../x.png', '/notes/x.png'],
    ['my%20pic.png', '/notes/docs/my pic.png'],
    ['<my pic.png>', '/notes/docs/my pic.png'],
    ['日本語.png', '/notes/docs/日本語.png'],
    ['x.png?v=1#top', '/notes/docs/x.png'],
  ])('resolves %s against the directory it is given', async (written, resolved) => {
    const { html } = await renderMarkdown(`![a](${written})\n`, { images });
    expect(html).toContain(`src="asset-test:${resolved}"`);
  });

  it('resolves against a Windows directory with its own separator', async () => {
    const win = { dir: 'C:\\notes\\docs', toAssetUrl: (path: string) => `asset-test:${path}` };
    const { html } = await renderMarkdown('![a](../media/x.png)\n', { images: win });
    expect(html).toContain('src="asset-test:C:\\notes\\media\\x.png"');
  });

  it.each([
    ['https://example.com/x.png'],
    ['//example.com/x.png'],
    ['data:image/png;base64,AAAA'],
    ['/abs/x.png'],
    ['C:/dir/x.png'],
    ['C:%5Cdir%5Cx.png'],
  ])('leaves %s as written', async (written) => {
    const { html } = await renderMarkdown(`![a](${written})\n`, { images });
    expect(html).toContain(`src="${written}"`);
  });

  it('leaves a relative path as written when no resolver is given', async () => {
    const { html } = await renderMarkdown('![a](media/x.png)\n');
    expect(html).toContain('src="media/x.png"');
  });

  it('rewrites an image inside a link without touching the link', async () => {
    const { html } = await renderMarkdown('[![a](x.png)](other.md)\n', { images });
    expect(html).toContain('href="other.md"');
    expect(html).toContain('src="asset-test:/notes/docs/x.png"');
  });

  it('keeps the rest of the document when one image is unresolvable', async () => {
    const { html } = await renderMarkdown('# T\n\n![a](/missing.png)\n\nafter\n', { images });
    expect(html).toContain('<p>after</p>');
  });
});

describe('renderMarkdown — an asset: URL the document wrote itself (decision-17)', () => {
  it.each([
    ['asset://localhost/%2Ftmp%2Fx.png'],
    ['ASSET://localhost/x.png'],
    ['http://asset.localhost/C%3A%5Cx.png'],
    ['https://ASSET.localhost./x.png'],
    ['//asset.localhost/C%3A%5Cnotes%5Cx.png'],
  ])('emits %s as an image with no src', async (written) => {
    for (const options of [{}, { images }]) {
      const { html } = await renderMarkdown(`![kept alt](${written})\n`, options);
      expect(html).toMatch(/<img alt="kept alt">/);
      expect(html).not.toContain('asset.localhost');
      expect(html).not.toMatch(/asset:\/\//i);
    }
  });

  it('leaves a host that only contains asset.localhost alone', async () => {
    const { html } = await renderMarkdown('![a](https://asset.localhost.example.com/x.png)\n');
    expect(html).toContain('src="https://asset.localhost.example.com/x.png"');
  });
});

describe('renderMarkdown — emoji', () => {
  afterEach(() => setCustomEmoji(null));

  it('wraps a built-in emoji so the colour emoji font can be targeted', async () => {
    const { html } = await renderMarkdown('done :ok:\n');
    // Without the wrapper the JP body font supplies U+1F197 as a monochrome glyph.
    expect(html).toContain('<span class="emoji">\u{1F197}</span>');
  });

  it('leaves an unknown shortcode as literal text', async () => {
    const { html } = await renderMarkdown(':tmnf: nope\n');
    expect(html).toContain(':tmnf:');
    expect(html).not.toContain('class="emoji"');
  });

  it('substitutes a custom unicode shortcode', async () => {
    setCustomEmoji({ unicode: { 'flag-nz': '\u{1F1F3}\u{1F1FF}' }, images: {} });
    const { html } = await renderMarkdown(':flag-nz: kia ora\n');
    expect(html).toContain('<span class="emoji">\u{1F1F3}\u{1F1FF}</span>');
  });

  it('renders a custom image shortcode as an inline image', async () => {
    setCustomEmoji({ unicode: {}, images: { tmnf: 'asset://localhost/tmnf.png' } });
    const { html } = await renderMarkdown(':tmnf: rinse-dev\n');
    expect(html).toContain('<img class="emoji emoji--custom" src="asset://localhost/tmnf.png" alt=":tmnf:"');
  });

  it('does not take a custom image shortcode alone on its line for a wide image', async () => {
    setCustomEmoji({ unicode: {}, images: { tmnf: 'asset://localhost/tmnf.png' } });
    const { html } = await renderMarkdown(':tmnf:\n');
    expect(html).not.toContain('lone-image');
  });

  it('matches adjacent shortcodes with hyphens in their names', async () => {
    setCustomEmoji({ unicode: {}, images: { progress: 'asset://p.png', 'male-support': 'asset://m.png' } });
    const { html } = await renderMarkdown(':progress::male-support: both\n');
    expect(html).toContain('src="asset://p.png"');
    expect(html).toContain('src="asset://m.png"');
    // Both were consumed — nothing of the run survives as literal text.
    expect(html).toMatch(/^<p><img[^>]*><img[^>]*> both<\/p>/);
  });

  it('keeps built-in shortcodes working alongside custom ones', async () => {
    setCustomEmoji({ unicode: {}, images: { tmnf: 'asset://tmnf.png' } });
    const { html } = await renderMarkdown(':ok: :tmnf:\n');
    expect(html).toContain('<span class="emoji">\u{1F197}</span>');
    expect(html).toContain('src="asset://tmnf.png"');
  });

  it('names a task-list checkbox with the shortcode for an image emoji', async () => {
    setCustomEmoji({ unicode: {}, images: { tmnf: 'asset://tmnf.png' } });
    const { html } = await renderMarkdown('- [x] :tmnf: ship it\n');
    expect(html).toContain('aria-label=":tmnf: ship it"');
  });

  it('leaves an Object.prototype name undefined when the set does not define it', async () => {
    setCustomEmoji({ unicode: {}, images: { tmnf: 'asset://tmnf.png' } });
    const { html } = await renderMarkdown(':constructor: :toString:\n');
    expect(html).toContain(':constructor:');
    expect(html).toContain(':toString:');
    expect(html).not.toMatch(/<img\b/);
  });

  it('renders a shortcode that shares its name with an Object.prototype member', async () => {
    setCustomEmoji({ unicode: { toString: '\u{1F44D}' }, images: { constructor: 'asset://c.png' } });
    const { html } = await renderMarkdown(':constructor: :toString:\n');
    expect(html).toContain('src="asset://c.png"');
    // A plain-object image lookup for `toString` would hit Object.prototype and
    // emit an <img> whose src is that function's source text.
    expect(html).toContain('<span class="emoji">\u{1F44D}</span>');
    expect(html).not.toContain('native code');
  });

  it('drops a custom set again when cleared', async () => {
    setCustomEmoji({ unicode: {}, images: { tmnf: 'asset://tmnf.png' } });
    setCustomEmoji(null);
    const { html } = await renderMarkdown(':tmnf:\n');
    expect(html).toContain(':tmnf:');
    expect(html).not.toMatch(/<img\b/);
  });
});
