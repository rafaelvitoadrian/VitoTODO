import { useEffect, useMemo, useRef, useState } from "react";
import type {
  DueType,
  Priority,
  RecurrenceRule,
  ReminderType,
  SaveTaskInput,
  TaskDto,
} from "../types";
import {
  computeReminderPreview,
  formatUtcToLocalDateInput,
  formatUtcToLocalTimeInput,
  getLocalTodayIso,
  isValidActionUrl,
} from "../utils/dateFormat";
import { AlertIcon, BellIcon, CloseIcon, ExternalIcon } from "./Icons";

interface TaskEditorPanelProps {
  mode: "create" | "edit";
  task: TaskDto | null;
  saving: boolean;
  showRecurrence?: boolean;
  onSave: (input: SaveTaskInput) => Promise<void>;
  onDeleteRequest: (task: TaskDto) => void;
  onOpenActionUrl: (url: string) => void;
  onClose: () => void;
}

export function TaskEditorPanel({
  mode,
  task,
  saving,
  showRecurrence = false,
  onSave,
  onDeleteRequest,
  onOpenActionUrl,
  onClose,
}: TaskEditorPanelProps) {
  const titleInputRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [priority, setPriority] = useState<Priority>("normal");
  const [actionUrl, setActionUrl] = useState("");
  const [dueType, setDueType] = useState<DueType>("datetime");
  const [dueDate, setDueDate] = useState(getLocalTodayIso());
  const [dueTime, setDueTime] = useState("16:00");
  const [reminderType, setReminderType] = useState<ReminderType>("none");
  const [reminderOffset, setReminderOffset] = useState<number>(30);
  const [customRemDate, setCustomRemDate] = useState(getLocalTodayIso());
  const [customRemTime, setCustomRemTime] = useState("15:30");
  const [recurrenceRule, setRecurrenceRule] = useState<RecurrenceRule>("none");

  const [titleError, setTitleError] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    const today = getLocalTodayIso();
    setTitleError(null);
    setUrlError(null);
    setSubmitError(null);

    if (mode === "edit" && task) {
      setTitle(task.title);
      setNotes(task.notes);
      setPriority(task.priority);
      setActionUrl(task.actionUrl);
      setDueType(task.dueType);
      setDueDate(task.dueDate ?? today);
      setDueTime(task.dueTime ?? "16:00");
      setReminderType(task.reminderType);
      setReminderOffset(task.reminderOffsetMinutes ?? 30);
      setRecurrenceRule(task.recurrenceRule ?? "none");
      if (task.reminderType === "custom" && task.nextReminderAtUtc) {
        setCustomRemDate(formatUtcToLocalDateInput(task.nextReminderAtUtc));
        setCustomRemTime(formatUtcToLocalTimeInput(task.nextReminderAtUtc));
      } else {
        setCustomRemDate(task.dueDate ?? today);
        setCustomRemTime("15:30");
      }
    } else {
      setTitle("");
      setNotes("");
      setPriority("normal");
      setActionUrl("");
      setDueType("none");
      setDueDate(today);
      setDueTime("16:00");
      setReminderType("none");
      setReminderOffset(30);
      setCustomRemDate(today);
      setCustomRemTime("15:30");
      setRecurrenceRule("none");
      titleInputRef.current?.focus();
    }
  }, [mode, task]);

  const preview = useMemo(
    () =>
      computeReminderPreview({
        dueType,
        dueDate,
        dueTime,
        reminderType,
        reminderOffsetMinutes: reminderOffset,
        customReminderDate: customRemDate,
        customReminderTime: customRemTime,
      }),
    [
      dueType,
      dueDate,
      dueTime,
      reminderType,
      reminderOffset,
      customRemDate,
      customRemTime,
    ],
  );

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSubmitError(null);

    if (!title.trim()) {
      setTitleError("Judul tugas wajib diisi.");
      titleInputRef.current?.focus();
      return;
    }
    setTitleError(null);

    if (!isValidActionUrl(actionUrl)) {
      setUrlError(
        "Format tautan harus diawali mailto:, https://, http://, atau ms-outlook:.",
      );
      return;
    }
    setUrlError(null);

    if (!preview.valid) {
      return;
    }

    const input: SaveTaskInput = {
      id: mode === "edit" && task ? task.id : null,
      title: title.trim(),
      notes: notes.trim(),
      priority,
      actionUrl: actionUrl.trim(),
      dueType,
      dueDate: dueType === "none" ? null : dueDate,
      dueTime: dueType === "datetime" ? dueTime : null,
      reminderType,
      reminderOffsetMinutes:
        reminderType === "relative" ? reminderOffset : null,
      customReminderDate: reminderType === "custom" ? customRemDate : null,
      customReminderTime: reminderType === "custom" ? customRemTime : null,
      recurrenceRule: showRecurrence ? recurrenceRule : "none",
    };

    try {
      await onSave(input);
    } catch (err) {
      setSubmitError(typeof err === "string" ? err : "Gagal menyimpan tugas.");
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "Enter") {
        e.preventDefault();
        void handleSubmit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const canOpenUrl = actionUrl.trim().length > 0 && isValidActionUrl(actionUrl);

  return (
    <aside
      aria-label={mode === "edit" ? "Edit tugas" : "Tugas baru"}
      className="h-full overflow-y-auto border-l p-5 vt-surface-low vt-border flex flex-col gap-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[18px] font-bold leading-6 vt-text">
          {mode === "edit" ? "Edit tugas" : "Tugas baru"}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup panel tugas"
          className="w-8 h-8 rounded-md flex items-center justify-center vt-text-variant hover:bg-[var(--surface-high)]"
        >
          <CloseIcon size={18} />
        </button>
      </div>

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-1">
          <label
            htmlFor="editor-title"
            className="text-[12px] font-semibold leading-4 vt-text"
          >
            Judul tugas <span className="vt-text-error">*</span>
          </label>
          <input
            ref={titleInputRef}
            id="editor-title"
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (titleError && e.target.value.trim()) setTitleError(null);
            }}
            placeholder="Tulis judul tugas..."
            aria-invalid={titleError ? "true" : "false"}
            aria-describedby={titleError ? "editor-title-err" : undefined}
            className={`w-full rounded-md px-3 py-2 text-[14px] vt-input ${
              titleError ? "vt-input-error" : ""
            }`}
          />
          {titleError && (
            <p
              id="editor-title-err"
              role="alert"
              className="text-[12px] font-medium vt-text-error flex items-center gap-1"
            >
              <AlertIcon size={14} />
              <span>{titleError}</span>
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor="editor-notes"
            className="text-[12px] font-semibold leading-4 vt-text"
          >
            Catatan (opsional)
          </label>
          <textarea
            id="editor-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Tambahkan rincian singkat..."
            className="w-full rounded-md px-3 py-2 text-[13px] vt-input resize-y"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label
              htmlFor="editor-priority"
              className="text-[12px] font-semibold leading-4 vt-text"
            >
              Prioritas
            </label>
            <select
              id="editor-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as Priority)}
              className="w-full rounded-md px-3 py-2 text-[13px] vt-input"
            >
              <option value="low">Rendah</option>
              <option value="normal">Normal</option>
              <option value="high">Tinggi</option>
            </select>
          </div>

          {showRecurrence && (
            <div className="flex flex-col gap-1">
              <label
                htmlFor="editor-recurrence"
                className="text-[12px] font-semibold leading-4 vt-text"
              >
                Pengulangan
              </label>
              <select
                id="editor-recurrence"
                value={recurrenceRule}
                onChange={(e) =>
                  setRecurrenceRule(e.target.value as RecurrenceRule)
                }
                disabled={dueType === "none"}
                className="w-full rounded-md px-3 py-2 text-[13px] vt-input disabled:opacity-60"
              >
                <option value="none">Tidak berulang</option>
                <option value="daily">Harian</option>
                <option value="weekly">Mingguan</option>
              </select>
            </div>
          )}
        </div>

        <div className="rounded-lg border p-3 vt-surface-lowest vt-border flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="editor-action-url"
              className="text-[13px] font-semibold vt-text"
            >
              Tautan aksi cepat (opsional)
            </label>
            {canOpenUrl && (
              <button
                type="button"
                onClick={() => onOpenActionUrl(actionUrl.trim())}
                className="inline-flex items-center gap-1 text-[12px] font-semibold vt-text-primary hover:underline"
              >
                <span>Buka</span>
                <ExternalIcon size={13} />
              </button>
            )}
          </div>
          <input
            id="editor-action-url"
            type="text"
            value={actionUrl}
            onChange={(e) => {
              setActionUrl(e.target.value);
              if (urlError && isValidActionUrl(e.target.value)) {
                setUrlError(null);
              }
            }}
            placeholder="mailto:nama@domain.com atau https://..."
            aria-invalid={urlError ? "true" : "false"}
            className={`w-full rounded-md px-2.5 py-1.5 text-[12px] font-mono-tabular vt-input ${
              urlError ? "vt-input-error" : ""
            }`}
          />
          {urlError && (
            <p role="alert" className="text-[12px] font-medium vt-text-error">
              {urlError}
            </p>
          )}
        </div>

        <div className="rounded-lg border p-3 vt-surface-lowest vt-border flex flex-col gap-2.5">
          <label
            htmlFor="editor-due-type"
            className="text-[13px] font-semibold vt-text"
          >
            Tenggat
          </label>
          <select
            id="editor-due-type"
            value={dueType}
            onChange={(e) => {
              const next = e.target.value as DueType;
              setDueType(next);
              if (next === "none") {
                setRecurrenceRule("none");
              }
            }}
            className="w-full rounded-md px-2.5 py-1.5 text-[13px] vt-input"
          >
            <option value="none">Tanpa tenggat</option>
            <option value="date">Tanggal saja</option>
            <option value="datetime">Tanggal dan jam</option>
          </select>

          {dueType !== "none" && (
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="editor-due-date"
                  className="text-[12px] font-medium vt-text-variant"
                >
                  Tanggal
                </label>
                <input
                  id="editor-due-date"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-md px-2.5 py-1.5 text-[13px] tabular-nums vt-input"
                />
              </div>

              {dueType === "datetime" && (
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="editor-due-time"
                    className="text-[12px] font-medium vt-text-variant"
                  >
                    Jam
                  </label>
                  <input
                    id="editor-due-time"
                    type="time"
                    value={dueTime}
                    onChange={(e) => setDueTime(e.target.value)}
                    className="w-full rounded-md px-2.5 py-1.5 text-[13px] tabular-nums vt-input"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="rounded-lg border p-3 vt-surface-lowest vt-border flex flex-col gap-2.5">
          <label
            htmlFor="editor-rem-type"
            className="text-[13px] font-semibold vt-text"
          >
            Ingatkan saya
          </label>
          <select
            id="editor-rem-type"
            value={reminderType}
            onChange={(e) => setReminderType(e.target.value as ReminderType)}
            className="w-full rounded-md px-2.5 py-1.5 text-[13px] vt-input"
          >
            <option value="none">Tidak ada pengingat</option>
            <option value="relative">Relatif terhadap tenggat</option>
            <option value="custom">Tanggal dan jam tertentu</option>
          </select>

          {reminderType === "relative" && (
            <div className="flex flex-col gap-1">
              <label
                htmlFor="editor-rem-offset"
                className="text-[12px] font-medium vt-text-variant"
              >
                Waktu sebelum tenggat
              </label>
              <select
                id="editor-rem-offset"
                value={reminderOffset}
                onChange={(e) => setReminderOffset(Number(e.target.value))}
                className="w-full rounded-md px-2.5 py-1.5 text-[13px] vt-input"
              >
                <option value={0}>Tepat saat tenggat</option>
                <option value={5}>5 menit sebelumnya</option>
                <option value={15}>15 menit sebelumnya</option>
                <option value={30}>30 menit sebelumnya</option>
                <option value={60}>1 jam sebelumnya</option>
                <option value={120}>2 jam sebelumnya</option>
              </select>
            </div>
          )}

          {reminderType === "custom" && (
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="editor-rem-date"
                  className="text-[12px] font-medium vt-text-variant"
                >
                  Tanggal
                </label>
                <input
                  id="editor-rem-date"
                  type="date"
                  value={customRemDate}
                  onChange={(e) => setCustomRemDate(e.target.value)}
                  className="w-full rounded-md px-2.5 py-1.5 text-[13px] tabular-nums vt-input"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="editor-rem-time"
                  className="text-[12px] font-medium vt-text-variant"
                >
                  Jam
                </label>
                <input
                  id="editor-rem-time"
                  type="time"
                  value={customRemTime}
                  onChange={(e) => setCustomRemTime(e.target.value)}
                  className="w-full rounded-md px-2.5 py-1.5 text-[13px] tabular-nums vt-input"
                />
              </div>
            </div>
          )}

          <div
            role={preview.tone === "error" ? "alert" : "status"}
            className="rounded-md px-2.5 py-2 text-[12px] leading-4 flex items-start gap-2 tabular-nums"
            style={
              preview.tone === "error"
                ? {
                    backgroundColor: "var(--error-container)",
                    color: "var(--on-error-container)",
                  }
                : preview.tone === "active"
                  ? {
                      backgroundColor: "var(--secondary-container)",
                      color: "var(--on-secondary-container)",
                    }
                  : {
                      backgroundColor: "var(--surface-container)",
                      color: "var(--on-surface-variant)",
                    }
            }
          >
            {preview.tone === "error" ? (
              <AlertIcon size={15} className="shrink-0 mt-0.5" />
            ) : (
              <BellIcon size={15} className="shrink-0 mt-0.5" />
            )}
            <span>{preview.text}</span>
          </div>
        </div>

        {submitError && (
          <p
            role="alert"
            className="rounded-md px-3 py-2 text-[12px] font-medium"
            style={{
              backgroundColor: "var(--error-container)",
              color: "var(--on-error-container)",
            }}
          >
            {submitError}
          </p>
        )}

        <div className="flex items-center justify-between gap-2 pt-2">
          <div>
            {mode === "edit" && task && (
              <button
                type="button"
                onClick={() => onDeleteRequest(task)}
                className="px-3 py-2 rounded-md text-[13px] font-semibold vt-text-error hover:bg-[var(--error-container)] hover:text-[var(--on-error-container)]"
              >
                Hapus
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-md text-[13px] font-semibold vt-btn-secondary"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || !preview.valid}
              className="px-4 py-2 rounded-md text-[13px] font-semibold vt-btn-primary"
            >
              {saving ? "Menyimpan..." : "Simpan tugas"}
            </button>
          </div>
        </div>
      </form>
    </aside>
  );
}
