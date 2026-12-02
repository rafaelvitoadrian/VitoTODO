use std::path::Path;
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use uuid::Uuid;

use crate::models::{
    AppSettings, DueType, Priority, RecurrenceRule, ReminderMode, ReminderPopupItem,
    ReminderRecord, ReminderStatus, ReminderType, SaveTaskInput, TaskDto, ThemeMode,
};
use crate::time_util::{
    compute_next_recurrence, compute_relative_reminder_utc_ms, is_task_overdue,
    local_date_time_to_utc_ms, now_utc_ms, parse_date, validate_action_url,
};

const MIGRATION_001: &str = include_str!("../migrations/001_initial.sql");
const MIGRATION_002: &str = include_str!("../migrations/002_recurrence.sql");

pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Gagal membuat direktori data: {}", e))?;
        }
        let conn = Connection::open(path)
            .map_err(|e| format!("Gagal membuka database SQLite: {}", e))?;
        Self::configure_and_migrate(conn)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory()
            .map_err(|e| format!("Gagal membuka database memori: {}", e))?;
        Self::configure_and_migrate(conn)
    }

    fn configure_and_migrate(mut conn: Connection) -> Result<Self, String> {
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;",
        )
        .map_err(|e| format!("Gagal mengonfigurasi PRAGMA SQLite: {}", e))?;

        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|e| format!("Gagal memulai transaksi migrasi: {}", e))?;

        tx.execute_batch(MIGRATION_001)
            .map_err(|e| format!("Gagal menjalankan migrasi 001_initial.sql: {}", e))?;

        let applied_001: Option<i64> = tx
            .query_row(
                "SELECT version FROM schema_migrations WHERE version = 1",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("Gagal memeriksa versi migrasi: {}", e))?;

        if applied_001.is_none() {
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at_utc) VALUES (1, '001_initial', ?1)",
                params![now_utc_ms()],
            )
            .map_err(|e| format!("Gagal mencatat versi migrasi 1: {}", e))?;
        }

        let applied_002: Option<i64> = tx
            .query_row(
                "SELECT version FROM schema_migrations WHERE version = 2",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("Gagal memeriksa versi migrasi 2: {}", e))?;

        if applied_002.is_none() {
            tx.execute_batch(MIGRATION_002)
                .map_err(|e| format!("Gagal menjalankan migrasi 002_recurrence.sql: {}", e))?;
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at_utc) VALUES (2, '002_recurrence', ?1)",
                params![now_utc_ms()],
            )
            .map_err(|e| format!("Gagal mencatat versi migrasi 2: {}", e))?;
        }

        // Seed default settings without overwriting existing user preferences.
        tx.execute(
            "INSERT OR IGNORE INTO settings (key, value) VALUES ('reminder_mode', 'popup')",
            [],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT OR IGNORE INTO settings (key, value) VALUES ('theme', 'light')",
            [],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT OR IGNORE INTO settings (key, value) VALUES ('autostart_enabled', 'false')",
            [],
        )
        .map_err(|e| e.to_string())?;

        tx.commit()
            .map_err(|e| format!("Gagal menyelesaikan transaksi migrasi: {}", e))?;

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn list_tasks(&self, now_ms: i64) -> Result<Vec<TaskDto>, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu.".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT
                    t.id, t.title, t.notes, t.priority, t.action_url,
                    t.due_type, t.due_date, t.due_time, t.due_at_utc,
                    t.reminder_type, t.reminder_offset_minutes,
                    t.completed_at_utc, t.created_at_utc, t.updated_at_utc,
                    (SELECT r.id FROM reminders r
                     WHERE r.task_id = t.id AND r.status = 'pending'
                     ORDER BY r.trigger_at_utc ASC LIMIT 1) AS next_rem_id,
                    (SELECT r.trigger_at_utc FROM reminders r
                     WHERE r.task_id = t.id AND r.status = 'pending'
                     ORDER BY r.trigger_at_utc ASC LIMIT 1) AS next_rem_at,
                    EXISTS(
                      SELECT 1 FROM reminders r
                      WHERE r.task_id = t.id AND r.status = 'missed' AND r.acknowledged_at_utc IS NULL
                    ) AS has_missed,
                    t.recurrence_rule
                 FROM tasks t
                 ORDER BY
                    CASE WHEN t.completed_at_utc IS NULL THEN 0 ELSE 1 END ASC,
                    CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END ASC,
                    t.due_date ASC,
                    COALESCE(t.due_at_utc, 0) ASC,
                    t.created_at_utc DESC",
            )
            .map_err(|e| format!("Gagal menyiapkan kueri daftar tugas: {}", e))?;

        let rows = stmt
            .query_map([], |row| {
                let due_type = DueType::from_db(&row.get::<_, String>(5)?);
                let due_date: Option<String> = row.get(6)?;
                let due_time: Option<String> = row.get(7)?;
                let due_at_utc: Option<i64> = row.get(8)?;
                let completed_at_utc: Option<i64> = row.get(11)?;
                let is_overdue = is_task_overdue(
                    due_type,
                    due_date.as_deref(),
                    due_at_utc,
                    completed_at_utc,
                    now_ms,
                );
                Ok(TaskDto {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    notes: row.get(2)?,
                    priority: Priority::from_db(&row.get::<_, String>(3)?),
                    action_url: row.get(4)?,
                    due_type,
                    due_date,
                    due_time,
                    due_at_utc,
                    reminder_type: ReminderType::from_db(&row.get::<_, String>(9)?),
                    reminder_offset_minutes: row.get(10)?,
                    recurrence_rule: RecurrenceRule::from_db(&row.get::<_, String>(17)?),
                    completed_at_utc,
                    created_at_utc: row.get(12)?,
                    updated_at_utc: row.get(13)?,
                    next_reminder_id: row.get(14)?,
                    next_reminder_at_utc: row.get(15)?,
                    has_missed_reminder: row.get::<_, i64>(16)? != 0 && completed_at_utc.is_none(),
                    is_overdue,
                })
            })
            .map_err(|e| format!("Gagal membaca daftar tugas: {}", e))?;

        let mut tasks = Vec::new();
        for item in rows {
            tasks.push(item.map_err(|e| e.to_string())?);
        }
        Ok(tasks)
    }

    pub fn get_task_by_id(&self, task_id: &str, now_ms: i64) -> Result<Option<TaskDto>, String> {
        let all = self.list_tasks(now_ms)?;
        Ok(all.into_iter().find(|t| t.id == task_id))
    }

    pub fn save_task(&self, input: SaveTaskInput, now_ms: i64) -> Result<TaskDto, String> {
        let title = input.title.trim().to_string();
        if title.is_empty() {
            return Err("Judul tugas wajib diisi.".to_string());
        }
        let notes = input.notes.trim().to_string();
        let action_url = validate_action_url(&input.action_url)?;

        let (due_date, due_time, due_at_utc) = match input.due_type {
            DueType::None => (None, None, None),
            DueType::Date => {
                let d = input
                    .due_date
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "Tanggal tenggat wajib diisi.".to_string())?;
                parse_date(d)?;
                (Some(d.to_string()), None, None)
            }
            DueType::Datetime => {
                let d = input
                    .due_date
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "Tanggal tenggat wajib diisi.".to_string())?;
                let t = input
                    .due_time
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "Jam tenggat wajib diisi.".to_string())?;
                let utc_ms = local_date_time_to_utc_ms(d, t)?;
                (Some(d.to_string()), Some(t.to_string()), Some(utc_ms))
            }
        };

        let (reminder_offset_minutes, computed_trigger_utc) = match input.reminder_type {
            ReminderType::None => (None, None),
            ReminderType::Relative => {
                if input.due_type != DueType::Datetime {
                    return Err(
                        "Pengingat relatif memerlukan tenggat dengan tanggal dan jam.".to_string(),
                    );
                }
                let due_ms = due_at_utc
                    .ok_or_else(|| "Jam tenggat belum valid untuk pengingat relatif.".to_string())?;
                let offset = input.reminder_offset_minutes.unwrap_or(30);
                let trigger = compute_relative_reminder_utc_ms(due_ms, offset)?;
                (Some(offset), Some(trigger))
            }
            ReminderType::Custom => {
                let rd = input
                    .custom_reminder_date
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "Tanggal pengingat wajib diisi.".to_string())?;
                let rt = input
                    .custom_reminder_time
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "Jam pengingat wajib diisi.".to_string())?;
                let trigger = local_date_time_to_utc_ms(rd, rt)?;
                (None, Some(trigger))
            }
        };

        let effective_recurrence = if input.due_type == DueType::None {
            RecurrenceRule::None
        } else {
            input.recurrence_rule
        };

        let mut conn = self.conn.lock().map_err(|_| "Kunci database terganggu.".to_string())?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|e| format!("Gagal memulai transaksi simpan tugas: {}", e))?;

        let task_id = match input.id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(existing_id) => {
                let existing: Option<(Option<i64>, Option<i64>, String, Option<i64>)> = tx
                    .query_row(
                        "SELECT completed_at_utc, due_at_utc, reminder_type, reminder_offset_minutes
                         FROM tasks WHERE id = ?1",
                        params![existing_id],
                        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
                    )
                    .optional()
                    .map_err(|e| e.to_string())?;

                let Some((completed_at_utc, _old_due_utc, _old_rem_type, _old_offset)) = existing
                else {
                    return Err("Tugas tidak ditemukan.".to_string());
                };

                tx.execute(
                    "UPDATE tasks
                     SET title = ?1, notes = ?2, priority = ?3, action_url = ?4,
                         due_type = ?5, due_date = ?6, due_time = ?7, due_at_utc = ?8,
                         reminder_type = ?9, reminder_offset_minutes = ?10,
                         recurrence_rule = ?11, updated_at_utc = ?12
                     WHERE id = ?13",
                    params![
                        title,
                        notes,
                        input.priority.as_str(),
                        action_url,
                        input.due_type.as_str(),
                        due_date,
                        due_time,
                        due_at_utc,
                        input.reminder_type.as_str(),
                        reminder_offset_minutes,
                        effective_recurrence.as_str(),
                        now_ms,
                        existing_id
                    ],
                )
                .map_err(|e| format!("Gagal memperbarui tugas: {}", e))?;

                if completed_at_utc.is_none() {
                    Self::sync_base_reminder_tx(&tx, existing_id, computed_trigger_utc, now_ms)?;
                }

                existing_id.to_string()
            }
            None => {
                let new_id = format!("task-{}", Uuid::new_v4());
                tx.execute(
                    "INSERT INTO tasks (
                        id, title, notes, priority, action_url,
                        due_type, due_date, due_time, due_at_utc,
                        reminder_type, reminder_offset_minutes, recurrence_rule,
                        completed_at_utc, created_at_utc, updated_at_utc
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, NULL, ?13, ?13)",
                    params![
                        new_id,
                        title,
                        notes,
                        input.priority.as_str(),
                        action_url,
                        input.due_type.as_str(),
                        due_date,
                        due_time,
                        due_at_utc,
                        input.reminder_type.as_str(),
                        reminder_offset_minutes,
                        effective_recurrence.as_str(),
                        now_ms
                    ],
                )
                .map_err(|e| format!("Gagal menambah tugas: {}", e))?;

                if let Some(trigger_ms) = computed_trigger_utc {
                    let rem_id = format!("rem-{}", Uuid::new_v4());
                    tx.execute(
                        "INSERT INTO reminders (
                            id, task_id, kind, trigger_at_utc, status,
                            fired_at_utc, acknowledged_at_utc, created_at_utc, updated_at_utc
                        ) VALUES (?1, ?2, 'base', ?3, 'pending', NULL, NULL, ?4, ?4)",
                        params![rem_id, new_id, trigger_ms, now_ms],
                    )
                    .map_err(|e| format!("Gagal menjadwalkan pengingat: {}", e))?;
                }

                new_id
            }
        };

        tx.commit()
            .map_err(|e| format!("Gagal menyimpan transaksi tugas: {}", e))?;
        drop(conn);

        self.get_task_by_id(&task_id, now_ms)?
            .ok_or_else(|| "Gagal membaca tugas setelah disimpan.".to_string())
    }

    fn sync_base_reminder_tx(
        tx: &rusqlite::Transaction<'_>,
        task_id: &str,
        computed_trigger_utc: Option<i64>,
        now_ms: i64,
    ) -> Result<(), String> {
        match computed_trigger_utc {
            None => {
                tx.execute(
                    "UPDATE reminders
                     SET status = 'cancelled', acknowledged_at_utc = COALESCE(acknowledged_at_utc, ?1), updated_at_utc = ?1
                     WHERE task_id = ?2 AND status IN ('pending', 'fired', 'missed')",
                    params![now_ms, task_id],
                )
                .map_err(|e| format!("Gagal membatalkan pengingat: {}", e))?;
            }
            Some(new_trigger) => {
                // Keep the pending base reminder ID stable when recalculating on due change.
                let pending_base_id: Option<String> = tx
                    .query_row(
                        "SELECT id FROM reminders
                         WHERE task_id = ?1 AND kind = 'base' AND status = 'pending'
                         ORDER BY created_at_utc DESC LIMIT 1",
                        params![task_id],
                        |row| row.get(0),
                    )
                    .optional()
                    .map_err(|e| e.to_string())?;

                if let Some(rem_id) = pending_base_id {
                    tx.execute(
                        "UPDATE reminders SET trigger_at_utc = ?1, updated_at_utc = ?2 WHERE id = ?3 AND status = 'pending'",
                        params![new_trigger, now_ms, rem_id],
                    )
                    .map_err(|e| format!("Gagal menghitung ulang pengingat: {}", e))?;
                    return Ok(());
                }

                let last_base_trigger: Option<i64> = tx
                    .query_row(
                        "SELECT trigger_at_utc FROM reminders
                         WHERE task_id = ?1 AND kind = 'base'
                         ORDER BY created_at_utc DESC LIMIT 1",
                        params![task_id],
                        |row| row.get(0),
                    )
                    .optional()
                    .map_err(|e| e.to_string())?;

                // Avoid duplicating an already-fired reminder when only unrelated task fields change.
                if last_base_trigger != Some(new_trigger) {
                    tx.execute(
                        "UPDATE reminders
                         SET status = 'dismissed', acknowledged_at_utc = COALESCE(acknowledged_at_utc, ?1), updated_at_utc = ?1
                         WHERE task_id = ?2 AND status IN ('fired', 'missed')",
                        params![now_ms, task_id],
                    )
                    .map_err(|e| e.to_string())?;

                    let rem_id = format!("rem-{}", Uuid::new_v4());
                    tx.execute(
                        "INSERT INTO reminders (
                            id, task_id, kind, trigger_at_utc, status,
                            fired_at_utc, acknowledged_at_utc, created_at_utc, updated_at_utc
                        ) VALUES (?1, ?2, 'base', ?3, 'pending', NULL, NULL, ?4, ?4)",
                        params![rem_id, task_id, new_trigger, now_ms],
                    )
                    .map_err(|e| format!("Gagal menjadwalkan pengingat baru: {}", e))?;
                }
            }
        }
        Ok(())
    }

    pub fn set_task_completed(
        &self,
        task_id: &str,
        completed: bool,
        now_ms: i64,
    ) -> Result<TaskDto, String> {
        let mut conn = self.conn.lock().map_err(|_| "Kunci database terganggu.".to_string())?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|e| format!("Gagal memulai transaksi status tugas: {}", e))?;

        let existing: Option<(
            String,
            String,
            String,
            String,
            String,
            Option<String>,
            Option<String>,
            Option<i64>,
            String,
            Option<i64>,
            String,
            Option<i64>,
        )> = tx
            .query_row(
                "SELECT title, notes, priority, action_url, due_type, due_date, due_time,
                        due_at_utc, reminder_type, reminder_offset_minutes, recurrence_rule,
                        completed_at_utc
                 FROM tasks WHERE id = ?1",
                params![task_id],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                        row.get(6)?,
                        row.get(7)?,
                        row.get(8)?,
                        row.get(9)?,
                        row.get(10)?,
                        row.get(11)?,
                    ))
                },
            )
            .optional()
            .map_err(|e| e.to_string())?;

        let Some((
            title,
            notes,
            priority_s,
            action_url,
            due_type_s,
            due_date,
            due_time,
            due_at_utc,
            rem_type_str,
            rem_offset,
            rec_rule_str,
            current_completed,
        )) = existing
        else {
            return Err("Tugas tidak ditemukan.".to_string());
        };

        if completed {
            let was_active = current_completed.is_none();
            if was_active {
                tx.execute(
                    "UPDATE tasks SET completed_at_utc = ?1, updated_at_utc = ?1 WHERE id = ?2",
                    params![now_ms, task_id],
                )
                .map_err(|e| e.to_string())?;
            }
            // Cancel pending reminders and close active fired/missed reminders idempotently.
            tx.execute(
                "UPDATE reminders
                 SET status = CASE WHEN status = 'pending' THEN 'cancelled' ELSE 'completed' END,
                     acknowledged_at_utc = COALESCE(acknowledged_at_utc, ?1),
                     updated_at_utc = ?1
                 WHERE task_id = ?2 AND status IN ('pending', 'fired', 'missed')",
                params![now_ms, task_id],
            )
            .map_err(|e| e.to_string())?;

            let rec_rule = RecurrenceRule::from_db(&rec_rule_str);
            let due_type = DueType::from_db(&due_type_s);
            let rem_type = ReminderType::from_db(&rem_type_str);

            // Spawn exactly one next upcoming occurrence on the first active -> completed transition.
            if was_active && rec_rule != RecurrenceRule::None {
                if let Some((next_date, next_time, next_due_utc)) = compute_next_recurrence(
                    due_type,
                    due_date.as_deref(),
                    due_time.as_deref(),
                    rec_rule,
                    now_ms,
                ) {
                    let next_rem_type = if rem_type == ReminderType::Relative {
                        ReminderType::Relative
                    } else {
                        ReminderType::None
                    };
                    let next_rem_offset = if next_rem_type == ReminderType::Relative {
                        rem_offset
                    } else {
                        None
                    };
                    let next_id = format!("task-{}", Uuid::new_v4());
                    tx.execute(
                        "INSERT INTO tasks (
                            id, title, notes, priority, action_url,
                            due_type, due_date, due_time, due_at_utc,
                            reminder_type, reminder_offset_minutes, recurrence_rule,
                            completed_at_utc, created_at_utc, updated_at_utc
                        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, NULL, ?13, ?13)",
                        params![
                            next_id,
                            title,
                            notes,
                            priority_s,
                            action_url,
                            due_type.as_str(),
                            next_date,
                            next_time,
                            next_due_utc,
                            next_rem_type.as_str(),
                            next_rem_offset,
                            rec_rule.as_str(),
                            now_ms
                        ],
                    )
                    .map_err(|e| e.to_string())?;

                    if next_rem_type == ReminderType::Relative {
                        if let (Some(due_utc), Some(offset)) = (next_due_utc, next_rem_offset) {
                            if let Ok(trigger_utc) = compute_relative_reminder_utc_ms(due_utc, offset) {
                                let rem_id = format!("rem-{}", Uuid::new_v4());
                                tx.execute(
                                    "INSERT INTO reminders (
                                        id, task_id, kind, trigger_at_utc, status,
                                        fired_at_utc, acknowledged_at_utc, created_at_utc, updated_at_utc
                                    ) VALUES (?1, ?2, 'base', ?3, 'pending', NULL, NULL, ?4, ?4)",
                                    params![rem_id, next_id, trigger_utc, now_ms],
                                )
                                .map_err(|e| e.to_string())?;
                            }
                        }
                    }
                }
            }
        } else {
            tx.execute(
                "UPDATE tasks SET completed_at_utc = NULL, updated_at_utc = ?1 WHERE id = ?2",
                params![now_ms, task_id],
            )
            .map_err(|e| e.to_string())?;

            // Re-arm a future relative reminder if reopened before its trigger time.
            if ReminderType::from_db(&rem_type_str) == ReminderType::Relative {
                if let (Some(due_ms), Some(offset)) = (due_at_utc, rem_offset) {
                    if let Ok(trigger_ms) = compute_relative_reminder_utc_ms(due_ms, offset) {
                        if trigger_ms > now_ms {
                            let has_pending: i64 = tx
                                .query_row(
                                    "SELECT COUNT(1) FROM reminders WHERE task_id = ?1 AND status = 'pending'",
                                    params![task_id],
                                    |row| row.get(0),
                                )
                                .unwrap_or(0);
                            if has_pending == 0 {
                                let rem_id = format!("rem-{}", Uuid::new_v4());
                                tx.execute(
                                    "INSERT INTO reminders (
                                        id, task_id, kind, trigger_at_utc, status,
                                        fired_at_utc, acknowledged_at_utc, created_at_utc, updated_at_utc
                                    ) VALUES (?1, ?2, 'base', ?3, 'pending', NULL, NULL, ?4, ?4)",
                                    params![rem_id, task_id, trigger_ms, now_ms],
                                )
                                .map_err(|e| e.to_string())?;
                            }
                        }
                    }
                }
            }
        }

        tx.commit().map_err(|e| e.to_string())?;
        drop(conn);

        self.get_task_by_id(task_id, now_ms)?
            .ok_or_else(|| "Tugas tidak ditemukan setelah diperbarui.".to_string())
    }

    pub fn delete_task(&self, task_id: &str, now_ms: i64) -> Result<bool, String> {
        let mut conn = self.conn.lock().map_err(|_| "Kunci database terganggu.".to_string())?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|e| e.to_string())?;

        tx.execute(
            "UPDATE reminders SET status = 'cancelled', updated_at_utc = ?1
             WHERE task_id = ?2 AND status IN ('pending', 'fired', 'missed')",
            params![now_ms, task_id],
        )
        .map_err(|e| e.to_string())?;

        let deleted = tx
            .execute("DELETE FROM tasks WHERE id = ?1", params![task_id])
            .map_err(|e| e.to_string())?;

        tx.commit().map_err(|e| e.to_string())?;
        Ok(deleted > 0)
    }

    pub fn snooze_reminder(
        &self,
        reminder_id: &str,
        snooze_minutes: i64,
        now_ms: i64,
    ) -> Result<ReminderRecord, String> {
        let minutes = snooze_minutes.max(1);
        let new_trigger = now_ms + minutes * 60_000;

        let mut conn = self.conn.lock().map_err(|_| "Kunci database terganggu.".to_string())?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|e| e.to_string())?;

        let target: Option<(String, String, Option<i64>)> = tx
            .query_row(
                "SELECT r.task_id, r.status, t.completed_at_utc
                 FROM reminders r
                 JOIN tasks t ON t.id = r.task_id
                 WHERE r.id = ?1",
                params![reminder_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;

        let Some((task_id, current_status, completed_at_utc)) = target else {
            return Err("Pengingat tidak ditemukan.".to_string());
        };
        if completed_at_utc.is_some() {
            return Err("Tugas sudah selesai sehingga pengingat tidak dapat ditunda.".to_string());
        }

        // Guard against duplicate snoozes when the same action is retried.
        if current_status == "snoozed" {
            let existing_snooze: Option<ReminderRecord> = tx
                .query_row(
                    "SELECT id, task_id, kind, trigger_at_utc, status, fired_at_utc, acknowledged_at_utc
                     FROM reminders
                     WHERE task_id = ?1 AND kind = 'snooze' AND status = 'pending'
                     ORDER BY created_at_utc DESC LIMIT 1",
                    params![task_id],
                    |row| {
                        Ok(ReminderRecord {
                            id: row.get(0)?,
                            task_id: row.get(1)?,
                            kind: row.get(2)?,
                            trigger_at_utc: row.get(3)?,
                            status: ReminderStatus::from_db(&row.get::<_, String>(4)?),
                            fired_at_utc: row.get(5)?,
                            acknowledged_at_utc: row.get(6)?,
                        })
                    },
                )
                .optional()
                .map_err(|e| e.to_string())?;

            if let Some(rec) = existing_snooze {
                tx.commit().map_err(|e| e.to_string())?;
                return Ok(rec);
            }
        }

        tx.execute(
            "UPDATE reminders
             SET status = 'snoozed', acknowledged_at_utc = ?1, updated_at_utc = ?1
             WHERE id = ?2 AND status IN ('fired', 'missed', 'pending')",
            params![now_ms, reminder_id],
        )
        .map_err(|e| e.to_string())?;

        // Snooze inserts a new reminder row and preserves the task's due date/time untouched.
        let new_id = format!("rem-snooze-{}", Uuid::new_v4());
        tx.execute(
            "INSERT INTO reminders (
                id, task_id, kind, trigger_at_utc, status,
                fired_at_utc, acknowledged_at_utc, created_at_utc, updated_at_utc
            ) VALUES (?1, ?2, 'snooze', ?3, 'pending', NULL, NULL, ?4, ?4)",
            params![new_id, task_id, new_trigger, now_ms],
        )
        .map_err(|e| e.to_string())?;

        tx.commit().map_err(|e| e.to_string())?;

        Ok(ReminderRecord {
            id: new_id,
            task_id,
            kind: "snooze".to_string(),
            trigger_at_utc: new_trigger,
            status: ReminderStatus::Pending,
            fired_at_utc: None,
            acknowledged_at_utc: None,
        })
    }

    pub fn snooze_reminders_batch(
        &self,
        reminder_ids: &[String],
        snooze_minutes: i64,
        now_ms: i64,
    ) -> Result<Vec<ReminderRecord>, String> {
        let mut results = Vec::new();
        for rid in reminder_ids {
            if let Ok(rec) = self.snooze_reminder(rid, snooze_minutes, now_ms) {
                results.push(rec);
            }
        }
        Ok(results)
    }

    pub fn dismiss_reminders(&self, reminder_ids: &[String], now_ms: i64) -> Result<usize, String> {
        if reminder_ids.is_empty() {
            return Ok(0);
        }
        let mut conn = self.conn.lock().map_err(|_| "Kunci database terganggu.".to_string())?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|e| e.to_string())?;

        let mut total = 0usize;
        for rid in reminder_ids {
            let changed = tx
                .execute(
                    "UPDATE reminders
                     SET status = 'dismissed', acknowledged_at_utc = COALESCE(acknowledged_at_utc, ?1), updated_at_utc = ?1
                     WHERE id = ?2 AND status IN ('fired', 'missed')",
                    params![now_ms, rid],
                )
                .map_err(|e| e.to_string())?;
            total += changed;
        }

        tx.commit().map_err(|e| e.to_string())?;
        Ok(total)
    }

    pub fn claim_due_reminders(
        &self,
        now_ms: i64,
        is_catchup: bool,
    ) -> Result<Vec<ReminderPopupItem>, String> {
        let mut conn = self.conn.lock().map_err(|_| "Kunci database terganggu.".to_string())?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|e| e.to_string())?;

        // Cancel any pending reminders belonging to completed tasks before claiming.
        tx.execute(
            "UPDATE reminders
             SET status = 'cancelled', updated_at_utc = ?1
             WHERE status = 'pending'
               AND task_id IN (SELECT id FROM tasks WHERE completed_at_utc IS NOT NULL)",
            params![now_ms],
        )
        .map_err(|e| e.to_string())?;

        let mut due_rows: Vec<(
            String,
            String,
            String,
            String,
            String,
            String,
            Option<String>,
            Option<String>,
            Option<i64>,
            i64,
        )> = Vec::new();

        {
            let mut stmt = tx
                .prepare(
                    "SELECT
                        r.id, r.task_id, t.title, t.priority, t.action_url,
                        t.due_type, t.due_date, t.due_time, t.due_at_utc, r.trigger_at_utc
                     FROM reminders r
                     JOIN tasks t ON t.id = r.task_id
                     WHERE r.status = 'pending'
                       AND r.trigger_at_utc <= ?1
                       AND t.completed_at_utc IS NULL
                     ORDER BY r.trigger_at_utc ASC",
                )
                .map_err(|e| e.to_string())?;

            let mapped = stmt
                .query_map(params![now_ms], |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                        row.get(6)?,
                        row.get(7)?,
                        row.get(8)?,
                        row.get(9)?,
                    ))
                })
                .map_err(|e| e.to_string())?;

            for row in mapped {
                due_rows.push(row.map_err(|e| e.to_string())?);
            }
        }

        let mut claimed = Vec::new();
        for (
            rem_id,
            task_id,
            title,
            priority_s,
            action_url,
            due_type_s,
            due_date,
            due_time,
            due_at_utc,
            trigger_at_utc,
        ) in due_rows
        {
            let is_missed = is_catchup || (now_ms - trigger_at_utc > 60_000);
            let next_status = if is_missed { "missed" } else { "fired" };

            let updated = tx
                .execute(
                    "UPDATE reminders
                     SET status = ?1, fired_at_utc = ?2, updated_at_utc = ?2
                     WHERE id = ?3 AND status = 'pending'",
                    params![next_status, now_ms, rem_id],
                )
                .map_err(|e| e.to_string())?;

            if updated == 1 {
                let due_type = DueType::from_db(&due_type_s);
                let overdue = is_task_overdue(
                    due_type,
                    due_date.as_deref(),
                    due_at_utc,
                    None,
                    now_ms,
                );
                claimed.push(ReminderPopupItem {
                    reminder_id: rem_id,
                    task_id,
                    title,
                    priority: Priority::from_db(&priority_s),
                    action_url,
                    due_type,
                    due_date,
                    due_time,
                    due_at_utc,
                    trigger_at_utc,
                    is_overdue: overdue,
                    is_missed,
                    is_test: false,
                });
            }
        }

        // On wake/restart catch-up, include still-unacknowledged missed reminders for active tasks.
        if is_catchup {
            let mut stmt = tx
                .prepare(
                    "SELECT
                        r.id, r.task_id, t.title, t.priority, t.action_url,
                        t.due_type, t.due_date, t.due_time, t.due_at_utc, r.trigger_at_utc
                     FROM reminders r
                     JOIN tasks t ON t.id = r.task_id
                     WHERE r.status = 'missed'
                       AND r.acknowledged_at_utc IS NULL
                       AND t.completed_at_utc IS NULL
                     ORDER BY r.trigger_at_utc ASC",
                )
                .map_err(|e| e.to_string())?;

            let rows = stmt
                .query_map([], |row| {
                    let due_type = DueType::from_db(&row.get::<_, String>(5)?);
                    let due_date: Option<String> = row.get(6)?;
                    let due_time: Option<String> = row.get(7)?;
                    let due_at_utc: Option<i64> = row.get(8)?;
                    let overdue = is_task_overdue(
                        due_type,
                        due_date.as_deref(),
                        due_at_utc,
                        None,
                        now_ms,
                    );
                    Ok(ReminderPopupItem {
                        reminder_id: row.get(0)?,
                        task_id: row.get(1)?,
                        title: row.get(2)?,
                        priority: Priority::from_db(&row.get::<_, String>(3)?),
                        action_url: row.get(4)?,
                        due_type,
                        due_date,
                        due_time,
                        due_at_utc,
                        trigger_at_utc: row.get(9)?,
                        is_overdue: overdue,
                        is_missed: true,
                        is_test: false,
                    })
                })
                .map_err(|e| e.to_string())?;

            for row in rows {
                let item = row.map_err(|e| e.to_string())?;
                if !claimed.iter().any(|c| c.reminder_id == item.reminder_id) {
                    claimed.push(item);
                }
            }
        }

        tx.execute(
            "INSERT INTO settings (key, value) VALUES ('last_scheduler_tick_utc', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![now_ms.to_string()],
        )
        .map_err(|e| e.to_string())?;

        tx.commit().map_err(|e| e.to_string())?;
        Ok(claimed)
    }

    pub fn list_missed_reminders(&self, now_ms: i64) -> Result<Vec<ReminderPopupItem>, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu.".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT
                    r.id, r.task_id, t.title, t.priority, t.action_url,
                    t.due_type, t.due_date, t.due_time, t.due_at_utc, r.trigger_at_utc
                 FROM reminders r
                 JOIN tasks t ON t.id = r.task_id
                 WHERE r.status = 'missed'
                   AND r.acknowledged_at_utc IS NULL
                   AND t.completed_at_utc IS NULL
                 ORDER BY r.trigger_at_utc ASC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |row| {
                let due_type = DueType::from_db(&row.get::<_, String>(5)?);
                let due_date: Option<String> = row.get(6)?;
                let due_time: Option<String> = row.get(7)?;
                let due_at_utc: Option<i64> = row.get(8)?;
                let overdue = is_task_overdue(
                    due_type,
                    due_date.as_deref(),
                    due_at_utc,
                    None,
                    now_ms,
                );
                Ok(ReminderPopupItem {
                    reminder_id: row.get(0)?,
                    task_id: row.get(1)?,
                    title: row.get(2)?,
                    priority: Priority::from_db(&row.get::<_, String>(3)?),
                    action_url: row.get(4)?,
                    due_type,
                    due_date,
                    due_time,
                    due_at_utc,
                    trigger_at_utc: row.get(9)?,
                    is_overdue: overdue,
                    is_missed: true,
                    is_test: false,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut items = Vec::new();
        for row in rows {
            items.push(row.map_err(|e| e.to_string())?);
        }
        Ok(items)
    }

    #[cfg(test)]
    pub fn list_reminders_for_task(&self, task_id: &str) -> Result<Vec<ReminderRecord>, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu.".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, task_id, kind, trigger_at_utc, status, fired_at_utc, acknowledged_at_utc
                 FROM reminders WHERE task_id = ?1 ORDER BY created_at_utc ASC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![task_id], |row| {
                Ok(ReminderRecord {
                    id: row.get(0)?,
                    task_id: row.get(1)?,
                    kind: row.get(2)?,
                    trigger_at_utc: row.get(3)?,
                    status: ReminderStatus::from_db(&row.get::<_, String>(4)?),
                    fired_at_utc: row.get(5)?,
                    acknowledged_at_utc: row.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn get_settings(&self) -> Result<AppSettings, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu.".to_string())?;
        let get = |k: &str, default: &str| -> String {
            conn.query_row("SELECT value FROM settings WHERE key = ?1", params![k], |r| {
                r.get::<_, String>(0)
            })
            .unwrap_or_else(|_| default.to_string())
        };

        Ok(AppSettings {
            reminder_mode: ReminderMode::from_db(&get("reminder_mode", "popup")),
            theme: ThemeMode::from_db(&get("theme", "light")),
            autostart_enabled: get("autostart_enabled", "false") == "true",
        })
    }

    pub fn update_settings(&self, settings: &AppSettings) -> Result<AppSettings, String> {
        let mut conn = self.conn.lock().map_err(|_| "Kunci database terganggu.".to_string())?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|e| e.to_string())?;

        let pairs = [
            ("reminder_mode", settings.reminder_mode.as_str()),
            ("theme", settings.theme.as_str()),
            (
                "autostart_enabled",
                if settings.autostart_enabled {
                    "true"
                } else {
                    "false"
                },
            ),
        ];

        for (k, v) in pairs {
            tx.execute(
                "INSERT INTO settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![k, v],
            )
            .map_err(|e| e.to_string())?;
        }

        tx.commit().map_err(|e| e.to_string())?;
        drop(conn);
        self.get_settings()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::time_util::local_today_from_utc_ms;
    use chrono::Duration;

    fn sample_input(title: &str) -> SaveTaskInput {
        SaveTaskInput {
            id: None,
            title: title.to_string(),
            notes: String::new(),
            priority: Priority::Normal,
            action_url: String::new(),
            due_type: DueType::None,
            due_date: None,
            due_time: None,
            reminder_type: ReminderType::None,
            reminder_offset_minutes: None,
            custom_reminder_date: None,
            custom_reminder_time: None,
            recurrence_rule: RecurrenceRule::None,
        }
    }

    #[test]
    fn date_only_overdue_starts_next_local_day() {
        let db = Database::open_in_memory().unwrap();
        let now = now_utc_ms();
        let today = local_today_from_utc_ms(now);
        let yesterday = today - Duration::days(1);

        let mut today_task = sample_input("Tugas hari ini tanggal saja");
        today_task.due_type = DueType::Date;
        today_task.due_date = Some(today.format("%Y-%m-%d").to_string());
        let saved_today = db.save_task(today_task, now).unwrap();
        assert!(!saved_today.is_overdue);
        assert_eq!(saved_today.due_at_utc, None);

        let mut yesterday_task = sample_input("Tugas kemarin tanggal saja");
        yesterday_task.due_type = DueType::Date;
        yesterday_task.due_date = Some(yesterday.format("%Y-%m-%d").to_string());
        let saved_yesterday = db.save_task(yesterday_task, now).unwrap();
        assert!(saved_yesterday.is_overdue);
        assert_eq!(saved_yesterday.due_at_utc, None);
    }

    #[test]
    fn due_change_recalculates_pending_relative_reminder_keeping_stable_id() {
        let db = Database::open_in_memory().unwrap();
        let now = local_date_time_to_utc_ms("2026-12-02", "10:00").unwrap();

        let mut input = sample_input("Kirim invoice");
        input.due_type = DueType::Datetime;
        input.due_date = Some("2026-12-02".to_string());
        input.due_time = Some("16:00".to_string());
        input.reminder_type = ReminderType::Relative;
        input.reminder_offset_minutes = Some(30);

        let created = db.save_task(input.clone(), now).unwrap();
        let initial_rem_id = created.next_reminder_id.clone().unwrap();
        let expected_1530 = local_date_time_to_utc_ms("2026-12-02", "15:30").unwrap();
        assert_eq!(created.next_reminder_at_utc, Some(expected_1530));

        // Update due time to 18:00 -> relative reminder should recalculate to 17:30 with same ID.
        input.id = Some(created.id.clone());
        input.due_time = Some("18:00".to_string());
        let updated = db.save_task(input, now + 1000).unwrap();
        let expected_1730 = local_date_time_to_utc_ms("2026-12-02", "17:30").unwrap();
        assert_eq!(updated.next_reminder_id, Some(initial_rem_id));
        assert_eq!(updated.next_reminder_at_utc, Some(expected_1730));
    }

    #[test]
    fn snooze_creates_new_reminder_ten_minutes_later_and_preserves_due() {
        let db = Database::open_in_memory().unwrap();
        let base_now = local_date_time_to_utc_ms("2026-12-02", "15:00").unwrap();

        let mut input = sample_input("Meeting klien");
        input.due_type = DueType::Datetime;
        input.due_date = Some("2026-12-02".to_string());
        input.due_time = Some("16:00".to_string());
        input.reminder_type = ReminderType::Relative;
        input.reminder_offset_minutes = Some(30);

        let task = db.save_task(input, base_now).unwrap();
        let fire_time = local_date_time_to_utc_ms("2026-12-02", "15:30").unwrap();
        let fired = db.claim_due_reminders(fire_time, false).unwrap();
        assert_eq!(fired.len(), 1);
        let original_rem_id = fired[0].reminder_id.clone();

        // Action time at 15:32 -> snooze 10 minutes -> 15:42, due stays 16:00.
        let snooze_action_time = fire_time + 2 * 60_000;
        let snoozed = db
            .snooze_reminder(&original_rem_id, 10, snooze_action_time)
            .unwrap();
        assert_ne!(snoozed.id, original_rem_id);
        assert_eq!(snoozed.trigger_at_utc, snooze_action_time + 10 * 60_000);
        assert_eq!(snoozed.status, ReminderStatus::Pending);

        // Retry snooze on the same original reminder ID is idempotent.
        let retry = db
            .snooze_reminder(&original_rem_id, 10, snooze_action_time + 5000)
            .unwrap();
        assert_eq!(retry.id, snoozed.id);

        let refreshed = db
            .get_task_by_id(&task.id, snooze_action_time)
            .unwrap()
            .unwrap();
        assert_eq!(refreshed.due_time.as_deref(), Some("16:00"));
        assert_eq!(refreshed.due_at_utc, task.due_at_utc);
    }

    #[test]
    fn completing_before_trigger_cancels_reminder_and_dismiss_does_not_complete() {
        let db = Database::open_in_memory().unwrap();
        let now = local_date_time_to_utc_ms("2026-12-02", "10:00").unwrap();

        // Task A completed before reminder triggers -> never fires.
        let mut a = sample_input("Tugas A");
        a.due_type = DueType::Datetime;
        a.due_date = Some("2026-12-02".to_string());
        a.due_time = Some("12:00".to_string());
        a.reminder_type = ReminderType::Relative;
        a.reminder_offset_minutes = Some(15);
        let saved_a = db.save_task(a, now).unwrap();
        db.set_task_completed(&saved_a.id, true, now + 60_000).unwrap();

        let trigger_time = local_date_time_to_utc_ms("2026-12-02", "11:45").unwrap();
        let claimed = db.claim_due_reminders(trigger_time, false).unwrap();
        assert!(claimed.is_empty());

        // Task B fires, then popup is dismissed -> task remains active (not completed).
        let mut b = sample_input("Tugas B");
        b.due_type = DueType::Datetime;
        b.due_date = Some("2026-12-02".to_string());
        b.due_time = Some("13:00".to_string());
        b.reminder_type = ReminderType::Relative;
        b.reminder_offset_minutes = Some(15);
        let saved_b = db.save_task(b, now).unwrap();
        let trigger_b = local_date_time_to_utc_ms("2026-12-02", "12:45").unwrap();
        let claimed_b = db.claim_due_reminders(trigger_b, false).unwrap();
        assert_eq!(claimed_b.len(), 1);

        db.dismiss_reminders(&[claimed_b[0].reminder_id.clone()], trigger_b + 5_000)
            .unwrap();
        let after_dismiss = db.get_task_by_id(&saved_b.id, trigger_b + 5_000).unwrap().unwrap();
        assert!(after_dismiss.completed_at_utc.is_none());
    }

    #[test]
    fn catchup_after_sleep_or_restart_returns_single_summary_for_active_tasks_only() {
        let temp = tempfile::NamedTempFile::new().unwrap();
        let path = temp.path().to_path_buf();
        let t0 = local_date_time_to_utc_ms("2026-12-02", "09:00").unwrap();

        {
            let db = Database::open(&path).unwrap();
            let mut active1 = sample_input("Aktif 1");
            active1.due_type = DueType::Datetime;
            active1.due_date = Some("2026-12-02".to_string());
            active1.due_time = Some("10:00".to_string());
            active1.reminder_type = ReminderType::Relative;
            active1.reminder_offset_minutes = Some(15);
            db.save_task(active1, t0).unwrap();

            let mut active2 = sample_input("Aktif 2");
            active2.due_type = DueType::Datetime;
            active2.due_date = Some("2026-12-02".to_string());
            active2.due_time = Some("10:30".to_string());
            active2.reminder_type = ReminderType::Relative;
            active2.reminder_offset_minutes = Some(15);
            db.save_task(active2, t0).unwrap();

            let mut done_task = sample_input("Sudah Selesai");
            done_task.due_type = DueType::Datetime;
            done_task.due_date = Some("2026-12-02".to_string());
            done_task.due_time = Some("10:15".to_string());
            done_task.reminder_type = ReminderType::Relative;
            done_task.reminder_offset_minutes = Some(15);
            let saved_done = db.save_task(done_task, t0).unwrap();
            db.set_task_completed(&saved_done.id, true, t0 + 1000).unwrap();
        }

        // Simulate app restart at 12:00 after sleep/shutdown.
        let reopened = Database::open(&path).unwrap();
        let wake_time = local_date_time_to_utc_ms("2026-12-02", "12:00").unwrap();
        let missed = reopened.claim_due_reminders(wake_time, true).unwrap();
        assert_eq!(missed.len(), 2);
        assert!(missed.iter().all(|m| m.is_missed));
        assert!(missed.iter().all(|m| m.title != "Sudah Selesai"));

        // Second normal tick must not re-fire already claimed missed reminders.
        let next_tick = reopened.claim_due_reminders(wake_time + 2_000, false).unwrap();
        assert!(next_tick.is_empty());
    }

    #[test]
    fn daily_recurrence_spawns_one_next_occurrence_and_reschedules_relative_reminder() {
        let db = Database::open_in_memory().unwrap();
        let now = local_date_time_to_utc_ms("2026-12-02", "10:00").unwrap();

        let mut input = sample_input("Standup harian");
        input.due_type = DueType::Datetime;
        input.due_date = Some("2026-12-02".to_string());
        input.due_time = Some("15:00".to_string());
        input.reminder_type = ReminderType::Relative;
        input.reminder_offset_minutes = Some(30);
        input.recurrence_rule = RecurrenceRule::Daily;

        let created = db.save_task(input, now).unwrap();
        db.set_task_completed(&created.id, true, now + 60_000).unwrap();
        // Completing the same occurrence twice must not create a second duplicate task.
        db.set_task_completed(&created.id, true, now + 120_000).unwrap();

        let tasks = db.list_tasks(now + 120_000).unwrap();
        let active: Vec<&TaskDto> = tasks.iter().filter(|t| t.completed_at_utc.is_none()).collect();
        assert_eq!(active.len(), 1);
        assert_eq!(active[0].due_date.as_deref(), Some("2026-12-03"));
        assert_eq!(active[0].due_time.as_deref(), Some("15:00"));
        let expected_rem = local_date_time_to_utc_ms("2026-12-03", "14:30").unwrap();
        assert_eq!(active[0].next_reminder_at_utc, Some(expected_rem));
    }

    #[test]
    fn overdue_weekly_recurrence_skips_past_schedules_to_single_future_occurrence() {
        let db = Database::open_in_memory().unwrap();
        let old_created = local_date_time_to_utc_ms("2026-11-01", "09:00").unwrap();

        let mut input = sample_input("Laporan mingguan");
        input.due_type = DueType::Date;
        input.due_date = Some("2026-11-09".to_string());
        input.recurrence_rule = RecurrenceRule::Weekly;

        let created = db.save_task(input, old_created).unwrap();
        // Complete 3+ weeks late on Wednesday 2026-12-02 -> skips Nov 16, Nov 23, Nov 30 -> schedules Mon Dec 7.
        let complete_now = local_date_time_to_utc_ms("2026-12-02", "11:00").unwrap();
        db.set_task_completed(&created.id, true, complete_now).unwrap();

        let tasks = db.list_tasks(complete_now).unwrap();
        let active: Vec<&TaskDto> = tasks.iter().filter(|t| t.completed_at_utc.is_none()).collect();
        assert_eq!(active.len(), 1);
        assert_eq!(active[0].due_date.as_deref(), Some("2026-12-07"));
    }

    #[test]
    fn deleting_task_cascades_reminders_and_is_safe_on_retry() {
        let db = Database::open_in_memory().unwrap();
        let now = local_date_time_to_utc_ms("2026-12-02", "10:00").unwrap();

        let mut input = sample_input("Hapus saya");
        input.due_type = DueType::Datetime;
        input.due_date = Some("2026-12-02".to_string());
        input.due_time = Some("16:00".to_string());
        input.reminder_type = ReminderType::Relative;
        input.reminder_offset_minutes = Some(30);

        let created = db.save_task(input, now).unwrap();
        assert_eq!(db.list_reminders_for_task(&created.id).unwrap().len(), 1);
        assert!(db.delete_task(&created.id, now + 1000).unwrap());
        assert!(!db.delete_task(&created.id, now + 2000).unwrap());
        assert!(db.list_reminders_for_task(&created.id).unwrap().is_empty());
    }
}
