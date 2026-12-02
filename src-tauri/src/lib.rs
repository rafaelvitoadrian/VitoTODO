mod commands;
mod db;
mod models;
mod scheduler;
mod time_util;
mod win_util;

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

use crate::commands::AppState;
use crate::db::Database;
use crate::models::ShortcutStatus;
use crate::scheduler::{spawn_scheduler, PopupState};
use crate::win_util::position_and_show_tray_panel;

const TRAY_SHORTCUT_LABEL: &str = "Ctrl+Alt+T";

fn toggle_tray_with_debounce(app: &AppHandle, last_blur: &Mutex<Option<Instant>>) {
    let Some(tray_win) = app.get_webview_window("tray") else {
        return;
    };

    if tray_win.is_visible().unwrap_or(false) {
        let _ = tray_win.hide();
        return;
    }

    // Ignore immediate reopen when clicking the tray icon right after blur hid the panel.
    if let Ok(guard) = last_blur.lock() {
        if let Some(ts) = *guard {
            if ts.elapsed() < Duration::from_millis(250) {
                return;
            }
        }
    }

    let _ = position_and_show_tray_panel(&tray_win);
}

fn show_main(app: &AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let last_tray_blur = Arc::new(Mutex::new(None::<Instant>));

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // Focus existing instance instead of starting a second process/scheduler.
            show_main(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--background"]),
        ))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup({
            let last_tray_blur = last_tray_blur.clone();
            move |app| {
                let data_dir = app
                    .path()
                    .app_data_dir()
                    .map_err(|e| format!("Gagal menentukan direktori data aplikasi: {}", e))?;
                let db_path = data_dir.join("vitotodo.db");
                let db = Arc::new(Database::open(&db_path)?);
                let popup_state = Arc::new(PopupState::new());

                // Manage AppState immediately before shortcut/tray setup so early webview IPC calls succeed.
                app.manage(AppState {
                    db: db.clone(),
                    popup_state: popup_state.clone(),
                    shortcut_status: Mutex::new(ShortcutStatus {
                        shortcut: TRAY_SHORTCUT_LABEL.to_string(),
                        registered: false,
                        conflict_message: None,
                    }),
                });

                // Register global Ctrl+Alt+T shortcut; record conflict gracefully instead of failing launch.
                let shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyT);
                let shortcut_status = match app.global_shortcut().on_shortcut(shortcut, {
                    let app_handle = app.handle().clone();
                    let blur_ref = last_tray_blur.clone();
                    move |_app, _shortcut, event| {
                        if event.state == ShortcutState::Pressed {
                            toggle_tray_with_debounce(&app_handle, &blur_ref);
                        }
                    }
                }) {
                    Ok(()) => ShortcutStatus {
                        shortcut: TRAY_SHORTCUT_LABEL.to_string(),
                        registered: true,
                        conflict_message: None,
                    },
                    Err(err) => ShortcutStatus {
                        shortcut: TRAY_SHORTCUT_LABEL.to_string(),
                        registered: false,
                        conflict_message: Some(format!(
                            "Pintasan {} sedang dipakai aplikasi lain ({}). Panel Tray tetap bisa dibuka melalui ikon baki sistem.",
                            TRAY_SHORTCUT_LABEL, err
                        )),
                    },
                };

                if let Ok(mut guard) = app.state::<AppState>().shortcut_status.lock() {
                    *guard = shortcut_status;
                }

                let open_tray_item = MenuItem::with_id(
                    app,
                    "open_tray",
                    "Buka Panel Tray (Ctrl+Alt+T)",
                    true,
                    None::<&str>,
                )?;
                let open_main_item =
                    MenuItem::with_id(app, "open_main", "Buka VitoTodo", true, None::<&str>)?;
                let sep = PredefinedMenuItem::separator(app)?;
                let quit_item = MenuItem::with_id(app, "quit", "Keluar", true, None::<&str>)?;
                let tray_menu =
                    Menu::with_items(app, &[&open_tray_item, &open_main_item, &sep, &quit_item])?;

                let mut tray_builder = TrayIconBuilder::with_id("vitotodo-tray")
                    .tooltip("VitoTodo - Klik untuk buka Panel Tray")
                    .menu(&tray_menu)
                    .show_menu_on_left_click(false)
                    .on_menu_event({
                        let blur_ref = last_tray_blur.clone();
                        move |app, event| match event.id.as_ref() {
                            "open_tray" => toggle_tray_with_debounce(app, &blur_ref),
                            "open_main" => show_main(app),
                            "quit" => {
                                app.exit(0);
                            }
                            _ => {}
                        }
                    })
                    .on_tray_icon_event({
                        let blur_ref = last_tray_blur.clone();
                        move |tray, event| {
                            if let TrayIconEvent::Click {
                                button: MouseButton::Left,
                                button_state: MouseButtonState::Up,
                                ..
                            } = event
                            {
                                toggle_tray_with_debounce(tray.app_handle(), &blur_ref);
                            }
                        }
                    });

                if let Some(icon) = app.default_window_icon().cloned() {
                    tray_builder = tray_builder.icon(icon);
                }
                let _tray = tray_builder.build(app)?;

                // Hide main window on close (X) so scheduler stays active in system tray.
                if let Some(main_win) = app.get_webview_window("main") {
                    let started_in_background =
                        std::env::args().any(|arg| arg == "--background");
                    if started_in_background {
                        let _ = main_win.hide();
                    }
                    let main_clone = main_win.clone();
                    main_win.on_window_event(move |event| {
                        if let WindowEvent::CloseRequested { api, .. } = event {
                            api.prevent_close();
                            let _ = main_clone.hide();
                        }
                    });
                }

                if let Some(tray_win) = app.get_webview_window("tray") {
                    let tray_clone = tray_win.clone();
                    let blur_ref = last_tray_blur.clone();
                    tray_win.on_window_event(move |event| {
                        if let WindowEvent::Focused(false) = event {
                            if let Ok(mut guard) = blur_ref.lock() {
                                *guard = Some(Instant::now());
                            }
                            let _ = tray_clone.hide();
                        }
                    });
                }

                spawn_scheduler(app.handle().clone(), db, popup_state);
                Ok(())
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_tasks,
            commands::save_task,
            commands::set_task_completed,
            commands::delete_task,
            commands::snooze_reminder,
            commands::snooze_reminders_batch,
            commands::dismiss_reminders,
            commands::list_missed_reminders,
            commands::get_settings,
            commands::update_settings,
            commands::get_shortcut_status,
            commands::test_reminder,
            commands::get_popup_payload,
            commands::hide_popup_window,
            commands::resize_popup_window,
            commands::show_main_window,
            commands::open_task_in_main,
            commands::toggle_tray_panel,
            commands::hide_tray_panel,
            commands::open_action_url,
        ])
        .run(tauri::generate_context!())
        .expect("Gagal menjalankan aplikasi VitoTodo");
}
