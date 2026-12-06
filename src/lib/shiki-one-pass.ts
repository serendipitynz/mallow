/**
 * Both of a dual-theme block's colour sets from one tokenization (TASK-79).
 * Shiki tokenizes a block once per theme, because the grammar engine resolves a
 * token's colour against whichever theme is set while it runs. The grammar's
 * scopes do not depend on the theme, so this runs the grammar once for them and
 * resolves each theme's colour from them, which cost 602 ms against Shiki's
 * 1,005 ms on doc-3's Large (378 blocks, Node).
 */
import type {
  CodeOptionsMultipleThemes,
  CodeToHastOptions,
  Highlighter,
  ShikiTransformerContextSource,
  ThemedToken,
  TokenStyles,
} from 'shiki';
import {
  applyColorReplacements,
  flatTokenVariants,
  hastToHtml,
  isSpecialLang,
  resolveColorReplacements,
  splitLines,
  tokensToHast,
} from 'shiki/core';
import { INITIAL, Theme } from 'shiki/textmate';

/** The options mallow passes. Anything else takes Shiki's own path, so what this
 *  writes is only ever claimed equal to Shiki's where the tests compare them. */
const SUPPORTED_OPTIONS = new Set(['lang', 'themes', 'transformers', 'meta']);

const DEFAULT_COLOR = 'light';
const CSS_VARIABLE_PREFIX = '--shiki-';
// Shiki's own defaults for the two limits this path does not take as options.
const TOKENIZE_TIME_LIMIT_MS = 500;
const WHITESPACE_ONLY = /^\s+$/;

type ThemeStyle = Pick<TokenStyles, 'color'> & Required<Pick<TokenStyles, 'fontStyle'>>;
type StyleOf = (scopes: readonly string[]) => ThemeStyle;

/** A scope path as the theme reads it. `Theme.match` walks `parent` and
 *  `scopeName` and nothing else; vscode-textmate's own `ScopeStack` is declared
 *  in its types but not exported at runtime. */
interface ScopePath {
  readonly parent: ScopePath | null;
  readonly scopeName: string;
}

const NOT_SET = -1;

/**
 * How `theme` colours a token with these scopes, by the rule the grammar engine
 * applies as it pushes each scope: a matching rule's font style replaces the one
 * inherited unless it is unset, and its foreground unless it is 0. Cached per
 * scope list, and the styles interned, so that tokens can be compared by
 * identity.
 */
function styleResolver(highlighter: Highlighter, themeName: string): StyleOf {
  const resolved = highlighter.getTheme(themeName);
  const theme = Theme.createFromRawTheme(resolved);
  const colors = theme.getColorMap();
  const defaults = theme.getDefaults();
  const replacements = resolveColorReplacements(resolved);
  const byScopes = new Map<string, ThemeStyle>();
  const interned = new Map<string, ThemeStyle>();
  return (scopes) => {
    const key = scopes.join(' ');
    const cached = byScopes.get(key);
    if (cached) {
      return cached;
    }
    let foreground = defaults.foregroundId;
    let fontStyle: number = defaults.fontStyle;
    let path: ScopePath | null = null;
    for (const scopeName of scopes) {
      path = { parent: path, scopeName };
      const match = theme.match(path as unknown as Parameters<Theme['match']>[0]);
      if (match) {
        if (match.fontStyle !== NOT_SET) {
          fontStyle = match.fontStyle;
        }
        if (match.foregroundId !== 0) {
          foreground = match.foregroundId;
        }
      }
    }
    const id = `${foreground} ${fontStyle}`;
    let style = interned.get(id);
    if (!style) {
      style = { color: applyColorReplacements(colors[foreground], replacements), fontStyle };
      interned.set(id, style);
    }
    byScopes.set(key, style);
    return style;
  };
}

const resolvers = new WeakMap<Highlighter, Map<string, StyleOf>>();

function styleOf(highlighter: Highlighter, themeName: string): StyleOf {
  let byTheme = resolvers.get(highlighter);
  if (!byTheme) {
    byTheme = new Map();
    resolvers.set(highlighter, byTheme);
  }
  let resolve = byTheme.get(themeName);
  if (!resolve) {
    resolve = styleResolver(highlighter, themeName);
    byTheme.set(themeName, resolve);
  }
  return resolve;
}

interface Variant {
  readonly color: string;
  readonly resolve: StyleOf;
}

/**
 * Each line's tokens with every theme's style, adjacent tokens styled alike in
 * every theme joined. Shiki splits a token wherever the engine's metadata
 * changes, which includes the token type, so its spans are sometimes finer than
 * this; the colours are the same per character either way. An empty line is not
 * tokenized and leaves the state as it was, as in Shiki.
 */
function tokenize(highlighter: Highlighter, code: string, lang: string, variants: readonly Variant[]): ThemedToken[][] {
  const grammar = highlighter.getLanguage(lang);
  const order = variants.map((variant) => variant.color);
  let state = INITIAL;
  const lines: ThemedToken[][] = [];
  for (const [line, lineOffset] of splitLines(code)) {
    if (line === '') {
      lines.push([]);
      continue;
    }
    const result = grammar.tokenizeLine(line, state, TOKENIZE_TIME_LIMIT_MS);
    const tokens: { content: string; offset: number; styles: ThemeStyle[] }[] = [];
    for (const token of result.tokens) {
      // The last token's end counts the newline the engine appends to the line.
      const content = line.slice(token.startIndex, token.endIndex);
      const styles = variants.map((variant) => variant.resolve(token.scopes));
      const last = tokens[tokens.length - 1];
      if (last?.styles.every((style, i) => style === styles[i])) {
        last.content += content;
      } else {
        tokens.push({ content, offset: lineOffset + token.startIndex, styles });
      }
    }
    lines.push(
      tokens.map(({ content, offset, styles }) =>
        flatTokenVariants(
          { content, offset, variants: Object.fromEntries(styles.map((style, i) => [order[i], style])) },
          order,
          CSS_VARIABLE_PREFIX,
          DEFAULT_COLOR,
        ),
      ),
    );
    state = result.ruleStack;
  }
  return lines;
}

/** Shiki's `mergeWhitespaces: true`: a whitespace-only token that is not the
 *  last on its line is given to the token after it. */
function mergeWhitespace(lines: ThemedToken[][]): ThemedToken[][] {
  return lines.map((line) => {
    const merged: ThemedToken[] = [];
    let carried = '';
    let carriedOffset = 0;
    line.forEach((token, i) => {
      if (WHITESPACE_ONLY.test(token.content) && i + 1 < line.length) {
        if (!carried) {
          carriedOffset = token.offset;
        }
        carried += token.content;
      } else if (carried) {
        merged.push({ ...token, offset: carriedOffset, content: carried + token.content });
        carried = '';
      } else {
        merged.push(token);
      }
    });
    return merged;
  });
}

/** The `<pre>`'s colours as Shiki writes them for a theme named by string, which
 *  it resolves no colour replacements for. */
function rootColors(highlighter: Highlighter, themes: readonly [string, string][], property: 'fg' | 'bg'): string {
  return themes
    .map(([color, name], i) => {
      const value = highlighter.getTheme(name)[property];
      return i === 0 ? value : `${CSS_VARIABLE_PREFIX}${color}${property === 'bg' ? '-bg' : ''}:${value}`;
    })
    .join(';');
}

/** The default colour first, as Shiki orders them. */
function themeOrder(themes: CodeOptionsMultipleThemes['themes']): [string, string][] | null {
  const entries: [string, string][] = [];
  for (const [color, theme] of Object.entries(themes)) {
    if (typeof theme !== 'string') {
      return null;
    }
    entries.push([color, theme]);
  }
  const first = entries.find(([color]) => color === DEFAULT_COLOR);
  return first ? [first, ...entries.filter((entry) => entry !== first)] : null;
}

/**
 * Shiki's `codeToHtml` for a dual-theme block, from one tokenization. `null`
 * where the options ask for something this does not do, for the caller to hand
 * to Shiki: a single theme, a theme given as an object, an option outside
 * {@link SUPPORTED_OPTIONS}, a transformer with `enforce`, or a special language
 * such as plain text, which Shiki does not tokenize anyway.
 */
export function codeToHtmlOnce(highlighter: Highlighter, code: string, options: CodeToHastOptions): string | null {
  if (!('themes' in options) || Object.keys(options).some((key) => !SUPPORTED_OPTIONS.has(key))) {
    return null;
  }
  const transformers = options.transformers ?? [];
  if (transformers.some((transformer) => transformer.enforce) || isSpecialLang(options.lang)) {
    return null;
  }
  const themes = themeOrder(options.themes);
  if (!themes) {
    return null;
  }
  const context = {
    meta: {},
    options,
    codeToHast: highlighter.codeToHast as ShikiTransformerContextSource['codeToHast'],
    codeToTokens: highlighter.codeToTokens as ShikiTransformerContextSource['codeToTokens'],
  };
  let input = code;
  for (const transformer of transformers) {
    input = transformer.preprocess?.call(context, input, options) || input;
  }
  const variants = themes.map(([color, name]) => ({ color, resolve: styleOf(highlighter, name) }));
  let tokens = mergeWhitespace(tokenize(highlighter, input, options.lang, variants));
  const contextSource: ShikiTransformerContextSource = {
    ...context,
    get source() {
      return input;
    },
  };
  for (const transformer of transformers) {
    tokens = transformer.tokens?.call(contextSource, tokens) || tokens;
  }
  const names = themes.map(([, name]) => highlighter.getTheme(name).name);
  const hast = tokensToHast(
    tokens,
    {
      ...options,
      fg: rootColors(highlighter, themes, 'fg'),
      bg: rootColors(highlighter, themes, 'bg'),
      themeName: `shiki-themes ${names.join(' ')}`,
    },
    contextSource,
  );
  let html = hastToHtml(hast);
  for (const transformer of transformers) {
    html = transformer.postprocess?.call(context, html, options) || html;
  }
  return html;
}

/** `highlighter` with its `codeToHtml` taking {@link codeToHtmlOnce} wherever
 *  that can, and Shiki's own everywhere else. */
export function tokenizingOnce(highlighter: Highlighter): Highlighter {
  return {
    ...highlighter,
    codeToHtml: (code, options) => codeToHtmlOnce(highlighter, code, options) ?? highlighter.codeToHtml(code, options),
  };
}
