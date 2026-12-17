# Anggana Cita v1.2b — Stage 6: Daily Operations

## 1. Ringkasan Implementasi
Stage 6 menghadirkan pusat operasional harian pada `data/anggana-local.sqlite` (`SqliteOpsStore`) dengan zona waktu standar `Asia/Jakarta`:
- **Calendar & Agenda** (`/calendar`): Tampilan `daily`, `weekly`, dan `monthly`, CRUD agenda lokal dengan `Idempotency-Key`, serta antarmuka status Google Calendar (`disconnected` apabila OAuth token belum dikonfigurasi, tanpa menyimpan token di browser).
- **Daily Briefing**: Agregasi faktual dari agenda hari ini, maksimal 3 prioritas task, overdue tasks, project milestones, pending approvals, dan system warnings. Mendukung refresh manual di dashboard dan pengiriman ringkasan HTML ke Telegram (`POST /api/v1/briefing/telegram` / `@aji briefing`).
- **Reminder Engine**: Penjadwalan pengingat sekali, harian (`daily`), atau mingguan (`weekly`) dengan deduplikasi `dedup_key` di SQLite agar tidak terkirim ulang setelah restart, batas retry (`max_attempts = 3`), serta aksi `snooze` dan `dismiss`.

## 2. Tabel SQLite Baru
- `calendar_events` (`id`, `owner_id`, `title`, `description`, `start_at`, `end_at`, `timezone`, `all_day`, `source`, `external_event_id`, `idempotency_key`, `status`, `created_at`, `updated_at`)
- `reminders` (`id`, `owner_id`, `target_type`, `target_id`, `title`, `message`, `remind_at`, `timezone`, `recurrence`, `status`, `attempt_count`, `max_attempts`, `last_attempt_at`, `delivered_at`, `snoozed_until`, `dedup_key`, `last_error`, `created_at`, `updated_at`)

## 3. Endpoint & Command Telegram
- `GET/POST /api/v1/calendar/events`, `PATCH/DELETE /api/v1/calendar/events/:eventId`, `GET /api/v1/calendar/google-status`
- `GET /api/v1/briefing`, `POST /api/v1/briefing/telegram`
- `GET/POST /api/v1/reminders`, `POST /api/v1/reminders/:id/snooze`, `POST /api/v1/reminders/:id/dismiss`, `POST /api/v1/reminders/process-due`
- Telegram: `@aji today`, `@aji agenda`, `@aji briefing`, `@aji reminders`

## 4. Fitur yang Belum Diaktifkan
- **Sinkronisasi Google Calendar Live**: Berstatus `disconnected` karena OAuth client/token kalender belum dikonfigurasi oleh owner.
