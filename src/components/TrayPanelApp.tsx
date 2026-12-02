import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, onSettingsChanged, onTasksChanged } from "../api";
import { useTheme } from "../hooks/useTheme";
import type {
  AppSettings,
  DueType,
  ReminderPopupItem,
  ReminderType,
  TaskDto,
} from "../types";
import {
  computeReminderPreview,
  formatDueLabel,
  formatUtcToLocalTimeDot,
  getLocalTodayIso,
  getTaskBucket,
} from "../utils/dateFormat";
import {
  AlertIcon,
  BellIcon,
  BellPausedIcon,
  BrandCheckIcon,
  ClockIcon,
  ExternalIcon,
  TaskDoneIcon,
  TuneIcon,
} from "./Icons";

export function TrayPanelApp() {
  const [tasks, setTasks] = useState<TaskDto[]>([]);
  const [missedItems, setMissedItems] = useState<ReminderPopupItem[]>([]);
  const [settings, setSettings] = useState<AppSettings>({
    reminderMode: "popup",
    theme: "light",
    autostartEnabled: false,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [titleError, setTitleError] = useState<string | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [dueType, setDueType] = useState<DueType>("none");
  const [dueDate, setDueDate] = useState(getLocalTodayIso());
  const [dueTime, setDueTime] = useState("16:00");
  const [reminderType, setReminderType] = useState<ReminderType>("none");
  const [reminderOffset, setReminderOffset] = useState(30);
  const [customRemDate, setCustomRemDate] = useState(getLocalTodayIso());
  const [customRemTime, setCustomRemTime] = useState("15:30");

  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  useTheme(settings.theme);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const refreshData = useCallback(async (attempt = 0) => {
    try {
      const [taskList, missedList] = await Promise.all([
        api.listTasks(),
        api.listMissedReminders(),
      ]);
      setTasks(taskList);
      setMissedItems(missedList);
      setLoadError(null);
      setLoading(false);
    } catch (err) {
      const msg = typeof err === "string" ? err : "Gagal memuat tugas.";
      if (attempt < 4 && msg.includes("state not managed")) {
        window.setTimeout(() => {
          void refreshData(attempt + 1);
        }, 200);
        return;
      }
      setLoadError(msg);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshData();
    void api
      .getSettings()
      .then(setSettings)
      .catch(() => {});

    let unlistenTasks: (() => void) | undefined;
    let unlistenSettings: (() => void) | undefined;

    void onTasksChanged(() => {
      void refreshData();
    }).then((fn) => {
      unlistenTasks = fn;
    });
    void onSettingsChanged((s) => setSettings(s)).then((fn) => {
      unlistenSettings = fn;
    });

    const onFocus = () => {
      void refreshData();
      inputRef.current?.focus();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        void api.hideTrayPanel();
      }
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("keydown", onKeyDown);

    return () => {
      unlistenTasks?.();
      unlistenSettings?.();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [refreshData]);

  const preview = useMemo(
    () =>
      computeReminderPreview({
        dueType: optionsOpen ? dueType : "none",
        dueDate,
        dueTime,
        reminderType: optionsOpen ? reminderType : "none",
        reminderOffsetMinutes: reminderOffset,
        customReminderDate: customRemDate,
        customReminderTime: customRemTime,
      }),
    [
      optionsOpen,
      dueType,
      dueDate,
      dueTime,
      reminderType,
      reminderOffset,
      customRemDate,
      customRemTime,
    ],
  );

  const todayIso = getLocalTodayIso();
  const activeTodayTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.completedAtUtc === null && getTaskBucket(t, todayIso) === "today",
      ),
    [tasks, todayIso],
  );

  const overdueTasks = useMemo(
    () => activeTodayTasks.filter((t) => t.isOverdue),
    [activeTodayTasks],
  );
  const dueTodayTasks = useMemo(
    () => activeTodayTasks.filter((t) => !t.isOverdue),
    [activeTodayTasks],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setTitleError("Judul tugas wajib diisi.");
      inputRef.current?.focus();
      return;
    }
    setTitleError(null);
    if (optionsOpen && !preview.valid) return;

    const effectiveDueType: DueType = optionsOpen ? dueType : "none";
    const effectiveRemType: ReminderType = optionsOpen ? reminderType : "none";

    setSaving(true);
    try {
      await api.saveTask({
        id: null,
        title: trimmed,
        notes: "",
        priority: "normal",
        actionUrl: "",
        dueType: effectiveDueType,
        dueDate: effectiveDueType === "none" ? null : dueDate,
        dueTime: effectiveDueType === "datetime" ? dueTime : null,
        reminderType: effectiveRemType,
        reminderOffsetMinutes:
          effectiveRemType === "relative" ? reminderOffset : null,
        customReminderDate: effectiveRemType === "custom" ? customRemDate : null,
        customReminderTime: effectiveRemType === "custom" ? customRemTime : null,
        recurrenceRule: "none",
      });
      setTitle("");
      showToast(
        effectiveDueType === "none"
          ? "Disimpan ke Kotak masuk."
          : "Tugas ditambahkan.",
      );
      await refreshData();
      inputRef.current?.focus();
    } catch (err) {
      setTitleError(typeof err === "string" ? err : "Gagal menyimpan tugas.");
    } finally {
      setSaving(false);
    }
  };

  const handleComplete = async (task: TaskDto) => {
    try {
      await api.setTaskCompleted(task.id, true);
      showToast(`Selesai: ${task.title}`);
      await refreshData();
    } catch (err) {
      showToast(typeof err === "string" ? err : "Gagal menyelesaikan tugas.");
    }
  };

  const renderRow = (task: TaskDto) => (
    <div
      key={task.id}
      className="px-2.5 py-2 rounded-lg border vt-surface-lowest vt-border hover:bg-[var(--surface-low)] flex items-start gap-2.5 transition-colors"
    >
      <input
        type="checkbox"
        checked={false}
        onChange={() => void handleComplete(task)}
        aria-label={`Tandai selesai ${task.title}`}
        className="mt-0.5 w-4 h-4 rounded-sm vt-checkbox shrink-0"
      />
      <button
        type="button"
        onClick={() => void api.openTaskInMain(task.id)}
        className="flex-1 min-w-0 text-left flex flex-col gap-0.5 rounded"
      >
        <span className="text-[13px] font-semibold leading-5 vt-text break-words">
          {task.title}
        </span>
        <span className="flex flex-wrap items-center gap-2 text-[12px] leading-4 tabular-nums">
          <span
            style={
              task.isOverdue
                ? { color: "var(--on-error-container)", fontWeight: 600 }
                : { color: "var(--on-surface-variant)" }
            }
          >
            {formatDueLabel(task.dueType, task.dueDate, task.dueTime)}
          </span>
          {task.hasMissedReminder ? (
            <span
              className="inline-flex items-center gap-1 px-1.5 rounded text-[11px] font-semibold"
              style={{
                backgroundColor: "var(--warning-container)",
                color: "var(--on-warning-container)",
              }}
            >
              <BellPausedIcon size={12} />
              <span>Terlewat</span>
            </span>
          ) : task.nextReminderAtUtc ? (
            <span className="inline-flex items-center gap-0.5 vt-text-primary font-medium">
              <BellIcon size={12} />
              <span>{formatUtcToLocalTimeDot(task.nextReminderAtUtc)}</span>
            </span>
          ) : null}
        </span>
      </button>
    </div>
  );

  return (
    <div
      role="dialog"
      aria-label="Panel Tray VitoTodo"
      className="w-full h-screen flex flex-col overflow-hidden vt-surface-container border vt-border"
    >
      <header className="px-3 py-2.5 border-b vt-surface-low vt-border flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <span
            className="w-6 h-6 rounded flex items-center justify-center"
            style={{
              backgroundColor: "var(--primary)",
              color: "var(--on-primary)",
            }}
          >
            <BrandCheckIcon size={14} />
          </span>
          <h1 className="text-[14px] font-semibold leading-5 vt-text">
            VitoTodo
          </h1>
        </div>
        <kbd className="px-1.5 py-0.5 rounded text-[11px] font-mono-tabular border vt-surface-high vt-border vt-text-variant">
          Ctrl+Alt+T
        </kbd>
      </header>

      <section className="p-3 border-b vt-surface-lowest vt-border shrink-0">
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5">
            <label htmlFor="tray-task-input" className="sr-only">
              Tambah tugas
            </label>
            <input
              ref={inputRef}
              id="tray-task-input"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (titleError && e.target.value.trim()) setTitleError(null);
              }}
              placeholder="Tambah tugas..."
              aria-invalid={titleError ? "true" : "false"}
              className={`flex-1 rounded-md px-2.5 py-1.5 text-[13px] vt-input ${
                titleError ? "vt-input-error" : ""
              }`}
            />
            <button
              type="button"
              aria-expanded={optionsOpen}
              aria-label="Atur tenggat dan pengingat"
              onClick={() => setOptionsOpen((v) => !v)}
              className="w-8 h-8 rounded-md flex items-center justify-center vt-btn-secondary shrink-0"
              style={
                optionsOpen
                  ? {
                      borderColor: "var(--primary)",
                      color: "var(--primary)",
                    }
                  : undefined
              }
            >
              <TuneIcon size={16} />
            </button>
            <button
              type="submit"
              disabled={saving || (optionsOpen && !preview.valid)}
              className="px-3 h-8 rounded-md text-[12px] font-semibold vt-btn-primary shrink-0"
            >
              Tambah
            </button>
          </div>

          {titleError && (
            <p
              role="alert"
              className="text-[12px] font-medium vt-text-error flex items-center gap-1"
            >
              <AlertIcon size={14} />
              <span>{titleError}</span>
            </p>
          )}

          {!optionsOpen && (
            <p className="text-[11px] vt-text-variant">
              Tekan <kbd className="font-mono-tabular">Enter</kbd> untuk simpan cepat ke Kotak masuk
            </p>
          )}

          {optionsOpen && (
            <div className="pt-2 border-t vt-border flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold vt-text">Tenggat</span>
                  <select
                    value={dueType}
                    onChange={(e) => setDueType(e.target.value as DueType)}
                    className="rounded px-2 py-1 text-[12px] vt-input"
                  >
                    <option value="none">Tanpa tenggat</option>
                    <option value="date">Tanggal saja</option>
                    <option value="datetime">Tanggal dan jam</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold vt-text">
                    Ingatkan saya
                  </span>
                  <select
                    value={reminderType}
                    onChange={(e) =>
                      setReminderType(e.target.value as ReminderType)
                    }
                    className="rounded px-2 py-1 text-[12px] vt-input"
                  >
                    <option value="none">Tidak ada</option>
                    <option value="relative">Relatif tenggat</option>
                    <option value="custom">Tanggal dan jam</option>
                  </select>
                </label>
              </div>

              {dueType !== "none" && (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    aria-label="Tanggal tenggat"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="rounded px-2 py-1 text-[12px] tabular-nums vt-input"
                  />
                  {dueType === "datetime" && (
                    <input
                      type="time"
                      aria-label="Jam tenggat"
                      value={dueTime}
                      onChange={(e) => setDueTime(e.target.value)}
                      className="rounded px-2 py-1 text-[12px] tabular-nums vt-input"
                    />
                  )}
                </div>
              )}

              {reminderType === "relative" && (
                <select
                  aria-label="Waktu sebelum tenggat"
                  value={reminderOffset}
                  onChange={(e) => setReminderOffset(Number(e.target.value))}
                  className="rounded px-2 py-1 text-[12px] vt-input"
                >
                  <option value={0}>Tepat saat tenggat</option>
                  <option value={15}>15 menit sebelumnya</option>
                  <option value={30}>30 menit sebelumnya</option>
                  <option value={60}>1 jam sebelumnya</option>
                </select>
              )}

              {reminderType === "custom" && (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    aria-label="Tanggal pengingat"
                    value={customRemDate}
                    onChange={(e) => setCustomRemDate(e.target.value)}
                    className="rounded px-2 py-1 text-[12px] tabular-nums vt-input"
                  />
                  <input
                    type="time"
                    aria-label="Jam pengingat"
                    value={customRemTime}
                    onChange={(e) => setCustomRemTime(e.target.value)}
                    className="rounded px-2 py-1 text-[12px] tabular-nums vt-input"
                  />
                </div>
              )}

              <div
                role={preview.tone === "error" ? "alert" : "status"}
                className="px-2 py-1.5 rounded text-[11px] leading-4 flex items-start gap-1.5 tabular-nums"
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
                <BellIcon size={13} className="shrink-0 mt-0.5" />
                <span>{preview.text}</span>
              </div>
            </div>
          )}
        </form>
      </section>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="mx-3 mt-2 px-3 py-1.5 rounded border text-[12px] font-medium shrink-0"
          style={{
            backgroundColor: "var(--success-container)",
            color: "var(--on-success-container)",
            borderColor: "var(--success)",
          }}
        >
          {toast}
        </div>
      )}

      <main className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
        {loading ? (
          <div className="flex-1 flex items-center justify-center text-[13px] vt-text-variant">
            Memuat tugas...
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="rounded-md p-3 text-[12px] flex flex-col gap-2"
            style={{
              backgroundColor: "var(--error-container)",
              color: "var(--on-error-container)",
            }}
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void refreshData()}
              className="self-start px-2.5 py-1 rounded text-[12px] font-semibold vt-btn-secondary"
            >
              Coba lagi
            </button>
          </div>
        ) : activeTodayTasks.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-4 gap-2">
            <TaskDoneIcon size={28} className="vt-text-variant" />
            <p className="text-[14px] font-semibold vt-text">
              Belum ada tugas untuk hari ini
            </p>
            <p className="text-[12px] vt-text-variant">
              Ketik judul di kolom atas lalu tekan Enter untuk mencatat tugas baru.
            </p>
          </div>
        ) : (
          <>
            {overdueTasks.length > 0 && (
              <section className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold"
                    style={{
                      backgroundColor: "var(--error-container)",
                      color: "var(--on-error-container)",
                    }}
                  >
                    <ClockIcon size={12} />
                    <span>Terlambat</span>
                  </span>
                  <span
                    className="text-[12px] font-semibold tabular-nums"
                    style={{ color: "var(--on-error-container)" }}
                  >
                    {overdueTasks.length} tugas
                  </span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {overdueTasks.map(renderRow)}
                </div>
              </section>
            )}

            {dueTodayTasks.length > 0 && (
              <section className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[12px] font-semibold vt-text-variant">
                    Hari ini
                  </h2>
                  <span className="text-[12px] vt-text-variant tabular-nums">
                    {dueTodayTasks.length} tugas
                  </span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {dueTodayTasks.map(renderRow)}
                </div>
              </section>
            )}
          </>
        )}
      </main>

      <footer className="h-[44px] px-3 border-t vt-surface-low vt-border flex items-center justify-between shrink-0">
        {missedItems.length > 0 ? (
          <button
            type="button"
            onClick={() => void api.showMainWindow("missed")}
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[12px] font-semibold"
            style={{
              backgroundColor: "var(--warning-container)",
              color: "var(--on-warning-container)",
            }}
          >
            <BellPausedIcon size={13} />
            <span>{missedItems.length} terlewat</span>
          </button>
        ) : (
          <span className="text-[12px] vt-text-variant">Tidak ada terlewat</span>
        )}

        <button
          type="button"
          onClick={() => void api.showMainWindow("today")}
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[12px] font-semibold vt-text-primary hover:bg-[var(--surface-high)]"
        >
          <span>Buka jendela utama</span>
          <ExternalIcon size={14} />
        </button>
      </footer>
    </div>
  );
}
