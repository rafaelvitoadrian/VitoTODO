use std::sync::{Arc, Mutex};

use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;

use crate::db::Database;
use crate::models::{
    AppSettings, DueType, Priority, ReminderPopupItem, ReminderPopupPayload, ReminderRecord,
    SaveTaskInput, ShortcutStatus, TaskDto,
};
use crate::scheduler::{
    dispatch_reminder_payload, PopupState, EVENT_OPEN_TASK, EVENT_SETTINGS_CHANGED,
    EVENT_TASKS_CHANGED,
};
use crate::time_util::{local_today_from_utc_ms, now_utc_ms, validate_action_url};
use crate::win_util::{position_and_show_tray_panel, show_window_no_activate};

pub struct AppState {
    pub db: Arc<Database>,
    pub popup_state: Arc<PopupState>,
    pub shortcut_status: Mutex<ShortcutStatus>,
}

#[tauri::command]
pub fn list_tasks(state: State<'_, AppState>) -> Result<Vec<TaskDto>, String> {
    state.db.list_tasks(now_utc_ms())
}

#[tauri::command]
pub fn save_task(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveTaskInput,
) -> Result<TaskDto, String> {
    let task = state.db.save_task(input, now_utc_ms())?;
    let _ = app.emit(EVENT_TASKS_CHANGED, ());
    Ok(task)
}

#[tauri::command]
pub fn set_task_completed(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
    completed: bool,
) -> Result<TaskDto, String> {
    let task = state.db.set_task_completed(&task_id, completed, now_utc_ms())?;
    let _ = app.emit(EVENT_TASKS_CHANGED, ());
    Ok(task)
}

#[tauri::command]
pub fn delete_task(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
) -> Result<bool, String> {
    let deleted = state.db.delete_task(&task_id, now_utc_ms())?;
    let _ = app.emit(EVENT_TASKS_CHANGED, ());
    Ok(deleted)
}

#[tauri::command]
pub fn snooze_reminder(
    app: AppHandle,
    state: State<'_, AppState>,
    reminder_id: String,
    minutes: Option<i64>,
) -> Result<ReminderRecord, String> {
    let rec = state
        .db
        .snooze_reminder(&reminder_id, minutes.unwrap_or(10), now_utc_ms())?;
    let _ = app.emit(EVENT_TASKS_CHANGED, ());
    Ok(rec)
}

#[tauri::command]
pub fn snooze_reminders_batch(
    app: AppHandle,
    state: State<'_, AppState>,
    reminder_ids: Vec<String>,
    minutes: Option<i64>,
) -> Result<Vec<ReminderRecord>, String> {
    let recs = state
        .db
        .snooze_reminders_batch(&reminder_ids, minutes.unwrap_or(10), now_utc_ms())?;
    let _ = app.emit(EVENT_TASKS_CHANGED, ());
    Ok(recs)
}

#[tauri::command]
pub fn dismiss_reminders(
    app: AppHandle,
    state: State<'_, AppState>,
    reminder_ids: Vec<String>,
) -> Result<usize, String> {
    let count = state.db.dismiss_reminders(&reminder_ids, now_utc_ms())?;
    let _ = app.emit(EVENT_TASKS_CHANGED, ());
    Ok(count)
}

#[tauri::command]
pub fn list_missed_reminders(state: State<'_, AppState>) -> Result<Vec<ReminderPopupItem>, String> {
    state.db.list_missed_reminders(now_utc_ms())
}

#[tauri::command]
pub fn get_settings(app: AppHandle, state: State<'_, AppState>) -> Result<AppSettings, String> {
    let mut settings = state.db.get_settings()?;
    if let Ok(actual_autostart) = app.autolaunch().is_enabled() {
        settings.autostart_enabled = actual_autostart;
    }
    Ok(settings)
}

#[tauri::command]
pub fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let autolaunch = app.autolaunch();
    if settings.autostart_enabled {
        autolaunch
            .enable()
            .map_err(|e| format!("Gagal mengaktifkan startup Windows: {}", e))?;
    } else {
        let _ = autolaunch.disable();
    }

    let saved = state.db.update_settings(&settings)?;
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    Ok(saved)
}

#[tauri::command]
pub fn get_shortcut_status(state: State<'_, AppState>) -> Result<ShortcutStatus, String> {
    let status = state
        .shortcut_status
        .lock()
        .map_err(|_| "Gagal membaca status pintasan.".to_string())?
        .clone();
    Ok(status)
}

#[tauri::command]
pub fn test_reminder(
    app: AppHandle,
    state: State<'_, AppState>,
    delay_seconds: Option<u64>,
) -> Result<String, String> {
    let delay = delay_seconds.unwrap_or(0).min(60);
    let db = state.db.clone();
    let popup_state = state.popup_state.clone();
    let app_handle = app.clone();

    let send_now = move || -> Result<(), String> {
        let now_ms = now_utc_ms();
        let today = local_today_from_utc_ms(now_ms).format("%Y-%m-%d").to_string();
        let item = ReminderPopupItem {
            reminder_id: format!("test-{}", now_ms),
            task_id: String::new(),
            title: "Pengingat percobaan VitoTodo".to_string(),
            priority: Priority::Normal,
            action_url: String::new(),
            due_type: DueType::Date,
            due_date: Some(today),
            due_time: None,
            due_at_utc: None,
            trigger_at_utc: now_ms,
            is_overdue: false,
            is_missed: false,
            is_test: true,
        };
        dispatch_reminder_payload(&app_handle, &db, &popup_state, vec![item], "test")
    };

    if delay == 0 {
        send_now()?;
        Ok("Pengingat percobaan ditampilkan.".to_string())
    } else {
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(delay)).await;
            let _ = send_now();
        });
        Ok(format!(
            "Pengingat percobaan akan muncul dalam {} detik.",
            delay
        ))
    }
}

#[tauri::command]
pub fn get_popup_payload(state: State<'_, AppState>) -> Option<ReminderPopupPayload> {
    state.popup_state.get()
}

#[tauri::command]
pub fn hide_popup_window(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.popup_state.set(None);
    if let Some(win) = app.get_webview_window("popup") {
        win.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn resize_popup_window(app: AppHandle, height: f64) -> Result<(), String> {
    let clamped = height.clamp(156.0, 420.0);
    if let Some(win) = app.get_webview_window("popup") {
        show_window_no_activate(&win, 360.0, clamped)?;
    }
    Ok(())
}

#[tauri::command]
pub fn show_main_window(app: AppHandle, nav: Option<String>) -> Result<(), String> {
    if let Some(tray) = app.get_webview_window("tray") {
        let _ = tray.hide();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        main.show().map_err(|e| e.to_string())?;
        let _ = main.set_focus();
    }
    if let Some(target_nav) = nav {
        let _ = app.emit(
            EVENT_OPEN_TASK,
            serde_json::json!({ "nav": target_nav, "taskId": null }),
        );
    }
    Ok(())
}

#[tauri::command]
pub fn open_task_in_main(app: AppHandle, task_id: String) -> Result<(), String> {
    if let Some(tray) = app.get_webview_window("tray") {
        let _ = tray.hide();
    }
    if let Some(popup) = app.get_webview_window("popup") {
        let _ = popup.hide();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        main.show().map_err(|e| e.to_string())?;
        let _ = main.set_focus();
    }
    let _ = app.emit(
        EVENT_OPEN_TASK,
        serde_json::json!({ "nav": null, "taskId": task_id }),
    );
    Ok(())
}

#[tauri::command]
pub fn toggle_tray_panel(app: AppHandle) -> Result<(), String> {
    let Some(tray_win) = app.get_webview_window("tray") else {
        return Ok(());
    };
    if tray_win.is_visible().unwrap_or(false) {
        tray_win.hide().map_err(|e| e.to_string())?;
    } else {
        position_and_show_tray_panel(&tray_win)?;
    }
    Ok(())
}

#[tauri::command]
pub fn hide_tray_panel(app: AppHandle) -> Result<(), String> {
    if let Some(tray_win) = app.get_webview_window("tray") {
        tray_win.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn open_action_url(app: AppHandle, url: String) -> Result<(), String> {
    let valid = validate_action_url(&url)?;
    if valid.is_empty() {
        return Err("Tautan aksi kosong.".to_string());
    }
    app.opener()
        .open_url(valid, None::<&str>)
        .map_err(|e| format!("Gagal membuka tautan: {}", e))
}
