# Anggana Cita v1.2b — Stage 9.4: Migration Plan

## 1. Prinsip Migrasi Aman (Idempotent & Non-Destructive)
- Menggunakan `CREATE TABLE IF NOT EXISTS` dan `CREATE INDEX IF NOT EXISTS` pada `data/anggana-local.sqlite`.
- **Tidak menghapus** kolom `notified_at` pada `automation_jobs` maupun mengubah data Family Compass / user yang sudah ada.
- Dapat dijalankan ulang berkali-kali secara aman saat `SqliteOpsStore` diinisialisasi.

## 2. Tabel Baru
1. **`notification_outbox`**:
   - Fields: `id`, `owner_id`, `event_type`, `idempotency_key` (UNIQUE per `owner_id`), `payload_json`, `status` (`pending` | `claimed` | `delivered` | `failed`), `attempt_count`, `max_attempts`, `next_attempt_at`, `claimed_by`, `lease_expires_at`, `delivered_at`, `last_error`, `created_at`, `updated_at`.
2. **`automation_job_callbacks`**:
   - Fields: `id`, `job_id`, `idempotency_key`, `payload_fingerprint`, `response_status`, `response_json`, `created_at`.
   - `UNIQUE(job_id, idempotency_key)` untuk replay deterministik dan deteksi mismatch fingerprint (`409 CALLBACK_PAYLOAD_MISMATCH`).

## 3. Rollback Plan
Karena migrasi bersifat aditif murni (hanya menambah 2 tabel baru), rollback cukup mengembalikan snapshot SQLite pra-migrasi hasil `VACUUM INTO` jika diperlukan.
