# Anggana Cita v1.2b — Backend & n8n Integration Blueprint

## 1. Audit Kontrak API Backend (`127.0.0.1:3000/api/v1`)

### A. Endpoint Siap Digunakan
- **Internal Worker (`ServiceBearer` — `N8N_SERVICE_TOKEN`)**:
  - `POST /api/v1/internal/telegram-updates` (Telegram Long Polling handoff + callback approval)
  - `POST /api/v1/internal/automation-jobs/claim` (Job claim/lease dengan `workerId`, `limit`, `jobTypes`)
  - `POST /api/v1/internal/automation-jobs/:jobId/complete` (Callback hasil eksekusi `succeeded` / `failed`)
- **User-Scoped (`UserBearer` — `sess:<token>`)**:
  - Task & Project: `/tasks`, `/tasks/:id`, `/projects`, `/projects/:id`, `/projects/:id/archive`, `/projects/:id/milestones`, `/milestones/:id`
  - Assistant & Memory: `/conversations`, `/conversations/:id/messages`, `/assistant/chat`, `/memories`, `/memories/:id`, `/memories/proposals`, `/memories/:id/approve|reject|archive`
  - Inbox & Approval: `/inbox`, `/inbox/:id`, `/inbox/:id/convert-to-task`, `/approvals`, `/approvals/:id`, `/approvals/:id/decision`
  - Calendar & Reminder: `/calendar/events`, `/calendar/events/:id`, `/reminders`, `/reminders/:id/snooze|dismiss`, `/reminders/process-due`, `/briefing`, `/briefing/telegram`
  - Automation & Monitor & Storage: `/automations/workflows`, `/automations/executions`, `/system/status`, `/system/heartbeat`, `/system/alert-telegram`, `/storage/backups`, `/storage/backup`, `/storage/restore-drill`
  - Content & Publishing (in-memory Stage 1): `/content`, `/publishing-jobs`

### B. Gap Endpoint untuk Eksekusi Otonom n8n (`ServiceBearer`)
1. Endpoint operasional (`/briefing`, `/reminders/process-due`, `/system/heartbeat`, `/storage/backup`, `/storage/restore-drill`) saat ini hanya menerima `UserBearer`. Untuk WF-01 s.d. WF-06, diperlukan jalur `/api/v1/internal/*` khusus `N8N_SERVICE_TOKEN` agar n8n tidak memerlukan session cookie user.
2. `automation_jobs` (claim/complete) dan `content_items` / `publishing_jobs` masih berada di `memory-store.mjs`; perlu migrasi ke SQLite agar tahan restart.

### C. Mekanisme Keamanan & Keandalan
- **Authentication**: `Authorization: Bearer <N8N_SERVICE_TOKEN>` (divalidasi dengan `timingSafeTokenEqual`). Webhook lokal n8n memvalidasi `x-anggana-local-secret`.
- **Idempotency & Dedup**: `Idempotency-Key` pada approval decision, task creation, calendar creation, dan publishing jobs; `dedup_key` pada reminders; `update_id` pada Telegram updates.
- **Job Claim & Callback**: Pola `claim` (`limit`, `workerId`) → eksekusi n8n → `complete` (`succeeded` / `failed` + `errorMessage`).

---

## 2. Spesifikasi Node-by-Node Blueprint (WF-01 s.d. WF-06)

### WF-01: Task & Project Automation
- **Trigger**: Schedule (setiap 30 menit) atau Internal Webhook `POST /webhook/internal/task-automation`.
- **Input Schema**: `{ ownerId: string, workerId: string, jobTypes: ['task_deadline_check', 'project_stale_check'] }`.
- **Node Sequence**: `Trigger` → `Claim Jobs (POST /internal/automation-jobs/claim)` → `IF Has Jobs?` → `Evaluate Deadlines / Stale Projects` → `Send Telegram Notice (via Backend)` → `Complete Job (POST /internal/automation-jobs/:id/complete)`.
- **Conditional Branches**: Jika `data.length === 0`, berhenti tanpa noise. Jika gagal, lapor `status: 'failed'`.
- **Retry & Idempotency**: Maks 2 retry (exponential backoff 30s); idempotency per `jobId` + `attemptCount`.
- **Approval**: Tidak memerlukan approval (read-only notification / low-risk).

### WF-02: Daily Briefing & Reminder
- **Trigger**: Schedule Cron `0 7 * * *` (`Asia/Jakarta` 07:00 WIB) untuk Briefing; Schedule setiap 1 menit (atau delegate ke backend timer) untuk Reminder.
- **Input Schema**: `{ ownerId: string, dateWib: string }`.
- **Node Sequence**: `Schedule 07:00 WIB` → `POST /internal/briefing/telegram` → `IF Delivered?` → `Log Success` / `Record System Error & Retry`.
- **Conditional Branches**: Jika `delivered === false` (mis. Telegram timeout), retry terbatas.
- **Retry & Idempotency**: Maks 2 retry; `dedup_key` harian (`briefing:<ownerId>:<YYYY-MM-DD>`) dan `dedup_key` per reminder.
- **Approval**: Tidak memerlukan approval (notifikasi internal ke owner whitelist).

### WF-03: Approval Dispatcher
- **Trigger**: Internal Webhook `POST /webhook/internal/approval-dispatch` (dipanggil backend saat `seedApproval` berisiko `high`/`critical`).
- **Input Schema**: `{ approvalId: string, ownerId: string, actionType: string, riskLevel: string, payloadHash: string, expiresAt: string }`.
- **Node Sequence**: `Webhook` → `Verify Local Secret` → `Format Ringkasan + Inline Keyboard (approval:approve:<id> / approval:reject:<id>)` → `Send Telegram via Backend` → `Respond 200`.
- **Conditional Branches**: Jika secret salah → `Respond 401`.
- **Retry & Idempotency**: Maks 3 retry pengiriman notifikasi; keputusan tetap satu kali via `ApprovalEngine` (`approval_idempotency`).
- **Approval**: Dispatcher hanya mengirim permintaan; eksekusi tetap terkunci sampai owner menekan Approve di Telegram atau Dashboard.

### WF-04: Backup & Storage
- **Trigger**: Schedule Cron `0 2 * * *` (02:00 WIB) atau Manual Trigger.
- **Input Schema**: `{ destinationRoot: string, retentionKeep: 5 }`.
- **Node Sequence**: `Schedule 02:00 WIB` → `POST /internal/storage/backup` → `IF Backup OK?` → `POST /internal/storage/restore-drill` → `IF Drill OK?` → `Update System Record` / `Alert Telegram (Critical)`.
- **Conditional Branches**: Jika backup atau restore drill gagal, **hentikan pruning retensi** dan kirim alert Telegram segera.
- **Retry & Idempotency**: Maks 1 retry setelah 60 detik; setiap backup memiliki folder timestamp unik.
- **Approval**: Tidak memerlukan approval untuk backup rutin; penghapusan manual file aset tetap wajib approval high-risk.

### WF-05: System Health Monitor
- **Trigger**: Schedule setiap 5 menit (`wf-heartbeat.json` yang diperluas).
- **Input Schema**: `{ checkExternalHeartbeat: boolean }`.
- **Node Sequence**: `Every 5 Minutes` → `GET /internal/system/status` → `POST /internal/system/heartbeat` → `IF Any Component critical/offline?` → `POST /internal/system/alert-telegram` (dengan cooldown alert 30 menit).
- **Conditional Branches**: Hanya ping `$env.HEALTHCHECKS_PING_URL` jika seluruh komponen inti (`backend`, `sqlite`, `n8n`) sehat.
- **Retry & Idempotency**: Tanpa retry agresif; cooldown alert mencegah spam Telegram.
- **Approval**: Tidak memerlukan approval.

### WF-06: Content Operations (Draft → Approval → Publish Gate)
- **Trigger**: Claim Job `POST /internal/automation-jobs/claim` (`jobTypes: ['content_validate', 'content_publish']`).
- **Input Schema**: `{ jobId: string, contentItemId: string, platform: string, approvalRequestId: string }`.
- **Node Sequence**: `Claim Job` → `Validate Metadata & Asset` → `GET /approvals/:approvalRequestId` → `IF status === 'approved' AND hashValid?` → `Execute External Publish` → `Complete Job (succeeded)` / `Else Hold (awaiting_approval)` → `Complete Job (failed)`.
- **Conditional Branches**: Jika `approvalRequestId` belum `approved` atau `hashValid === false`, **dilarang memanggil API eksternal** (YouTube/Instagram/TikTok).
- **Retry & Idempotency**: Maks 1 retry untuk upload transient error; `Idempotency-Key` wajib pada `publishing_jobs`.
- **Approval**: **WAJIB (`high`/`critical`)** melalui `ApprovalEngine` sebelum publikasi eksternal apa pun.
