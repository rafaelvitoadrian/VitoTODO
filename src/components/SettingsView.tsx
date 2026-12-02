import { useState } from "react";
import type {
  AppSettings,
  ReminderMode,
  ShortcutStatus,
  ThemeMode,
} from "../types";
import { AlertIcon, BellIcon, ClockIcon } from "./Icons";

interface SettingsViewProps {
  settings: AppSettings;
  shortcutStatus: ShortcutStatus | null;
  saving: boolean;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onTestReminder: (delaySeconds: number) => Promise<void>;
}

export function SettingsView({
  settings,
  shortcutStatus,
  saving,
  onUpdateSettings,
  onTestReminder,
}: SettingsViewProps) {
  const [testingNow, setTestingNow] = useState(false);
  const [testingDelay, setTestingDelay] = useState(false);

  const handleModeChange = (reminderMode: ReminderMode) => {
    void onUpdateSettings({ ...settings, reminderMode });
  };

  const handleThemeChange = (theme: ThemeMode) => {
    void onUpdateSettings({ ...settings, theme });
  };

  const handleAutostartChange = (autostartEnabled: boolean) => {
    void onUpdateSettings({ ...settings, autostartEnabled });
  };

  const triggerTest = async (delay: number) => {
    if (delay === 0) setTestingNow(true);
    else setTestingDelay(true);
    try {
      await onTestReminder(delay);
    } finally {
      if (delay === 0) setTestingNow(false);
      else setTestingDelay(false);
    }
  };

  return (
    <div className="flex flex-col gap-5 max-w-2xl">
      <section className="rounded-lg border p-5 vt-surface-lowest vt-border flex flex-col gap-4">
        <h2 className="text-[18px] font-bold leading-6 vt-text">
          Startup dan baki sistem Windows
        </h2>

        <label className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-[14px] font-semibold vt-text">
              Jalankan VitoTodo saat masuk Windows
            </span>
            <span className="text-[13px] vt-text-variant">
              Membuka VitoTodo langsung di baki sistem agar scheduler pengingat aktif sejak pengguna masuk Windows.
            </span>
          </div>
          <input
            type="checkbox"
            checked={settings.autostartEnabled}
            disabled={saving}
            onChange={(e) => handleAutostartChange(e.target.checked)}
            className="mt-1 w-4 h-4 rounded-sm vt-checkbox shrink-0"
          />
        </label>

        <div className="pt-3 border-t vt-border flex flex-col gap-2 text-[13px] vt-text-variant">
          <p>
            Menutup jendela utama lewat tombol X menyembunyikan VitoTodo ke baki sistem sehingga scheduler tetap berjalan. Untuk benar-benar menghentikan proses, klik kanan ikon tray lalu pilih <strong className="vt-text">Keluar</strong>.
          </p>
          <p className="rounded-md border p-3 vt-surface-low vt-border vt-text">
            Saat PC mati atau Anda memilih &quot;Keluar&quot;, scheduler ikut berhenti. Semua jadwal pengingat yang terlewat akan diperiksa kembali dan ditampilkan dalam satu ringkasan saat VitoTodo berjalan lagi.
          </p>
        </div>
      </section>

      <section className="rounded-lg border p-5 vt-surface-lowest vt-border flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[18px] font-bold leading-6 vt-text">
            Pintasan Panel Tray
          </h2>
          <kbd className="px-2 py-0.5 rounded text-[12px] font-mono-tabular border vt-surface-low vt-border vt-text">
            {shortcutStatus?.shortcut ?? "Ctrl+Alt+T"}
          </kbd>
        </div>

        {shortcutStatus && !shortcutStatus.registered ? (
          <div
            role="alert"
            className="rounded-md p-3 flex items-start gap-2.5 text-[13px]"
            style={{
              backgroundColor: "var(--warning-container)",
              color: "var(--on-warning-container)",
            }}
          >
            <AlertIcon size={18} className="shrink-0 mt-0.5" />
            <div className="flex flex-col gap-1">
              <p className="font-semibold">Pintasan global bentrok</p>
              <p>
                {shortcutStatus.conflictMessage ??
                  "Pintasan Ctrl+Alt+T sedang dipakai aplikasi lain. Panel Tray tetap bisa dibuka melalui ikon baki sistem."}
              </p>
            </div>
          </div>
        ) : (
          <p className="text-[13px] vt-text-variant">
            Pintasan global <kbd className="font-mono-tabular">Ctrl+Alt+T</kbd> aktif. Anda dapat membuka atau menutup Panel Tray dari aplikasi mana pun, atau melalui klik kiri ikon VitoTodo di baki sistem.
          </p>
        )}
      </section>

      <section className="rounded-lg border p-5 vt-surface-lowest vt-border flex flex-col gap-4">
        <h2 className="text-[18px] font-bold leading-6 vt-text">
          Mode pengingat
        </h2>

        <fieldset className="flex flex-col gap-2.5">
          <legend className="sr-only">Pilih mode pengingat</legend>

          <label
            className={`flex items-start gap-3 p-3 rounded-md border transition-colors ${
              settings.reminderMode === "popup"
                ? "vt-surface-low border-[var(--primary)]"
                : "vt-border"
            }`}
          >
            <input
              type="radio"
              name="reminder_mode"
              value="popup"
              checked={settings.reminderMode === "popup"}
              disabled={saving}
              onChange={() => handleModeChange("popup")}
              className="mt-1 vt-checkbox"
            />
            <div className="flex flex-col gap-0.5">
              <span className="text-[14px] font-semibold vt-text">
                Pop-up VitoTodo (bawaan)
              </span>
              <span className="text-[13px] vt-text-variant">
                Muncul otomatis di sudut layar yang terlihat tanpa merebut fokus ketikan. Menyediakan tindakan Selesai, Tunda 10 menit, dan Buka tugas.
              </span>
            </div>
          </label>

          <label
            className={`flex items-start gap-3 p-3 rounded-md border transition-colors ${
              settings.reminderMode === "windows_toast"
                ? "vt-surface-low border-[var(--primary)]"
                : "vt-border"
            }`}
          >
            <input
              type="radio"
              name="reminder_mode"
              value="windows_toast"
              checked={settings.reminderMode === "windows_toast"}
              disabled={saving}
              onChange={() => handleModeChange("windows_toast")}
              className="mt-1 vt-checkbox"
            />
            <div className="flex flex-col gap-0.5">
              <span className="text-[14px] font-semibold vt-text">
                Toast notifikasi Windows (alternatif)
              </span>
              <span className="text-[13px] vt-text-variant">
                Menggunakan notifikasi sistem Windows 11. Tampilan dan suara toast Windows mengikuti pengaturan notifikasi sistem serta mode Jangan Ganggu.
              </span>
            </div>
          </label>
        </fieldset>

        <div className="pt-3 border-t vt-border flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={testingNow}
            onClick={() => void triggerTest(0)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-[13px] font-semibold vt-btn-primary"
          >
            <BellIcon size={16} />
            <span>{testingNow ? "Mengirim..." : "Coba pengingat"}</span>
          </button>

          <button
            type="button"
            disabled={testingDelay}
            onClick={() => void triggerTest(5)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-[13px] font-semibold vt-btn-secondary"
          >
            <ClockIcon size={16} />
            <span>
              {testingDelay
                ? "Menjadwalkan..."
                : "Coba pengingat (tunda 5 detik)"}
            </span>
          </button>
        </div>
      </section>

      <section className="rounded-lg border p-5 vt-surface-lowest vt-border flex flex-col gap-3">
        <h2 className="text-[18px] font-bold leading-6 vt-text">Tampilan</h2>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tema tampilan">
          {(
            [
              ["light", "Terang"],
              ["dark", "Gelap"],
              ["system", "Ikuti sistem"],
            ] as [ThemeMode, string][]
          ).map(([val, label]) => {
            const active = settings.theme === val;
            return (
              <button
                key={val}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={saving}
                onClick={() => handleThemeChange(val)}
                className={`px-4 py-2 rounded-md text-[13px] font-semibold ${
                  active ? "vt-btn-primary" : "vt-btn-secondary"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
