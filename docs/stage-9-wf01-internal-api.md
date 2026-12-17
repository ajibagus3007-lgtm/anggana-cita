# Anggana Cita v1.2b — Stage 9.2: Internal Service API & WF-01 Live Workflow

## 1. Internal Service API Contract (`ServiceBearer` — `N8N_SERVICE_TOKEN`)
Seluruh rute `/api/v1/internal/*` terisolasi dari `UserBearer` browser dan dilarang mengakses Family Compass (`/api/v1/family-compass`).

| Endpoint | Method | Fungsi |
| :--- | :--- | :--- |
| `/api/v1/internal/automation-jobs/claim` | `POST` | Klaim atomik (`BEGIN IMMEDIATE`) dengan `workerId`, `limit`, `jobTypes`, `leaseSeconds` + auto-reconcile lease kedaluwarsa. |
| `/api/v1/internal/automation-jobs/:id/complete` | `POST` | Callback hasil (`succeeded` / `failed`), validasi `workerId` (`409 LEASE_OWNERSHIP_MISMATCH`), retry terbatas (`max_attempts`), dan idempoten jika sudah `succeeded`. |
| `/api/v1/internal/automation-jobs/reconcile` | `POST` | Rekonsiliasi manual job `claimed` yang lease-nya kedaluwarsa. |
| `/api/v1/internal/system/status` | `GET` | Status kesehatan komponen lokal untuk n8n monitor. |
| `/api/v1/internal/system/heartbeat` | `POST` | Mencatat `last_heartbeat` dari service n8n. |
| `/api/v1/internal/briefing/telegram` | `POST` | Mengirim Daily Briefing HTML ke Telegram owner terverifikasi. |
| `/api/v1/internal/reminders/process-due` | `POST` | Memproses pengingat jatuh tempo dengan deduplikasi. |
| `/api/v1/internal/telegram/notify` | `POST` | Mengirim notifikasi Telegram via backend tanpa menyimpan bot token di n8n. |
| `/api/v1/internal/storage/backup` | `POST` | Memicu snapshot backup konsisten (`VACUUM INTO`). |
| `/api/v1/internal/storage/restore-drill` | `POST` | Memicu verifikasi restore drill SHA-256 + `PRAGMA integrity_check`. |

## 2. Workflow WF-01 (`anggana-wf01-task-project`)
- **File**: `automation/n8n-workflows/wf-task-project-automation.json` (ID di n8n: `wf01TaskProjectAuto`, status: **Active**).
- **Trigger**: `Schedule Every 5m` atau `Internal Webhook` (`POST /webhook/internal/wf01-task-project` dengan header `x-anggana-local-secret`).
- **Node Sequence**:
  1. `Internal Webhook` → `Verify Local Secret` (401 jika tidak valid) → `Claim Job`
  2. `Schedule Every 5m` → `Claim Job` (`POST /api/v1/internal/automation-jobs/claim`, `workerId: 'n8n-wf01'`)
  3. `IF Job Claimed?` → jika `0`, `Respond No-Op`; jika `> 0`, `Complete Job` (`POST /api/v1/internal/automation-jobs/:id/complete`)
  4. `IF Notify Telegram?` → jika `true`, `Notify Telegram` (`POST /api/v1/internal/telegram/notify`) → `Respond 200 OK`.

## 3. Bukti Eksekusi Live & Pengujian
- **Full Test Suite (`npm test`)**: **44/44 lulus** (`41/41` backend termasuk `stage9-wf01.test.mjs` + `3/3` poller).
- **Live E2E Test (`127.0.0.1:5678` + `127.0.0.1:3000`)**:
  - `@aji task Stage9-WF01-Live-Probe` melalui `wf-telegram-inbound` → membuat task (`aa020042-94b9-4d20-a097-0942e0823330`) & enqueue job `task_deadline_check`.
  - `wf01TaskProjectAuto` mengklaim job (`295948b1-0949-43e9-a35a-996f4d0c0148`) sebagai `n8n-wf01`, mengeksekusi, dan mengirim callback `complete` (`status: 'succeeded'`).
