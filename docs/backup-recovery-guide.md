# Anggana Cita v1.2b — Backup & Recovery Guide

## 1. Cakupan Backup Lokal (`script/backup-local.ps1`)
- **SQLite Snapshot (WAL-safe)**: `data/anggana-local.sqlite` dan `data/telegram-poller.sqlite` disalin menggunakan `VACUUM INTO`.
- **n8n**: Workflow JSON (`automation/n8n-workflows/`) dan `.n8n` user directory (`encryptionKey` diredaksi agar tidak tersimpan polos bersama backup).
- **Konfigurasi**: `database/`, `design-tokens.json`, dan `.env.example` (file `.env` asli tidak disalin ke arsip).
- **Verifikasi & Retensi**: Manifest `backup-manifest.sha256.json` dibuat dan diverifikasi sebelum policy retensi (menyimpan 5 backup terbaru) menghapus backup lama.

## 2. Menjalankan Backup & Restore Drill
- **Via Dashboard**: Buka `/storage` → klik **Jalankan Backup**, lalu klik **Restore Drill**.
- **Via PowerShell**:
  ```powershell
  powershell -ExecutionPolicy Bypass -File "c:\Projects\Anggana Cita\script\backup-local.ps1" -DestinationRoot "D:\AngganaCitaBackup"
  powershell -ExecutionPolicy Bypass -File "c:\Projects\Anggana Cita\script\restore-drill.ps1" -BackupDir "D:\AngganaCitaBackup\anggana-backup-<timestamp>"
  ```
- **Prosedur Restore**: Hentikan backend, web, poller, dan n8n, salin `data/*.sqlite` dari folder backup terverifikasi ke `c:\Projects\Anggana Cita\data\`, jalankan `PRAGMA integrity_check`, lalu nyalakan ulang layanan.
