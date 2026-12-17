# Implementation Checklist — Stage 1 & Stage 2 (Anggana Cita v1.2b)

**Tanggal:** 16 Desember 2026  
**Baseline:** Stage 0 Audit selesai; Node `v24.24.0` LTS + `n8n@2.50.12` terpasang permanen dan terverifikasi; fondasi kode `apps/backend` & `automation/telegram-poller` telah dibuat dan lulus `7/7` unit/integration tests.

---

## A. Verifikasi Pascainstalasi n8n (Lulus)

| Pemeriksaan | Hasil Terverifikasi | Status |
|---|---|---|
| **n8n Version** | `2.50.12` (`C:\tools\n8n`, runtime Node `v24.24.0` LTS) | PASS |
| **Startup Behavior** | Scheduled Task `AngganaN8n` (`AtLogOn`, hidden VBS wrapper, `LastTaskResult: 0`) | PASS |
| **Port & Health** | Listening pada port `5678` (PID `10000`), `GET http://127.0.0.1:5678/healthz` -> `HTTP 200 {"status":"ok"}` | PASS |
| **Encryption Key** | `~/.n8n/config` ada (`len=22`), cocok dengan `.env` `N8N_ENCRYPTION_KEY` (`Key match: True`) | PASS |

---

## B. Status Pekerjaan (Selesai vs Pending)

### Sudah Selesai
- [x] Stage 0 Audit (`environment-audit.md`, `dependency-check.md`, `implementation-readiness.md`)
- [x] Pembersihan SSD `C:\` & arsip `output` media (`kibulogi`, `Podcast TOS`) ke `D:\MediaArchive`
- [x] Backup awal ke `D:\AngganaBackup` + restore drill pertama (`[PASS]`)
- [x] Pengamanan kredensial dari `.env.example` ke `.env` + sanitasi `.env.example`
- [x] Verifikasi konektivitas bot `@AngganaCita_bot` (`getMeOk: true`, `webhookUrlSet: false`)
- [x] Instalasi permanen Node `v24.24.0` LTS (`C:\tools\node24`) + `n8n@2.50.12` (`C:\tools\n8n`) + auto-start `AngganaN8n`
- [x] Inisialisasi Git + `.gitignore` + `supabase/migrations/0001_initial_schema.sql` + `supabase/rls-verification.sql`
- [x] Fondasi `apps/backend` (approval engine, SHA-256 `payload_hash`, AES-256-GCM Family Compass, API `/api/v1` inti, `4/4` tests pass)
- [x] Fondasi `automation/telegram-poller` (`node:sqlite` WAL durable queue, `getWebhookInfo` guard, `getUpdates`, whitelist, retry forwarder, `3/3` tests pass)
- [x] Template workflow modular `automation/n8n-workflows/wf-telegram-inbound.json` & `wf-heartbeat.json`

### Masih Pending
- [ ] Setup akun owner pertama kali di UI `n8n` (`http://127.0.0.1:5678`)
- [ ] Pembuatan project Supabase (free tier) + eksekusi migrasi & uji RLS
- [ ] Penyambungan `apps/backend` ke Supabase Postgres & Auth JWT (saat ini masih `memory-store` untuk dev/test)
- [ ] Uji live end-to-end Telegram Long Polling -> SQLite spool -> local `n8n` webhook -> Backend `/internal/telegram-updates`
- [ ] Backup ulang ke `D:\` setelah `~/.n8n` berisi akun & workflow aktif

---

## C. Checklist Implementasi Stage 1 — Core Foundation, Auth, RLS & Backup

1. **Supabase Project & Schema (Cloud Free Tier)**
   - [ ] Buat project Supabase baru dan isi `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, dan `DATABASE_URL` di `.env` (jangan pernah di-commit).
   - [ ] Terapkan `supabase/migrations/0001_initial_schema.sql` ke database non-produksi.
   - [ ] Jalankan `supabase/rls-verification.sql` dan pastikan Owner B melihat `0` baris milik Owner A serta `0` baris di `telegram_updates`.
2. **Backend Auth & Persistence (`apps/backend`)**
   - [ ] Tambahkan verifier JWT Supabase Auth untuk route user (`/api/v1/*`) agar `user.id` berasal dari JWT valid, bukan header/dev token.
   - [ ] Buat repository adapter Postgres/Supabase (`apps/backend/src/store/supabase-store.mjs`) untuk menggantikan `memory-store.mjs` saat `SUPABASE_SERVICE_ROLE_KEY` aktif.
   - [ ] Pastikan `ServiceBearer` (`N8N_SERVICE_TOKEN`) hanya diterima di `/api/v1/internal/*` dan ditolak di route user.
   - [ ] Verifikasi pencatatan `audit_logs` untuk setiap operasi create/update/approval tanpa menyimpan raw secret.
3. **Backup & Restore Drill (Termasuk `~/.n8n`)**
   - [ ] Jalankan `.\script\backup-local.ps1 -DestinationRoot "D:\AngganaBackup"` setelah `~/.n8n` terkonfigurasi.
   - [ ] Jalankan `.\script\restore-drill.ps1` pada folder backup terbaru dan verifikasi `PASS` (DB + `~/.n8n` + `N8N_ENCRYPTION_KEY` + `.env` keys).

---

## D. Checklist Implementasi Stage 2 — Telegram Long Polling Adapter & Local n8n Handoff

*Prinsip arsitektur yang dipertahankan: Node.js Poller lokal (`getUpdates`) + SQLite durable queue (`node:sqlite` WAL) + local-only `n8n` Webhook node (`127.0.0.1:5678/webhook/telegram-inbound`). Dilarang memakai n8n Telegram Trigger node.*

1. **Konfigurasi Awal n8n & Workflow**
   - [ ] Buka `http://127.0.0.1:5678` di browser dan selesaikan setup akun owner lokal.
   - [ ] Import `automation/n8n-workflows/wf-telegram-inbound.json` dan `wf-heartbeat.json` (pastikan tidak ada Telegram Trigger node dan tidak ada secret hard-coded).
   - [ ] Aktifkan (*Active*) kedua workflow di n8n.
2. **Operasionalisasi Telegram Long Polling Adapter (`automation/telegram-poller`)**
   - [ ] Pastikan `apps/backend` berjalan lokal di `http://127.0.0.1:3000` (atau port terkonfigurasi `APP_URL`).
   - [ ] Jalankan adapter melalui `.\script\start-poller.ps1` (yang membaca `.env` dan menyimpan queue ke `./data/telegram-poller.sqlite`).
   - [ ] Verifikasi log startup: `getWebhookInfo` bersih (`webhookUrlSet: false`), mode WAL aktif, dan `next_offset` tersimpan di `poller_state`.
   - [ ] Lengkapi balasan Telegram ack untuk perintah low-risk (mis. `@aji status` atau ping) pada workflow `wf-telegram-inbound` (gunakan n8n HTTP Request ke Telegram `sendMessage` memakai credential store n8n, bukan Telegram Trigger).
3. **Uji Ketahanan & Acceptance Tests Stage 2**
   - [ ] **Uji Whitelist:** kirim pesan dari akun Telegram non-whitelist -> tercatat `rejected` di SQLite, tidak diteruskan ke n8n.
   - [ ] **Uji Offline n8n:** hentikan `AngganaN8n` sementara -> kirim pesan ke `@AngganaCita_bot` -> pastikan pesan tersimpan `queued`/`failed` di SQLite -> nyalakan `AngganaN8n` kembali -> pastikan pesan otomatis ter-forward (`2xx`) tanpa hilang.
   - [ ] **Uji Restart Poller & Deduplikasi:** restart poller -> pastikan `next_offset` tidak mengulang update lama dan `update_id` duplikat ditolak (`duplicate: true` di `/internal/telegram-updates`).
   - [ ] **Uji Heartbeat:** konfigurasikan `HEALTHCHECKS_PING_URL` di `.env` dan verifikasi ping berkala dari poller / `wf-heartbeat`.
4. **Auto-Start Production Readiness (Opsional setelah POC lulus)**
   - [ ] Daftarkan `AngganaBackend` dan `AngganaPoller` ke Windows Task Scheduler (mengikuti pola `AngganaN8n`) agar seluruh pipeline lokal hidup otomatis saat login Windows.
