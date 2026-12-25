use tauri::Manager;

mod cli;
mod commands;
mod editors;
mod full_screen;
mod handover;
mod menu;
mod menu_text;
mod modifier;
mod open_recent;
mod path_command;
mod pdf;
mod print;
mod recent;
mod session;
mod settings;
mod side_buttons;
#[cfg(unattended)]
mod unattended;
mod watch;
mod window;

/// The command list, written once. `invoke_handler` takes a value built by a
/// macro, so an unattended build cannot add its two commands without either this
/// or a second copy of every other command's path — and a copy is the thing this
/// repository has already been bitten by once (the extension→kind mapping).
macro_rules! app_handler {
    ($($extra:path),*) => {
        tauri::generate_handler![
            commands::read_dir_tree,
            commands::list_slide_theme_files,
            commands::read_file,
            commands::file_info,
            commands::path_exists,
            commands::allow_media_dir,
            watch::start_watch,
            watch::stop_watch,
            editors::detect_editors,
            editors::open_in_editor,
            editors::reveal_in_os,
            editors::open_in_default_app,
            print::print_window,
            pdf::write_window_pdf,
            window::open_window,
            window::take_window_init,
            window::set_presentation_window,
            open_recent::choose_recent,
            recent::record_recent,
            recent::list_recent,
            recent::clear_recent,
            session::report_window_content,
            settings::commit_setting,
            settings::settings_read_stamp,
            menu::report_markdown_preview,
            menu::report_pdf_export_available,
            menu::report_find_available,
            menu::report_history_moves,
            menu::report_ui_language,
            handover::take_handover,
            handover::inspect_dropped,
            path_command::install_path_command,
            path_command::uninstall_path_command
            $(, $extra)*
        ]
    };
}

#[cfg(not(unattended))]
fn handler() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    app_handler!()
}

#[cfg(unattended)]
fn handler() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    app_handler!(unattended::unattended_request, unattended::unattended_finish)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(unattended)]
    let request = unattended::request_or_exit();

    // Ahead of every plugin, single-instance included: `--help` must answer the
    // terminal rather than be forwarded to a running mallow (TASK-62).
    #[cfg(not(unattended))]
    cli::answer_or_detach();

    let builder = tauri::Builder::default();

    // **First, and that is load-bearing.** A second launch is forwarded to the
    // running process and exits inside this plugin's setup; every plugin set up
    // before it would already have run in that doomed process — and the session
    // plugin's setup writes settings.json and the window-state file. The
    // relaunched process then exits through `cleanup_before_exit` and
    // `process::exit`, which run no plugin's exit hook, so the window-state
    // plugin's write-back at exit does not happen there either.
    //
    // **An unattended build is never forwarded**: it is a measurement run, and
    // handing its document to a reader's running mallow would export nothing.
    #[cfg(not(unattended))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(handover::relaunched));

    let builder = builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::default().build());

    // **Registered between the store and the window state, and that is
    // load-bearing.** The restored session is read out of the store, so that
    // plugin has to be set up first; and the session's one-time geometry
    // migration rewrites tauri-plugin-window-state's file, which that plugin
    // loads whole in its own setup and writes back at exit — so a rewrite made
    // afterwards is simply overwritten. Plugin setups run in registration order.
    //
    // **An unattended build registers no session at all**: it must leave the
    // reader's settings where it found them, so it opens one window that no row
    // is ever written for.
    #[cfg(not(unattended))]
    let builder = builder.plugin(session::init());

    let builder = builder.plugin(tauri_plugin_window_state::Builder::default().build());

    // The Store updates its package itself, so a Store build must never fetch
    // and install a release over it (TASK-58). Left unregistered rather than
    // made an optional crate: `updater:default` in the capability names the
    // plugin's permissions, which exist only while the crate is a dependency.
    #[cfg(not(store))]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    #[allow(clippy::let_and_return)]
    let builder = builder
        .plugin(tauri_plugin_process::init())
        .manage(watch::WatcherState::default())
        .manage(pdf::ExportLock::default())
        .manage(window::WindowInitRegistry::default())
        .manage(recent::RecentLock::default())
        .manage(settings::SettingsOrder::default())
        .manage(handover::HandoverState::default())
        .manage(handover::RouteLock::default())
        .on_window_event(|window, event| match event {
            // A closed window must leave neither its watch running nor its
            // slot reserved by an initial location nothing will ever take, and
            // its row leaves the restored session under the last-window rule.
            tauri::WindowEvent::Destroyed => {
                watch::drop_window_watch(window);
                crate::window::drop_window_init(window);
                session::note_window_destroyed(window);
                menu::drop_window_gate(window);
                handover::drop_window_queue(window);
            }
            // **The `true` edge only.** The restored session is ordered
            // least-recently-focused first, so reordering on the `false` edge
            // would invert it — the window losing focus would be the one moved
            // to the end.
            // One menu bar serves whichever window is focused, so the entries
            // gated per window have to show the newly focused window's answer
            // rather than whichever window last reported one.
            tauri::WindowEvent::Focused(true) => {
                session::note_window_focused(window);
                menu::apply_focused_gates(window.app_handle());
            }
            _ => {}
        })
        .on_page_load(|webview, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Started {
                window::restore_menu_bar(&webview.window());
            }
        })
        // **Every menu event resolves its own target.** `MenuEvent` carries only
        // the item id (muda-0.20.0 `src/menu_event.rs:13-16`), and this used to
        // broadcast `menu:settings` with `app.emit` — harmless with one window and
        // wrong with several, since every window opened its settings modal at
        // once.
        .on_menu_event(|app, event| menu::handle_event(app, event.id().as_ref()))
        .setup(|app| {
            // **An unattended build gets no menu**, for the reason it registers no
            // session: it is a measurement instrument with nobody at the keyboard,
            // and on Windows and Linux a menu bar is part of the window it would
            // be measuring.
            #[cfg(not(unattended))]
            menu::init(app.handle())?;
            #[cfg(not(unattended))]
            side_buttons::init(app.handle());
            #[cfg(not(unattended))]
            full_screen::init(app.handle());

            // **Every window is created here, restored or not.** The configured
            // window carries `"create": false`, so tauri creates none of its own
            // (`src/app.rs:2691` filters on that field) while the config stays the
            // one place the default size lives — and the label then comes from
            // here rather than being fixed at `main`, which is what lets a
            // restored window come back under the label its geometry and its
            // session row are filed under.
            //
            // After `set_menu` rather than before it: a window built afterwards
            // takes the app-wide menu at creation (tauri-2.12.5
            // `src/window/mod.rs:394-398`), and on macOS the menu is the
            // application's rather than any window's anyway.
            #[cfg(unattended)]
            window::create_window(app.handle(), None, None, None)?;
            #[cfg(not(unattended))]
            session::open_restored_windows(app.handle())?;

            // After the restore, so a handed location finds the restored window
            // already showing its folder instead of racing it for a label.
            #[cfg(not(unattended))]
            handover::open_handed_at_launch(app.handle());

            Ok(())
        })
        .invoke_handler(handler());

    // The request is managed state rather than a global, so the command that
    // hands it to the frontend reads it the way every other command reads state.
    #[cfg(unattended)]
    let builder = builder.manage(request);

    builder
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| {
            // The flush covers the quit paths that emit no destroy events at all
            // (macOS ⌘Q, a predefined Quit item, `AppHandle::exit`), which is
            // most of them.
            match event {
                tauri::RunEvent::Exit => session::flush_at_exit(app),
                #[cfg(all(target_os = "macos", not(unattended)))]
                tauri::RunEvent::Opened { urls } => handover::opened(app, &urls),
                _ => {}
            }
        });
}
