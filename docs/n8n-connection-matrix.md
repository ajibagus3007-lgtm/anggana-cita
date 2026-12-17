# Anggana Cita v1.2b — Connection Matrix & Source of Truth

## 1. Matriks Hubungan Antar Komponen

| Sumber | Tujuan | Protokol / Jalur | Autentikasi | Peran |
| :--- | :--- | :--- | :--- | :--- |
| **Dashboard (`apps/web`)** | **Backend (`127.0.0.1:3000`)** | HTTP via Next.js BFF (`/api/*`) | `HttpOnly` cookie `anggana_session` → `Bearer sess:<token>` + CSRF Origin check | UI & interaksi owner privat |
| **Telegram Bot API** | **Telegram Poller** | HTTPS Long Polling (`getUpdates`) | `TELEGRAM_BOT_TOKEN` (di `.env`, tidak di browser) | Pengambilan update terverifikasi |
| **Telegram Poller** | **n8n Local (`127.0.0.1:5678`)** | HTTP `POST /webhook/telegram-inbound` | Header `x-anggana-local-secret` | Handoff update tahan putus via spool SQLite |
| **n8n Local** | **Backend Callback** | HTTP `POST /api/v1/internal/*` | `Authorization: Bearer $N8N_SERVICE_TOKEN` | Persistensi & eksekusi logika bisnis |
| **Backend** | **SQLite (`data/*.sqlite`)** | `node:sqlite` (WAL mode) | File lokal `127.0.0.1` | Penyimpanan persisten terstruktur |
| **Backend** | **Telegram Bot API** | HTTPS `sendMessage` | `TELEGRAM_BOT_TOKEN` (server-side) | Balasan command, reminder, briefing, alert |
| **n8n Local** | **External Services** | HTTPS (YouTube/Drive/Healthchecks) | OAuth / Env Credentials (n8n server-side) | Eksekusi eksternal setelah lolos Approval Gate |

## 2. Sumber Kebenaran (Single Source of Truth)

| Domain Data | Sumber Kebenaran | Lokasi Penyimpanan |
| :--- | :--- | :--- |
| **Users & Sessions** | Backend Auth (`SqliteAuthStore`) | `data/anggana-local.sqlite` (`auth_users`, `auth_sessions`) |
| **Tasks, Projects, Milestones** | Backend (`SqliteTaskProjectStore`) | `data/anggana-local.sqlite` (`tasks`, `projects`, `project_milestones`) |
| **Structured Memory & Audit** | Backend (`SqliteMemoryAdapter`) | `data/anggana-local.sqlite` (`structured_memories`, `memory_audit_logs`) |
| **Family Compass** | Backend (`SqliteAuthStore`, AES-256-GCM) | `data/anggana-local.sqlite` (`family_records`) |
| **Conversations, Inbox, Approvals** | Backend (`SqliteInteractionStore`) | `data/anggana-local.sqlite` (`conversations`, `inbox_items`, `approval_requests`) |
| **Calendar, Reminders, Workflows** | Backend (`SqliteOpsStore`) | `data/anggana-local.sqlite` (`calendar_events`, `reminders`, `automation_*`) |
| **Telegram Update Spool** | Telegram Poller (`PollerQueue`) | `data/telegram-poller.sqlite` (`telegram_updates`) |
| **Workflow Engine State** | n8n Local | `~/.n8n/database.sqlite` (`workflow_entity`, `execution_entity`) |
