/** Whether the active view is markdown in preview — the fact `Print…` is gated
 *  on (decision-13), because the body worth printing is the rendered markdown.
 *  The native menu item is the second reader, and it is in another process —
 *  which is why this notifies as well as answers.
 *
 *  `Export as PDF…` read this flag too until TASK-77, when a deck shown as slides
 *  became exportable without being printable; it reads `lib/pdf-target` now.
 *
 *  Module state rather than React state on purpose: the readers are `keydown`
 *  handlers outside the tree, and threading a boolean through `Viewer` to reach
 *  them would put the condition in three files instead of one.
 *
 *  It cannot be derived from `file.kind`: `markdown` is true of the source half of
 *  the toggle, which must not print. Being mounted with `mode` at
 *  `preview` *is* the condition, which is why `MarkdownView` publishes it. */
let markdownPreviewActive = false;

type Listener = (active: boolean) => void;

const listeners = new Set<Listener>();

/** Called by the markdown preview as it mounts and unmounts. */
export function setMarkdownPreviewActive(active: boolean): void {
  if (markdownPreviewActive === active) {
    return;
  }
  markdownPreviewActive = active;
  for (const listener of listeners) {
    listener(active);
  }
}

export function isMarkdownPreviewActive(): boolean {
  return markdownPreviewActive;
}

/** Subscribe to the flag, and answer the unsubscribe.
 *
 *  **The current value is not replayed here.** A subscriber that needs it reads
 *  `isMarkdownPreviewActive` itself, which is what `App` does: React runs a
 *  child's effects before its parent's, so the preview has already published by
 *  the time `App` subscribes, and a replay built into this would be a second way
 *  to get the same value rather than a fix for that ordering. */
export function onMarkdownPreviewChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let paperPreparation: (() => void) | null = null;

/** Register what the preview has to finish before it is printed, and answer the
 *  release, which clears only its own — `setFindTarget`'s rule.
 *
 *  **Called synchronously before the print is asked for**, because a print event
 *  cannot be relied on: macOS's route builds an `NSPrintOperation` and fires
 *  none. What it finishes today is the code blocks still waiting for their
 *  highlighting (TASK-78). */
export function setPreviewPaperPreparation(prepare: () => void): () => void {
  paperPreparation = prepare;
  return () => {
    if (paperPreparation === prepare) {
      paperPreparation = null;
    }
  };
}

export function preparePreviewForPaper(): void {
  paperPreparation?.();
}
