/**
 * Runtime markdown pipeline. markdown-it + Shiki (dual theme) + emoji + GitHub
 * alerts + heading anchors, plus a mermaid fence rewrite and GFM task lists.
 * Returns the HTML and a flat heading list for the outline.
 */
import { fromHighlighter } from '@shikijs/markdown-it/core';
import GithubSlugger from 'github-slugger';
import markdownIt, { type Env, type MarkdownIt, type Token } from 'markdown-it';
import anchor from 'markdown-it-anchor';
import { full as emoji } from 'markdown-it-emoji';
import builtinEmojiDefs from 'markdown-it-emoji/lib/data/full.mjs';
import githubAlerts from 'markdown-it-github-alerts';
import { COPY_ICON, COPY_IDLE_LABEL, COPY_IDLE_TITLE } from './codeblock';
import { extractFrontMatter, renderFrontMatterTable } from './frontmatter';
import type { Heading } from './heading';
import { type RefResolver, rewriteRef } from './html-doc';
import {
  fenceLanguages,
  getHighlighter,
  highlighterFor,
  loadedLanguageOr,
  SHIKI_THEMES,
  stripPreBackground,
} from './shiki';

export interface RenderResult {
  html: string;
  headings: Heading[];
  /** What highlights a block the render left pending ({@link PENDING_CODE_BLOCK}),
   *  with the renderer that wrote it, so the HTML it answers is what the render
   *  would have written in the block's place. */
  highlightCode: HighlightCode;
}

/** A pending block's code (its `<code>`'s text), `data-lang` and `data-attrs`,
 *  to the HTML of its highlighted `<pre>`. */
export type HighlightCode = (code: string, lang: string, attrs: string) => string;

/** The class of a code block rendered as plain text, to be highlighted after the
 *  article is shown (TASK-78). It is a `pre.shiki` too, so it takes the block's
 *  box, frame and copy button before it is highlighted. */
export const PENDING_CODE_BLOCK = 'shiki-pending';

/**
 * A user-supplied set of extra `:shortcode:` definitions, already resolved by
 * the caller (`lib/custom-emoji`) — this module stays free of Tauri APIs so it
 * remains unit-testable in a plain Node environment.
 */
export interface CustomEmojiSet {
  /** shortcode -> the character(s) to substitute. */
  unicode: Record<string, string>;
  /** shortcode -> a ready-to-use image URL (`asset:` in the app). */
  images: Record<string, string>;
}

/**
 * Copy a shortcode table into a prototype-less object.
 *
 * Shortcodes are user data and nothing stops one being named `constructor` or
 * `toString`. On a normal object literal those names are inherited, so a lookup
 * for a shortcode that was never defined returns `Object.prototype`'s member
 * and the renderer emits an `<img>` whose src is a function's source text.
 */
function ownKeysOnly(table: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  for (const name of Object.keys(table)) {
    out[name] = table[name];
  }
  return out;
}

const EMPTY_EMOJI: CustomEmojiSet = { unicode: ownKeysOnly({}), images: ownKeysOnly({}) };
let customEmoji: CustomEmojiSet = EMPTY_EMOJI;

// Bumped whenever the pipeline's configuration changes, so mounted views can
// re-render a document that is already open instead of waiting to be reopened.
let configVersion = 0;
const configListeners = new Set<() => void>();

/** Subscribe to pipeline-configuration changes (for `useSyncExternalStore`). */
export function subscribeMarkdownConfig(listener: () => void): () => void {
  configListeners.add(listener);
  return () => {
    configListeners.delete(listener);
  };
}

/** Current configuration revision; changes when `setCustomEmoji` takes effect. */
export function getMarkdownConfigVersion(): number {
  return configVersion;
}

/**
 * Install (or, with `null`, remove) the user's custom emoji set. Discards the
 * cached MarkdownIt instance because the shortcode table is compiled into a
 * regexp when the plugin is registered, so it cannot be swapped in place.
 */
export function setCustomEmoji(set: CustomEmojiSet | null): void {
  // Normalised here rather than trusting the caller, so the renderer's lookups
  // can stay plain indexing whatever the set was built from.
  customEmoji = set ? { unicode: ownKeysOnly(set.unicode), images: ownKeysOnly(set.images) } : EMPTY_EMOJI;
  mdPromise = null;
  configVersion += 1;
  for (const listener of configListeners) {
    listener();
  }
}

// GitHub-compatible, deduplicating slugs (same library Astro uses). Reset before
// each render so slug counters start fresh per document.
const slugger = new GithubSlugger();
// Filled by the anchor plugin's callback during a (synchronous) render.
let headingSink: Heading[] = [];

/**
 * Rewrite ```mermaid fenced blocks into `<pre class="mermaid">` so Shiki leaves
 * them alone and the client renderer (lib/mermaid.ts) can pick them up.
 */
function mermaidFence(md: MarkdownIt): void {
  /* biome-ignore lint/style/noNonNullAssertion: markdown-it always installs a fence rule, but its
     types make it optional. A fabricated fallback is worse than asserting: it would silently
     diverge from markdown-it's real fence renderer (Shiki highlighting included) if this ever
     stopped holding, instead of throwing where it can be seen. */
  const defaultFence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    if (token.info.trim().toLowerCase() === 'mermaid') {
      return `<pre class="mermaid">${md.utils.escapeHtml(token.content)}</pre>\n`;
    }
    return defaultFence(tokens, idx, options, env, self);
  };
}

const COPY_BUTTON = `<button type="button" class="code-block__copy" aria-label="${COPY_IDLE_LABEL}" title="${COPY_IDLE_TITLE}">${COPY_ICON}</button>`;

/**
 * Put a highlighted code block in its frame with its copy button, or return any
 * other fence output (a mermaid diagram's `<pre>`, markdown-it's own block) as it
 * came.
 *
 * Written into the HTML rather than added to the DOM after it is shown (TASK-74):
 * done afterwards, the pass rewrote every block of a document that was already
 * laid out and painted, so the whole article was laid out and painted again —
 * about 400 ms after the article first appeared on a 1 MiB document with 378
 * blocks, measured with doc-2's procedure.
 */
export function frameCodeBlock(html: string): string {
  if (!html.startsWith('<pre class="shiki')) {
    return html;
  }
  return `<div class="code-block">${html.trimEnd()}${COPY_BUTTON}</div>\n`;
}

/**
 * A code block as plain text, for the article to show before its highlighting
 * (TASK-78). The text is what Shiki's block shows — `@shikijs/markdown-it` drops
 * one ending newline before highlighting — so the block is as tall before as
 * after, which the remembered scroll position and the outline's scroll spy rest
 * on. The language and the rest of the info string are kept as written, for
 * {@link RenderResult.highlightCode} to hand to the same highlighter later.
 */
function pendingCodeBlock(code: string, lang: string, attrs: string, escapeHtml: (s: string) => string): string {
  const text = code.endsWith('\n') ? code.slice(0, -1) : code;
  const langAttr = lang ? ` data-lang="${escapeHtml(lang)}"` : '';
  const attrsAttr = attrs ? ` data-attrs="${escapeHtml(attrs)}"` : '';
  return `<pre class="shiki ${PENDING_CODE_BLOCK}" tabindex="0"${langAttr}${attrsAttr}><code>${escapeHtml(text)}</code></pre>`;
}

/** Leave every fence pending ({@link pendingCodeBlock}) in a render whose `env`
 *  asks for it. Through `env` rather than an option of the instance, because the
 *  instance is cached across renders. */
function deferredFences(md: MarkdownIt): void {
  /* biome-ignore lint/style/noNonNullAssertion: see the same assertion in `mermaidFence`. */
  const fence = md.renderer.rules.fence!;
  const pending = (code: string, lang: string, attrs: string) =>
    pendingCodeBlock(code, lang, attrs, md.utils.escapeHtml);
  md.renderer.rules.fence = (tokens, idx, options, env, self) =>
    fence(tokens, idx, env?.deferHighlight ? { ...options, highlight: pending } : options, env, self);
}

/** Frame every highlighted fence ({@link frameCodeBlock}). */
function codeBlockFrames(md: MarkdownIt): void {
  /* biome-ignore lint/style/noNonNullAssertion: see the same assertion in `mermaidFence`. */
  const fence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => frameCodeBlock(fence(tokens, idx, options, env, self));
}

/** `- [ ] ` / `- [x] ` at the very start of a list item's first paragraph.
 *  GFM allows any whitespace (not just a space) between the brackets. */
const TASK_MARKER = /^\[([ \txX])\][ \t]+/;

/**
 * Plain text of an inline token's children, for the checkbox's accessible name.
 * markdown-it keeps inline children flat, so a link contributes its text token
 * here while `link_open` / `link_close` contribute nothing — the name reads as
 * the item does, without the URL. `image` carries its alt text in `content`.
 */
function inlineText(children: { type: string; content: string }[]): string {
  let out = '';
  for (const child of children) {
    if (child.type === 'text' || child.type === 'code_inline' || child.type === 'image' || child.type === 'emoji') {
      out += child.content;
    } else if (child.type === 'softbreak' || child.type === 'hardbreak') {
      out += ' ';
    }
  }
  return out.trim();
}

/**
 * GFM task lists (`- [ ] todo` / `- [x] done`) as disabled checkboxes.
 *
 * Hand-rolled instead of pulling in markdown-it-task-lists: the whole plugin is
 * this one core rule, and mallow is a read-only viewer so none of that package's
 * interactive/label options apply. The checkbox is emitted as an `html_inline`
 * token, which the *renderer* always passes through — `html: false` only governs
 * raw HTML in the source, so the untrusted-input boundary is unaffected.
 */
function taskLists(md: MarkdownIt): void {
  md.core.ruler.after('inline', 'task-lists', (state) => {
    const tokens = state.tokens;
    // Enclosing list tokens, so the checkbox marker can be suppressed on the
    // right `<ul>`/`<ol>` only.
    const listStack: (typeof tokens)[number][] = [];

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.type === 'bullet_list_open' || token.type === 'ordered_list_open') {
        listStack.push(token);
        continue;
      }
      if (token.type === 'bullet_list_close' || token.type === 'ordered_list_close') {
        listStack.pop();
        continue;
      }
      if (token.type !== 'inline' || i < 2) {
        continue;
      }
      if (tokens[i - 1].type !== 'paragraph_open' || tokens[i - 2].type !== 'list_item_open') {
        continue;
      }

      // Match on the first child rather than `inline.content` so a marker that
      // inline parsing already turned into something else (a link, emphasis) is
      // left alone.
      const children = token.children;
      if (!children) {
        continue;
      }
      const first = children[0];
      if (first?.type !== 'text') {
        continue;
      }
      const match = TASK_MARKER.exec(first.content);
      if (!match) {
        continue;
      }

      first.content = first.content.slice(match[0].length);
      token.content = token.content.slice(match[0].length);

      // Name the checkbox after the item's own text. A generic name ("Completed
      // task") would announce the state without saying which task it belongs to,
      // and it would need the UI language plumbed into what is otherwise a pure,
      // i18n-free module. `aria-label` rather than a wrapping `<label>`: task text
      // routinely contains links, and a label must not contain interactive
      // elements. `aria-labelledby` would work too but needs ids that could
      // collide with the heading anchors in the same document.
      const name = inlineText(children);
      const checkbox = new state.Token('html_inline', '', 0);
      checkbox.content = `<input class="task-list-item-checkbox" type="checkbox" disabled${
        match[1].toLowerCase() === 'x' ? ' checked' : ''
      }${name ? ` aria-label="${md.utils.escapeHtml(name)}"` : ''}>`;
      children.unshift(checkbox);

      tokens[i - 2].attrJoin('class', 'task-list-item');
      // attrJoin would repeat the class once per item in the list.
      const list = listStack[listStack.length - 1];
      if (list && !String(list.attrGet('class') ?? '').includes('contains-task-list')) {
        list.attrJoin('class', 'contains-task-list');
      }
    }
    return true;
  });
}

/**
 * Mark a top-level paragraph that holds one image and nothing else, optionally
 * inside a link, with `lone-image`.
 *
 * Such an image is a wide element (decision-15 §2): it may take the article
 * column rather than the prose measure. The class is how the stylesheet tells
 * it apart, because CSS cannot — `p:has(> img:only-child)` ignores text nodes,
 * so it would also match an image sitting inline in a sentence, which is part
 * of that line of prose. Top level only, for the same decision's reason: an
 * image inside a list item or a quote stays inside that block's width. A custom
 * emoji is an `emoji` token rather than an `image`, so it never qualifies.
 */
function loneImages(md: MarkdownIt): void {
  md.core.ruler.after('inline', 'lone-images', (state) => {
    const tokens = state.tokens;
    for (let i = 0; i + 1 < tokens.length; i++) {
      const open = tokens[i];
      if (open.type !== 'paragraph_open' || open.level !== 0) {
        continue;
      }
      const kinds = (tokens[i + 1].children ?? []).map((child) => child.type);
      const alone =
        (kinds.length === 1 && kinds[0] === 'image') ||
        (kinds.length === 3 && kinds[0] === 'link_open' && kinds[1] === 'image' && kinds[2] === 'link_close');
      if (alone) {
        open.attrJoin('class', 'lone-image');
      }
    }
    return true;
  });
}

/**
 * Emoji rendering.
 *
 * Unicode emoji are wrapped in a `<span class="emoji">` so CSS can put a colour
 * emoji font first for them alone. Without it the document's Japanese body font
 * wins the fallback race for the handful of emoji it happens to cover (`:ok:` is
 * U+1F197, a Japanese carrier symbol that Hiragino / Noto Sans JP ship as a
 * monochrome glyph), so those render flat while every other emoji is in colour.
 * The font stack cannot simply lead with the emoji font: Apple Color Emoji also
 * covers the ASCII digits used by keycap sequences.
 *
 * Custom shortcodes backed by an image render as an `<img>`. That is safe with
 * `html: false` because the document only ever contributes the shortcode name,
 * and a name is only matched at all when it is a key of the table the app built
 * from the user's own emoji folder — the URL never comes from the document.
 */
function emojiRenderer(md: MarkdownIt): void {
  md.renderer.rules.emoji = (tokens, idx) => {
    const { markup, content } = tokens[idx];
    const src = customEmoji.images[markup];
    if (src) {
      const name = md.utils.escapeHtml(markup);
      return `<img class="emoji emoji--custom" src="${md.utils.escapeHtml(src)}" alt=":${name}:" title=":${name}:" draggable="false">`;
    }
    return `<span class="emoji">${md.utils.escapeHtml(content)}</span>`;
  };
}

/* What one render is given beyond the source travels in markdown-it's `env`,
   whose own type carries an index signature of `unknown`; merging the field in
   is what lets the image rule read it without a cast. */
declare module 'markdown-it' {
  interface Env {
    images?: RefResolver;
    deferHighlight?: boolean;
  }
}

/**
 * Whether an image source is an asset-protocol URL in either platform's
 * spelling: `asset://localhost/…` on macOS and Linux, `http://asset.localhost/…`
 * on Windows.
 *
 * Parsed against a base so a protocol-relative `//asset.localhost/…` is read as
 * the host it names rather than thrown out as unparseable — on Windows the
 * WebView resolves it to the asset endpoint. The base's own host is one no
 * relative path can turn into `asset.localhost`.
 */
function isAssetUrl(src: string): boolean {
  let url: URL;
  try {
    url = new URL(src, 'http://document.invalid/');
  } catch {
    return false;
  }
  return url.protocol === 'asset:' || url.hostname.replace(/\.$/, '') === 'asset.localhost';
}

/**
 * What decision-17 makes of an image source: the URL to load, or `null` where it
 * is refused.
 *
 * A path relative to the document is resolved against the document's own
 * directory by the rendered HTML view's rule — `rewriteRef` itself, so the two
 * views cannot drift apart on which references count as local. An `asset:` URL
 * the document wrote itself is refused, so every asset URL in the article is one
 * mallow built: that is what keeps the boundary statable as "only what the app
 * wrote", and the URL's spelling differs per platform anyway. Refusing it
 * reaches nothing a relative path could not, since `..` is allowed to climb into
 * any granted folder; what decides readability is the asset-protocol scope.
 *
 * **Applied exactly once per source**: its output is an `asset:` URL wherever it
 * resolved one, which a second pass would refuse.
 */
export function localImageSrc(src: string, images: RefResolver | undefined): string | null {
  if (isAssetUrl(src)) {
    return null;
  }
  return (images && rewriteRef(src, images)) ?? src;
}

/**
 * Local images in the preview, applied in the render rule rather than a core
 * rule because the resolver arrives per render through `env`, while the
 * MarkdownIt instance is cached across documents. A refused source is dropped.
 */
function localImages(md: MarkdownIt): void {
  /* biome-ignore lint/style/noNonNullAssertion: markdown-it always installs an image rule; see
     the same assertion on the fence rule for why a fabricated fallback would be worse. */
  const defaultImage = md.renderer.rules.image!;
  md.renderer.rules.image = (tokens, idx, options, env, self) => {
    applyLocalImage(tokens[idx], env?.images);
    return defaultImage(tokens, idx, options, env, self);
  };
}

/** Rewrite or drop an image token's `src` per {@link localImageSrc}. */
function applyLocalImage(token: Token, images: RefResolver | undefined): void {
  const src = String(token.attrGet('src') ?? '');
  const resolved = localImageSrc(src, images);
  if (resolved === null) {
    token.attrs = token.attrs?.filter(([name]) => name !== 'src') ?? null;
  } else if (resolved !== src) {
    token.attrSet('src', resolved);
  }
}

// linkify-it accepts every two-letter country code as the TLD of a schemeless
// link, so a file name written bare in prose (`README.md`, `main.rs`) became a
// link to `http://README.md`. These are the country codes that are also common
// file extensions (TASK-71). The price is that a real site under one of them
// written bare (`docs.example.md`) is not linked; `www.` or a scheme brings it back.
const FILE_EXTENSION_TLDS: ReadonlySet<string> = new Set([
  'ac', // configure.ac
  'ai', // Illustrator
  'am', // Makefile.am
  'cc', // C++
  'in', // config.h.in, Makefile.in
  'md', // Markdown
  'mk', // make
  'ml', // OCaml
  'mm', // Objective-C++
  'pl', // Perl
  'pm', // Perl module
  'ps', // PostScript
  'py', // Python
  'rs', // Rust
  'sh', // shell
  'so', // shared object
  'tf', // Terraform
]);

/** Whether linkify-it's match reads a bare file name as a domain. */
function isBareFileNameLink(link: { schema: string; raw: string }): boolean {
  if (link.schema !== '') {
    return false;
  }
  const host = link.raw.split(/[/?#:]/, 1)[0].toLowerCase();
  if (host.startsWith('www.')) {
    return false;
  }
  return FILE_EXTENSION_TLDS.has(host.slice(host.lastIndexOf('.') + 1));
}

/**
 * Build the pipeline every markdown view renders through.
 *
 * `localImageRule` is off for a deck (`lib/deck`): Marpit turns a background
 * image's token into an inline style in its own inline rule, which no render rule
 * ever sees, so the deck applies decision-17 on the token instead — and a second
 * pass here would refuse the `asset:` URL the first one wrote. `copyButtons` is
 * off for a deck too: a slide is looked at, not copied from.
 */
export async function createMarkdownIt(options: {
  localImageRule: boolean;
  copyButtons: boolean;
}): Promise<MarkdownIt> {
  const highlighter = await getHighlighter();
  // Security boundary: mallow opens untrusted Markdown, so raw HTML embedded
  // in a document is NOT rendered. `html: false` makes markdown-it escape any
  // literal `<script>`, `<img onerror=...>`, etc. into visible text instead of
  // live DOM. markdown-it's default `validateLink` additionally drops dangerous
  // link hrefs (javascript:, vbscript:, file:, and data: other than images), so
  // `[x](javascript:alert(1))` is not turned into a link at all. HTML that mallow itself
  // generates (Shiki code blocks, GitHub alerts, the mermaid fence rewrite below,
  // and the front-matter table) is emitted by the renderer regardless of this
  // flag — `html` only governs raw HTML *in the source* — so none of it breaks.
  const md = markdownIt({ html: false, linkify: true });
  // linkify-it 6 (markdown-it 15) stopped linking a schemeless `example.com` or
  // `www.example.com` by default; every earlier mallow linked them, so the
  // documents readers already have keep their links. `urlAuth` stays at its new
  // `false`: a `https://trusted.com@evil.com` is no longer linked whole.
  md.linkify.set({ fuzzyLink: true });
  // Filtered at `match` because linkify-it has no per-match veto, and `tlds()`
  // can only drop every country code at once, `www.example.jp` with them. Only
  // markdown-it's core rule reads schemeless links, and only through `match`.
  const linkifyMatch = md.linkify.match.bind(md.linkify);
  md.linkify.match = (text) => linkifyMatch(text)?.filter((link) => !isBareFileNameLink(link)) ?? null;

  md.use(fromHighlighter(highlighter, { themes: SHIKI_THEMES, transformers: [stripPreBackground] }));
  // The plugin's own `fallbackLanguage` tests against the grammars loaded when it
  // was installed, and grammars now arrive per document (`highlighterFor`), so
  // the fallback to plain text is decided here at each block instead.
  const highlight = md.options.highlight;
  md.options.highlight = (code, lang, attrs) => highlight?.(code, loadedLanguageOr(highlighter, lang), attrs) ?? '';
  // Custom shortcodes are merged on top of the preset table (the plugin's
  // `defs` option replaces it, so the preset defs are re-supplied). An image
  // shortcode's substitution text is the shortcode itself, which is what the
  // plain-text fallbacks (task-list `aria-label`, outline titles) then show.
  md.use(emoji, {
    defs: {
      ...builtinEmojiDefs,
      ...customEmoji.unicode,
      ...Object.fromEntries(Object.keys(customEmoji.images).map((name) => [name, `:${name}:`])),
    },
  });
  // After the plugin, which installs its own default emoji rule.
  emojiRenderer(md);
  md.use(githubAlerts);
  md.use(anchor, {
    slugify: (s: string) => slugger.slug(s),
    callback: (token, info) => {
      headingSink.push({
        depth: Number(token.tag.slice(1)) || 1,
        slug: info.slug,
        text: info.title,
      });
    },
  });
  md.use(taskLists);
  md.use(loneImages);
  if (options.localImageRule) {
    md.use(localImages);
  }
  // Before the mermaid rewrite, so the rewrite wraps it and a mermaid fence never
  // becomes a pending block.
  deferredFences(md);
  // Must run after the Shiki plugin so it wraps Shiki's fence rule.
  mermaidFence(md);
  if (options.copyButtons) {
    codeBlockFrames(md);
  }

  return md;
}

let mdPromise: Promise<MarkdownIt> | null = null;

function getMd(): Promise<MarkdownIt> {
  if (!mdPromise) {
    mdPromise = createMarkdownIt({ localImageRule: true, copyButtons: true });
  }
  return mdPromise;
}

/** Start a render's heading slugs and outline afresh. The deck renderer shares
 *  the anchor plugin's state through `createMarkdownIt`, so it calls this too —
 *  otherwise a slug's counter would carry over from whatever rendered last. */
export function resetHeadingState(): void {
  slugger.reset();
  headingSink = [];
}

export interface RenderOptions {
  /** How an image path relative to the document becomes a loadable URL. Without
   *  it such a path is left as written; a document-written `asset:` URL is
   *  refused either way. */
  images?: RefResolver;
  /** Leave the code blocks unhighlighted ({@link PENDING_CODE_BLOCK}), for the
   *  caller to highlight with {@link RenderResult.highlightCode} once the article
   *  is shown (TASK-78). */
  deferHighlight?: boolean;
}

/** Render markdown source to HTML and extract its heading outline. Leading
 *  front-matter (YAML / TOML) is shown as a key/value table above the body. */
export async function renderMarkdown(src: string, options: RenderOptions = {}): Promise<RenderResult> {
  const md = await getMd();
  const { data, body } = extractFrontMatter(src);
  await highlighterFor(fenceLanguages(body));
  resetHeadingState();
  const env: Env = { images: options.images, deferHighlight: options.deferHighlight };
  const bodyHtml = md.render(body, env);
  const html = data && Object.keys(data).length > 0 ? renderFrontMatterTable(data) + bodyHtml : bodyHtml;
  // The newline is the one `pendingCodeBlock` took off, so the plugin's own
  // trimming takes it off again and highlights exactly the block's text.
  const highlightCode: HighlightCode = (code, lang, attrs) => md.options.highlight?.(`${code}\n`, lang, attrs) ?? '';
  return { html, headings: headingSink.slice(), highlightCode };
}
