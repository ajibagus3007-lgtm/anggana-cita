# Anggana Cita v1.2b — Stage 7: Automation Control Center & System Monitor

## 1. Automation Control Center (`/automation`)
- **Workflow Inventory**: Mendaftarkan workflow n8n lokal yang sudah ada (`wf-telegram-inbound`, `wf-heartbeat`) secara idempoten tanpa menduplikasi file JSON di `automation/n8n-workflows/`.
- **Kontrol Aman & Approval Engine**:
  - Workflow berisiko tinggi (`risk_level = 'high'`) tidak dapat diaktifkan secara sepihak dan setiap pemicuan manual menghasilkan status `awaiting_approval` serta `approval_requests` di `SqliteInteractionStore`.
  - Retry eksekusi (`POST /api/v1/automations/executions/:id/retry`) hanya diizinkan jika status sebelumnya `failed` dan `attempt_number <= max_retries`.
- **Tabel SQLite Baru**: `automation_workflows`, `automation_executions`, `ops_audit_logs`.

## 2. System Monitor (`/system-monitor`)
- **Komponen yang Dipantau** (`GET /api/v1/system/status`):
  - `backend`: uptime & penggunaan memori RSS (`node:process`)
  - `sqlite`: `PRAGMA integrity_check` & ukuran file `anggana-local.sqlite`
  - `telegramPoller`: kedalaman antrean `telegram-poller.sqlite`
  - `n8n`: pemeriksaan langsung ke `N8N_BASE_URL/healthz` (`healthy` / `offline`)
  - `gemini`: status Hybrid AI Router & ringkasan anggaran bulanan (`AiBudgetManager`)
  - `disk`: kapasitas bebas & total (`fs.statfsSync`)
  - `backup`: catatan `last_backup` dan `last_restore_drill` dari `system_records` (`unavailable` jika belum tercatat)
  - `failedJobs`: jumlah eksekusi otomasi & reminder berstatus `failed`
  - `googleCalendar`: status integrasi (`disconnected` jika belum terhubung)
- **Heartbeat & Alert**: `POST /api/v1/system/heartbeat`, `POST /api/v1/system/records`, `POST /api/v1/system/alert-telegram`, serta command Telegram `@aji system` dan `@aji automations`.
- **Keamanan**: Tidak pernah menampilkan secret, API key, token, atau encryption key pada response API maupun UI.
