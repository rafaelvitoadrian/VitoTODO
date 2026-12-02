use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager};

use crate::db::Database;
use crate::models::{ReminderMode, ReminderPopupItem, ReminderPopupPayload};
use crate::time_util::now_utc_ms;
use crate::win_util::{send_windows_toast, show_window_no_activate};

pub const EVENT_TASKS_CHANGED: &str = "vitotodo://tasks-changed";
pub const EVENT_POPUP_PAYLOAD: &str = "vitotodo://popup-payload";
pub const EVENT_OPEN_TASK: &str = "vitotodo://open-task";
pub const EVENT_SETTINGS_CHANGED: &str = "vitotodo://settings-changed";

pub struct PopupState {
    pub current: Mutex<Option<ReminderPopupPayload>>,
}

impl PopupState {
    pub fn new() -> Self {
        Self {
            current: Mutex::new(None),
        }
    }

    pub fn set(&self, payload: Option<ReminderPopupPayload>) {
        if let Ok(mut guard) = self.current.lock() {
            *guard = payload;
        }
    }

    pub fn get(&self) -> Option<ReminderPopupPayload> {
        self.current.lock().ok().and_then(|g| g.clone())
    }
}

pub fn dispatch_reminder_payload(
    app: &AppHandle,
    db: &Database,
    popup_state: &PopupState,
    items: Vec<ReminderPopupItem>,
    reason: &str,
) -> Result<(), String> {
    if items.is_empty() {
        return Ok(());
    }

    let mode = if items.len() == 1 && reason != "catchup" {
        "single".to_string()
    } else {
        "summary".to_string()
    };

    let payload = ReminderPopupPayload {
        mode,
        reason: reason.to_string(),
        items,
    };

    let settings = db.get_settings()?;
    match settings.reminder_mode {
        ReminderMode::Popup => {
            popup_state.set(Some(payload.clone()));
            let _ = app.emit(EVENT_POPUP_PAYLOAD, &payload);
            if let Some(popup_win) = app.get_webview_window("popup") {
                let target_height = if payload.mode == "single" { 236.0 } else { 220.0 };
                show_window_no_activate(&popup_win, 360.0, target_height)?;
            }
        }
        ReminderMode::WindowsToast => {
            // Fall back to VitoTodo pop-up if Windows Toast fails on an unregistered dev build.
            if let Err(toast_err) = send_windows_toast(&payload) {
                eprintln!("[VitoTodo] {}", toast_err);
                popup_state.set(Some(payload.clone()));
                let _ = app.emit(EVENT_POPUP_PAYLOAD, &payload);
                if let Some(popup_win) = app.get_webview_window("popup") {
                    let target_height = if payload.mode == "single" { 236.0 } else { 220.0 };
                    let _ = show_window_no_activate(&popup_win, 360.0, target_height);
                }
                return Err(toast_err);
            }
        }
    }

    let _ = app.emit(EVENT_TASKS_CHANGED, ());
    Ok(())
}

pub fn spawn_scheduler(
    app: AppHandle,
    db: Arc<Database>,
    popup_state: Arc<PopupState>,
) {
    tauri::async_runtime::spawn(async move {
        // Short delay so webviews finish attaching event listeners before startup catch-up.
        tokio::time::sleep(Duration::from_millis(900)).await;

        let startup_now = now_utc_ms();
        if let Ok(missed) = db.claim_due_reminders(startup_now, true) {
            if !missed.is_empty() {
                let _ = dispatch_reminder_payload(&app, &db, &popup_state, missed, "catchup");
            }
        }

        let mut last_wall = now_utc_ms();
        let mut last_mono = Instant::now();

        loop {
            tokio::time::sleep(Duration::from_secs(2)).await;

            let now_wall = now_utc_ms();
            let now_mono = Instant::now();
            let wall_delta_ms = now_wall - last_wall;
            let mono_delta_ms = now_mono.duration_since(last_mono).as_millis() as i64;

            // Detect Windows Modern Standby / Sleep / Hibernate resume via wall-clock jump.
            let woke_from_sleep = (wall_delta_ms - mono_delta_ms) > 15_000 || wall_delta_ms > 30_000;

            last_wall = now_wall;
            last_mono = now_mono;

            match db.claim_due_reminders(now_wall, woke_from_sleep) {
                Ok(due_items) if !due_items.is_empty() => {
                    let reason = if woke_from_sleep { "catchup" } else { "due" };
                    let _ = dispatch_reminder_payload(&app, &db, &popup_state, due_items, reason);
                }
                _ => {}
            }
        }
    });
}
