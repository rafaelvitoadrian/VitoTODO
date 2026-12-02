import { useCallback, useEffect, useRef, useState } from "react";
import { api, onPopupPayload, onSettingsChanged } from "../api";
import { useTheme } from "../hooks/useTheme";
import type { AppSettings, ReminderPopupItem, ReminderPopupPayload } from "../types";
import {
  formatActionUrlLabel,
  formatDueLabel,
  formatPriorityId,
  formatUtcToLocalTimeDot,
} from "../utils/dateFormat";
import {
  BellIcon,
  BellPausedIcon,
  CalendarIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  ExternalIcon,
  MailIcon,
} from "./Icons";

export function ReminderPopupApp() {
  const [payload, setPayload] = useState<ReminderPopupPayload | null>(null);
  const [settings, setSettings] = useState<AppSettings>({
    reminderMode: "popup",
    theme: "light",
    autostartEnabled: false,
  });
  const [expanded, setExpanded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const containerRef = useRef<HTMLElement>(null);

  useTheme(settings.theme);

  const syncHeight = useCallback(() => {
    window.requestAnimationFrame(() => {
      const el = containerRef.current;
      if (!el) return;
      const desired = Math.min(420, Math.max(168, Math.ceil(el.scrollHeight) + 2));
      void api.resizePopupWindow(desired);
    });
  }, []);

  useEffect(() => {
    void api
      .getSettings()
      .then(setSettings)
      .catch(() => {});
    void api
      .getPopupPayload()
      .then((p) => {
        if (p) setPayload(p);
      })
      .catch(() => {});

    let unlistenPopup: (() => void) | undefined;
    let unlistenSettings: (() => void) | undefined;

    void onPopupPayload((next) => {
      setPayload(next);
      setExpanded(false);
      setFeedback(null);
      setBusyId(null);
    }).then((fn) => {
      unlistenPopup = fn;
    });

    void onSettingsChanged((s) => setSettings(s)).then((fn) => {
      unlistenSettings = fn;
    });

    return () => {
      unlistenPopup?.();
      unlistenSettings?.();
    };
  }, []);

  useEffect(() => {
    if (payload) syncHeight();
  }, [payload, expanded, feedback, syncHeight]);

  // Dismissing the popup only closes the alert and never completes the task.
  const handleDismissOnly = useCallback(async () => {
    if (payload) {
      const realIds = payload.items
        .filter((i) => !i.isTest)
        .map((i) => i.reminderId);
      if (realIds.length > 0) {
        try {
          await api.dismissReminders(realIds);
        } catch {
          // Ignore dismiss error when closing window.
        }
      }
    }
    await api.hidePopupWindow();
  }, [payload]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        void handleDismissOnly();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleDismissOnly]);

  const removeItemOrClose = async (reminderId: string) => {
    if (!payload) return;
    const remaining = payload.items.filter((i) => i.reminderId !== reminderId);
    if (remaining.length === 0) {
      await api.hidePopupWindow();
    } else {
      setPayload({
        ...payload,
        items: remaining,
      });
    }
  };

  const handleCompleteItem = async (item: ReminderPopupItem) => {
    if (item.isTest) {
      setFeedback("Pengingat percobaan ditandai selesai.");
      window.setTimeout(() => void api.hidePopupWindow(), 900);
      return;
    }
    setBusyId(item.reminderId);
    try {
      await api.setTaskCompleted(item.taskId, true);
      await removeItemOrClose(item.reminderId);
    } finally {
      setBusyId(null);
    }
  };

  const handleSnoozeItem = async (item: ReminderPopupItem) => {
    if (item.isTest) {
      setFeedback("Pengingat percobaan ditunda 10 menit.");
      window.setTimeout(() => void api.hidePopupWindow(), 900);
      return;
    }
    setBusyId(item.reminderId);
    try {
      await api.snoozeReminder(item.reminderId, 10);
      await removeItemOrClose(item.reminderId);
    } finally {
      setBusyId(null);
    }
  };

  const handleSnoozeAll = async () => {
    if (!payload) return;
    const realIds = payload.items
      .filter((i) => !i.isTest)
      .map((i) => i.reminderId);
    if (realIds.length === 0) {
      await api.hidePopupWindow();
      return;
    }
    setBusyId("all");
    try {
      await api.snoozeRemindersBatch(realIds, 10);
      await api.hidePopupWindow();
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenTask = async (item: ReminderPopupItem) => {
    if (item.isTest) {
      await api.showMainWindow("settings");
      await api.hidePopupWindow();
      return;
    }
    await api.openTaskInMain(item.taskId);
    await api.hidePopupWindow();
  };

  if (!payload || payload.items.length === 0) {
    return (
      <aside
        ref={containerRef}
        aria-label="Pop-up pengingat VitoTodo"
        className="w-full min-h-[160px] vt-surface-lowest border vt-border p-4 flex items-center justify-center text-[13px] vt-text-variant"
      >
        Menunggu pengingat...
      </aside>
    );
  }

  const isSingle = payload.mode === "single" && payload.items.length === 1;
  const singleItem = payload.items[0];

  return (
    <aside
      ref={containerRef}
      role="status"
      aria-live="polite"
      aria-label="Pop-up pengingat VitoTodo"
      className="w-full vt-surface-lowest border vt-border flex flex-col overflow-hidden"
    >
      <div className="px-3.5 py-2.5 border-b vt-surface-low vt-border flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="vt-text-primary shrink-0">
            <BellIcon size={16} />
          </span>
          <span className="text-[13px] font-semibold vt-text truncate">
            Pengingat VitoTodo
          </span>
        </div>
        <button
          type="button"
          onClick={() => void handleDismissOnly()}
          aria-label="Tutup pop-up pengingat"
          className="w-6 h-6 rounded flex items-center justify-center vt-text-variant hover:bg-[var(--surface-high)] shrink-0"
        >
          <CloseIcon size={15} />
        </button>
      </div>

      {isSingle ? (
        <div className="p-4 flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span
                className="px-2 py-0.5 rounded text-[11px] font-semibold"
                style={{
                  backgroundColor: "var(--secondary-container)",
                  color: "var(--on-secondary-container)",
                }}
              >
                {singleItem.isTest
                  ? "Uji pengingat"
                  : `Prioritas ${formatPriorityId(singleItem.priority)}`}
              </span>
              <span className="text-[12px] font-mono-tabular vt-text-variant">
                {formatUtcToLocalTimeDot(singleItem.triggerAtUtc)}
              </span>
            </div>

            <h1 className="text-[15px] font-semibold leading-5 vt-text break-words mt-0.5">
              {singleItem.title}
            </h1>

            <p className="text-[12px] vt-text-variant flex items-center gap-1.5 tabular-nums">
              <CalendarIcon size={14} />
              <span>
                Tenggat:{" "}
                {formatDueLabel(
                  singleItem.dueType,
                  singleItem.dueDate,
                  singleItem.dueTime,
                )}
              </span>
            </p>

            {singleItem.actionUrl && (
              <button
                type="button"
                onClick={() => void api.openActionUrl(singleItem.actionUrl)}
                className="mt-1 inline-flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-[12px] font-semibold vt-btn-secondary vt-text-primary"
              >
                <span className="flex items-center gap-1.5 truncate">
                  <MailIcon size={14} className="shrink-0" />
                  <span className="truncate">
                    {formatActionUrlLabel(singleItem.actionUrl)}
                  </span>
                </span>
                <ExternalIcon size={13} className="shrink-0" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 pt-0.5">
            <button
              type="button"
              disabled={busyId === singleItem.reminderId}
              onClick={() => void handleCompleteItem(singleItem)}
              className="px-2 py-2 rounded-md text-[12px] font-semibold vt-btn-primary"
            >
              Selesai
            </button>
            <button
              type="button"
              disabled={busyId === singleItem.reminderId}
              onClick={() => void handleSnoozeItem(singleItem)}
              className="px-2 py-2 rounded-md text-[12px] font-semibold vt-btn-secondary"
            >
              Tunda 10 menit
            </button>
            <button
              type="button"
              disabled={busyId === singleItem.reminderId}
              onClick={() => void handleOpenTask(singleItem)}
              className="px-2 py-2 rounded-md text-[12px] font-semibold vt-btn-secondary vt-text-primary"
            >
              Buka tugas
            </button>
          </div>
        </div>
      ) : (
        <div className="p-4 flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <span
              className="self-start inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold"
              style={{
                backgroundColor: "var(--warning-container)",
                color: "var(--on-warning-container)",
              }}
            >
              <BellPausedIcon size={13} />
              <span>{payload.items.length} pengingat terlewat</span>
            </span>
            <h1 className="text-[15px] font-semibold leading-5 vt-text mt-1">
              {payload.items.length} pengingat aktif jatuh tempo
            </h1>
            <p className="text-[12px] vt-text-variant">
              Buka rincian untuk menyelesaikan atau menunda masing-masing tugas.
            </p>
          </div>

          {expanded && (
            <div className="max-h-[168px] overflow-y-auto border-t border-b vt-border py-2 flex flex-col gap-2">
              {payload.items.map((item) => (
                <div
                  key={item.reminderId}
                  className="flex items-center justify-between gap-2 pb-1.5 border-b last:border-b-0 last:pb-0 vt-border"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold vt-text truncate">
                      {item.title}
                    </p>
                    <p className="text-[11px] vt-text-variant tabular-nums">
                      {formatDueLabel(item.dueType, item.dueDate, item.dueTime)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === item.reminderId}
                      onClick={() => void handleCompleteItem(item)}
                      className="px-2 py-1 rounded text-[11px] font-semibold vt-btn-primary"
                    >
                      Selesai
                    </button>
                    <button
                      type="button"
                      disabled={busyId === item.reminderId}
                      onClick={() => void handleSnoozeItem(item)}
                      className="px-2 py-1 rounded text-[11px] font-semibold vt-btn-secondary"
                    >
                      +10m
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-md text-[12px] font-semibold vt-btn-primary"
            >
              <span>{expanded ? "Tutup rincian" : "Lihat rincian"}</span>
              {expanded ? (
                <ChevronUpIcon size={15} />
              ) : (
                <ChevronDownIcon size={15} />
              )}
            </button>

            <button
              type="button"
              disabled={busyId === "all"}
              onClick={() => void handleSnoozeAll()}
              className="px-3 py-2 rounded-md text-[12px] font-semibold vt-btn-secondary"
            >
              Tunda semua
            </button>

            <button
              type="button"
              onClick={() => {
                void api.showMainWindow("missed");
                void api.hidePopupWindow();
              }}
              className="px-2.5 py-2 rounded-md text-[12px] font-semibold vt-btn-secondary vt-text-primary"
            >
              Daftar
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="px-3.5 py-2 border-t text-[12px] font-medium"
          style={{
            backgroundColor: "var(--success-container)",
            color: "var(--on-success-container)",
            borderColor: "var(--success)",
          }}
        >
          {feedback}
        </div>
      )}
    </aside>
  );
}
