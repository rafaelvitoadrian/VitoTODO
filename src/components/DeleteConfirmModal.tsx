import { useEffect, useRef } from "react";
import type { TaskDto } from "../types";
import { formatDueLabel, formatUtcToLocalTimeDot } from "../utils/dateFormat";
import { TrashIcon } from "./Icons";

interface DeleteConfirmModalProps {
  task: TaskDto | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (taskId: string) => void;
}

export function DeleteConfirmModal({
  task,
  busy,
  onCancel,
  onConfirm,
}: DeleteConfirmModalProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!task) return;
    cancelRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [task, onCancel]);

  if (!task) return null;

  const dueSummary = formatDueLabel(task.dueType, task.dueDate, task.dueTime);
  const remSummary = task.nextReminderAtUtc
    ? ` · Pengingat ${formatUtcToLocalTimeDot(task.nextReminderAtUtc)}`
    : "";

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="delete-modal-title"
      aria-describedby="delete-modal-desc"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className="w-full max-w-[420px] rounded-xl border p-6 vt-surface-lowest vt-border flex flex-col gap-4"
        style={{ boxShadow: "var(--shadow-float)" }}
      >
        <div className="flex items-start gap-3">
          <span
            className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
            style={{
              backgroundColor: "var(--error-container)",
              color: "var(--on-error-container)",
            }}
          >
            <TrashIcon size={20} />
          </span>
          <div className="flex flex-col gap-1">
            <h2
              id="delete-modal-title"
              className="text-[18px] font-bold leading-6 vt-text"
            >
              Hapus tugas ini?
            </h2>
            <p id="delete-modal-desc" className="text-[13px] leading-[18px] vt-text-variant">
              Tugas dan pengingat yang terjadwal akan dibatalkan serta dihapus permanen.
            </p>
          </div>
        </div>

        <div className="rounded-lg border p-3 vt-surface-low vt-border flex flex-col gap-1">
          <p className="text-[14px] font-semibold leading-5 vt-text break-words">
            {task.title}
          </p>
          <p className="text-[12px] leading-4 vt-text-variant tabular-nums">
            Tenggat: {dueSummary}
            {remSummary}
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            ref={cancelRef}
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-3.5 py-2 rounded-md text-[13px] font-semibold vt-btn-secondary"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(task.id)}
            className="px-4 py-2 rounded-md text-[13px] font-semibold vt-btn-danger"
          >
            {busy ? "Menghapus..." : "Hapus tugas"}
          </button>
        </div>
      </div>
    </div>
  );
}
