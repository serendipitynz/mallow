import { bundledLanguagesInfo } from 'shiki';
import { describe, expect, it } from 'vitest';
import { curatedLanguageIds, fenceLanguages, highlighterFor, LANGS, loadedLanguageOr } from './shiki';

describe('fenceLanguages', () => {
  it('reads the first word of a backtick or tilde fence, each language once', () => {
    const md = '```js\na\n```\n\n~~~python title="x"\nb\n~~~\n\n````js\nc\n````\n\n~~~~yaml\nd: 1\n~~~~\n';
    expect(fenceLanguages(md)).toEqual(['js', 'python', 'yaml']);
  });

  it('reads fences inside blockquotes and list items', () => {
    const md = '> ```rust\n> a\n> ```\n\n- ```json\n  {}\n  ```\n\n1. ```sh\n   ls\n   ```\n';
    expect(fenceLanguages(md)).toEqual(['rust', 'json', 'sh']);
  });

  it('reads a fence in a list item inside a blockquote', () => {
    expect(fenceLanguages('> - ```toml\n>   a = 1\n>   ```\n')).toEqual(['toml']);
  });

  it('reads a fence nested in another fence, which the markdown grammar highlights', () => {
    expect(fenceLanguages('````markdown\n```go\nx\n```\n````\n')).toEqual(['markdown', 'go']);
  });

  it('reads a fence indented up to three spaces and a marker with no space after it', () => {
    expect(fenceLanguages('   ```c\nx\n   ```\n\n>```lua\n>x\n>```\n\n10. ```java\n')).toEqual(['c', 'lua', 'java']);
  });

  it('skips a fence with no language, and backticks inside a line', () => {
    expect(fenceLanguages('```\nplain\n```\n\nWrite ```py inline.\n')).toEqual([]);
  });

  it('reads a fence continuing a list item, indented past three spaces', () => {
    expect(fenceLanguages('1. Build it\n\n    ```rust\n    fn main() {}\n    ```\n')).toEqual(['rust']);
  });

  it('keeps a backtick out of a backtick fence’s language, as CommonMark does', () => {
    expect(fenceLanguages('```a`b\n')).toEqual(['a']);
  });
});

describe('curatedLanguageIds', () => {
  const ids = curatedLanguageIds(LANGS, bundledLanguagesInfo);

  it('resolves every curated name, so none is a typo that would never highlight', () => {
    expect(LANGS.filter((name) => !ids.has(name))).toEqual([]);
  });

  it('maps every alias of a curated grammar to its id', () => {
    expect(ids.get('sh')).toBe('shellscript');
    expect(ids.get('zsh')).toBe('shellscript');
    expect(ids.get('js')).toBe('javascript');
    expect(ids.get('py')).toBe('python');
  });

  it('leaves a grammar outside the curated set out', () => {
    expect(ids.has('haskell')).toBe(false);
    expect(ids.has('text')).toBe(false);
  });
});

describe('highlighterFor', () => {
  it('loads a curated grammar on request and leaves any other language as plain text', async () => {
    const highlighter = await highlighterFor(['py', 'haskell']);
    expect(loadedLanguageOr(highlighter, 'py')).toBe('py');
    expect(loadedLanguageOr(highlighter, 'haskell')).toBe('text');
  });
});
