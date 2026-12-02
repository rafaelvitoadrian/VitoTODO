use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Priority {
    Low,
    Normal,
    High,
}

impl Priority {
    pub fn as_str(&self) -> &'static str {
        match self {
            Priority::Low => "low",
            Priority::Normal => "normal",
            Priority::High => "high",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "low" => Priority::Low,
            "high" => Priority::High,
            _ => Priority::Normal,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DueType {
    None,
    Date,
    Datetime,
}

impl DueType {
    pub fn as_str(&self) -> &'static str {
        match self {
            DueType::None => "none",
            DueType::Date => "date",
            DueType::Datetime => "datetime",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "date" => DueType::Date,
            "datetime" => DueType::Datetime,
            _ => DueType::None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReminderType {
    None,
    Relative,
    Custom,
}

impl ReminderType {
    pub fn as_str(&self) -> &'static str {
        match self {
            ReminderType::None => "none",
            ReminderType::Relative => "relative",
            ReminderType::Custom => "custom",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "relative" => ReminderType::Relative,
            "custom" => ReminderType::Custom,
            _ => ReminderType::None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReminderStatus {
    Pending,
    Fired,
    Missed,
    Snoozed,
    Completed,
    Cancelled,
    Dismissed,
}

impl ReminderStatus {
    pub fn from_db(s: &str) -> Self {
        match s {
            "fired" => ReminderStatus::Fired,
            "missed" => ReminderStatus::Missed,
            "snoozed" => ReminderStatus::Snoozed,
            "completed" => ReminderStatus::Completed,
            "cancelled" => ReminderStatus::Cancelled,
            "dismissed" => ReminderStatus::Dismissed,
            _ => ReminderStatus::Pending,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RecurrenceRule {
    #[default]
    None,
    Daily,
    Weekly,
}

impl RecurrenceRule {
    pub fn as_str(&self) -> &'static str {
        match self {
            RecurrenceRule::None => "none",
            RecurrenceRule::Daily => "daily",
            RecurrenceRule::Weekly => "weekly",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "daily" => RecurrenceRule::Daily,
            "weekly" => RecurrenceRule::Weekly,
            _ => RecurrenceRule::None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReminderMode {
    Popup,
    WindowsToast,
}

impl ReminderMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            ReminderMode::Popup => "popup",
            ReminderMode::WindowsToast => "windows_toast",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "windows_toast" => ReminderMode::WindowsToast,
            _ => ReminderMode::Popup,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ThemeMode {
    Light,
    Dark,
    System,
}

impl ThemeMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            ThemeMode::Light => "light",
            ThemeMode::Dark => "dark",
            ThemeMode::System => "system",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "dark" => ThemeMode::Dark,
            "system" => ThemeMode::System,
            _ => ThemeMode::Light,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderRecord {
    pub id: String,
    pub task_id: String,
    pub kind: String,
    pub trigger_at_utc: i64,
    pub status: ReminderStatus,
    pub fired_at_utc: Option<i64>,
    pub acknowledged_at_utc: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskDto {
    pub id: String,
    pub title: String,
    pub notes: String,
    pub priority: Priority,
    pub action_url: String,
    pub due_type: DueType,
    pub due_date: Option<String>,
    pub due_time: Option<String>,
    pub due_at_utc: Option<i64>,
    pub reminder_type: ReminderType,
    pub reminder_offset_minutes: Option<i64>,
    pub recurrence_rule: RecurrenceRule,
    pub next_reminder_id: Option<String>,
    pub next_reminder_at_utc: Option<i64>,
    pub has_missed_reminder: bool,
    pub is_overdue: bool,
    pub completed_at_utc: Option<i64>,
    pub created_at_utc: i64,
    pub updated_at_utc: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveTaskInput {
    pub id: Option<String>,
    pub title: String,
    pub notes: String,
    pub priority: Priority,
    pub action_url: String,
    pub due_type: DueType,
    pub due_date: Option<String>,
    pub due_time: Option<String>,
    pub reminder_type: ReminderType,
    pub reminder_offset_minutes: Option<i64>,
    pub custom_reminder_date: Option<String>,
    pub custom_reminder_time: Option<String>,
    #[serde(default)]
    pub recurrence_rule: RecurrenceRule,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub reminder_mode: ReminderMode,
    pub theme: ThemeMode,
    pub autostart_enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutStatus {
    pub shortcut: String,
    pub registered: bool,
    pub conflict_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderPopupItem {
    pub reminder_id: String,
    pub task_id: String,
    pub title: String,
    pub priority: Priority,
    pub action_url: String,
    pub due_type: DueType,
    pub due_date: Option<String>,
    pub due_time: Option<String>,
    pub due_at_utc: Option<i64>,
    pub trigger_at_utc: i64,
    pub is_overdue: bool,
    pub is_missed: bool,
    pub is_test: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderPopupPayload {
    pub mode: String,
    pub reason: String,
    pub items: Vec<ReminderPopupItem>,
}
