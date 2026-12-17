# Dependency Check — Anggana Cita v1.2b (Stage 0)

**Tanggal:** 16 Desember 2026  
**Scope:** Audit kebutuhan dependensi untuk Telegram Long Polling Adapter (`automation/telegram-poller`), n8n lokal, serta komponen inti Web/Backend (`apps/web`, `apps/backend`).  
**Catatan:** Belum ada paket yang diinstal secara otomatis selama Stage 0.

---

## 1. Telegram Long Polling Adapter (`automation/telegram-poller`)

Arsitektur yang dikunci: **Node.js Long Polling (`getUpdates`) + SQLite durable queue (`database/telegram-poller-queue.sql`) + handoff HTTP ke local-only n8n webhook (`http://127.0.0.1:5678/webhook/telegram-inbound`)**.

| Kebutuhan | Kandidat Utama | Alternatif | Audit Kesiapan di Host Ini | Rekomendasi |
|---|---|---|---|---|
| **Runtime** | Node.js `v26.13.1` | - | Sudah terpasang | Gunakan ESM (`.mjs` atau TypeScript compiled) |
| **SQLite Driver** | **`node:sqlite` (`DatabaseSync`)** | `better-sqlite3`, `sql.js` | `node:sqlite` **sudah built-in** di Node `v26.13.1`. `better-sqlite3` gagal/berisiko karena `vswhere.exe` & `cl.exe` **tidak ada** dan disk sisa hanya `7.76 GB` | **Gunakan `node:sqlite` (`DatabaseSync`)** — zero native build, zero extra disk, mendukung `WAL` & transaksi sinkron |
| **Telegram API & HTTP Client** | **`fetch` bawaan Node.js** (`undici`) | `telegraf`, `grammy`, `undici` eksplisit | `fetch` & `AbortController` **sudah built-in** di Node `v26.13.1`; `api.telegram.org` terjangkau | **Gunakan `fetch` native** agar kontrol eksplisit atas `getWebhookInfo`, `deleteWebhook`, `getUpdates?timeout=30`, dan aturan "commit SQLite sebelum advance offset" terjaga penuh |
| **Env & Config** | `node --env-file` atau `dotenv` | `dotenv` | `dotenv` sangat ringan (~80 KB), kompatibel lintas OS | `dotenv` + validasi ketat saat startup |
| **Validasi Schema Payload** | `zod` (opsional) | Validasi manual tipe | Ringan, menjaga kontrak `/internal/telegram-updates` | `zod` untuk config & payload inbound |
| **TypeScript / Dev Runner** | `typescript` + `tsx` (devDependency) | Pure JS + JSDoc + `node --check` | Perlu jaga jejak disk karena free space `7.76 GB` | `typescript` minimal atau JS + `checkJs` / `tsc` |

**Verifikasi Wajib pada Stage 2 POC:**
1. Uji `DatabaseSync` dengan `PRAGMA journal_mode = WAL;` dan `BEGIN IMMEDIATE ... COMMIT` untuk menyimpan batch `telegram_updates` + `poller_state.next_offset` secara atomik.
2. Cek apakah `node:sqlite` di Node `v26.13.1` memunculkan `ExperimentalWarning` atau sudah stabil, serta perilaku penguncian file di Windows saat proses restart.

---

## 2. n8n Local Automation

| Komponen | Kebutuhan di Spec | Status Host Saat Ini | Rekomendasi |
|---|---|---|---|
| **n8n Engine** | Instalasi lokal stabil di laptop (tanpa Docker/WSL) | Belum terpasang permanen; proses `npx n8n` sementara terdeteksi, port `5678` belum aktif | Instalasi lokal terkelola (prefix npm lokal/global permanen, bukan `npx` ad-hoc) dengan `N8N_USER_FOLDER`, `N8N_HOST=127.0.0.1`, `N8N_PORT=5678`, dan `N8N_ENCRYPTION_KEY` yang dicadangkan |
| **Node Compatibility** | `n8n@2.50.12` mensyaratkan `engines.node >= 24.0.0` | Host memakai Node `v26.13.1` | Uji smoke test workflow Webhook -> HTTP Request -> Respond di Node `v26.13.1` setelah persetujuan instalasi |
| **Telegram Trigger Node** | **DILARANG** dipakai untuk bot ini (`integration-spec.md` §1) | N/A | Wajib pakai **Webhook node** (`POST /webhook/telegram-inbound`) yang hanya menerima dari `127.0.0.1` + header secret |

---

## 3. Web UI & Backend (`apps/web`, `apps/backend`)

| Komponen | Usulan Spec (`prd.md` / `openapi.yaml` / `design-tokens.json`) | Status Host & Catatan |
|---|---|---|
| **Frontend Framework** | Next.js + TypeScript (Vercel) | Belum ada `package.json` di `apps/web`. Referensi versi di sibling `dikaji-motion-studio`: Next `16.4.6`, React `19.3.0`, Tailwind CSS v4 |
| **Database & Auth** | PostgreSQL + Auth + RLS (Supabase-compatible) | `schema.sql` sudah tersedia (19 tabel + RLS). Belum ada project Supabase terkonfirmasi dan `supabase` CLI belum terpasang |
| **Icon Set** | Lucide (`asset-manifest.md`: `lucide-react`) | Belum terpasang |
| **Typography** | `Plus Jakarta Sans`, `Inter`, `JetBrains Mono` (`design-tokens.json`) | Belum dikonfigurasi (`next/font/google` atau aset lokal) |
| **OpenAPI Validator & Test Runner** | Validator OpenAPI 3.1 + unit/integration test (`vitest` / `node:test`) | Belum terpasang; `node:test` sudah built-in di Node `v26.13.1` untuk kebutuhan ringan |
| **Deployment CLIs** | `vercel` CLI, `supabase` CLI, `gh` CLI | Belum terpasang di mesin lokal |

---

## 4. Ringkasan Kesiapan Dependensi

- **Siap langsung tanpa build tools berat:** Telegram Long Polling Adapter bisa dibangun sangat ramping menggunakan **Node.js `v26.13.1` native (`node:sqlite` + `fetch` + `node:crypto`)** tanpa memerlukan Visual Studio C++ Build Tools.
- **Belum siap / perlu persetujuan instalasi:** `n8n` lokal permanen, paket npm untuk `apps/web` / `apps/backend`, dan CLI pendukung (`supabase`, `vercel`, `sqlite3` jika ingin inspeksi manual via CLI).
