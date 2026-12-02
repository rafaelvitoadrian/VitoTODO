import { describe, expect, it } from "vitest";
import {
  computeReminderPreview,
  formatDateLabelId,
  formatDueLabel,
  getTaskBucket,
  isValidActionUrl,
} from "./dateFormat";
import type { TaskDto } from "../types";

describe("dateFormat utilities", () => {
  it("formats local Indonesian date labels accurately", () => {
    const now = new Date(2026, 11, 2, 10, 0, 0);
    expect(formatDateLabelId("2026-12-02", now)).toBe("Hari ini");
    expect(formatDateLabelId("2026-12-03", now)).toBe("Besok");
    expect(formatDateLabelId("2026-12-01", now)).toBe("Kemarin");
    expect(formatDateLabelId("2026-12-08", now)).toBe("8 Des 2026");
  });

  it("rejects relative reminder when due has no time", () => {
    const preview = computeReminderPreview({
      dueType: "date",
      dueDate: "2026-12-02",
      dueTime: "",
      reminderType: "relative",
      reminderOffsetMinutes: 30,
      customReminderDate: "2026-12-02",
      customReminderTime: "15:30",
      now: new Date(2026, 11, 2, 10, 0, 0),
    });
    expect(preview.valid).toBe(false);
    expect(preview.tone).toBe("error");
  });

  it("computes relative reminder preview cleanly for datetime deadline", () => {
    const preview = computeReminderPreview({
      dueType: "datetime",
      dueDate: "2026-12-02",
      dueTime: "16:00",
      reminderType: "relative",
      reminderOffsetMinutes: 30,
      customReminderDate: "2026-12-02",
      customReminderTime: "15:30",
      now: new Date(2026, 11, 2, 10, 0, 0),
    });
    expect(preview.valid).toBe(true);
    expect(preview.tone).toBe("active");
    expect(preview.text).toContain("Hari ini, 15.30");
    expect(preview.text).toContain("30 menit sebelum tenggat");
  });

  it("routes overdue tasks to today bucket and validates action urls", () => {
    const overdueTask: TaskDto = {
      id: "t1",
      title: "Laporan",
      notes: "",
      priority: "high",
      actionUrl: "",
      dueType: "date",
      dueDate: "2026-12-01",
      dueTime: null,
      dueAtUtc: null,
      reminderType: "none",
      reminderOffsetMinutes: null,
      nextReminderId: null,
      nextReminderAtUtc: null,
      hasMissedReminder: false,
      isOverdue: true,
      completedAtUtc: null,
      createdAtUtc: 0,
      updatedAtUtc: 0,
    };
    expect(getTaskBucket(overdueTask, "2026-12-02")).toBe("today");
    expect(formatDueLabel("datetime", "2026-12-02", "16:00", new Date(2026, 11, 2))).toBe(
      "Hari ini, 16.00",
    );
    expect(isValidActionUrl("mailto:user@example.com")).toBe(true);
    expect(isValidActionUrl("https://example.com")).toBe(true);
    expect(isValidActionUrl("javascript:alert(1)")).toBe(false);
  });
});
