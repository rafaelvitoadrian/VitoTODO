-- 002_recurrence.sql: Add daily and weekly recurrence support to tasks.
ALTER TABLE tasks
  ADD COLUMN recurrence_rule TEXT NOT NULL DEFAULT 'none'
  CHECK (recurrence_rule IN ('none', 'daily', 'weekly'));
