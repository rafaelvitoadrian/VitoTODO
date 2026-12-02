import type { DueType, Priority, ReminderType, TaskDto } from "../types";

const DAYS_ID = [
  "Minggu",
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
];

const MONTHS_SHORT_ID = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

export function getLocalTodayIso(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatHeaderDateId(now = new Date()): string {
  const dayName = DAYS_ID[now.getDay()];
  const day = now.getDate();
  const month = MONTHS_SHORT_ID[now.getMonth()];
  const year = now.getFullYear();
  return `${dayName}, ${day} ${month} ${year}`;
}

export function parseLocalDate(isoDate: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]) - 1;
  const d = Number(match[3]);
  const date = new Date(y, m, d, 0, 0, 0, 0);
  if (
    date.getFullYear() !== y ||
    date.getMonth() !== m ||
    date.getDate() !== d
  ) {
    return null;
  }
  return date;
}

export function formatDateLabelId(isoDate: string, now = new Date()): string {
  const parsed = parseLocalDate(isoDate);
  if (!parsed) return isoDate;

  const todayStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0,
  );
  const diffDays = Math.round(
    (parsed.getTime() - todayStart.getTime()) / 86_400_000,
  );

  if (diffDays === 0) return "Hari ini";
  if (diffDays === 1) return "Besok";
  if (diffDays === -1) return "Kemarin";

  return `${parsed.getDate()} ${MONTHS_SHORT_ID[parsed.getMonth()]} ${parsed.getFullYear()}`;
}

export function formatTimeDot(hhmm: string): string {
  return hhmm.replace(":", ".");
}

export function formatUtcToLocalTimeDot(utcMs: number): string {
  const d = new Date(utcMs);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}.${mm}`;
}

export function formatUtcToLocalDateInput(utcMs: number): string {
  return getLocalTodayIso(new Date(utcMs));
}

export function formatUtcToLocalTimeInput(utcMs: number): string {
  const d = new Date(utcMs);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function formatUtcToLocalLabel(utcMs: number, now = new Date()): string {
  const d = new Date(utcMs);
  const iso = getLocalTodayIso(d);
  return `${formatDateLabelId(iso, now)}, ${formatUtcToLocalTimeDot(utcMs)}`;
}

export function formatDueLabel(
  dueType: DueType,
  dueDate: string | null,
  dueTime: string | null,
  now = new Date(),
): string {
  if (dueType === "none" || !dueDate) return "Kotak masuk";
  const day = formatDateLabelId(dueDate, now);
  if (dueType === "date") return day;
  if (dueTime) return `${day}, ${formatTimeDot(dueTime)}`;
  return day;
}

export function formatPriorityId(priority: Priority): string {
  switch (priority) {
    case "high":
      return "Tinggi";
    case "low":
      return "Rendah";
    default:
      return "Normal";
  }
}

export function getTaskBucket(
  task: TaskDto,
  todayIso = getLocalTodayIso(),
): "today" | "upcoming" | "inbox" {
  if (task.dueType === "none" || !task.dueDate) return "inbox";
  if (task.isOverdue || task.dueDate <= todayIso) return "today";
  return "upcoming";
}

export function isValidActionUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  return /^(mailto:|https?:\/\/|ms-outlook:)/i.test(trimmed);
}

export function formatActionUrlLabel(url: string): string {
  const trimmed = url.trim();
  if (trimmed.toLowerCase().startsWith("mailto:")) {
    const addr = trimmed.slice(7).split("?")[0];
    return addr ? `Buka email (${addr})` : "Buka email";
  }
  return "Buka tautan tugas";
}

export interface ReminderPreviewResult {
  valid: boolean;
  tone: "neutral" | "active" | "error";
  text: string;
}

export function computeReminderPreview(params: {
  dueType: DueType;
  dueDate: string;
  dueTime: string;
  reminderType: ReminderType;
  reminderOffsetMinutes: number;
  customReminderDate: string;
  customReminderTime: string;
  now?: Date;
}): ReminderPreviewResult {
  const now = params.now ?? new Date();

  if (params.reminderType === "none") {
    return {
      valid: true,
      tone: "neutral",
      text: "Tidak ada pengingat aktif untuk tugas ini.",
    };
  }

  if (params.reminderType === "relative") {
    if (params.dueType !== "datetime" || !params.dueDate || !params.dueTime) {
      return {
        valid: false,
        tone: "error",
        text: "Pilih jam pengingat yang valid sebelum menyimpan. Pengingat relatif memerlukan tenggat dengan jam.",
      };
    }

    const baseDate = parseLocalDate(params.dueDate);
    const timeMatch = /^(\d{2}):(\d{2})$/.exec(params.dueTime);
    if (!baseDate || !timeMatch) {
      return {
        valid: false,
        tone: "error",
        text: "Pilih jam pengingat yang valid sebelum menyimpan.",
      };
    }

    baseDate.setHours(Number(timeMatch[1]), Number(timeMatch[2]), 0, 0);
    const triggerMs = baseDate.getTime() - params.reminderOffsetMinutes * 60_000;
    const offsetLabel =
      params.reminderOffsetMinutes >= 60
        ? `${params.reminderOffsetMinutes / 60} jam sebelum tenggat`
        : `${params.reminderOffsetMinutes} menit sebelum tenggat`;

    return {
      valid: true,
      tone: "active",
      text: `Akan mengingatkan pada ${formatUtcToLocalLabel(triggerMs, now)} (${offsetLabel})`,
    };
  }

  if (!params.customReminderDate || !params.customReminderTime) {
    return {
      valid: false,
      tone: "error",
      text: "Pilih jam pengingat yang valid sebelum menyimpan.",
    };
  }

  const parsedDate = parseLocalDate(params.customReminderDate);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(params.customReminderTime);
  if (!parsedDate || !timeMatch) {
    return {
      valid: false,
      tone: "error",
      text: "Pilih jam pengingat yang valid sebelum menyimpan.",
    };
  }

  parsedDate.setHours(Number(timeMatch[1]), Number(timeMatch[2]), 0, 0);
  return {
    valid: true,
    tone: "active",
    text: `Akan mengingatkan pada ${formatUtcToLocalLabel(parsedDate.getTime(), now)}`,
  };
}
