export type Priority = "low" | "normal" | "high";
export type DueType = "none" | "date" | "datetime";
export type ReminderType = "none" | "relative" | "custom";
export type ReminderMode = "popup" | "windows_toast";
export type ThemeMode = "light" | "dark" | "system";
export type RecurrenceRule = "none" | "daily" | "weekly";

export type NavView =
  | "today"
  | "upcoming"
  | "inbox"
  | "completed"
  | "missed"
  | "settings";

export interface TaskDto {
  id: string;
  title: string;
  notes: string;
  priority: Priority;
  actionUrl: string;
  dueType: DueType;
  dueDate: string | null;
  dueTime: string | null;
  dueAtUtc: number | null;
  reminderType: ReminderType;
  reminderOffsetMinutes: number | null;
  recurrenceRule?: RecurrenceRule;
  nextReminderId: string | null;
  nextReminderAtUtc: number | null;
  hasMissedReminder: boolean;
  isOverdue: boolean;
  completedAtUtc: number | null;
  createdAtUtc: number;
  updatedAtUtc: number;
}

export interface SaveTaskInput {
  id?: string | null;
  title: string;
  notes: string;
  priority: Priority;
  actionUrl: string;
  dueType: DueType;
  dueDate: string | null;
  dueTime: string | null;
  reminderType: ReminderType;
  reminderOffsetMinutes: number | null;
  customReminderDate: string | null;
  customReminderTime: string | null;
  recurrenceRule?: RecurrenceRule;
}

export interface AppSettings {
  reminderMode: ReminderMode;
  theme: ThemeMode;
  autostartEnabled: boolean;
}

export interface ShortcutStatus {
  shortcut: string;
  registered: boolean;
  conflictMessage: string | null;
}

export interface ReminderPopupItem {
  reminderId: string;
  taskId: string;
  title: string;
  priority: Priority;
  actionUrl: string;
  dueType: DueType;
  dueDate: string | null;
  dueTime: string | null;
  dueAtUtc: number | null;
  triggerAtUtc: number;
  isOverdue: boolean;
  isMissed: boolean;
  isTest: boolean;
}

export interface ReminderPopupPayload {
  mode: "single" | "summary";
  reason: string;
  items: ReminderPopupItem[];
}
