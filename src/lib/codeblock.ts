/**
 * The copy button of a Shiki-highlighted code block. The block's frame and the
 * button are part of the rendered markdown (`lib/markdown`), so what is left
 * here is the button's icons and labels and what a press on it does.
 */

// GitHub octicons (copy / check). Inlined to avoid shipping an icon dependency.
export const COPY_ICON =
  '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">' +
  '<path d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z"></path>' +
  '<path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z"></path>' +
  '</svg>';
const CHECK_ICON =
  '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">' +
  '<path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L1.72 8.78a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z"></path>' +
  '</svg>';

/** Copy `text`, preferring the async Clipboard API with a legacy fallback. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path (e.g. denied permission, insecure origin).
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  try {
    textarea.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

export const COPY_IDLE_LABEL = 'コードをコピー';
export const COPY_IDLE_TITLE = 'コピー';

const resetTimers = new WeakMap<HTMLElement, number>();

/**
 * Copy the code of the block `button` sits in, and show the outcome on the
 * button for two seconds. The caller finds the button: the article listens for
 * clicks once, rather than every button carrying a listener of its own.
 */
export function copyCodeBlock(button: HTMLElement): void {
  const code = button.parentElement?.querySelector('pre code');
  if (!code) {
    return;
  }
  void copyText(code.textContent ?? '').then((ok) => {
    const label = ok ? 'コピーしました' : 'コピーに失敗しました';
    button.innerHTML = ok ? CHECK_ICON : COPY_ICON;
    button.classList.toggle('is-copied', ok);
    button.title = label;
    button.setAttribute('aria-label', label);
    window.clearTimeout(resetTimers.get(button));
    resetTimers.set(
      button,
      window.setTimeout(() => {
        button.innerHTML = COPY_ICON;
        button.classList.remove('is-copied');
        button.title = COPY_IDLE_TITLE;
        button.setAttribute('aria-label', COPY_IDLE_LABEL);
      }, 2000),
    );
  });
}
