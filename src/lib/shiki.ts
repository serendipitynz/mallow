/** Shiki highlighter singleton + the pre-background-stripping transformer. */
import {
  type BundledLanguage,
  type BundledLanguageInfo,
  bundledLanguagesInfo,
  createHighlighter,
  type Highlighter,
  type ShikiTransformer,
} from 'shiki';
import { tokenizingOnce } from './shiki-one-pass';

/** Dual theme. Light is inlined; dark is emitted as
 *  `--shiki-dark` custom properties and swapped in by SCSS under dark mode. */
export const SHIKI_THEMES = { light: 'github-light', dark: 'github-dark' } as const;

// Curated language set: what a code block or a source view may be highlighted
// as. Anything else is shown as plain text.
export const LANGS = [
  'markdown',
  'json',
  'jsonc',
  'yaml',
  'toml',
  'ini',
  'xml',
  'html',
  'css',
  'scss',
  'javascript',
  'typescript',
  'jsx',
  'tsx',
  'bash',
  'shell',
  'python',
  'rust',
  'go',
  'java',
  'c',
  'cpp',
  'csharp',
  'ruby',
  'php',
  'sql',
  'diff',
  'dockerfile',
  'kotlin',
  'swift',
  'graphql',
  'lua',
  // Grammars the ones above embed. They were highlightable while every grammar
  // was loaded up front, so a fence naming one of them keeps its colours.
  'glsl',
  'regexp',
  'haml',
];

let highlighterPromise: Promise<Highlighter> | null = null;

/**
 * The highlighter starts with the themes and no grammar: a grammar is loaded
 * when a document first asks for its language (TASK-73). Loading all of LANGS up
 * front held about 120 MiB in the WebContent process after the first code block,
 * whatever the document used, measured with doc-2's procedure.
 */
export function getHighlighter(): Promise<Highlighter> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighter({
      themes: [SHIKI_THEMES.light, SHIKI_THEMES.dark],
      langs: [],
    }).then(tokenizingOnce);
  }
  return highlighterPromise;
}

/** Every id and alias of a curated language, mapped to the grammar's id. */
export function curatedLanguageIds(
  curated: readonly string[],
  info: readonly Pick<BundledLanguageInfo, 'id' | 'aliases'>[],
): Map<string, string> {
  const wanted = new Set(curated);
  const ids = new Map<string, string>();
  for (const language of info) {
    const names = [language.id, ...(language.aliases ?? [])];
    if (names.some((name) => wanted.has(name))) {
      for (const name of names) {
        ids.set(name, language.id);
      }
    }
  }
  return ids;
}

const CURATED_IDS = curatedLanguageIds(LANGS, bundledLanguagesInfo);

// Any indentation, then any blockquote and list markers, then the fence. The
// language is the info string's first word, which is what markdown-it hands the
// highlighter. Indentation is not limited to the three spaces a top-level fence
// allows because a fence continuing a list item sits deeper, and telling the two
// apart needs the list structure; reading a line inside an indented code block
// as a fence costs one extra grammar, while missing a fence shows it uncoloured.
// A fence inside another fence is read too, which the markdown source view
// needs: the markdown grammar highlights the blocks it embeds.
const FENCE = /^[ \t]*(?:(?:>|[-*+][ \t]|\d{1,9}[.)][ \t])[ \t]*)*(?:`{3,}[ \t]*([^\s`]+)|~{3,}[ \t]*([^\s~]\S*))/gm;

/** The languages the fenced code blocks of a markdown text name, each once. */
export function fenceLanguages(markdown: string): string[] {
  const langs = new Set<string>();
  for (const match of markdown.matchAll(FENCE)) {
    langs.add(match[1] ?? match[2]);
  }
  return [...langs];
}

/**
 * The highlighter with the grammars for `langs` loaded. A language outside the
 * curated set is skipped, so the caller still shows it as plain text.
 */
export async function highlighterFor(langs: Iterable<string>): Promise<Highlighter> {
  const highlighter = await getHighlighter();
  const loaded = new Set(highlighter.getLoadedLanguages());
  const missing = new Set<string>();
  for (const lang of langs) {
    const id = CURATED_IDS.get(lang);
    if (id !== undefined && !loaded.has(id)) {
      missing.add(id);
    }
  }
  await highlighter.loadLanguage(...([...missing] as BundledLanguage[]));
  return highlighter;
}

/** `lang` where its grammar is loaded, else plain text. */
export function loadedLanguageOr(highlighter: Highlighter, lang: string): string {
  return highlighter.getLoadedLanguages().includes(lang) ? lang : 'text';
}

/**
 * Drop the theme's hard-coded background from the generated `<pre>` so the
 * GitHub-style code surface defined in SCSS wins. Shiki writes the background as
 * an inline style, which this strips.
 */
export const stripPreBackground: ShikiTransformer = {
  name: 'strip-pre-background',
  pre(node) {
    const style = node.properties?.style;
    if (typeof style !== 'string') {
      return;
    }
    const stripped = style
      .replace(/background-color:[^;]*;?/g, '')
      .replace(/^\s*;?\s*/, '')
      .trim();
    if (stripped) {
      node.properties.style = stripped;
    } else {
      delete node.properties.style;
    }
  },
};
