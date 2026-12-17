# Anggana Cita v1.2b — n8n Local Workflow Inventory

## 1. Status Instalasi n8n Lokal
- **URL Lokal**: `http://127.0.0.1:5678` (terikat lokal, tanpa eksposur publik)
- **Database n8n**: `~/.n8n/database.sqlite`
- **Auto-start**: Windows Task Scheduler `AngganaN8n` (`script/start-n8n-hidden.vbs`)

## 2. Daftar Workflow di `~/.n8n/database.sqlite`
| ID | Nama Workflow | Status | Trigger | Webhook Path | Jumlah Node |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `6DNzuiLGoxibpNOA` | `anggana-telegram-inbound` | **Active (`true`)** | `n8n-nodes-base.webhook` (`POST`) | `/webhook/telegram-inbound` | 5 |

## 3. Template Workflow di Repository (`automation/n8n-workflows/`)
| File | Nama | Status di n8n DB | Trigger | Catatan |
| :--- | :--- | :--- | :--- | :--- |
| `wf-telegram-inbound.json` | `anggana-telegram-inbound` | Sudah diimpor (`Active`) | Webhook `POST /webhook/telegram-inbound` | Validasi `x-anggana-local-secret` → `POST /api/v1/internal/telegram-updates` (`N8N_SERVICE_TOKEN`). |
| `wf-heartbeat.json` | `anggana-system-heartbeat` | Belum diimpor (`active: false`) | Schedule (`Every 5 Minutes`) | Memanggil `$env.HEALTHCHECKS_PING_URL`. |
| *(Backup workflow)* | — | Belum ada | — | Saat ini backup dijalankan oleh `script/backup-local.ps1` & `POST /api/v1/storage/backup`. |

## 4. Credentials & Execution History
- **Credentials di `credentials_entity`**: `0` record (tidak ada credential tersimpan di SQLite n8n; autentikasi lokal memakai `$env.TELEGRAM_LOCAL_WEBHOOK_SECRET` dan `$env.N8N_SERVICE_TOKEN`).
- **Execution History (`execution_entity`)**: Total `37` eksekusi tercatat pada workflow `6DNzuiLGoxibpNOA`, seluruhnya berstatus `success` (`mode: webhook`).
- **Keamanan**: Tidak ada Telegram Trigger di n8n (Long Polling ditangani oleh `automation/telegram-poller/`), dan tidak ada webhook publik.
