//! Giving the keys back to the page when a macOS window leaves full screen
//! (TASK-82).
//!
//! **tao takes them away.** On `windowDidExitFullScreen:` it restores the window's
//! style mask, which leaves the window its own first responder, and then hands
//! the first responder to its own view — which wry has already replaced as the
//! window's content, so that call does nothing (tao-0.37.2
//! `src/platform_impl/macos/util/async.rs:52-57`). Every key then stops at the
//! window until a click makes the webview the first responder again. An upstream
//! fix is open as tauri-apps/tao#1463; once the tao this app resolves carries
//! it, only telling the page is left to do here.
//!
//! **On the notification rather than in the command that changes full screen**,
//! because the window's own green button and the item AppKit adds to the View
//! menu leave full screen without passing through any of mallow's code. The page
//! is told for the same reason: a deck presented full-screen would otherwise
//! still think it is, and the next `F` would ask for the window it is already in.
//!
//! Windows and Linux have no such step.

/// Sent to a window that has left full screen and is not on its way back in.
#[cfg(target_os = "macos")]
const LEFT_FULL_SCREEN: &str = "window:left-full-screen";

/// Watch for the life of the app. Called once from `setup`.
#[cfg(target_os = "macos")]
#[cfg_attr(unattended, allow(dead_code))]
pub fn init(app: &tauri::AppHandle) {
    use std::ptr::NonNull;

    use block2::RcBlock;
    use objc2_app_kit::NSWindowDidExitFullScreenNotification;
    use objc2_foundation::{NSNotification, NSNotificationCenter};
    use tauri::Manager;

    let app = app.clone();
    let on_exit = RcBlock::new(move |notification: NonNull<NSNotification>| {
        // SAFETY: the notification is valid for the duration of the call.
        let Some(object) = (unsafe { notification.as_ref() }).object() else {
            return;
        };
        let left = objc2::rc::Retained::as_ptr(&object)
            .cast_mut()
            .cast::<std::ffi::c_void>();
        let window = app
            .webview_windows()
            .into_values()
            .find(|window| window.ns_window().is_ok_and(|ns_window| ns_window == left));
        if let Some(window) = window {
            // tao queues its restore on the main queue from this same
            // notification, and whether before or after this block runs is not
            // specified. What the first turn queues is behind it either way.
            on_next_main_turn(move || {
                let window = window.clone();
                on_next_main_turn(move || {
                    focus_page(&window);
                    tell_page(&window);
                });
            });
        }
    });
    // SAFETY: AppKit posts this on the main thread, and with no queue given the
    // block runs there too, so nothing it captures crosses threads.
    let observer = unsafe {
        NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
            Some(NSWindowDidExitFullScreenNotification),
            None,
            None,
            &on_exit,
        )
    };
    // Never removed: it watches for as long as the app runs.
    std::mem::forget(observer);
}

#[cfg(target_os = "macos")]
#[cfg_attr(unattended, allow(dead_code))]
fn on_next_main_turn(run: impl Fn() + 'static) {
    let block = block2::RcBlock::new(run);
    // SAFETY: called on the main thread only, and the main queue runs it there.
    unsafe { objc2_foundation::NSOperationQueue::mainQueue().addOperationWithBlock(&block) };
}

/// The webview's own focus and not the window's: `WebviewWindow::set_focus`
/// brings the window to the front, over whatever the reader has moved on to.
#[cfg(target_os = "macos")]
#[cfg_attr(unattended, allow(dead_code))]
fn focus_page(window: &tauri::WebviewWindow) {
    let webview: &tauri::Webview = window.as_ref();
    if let Err(e) = webview.set_focus() {
        eprintln!("mallow: the page of {} could not take the keys back ({e})", window.label());
    }
}

/// Not when the window is about to enter full screen again: tao holds a request
/// made during the animation and starts it from the same notification, and the
/// page that made it is already where the window will be.
#[cfg(target_os = "macos")]
#[cfg_attr(unattended, allow(dead_code))]
fn tell_page(window: &tauri::WebviewWindow) {
    use tauri::Emitter;

    if window.is_fullscreen().unwrap_or(false) {
        return;
    }
    if let Err(e) = window.emit_to(window.label(), LEFT_FULL_SCREEN, ()) {
        eprintln!("mallow: {} could not be told it left full screen ({e})", window.label());
    }
}

#[cfg(not(target_os = "macos"))]
#[cfg_attr(unattended, allow(dead_code))]
pub fn init(_app: &tauri::AppHandle) {}
