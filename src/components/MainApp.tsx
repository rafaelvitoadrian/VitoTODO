import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  onOpenTask,
  onSettingsChanged,
  onTasksChanged,
} from "../api";
import { useTheme } from "../hooks/useTheme";
import type {
  AppSettings,
  NavView,
  ReminderPopupItem,
  SaveTaskInput,
  ShortcutStatus,
  TaskDto,
} from "../types";
import {
  formatDueLabel,
  formatHeaderDateId,
  formatPriorityId,
  formatUtcToLocalTimeDot,
  getLocalTodayIso,
  getTaskBucket,
} from "../utils/dateFormat";
import { DeleteConfirmModal } from "./DeleteConfirmModal";
import {
  AlertIcon,
  BellIcon,
  BellPausedIcon,
  BrandCheckIcon,
  CalendarIcon,
  ClockIcon,
  CloseIcon,
  InboxIcon,
  MenuIcon,
  PlusIcon,
  RepeatIcon,
  SearchIcon,
  SettingsIcon,
  TaskDoneIcon,
  TodayIcon,
  TrayDockIcon,
} from "./Icons";
import { SettingsView } from "./SettingsView";
import { TaskEditorPanel } from "./TaskEditorPanel";

const DEFAULT_SETTINGS: AppSettings = {
  reminderMode: "popup",
  theme: "light",
  autostartEnabled: false,
};

interface MainAppProps {
  showRecurrence?: boolean;
}

export function MainApp({ showRecurrence = false }: MainAppProps) {
  const [tasks, setTasks] = useState<TaskDto[]>([]);
  const [missedItems, setMissedItems] = useState<ReminderPopupItem[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [shortcutStatus, setShortcutStatus] = useState<ShortcutStatus | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [currentNav, setCurrentNav] = useState<NavView>("today");
  const [searchQuery, setSearchQuery] = useState("");
  const [quickAddTitle, setQuickAddTitle] = useState("");

  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<"create" | "edit">("create");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [savingTask, setSavingTask] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<TaskDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [toast, setToast] = useState<{ text: string; tone: "ok" | "err" } | null>(
    null,
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const quickAddRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  useTheme(settings.theme);

  const showToast = useCallback((text: string, tone: "ok" | "err" = "ok") => {
    setToast({ text, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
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
      const msg =
        typeof err === "string"
          ? err
          : "Gagal memuat daftar tugas dari penyimpanan lokal.";
      // Retry briefly if webview booted slightly ahead of Tauri setup state registration.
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
    void api
      .getShortcutStatus()
      .then(setShortcutStatus)
      .catch(() => {});

    let unlistenTasks: (() => void) | undefined;
    let unlistenOpen: (() => void) | undefined;
    let unlistenSettings: (() => void) | undefined;

    void onTasksChanged(() => {
      void refreshData();
    }).then((fn) => {
      unlistenTasks = fn;
    });

    void onSettingsChanged((s) => setSettings(s)).then((fn) => {
      unlistenSettings = fn;
    });

    void onOpenTask(({ nav, taskId }) => {
      if (
        nav === "today" ||
        nav === "upcoming" ||
        nav === "inbox" ||
        nav === "completed" ||
        nav === "missed" ||
        nav === "settings"
      ) {
        setCurrentNav(nav);
      }
      if (taskId) {
        setSelectedTaskId(taskId);
        setEditorMode("edit");
        setEditorOpen(true);
      }
      void refreshData();
    }).then((fn) => {
      unlistenOpen = fn;
    });

    return () => {
      unlistenTasks?.();
      unlistenOpen?.();
      unlistenSettings?.();
    };
  }, [refreshData]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setSelectedTaskId(null);
        setEditorMode("create");
        setEditorOpen(true);
      } else if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape") {
        if (mobileNavOpen) setMobileNavOpen(false);
        else if (editorOpen && !deleteTarget) setEditorOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editorOpen, deleteTarget, mobileNavOpen]);

  const todayIso = getLocalTodayIso();

  const counts = useMemo(() => {
    let today = 0;
    let upcoming = 0;
    let inbox = 0;
    let completed = 0;

    for (const t of tasks) {
      if (t.completedAtUtc !== null) {
        completed += 1;
        continue;
      }
      const bucket = getTaskBucket(t, todayIso);
      if (bucket === "today") today += 1;
      else if (bucket === "upcoming") upcoming += 1;
      else inbox += 1;
    }

    return {
      today,
      upcoming,
      inbox,
      completed,
      missed: missedItems.length,
    };
  }, [tasks, missedItems, todayIso]);

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) ?? null,
    [tasks, selectedTaskId],
  );

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (q) {
        const inTitle = t.title.toLowerCase().includes(q);
        const inNotes = t.notes.toLowerCase().includes(q);
        if (!inTitle && !inNotes) return false;
      }
      if (currentNav === "completed") return t.completedAtUtc !== null;
      if (t.completedAtUtc !== null) return false;
      if (currentNav === "missed") return t.hasMissedReminder;
      const bucket = getTaskBucket(t, todayIso);
      if (currentNav === "today") return bucket === "today";
      if (currentNav === "upcoming") return bucket === "upcoming";
      if (currentNav === "inbox") return bucket === "inbox";
      return true;
    });
  }, [tasks, searchQuery, currentNav, todayIso]);

  const overdueTasks = useMemo(
    () => (currentNav === "today" ? filteredTasks.filter((t) => t.isOverdue) : []),
    [currentNav, filteredTasks],
  );

  const primaryTasks = useMemo(
    () =>
      currentNav === "today"
        ? filteredTasks.filter((t) => !t.isOverdue)
        : filteredTasks,
    [currentNav, filteredTasks],
  );

  const handleSaveTask = async (input: SaveTaskInput) => {
    setSavingTask(true);
    try {
      const saved = await api.saveTask(input);
      setSelectedTaskId(saved.id);
      setEditorMode("edit");
      showToast(
        input.id ? "Perubahan tugas disimpan." : "Tugas baru ditambahkan.",
      );
      await refreshData();
    } finally {
      setSavingTask(false);
    }
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickAddTitle.trim();
    if (!title) {
      quickAddRef.current?.focus();
      return;
    }
    try {
      await api.saveTask({
        id: null,
        title,
        notes: "",
        priority: "normal",
        actionUrl: "",
        dueType: "none",
        dueDate: null,
        dueTime: null,
        reminderType: "none",
        reminderOffsetMinutes: null,
        customReminderDate: null,
        customReminderTime: null,
        recurrenceRule: "none",
      });
      setQuickAddTitle("");
      showToast("Disimpan ke Kotak masuk.");
      await refreshData();
    } catch (err) {
      showToast(
        typeof err === "string" ? err : "Gagal menambahkan tugas.",
        "err",
      );
    }
  };

  const handleToggleCompleted = async (task: TaskDto) => {
    const nextDone = task.completedAtUtc === null;
    try {
      await api.setTaskCompleted(task.id, nextDone);
      showToast(
        nextDone
          ? `Selesai: ${task.title}`
          : `Dikembalikan ke daftar aktif: ${task.title}`,
      );
      await refreshData();
    } catch (err) {
      showToast(
        typeof err === "string" ? err : "Gagal mengubah status tugas.",
        "err",
      );
    }
  };

  const handleConfirmDelete = async (taskId: string) => {
    setDeleting(true);
    try {
      await api.deleteTask(taskId);
      setDeleteTarget(null);
      if (selectedTaskId === taskId) {
        setSelectedTaskId(null);
        setEditorOpen(false);
      }
      showToast("Tugas dihapus.");
      await refreshData();
    } catch (err) {
      showToast(
        typeof err === "string" ? err : "Gagal menghapus tugas.",
        "err",
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleSnoozeMissedItem = async (reminderId: string, title: string) => {
    try {
      await api.snoozeReminder(reminderId, 10);
      showToast(`Pengingat ditunda 10 menit: ${title}`);
      await refreshData();
    } catch (err) {
      showToast(
        typeof err === "string" ? err : "Gagal menunda pengingat.",
        "err",
      );
    }
  };

  const handleUpdateSettings = async (next: AppSettings) => {
    setSavingSettings(true);
    try {
      const saved = await api.updateSettings(next);
      setSettings(saved);
      showToast("Pengaturan disimpan.");
    } catch (err) {
      showToast(
        typeof err === "string" ? err : "Gagal menyimpan pengaturan.",
        "err",
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTestReminder = async (delaySeconds: number) => {
    try {
      const msg = await api.testReminder(delaySeconds);
      showToast(msg);
    } catch (err) {
      showToast(
        typeof err === "string"
          ? err
          : "Toast Windows gagal; pop-up VitoTodo ditampilkan sebagai cadangan.",
        "err",
      );
    }
  };

  const handleOpenActionUrl = (url: string) => {
    void api.openActionUrl(url).catch((err) => {
      showToast(
        typeof err === "string" ? err : "Gagal membuka tautan.",
        "err",
      );
    });
  };

  const viewHeader: Record<NavView, [string, string]> = {
    today: ["Hari ini", formatHeaderDateId()],
    upcoming: ["Mendatang", "Jadwal mulai besok dan seterusnya"],
    inbox: ["Kotak masuk", "Tugas tanpa tenggat"],
    completed: ["Selesai", "Riwayat tugas yang telah diselesaikan"],
    missed: [
      "Pengingat terlewat",
      "Pengingat aktif yang jatuh tempo saat perangkat tidur atau aplikasi sempat keluar",
    ],
    settings: ["Pengaturan", "Startup Windows, pintasan tray, dan mode pengingat"],
  };

  const [headerTitle, headerSubtitle] = viewHeader[currentNav];

  const renderTaskRow = (task: TaskDto) => {
    const isSelected = editorOpen && editorMode === "edit" && selectedTaskId === task.id;
    const isDone = task.completedAtUtc !== null;
    const missedForTask = missedItems.find((m) => m.taskId === task.id);

    return (
      <div
        key={task.id}
        className={`rounded-lg border px-3 py-2.5 flex items-center gap-3 transition-colors ${
          isSelected
            ? "vt-surface-lowest border-[var(--primary)] ring-1 ring-[var(--primary)]"
            : "vt-surface-lowest vt-border hover:bg-[var(--surface-low)]"
        }`}
      >
        <input
          type="checkbox"
          checked={isDone}
          onChange={() => void handleToggleCompleted(task)}
          aria-label={`Tandai selesai ${task.title}`}
          className="w-4 h-4 rounded-sm vt-checkbox shrink-0"
        />

        <button
          type="button"
          onClick={() => {
            setSelectedTaskId(task.id);
            setEditorMode("edit");
            setEditorOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key.toLowerCase() === "x") {
              e.preventDefault();
              void handleToggleCompleted(task);
            }
          }}
          className="flex-1 min-w-0 text-left flex flex-col gap-1 py-0.5 rounded"
        >
          <span
            className={`text-[14px] font-semibold leading-5 break-words ${
              isDone ? "line-through vt-text-variant" : "vt-text"
            }`}
          >
            {task.title}
          </span>

          <span className="flex flex-wrap items-center gap-2.5 text-[12px] leading-4 tabular-nums">
            <span
              className="inline-flex items-center gap-1"
              style={
                task.isOverdue && !isDone
                  ? { color: "var(--on-error-container)", fontWeight: 600 }
                  : { color: "var(--on-surface-variant)" }
              }
            >
              <CalendarIcon size={13} />
              <span>{formatDueLabel(task.dueType, task.dueDate, task.dueTime)}</span>
            </span>

            {task.nextReminderAtUtc && !isDone && (
              <span className="inline-flex items-center gap-1 vt-text-primary font-medium">
                <BellIcon size={13} />
                <span>{formatUtcToLocalTimeDot(task.nextReminderAtUtc)}</span>
              </span>
            )}

            {task.recurrenceRule && task.recurrenceRule !== "none" && (
              <span className="inline-flex items-center gap-1 vt-text-variant">
                <RepeatIcon size={13} />
                <span>
                  {task.recurrenceRule === "daily" ? "Harian" : "Mingguan"}
                </span>
              </span>
            )}

            {task.priority === "high" && !isDone && (
              <span
                className="px-1.5 py-0.5 rounded text-[11px] font-semibold"
                style={{
                  backgroundColor: "var(--secondary-container)",
                  color: "var(--on-secondary-container)",
                }}
              >
                {formatPriorityId(task.priority)}
              </span>
            )}

            {task.hasMissedReminder && !isDone && (
              <span
                className="px-1.5 py-0.5 rounded text-[11px] font-semibold"
                style={{
                  backgroundColor: "var(--warning-container)",
                  color: "var(--on-warning-container)",
                }}
              >
                Pengingat terlewat
              </span>
            )}
          </span>
        </button>

        {currentNav === "missed" && missedForTask && !isDone && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                void handleSnoozeMissedItem(missedForTask.reminderId, task.title)
              }
              className="px-2.5 py-1.5 rounded-md text-[12px] font-semibold vt-btn-secondary"
            >
              Tunda 10 menit
            </button>
          </div>
        )}
      </div>
    );
  };

  const navItems: {
    id: NavView;
    label: string;
    count: number;
    icon: React.ReactNode;
  }[] = [
    { id: "today", label: "Hari ini", count: counts.today, icon: <TodayIcon size={17} /> },
    {
      id: "upcoming",
      label: "Mendatang",
      count: counts.upcoming,
      icon: <CalendarIcon size={17} />,
    },
    { id: "inbox", label: "Kotak masuk", count: counts.inbox, icon: <InboxIcon size={17} /> },
    {
      id: "completed",
      label: "Selesai",
      count: counts.completed,
      icon: <TaskDoneIcon size={17} />,
    },
  ];

  const sidebarContent = (
    <div className="h-full flex flex-col justify-between gap-4 p-4 vt-surface-low">
      <div className="flex flex-col gap-5">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2.5">
            <span
              className="w-8 h-8 rounded-md flex items-center justify-center shrink-0"
              style={{
                backgroundColor: "var(--primary)",
                color: "var(--on-primary)",
              }}
            >
              <BrandCheckIcon size={18} />
            </span>
            <div className="flex flex-col">
              <span className="text-[15px] font-semibold leading-5 vt-text">
                VitoTodo
              </span>
              <span className="text-[12px] leading-4 vt-text-variant">
                Utilitas desktop
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Tutup menu navigasi"
            className="lg:hidden w-8 h-8 rounded-md flex items-center justify-center vt-text-variant hover:bg-[var(--surface-high)]"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <nav aria-label="Daftar tugas utama" className="flex flex-col gap-1">
          {navItems.map((item) => {
            const active = currentNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  setCurrentNav(item.id);
                  setMobileNavOpen(false);
                }}
                className="flex items-center justify-between px-3 py-2 rounded-md text-left text-[13px] font-semibold transition-colors"
                style={
                  active
                    ? {
                        backgroundColor: "var(--primary)",
                        color: "var(--on-primary)",
                      }
                    : {
                        color: "var(--on-surface)",
                      }
                }
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                <span
                  className="px-2 py-0.5 rounded-full text-[12px] font-semibold tabular-nums"
                  style={
                    active
                      ? {
                          backgroundColor: "var(--surface-lowest)",
                          color: "var(--primary)",
                        }
                      : {
                          backgroundColor: "var(--surface-highest)",
                          color: "var(--on-surface)",
                        }
                  }
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="pt-3 border-t vt-border flex flex-col gap-1">
          <button
            type="button"
            aria-current={currentNav === "missed" ? "page" : undefined}
            onClick={() => {
              setCurrentNav("missed");
              setMobileNavOpen(false);
            }}
            className="flex items-center justify-between px-3 py-2 rounded-md text-left text-[13px] font-semibold transition-colors"
            style={
              currentNav === "missed"
                ? {
                    backgroundColor: "var(--warning)",
                    color: "var(--on-warning)",
                  }
                : counts.missed > 0
                  ? {
                      backgroundColor: "var(--warning-container)",
                      color: "var(--on-warning-container)",
                    }
                  : {
                      color: "var(--on-surface)",
                    }
            }
          >
            <span className="flex items-center gap-2.5">
              <BellPausedIcon size={17} />
              <span>Pengingat terlewat</span>
            </span>
            <span
              className="px-2 py-0.5 rounded-full text-[12px] font-semibold tabular-nums"
              style={{
                backgroundColor: "var(--surface-lowest)",
                color: "var(--on-surface)",
              }}
            >
              {counts.missed}
            </span>
          </button>
        </div>
      </div>

      <div className="pt-3 border-t vt-border flex flex-col gap-1.5">
        <button
          type="button"
          aria-current={currentNav === "settings" ? "page" : undefined}
          onClick={() => {
            setCurrentNav("settings");
            setEditorOpen(false);
            setMobileNavOpen(false);
          }}
          className="flex items-center gap-2.5 px-3 py-2 rounded-md text-left text-[13px] font-semibold transition-colors"
          style={
            currentNav === "settings"
              ? {
                  backgroundColor: "var(--primary)",
                  color: "var(--on-primary)",
                }
              : {
                  color: "var(--on-surface)",
                }
          }
        >
          <SettingsIcon size={17} />
          <span>Pengaturan</span>
        </button>

        <button
          type="button"
          onClick={() => void api.toggleTrayPanel()}
          className="flex items-center justify-between px-3 py-2 rounded-md text-left text-[12px] font-semibold vt-btn-secondary"
        >
          <span className="flex items-center gap-2 vt-text-primary">
            <TrayDockIcon size={16} />
            <span>Panel tray</span>
          </span>
          <kbd className="text-[11px] font-mono-tabular vt-text-variant">
            Ctrl+Alt+T
          </kbd>
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-screen w-full flex overflow-hidden vt-surface">
      <aside className="hidden lg:block w-[248px] shrink-0 border-r vt-border">
        {sidebarContent}
      </aside>

      {mobileNavOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/40 flex"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileNavOpen(false);
          }}
        >
          <aside className="w-[260px] h-full border-r vt-border">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <header className="px-6 py-4 border-b vt-surface-low vt-border flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden w-9 h-9 rounded-md flex items-center justify-center vt-btn-secondary"
            >
              <MenuIcon size={18} />
            </button>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 min-w-0">
              <h1 className="text-[24px] font-bold leading-8 tracking-tight vt-text">
                {headerTitle}
              </h1>
              <span className="text-[13px] vt-text-variant">
                {headerSubtitle}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-1 max-w-md justify-end">
            {currentNav !== "settings" && (
              <div className="relative flex-1 max-w-xs">
                <label htmlFor="main-search" className="sr-only">
                  Cari tugas
                </label>
                <span className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none vt-text-variant">
                  <SearchIcon size={16} />
                </span>
                <input
                  ref={searchInputRef}
                  id="main-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari tugas (Ctrl+F)..."
                  className="w-full rounded-md pl-9 pr-3 py-1.5 text-[13px] vt-input"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setSelectedTaskId(null);
                setEditorMode("create");
                setEditorOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-[13px] font-semibold shrink-0 vt-btn-primary"
            >
              <PlusIcon size={16} />
              <span>Tambah tugas</span>
            </button>
          </div>
        </header>

        <div className="flex-1 min-h-0 flex overflow-hidden">
          <main className="flex-1 min-w-0 overflow-y-auto p-6 flex flex-col gap-5">
            {toast && (
              <div
                role="status"
                aria-live="polite"
                className="px-4 py-2.5 rounded-lg border flex items-center justify-between gap-3 text-[13px]"
                style={
                  toast.tone === "err"
                    ? {
                        backgroundColor: "var(--error-container)",
                        color: "var(--on-error-container)",
                        borderColor: "var(--error)",
                      }
                    : {
                        backgroundColor: "var(--success-container)",
                        color: "var(--on-success-container)",
                        borderColor: "var(--success)",
                      }
                }
              >
                <span>{toast.text}</span>
                <button
                  type="button"
                  onClick={() => setToast(null)}
                  aria-label="Tutup pemberitahuan"
                  className="p-1 rounded hover:opacity-75"
                >
                  <CloseIcon size={15} />
                </button>
              </div>
            )}

            {currentNav === "settings" ? (
              <SettingsView
                settings={settings}
                shortcutStatus={shortcutStatus}
                saving={savingSettings}
                onUpdateSettings={handleUpdateSettings}
                onTestReminder={handleTestReminder}
              />
            ) : (
              <>
                {currentNav !== "completed" && currentNav !== "missed" && (
                  <form
                    onSubmit={handleQuickAdd}
                    className="flex items-center gap-2 p-2 rounded-lg border vt-surface-lowest vt-border"
                  >
                    <label htmlFor="quick-add-input" className="sr-only">
                      Tambah cepat ke Kotak masuk
                    </label>
                    <span className="pl-1.5 vt-text-primary">
                      <PlusIcon size={18} />
                    </span>
                    <input
                      ref={quickAddRef}
                      id="quick-add-input"
                      type="text"
                      value={quickAddTitle}
                      onChange={(e) => setQuickAddTitle(e.target.value)}
                      placeholder="Tambah cepat tugas ke Kotak masuk, lalu tekan Enter..."
                      className="flex-1 bg-transparent border-0 text-[14px] vt-text placeholder:text-[var(--muted-text)] focus:outline-none px-1 py-1"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-md text-[12px] font-semibold vt-btn-secondary"
                    >
                      Simpan cepat
                    </button>
                  </form>
                )}

                {loading ? (
                  <div
                    role="status"
                    className="rounded-lg border p-8 text-center vt-surface-low vt-border flex flex-col items-center gap-2"
                  >
                    <ClockIcon size={24} className="vt-text-variant" />
                    <p className="text-[14px] font-semibold vt-text">
                      Memuat daftar tugas...
                    </p>
                  </div>
                ) : loadError ? (
                  <div
                    role="alert"
                    className="rounded-lg border p-6 flex flex-col items-start gap-3"
                    style={{
                      backgroundColor: "var(--error-container)",
                      color: "var(--on-error-container)",
                      borderColor: "var(--error)",
                    }}
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      <AlertIcon size={18} />
                      <span>Gagal memuat data</span>
                    </div>
                    <p className="text-[13px]">{loadError}</p>
                    <button
                      type="button"
                      onClick={() => void refreshData()}
                      className="px-3.5 py-1.5 rounded-md text-[13px] font-semibold vt-btn-secondary"
                    >
                      Coba lagi
                    </button>
                  </div>
                ) : filteredTasks.length === 0 ? (
                  <div className="rounded-lg border p-8 text-center vt-surface-low vt-border flex flex-col items-center gap-3">
                    <span className="vt-text-variant">
                      {currentNav === "completed" ? (
                        <TaskDoneIcon size={32} />
                      ) : currentNav === "missed" ? (
                        <BellPausedIcon size={32} />
                      ) : (
                        <InboxIcon size={32} />
                      )}
                    </span>
                    <div className="flex flex-col gap-1 max-w-md">
                      <h2 className="text-[15px] font-semibold vt-text">
                        {searchQuery.trim()
                          ? "Tidak ada tugas yang cocok dengan pencarian"
                          : `Belum ada tugas di ${headerTitle}`}
                      </h2>
                      <p className="text-[13px] vt-text-variant">
                        {searchQuery.trim()
                          ? "Ubah kata kunci pencarian atau hapus filter untuk melihat daftar tugas."
                          : currentNav === "missed"
                            ? "Semua pengingat terjadwal masih tepat waktu atau sudah ditangani."
                            : "Tekan Ctrl+N atau klik Tambah tugas untuk membuat tugas baru beserta tenggat dan pengingat."}
                      </p>
                    </div>
                    {searchQuery.trim() ? (
                      <button
                        type="button"
                        onClick={() => setSearchQuery("")}
                        className="px-3.5 py-1.5 rounded-md text-[13px] font-semibold vt-btn-secondary"
                      >
                        Hapus pencarian
                      </button>
                    ) : currentNav !== "completed" && currentNav !== "missed" ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTaskId(null);
                          setEditorMode("create");
                          setEditorOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-[13px] font-semibold vt-btn-primary"
                      >
                        <PlusIcon size={16} />
                        <span>Tambah tugas</span>
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <div className="flex flex-col gap-6">
                    {overdueTasks.length > 0 && (
                      <section
                        aria-label="Tugas terlambat"
                        className="flex flex-col gap-2"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[12px] font-semibold"
                            style={{
                              backgroundColor: "var(--error-container)",
                              color: "var(--on-error-container)",
                            }}
                          >
                            <ClockIcon size={13} />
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
                          {overdueTasks.map(renderTaskRow)}
                        </div>
                      </section>
                    )}

                    {primaryTasks.length > 0 && (
                      <section
                        aria-label={
                          currentNav === "today" ? "Jadwal hari ini" : headerTitle
                        }
                        className="flex flex-col gap-2"
                      >
                        <div className="flex items-center justify-between">
                          <h2 className="text-[14px] font-semibold vt-text-variant">
                            {currentNav === "today" ? "Jadwal hari ini" : headerTitle}
                          </h2>
                          <span className="text-[12px] font-medium vt-text-variant tabular-nums">
                            {primaryTasks.length} tugas
                          </span>
                        </div>
                        <div className="flex flex-col gap-1.5">
                          {primaryTasks.map(renderTaskRow)}
                        </div>
                      </section>
                    )}
                  </div>
                )}
              </>
            )}
          </main>

          {editorOpen && currentNav !== "settings" && (
            <div className="w-[380px] shrink-0 hidden md:block">
              <TaskEditorPanel
                mode={editorMode}
                task={editorMode === "edit" ? selectedTask : null}
                saving={savingTask}
                showRecurrence={showRecurrence}
                onSave={handleSaveTask}
                onDeleteRequest={(t) => setDeleteTarget(t)}
                onOpenActionUrl={handleOpenActionUrl}
                onClose={() => setEditorOpen(false)}
              />
            </div>
          )}

          {editorOpen && currentNav !== "settings" && (
            <div
              className="md:hidden fixed inset-0 z-40 bg-black/45 flex justify-end"
              onClick={(e) => {
                if (e.target === e.currentTarget) setEditorOpen(false);
              }}
            >
              <div className="w-full max-w-[380px] h-full">
                <TaskEditorPanel
                  mode={editorMode}
                  task={editorMode === "edit" ? selectedTask : null}
                  saving={savingTask}
                  showRecurrence={showRecurrence}
                  onSave={handleSaveTask}
                  onDeleteRequest={(t) => setDeleteTarget(t)}
                  onOpenActionUrl={handleOpenActionUrl}
                  onClose={() => setEditorOpen(false)}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      <DeleteConfirmModal
        task={deleteTarget}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={(id) => void handleConfirmDelete(id)}
      />
    </div>
  );
}
