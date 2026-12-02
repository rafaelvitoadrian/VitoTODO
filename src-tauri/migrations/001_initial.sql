-- 001_initial.sql: Core schema for VitoTodo tasks, reminders, and settings.
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at_utc INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  action_url TEXT NOT NULL DEFAULT '',
  due_type TEXT NOT NULL DEFAULT 'none' CHECK (due_type IN ('none', 'date', 'datetime')),
  due_date TEXT,
  due_time TEXT,
  due_at_utc INTEGER,
  reminder_type TEXT NOT NULL DEFAULT 'none' CHECK (reminder_type IN ('none', 'relative', 'custom')),
  reminder_offset_minutes INTEGER,
  completed_at_utc INTEGER,
  created_at_utc INTEGER NOT NULL,
  updated_at_utc INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('base', 'snooze')),
  trigger_at_utc INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN ('pending', 'fired', 'missed', 'snoozed', 'completed', 'cancelled', 'dismissed')
  ),
  fired_at_utc INTEGER,
  acknowledged_at_utc INTEGER,
  created_at_utc INTEGER NOT NULL,
  updated_at_utc INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_completed ON tasks(completed_at_utc);
CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_reminders_status_trigger ON reminders(status, trigger_at_utc);
CREATE INDEX IF NOT EXISTS idx_reminders_task_id ON reminders(task_id);
