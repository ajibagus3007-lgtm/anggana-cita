# Implementation Readiness, Risiko, & Rencana Pembangunan — Anggana Cita v1.2b

**Tanggal Audit:** 16 Desember 2026  
**Target Sistem:** Personal Operating System privat (`@aji` / Anggana), single-user (`owner_id`), Telegram Long Polling + SQLite spool + local-only n8n + PostgreSQL/Supabase RLS + Next.js Web Dashboard.

---

## 1. Ringkasan Kesiapan Implementasi (Readiness Scorecard)

| Domain | Kesiapan | Status | Temuan Utama |
|---|---|---|---|
| **Spesifikasi PRD & ERD** | Tinggi | Siap untuk Stage 1 | 19 tabel di `database/schema.sql` konsisten dengan `docs/erd/erd.md` dan `docs/prd/prd.md` |
| **Kontrak API (`openapi.yaml`)** | Parsial | Perlu pelengkapan bertahap | Kontrak P0 inti ada (`/healthz`, `/dashboard/summary`, `/projects`, `/tasks`, `/approvals`, `/content`, `/publishing-jobs`, `/internal/*`), tetapi endpoint `memories`, `family_compass`, `conversations/messages`, `assets`, `inbox_items`, `integrations/heartbeat`, serta `PATCH/DELETE` project & task belum terdefinisi |
| **Design System** | Parsial | Perlu rekonsiliasi token | Ada selisih nilai warna antara `docs/design/design.md` §8.1 dan `design-tokens.json` (contoh primary `#6657D9` vs `#6256D9`, canvas `#F7F7FB` vs `#F7F6F3`) serta brand lock belum final |
| **Host Environment & Disk** | Rendah–Sedang | **Blocker kapasitas & tooling** | Windows 10 + Node `v26.13.1` + Git siap, namun **sisa disk `C:\` hanya `7.76 GB`**, belum ada Git repo di workspace, dan belum ada HDD eksternal |
| **n8n Lokal** | Rendah | Belum operasional | Belum terpasang permanen (`npx n8n` ad-hoc belum aktif di port `5678`); `~/.n8n` & `N8N_ENCRYPTION_KEY` belum disiapkan |
| **Telegram Bot Readiness** | Rendah | Belum ada token & berisiko konflik | Koneksi `api.telegram.org` OK, tetapi `.env` belum ada dan **`TelegramAgentBot` Python sedang aktif polling** di mesin yang sama |
| **DIKAJI & Integrasi Platform** | Belum diaudit mendalam | Terjaga | `dikaji-motion-carousel` & `dikaji-motion-studio` ada di `C:\Projects\`; belum ada kode Anggana Cita yang menyentuh DIKAJI |

**Keputusan Gate Stage 0:** **HOLD instalasi/coding penuh** sampai user menyetujui langkah mitigasi disk, klarifikasi bot Telegram, dan instalasi n8n lokal stabil; **SIAP secara arsitektur** untuk masuk ke Stage 1 setelah prasyarat environment disetujui.

---

## 2. Daftar Risiko & Mitigasi

| ID | Risiko | Dampak | Probabilitas | Mitigasi & Rekomendasi |
|---|---|---|---|---|
| **R-01** | **Kapasitas SSD `C:\` tinggal `7.76 GB`** | Tinggi (instalasi `n8n`, `next`, `node_modules`, atau rendering video gagal / OS melambat) | Tinggi | Bersihkan cache/temp tidak terpakai sebelum instalasi; pasang HDD eksternal untuk arsip media; hindari pemasangan VS Build Tools & Docker/WSL; gunakan `node:sqlite` bawaan Node agar hemat disk |
| **R-02** | **Konflik Telegram `getUpdates` (`409 Conflict`)** | Tinggi (poller gagal menerima update atau pesan dicuri proses lain) | Tinggi | `TelegramAgentBot` (Python) dan `openclaw` aktif di laptop. Gunakan **bot token khusus Anggana Cita** (atau hentikan/migrasikan `TelegramAgentBot` secara eksplisit); selalu cek `getWebhookInfo` & wajibkan `deleteWebhook` sebelum polling |
| **R-03** | **n8n dijalankan via `npx` ad-hoc tanpa konfigurasi persisten** | Tinggi (workflow/kredensial hilang, startup lambat, port `5678` tidak stabil) | Tinggi | Instal n8n secara lokal terkelola, kunci `N8N_USER_FOLDER`, `N8N_HOST=127.0.0.1`, `N8N_ENCRYPTION_KEY`, dan siapkan backup folder `.n8n` sebelum membuat workflow produksi |
| **R-04** | **Ketidaksinkronan jalur `/internal/telegram-updates`** | Sedang (duplikasi state atau status `telegram_updates` tidak sinkron antara SQLite & Postgres) | Sedang | Putuskan satu pemilik penulisan ke Postgres `public.telegram_updates`: disarankan **n8n** memanggil `/internal/telegram-updates` setelah menerima webhook dari Poller (atau Poller yang memanggil sebelum/bersamaan handoff), dan pastikan `update_id` menjadi unique key di kedua sisi |
| **R-05** | **Node.js `v26.13.1` non-LTS & `node:sqlite`** | Sedang (warning eksperimental atau kompatibilitas paket tertentu) | Sedang | Lakukan POC singkat Stage 2 untuk memverifikasi `node:sqlite` (`DatabaseSync` + WAL) dan kompatibilitas runtime `n8n@2.50.12` pada Node `v26.13.1` sebelum membangun fitur lanjutan |
| **R-06** | **Inkonsistensi `design.md` vs `design-tokens.json`** | Rendah–Sedang (UI dibangun memakai warna yang berbeda dari token) | Tinggi | Tetapkan `design-tokens.json` sebagai single source of truth atau sinkronkan keduanya sebelum memulai Stage 5 UI |
| **R-07** | **Ketidaksinkronan `openapi.yaml` vs `schema.sql` & `prd.md`** | Sedang (API backend tidak lengkap saat frontend/n8n membutuhkan endpoint modul P1/P2) | Sedang | Lengkapi `openapi.yaml` secara inkremental per stage (Stage 1 untuk auth/audit/system, Stage 5 untuk memories/family/assistant/inbox/assets) dan validasi dengan OpenAPI 3.1 validator |
| **R-08** | **Belum ada Git & Backup di `c:\Projects\Anggana Cita`** | Tinggi (perubahan blueprint/kode tidak terlacak dan tidak bisa rollback) | Tinggi | Inisialisasi `git init` dengan `.gitignore` ketat (blokir `.env*`, `*.sqlite*`, kredensial, media besar) sebelum penulisan kode pertama |
| **R-09** | **Kesalahan batas `owner_id` & `SUPABASE_SERVICE_ROLE_KEY`** | Kritis (kebocoran data privat Family Compass atau eksekusi tanpa otorisasi) | Rendah–Sedang | Jalankan uji RLS dua user identitas berbeda di Stage 1; isolasi service token hanya untuk backend/n8n/poller lokal; enkripsi `family_private_records` di server dengan `APP_DATA_ENCRYPTION_KEY` terpisah |
| **R-10** | **Typo nama folder `docs/architecure`** | Rendah (broken path jika skrip mengasumsikan `docs/architecture`) | Sedang | Putuskan tetap memakai nama yang ada atau rename satu kali saat `git init` agar konsisten |

---

## 3. Fondasi Arsitektur yang Direkomendasikan (Sesuai Batasan v1.2b)

1. **Workspace & Keamanan Repo:**
   - Git repo lokal dengan `.gitignore` untuk `.env*`, `data/*.sqlite*`, log, dan aset media.
   - Pemisahan tegas secret: Browser hanya menerima `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_ANON_KEY` + user JWT; server backend (`apps/backend` / Next.js Route Handlers), `automation/telegram-poller`, dan `n8n` memakai `ServiceBearer` / `TELEGRAM_LOCAL_WEBHOOK_SECRET` / `SUPABASE_SERVICE_ROLE_KEY` secara terisolasi.
2. **Database Foundation (`database/schema.sql`):**
   - PostgreSQL/Supabase sebagai single source of truth state bisnis, terikat `owner_id` + RLS.
   - Audit log (`audit_logs`) & `approval_requests` (immutable `payload` + `payload_hash` SHA-256 + `expires_at` + one-time consume).
3. **Telegram Long Polling + Durable Spool (`automation/telegram-poller`):**
   - Node.js `v26.13.1` dengan **`node:sqlite` (`DatabaseSync`, WAL mode)** mengimplementasikan `database/telegram-poller-queue.sql`.
   - Urutan transaksi aman: `getWebhookInfo` check (stop jika ada webhook, atau `deleteWebhook` terkendali) -> `getUpdates(timeout=30, allowed_updates=['message','callback_query'])` -> filter whitelist `TELEGRAM_ALLOWED_USER_IDS` & simpan `update_id` + payload ke SQLite dalam transaksi -> baru naikkan `next_offset` -> forward ke `http://127.0.0.1:5678/webhook/telegram-inbound` dengan header secret lokal -> tandai `forwarded` hanya jika HTTP `2xx`, retry dengan backoff jika n8n mati.
4. **Local-Only n8n Execution Engine (`automation/n8n-workflows`):**
   - Bind `127.0.0.1:5678`, memakai Webhook node (bukan Telegram Trigger), memproses workflow modular kecil (inbound router, approval callback handler, job runner, heartbeat).
5. **External Heartbeat & Backup:**
   - Heartbeat berkala dari poller & n8n ke monitor eksternal (`HEALTHCHECKS_PING_URL`) untuk mendeteksi laptop tidur/mati sebelum batas retensi Telegram 24 jam terlewati.
   - Backup terverifikasi (restore drill wajib) mencakup database Postgres, SQLite state, workflow JSON n8n, `.n8n` encryption key, dan `APP_DATA_ENCRYPTION_KEY`.

---

## 4. Susunan Langkah Pembangunan Bertahap (Stage-by-Stage Plan)

### Stage 0 — Environment Remediation & Gate Persetujuan (Sekarang, menunggu konfirmasi user)
1. Konfirmasi pembersihan disk `C:\` (target aman minimal 15–20 GB ruang kosong) dan status HDD eksternal / Google Drive backup.
2. Konfirmasi strategi Bot Telegram (buat bot baru khusus Anggana Cita via BotFather atau hentikan `TelegramAgentBot` lama agar bebas konflik polling).
3. Setujui instalasi permanen `n8n` lokal (tanpa Docker/WSL), penentuan provider Postgres/Auth (mis. Supabase free tier), serta inisialisasi `git init` di `c:\Projects\Anggana Cita`.
4. Rekonsiliasi cepat `design-tokens.json` vs `docs/design/design.md` dan klarifikasi kepemilikan endpoint `/internal/telegram-updates`.

### Stage 1 — Core Foundation, Database, Auth, Security & Backup Drill
1. Inisialisasi Git + `.gitignore` + monorepo/package workspace (`apps/backend`, `apps/web`, `automation/telegram-poller`).
2. Audit dan siapkan migrasi `database/schema.sql` pada project Postgres/Supabase non-produksi; verifikasi seluruh RLS policy menggunakan minimal 2 identitas test user.
3. Bangun fondasi API inti (`apps/backend` atau Next.js API `/api/v1`) dengan validasi OpenAPI 3.1: `/healthz`, auth JWT verification, `/internal/*` service-token guard, `audit_logs` helper, dan approval engine (`payload_hash` SHA-256 server-side recompute, expiry check, one-time atomic consume dengan `Idempotency-Key`).
4. Siapkan skrip backup + jalankan **1x restore drill** (database + encryption keys + config) sebelum lanjut.

### Stage 2 — Telegram Long Polling Spike & Local n8n Handoff
1. Instal & konfigurasi `n8n` lokal permanen di `127.0.0.1:5678` (backup `N8N_ENCRYPTION_KEY`).
2. Implementasikan `automation/telegram-poller` menggunakan Node.js `v26.13.1` + `node:sqlite` (`database/telegram-poller-queue.sql`):
   - Startup guard (`getWebhookInfo`, `deleteWebhook` hanya jika disetujui/mode migrasi, tanpa `drop_pending_updates=true`).
   - Long polling loop + durable SQLite write sebelum advance `offset`.
   - Whitelist user ID + retry queue ke `http://127.0.0.1:5678/webhook/telegram-inbound`.
3. Buat workflow n8n modular pertama: `wf-telegram-inbound` (Webhook -> verifikasi secret lokal -> deduplikasi `update_id` -> persist/forward ke backend -> balas ack Telegram untuk perintah low-risk) dan `wf-heartbeat`.
4. Uji ketahanan: kirim pesan saat n8n mati (verifikasi antrean SQLite terkirim saat n8n hidup), kirim `update_id` duplikat, restart poller, dan uji approval callback stale/expired.

### Stage 3 — Content Operations Pilot (YouTube) & Monitoring
1. Audit akses Google Drive & YouTube Data API OAuth di Google Cloud Console (verifikasi kuota harian `videos.insert`).
2. Implementasikan `content_items`, validator metadata/media (ukuran, MIME, durasi, rasio, AI label), dan `publishing_jobs` idempotent.
3. Buat approval schedule (06.00 WIB kartu utama, 08.00 reminder, 09.00 cutoff -> `missed_approval`) serta workflow YouTube upload (`privacyStatus=private` + `publishAt`) + **reconciliation check** (anti blind-retry saat status `uploading`/unknown).
4. Aktifkan System Monitor (`/healthz`, status poller, n8n, heartbeat eksternal) dan jalankan pilot 14 hari.

### Stage 4 — DIKAJI Audit Integration & Platform Readiness (Instagram / TikTok)
1. Audit alur existing `dikaji-motion-carousel` / `dikaji-motion-studio` dan akses Google Drive/YAML **tanpa membangun ulang DIKAJI**; hubungkan hanya sebagai referensi aset/registrasi status jika aman.
2. Tambahkan readiness flag untuk Instagram (Instagram Login API permissions + live test) dan TikTok (Content Posting API + Creator Info + audit scope `video.publish`); pertahankan manual task fallback sebagai default sampai izin lolos.

### Stage 5 — Web Dashboard & Modul Personal OS (`apps/web`)
1. Implementasikan design system tokens (`design-tokens.json`) dan responsive shell (desktop sidebar + mobile bottom navigation) untuk **Home**, **Projects & Tasks**, dan **Approval Center** (P0).
2. Lengkapi endpoint API & UI modul P1: **Personal Assistant** (`@aji`), **Structured Memory**, **Universal Inbox**, **Storage & Backup view**, dan **Family Compass** (dengan enkripsi AES-256-GCM server-side untuk `family_private_records` + `ai_access_allowed = false` default).
3. Uji end-to-end desktop & mobile, aksesibilitas keyboard/kontras, dan privacy isolation tests.

### Stage 6 — Knowledge Base, Analytics Read-Only & AI Provider Router
1. Tambahkan Knowledge Base search (`FR-13`) dengan scope `owner_id`.
2. Tambahkan AI Provider Router terukur dengan pencatatan ke `ai_usage_logs` (token, latensi, estimasi biaya, blokir data Family Compass).
3. Tambahkan Analytics read-only (`FR-14`) sesuai data resmi dari API platform.
