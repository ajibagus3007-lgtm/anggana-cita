# Anggana Cita v1.2b — Dashboard Implementation Plan

**Tanggal:** 16 Desember 2026  
**Acuan:** Urutan pembangunan disesuaikan dengan dependency aktual di repository dan prioritas PRD (`P0` → `P1` → `P2`).

---

## Urutan Pembangunan Bertahap

### Fase 0 — Pre-Implementation Gate (Menunggu Persetujuan)
- Konfirmasi penggunaan `design-tokens.json` sebagai sumber kebenaran tunggal CSS variables.
- Konfirmasi apakah `apps/web` dimulai dengan koneksi ke backend lokal (`127.0.0.1:3000`) terlebih dahulu atau langsung menautkan **Supabase Auth & Postgres**.

### Tahap 1 — Application Shell & Responsive Navigation
- **Scope:** Setup Next.js (App Router) + TypeScript + Tailwind CSS v4 + `lucide-react` di `apps/web`.
- **Komponen:** Design tokens CSS variables, Desktop persistent sidebar (9 menu utama + Settings), Top bar, Mobile bottom navigation + drawer, `Button`, `Card`, `Status badge`, `Empty state`, `Alert/toast`.
- **Exit Criteria:** Navigasi responsif berjalan mulus di viewport mobile (`375px`), tablet (`768px`), dan desktop (`1280px`) tanpa horizontal overflow.

### Tahap 2 — Authentication & Session (`FR-01`)
- **Scope:** Integrasi Supabase Auth (`owner_id`) + halaman Login privat + session middleware + penerusan User JWT ke backend `/api/v1/*`.
- **Dependency:** Project Supabase aktif & migrasi `0001_initial_schema.sql` + `rls-verification.sql` lulus.
- **Exit Criteria:** Halaman dashboard terlindungi sesi; browser hanya menerima `ANON_KEY` dan user JWT (nol `SERVICE_ROLE_KEY`).

### Tahap 3 — Home Dashboard (`FR-02`)
- **Scope:** Halaman orientasi harian mengonsumsi `GET /api/v1/dashboard/summary` (hero sapaan Anggana, prompt cepat ke Assistant/Task, maksimal **3 top tasks**, counter **pending approvals**, ringkasan **Daily Briefing**, dan **system status** ringkas).
- **Exit Criteria:** Seluruh informasi inti terbaca dalam 1 layar tanpa membuka modul sekunder.

### Tahap 4 — Task Management (`FR-03`)
- **Scope:** Daftar task dengan filter status (`todo`, `in_progress`, `blocked`, `done`), prioritas, deadline (WIB), dan proyek; quick actions (tambah, ubah prioritas, tandai selesai); tampilan card/list ramah mobile.
- **Backend gap:** Tambah `DELETE /api/v1/tasks/:taskId` jika dibutuhkan dan pastikan persistensi Postgres/SQLite aktif.

### Tahap 5 — Project Management (`FR-03`)
- **Scope:** Daftar kartu proyek (`active`, `paused`, `completed`, `archived`), progres, target date, serta relasi ke task terkait.
- **Backend gap:** Tambah `PATCH /api/v1/projects/:projectId`.

### Tahap 6 — Assistant Interface (`FR-08`)
- **Scope:** Antarmuka percakapan web Anggana yang terhubung ke **Hybrid AI Router** (`Gemini` + `OpenAI` fallback + `AiBudgetManager`) dan **ContextManager** (memori `active` persisten), membedakan pesan user vs Anggana, menampilkan indikator biaya/status tanpa membocorkan Family Compass atau secret.
- **Backend gap:** Tambah endpoint `GET/POST /api/v1/conversations` dan `/messages`.

### Tahap 7 — Memory Center (`FR-09`)
- **Scope:** UI untuk 6 kategori Structured Memory (`Personal`, `Professional`, `Projects`, `Preferences`, `Decisions`, `Goals`) dengan tab **Active**, **Proposals (`proposed`)**, dan **Archived**; aksi **Create**, **Search**, **Approve**, **Reject**, dan **Archive/Forget** (konfirmasi eksplisit).
- **Kesiapan:** Endpoint `/api/v1/memories/*` dan `19` memori aktif di `anggana-local.sqlite` **sudah siap** dipakai langsung.

### Tahap 8 — Inbox & Approval Center (`FR-11`, `FR-04`)
- **Scope:** Filter `new`, `ready`, `needs_fix`, serta kartu Approval dengan **preview payload immutable**, badge `risk_level` (`low`/`medium`/`high`), `expires_at`, status `stale`/`expired`, dan tombol Approve/Reject dengan `Idempotency-Key` (tombol non-berdekatan di mobile/bottom sheet).

### Tahap 9 — Calendar & Daily Briefing (`FR-02`)
- **Scope:** Tampilan agenda terdekat (WIB), pengelompokan deadline task & jadwal publikasi konten (`06.00` / `08.00` / `09.00 WIB`), serta kartu Daily Briefing interaktif di Home.

### Tahap 10 — System Monitor (`FR-07`)
- **Scope:** Panel status `healthy` / `degraded` / `offline` / `unknown` untuk **Backend API**, **n8n (`127.0.0.1:5678`)**, **Telegram Poller & kedalaman antrean SQLite**, **Hybrid AI Budget (`Rp50.000` cap & warning 70%/90%)**, serta external heartbeat (`HEALTHCHECKS_PING_URL`), lengkap dengan aksi pemulihan yang disarankan.
- **Backend gap:** Tambah endpoint read-only `GET /api/v1/system/status`.

---

## Modul Lanjutan (Setelah 10 Tahap Inti)
- **Family Compass (`FR-10`):** Memanfaatkan `encryptFamilyRecord` (AES-256-GCM) dengan isolasi visual & indikator `AI access: OFF`.
- **Content Operations, Automation Hub, Storage & Backup (`FR-05`, `FR-06`, `FR-12`)** dan **Knowledge Base / Analytics (`FR-13`, `FR-14`)**.
