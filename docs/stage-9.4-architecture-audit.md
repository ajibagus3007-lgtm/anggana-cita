# Anggana Cita v1.2b — Stage 9.4: Architecture Audit

## 1. Struktur Tabel & Transaksi Saat Ini (`sqlite-ops-store.mjs`)
- **`automation_jobs`**: Menyimpan `id`, `owner_id`, `job_type`, `payload_json`, `status`, `claimed_by`, `lease_expires_at`, `attempt_count`, `max_attempts`, `idempotency_key`, `result_json`, `error_message`, `notified_at`, `created_at`, `updated_at`.
- **`claimAutomationJobs`**: Sudah atomik menggunakan `BEGIN IMMEDIATE ... COMMIT`.
- **`completeAutomationJob`**: Saat ini hanya mengecek `existing.status === 'succeeded'` untuk replay idempoten, tanpa tabel `callback_idempotency` yang menyimpan `idempotency_key` + `payload_fingerprint`. Akibatnya, callback `failed` yang me-requeue job ke `pending` menghasilkan `409 JOB_NOT_CLAIMED` saat di-replay.

## 2. Titik Kegagalan Antara Telegram API & Database (`server.mjs`)
Pada `POST /api/v1/internal/telegram/notify`:
1. `opsStore.markJobNotified(job.id)` dipanggil **sebelum** `sendTelegramReply()`.
2. Jika `sendTelegramReply()` gagal (`502`), `notified_at` sudah terisi → retry berikutnya dianggap duplikat (`skippedDuplicate: true`) dan notifikasi hilang (**at-most-once**).
3. Sebaliknya, jika `markJobNotified()` dipanggil sesudah `sendTelegramReply()` dan gagal menulis ke SQLite, retry akan mengirim pesan Telegram ganda (**at-least-once**).

## 3. Cara Kerja n8n & Kompatibilitas
- WF-01 (`anggana-wf01-task-project`) saat ini memanggil `/internal/telegram/notify` langsung setelah `Complete Job Succeeded`.
- Kolom `notified_at` pada `automation_jobs` tetap dipertahankan demi kompatibilitas mundur.
- Backup script (`script/backup-local.ps1`) menggunakan `VACUUM INTO` sehingga penambahan tabel `notification_outbox` dan `callback_idempotency` otomatis ikut ter-snapshot tanpa perubahan script.
