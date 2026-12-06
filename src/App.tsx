import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import { Explorer } from './components/Explorer';
import { ExplorerResizer } from './components/ExplorerResizer';
import { FileStatus } from './components/FileStatus';
import type { FindBarHandle } from './components/FindBar';
import { SettingsIcon } from './components/icons';
import { LinkStatus } from './components/LinkStatus';
import { isModalOpen } from './components/Modal';
import { Notice } from './components/Notice';
import { SettingsModal } from './components/SettingsModal';
import { Toolbar } from './components/Toolbar';
import { UpdateDialog } from './components/UpdateDialog';
import { Viewer } from './components/Viewer';
import { useExitFade } from './hooks/useExitFade';
import { useFileTree } from './hooks/useFileTree';
import { useUpdater } from './hooks/useUpdater';
import { useWindowEvent } from './hooks/useWindowEvent';
import { STORE, UNATTENDED } from './lib/build-flags';
import { matchesCmdOrCtrl, onMacPlatform } from './lib/chord';
import { createCloseWindowChordHandler } from './lib/close-window';
import { type CustomEmojiStatus, loadCustomEmoji, NO_CUSTOM_EMOJI } from './lib/custom-emoji';
import { createToggleExplorerChordHandler } from './lib/explorer-toggle';
import { clampExplorerWidth, DEFAULT_EXPLORER_WIDTH } from './lib/explorer-width';
import { fileEntryFromPath } from './lib/file';
import { createFindChordHandler, createFindStepChordHandler } from './lib/find-chord';
import { isFindAvailable, onFindTargetChange } from './lib/find-target';
import { droppedToOpen, type Handed, handedAction } from './lib/handover';
import { createHistoryButtonHandler, createHistoryChordHandler } from './lib/history-nav';
import { useI18n, useT } from './lib/i18n';
import { type CustomEmojiSet, setCustomEmoji } from './lib/markdown';
import { isMarkdownPreviewActive, onMarkdownPreviewChange, preparePreviewForPaper } from './lib/markdown-preview';
import { createNewWindowChordHandler } from './lib/new-window';
import { applyOutlineOpen } from './lib/outline-pref';
import { ancestorDirs, isInside } from './lib/path';
import { type PathCommandOutcome, pathCommandStep } from './lib/path-command';
import { createPdfExportChordHandler, pdfDestinationFor, runExclusiveExport } from './lib/pdf-export';
import { getPdfTarget, isPdfExportAvailable, onPdfTargetChange, writeForTarget } from './lib/pdf-target';
import { createPresentChordHandler, isPresentAvailable } from './lib/present';
import { createPrintChordHandler } from './lib/print';
import { applyProseMeasure } from './lib/prose-measure';
import { loadSettings, saveSetting } from './lib/settings';
import { onSettingChange, type SettingChange, settingsReadStamp, snapshotStillCurrent } from './lib/settings-sync';
import { applyDefaultSlideTheme, applySlideThemeDir } from './lib/slide-theme-folder';
import { applySourceWrap } from './lib/source-wrap';
import {
  allowMediaDir,
  askWarningDialog,
  chooseRecent,
  closeWindow,
  inspectDropped,
  installPathCommand,
  listRecent,
  onDroppedPaths,
  openWindow,
  pathExists,
  pickFolder,
  pickPdfDestination,
  printWindow,
  recordRecent,
  reportFindAvailable,
  reportHistoryMoves,
  reportMarkdownPreview,
  reportPdfExportAvailable,
  reportUiLanguage,
  reportWindowContent,
  showErrorDialog,
  showInfoDialog,
  takeHandover,
  takeWindowInit,
  uninstallPathCommand,
  writeWindowPdf,
} from './lib/tauri';
import { applyColorChoice } from './lib/theme';
import { DEFAULT_TREE_SORT, readTreeSort, type TreeSort } from './lib/tree-arrange';
import type { FileEntry } from './lib/types';
import {
  canGo,
  type Direction,
  type FileViewState,
  NO_VISITS,
  rememberedView,
  rememberView,
  startFolder,
  travel,
  type Visits,
  visit,
} from './lib/visit-history';
import { onFsChange, startWatch } from './lib/watch';
import { locationToOpenAtMount } from './lib/window-init';

/** Named because a propagated change can carry `null` — a preference deleted
 *  from the store — and the window that receives one has to land on the value a
 *  window with nothing stored would show. */
const DEFAULT_SIDE: 'left' | 'right' = 'left';
const DEFAULT_EXPLORER_SHOWN = true;
const DEFAULT_AUTO_CHECK_UPDATES = true;

/** What the resize handle names as the pane it sizes (`aria-controls`). One per
 *  window, since each window is its own document. */
const EXPLORER_ID = 'explorer';

/** How long after the session has settled the launch update check runs. It is
 *  gated on the restore finishing rather than on a timer alone, so this only has
 *  to keep the request off the first document's render. */
const LAUNCH_CHECK_DELAY_MS = 2_000;

/** `Print…` from the menu and from the chord: the preview finishes what it shows
 *  first (`preparePreviewForPaper`), since nothing fires a print event to ask. */
function printPreview(): void {
  preparePreviewForPaper();
  void printWindow().catch((err) => console.error('print failed', err));
}

export default function App() {
  const t = useT();
  const { lang, applyLang } = useI18n();
  const tree = useFileTree();
  const [selected, setSelected] = useState<FileEntry | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [explorerWidth, setExplorerWidth] = useState(DEFAULT_EXPLORER_WIDTH);
  const [explorerSide, setExplorerSide] = useState<'left' | 'right'>(DEFAULT_SIDE);
  const [explorerShown, setExplorerShown] = useState(DEFAULT_EXPLORER_SHOWN);
  const [explorerSort, setExplorerSort] = useState<TreeSort>(DEFAULT_TREE_SORT);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const [emoji, setEmoji] = useState<CustomEmojiStatus>(NO_CUSTOM_EMOJI);
  const [autoCheckUpdates, setAutoCheckUpdates] = useState(DEFAULT_AUTO_CHECK_UPDATES);
  const [restoreSettled, setRestoreSettled] = useState(false);
  const [recentFolders, setRecentFolders] = useState<string[]>([]);
  /** What the reader is told about an action that did not do what it looked
   *  like it would. One slot, because only one thing can have just happened —
   *  the next notice replaces it rather than stacking. */
  const [notice, setNotice] = useState<string | null>(null);
  const noticeFade = useExitFade(notice, 'notice-out');
  const updater = useUpdater();

  const selectedRef = useRef<FileEntry | null>(null);
  const findRef = useRef<FindBarHandle>(null);
  // Serialises overlapping custom-emoji loads; see `applyEmojiDir`.
  const emojiGeneration = useRef(0);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  const { open: openTree, refresh, expandPaths } = tree;

  /* ---- Visit history and file view state (TASK-44) -------------------------
     Held in a ref as well as in state because back / forward reads it across an
     await, and has to know whether anything moved in the meantime. */
  const [visits, setVisits] = useState<Visits>(NO_VISITS);
  const visitsRef = useRef(visits);
  const updateVisits = useCallback((next: (current: Visits) => Visits) => {
    visitsRef.current = next(visitsRef.current);
    setVisits(visitsRef.current);
  }, []);
  /** The folder the history belongs to. A ref rather than `tree.rootDir`, which
   *  is set only once the tree has been read — after the file it opens with. */
  const historyFolder = useRef<string | null>(null);

  /** Every route that shows a file — the tree, a window's initial location, a
   *  location the OS handed over — goes through here, which is what makes each
   *  of them a visit. Back and forward do not: they move the cursor instead. */
  const showFile = useCallback(
    (entry: FileEntry) => {
      setSelected(entry);
      updateVisits((current) => visit(current, entry.path));
    },
    [updateVisits],
  );

  /** Bound to the epoch it was made under; a view keeps the one it was mounted
   *  with (`useLeaveReport`), so a view the folder change unmounted is ignored. */
  const epoch = visits.epoch;
  const onLeave = useCallback(
    (path: string, state: FileViewState) => updateVisits((current) => rememberView(current, epoch, path, state)),
    [updateVisits, epoch],
  );

  /** Show `folder`, and select `file` inside it when the location carries one.
   *
   *  One function because the ways a window arrives at a folder — the picker and
   *  the initial location a creating or restoring window deposited
   *  (`take_window_init`) — have to agree on the order: the asset-scope
   *  grant is awaited before the tree opens, so a media file selected straight
   *  after cannot build its asset URL before the asset protocol is allowed to
   *  serve it.
   *
   *  `cancelled` is read after every await rather than taken as a boolean: the
   *  sequence outlives several of them, and a window unmounted midway must not
   *  go on to select a file. */
  const openLocation = useCallback(
    async (folder: string, file: string | null, cancelled: () => boolean) => {
      /* Recorded here rather than at each entry because this function is
         already the one sequence all of them take, so TASK-12.5's Open Recent
         replace is covered by the same line. It is not what the restored session
         reads — the recent list and the window set record different facts, and
         the restored session is reported by the effect below. An unattended
         export reaches none of this, so a measurement run still leaves the
         reader's session where it found it. */
      void recordRecent(folder).catch((e) => console.error('Failed to record the recent folder', e));
      /* Only a folder that actually changes empties the history: a location the
         OS hands over can be a second file in the folder already open, and that
         is a visit like any other (TASK-44). */
      if (historyFolder.current !== folder) {
        historyFolder.current = folder;
        updateVisits(startFolder);
      }
      await allowMediaDir(folder).catch((e) => console.error('Failed to allow media dir', e));
      if (cancelled()) {
        return;
      }
      await openTree(folder);
      startWatch(folder).catch((e) => console.error('Failed to start watch', e));
      if (!file || !isInside(folder, file) || !(await pathExists(file))) {
        return;
      }
      await expandPaths(ancestorDirs(folder, file));
      const entry = fileEntryFromPath(file);
      if (!cancelled() && entry) {
        showFile(entry);
      }
    },
    [openTree, expandPaths, updateVisits, showFile],
  );

  /** Serialised, so two presses in quick succession take two steps from where
   *  each other landed rather than both from the same place. */
  const travelChain = useRef<Promise<void>>(Promise.resolve());
  const go = useCallback(
    (direction: Direction) => {
      travelChain.current = travelChain.current
        .then(async () => {
          const from = visitsRef.current;
          if (!canGo(from, direction)) {
            return;
          }
          const { visits: next, path } = await travel(from, direction, (candidate) =>
            pathExists(candidate).catch(() => false),
          );
          const now = visitsRef.current;
          // A folder change or a visit landed while the files were being checked;
          // the step was taken from a history that no longer exists. A view
          // reporting how it was left changes neither, so it does not count.
          if (now.epoch !== from.epoch || now.entries !== from.entries || now.cursor !== from.cursor) {
            return;
          }
          updateVisits((current) => ({ ...next, views: current.views }));
          const entry = path === null ? null : fileEntryFromPath(path);
          if (!entry) {
            return;
          }
          setSelected(entry);
          const folder = historyFolder.current;
          if (folder) {
            await expandPaths(ancestorDirs(folder, entry.path));
          }
        })
        .catch((e) => console.error('Failed to move through the visit history', e));
    },
    [updateVisits, expandPaths],
  );

  const openFolder = useCallback(async () => {
    const dir = await pickFolder();
    if (!dir) {
      return;
    }
    setSelected(null);
    await openLocation(dir, null, () => false);
  }, [openLocation]);

  /* ---- Open Recent (TASK-12.5) ----------------------------------------------
     The in-app list and the native submenu are two entries onto one decision,
     which is Rust's (`open_recent.rs`): it is where the folder's existence is
     re-checked, where a window already showing it is found, and where a new
     window is built. What comes back here is the one branch that cannot be done
     there — replacing this window's folder, since the tree, the media grant and
     the watch are all state that lives on this side. */

  const refreshRecentFolders = useCallback(() => {
    void listRecent()
      .then(setRecentFolders)
      .catch((e) => console.error('Failed to read the recent folders', e));
  }, []);

  /** Read while this window has no folder, which is the only state the in-app
   *  list is shown in — and re-read when the folder goes away again, so a list
   *  built before this window opened anything is not what the reader comes back
   *  to. The prune that `chooseRecent` may have done is picked up the same way. */
  useEffect(() => {
    if (!tree.rootDir) {
      refreshRecentFolders();
    }
  }, [tree.rootDir, refreshRecentFolders]);

  const replaceFolder = useCallback(
    (folder: string) => {
      setNotice(null);
      setSelected(null);
      void openLocation(folder, null, () => false);
    },
    [openLocation],
  );

  /** The entry the reader chose is no longer in the list. **Reported rather than
   *  opened as an empty tree** — the submenu prunes at build time, so the folder
   *  it names went away between the list being built and the entry being chosen,
   *  and the reader has no other way to find that out.
   *
   *  `gone` picks the sentence. The same branch answers a folder deleted under
   *  the reader and a list emptied in another window while this one was on
   *  screen, and only one of the two is ever true. */
  const reportMissingRecent = useCallback(
    (folder: string, gone: boolean) => {
      setNotice(t(gone ? 'recentFolderGone' : 'recentFolderUnlisted', { folder }));
      refreshRecentFolders();
    },
    [t, refreshRecentFolders],
  );

  const chooseRecentFolder = useCallback(
    (folder: string, newWindow: boolean) => {
      void chooseRecent(folder, newWindow)
        .then((choice) => {
          if (choice.kind === 'replace') {
            replaceFolder(folder);
          } else if (choice.kind === 'missing') {
            reportMissingRecent(folder, choice.gone);
          }
        })
        .catch((e) => console.error('Failed to open a recent folder', e));
    },
    [replaceFolder, reportMissingRecent],
  );

  /** New Window opens empty rather than duplicating this window's folder: a
   *  window opened to compare against something is opened on a different folder,
   *  and the recent list it opens with is one click from any of them. */
  const newWindow = useCallback(() => {
    void openWindow().catch((e) => console.error('Failed to open a window', e));
  }, []);

  // ---- Custom emoji ---------------------------------------------------------
  // Applying the set rebuilds the markdown pipeline, and any open document
  // re-renders itself off that (see MarkdownView's config subscription).
  //
  // A folder can be re-picked while the previous one is still loading, and the
  // loads can finish in either order, so each carries a generation number and
  // only the newest one is allowed to commit. Persistence happens in that same
  // commit rather than at pick time: otherwise a superseded pick could still be
  // the last `saveSetting` to land, and the remembered folder would disagree
  // with the one on screen.
  const applyEmojiDir = useCallback(async (dir: string | null, persist = false) => {
    emojiGeneration.current += 1;
    const generation = emojiGeneration.current;
    const commit = (status: CustomEmojiStatus, set: CustomEmojiSet | null) => {
      if (generation !== emojiGeneration.current) {
        return;
      }
      setCustomEmoji(set);
      setEmoji(status);
      if (persist) {
        void saveSetting('customEmojiDir', status.dir ?? undefined);
      }
    };

    if (!dir) {
      commit(NO_CUSTOM_EMOJI, null);
      return;
    }
    try {
      const { set, count } = await loadCustomEmoji(dir);
      commit({ dir, count, error: null }, set);
    } catch (e) {
      // Keep the folder on screen with its error rather than silently dropping
      // it: the user needs to see which path failed to fix it.
      console.error('Failed to load custom emoji', e);
      commit({ dir, count: 0, error: String(e) }, null);
    }
  }, []);

  const pickEmojiDir = useCallback(async () => {
    const dir = await pickFolder();
    if (!dir) {
      return;
    }
    await applyEmojiDir(dir, true);
  }, [applyEmojiDir]);

  const clearEmojiDir = useCallback(() => {
    void applyEmojiDir(null, true);
  }, [applyEmojiDir]);

  const pickSlideThemeDir = useCallback(async () => {
    const dir = await pickFolder();
    if (dir) {
      await applySlideThemeDir(dir, true);
    }
  }, []);

  const clearSlideThemeDir = useCallback(() => {
    void applySlideThemeDir(null, true);
  }, []);

  // ---- Explorer show / hide -------------------------------------------------
  const explorerToggleRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const explorerShownRef = useRef(explorerShown);

  // The close control goes with the notice, and focus left on nothing falls to
  // the top of the page: hand it to the first thing in the body instead
  // (snz-design doc-9 §6.4).
  const dismissNotice = useCallback(() => {
    setNotice(null);
    const next = bodyRef.current?.querySelector<HTMLElement>('button:not([disabled]), a[href], [tabindex="0"]');
    // A hidden explorer and an empty viewer leave the body nothing focusable; the toolbar's
    // toggle is always there.
    (next ?? explorerToggleRef.current)?.focus();
  }, []);
  useEffect(() => {
    explorerShownRef.current = explorerShown;
  }, [explorerShown]);

  /* The persist-free half, which a change from another window takes too. A focus
     on the explorer or on its resize handle moves to the toggle before both go,
     or it would fall to the top of the document with them (snz-design doc-9
     §6.3.1); showing leaves the focus where it is. The ref is what the chord
     handler, registered once, reads. */
  const applyExplorerShown = useCallback((shown: boolean) => {
    const focused = document.activeElement;
    const losesFocus =
      focused instanceof HTMLElement &&
      (document.getElementById(EXPLORER_ID)?.contains(focused) || focused.closest('.app__resizer') !== null);
    if (!shown && losesFocus) {
      explorerToggleRef.current?.focus();
    }
    explorerShownRef.current = shown;
    setExplorerShown(shown);
  }, []);

  /* ---- Preferences changed in another window (TASK-12.8) --------------------
     Every preference is app-wide — TASK-12 puts per-window theme and language
     out of scope — and the settings modal opens in any window, so a change made
     anywhere has to land here. `lib/settings-sync` holds why this is the one
     place a broadcast is correct, and how two changes made close together are
     ordered.

     **Each applier is the persist-free half on purpose.** Writing the value
     again would be this window re-doing the work of the window that changed it
     — one WebView data store and one settings.json are shared — and going
     through the persisting setters would send an echo back out. */
  const applySettingChange = useCallback(
    (change: SettingChange) => {
      switch (change.key) {
        case 'colorFamily':
          applyColorChoice({ family: change.value });
          break;
        case 'colorMode':
          applyColorChoice({ mode: change.value });
          break;
        case 'lang':
          applyLang(change.value);
          break;
        case 'outlineOpen':
          applyOutlineOpen(change.value);
          break;
        case 'proseMeasure':
          applyProseMeasure(change.value);
          break;
        case 'sourceWrap':
          applySourceWrap(change.value);
          break;
        case 'explorerSide':
          setExplorerSide(change.value ?? DEFAULT_SIDE);
          break;
        case 'explorerWidth':
          setExplorerWidth(clampExplorerWidth(change.value ?? DEFAULT_EXPLORER_WIDTH));
          break;
        case 'explorerShown':
          applyExplorerShown(change.value ?? DEFAULT_EXPLORER_SHOWN);
          break;
        case 'explorerSort':
          setExplorerSort(readTreeSort(change.value));
          break;
        case 'customEmojiDir':
          void applyEmojiDir(change.value);
          break;
        case 'slideThemeDir':
          void applySlideThemeDir(change.value);
          break;
        case 'defaultSlideTheme':
          applyDefaultSlideTheme(change.value);
          break;
        case 'autoCheckUpdates':
          setAutoCheckUpdates(change.value ?? DEFAULT_AUTO_CHECK_UPDATES);
          break;
        default: {
          // A preference added to `Settings` arrives here as a key this switch
          // does not handle and stops the build, which is the point: a setting
          // that propagates to a window that ignores it is worse than one that
          // does not propagate at all.
          const unhandled: never = change;
          console.error('Unhandled setting change', unhandled);
        }
      }
    },
    [applyLang, applyEmojiDir, applyExplorerShown],
  );

  // ---- Session restore + settings (on launch) -------------------------------
  useEffect(() => {
    let disposed = false;
    let unlistenSettings: (() => void) | undefined;

    /* An unattended build opens the document its command line named instead, and
       reads no settings at all — the store it would read is the installed app's,
       and a measurement run must leave a reader's session where it found it. The
       condition is the `define` itself and not `UNATTENDED`: Rolldown (Vite 8)
       removes a branch guarded by a constant imported from another module but
       still emits the chunk its dynamic import names, so only a condition that is
       already `false` in this file keeps `unattended/run` out of an ordinary
       bundle. `vite.config.ts` fails the build if it gets in anyway. */
    if (__MALLOW_UNATTENDED__) {
      void import('./unattended/run').then(({ runUnattendedExport }) =>
        runUnattendedExport({
          openTree,
          select: setSelected,
          applyTheme: (mode) => applyColorChoice({ family: 'standard', mode }),
          showAsSlides: (path) =>
            updateVisits((current) => rememberView(current, current.epoch, path, { mode: 'slides', anchor: null })),
        }),
      );
      return;
    }

    (async () => {
      /* **Registered before the settings are read, not beside it.** Both are
         asynchronous, so a change broadcast between the read and the
         registration would reach a window that is listening for nothing —
         and a broadcast is not sent when the reader clicks: the custom emoji
         folder is sent when its load finishes, which can be a directory scan
         after the window that opened this one was asked for. Ordering the two
         closes the gap in one direction; `snapshotStillCurrent` closes the
         other, where a change applied while the read was in flight would be
         overwritten by the answer it beat. */
      unlistenSettings = await onSettingChange(applySettingChange);
      if (disposed) {
        unlistenSettings();
        return;
      }
      /* Asked for before the read is issued, so that everything already written
         is in the answer and everything committed afterwards outranks it. The
         wall clock cannot say that — see `settingsReadStamp`. */
      const readAt = await settingsReadStamp();
      const s = await loadSettings();
      if (disposed) {
        return;
      }
      if (s.explorerWidth && snapshotStillCurrent('explorerWidth', readAt)) {
        setExplorerWidth(clampExplorerWidth(s.explorerWidth));
      }
      if (s.explorerSide && snapshotStillCurrent('explorerSide', readAt)) {
        setExplorerSide(s.explorerSide);
      }
      if (s.explorerShown === false && snapshotStillCurrent('explorerShown', readAt)) {
        setExplorerShown(false);
      }
      if (s.explorerSort && snapshotStillCurrent('explorerSort', readAt)) {
        setExplorerSort(readTreeSort(s.explorerSort));
      }
      if (s.autoCheckUpdates === false && snapshotStillCurrent('autoCheckUpdates', readAt)) {
        setAutoCheckUpdates(false);
      }
      if (s.defaultSlideTheme && snapshotStillCurrent('defaultSlideTheme', readAt)) {
        applyDefaultSlideTheme(s.defaultSlideTheme);
      }
      /* Not awaited: nothing below waits on the themes, and the Slides view
         reads the folder again when it is entered. */
      if (s.slideThemeDir && snapshotStillCurrent('slideThemeDir', readAt)) {
        void applySlideThemeDir(s.slideThemeDir);
      }
      if (s.customEmojiDir && snapshotStillCurrent('customEmojiDir', readAt)) {
        await applyEmojiDir(s.customEmojiDir);
      }
      if (disposed) {
        return;
      }

      /* What this window was told at creation, taken exactly once. A window
         opens what it was handed and nothing else — including nothing at all,
         for New Window — and there is nothing to fall back to: every window is
         created now, so being handed nothing means opening nothing.
         `lib/window-init` holds why the two answers stay distinct all the same.
         What this window ends up showing reaches the restored session through
         the effect below. */
      const init = await takeWindowInit().catch((e) => {
        console.error("Failed to take this window's initialization", e);
        return null;
      });
      if (disposed) {
        return;
      }
      const target = locationToOpenAtMount(init);
      if (target && (await pathExists(target.folder))) {
        await openLocation(target.folder, target.file, () => disposed);
      }
    })()
      .catch((e) => console.error('Session restore failed', e))
      .finally(() => {
        if (!disposed) {
          setRestoreSettled(true);
        }
      });
    return () => {
      disposed = true;
      unlistenSettings?.();
    };
  }, [openTree, openLocation, applyEmojiDir, applySettingChange, updateVisits]);

  /* ---- The restored session (TASK-12.7) -------------------------------------
     **A predicate, not a call site.** The rule is that a window says what it
     shows whenever what it shows changes, so this watches the displayed folder
     and selection rather than sitting beside the picker, the mount-time restore
     and — once TASK-12.5 lands — Open Recent replacing a folder in place. Written
     as three calls instead, the third would be the one nobody remembers, and the
     symptom is quiet: replace the folder, quit, and the window comes back on the
     folder it had before.

     Rust owns the list itself, for the reason it owns the recent folders: several
     windows read-modify-writing one array cannot do it from here.

     **Held until the mount-time open has settled**, because until then this
     window shows nothing while its row already says what it is about to show:
     reporting that emptiness would overwrite the row, and a window closed in
     the second before its folder arrives would be restored empty. Rust seeded
     the row when it created the window, so nothing is lost by waiting.

     An unattended export reports nothing, for the reason it records no recent
     folder — the store it would write is an installed mallow's. */
  useEffect(() => {
    if (UNATTENDED || !restoreSettled) {
      return;
    }
    void reportWindowContent(tree.rootDir, selected?.path ?? null).catch((e) =>
      console.error('Failed to report what this window shows', e),
    );
  }, [restoreSettled, tree.rootDir, selected?.path]);

  // ---- Filesystem watch (debounced) -----------------------------------------
  useEffect(() => {
    // Nothing watches during an unattended export: the document is read once and
    // the process ends, so a watcher could only fire after the paper is written.
    if (UNATTENDED) {
      return;
    }
    let unlisten: (() => void) | undefined;
    let disposed = false;
    const changed = new Set<string>();
    let timer = 0;

    const flush = () => {
      const paths = Array.from(changed);
      changed.clear();
      const sel = selectedRef.current;
      if (sel && paths.includes(sel.path)) {
        setReloadToken((t) => t + 1);
      }
      void refresh();
    };

    onFsChange((paths) => {
      paths.forEach((p) => {
        changed.add(p);
      });
      window.clearTimeout(timer);
      timer = window.setTimeout(flush, 150);
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      unlisten?.();
    };
  }, [refresh]);

  // ---- Update check ---------------------------------------------------------
  // Deferred behind the session restore so it competes with neither first paint
  // nor the restore's own reads. A launch check reports nothing but an available
  // update: being offline at launch is ordinary, and an error box for it would be
  // worse than not checking.
  const { checkForUpdate, resetCheck } = updater;
  const launchChecked = useRef(false);
  useEffect(() => {
    if (STORE || !restoreSettled || !autoCheckUpdates || launchChecked.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      launchChecked.current = true;
      checkForUpdate('launch');
    }, LAUNCH_CHECK_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [restoreSettled, autoCheckUpdates, checkForUpdate]);

  const changeAutoCheckUpdates = useCallback((on: boolean) => {
    setAutoCheckUpdates(on);
    void saveSetting('autoCheckUpdates', on);
  }, []);

  // ---- Settings (modal opened from the footer, the macOS menu, or Cmd/Ctrl+,) ---
  const openSettings = useCallback(() => setSettingsOpen(true), []);

  // A result from an earlier visit would be read as this visit's answer, so the
  // inline line starts empty each time the modal is opened.
  useEffect(() => {
    if (settingsOpen) {
      resetCheck();
    }
  }, [settingsOpen, resetCheck]);

  /* ---- The native menu (TASK-12.4) ------------------------------------------
     Every one of these arrives **at this window only**: the menu is app-wide and
     `menu.rs` emits to whichever window is focused, which a plain `listen()`
     would defeat — `EventTarget::Any` matches a filtered emit as readily as an
     unfiltered one. `useWindowEvent` is that pairing.

     The menu says what was chosen and the window does it, so each of these lands
     on the same function the toolbar button or the chord already calls. That is
     what keeps one implementation behind two entries rather than two that can
     drift. */
  useWindowEvent('menu:settings', () => setSettingsOpen(true));
  useWindowEvent('menu:open', () => void openFolder());
  useWindowEvent('menu:print', printPreview);

  /** The `mallow` command on macOS (TASK-62). The outcome is spoken here rather
   *  than in Rust because the native menu has no language of its own and this
   *  window does. */
  const runPathCommand = useCallback(
    async (action: 'install' | 'uninstall') => {
      const run = (replace: boolean): Promise<PathCommandOutcome> =>
        action === 'install' ? installPathCommand(replace) : uninstallPathCommand();
      try {
        let step = pathCommandStep(action, await run(false));
        if (step !== 'nothing' && 'ask' in step) {
          if (!(await askWarningDialog(t('pathCommandTitle'), t(step.ask.key, step.ask.params)))) {
            return;
          }
          step = pathCommandStep(action, await run(true));
        }
        if (step === 'nothing' || 'ask' in step) {
          return;
        }
        const show = step.tell.failure ? showErrorDialog : showInfoDialog;
        await show(t('pathCommandTitle'), t(step.tell.key, step.tell.params));
      } catch (err) {
        console.error('the mallow command could not be changed', err);
      }
    },
    [t],
  );
  useWindowEvent('menu:install-command', () => void runPathCommand('install'));
  useWindowEvent('menu:uninstall-command', () => void runPathCommand('uninstall'));

  /** Open Recent resolved to replacing this window's folder, which is what the
   *  menu sends when the new-window modifier was not held.
   *
   *  **The other three answers never arrive here**, because they are carried out
   *  where they were decided: `open_recent.rs` focuses a window already showing
   *  the folder, opens one where none does, and prunes an entry that has gone.
   *
   *  Nothing calls `report_window_content` here, and that is the rule rather than
   *  an omission — reporting is a predicate over the displayed folder and
   *  selection, which the effect above satisfies, so replacing the tree's root
   *  reports it. */
  useWindowEvent<string>('menu:open-recent', replaceFolder);

  /** Open Recent, and the entry was gone by the time it was chosen. The submenu
   *  prunes at build time, so this is the race alone — and it reaches this window
   *  rather than being swallowed in Rust because the reader is owed an answer to
   *  a click that opened nothing. */
  useWindowEvent<{ folder: string; gone: boolean }>('menu:recent-missing', ({ folder, gone }) =>
    reportMissingRecent(folder, gone),
  );

  /* ---- Locations the OS hands over (TASK-38, decision-16) -------------------
     Rust decides which window a command-line argument or a macOS `Opened`
     reaches and queues it there; a drop names its window and arrives here
     directly. Either way the location goes through `openLocation`, so it gets
     the media grant and the watch every other location gets. */

  /** Chained so two arrivals open one after the other rather than interleaving
   *  two `openLocation`s over one tree. */
  const handoverChain = useRef<Promise<void>>(Promise.resolve());

  /** Resolves to whether a location was opened, as against reported. */
  const applyHanded = useCallback(
    async (item: Handed): Promise<boolean> => {
      const action = handedAction(item);
      if ('notice' in action) {
        setNotice(t(action.notice.key, { path: action.notice.path }));
        return false;
      }
      setNotice(null);
      setSelected(null);
      await openLocation(action.open.folder, action.open.file, () => false);
      return true;
    },
    [t, openLocation],
  );

  const takeHanded = useCallback(() => {
    handoverChain.current = handoverChain.current
      .then(async () => {
        for (const item of await takeHandover()) {
          await applyHanded(item);
        }
      })
      .catch((e) => console.error('Failed to open a handed location', e));
  }, [applyHanded]);

  /** A drop replaces this window's location, as the picker does: the reader
   *  aimed it at this window, which neither of the other routes does. */
  const openDropped = useCallback(
    (paths: string[]) => {
      const dropped = droppedToOpen(paths);
      if (!dropped) {
        return;
      }
      handoverChain.current = handoverChain.current
        .then(async () => {
          const opened = await applyHanded(await inspectDropped(dropped.path));
          // A refusal's own sentence matters more than the count, so it stays.
          if (opened && dropped.skipped > 0) {
            setNotice(t('handoverDroppedMany', { count: paths.length }));
          }
        })
        .catch((e) => console.error('Failed to open a dropped location', e));
    },
    [applyHanded, t],
  );

  /* **Nothing handed over is applied before the restore has settled**: a
     restored window opens its own location first, and a location applied while
     that is in flight would race it over the tree and then be overwritten by it.
     Rust holds the queued items, so those are simply taken afterwards; a drop
     has nowhere else to wait, so the latest one is held here. */
  const restoreSettledRef = useRef(false);
  const heldDrop = useRef<string[] | null>(null);
  useEffect(() => {
    restoreSettledRef.current = restoreSettled;
    if (!restoreSettled) {
      return;
    }
    takeHanded();
    const held = heldDrop.current;
    heldDrop.current = null;
    if (held) {
      openDropped(held);
    }
  }, [restoreSettled, takeHanded, openDropped]);
  useWindowEvent('handover:queued', () => {
    if (restoreSettledRef.current) {
      takeHanded();
    }
  });

  const openDroppedRef = useRef((paths: string[]) => {
    heldDrop.current = paths;
  });
  useEffect(() => {
    openDroppedRef.current = (paths) => {
      if (restoreSettledRef.current) {
        openDropped(paths);
      } else {
        heldDrop.current = paths;
      }
    };
  }, [openDropped]);

  useEffect(() => {
    if (UNATTENDED) {
      return;
    }
    let unlisten: (() => void) | undefined;
    let disposed = false;
    onDroppedPaths((paths) => openDroppedRef.current(paths))
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch((e) => console.error('Failed to listen for drops', e));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (matchesCmdOrCtrl(e, ',', onMacPlatform())) {
        e.preventDefault();
        setSettingsOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /* ---- What the two gated menu items show -----------------------------------
     The flags live in this WebView and the menu lives in Rust, so each condition
     has to be pushed rather than read. **The current value is sent at
     subscription time as well**, because React runs a child's effects before its
     parent's: a markdown preview has already published by the time this runs, so
     waiting for the next change would leave the items disabled over the first
     document a window opens. `Print…` and `Export as PDF…` are reported apart
     since TASK-77: a deck shown as slides exports and does not print. */
  useEffect(() => {
    const report = (active: boolean) =>
      void reportMarkdownPreview(active).catch((e) => console.error('Failed to report the view state', e));
    report(isMarkdownPreviewActive());
    return onMarkdownPreviewChange(report);
  }, []);

  useEffect(() => {
    const report = (available: boolean) =>
      void reportPdfExportAvailable(available).catch((e) => console.error('Failed to report the export state', e));
    report(isPdfExportAvailable());
    return onPdfTargetChange((target) => report(target !== null));
  }, []);

  /* ---- Print (decision-13) --------------------------------------------------
     Registered for the life of the app and **always** consuming the chord, even
     where printing is refused. That is the correction Windows forced: the handler
     used to live in `MarkdownView`, so a view that could not print registered
     nothing — and WebView2's own `Ctrl+P` then printed the view anyway, measured
     with a `.csv` on screen. Registering nothing does not make a chord inert; it
     concedes it to the platform.

     It also closes the chord on Linux, where reaching the platform's print path
     costs the user their session and `print_window` refusing in Rust would not
     have helped: a native binding never goes through `print_window`. */
  useEffect(() => {
    const onKey = createPrintChordHandler({
      onMac: onMacPlatform(),
      print: printPreview,
    });
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /* ---- PDF export (decision-14) ---------------------------------------------
     A second route to paper that never opens a print UI, which is what lets it
     sidestep printing's three platform defects — and on Linux it is the only way
     a page leaves mallow at all, since `print_window` refuses there.

     The chord is registered and consumed on the same terms as printing's, for the
     same measured reason (`lib/chord`); the gate and the paper are the active
     view's (`lib/pdf-target`). The destination is the reader's: nothing here
     writes to a location they did not name. */
  const exportPdf = useCallback(
    () =>
      runExclusiveExport(async () => {
        const open = selectedRef.current;
        const chosen = await pickPdfDestination(open ? pdfDestinationFor(open.path) : undefined);
        // Read after the dialog: the target is what is on screen when the write
        // starts, and the view the dialog was opened over may have gone.
        const target = getPdfTarget();
        if (!chosen || !target) {
          return;
        }
        try {
          // **Whatever the dialog answered is what gets written.** An extension
          // added afterwards would be a path the dialog never confirmed, and its
          // overwrite prompt is per-name: a reader who types `report` is asked
          // about `report` and would silently lose a `report.pdf` beside it. The
          // default name already carries `.pdf`, so this only gives up renaming
          // what the reader deliberately typed instead.
          await writeForTarget(target, (paper) => writeWindowPdf(chosen, paper));
        } catch (err) {
          console.error('PDF export failed', err);
          void showErrorDialog(t('pdfExportFailedTitle'), t('pdfExportFailed', { error: String(err) }));
        }
      }),
    [t],
  );

  useEffect(() => {
    const onKey = createPdfExportChordHandler({ onMac: onMacPlatform(), exportPdf: () => void exportPdf() });
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exportPdf]);

  // Registered here rather than beside the other menu listeners because it is the
  // same `exportPdf` the chord runs, declared just above: one implementation
  // behind both entries, including the flag that serialises them.
  useWindowEvent('menu:export-pdf', () => void exportPdf());

  /* ---- New Window (TASK-12.2) ----------------------------------------------
     Registered and consumed on the same terms as the other two chords and for the
     same measured reason (`lib/chord`), with no gate: a new window depends on
     nothing that is currently displayed. The menu item beside it is TASK-12.4's,
     on the split TASK-30 took — the chord ships with the mechanism. */
  useEffect(() => {
    const onKey = createNewWindowChordHandler({ onMac: onMacPlatform(), newWindow });
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newWindow]);

  /* ---- Close Window (TASK-12.4) ---------------------------------------------
     Registered and consumed on the same terms as the other three, with no gate.
     **On Windows it is not a second route to the menu item but the only working
     one**: measured 2026-09-12, `Ctrl+W` reached nothing while the menu item
     itself closed the window, so muda's accelerator does not arrive at a
     WebView2-focused window. On Linux it does — `Ctrl+W` already closed a window
     there before this handler existed — and a two-window round saw each press
     produce one action with no duplicate, which is an observation rather than a
     count of handlers (`lib/close-window`). macOS never reaches it at all, the
     predefined item taking the key equivalent first. */
  useEffect(() => {
    const onKey = createCloseWindowChordHandler({
      onMac: onMacPlatform(),
      closeWindow: () => void closeWindow().catch((e) => console.error('Failed to close the window', e)),
    });
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggleExplorer = useCallback(() => {
    const shown = !explorerShownRef.current;
    applyExplorerShown(shown);
    void saveSetting('explorerShown', shown);
  }, [applyExplorerShown]);

  useEffect(() => {
    const onKey = createToggleExplorerChordHandler({ onMac: onMacPlatform(), toggleExplorer });
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleExplorer]);
  useWindowEvent('menu:toggle-explorer', toggleExplorer);

  /* ---- Find in the open document (TASK-47) ----------------------------------
     The three chords are registered and consumed on `lib/chord`'s rule, in every
     view: on Windows an unconsumed `Ctrl+F` opens WebView2's own find bar
     (measured, TASK-46). They act only where the active view has find and no
     modal is open — opening the bar would take the focus out of a modal that
     holds it. The menu items are gated on the same view state in Rust, and
     reach the same two calls. */
  useEffect(() => {
    const onMac = onMacPlatform();
    const allowed = () => isFindAvailable() && !isModalOpen();
    const onFind = createFindChordHandler({ onMac, isAllowed: allowed, open: () => findRef.current?.open() });
    const onStep = createFindStepChordHandler({
      onMac,
      isAllowed: allowed,
      step: (direction) => findRef.current?.step(direction),
    });
    window.addEventListener('keydown', onFind);
    window.addEventListener('keydown', onStep);
    return () => {
      window.removeEventListener('keydown', onFind);
      window.removeEventListener('keydown', onStep);
    };
  }, []);
  useWindowEvent('menu:find', () => {
    if (!isModalOpen()) {
      findRef.current?.open();
    }
  });
  useWindowEvent('menu:find-next', () => {
    if (!isModalOpen()) {
      findRef.current?.step('next');
    }
  });
  useWindowEvent('menu:find-previous', () => {
    if (!isModalOpen()) {
      findRef.current?.step('previous');
    }
  });

  // Pushed with its current value at subscription time, for the reason the
  // preview gate's is.
  useEffect(() => {
    const report = (available: boolean) =>
      void reportFindAvailable(available).catch((e) => console.error('Failed to report find availability', e));
    report(isFindAvailable());
    return onFindTargetChange((target) => report(target !== null));
  }, []);

  /* ---- Presenting a deck (TASK-51.2) ----------------------------------------
     Registered and consumed for the life of the app on `lib/chord`'s rule. They
     act only where a deck is on screen and no modal is open; there is no menu
     item, so nothing in Rust is gated on it. */
  useEffect(() => {
    const onKey = createPresentChordHandler({
      onMac: onMacPlatform(),
      isAllowed: () => isPresentAvailable() && !isModalOpen(),
    });
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /* ---- Back / forward (TASK-44) ---------------------------------------------
     Registered and consumed for the life of the app on `lib/chord`'s rule; on
     Windows the chord is WebView2's own back navigation, which is why
     consuming it matters there (`lib/history-nav`). The mouse's side buttons go
     the same way. The menu items gate on the history and the chord does not
     need to: a move with nowhere to go is already nothing. */
  useEffect(() => {
    const onKey = createHistoryChordHandler({ onMac: onMacPlatform(), go });
    const onButton = createHistoryButtonHandler(go);
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onButton);
    window.addEventListener('mouseup', onButton);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onButton);
      window.removeEventListener('mouseup', onButton);
    };
  }, [go]);
  useWindowEvent('menu:back', () => go('back'));
  useWindowEvent('menu:forward', () => go('forward'));
  // macOS's side buttons, taken natively because the page did not get them
  // (`side_buttons.rs`).
  useWindowEvent<Direction>('history:go', go);

  // Pushed rather than read, for the reason the preview gate is: the menu lives
  // in Rust and the history lives here.
  const canGoBack = canGo(visits, 'back');
  const canGoForward = canGo(visits, 'forward');
  useEffect(() => {
    void reportHistoryMoves(canGoBack, canGoForward).catch((e) =>
      console.error('Failed to report where the history can move', e),
    );
  }, [canGoBack, canGoForward]);

  // The menu is labelled in the language the UI resolved — a stored choice or
  // the OS-locale fallback — which only this side knows. Every window reports,
  // at mount and on each change, so the menu needs no ordering of its own.
  useEffect(() => {
    void reportUiLanguage(lang).catch((e) => console.error('Failed to report the UI language', e));
  }, [lang]);

  // ---- Explorer resize ------------------------------------------------------
  const commitExplorerWidth = useCallback((width: number) => {
    setExplorerWidth(width);
    void saveSetting('explorerWidth', width);
  }, []);

  const changeSide = useCallback((side: 'left' | 'right') => {
    setExplorerSide(side);
    void saveSetting('explorerSide', side);
  }, []);

  const changeSort = useCallback((sort: TreeSort) => {
    setExplorerSort(sort);
    void saveSetting('explorerSort', sort);
  }, []);

  const explorer = (
    <Explorer
      id={EXPLORER_ID}
      tree={tree}
      selectedPath={selected?.path ?? null}
      onSelect={showFile}
      onOpenFolder={openFolder}
      recentFolders={recentFolders}
      onChooseRecent={chooseRecentFolder}
      sort={explorerSort}
      onSortChange={changeSort}
    />
  );
  const resizer = (
    <ExplorerResizer
      side={explorerSide}
      width={explorerWidth}
      controls={EXPLORER_ID}
      onPreview={setExplorerWidth}
      onCommit={commitExplorerWidth}
    />
  );
  const viewer = (
    <Viewer
      file={selected}
      reloadToken={reloadToken}
      remembered={selected ? rememberedView(visits, selected.path) : null}
      onLeave={onLeave}
      findRef={findRef}
    />
  );

  return (
    <div className="app">
      <Toolbar
        selected={selected}
        rootDir={tree.rootDir}
        onOpenFolder={openFolder}
        explorerShown={explorerShown}
        explorerSide={explorerSide}
        explorerId={EXPLORER_ID}
        onToggleExplorer={toggleExplorer}
        explorerToggleRef={explorerToggleRef}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        onGo={go}
      />
      {/* Under the toolbar rather than inside the explorer: what it reports can
          be a menu choice made while a folder is open, which the explorer's empty
          state is not on screen for. */}
      {noticeFade.shown && (
        <div
          className={noticeFade.leaving ? 'app__notice is-leaving' : 'app__notice'}
          inert={noticeFade.leaving}
          onAnimationEnd={noticeFade.onAnimationEnd}
        >
          <Notice level="info" onDismiss={dismissNotice}>
            {noticeFade.shown}
          </Notice>
        </div>
      )}
      <div
        ref={bodyRef}
        className="app__body"
        data-side={explorerSide}
        style={{ '--explorer-width': `${explorerWidth}px` } as CSSProperties}
      >
        {/* A hidden explorer leaves its slots empty rather than taking them out,
            so the viewer keeps its position among its siblings: moved, it would
            remount, and the source / preview choice, the scroll position and a
            playing video would all be lost. */}
        {explorerSide === 'left' ? (
          <>
            {explorerShown && explorer}
            {explorerShown && resizer}
            {viewer}
          </>
        ) : (
          <>
            {viewer}
            {explorerShown && resizer}
            {explorerShown && explorer}
          </>
        )}
      </div>
      <footer className="app__footer">
        <button
          ref={settingsButtonRef}
          type="button"
          className="icon-btn"
          title={t('settings')}
          aria-label={t('settings')}
          onClick={openSettings}
        >
          <SettingsIcon />
        </button>
        <LinkStatus />
        <FileStatus />
      </footer>
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        side={explorerSide}
        onSideChange={changeSide}
        emoji={emoji}
        onPickEmojiDir={pickEmojiDir}
        onClearEmojiDir={clearEmojiDir}
        onPickSlideThemeDir={pickSlideThemeDir}
        onClearSlideThemeDir={clearSlideThemeDir}
        runningVersion={updater.runningVersion}
        autoCheckUpdates={autoCheckUpdates}
        onAutoCheckChange={changeAutoCheckUpdates}
        updateCheck={updater.check}
        onCheckForUpdate={() => checkForUpdate('manual')}
        covered={updater.flow.phase !== 'none'}
        returnFocusTo={settingsButtonRef}
      />
      {/* After the settings modal in document order, so it paints over it when a
          manual check turns one up while the modal is still open. */}
      {STORE ? null : (
        <UpdateDialog
          flow={updater.flow}
          runningVersion={updater.runningVersion}
          onConfirm={updater.confirmInstall}
          onDismiss={updater.dismiss}
        />
      )}
    </div>
  );
}
