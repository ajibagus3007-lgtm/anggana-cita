# Anggana Cita v1.2b — Stage 9.4: Implementation Report

## 1. Skema Baru (`data/anggana-local.sqlite`)
1. **`notification_outbox`**: `id`, `owner_id`, `event_type`, `idempotency_key` (UNIQUE per `owner_id`), `payload_json`, `status` (`pending` | `claimed` | `delivered` | `failed`), `attempt_count`, `max_attempts`, `next_attempt_at`, `claimed_by`, `lease_expires_at`, `delivered_at`, `last_error`, `created_at`, `updated_at`.
2. **`automation_job_callbacks`**: `id`, `job_id`, `idempotency_key`, `payload_fingerprint`, `response_status`, `response_json`, `created_at` (`UNIQUE(job_id, idempotency_key)`).
- Kolom `notified_at` pada `automation_jobs` tetap dipertahankan (non-destruktif).

## 2. Internal API Baru (`ServiceBearer` Only)
- `POST /api/v1/internal/notification-outbox/claim` — Klaim atomik (`BEGIN IMMEDIATE`) berdasar `next_attempt_at <= now`.
- `POST /api/v1/internal/notification-outbox/:id/complete` — Validasi kepemilikan lease, menandai `delivered`.
- `POST /api/v1/internal/notification-outbox/:id/fail` — Exponential backoff (`30s * 2^(attempt-1)`, cap `900s`) hingga `max_attempts`.
- `POST /api/v1/internal/notification-outbox/reconcile` — Rekonsiliasi lease outbox yang kedaluwarsa.
- `POST /api/v1/internal/automation-jobs/:jobId/complete` — Menyimpan `automation_job_callbacks` (idempoten + `409 CALLBACK_PAYLOAD_MISMATCH`) dan membuat `notification_outbox` dalam transaksi SQLite yang sama.

## 3. Perubahan WF-01 (`anggana-wf01-task-project`)
- File: `automation/n8n-workflows/wf-task-project-automation.json` (`active: 1`, `18` node).
- Menambahkan `Idempotency-Key` pada `Complete Job Succeeded` / `Complete Job Failed`, memicu `outboxEvent` dalam transaksi backend, lalu `Claim Outbox` → `Deliver Outbox Telegram` → `Complete Outbox` / `Fail Outbox`.

## 4. Hasil Pengujian & Backup
- **Pre-Migration Backup**: `anggana-backup-20261216-160149` (`VACUUM INTO`, 20 file SHA-256 verified, `PRAGMA integrity_check`: `ok`).
- **Full Test Suite (`npm test`)**: **47/47 lulus** (`44/44` backend termasuk **T1–T14** di `apps/backend/test/stage94-outbox.test.mjs` + `3/3` poller).
- **Status T1–T14**:
  - T1–T4, T6–T14: **PASS**
  - T5 (Telegram berhasil + DB `complete` gagal): **PASS (at-least-once resend confirmed; lihat known limitations)**.
