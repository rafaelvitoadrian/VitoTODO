# VitoTodo

[![CI](https://github.com/rafaelvitoadrian/VitoTODO/actions/workflows/ci.yml/badge.svg)](https://github.com/rafaelvitoadrian/VitoTODO/actions/workflows/ci.yml)
[![Release Windows](https://github.com/rafaelvitoadrian/VitoTODO/actions/workflows/release.yml/badge.svg)](https://github.com/rafaelvitoadrian/VitoTODO/actions/workflows/release.yml)

VitoTodo adalah aplikasi desktop Windows 11 untuk mengelola tugas dan pengingat pribadi secara lokal. Seluruh data disimpan di SQLite pada direktori data aplikasi Windows tanpa akun, server, atau koneksi internet setelah terpasang.

**[Unduh rilis terbaru Windows (.exe / portable .zip)](https://github.com/rafaelvitoadrian/VitoTODO/releases/latest)**

## Tampilan aplikasi

### Jendela utama

Menampilkan daftar **Hari ini** dengan kelompok **Terlambat** di bagian atas, **Mendatang**, **Kotak masuk**, **Selesai**, **Pengingat terlewat**, serta **Pengaturan**.

![Jendela Utama VitoTodo](docs/screenshots/main-window.png)

### Panel tray dan pop-up pengingat

Buka **Panel Tray** lewat klik ikon baki sistem atau pintasan global `Ctrl+Alt+T`. **Pop-up pengingat** muncul di sudut layar yang terlihat tanpa merebut fokus ketikan dengan tindakan **Selesai**, **Tunda 10 menit**, dan **Buka tugas**.

| Panel Tray (`380 x 520 px`) | Pop-up Pengingat (`360 px`) |
| --- | --- |
| ![Panel Tray VitoTodo](docs/screenshots/tray-panel.png) | ![Pop-up Pengingat VitoTodo](docs/screenshots/reminder-popup.png) |

## Fitur utama

- **Jendela utama**: Buat, edit, cari, tandai selesai, dan hapus tugas pada tampilan Hari ini (dengan kelompok Terlambat di bagian atas), Mendatang, Kotak masuk, Selesai, Pengingat terlewat, dan Pengaturan.
- **Panel tray (`380 x 520 px`)**: Akses cepat lewat klik ikon baki sistem atau pintasan global `Ctrl+Alt+T`. Jika pintasan bentrok dengan aplikasi lain, Panel Tray tetap dapat dibuka dari baki sistem dan Pengaturan menampilkan penjelasan bentroknya.
- **Pengingat dan scheduler lokal**: Scheduler berjalan di proses Rust selama aplikasi aktif di baki sistem. Mendukung pengingat pada tanggal dan jam tertentu, pengingat relatif terhadap tenggat bertanggal dan berjam, pop-up VitoTodo tanpa merebut fokus keyboard (mode bawaan), dan toast notifikasi Windows (mode alternatif).
- **Keandalan pengingat**: Satu instance aplikasi (`single-instance`), ID pengingat stabil, transaksi SQLite (`IMMEDIATE` + `WAL`), snooze 10 menit tanpa mengubah tenggat, pembatalan otomatis saat tugas selesai atau dihapus, serta satu ringkasan pengingat terlewat untuk tugas aktif saat bangun dari sleep atau setelah aplikasi sempat keluar.
- **Pengulangan harian dan mingguan**: Saat kejadian tugas berulang diselesaikan, VitoTodo membuat satu kejadian berikutnya yang akan datang (melewati jadwal lampau) dan menjadwalkan ulang pengingat relatifnya.

## Instalasi cepat (Windows 11)

1. Buka halaman [Releases](https://github.com/rafaelvitoadrian/VitoTODO/releases/latest).
2. Unduh `VitoTodo_1.0.0_x64-setup.exe` (direkomendasikan agar Start Menu dan identitas Toast Windows terdaftar penuh) atau `VitoTodo-windows-x64-portable.zip`.
3. Jalankan installer dan buka **VitoTodo** dari Start Menu.

## Prasyarat pengembangan (Windows 11)

- Node.js 20+ dan npm
- Rust (`rustup`) dengan target Windows (`x86_64-pc-windows-msvc` dengan Visual Studio C++ Build Tools, atau `x86_64-pc-windows-gnu` dengan MinGW-w64)
- Microsoft Edge WebView2 Runtime (bawaan Windows 11)

## Perintah pengembangan dan build

Instal dependensi frontend:

```powershell
npm install
```

Jalankan mode pengembangan (Tauri + Vite):

```powershell
npm run tauri:dev
```

Jika menggunakan toolchain GNU (`x86_64-pc-windows-gnu` dengan MinGW-w64):

```powershell
$env:RUSTUP_TOOLCHAIN = "stable-x86_64-pc-windows-gnu"
npm run tauri:dev
```

Jalankan pengujian frontend dan typecheck:

```powershell
npm run typecheck
npm run test:ui
```

Jalankan pengujian backend Rust (SQLite, transaksi, scheduler, snooze, catch-up, pengulangan):

```powershell
cargo test --manifest-path src-tauri/Cargo.toml
```

Jika memakai toolchain GNU:

```powershell
cargo +stable-x86_64-pc-windows-gnu test --manifest-path src-tauri/Cargo.toml
```

Build installer Windows NSIS (`.exe`):

```powershell
npm run tauri:build
```

Atau dengan toolchain GNU:

```powershell
$env:RUSTUP_TOOLCHAIN = "stable-x86_64-pc-windows-gnu"
npm run tauri:build
```

Hasil installer NSIS berada di:

```text
src-tauri/target/release/bundle/nsis/VitoTodo_1.0.0_x64-setup.exe
```

## CI/CD dan rilis otomatis

Repositori ini menggunakan dua workflow GitHub Actions:

- **CI** (`.github/workflows/ci.yml`): berjalan otomatis pada setiap push dan pull request ke cabang `main` untuk menjalankan `typecheck`, pengujian unit frontend (`vitest`), build produksi Vite, dan pengujian backend Rust di `windows-latest`.
- **Release Windows** (`.github/workflows/release.yml`): berjalan otomatis saat tag versi (`v*`, misalnya `v1.0.0`) di-push atau dipicu manual lewat `workflow_dispatch`. Workflow ini menjalankan seluruh pengujian, membangun installer NSIS `.exe`, mengemas arsip portabel `.zip`, dan memublikasikan GitHub Release secara otomatis.

Untuk merilis versi baru:

```powershell
git tag v1.0.1
git push origin v1.0.1
```

## Struktur penyimpanan dan migrasi SQLite

- Lokasi database lokal di Windows: `%APPDATA%\com.vitotodo.app\vitotodo.db`
- File migrasi SQLite:
  - `src-tauri/migrations/001_initial.sql`: Tabel `schema_migrations`, `tasks`, `reminders`, `settings`, dan indeks.
  - `src-tauri/migrations/002_recurrence.sql`: Penambahan kolom `recurrence_rule` (`none`, `daily`, `weekly`) pada tabel `tasks`.
- Pengaturan waktu: Input dan tampilan memakai waktu lokal Windows. Waktu pengingat dan tenggat berjam disimpan sebagai timestamp UTC (milidetik), sedangkan tenggat bertanggal saja disimpan sebagai tanggal kalender lokal (`YYYY-MM-DD`) dan dianggap terlambat mulai hari berikutnya.

## Pintasan papan ketik

- `Ctrl+Alt+T`: Buka atau tutup Panel Tray secara global
- `Ctrl+N`: Buat tugas baru di Jendela Utama
- `Ctrl+F`: Fokus ke kotak pencarian di Jendela Utama
- `Enter`: Simpan cepat tugas dari kolom tambah cepat ke Kotak masuk
- `Ctrl+Enter`: Simpan formulir tugas di panel editor
- `Esc`: Tutup modal, panel editor, Panel Tray, atau pop-up pengingat (menutup pop-up saja tidak menyelesaikan tugas)
