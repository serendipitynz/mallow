//! The native menu, composed per platform, and the routing of its events to the
//! window that is focused when one arrives.
//!
//! **The menu ships on all three desktop platforms but is not one menu with the
//! macOS `cfg` removed** (TASK-12 decision 1). `AppHandle::set_menu` is app-wide
//! and assigns the menu to any window not given one explicitly (tauri-2.12.5
//! `src/app.rs:976-981`), so dropping the gate would give Windows and Linux a
//! menu bar carrying About / Services / Hide / Show All — items that compile
//! everywhere and mean nothing there. Each platform gets its own composition
//! instead, and the differences are written beside the items that carry them.
//!
//! **muda's GTK backend supports only Separator, Copy, Cut, Paste, SelectAll and
//! About as predefined kinds** (muda-0.20.0 `src/platform_impl/gtk/mod.rs:1180-1190`)
//! and draws every other one as a *disabled* entry (`:912-918`) rather than
//! failing — muda 0.19 skipped them on append instead. So on Linux anything else —
//! Quit, Close Window, Minimize — has to be an ordinary `MenuItem` with a handler of
//! its own, or it is an entry that cannot be chosen. Only a look at a Linux build
//! reveals either failure; that look happened on 2026-09-12, under muda 0.19, and
//! found Exit present — the ordinary item doing its job — and Undo / Redo absent.

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::menu::{Menu, MenuItem, MenuItemBuilder, PredefinedMenuItem, Submenu, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow, Window, Wry};
use tauri_plugin_store::{JsonValue, StoreExt};

use crate::menu_text::{text, Label, MenuLanguage, MAC_WORDING};

/// Fixed menu-item ids. A recent folder's id is **the folder path itself**, never
/// an index into the list: an index needs an id → path mapping kept in step with
/// every rebuild, and a stale mapping opens the wrong folder.
///
/// The two id spaces cannot collide, because a folder path from the dialog is
/// absolute — it begins with a separator or a drive letter — while every fixed id
/// below begins with a letter and carries no separator. `menu_action` resolves
/// the fixed ids first regardless, and what it hands back for anything else is
/// checked against the recent list before it is opened.
const NEW_WINDOW: &str = "file:new-window";
const OPEN: &str = "file:open";
const CLEAR_RECENT: &str = "recent:clear";
const PRINT: &str = "file:print";
const EXPORT_PDF: &str = "file:export-pdf";
const CLOSE_WINDOW: &str = "file:close-window";
const EXIT: &str = "file:exit";
const TOGGLE_EXPLORER: &str = "view:toggle-explorer";
const BACK: &str = "view:back";
const FORWARD: &str = "view:forward";
const FIND: &str = "edit:find";
const FIND_NEXT: &str = "edit:find-next";
const FIND_PREVIOUS: &str = "edit:find-previous";
const INSTALL_COMMAND: &str = "app:install-command";
const UNINSTALL_COMMAND: &str = "app:uninstall-command";
/// The disabled entry Open Recent shows when the list is empty. It has an id of
/// its own so a relabel can find it, and it is never sent, being disabled.
const NO_RECENT: &str = "recent:none";
/// Unprefixed because it predates this module and nothing is gained by churning
/// it; the event it sends is still `menu:settings`.
const SETTINGS: &str = "settings";

/// Whether `Print…` can ever be enabled on this platform.
///
/// **Linux is the one place a menu entry would show something that cannot
/// happen**: `print.rs` refuses there because the GTK dialog opens and never
/// returns, so an entry that looked enabled would be a press with no outcome and
/// no explanation. A `cfg` rather than a runtime platform test, for the reason
/// `print_window`'s own guard is one — it must not be able to fail open.
///
/// **`Export as PDF…` is deliberately not covered by this.** The two entries share
/// one gate on screen (`lib/markdown-preview`), but the platform veto belongs to
/// printing alone: on Linux the export is the *only* way a page leaves mallow.
#[cfg(target_os = "linux")]
const PRINTING_IS_REACHABLE: bool = false;
#[cfg(not(target_os = "linux"))]
const PRINTING_IS_REACHABLE: bool = true;

/// Back and forward follow each platform's browser rather than `CmdOrCtrl`
/// (TASK-44): Safari and Finder on macOS, every browser on Windows and Linux.
/// `lib/history-nav` binds the same keys in the frontend, which is what acts on
/// Windows, where a menu accelerator does not reach a WebView2-focused window
/// (`lib/close-window`) — and where `Alt+Left` is WebView2's own back navigation.
#[cfg(target_os = "macos")]
const BACK_ACCELERATOR: &str = "Cmd+[";
#[cfg(target_os = "macos")]
const FORWARD_ACCELERATOR: &str = "Cmd+]";
#[cfg(not(target_os = "macos"))]
const BACK_ACCELERATOR: &str = "Alt+Left";
#[cfg(not(target_os = "macos"))]
const FORWARD_ACCELERATOR: &str = "Alt+Right";

/// Find Next and Find Previous follow each platform's own keys rather than one
/// `CmdOrCtrl` chord (TASK-47): `Cmd+G` / `Cmd+Shift+G` on macOS, `F3` / `Shift+F3`
/// on Windows and Linux. `lib/find-chord` binds the same keys in the frontend,
/// which is what acts on Windows, where a menu accelerator does not reach a
/// WebView2-focused window (`lib/close-window`).
#[cfg(target_os = "macos")]
const FIND_NEXT_ACCELERATOR: &str = "Cmd+G";
#[cfg(target_os = "macos")]
const FIND_PREVIOUS_ACCELERATOR: &str = "Cmd+Shift+G";
#[cfg(not(target_os = "macos"))]
const FIND_NEXT_ACCELERATOR: &str = "F3";
#[cfg(not(target_os = "macos"))]
const FIND_PREVIOUS_ACCELERATOR: &str = "Shift+F3";

/// The store `src/lib/settings.ts` reads, named identically so both sides resolve
/// the same path (`recent.rs` says what sharing one instance costs).
const SETTINGS_STORE: &str = "settings.json";

/// Where the language the menu was last labelled in is kept between launches.
///
/// **Rust owns this key, and it is a record rather than a preference.** The UI
/// language is `lib/i18n`'s, in the WebView's localStorage, which Rust cannot
/// read — and the menu is built in `setup`, before any window exists to say what
/// it is. So each window reports the language it is showing
/// (`report_ui_language`), and what was reported last is what the next launch's
/// menu is built in. A second copy of the preference in settings.json was the
/// alternative (TASK-75), and it would need a migration and keeping two writes
/// in step, where this needs neither: a window's report is the language the UI
/// actually resolved, fallback included.
const MENU_LANGUAGE_KEY: &str = "menuLanguage";

/// The parts of the menu that change after it is built, plus what they change
/// from.
///
/// `previews`, `exports`, `moves` and `finds` are **per window** because the menu is not: one
/// menu bar serves whichever window is focused on macOS, so `Print…`, `Export as
/// PDF…`, Back, Forward and the three find entries have to show the focused
/// window's answer and change as focus moves. A single value would show whichever
/// window last reported.
pub struct MenuState {
    recent: Submenu<Wry>,
    clear_recent: MenuItem<Wry>,
    print: MenuItem<Wry>,
    export_pdf: MenuItem<Wry>,
    back: MenuItem<Wry>,
    forward: MenuItem<Wry>,
    find: [MenuItem<Wry>; 3],
    /// Every item and submenu whose text follows the UI language, with the label
    /// it carries. Open Recent's empty entry is not here: it is rebuilt with the
    /// list, so it is found in the submenu when it is relabelled.
    labelled: Vec<(Label, Labelled)>,
    /// The language the labels are in now.
    language: Mutex<MenuLanguage>,
    /// window label → whether that window's active view is a markdown preview.
    previews: Mutex<HashMap<String, bool>>,
    /// window label → whether that window's active view can be exported as PDF.
    exports: Mutex<HashMap<String, bool>>,
    /// window label → where that window's visit history can move.
    moves: Mutex<HashMap<String, HistoryMoves>>,
    /// window label → whether that window's active view has find.
    finds: Mutex<HashMap<String, bool>>,
}

/// A handle whose text can be set, whichever of the three kinds it is.
#[derive(Clone)]
enum Labelled {
    Item(MenuItem<Wry>),
    Predefined(PredefinedMenuItem<Wry>),
    Submenu(Submenu<Wry>),
}

impl Labelled {
    fn set_text(&self, text: &str) -> tauri::Result<()> {
        match self {
            Self::Item(item) => item.set_text(text),
            Self::Predefined(item) => item.set_text(text),
            Self::Submenu(submenu) => submenu.set_text(text),
        }
    }
}

/// Whether a window's visit history has anywhere to go in each direction.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct HistoryMoves {
    back: bool,
    forward: bool,
}

/// What a menu id asks for.
///
/// Pure and exhaustive so the routing can be tested without a menu: the branch
/// that matters is the fallback, which treats an unrecognised id as a recent
/// folder and is what AC #4's "the id is the path" costs.
#[derive(Debug, PartialEq, Eq)]
pub enum MenuAction {
    NewWindow,
    Open,
    OpenRecent(String),
    ClearRecent,
    Print,
    ExportPdf,
    Settings,
    CloseWindow,
    Exit,
    ToggleExplorer,
    Back,
    Forward,
    Find,
    FindNext,
    FindPrevious,
    InstallCommand,
    UninstallCommand,
    /// Open Recent's empty entry, which is disabled and so never chosen. Mapped
    /// so its id is never read as a folder path.
    NoRecentFolders,
}

pub fn menu_action(id: &str) -> MenuAction {
    match id {
        NEW_WINDOW => MenuAction::NewWindow,
        OPEN => MenuAction::Open,
        CLEAR_RECENT => MenuAction::ClearRecent,
        PRINT => MenuAction::Print,
        EXPORT_PDF => MenuAction::ExportPdf,
        SETTINGS => MenuAction::Settings,
        CLOSE_WINDOW => MenuAction::CloseWindow,
        EXIT => MenuAction::Exit,
        TOGGLE_EXPLORER => MenuAction::ToggleExplorer,
        BACK => MenuAction::Back,
        FORWARD => MenuAction::Forward,
        FIND => MenuAction::Find,
        FIND_NEXT => MenuAction::FindNext,
        FIND_PREVIOUS => MenuAction::FindPrevious,
        INSTALL_COMMAND => MenuAction::InstallCommand,
        UNINSTALL_COMMAND => MenuAction::UninstallCommand,
        NO_RECENT => MenuAction::NoRecentFolders,
        path => MenuAction::OpenRecent(path.to_string()),
    }
}

/// Whether `&` in a menu label marks the next character as a mnemonic. Win32 is
/// the one place it does — it underlines that character and draws no ampersand —
/// so a folder named `R&D` would otherwise show as `RD` there. AppKit draws the
/// text as given and GTK's mnemonic marker is `_`, so doubling it on those two
/// would put a second ampersand on screen.
#[cfg(windows)]
const AMPERSAND_IS_A_MNEMONIC: bool = true;
#[cfg(not(windows))]
const AMPERSAND_IS_A_MNEMONIC: bool = false;

/// The text a recent entry carries.
///
/// Two things happen to the path, and both are about how it is *displayed*, never
/// about what the id holds. The reader's home directory is abbreviated to `~`, so
/// a menu of ten absolute paths does not span the screen — and only when `home` is
/// a whole leading component, since `/Users/ann-marie` is not inside `/Users/ann`.
/// And where `&` is a mnemonic marker it is doubled, which is muda's own advice
/// ("To display a `&` without assigning a mnemonic, use `&&`").
///
/// `mnemonics` is an argument rather than a `cfg` read inside, so both answers are
/// covered by a test on one machine.
fn recent_label(path: &str, home: Option<&str>, mnemonics: bool) -> String {
    let shortened = match home.filter(|home| !home.is_empty()).and_then(|home| {
        path.strip_prefix(home)
            .filter(|rest| rest.is_empty() || rest.starts_with('/') || rest.starts_with('\\'))
    }) {
        Some(rest) => format!("~{rest}"),
        None => path.to_string(),
    };
    if mnemonics {
        shortened.replace('&', "&&")
    } else {
        shortened
    }
}

fn home_dir() -> Option<String> {
    std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")).ok()
}

/// The window that reports itself focused, if any.
///
/// **`webview_windows()` rather than `Manager::get_focused_window`**, which is
/// behind the `unstable` cargo feature this project does not enable and which
/// tauri documents as free to break in a minor release (tauri-2.12.5
/// `src/lib.rs:568-587`). Its implementation is this same scan.
#[cfg(not(target_os = "windows"))]
pub fn focused_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.webview_windows()
        .into_values()
        .find(|window| window.is_focused().unwrap_or(false))
}

/// The window that is the foreground window, if it is one of mallow's.
///
/// **Not `is_focused`, which stays false from launch until the reader switches
/// windows** (TASK-63, measured 2026-11-17). tao answers it from its own record
/// of the top-level HWND's keyboard focus (tao-0.37.2
/// `src/platform_impl/windows/window_state.rs:188-190`), and at launch the
/// top-level is activated and focused before its webview exists; WebView2's child
/// HWND then takes the focus and the top-level sees only `WM_KILLFOCUS`. A later
/// activation reads true only because wry's parent subclass moves the focus into
/// the webview before tao handles the same `WM_SETFOCUS`.
///
/// The foreground window keeps TASK-49's constraint by construction: a menu bar on
/// Windows belongs to its own window, so a menu chosen there is the foreground
/// one, and with every window minimised or behind another app there is none.
#[cfg(target_os = "windows")]
pub fn focused_window(app: &AppHandle) -> Option<WebviewWindow> {
    use windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    let foreground = unsafe { GetForegroundWindow() };
    if foreground.is_null() {
        return None;
    }
    app.webview_windows()
        .into_values()
        .find(|window| window.hwnd().is_ok_and(|hwnd| hwnd.0 == foreground))
}

/// Whether a menu chosen with the pointer can be delivered while no window
/// reports focus.
///
/// **On Linux the open menu holds the focus, not the window it belongs to**
/// (TASK-49): tao answers `is_focused` with `gtk::Window::is_active`
/// (tao-0.37.2 `src/platform_impl/linux/window.rs:597-599`), and GDK treats a
/// menu's grab as the focus moving to the grab window, so the toplevel stops
/// being active while its menu is open. The item's `activate` runs as the menu
/// closes and tauri delivers the event a loop turn later, ahead of the window
/// getting its focus back — so a menu chosen with the pointer found no focused
/// window and did nothing, while the same item reached through its accelerator,
/// with no menu open, worked. A `cfg!` rather than a `#[cfg]` so the rule and its
/// tests compile on every platform.
const MENU_EVENT_MAY_FIND_NO_FOCUS: bool = cfg!(target_os = "linux");

/// Which window a menu event acts on, given the focused one and the most recently
/// focused live one.
///
/// **The fallback is Linux's alone.** On macOS and Windows a menu with no window
/// focused is one chosen while every window is minimised or the app is behind
/// another, and acting on a window the reader cannot see would be the wrong
/// answer; there the focused window is the whole rule, as it was.
fn menu_target(
    focused: Option<String>,
    most_recent: impl FnOnce() -> Option<String>,
    may_find_no_focus: bool,
) -> Option<String> {
    match focused {
        Some(label) => Some(label),
        None if may_find_no_focus => most_recent(),
        None => None,
    }
}

/// The window a menu event acts on, and the one whose state the gated entries
/// show — one answer for both, so an entry is enabled for the window it would
/// act on.
pub fn menu_window(app: &AppHandle) -> Option<WebviewWindow> {
    let focused = focused_window(app).map(|window| window.label().to_string());
    let label = menu_target(focused, || crate::session::most_recent_window(app), MENU_EVENT_MAY_FIND_NO_FOCUS)?;
    app.get_webview_window(&label)
}

/// Send `event` to the window a menu event acts on, and to no other.
///
/// **This is the correction TASK-12 filed against `app.emit`**: the menu handler
/// used to broadcast `menu:settings`, which is harmless with one window and wrong
/// with several — every window opened its settings modal at once. The frontend
/// half is the other requirement, and neither works without it: a listener
/// registered with the plain `listen()` carries `EventTarget::Any`, which matches
/// whatever the emitter filtered on, so `App` listens through
/// `getCurrentWebviewWindow().listen` instead.
fn emit_focused<P: serde::Serialize + Clone>(app: &AppHandle, event: &str, payload: P) {
    let Some(window) = menu_window(app) else {
        eprintln!("mallow: a menu event found no window to act on ({event})");
        return;
    };
    if let Err(e) = app.emit_to(window.label(), event, payload) {
        eprintln!("mallow: a menu event could not be delivered ({e})");
    }
}

/// Rebuild the Open Recent submenu from the stored list, pruning entries whose
/// folder has gone.
///
/// **This is the one prune site.** `recent.rs` deliberately does not prune on
/// read: the check touches the filesystem, so doing it here means it runs when the
/// list is about to be shown and nowhere else.
///
/// Failure is logged rather than propagated: a menu that could not be refreshed
/// must not be what stops a folder being recorded, and every caller reaches this
/// with its own job already done.
pub fn refresh_recent(app: &AppHandle) {
    let Some(state) = app.try_state::<MenuState>() else {
        return;
    };
    let folders = match crate::recent::pruned_folders(app) {
        Ok(folders) => folders,
        Err(e) => {
            eprintln!("mallow: the recent folders could not be read for the menu ({e})");
            return;
        }
    };
    if let Err(e) = fill_recent(app, &state, &folders) {
        eprintln!("mallow: the Open Recent submenu could not be rebuilt ({e})");
    }
}

/// Replace the submenu's items in place (`items` / `remove_at` / `append`), so
/// only Open Recent is touched and not the whole menu bar.
fn fill_recent(app: &AppHandle, state: &MenuState, folders: &[String]) -> tauri::Result<()> {
    // The count is read once rather than per iteration: every one of these calls
    // marshals to the main thread and waits for it (tauri-2.12.5
    // `src/menu/mod.rs:26-40`).
    let existing = state.recent.items()?.len();
    for _ in 0..existing {
        state.recent.remove_at(0)?;
    }

    let home = home_dir();
    if folders.is_empty() {
        let language = state.language.lock().map(|language| *language).unwrap_or_default();
        let empty = MenuItemBuilder::with_id(NO_RECENT, text(language, Label::NoRecentFolders, MAC_WORDING))
            .enabled(false)
            .build(app)?;
        state.recent.append(&empty)?;
    }
    for folder in folders {
        let item =
            MenuItemBuilder::with_id(folder.as_str(), recent_label(folder, home.as_deref(), AMPERSAND_IS_A_MNEMONIC))
                .build(app)?;
        state.recent.append(&item)?;
    }
    state.clear_recent.set_enabled(!folders.is_empty())?;
    Ok(())
}

/// Record whether this window's active view is a markdown preview, and show the
/// answer on `Print…` if this window is the focused one.
///
/// **The condition stays where it is measured.** `MarkdownView` publishes it to
/// `lib/markdown-preview`, which is what the print chord reads; this is a second
/// reader of that same flag rather than a second definition of it, because the
/// menu lives in a process that cannot see the DOM.
///
/// **Answers `Ok` where there is no menu** rather than failing: an unattended
/// build renders the same markdown preview and builds no menu at all, and a
/// measurement run must not spend its output on an error per view change.
#[tauri::command]
pub fn report_markdown_preview(active: bool, window: Window) -> Result<(), String> {
    let app = window.app_handle();
    let Some(state) = app.try_state::<MenuState>() else {
        return Ok(());
    };
    state
        .previews
        .lock()
        .map_err(|e| e.to_string())?
        .insert(window.label().to_string(), active);
    apply_focused_gates(app);
    Ok(())
}

/// Record whether this window's active view can be exported as PDF, and show the
/// answer on `Export as PDF…` if this window is the focused one.
///
/// **Apart from `report_markdown_preview` since TASK-77**: a deck shown as slides
/// exports and does not print, so the two entries no longer share one answer.
/// Whether a view exports is decided in the frontend (`lib/pdf-target`: the view
/// registers what it exports), and like the other reports this answers `Ok` where
/// there is no menu.
#[tauri::command]
pub fn report_pdf_export_available(available: bool, window: Window) -> Result<(), String> {
    let app = window.app_handle();
    let Some(state) = app.try_state::<MenuState>() else {
        return Ok(());
    };
    state
        .exports
        .lock()
        .map_err(|e| e.to_string())?
        .insert(window.label().to_string(), available);
    apply_focused_gates(app);
    Ok(())
}

/// Record where this window's visit history can move, and show it on Back and
/// Forward if this window is the focused one. The history lives in the
/// frontend, so the answer is pushed as `report_markdown_preview`'s is; and like
/// that one it answers `Ok` where there is no menu.
#[tauri::command]
pub fn report_history_moves(back: bool, forward: bool, window: Window) -> Result<(), String> {
    let app = window.app_handle();
    let Some(state) = app.try_state::<MenuState>() else {
        return Ok(());
    };
    state
        .moves
        .lock()
        .map_err(|e| e.to_string())?
        .insert(window.label().to_string(), HistoryMoves { back, forward });
    apply_focused_gates(app);
    Ok(())
}

/// Record whether this window's active view has find, and show the answer on the
/// three find entries if this window is the focused one. Whether it does is
/// decided in the frontend (`lib/find-target`: the view registers what it
/// searches), so it is pushed as `report_markdown_preview`'s answer is; and like
/// that one it answers `Ok` where there is no menu.
#[tauri::command]
pub fn report_find_available(available: bool, window: Window) -> Result<(), String> {
    let app = window.app_handle();
    let Some(state) = app.try_state::<MenuState>() else {
        return Ok(());
    };
    state
        .finds
        .lock()
        .map_err(|e| e.to_string())?
        .insert(window.label().to_string(), available);
    apply_focused_gates(app);
    Ok(())
}

/// Label the menu in the language this window's UI is showing, and keep it for
/// the next launch.
///
/// **Every window reports, whenever its language changes and once at mount**,
/// which is a predicate rather than a call beside the language setting: a change
/// made in Settings reaches the other windows as `settings:change`, and each one
/// reports what it then shows. The menu is one app-wide object whose items every
/// window's menu bar shares, so the first report relabels all of them and the
/// rest find nothing to do. The mount-time report is what corrects a menu built
/// before any report was kept, and what makes a UI that fell back to the OS
/// locale label the menu in the same language.
///
/// **Only the text changes** — no item is rebuilt, so ids, accelerators, enabled
/// state and the Open Recent entries stay as they are. Linux is the exception for
/// the submenu titles alone (`rebuild_submenu_titles`), and even there what is
/// rebuilt is GTK's widgets, from items that keep all of those.
///
/// **Answers `Ok` and writes nothing where there is no menu**: an unattended
/// build builds none, and a measurement run must leave settings.json as it found
/// it.
#[tauri::command]
pub fn report_ui_language(language: String, window: Window) -> Result<(), String> {
    let app = window.app_handle();
    let Some(state) = app.try_state::<MenuState>() else {
        return Ok(());
    };
    let language = MenuLanguage::from_code(&language).ok_or_else(|| format!("not a UI language: {language}"))?;
    // Released before any item is touched: setting a label waits on the main
    // thread (tauri-2.12.5 `src/menu/mod.rs:26-40`), and the main thread is where
    // Clear Recent reads this lock while rebuilding Open Recent.
    {
        let mut current = state.language.lock().map_err(|e| e.to_string())?;
        if *current == language {
            return Ok(());
        }
        *current = language;
    }
    relabel(&state, language);
    #[cfg(target_os = "linux")]
    if let Err(e) = rebuild_submenu_titles(app) {
        eprintln!("mallow: the menu bar's titles could not be rebuilt ({e})");
    }
    app.store(SETTINGS_STORE)
        .map_err(|e| e.to_string())?
        .set(MENU_LANGUAGE_KEY, language.code());
    Ok(())
}

/// Set every label to `language`'s text. A label that cannot be set is logged
/// and the rest are still set, so one failure leaves one entry behind rather
/// than the menu.
fn relabel(state: &MenuState, language: MenuLanguage) {
    for (label, item) in &state.labelled {
        if let Err(e) = item.set_text(text(language, *label, MAC_WORDING)) {
            eprintln!("mallow: a menu label could not be set ({label:?}: {e})");
        }
    }
    let empty = state.recent.items().ok().and_then(|items| {
        items
            .into_iter()
            .find(|item| item.id() == NO_RECENT)
            .and_then(|item| item.as_menuitem().cloned())
    });
    if let Some(empty) = empty {
        if let Err(e) = empty.set_text(text(language, Label::NoRecentFolders, MAC_WORDING)) {
            eprintln!("mallow: a menu label could not be set (NoRecentFolders: {e})");
        }
    }
}

/// Put GTK's widgets for every top-level submenu back from what muda holds, which
/// after `relabel` is the new text.
///
/// **A submenu's title on GTK is a label packed inside a box** (muda-0.20.0
/// `src/platform_impl/gtk/mod.rs`, `create_gtk_submenu`), and
/// `gtk_menu_item_set_label` only reaches a label that is the item's own child,
/// so `set_text` records the new title and leaves the one on screen — measured on
/// Ubuntu 24.04, where a language change reached the menu bar only on a relaunch.
/// Taking each submenu out of the bar and putting it back at its place builds its
/// widgets again in every window, Open Recent's title inside File included. The
/// items themselves are muda's and are untouched, so ids, accelerators and enabled
/// state come back as they were.
#[cfg(target_os = "linux")]
fn rebuild_submenu_titles(app: &AppHandle) -> tauri::Result<()> {
    let Some(menu) = app.menu() else {
        return Ok(());
    };
    for (position, item) in menu.items()?.into_iter().enumerate() {
        if let Some(submenu) = item.as_submenu() {
            menu.remove_at(position)?;
            menu.insert(submenu, position)?;
        }
    }
    Ok(())
}

/// The language a stored `menuLanguage` names, or English where there is none
/// or it names no language this build has.
fn stored_language(value: Option<JsonValue>) -> MenuLanguage {
    value
        .as_ref()
        .and_then(JsonValue::as_str)
        .and_then(MenuLanguage::from_code)
        .unwrap_or_default()
}

/// Enable or disable every entry gated per window — `Print…` and `Export as PDF…`
/// on the active view, each on its own report, Back and Forward on the visit history, the find entries on
/// whether the view has find — from the focused window's reported state.
pub fn apply_focused_gates(app: &AppHandle) {
    let Some(state) = app.try_state::<MenuState>() else {
        return;
    };
    let focused = menu_window(app);
    let label = focused.as_ref().map(|window| window.label());
    let active = match (label, state.previews.lock()) {
        (Some(label), Ok(previews)) => previews.get(label).copied().unwrap_or(false),
        _ => false,
    };
    let export = match (label, state.exports.lock()) {
        (Some(label), Ok(exports)) => exports.get(label).copied().unwrap_or(false),
        _ => false,
    };
    let moves = match (label, state.moves.lock()) {
        (Some(label), Ok(moves)) => moves.get(label).copied().unwrap_or_default(),
        _ => HistoryMoves::default(),
    };
    let find = match (label, state.finds.lock()) {
        (Some(label), Ok(finds)) => finds.get(label).copied().unwrap_or(false),
        _ => false,
    };
    let _ = state.print.set_enabled(active && PRINTING_IS_REACHABLE);
    let _ = state.export_pdf.set_enabled(export);
    let _ = state.back.set_enabled(moves.back);
    let _ = state.forward.set_enabled(moves.forward);
    for item in &state.find {
        let _ = item.set_enabled(find);
    }
}

/// Forget a destroyed window's reported state, and show whoever has focus now.
pub fn drop_window_gate(window: &Window) {
    let app = window.app_handle();
    let Some(state) = app.try_state::<MenuState>() else {
        return;
    };
    if let Ok(mut previews) = state.previews.lock() {
        previews.remove(window.label());
    }
    if let Ok(mut exports) = state.exports.lock() {
        exports.remove(window.label());
    }
    if let Ok(mut moves) = state.moves.lock() {
        moves.remove(window.label());
    }
    if let Ok(mut finds) = state.finds.lock() {
        finds.remove(window.label());
    }
    apply_focused_gates(app);
}

/// Route one menu event to the focused window.
///
/// **Nothing here builds a window inline.** tauri-2.12.5's
/// `WebviewWindowBuilder::from_config` deadlocks when reached from a synchronous
/// command *or from an event handler* (`src/webview/webview_window.rs:114-116`,
/// wry#583), and this is the handler the doc names alongside the commands
/// TASK-12.2 already moved off. New Window therefore hands off to the async
/// runtime; measured on Windows 2026-09-10, the inline form paints a white window
/// that cannot even be closed, while macOS and Linux are unaffected.
pub fn handle_event(app: &AppHandle, id: &str) {
    match menu_action(id) {
        MenuAction::NewWindow => {
            let app = app.clone();
            let spawner = menu_window(&app).map(|focused| focused.as_ref().window());
            tauri::async_runtime::spawn(async move {
                if let Err(e) = crate::window::create_window(&app, None, None, spawner) {
                    eprintln!("mallow: New Window could not open a window ({e})");
                }
            });
        }
        // The picker, the print call and the export all belong to the window:
        // each needs a capability granted per window, a dialog parented to it, or
        // the frontend state the chord already reads. So the menu says what was
        // chosen and the focused window does it — which is also what keeps one
        // implementation behind both the chord and the item.
        MenuAction::Open => emit_focused(app, "menu:open", ()),
        MenuAction::Print => emit_focused(app, "menu:print", ()),
        MenuAction::ExportPdf => emit_focused(app, "menu:export-pdf", ()),
        MenuAction::Settings => emit_focused(app, "menu:settings", ()),
        MenuAction::ToggleExplorer => emit_focused(app, "menu:toggle-explorer", ()),
        MenuAction::Back => emit_focused(app, "menu:back", ()),
        MenuAction::Forward => emit_focused(app, "menu:forward", ()),
        MenuAction::Find => emit_focused(app, "menu:find", ()),
        MenuAction::FindNext => emit_focused(app, "menu:find-next", ()),
        MenuAction::FindPrevious => emit_focused(app, "menu:find-previous", ()),
        // The window asks the reader before replacing a file mallow did not write
        // and says what happened, in the app's own language, which the native
        // menu does not have.
        MenuAction::InstallCommand => emit_focused(app, "menu:install-command", ()),
        MenuAction::UninstallCommand => emit_focused(app, "menu:uninstall-command", ()),
        MenuAction::ClearRecent => {
            if let Err(e) = crate::recent::clear_recent_list(app) {
                eprintln!("mallow: the recent folders could not be cleared ({e})");
            }
            refresh_recent(app);
        }
        // **Checked against the list rather than trusted.** The id is the folder
        // path, so an id this build did not put in the submenu would otherwise be
        // opened as one. What the check reads is the same list the submenu was
        // built from, which is not a mapping to keep in step. That check now
        // lives in `open_recent`, which the in-app list reaches through a command
        // — one decision behind two entries rather than two that can drift.
        //
        // **The modifier is read here and nowhere earlier, because there is
        // nowhere earlier**: muda's handler slot is a `OnceCell` tauri fills at
        // `build()`, so the click-time state is unreachable and this asks the OS
        // what is held now (`crate::modifier`). A build that cannot ask answers
        // `None`, which is taken as "not held" — the gesture is then carried by
        // the in-app list alone, which is what keeps it from silently doing
        // nothing anywhere (TASK-12.5 AC #4).
        MenuAction::OpenRecent(path) => {
            let new_window = crate::modifier::new_window_modifier_held().unwrap_or(false);
            let spawner = menu_window(app).map(|focused| focused.as_ref().window());
            match crate::open_recent::act_on_recent(app, &path, new_window, spawner) {
                crate::open_recent::RecentChoice::Replace => emit_focused(app, "menu:open-recent", path),
                // The reason travels with the path: the same branch answers a
                // folder deleted under the reader and a list emptied in another
                // window, and only one of the two sentences is ever true.
                crate::open_recent::RecentChoice::Missing { gone } => {
                    emit_focused(app, "menu:recent-missing", crate::open_recent::MissingRecent { folder: path, gone });
                }
                crate::open_recent::RecentChoice::Focused { .. } | crate::open_recent::RecentChoice::Opened => {}
            }
        }
        MenuAction::CloseWindow => {
            if let Some(window) = menu_window(app) {
                let _ = window.close();
            }
        }
        MenuAction::Exit => app.exit(0),
        MenuAction::NoRecentFolders => {}
    }
}

/// Build the menu, set it app-wide, and keep what has to change afterwards.
///
/// Called from `setup` **before any window is created**, because a window takes
/// the app-wide menu at creation (tauri-2.12.5 `src/window/mod.rs:394-398`) and on
/// Windows and Linux the menu bar belongs to the window rather than to the
/// application.
///
/// **Compiled into an unattended build even though nothing there calls it**, and
/// that is deliberate: the `paper` job is the only CI that runs a Windows or a
/// macOS Rust toolchain, and it builds with `MALLOW_UNATTENDED=1` — so gating
/// this out would leave the arms below compiled by no CI job at all except
/// ubuntu's. An unused function is cheaper than an arm nothing type-checks.
#[cfg_attr(unattended, allow(dead_code))]
pub fn init(app: &AppHandle) -> tauri::Result<()> {
    let language = stored_language(
        app.store(SETTINGS_STORE)
            .ok()
            .and_then(|store| store.get(MENU_LANGUAGE_KEY)),
    );
    let t = move |label: Label| text(language, label, MAC_WORDING);
    let mut labels = Labels::default();

    let new_window = labels.item(
        Label::NewWindow,
        MenuItemBuilder::with_id(NEW_WINDOW, t(Label::NewWindow))
            .accelerator("CmdOrCtrl+N")
            .build(app)?,
    );
    let open = labels.item(
        Label::Open,
        MenuItemBuilder::with_id(OPEN, t(Label::Open))
            .accelerator("CmdOrCtrl+O")
            .build(app)?,
    );
    let recent = labels.submenu(Label::OpenRecent, SubmenuBuilder::new(app, t(Label::OpenRecent)).build()?);
    let clear_recent =
        labels.item(Label::ClearRecent, MenuItemBuilder::with_id(CLEAR_RECENT, t(Label::ClearRecent)).build(app)?);
    // **Both start disabled and neither is ever enabled by the menu itself.** A
    // window has to report a markdown preview first, and at this point no window
    // exists at all.
    let print = labels.item(
        Label::Print,
        MenuItemBuilder::with_id(PRINT, t(Label::Print))
            .accelerator("CmdOrCtrl+P")
            .enabled(false)
            .build(app)?,
    );
    let export_pdf = labels.item(
        Label::ExportPdf,
        MenuItemBuilder::with_id(EXPORT_PDF, t(Label::ExportPdf))
            .accelerator("CmdOrCtrl+E")
            .enabled(false)
            .build(app)?,
    );
    let settings = labels.item(
        Label::Settings,
        MenuItemBuilder::with_id(SETTINGS, t(Label::Settings))
            .accelerator("CmdOrCtrl+,")
            .build(app)?,
    );
    // A plain item rather than a check item: a check would have to follow a
    // preference that changes from any window, and `settings.rs` relays changes
    // without reading what they carry. The toolbar's toggle states it instead.
    let toggle_explorer = labels.item(
        Label::ToggleExplorer,
        MenuItemBuilder::with_id(TOGGLE_EXPLORER, t(Label::ToggleExplorer))
            .accelerator("CmdOrCtrl+B")
            .build(app)?,
    );
    // Disabled until the focused window reports a history with somewhere to go,
    // for the reason `Print…` starts disabled.
    let back = labels.item(
        Label::Back,
        MenuItemBuilder::with_id(BACK, t(Label::Back))
            .accelerator(BACK_ACCELERATOR)
            .enabled(false)
            .build(app)?,
    );
    let forward = labels.item(
        Label::Forward,
        MenuItemBuilder::with_id(FORWARD, t(Label::Forward))
            .accelerator(FORWARD_ACCELERATOR)
            .enabled(false)
            .build(app)?,
    );
    // Disabled until the focused window reports a view that has find.
    let find = [
        labels.item(
            Label::Find,
            MenuItemBuilder::with_id(FIND, t(Label::Find))
                .accelerator("CmdOrCtrl+F")
                .enabled(false)
                .build(app)?,
        ),
        labels.item(
            Label::FindNext,
            MenuItemBuilder::with_id(FIND_NEXT, t(Label::FindNext))
                .accelerator(FIND_NEXT_ACCELERATOR)
                .enabled(false)
                .build(app)?,
        ),
        labels.item(
            Label::FindPrevious,
            MenuItemBuilder::with_id(FIND_PREVIOUS, t(Label::FindPrevious))
                .accelerator(FIND_PREVIOUS_ACCELERATOR)
                .enabled(false)
                .build(app)?,
        ),
    ];

    let about = tauri::menu::AboutMetadataBuilder::new()
        .name(Some("mallow"))
        .version(Some(env!("CARGO_PKG_VERSION")))
        // Shown at the size the About dialog asks for, which is why the 2x asset
        // is the one included.
        .icon(tauri::image::Image::from_bytes(include_bytes!("../icons/128x128@2x.png")).ok())
        .build();

    let (menu, window_menu) = compose(
        app,
        &mut labels,
        t,
        &new_window,
        &open,
        &recent,
        &clear_recent,
        &print,
        &export_pdf,
        &settings,
        &toggle_explorer,
        &back,
        &forward,
        &find,
        about,
    )?;
    app.set_menu(menu)?;
    register_windows_menu(window_menu)?;

    app.manage(MenuState {
        recent,
        clear_recent,
        print,
        export_pdf,
        back,
        forward,
        find,
        labelled: labels.0,
        language: Mutex::new(language),
        previews: Mutex::new(HashMap::new()),
        exports: Mutex::new(HashMap::new()),
        moves: Mutex::new(HashMap::new()),
        finds: Mutex::new(HashMap::new()),
    });
    refresh_recent(app);
    Ok(())
}

/// What `init` collects for `MenuState::labelled`: each handle is recorded as it
/// is built and handed back, so an item cannot be built without being relabelled.
#[derive(Default)]
struct Labels(Vec<(Label, Labelled)>);

#[cfg_attr(unattended, allow(dead_code))]
impl Labels {
    fn item(&mut self, label: Label, item: MenuItem<Wry>) -> MenuItem<Wry> {
        self.0.push((label, Labelled::Item(item.clone())));
        item
    }

    fn predefined(&mut self, label: Label, item: PredefinedMenuItem<Wry>) -> PredefinedMenuItem<Wry> {
        self.0.push((label, Labelled::Predefined(item.clone())));
        item
    }

    fn submenu(&mut self, label: Label, submenu: Submenu<Wry>) -> Submenu<Wry> {
        self.0.push((label, Labelled::Submenu(submenu.clone())));
        submenu
    }
}

/// Cut / Copy / Paste / Select All everywhere, with Undo and Redo ahead of them
/// where the backend carries them, and the three find entries after them — as
/// ordinary items, so no backend has a predefined kind it does not carry.
///
/// **Linux is the one platform without those two, and that is GTK's doing rather
/// than a choice**: muda's backend does not carry either predefined kind and draws
/// them disabled, so listing them there would open the submenu on two entries that
/// cannot be chosen, and an ordinary item in their place would mean driving a
/// WebView's undo stack from Rust.
///
/// **Nothing in mallow's own UI can be edited** — every control in the settings
/// modal is a button — so the only editable text any of these six can reach is a
/// control inside a document the rendered HTML view is showing. **The frame's
/// sandbox does not make those read-only**: `allow-forms` gates form
/// *submission*, not whether an `<input>` or a `contenteditable` takes typing.
/// **Whether these entries actually reach that content has been measured on no
/// platform**, which is why they stay as they were — dropping them would be
/// acting on an assumption about behaviour nobody has looked at, and a viewed
/// document's own controls are reachable whatever one thinks of the workflow.
#[cfg_attr(unattended, allow(dead_code))]
fn edit_submenu(
    app: &AppHandle,
    labels: &mut Labels,
    t: impl Fn(Label) -> &'static str,
    find: &[MenuItem<Wry>; 3],
) -> tauri::Result<Submenu<Wry>> {
    let builder = SubmenuBuilder::new(app, t(Label::Edit));
    #[cfg(not(target_os = "linux"))]
    let builder = builder
        .item(&labels.predefined(Label::Undo, PredefinedMenuItem::undo(app, Some(t(Label::Undo)))?))
        .item(&labels.predefined(Label::Redo, PredefinedMenuItem::redo(app, Some(t(Label::Redo)))?))
        .separator();
    let [find, find_next, find_previous] = find;
    let edit_menu = builder
        .item(&labels.predefined(Label::Cut, PredefinedMenuItem::cut(app, Some(t(Label::Cut)))?))
        .item(&labels.predefined(Label::Copy, PredefinedMenuItem::copy(app, Some(t(Label::Copy)))?))
        .item(&labels.predefined(Label::Paste, PredefinedMenuItem::paste(app, Some(t(Label::Paste)))?))
        .item(&labels.predefined(Label::SelectAll, PredefinedMenuItem::select_all(app, Some(t(Label::SelectAll)))?))
        .separator()
        .item(find)
        .item(find_next)
        .item(find_previous)
        .build()?;
    Ok(labels.submenu(Label::Edit, edit_menu))
}

/// Register the macOS Window submenu with AppKit, **after the menu is the
/// application's main menu and never before**.
///
/// muda resolves the NSMenu to register by going through
/// `NSApplication.mainMenu()` and its delegate (muda-0.20.0
/// `src/platform_impl/macos/mod.rs:600-605`), and **returns having done nothing**
/// when there is no main menu yet — so called while the menu was being composed
/// this would fail silently, and the Window menu would simply never list the open
/// windows.
#[cfg(target_os = "macos")]
#[cfg_attr(unattended, allow(dead_code))]
fn register_windows_menu(window_menu: Option<Submenu<Wry>>) -> tauri::Result<()> {
    if let Some(window_menu) = window_menu {
        window_menu.set_as_windows_menu_for_nsapp()?;
    }
    Ok(())
}

#[cfg(not(target_os = "macos"))]
#[cfg_attr(unattended, allow(dead_code))]
fn register_windows_menu(_window_menu: Option<Submenu<Wry>>) -> tauri::Result<()> {
    Ok(())
}

/// The per-platform composition. Everything above is shared; what differs is
/// which submenus exist and which items are predefined.
///
/// The second half of the answer is the macOS Window submenu, handed back rather
/// than registered here — see `register_windows_menu` for why that ordering is
/// load-bearing. It is `None` on every other platform.
///
/// **Every predefined item is given its text** rather than left to muda's
/// English default, so it follows the UI language with the rest (TASK-75).
#[cfg_attr(unattended, allow(dead_code))]
#[allow(clippy::too_many_arguments)]
fn compose(
    app: &AppHandle,
    labels: &mut Labels,
    t: impl Fn(Label) -> &'static str + Copy,
    new_window: &MenuItem<Wry>,
    open: &MenuItem<Wry>,
    recent: &Submenu<Wry>,
    clear_recent: &MenuItem<Wry>,
    print: &MenuItem<Wry>,
    export_pdf: &MenuItem<Wry>,
    settings: &MenuItem<Wry>,
    toggle_explorer: &MenuItem<Wry>,
    back: &MenuItem<Wry>,
    forward: &MenuItem<Wry>,
    find: &[MenuItem<Wry>; 3],
    about: tauri::menu::AboutMetadata<'_>,
) -> tauri::Result<(Menu<Wry>, Option<Submenu<Wry>>)> {
    // The same View menu on all three, and made of ordinary items only, so no
    // backend has a predefined kind it does not carry.
    let view_menu = labels.submenu(
        Label::View,
        SubmenuBuilder::new(app, t(Label::View))
            .item(toggle_explorer)
            .separator()
            .item(back)
            .item(forward)
            .build()?,
    );

    #[cfg(target_os = "macos")]
    {
        // macOS alone: the binary is inside the bundle and on no `PATH`, while the
        // Windows installers and the Linux packages put a command there themselves
        // (TASK-62).
        let install_command = labels.item(
            Label::InstallCommand,
            MenuItemBuilder::with_id(INSTALL_COMMAND, t(Label::InstallCommand)).build(app)?,
        );
        let uninstall_command = labels.item(
            Label::UninstallCommand,
            MenuItemBuilder::with_id(UNINSTALL_COMMAND, t(Label::UninstallCommand)).build(app)?,
        );
        let about =
            labels.predefined(Label::About, PredefinedMenuItem::about(app, Some(t(Label::About)), Some(about))?);
        let services = labels.predefined(Label::Services, PredefinedMenuItem::services(app, Some(t(Label::Services)))?);
        let hide = labels.predefined(Label::Hide, PredefinedMenuItem::hide(app, Some(t(Label::Hide)))?);
        let hide_others =
            labels.predefined(Label::HideOthers, PredefinedMenuItem::hide_others(app, Some(t(Label::HideOthers)))?);
        let show_all = labels.predefined(Label::ShowAll, PredefinedMenuItem::show_all(app, Some(t(Label::ShowAll)))?);
        let quit = labels.predefined(Label::Quit, PredefinedMenuItem::quit(app, Some(t(Label::Quit)))?);
        // The app's name, in every language, so not a label.
        let app_menu = SubmenuBuilder::new(app, "mallow")
            .item(&about)
            .separator()
            .item(settings)
            .separator()
            .item(&install_command)
            .item(&uninstall_command)
            .separator()
            .item(&services)
            .separator()
            .item(&hide)
            .item(&hide_others)
            .item(&show_all)
            .separator()
            .item(&quit)
            .build()?;

        // `close_window` is the predefined item here and an ordinary one
        // everywhere else: muda derives a predefined item's accelerator from its
        // type and offers no setter (muda-0.20.0 `src/items/predefined.rs:661-667`),
        // which is `CmdOrCtrl+W` on macOS and `Alt+F4` elsewhere.
        let close_window =
            labels.predefined(Label::CloseWindow, PredefinedMenuItem::close_window(app, Some(t(Label::CloseWindow)))?);
        let file_menu = labels.submenu(
            Label::File,
            SubmenuBuilder::new(app, t(Label::File))
                .item(new_window)
                .item(open)
                .item(recent)
                .separator()
                .item(clear_recent)
                .separator()
                .item(print)
                .item(export_pdf)
                .separator()
                .item(&close_window)
                .build()?,
        );

        let edit_menu = edit_submenu(app, labels, t, find)?;

        // Registering the submenu with AppKit is what makes it list the open
        // windows; Minimize and Zoom are this menu's own items.
        let minimize = labels.predefined(Label::Minimize, PredefinedMenuItem::minimize(app, Some(t(Label::Minimize)))?);
        let zoom = labels.predefined(Label::Zoom, PredefinedMenuItem::maximize(app, Some(t(Label::Zoom)))?);
        let window_menu = labels.submenu(
            Label::Window,
            SubmenuBuilder::new(app, t(Label::Window))
                .item(&minimize)
                .item(&zoom)
                .build()?,
        );

        let menu = tauri::menu::MenuBuilder::new(app)
            .item(&app_menu)
            .item(&file_menu)
            .item(&edit_menu)
            .item(&view_menu)
            .item(&window_menu)
            .build()?;
        Ok((menu, Some(window_menu)))
    }

    #[cfg(not(target_os = "macos"))]
    {
        let close_window = labels.item(
            Label::CloseWindow,
            MenuItemBuilder::with_id(CLOSE_WINDOW, t(Label::CloseWindow))
                .accelerator("CmdOrCtrl+W")
                .build(app)?,
        );

        let mut file_menu = SubmenuBuilder::new(app, t(Label::File))
            .item(new_window)
            .item(open)
            .item(recent)
            .separator()
            .item(clear_recent)
            .separator()
            .item(print)
            .item(export_pdf)
            .separator()
            .item(settings)
            .separator()
            .item(&close_window);

        // Quit is one of the predefined kinds GTK draws disabled, so on Linux it
        // is an ordinary item calling `AppHandle::exit`. On Windows the predefined one
        // carries the platform's own quit behaviour.
        #[cfg(target_os = "linux")]
        {
            let exit = labels.item(Label::Exit, MenuItemBuilder::with_id(EXIT, t(Label::Exit)).build(app)?);
            file_menu = file_menu.item(&exit);
        }
        #[cfg(not(target_os = "linux"))]
        {
            let exit = labels.predefined(Label::Exit, PredefinedMenuItem::quit(app, Some(t(Label::Exit)))?);
            file_menu = file_menu.item(&exit);
        }
        let file_menu = labels.submenu(Label::File, file_menu.build()?);

        let edit_menu = edit_submenu(app, labels, t, find)?;

        // About is in GTK's supported set, which is why Help needs no Linux arm.
        let about =
            labels.predefined(Label::About, PredefinedMenuItem::about(app, Some(t(Label::About)), Some(about))?);
        let help_menu = labels.submenu(Label::Help, SubmenuBuilder::new(app, t(Label::Help)).item(&about).build()?);

        let menu = tauri::menu::MenuBuilder::new(app)
            .item(&file_menu)
            .item(&edit_menu)
            .item(&view_menu)
            .item(&help_menu)
            .build()?;
        Ok((menu, None))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_fixed_id_resolves_to_its_own_action() {
        assert_eq!(menu_action(NEW_WINDOW), MenuAction::NewWindow);
        assert_eq!(menu_action(OPEN), MenuAction::Open);
        assert_eq!(menu_action(CLEAR_RECENT), MenuAction::ClearRecent);
        assert_eq!(menu_action(PRINT), MenuAction::Print);
        assert_eq!(menu_action(EXPORT_PDF), MenuAction::ExportPdf);
        assert_eq!(menu_action(SETTINGS), MenuAction::Settings);
        assert_eq!(menu_action(CLOSE_WINDOW), MenuAction::CloseWindow);
        assert_eq!(menu_action(EXIT), MenuAction::Exit);
        assert_eq!(menu_action(TOGGLE_EXPLORER), MenuAction::ToggleExplorer);
        assert_eq!(menu_action(BACK), MenuAction::Back);
        assert_eq!(menu_action(INSTALL_COMMAND), MenuAction::InstallCommand);
        assert_eq!(menu_action(UNINSTALL_COMMAND), MenuAction::UninstallCommand);
        assert_eq!(menu_action(FORWARD), MenuAction::Forward);
        assert_eq!(menu_action(FIND), MenuAction::Find);
        assert_eq!(menu_action(FIND_NEXT), MenuAction::FindNext);
        assert_eq!(menu_action(FIND_PREVIOUS), MenuAction::FindPrevious);
        assert_eq!(menu_action(NO_RECENT), MenuAction::NoRecentFolders);
    }

    /// The id a recent entry carries is the path, which is what makes this the
    /// fallback arm rather than a lookup.
    #[test]
    fn any_other_id_is_read_as_a_folder_path() {
        assert_eq!(menu_action("/Users/reader/notes"), MenuAction::OpenRecent("/Users/reader/notes".to_string()));
        assert_eq!(menu_action(r"C:\notes"), MenuAction::OpenRecent(r"C:\notes".to_string()));
    }

    /// A path from the folder dialog is absolute, and no fixed id is, so the two
    /// id spaces cannot meet.
    #[test]
    fn no_fixed_id_looks_like_an_absolute_path() {
        for id in [
            NEW_WINDOW,
            OPEN,
            CLEAR_RECENT,
            PRINT,
            EXPORT_PDF,
            SETTINGS,
            CLOSE_WINDOW,
            EXIT,
            TOGGLE_EXPLORER,
            BACK,
            FORWARD,
            FIND,
            FIND_NEXT,
            FIND_PREVIOUS,
            INSTALL_COMMAND,
            UNINSTALL_COMMAND,
            NO_RECENT,
        ] {
            assert!(!id.starts_with('/') && !id.starts_with('\\') && !id.contains('/') && !id.contains('\\'));
        }
    }

    /// The record a window's report leaves is what the next launch builds in;
    /// with none, or one this build cannot read, the menu starts in English and the
    /// first window's report relabels it.
    #[test]
    fn the_menu_starts_in_the_language_last_reported() {
        assert_eq!(stored_language(Some(JsonValue::from("ja"))), MenuLanguage::Ja);
        assert_eq!(stored_language(Some(JsonValue::from("en"))), MenuLanguage::En);
        assert_eq!(stored_language(None), MenuLanguage::En);
        assert_eq!(stored_language(Some(JsonValue::from("fr"))), MenuLanguage::En);
        assert_eq!(stored_language(Some(JsonValue::from(1))), MenuLanguage::En);
    }

    #[test]
    fn a_folder_under_home_is_shown_with_a_tilde() {
        assert_eq!(recent_label("/Users/reader/notes", Some("/Users/reader"), false), "~/notes");
        assert_eq!(recent_label("/Users/reader", Some("/Users/reader"), false), "~");
        assert_eq!(recent_label(r"C:\Users\reader\notes", Some(r"C:\Users\reader"), true), r"~\notes");
    }

    /// `/Users/ann-marie` is not inside `/Users/ann`, so a prefix match alone is
    /// wrong: the home has to end at a component boundary.
    #[test]
    fn a_folder_merely_starting_with_the_home_string_is_left_alone() {
        assert_eq!(recent_label("/Users/ann-marie/notes", Some("/Users/ann"), false), "/Users/ann-marie/notes");
    }

    #[test]
    fn a_folder_outside_home_keeps_its_path() {
        assert_eq!(recent_label("/srv/docs", Some("/Users/reader"), false), "/srv/docs");
        assert_eq!(recent_label("/srv/docs", None, false), "/srv/docs");
        assert_eq!(recent_label("/srv/docs", Some(""), false), "/srv/docs");
    }

    /// Win32 reads a single `&` as a mnemonic marker and does not draw it, so a
    /// folder named `R&D` would show as `RD` with the D underlined — and doubling
    /// it where nothing reads it that way would show two.
    #[test]
    fn an_ampersand_is_doubled_only_where_it_marks_a_mnemonic() {
        assert_eq!(recent_label("/srv/R&D", None, true), "/srv/R&&D");
        assert_eq!(recent_label("/Users/reader/R&D", Some("/Users/reader"), true), "~/R&&D");
        assert_eq!(recent_label("/srv/R&D", None, false), "/srv/R&D");
    }

    #[test]
    fn the_focused_window_is_the_target_wherever_one_reports_focus() {
        for may_find_no_focus in [true, false] {
            let target = menu_target(Some("w2".into()), || Some("w1".into()), may_find_no_focus);
            assert_eq!(target.as_deref(), Some("w2"));
        }
    }

    /// TASK-49: on Linux the open menu holds the focus, so an event chosen with
    /// the pointer finds no focused window and has to reach the one focused last.
    #[test]
    fn with_no_focus_reported_only_linux_falls_back_to_the_window_focused_last() {
        assert_eq!(menu_target(None, || Some("w1".into()), true).as_deref(), Some("w1"));
        assert_eq!(menu_target(None, || Some("w1".into()), false), None);
        assert_eq!(menu_target(None, || None, true), None);
    }
}
