# Anggana Cita v1.2b — Operations Manual

## 1. Layanan Lokal (Local-Only `127.0.0.1`)
| Layanan | Port / Jalur | Windows Scheduled Task |
| :--- | :--- | :--- |
| n8n Local | `http://127.0.0.1:5678` | `AngganaN8n` |
| Backend API | `http://127.0.0.1:3000/api/v1` | `AngganaBackend` |
| Web Dashboard | `http://127.0.0.1:3001` | `AngganaWeb` |
| Telegram Poller | Long Polling → SQLite → n8n | `AngganaPoller` |

## 2. Setelah Windows Restart
Seluruh 4 task (`AngganaN8n`, `AngganaBackend`, `AngganaWeb`, `AngganaPoller`) terdaftar di Windows Task Scheduler untuk auto-run saat logon.
Untuk memeriksa status secara manual:
```powershell
Get-ScheduledTask -TaskName "Anggana*" | Select-Object TaskName, State
```
Buka `http://127.0.0.1:3001/login` untuk masuk ke dashboard.

## 3. Command Telegram Utama (`@aji`)
- `@aji ping`, `@aji status`, `@aji help`
- `@aji tasks`, `@aji task [judul]`, `@aji projects`, `@aji project [nama]`
- `@aji memory`, `@aji remember [info]`, `@aji approve [id]`, `@aji reject [id]`, `@aji forget [info]`
- `@aji approvals`, `@aji approve-action [id]`, `@aji reject-action [id]`
- `@aji today`, `@aji agenda`, `@aji briefing`, `@aji reminders`, `@aji system`, `@aji automations`
