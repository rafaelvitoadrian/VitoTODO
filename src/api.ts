import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import type {
  AppSettings,
  ReminderPopupItem,
  ReminderPopupPayload,
  SaveTaskInput,
  ShortcutStatus,
  TaskDto,
} from "./types";

export const EVENT_TASKS_CHANGED = "vitotodo://tasks-changed";
export const EVENT_POPUP_PAYLOAD = "vitotodo://popup-payload";
export const EVENT_OPEN_TASK = "vitotodo://open-task";
export const EVENT_SETTINGS_CHANGED = "vitotodo://settings-changed";

export const api = {
  listTasks: () => invoke<TaskDto[]>("list_tasks"),
  saveTask: (input: SaveTaskInput) => invoke<TaskDto>("save_task", { input }),
  setTaskCompleted: (taskId: string, completed: boolean) =>
    invoke<TaskDto>("set_task_completed", { taskId, completed }),
  deleteTask: (taskId: string) => invoke<boolean>("delete_task", { taskId }),
  snoozeReminder: (reminderId: string, minutes = 10) =>
    invoke("snooze_reminder", { reminderId, minutes }),
  snoozeRemindersBatch: (reminderIds: string[], minutes = 10) =>
    invoke("snooze_reminders_batch", { reminderIds, minutes }),
  dismissReminders: (reminderIds: string[]) =>
    invoke<number>("dismiss_reminders", { reminderIds }),
  listMissedReminders: () =>
    invoke<ReminderPopupItem[]>("list_missed_reminders"),
  getSettings: () => invoke<AppSettings>("get_settings"),
  updateSettings: (settings: AppSettings) =>
    invoke<AppSettings>("update_settings", { settings }),
  getShortcutStatus: () => invoke<ShortcutStatus>("get_shortcut_status"),
  testReminder: (delaySeconds = 0) =>
    invoke<string>("test_reminder", { delaySeconds }),
  getPopupPayload: () =>
    invoke<ReminderPopupPayload | null>("get_popup_payload"),
  hidePopupWindow: () => invoke<void>("hide_popup_window"),
  resizePopupWindow: (height: number) =>
    invoke<void>("resize_popup_window", { height }),
  showMainWindow: (nav?: string | null) =>
    invoke<void>("show_main_window", { nav: nav ?? null }),
  openTaskInMain: (taskId: string) =>
    invoke<void>("open_task_in_main", { taskId }),
  toggleTrayPanel: () => invoke<void>("toggle_tray_panel"),
  hideTrayPanel: () => invoke<void>("hide_tray_panel"),
  openActionUrl: (url: string) => invoke<void>("open_action_url", { url }),
};

export function onTasksChanged(cb: () => void): Promise<UnlistenFn> {
  return listen(EVENT_TASKS_CHANGED, () => cb());
}

export function onPopupPayload(
  cb: (payload: ReminderPopupPayload) => void,
): Promise<UnlistenFn> {
  return listen<ReminderPopupPayload>(EVENT_POPUP_PAYLOAD, (e) =>
    cb(e.payload),
  );
}

export function onOpenTask(
  cb: (payload: { nav: string | null; taskId: string | null }) => void,
): Promise<UnlistenFn> {
  return listen<{ nav: string | null; taskId: string | null }>(
    EVENT_OPEN_TASK,
    (e) => cb(e.payload),
  );
}

export function onSettingsChanged(
  cb: (settings: AppSettings) => void,
): Promise<UnlistenFn> {
  return listen<AppSettings>(EVENT_SETTINGS_CHANGED, (e) => cb(e.payload));
}
