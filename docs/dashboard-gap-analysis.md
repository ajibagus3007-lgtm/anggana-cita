# Anggana Cita v1.2b — Dashboard Gap Analysis

**Tanggal:** 16 Desember 2026  
**Acuan:** `prd.md`, `design.md`, `openapi.yaml`, `schema.sql`, `design-tokens.json`, dan kondisi aktual repository.

| Area / Requirement | Prioritas | Status | Bukti File / Endpoint Aktual | Dependency | Rekomendasi Implementasi |
|---|---|---|---|---|---|
| **App Shell & Responsive Nav** | P0 | `missing` | `apps/web/src/.gitkeep` (belum ada UI) | Next.js + `design-tokens.json` | Bangun layout shell: desktop sidebar, top bar, mobile bottom nav + drawer |
| **Design Tokens & Assets** | P0 | `partial` | `design-tokens.json` ada; `assets/*` kosong; selisih warna dengan `design.md` | Design lock & `lucide-react` | Kunci `design-tokens.json` ke CSS variables; tambahkan SVG/WebP minimal |
| **Authentication & Session (`FR-01`)** | P0 | `partial` | `server.mjs` hanya punya `dev-user:<id>` dev mode; Supabase `.env` masih placeholder | Supabase Auth project + `@supabase/ssr` | Siapkan Supabase Auth + login page + middleware session; verifikasi JWT di backend |
| **Home Dashboard (`FR-02`)** | P0 | `partial` | Backend `GET /api/v1/dashboard/summary` ada (`memory-store`); UI `missing` | App Shell, Auth, Tasks, Approvals, Monitor | Bangun Home card: Hero greeting, prompt `@aji`, max 3 top tasks, pending approvals, Daily Briefing, system status |
| **Task Management (`FR-03`)** | P0 | `partial` | Backend `GET/POST /tasks`, `PATCH /tasks/:id` (`memory-store`); `DELETE` belum ada; UI `missing` | Auth, Postgres persistence | Tambah `DELETE /tasks/:id` jika perlu, hubungkan ke Postgres, bangun Task list + filter + quick actions |
| **Project Management (`FR-03`)** | P0 | `partial` | Backend `GET/POST /projects` (`memory-store`); `PATCH` belum ada; UI `missing` | Auth, Postgres persistence | Tambah `PATCH /projects/:id`, hubungkan ke Postgres, bangun Project cards & detail |
| **Approval Center (`FR-04`)** | P0 | `partial` | Backend `approval-engine.mjs` + `GET/POST /approvals` (`memory-store`); UI `missing` | Auth, `payload_hash` preview | Bangun Approval cards (immutable preview, risk badge, expiry/stale state, one-time approve/reject) |
| **Assistant Interface (`FR-08`)** | P1 | `partial` | Backend AI Brain Hybrid + `ContextManager` + `conversations`/`messages` (`memory-store`) ada untuk Telegram; HTTP endpoint chat web belum ada; UI `missing` | Auth, Hybrid AI Router | Tambah `GET/POST /api/v1/conversations` & `messages` di backend + UI chat web |
| **Memory Center (`FR-09`)** | P1 | `partial` | Backend `SqliteMemoryAdapter` + `/api/v1/memories` (CRUD, bootstrap, proposals, approve/reject) sudah persisten (`19` aktif); UI `missing` | Auth, `StructuredMemoryService` | Bangun UI Memory Center (6 kategori, tab Active / Proposals / Archived, approve/reject/forget) |
| **Universal Inbox (`FR-11`)** | P1 | `missing` | Tabel `inbox_items` ada di `schema.sql`; belum ada endpoint & UI | Auth, Postgres | Tambah `/api/v1/inbox` + tab filter `new`, `ready`, `needs_fix` (terintegrasi dengan Approval Center) |
| **Daily Briefing & Calendar (`FR-02`)** | P0/P1 | `missing` | Belum ada endpoint agenda/briefing terjadwal maupun UI kalender | Tasks, Approvals, n8n schedule | Tambah endpoint agregasi agenda/deadline hari ini (WIB) + kartu Daily Briefing di Home |
| **System Monitor (`FR-07`)** | P0 pilot | `partial` | Backend `/api/v1/healthz` & `n8n /healthz` ada; `HEALTHCHECKS_PING_URL` placeholder; UI `missing` | Poller status, n8n, DB health | Tambah endpoint `/api/v1/system/status` (aggregasi backend, n8n, SQLite queue age, AI budget) + halaman Monitor |
| **Content Ops & Automation Hub (`FR-05`, `FR-06`)** | P0 pilot | `partial` | Backend `/content`, `/publishing-jobs`, `/internal/automation-jobs/*` ada (`memory-store`); UI `missing` | Stage 3 YouTube & n8n | Tampilkan status job & validasi di UI setelah fondasi P0 selesai |
| **Family Compass (`FR-10`)** | P1 | `partial` | Backend `encryptFamilyRecord`/`decryptFamilyRecord` (AES-256-GCM) & `schema.sql` ada; endpoint & UI `missing` | Auth, `APP_DATA_ENCRYPTION_KEY` | Bangun setelah P0 dengan isolasi UI & badge `AI access: OFF` |
| **Storage, KB, Analytics (`FR-12..14`)** | P1/P2 | `missing` | Belum ada endpoint maupun UI | Google Drive OAuth, Postgres | Jadwalkan di Stage 5–6 setelah P0 dashboard operasional |
