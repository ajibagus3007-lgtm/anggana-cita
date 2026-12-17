# Environment Audit — Anggana Cita v1.2b (Stage 0)

**Tanggal Audit:** 16 Desember 2026  
**Workspace:** `c:\Projects\Anggana Cita`  
**Status:** Read-only audit selesai (belum ada instalasi, perubahan konfigurasi sistem, atau penulisan kode aplikasi)

---

## 1. Sistem Operasi & Runtime

| Komponen | Hasil Observasi | Status | Catatan |
|---|---|---|---|
| **Sistem Operasi** | Microsoft Windows 10 Pro, Version `10.0.19045` (64-bit) | OK | Sesuai target host lokal laptop |
| **Shell** | Windows PowerShell `5.1.19041.6456` | OK | Perhatikan sintaks PS 5.1 saat membuat skrip otomasi |
| **Node.js** | `v26.13.1` (`C:\Program Files\nodejs\node.exe`) | Catatan | V8 `14.6.202.34-node.40`, OpenSSL `3.5.9`. Versi sangat baru (non-LTS); kompatibel secara `engines` dengan `n8n` (`>=24.0.0`), tetapi perlu verifikasi runtime untuk paket pihak ketiga |
| **Built-in `node:sqlite`** | Tersedia (`Database`, `DatabaseSync`, `Statement`, `StatementSync`, `Session`, `constants`, `backup`) | OK | Menghilangkan kebutuhan kompilasi C++ native (`better-sqlite3`) |
| **Python** | `3.13.14` (`AppData\Local\Microsoft\WindowsApps\python.exe`) | Info | Tidak dipakai untuk poller Anggana Cita (tetap Node.js) |
| **MSVC / Visual Studio Build Tools** | `vswhere.exe` tidak ditemukan, `cl.exe` tidak ditemukan | Peringatan | Addon native C++ (`node-gyp` / `better-sqlite3`) tidak dapat dikompilasi tanpa Build Tools |
| **WSL / Docker** | WSL `wsl.exe` ada tanpa distro terpasang; `docker` CLI tidak ditemukan | Sesuai Aturan | Sesuai batasan Stage 0: jangan menginstal Docker atau WSL |

---

## 2. Versi Package Manager & Git

| Tool | Versi / Lokasi | Status |
|---|---|---|
| **npm** | `11.20.0` (`C:\Program Files\nodejs\npm.ps1`) | OK |
| **npx** | `11.20.0` (`C:\Program Files\nodejs\npx.ps1`) | OK |
| **pnpm / yarn** | Tidak ditemukan | Info (gunakan `npm` atau minta izin jika perlu) |
| **Git** | `2.56.1.windows.1` (`C:\Program Files\Git\cmd\git.exe`) | OK |
| **Git Repo di Workspace** | **Belum diinisialisasi** (`fatal: not a git repository`) | Gap |
| **Cloud / DB CLIs** | `vercel`, `supabase`, `gh`, `sqlite3` tidak ditemukan di PATH | Gap untuk Stage berikutnya |

---

## 3. Kapasitas Disk

| Drive | Used | Free | Total | % Free |
|---|---|---|---|---|
| `C:\` | `110.88 GB` | **`7.76 GB`** | `118.64 GB` | **6.54%** |

**Temuan Kritis:**
- Hanya terdapat satu volume filesystem aktif (`C:\`). Tidak ada HDD eksternal yang terpasang saat audit berlangsung.
- Sisa ruang **`7.76 GB`** tergolong **kritis** untuk pengembangan sekaligus operasional lokal (`n8n` + `node_modules` web/backend + temp video processing Kibulogi/TOS + log + pagefile Windows).
- Pemasangan Visual Studio Build Tools tidak disarankan karena dapat menghabiskan sisa ruang disk secara signifikan.

---

## 4. Struktur Folder Proyek & Inventaris Sibling

### 4.1 Isi `c:\Projects\Anggana Cita`
- **Root:** `README.md`, `.env.example`, `design-tokens.json` (belum ada `.git`, `.gitignore`, `package.json`, atau `.env*`).
- **`docs/` (8 file):**
  - `Anggana_Cita_Technical_Blueprint_v1.2b.docx` (650 KB — dokumen biner induk)
  - `prd/prd.md`
  - `architecure/architecture.md` *(catatan: ejaan folder `architecure` kurang huruf `t`)*
  - `design/design.md`
  - `erd/erd.md`
  - `api/openapi.yaml`
  - `asset-manifest.md`
  - `integration-spec.md`
- **`database/` (2 file):**
  - `schema.sql` (PostgreSQL/Supabase + RLS baseline)
  - `telegram-poller-queue.sql` (SQLite durable spool schema)
- **`references/` (8 file):** 4 referensi visual (`.jpg` + `.webp`).
- **Folder kosong (0 file):** `apps/backend`, `apps/web`, `automation/n8n-workflows`, `automation/telegram-poller`, `assets`, `script`.

### 4.2 Proyek Sibling di `C:\Projects\` (Hanya Inspeksi Metadata, Tidak Diubah)
- **DIKAJI:** `dikaji-motion-carousel` (static HTML/JS + `.vercel`), `dikaji-motion-studio` (Next.js `16.4.6`, React `19.3.0`, `@supabase/supabase-js`, `.git`, `supabase/`), `dikaji-deck-04a`, `dikaji-frame-16x9`, `dikaji-toolkit`, `DIKAJI_Motion_Studio_Engineering_Docs`.
- **Proyek konten lain:** `kibulogi` (`.git`, `package.json`), `Podcast TOS`, `ajie-portfolio`.
- **Bot & Agent aktif di host:**
  - `telegram-agent-bot` (`C:\Projects\telegram-agent-bot\bot.py`) menggunakan Python 3.13 + `python-telegram-bot` (`app.run_polling()`), saat ini **sedang berjalan** melalui Windows Scheduled Task `\TelegramAgentBot`.
  - `openclaw@2026.12.8` terpasang global di npm dan **sedang berjalan** sebagai gateway pada `127.0.0.1:18789`.

---

## 5. Status Instalasi n8n

| Pemeriksaan | Hasil |
|---|---|
| `n8n` CLI di PATH | Tidak ditemukan |
| `n8n` di `npm root -g` (`AppData\Roaming\npm\node_modules`) | Tidak ditemukan |
| n8n Desktop app | Tidak ditemukan |
| Data directory `~/.n8n` | Belum ada (`False`) |
| Port `127.0.0.1:5678` | Belum listening / tidak dapat dijangkau |
| Proses terkait | Terdeteksi proses `npx n8n` (PID `1456`, mulai `10:20:50`) dengan direktori cache parsial `AppData\Local\npm-cache\_npx\a8a7eec953f1325c\node_modules\n8n` (`0 MB` file saat dicek) |
| Metadata paket npm (`npm view n8n`) | Versi terbaru `2.50.12`, `engines.node: >=24.0.0` |

**Kesimpulan n8n:** Belum ada instalasi n8n yang permanen dan terkonfigurasi untuk operasi harian maupun startup terkelola (Windows Task Scheduler). Menjalankan n8n melalui `npx` ad-hoc tidak cocok untuk layanan persisten.

---

## 6. Status Kesiapan Telegram Bot

| Pemeriksaan | Hasil |
|---|---|
| Jaringan ke `https://api.telegram.org` | Terjangkau (HTTP `200`) |
| File `.env` / `.env.local` / `automation/telegram-poller/.env` | Belum ada |
| Env var `TELEGRAM_BOT_TOKEN` & `TELEGRAM_ALLOWED_USER_IDS` | Tidak ter-set (Process / User / Machine) |
| Env var `TELEGRAM_LOCAL_WEBHOOK_SECRET` | Tidak ter-set |
| Kode poller di `automation/telegram-poller` | Belum ada (0 file) |
| Potensi konflik polling eksisting | **Tinggi** jika memakai token bot yang sama dengan `TelegramAgentBot` (Python) yang sedang aktif melakukan `run_polling()` |

**Kesimpulan Telegram:** Konektivitas ke Telegram API siap, namun kredensial lokal, whitelist user ID, pemisahan token bot (atau rencana migrasi terkontrol dari `TelegramAgentBot`), verifikasi `getWebhookInfo` / `deleteWebhook`, dan implementasi Node.js poller belum tersedia.
