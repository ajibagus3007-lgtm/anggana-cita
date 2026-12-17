# Anggana Cita v1.2b — Stage 2: Home Dashboard Implementation

**Tanggal:** 16 Desember 2026  
**Scope:** Implementasi Home Dashboard operasional yang membaca data aktual dari backend lokal `127.0.0.1:3000` melalui Next.js Server Route Handlers (tanpa mengekspos secret atau memanggil AI langsung dari browser).

## 1. Endpoint yang Digunakan

| Endpoint | Sumber | Fungsi di Home Dashboard |
|---|---|---|
| `GET /api/home` (Next.js BFF) | `apps/web/src/app/api/home/route.ts` | Mengagregasi data Home secara server-side dari backend |
| `POST /api/assistant/chat` (Next.js BFF) | `apps/web/src/app/api/assistant/chat/route.ts` | Proxy aman untuk Anggana Quick Chat |
| `GET /api/v1/dashboard/summary` | `apps/backend/src/server.mjs` | `topTasks` (maks 3), `pendingApprovals`, timezone |
| `GET /api/v1/tasks` | `apps/backend/src/server.mjs` | Menghitung `upcoming` & `overdue` task nyata |
| `GET /api/v1/projects?status=active` | `apps/backend/src/server.mjs` | Daftar proyek aktif (in-memory) |
| `GET /api/v1/memories?category=Projects` | `apps/backend/src/server.mjs` | Memori proyek persisten dari `data/anggana-local.sqlite` |
| `GET /api/v1/system/status` *(baru)* | `apps/backend/src/server.mjs` | Status live Backend, Gemini Provider, Telegram Poller SQLite, dan `n8n` |
| `POST /api/v1/assistant/chat` *(baru)* | `apps/backend/src/server.mjs` | Router deterministik `@aji` & Hybrid AI (`processInboundMessage`) |

## 2. Endpoint yang Masih Dibutuhkan (Stage Berikutnya)
1. **Supabase Auth & JWT Verification (`Tahap 2`):** Mengganti token lokal dev server-side dengan sesi user JWT Supabase (`FR-01`).
2. **Persistensi Postgres untuk `tasks`, `projects`, `approval_requests`, `conversations`, `messages`:** Saat ini baru `memories` dan `telegram_updates` yang persisten di SQLite; modul lain masih di `memory-store` sampai Supabase aktif.
3. **CRUD Lanjutan & Modul P1 (`Tahap 4–10`):**
   - `DELETE /api/v1/tasks/:taskId`
   - `PATCH /api/v1/projects/:projectId`
   - `GET /api/v1/conversations` & `GET /api/v1/conversations/:id/messages` (untuk riwayat chat web persisten di halaman `/assistant`)
   - `GET/POST /api/v1/inbox` (`FR-11`)
   - `GET /api/v1/briefing/today` (agregasi kalender & jadwal konten `06.00`/`08.00`/`09.00 WIB`)
   - `GET/POST /api/v1/family-compass` (terenkripsi AES-256-GCM)

## 3. Perubahan yang Dilakukan
- **Backend:** Menambahkan `GET /api/v1/system/status` dan `POST /api/v1/assistant/chat` di `apps/backend/src/server.mjs` beserta unit test di `apps/backend/test/home-api.test.mjs`.
- **Frontend:** Menambahkan BFF routes (`apps/web/src/app/api/home/route.ts`, `apps/web/src/app/api/assistant/chat/route.ts`) dan `apps/web/src/components/home/HomeDashboard.tsx` pada `apps/web/src/app/page.tsx`.
