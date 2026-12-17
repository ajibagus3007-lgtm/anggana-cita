# Anggana Cita v1.2b — Dashboard Readiness Audit (Stage 0)

**Tanggal Audit:** 16 Desember 2026  
**Scope:** Audit kesiapan spesifikasi dan repository aktual sebelum implementasi Adaptive Dashboard (`apps/web`).  
**Status:** Audit & dokumentasi saja (belum ada instalasi framework frontend atau penulisan kode UI).

---

## 1. Document Audit (Spesifikasi v1.2b)

### 1.1 Functional Requirements (PRD v1.2b)
- **P0 (Wajib MVP):**
  - `FR-01` Authentication (login privat, sesi aman, seluruh data terikat `owner_id`).
  - `FR-02` Home (maksimal 3 task utama, pending approvals, system status, ringkasan agenda/Daily Briefing, prompt cepat `@aji`).
  - `FR-03` Projects & Tasks (CRUD proyek & task, filter status/prioritas/deadline/relasi proyek).
  - `FR-04` Approval Center (preview tindakan immutable, approve/reject, payload hash, expiry, one-time use).
  - `FR-05` Automation Hub (antrean job, claim/lease, retry terbatas, audit status).
  - `FR-06` Content Operations (metadata, AI label, validasi media, pilot YouTube).
  - `FR-07` System Monitor (health n8n/poller/platform, external heartbeat, failed-job alert).
- **P1:** `FR-08` Personal Assistant (`@aji` chat/agent), `FR-09` Structured Memory, `FR-10` Family Compass (terenkripsi, `ai_access_allowed=false` default), `FR-11` Universal Inbox (`new`, `ready`, `needs_fix`), `FR-12` Storage & Backup.
- **P2:** `FR-13` Knowledge Base, `FR-14` Analytics read-only.

### 1.2 Dashboard Information Architecture & Responsive Behavior (`design.md`)
- **Navigasi Utama (9 tujuan):** `Home`, `Assistant`, `Projects`, `Family Compass`, `Inbox & Approval`, `Automation`, `Knowledge Base`, `Storage`, `System Monitor` (plus pengaturan akun/sistem terpisah).
- **Desktop (`>= 1024px`):** Sidebar tetap + top bar (identitas halaman, quick action/search, notifikasi, profil) + konten grid responsif + panel sekunder kontekstual.
- **Tablet (`768px–1023px`):** Collapsible sidebar + grid 2 kolom bila ruang cukup.
- **Mobile (`<= 767px`):** Satu kolom, bottom navigation untuk tujuan utama, sidebar menjadi drawer, tabel kompleks menjadi list/card, approval detail memakai halaman penuh atau bottom sheet.
- **Component Inventory (12 komponen inti):** `Button`, `Card`, `Status badge`, `Task row`, `Approval card`, `Media preview`, `Progress indicator`, `Empty state`, `Alert/toast`, `Modal/bottom sheet`, `Navigation item`, `Form field`.

### 1.3 Data Entities, API, Design Tokens, & Assets
- **ERD (`erd.md` & `schema.sql`):** 19 tabel (`profiles`, `projects`, `tasks`, `memories`, `family_members`, `family_private_records`, `conversations`, `messages`, `assets`, `inbox_items`, `content_items`, `platform_accounts`, `approval_requests`, `publishing_jobs`, `automation_jobs`, `automation_runs`, `integrations`, `telegram_updates`, `audit_logs`, `ai_usage_logs`) dengan RLS `owner_id = auth.uid()`.
- **OpenAPI (`openapi.yaml`):** Mendefinisikan `/healthz`, `/dashboard/summary`, `/projects`, `/tasks`, `/approvals`, `/content`, `/publishing-jobs`, dan `/internal/*`. Belum mencakup endpoint `memories` (yang sudah dibuat di backend lokal), `conversations`/`messages`, `inbox_items`, `family_compass`, `assets`, dan `system/monitor`.
- **Design Tokens (`design-tokens.json` vs `design.md`):**
  - `design-tokens.json`: brand `#6256D9`, background `#F7F6F3`, surface `#FFFFFF`, textPrimary `#25243A`, typography `Plus Jakarta Sans` / `Inter` / `JetBrains Mono`, breakpoints `767 / 768 / 1024 / 1440`.
  - Selisih kecil dengan `design.md` §8.1 (`#6657D9`, `#F7F7FB`, `#24243A`) perlu dikunci memakai `design-tokens.json` sebagai single source of truth sebelum coding UI.
- **Assets (`asset-manifest.md`):** Brand SVG (`logo-primary.svg`, `logo-mark.svg`, `app-icon.png`), ilustrasi WebP, avatar netral, ikon Lucide (`lucide-react`). Seluruh folder `assets/*` saat ini masih kosong (`.gitkeep`).

---

## 2. Existing Repository Audit (Kondisi Aktual)

| Komponen | Kondisi Aktual Teramati |
|---|---|
| **Struktur & Runtime** | Monorepo npm workspaces (`apps/backend`, `automation/telegram-poller`). Node.js `v26.13.1` (backend/poller) + `v24.24.0` LTS (`n8n`). Sisa disk `C:\`: **`13.81 GB`** free. |
| **Backend & API** | `apps/backend/src/server.mjs` berjalan aktif di `127.0.0.1:3000`. Endpoint aktif: `/api/v1/healthz`, `/dashboard/summary`, `/projects` (GET/POST), `/tasks` (GET/POST/PATCH), `/approvals` (GET/GET:id/POST decision), `/content` (GET/POST), `/publishing-jobs` (GET/POST), `/memories` (GET/POST/DELETE/bootstrap/proposals/approve/reject), `/internal/*`. `28/28` tests lulus. |
| **Database & Memory** | Structured Memory sudah persisten di `data/anggana-local.sqlite` (`SqliteMemoryAdapter`, `19` memori aktif). Namun `projects`, `tasks`, `approvals`, `content_items`, `publishing_jobs`, `conversations`, `messages` masih memakai `createMemoryStore()` (hilang saat restart) karena **Supabase cloud belum dibuat/dihubungkan** (`.env` Supabase vars masih placeholder). |
| **Authentication** | `server.mjs` saat ini memakai resolver `dev-user:<id>` pada `APP_ENV=development` (tidak ada Supabase JWT verification atau halaman login browser). |
| **Telegram & n8n** | Telegram Long Polling adapter (`node:sqlite` WAL) + `n8n@2.50.12` (`127.0.0.1:5678`, workflow `anggana-telegram-inbound` aktif) + Hybrid Gemini (`gemini-3.5-flash-lite`) & OpenAI fallback (`Rp50.000` cap) sudah berfungsi live. |
| **Existing Frontend** | `apps/web/src` **kosong** (`.gitkeep` saja). Belum ada `package.json`, `next.config.*`, atau deployment Vercel untuk Anggana Cita. *(Proyek sibling `dikaji-motion-studio` memakai Next.js 16 + React 19 + Tailwind CSS v4 + Supabase SSR, tetapi terpisah dan tidak boleh dibangun ulang.)* |

---

## 3. Technical Decision — Rekomendasi Frontend Stack

Berdasarkan PRD v1.2b, `design-tokens.json`, `C:\` free space `13.81 GB`, dan arsitektur yang sudah berjalan:

1. **Framework:** **Next.js (App Router) + TypeScript** di `apps/web` — sesuai usulan PRD §8.2, target deploy Vercel gratis, dan konsisten dengan ekosistem `dikaji-motion-studio`.
2. **Styling & Design System:** **Tailwind CSS v4 + CSS Variables** yang digenerate/disinkronkan langsung dari `design-tokens.json` (zero hard-coded colors per komponen).
3. **UI Primitives & Icons:** **Lucide Icons (`lucide-react`)** (sesuai `asset-manifest.md`) + komponen primitif aksesibel minimal (atau `@radix-ui/react-dialog` / `tabs` secukupnya agar `node_modules` tetap ringan di SSD).
4. **Auth & Data Client:**
   - **Tahap lokal awal (sebelum Supabase aktif):** Frontend Next.js berkomunikasi melalui **BFF / Next.js Route Handlers** atau proxy lokal ke backend `127.0.0.1:3000/api/v1` (CORS-safe, tidak mengekspos `N8N_SERVICE_TOKEN` ke browser).
   - **Tahap produksi (setelah Supabase aktif):** `@supabase/supabase-js` + `@supabase/ssr` untuk login email/password privat (`owner_id`) dan penerusan user JWT ke backend API.
5. **Pengelolaan Disk:** Jalankan `npm install` di `apps/web` hanya setelah disetujui, dengan pembersihan cache berkala agar sisa ruang `C:\` tetap aman (`>= 10 GB`).
