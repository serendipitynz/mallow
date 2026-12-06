import { createHighlighter, type Highlighter, type ShikiTransformer } from 'shiki';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { highlighterFor, SHIKI_THEMES, stripPreBackground } from './shiki';
import { codeToHtmlOnce, tokenizingOnce } from './shiki-one-pass';

vi.setConfig({ testTimeout: 20_000 });

/* biome-ignore lint/suspicious/noTemplateCurlyInString: source text to highlight */
const TEMPLATES = '  const s = `${x} and ${n > 1 ? "many" : \'one\'}-${String(n).slice(0, 2)}`;';
/* biome-ignore lint/suspicious/noTemplateCurlyInString: source text to highlight */
const TEMPLATE_RETURN = '  return /a+b?/gi.test(s) ? s : `${JSON.stringify(x)}\\n`;';
/* biome-ignore lint/suspicious/noTemplateCurlyInString: source text to highlight */
const SPLIT_TEMPLATE = 'f(`${a.join(", ")}`);';

const SAMPLES: [string, string][] = [
  [
    'typescript',
    [
      '/** A doc comment',
      ' * that spans lines. */',
      'export async function f<T>(x: T, n = 0): Promise<string> {',
      '',
      TEMPLATES,
      TEMPLATE_RETURN,
      '}',
    ].join('\n'),
  ],
  ['tsx', 'const a = <div className="x" onClick={() => go(1)}>{label} &amp; more</div>;'],
  [
    'rust',
    '#[derive(Debug)]\nfn main() -> Result<(), String> {\n    let v: Vec<u8> = vec![1, 2];\n    println!("{v:?}"); // done\n    Ok(())\n}',
  ],
  ['python', 'class A(B):\n    """Doc."""\n    def f(self, *a, **k) -> None:\n        return f"{a!r}"  # x\n'],
  ['json', '{\n  "a": [1, true, null],\n  "b": { "c": "d" }\n}'],
  // A line ending in whitespace, which stays the line's last token.
  ['javascript', 'let a = 1;   \nlet b = "x"  '],
  ['yaml', 'a: 1\nb:\n  - "x"\n  - y # c\n'],
  ['bash', 'for f in *.md; do\n  echo "$f" | grep -c "x" > /dev/null || exit 1\ndone'],
  ['css', '@media (width > 1px) {\n  .a:hover > b::after { color: #fff !important; }\n}'],
  [
    'html',
    '<!doctype html>\n<style>\n  a { color: red; }\n</style>\n<script>\n  const x = 1;\n</script>\n<p class="a">Hi</p>',
  ],
  [
    'markdown',
    [
      '# Title',
      '',
      'Some *emphasis*, **strong**, ~~struck~~ and `code` with a [link](https://example.com).',
      '',
      '```ts',
      'const x: number = 1;',
      '```',
      '',
      '> quote',
      '- item',
    ].join('\n'),
  ],
  ['diff', '--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new'],
];

let shiki: Highlighter;
let once: Highlighter;

beforeAll(async () => {
  shiki = await createHighlighter({
    themes: [SHIKI_THEMES.light, SHIKI_THEMES.dark],
    langs: [...SAMPLES.map(([lang]) => lang), 'javascript'],
  });
  once = tokenizingOnce(shiki);
});

/** Each character with the inline style of the span it is in, a line break as
 *  itself. */
function styledCharacters(html: string): string[] {
  const out: string[] = [];
  // Decoded after the match: a decoded `<` inside a span would end `[^<]*` there
  // and drop the span from the comparison.
  for (const match of html.matchAll(/<span class="line">|<span style="([^"]*)">([^<]*)<\/span>/g)) {
    if (match[2] === undefined) {
      out.push('\n');
      continue;
    }
    const text = match[2]
      .replace(/&#x3C;/g, '<')
      .replace(/&#x26;/g, '&')
      .replace(/&#x22;/g, '"');
    for (const ch of text) {
      out.push(`${ch} ${match[1]}`);
    }
  }
  return out;
}

describe('codeToHtmlOnce', () => {
  it.each(SAMPLES)('colours every %s character as Shiki does, in both themes', (lang, code) => {
    const theirs = styledCharacters(shiki.codeToHtml(code, { lang, themes: SHIKI_THEMES }));
    const ours = styledCharacters(codeToHtmlOnce(shiki, code, { lang, themes: SHIKI_THEMES }) ?? '');
    const text = (chars: string[]) => chars.map((c) => c[0]).join('');
    expect(text(ours)).toBe(`\n${code}`);
    expect(text(theirs)).toBe(text(ours));
    // Whitespace carries no ink, and where Shiki splits a span this does not, a
    // space can fall to the other side of the boundary.
    const inked = (chars: string[]) => chars.filter((c) => !/^\s/.test(c));
    expect(inked(ours)).toEqual(inked(theirs));
  });

  it('writes both themes into every coloured span, with the dark one as --shiki-dark', () => {
    const html = codeToHtmlOnce(shiki, 'const a = "b";', { lang: 'typescript', themes: SHIKI_THEMES }) ?? '';
    const spans = [...html.matchAll(/<span style="([^"]*)">/g)].map((m) => m[1]);
    expect(spans.length).toBeGreaterThan(0);
    for (const style of spans) {
      expect(style).toMatch(/^color:#[0-9A-F]{6};--shiki-dark:#[0-9A-F]{6}$/);
    }
  });

  it('writes the same <pre> as Shiki, and its font styles', () => {
    const code = '*em* **strong** ~~gone~~';
    const theirs = shiki.codeToHtml(code, { lang: 'markdown', themes: SHIKI_THEMES });
    const ours = codeToHtmlOnce(shiki, code, { lang: 'markdown', themes: SHIKI_THEMES }) ?? '';
    expect(ours.slice(0, ours.indexOf('<code>'))).toBe(theirs.slice(0, theirs.indexOf('<code>')));
    expect(ours).toContain('font-style:italic');
    expect(ours).toContain('font-weight:bold');
    expect(ours).toContain('text-decoration:line-through');
  });

  it('joins neighbouring tokens styled alike in both themes, which Shiki keeps apart', () => {
    const code = SPLIT_TEMPLATE;
    const theirs = shiki.codeToHtml(code, { lang: 'typescript', themes: SHIKI_THEMES });
    const ours = codeToHtmlOnce(shiki, code, { lang: 'typescript', themes: SHIKI_THEMES }) ?? '';
    expect(ours.split('<span').length).toBeLessThan(theirs.split('<span').length);
  });

  it.each([
    ['typescript', '/* a\n\n b */ const x = 1;'],
    // Shiki does not tokenize an empty line, so the paragraph runs on and the
    // rule reads as a setext heading; tokenized, it would be a separator.
    ['markdown', 'para\n\n---'],
  ])('carries the %s grammar state across lines, and over an empty one as Shiki does', (lang, code) => {
    const ours = codeToHtmlOnce(shiki, code, { lang, themes: SHIKI_THEMES });
    expect(ours).toBe(shiki.codeToHtml(code, { lang, themes: SHIKI_THEMES }));
  });

  it("writes Shiki's HTML byte for byte where Shiki splits no span this joins, whitespace runs included", () => {
    const code = '{\n  "a":    [1,   2],\n\n  "b":  "c"\n}';
    expect(codeToHtmlOnce(shiki, code, { lang: 'json', themes: SHIKI_THEMES })).toBe(
      shiki.codeToHtml(code, { lang: 'json', themes: SHIKI_THEMES }),
    );
  });

  it('puts the default colour first however the themes are listed', () => {
    const code = 'const x = 1;';
    const themes = { dark: SHIKI_THEMES.dark, light: SHIKI_THEMES.light };
    expect(codeToHtmlOnce(shiki, code, { lang: 'typescript', themes })).toBe(
      shiki.codeToHtml(code, { lang: 'typescript', themes }),
    );
  });

  it('runs every hook of a transformer, with the meta on the <pre>', () => {
    const calls: string[] = [];
    const offsets: boolean[] = [];
    const transformer: ShikiTransformer = {
      preprocess(code) {
        calls.push('preprocess');
        return `${code}\nconst y = 2;`;
      },
      tokens(tokens) {
        calls.push(`tokens ${tokens.length} ${this.source.length}`);
        for (const token of tokens.flat()) {
          offsets.push(this.source.slice(token.offset, token.offset + token.content.length) === token.content);
        }
      },
      line(node, line) {
        if (line === 2) {
          this.addClassToHast(node, 'second');
        }
      },
      postprocess(html) {
        calls.push('postprocess');
        return `${html}<!-- done -->`;
      },
    };
    const html =
      codeToHtmlOnce(shiki, 'const  x = 1;', {
        lang: 'typescript',
        themes: SHIKI_THEMES,
        transformers: [stripPreBackground, transformer],
        meta: { 'data-x': 'y', __raw: 'skipped' },
      }) ?? '';
    expect(calls).toEqual(['preprocess', 'tokens 2 26', 'postprocess']);
    expect(offsets.length).toBeGreaterThan(4);
    expect(offsets.every(Boolean)).toBe(true);
    expect(html).toContain('<span class="line second">');
    expect(html).toContain('data-x="y"');
    expect(html).not.toContain('__raw');
    expect(html).not.toContain('background-color');
    expect(html.endsWith('<!-- done -->')).toBe(true);
  });

  it('leaves to Shiki what it does not do', () => {
    const code = 'const x = 1;';
    expect(codeToHtmlOnce(shiki, code, { lang: 'typescript', theme: SHIKI_THEMES.light })).toBeNull();
    expect(codeToHtmlOnce(shiki, code, { lang: 'typescript', themes: SHIKI_THEMES, defaultColor: 'dark' })).toBeNull();
    expect(codeToHtmlOnce(shiki, code, { lang: 'typescript', themes: { dark: SHIKI_THEMES.dark } })).toBeNull();
    expect(
      codeToHtmlOnce(shiki, code, { lang: 'typescript', themes: SHIKI_THEMES, transformers: [{ enforce: 'post' }] }),
    ).toBeNull();
    expect(codeToHtmlOnce(shiki, code, { lang: 'text', themes: SHIKI_THEMES })).toBeNull();
  });
});

describe('tokenizingOnce', () => {
  it('takes one tokenization for dual themes and Shiki for the rest', () => {
    const code = SPLIT_TEMPLATE;
    const dual = { lang: 'typescript', themes: SHIKI_THEMES };
    expect(once.codeToHtml(code, dual)).toBe(codeToHtmlOnce(shiki, code, dual));
    expect(once.codeToHtml(code, dual)).not.toBe(shiki.codeToHtml(code, dual));
    expect(once.codeToHtml(code, { lang: 'text', themes: SHIKI_THEMES })).toBe(
      shiki.codeToHtml(code, { lang: 'text', themes: SHIKI_THEMES }),
    );
    expect(once.codeToHtml(code, { lang: 'typescript', theme: SHIKI_THEMES.dark })).toBe(
      shiki.codeToHtml(code, { lang: 'typescript', theme: SHIKI_THEMES.dark }),
    );
  });

  it("is what the app's highlighter does, which the preview, the source view and the slides share", async () => {
    const dual = { lang: 'typescript', themes: SHIKI_THEMES };
    const app = await highlighterFor(['typescript']);
    expect(app.codeToHtml(SPLIT_TEMPLATE, dual)).toBe(codeToHtmlOnce(shiki, SPLIT_TEMPLATE, dual));
  });

  it('keeps every other method of the highlighter', () => {
    expect(once.getLoadedLanguages()).toEqual(shiki.getLoadedLanguages());
    expect(once.getTheme(SHIKI_THEMES.dark)).toBe(shiki.getTheme(SHIKI_THEMES.dark));
  });
});
