use tauri::WebviewWindow;

use crate::models::{ReminderPopupItem, ReminderPopupPayload};
use crate::time_util::{format_local_due_short, format_local_time_hhmm, now_utc_ms};

#[derive(Debug, Clone, Copy)]
pub struct WorkAreaRect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

#[cfg(windows)]
pub fn primary_work_area() -> Option<WorkAreaRect> {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETWORKAREA};

    let mut rect = RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    let ok = unsafe {
        SystemParametersInfoW(
            SPI_GETWORKAREA,
            0,
            (&mut rect as *mut RECT).cast(),
            0,
        )
    };
    if ok != 0 {
        Some(WorkAreaRect {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
        })
    } else {
        None
    }
}

#[cfg(not(windows))]
pub fn primary_work_area() -> Option<WorkAreaRect> {
    None
}

pub fn position_bottom_right_in_work_area(
    window: &WebviewWindow,
    logical_width: f64,
    logical_height: f64,
    margin_logical: f64,
) -> (i32, i32, i32, i32) {
    let scale = window.scale_factor().unwrap_or(1.0);
    let phys_w = (logical_width * scale).round() as i32;
    let phys_h = (logical_height * scale).round() as i32;
    let margin = (margin_logical * scale).round() as i32;

    if let Some(work) = primary_work_area() {
        let max_x = (work.right - phys_w - margin).max(work.left + margin);
        let max_y = (work.bottom - phys_h - margin).max(work.top + margin);
        return (max_x, max_y, phys_w, phys_h);
    }

    if let Ok(Some(monitor)) = window.primary_monitor() {
        let size = monitor.size();
        let pos = monitor.position();
        let x = (pos.x + size.width as i32 - phys_w - margin).max(pos.x + margin);
        let y = (pos.y + size.height as i32 - phys_h - margin - (48.0 * scale) as i32)
            .max(pos.y + margin);
        return (x, y, phys_w, phys_h);
    }

    (100, 100, phys_w, phys_h)
}

#[cfg(windows)]
pub fn show_window_no_activate(
    window: &WebviewWindow,
    logical_width: f64,
    logical_height: f64,
) -> Result<(), String> {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, ShowWindow, HWND_TOPMOST, SWP_NOACTIVATE, SWP_SHOWWINDOW, SW_SHOWNOACTIVATE,
    };

    let (x, y, w, h) = position_bottom_right_in_work_area(window, logical_width, logical_height, 16.0);
    let raw_hwnd = window
        .hwnd()
        .map_err(|e| format!("Gagal membaca handle jendela: {}", e))?;
    let hwnd = raw_hwnd.0 as HWND;

    // Show topmost inside the visible work area without taking keyboard focus.
    unsafe {
        SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            x,
            y,
            w,
            h,
            SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
        ShowWindow(hwnd, SW_SHOWNOACTIVATE);
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn show_window_no_activate(
    window: &WebviewWindow,
    logical_width: f64,
    logical_height: f64,
) -> Result<(), String> {
    let (x, y, w, h) = position_bottom_right_in_work_area(window, logical_width, logical_height, 16.0);
    let _ = window.set_size(tauri::PhysicalSize::new(w as u32, h as u32));
    let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
    window.show().map_err(|e| e.to_string())
}

pub fn position_and_show_tray_panel(window: &WebviewWindow) -> Result<(), String> {
    let (x, y, w, h) = position_bottom_right_in_work_area(window, 380.0, 520.0, 12.0);
    window
        .set_size(tauri::PhysicalSize::new(w as u32, h as u32))
        .map_err(|e| e.to_string())?;
    window
        .set_position(tauri::PhysicalPosition::new(x, y))
        .map_err(|e| e.to_string())?;
    window.show().map_err(|e| e.to_string())?;
    let _ = window.set_focus();
    Ok(())
}

pub const WINDOWS_AUMID: &str = "com.vitotodo.app";

#[cfg(windows)]
pub fn send_windows_toast(payload: &ReminderPopupPayload) -> Result<(), String> {
    use tauri_winrt_notification::{Duration, Sound, Toast};

    let now_ms = now_utc_ms();
    let (title, body) = build_toast_copy(payload, now_ms);

    Toast::new(WINDOWS_AUMID)
        .title(&title)
        .text1(&body)
        .sound(Some(Sound::Reminder))
        .duration(Duration::Short)
        .show()
        .map_err(|e| format!("Gagal menampilkan toast Windows: {:?}", e))
}

#[cfg(not(windows))]
pub fn send_windows_toast(_payload: &ReminderPopupPayload) -> Result<(), String> {
    Err("Toast Windows hanya tersedia pada Windows.".to_string())
}

fn build_toast_copy(payload: &ReminderPopupPayload, now_ms: i64) -> (String, String) {
    if payload.items.len() == 1 {
        let item: &ReminderPopupItem = &payload.items[0];
        let title = if item.is_test {
            "Pengingat percobaan VitoTodo".to_string()
        } else {
            format!("Pengingat: {}", item.title)
        };
        let due_text = format_local_due_short(
            item.due_type,
            item.due_date.as_deref(),
            item.due_time.as_deref(),
            now_ms,
        );
        let time_text = format_local_time_hhmm(item.trigger_at_utc);
        let body = format!("Tenggat: {} · Jadwal pengingat {}", due_text, time_text);
        (title, body)
    } else {
        let count = payload.items.len();
        let title = format!("{} pengingat terlewat di VitoTodo", count);
        let preview_titles: Vec<&str> = payload
            .items
            .iter()
            .take(3)
            .map(|i| i.title.as_str())
            .collect();
        let suffix = if count > 3 {
            format!(" dan {} lainnya", count - 3)
        } else {
            String::new()
        };
        let body = format!(
            "{}{}. Buka VitoTodo untuk melihat rincian.",
            preview_titles.join(", "),
            suffix
        );
        (title, body)
    }
}
